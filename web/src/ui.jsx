import MarkdownIt from 'markdown-it';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';

export const cx = (...a) => a.filter(Boolean).join(' ');

export function useTitle(t) { useEffect(() => { document.title = t ? `${t} · ML Lab` : 'ML Lab'; }, [t]); }
export function useNow(every = 1000) {
  const [now, set] = useState(Date.now);
  useEffect(() => { const id = setInterval(() => set(Date.now()), every); return () => clearInterval(id); }, [every]);
  return now;
}
export function useTheme() {
  const [theme, set] = useState(document.documentElement.dataset.theme);
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* not saved */ }
    window.dispatchEvent(new Event('themechange'));
    set(next);
  };
  return [theme, toggle];
}

// ---- icons: one colour, drawn on a 16px grid ----
const PATHS = {
  check: 'M3 8.5l3.2 3.2L13 4.8', cross: 'M4 4l8 8M12 4l-8 8', clock: 'M8 4.5V8l2.3 1.6M14 8A6 6 0 112 8a6 6 0 0112 0z', dash: 'M4 8h8',
  play: 'M5 3.5v9l7-4.5z', pause: 'M5.5 3.5v9M10.5 3.5v9', sun: 'M8 5.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6zM8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1',
  moon: 'M13 9.6A5.6 5.6 0 016.4 3 5.6 5.6 0 1013 9.6z', flame: 'M8 1.8c.4 2.4 3.8 3.8 3.8 7.4a3.8 3.8 0 01-7.6 0c0-1.5.7-2.4 1.5-3.2.2 1 .7 1.5 1.3 1.7C6.700 5.600 6.900 3.300 8 1.800z',
  lock: 'M4.500 7.500h7v6h-7zM5.800 7.500V5.200a2.200 2.200 0 014.400 0v2.300', up: 'M8 12.500v-9M4.500 7L8 3.500 11.500 7', down: 'M8 3.500v9M4.500 9L8 12.500 11.500 9', menu: 'M2.500 4.500h11M2.500 8h11M2.500 11.500h11',
};
export const Icon = ({ name, size = 16, label }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}><path d={PATHS[name]} /></svg>
);

// ---- controls ----
export function Button({ kind = 'plain', busy, children, className, to, ...p }) {
  const c = cx('btn', `btn-${kind}`, className);
  if (to) return <Link className={c} to={to} {...p}>{children}</Link>;
  return <button type="button" {...p} className={c} disabled={p.disabled || busy} aria-busy={busy || undefined}>{children}</button>;
}
export function Field({ label, hint, error, children, ...p }) {
  const id = useId();
  const props = { id, 'aria-describedby': hint || error ? id + 'h' : undefined, 'aria-invalid': error ? true : undefined, ...p };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children ? children(props) : <input {...props} />}
      {(error || hint) && <p id={id + 'h'} className={error ? 'error' : 'hint'}>{error || hint}</p>}
    </div>
  );
}
export const Check = ({ label, hint, ...p }) => (
  <label className="check"><input type="checkbox" {...p} /><span>{label}{hint && <small>{hint}</small>}</span></label>
);
export const Notice = ({ kind = 'info', children }) => <div className={`notice notice-${kind}`} role={kind === 'bad' ? 'alert' : 'status'}>{children}</div>;

/** Runs an async action with busy and error state. */
export function useAction(fn) {
  const [state, set] = useState({ busy: false, error: null });
  const run = async (...a) => {
    if (a[0]?.preventDefault) a[0].preventDefault();
    set({ busy: true, error: null });
    try { const r = await fn(...a); set({ busy: false, error: null }); return r; }
    catch (error) { set({ busy: false, error }); }
  };
  return { ...state, run, clear: () => set({ busy: false, error: null }) };
}

export function Tabs({ tabs, value, onChange, label }) {
  const refs = useRef({});
  const key = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = tabs.findIndex(([id]) => id === value), next = tabs[(i + step + tabs.length) % tabs.length][0];
    onChange(next);
    refs.current[next]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={key}>
      {tabs.map(([id, name]) => <button key={id} ref={(el) => { refs.current[id] = el; }} role="tab" type="button" aria-selected={id === value} tabIndex={id === value ? 0 : -1} onClick={() => onChange(id)}>{name}</button>)}
    </div>
  );
}

/** Native dialog: focus trapping, Escape and the backdrop come with it. */
export function Dialog({ open, onClose, title, children }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-label={title}><div className="dialog"><h2>{title}</h2>{open && children}</div></dialog>;
}

export function Load({ of, children, empty }) {
  if (of.error && !of.data) return of.error.status === 404
    ? <div className="blank"><h1>Not found</h1><p>This page does not exist, or you do not have access to it.</p><Button to="/problems">Browse problems</Button></div>
    : <div className="blank"><p>{of.error.message}</p><Button onClick={of.reload}>Try again</Button></div>;
  if (!of.data) return <div className="loading" role="status" aria-label="Loading"><i /><i /><i /></div>;
  if (empty && !of.data.length) return empty;
  return children(of.data);
}

export const Difficulty = ({ children }) => <span className={`diff diff-${children?.toLowerCase()}`}>{children}</span>;
export const Verdict = ({ status, children }) => {
  const icon = { accepted: 'check', passed: 'check', time_limit: 'clock', timeout: 'clock', skipped: 'dash', pending: 'clock', judge_error: 'dash' }[status] || 'cross';
  return <span className={cx('verdict', icon === 'check' ? 'good' : icon === 'dash' ? 'dim' : 'bad')}><Icon name={icon} /> {children}</span>;
};
export const User = ({ handle, rating }) => <Link className="user" to={`/u/${handle}`}>{handle}{rating != null && <span className="num dim"> {rating}</span>}</Link>;

// ---- markdown with maths. Raw HTML is off, so text written by hosts cannot inject markup. ----
const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
const tex = (s, displayMode) => katex.renderToString(s, { displayMode, throwOnError: false, trust: false, maxExpand: 200, maxSize: 20 });
md.inline.ruler.before('escape', 'math', (state, silent) => {
  if (state.src[state.pos] !== '$') return false;
  const double = state.src[state.pos + 1] === '$', mark = double ? '$$' : '$', from = state.pos + mark.length, end = state.src.indexOf(mark, from);
  if (end <= from || (!double && /\s/.test(state.src[from]))) return false;
  if (!silent) { const t = state.push('math', '', 0); t.content = state.src.slice(from, end); t.meta = double; }
  state.pos = end + mark.length;
  return true;
});
md.renderer.rules.math = (t, i) => tex(t[i].content, t[i].meta);
md.renderer.rules.image = (t, i) => md.utils.escapeHtml(t[i].content); // no remote images: they would leak visitors' addresses
const open = md.renderer.rules.link_open || ((t, i, o, e, s) => s.renderToken(t, i, o));
md.renderer.rules.link_open = (t, i, ...r) => { t[i].attrSet('rel', 'noopener noreferrer nofollow'); t[i].attrSet('target', '_blank'); return open(t, i, ...r); };
export function Markdown({ children }) {
  const html = useMemo(() => md.render(children || ''), [children]);
  return <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />;
}
