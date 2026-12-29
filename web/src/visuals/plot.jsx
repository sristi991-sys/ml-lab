import { useEffect, useRef, useState } from 'react';
import { Button, Icon } from '../ui.jsx';

export function ticks(lo, hi, n = 4) {
  const raw = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw);
  const out = []; for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) out.push(Math.round(v / s) * s);
  return out;
}
export const fmt = (v, d = 3) => (!Number.isFinite(v) ? (Number.isNaN(v) ? 'NaN' : v > 0 ? 'inf' : '-inf') : Math.abs(v) >= 1e4 || (v !== 0 && Math.abs(v) < 10 ** -d) ? v.toExponential(1) : v.toFixed(d).replace(/\.?0+$/, '') || '0');

const WIDTH = 300, H = 225, M = { l: 34, r: 10, t: 12, b: 34 };
/** An SVG plot with axes. Children get scales; `hover` lists points that show a tooltip. */
export function Plot({ x, y, title, xLabel, yLabel, children, hover = [], onPick, height = H, width: W = WIDTH }) {
  const [tip, setTip] = useState(null), ref = useRef(null);
  const sx = (v) => M.l + ((v - x[0]) / (x[1] - x[0])) * (W - M.l - M.r), sy = (v) => height - M.b - ((v - y[0]) / (y[1] - y[0])) * (height - M.t - M.b);
  const at = (e) => { const b = ref.current.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * W, ((e.clientY - b.top) / b.height) * height]; };
  const move = (e) => {
    const [px, py] = at(e); let best = null, d = 26;
    for (const h of hover) { const q = Math.hypot(sx(h.x) - px, h.anyY ? 0 : sy(h.y) - py); if (q < d) { d = q; best = h; } }
    setTip(best);
  };
  const pick = (e) => { const [px, py] = at(e); const vx = x[0] + ((px - M.l) / (W - M.l - M.r)) * (x[1] - x[0]), vy = y[0] + ((height - M.b - py) / (height - M.t - M.b)) * (y[1] - y[0]); if (vx >= x[0] && vx <= x[1] && vy >= y[0] && vy <= y[1]) onPick(vx, vy); };
  return (
    <figure>
      <figcaption>{title}</figcaption>
      <div className="plot-wrap">
        <svg ref={ref} className="plot" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={title} onPointerMove={move} onPointerLeave={() => setTip(null)} onClick={onPick && pick} style={onPick && { cursor: 'crosshair' }}>
          {ticks(...y).map((v) => <g key={v}><line className="grid" x1={M.l} x2={W - M.r} y1={sy(v)} y2={sy(v)} /><text x={M.l - 7} y={sy(v) + 4} textAnchor="end">{fmt(v)}</text></g>)}
          {ticks(...x, 6).map((v) => <text key={v} x={sx(v)} y={height - M.b + 16} textAnchor="middle">{fmt(v)}</text>)}
          {xLabel && <text x={(M.l + W - M.r) / 2} y={height - 3} textAnchor="middle">{xLabel}</text>}
          {yLabel && <text x={M.l} y={8} textAnchor="start">{yLabel}</text>}
          {children(sx, sy)}
          {tip && <circle cx={sx(tip.x)} cy={sy(tip.y)} r="7" fill="none" stroke="var(--ink)" strokeWidth="1.5" />}
        </svg>
        {tip && <div className="tip" style={{ left: `${Math.min(84, Math.max(16, (sx(tip.x) / W) * 100))}%`, top: `${(sy(tip.y) / height) * 100}%` }}>{tip.text}</div>}
      </div>
    </figure>
  );
}
export const path = (pts, sx, sy) => pts.map(([a, b], i) => `${i ? 'L' : 'M'}${sx(a).toFixed(2)},${sy(b).toFixed(2)}`).join('');
export const Dot = ({ x, y, color, r = 4.5 }) => <circle cx={x} cy={y} r={r} fill={color} stroke="var(--surface)" strokeWidth="2" paintOrder="stroke" />;

export function LossCurve({ values, title = 'Loss by step', label = 'step' }) {
  const v = values.filter(Number.isFinite), top = Math.max(...v, 1e-3) * 1.06, last = values.length - 1;
  return (
    <Plot title={title} x={[0, Math.max(10, last)]} y={[0, top]} xLabel={label} hover={values.map((l, i) => ({ x: i, y: l, anyY: true, text: `${label} ${i}: ${fmt(l)}` })).filter((h) => Number.isFinite(h.y))}>
      {(sx, sy) => <><path d={path(values.map((l, i) => [i, l]).filter((p) => Number.isFinite(p[1])), sx, sy)} fill="none" stroke="var(--s1)" strokeWidth="2" strokeLinejoin="round" />{Number.isFinite(values[last]) && <Dot x={sx(last)} y={sy(values[last])} color="var(--s1)" />}</>}
    </Plot>
  );
}
export const Slider = ({ label, value, show = value, onChange, ...p }) => <label className="slider"><span>{label} <output>{show}</output></span><input type="range" value={value} onChange={(e) => onChange(Number(e.target.value))} {...p} /></label>;

export function Stepper({ step, reset, done, label = 'Step', every = 500, children }) {
  const [playing, set] = useState(false), cb = useRef(step);
  cb.current = step;
  useEffect(() => { if (!playing) return; const id = setInterval(() => cb.current(), every); return () => clearInterval(id); }, [playing, every]);
  useEffect(() => { if (done) set(false); }, [done]);
  return (
    <div className="row">
      <Button kind="main" onClick={step} disabled={done}>{label}</Button>
      <Button onClick={() => set(!playing)} disabled={done && !playing}><Icon name={playing ? 'pause' : 'play'} />{playing ? 'Pause' : 'Play'}</Button>
      {children}
      <Button kind="quiet" onClick={() => { set(false); reset(); }}>Reset</Button>
    </div>
  );
}
export function seeded(seed) { // mulberry32
  const u = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) };
}
