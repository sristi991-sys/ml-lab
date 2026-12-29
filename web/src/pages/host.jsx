import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, post, put, useApi } from '../api.js';
import { Editor } from '../editor.jsx';
import { zone } from '../format.js';
import { Button, Check, Field, Icon, Load, Markdown, Notice, useAction, useTitle } from '../ui.jsx';

const local = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
const nextHour = () => Math.ceil((Date.now() + 24 * 3600e3) / 3600e3) * 3600e3;

function Form({ c, bank, own, canRate }) {
  const go = useNavigate(), started = c && c.phase === 'running', all = [...own, ...bank];
  const [v, set] = useState(() => c ? { title: c.title, description: c.description, start: local(c.startsAt), minutes: (c.endsAt - c.startsAt) / 60e3, scoring: c.scoring, rated: c.rated, private: c.private, problems: c.problems ?? [] }
    : { title: '', description: '', start: local(nextHour()), minutes: 120, scoring: 'partial', rated: false, private: false, problems: [] });
  const up = (k) => (e) => set({ ...v, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }), P = (f) => set({ ...v, problems: f([...v.problems]) });
  const save = useAction(async (publish) => {
    const startsAt = started ? c.startsAt : new Date(v.start).getTime(); if (!Number.isFinite(startsAt)) throw new Error('Choose a start time.');
    const body = { title: v.title, description: v.description, startsAt, endsAt: startsAt + Number(v.minutes) * 60e3, scoring: v.scoring, rated: v.rated, private: v.private, publish, problems: v.problems.map((p) => ({ slug: p.slug, points: Number(p.points) })) };
    const r = c ? await put('/contests/' + c.id, body) : await post('/contests', body); go('/contests/' + r.id);
  });
  const live = c && c.phase !== 'draft';
  return <form className="stack-lg" onSubmit={(e) => { e.preventDefault(); save.run(true); }}><div className="stack"><Field label="Title" value={v.title} onChange={up('title')} required minLength={4} maxLength={80} /><Field label="Description" hint="Markdown and $maths$ work here.">{(p) => <textarea {...p} rows={5} value={v.description} onChange={up('description')} maxLength={10000} />}</Field>
    <div className="cols"><Field label="Starts" type="datetime-local" value={v.start} onChange={up('start')} required disabled={started} hint={zone()} /><Field label="Length in minutes" type="number" min={10} max={20160} value={v.minutes} onChange={up('minutes')} required hint={started ? 'A running contest can only be extended.' : undefined} /><Field label="Scoring">{(p) => <select {...p} value={v.scoring} onChange={up('scoring')} disabled={started}><option value="partial">Partial credit</option><option value="icpc">All tests or nothing</option></select>}</Field></div>
    <Check label="Private" hint="Hidden from the list. Only people with your invite link can join." checked={v.private} onChange={up('private')} disabled={started} /><Check label="Rated" hint={canRate || v.rated ? 'Changes the rating of everyone who submits.' : 'Only approved organizers can host rated contests.'} checked={v.rated} onChange={up('rated')} disabled={started || (!canRate && !v.rated)} /></div>
    <fieldset disabled={started} className="stack"><legend><h2>Problems</h2></legend>{!v.problems.length && <p className="dim">No problems yet. Add up to 12.</p>}<div>{v.problems.map((p, i) => <div className="builder" key={p.slug}><span>{i + 1}. {all.find((b) => b.slug === p.slug)?.title ?? p.title}</span><input type="number" min={1} max={10000} value={p.points} aria-label={`Points for problem ${i + 1}`} onChange={(e) => P((l) => { l[i] = { ...p, points: e.target.value }; return l; })} /><span className="row" style={{ gap: 0 }}><Button kind="quiet" aria-label="Move up" disabled={!i} onClick={() => P((l) => { [l[i - 1], l[i]] = [l[i], l[i - 1]]; return l; })}><Icon name="up" /></Button><Button kind="quiet" aria-label="Remove" onClick={() => P((l) => l.filter((_, j) => j !== i))}><Icon name="cross" /></Button></span></div>)}</div>
      <div className="row"><select style={{ width: 'auto', flex: '1 1 240px' }} aria-label="Add a problem" value="" onChange={(e) => { const b = all.find((x) => x.slug === e.target.value); P((l) => [...l, { slug: b.slug, points: b.points }]); }} disabled={v.problems.length >= 12}><option value="" disabled>Add a problem</option>{own.length > 0 && <optgroup label="Written by you">{own.filter((b) => !v.problems.some((p) => p.slug === b.slug)).map((b) => <option key={b.slug} value={b.slug}>{b.title} ({b.difficulty})</option>)}</optgroup>}<optgroup label="ML Lab">{bank.filter((b) => !v.problems.some((p) => p.slug === b.slug)).map((b) => <option key={b.slug} value={b.slug}>{b.title} ({b.difficulty})</option>)}</optgroup></select><Button to="/host/problems/new">Write a new problem</Button></div><p className="hint">ML Lab problems are public, so some participants may have solved them before. Write your own for a fair contest.</p></fieldset>
    {save.error && <Notice kind="bad">{save.error.message}</Notice>}{live && c.participants > 0 && <Notice>If you change the time, everyone registered is emailed.</Notice>}<div className="row"><Button kind="main" type="submit" busy={save.busy}>{live ? 'Save changes' : 'Publish'}</Button>{!live && <Button busy={save.busy} onClick={() => save.run(false)}>Save draft</Button>}</div></form>;
}
export function ContestForm() {
  const { id } = useParams(), c = useApi(id ? '/contests/' + id : null), bank = useApi('/problems'), own = useApi('/host/problems'), list = useApi('/contests');
  useTitle(id ? 'Edit contest' : 'Host a contest');
  const all = { data: (!id || c.data) && bank.data && own.data && list.data, error: c.error || bank.error || own.error || list.error, reload: () => location.reload() };
  return <div className="page narrow stack-lg"><h1>{id ? 'Edit contest' : 'Host a contest'}</h1><Load of={all}>{() => (id && !c.data.mine ? <p>Only the host can edit this contest.</p> : <Form c={id ? c.data : null} bank={bank.data.problems.filter((p) => p.kind !== 'custom')} own={own.data} canRate={list.data.canRate} />)}</Load></div>;
}

const EXAMPLE = {
  title: '', difficulty: 'Medium', points: 100, fn: 'standardize', tol: '1e-6', arrays: true, statement: 'Write `standardize(X)`.\n\nReturn a copy of `X` where every column has mean 0 and standard deviation 1. A constant column becomes all zeros.',
  starter: 'import numpy as np\n\n\ndef standardize(X):\n    # TODO\n    pass\n', solution: 'import numpy as np\n\n\ndef standardize(X):\n    mean, std = X.mean(axis=0), X.std(axis=0)\n    return (X - mean) / np.where(std == 0, 1, std)\n',
  cases: [{ name: 'Two columns', args: '[[[1, 2], [3, 6]]]', sample: true }, { name: 'Constant column', args: '[[[1, 5], [2, 5], [3, 5]]]', sample: false }],
};
export function ProblemForm() {
  useTitle('Write a problem');
  const [v, set] = useState(EXAMPLE), [done, setDone] = useState(null), up = (k) => (e) => set((s) => ({ ...s, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e })), C = (i, p) => set((s) => ({ ...s, cases: s.cases.map((c, j) => (j === i ? { ...c, ...p } : c)) }));
  const save = useAction(async (e) => {
    const cases = v.cases.map((c) => { let args; try { args = JSON.parse(c.args); } catch { throw new Error(`Test "${c.name}": the arguments are not valid JSON.`); } if (!Array.isArray(args)) throw new Error(`Test "${c.name}": wrap the arguments in a list, one item per argument.`); return { name: c.name, sample: c.sample, args }; });
    setDone(await api('/host/problems', { method: 'POST', body: { ...v, points: Number(v.points), tol: Number(v.tol), cases } }));
  });
  if (done) return <div className="blank"><h1>{done.title} is ready</h1><p>Only you can see it until a contest that uses it starts.</p><div className="row"><Button kind="main" to="/contests/new">Use it in a contest</Button><Button to={`/problems/${done.slug}`}>Preview</Button></div></div>;
  return <div className="page narrow stack-lg"><div><h1>Write a problem</h1><p>Expected outputs come from your solution, so you only supply inputs. The form starts with a working example.</p></div><form onSubmit={save.run}>
    <Field label="Title" value={v.title} onChange={up('title')} required minLength={3} maxLength={80} placeholder="Standardize columns" /><div className="cols"><Field label="Difficulty">{(p) => <select {...p} value={v.difficulty} onChange={up('difficulty')}>{['Easy', 'Medium', 'Hard'].map((d) => <option key={d}>{d}</option>)}</select>}</Field><Field label="Points" type="number" min={10} max={1000} value={v.points} onChange={up('points')} required /><Field label="Function name" value={v.fn} onChange={up('fn')} required /><Field label="Tolerance" value={v.tol} onChange={up('tol')} required /></div>
    <Field label="Statement" hint="Markdown and $maths$ work here.">{(p) => <textarea {...p} rows={7} value={v.statement} onChange={up('statement')} required />}</Field><details><summary>Preview statement</summary><div className="panel"><Markdown>{v.statement}</Markdown></div></details>
    {[['starter', 'Starter code'], ['solution', 'Reference solution']].map(([k, l]) => <div className="field" key={k}><strong>{l}</strong><div className="static-code"><Editor value={v[k]} onChange={up(k)} label={l} /></div></div>)}
    <h2>Tests</h2><Check label="Pass lists as NumPy arrays" checked={v.arrays} onChange={up('arrays')} />{v.cases.map((c, i) => <div className="panel stack" key={i}><div className="head"><Check label="Sample, visible to participants" checked={c.sample} onChange={(e) => C(i, { sample: e.target.checked })} /><Button kind="quiet" onClick={() => set({ ...v, cases: v.cases.filter((_, j) => j !== i) })} disabled={v.cases.length <= 2}>Remove</Button></div><Field label="Name" value={c.name} onChange={(e) => C(i, { name: e.target.value })} required maxLength={60} /><Field label="Arguments" hint="A JSON list with one item per argument.">{(p) => <textarea {...p} rows={2} value={c.args} onChange={(e) => C(i, { args: e.target.value })} style={{ fontFamily: 'var(--mono)', fontSize: 14, minHeight: 60 }} />}</Field></div>)}
    <div><Button onClick={() => set({ ...v, cases: [...v.cases, { name: `Test ${v.cases.length + 1}`, args: '[]', sample: false }] })} disabled={v.cases.length >= 20}>Add a test</Button></div>{save.error && <Notice kind="bad">{save.error.message}</Notice>}<div className="row"><Button kind="main" type="submit" busy={save.busy}>{save.busy ? 'Checking your solution' : 'Check and save'}</Button><Link to="/contests/new">Back to contest</Link></div></form></div>;
}
