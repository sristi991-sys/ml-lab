import { useState } from 'react';
import { Button } from '../ui.jsx';
import { fmt, LossCurve, Plot, seeded, Slider, Stepper } from './plot.jsx';

const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)'];
const shape = (i, x, y, r) => [`M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`, `M${x - r},${y - r}h${2 * r}v${2 * r}h${-2 * r}z`, `M${x},${y - r * 1.25}L${x + r * 1.2},${y + r}H${x - r * 1.2}z`][i];
const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
function make(seed, k, far) {
  const r = seeded(seed), X = [[2.4, 2.6], [7.4, 3.2], [4.8, 7.6]].flatMap(([a, b]) => Array.from({ length: 22 }, () => [a, b].map((m) => Math.min(9.7, Math.max(0.3, m + r.n() * 0.95)))));
  const C = Array.from({ length: k }, () => [1 + r.u() * 8, 1 + r.u() * 8]);
  if (far) C[k - 1] = [9.8, 9.8].map((v) => v);
  if (far) X.splice(0, X.length, ...X.filter((p) => p[0] + p[1] < 11));
  return { X, C, labels: null, trail: C.map((c) => [c]), hist: [], next: 'assign', done: false, note: 'Centers start at random positions.' };
}
export default function KMeans() {
  const [k, setK] = useState(3), [seed, setSeed] = useState(8), [s, set] = useState(() => make(8, 3));
  const fresh = (sd = seed, kk = k, far) => { setSeed(sd); setK(kk); set(make(sd, kk, far)); };
  const step = () => set((s) => {
    if (s.done) return s;
    if (s.next === 'assign') {
      const labels = s.X.map((p) => s.C.reduce((b, c, j) => (d2(p, c) < d2(p, s.C[b]) ? j : b), 0));
      const J = s.X.reduce((a, p, i) => a + d2(p, s.C[labels[i]]), 0), same = s.labels && labels.every((l, i) => l === s.labels[i]);
      return { ...s, labels, hist: [...s.hist, J], next: 'move', done: Boolean(same), note: same ? 'No point changed cluster, so the algorithm has converged.' : 'Every point joined its nearest center.' };
    }
    let empty = null;
    const C = s.C.map((c, j) => { const m = s.X.filter((_, i) => s.labels[i] === j); if (!m.length) { empty = j; return s.X[j % s.X.length]; } return [0, 1].map((a) => m.reduce((t, p) => t + p[a], 0) / m.length); });
    return { ...s, C, trail: s.trail.map((t, j) => [...t, C[j]]), next: 'assign', note: empty === null ? 'Each center moved to the mean of its points.' : `Cluster ${empty + 1} had no points, so its center jumped to a data point.` };
  });
  return (
    <div className="viz">
      <p>One iteration has two halves: points choose a center, then centers move to the middle of their points.</p>
      <div className="viz-pair">
        <Plot title="Points and centers" x={[0, 10]} y={[0, 10]} hover={s.C.map((c, j) => ({ x: c[0], y: c[1], text: `Center ${j + 1}: ${s.labels ? s.labels.filter((l) => l === j).length : 0} points` }))}>
          {(sx, sy) => <>
            {s.X.map((p, i) => { const c = s.labels?.[i]; return <path key={i} d={shape(c ?? 0, sx(p[0]), sy(p[1]), 4)} fill={c == null ? 'var(--edge)' : COLORS[c]} stroke="var(--surface)" strokeWidth="1.5" paintOrder="stroke" />; })}
            {s.trail.map((t, j) => <path key={j} d={t.map((c, i) => `${i ? 'L' : 'M'}${sx(c[0])},${sy(c[1])}`).join('')} fill="none" stroke="var(--ink)" strokeWidth="1.5" opacity=".5" />)}
            {s.C.map((c, j) => <path key={j} d={shape(j, sx(c[0]), sy(c[1]), 8.5)} fill={COLORS[j]} stroke="var(--ink)" strokeWidth="2.5" />)}
          </>}
        </Plot>
        {s.hist.length ? <LossCurve values={s.hist} title="Squared distance to centers" label="iteration" /> : <figure><figcaption>Squared distance to centers</figcaption><p className="dim">Appears after the first assignment. It never goes up.</p></figure>}
      </div>
      <div className="legend">{s.C.map((_, j) => <span key={j}><svg width="13" height="13" style={{ marginRight: 5, verticalAlign: -2 }}><path d={shape(j, 6.5, 6.5, 5)} fill={COLORS[j]} /></svg>Cluster {j + 1}</span>)}<span>Outlined shapes are centers</span></div>
      <p role="status"><strong>{s.note}</strong>{s.hist.length > 0 && <span className="num dim"> Total {fmt(s.hist.at(-1), 1)}.</span>}</p>
      <div className="controls"><Slider label="Clusters" min="2" max="3" value={k} onChange={(v) => fresh(seed, v)} /><Stepper step={step} reset={() => fresh()} done={s.done} label={s.next === 'assign' ? 'Assign points' : 'Move centers'} every={800}><Button onClick={() => fresh(seed + 1)}>New data</Button><Button onClick={() => fresh(seed, k, true)}>Start with a stranded center</Button></Stepper></div>
    </div>
  );
}
