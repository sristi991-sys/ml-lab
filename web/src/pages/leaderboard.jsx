import { useState } from 'react';
import { useApi } from '../api.js';
import { Load, Tabs, User, useTitle } from '../ui.jsx';

export default function Leaderboard() {
  useTitle('Leaderboard');
  const [by, setBy] = useState('points'), q = useApi('/leaderboard?by=' + by);
  return <div className="page stack"><h1>Leaderboard</h1><Tabs label="Order by" value={by} onChange={setBy} tabs={[['points', 'Practice points'], ['rating', 'Contest rating']]} /><Load of={q} empty={<p className="dim">{by === 'rating' ? 'Nobody has finished a rated contest yet.' : 'Nobody has solved a problem yet. You could be first.'}</p>}>{(l) => <div className="scroll"><table><thead><tr><th className="r" style={{ width: 60 }}>Rank</th><th>Handle</th><th className="hide-sm">Institution</th><th className="r">Solved</th><th className="r">Points</th><th className="r">Rating</th></tr></thead><tbody>{l.map((u) => <tr key={u.handle} className={u.me ? 'me' : ''}><td className="r">{u.rank}</td><td><User handle={u.handle} /></td><td className="hide-sm">{u.institution}</td><td className="r">{u.solved}</td><td className="r">{u.points}</td><td className="r">{u.rating ? <>{u.rating}<span className="sub">{u.title}</span></> : '–'}</td></tr>)}</tbody></table></div>}</Load></div>;
}
