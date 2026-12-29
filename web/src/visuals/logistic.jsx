import { useMemo, useState } from 'react';
import { Button } from '../ui.jsx';
import { Dot, fmt, LossCurve, Plot, seeded, Slider, Stepper } from './plot.jsx';

const sig = (z) => { const e = Math.exp(-Math.abs(z)); return (z >= 0 ? 1 : e) / (1 + e); };
const lossOf = (z, y) => Math.max(z, 0) - y * z + Math.log1p(Math.exp(-Math.abs(z)));
export default function Logistic() {
  const D = useMemo(() => { const r = seeded(4); return Array.from({ length: 50 }, (_, i) => { const y = i % 2; return [(y ? 1 : -1) + r.n() * 0.95, (y ? 0.8 : -0.8) + r.n() * 0.95, y]; }).filter((p) => Math.abs(p[0]) < 3.8 && Math.abs(p[1]) < 3.8); }, []);
  const L = (w, b) => D.reduce((s, [p, q, y]) => s + lossOf(w[0] * p + w[1] * q + b, y), 0) / D.length;
  const zero = () => ({ w: [0, 0], b: 0, hist: [Math.LN2] });
  const [s, set] = useState(zero), [lr, setLr] = useState(0.5), [z, setZ] = useState(20);
  const step = (k = 1) => set((s) => {
    let { w, b } = s; const hist = [...s.hist];
    for (let i = 0; i < k; i++) { const e = D.map(([p, q, y]) => sig(w[0] * p + w[1] * q + b) - y), g = (f) => D.reduce((a, d, j) => a + e[j] * f(d), 0) / D.length; w = [w[0] - lr * g((d) => d[0]), w[1] - lr * g((d) => d[1])]; b -= lr * g(() => 1); hist.push(L(w, b)); }
    return { w, b, hist };
  });
  const line = (p) => { const t = Math.log(p / (1 - p)), [a, c] = s.w, n = a * a + c * c; if (n < 1e-9) return null; const m = (t - s.b) / n, l = 12 / Math.sqrt(n); return [[a * m - c * l, c * m + a * l], [a * m + c * l, c * m - a * l]]; };
  const naive = -Math.log(1 - 1 / (1 + Math.exp(-z))), p = 1 / (1 + Math.exp(-z)), clipped = -Math.log(1 - Math.min(p, 1 - 1e-7));
  return (
    <div className="viz">
      <p>The solid line is where the model is undecided. The two thin lines mark 10% and 90% confidence, and they close in as the weights grow.</p>
      <div className="viz-pair">
        <Plot title="Decision boundary" x={[-4, 4]} y={[-4, 4]} hover={D.map(([a, b, y]) => ({ x: a, y: b, text: `class ${y}, predicted ${fmt(sig(s.w[0] * a + s.w[1] * b + s.b), 2)}` }))}>
          {(sx, sy) => <><clipPath id="log"><rect x={sx(-4)} y={sy(4)} width={sx(4) - sx(-4)} height={sy(-4) - sy(4)} /></clipPath><g clipPath="url(#log)">{[0.1, 0.5, 0.9].map((p) => { const l = line(p); return l && <line key={p} x1={sx(l[0][0])} y1={sy(l[0][1])} x2={sx(l[1][0])} y2={sy(l[1][1])} stroke={p === 0.5 ? 'var(--ink)' : 'var(--edge)'} strokeWidth={p === 0.5 ? 2 : 1} />; })}</g>{D.map(([a, b, y], i) => (y ? <path key={i} d={`M${sx(a) - 4},${sy(b) - 4}h8v8h-8z`} fill="var(--s2)" stroke="var(--surface)" strokeWidth="1.5" /> : <Dot key={i} x={sx(a)} y={sy(b)} color="var(--s1)" />))}</>}
        </Plot>
        <LossCurve values={s.hist} title="Cross-entropy by step" />
      </div>
      <div className="legend"><span><i style={{ background: 'var(--s1)' }} />Class 0</span><span><i style={{ background: 'var(--s2)', borderRadius: 1 }} />Class 1</span></div>
      <div className="controls"><Slider label="Learning rate" min="0.1" max="3" step="0.1" value={lr} onChange={setLr} /><Stepper step={() => step()} reset={() => set(zero())} every={160}><Button onClick={() => step(25)}>25 steps</Button></Stepper></div>
      <h3>Watch the naive loss break</h3>
      <p>The true label is 0 and the model gives a score of z. Your browser uses the same 64-bit floats as NumPy.</p>
      <Slider label="Score z" min="0" max="60" value={z} onChange={setZ} />
      <div className="scroll"><table><thead><tr><th>Method</th><th className="r">Loss at z = {z}</th></tr></thead><tbody>
        <tr><td>log(1 − sigmoid(z))</td><td className={'r ' + (Math.abs(naive - lossOf(z, 0)) > 1e-3 ? 'bad' : '')}>{fmt(naive, 4)}</td></tr>
        <tr><td>The same, with p clipped at 1 − 1e-7</td><td className={'r ' + (Math.abs(clipped - lossOf(z, 0)) > 1e-3 ? 'bad' : '')}>{fmt(clipped, 4)}</td></tr>
        <tr><td>Computed from z</td><td className="r">{fmt(lossOf(z, 0), 4)}</td></tr></tbody></table></div>
    </div>
  );
}
