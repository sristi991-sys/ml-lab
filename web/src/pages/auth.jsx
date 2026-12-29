import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { api, post, useApi, useMe } from '../api.js';
import { zone } from '../format.js';
import { Button, Field, Notice, useAction, useTitle } from '../ui.jsx';

const ERRORS = {
  failed: 'That sign-in did not go through. Try again.', 'unverified-email': 'Your account there has no verified email address. Verify it with the provider, then try again.',
  'connected-elsewhere': 'That account is already connected to a different ML Lab profile.', 'too-many': 'Several confirmation emails were already sent to that address. Use the latest one, or try again in an hour.',
};
// Only paths on this site, so a crafted link cannot send people elsewhere after signing in.
const safe = (p) => (p && /^\/(?![/\\])/.test(p) ? p : '/');

function Providers({ verb }) {
  const { data } = useApi('/auth/providers');
  const off = data && ['google', 'github'].filter((p) => !data[p]);
  const one = (id, name) => data?.[id] ? <a className="btn" href={`/api/auth/${id}`}>{verb} with {name}</a> : <Button disabled>{verb} with {name}</Button>;
  return <>{one('google', 'Google')}{one('github', 'GitHub')}{off?.length > 0 && <p className="hint">{off.map((p) => (p === 'google' ? 'Google' : 'GitHub')).join(' and ')} sign-in needs keys in the server's .env file. See docs/SETUP.md.</p>}<div className="or">or use email</div></>;
}
const Sent = ({ email, children }) => {
  const { data } = useApi('/auth/providers');
  return <div className="auth"><h1>Check your inbox</h1><p>{children} <strong>{email}</strong>.</p><p className="dim">Nothing after a few minutes? Look in spam, or go back and check the address.</p>{data?.mailToDisk && <Notice kind="warn">This server has no email set up. The message was saved in the data/outbox folder.</Notice>}</div>;
};

export function SignIn() {
  useTitle('Sign in');
  const [q] = useSearchParams(), { me, reload } = useMe(), go = useNavigate();
  const act = useAction(async (e) => { const f = new FormData(e.target); await post('/auth/signin', { email: f.get('email'), password: f.get('password') }); await reload(); go(safe(q.get('next')), { replace: true }); });
  if (me) return <Navigate to={safe(q.get('next'))} replace />;
  if (q.get('confirm')) return <Sent email={`the address on your ${q.get('confirm') === 'github' ? 'GitHub' : 'Google'} account`}>One more step. We sent a link to confirm</Sent>;
  return <div className="auth"><h1>Sign in</h1>{q.get('error') && <Notice kind="bad">{ERRORS[q.get('error')] || ERRORS.failed}</Notice>}<Providers verb="Continue" />
    <form onSubmit={act.run}><Field label="Email" name="email" type="email" autoComplete="email" required /><Field label="Password" name="password" type="password" autoComplete="current-password" required />{act.error && <Notice kind="bad">{act.error.message}</Notice>}<Button kind="main" type="submit" busy={act.busy}>Sign in</Button></form>
    <p><Link to="/forgot">Forgot your password?</Link></p><p>New here? <Link to="/signup">Create an account</Link></p></div>;
}
export function SignUp() {
  useTitle('Sign up');
  const { me } = useMe(), [sent, setSent] = useState(null);
  const act = useAction(async (e) => { const email = new FormData(e.target).get('email'); await post('/auth/signup', { email }); setSent(email); });
  if (me) return <Navigate to="/" replace />;
  if (sent) return <Sent email={sent}>We sent a link to confirm</Sent>;
  return <div className="auth"><h1>Create your account</h1><Providers verb="Sign up" /><form onSubmit={act.run}><Field label="Email" name="email" type="email" autoComplete="email" required hint="We send a link to confirm it. You choose a password after that." error={act.error?.message} /><Button kind="main" type="submit" busy={act.busy}>Send link</Button></form><p>Already have an account? <Link to="/signin">Sign in</Link></p></div>;
}
export function Forgot() {
  useTitle('Reset password');
  const [sent, setSent] = useState(null);
  const act = useAction(async (e) => { const email = new FormData(e.target).get('email'); await post('/auth/forgot', { email }); setSent(email); });
  if (sent) return <Sent email={sent}>If there is an account, a reset link is on its way to</Sent>;
  return <div className="auth"><h1>Reset your password</h1><form onSubmit={act.run}><Field label="Email" name="email" type="email" autoComplete="email" required error={act.error?.message} /><Button kind="main" type="submit" busy={act.busy}>Send reset link</Button></form></div>;
}
function useToken() { // take the token out of the address bar and history straight away
  const [t] = useState(() => location.hash.slice(1));
  useEffect(() => { if (location.hash) history.replaceState(history.state, '', location.pathname); }, []);
  return t;
}
export function Verify() {
  useTitle('Confirm email');
  const token = useToken(), { reload } = useMe(), go = useNavigate();
  const act = useAction(async () => { const r = await post('/auth/verify', { token }); await reload(); go(r.onboarded ? '/' : '/onboarding', { replace: true }); });
  return <div className="auth"><h1>Confirm your email</h1>{act.error && <Notice kind="bad">{act.error.message}</Notice>}{token && !act.error ? <Button kind="main" busy={act.busy} onClick={act.run}>Confirm and continue</Button> : <Button to="/signup">Request a new link</Button>}</div>;
}
export function Reset() {
  useTitle('New password');
  const token = useToken(), { reload } = useMe(), go = useNavigate();
  const act = useAction(async (e) => { const r = await post('/auth/reset', { token, password: new FormData(e.target).get('password') }); await reload(); go(r.onboarded ? '/' : '/onboarding', { replace: true }); });
  return <div className="auth"><h1>Choose a new password</h1><form onSubmit={act.run}><Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters. A few unrelated words work well. You will be signed out everywhere else." />{act.error && <Notice kind="bad">{act.error.message}</Notice>}<Button kind="main" type="submit" busy={act.busy}>Save password</Button></form></div>;
}
export function Onboarding() {
  useTitle('Set up your profile');
  const { me, reload } = useMe(), go = useNavigate(), [handle, setHandle] = useState(''), [check, setCheck] = useState(null);
  useEffect(() => {
    setCheck(null); if (handle.length < 3) return;
    const id = setTimeout(() => api('/auth/handle/' + encodeURIComponent(handle)).then(setCheck, () => {}), 350); return () => clearTimeout(id);
  }, [handle]);
  const act = useAction(async (e) => { const f = new FormData(e.target); await post('/auth/onboarding', { handle, name: f.get('name') ?? '', tz: zone(), password: f.get('password') || undefined }); await reload(); go('/', { replace: true }); });
  if (me.handle && me.hasPassword) return <Navigate to="/" replace />;
  return <div className="auth"><h1>{me.handle ? 'Choose a password' : 'Set up your profile'}</h1>{me.handle && <p>Every account now needs a password. Set one to continue as <strong>{me.handle}</strong>.</p>}<form onSubmit={act.run}>
    {!me.handle && <><Field label="Handle" name="handle" value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="username" required maxLength={20} error={check && !check.ok ? check.reason : null} hint={check?.ok ? 'Available.' : 'Your public name on leaderboards. It cannot be changed later.'} />
    <Field label="Name (optional)" name="name" defaultValue={me.name} autoComplete="name" maxLength={60} /></>}
    {!me.hasPassword && <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters. A few unrelated words work well." />}
    <p className="hint">Your streak follows the {zone()} time zone. You can change it in settings.</p>{act.error && <Notice kind="bad">{act.error.message}</Notice>}<Button kind="main" type="submit" busy={act.busy} disabled={check?.ok === false}>Finish</Button></form></div>;
}
