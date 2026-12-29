import { ratingChanges, START_RATING, title } from './rating.js';
import { standings } from './scoring.js';
import { when } from './mail.js';

const HOUR = 3600e3;
const SETTLE = 3 * 60e3; // time for the last submissions to finish judging

export function createContestJobs({ db, vault, mailer, config, now = Date.now }) {
  const link = (c) => `${config.appUrl}/contests/${c.id}`;
  const registered = (id) => db.all('SELECT u.*, r.at AS registered_at FROM registrations r JOIN users u ON u.id = r.user_id WHERE r.contest_id = ?', id);
  const email = (u) => vault.decrypt(u.email_enc, 'email');
  const send = (u, c, dedupe, subject, lines, extra = {}) =>
    mailer.queue({ dedupe, to: email(u), subject, lines, userId: u.id, list: 'reminders', button: ['Open the contest', link(c)], ...extra });

  function table(c) {
    return standings({
      scoring: c.scoring, startsAt: c.starts_at,
      problems: db.all('SELECT slug, points FROM contest_problems WHERE contest_id = ? ORDER BY position', c.id),
      participants: db.all('SELECT u.id, u.handle, u.name, u.rating FROM registrations r JOIN users u ON u.id = r.user_id WHERE r.contest_id = ?', c.id),
      submissions: db.all('SELECT id, user_id, slug, status, score, created_at FROM submissions WHERE contest_id = ? AND created_at >= ? AND created_at < ?', c.id, c.starts_at, c.ends_at),
    });
  }

  const confirm = (u, c) => send(u, c, `confirm:${c.id}:${u.id}:${now()}`, `You're registered: ${c.title}`, [
    `You're registered for ${c.title}.`, `It starts ${when(c.starts_at, u.tz)} and ends ${when(c.ends_at, u.tz)}.`,
    u.mail_reminders ? 'We will remind you a day before and an hour before. A calendar event is attached.' : 'Contest reminders are off in your settings, so add the attached calendar event if you want one.',
  ], { ics: mailer.calendar(c), list: undefined });

  function changed(c, before) {
    for (const u of registered(c.id)) send(u, c, `moved:${c.id}:${u.id}:${c.starts_at}:${c.ends_at}`, `New time: ${c.title}`, [
      `The host changed the schedule of ${c.title}.`, `Before: ${when(before.starts_at, u.tz)} to ${when(before.ends_at, u.tz)}.`,
      `Now: ${when(c.starts_at, u.tz)} to ${when(c.ends_at, u.tz)}.`], { ics: mailer.calendar(c), list: undefined });
  }
  function cancelled(c) {
    for (const u of registered(c.id)) send(u, c, `cancel:${c.id}:${u.id}`, `Cancelled: ${c.title}`,
      [`The host cancelled ${c.title}, which was planned for ${when(c.starts_at, u.tz)}.`], { ics: mailer.calendar(c, 'CANCEL'), list: undefined });
  }
  function published(c) {
    if (c.private) return;
    for (const u of db.all('SELECT * FROM users WHERE mail_new = 1 AND id <> ?', c.owner_id)) send(u, c, `new:${c.id}:${u.id}`, `New contest: ${c.title}`,
      [`${c.title} is open for registration.`, `It starts ${when(c.starts_at, u.tz)}.`], { list: 'new' });
  }

  function reminders() {
    const t = now();
    for (const c of db.all("SELECT * FROM contests WHERE status = 'published' AND starts_at > ? AND starts_at <= ?", t, t + 24 * HOUR)) {
      const left = c.starts_at - t;
      const [key, lead, phrase] = left <= HOUR ? ['1h', HOUR, `in ${Math.max(1, Math.round(left / 60e3))} minutes`]
        : left > 2 * HOUR ? ['24h', 24 * HOUR, `in about ${Math.round(left / HOUR)} hours`] : [];
      if (!key) continue;
      for (const u of registered(c.id)) {
        // Someone who registered inside the window has just had a confirmation.
        if (!u.mail_reminders || u.registered_at > c.starts_at - lead) continue;
        send(u, c, `remind-${key}:${c.id}:${u.id}:${c.starts_at}`, `Starts ${phrase}: ${c.title}`,
          [`${c.title} starts ${phrase}.`, `Start: ${when(c.starts_at, u.tz)}.`, `End: ${when(c.ends_at, u.tz)}.`]);
      }
    }
  }

  function finalize() {
    const t = now();
    for (const c of db.all("SELECT * FROM contests WHERE status = 'published' AND finalized_at IS NULL AND ends_at <= ?", t - SETTLE)) {
      if (db.get("SELECT 1 FROM submissions WHERE contest_id = ? AND status = 'pending' LIMIT 1", c.id)) continue;
      db.tx(() => {
        const rows = table(c).filter((r) => r.attempted);
        const change = c.rated ? ratingChanges(rows.map((r) => ({ rating: r.rating ?? START_RATING, rank: r.rank }))) : [];
        rows.forEach((r, i) => {
          const before = r.rating ?? START_RATING, after = c.rated ? before + change[i] : null;
          db.run('UPDATE registrations SET rank = ?, rating_before = ?, rating_after = ? WHERE contest_id = ? AND user_id = ?', r.rank, c.rated ? before : null, after, c.id, r.id);
          if (c.rated) db.run('UPDATE users SET rating = ?, max_rating = MAX(COALESCE(max_rating, 0), ?) WHERE id = ?', after, after, r.id);
          const u = db.get('SELECT * FROM users WHERE id = ?', r.id);
          if (u.mail_results) send(u, c, `result:${c.id}:${u.id}`, `Results: ${c.title}`, [
            `You placed ${r.rank} of ${rows.length} in ${c.title} with ${r.score} points.`,
            ...(c.rated ? [`Rating: ${before} to ${after} (${title(after)}).`] : []), 'Solutions are open now.'], { list: 'results' });
        });
        db.run('UPDATE contests SET finalized_at = ? WHERE id = ?', t, c.id);
      });
    }
  }

  async function tick() {
    reminders();
    finalize();
    db.run('DELETE FROM sessions WHERE expires_at < ?', now());
    db.run('DELETE FROM tokens WHERE expires_at < ?', now());
    await mailer.flush();
  }
  return { table, confirm, changed, cancelled, published, tick };
}
