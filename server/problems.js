import express from 'express';
import { z } from 'zod';
import { bank, dailySlug } from './bank.js';
import { fail, limiter, member, parse, rowId } from './http.js';
import { BusyError } from './judge.js';
import { localDay } from './streak.js';

const Code = z.string().min(1, 'Write some code first.').max(50_000, 'Submissions are limited to 50,000 characters.');
const Slug = z.string().regex(/^[a-z0-9-]{1,60}$/);

export function problems({ db, vault, config, judge }) {
  const router = express.Router();
  const limit = limiter(config);
  const now = () => Date.now();

  // ---- access rules, shared with contests ----
  const custom = (slug) => db.get('SELECT p.*, u.handle AS owner FROM custom_problems p JOIN users u ON u.id = p.owner_id WHERE p.slug = ?', slug);
  const contestsWith = (slug, user) => db.all(`SELECT c.*, EXISTS (SELECT 1 FROM registrations r WHERE r.contest_id = c.id AND r.user_id = ?) AS joined
    FROM contests c JOIN contest_problems p ON p.contest_id = c.id WHERE p.slug = ? AND c.status = 'published'`, user?.id ?? 0, slug);
  const shown = (p, mine) => ({ slug: p.slug, kind: 'custom', topic: 'Contest', title: p.title, difficulty: p.difficulty, points: p.points, order: 1000,
    summary: `Written by ${p.owner}`, statement: p.statement, starter: p.starter, mine });

  async function find(slug, user) {
    if (bank.has(slug)) return bank.get(slug);
    const p = await custom(slug);
    if (!p) return null;
    const mine = user?.id === p.owner_id;
    // A host's problem opens to others once a contest using it has started. Private contests: participants only.
    const open = mine || (await contestsWith(slug, user)).some((c) => c.starts_at <= now() && (c.joined || (!c.private && c.ends_at <= now())));
    return open ? shown(p, mine) : null;
  }
  const running = async (slug, user) => (await contestsWith(slug, user)).filter((c) => c.starts_at <= now() && c.ends_at > now());
  /** Solutions stay shut for everybody while a contest that uses the problem is running. */
  const contestLock = async (slug, user) => (await running(slug, user)).find((c) => c.owner_id !== user?.id);
  const competingIn = async (slug, user) => (await running(slug, user)).find((c) => c.joined);

  const card = (p, stats, mine) => ({ slug: p.slug, title: p.title, kind: p.kind, difficulty: p.difficulty, points: p.points, topic: p.topic, summary: p.summary,
    attempts: stats?.n ?? 0, accepted: stats?.ok ?? 0, state: mine });

  router.get('/problems', async (req, res) => {
    const stats = new Map((await db.all("SELECT slug, COUNT(*) n, COUNT(*) FILTER (WHERE status = 'accepted') ok FROM submissions WHERE status <> 'pending' GROUP BY slug")).map((r) => [r.slug, r]));
    const solved = new Set(req.user ? (await db.all('SELECT slug FROM solves WHERE user_id = ?', req.user.id)).map((r) => r.slug) : []);
    const tried = new Set(req.user ? (await db.all('SELECT DISTINCT slug FROM submissions WHERE user_id = ?', req.user.id)).map((r) => r.slug) : []);
    const past = (await db.all(`SELECT p.*, u.handle AS owner FROM custom_problems p JOIN users u ON u.id = p.owner_id WHERE EXISTS (SELECT 1 FROM contest_problems cp
      JOIN contests c ON c.id = cp.contest_id WHERE cp.slug = p.slug AND c.status = 'published' AND c.private = 0 AND c.ends_at <= ?) ORDER BY p.created_at DESC`, now())).map((p) => shown(p));
    const list = [...[...bank.values()].sort((a, b) => a.order - b.order), ...past]
      .map((p) => card(p, stats.get(p.slug), solved.has(p.slug) ? 'solved' : tried.has(p.slug) ? 'tried' : null));
    res.json({ problems: list, daily: dailySlug(localDay(now(), req.user?.tz ?? 'UTC')) });
  });

  router.get('/problems/:slug', async (req, res) => {
    const p = await find(req.params.slug, req.user) ?? fail(404, 'No such problem.');
    const me = req.user;
    const solve = me && await db.get('SELECT * FROM solves WHERE user_id = ? AND slug = ?', me.id, p.slug);
    const locked = await contestLock(p.slug, me), competing = await competingIn(p.slug, me);
    const { solution, explanation, ...rest } = p;
    res.json({ ...rest, solved: Boolean(solve), revealed: Boolean(me && await db.get('SELECT 1 FROM reveals WHERE user_id = ? AND slug = ?', me.id, p.slug)),
      solutionLocked: locked ? { id: locked.id, title: locked.title, endsAt: locked.ends_at } : null,
      competing: competing ? { id: competing.id, title: competing.title } : null });
  });

  router.post('/problems/:slug/solution', member, async (req, res) => {
    const p = await find(req.params.slug, req.user) ?? fail(404, 'No such problem.');
    if (await contestLock(p.slug, req.user)) fail(403, 'This problem is in a running contest. The solution opens when it ends.');
    if (!await db.get('SELECT 1 FROM solves WHERE user_id = ? AND slug = ?', req.user.id, p.slug) && !p.mine)
      await db.run('INSERT INTO reveals VALUES (?, ?, ?) ON CONFLICT DO NOTHING', req.user.id, p.slug, now());
    res.json({ solution: p.solution ?? (await spec(p.slug)).solution, explanation: p.explanation ?? null });
  });

  const spec = async (slug) => JSON.parse(vault.decrypt((await custom(slug)).spec_enc, 'problem'));
  const job = async (slug, code, mode) => (bank.has(slug) ? { slug, code, mode } : { custom: await spec(slug), code, mode });

  async function grade(j) {
    try { return await judge.grade(j); }
    catch (e) {
      if (e instanceof BusyError) fail(503, e.message, 'busy');
      console.error('[judge]', e.message);
      return { status: 'judge_error', score: 0, passed: 0, total: 0, message: 'The judge failed on our side. This attempt does not count.', tests: [] };
    }
  }

  /** Records and judges a submission. Used for practice and contests. */
  async function submit(user, slug, code, contest) {
    const at = now();
    const { id } = await db.get("INSERT INTO submissions (user_id, slug, contest_id, code_enc, status, day, created_at) VALUES (?, ?, ?, ?, 'pending', ?, ?) RETURNING id",
      user.id, slug, contest?.id ?? null, vault.encrypt(code, 'code'), localDay(at, user.tz), at);
    let r;
    try { r = await grade(await job(slug, code, 'submit')); }
    catch (e) { await db.run('DELETE FROM submissions WHERE id = ?', id); throw e; }
    await db.tx(async () => {
      await db.run('UPDATE submissions SET status = ?, score = ?, passed = ?, total = ?, ms = ?, result = ? WHERE id = ?', r.status, r.score, r.passed, r.total, r.ms ?? null, JSON.stringify(r), id);
      if (r.status === 'accepted') {
        const revealed = await db.get('SELECT 1 FROM reveals WHERE user_id = ? AND slug = ?', user.id, slug);
        const p = bank.get(slug) ?? await custom(slug);
        const points = revealed || p?.owner_id === user.id ? 0 : p?.points ?? 0;
        await db.run('INSERT INTO solves VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', user.id, slug, points, at);
      }
    });
    return { id, createdAt: at, ...r };
  }

  const runLimit = limit(1, 20, 'That is a lot of runs. Wait a minute.');
  const submitLimit = limit(1, 8, 'That is a lot of submissions. Wait a minute.');
  const practice = async (req) => {
    const p = await find(req.params.slug, req.user) ?? fail(404, 'No such problem.');
    const c = await competingIn(p.slug, req.user);
    if (c) fail(403, `You are competing in "${c.title}". Submit this problem from the contest.`, 'competing');
    return p;
  };
  router.post('/problems/:slug/run', member, runLimit, async (req, res) => {
    const p = await find(req.params.slug, req.user) ?? fail(404, 'No such problem.');
    res.json(await grade(await job(p.slug, parse(z.object({ code: Code }), req.body).code, 'run')));
  });
  router.post('/problems/:slug/submit', member, submitLimit, async (req, res) => {
    const p = await practice(req);
    res.json(await submit(req.user, p.slug, parse(z.object({ code: Code }), req.body).code));
  });

  router.get('/problems/:slug/submissions', member, async (req, res) => res.json(
    await db.all('SELECT id, status, score, passed, total, ms, created_at, contest_id FROM submissions WHERE user_id = ? AND slug = ? ORDER BY id DESC LIMIT 50', req.user.id, req.params.slug)));
  router.get('/submissions/:id', member, async (req, res) => {
    const s = await db.get('SELECT * FROM submissions WHERE id = ? AND user_id = ?', rowId(req.params.id), req.user.id) ?? fail(404, 'No such submission.');
    const c = s.contest_id && await db.get('SELECT ends_at FROM contests WHERE id = ?', s.contest_id);
    const result = JSON.parse(s.result || 'null');
    res.json({ id: s.id, slug: s.slug, code: vault.decrypt(s.code_enc, 'code'), createdAt: s.created_at, result: c && c.ends_at > now() ? quiet(result) : result });
  });

  // ---- private notes: the server stores ciphertext made in the browser and cannot read it ----
  const Cipher = z.string().max(200_000).regex(/^[A-Za-z0-9+/=.]+$/);
  router.get('/notes/:slug', member, async (req, res) => res.json({ key: JSON.parse(req.user.notes_key || 'null'),
    note: await db.get('SELECT ciphertext, updated_at AS "updatedAt" FROM notes WHERE user_id = ? AND slug = ?', req.user.id, req.params.slug) ?? null }));
  router.put('/notes-key', member, async (req, res) => {
    const b = parse(z.object({ salt: Cipher.max(64), check: Cipher.max(300), reset: z.boolean().default(false) }), req.body);
    if (req.user.notes_key && !b.reset) fail(409, 'A notes passphrase already exists.');
    await db.tx(async () => {
      await db.run('DELETE FROM notes WHERE user_id = ?', req.user.id);
      await db.run('UPDATE users SET notes_key = ? WHERE id = ?', JSON.stringify({ salt: b.salt, check: b.check }), req.user.id);
    });
    res.json({ ok: true });
  });
  router.put('/notes/:slug', member, async (req, res) => {
    const slug = parse(Slug, req.params.slug);
    await find(slug, req.user) ?? fail(404, 'No such problem.');
    const b = parse(z.object({ ciphertext: Cipher }), req.body);
    await db.run('INSERT INTO notes VALUES (?, ?, ?, ?) ON CONFLICT (user_id, slug) DO UPDATE SET ciphertext = excluded.ciphertext, updated_at = excluded.updated_at', req.user.id, slug, b.ciphertext, now());
    res.json({ ok: true });
  });

  // ---- visualizer: real autograd next to our hand-written gradients ----
  const Num = z.number().min(-50).max(50);
  const Net = z.object({ x: z.array(Num).length(2), y: Num, W1: z.array(z.array(Num).length(2)).length(2), b1: z.array(Num).length(2), W2: z.array(z.array(Num).length(1)).length(2), b2: z.array(Num).length(1) });
  router.post('/visual/autograd', limit(1, 10, 'Wait a minute before comparing again.'), async (req, res) => {
    const net = parse(Net, req.body);
    try { res.json(await judge.autograd(net)); }
    catch (e) { console.error('[autograd]', e.message); fail(503, 'PyTorch is not available right now.'); }
  });

  // ---- problems written by hosts ----
  const Draft = z.object({
    title: z.string().trim().min(3).max(80), difficulty: z.enum(['Easy', 'Medium', 'Hard']), points: z.number().int().min(10).max(1000),
    statement: z.string().trim().min(20).max(20_000), starter: z.string().max(10_000), solution: Code,
    fn: z.string().regex(/^[A-Za-z_]\w{0,60}$/, 'Use a valid Python function name.'), tol: z.number().min(1e-12).max(0.1), arrays: z.boolean(),
    cases: z.array(z.object({ name: z.string().trim().min(1).max(60), args: z.array(z.json()).max(10), sample: z.boolean() })).min(2, 'Add at least two tests.').max(20),
  }).refine((d) => d.cases.some((c) => c.sample), 'Mark at least one test as a sample.').refine((d) => d.cases.some((c) => !c.sample), 'Keep at least one test hidden.');
  router.get('/host/problems', member, async (req, res) => res.json(await db.all('SELECT slug, title, difficulty, points FROM custom_problems WHERE owner_id = ? ORDER BY created_at DESC', req.user.id)));
  router.post('/host/problems', member, limit(10, 20, 'Wait a few minutes before checking again.'), async (req, res) => {
    const d = parse(Draft, req.body);
    if (JSON.stringify(d.cases).length > 200_000) fail(400, 'The tests are too large. Keep them under 200 KB in total.');
    const s = { fn: d.fn, solution: d.solution, tol: d.tol, arrays: d.arrays, cases: d.cases };
    const r = await grade({ custom: s, code: d.solution, mode: 'submit' });
    if (r.status !== 'accepted') return res.status(422).json({ error: r.message || 'The reference solution does not pass its own tests.', code: 'solution' });
    if (d.starter.trim() && (await grade({ custom: s, code: d.starter, mode: 'submit' })).status === 'accepted') fail(422, 'The starter code already passes every test.');
    const slug = (d.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'problem') + '-' + Math.random().toString(36).slice(2, 7);
    await db.run('INSERT INTO custom_problems VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', slug, req.user.id, d.title, d.difficulty, d.points, d.statement, d.starter, d.fn, vault.encrypt(JSON.stringify(s), 'problem'), now());
    res.status(201).json({ slug, title: d.title, difficulty: d.difficulty, points: d.points });
  });

  return { router, submit, find, Code };
}

/** During a contest: the verdict and where it failed, without the diagnosis. */
export const quiet = (r) => r && ({ ...r, message: r.tests?.length ? null : r.message,
  tests: (r.tests ?? []).map((t, i) => (t.sample ? t : { name: `Hidden test ${i + 1}`, sample: false, status: t.status, ms: t.ms, message: null })) });
