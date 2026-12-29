import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { openDb } from '../server/db.js';

export const PASSWORD = 'correct horse battery';

/** A judge that accepts code containing "good" and rejects the rest. Python has its own tests. */
export const fakeJudge = {
  grade: async ({ code, mode }) => {
    const ok = code.includes('good'), score = ok ? 100 : code.includes('half') ? 50 : 0;
    return { status: ok ? 'accepted' : 'wrong_answer', score, passed: score / 50, total: 2, ms: 1, message: ok ? null : 'secret diagnosis',
      tests: [{ name: 'Sample', sample: true, status: 'passed', message: null }, ...(mode === 'run' ? [] : [{ name: 'Edge', sample: false, status: ok ? 'passed' : 'failed', message: ok ? null : 'secret diagnosis' }])] };
  },
};

/** In-memory PostgreSQL, or a private schema on the server in TEST_DATABASE_URL. */
async function testDb() {
  const server = process.env.TEST_DATABASE_URL;
  if (!server) return openDb();
  const { default: pg } = await import('pg');
  const schema = `test_${randomBytes(6).toString('hex')}`, c = new pg.Client(server);
  await c.connect(); await c.query(`CREATE SCHEMA ${schema}`); await c.end();
  const u = new URL(server);
  u.searchParams.set('options', `-c search_path=${schema}`);
  return openDb({ url: u.href });
}

export async function start({ env = {}, rateScale = 1000, ...options } = {}) {
  const config = loadConfig({ PORT: '0', SESSION_SECRET: 'x'.repeat(40), DATA_KEY: randomBytes(32).toString('base64'), ...env });
  config.rateScale = rateScale;
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  config.appUrl = config.origin = `http://localhost:${server.address().port}`;
  const base = `http://127.0.0.1:${server.address().port}`;
  const mail = [];
  const db = await testDb();
  const built = await createApp(config, { db, judge: fakeJudge, transport: { sendMail: async (m) => { mail.push(m); } }, ...options });
  server.on('request', built.app);

  function client() {
    const jar = new Map();
    const call = async (method, url, body, headers = {}) => {
      const res = await fetch(url.startsWith('http') ? url.replace('//localhost', '//127.0.0.1') : base + url, {
        method, redirect: 'manual', body: body === undefined ? undefined : JSON.stringify(body),
        headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(method === 'GET' ? {} : { origin: config.origin }), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      });
      for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); kv.slice(i + 1) ? jar.set(kv.slice(0, i), kv.slice(i + 1)) : jar.delete(kv.slice(0, i)); }
      const text = await res.text();
      let data = text; try { data = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, data, headers: res.headers };
    };
    return { jar, call, get: (u, h) => call('GET', u, undefined, h), post: (u, b = {}, h) => call('POST', u, b, h), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u) };
  }
  const tokenFrom = (m) => m.text.match(/#([\w-]+)/)[1];
  async function join(handle, extra = {}) {
    const c = client(), email = `${handle.toLowerCase()}@example.test`;
    await c.post('/api/auth/signup', { email });
    await built.mailer.flush();
    await c.post('/api/auth/verify', { token: tokenFrom(mail.findLast((m) => m.to === email)) });
    const r = await c.post('/api/auth/onboarding', { handle, name: handle, tz: 'Asia/Kolkata', password: PASSWORD, ...extra });
    if (r.status !== 200) throw new Error(JSON.stringify(r.data));
    return Object.assign(c, { email, id: (await db.get('SELECT id FROM users WHERE handle = ?', handle)).id });
  }
  return { ...built, db, config, mail, client, join, tokenFrom, stop: async () => { await new Promise((r) => { server.close(r); server.closeAllConnections(); }); await db.close(); } };
}
