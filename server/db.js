import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Times are epoch milliseconds. Columns ending in _enc hold AES-256-GCM ciphertext.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, handle TEXT UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '',
  institution TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '',
  email_enc BLOB NOT NULL, email_idx TEXT NOT NULL UNIQUE, password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'user', tz TEXT NOT NULL DEFAULT 'UTC',
  rating INTEGER, max_rating INTEGER,
  mail_reminders INTEGER NOT NULL DEFAULT 1, mail_results INTEGER NOT NULL DEFAULT 1, mail_new INTEGER NOT NULL DEFAULT 0,
  notes_key TEXT, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS identities (
  provider TEXT NOT NULL, provider_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY (provider, provider_id), UNIQUE (user_id, provider)
) STRICT;
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE, data TEXT NOT NULL, agent TEXT,
  created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS tokens (
  hash TEXT PRIMARY KEY, kind TEXT NOT NULL, email_idx TEXT NOT NULL, email_enc BLOB NOT NULL,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS custom_problems (
  slug TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, title TEXT NOT NULL,
  difficulty TEXT NOT NULL, points INTEGER NOT NULL, statement TEXT NOT NULL, starter TEXT NOT NULL,
  fn TEXT NOT NULL, spec_enc BLOB NOT NULL, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, slug TEXT NOT NULL,
  contest_id INTEGER REFERENCES contests ON DELETE SET NULL, code_enc BLOB NOT NULL, status TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0, passed INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  ms REAL, result TEXT, day TEXT NOT NULL, created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS submissions_user ON submissions(user_id, slug, created_at);
CREATE INDEX IF NOT EXISTS submissions_contest ON submissions(contest_id, created_at);
CREATE INDEX IF NOT EXISTS submissions_slug ON submissions(slug, status);
CREATE TABLE IF NOT EXISTS solves (
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, slug TEXT NOT NULL, points INTEGER NOT NULL,
  at INTEGER NOT NULL, PRIMARY KEY (user_id, slug)
) STRICT;
CREATE TABLE IF NOT EXISTS reveals (
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, slug TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (user_id, slug)
) STRICT;
CREATE TABLE IF NOT EXISTS notes (
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, slug TEXT NOT NULL, ciphertext TEXT NOT NULL,
  updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, slug)
) STRICT;
CREATE TABLE IF NOT EXISTS contests (
  id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, title TEXT NOT NULL,
  description TEXT NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
  scoring TEXT NOT NULL, rated INTEGER NOT NULL, private INTEGER NOT NULL, invite TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', finalized_at INTEGER, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS contest_problems (
  contest_id INTEGER NOT NULL REFERENCES contests ON DELETE CASCADE, slug TEXT NOT NULL, position INTEGER NOT NULL,
  points INTEGER NOT NULL, PRIMARY KEY (contest_id, slug)
) STRICT;
CREATE TABLE IF NOT EXISTS registrations (
  contest_id INTEGER NOT NULL REFERENCES contests ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  at INTEGER NOT NULL, rank INTEGER, rating_before INTEGER, rating_after INTEGER, PRIMARY KEY (contest_id, user_id)
) STRICT;
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY, contest_id INTEGER NOT NULL REFERENCES contests ON DELETE CASCADE, body TEXT NOT NULL, at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS mail_queue (
  id INTEGER PRIMARY KEY, dedupe TEXT NOT NULL UNIQUE, message_enc BLOB, attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL, sent_at INTEGER, error TEXT
) STRICT;
`;

export function openDb(dataDir) {
  let file = ':memory:';
  if (dataDir) {
    mkdirSync(dataDir, { recursive: true });
    file = path.join(dataDir, 'mllab.sqlite');
  }
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
  raw.exec(SCHEMA);
  const cache = new Map();
  const prep = (sql) => cache.get(sql) ?? cache.set(sql, raw.prepare(sql)).get(sql);
  return {
    raw,
    get: (sql, ...a) => prep(sql).get(...a),
    all: (sql, ...a) => prep(sql).all(...a),
    run: (sql, ...a) => prep(sql).run(...a),
    tx(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close: () => raw.close(),
  };
}
