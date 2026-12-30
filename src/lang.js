// Hindi and English. English lives in the code; src/hi.js holds the Hindi for each piece of it.
// Only text written in the code is ever translated. What people type (medicines, patients, notes) is shown as typed.
import HI from './hi.js';

let now = 'en';
/** Everything drawn inside fn comes out in this language. */
export const inLanguage = (lang, fn) => { const was = now; now = lang === 'hi' ? 'hi' : 'en'; try { return fn(); } finally { now = was; } };
export const speaking = () => now;
/** English still waiting for a translation; the tests expect this to stay empty. */
export const untranslated = new Set();
const words = (s) => /[a-z]/i.test(s.replace(/\{\d+\}|&\w+;/g, ''));
const look = (k) => {
  if (now === 'en' || !words(k)) return k;
  if (!(k in HI)) { untranslated.add(k); return k; }
  return HI[k];
};

/** A sentence with gaps. It picks its language when it is shown, not when it is made. */
export class Msg {
  constructor(k, ...p) { this.k = k; this.p = p; }
  /** Wording and fillings in turn: even places are wording, odd places are fillings. */
  parts() { return look(this.k).split(/\{(\d+)\}/).map((x, i) => i % 2 ? this.p[x] : x); }
  toString() { return this.parts().map((x) => x ?? '').join(''); }
  toJSON() { return { say: this.k, with: this.p }; }
  static from(x) { return x && typeof x === 'object' && 'say' in x ? new Msg(x.say, ...x.with.map(Msg.from)) : x; }
}
export const tr = (st, ...p) => new Msg(st.reduce((a, s, i) => `${a}{${i - 1}}${s}`), ...p);
export const t = (s) => typeof s === 'string' && s ? new Msg(s) : s;

/** Swaps the wording inside a page template: text between tags, and the few attributes people see or hear. */
export function reword(st, swap = look) {
  const phrase = (s) => {
    const body = s.trim().replace(/\s+/g, ' ');
    if (!body) return s;
    const at = [], k = body.replace(/\x01(\d+)\x02/g, (_, n) => `{${at.push(n) - 1}}`);
    if (!words(k)) return s;
    return s.match(/^\s*/)[0] + swap(k).replace(/\{(\d+)\}/g, (_, n) => `\x01${at[n]}\x02`) + s.match(/\s*$/)[0];
  };
  let style = false;
  return st.reduce((a, s, i) => `${a}\x01${i - 1}\x02${s}`).split(/(<[^>]*>)/).map((x) => {
    if (/^<\/?style/.test(x)) style = x[1] !== '/';
    if (style) return x;
    return x[0] === '<' ? x.replace(/\b(aria-label|placeholder|alt)="([^"]*)"/g, (_, n, v) => `${n}="${phrase(v)}"`) : phrase(x);
  }).join('').split(/\x01(\d+)\x02/);
}
const done = new WeakMap();
/** The Hindi form of a template, worked out once. Same shape as Msg.parts(), with gap numbers in the odd places. */
export const hindi = (st) => { if (!done.has(st)) done.set(st, reword(st)); return done.get(st); };
