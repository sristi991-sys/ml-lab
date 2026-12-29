import { Link, useParams } from 'react-router';
import { useApi, useMe } from '../api.js';
import { date, plural } from '../format.js';
import { Button, Difficulty, Load, useTitle } from '../ui.jsx';
import { Dot, path, Plot } from '../visuals/plot.jsx';
import Heatmap from './heatmap.jsx';

function Rating({ list }) {
  const v = list.flatMap((c) => [c.before, c.after]), lo = Math.floor((Math.min(...v) - 40) / 50) * 50, hi = Math.ceil((Math.max(...v) + 40) / 50) * 50, pts = [[0, list[0].before], ...list.map((c, i) => [i + 1, c.after])];
  return <div style={{ maxWidth: 620 }}><Plot title="Rating after each contest" x={[0, Math.max(4, list.length)]} y={[lo, hi]} height={200} width={600} xLabel="rated contests" hover={list.map((c, i) => ({ x: i + 1, y: c.after, anyY: true, text: `${c.title}: ${c.after} (${c.after >= c.before ? '+' : '−'}${Math.abs(c.after - c.before)})` }))}>{(sx, sy) => <><path d={path(pts, sx, sy)} fill="none" stroke="var(--s1)" strokeWidth="2" />{pts.map(([a, b]) => <Dot key={a} x={sx(a)} y={sy(b)} color="var(--s1)" />)}</>}</Plot></div>;
}
export default function Profile() {
  const { handle } = useParams(), q = useApi('/users/' + encodeURIComponent(handle)), { me } = useMe();
  useTitle(handle);
  return <Load of={q}>{(u) => {
    const rated = u.contests.filter((c) => c.after != null), count = (d) => u.solved.filter((s) => s.difficulty === d && s.kind !== 'custom').length, rate = u.submissions ? Math.round((100 * u.accepted) / u.submissions) : 0;
    return <div className="page stack-lg"><div className="head"><div className="stack" style={{ gap: 7 }}><h1>{u.handle}</h1><p>{[u.name, u.institution].filter(Boolean).join(', ')}</p>{u.bio && <p style={{ maxWidth: '60ch' }}>{u.bio}</p>}<p className="dim">{u.website && <><a href={u.website} rel="noopener noreferrer nofollow" target="_blank">{u.website.replace(/^https?:\/\//, '')}</a>, </>}{u.website ? 'joined' : 'Joined'} {date(u.joined)}</p></div>{me?.handle === u.handle && <Button to="/settings">Edit profile</Button>}</div>
      <dl className="figures">{[['Points', u.points], ['Rank', u.points ? `#${u.rank}` : '–'], [u.rating ? `Rating, ${u.title}` : 'Rating', u.rating ?? '–'], ['Best rating', u.maxRating ?? '–'], ['Current streak', plural(u.streak.current, 'day')], ['Longest streak', plural(u.streak.longest, 'day')], ['Accepted', u.submissions ? `${rate}%` : '–']].map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>
      <section className="stack"><h2>Activity</h2><Heatmap user={u} /></section>
      <section className="stack"><h2>Solved</h2><div className="bars" style={{ maxWidth: 460 }}>{['Easy', 'Medium', 'Hard'].map((d) => [d, u.bankSize[d]]).map(([d, n]) => <div className="meter" key={d}><Difficulty>{d}</Difficulty><div><i style={{ width: `${(100 * count(d)) / n}%` }} /></div><span className="num r">{count(d)} of {n}</span></div>)}</div>
        {u.solved.length > 0 && <div className="scroll"><table><thead><tr><th>Problem</th><th>Difficulty</th><th className="r">Points</th><th className="r hide-sm">Solved on</th></tr></thead><tbody>{u.solved.map((s) => <tr key={s.slug}><td><Link to={`/problems/${s.slug}`}>{s.title}</Link></td><td><Difficulty>{s.difficulty}</Difficulty></td><td className="r">{s.points}</td><td className="r hide-sm">{date(s.at)}</td></tr>)}</tbody></table></div>}</section>
      <section className="stack"><h2>Contests</h2>{rated.length > 0 && <Rating list={rated} />}{u.contests.length ? <div className="scroll"><table><thead><tr><th>Contest</th><th className="r">Rank</th><th className="r">Rating</th><th className="r hide-sm">Date</th></tr></thead><tbody>{[...u.contests].reverse().map((c) => <tr key={c.id}><td><Link to={`/contests/${c.id}`}>{c.title}</Link></td><td className="r">{c.rank}</td><td className="r">{c.after ?? 'Unrated'}</td><td className="r hide-sm">{date(c.at)}</td></tr>)}</tbody></table></div> : <p className="dim">No contests yet.</p>}</section></div>;
  }}</Load>;
}
