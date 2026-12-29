export const dateTime = (ms) => new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(ms);
export const date = (ms) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(ms);
export const dayLabel = (day) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(day));
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function duration(ms) {
  const m = Math.round(ms / 60e3), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60;
  return [d && plural(d, 'day'), h && plural(h, 'hour'), r && !d && plural(r, 'minute')].filter(Boolean).join(' ') || 'under a minute';
}
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), p = (n) => String(n).padStart(2, '0');
  return s >= 86400 ? duration(ms) : `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}
export function ago(ms) {
  const s = (Date.now() - ms) / 1000, f = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  return s < 60 ? 'just now' : s < 3600 ? f.format(-Math.floor(s / 60), 'minute') : s < 86400 ? f.format(-Math.floor(s / 3600), 'hour') : s < 30 * 86400 ? f.format(-Math.floor(s / 86400), 'day') : date(ms);
}
export const VERDICT = { accepted: 'Accepted', wrong_answer: 'Wrong answer', runtime_error: 'Runtime error', time_limit: 'Time limit exceeded', compile_error: 'Syntax error', blocked: 'Not allowed', judge_error: 'Judge problem', pending: 'Judging' };
export function googleCalendar(c) {
  const t = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
  return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: c.title, dates: `${t(c.startsAt)}/${t(c.endsAt)}`, details: `${location.origin}/contests/${c.id}` });
}
