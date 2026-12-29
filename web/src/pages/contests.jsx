import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { del, post, useApi, useMe } from '../api.js';
import { ago, clock, dateTime, duration, googleCalendar, plural, zone } from '../format.js';
import { Button, Dialog, Difficulty, Field, Icon, Load, Markdown, Notice, Tabs, useAction, useNow, useTitle, User } from '../ui.jsx';

const Row = ({ c }) => <div className="contest-row"><div><h3><Link to={`/contests/${c.id}`}>{c.title}</Link></h3><span className="sub">{dateTime(c.startsAt)}, {duration(c.endsAt - c.startsAt)}, hosted by {c.host}{c.rated && ', rated'}{c.private && ', private'}</span></div><div className="row"><span className="dim num">{plural(c.participants, 'person', 'people')}</span>{c.phase === 'draft' ? <Button to={`/contests/${c.id}/edit`}>Edit draft</Button> : c.registered ? <span className="verdict good"><Icon name="check" /> Registered</span> : ['upcoming', 'running'].includes(c.phase) && !c.mine ? <Button to={`/contests/${c.id}`}>View</Button> : null}</div></div>;

export function Contests() {
  useTitle('Contests');
  const q = useApi('/contests', 60000);
  return <div className="page stack-lg"><div className="head"><div><h1>Contests</h1><p className="dim">Times are shown in {zone()}.</p></div><Button kind="main" to="/contests/new">Host a contest</Button></div><Load of={q}>{({ contests }) => {
    const pick = (...p) => contests.filter((c) => p.includes(c.phase)), up = pick('upcoming').reverse();
    const part = (t, l, none) => (l.length || none) && <section className="stack"><h2>{t}</h2>{l.length ? <div className="rows">{l.map((c) => <Row key={c.id} c={c} />)}</div> : <p className="dim">{none}</p>}</section>;
    return <>{part('Running now', pick('running'))}{part('Upcoming', up, 'No contests are scheduled. Anyone can host one.')}{part('Your drafts', pick('draft'))}{part('Past', pick('ended', 'cancelled'))}</>;
  }}</Load></div>;
}

function Standings({ id, problems, live }) {
  const q = useApi(`/contests/${id}/standings`, live ? 15000 : 0), { me } = useMe();
  return <Load of={q}>{({ rows, total }) => !rows.length ? <p className="dim">Nobody has registered yet.</p> : <><div className="scroll"><table><thead><tr><th className="r" style={{ width: 60 }}>Rank</th><th>Participant</th><th className="r">Score</th><th className="r">Penalty</th>{rows[0].results.map((_, i) => <th key={i} className="r" title={problems?.[i]?.title}>{i + 1}</th>)}{rows.some((r) => r.change !== null) && <th className="r">Rating</th>}</tr></thead><tbody>
    {rows.map((r) => <tr key={r.handle} className={r.handle === me?.handle ? 'me' : ''}><td className="r">{r.rank}</td><td><User handle={r.handle} rating={r.rating} /></td><td className="r"><strong>{r.score}</strong></td><td className="r">{r.penalty}</td>{r.results.map((c, i) => <td key={i} className="r cell">{c ? <><span className={c.solved ? 'good' : c.points ? '' : 'bad'}>{c.points || `−${c.tries}`}</span>{c.minutes != null && c.points > 0 && <small>{c.minutes} min</small>}</> : ''}</td>)}{r.change !== null && <td className={'r ' + (r.change >= 0 ? 'good' : 'bad')}>{r.change >= 0 ? '+' : '−'}{Math.abs(r.change)}</td>}</tr>)}</tbody></table></div>{total > rows.length && <p className="dim">Showing the first {rows.length} of {total}.</p>}<p className="hint">Equal scores are ordered by penalty: minutes until the best result, plus 10 for each failed attempt before it.</p></>}</Load>;
}
function HostTools({ c, reload }) {
  const [ask, setAsk] = useState(false), [copied, setCopied] = useState(false), link = `${location.origin}/contests/${c.id}${c.private ? `?invite=${c.invite}` : ''}`;
  const say = useAction(async (e) => { const f = e.target; await post(`/contests/${c.id}/announcements`, { body: new FormData(f).get('body') }); f.reset(); reload(); }), cancel = useAction(async () => { await post(`/contests/${c.id}/cancel`); setAsk(false); reload(); });
  const active = ['upcoming', 'running'].includes(c.phase);
  return <section className="panel stack"><h2>Host tools</h2><div className="row">{(active || c.phase === 'draft') && <Button to={`/contests/${c.id}/edit`}>Edit</Button>}<Button onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : c.private ? 'Copy invite link' : 'Copy link'}</Button>{['running', 'ended'].includes(c.phase) && <a className="btn" href={`/api/contests/${c.id}/standings.csv`}>Download standings (CSV)</a>}{active && <Button kind="danger" onClick={() => setAsk(true)}>Cancel contest</Button>}</div>
    {active && <form onSubmit={say.run}><Field label="Post an announcement" error={say.error?.message}>{(p) => <textarea {...p} name="body" required maxLength={1000} rows={2} />}</Field><div><Button type="submit" busy={say.busy}>Post</Button></div></form>}
    <Dialog open={ask} onClose={() => setAsk(false)} title={`Cancel ${c.title}?`}><p>{c.participants ? `${plural(c.participants, 'registered person', 'registered people')} will be emailed. ` : ''}This cannot be undone.</p>{cancel.error && <Notice kind="bad">{cancel.error.message}</Notice>}<div className="row"><Button kind="danger" busy={cancel.busy} onClick={cancel.run}>Cancel the contest</Button><Button onClick={() => setAsk(false)}>Keep it</Button></div></Dialog></section>;
}
export function Contest() {
  const { id } = useParams(), [sp] = useSearchParams(), invite = sp.get('invite'), qs = invite ? `?invite=${encodeURIComponent(invite)}` : '', q = useApi(`/contests/${id}${qs}`, 20000);
  return <Load of={q}>{(c) => <View c={c} reload={q.reload} qs={qs} />}</Load>;
}
function View({ c, reload, qs }) {
  useTitle(c.title);
  const { me } = useMe(), go = useNavigate(), at = useLocation(), now = useNow(), [tab, setTab] = useState('about');
  const phase = c.phase === 'upcoming' && now >= c.startsAt ? 'running' : c.phase === 'running' && now >= c.endsAt ? 'ended' : c.phase;
  const reg = useAction(async () => { if (!me) return go(`/signin?next=${encodeURIComponent(at.pathname + at.search)}`); await post(`/contests/${c.id}/register${qs}`); await reload(); }), leave = useAction(async () => { await del(`/contests/${c.id}/register`); await reload(); });
  const open = ['upcoming', 'running'].includes(phase);
  return <div className="page stack-lg"><div className="contest-top"><div className="stack" style={{ gap: 10 }}><h1>{c.title}</h1><p>{dateTime(c.startsAt)} to {dateTime(c.endsAt)}<span className="dim"> ({zone()})</span></p><p className="dim">Hosted by <User handle={c.host} />. {c.rated ? 'Rated' : 'Unrated'}{c.private && ', private'}. {plural(c.problemCount, 'problem')}, {plural(c.participants, 'person', 'people')} registered.</p></div>
    <div className="contest-act">{phase === 'draft' && <strong>Draft, only you can see this</strong>}{phase === 'cancelled' && <strong className="bad">Cancelled</strong>}{phase === 'ended' && <strong>Finished {ago(c.endsAt)}</strong>}{open && <div><span className="dim">{phase === 'upcoming' ? 'Starts in' : 'Ends in'}</span><div className="clock" role="timer">{clock((phase === 'upcoming' ? c.startsAt : c.endsAt) - now)}</div></div>}
      {open && !c.mine && (c.registered ? <><span className="verdict good"><Icon name="check" /> You are registered</span>{phase === 'upcoming' && <div className="row"><a className="btn" href={googleCalendar(c)} target="_blank" rel="noopener noreferrer">Add to Google Calendar</a><Button kind="quiet" busy={leave.busy} onClick={leave.run}>Withdraw</Button></div>}</> : <Button kind="main" busy={reg.busy} onClick={reg.run}>Register</Button>)}</div></div>
    {(reg.error || leave.error) && <Notice kind="bad">{(reg.error || leave.error).message}</Notice>}
    {c.result && <Notice kind="good">You placed {c.result.rank}.{c.result.after != null && ` Your rating went from ${c.result.before} to ${c.result.after}.`}</Notice>}{phase === 'ended' && !c.finalized && c.phase === 'ended' && <Notice>Results are being finalized. This takes a few minutes.</Notice>}
    {c.announcements.length > 0 && <section className="stack"><h2>Announcements</h2><div className="side-list">{c.announcements.map((a) => <div key={a.at}>{a.body}<span className="sub">{ago(a.at)}</span></div>)}</div></section>}
    {c.mine && <HostTools c={c} reload={reload} />}
    <div className="stack"><Tabs label="Contest" value={tab} onChange={setTab} tabs={[['about', 'About'], ['problems', 'Problems'], ['standings', 'Standings']]} />
      {tab === 'about' && <div className="stack">{c.description && <Markdown>{c.description}</Markdown>}<h3>Scoring</h3><p>{c.scoring === 'icpc' ? 'A problem gives its points only when every test passes.' : 'A problem gives points for the share of tests that pass, using your best submission.'} Ties go to the lower penalty: minutes until your best result, plus 10 for each failed attempt before it. Syntax errors are free.</p><p>During the contest you see which test failed, but not why. Full feedback and solutions open when it ends.</p>{c.registered && phase === 'upcoming' && <p>We will email you a day before and an hour before the start. <Link to="/settings">Change this</Link></p>}</div>}
      {tab === 'problems' && (c.problems ? <div className="scroll"><table><thead><tr><th className="r" style={{ width: 50 }}>No.</th><th>Problem</th><th>Difficulty</th><th className="r">Points</th><th className="r">You</th></tr></thead><tbody>{c.problems.map((p, i) => <tr key={p.slug}><td className="r">{i + 1}</td><td><Link to={phase === 'running' && c.registered ? `/contests/${c.id}/problems/${p.slug}` : `/problems/${p.slug}`}>{p.title}</Link></td><td><Difficulty>{p.difficulty}</Difficulty></td><td className="r">{p.points}</td><td className="r">{p.result ? <span className={p.result.solved ? 'good' : ''}>{p.result.points}</span> : '–'}</td></tr>)}</tbody></table></div> : <p>{phase === 'upcoming' ? 'Problems appear when the contest starts.' : 'Register to see the problems.'}</p>)}
      {tab === 'standings' && (['running', 'ended'].includes(phase) ? <Standings id={c.id} problems={c.problems} live={phase === 'running'} /> : <p>Standings appear when the contest starts.</p>)}</div></div>;
}
