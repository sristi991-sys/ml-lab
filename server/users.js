import express from 'express';
import { z } from 'zod';
import { bank, dailySlug } from './bank.js';
import { fail, member, parse } from './http.js';
import { title } from './rating.js';
import { addDays, localDay, streak } from './streak.js';

export function users({ db, vault }) {
  const router = express.Router();
  const acceptedDays = (id) => db.all("SELECT DISTINCT day FROM submissions WHERE user_id = ? AND status = 'accepted'", id).map((r) => r.day);
  const points = (id) => db.get('SELECT COALESCE(SUM(points), 0) p, COUNT(*) n FROM solves WHERE user_id = ?', id);

  router.get('/me', (req, res) => {
    const u = req.user;
    if (!u) return res.json(null);
    const today = localDay(Date.now(), u.tz);
    res.json({ handle: u.handle, name: u.name, role: u.role, tz: u.tz, rating: u.rating, title: title(u.rating), hasPassword: Boolean(u.password_hash),
      viaProvider: Boolean(db.get('SELECT 1 FROM identities WHERE user_id = ?', u.id)), streak: streak(acceptedDays(u.id), today), points: points(u.id).p, daily: dailySlug(today) });
  });
  router.get('/me/settings', member, (req, res) => {
    const u = req.user;
    res.json({ name: u.name, bio: u.bio, institution: u.institution, website: u.website, tz: u.tz, mail: { reminders: Boolean(u.mail_reminders), results: Boolean(u.mail_results), new: Boolean(u.mail_new) } });
  });
  router.put('/me/settings', member, (req, res) => {
    const b = parse(z.object({ name: z.string().trim().max(60), bio: z.string().trim().max(280), institution: z.string().trim().max(80),
      website: z.union([z.literal(''), z.url({ protocol: /^https?$/, message: 'Enter a full address starting with https://' }).max(200)]), tz: z.string().max(64).refine((v) => { try { Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; } }, 'Unknown time zone.'),
      mail: z.object({ reminders: z.boolean(), results: z.boolean(), new: z.boolean() }) }), req.body);
    db.run('UPDATE users SET name = ?, bio = ?, institution = ?, website = ?, tz = ?, mail_reminders = ?, mail_results = ?, mail_new = ? WHERE id = ?',
      b.name, b.bio, b.institution, b.website, b.tz, +b.mail.reminders, +b.mail.results, +b.mail.new, req.user.id);
    res.json({ ok: true });
  });

  router.get('/users/:handle', (req, res) => {
    const u = db.get('SELECT * FROM users WHERE handle = ?', req.params.handle) ?? fail(404, 'No such user.');
    const today = localDay(Date.now(), u.tz), from = addDays(today, -370);
    const solved = db.all('SELECT slug, points, at FROM solves WHERE user_id = ? ORDER BY at DESC', u.id).map((s) => {
      const p = bank.get(s.slug) ?? db.get('SELECT title, difficulty FROM custom_problems WHERE slug = ?', s.slug);
      return p && { slug: s.slug, title: p.title, difficulty: p.difficulty, kind: p.kind ?? 'custom', points: s.points, at: s.at };
    }).filter(Boolean)
      // Problems from private or running contests are not listed by name.
      .filter((s) => bank.has(s.slug) || db.get("SELECT 1 FROM contest_problems p JOIN contests c ON c.id = p.contest_id WHERE p.slug = ? AND c.private = 0 AND c.status = 'published' AND c.ends_at <= ?", s.slug, Date.now()));
    const { p } = points(u.id);
    const totals = db.get("SELECT COUNT(*) n, SUM(status = 'accepted') ok FROM submissions WHERE user_id = ? AND status <> 'pending'", u.id);
    res.json({
      handle: u.handle, name: u.name, bio: u.bio, institution: u.institution, website: u.website, joined: u.created_at, role: u.role,
      rating: u.rating, maxRating: u.max_rating, title: title(u.rating), points: p,
      rank: 1 + db.get('SELECT COUNT(*) n FROM (SELECT user_id, SUM(points) s FROM solves GROUP BY user_id HAVING s > ?)', p).n,
      submissions: totals.n, accepted: totals.ok ?? 0, solved, bankSize: [...bank.values()].reduce((m, b) => ({ ...m, [b.difficulty]: (m[b.difficulty] ?? 0) + 1 }), {}),
      today, streak: streak(acceptedDays(u.id), today),
      calendar: db.all("SELECT day, COUNT(*) n, SUM(status = 'accepted') ok FROM submissions WHERE user_id = ? AND day >= ? GROUP BY day", u.id, from),
      contests: db.all(`SELECT c.id, c.title, c.ends_at AS at, r.rank, r.rating_before AS before, r.rating_after AS after FROM registrations r JOIN contests c ON c.id = r.contest_id
        WHERE r.user_id = ? AND r.rank IS NOT NULL AND c.private = 0 ORDER BY c.ends_at`, u.id),
    });
  });

  router.get('/leaderboard', (req, res) => {
    const by = req.query.by === 'rating' ? 'rating' : 'points';
    const rows = db.all(`SELECT u.handle, u.rating, u.institution, COALESCE(SUM(s.points), 0) points, COUNT(s.slug) solved FROM users u LEFT JOIN solves s ON s.user_id = u.id
      WHERE u.handle IS NOT NULL GROUP BY u.id HAVING ${by === 'rating' ? 'u.rating IS NOT NULL' : 'solved > 0'} ORDER BY ${by} DESC, u.handle LIMIT 100`);
    res.json(rows.map((r) => ({ ...r, title: title(r.rating), rank: 1 + rows.findIndex((x) => x[by] === r[by]), me: r.handle === req.user?.handle })));
  });

  // Reached from email. GET shows a button, because mail scanners open links.
  const lists = { reminders: ['mail_reminders', 'contest reminders'], results: ['mail_results', 'contest results'], new: ['mail_new', 'new contest announcements'] };
  const target = (req) => {
    const { u, list, s } = req.query;
    return Object.hasOwn(lists, list) && vault.verify(`unsub:${u}:${list}`, s) ? lists[list] : fail(400, 'This link is not valid.');
  };
  const page = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Email settings</title><body style="font:17px/1.5 system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem">${body}`;
  router.get('/unsubscribe', (req, res) => { const [, label] = target(req); res.send(page(`<p>Stop emails about ${label}?</p><form method="post"><button style="font:inherit;padding:.6rem 1rem">Stop these emails</button></form>`)); });
  router.post('/unsubscribe', (req, res) => { const [col, label] = target(req); db.run(`UPDATE users SET ${col} = 0 WHERE id = ?`, Number(req.query.u)); res.send(page(`<p>Done. You will no longer get emails about ${label}. You can turn them back on in settings.</p>`)); });
  return router;
}
