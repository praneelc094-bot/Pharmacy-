// Forgot the admin password? This prints a link, good for 7 days, to choose a new one.
// It needs DATABASE_URL, so only someone who already has the database password can use it.
import { connect } from '../src/db.js';
import { makeInvite } from '../src/auth.js';

const { DATABASE_URL, BASE_URL, PORT } = process.env;
if (!DATABASE_URL) { console.error('DATABASE_URL is missing from .env.'); process.exit(1); }
const db = connect(DATABASE_URL), admin = await db.get("SELECT id,login FROM users WHERE role='admin' AND active=1 ORDER BY id");
if (admin) console.log(`\nStart the site, then open this link to set a new password for ${admin.login}:\n${(BASE_URL || `http://localhost:${PORT || 4100}`).replace(/\/+$/, '')}/invite/${await makeInvite(db, admin.id)}\n`);
else console.log('There is no admin login yet. Start the site and open /setup.');
await db.close();
