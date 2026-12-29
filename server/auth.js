import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import { Passport } from 'passport';
import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Strategy as GitHubStrategy } from 'passport-github2';
import { z } from 'zod';
import { checkPassword, hashPassword, newToken, normalizeEmail, sha256 } from './crypto.js';
import { fail, HttpError, limiter, member, parse, ready, signedIn } from './http.js';

const RESERVED = new Set(['admin', 'administrator', 'mllab', 'support', 'settings', 'null', 'undefined', 'api', 'root', 'system']);
const COMMON = new Set(['password', 'password1', 'password12', 'password123', 'passw0rd', '1234567890', '12345678910', 'qwertyuiop', 'qwerty12345', 'iloveyou123', 'letmein123', 'welcome123', 'admin12345']);
export const Email = z.string().trim().max(254).pipe(z.email('Enter a valid email address.'));
export const Handle = z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_-]{2,19}$/, 'Use 3 to 20 letters, digits, _ or -, starting with a letter.')
  .refine((h) => !RESERVED.has(h.toLowerCase()), 'That handle is reserved.');
export const Password = z.string().min(10, 'Use at least 10 characters.').max(200)
  .refine((p) => !COMMON.has(p.toLowerCase()) && new Set(p).size > 4, 'That password is too easy to guess.');
const Tz = z.string().max(64).refine((v) => { try { Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; } }, 'Unknown time zone.');

export function auth({ app, db, vault, config, mailer, oauth = {} }) {
  const limit = limiter(config);
  const router = express.Router();
  const passport = new Passport();
  const byEmail = (email) => db.get('SELECT * FROM users WHERE email_idx = ?', vault.emailIndex(email));
  const byId = (id) => db.get('SELECT * FROM users WHERE id = ?', id);

  // Accounts exist only after the address is proven, by email link or by the OAuth provider.
  // Nobody can plant an account on an address they do not control and wait for its owner.
  async function createUser(email) {
    const e = normalizeEmail(email);
    const role = (process.env.ADMIN_EMAILS || '').split(',').map(normalizeEmail).includes(e) ? 'admin' : 'user';
    await db.run('INSERT INTO users (email_enc, email_idx, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (email_idx) DO NOTHING',
      vault.encrypt(e, 'email'), vault.emailIndex(e), role, Date.now());
    return byEmail(e);
  }

  passport.serializeUser((u, done) => done(null, u.id));
  passport.deserializeUser((id, done) => { byId(id).then((u) => done(null, u ?? false), done); });
  passport.use(new LocalStrategy({ usernameField: 'email' }, async (email, password, done) => {
    try {
      const u = await byEmail(email);
      done(null, (await checkPassword(password, u?.password_hash)) ? u : false);
    } catch (e) { done(e); }
  }));

  /** Shared by both providers. `email` is null unless the provider says it is verified. */
  async function oauthUser(req, provider, providerId, email, name) {
    // Without this, every malformed profile would share the identity "undefined".
    if (!/^[\w-]{1,255}$/.test(providerId) || ['undefined', 'null'].includes(providerId)) throw new HttpError(502, 'failed');
    const known = await db.get('SELECT user_id FROM identities WHERE provider = ? AND provider_id = ?', provider, providerId);
    if (req.user) { // connecting from settings
      if (known && known.user_id !== req.user.id) throw new HttpError(409, 'connected-elsewhere');
      await db.run('INSERT INTO identities VALUES (?, ?, ?) ON CONFLICT DO NOTHING', provider, providerId, req.user.id);
      return req.user;
    }
    if (known) return byId(known.user_id);
    if (!email) throw new HttpError(403, 'unverified-email');
    // First time with this provider: the owner of the address confirms by email before anything is created or connected.
    const idx = vault.emailIndex(email), site = provider === 'google' ? 'Google' : 'GitHub';
    const recent = await db.get("SELECT COUNT(*) n FROM tokens WHERE email_idx = ? AND kind = 'verify' AND created_at > ?", idx, Date.now() - 3600e3);
    if (recent.n >= 5) throw new HttpError(429, 'too-many');
    await sendLink('verify', email, 60, 'Confirm your email for ML Lab', [`You signed in to ML Lab with ${site}. Confirm this address to finish. The link works once, for an hour.`,
      'If you did not just do this, ignore this email. Nothing has been created or connected.'], 'Confirm email', { provider, providerId, name: String(name || '').slice(0, 60) });
    throw new HttpError(403, 'confirm-email');
  }

  /** The emailed link was used: creates the account if needed and connects the waiting identity. */
  const confirmed = ({ email, identity }) => db.tx(async () => {
    const u = await byEmail(email) ?? await createUser(email);
    if (!identity) return u;
    const { provider, providerId, name } = identity;
    await db.run('INSERT INTO identities VALUES (?, ?, ?) ON CONFLICT DO NOTHING', provider, providerId, u.id);
    if (!await db.get('SELECT 1 FROM identities WHERE provider = ? AND provider_id = ? AND user_id = ?', provider, providerId, u.id))
      fail(409, 'That Google or GitHub account cannot be connected, because one is already connected to this profile or it belongs to another.');
    if (!u.handle && name) await db.run('UPDATE users SET name = ? WHERE id = ?', name, u.id);
    return byId(u.id);
  });
  const verify = (provider, pickEmail) => (req, accessToken, refreshToken, profile, done) => {
    // Provider tokens are used once for the profile and never stored.
    // The lookup runs first, so an error thrown later by `done` is not mistaken for a failed sign-in.
    (async () => oauthUser(req, provider, String(profile.id), pickEmail(profile), profile.displayName))()
      .then((u) => done(null, u), (e) => (e instanceof HttpError ? done(null, false, { message: e.message }) : done(e)));
  };

  const enabled = {};
  if (config.google.id && config.google.secret) {
    enabled.google = { scope: ['openid', 'email', 'profile'], prompt: 'select_account' };
    passport.use(new GoogleStrategy({ clientID: config.google.id, clientSecret: config.google.secret, callbackURL: `${config.appUrl}/api/auth/google/callback`,
      state: true, pkce: true, passReqToCallback: true, userProfileURL: 'https://www.googleapis.com/oauth2/v3/userinfo', ...oauth.google },
      verify('google', (p) => (p._json.email_verified === true || p._json.email_verified === 'true' ? p._json.email : null))));
  }
  if (config.github.id && config.github.secret) {
    enabled.github = { scope: ['read:user', 'user:email'] };
    passport.use(new GitHubStrategy({ clientID: config.github.id, clientSecret: config.github.secret, callbackURL: `${config.appUrl}/api/auth/github/callback`,
      state: true, pkce: true, passReqToCallback: true, scope: ['read:user', 'user:email'], allRawEmails: true, ...oauth.github },
      verify('github', (p) => { const e = (p.emails || []).find((e) => e.primary && e.verified); return e?.value ?? null; })));
  }

  app.use('/api', passport.initialize());
  app.use('/api', passport.session());

  const signIn = (req, user, extra = {}) => new Promise((resolve, reject) => req.logIn(user, (e) => { // regenerates the session id
    if (e) return reject(e);
    Object.assign(req.session, { authAt: Date.now(), agent: String(req.get('user-agent') || '').slice(0, 200) }, extra);
    req.session.save((e) => (e ? reject(e) : resolve()));
  }));

  for (const [provider, options] of Object.entries(enabled)) {
    router.get(`/${provider}`, limit(15, 40, 'Too many attempts. Wait a few minutes.'), passport.authenticate(provider, options));
    router.get(`/${provider}/callback`, (req, res, next) => passport.authenticate(provider, async (err, user, info) => {
      const linking = Boolean(req.user);
      if (err || !user) {
        if (err) console.error(`[auth] ${provider}: ${err.name}: ${err.message}`);
        if (info?.message === 'confirm-email') return res.redirect('/signin?confirm=' + provider);
        const why = ['connected-elsewhere', 'unverified-email', 'too-many'].includes(info?.message) ? info.message : 'failed';
        return res.redirect(`${linking ? '/settings' : '/signin'}?error=${why}`);
      }
      try {
        if (linking) return res.redirect('/settings?connected=' + provider);
        await signIn(req, user);
        res.redirect(ready(user) ? '/' : '/onboarding');
      } catch (e) { next(e); }
    })(req, res, next));
  }

  router.get('/providers', (req, res) => res.json({ google: Boolean(enabled.google), github: Boolean(enabled.github), mailToDisk: !mailer.live }));

  const slow = limit(15, 15, 'Too many attempts. Wait 15 minutes.', { keyGenerator: undefined });
  const perAccount = limit(15, 8, 'Too many failed attempts for this account. Wait 15 minutes or reset your password.', {
    keyGenerator: (req) => vault.emailIndex(String(req.body?.email ?? '')), skipSuccessfulRequests: true });
  const mailCap = limit(60, 5, 'Several emails were already sent to this address. Try again in an hour.', { keyGenerator: (req) => vault.emailIndex(String(req.body?.email ?? '')) });

  router.post('/signin', slow, perAccount, (req, res, next) => passport.authenticate('local', async (err, user) => {
    try {
      if (err) throw err;
      if (!user) fail(401, 'That email and password do not match.', 'credentials');
      await signIn(req, user);
      res.json({ ok: true });
    } catch (e) { next(e); }
  })(req, res, next));

  async function sendLink(kind, email, minutes, subject, lines, label, identity) {
    const token = newToken(), idx = vault.emailIndex(email);
    await db.run('INSERT INTO tokens (hash, kind, email_idx, email_enc, created_at, expires_at, identity_enc) VALUES (?, ?, ?, ?, ?, ?, ?)', sha256(token), kind, idx, vault.encrypt(normalizeEmail(email), 'email'),
      Date.now(), Date.now() + minutes * 60e3, identity ? vault.encrypt(JSON.stringify(identity), 'identity') : null);
    // The token sits after #, so it never reaches server logs or Referer headers.
    await mailer.queue({ dedupe: `${kind}:${sha256(token)}`, to: normalizeEmail(email), subject, lines, button: [label, `${config.appUrl}/${kind}#${token}`] });
    mailer.flush().catch((e) => console.error('[mail]', e.message));
  }
  async function useToken(kind, token) {
    const r = await db.get('DELETE FROM tokens WHERE hash = ? AND kind = ? RETURNING *', sha256(token), kind);
    if (!r || r.expires_at < Date.now()) fail(400, 'This link has expired or was already used. Request a new one.', 'token');
    return { email: vault.decrypt(r.email_enc, 'email'), identity: r.identity_enc && JSON.parse(vault.decrypt(r.identity_enc, 'identity')) };
  }

  // Sign-up and reset always answer the same way, so they do not reveal who has an account.
  router.post('/signup', slow, mailCap, async (req, res) => {
    const { email } = parse(z.object({ email: Email }), req.body);
    if (await byEmail(email)) await sendLink('reset', email, 30, 'You already have an ML Lab account', ['Someone, probably you, tried to sign up with this address. You already have an account.', 'Sign in as usual, or use this link within 30 minutes to choose a new password.'], 'Choose a new password');
    else await sendLink('verify', email, 60, 'Confirm your email for ML Lab', ['Confirm this address to create your ML Lab account. The link works once, for an hour.', 'If you did not ask for this, ignore this email. No account has been created.'], 'Confirm email');
    res.json({ ok: true });
  });
  router.post('/verify', slow, async (req, res) => {
    const { token } = parse(z.object({ token: z.string().max(100) }), req.body);
    const user = await confirmed(await useToken('verify', token));
    await signIn(req, user);
    res.json({ onboarded: ready(user) });
  });
  router.post('/forgot', slow, mailCap, async (req, res) => {
    const { email } = parse(z.object({ email: Email }), req.body);
    const wait = delay(400); // hides the extra work done when the account exists
    if (await byEmail(email)) await sendLink('reset', email, 30, 'Reset your ML Lab password', ['Use this link within 30 minutes to choose a new password.', 'If you did not ask for this, ignore this email. Your password has not changed.'], 'Choose a new password');
    await wait;
    res.json({ ok: true });
  });
  router.post('/reset', slow, async (req, res) => {
    const { token, password } = parse(z.object({ token: z.string().max(100), password: Password }), req.body);
    const hash = await hashPassword(password);
    const user = await byEmail((await useToken('reset', token)).email) ?? fail(400, 'This account no longer exists.');
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', hash, user.id);
    await db.run('DELETE FROM sessions WHERE user_id = ?', user.id);
    await db.run("DELETE FROM tokens WHERE email_idx = ? AND kind = 'reset'", user.email_idx);
    await signIn(req, user);
    res.json({ onboarded: ready(user) });
  });
  router.post('/signout', (req, res, next) => req.session.destroy((e) => {
    if (e) return next(e);
    res.clearCookie(config.secure ? '__Host-sid' : 'sid', { path: '/', secure: config.secure, httpOnly: true, sameSite: 'lax' });
    res.json({ ok: true });
  }));

  router.get('/handle/:h', signedIn, limit(5, 100, 'Slow down.'), async (req, res) => {
    const r = Handle.safeParse(req.params.h);
    if (!r.success) return res.json({ ok: false, reason: r.error.issues[0].message });
    const taken = await db.get('SELECT 1 FROM users WHERE lower(handle) = lower(?) AND id <> ?', r.data, req.user.id);
    res.json(taken ? { ok: false, reason: 'That handle is taken.' } : { ok: true });
  });
  router.post('/onboarding', signedIn, async (req, res) => {
    if (ready(req.user)) fail(409, 'Your profile is already set up.');
    if (req.user.handle) { // an account from before passwords were required
      const { password } = parse(z.object({ password: Password }), req.body);
      await db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(password), req.user.id);
      return res.json({ ok: true });
    }
    const b = parse(z.object({ handle: Handle, name: z.string().trim().max(60).default(''), tz: Tz.default('UTC'), password: Password.optional() }), req.body);
    if (!b.password && !req.user.password_hash) fail(400, 'Choose a password to protect your account.', 'invalid');
    const hash = b.password ? await hashPassword(b.password) : req.user.password_hash;
    try { await db.run('UPDATE users SET handle = ?, name = ?, tz = ?, password_hash = ? WHERE id = ?', b.handle, b.name, b.tz, hash, req.user.id); }
    catch (e) { if (e.code === '23505') fail(409, 'That handle is taken.', 'invalid'); throw e; }
    res.json({ ok: true });
  });

  // ---- account security ----
  /** Sensitive changes need the current password, or a sign-in within the last 10 minutes. */
  async function confirmIdentity(req, password) {
    if (req.user.password_hash) {
      if (!password || !(await checkPassword(password, req.user.password_hash))) fail(403, 'Your current password is not right.', 'password');
    } else if (Date.now() - (req.session.authAt || 0) > 10 * 60e3) fail(403, 'For your safety, sign out and back in, then try again.', 'reauth');
  }
  const guarded = limit(15, 10, 'Too many attempts. Wait 15 minutes.');

  router.get('/security', member, async (req, res) => res.json({
    email: vault.decrypt(req.user.email_enc, 'email'), hasPassword: Boolean(req.user.password_hash),
    identities: (await db.all('SELECT provider FROM identities WHERE user_id = ?', req.user.id)).map((r) => r.provider),
    sessions: (await db.all('SELECT id, agent, created_at, seen_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY seen_at DESC', req.user.id, Date.now()))
      .map((s) => ({ agent: s.agent, createdAt: s.created_at, seenAt: s.seen_at, current: s.id === sha256(req.sessionID) })),
  }));
  router.post('/password', member, guarded, async (req, res) => {
    const b = parse(z.object({ current: z.string().max(200).optional(), password: Password }), req.body);
    await confirmIdentity(req, b.current);
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(b.password), req.user.id);
    await db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', req.user.id, sha256(req.sessionID));
    res.json({ ok: true });
  });
  router.post('/signout-others', member, async (req, res) => {
    await db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', req.user.id, sha256(req.sessionID));
    res.json({ ok: true });
  });
  router.delete('/identities/:provider', member, async (req, res) => {
    const list = await db.all('SELECT provider FROM identities WHERE user_id = ?', req.user.id);
    if (!req.user.password_hash && list.length < 2) fail(400, 'Set a password first, or you will have no way to sign in.');
    await db.run('DELETE FROM identities WHERE user_id = ? AND provider = ?', req.user.id, req.params.provider);
    res.json({ ok: true });
  });
  router.post('/delete-account', member, guarded, async (req, res) => {
    const b = parse(z.object({ handle: z.string().max(40), current: z.string().max(200).optional() }), req.body);
    if (b.handle !== req.user.handle) fail(400, 'Type your handle exactly to confirm.');
    await confirmIdentity(req, b.current);
    if (await db.get("SELECT 1 FROM contests WHERE owner_id = ? AND status = 'published' AND ends_at > ?", req.user.id, Date.now())) fail(409, 'Cancel your upcoming contests first, so participants are told.');
    await db.run('DELETE FROM users WHERE id = ?', req.user.id);
    req.session.destroy(() => res.json({ ok: true }));
  });
  return router;
}
