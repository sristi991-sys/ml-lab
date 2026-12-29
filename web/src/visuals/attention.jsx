import { useMemo, useState } from 'react';
import { Check, Field } from '../ui.jsx';
import { fmt, seeded, Slider } from './plot.jsx';

const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
const vec = (word, kind, d) => { const r = seeded(hash(kind + word.toLowerCase())); return Array.from({ length: d }, r.n); };
const RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];

export default function Attention() {
  const [text, setText] = useState('the cat sat on the mat'), [d, setD] = useState(64), [scaled, setScaled] = useState(true), [causal, setCausal] = useState(false), [row, setRow] = useState(1);
  const words = text.trim().split(/\s+/).filter(Boolean).slice(0, 8), n = words.length, sel = Math.min(row, n - 1);
  const { S, W } = useMemo(() => {
    const Q = words.map((w) => vec(w, 'q', d)), K = words.map((w) => vec(w, 'k', d));
    const S = Q.map((q, i) => K.map((k, j) => (causal && j > i ? -Infinity : q.reduce((s, v, a) => s + v * k[a], 0) / (scaled ? Math.sqrt(d) : 1))));
    return { S, W: S.map((r) => { const m = Math.max(...r), e = r.map((v) => Math.exp(v - m)), t = e.reduce((a, b) => a + b, 0); return e.map((v) => v / t); }) };
  }, [words.join(' '), d, scaled, causal]);
  const peak = n ? W.reduce((s, r) => s + Math.max(...r), 0) / n : 0;
  return (
    <div className="viz">
      <p>Each row is one query. Its weights say how much of every value it takes, and they sum to 1. The vectors here are random and untrained, so the pattern shows the arithmetic, not language.</p>
      <Field label="Words" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} hint="Up to 8 words." />
      <div className="controls"><Slider label="Key size d_k" min="2" max="512" step="2" value={d} onChange={setD} /><Check label="Scale by √d_k" checked={scaled} onChange={(e) => setScaled(e.target.checked)} /><Check label="Causal mask" checked={causal} onChange={(e) => setCausal(e.target.checked)} /></div>
      {n > 0 && <>
        <p role="status">The strongest key takes <strong className="num">{(peak * 100).toFixed(0)}%</strong> of the weight on average.{!scaled && peak > 0.85 && ' Without scaling, the softmax has saturated: nearly all weight sits on one key and almost no gradient gets through.'}</p>
        <figure><figcaption>Attention weights</figcaption><div style={{ overflowX: 'auto' }}><table className="attn"><thead><tr><td />{words.map((w, j) => <th key={j} scope="col">{w}</th>)}</tr></thead><tbody>
          {W.map((r, i) => <tr key={i} className={i === sel ? 'on' : ''}><th scope="row">{words[i]}</th>{r.map((v, j) => { const s = Math.min(6, Math.floor(v * 7)); return <td key={j}><button type="button" onClick={() => setRow(i)} title={`${words[i]} to ${words[j]}: ${v.toFixed(4)}`} aria-label={`Query ${words[i]}, key ${words[j]}, weight ${v.toFixed(2)}`} style={{ background: S[i][j] === -Infinity ? 'transparent' : RAMP[s], color: S[i][j] === -Infinity ? 'var(--muted)' : s > 3 ? '#fff' : '#101514' }}>{S[i][j] === -Infinity ? '–' : v.toFixed(2)}</button></td>; })}</tr>)}</tbody></table></div></figure>
        <h3>Row for “{words[sel]}”</h3>
        <div className="scroll"><table><thead><tr><th>Key</th><th className="r">q·k{scaled ? ' / √d_k' : ''}</th><th className="r">Softmax</th></tr></thead><tbody>{words.map((w, j) => <tr key={j}><td>{w}</td><td className="r">{fmt(S[sel][j], 2)}</td><td className="r">{W[sel][j].toFixed(4)}</td></tr>)}</tbody></table></div>
      </>}
    </div>
  );
}
