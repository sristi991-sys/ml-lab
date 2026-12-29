import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Times are epoch milliseconds. Columns ending in _enc hold AES-256-GCM ciphertext.
// Each entry runs once, in order. Never edit one that has shipped: add another.
const MIGRATIONS = [`
CREATE TABLE users (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, handle TEXT, name TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '',
  institution TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '',
  email_enc BYTEA NOT NULL, email_idx TEXT NOT NULL UNIQUE, password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'user', tz TEXT NOT NULL DEFAULT 'UTC',
  rating INTEGER, max_rating INTEGER,
  mail_reminders INTEGER NOT NULL DEFAULT 1, mail_results INTEGER NOT NULL DEFAULT 1, mail_new INTEGER NOT NULL DEFAULT 0,
  notes_key TEXT, created_at BIGINT NOT NULL
);
CREATE UNIQUE INDEX users_handle ON users (lower(handle));
CREATE TABLE identities (
  provider TEXT NOT NULL, provider_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY (provider, provider_id), UNIQUE (user_id, provider)
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE, data TEXT NOT NULL, agent TEXT,
  created_at BIGINT NOT NULL, seen_at BIGINT NOT NULL, expires_at BIGINT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);
CREATE TABLE tokens (
  hash TEXT PRIMARY KEY, kind TEXT NOT NULL, email_idx TEXT NOT NULL, email_enc BYTEA NOT NULL,
  created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL
);
CREATE TABLE custom_problems (
  slug TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, title TEXT NOT NULL,
  difficulty TEXT NOT NULL, points INTEGER NOT NULL, statement TEXT NOT NULL, starter TEXT NOT NULL,
  fn TEXT NOT NULL, spec_enc BYTEA NOT NULL, created_at BIGINT NOT NULL
);
CREATE INDEX custom_problems_owner ON custom_problems (owner_id);
CREATE TABLE contests (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, title TEXT NOT NULL,
  description TEXT NOT NULL, starts_at BIGINT NOT NULL, ends_at BIGINT NOT NULL,
  scoring TEXT NOT NULL, rated INTEGER NOT NULL, private INTEGER NOT NULL, invite TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', finalized_at BIGINT, created_at BIGINT NOT NULL
);
CREATE INDEX contests_start ON contests (starts_at);
CREATE INDEX contests_owner ON contests (owner_id);
CREATE TABLE contest_problems (
  contest_id INTEGER NOT NULL REFERENCES contests ON DELETE CASCADE, slug TEXT NOT NULL, position INTEGER NOT NULL,
  points INTEGER NOT NULL, PRIMARY KEY (contest_id, slug)
);
CREATE INDEX contest_problems_slug ON contest_problems (slug);
CREATE TABLE registrations (
  contest_id INTEGER NOT NULL REFERENCES contests ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  at BIGINT NOT NULL, rank INTEGER, rating_before INTEGER, rating_after INTEGER, PRIMARY KEY (contest_id, user_id)
);
CREATE INDEX registrations_user ON registrations (user_id);
CREATE TABLE announcements (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, contest_id INTEGER NOT NULL REFERENCES contests ON DELETE CASCADE, body TEXT NOT NULL, at BIGINT NOT NULL
);
CREATE INDEX announcements_contest ON announcements (contest_id);
CREATE TABLE submissions (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, slug TEXT NOT NULL,
  contest_id INTEGER REFERENCES contests ON DELETE SET NULL, code_enc BYTEA NOT NULL, status TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0, passed INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  ms DOUBLE PRECISION, result TEXT, day TEXT NOT NULL, created_at BIGINT NOT NULL
);
CREATE INDEX submissions_user ON submissions (user_id, slug, created_at);
CREATE INDEX submissions_contest ON submissions (contest_id, created_at);
CREATE INDEX submissions_slug ON submissions (slug, status);
CREATE TABLE solves (
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, slug TEXT NOT NULL, points INTEGER NOT NULL,
  at BIGINT NOT NULL, PRIMARY KEY (user_id, slug)
);
CREATE TABLE reveals (
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, slug TEXT NOT NULL, at BIGINT NOT NULL,
  PRIMARY KEY (user_id, slug)
);
CREATE TABLE notes (
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, slug TEXT NOT NULL, ciphertext TEXT NOT NULL,
  updated_at BIGINT NOT NULL, PRIMARY KEY (user_id, slug)
);
CREATE TABLE mail_queue (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, dedupe TEXT NOT NULL UNIQUE, message_enc BYTEA, attempts INTEGER NOT NULL DEFAULT 0,
  next_at BIGINT NOT NULL, sent_at BIGINT, error TEXT
);
CREATE INDEX mail_queue_due ON mail_queue (next_at) WHERE sent_at IS NULL;
`,
// The Google or GitHub identity waiting for its owner to confirm by email.
'ALTER TABLE tokens ADD COLUMN identity_enc BYTEA'];

/** A real server, over TLS with the certificate checked unless the URL says sslmode=disable. */
async function server(url) {
  const { default: pg } = await import('pg');
  const u = new URL(url), mode = u.searchParams.get('sslmode');
  u.searchParams.delete('sslmode');
  u.searchParams.delete('channel_binding');
  const plain = mode === 'disable' || (!mode && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname));
  const pool = new pg.Pool({
    connectionString: u.href, ssl: plain ? false : { rejectUnauthorized: true }, max: 10, keepAlive: true,
    connectionTimeoutMillis: 15_000, query_timeout: 30_000, idleTimeoutMillis: 30_000,
    types: { getTypeParser: (oid, format) => (oid === 20 ? Number : pg.types.getTypeParser(oid, format)) }, // BIGINT as a number
  });
  pool.on('error', (e) => console.error('[db] idle connection lost:', e.message));
  const wrap = (c) => ({
    query: async (sql, args) => { const r = await c.query(sql, args); return { rows: r.rows, changes: r.rowCount }; },
    exec: (sql) => c.query(sql),
  });
  return {
    ...wrap(pool),
    async transaction(fn) {
      const c = await pool.connect();
      let broken;
      try {
        await c.query('BEGIN');
        const r = await fn(wrap(c));
        await c.query('COMMIT');
        return r;
      } catch (e) {
        await c.query('ROLLBACK').catch((e) => { broken = e; });
        throw e;
      } finally { c.release(broken); }
    },
    close: () => pool.end(),
  };
}

/** PostgreSQL inside this process, for development and tests. One process may use a folder at a time. */
async function embedded(dataDir) {
  const { PGlite } = await import('@electric-sql/pglite');
  let lock;
  if (dataDir) {
    mkdirSync(dataDir, { recursive: true });
    lock = path.join(dataDir, 'pg.lock');
    let pid = 0;
    try { pid = Number(readFileSync(lock, 'utf8')); process.kill(pid, 0); } catch { pid = 0; }
    if (pid && pid !== process.pid) throw new Error(`The local database is in use by process ${pid}. Stop the dev server first.`);
    writeFileSync(lock, String(process.pid));
  }
  const pg = await PGlite.create(dataDir ? path.join(dataDir, 'pg') : undefined);
  const wrap = (c) => ({
    query: async (sql, args) => { const r = await c.query(sql, args); return { rows: r.rows, changes: r.affectedRows ?? 0 }; },
    exec: (sql) => c.exec(sql),
  });
  return { ...wrap(pg), transaction: (fn) => pg.transaction((t) => fn(wrap(t))), close: async () => { await pg.close(); if (lock) rmSync(lock, { force: true }); } };
}

/** Uses `url` when given, else an embedded database in `dataDir`, else one in memory. */
export async function openDb({ url, dataDir } = {}) {
  const driver = url ? await server(url) : await embedded(dataDir);
  const current = new AsyncLocalStorage(); // queries made inside tx() join that transaction
  const cache = new Map();
  const numbered = (sql) => {
    if (!cache.has(sql)) { let i = 0; cache.set(sql, sql.replace(/\?/g, () => `$${++i}`)); }
    return cache.get(sql);
  };
  const query = (sql, args) => (current.getStore() ?? driver).query(numbered(sql), args);
  const db = {
    get: async (sql, ...a) => (await query(sql, a)).rows[0],
    all: async (sql, ...a) => (await query(sql, a)).rows,
    run: (sql, ...a) => query(sql, a),
    tx: (fn) => (current.getStore() ? fn() : driver.transaction((t) => current.run(t, fn))),
    close: () => driver.close(),
  };
  try {
    await driver.transaction(async (t) => {
      await t.query('SELECT pg_advisory_xact_lock(7301)', []); // two servers starting together take turns
      await t.exec('CREATE TABLE IF NOT EXISTS migrations (id INTEGER PRIMARY KEY, at BIGINT NOT NULL)');
      const done = (await t.query('SELECT COUNT(*) AS n FROM migrations', [])).rows[0].n;
      for (let i = done; i < MIGRATIONS.length; i++) {
        await t.exec(MIGRATIONS[i]);
        await t.query('INSERT INTO migrations VALUES ($1, $2)', [i + 1, Date.now()]);
      }
    });
  } catch (e) { await db.close().catch(() => {}); throw e; }
  return db;
}
