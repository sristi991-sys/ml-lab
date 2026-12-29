import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start } from './helpers.js';

let s, host, ann, bob;
const MIN = 60e3, HOUR = 3600e3;
before(async () => {
  s = await start();
  [host, ann, bob] = [await s.join('host'), await s.join('ann'), await s.join('bob')];
  await s.db.run("UPDATE users SET role = 'organizer' WHERE handle = 'host'");
});
after(() => s.stop());

const body = (o = {}) => ({ title: 'Winter Cup', description: 'Rules', startsAt: Date.now() + 48 * HOUR, endsAt: Date.now() + 50 * HOUR, scoring: 'partial', rated: false, private: false, publish: true,
  problems: [{ slug: 'kmeans', points: 100 }, { slug: 'attention', points: 200 }], ...o });
const create = async (o) => { const r = await host.post('/api/contests', body(o)); assert.equal(r.status, 201, JSON.stringify(r.data)); return r.data.id; };
const shift = (id, start, end) => s.db.run('UPDATE contests SET starts_at = ?, ends_at = ? WHERE id = ?', Date.now() + start, Date.now() + end, id);
const mails = async (to, subject) => { await s.jobs.tick(); return s.mail.filter((m) => m.to === to.email && m.subject.startsWith(subject)); };

test('register, confirmation with calendar file, reminders once each', async () => {
  const id = await create();
  assert.equal((await ann.post(`/api/contests/${id}/register`)).status, 200);
  await ann.post(`/api/contests/${id}/register`);
  const [m, ...more] = await mails(ann, "You're registered: Winter Cup");
  assert.equal(more.length, 0);
  assert.match(m.icalEvent.content, /BEGIN:VEVENT[\s\S]*DTSTART:\d{8}T\d{6}Z/);
  assert.match(m.text, /Asia\/Kolkata/);
  assert.equal((await mails(ann, 'Starts in')).length, 0, 'too early');

  await s.db.run('UPDATE registrations SET at = ? WHERE contest_id = ?', Date.now() - 72 * HOUR, id);
  await shift(id, 23 * HOUR, 25 * HOUR);
  assert.equal((await mails(ann, 'Starts in about')).length, 1);
  assert.equal((await mails(ann, 'Starts in about')).length, 1, 'not repeated');
  await shift(id, 50 * MIN, 3 * HOUR);
  assert.equal((await mails(ann, 'Starts in 50 minutes')).length, 1);
  assert.equal((await mails(bob, 'Starts in')).length, 0, 'bob did not register');

  const link = s.mail.findLast((m) => m.subject.startsWith('Starts in')).headers['List-Unsubscribe'].slice(1, -1);
  assert.equal((await s.client().get(link)).status, 200);
  assert.equal((await s.db.get("SELECT mail_reminders r FROM users WHERE handle = 'ann'")).r, 1, 'opening the link is not enough');
  assert.equal((await s.client().post(link.replace(/s=./, 's=~'))).status, 400);
  await s.client().post(link);
  assert.equal((await s.db.get("SELECT mail_reminders r FROM users WHERE handle = 'ann'")).r, 0);
  await s.db.run('UPDATE users SET mail_reminders = 1');
});

test('moving and cancelling a contest emails everyone registered', async () => {
  const id = await create({ title: 'Moving Cup' });
  await ann.post(`/api/contests/${id}/register`);
  assert.equal((await host.put(`/api/contests/${id}`, body({ title: 'Moving Cup', startsAt: Date.now() + 60 * HOUR, endsAt: Date.now() + 61 * HOUR }))).status, 200);
  assert.equal((await mails(ann, 'New time: Moving Cup')).length, 1);
  await host.post(`/api/contests/${id}/cancel`);
  const [m] = await mails(ann, 'Cancelled: Moving Cup');
  assert.equal(m.icalEvent.method, 'CANCEL');
});

test('new contest emails are opt-in and skip private contests', async () => {
  await s.db.run("UPDATE users SET mail_new = 1 WHERE handle = 'bob'");
  await create({ title: 'Loud Cup' }); await create({ title: 'Quiet Cup', private: true });
  assert.equal((await mails(bob, 'New contest: Loud Cup')).length, 1);
  assert.equal((await mails(bob, 'New contest: Quiet Cup')).length, 0);
  assert.equal((await mails(ann, 'New contest')).length, 0);
});

test('a rated contest from start to results', async () => {
  const id = await create({ title: 'Rated Cup', rated: true });
  await ann.post(`/api/contests/${id}/register`); await bob.post(`/api/contests/${id}/register`);
  assert.equal((await host.post(`/api/contests/${id}/register`)).status, 400, 'hosts cannot compete');
  assert.equal((await ann.get(`/api/contests/${id}`)).data.problems, null, 'problems are hidden before the start');
  assert.equal((await ann.post(`/api/contests/${id}/submit/kmeans`, { code: 'good' })).status, 409);

  await shift(id, -10 * MIN, HOUR);
  assert.equal((await ann.get(`/api/contests/${id}`)).data.problems.length, 2);
  assert.equal((await s.client().get(`/api/contests/${id}`)).data.problems, null);
  const wrong = await ann.post(`/api/contests/${id}/submit/kmeans`, { code: 'half' });
  assert.equal(wrong.data.score, 50);
  assert.ok(!JSON.stringify(wrong.data).includes('secret diagnosis'));
  const old = await ann.get(`/api/submissions/${wrong.data.id}`);
  assert.ok(!JSON.stringify(old.data).includes('secret diagnosis'), 'history must not reveal it either');
  assert.equal((await ann.post('/api/problems/kmeans/submit', { code: 'good' })).status, 403, 'no free tries through practice');
  assert.equal((await ann.post('/api/problems/kmeans/solution')).status, 403, 'solution is locked');
  await ann.post(`/api/contests/${id}/submit/kmeans`, { code: 'good' });
  await bob.post(`/api/contests/${id}/submit/kmeans`, { code: 'half' });
  const table = (await bob.get(`/api/contests/${id}/standings`)).data.rows;
  assert.deepEqual(table.map((r) => [r.handle, r.score, r.rank]), [['ann', 100, 1], ['bob', 50, 2]]);
  assert.equal((await host.put(`/api/contests/${id}`, body({ endsAt: Date.now() + 10 * MIN }))).status, 400, 'cannot be shortened');

  await shift(id, -2 * HOUR, -10 * MIN);
  await s.db.run('UPDATE submissions SET created_at = created_at - ? WHERE contest_id = ?', HOUR, id);
  assert.equal((await ann.post(`/api/contests/${id}/submit/kmeans`, { code: 'good' })).status, 409);
  assert.match((await mails(ann, 'Results: Rated Cup'))[0].text, /placed 1 of 2/);
  await s.jobs.tick();
  assert.equal((await mails(ann, 'Results: Rated Cup')).length, 1);
  const [a, b] = await Promise.all(["ann", "bob"].map(async (h) => (await s.db.get('SELECT rating FROM users WHERE handle = ?', h)).rating));
  assert.ok(a > 1200 && b < 1200, `${a} ${b}`);
  assert.equal((await ann.post('/api/problems/kmeans/solution')).status, 200, 'open afterwards');
  const csv = await host.get(`/api/contests/${id}/standings.csv`);
  assert.match(csv.data, /^rank,handle,score/);
  assert.equal((await ann.get(`/api/contests/${id}/standings.csv`)).status, 403);
});

test('permissions: drafts, private contests, rated hosting, other hosts', async () => {
  const draft = await create({ title: 'Draft Cup', publish: false });
  assert.equal((await ann.get(`/api/contests/${draft}`)).status, 404);
  const secret = await create({ title: 'Secret Cup', private: true });
  assert.equal((await ann.get(`/api/contests/${secret}`)).status, 404);
  assert.equal((await ann.post(`/api/contests/${secret}/register`)).status, 404);
  assert.ok(!JSON.stringify((await ann.get('/api/contests')).data).includes('Secret Cup'));
  const { invite } = (await host.get(`/api/contests/${secret}`)).data;
  assert.equal((await ann.post(`/api/contests/${secret}/register?invite=${invite}`)).status, 200);
  assert.equal((await ann.get(`/api/contests/${secret}`)).data.invite, undefined);
  assert.equal((await ann.post('/api/contests', body({ rated: true }))).status, 403);
  assert.equal((await ann.post('/api/contests', body())).status, 201, 'anyone can host unrated');
  assert.equal((await ann.put(`/api/contests/${secret}`, body())).status, 403);
  assert.equal((await ann.post(`/api/contests/${secret}/cancel`)).status, 403);
});

test('host problems stay secret until their contest starts', async () => {
  const p = { title: 'Row means', difficulty: 'Easy', points: 100, statement: 'Return the mean of every row of X.', starter: 'def f(X): pass', solution: 'good', fn: 'f', tol: 1e-6, arrays: true,
    cases: [{ name: 'one', args: [[[1, 2]]], sample: true }, { name: 'two', args: [[[3, 4]]], sample: false }] };
  assert.equal((await host.post('/api/host/problems', { ...p, solution: 'broken' })).status, 422);
  const { slug } = (await host.post('/api/host/problems', p)).data;
  assert.equal((await ann.post('/api/contests', body({ problems: [{ slug, points: 1 }] }))).status, 400, 'not their problem');
  const id = await create({ title: 'Custom Cup', problems: [{ slug, points: 100 }] });
  await ann.post(`/api/contests/${id}/register`);
  assert.equal((await ann.get(`/api/problems/${slug}`)).status, 404);
  await shift(id, -MIN, HOUR);
  assert.equal((await ann.get(`/api/problems/${slug}`)).status, 200);
  assert.ok(!('solution' in (await ann.get(`/api/problems/${slug}`)).data));
  assert.equal((await s.client().get(`/api/problems/${slug}`)).status, 404, 'participants only while running');
  await shift(id, -HOUR, -MIN);
  assert.equal((await s.client().get(`/api/problems/${slug}`)).status, 200, 'practice afterwards');
});

test('points, reveals, streak and submission privacy', async () => {
  const c = await s.join('solver');
  assert.equal((await s.client().post('/api/problems/backprop/submit', { code: 'good' })).status, 401);
  const r = await c.post('/api/problems/backprop/submit', { code: 'good' });
  await c.post('/api/problems/linear-regression/solution');
  await c.post('/api/problems/linear-regression/submit', { code: 'good' });
  const u = (await s.client().get('/api/users/solver')).data;
  assert.equal(u.points, 250, 'no points after opening the solution');
  assert.equal(u.solved.length, 2);
  assert.equal(u.streak.current, 1);
  assert.equal((await ann.get(`/api/submissions/${r.data.id}`)).status, 404);
  assert.ok(!('solution' in (await c.get('/api/problems/backprop')).data));
});
