import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { auth } from './auth.js';
import { contests } from './contests.js';
import { createContestJobs } from './contest-jobs.js';
import { createVault } from './crypto.js';
import { openDb } from './db.js';
import { HttpError, sameOrigin } from './http.js';
import { createJudge } from './judge.js';
import { createMailer } from './mail.js';
import { problems } from './problems.js';
import { ROOT } from './python.js';
import { sessions } from './session.js';
import { users } from './users.js';

/** Overrides exist for tests: db, judge, mail transport and OAuth endpoints. */
export async function createApp(config, { dev = false, db = openDb(config.dataDir), transport, oauth, judge = createJudge({ sandbox: config.sandbox, workers: config.judgeWorkers }) } = {}) {
  const app = express();
  const vault = createVault(config.dataKey);
  const mailer = createMailer({ db, vault, config, transport });
  const jobs = createContestJobs({ db, vault, mailer, config });
  // Anything mid-judging when the server stopped is marked as our fault and costs no penalty.
  db.run("UPDATE submissions SET status = 'judge_error' WHERE status = 'pending'");

  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: dev ? false : { useDefaults: false, directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], // KaTeX and CodeMirror set inline styles
      imgSrc: ["'self'", 'data:'], fontSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"],
    } },
    referrerPolicy: { policy: 'same-origin' }, strictTransportSecurity: config.secure ? { maxAge: 31536000, includeSubDomains: true } : false,
  }));
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(sameOrigin(config.origin));
  app.use('/api', express.json({ limit: '600kb' }));
  const session = sessions(db, config);
  app.use('/api', (req, res, next) => session(req, res, next));

  const api = express.Router();
  const p = problems({ db, vault, config, judge });
  const authRouter = auth({ app, db, vault, config, mailer, oauth });
  api.use('/auth', authRouter);
  api.use(users({ db, vault }));
  api.use(p.router);
  api.use(contests({ db, config, jobs, problems: p }));
  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use('/api', api);

  app.use('/api', (err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That is too large.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON.' });
    const ref = randomBytes(4).toString('hex'); // the detail stays in the server log
    console.error(`[error ${ref}] ${req.method} ${req.path}`, err);
    res.status(500).json({ error: `Something broke on our side. Reference ${ref}.` });
  });

  if (dev) {
    const { createServer } = await import('vite');
    app.use((await createServer({ root: path.join(ROOT, 'web'), server: { middlewareMode: true } })).middlewares);
  } else {
    const dist = path.join(ROOT, 'web', 'dist');
    app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(dist));
    app.get('/{*path}', (req, res) => existsSync(dist) ? res.sendFile(path.join(dist, 'index.html')) : res.status(503).send('Run npm run build first.'));
  }
  return { app, db, vault, mailer, jobs };
}
