import { useEffect, useRef, useState } from 'react';
import { dayLabel, plural } from '../format.js';

const add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const level = (n) => (!n ? 0 : n < 2 ? 1 : n < 4 ? 2 : n < 7 ? 3 : 4);
/** A year of submissions, one square per day in the owner's time zone. */
export default function Heatmap({ user }) {
  const [tip, setTip] = useState(null), box = useRef(null), byDay = new Map(user.calendar.map((d) => [d.day, d])), frozen = new Set(user.streak.frozen);
  useEffect(() => { box.current.scrollLeft = 1e4; }, []); // most recent weeks first on small screens
  const end = user.today, dow = new Date(end).getUTCDay(), start = add(end, -(52 * 7 + dow)), S = 13.5, days = Array.from({ length: 53 * 7 }, (_, i) => add(start, i)).filter((d) => d <= end);
  const total = days.reduce((s, d) => s + (byDay.get(d)?.n ?? 0), 0), active = days.filter((d) => byDay.get(d)?.ok).length;
  const months = days.filter((d, i) => i % 7 === 0 && Number(d.slice(8)) <= 7).map((d) => [Math.floor((Date.parse(d) - Date.parse(start)) / 6048e5), new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(Date.parse(d))]).filter(([w]) => w < 52);
  const words = (d) => { const c = byDay.get(d); return `${c ? `${plural(c.n, 'submission')}, ${c.ok} accepted` : 'No submissions'}${frozen.has(d) ? ', streak freeze used' : ''} on ${dayLabel(d)}`; };
  return <figure className="stack" style={{ gap: 8 }}><div className="heat" ref={box}><div className="plot-wrap"><svg className="plot" viewBox={`0 0 ${30 + 53 * S} ${20 + 7 * S}`} role="img" aria-label={`${plural(total, 'submission')} in the past year. Solved something on ${plural(active, 'day')}.`} onPointerLeave={() => setTip(null)}>
    {months.map(([w, m]) => <text key={w} x={30 + w * S} y="11">{m}</text>)}{['Mon', 'Wed', 'Fri'].map((t, i) => <text key={t} x="0" y={20 + (2 * i + 1) * S + 10}>{t}</text>)}
    {days.map((d, i) => { const x = 30 + Math.floor(i / 7) * S, y = 18 + (i % 7) * S; return <rect key={d} x={x} y={y} width={S - 2.5} height={S - 2.5} rx="2.5" fill={`var(--heat${level(byDay.get(d)?.n)})`} stroke={d === end ? 'var(--ink)' : frozen.has(d) ? 'var(--s1)' : 'none'} strokeWidth="1.4" onPointerEnter={() => setTip({ x: Math.min(82, Math.max(18, (x / (30 + 53 * S)) * 100)), y: (y / (20 + 7 * S)) * 100, text: words(d) })} />; })}</svg>{tip && <div className="tip" style={{ left: `${tip.x}%`, top: `${tip.y}%` }}>{tip.text}</div>}</div></div>
    <div className="head dim" style={{ fontSize: 14 }}><span>{plural(total, 'submission')} in the past year, solved something on {plural(active, 'day')}</span><span className="row" style={{ gap: 4 }}>Fewer {[0, 1, 2, 3, 4].map((l) => <svg key={l} width="11" height="11" aria-hidden="true"><rect width="11" height="11" rx="2.5" fill={`var(--heat${l})`} /></svg>)} More</span></div></figure>;
}
