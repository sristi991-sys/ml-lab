import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { bank, dailySlug } from '../server/bank.js';
import { loadConfig } from '../server/config.js';
import { checkPassword, createVault, hashPassword } from '../server/crypto.js';
import { ratingChanges } from '../server/rating.js';
import { standings } from '../server/scoring.js';
import { addDays, localDay, streak } from '../server/streak.js';

const days = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));

test('streak: counts through yesterday until today is over', () => {
  const s = streak(days('2026-03-01', 3), '2026-03-04');
  assert.deepEqual([s.current, s.longest, s.today], [3, 3, false]);
  assert.equal(streak(days('2026-03-01', 3), '2026-03-05').current, 0);
  assert.equal(streak([], '2026-03-05').current, 0);
});
test('streak: a freeze earned after 7 days covers one missed day', () => {
  const s = streak([...days('2026-03-01', 7), '2026-03-09'], '2026-03-09');
  assert.deepEqual([s.current, s.freezes, s.frozen], [8, 0, ['2026-03-08']]);
  assert.equal(streak([...days('2026-03-01', 7), '2026-03-10'], '2026-03-10').current, 1);
});
test('streak: crosses months, years and leap days', () => {
  assert.equal(streak(days('2027-12-30', 4), '2028-01-02').current, 4);
  assert.equal(streak(days('2028-02-28', 3), '2028-03-01').current, 3);
});
test('days follow the user time zone', () => {
  const t = Date.parse('2026-05-01T20:00:00Z');
  assert.equal(localDay(t, 'Asia/Kolkata'), '2026-05-02');
  assert.equal(localDay(t, 'America/New_York'), '2026-05-01');
});

test('rating: winners gain, losers lose, and upsets move more', () => {
  const d = ratingChanges([{ rating: 1200, rank: 1 }, { rating: 1200, rank: 2 }, { rating: 1200, rank: 3 }]);
  assert.ok(d[0] > 0 && d[2] < 0 && Math.abs(d[0] + d[1] + d[2]) <= 2);
  const upset = ratingChanges([{ rating: 1200, rank: 1 }, { rating: 1800, rank: 2 }]);
  const expected = ratingChanges([{ rating: 1800, rank: 1 }, { rating: 1200, rank: 2 }]);
  assert.ok(upset[0] > expected[0]);
  assert.deepEqual(ratingChanges([{ rating: 1200, rank: 1 }]), [0]);
  const tie = ratingChanges([{ rating: 1200, rank: 1 }, { rating: 1200, rank: 1 }]);
  assert.equal(tie[0], tie[1]);
});

const T = Date.parse('2026-01-01T00:00:00Z');
const sub = (id, user_id, slug, min, score, status = score === 100 ? 'accepted' : 'wrong_answer') => ({ id, user_id, slug, status, score, created_at: T + min * 60e3 });
const base = { startsAt: T, problems: [{ slug: 'a', points: 100 }, { slug: 'b', points: 200 }], participants: [1, 2, 3].map((id) => ({ id, handle: 'u' + id })) };

test('standings: ICPC penalty counts earlier failures, not later or free ones', () => {
  const rows = standings({ ...base, scoring: 'icpc', submissions: [
    sub(1, 1, 'a', 5, 0), sub(2, 1, 'a', 8, 0, 'compile_error'), sub(3, 1, 'a', 10, 100), sub(4, 1, 'a', 30, 0), sub(5, 2, 'a', 15, 100), sub(6, 3, 'b', 1, 90)] });
  assert.deepEqual(rows.map((r) => [r.handle, r.score, r.penalty, r.rank]), [['u2', 100, 15, 1], ['u1', 100, 20, 2], ['u3', 0, 0, 3]]);
});
test('standings: partial scoring keeps the best result and shares ties', () => {
  const rows = standings({ ...base, scoring: 'partial', submissions: [sub(1, 1, 'b', 4, 50), sub(2, 1, 'b', 9, 25), sub(3, 2, 'a', 4, 100)] });
  assert.deepEqual(rows.map((r) => [r.score, r.penalty, r.rank]), [[100, 4, 1], [100, 4, 1], [0, 0, 3]]);
});

test('field encryption: round trip, bound to its column, detects tampering', () => {
  const v = createVault(randomBytes(32)), c = v.encrypt('héllo', 'email');
  assert.equal(v.decrypt(c, 'email'), 'héllo');
  assert.ok(!c.includes('llo'));
  assert.throws(() => v.decrypt(c, 'code'));
  c[c.length - 1] ^= 1;
  assert.throws(() => v.decrypt(c, 'email'));
  assert.equal(v.emailIndex(' A@x.test '), v.emailIndex('a@X.test'));
});
test('passwords: verify, reject, and no account', async () => {
  const h = await hashPassword('a long password');
  assert.equal(await checkPassword('a long password', h), true);
  assert.equal(await checkPassword('a long passwore', h), false);
  assert.equal(await checkPassword('anything', undefined), false);
});

test('production refuses unsafe settings', () => {
  const ok = { NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(40), DATA_KEY: randomBytes(32).toString('base64'), APP_URL: 'https://x.test', SANDBOX_DRIVER: 'docker', SMTP_HOST: 'smtp.x.test', DATABASE_URL: 'postgres://u:p@db.x.test/mllab' };
  assert.equal(loadConfig(ok).secure, true);
  for (const bad of [{ SANDBOX_DRIVER: 'local' }, { APP_URL: 'http://x.test' }, { SESSION_SECRET: 'short' }, { DATA_KEY: '' }, { SMTP_HOST: '' }, { DATABASE_URL: '' }]) assert.throws(() => loadConfig({ ...ok, ...bad }));
});
test('daily problem visits the whole bank before repeating', () => {
  const seen = new Set(days('2026-01-01', bank.size).map(dailySlug));
  assert.equal(seen.size, bank.size);
});
