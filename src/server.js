import { connect } from './db.js';
import { createApp } from './app.js';
import { token, normalLogin } from './auth.js';

const env = process.env, port = +env.PORT || 4100;
const base = (env.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
const stop = (m) => { console.error(`\nCould not start: ${m}\n`); process.exit(1); };

if (!env.DATABASE_URL) stop('DATABASE_URL is missing. Copy it from Supabase into .env (see "Connect Supabase" in README.md).');
if (env.DATABASE_URL.includes('YOUR-PASSWORD')) stop('open .env and replace YOUR-PASSWORD with your Supabase database password.');
let db, admin;
try { db = connect(env.DATABASE_URL); admin = await db.get("SELECT 1 FROM users WHERE role='admin'"); }
catch (e) { stop(e.code === '28P01' ? 'the database password in .env is not right.' : `Supabase did not accept the connection (${e.code ?? e.message}). Check DATABASE_URL, and that the project is not paused.`); }

// Your own details, shown to the public. One number is used for calls and WhatsApp.
const contact = { email: (env.CONTACT_EMAIL || '').trim(), phone: '' };
if (env.CONTACT_PHONE) {
  try { contact.phone = normalLogin(env.CONTACT_PHONE); } catch { /* reported below */ }
  if (!/^\d{10}$/.test(contact.phone)) stop('CONTACT_PHONE in .env must be a 10-digit mobile number.');
}
const setupKey = env.SETUP_KEY || token().slice(0, 16);
createApp({ db, base, site: env.SITE_NAME || 'Pharmacy Log', setupKey, trustProxy: +env.TRUST_PROXY || 0, contact })
  .listen(port, env.HOST || (env.BASE_URL ? '0.0.0.0' : '127.0.0.1'), () => {
    console.log(`Running at ${base}\nAll records are kept in Supabase.`);
    if (!admin) console.log(`\nFirst run: open ${base}/setup and enter this setup key: ${setupKey}\n`);
  });
