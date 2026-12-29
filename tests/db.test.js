import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start } from './helpers.js';

let s;
before(async () => { s = await start(); });
after(() => s.stop());
const token = (hash) => ['INSERT INTO tokens (hash, kind, email_idx, email_enc, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', hash, 'verify', 'idx', Buffer.from([0, 255]), Date.now(), 1];
const count = async (like) => (await s.db.get('SELECT COUNT(*) n FROM tokens WHERE hash LIKE ?', like)).n;

test('a failed transaction leaves nothing behind, and others are not caught up in it', async () => {
  const bad = s.db.tx(async () => { await s.db.run(...token('bad1')); await new Promise((r) => setTimeout(r, 20)); throw new Error('stop'); });
  const good = s.db.tx(async () => { await s.db.run(...token('good1')); });
  await assert.rejects(bad, /stop/); await good;
  assert.equal(await count('bad%'), 0); assert.equal(await count('good%'), 1);
});

test('times come back as numbers and binary data intact', async () => {
  const now = Date.now();
  await s.db.run('INSERT INTO tokens (hash, kind, email_idx, email_enc, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', 'typed', 'verify', 'idx', Buffer.from([0, 1, 254, 255]), now, now);
  const r = await s.db.get("SELECT * FROM tokens WHERE hash = 'typed'");
  assert.strictEqual(r.created_at, now); assert.deepEqual([...r.email_enc], [0, 1, 254, 255]);
});

test('the same requests arriving together are recorded once', async () => {
  const [host, player] = [await s.join('racehost'), await s.join('racer')];
  const t = Date.now() + 3600e3;
  const { data } = await host.post('/api/contests', { title: 'Race test', description: '', startsAt: t, endsAt: t + 3600e3, scoring: 'icpc', rated: false, private: false, publish: true, problems: [{ slug: 'kmeans', points: 100 }] });
  const all = await Promise.all(Array.from({ length: 5 }, () => player.post(`/api/contests/${data.id}/register`)));
  assert.deepEqual(all.map((r) => r.status), [200, 200, 200, 200, 200]);
  assert.equal((await player.get(`/api/contests/${data.id}`)).data.participants, 1);
  await Promise.all([s.mailer.flush(), s.mailer.flush(), s.mailer.flush()]);
  assert.equal(s.mail.filter((m) => m.to === player.email && m.subject.startsWith("You're registered")).length, 1);
  const solves = await Promise.all([1, 2, 3].map(() => player.post('/api/problems/kmeans/submit', { code: 'good' })));
  assert.deepEqual(solves.map((r) => r.status), [200, 200, 200]);
  assert.equal((await s.db.get('SELECT COUNT(*) n FROM solves WHERE user_id = ?', player.id)).n, 1);
});

test('handles are unique whatever their case', async () => {
  await s.join('CaseTest');
  await assert.rejects(s.join('othercase', { handle: 'casetest' }), /taken/);
  assert.equal((await s.client().get('/api/users/CASETEST')).data.handle, 'CaseTest');
});

test('odd ids and characters get a clean answer, not a crash', async () => {
  const c = await s.join('oddities');
  for (const u of ['/api/contests/99999999999', '/api/contests/1.5', '/api/contests/x', '/api/submissions/-1', '/api/users/nobody']) assert.equal((await c.get(u)).status, 404, u);
  assert.equal((await c.get('/api/users/%00')).status, 400);
});
