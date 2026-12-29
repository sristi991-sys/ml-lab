// Runs each Python test file in its own process, at the same time.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { python, ROOT } from '../server/python.js';

const files = readdirSync(path.join(ROOT, 'tests')).filter((f) => /^test_.*\.py$/.test(f));
const codes = await Promise.all(files.map((f) => new Promise((resolve) => {
  const p = spawn(python(), ['-m', 'pytest', '-q', '-p', 'no:cacheprovider', 'tests/' + f, ...process.argv.slice(2)], { cwd: ROOT });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => { console.log(`== ${f}\n${out.trim()}\n`); resolve(code); });
})));
process.exit(codes.some(Boolean) ? 1 : 0);
