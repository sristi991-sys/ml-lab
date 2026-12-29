import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const { app, db, mailer, jobs } = await createApp(config, { dev: process.argv.includes('--dev') });
const tick = () => jobs.tick().catch((e) => console.error('[jobs]', e));
const timer = setInterval(tick, 20_000);
tick();

const server = app.listen(config.port, config.production ? undefined : '127.0.0.1', (err) => {
  if (err) { console.error(err.message); process.exit(1); }
  console.log(`ML Lab is running at ${config.appUrl}`);
  if (!mailer.live) console.log('Email is not configured: messages are saved in data/outbox.');
  if (!config.google.id) console.log('Google sign-in is off: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.');
  if (!config.github.id) console.log('GitHub sign-in is off: set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env.');
  if (config.sandbox.driver === 'local') console.log('Grader sandbox: local mode, for your own machine only.');
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { clearInterval(timer); server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); });
