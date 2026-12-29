// npm run keys: asks for each key and saves it in .env. Nothing typed for a secret is shown.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { parseEnv } from 'node:util';
import { ROOT } from '../server/python.js';

const file = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, '.env');
const KEYS = [
  { key: 'GITHUB_CLIENT_SECRET', label: 'GitHub client secret', ok: /^[a-f0-9]{40}$/i, hint: '40 letters and digits' },
  { key: 'GOOGLE_CLIENT_ID', label: 'Google client ID', shown: true, ok: /^[\w-]+\.apps\.googleusercontent\.com$/, hint: 'it ends in .apps.googleusercontent.com' },
  { key: 'GOOGLE_CLIENT_SECRET', label: 'Google client secret', ok: /^[\w-]{20,}$/, hint: 'it usually starts with GOCSPX-' },
  { key: 'DATABASE_URL', label: 'Neon connection string', ok: /^postgres(ql)?:\/\/[^\s:]+:[^\s@*]+@[^\s@]+\/[^\s]+$/, hint: 'postgresql://..., copied with the password showing, not as ****',
    clean: (v) => v.replace(/^psql\s+/, '').replace(/^['"]|['"]$/g, '') },
  { key: 'SMTP_USER', label: 'Gmail address that sends the emails', shown: true, ok: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, hint: 'name@gmail.com' },
  { key: 'SMTP_PASS', label: 'Gmail app password', ok: /^[a-z]{16}$/i, hint: '16 letters. This is not your normal Gmail password', clean: (v) => v.replace(/\s/g, '') },
];

let text = readFileSync(file, 'utf8');
const save = (key, value) => {
  const line = `${key}=${/[#]/.test(value) ? `'${value}'` : value}`, at = new RegExp(`^${key}=.*$`, 'm');
  text = at.test(text) ? text.replace(at, () => line) : `${text.replace(/\n*$/, '\n')}${line}\n`;
  writeFileSync(file, text, { mode: 0o600 });
};

let hide = false;
const screen = new Writable({ write(chunk, _, done) { if (!hide) process.stdout.write(chunk); done(); } });
const rl = createInterface({ input: process.stdin, output: screen, terminal: Boolean(process.stdin.isTTY), historySize: 0 });
rl.on('SIGINT', () => { hide = false; console.log('\nStopped. Keys already saved are kept.'); process.exit(0); });
const lines = rl[Symbol.asyncIterator]();

console.log('Paste each key and press Enter. Secrets stay invisible as you paste. Press Enter alone to skip one.\n');
ask: for (const { key, label, shown, ok, hint, clean = (v) => v } of KEYS) {
  const has = Boolean(parseEnv(text)[key]);
  for (;;) {
    process.stdout.write(`${label}${has ? ' (already set, Enter keeps it)' : ''}: `);
    hide = !shown;
    const { value: raw, done } = await lines.next();
    hide = false;
    if (!shown) process.stdout.write('\n');
    if (done) break ask;
    const value = clean(raw.trim());
    if (!value) break;
    if (!ok.test(value) || /['"\\]/.test(value)) { console.log(`  That does not look right: ${hint}. Try again.`); continue; }
    save(key, value);
    console.log('  Saved.');
    break;
  }
}
rl.close();
const env = parseEnv(text);
if (env.SMTP_USER && env.SMTP_PASS && !env.SMTP_HOST) save('SMTP_HOST', 'smtp.gmail.com');
console.log('\nWhat is set now:');
for (const { key, label } of KEYS) console.log(`  ${env[key] ? 'yes' : 'no '}  ${label}`);
