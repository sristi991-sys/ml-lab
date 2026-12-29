import { useState } from 'react';
import { Button, Notice } from '../ui.jsx';
import { Dot, fmt, LossCurve, Plot, Slider, Stepper } from './plot.jsx';

const START = [[0.6, 1.9], [1.4, 3.1], [2.2, 4.0], [2.9, 6.2], [3.8, 6.9], [4.6, 9.4]];
const loss = (P, w, b) => P.reduce((s, [x, y]) => s + (w * x + b - y) ** 2, 0) / P.length;
const init = (P) => ({ w: 0, b: 0, hist: [loss(P, 0, 0)] });

export default function Linear() {
  const [P, setP] = useState(START), [lr, setLr] = useState(0.03), [s, set] = useState(() => init(START));
  const step = (k = 1) => set((s) => {
    let { w, b } = s; const hist = [...s.hist];
    for (let i = 0; i < k && hist.at(-1) < 1e9; i++) {
      const e = P.map(([x, y]) => w * x + b - y), n = P.length;
      const dw = (2 / n) * e.reduce((a, v, j) => a + v * P[j][0], 0), db = (2 / n) * e.reduce((a, v) => a + v, 0);
      w -= lr * dw; b -= lr * db; hist.push(loss(P, w, b));
    }
    return { w, b, hist };
  });
  const restart = (Q) => { setP(Q); set(init(Q)); };
  const diverged = s.hist.length > 2 && s.hist.at(-1) > s.hist[0] * 1.5;
  return (
    <div className="viz">
      <p>Each step moves the line a little way downhill. The thin lines are the errors being squared. Click the chart to add a point.</p>
      <div className="viz-pair">
        <Plot title="Data and the current line" x={[0, 6]} y={[0, 12]} xLabel="x" onPick={(x, y) => restart([...P, [x, y]])} hover={P.map(([x, y]) => ({ x, y, text: `error ${fmt(s.w * x + s.b - y, 2)}` }))}>
          {(sx, sy) => { const at = (x) => Math.max(-50, Math.min(60, s.w * x + s.b)); return <><clipPath id="lin"><rect x={sx(0)} y={sy(12)} width={sx(6) - sx(0)} height={sy(0) - sy(12)} /></clipPath><g clipPath="url(#lin)">{P.map(([x, y], i) => <line key={i} x1={sx(x)} x2={sx(x)} y1={sy(y)} y2={sy(at(x))} stroke="var(--edge)" />)}<line x1={sx(0)} x2={sx(6)} y1={sy(at(0))} y2={sy(at(6))} stroke="var(--s2)" strokeWidth="2" /></g>{P.map(([x, y], i) => <Dot key={i} x={sx(x)} y={sy(y)} color="var(--s1)" />)}</>; }}
        </Plot>
        <LossCurve values={s.hist} title="Mean squared error by step" />
      </div>
      <p className="num"><strong>ŷ = {fmt(s.w)}x + {fmt(s.b)}</strong>, loss {fmt(s.hist.at(-1))} after {s.hist.length - 1} steps</p>
      <div className="controls"><Slider label="Learning rate" min="0.005" max="0.14" step="0.005" value={lr} onChange={setLr} /><Stepper step={() => step()} reset={() => restart(START)} every={160}><Button onClick={() => step(25)}>25 steps</Button></Stepper></div>
      {diverged && <Notice kind="warn">The loss is growing: this learning rate overshoots the bottom of the bowl. Lower it and reset.</Notice>}
    </div>
  );
}
