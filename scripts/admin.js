// npm run admin -- role <handle> <user|organizer|admin>
import { loadConfig } from '../server/config.js';
import { openDb } from '../server/db.js';

const [cmd, handle, role] = process.argv.slice(2);
if (cmd !== 'role' || !handle || !['user', 'organizer', 'admin'].includes(role)) { console.error('Usage: npm run admin -- role <handle> <user|organizer|admin>'); process.exit(1); }
const db = openDb(loadConfig().dataDir);
console.log(db.run('UPDATE users SET role = ? WHERE handle = ?', role, handle).changes ? `${handle} is now: ${role}` : `No user called ${handle}`);
db.close();
