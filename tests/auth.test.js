import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { PASSWORD, start } from './helpers.js';

// A stand-in for Google and GitHub that checks PKCE and client credentials like the real ones.
let profile, provider, providerUrl, s;
const issued = new Map();
before(async () => {
  provider = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname.endsWith('/token')) {
      let body = ''; for await (const c of req) body += c;
      const q = new URLSearchParams(body), { createHash } = await import('node:crypto');
      const challenge = issued.get(q.get('code'));
      if (!challenge || q.get('client_secret') !== 'secret' || createHash('sha256').update(q.get('code_verifier') || '').digest('base64url') !== challenge) return json({ error: 'invalid_grant' }, 400);
      return json({ access_token: 't', token_type: 'bearer' });
    }
    if (u.pathname === '/google/userinfo') return json({ sub: profile.id, name: profile.name, email: profile.email, email_verified: profile.verified });
    if (u.pathname === '/github/user') return json({ id: profile.id, login: 'x', name: profile.name });
    if (u.pathname === '/github/user/emails') return json([{ email: profile.email, primary: true, verified: profile.verified }]);
    json({}, 404);
  });
  await new Promise((r) => provider.listen(0, '127.0.0.1', r));
  providerUrl = `http://127.0.0.1:${provider.address().port}`;
  const at = (p) => ({ authorizationURL: `${providerUrl}/${p}/authorize`, tokenURL: `${providerUrl}/${p}/token`, userProfileURL: `${providerUrl}/${p}/${p === 'google' ? 'userinfo' : 'user'}` });
  s = await start({ env: { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret' },
    oauth: { google: at('google'), github: { ...at('github'), userEmailURL: `${providerUrl}/github/user/emails` } } });
});
after(async () => { await s.stop(); provider.close(); });

async function oauth(c, name, p, tamper = (x) => x) {
  profile = { verified: true, name: 'Test', ...p };
  const go = await c.get(`/api/auth/${name}`);
  const q = new URL(go.headers.get('location')).searchParams;
  assert.equal(q.get('code_challenge_method'), 'S256');
  const code = Math.random().toString(36);
  issued.set(code, q.get('code_challenge'));
  const back = await c.get(`/api/auth/${name}/callback?code=${code}&state=${encodeURIComponent(tamper(q.get('state')))}`);
  return back.headers.get('location');
}

/** First use of a provider: nobody is signed in until the emailed link is used. */
async function first(c, name, p) {
  assert.equal(await oauth(c, name, p), '/signin?confirm=' + name);
  assert.equal((await c.get('/api/me')).data, null);
  await s.mailer.flush();
  return c.post('/api/auth/verify', { token: s.tokenFrom(s.mail.findLast((m) => m.to === p.email)) });
}

test('email sign-up: no account until the link is used, once', async () => {
  const c = s.client();
  assert.deepEqual((await c.post('/api/auth/signup', { email: 'New@Example.test' })).data, { ok: true });
  assert.equal((await s.db.get('SELECT COUNT(*) n FROM users')).n, 0);
  await s.mailer.flush();
  const token = s.tokenFrom(s.mail.at(-1));
  assert.deepEqual((await c.post('/api/auth/verify', { token })).data, { onboarded: false });
  assert.equal((await s.client().post('/api/auth/verify', { token })).status, 400);
  assert.equal((await c.post('/api/auth/onboarding', { handle: 'newbie' })).status, 400, 'needs a password');
  assert.equal((await c.post('/api/auth/onboarding', { handle: 'admin', password: PASSWORD })).status, 400, 'reserved');
  assert.equal((await c.post('/api/auth/onboarding', { handle: 'newbie', password: 'short' })).status, 400);
  assert.equal((await c.post('/api/auth/onboarding', { handle: 'newbie', password: PASSWORD })).status, 200);
  assert.equal((await c.get('/api/me')).data.handle, 'newbie');
});

test('sign in, wrong password, sign out, and a new session id each time', async () => {
  const c = await s.join('signer');
  const first = c.jar.get('sid');
  await c.post('/api/auth/signout');
  assert.equal((await c.get('/api/me')).data, null);
  assert.equal((await c.post('/api/auth/signin', { email: c.email, password: 'wrong password' })).status, 401);
  assert.equal((await c.post('/api/auth/signin', { email: c.email.toUpperCase(), password: PASSWORD })).status, 200);
  assert.notEqual(c.jar.get('sid'), first);
  const thief = s.client(); thief.jar.set('sid', first);
  assert.equal((await thief.get('/api/me')).data, null);
});

test('sign-up and reset do not reveal whether an account exists', async () => {
  const c = await s.join('hidden');
  const known = await s.client().post('/api/auth/forgot', { email: c.email }), unknown = await s.client().post('/api/auth/forgot', { email: 'nobody@example.test' });
  assert.deepEqual([known.status, known.data], [unknown.status, unknown.data]);
  const again = await s.client().post('/api/auth/signup', { email: c.email });
  assert.deepEqual(again.data, { ok: true });
});

test('password reset signs out every other session', async () => {
  const c = await s.join('resetter');
  await s.client().post('/api/auth/forgot', { email: c.email });
  await s.mailer.flush();
  const other = s.client();
  assert.equal((await other.post('/api/auth/reset', { token: s.tokenFrom(s.mail.at(-1)), password: 'another fine phrase' })).status, 200);
  assert.equal((await c.get('/api/me')).data, null);
  assert.equal((await other.get('/api/me')).data.handle, 'resetter');
});

for (const p of ['google', 'github']) test(`${p}: first sign-in needs the emailed link and a password, then it is direct`, async () => {
  const c = s.client(), id = { id: p + '-1', email: `${p}.user@example.test` };
  assert.deepEqual((await first(c, p, id)).data, { onboarded: false });
  assert.equal((await c.post('/api/auth/onboarding', { handle: p + 'user' })).status, 400, 'a password is required');
  assert.equal((await c.get('/api/me/settings')).status, 403, 'nothing works before setup');
  assert.equal((await c.post('/api/auth/onboarding', { handle: p + 'user', password: PASSWORD })).status, 200);
  assert.equal(await oauth(s.client(), p, id), '/');
  assert.equal((await s.client().post('/api/auth/signin', { email: id.email, password: PASSWORD })).status, 200);
});

test('oauth: a verified email joins the existing account once confirmed, an unverified one is refused', async () => {
  const c = await s.join('linker');
  const g = s.client();
  const link = { id: 'g-link', email: c.email };
  assert.equal(await oauth(s.client(), 'google', link), '/signin?confirm=google');
  assert.equal((await s.db.get("SELECT COUNT(*) n FROM identities WHERE provider_id = 'g-link'")).n, 0, 'nothing is connected yet');
  assert.deepEqual((await first(g, 'google', link)).data, { onboarded: true });
  assert.equal((await g.get('/api/me')).data.handle, 'linker');
  const victim = await s.join('victim'), attacker = s.client();
  assert.equal(await oauth(attacker, 'github', { id: 'evil', email: victim.email, verified: false }), '/signin?error=unverified-email');
  assert.equal((await attacker.get('/api/me')).data, null);
  assert.equal((await first(s.client(), 'google', { id: 'g-other', email: c.email })).status, 409, 'one Google account per profile');
});

test('oauth: a profile without an id is refused', async () => {
  for (const p of ['google', 'github']) assert.equal(await oauth(s.client(), p, { id: undefined, email: `noid-${p}@example.test` }), '/signin?error=failed');
});

test('oauth: forged state is refused', async () => {
  const c = s.client();
  assert.equal(await oauth(c, 'google', { id: 'g-state', email: 'state@example.test' }, () => 'forged'), '/signin?error=failed');
  assert.equal((await c.get('/api/me')).data, null);
});

test('connecting and disconnecting a provider from settings', async () => {
  const c = await s.join('connector');
  assert.equal(await oauth(c, 'github', { id: 'gh-conn', email: 'elsewhere@example.test' }), '/settings?connected=github');
  const thief = await s.join('thief');
  assert.equal(await oauth(thief, 'github', { id: 'gh-conn', email: 'elsewhere@example.test' }), '/settings?error=connected-elsewhere');
  assert.equal((await c.del('/api/auth/identities/github')).status, 200);
});

test('an older account without a password must set one, and keeps its handle', async () => {
  const c = await s.join('oldtimer');
  await s.db.run('UPDATE users SET password_hash = NULL WHERE id = ?', c.id);
  assert.equal((await c.get('/api/me/settings')).status, 403);
  assert.equal((await c.post('/api/auth/onboarding', {})).status, 400);
  assert.equal((await c.post('/api/auth/onboarding', { handle: 'renamed', password: PASSWORD })).status, 200);
  assert.equal((await c.get('/api/me')).data.handle, 'oldtimer');
  assert.equal((await c.get('/api/me/settings')).status, 200);
});

test('confirmation emails to one address are limited', async () => {
  const p = { id: 'g-many', email: 'many@example.test' }, seen = [];
  for (let i = 0; i < 6; i++) seen.push(await oauth(s.client(), 'google', p));
  assert.equal(seen[4], '/signin?confirm=google'); assert.equal(seen[5], '/signin?error=too-many');
});

test('requests from other sites are refused', async () => {
  const c = await s.join('csrf');
  assert.equal((await c.post('/api/auth/signout', {}, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await c.call('POST', '/api/auth/signout', undefined, { origin: '' })).status, 403);
  assert.equal((await c.get('/api/me')).data.handle, 'csrf');
});

test('secrets are not stored in the clear', async () => {
  const c = await s.join('private1');
  await c.post('/api/problems/kmeans/submit', { code: '# very-distinctive-code good' });
  const tables = await s.db.all('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema()');
  assert.ok(tables.length > 10);
  const dump = (await Promise.all(tables.map((t) => s.db.all(`SELECT * FROM ${t.name}`)))).flat()
    .map((r) => Object.values(r).map((v) => (v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : String(v))).join('|')).join('\n');
  for (const secret of [c.email, 'very-distinctive-code', PASSWORD, decodeURIComponent(c.jar.get('sid')).slice(2).split('.')[0]]) assert.ok(!dump.includes(secret), secret);
  const cookie = (await s.client().post('/api/auth/signin', { email: c.email, password: PASSWORD })).headers.getSetCookie()[0];
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/);
  assert.ok(!JSON.stringify((await s.client().get('/api/users/private1')).data).includes('@'), 'profile must not show the email');
});

test('deleting an account removes its data', async () => {
  const c = await s.join('leaver');
  assert.equal((await c.post('/api/auth/delete-account', { handle: 'leaver', current: 'nope nope nope' })).status, 403);
  assert.equal((await c.post('/api/auth/delete-account', { handle: 'leaver', current: PASSWORD })).status, 200);
  assert.equal((await s.client().get('/api/users/leaver')).status, 404);
});

test('repeated failures lock the account out, not everyone', async () => {
  const strict = await start({ rateScale: 1 });
  try {
    const codes = [];
    for (let i = 0; i < 10; i++) codes.push((await strict.client().post('/api/auth/signin', { email: 'target@example.test', password: 'guess ' + i })).status);
    assert.equal(codes[0], 401); assert.equal(codes.at(-1), 429);
    assert.equal((await strict.client().post('/api/auth/signin', { email: 'someone@example.test', password: 'x' })).status, 401);
  } finally { await strict.stop(); }
});
