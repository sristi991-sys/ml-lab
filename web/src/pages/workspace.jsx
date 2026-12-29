import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { api, post, useApi, useMe } from '../api.js';
import { Editor } from '../editor.jsx';
import { ago, clock, VERDICT } from '../format.js';
import { Button, Dialog, Difficulty, Load, Markdown, Notice, Tabs, useAction, useNow, useTitle, Verdict } from '../ui.jsx';
import Attention from '../visuals/attention.jsx';
import Backprop from '../visuals/backprop.jsx';
import KMeans from '../visuals/kmeans.jsx';
import Linear from '../visuals/linear.jsx';
import Logistic from '../visuals/logistic.jsx';
import Notes from './notes.jsx';

const VISUALS = { 'linear-regression': Linear, kmeans: KMeans, 'logistic-regression': Logistic, backprop: Backprop, attention: Attention };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* full or blocked */ } } };

function Test({ t, open, onLine }) {
  const name = <><Verdict status={t.status}>{t.name}</Verdict><span className="ms num">{t.ms != null && `${t.ms} ms`}</span></>;
  if (!t.message && !t.input) return <div className="test test-line">{name}</div>;
  return <details className="test" open={open}><summary>{name}</summary><div className="test-body">{t.message && <p>{t.message}{t.line && <> <button className="link" type="button" onClick={() => onLine(t.line)}>Go to line {t.line}</button></>}</p>}
    {t.input != null && <dl><dt>Input</dt><dd className="out">{t.input}</dd>{t.expected != null && <><dt>Expected</dt><dd className="out">{t.expected}</dd></>}{t.got != null && <><dt>Got</dt><dd className="out">{t.got}</dd></>}{t.stdout && <><dt>Printed</dt><dd className="out">{t.stdout}</dd></>}</dl>}</div></details>;
}
export function Results({ r, mode, onLine }) {
  const first = r.tests.findIndex((t) => t.status !== 'passed');
  return <><div className="results-head"><Verdict status={r.status}>{mode === 'run' && r.status === 'accepted' ? 'Samples pass' : VERDICT[r.status]}</Verdict>{r.total > 0 && r.tests.length > 0 && <span className="num">{r.passed} of {r.total} tests</span>}</div>
    {!r.tests.length && r.message && <p>{r.message}{r.line && <> <button className="link" type="button" onClick={() => onLine(r.line)}>Go to line {r.line}</button></>}</p>}{r.stdout && <div className="out">{r.stdout}</div>}
    <div>{r.tests.map((t, i) => <Test key={i} t={t} open={i === first} onLine={onLine} />)}</div>{mode === 'run' && r.status === 'accepted' && <p className="dim">Hidden tests run when you submit.</p>}</>;
}

function Solution({ p }) {
  const [d, set] = useState(null), { me } = useMe(), act = useAction(async () => set(await post(`/problems/${p.slug}/solution`)));
  if (d) return <>{d.explanation && <Markdown>{d.explanation}</Markdown>}<h2>Reference solution</h2><div className="static-code"><Editor value={d.solution} readOnly label="Reference solution" /></div></>;
  if (!me) return <p><Link to={`/signin?next=/problems/${p.slug}`}>Sign in</Link> to see the solution.</p>;
  if (p.solutionLocked) return <p>This problem is in <Link to={`/contests/${p.solutionLocked.id}`}>{p.solutionLocked.title}</Link>. The solution opens when that contest ends.</p>;
  const free = p.solved || p.revealed || p.mine;
  return <><p>{p.solved ? 'You solved this one. Compare your code with the reference.' : p.revealed ? 'You have opened this solution before.' : `If you open the solution before solving, this problem will not earn its ${p.points} points. Solving it still counts for your streak.`}</p>{act.error && <Notice kind="bad">{act.error.message}</Notice>}<div><Button kind={free ? 'main' : 'plain'} busy={act.busy} onClick={act.run}>{free ? 'Show solution' : 'Show it anyway'}</Button></div></>;
}
function Submissions({ slug, version, onLoad }) {
  const q = useApi(`/problems/${slug}/submissions`), [open, setOpen] = useState(null);
  useEffect(() => { if (version) q.reload(); }, [version]);
  if (open) return <><div className="head"><Button kind="quiet" onClick={() => setOpen(null)}>Back to list</Button><Button onClick={() => onLoad(open.code)}>Copy into editor</Button></div>{open.result && <Results r={open.result} onLine={() => {}} />}<div className="static-code"><Editor value={open.code} readOnly label="Submitted code" /></div></>;
  return <Load of={q} empty={<p>You have not submitted anything yet.</p>}>{(l) => <div className="scroll"><table><thead><tr><th>Result</th><th className="r">Tests</th><th>When</th></tr></thead><tbody>{l.map((s) => <tr key={s.id}><td><Verdict status={s.status}><button className="link" type="button" onClick={async () => setOpen(await api('/submissions/' + s.id))}>{VERDICT[s.status]}</button></Verdict></td><td className="r">{s.passed}/{s.total}</td><td>{ago(s.created_at)}{s.contest_id && <span className="sub">in a contest</span>}</td></tr>)}</tbody></table></div>}</Load>;
}

function Workspace({ p, contest }) {
  const { me, reload } = useMe(), go = useNavigate(), at = useLocation(), key = `draft:${me?.handle ?? ''}:${contest ? contest.id + ':' : ''}${p.slug}`;
  const [tab, setTab] = useState('problem'), [code, setCode] = useState(() => store.get(key) ?? p.starter), [out, setOut] = useState(null), [line, setLine] = useState(null), [subs, setSubs] = useState(0), [ask, setAsk] = useState(false), [solved, setSolved] = useState(contest ? Boolean(contest.problems?.find((q) => q.slug === p.slug)?.result?.solved) : p.solved);
  const [left, setLeft] = useState(() => Number(store.get('split')) || 46), box = useRef(null), res = useRef(null), now = useNow();
  useTitle(p.title);
  const over = contest && now >= contest.endsAt;
  const change = (c) => { setCode(c); store.set(key, c === p.starter ? null : c); };
  const act = useAction(async (mode) => {
    if (!me) return go(`/signin?next=${encodeURIComponent(at.pathname)}`);
    setOut(null);
    const r = await post(mode === 'run' ? `/problems/${p.slug}/run` : contest ? `/contests/${contest.id}/submit/${p.slug}` : `/problems/${p.slug}/submit`, { code });
    setOut({ r, mode }); if (mode === 'submit') { setSubs((n) => n + 1); if (r.status === 'accepted') { setSolved(true); reload(); } }
  });
  const can = !act.busy && !over;
  useEffect(() => { if (out) res.current?.scrollIntoView?.({ block: 'nearest' }); }, [out]);
  const size = (v) => { const n = Math.min(68, Math.max(26, v)); setLeft(n); store.set('split', String(n)); };
  const drag = (e) => { e.preventDefault(); const el = e.currentTarget, b = box.current.getBoundingClientRect(), m = (ev) => size(((ev.clientX - b.left) / b.width) * 100); el.setPointerCapture(e.pointerId); el.addEventListener('pointermove', m); el.addEventListener('pointerup', () => el.removeEventListener('pointermove', m), { once: true }); };
  const Visual = VISUALS[p.visual];
  const tabs = [['problem', 'Problem'], ...(!contest && p.theory ? [['theory', 'Theory'], ['visual', 'Visual']] : []), ...(!contest ? [['solution', 'Solution']] : []), ...(me ? [['submissions', 'Submissions']] : []), ...(me && !contest ? [['notes', 'Notes']] : [])];
  return <div className="work"><div className="work-bar">{contest ? <Link to={`/contests/${contest.id}`}>{contest.title}</Link> : <Link to="/problems">Problems</Link>}<h1>{p.title}</h1><Difficulty>{p.difficulty}</Difficulty>{solved && <Verdict status="accepted">Solved</Verdict>}<div className="end row">{contest?.problems?.length > 1 && <select aria-label="Contest problem" value={p.slug} onChange={(e) => go(`/contests/${contest.id}/problems/${e.target.value}`)} style={{ width: 'auto' }}>{contest.problems.map((q, i) => <option key={q.slug} value={q.slug}>{i + 1}. {q.title}</option>)}</select>}{contest ? <strong className="num">{over ? 'Contest over' : `${clock(contest.endsAt - now)} left`}</strong> : p.related && <Link to={`/problems/${p.related}`}>{p.kind === 'debug' ? 'Build it from scratch' : 'Try the debugging version'}</Link>}</div></div>
    <div className="split" ref={box} style={{ '--left': `${left}%` }}>
      <section className="side" aria-label="Problem details"><Tabs label="Problem details" tabs={tabs} value={tab} onChange={setTab} /><div className="side-body" role="tabpanel" aria-label={tabs.find((t) => t[0] === tab)[1]} key={tab}>
        {tab === 'problem' && <>{!contest && p.competing && <Notice kind="warn">You are competing in {p.competing.title}. <Link to={`/contests/${p.competing.id}/problems/${p.slug}`}>Submit from the contest</Link></Notice>}<Markdown>{p.statement}</Markdown></>}
        {tab === 'theory' && <Markdown>{p.theory}</Markdown>}{tab === 'visual' && Visual && <Visual />}{tab === 'solution' && <Solution p={{ ...p, solved }} />}{tab === 'submissions' && <Submissions slug={p.slug} version={subs} onLoad={change} />}{tab === 'notes' && <Notes slug={p.slug} />}</div></section>
      <div className="gutter" role="separator" aria-orientation="vertical" aria-label="Resize panels" aria-valuenow={Math.round(left)} aria-valuemin={26} aria-valuemax={68} tabIndex={0} onPointerDown={drag} onKeyDown={(e) => { const d = { ArrowLeft: -3, ArrowRight: 3 }[e.key]; if (d) { e.preventDefault(); size(left + d); } }} />
      <section className="code" aria-label="Code"><Editor value={code} onChange={change} onRun={() => can && act.run('run')} onSubmit={() => can && act.run('submit')} line={line} />
        <div className="code-bar"><Button kind="quiet" onClick={() => setAsk(true)} disabled={code === p.starter}>Reset</Button><div className="end"><Button onClick={() => act.run('run')} disabled={!can} title="Ctrl+Enter">Run samples</Button><Button kind="main" onClick={() => act.run('submit')} disabled={!can} title="Ctrl+Shift+Enter">Submit</Button></div></div>
        {(act.busy || act.error || out) && <div className="results" ref={res} aria-live="polite">{act.busy && <p className="dim">Running your code{p.topic === 'Transformers' && '. PyTorch takes a few seconds to load'}.</p>}{act.error && <Notice kind="bad">{act.error.message}{act.error.code === 'signin' && <> <Link to="/signin">Sign in</Link></>}</Notice>}{out && !act.busy && <>{out.mode === 'submit' && out.r.status === 'accepted' && <Notice kind="good">{contest ? 'Solved. The standings are updated.' : me?.streak && `Solved. Your streak is ${me.streak.current} ${me.streak.current === 1 ? 'day' : 'days'}.`}</Notice>}<Results r={out.r} mode={out.mode} onLine={(n) => setLine({ n })} /></>}</div>}</section></div>
    <Dialog open={ask} onClose={() => setAsk(false)} title="Reset to the starter code?"><p>Your current draft will be lost. Past submissions are kept.</p><div className="row"><Button kind="danger" onClick={() => { change(p.starter); setOut(null); setAsk(false); }}>Reset code</Button><Button onClick={() => setAsk(false)}>Keep my code</Button></div></Dialog></div>;
}
export default function Page() {
  const { slug, id } = useParams(), p = useApi('/problems/' + slug), c = useApi(id ? '/contests/' + id : null);
  if (id && !c.data) return <Load of={c} />;
  if (id && !(c.data.phase === 'running' && c.data.registered)) return <div className="blank"><h1>{c.data.phase === 'ended' ? 'This contest is over' : c.data.phase === 'running' ? 'Register to compete' : 'Not started yet'}</h1><Button to={c.data.phase === 'ended' ? `/problems/${slug}` : `/contests/${id}`}>{c.data.phase === 'ended' ? 'Practise this problem' : 'Open the contest'}</Button></div>;
  return <Load of={p}>{(d) => <Workspace p={d} contest={id && c.data} />}</Load>;
}
