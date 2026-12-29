import session from 'express-session';
import { sha256 } from './crypto.js';

export const SESSION_TTL = 14 * 864e5;

/** Session ids are stored hashed, so a leaked database does not hand out live sessions. */
class SqliteStore extends session.Store {
  constructor(db) { super(); this.db = db; }
  get(sid, cb) {
    try {
      const r = this.db.get('SELECT data FROM sessions WHERE id = ? AND expires_at > ?', sha256(sid), Date.now());
      cb(null, r ? JSON.parse(r.data) : null);
    } catch (e) { cb(e); }
  }
  set(sid, data, cb = () => {}) {
    try {
      const t = Date.now(), user = data.passport?.user ?? null;
      this.db.run(`INSERT INTO sessions (id, user_id, data, agent, created_at, seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET user_id = excluded.user_id, data = excluded.data, seen_at = excluded.seen_at, expires_at = excluded.expires_at`,
        sha256(sid), user, JSON.stringify(data), data.agent ?? null, t, t, t + (user ? SESSION_TTL : 15 * 60e3));
      cb(null);
    } catch (e) { cb(e); }
  }
  touch(sid, data, cb = () => {}) {
    try {
      const t = Date.now();
      if (data.passport?.user) this.db.run('UPDATE sessions SET seen_at = ?, expires_at = ? WHERE id = ? AND seen_at < ?', t, t + SESSION_TTL, sha256(sid), t - 3600e3);
      cb(null);
    } catch (e) { cb(e); }
  }
  destroy(sid, cb = () => {}) {
    try { this.db.run('DELETE FROM sessions WHERE id = ?', sha256(sid)); cb(null); } catch (e) { cb(e); }
  }
}

export const sessions = (db, config) => session({
  store: new SqliteStore(db), secret: config.sessionSecret, resave: false, saveUninitialized: false, rolling: true,
  name: config.secure ? '__Host-sid' : 'sid',
  cookie: { httpOnly: true, secure: config.secure, sameSite: 'lax', path: '/', maxAge: SESSION_TTL },
});
