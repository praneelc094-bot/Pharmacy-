// Checks made once, when a login or a password is first chosen. Signing in later does not go through these.
import { Resolver } from 'node:dns/promises';
import { UserError } from './util.js';
import { normalLogin } from './auth.js';
import { tr } from './lang.js';

/* ---------- passwords ---------- */
const COMMON = ['password', 'passwd', 'passcode', 'pass', 'administrator', 'admin', 'qwertyuiop', 'qwerty', 'asdfghjkl', 'asdfgh', 'asdf', 'zxcvbnm', 'zxcvbn', 'zxcv', '1q2w3e4r5t', '1q2w3e4r', '1q2w3e', 'q1w2e3r4', 'letmein', 'welcome', 'iloveyou', 'ilove', 'hello', 'login', 'user', 'test', 'demo', 'secret', 'changeme',
  'pharmacylog', 'pharmacy', 'pharma', 'medicines', 'medicine', 'medical', 'chemist', 'store', 'shop', 'dawai', 'india', 'bharat', 'lucknow', 'krishna', 'radhe', 'ganesh', 'hanuman', 'mahadev', 'jaishreeram', 'shreeram', 'sairam', 'jaimatadi', 'waheguru', 'bismillah', 'पासवर्ड', 'दवा', 'दुकान'].sort((a, b) => b.length - a.length);
const LEET = { '@': 'a', $: 's', '!': 'i', 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's' };

/** Removes runs such as 1234, dcba and aaaa. */
const noRuns = (s) => {
  const c = [...s], drop = new Set();
  for (let i = 0; i + 2 < c.length; i++) {
    const a = c[i + 1].codePointAt(0) - c[i].codePointAt(0), b = c[i + 2].codePointAt(0) - c[i + 1].codePointAt(0);
    if (a === b && Math.abs(a) < 2) drop.add(i).add(i + 1).add(i + 2);
  }
  return c.filter((_, i) => !drop.has(i)).join('');
};
/** How many different characters are left once the guessable parts are taken out. */
const surprise = (p, own) => {
  const s = p.toLowerCase();
  return Math.min(...[s, s.replace(/[@$!01345]/g, (c) => LEET[c])].map((v) => {
    for (const w of [...own, ...COMMON]) v = v.split(w).join(' ');
    return new Set(noRuns(v.replace(/(19|20)\d\d/g, ' ')).replace(/\s/g, '')).size;
  }));
};

/** `about`: the person's login, name and store name, which must not be the password. */
export function newPassword({ password: p, again }, ...about) {
  if (typeof p !== 'string' || [...p].length < 10) throw new UserError('Use a password of at least 10 characters.');
  if (p.length > 200) throw new UserError('That password is too long.');
  if (!/\p{L}/u.test(p) || !/\p{N}/u.test(p)) throw new UserError('Use at least one letter and one number in the password.');
  const own = about.flatMap((x) => String(x ?? '').toLowerCase().split('@')[0].split(/[^\p{L}\p{M}\p{N}]+/u)).filter((w) => w.length > 2).sort((a, b) => b.length - a.length);
  if (surprise(p, own) < 5) throw new UserError('That password is too easy to guess. Do not build it from names, your mobile number, common words or runs such as 12345.');
  if (p !== again) throw new UserError('The two passwords are not the same. Type them again.');
  return p;
}

/* ---------- logins ---------- */
const BIG = ['gmail.com', 'yahoo.com', 'yahoo.in', 'yahoo.co.in', 'hotmail.com', 'outlook.com', 'rediffmail.com', 'icloud.com'];
const REAL = new Set([...BIG, 'mail.com', 'ymail.com']); // close to a big name, but not a slip
const SLIPS = { 'gmail.in': 'gmail.com', 'gmail.co.in': 'gmail.com', 'gmail': 'gmail.com', 'yahoo': 'yahoo.com', 'rediff.com': 'rediffmail.com' };
/** True when one letter was missed, added, changed or swapped with its neighbour. */
const oneOff = (a, b) => {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
};

/** Asks the internet's address book (DNS) whether a domain takes email. If it can't be reached, nobody is blocked. */
export async function takesMail(domain) {
  const dns = new Resolver({ timeout: 2000, tries: 2 }), none = (e) => ['ENOTFOUND', 'ENODATA'].includes(e.code);
  try { return (await dns.resolveMx(domain)).some((m) => m.exchange && m.exchange !== '.'); }
  catch (e) { if (e.code === 'ENOTFOUND') return false; if (!none(e)) return true; }
  try { return (await dns.resolve4(domain)).length > 0; } catch (e) { return !none(e); } // mail may go to the domain's own address
}

export async function newLoginId(v, mailCheck = takesMail) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s.includes('@')) {
    if (/^[\d\s()+-]+$/.test(s)) { try { return normalLogin(s); } catch { throw new UserError('That mobile number is not right. It needs 10 digits and starts with 6, 7, 8 or 9.'); } }
    return normalLogin(s);
  }
  const [name, domain, ...more] = s.split('@');
  const meant = SLIPS[domain] ?? (REAL.has(domain) ? null : BIG.find((d) => oneOff(domain, d)));
  const nameOk = !more.length && name.length <= 64 && s.length <= 120 && /^[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*$/.test(name);
  if (nameOk && meant) throw new UserError(tr`Check the email address. Did you mean ${`${name}@${meant}`}?`);
  if (!nameOk || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) throw new UserError('That email address is not right. It should look like name@example.com.');
  if (!await mailCheck(domain)) throw new UserError(tr`“${domain}” does not receive email. Check the part after @.`);
  return s;
}
