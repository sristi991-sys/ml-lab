// npm run keys: asks for each key and saves it in .env. Secrets show only as stars.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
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

/** Yields one line per call. In a terminal, secrets appear as stars and Ctrl+V pastes. */
function reader(input, screen) {
  if (!input.isTTY) {
    const lines = createInterface({ input })[Symbol.asyncIterator]();
    return { ask: async () => { const { value, done } = await lines.next(); screen.write('\n'); return done ? null : value; }, close() {} };
  }
  input.setRawMode(true);
  input.setEncoding('utf8');
  let line = '', secret = false, answer = null;
  const add = (text) => {
    const clean = text.replace(/[\x00-\x1f\x7f]/g, '');
    line += clean;
    screen.write(secret ? '*'.repeat(clean.length) : clean);
  };
  input.on('data', (data) => {
    const text = data.replace(/\x1b\[[0-9;?]*[A-Za-z~]/g, ''); // arrow keys and paste markers
    for (const c of text) {
      if (c === '\x03') { screen.write('\nStopped. Keys already saved are kept.\n'); input.setRawMode(false); process.exit(0); }
      else if (c === '\r' || c === '\n') { if (answer) { const done = answer, value = line; answer = null; line = ''; screen.write('\n'); done(value); } }
      else if (c === '\x7f' || c === '\b') { if (line) { line = line.slice(0, -1); screen.write('\b \b'); } }
      else if (c === '\x15') { screen.write('\b \b'.repeat(line.length)); line = ''; } // Ctrl+U clears
      else if (c === '\x16') { try { add(clipboard().trim()); } catch { screen.write('(could not read the clipboard, right-click to paste) '); } }
      else add(c);
    }
  });
  return { ask: (hidden) => new Promise((r) => { secret = hidden; answer = r; }), close: () => { input.setRawMode(false); input.pause(); } };
}
const clipboard = () => process.platform === 'win32'
  ? execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  : execFileSync(process.platform === 'darwin' ? 'pbpaste' : 'wl-paste', { encoding: 'utf8' });
const keyboard = reader(process.stdin, process.stdout);

console.log('Paste each key and press Enter. Ctrl+V or right-click pastes. Secrets appear as stars. Press Enter alone to skip one.\n');
ask: for (const { key, label, shown, ok, hint, clean = (v) => v } of KEYS) {
  const has = Boolean(parseEnv(text)[key]);
  for (;;) {
    process.stdout.write(`${label}${has ? ' (already set, Enter keeps it)' : ''}: `);
    const raw = await keyboard.ask(!shown);
    if (raw === null) break ask;
    const value = clean(raw.trim());
    if (!value) break;
    if (!ok.test(value) || /['"\\]/.test(value)) { console.log(`  That does not look right: ${hint}. Try again.`); continue; }
    save(key, value);
    console.log('  Saved.');
    break;
  }
}
keyboard.close();
const env = parseEnv(text);
if (env.SMTP_USER && env.SMTP_PASS && !env.SMTP_HOST) save('SMTP_HOST', 'smtp.gmail.com');
console.log('\nWhat is set now:');
for (const { key, label } of KEYS) console.log(`  ${env[key] ? 'yes' : 'no '}  ${label}`);
