// npm run admin -- role <handle> <user|organizer|admin>
import { loadConfig } from '../server/config.js';
import { openDb } from '../server/db.js';

const [cmd, handle, role] = process.argv.slice(2);
if (cmd !== 'role' || !handle || !['user', 'organizer', 'admin'].includes(role)) { console.error('Usage: npm run admin -- role <handle> <user|organizer|admin>'); process.exit(1); }
const config = loadConfig();
const db = await openDb({ url: config.databaseUrl, dataDir: config.dataDir });
const { changes } = await db.run('UPDATE users SET role = ? WHERE lower(handle) = lower(?)', role, handle);
console.log(changes ? `${handle} is now: ${role}` : `No user called ${handle}`);
await db.close();
