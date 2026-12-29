import { useEffect, useRef, useState } from 'react';
import { put, useApi } from '../api.js';
import { ago } from '../format.js';
import { createKey, openKey, seal, session, unseal } from '../notes-crypto.js';
import { Button, Check, Field, Load, Notice, useAction } from '../ui.jsx';

function Pad({ slug, note }) {
  const [text, setText] = useState(null), [state, setState] = useState(note ? `Saved ${ago(note.updatedAt)}` : ''), [error, setError] = useState(null), timer = useRef(null);
  useEffect(() => { note ? unseal(session.key, note.ciphertext, slug).then(setText, () => setError('This note could not be decrypted.')) : setText(''); return () => clearTimeout(timer.current); }, []);
  const edit = (v) => { setText(v); setState('Editing'); clearTimeout(timer.current); timer.current = setTimeout(async () => { try { await put('/notes/' + slug, { ciphertext: await seal(session.key, v, slug) }); setState('Saved, encrypted'); } catch (e) { setState(''); setError(`Not saved: ${e.message}`); } }, 700); };
  return <>{error && <Notice kind="bad">{error}</Notice>}{text !== null && <Field label="Your notes" hint={state || 'Encrypted in your browser before saving.'}>{(p) => <textarea {...p} rows={16} value={text} maxLength={100000} onChange={(e) => edit(e.target.value)} />}</Field>}</>;
}
export default function Notes({ slug }) {
  const q = useApi('/notes/' + slug), [, redraw] = useState(0), [reset, setReset] = useState(false);
  const act = useAction(async (e) => {
    const f = new FormData(e.target), pass = f.get('pass'), params = q.data.key;
    if (params && !reset) session.key = await openKey(pass, params);
    else { if (pass !== f.get('again')) throw new Error('The two passphrases do not match.'); const k = await createKey(pass); await put('/notes-key', { ...k.params, reset }); session.key = k.key; setReset(false); await q.reload(); }
    redraw((n) => n + 1);
  });
  return <Load of={q}>{(d) => {
    if (session.key && d.key) return <Pad slug={slug} note={d.note} />;
    const make = !d.key || reset;
    return <form onSubmit={act.run}><h2>{make ? 'Create a notes passphrase' : 'Unlock your notes'}</h2><p>{make ? 'Your notes are encrypted in this browser. The server only stores the scrambled text, so nobody running this site can read them.' : 'Enter your notes passphrase. It stays in this tab.'}</p>
      {make && <Notice kind="warn">There is no recovery. If you forget this passphrase, your notes are gone.{reset && ' Continuing deletes the notes you have now.'}</Notice>}
      <Field key={make ? 'n' : 'c'} label="Notes passphrase" name="pass" type="password" autoComplete="off" minLength={make ? 10 : 1} required />{make && <Field label="Repeat it" name="again" type="password" autoComplete="off" required />}{reset && <Check label="Delete my existing notes" required />}{act.error && <Notice kind="bad">{act.error.message}</Notice>}
      <div className="row"><Button kind="main" type="submit" busy={act.busy}>{make ? 'Create' : 'Unlock'}</Button>{!make && <button className="link" type="button" onClick={() => setReset(true)}>I forgot it</button>}{reset && <Button kind="quiet" onClick={() => setReset(false)}>Cancel</Button>}</div></form>;
  }}</Load>;
}
