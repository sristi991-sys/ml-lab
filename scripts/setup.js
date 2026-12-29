// One-time setup: Python environment, .env with fresh secrets. Safe to run again.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/python.js';

const run = (cmd, args) => spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' }).status === 0;
const works = (cmd, args) => spawnSync(cmd, [...args, '-c', 'import sys; assert sys.version_info >= (3, 11)'], { stdio: 'ignore' }).status === 0;
const venv = path.join(ROOT, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

if (!existsSync(venv)) {
  // `py` first: on Windows, `python` may be a Microsoft Store shortcut that does nothing.
  const found = [['py', ['-3']], ['python3', []], ['python', []]].find(([c, a]) => works(c, a));
  if (!found) { console.error('Python 3.11 or newer was not found. Install it from https://www.python.org/downloads/'); process.exit(1); }
  if (!run(found[0], [...found[1], '-m', 'venv', '.venv'])) process.exit(1);
}
console.log('Installing Python packages. PyTorch is large, so the first time takes a while.');
if (!run(venv, ['-m', 'pip', 'install', '-q', '-r', 'requirements.txt'])) process.exit(1);

const env = path.join(ROOT, '.env');
if (existsSync(env)) console.log('.env already exists, left as it is.');
else {
  writeFileSync(env, readFileSync(path.join(ROOT, '.env.example'), 'utf8')
    .replace(/^SESSION_SECRET=.*$/m, `SESSION_SECRET=${randomBytes(32).toString('hex')}`)
    .replace(/^DATA_KEY=.*$/m, `DATA_KEY=${randomBytes(32).toString('base64')}`), { mode: 0o600 });
  console.log('Created .env with new secrets.');
}
console.log('Ready. Next: npm run dev');
