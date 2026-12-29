import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { Me, post, useApi, useMe } from './api.js';
import { session } from './notes-crypto.js';
import { Button, Icon, Load, useTheme } from './ui.jsx';
import Home from './pages/home.jsx';
import Problems from './pages/problems.jsx';
import { Contests, Contest } from './pages/contests.jsx';
import Profile from './pages/profile.jsx';
import Leaderboard from './pages/leaderboard.jsx';
import Settings from './pages/settings.jsx';
import { Forgot, Onboarding, Reset, SignIn, SignUp, Verify } from './pages/auth.jsx';
const Workspace = lazy(() => import('./pages/workspace.jsx'));
const ContestForm = lazy(() => import('./pages/host.jsx').then((m) => ({ default: m.ContestForm })));
const ProblemForm = lazy(() => import('./pages/host.jsx').then((m) => ({ default: m.ProblemForm })));

function Menu({ me }) {
  const [open, set] = useState(false), ref = useRef(null), btn = useRef(null), { pathname } = useLocation(), { reload } = useMe(), go = useNavigate();
  useEffect(() => set(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const away = (e) => !ref.current.contains(e.target) && set(false), key = (e) => { if (e.key === 'Escape') { set(false); btn.current.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  const out = async () => { await post('/auth/signout'); session.key = null; await reload(); go('/'); };
  return <div className="menu" ref={ref}><button ref={btn} type="button" className="btn btn-quiet" aria-expanded={open} onClick={() => set(!open)}>{me.handle || 'Account'}<Icon name="down" size={13} /></button>
    {open && <div className="menu-list">{me.handle && <><Link to={`/u/${me.handle}`}>Profile</Link><Link to="/contests/new">Host a contest</Link><Link to="/settings">Settings</Link></>}<button type="button" onClick={out}>Sign out</button></div>}</div>;
}
function Top() {
  const { me } = useMe(), [theme, toggle] = useTheme(), s = me?.streak;
  return <header className="top"><a className="skip" href="#main">Skip to content</a><Link className="brand" to="/">ML Lab</Link>
    <nav aria-label="Main"><NavLink to="/problems">Problems</NavLink><NavLink to="/contests">Contests</NavLink><NavLink to="/leaderboard">Leaderboard</NavLink></nav>
    <div className="end">{me?.handle && <Link to={`/u/${me.handle}`} className={'streak' + (s.today ? ' lit' : '')} title={s.today ? 'You solved something today' : 'Solve something today to extend your streak'}><Icon name="flame" /><span className="num">{s.current}</span><span className="sr"> day streak</span></Link>}
      <Button kind="quiet" onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></Button>
      {me ? <Menu me={me} /> : <><Button kind="quiet" to="/signin">Sign in</Button><Button kind="main" to="/signup">Sign up</Button></>}</div></header>;
}
class Boundary extends Component {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidUpdate(p) { if (p.at !== this.props.at && this.state.broken) this.setState({ broken: false }); }
  render() { return this.state.broken ? <div className="blank"><h1>This page hit an error</h1><p>Reloading usually fixes it. Your code drafts are saved in this browser.</p><Button onClick={() => location.reload()}>Reload</Button></div> : this.props.children; }
}
/** Pages for members: sends visitors to sign in, and back again afterwards. */
function Members({ children }) {
  const { me } = useMe(), at = useLocation();
  if (!me) return <Navigate to={`/signin?next=${encodeURIComponent(at.pathname + at.search)}`} replace />;
  return children;
}
export default function App() {
  const q = useApi('/me'), at = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [at.pathname]);
  if (!q.loaded) return <Load of={{}} />;
  if (q.error) return <Load of={q} />;
  const me = q.data;
  const setup = me && !(me.handle && me.hasPassword) && at.pathname !== '/onboarding';
  return <Me.Provider value={{ me, reload: q.reload }}><Top /><main id="main"><Boundary at={at.pathname}><Suspense fallback={<Load of={{}} />}>{setup ? <Navigate to="/onboarding" replace /> : <Routes>
    <Route path="/" element={<Home />} /><Route path="/problems" element={<Problems />} /><Route path="/problems/:slug" element={<Workspace key={at.pathname} />} />
    <Route path="/contests" element={<Contests />} /><Route path="/contests/new" element={<Members><ContestForm /></Members>} /><Route path="/contests/:id" element={<Contest />} /><Route path="/contests/:id/edit" element={<Members><ContestForm /></Members>} /><Route path="/contests/:id/problems/:slug" element={<Members><Workspace key={at.pathname} /></Members>} />
    <Route path="/host/problems/new" element={<Members><ProblemForm /></Members>} /><Route path="/leaderboard" element={<Leaderboard />} /><Route path="/u/:handle" element={<Profile />} /><Route path="/settings" element={<Members><Settings /></Members>} />
    <Route path="/signin" element={<SignIn />} /><Route path="/signup" element={<SignUp />} /><Route path="/verify" element={<Verify />} /><Route path="/forgot" element={<Forgot />} /><Route path="/reset" element={<Reset />} /><Route path="/onboarding" element={<Members><Onboarding /></Members>} />
    <Route path="*" element={<Load of={{ error: { status: 404 } }} />} /></Routes>}</Suspense></Boundary></main></Me.Provider>;
}
