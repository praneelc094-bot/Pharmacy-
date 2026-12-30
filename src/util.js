// Small helpers shared by every page.
import { Msg, t, tr, speaking, hindi } from './lang.js';

/** A mistake to explain to the person. `msg` is the version that can be shown in their language. */
export class UserError extends Error { constructor(m) { super(String(m)); this.msg = t(m); } }

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);
const out = (v) =>
  v == null || v === false || v === true ? '' :
  v instanceof Raw ? v.s :
  v instanceof Msg ? v.parts().map((x, i) => i % 2 ? out(x) : esc(x)).join('') :
  Array.isArray(v) ? v.map(out).join('') :
  esc(v);
/** Tagged template: everything interpolated is escaped unless it is itself html`` or raw(). */
export const html = (st, ...vs) => new Raw(speaking() === 'hi' ? hindi(st).map((x, i) => i % 2 ? out(vs[x]) : x).join('') : st.reduce((a, s, i) => a + out(vs[i - 1]) + s));

/** Today in India, as YYYY-MM-DD. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const thisMonth = () => today().slice(0, 7);
export const addDays = (ymd, n) => {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const showDate = (ymd) => ymd ? tr`${+ymd.slice(8, 10)} ${t(MON[+ymd.slice(5, 7) - 1])} ${ymd.slice(0, 4)}` : '—';
export const showExpiry = (ym) => ym ? tr`${t(MON[+ym.slice(5, 7) - 1])} ${ym.slice(0, 4)}` : t('Not set');
export const rupees = (paise) => paise == null ? '—' : '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 });

export const text = (v, max = 200) => {
  const s = String(Array.isArray(v) ? v[0] : v ?? '').replace(/[\s\0]+/g, ' ').trim();
  if (s.length > max) throw new UserError(tr`"${s.slice(0, 30)}…" is too long (limit ${max} characters).`);
  return s;
};
export const need = (v, label, max) => {
  const s = text(v, max);
  if (!s) throw new UserError(tr`${t(label)} is required.`);
  return s;
};
export const whole = (v, label, min = 0) => {
  const s = String(v ?? '').replace(/,/g, '').trim();
  if (!/^\d+(\.0+)?$/.test(s) || +s < min || +s > 1e7) throw new UserError(min ? tr`${t(label)} must be a whole number of ${min} or more.` : tr`${t(label)} must be a whole number.`);
  return Math.trunc(+s);
};
export const money = (v) => {
  const s = String(v ?? '').replace(/[₹,\s]|^rs\.?/gi, '');
  if (!s) return null;
  if (!/^\d+(\.\d+)?$/.test(s) || +s > 1e7) throw new UserError('MRP must be an amount such as 45.50.');
  return Math.round(+s * 100);
};
export const pastDate = (v, label = 'Date') => {
  const s = text(v) || today();
  if (!/^\d{4}-\d\d-\d\d$/.test(s) || Number.isNaN(Date.parse(s)) || addDays(s, 0) !== s) throw new UserError(tr`${t(label)} is not a valid date.`);
  if (s > today()) throw new UserError(tr`${t(label)} cannot be in the future.`);
  return s;
};

/** Accepts 08/27, 08/2027, 2027-08, 31/08/2027, Aug-27, or an Excel date. Returns YYYY-MM or null when blank. */
export const expiry = (v) => {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v.toISOString().slice(0, 7);
  const s = String(v).trim();
  if (!s) return null;
  let y, m, r;
  if ((r = s.match(/^(\d{4})[-/.](\d{1,2})([-/.]\d{1,2})?$/))) [y, m] = [r[1], r[2]];
  else if ((r = s.match(/^\d{1,2}[-/.](\d{1,2})[-/.](\d{4}|\d\d)$/))) [y, m] = [r[2], r[1]];
  else if ((r = s.match(/^(\d{1,2})[-/. ](\d{4}|\d\d)$/))) [y, m] = [r[2], r[1]];
  else if ((r = s.match(/^([a-z]{3})[a-z]*[-/. ']*(\d{4}|\d\d)$/i))) {
    m = MON.findIndex((x) => x.toLowerCase() === r[1].toLowerCase()) + 1; y = r[2];
  }
  y = +y < 100 ? 2000 + +y : +y; m = +m;
  if (!(m >= 1 && m <= 12 && y >= 2000 && y <= 2099)) throw new UserError(tr`Expiry "${s.slice(0, 20)}" is not clear. Write it like 08/2027.`);
  return `${y}-${String(m).padStart(2, '0')}`;
};

/** A record number from an address or form; 0 (matches nothing) if it is not one. */
export const recordId = (v) => /^\d{1,9}$/.test(String(v ?? '').trim()) ? +v : 0;
export const list = (v) => v == null ? [] : Array.isArray(v) ? v : [v];
export const csv = (rows) => '\ufeff' + rows.map((r) => r.map((c) => {
  let s = String(c ?? '');
  if (typeof c === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop Excel running it as a formula
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(',')).join('\r\n');
