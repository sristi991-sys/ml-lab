import { spawn } from 'node:child_process';
import path from 'node:path';
import { python, ROOT } from './python.js';

export class BusyError extends Error {}

/** Runs the Python judge with bounded concurrency. The child gets none of the server's secrets. */
export function createJudge({ sandbox, workers = 2, maxQueue = 60 }) {
  const env = { SANDBOX_DRIVER: sandbox.driver, SANDBOX_IMAGE: sandbox.image, PYTHONDONTWRITEBYTECODE: '1' };
  for (const k of ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR', 'DOCKER_HOST']) if (process.env[k]) env[k] = process.env[k];
  const queue = [];
  let running = 0;

  function exec(script, input) {
    return new Promise((resolve, reject) => {
      const p = spawn(python(), ['-I', path.join(ROOT, 'grader', script)], { env, windowsHide: true });
      const out = [], err = [];
      const timer = setTimeout(() => p.kill(), 120_000);
      p.stdout.on('data', (d) => out.push(d));
      p.stderr.on('data', (d) => err.push(d));
      p.stdin.on('error', () => {});
      p.on('error', reject);
      p.on('close', (code) => {
        clearTimeout(timer);
        try { if (code === 0) return resolve(JSON.parse(Buffer.concat(out).toString('utf8'))); } catch { /* fall through */ }
        reject(new Error(`${script} exited with ${code}: ${Buffer.concat(err).toString('utf8').slice(-1500)}`));
      });
      p.stdin.end(JSON.stringify(input));
    });
  }
  function next() {
    while (running < workers && queue.length) {
      const { args, resolve, reject } = queue.shift();
      running++;
      exec(...args).then(resolve, reject).finally(() => { running--; next(); });
    }
  }
  const enqueue = (...args) => new Promise((resolve, reject) => {
    if (queue.length >= maxQueue) return reject(new BusyError('The judge is busy. Try again in a minute.'));
    queue.push({ args, resolve, reject });
    next();
  });
  return { grade: (job) => enqueue('judge.py', job), autograd: (net) => enqueue('autograd.py', net) };
}
