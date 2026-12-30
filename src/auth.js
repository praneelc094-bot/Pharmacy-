import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { UserError } from './util.js';
import { tr } from './lang.js';

const kdf = promisify(scrypt), OPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const sha = (s) => createHash('sha256').update(s).digest('hex');
export const token = () => randomBytes(32).toString('base64url');

export async function hashPassword(p) {
  if (typeof p !== 'string' || p.length < 10) throw new UserError('Use a password of at least 10 characters.');
  if (p.length > 200) throw new UserError('That password is too long.');
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await kdf(p, salt, 32, OPT)).toString('base64')}`;
}
const DUMMY = await hashPassword(token());
export async function checkPassword(p, stored) {
  const [salt, want] = (stored || DUMMY).split('.').map((x) => Buffer.from(x, 'base64'));
  const got = await kdf(String(p ?? '').slice(0, 200), salt, 32, OPT);
  return timingSafeEqual(got, want) && !!stored;
}

/** A login is an email, or a 10-digit mobile number however it was typed. */
export function normalLogin(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 120) return s;
  const d = s.replace(/[\s()-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, '');
  if (/^[6-9]\d{9}$/.test(d)) return d;
  throw new UserError('Enter an email address or a 10-digit mobile number.');
}

const SESSION = 14 * 864e5, INVITE = 7 * 864e5;
export async function startSession(db, userId) {
  const t = token();
  await db.run('DELETE FROM sessions WHERE until<?', Date.now());
  await db.run('INSERT INTO sessions(token_hash,user_id,until) VALUES(?,?,?)', sha(t), userId, Date.now() + SESSION);
  return { value: t, maxAge: SESSION };
}
export const sessionUser = async (db, t) => t ? db.get(`SELECT u.id,u.store_id,u.role,u.name,u.login FROM sessions s JOIN users u ON u.id=s.user_id
  WHERE s.token_hash=? AND s.until>? AND u.active=1`, sha(t), Date.now()) : undefined;
export async function makeInvite(db, userId) {
  const t = token();
  await db.run('UPDATE users SET invite_hash=?, invite_until=? WHERE id=?', sha(t), Date.now() + INVITE, userId);
  return t;
}
export const invited = (db, t) => db.get('SELECT * FROM users WHERE invite_hash=? AND invite_until>? AND active=1', sha(String(t)), Date.now());
export const setPassword = (db, userId, hash) => db.tx(async (t) => {
  await t.run('UPDATE users SET password=?, invite_hash=NULL, invite_until=NULL WHERE id=?', hash, userId);
  await t.run('DELETE FROM sessions WHERE user_id=?', userId);
});

/** Counts attempts in memory; enough for a single server. */
export function limiter(max, windowMs) {
  const hits = new Map();
  return {
    check(k) {
      const h = hits.get(k);
      if (h && h.until > Date.now() && h.n >= max) throw new UserError(tr`Too many attempts. Try again in ${Math.ceil((h.until - Date.now()) / 60000)} minutes.`);
    },
    add(k) {
      if (hits.size > 5000) for (const [x, h] of hits) if (h.until < Date.now()) hits.delete(x);
      const h = hits.get(k);
      if (h && h.until > Date.now()) h.n++; else hits.set(k, { n: 1, until: Date.now() + windowMs });
    },
    clear: (k) => hits.delete(k),
  };
}
