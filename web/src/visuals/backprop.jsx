import { useState } from 'react';
import { post } from '../api.js';
import { Button, Markdown, Notice, useAction } from '../ui.jsx';
import { fmt, LossCurve, Slider } from './plot.jsx';

const START = { x: [1, -0.5], y: 1, W1: [[0.5, -0.8], [0.9, 0.4]], b1: [0.1, -0.2], W2: [[0.7], [-0.6]], b2: [0.05] };
function pass(n) {
  const z = [0, 1].map((j) => n.x[0] * n.W1[0][j] + n.x[1] * n.W1[1][j] + n.b1[j]), h = z.map(Math.tanh);
  const out = h[0] * n.W2[0][0] + h[1] * n.W2[1][0] + n.b2[0], e = out - n.y, d2 = 2 * e, d1 = [0, 1].map((j) => d2 * n.W2[j][0] * (1 - h[j] ** 2));
  return { z, h, out, loss: e * e, d2, d1, dW1: n.x.map((x) => d1.map((d) => x * d)), db1: d1, dW2: h.map((v) => [v * d2]), db2: [d2] };
}
const PHASES = ['Forward pass', 'Loss', 'Backward pass', 'Update'];
const NAMES = ['W1', 'b1', 'W2', 'b2'];
const flat = (o, d = '') => NAMES.flatMap((n) => o[d + n].flat().map((v, i) => [n.startsWith('W') ? `${n}[${n === 'W1' ? `${i >> 1},${i % 2}` : `${i},0`}]` : `${n}[${i}]`, v]));

export default function Backprop() {
  const [net, setNet] = useState(START), [phase, setPhase] = useState(0), [lr, setLr] = useState(0.1), [pick, setPick] = useState(['W1', 0, 0]), [hist, setHist] = useState([]), [torch, setTorch] = useState(null);
  const g = pass(net);
  const next = () => {
    if (phase === 0) setHist((h) => [...h, g.loss]);
    if (phase < 3) return setPhase(phase + 1);
    const up = (n) => net[n].map((r, i) => (Array.isArray(r) ? r.map((v, j) => v - lr * g['d' + n][i][j]) : r - lr * g['d' + n][i]));
    setNet({ ...net, W1: up('W1'), b1: up('b1'), W2: up('W2'), b2: up('b2') }); setPhase(0); setTorch(null);
  };
  const reset = () => { setNet(START); setPhase(0); setHist([]); setTorch(null); };
  const compare = useAction(async () => setTorch(await post('/visual/autograd', net)));
  const back = phase >= 2, on = (n, i, j) => pick[0] === n && pick[1] === i && pick[2] === j;
  const X = [80, 300, 520], Y = [70, 210];
  const edge = (n, i, j, x1, y1, x2, y2, t) => {
    const lx = x1 + (x2 - x1) * t, ly = y1 + (y2 - y1) * t, v = back ? g['d' + n][i][j] : net[n][i][j];
    return <g key={n + i + j} className="wt" role="button" tabIndex={0} aria-label={`${n}[${i},${j}], weight ${fmt(net[n][i][j])}, gradient ${fmt(g['d' + n][i][j])}`} onClick={() => setPick([n, i, j])} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setPick([n, i, j]))}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke: back ? 'var(--s2)' : phase === 0 ? 'var(--s1)' : undefined, strokeWidth: 1.5 + Math.min(4, Math.abs(v) * 2) }} />
      <rect className="chip" x={lx - 27} y={ly - 11} width="54" height="21" rx="4" style={on(n, i, j) ? { stroke: 'var(--ink)', strokeWidth: 2 } : undefined} /><text x={lx} y={ly + 4}>{fmt(v)}</text></g>;
  };
  const node = (x, y, label, v) => <g key={label}><circle cx={x} cy={y} r="29" className={back ? 'hot' : phase === 0 ? 'fwd' : ''} /><text x={x} y={y + 4}>{fmt(v, 2)}</text><text className="lab" x={x} y={y + 47}>{label}</text></g>;
  const [pn, pi, pj] = pick, isOut = pn === 'W2', gv = g['d' + pn][pi][pj];
  const chain = isOut
    ? `$$\\frac{\\partial L}{\\partial W_2[${pi},0]} = \\underbrace{2(\\hat y - y)}_{${fmt(g.d2)}} \\cdot \\underbrace{h_${pi}}_{${fmt(g.h[pi])}} = ${fmt(gv, 4)}$$`
    : `$$\\frac{\\partial L}{\\partial W_1[${pi},${pj}]} = \\underbrace{2(\\hat y - y)}_{${fmt(g.d2)}} \\cdot \\underbrace{W_2[${pj},0]}_{${fmt(net.W2[pj][0])}} \\cdot \\underbrace{1 - h_${pj}^2}_{${fmt(1 - g.h[pj] ** 2)}} \\cdot \\underbrace{x_${pi}}_{${fmt(net.x[pi])}} = ${fmt(gv, 4)}$$`;
  const text = ['Inputs flow right. Edges show weights, nodes show their output. Hidden nodes apply tanh.', `The prediction is ${fmt(g.out)} and the target is ${net.y}, so the squared error is ${fmt(g.loss, 4)}.`, 'The error flows left. Edges now show gradients. Hidden and output nodes show the error that reaches them. Thicker edges carry a larger gradient.', `Every weight moves against its gradient, scaled by the learning rate. The next forward pass uses the new weights.`][phase];
  const mine = flat(g, 'd'), theirs = torch && flat(torch, 'd').map((v) => v[1]);
  return (
    <div className="viz">
      <p role="status"><strong>{PHASES[phase]}.</strong> {text}</p>
      <svg className="net" viewBox="0 0 640 280" role="group" aria-label="Network with two inputs, two hidden units and one output">
        {[0, 1].flatMap((i) => [0, 1].map((j) => edge('W1', i, j, X[0], Y[i], X[1], Y[j], i === j ? 0.5 : 0.3)))}{[0, 1].map((j) => edge('W2', j, 0, X[1], Y[j], X[2], 140, 0.5))}
        {[0, 1].map((i) => node(X[0], Y[i], `x${i}`, net.x[i]))}{[0, 1].map((j) => node(X[1], Y[j], `h${j}`, back ? g.d1[j] : g.h[j]))}{node(X[2], 140, back ? 'dL/dŷ' : 'ŷ', back ? g.d2 : g.out)}
        <text className="lab" x="602" y="128">{phase === 0 ? 'target' : 'loss'}</text><text x="602" y="146">{fmt(phase === 0 ? net.y : g.loss)}</text>
      </svg>
      <div className="controls"><Slider label="Learning rate" min="0.02" max="0.5" step="0.02" value={lr} onChange={setLr} /><Button kind="main" onClick={next}>{phase === 3 ? 'Apply update' : `Next: ${PHASES[phase + 1].toLowerCase()}`}</Button><Button kind="quiet" onClick={reset}>Reset</Button></div>
      <h3>Chain rule for the selected weight</h3><p className="dim">Select any edge above.</p><Markdown>{chain}</Markdown>
      {hist.length > 1 && <LossCurve values={hist} title="Loss by update" label="update" />}
      <h3>Check against PyTorch</h3><p>The left column is the chain rule as worked out on this page. The right column comes from <code>loss.backward()</code> on the server.</p>
      <div><Button onClick={compare.run} busy={compare.busy}>{compare.busy ? 'Running PyTorch' : 'Compare with autograd'}</Button></div>
      {compare.error && <Notice kind="bad">{compare.error.message}</Notice>}
      <div className="scroll"><table><thead><tr><th>Parameter</th><th className="r">By hand</th><th className="r">Autograd</th><th className="r">Difference</th></tr></thead><tbody>
        {mine.map(([n, v], i) => <tr key={n}><td><code>{n}</code></td><td className="r">{v.toFixed(6)}</td><td className="r">{theirs ? theirs[i].toFixed(6) : '–'}</td><td className="r">{theirs ? Math.abs(theirs[i] - v).toExponential(0) : '–'}</td></tr>)}</tbody></table></div>
    </div>
  );
}
