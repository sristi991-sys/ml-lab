import express from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { bank } from './bank.js';
import { fail, limiter, member, parse, rowId } from './http.js';
import { quiet } from './problems.js';

export function contests({ db, config, jobs, problems }) {
  const router = express.Router();
  const limit = limiter(config);
  const now = () => Date.now();
  const canRate = (u) => u && ['organizer', 'admin'].includes(u.role);

  const Body = z.object({
    title: z.string().trim().min(4).max(80), description: z.string().trim().max(10_000), startsAt: z.number().int(), endsAt: z.number().int(),
    scoring: z.enum(['icpc', 'partial']), rated: z.boolean(), private: z.boolean(), publish: z.boolean(),
    problems: z.array(z.object({ slug: z.string().max(60), points: z.number().int().min(1).max(10_000) })).max(12),
  });
  const phase = (c) => (c.status !== 'published' ? c.status : now() < c.starts_at ? 'upcoming' : now() < c.ends_at ? 'running' : 'ended');
  // Takes the viewer's id first: `joined` says whether they are registered.
  const CONTEST = `SELECT c.*, u.handle AS host, (SELECT COUNT(*) FROM registrations r WHERE r.contest_id = c.id) AS participants,
    EXISTS (SELECT 1 FROM registrations r WHERE r.contest_id = c.id AND r.user_id = ?) AS joined FROM contests c JOIN users u ON u.id = c.owner_id`;
  const load = (req) => db.get(`${CONTEST} WHERE c.id = ?`, req.user?.id ?? 0, rowId(req.params.id));
  const registration = (c, u) => u && db.get('SELECT * FROM registrations WHERE contest_id = ? AND user_id = ?', c.id, u.id);

  /** Drafts belong to the host. Private contests need registration or the invite code. */
  async function visible(req) {
    const c = await load(req) ?? fail(404, 'No such contest.');
    const mine = req.user?.id === c.owner_id, reg = await registration(c, req.user);
    if (!mine && c.status === 'draft') fail(404, 'No such contest.');
    if (!mine && c.private && !reg && req.query.invite !== c.invite) fail(404, 'No such contest.');
    return { c, mine, reg };
  }
  const owned = async (req) => {
    const { c, mine } = await visible(req);
    if (!mine) fail(403, 'Only the host can do that.');
    return c;
  };
  const summary = (c, u) => ({ id: c.id, title: c.title, host: c.host, startsAt: c.starts_at, endsAt: c.ends_at, scoring: c.scoring, rated: Boolean(c.rated), private: Boolean(c.private),
    phase: phase(c), participants: c.participants, registered: c.joined, mine: c.owner_id === u?.id });

  async function check(req, b, existing) {
    if (b.rated && !canRate(req.user) && !existing?.rated) fail(403, 'Only approved organizers can host rated contests.');
    if (b.endsAt - b.startsAt < 10 * 60e3) fail(400, 'A contest runs for at least 10 minutes.');
    if (b.endsAt - b.startsAt > 14 * 864e5) fail(400, 'A contest runs for at most 14 days.');
    if (b.publish && !b.problems.length) fail(400, 'Add at least one problem before publishing.');
    if (new Set(b.problems.map((p) => p.slug)).size !== b.problems.length) fail(400, 'The same problem was added twice.');
    for (const p of b.problems) {
      const f = await problems.find(p.slug, req.user);
      if (!f || !(bank.has(p.slug) || f.mine)) fail(400, `You cannot use the problem "${p.slug}".`);
    }
  }
  async function saveProblems(id, list) {
    await db.run('DELETE FROM contest_problems WHERE contest_id = ?', id);
    for (const [i, p] of list.entries()) await db.run('INSERT INTO contest_problems VALUES (?, ?, ?, ?)', id, p.slug, i, p.points);
  }

  router.get('/contests', async (req, res) => {
    const id = req.user?.id ?? 0;
    const rows = await db.all(`${CONTEST} WHERE (c.status = 'published' AND c.private = 0) OR c.owner_id = ?
      OR (c.status <> 'draft' AND EXISTS (SELECT 1 FROM registrations r WHERE r.contest_id = c.id AND r.user_id = ?)) ORDER BY c.starts_at DESC LIMIT 200`, id, id, id);
    res.json({ contests: rows.map((c) => summary(c, req.user)), canRate: Boolean(canRate(req.user)) });
  });

  router.post('/contests', member, limit(60, 20, 'You have created a lot of contests. Try again later.'), async (req, res) => {
    const b = parse(Body, req.body);
    await check(req, b);
    if (b.startsAt < now() - 60e3) fail(400, 'Choose a start time in the future.');
    const id = await db.tx(async () => {
      const { id } = await db.get('INSERT INTO contests (owner_id, title, description, starts_at, ends_at, scoring, rated, private, invite, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
        req.user.id, b.title, b.description, b.startsAt, b.endsAt, b.scoring, +b.rated, +b.private, randomBytes(9).toString('base64url'), b.publish ? 'published' : 'draft', now());
      await saveProblems(id, b.problems);
      if (b.publish) await jobs.published(await db.get('SELECT * FROM contests WHERE id = ?', id));
      return id;
    });
    res.status(201).json({ id });
  });

  router.put('/contests/:id', member, async (req, res) => {
    const c = await owned(req), b = parse(Body, req.body), started = c.status === 'published' && c.starts_at <= now();
    if (c.status === 'cancelled') fail(409, 'This contest was cancelled.');
    if (started) {
      // Once people are competing, only the text and a later end may change.
      if (c.ends_at <= now()) fail(409, 'This contest is over.');
      if (b.endsAt < c.ends_at) fail(400, 'A running contest can be extended, not shortened.');
      if (b.endsAt - c.starts_at > 14 * 864e5) fail(400, 'A contest runs for at most 14 days.');
      Object.assign(b, { startsAt: c.starts_at, scoring: c.scoring, rated: Boolean(c.rated), private: Boolean(c.private), publish: true });
    } else {
      await check(req, b, c);
      if (c.status === 'published' && !b.publish) fail(400, 'A published contest cannot return to draft. Cancel it instead.');
      if (b.startsAt < now()) fail(400, 'Choose a start time in the future.');
    }
    await db.tx(async () => {
      await db.run('UPDATE contests SET title = ?, description = ?, starts_at = ?, ends_at = ?, scoring = ?, rated = ?, private = ?, status = ? WHERE id = ?',
        b.title, b.description, b.startsAt, b.endsAt, b.scoring, +b.rated, +b.private, b.publish ? 'published' : 'draft', c.id);
      if (!started) await saveProblems(c.id, b.problems);
      const fresh = await db.get('SELECT * FROM contests WHERE id = ?', c.id);
      if (c.status === 'draft' && b.publish) await jobs.published(fresh);
      else if (c.status === 'published' && (c.starts_at !== b.startsAt || c.ends_at !== b.endsAt)) await jobs.changed(fresh, c);
    });
    res.json({ id: c.id });
  });

  router.post('/contests/:id/cancel', member, async (req, res) => {
    const c = await owned(req);
    if (c.status === 'cancelled' || (c.status === 'published' && c.ends_at <= now())) fail(409, 'This contest is already over.');
    await db.tx(async () => {
      await db.run("UPDATE contests SET status = 'cancelled' WHERE id = ?", c.id);
      if (c.status === 'published') await jobs.cancelled(c);
    });
    res.json({ ok: true });
  });

  router.get('/contests/:id', async (req, res) => {
    const { c, mine, reg } = await visible(req);
    const ph = phase(c), started = ph === 'running' || ph === 'ended';
    const showProblems = mine || ph === 'ended' || (ph === 'running' && reg);
    const rows = await db.all('SELECT slug, points FROM contest_problems WHERE contest_id = ? ORDER BY position', c.id);
    const me = reg && started ? (await jobs.table(c)).find((r) => r.id === req.user.id) : null;
    const list = [];
    if (showProblems) for (const [i, p] of rows.entries()) {
      const f = await problems.find(p.slug, req.user);
      list.push({ ...p, title: f?.title ?? 'Problem', difficulty: f?.difficulty, result: me?.results[i] ?? null });
    }
    res.json({
      ...summary(c, req.user), description: c.description, problemCount: rows.length, invite: mine ? c.invite : undefined, now: now(),
      problems: showProblems ? list : null,
      announcements: await db.all('SELECT body, at FROM announcements WHERE contest_id = ? ORDER BY at DESC', c.id),
      result: reg?.rank ? { rank: reg.rank, before: reg.rating_before, after: reg.rating_after } : null, finalized: Boolean(c.finalized_at),
    });
  });

  router.post('/contests/:id/register', member, async (req, res) => {
    const { c, mine, reg } = await visible(req);
    if (mine) fail(400, 'Hosts know the problems, so they cannot compete in their own contest.');
    if (!['upcoming', 'running'].includes(phase(c))) fail(409, 'Registration is closed.');
    if (!reg) await db.tx(async () => {
      const added = await db.run('INSERT INTO registrations (contest_id, user_id, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', c.id, req.user.id, now());
      if (added.changes) await jobs.confirm(req.user, c);
    });
    res.json({ ok: true });
  });
  router.delete('/contests/:id/register', member, async (req, res) => {
    const { c, reg } = await visible(req);
    if (phase(c) !== 'upcoming') fail(409, 'You can only withdraw before the contest starts.');
    if (reg) await db.run('DELETE FROM registrations WHERE contest_id = ? AND user_id = ?', c.id, req.user.id);
    res.json({ ok: true });
  });

  router.get('/contests/:id/standings', async (req, res) => {
    const { c } = await visible(req);
    if (!['running', 'ended'].includes(phase(c))) return res.json({ rows: [] });
    const final = new Map((await db.all('SELECT user_id, rating_before b, rating_after a FROM registrations WHERE contest_id = ? AND rating_after IS NOT NULL', c.id)).map((r) => [r.user_id, r]));
    const rows = (await jobs.table(c)).map(({ id, name, ...r }) => ({ ...r, me: id === req.user?.id, change: final.has(id) ? final.get(id).a - final.get(id).b : null }));
    res.json({ rows: rows.slice(0, 500), total: rows.length });
  });
  router.get('/contests/:id/standings.csv', member, async (req, res) => {
    const c = await owned(req);
    const { n } = await db.get('SELECT COUNT(*) n FROM contest_problems WHERE contest_id = ?', c.id);
    const rows = phase(c) === 'upcoming' ? [] : await jobs.table(c);
    const lines = [['rank', 'handle', 'score', 'penalty_minutes', ...Array.from({ length: n }, (_, i) => `problem_${i + 1}`)],
      ...rows.map((r) => [r.rank, r.handle, r.score, r.penalty, ...r.results.map((x) => x?.points ?? '')])];
    res.type('text/csv').attachment(`contest-${c.id}-standings.csv`).send(lines.map((l) => l.join(',')).join('\r\n'));
  });

  router.post('/contests/:id/announcements', member, limit(10, 10, 'Wait before posting again.'), async (req, res) => {
    const c = await owned(req), { body } = parse(z.object({ body: z.string().trim().min(1).max(1000) }), req.body);
    await db.run('INSERT INTO announcements (contest_id, body, at) VALUES (?, ?, ?)', c.id, body, now());
    res.status(201).json({ ok: true });
  });

  router.post('/contests/:id/submit/:slug', member, limit(1, 8, 'That is a lot of submissions. Wait a minute.'), async (req, res) => {
    const { c, reg } = await visible(req);
    if (!reg) fail(403, 'Register for the contest first.');
    if (phase(c) !== 'running') fail(409, 'The contest is not running.');
    if (!await db.get('SELECT 1 FROM contest_problems WHERE contest_id = ? AND slug = ?', c.id, req.params.slug)) fail(404, 'That problem is not in this contest.');
    const { code } = parse(z.object({ code: problems.Code }), req.body);
    res.json(quiet(await problems.submit(req.user, req.params.slug, code, c)));
  });

  return router;
}
