import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
const icsText = (s) => String(s).replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

export function when(ms, tz) {
  const f = (z) => new Intl.DateTimeFormat('en-GB', { timeZone: z, dateStyle: 'full', timeStyle: 'short' }).format(ms) + ` (${z})`;
  try { return f(tz); } catch { return f('UTC'); }
}

/** Email goes through a durable queue: `dedupe` makes each message send once, even across restarts. */
export function createMailer({ db, vault, config, now = Date.now, transport }) {
  const live = Boolean(transport || config.smtp.host);
  const smtp = transport ?? (config.smtp.host && nodemailer.createTransport({
    host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465, requireTLS: config.smtp.port !== 465,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  }));

  function calendar(c, method = 'PUBLISH') {
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ML Lab//Contests//EN', `METHOD:${method}`, 'BEGIN:VEVENT',
      `UID:contest-${c.id}@${new URL(config.appUrl).hostname}`, `DTSTAMP:${stamp(now())}`, `SEQUENCE:${Math.floor(now() / 1000) % 2 ** 31}`,
      `DTSTART:${stamp(c.starts_at)}`, `DTEND:${stamp(c.ends_at)}`, `SUMMARY:${icsText(c.title)}`, `URL:${config.appUrl}/contests/${c.id}`,
      ...(method === 'CANCEL' ? ['STATUS:CANCELLED'] : ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Contest starts soon', 'TRIGGER:-PT15M', 'END:VALARM']),
      'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  }

  async function queue({ dedupe, to, subject, lines, button, userId, list, ics }) {
    const unsubscribe = list && `${config.appUrl}/api/unsubscribe?u=${userId}&list=${list}&s=${vault.sign(`unsub:${userId}:${list}`)}`;
    const text = [...lines, button && `${button[0]}: ${button[1]}`, unsubscribe && `Stop these emails: ${unsubscribe}`].filter(Boolean).join('\n\n');
    const html = `<!doctype html><body style="margin:0;padding:32px 16px;background:#f3f5f4;font:16px/1.55 system-ui,sans-serif;color:#17211e">
<div style="max-width:520px;margin:auto;background:#fff;border:1px solid #d5dcd9;border-radius:6px;padding:28px">
<p style="margin:0 0 20px;font-weight:700">ML Lab</p>${lines.map((l) => `<p style="margin:0 0 14px">${esc(l).replace(/\n/g, '<br>')}</p>`).join('')}
${button ? `<p style="margin:24px 0 8px"><a href="${esc(button[1])}" style="display:inline-block;background:#1f4fd1;color:#fff;text-decoration:none;padding:11px 18px;border-radius:5px;font-weight:600">${esc(button[0])}</a></p>` : ''}
</div>${unsubscribe ? `<p style="max-width:520px;margin:14px auto;font-size:13px;color:#5b6864"><a style="color:inherit" href="${esc(unsubscribe)}">Stop these emails</a></p>` : ''}</body>`;
    const message = { to, subject: subject.replace(/[\r\n]+/g, ' '), text, html, ics,
      headers: unsubscribe ? { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined };
    await db.run('INSERT INTO mail_queue (dedupe, message_enc, next_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      dedupe, vault.encrypt(JSON.stringify(message), 'mail'), now());
  }

  async function deliver(m) {
    const { ics, ...rest } = m;
    const mail = { from: config.mailFrom, ...rest, icalEvent: ics && { method: ics.includes('METHOD:CANCEL') ? 'CANCEL' : 'PUBLISH', filename: 'contest.ics', content: ics } };
    if (live) return smtp.sendMail(mail);
    const built = await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail(mail);
    const dir = path.join(config.dataDir, 'outbox');
    mkdirSync(dir, { recursive: true });
    const base = path.join(dir, `${Date.now()}-${m.subject.replace(/[^\w]+/g, '-').slice(0, 50)}`);
    writeFileSync(base + '.eml', built.message);
    writeFileSync(base + '.txt', `To: ${m.to}\nSubject: ${m.subject}\n\n${m.text}\n`);
    console.log(`[mail] No SMTP configured. Saved to ${base}.txt`);
  }

  async function drain() {
    for (const row of await db.all('SELECT * FROM mail_queue WHERE sent_at IS NULL AND attempts < 8 AND next_at <= ? ORDER BY id LIMIT 50', now())) {
      // Claim it for five minutes, so a second server does not send the same message.
      const claimed = await db.run('UPDATE mail_queue SET next_at = ? WHERE id = ? AND next_at = ? AND sent_at IS NULL', now() + 300e3, row.id, row.next_at);
      if (!claimed.changes) continue;
      try {
        await deliver(JSON.parse(vault.decrypt(row.message_enc, 'mail')));
      } catch (e) {
        const wait = Math.min(3600e3, 30e3 * 2 ** row.attempts);
        await db.run('UPDATE mail_queue SET attempts = attempts + 1, next_at = ?, error = ? WHERE id = ?', now() + wait, String(e.code || e.name), row.id);
        console.error(`[mail] Delivery failed (${e.code || e.name}). Retrying in ${wait / 1000}s.`);
        continue;
      }
      // The body is dropped once sent. Only the dedupe key stays.
      await db.run('UPDATE mail_queue SET sent_at = ?, message_enc = NULL, error = NULL WHERE id = ?', now(), row.id);
    }
  }

  let current = null, next = null;
  /** One run at a time. A call during a run waits for one more, so mail queued just before it is included. */
  function flush() {
    if (!current) return (current = drain().finally(() => { current = null; }));
    return (next ??= current.catch(() => {}).then(() => { next = null; return flush(); }));
  }
  return { live, queue, flush, calendar };
}
