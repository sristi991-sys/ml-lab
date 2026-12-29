import { useState } from 'react';
import { Link } from 'react-router';
import { useApi, useMe } from '../api.js';
import { Difficulty, Icon, Load, useTitle } from '../ui.jsx';

export const ProblemTable = ({ problems }) => <div className="scroll"><table><thead><tr><th style={{ width: 36 }}><span className="sr">Status</span></th><th>Problem</th><th>Difficulty</th><th className="hide-sm">Topic</th><th className="r hide-sm">Accepted</th><th className="r">Points</th></tr></thead><tbody>
  {problems.map((p) => <tr key={p.slug}><td>{p.state === 'solved' ? <span className="good"><Icon name="check" label="Solved" /></span> : p.state === 'tried' ? <span className="dim"><Icon name="dash" label="Attempted" /></span> : null}</td><td><Link to={`/problems/${p.slug}`}>{p.title}</Link><span className="sub">{p.summary}</span></td><td><Difficulty>{p.difficulty}</Difficulty></td><td className="hide-sm">{p.topic}</td><td className="r hide-sm">{p.attempts ? `${Math.round((100 * p.accepted) / p.attempts)}%` : '–'}</td><td className="r">{p.points}</td></tr>)}</tbody></table></div>;

export default function Problems() {
  useTitle('Problems');
  const q = useApi('/problems'), { me } = useMe(), [text, setText] = useState(''), [kind, setKind] = useState(''), [diff, setDiff] = useState(''), [state, setState] = useState('');
  return <div className="page stack"><h1>Problems</h1><Load of={q}>{({ problems, daily }) => {
    const list = problems.filter((p) => (!kind || p.kind === kind) && (!diff || p.difficulty === diff) && (!state || (state === 'open' ? p.state !== 'solved' : p.state === 'solved')) && `${p.title} ${p.topic} ${p.summary}`.toLowerCase().includes(text.toLowerCase())), t = problems.find((p) => p.slug === daily);
    return <><p>Problem of the day: <Link to={`/problems/${t.slug}`}>{t.title}</Link></p><div className="filters"><input type="search" aria-label="Search problems" placeholder="Search" value={text} onChange={(e) => setText(e.target.value)} />
      <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option><option value="implement">Implement</option><option value="debug">Debug</option><option value="custom">From contests</option></select>
      <select aria-label="Difficulty" value={diff} onChange={(e) => setDiff(e.target.value)}><option value="">Any difficulty</option>{['Easy', 'Medium', 'Hard'].map((d) => <option key={d}>{d}</option>)}</select>
      {me && <select aria-label="Progress" value={state} onChange={(e) => setState(e.target.value)}><option value="">Any progress</option><option value="open">Not solved</option><option value="done">Solved</option></select>}</div>
      {list.length ? <ProblemTable problems={list} /> : <div className="blank"><p>No problems match these filters.</p><button className="link" type="button" onClick={() => { setText(''); setKind(''); setDiff(''); setState(''); }}>Clear filters</button></div>}</>;
  }}</Load></div>;
}
