import { Link } from 'react-router';
import { useApi, useMe } from '../api.js';
import { dateTime, plural } from '../format.js';
import { Button, Difficulty, Icon, Load, useTitle } from '../ui.jsx';
import Terrain from '../visuals/terrain.jsx';
import Heatmap from './heatmap.jsx';
import { ProblemTable } from './problems.jsx';

const Soon = ({ list }) => list.length ? <div className="side-list">{list.slice(0, 4).map((c) => <div key={c.id}><Link to={`/contests/${c.id}`}>{c.title}</Link><span className="sub">{c.phase === 'running' ? 'Running now' : dateTime(c.startsAt)}{c.registered && ', registered'}</span></div>)}</div> : <p className="dim">Nothing scheduled. <Link to="/contests/new">Host one</Link></p>;

function Visitor() {
  const p = useApi('/problems');
  return <div className="page stack-lg"><section className="hero"><div className="stack"><h1>Learn machine learning by writing it</h1><p>Build the core algorithms yourself in Python. Every submission is tested on hidden cases, and when it fails you find out which mistake you made.</p><div className="row"><Button kind="main" to="/problems/linear-regression">Try the first problem</Button><Button to="/signup">Create an account</Button></div></div><Terrain /></section>
    <section className="stack"><div className="head"><h2>Problems</h2><Link to="/problems">Filter and search</Link></div><Load of={p}>{(d) => <ProblemTable problems={d.problems.filter((x) => x.kind !== 'custom')} />}</Load></section></div>;
}
function Dashboard({ me }) {
  const p = useApi('/problems'), c = useApi('/contests'), u = useApi(`/users/${me.handle}`), s = me.streak;
  const left = s.today ? 'Today counts. Come back tomorrow to keep it going.' : s.current ? 'Solve any problem today to keep your streak.' : 'Solve any problem to start a streak.';
  return <div className="page stack-lg"><div className="today">
    <div className="stack-lg"><Load of={p}>{(d) => { const t = d.problems.find((x) => x.slug === d.daily); return <section className="panel daily"><span className="dim">Problem of the day</span><h2>{t.title}</h2><p>{t.summary}</p><div className="row"><Button kind="main" to={`/problems/${t.slug}`}>{t.state === 'solved' ? 'Solve it again' : 'Solve'}</Button><Difficulty>{t.difficulty}</Difficulty><span className="dim">{plural(t.points, 'point')}</span></div></section>; }}</Load>
      <section className="stack"><div className="head"><h2 className="row"><span className={s.today ? 'warn' : 'dim'}><Icon name="flame" size={19} /></span>{plural(s.current, 'day')} in a row</h2><Link to={`/u/${me.handle}`}>Your profile</Link></div><p className="dim">{left} {s.freezes > 0 && `${plural(s.freezes, 'freeze')} saved for a missed day.`}</p><Load of={u}>{(d) => <Heatmap user={d} />}</Load></section></div>
    <aside className="stack-lg"><section className="stack"><h2>Contests</h2><Load of={c}>{(d) => <Soon list={d.contests.filter((x) => ['running', 'upcoming'].includes(x.phase)).sort((a, b) => a.startsAt - b.startsAt)} />}</Load><Link to="/contests">All contests</Link></section>
      <Load of={u}>{(d) => <dl className="figures"><div><dt>Points</dt><dd className="num">{d.points}</dd></div><div><dt>Solved</dt><dd className="num">{d.solved.length}</dd></div><div><dt>{d.title}</dt><dd className="num">{d.rating ?? '–'}</dd></div></dl>}</Load></aside></div>
    <section className="stack"><h2>Up next</h2><Load of={p}>{(d) => { const n = d.problems.filter((x) => x.state !== 'solved').slice(0, 5); return n.length ? <ProblemTable problems={n} /> : <p>You have solved every problem here. <Link to="/contests">Try a contest</Link></p>; }}</Load></section></div>;
}
export default function Home() { const { me } = useMe(); useTitle(null); return me ? <Dashboard me={me} /> : <Visitor />; }
