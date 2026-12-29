import path from 'node:path';
import { ROOT } from './python.js';

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const port = Number(env.PORT || 3000);
  const appUrl = (env.APP_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const c = {
    production, port, appUrl,
    origin: new URL(appUrl).origin,
    secure: appUrl.startsWith('https://'),
    trustProxy: Number(env.TRUST_PROXY || 0),
    dataDir: path.resolve(ROOT, env.DATA_DIR || 'data'),
    databaseUrl: env.DATABASE_URL || undefined,
    sessionSecret: env.SESSION_SECRET,
    dataKey: Buffer.from(env.DATA_KEY || '', 'base64'),
    google: { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET },
    github: { id: env.GITHUB_CLIENT_ID, secret: env.GITHUB_CLIENT_SECRET },
    smtp: { host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 465), user: env.SMTP_USER, pass: env.SMTP_PASS },
    mailFrom: env.MAIL_FROM || (env.SMTP_USER ? `ML Lab <${env.SMTP_USER}>` : 'ML Lab <no-reply@localhost>'),
    sandbox: { driver: env.SANDBOX_DRIVER || 'local', image: env.SANDBOX_IMAGE || 'ml-lab-sandbox' },
    judgeWorkers: Number(env.JUDGE_WORKERS || 2),
    rateScale: 1,
  };
  if (!c.sessionSecret || c.sessionSecret.length < 32) throw new Error('SESSION_SECRET is missing or short. Run: npm run setup');
  if (c.dataKey.length !== 32) throw new Error('DATA_KEY must be 32 random bytes in base64. Run: npm run setup');
  if (production) {
    if (!c.databaseUrl) throw new Error('DATABASE_URL is required in production. The embedded database is for development.');
    if (!c.secure) throw new Error('APP_URL must start with https:// in production.');
    if (c.sandbox.driver !== 'docker') throw new Error('SANDBOX_DRIVER must be docker in production. The local driver is not a security boundary.');
    if (!c.smtp.host) throw new Error('SMTP_HOST is required in production: sign-up and reminders depend on email.');
  }
  return c;
}
