import { useEffect, useRef, useState } from 'react';
import { fmt, Slider } from './plot.jsx';

// A loss surface with two valleys of different depth. Click to drop a starting point.
const bump = (x, y, a, b, s) => Math.exp(-((x - a) ** 2 + (y - b) ** 2) / s);
const f = (x, y) => 1.15 - 0.95 * bump(x, y, 1.15, -0.45, 0.8) - 0.62 * bump(x, y, -1.2, 0.55, 0.6) + 0.35 * bump(x, y, 0.15, 0.75, 0.35) + 0.07 * (x * x + y * y);
const grad = (x, y) => { const h = 1e-4; return [(f(x + h, y) - f(x - h, y)) / (2 * h), (f(x, y + h) - f(x, y - h)) / (2 * h)]; };
const X = 2.45, Y = 1.75;
function descend(x, y, lr) {
  const p = [[x, y]];
  for (let i = 0; i < 160; i++) { const [a, b] = grad(x, y); x -= lr * a; y -= lr * b; p.push([x, y]); if (Math.hypot(a, b) < 4e-3 || Math.hypot(x, y) > 6) break; }
  return p;
}
export default function Terrain() {
  const ref = useRef(null), [lr, setLr] = useState(0.18), [start, setStart] = useState([-0.35, 1.35]), [n, setN] = useState(0), [theme, setTheme] = useState(0);
  const path = descend(...start, lr), done = n >= path.length - 1, end = path.at(-1);
  useEffect(() => { const t = () => setTheme((v) => v + 1); window.addEventListener('themechange', t); window.addEventListener('resize', t); return () => { window.removeEventListener('themechange', t); window.removeEventListener('resize', t); }; }, []);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setN(1e3); return; }
    setN(0); let id, i = 0; const go = () => { setN(++i); if (i < path.length) id = setTimeout(go, 55); }; id = setTimeout(go, 250);
    return () => clearTimeout(id);
  }, [start[0], start[1], lr]);
  const base = useRef(null);
  useEffect(() => { // the map itself, redrawn only when size or theme changes
    const c = ref.current, dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr), css = getComputedStyle(document.documentElement), dark = document.documentElement.dataset.theme === 'dark';
    c.width = w; c.height = h;
    const off = document.createElement('canvas'); off.width = w; off.height = h;
    const g = off.getContext('2d'), img = g.createImageData(w, h);
    const low = dark ? [32, 62, 118] : [183, 208, 250], high = dark ? [23, 29, 28] : [255, 255, 255], ink = dark ? [104, 138, 200] : [92, 128, 205], lv = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) lv[j * w + i] = f(((i / w) * 2 - 1) * X, (1 - (j / h) * 2) * Y) * 15;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const v = lv[j * w + i], band = Math.floor(v), t = Math.min(1, Math.max(0, (band - 3) / 17));
      const slope = Math.abs((lv[j * w + Math.min(w - 1, i + 1)] ?? v) - v) + Math.abs((lv[Math.min(h - 1, j + 1) * w + i] ?? v) - v), edge = Math.min(v - band, band + 1 - v) / (slope || 1);
      const a = Math.max(0, 1 - edge / (0.75 * dpr)) * (band % 5 === 0 ? 0.75 : 0.4), k = (j * w + i) * 4;
      for (let c = 0; c < 3; c++) { const fill = low[c] + (high[c] - low[c]) * t; img.data[k + c] = fill + (ink[c] - fill) * a; }
      img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0); base.current = { off, w, h, dpr, ink: css.getPropertyValue('--ink'), surface: css.getPropertyValue('--surface'), warm: css.getPropertyValue('--s2') };
  }, [theme]);
  useEffect(() => {
    const b = base.current; if (!b) return;
    const g = ref.current.getContext('2d'), at = ([x, y]) => [((x / X + 1) / 2) * b.w, ((1 - y / Y) / 2) * b.h], pts = path.slice(0, n + 1).map(at), r = b.dpr;
    g.drawImage(b.off, 0, 0); g.lineJoin = 'round'; g.lineWidth = 2 * r; g.strokeStyle = b.ink; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.stroke();
    g.fillStyle = b.ink; for (const p of pts) { g.beginPath(); g.arc(...p, 2.6 * r, 0, 7); g.fill(); }
    g.fillStyle = b.warm; g.strokeStyle = b.surface; g.lineWidth = 2.5 * r; g.beginPath(); g.arc(...pts.at(-1), 7.5 * r, 0, 7); g.fill(); g.stroke();
  }, [n, theme, start[0], start[1], lr]);
  const pick = (e) => { const b = ref.current.getBoundingClientRect(); setStart([(((e.clientX - b.left) / b.width) * 2 - 1) * X, (1 - ((e.clientY - b.top) / b.height) * 2) * Y]); };
  const settled = Math.hypot(...grad(...end)) < 0.02;
  const text = !done ? 'Descending' : !settled ? `Still moving after ${path.length - 1} steps. The steps are too large to settle, or too small to arrive.` : f(...end) < 0.4 ? `Reached the deeper valley in ${path.length - 1} steps, at loss ${fmt(f(...end), 2)}.` : `Stuck in the shallower valley after ${path.length - 1} steps, at loss ${fmt(f(...end), 2)}. Try another start.`;
  return (
    <div className="terrain">
      <canvas ref={ref} onClick={pick} role="img" aria-label="Contour map of a loss surface with two valleys, and the path gradient descent takes across it" />
      <div className="terrain-bar"><Slider label="Learning rate" min="0.02" max="2.2" step="0.02" value={lr} onChange={setLr} /><p role="status">{text}{done && <span className="dim"> Click the map to start somewhere else.</span>}</p></div>
    </div>
  );
}
