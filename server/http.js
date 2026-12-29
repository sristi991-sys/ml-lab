import { rateLimit, ipKeyGenerator } from 'express-rate-limit';

export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
export const fail = (status, message, code) => { throw new HttpError(status, message, code); };

export function parse(schema, data) {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const i = r.error.issues[0];
  fail(400, i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message, 'invalid');
}

/** A row id from a URL. Anything that is not one becomes 0, which matches nothing. */
export const rowId = (v) => (/^\d{1,9}$/.test(v) ? Number(v) : 0);

export const signedIn = (req, res, next) => {
  if (!req.user) fail(401, 'Sign in first.', 'signin');
  next();
};
/** Every account needs a handle and a password, however its owner signs in. */
export const ready = (u) => Boolean(u.handle && u.password_hash);
/** Signed in, with the profile set up. */
export const member = (req, res, next) => {
  if (!req.user) fail(401, 'Sign in first.', 'signin');
  if (!ready(req.user)) fail(403, 'Finish setting up your profile first.', 'onboarding');
  next();
};

/** State-changing requests must come from our own pages. Backs up the SameSite cookie. */
export const sameOrigin = (origin) => (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path === '/api/unsubscribe') return next();
  if (req.get('origin') !== origin) fail(403, `Request refused: open the site at ${origin}.`, 'origin');
  if (Number(req.get('content-length')) > 0 && !req.is('application/json')) fail(415, 'Send JSON.');
  next();
};

export const limiter = (config) => (minutes, limit, message, options = {}) => rateLimit({
  windowMs: minutes * 60e3, limit: limit * config.rateScale, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: (req) => (req.user ? `u${req.user.id}` : ipKeyGenerator(req.ip)),
  handler: (req, res) => res.status(429).json({ error: message, code: 'rate' }), ...options,
});
