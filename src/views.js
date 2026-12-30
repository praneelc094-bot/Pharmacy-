import { html, raw, today, thisMonth, addDays, daysBetween, showDate, showExpiry, rupees, list } from './util.js';
import { SCHEDULES, TYPES, UNITS, REGISTERS } from './stock.js';
import { t, tr, Msg } from './lang.js';
import { DISTRICTS, district } from './districts.js';
import { LOGO, TABLET, POPPED, SHELF } from './art.js';

const OK = {
  saved: t('Saved.'), purchase: t('Purchase added to stock.'), sale: t('Sale recorded and stock reduced.'), adjust: t('Stock corrected. The reason is in the log.'),
  imported: t('File applied. Stock is up to date.'), confirmed: t('Marked as checked today.'), created: t('Store created.'),
  status: t('Store status changed.'), password: t('Password saved.'), login: t('Login changed.'),
};
/** The whole page. `nav` is the store's red board; `hero` runs edge to edge above the content. */
export const page = (c, title, body, { nav = '', hero = '', foot = '', cls = '', bare = false } = {}) => {
  const here = (p) => c.path === p ? raw('aria-current="page"') : '';
  return `<!doctype html>` + html`<html lang="${c.lang ?? 'en'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>${t(title)} · ${c.site}</title><link rel="stylesheet" href="/assets/style.css"><link rel="icon" href="/assets/icon.svg">
<script src="/assets/app.js" defer></script></head><body class="${cls}">
${bare ? html`<div class="langbar">${swap(c)}</div>` : html`<header class="top"><div class="in"><a class="brand" href="/">${LOGO}${c.site}</a><nav aria-label="Your account">${c.user
    ? html`${c.user.role === 'admin' ? html`<a href="/admin" ${here('/admin')}>All stores</a><a href="/admin/new" ${here('/admin/new')}>Register a store</a>` : html`<a href="/manage/${c.user.store_id}">My store</a>`}<a href="/account" ${here('/account')}>${c.user.name}</a>
      <form method="post" action="/logout"><button class="link">Sign out</button></form>`
    : html`${hasContact(c) ? html`<a href="/#contact">Contact</a>` : ''}<a class="btn quiet" href="/login">Sign in</a>`}</nav>${swap(c)}</div></header>`}
${nav}${hero}<main>${OK[c.ok] ? html`<p class="note good" role="status">${OK[c.ok]}</p>` : ''}${body}</main>${foot}</body></html>`;
};

/** The other language, always written in that language. */
const swap = (c) => { const [to, name] = c.lang === 'hi' ? ['en', 'English'] : ['hi', 'हिन्दी']; return c.here ? html`<a class="lang" href="/lang/${to}?back=${encodeURIComponent(c.here)}" lang="${to}">${name}</a>` : ''; };
export const err = (m) => m ? html`<p class="note bad" role="alert">${m}</p>` : '';
const val = (v, k) => list(v?.[k])[0] ?? '';
export const input = (label, name, v, o = {}) => html`<label class="${o.wide ? 'wide' : ''}"><span>${t(label)}${o.optional ? html` <i>optional</i>` : ''}</span>
<input id="${o.id ?? name}" name="${name}" value="${typeof v === 'object' && v ? val(v, name) : v}" type="${o.type ?? 'text'}" placeholder="${t(o.placeholder ?? '')}" ${raw(o.attr ?? '')} ${o.optional || o.free ? '' : 'required'}>${o.hint ? html`<small>${t(o.hint)}</small>` : ''}</label>`;
export const select = (label, name, v, opts, o = {}) => html`<label class="${o.wide ? 'wide' : ''}"><span>${t(label)}</span><select id="${o.id ?? name}" name="${name}" ${o.required ? 'required' : ''}>${Object.entries(opts).map(([k, t]) =>
  html`<option value="${k}" ${String(v ?? '') === k ? 'selected' : ''}>${t}</option>`)}</select>${o.hint ? html`<small>${t(o.hint)}</small>` : ''}</label>`;
const check = (label, name, on, hint) => html`<label class="check"><input type="checkbox" name="${name}" value="1" ${on ? 'checked' : ''}><span>${t(label)}${hint ? html`<small>${t(hint)}</small>` : ''}</span></label>`;
const choice = (name, value, on, label, hint) => html`<label class="choice"><input type="radio" name="${name}" value="${value}" ${on ? 'checked' : ''}><span>${t(label)}<small>${t(hint)}</small></span></label>`;
/** A form section: its heading on the left, its fields on the right. */
const group = (title, hint, body, o = {}) => html`<fieldset class="group" ${o.id ? raw(`id="${o.id}"`) : ''} aria-label="${t(title)}" ${o.disabled ? 'disabled' : ''}><div><h2>${t(title)}</h2>${hint ? html`<p class="sub">${t(hint)}</p>` : ''}</div><div class="${o.cls ?? 'grid'}">${body}</div></fieldset>`;
const unitOpts = Object.fromEntries(UNITS.map((u) => [u, t(u)]));
/** Headings are plain text, or [text, class] when the column needs one. */
const table = (heads, rows, empty, cls = '') => rows.length ? html`<div class="scroll"><table class="${cls}"><thead><tr>${heads.map((h) => html`<th scope="col" class="${Array.isArray(h) ? h[1] : ''}">${t(Array.isArray(h) ? h[0] : h)}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>` : html`<p class="empty">${t(empty)}</p>`;
export const tag = (s) => html`<span class="tag ${{ H1: 'rx', X: 'rx x', OTC: 'otc', '': 'unset' }[s] ?? ''}">${s === 'OTC' ? t('No prescription') : SCHEDULES[s] ?? s}</span>`;
/** A unit from an uploaded file may be any word, so only the ones we know are translated. */
const plural = (n, unit) => { const w = n === 1 ? unit : unit + 's'; return [...UNITS, 'day', 'row', 'medicine'].includes(unit) ? t(w) : w; };
const count = (n, unit) => tr`${n} ${plural(n, unit)}`;
/** A district from the list is translated; anything older that was typed by hand is shown as typed. */
const inDistrict = (d) => district(d) ? t(district(d)) : d;
const place = (s) => s.address && s.district ? tr`${s.address}, ${inDistrict(s.district)}` : s.address || inDistrict(s.district);
const districtOpts = (ds, on) => ds.map((d) => html`<option value="${d}" ${d === on ? 'selected' : ''}>${inDistrict(d)}</option>`);
const districtField = (v) => { const now = district(val(v, 'district')) ?? val(v, 'district'), all = Object.keys(DISTRICTS);
  return html`<label><span>District <i>optional</i></span><select id="district" name="district"><option value="">Choose…</option>${districtOpts(now && !DISTRICTS[now] ? [now, ...all] : all, now)}</select></label>`; };
/** The site owner's call, WhatsApp and email buttons. Only the ones that are set are shown. */
const hasContact = (c) => c.contact?.phone || c.contact?.email;
const reach = ({ contact: { phone, email } }) => html`<div class="reach">${phone ? html`<a class="btn" href="tel:+91${phone}"><span>Call</span><small>+91 ${phone.slice(0, 5)} ${phone.slice(5)}</small></a>
<a class="btn wa" href="https://wa.me/91${phone}" target="_blank" rel="noopener noreferrer"><span>WhatsApp</span><small>+91 ${phone.slice(0, 5)} ${phone.slice(5)}</small></a>` : ''}${email ? html`<a class="btn" href="mailto:${email}"><span>Email</span><small>${email}</small></a>` : ''}</div>`;
const directions = (s) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([s.name, s.address, s.district, 'Uttar Pradesh'].filter(Boolean).join(', '))}`;

/* ---------- the weekly strip: one tablet a day until the next update is due ---------- */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const strip = (labels, gone) => html`<div class="strip" role="img" aria-label="${Math.max(0, 7 - gone)} of 7 days left before the next stock update">${labels.map((l, i) => html`<div>${i < gone ? POPPED : TABLET}<span>${t(l)}</span></div>`)}</div>`;
const weekFrom = (ymd) => Array.from({ length: 7 }, (_, i) => { const d = addDays(ymd, i); return html`${t(WEEKDAYS[new Date(d + 'T00:00:00Z').getUTCDay()])} <b>${+d.slice(8, 10)}</b>`; });
const dots = (gone) => html`<svg class="dots" viewBox="0 0 140 20" aria-hidden="true">${Array.from({ length: 7 }, (_, i) => html`<circle class="${i < gone ? 'gone' : ''}" cx="${10 + i * 20}" cy="10" r="7.5"/>`)}</svg>`;

const fit = (name) => Math.round(Math.max(52, Math.min(98, 2000 / Math.max(1, name.length))));
/** The store's painted signboard. Long names are set smaller so they fit. */
const signboard = (s, el = 'h1') => html`<div class="sign"><div class="frame"><p class="corners"><span>${s.licence_no ? tr`Drug licence no. ${s.licence_no}` : ''}</span><span>${s.phone ? tr`Phone ${s.phone}` : ''}</span></p>
${raw(`<${el} class="painted" style="--fit:${fit(s.name)}px;--share:${fit(s.name) / 98}">`)}${s.name}${raw(`</${el}>`)}${place(s) ? html`<p class="address">${place(s)}</p>` : ''}</div></div>`;

/* ---------- public side ---------- */
const EXAMPLE = [['paracetamol', 'Paracetamol 500', count(117, 'strip')], ['antacid', 'Antacid gel 170 ml', count(22, 'bottle')], ['cefixime', 'Cefixime 200', count(39, 'strip')], ['empty', 'Cough syrup 100 ml', t('Out of stock')], ['ors', 'ORS sachet', count(58, 'packet')], ['calamine', 'Calamine 50 ml', count(9, 'bottle')]];
export const home = (c, stores, { q, d, listed }) => page(c, 'Medicine stock, kept straight', listed.length ? html`
<section id="stores"><h2 class="big">${q && d ? tr`Stores matching “${q}” in ${t(d)}` : q ? tr`Stores matching “${q}”` : d ? tr`Stores in ${t(d)}` : t('Stores you can check now')}</h2>
${stores.length ? html`<ul class="plates">${stores.map((s) => html`<li><a class="plate" href="/${s.slug}"><b class="painted">${s.name}</b><span>${place(s)}</span><small>${s.stock_updated_on ? tr`Stock updated ${showDate(s.stock_updated_on)}` : t('Stock not entered yet')}</small></a></li>`)}</ul>` : html`<p class="empty">${q ? t('No store matches that search. Try fewer words, or choose only the district.') : t('No store in this district yet.')}</p>`}
${q || d ? html`<p><a href="/#stores">Show all stores</a></p>` : ''}</section>` : '', {
  cls: 'home',
  hero: html`<div class="hero"><section class="in pitch"><h1>Check the shelf before you leave&nbsp;home.</h1>
<div>${listed.length ? html`<p>Medical stores here keep their stock counted and put it online. Find yours and see which medicines it has.</p>
<form action="/#stores" class="finder"><label for="district">District</label><select id="district" name="district"><option value="">All districts</option><optgroup label="${t('With stores')}">${districtOpts(Object.keys(DISTRICTS).filter((x) => listed.includes(x)), d)}</optgroup><optgroup label="${t('No stores yet')}">${districtOpts(Object.keys(DISTRICTS).filter((x) => !listed.includes(x)), d)}</optgroup></select>
<label for="q">Store name, area or PIN code</label><div class="ask"><input id="q" name="q" type="search" value="${q}" placeholder="Try Hazratganj or 226001"><button>Find store</button></div></form>` : html`<p>Medical stores here will keep their stock counted and put it online, so you can see which medicines they have.</p><p class="soon">Stores are coming soon.</p>`}</div></section>
<ul class="shelf" aria-label="An example shelf">${EXAMPLE.map(([art, name, left]) => html`<li>${SHELF[art]}<p><span>${name}<b class="${art === 'empty' ? 'warn' : ''}">${left}</b></span></p></li>`)}</ul></div>
<p class="in example">This shelf is an example. Each store’s own page shows what it has.</p>`,
  foot: html`<div class="tint"><section class="in once"><div><h2 class="huge">Shopkeepers, write each sale once.</h2><p>Enter the bill. The count on your shelf, your Schedule H1 records and your customers’ page all change with it.</p><a class="btn" href="/login">Sign in to your store</a></div>
<div class="after"><div class="bill"><p><span>Example bill</span><span>S-202</span></p><p><span><b>Cefixime 200</b><small>Batch CF907</small></span><b>1 strip</b></p><p>Sample Patient<br>Dr Example, 9 Clinic Lane</p></div>
<dl><dt>On your shelf</dt><dd>40 is now 39 strips</dd><dt>In your Schedule H1 records</dt><dd>Patient and doctor noted</dd><dt>On your customers’ page</dt><dd class="in-stock">39 strips available</dd></dl></div></section></div>
<section class="in more"><div class="pair">${strip(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], 2)}<div><h2 class="big">Seven tablets, seven days</h2><p>Update your stock at least once a week. The strip empties one tablet a day, so you can see how long is left.</p></div></div>
<div class="pair ruled"><div><h3>Start from the file you have</h3><p>Upload the Excel or CSV from your billing software. You see every row before anything changes.</p></div><div><h3>Put the poster on your counter</h3><p>Print your QR poster. Customers scan it and see your medicines, licence and pharmacist.</p></div></div></section>
<footer class="foot" id="contact"><div class="in pair">${hasContact(c) ? html`<section><h2>Talk to us</h2><p>Want your store here, or have a question? Get in touch.</p>${reach(c)}</section>` : ''}<p>${c.site} shows what stores have. It does not sell or deliver medicines. Call the store before you travel. Prescription medicines are sold only on a valid prescription.</p></div></footer>`,
});

export const storefront = (c, s, meds, q, preview) => page(c, html`${s.name}`, html`
${preview ? html`<p class="note">Customers can’t see this page yet. ${c.user?.role === 'admin' ? t('Publish it from Store details when it is ready.') : t('The site admin publishes it.')}</p>` : ''}
<div class="cols"><section><div class="head"><h2 class="big">Medicines on the shelf</h2><p class="sub">${s.stock_updated_on ? tr`Stock updated ${showDate(s.stock_updated_on)}` : t('Stock not entered yet')}</p></div>
<form class="find"><label for="q">Medicine or salt name</label><div class="ask"><input id="q" name="q" type="search" value="${q}" placeholder="Try paracetamol"><button>Search</button></div></form>
${meds.length ? html`<ul class="stock">${meds.slice(0, 300).map((m) => html`<li><div><b>${m.name}</b><span>${[m.generic, m.pack, m.maker].filter(Boolean).join(' · ')}</span></div>
<em class="${m.good ? 'has' : 'none'}">${!m.good ? t('Out of stock') : s.show_quantity && m.schedule !== 'X' ? count(m.good, m.unit) : t('Available')}</em></li>`)}</ul>${meds.length > 300 ? html`<p class="sub">Showing 300 of ${meds.length}. Search to find the rest.</p>` : ''}`
    : html`<p class="empty">${q ? t('No medicine matches that search. Call the store to ask.') : t('The medicine list is empty.')}</p>`}</section>
${s.phone || s.address ? html`<div class="call">${s.phone ? html`<a class="btn tall" href="tel:${s.phone.replace(/[^\d+]/g, '')}">Call ${s.phone}</a>` : ''}${s.address ? html`<a class="btn tall quiet" href="${directions(s)}" target="_blank" rel="noopener noreferrer">Get directions</a>` : ''}</div>` : ''}
<aside><p class="sub">Call before you travel. Prescription medicines are sold only on a valid prescription.</p>
<h2>Licence and pharmacist</h2>${s.pharmacist_photo ? html`<img src="/photos/${s.pharmacist_photo}" alt="Photo of ${s.pharmacist || t('the pharmacist')}" width="140" height="164">` : ''}
<dl><dt>Pharmacist</dt><dd>${s.pharmacist || '—'}</dd><dt>Registration no.</dt><dd>${s.pharmacist_reg || '—'}</dd><dt>Drug licence no.</dt><dd>${s.licence_no || '—'}</dd><dt>Licence holder</dt><dd>${s.licence_holder || '—'}</dd>
<dt>Address</dt><dd>${place(s) || '—'}</dd></dl></aside></div>`, {
  cls: 'store', bare: !c.user, hero: signboard(s), foot: html`<footer class="plain"><p class="in"><a href="/">Find another store on ${c.site}</a>${hasContact(c) ? html`<a href="/#contact">Contact ${c.site}</a>` : ''}</p></footer>`,
});

/* ---------- sign-in ---------- */
export const login = (c, v, e) => page(c, 'Sign in', html`<section class="card"><h1>Sign in</h1>${err(e)}<form method="post" action="/login" class="stack">${input('Mobile number or email', 'login', v, { attr: 'autocomplete="username" autofocus' })}
${input('Password', 'password', '', { type: 'password', attr: 'autocomplete="current-password"' })}<button class="tall">Sign in</button></form><p class="sub">Forgot your password? Ask the person who runs this site for a new link.</p>${hasContact(c) ? reach(c) : ''}</section>`,
{ cls: 'gate', bare: true, hero: html`<div class="lintel"><a class="painted" href="/">${c.site}</a></div><div class="shutter" aria-hidden="true"></div>` });
export const setPassword = (c, title, intro, e, extra = '') => page(c, title, html`<section class="card"><h1>${t(title)}</h1><p>${t(intro)}</p>${err(e)}<form method="post" class="stack">${extra ? extra() : ''}
${input('New password', 'password', '', { type: 'password', attr: 'autocomplete="new-password" minlength="10"' })}
<ul class="rules" id="rules"><li data-rule="long">At least 10 characters</li><li data-rule="mix">A letter and a number</li><li>Not a name, your mobile number, a common word or 12345</li></ul>
${input('Type the password again', 'again', '', { type: 'password', attr: 'autocomplete="new-password" minlength="10"' })}<p class="sub" id="differ" role="status" hidden>The two passwords are not the same yet.</p><button class="tall">Save password</button></form></section>`);
export const message = (c, title, body, back = '/') => page(c, title, html`<section class="card"><h1>${t(title)}</h1><p>${t(body)}</p><p><a class="btn quiet" href="${back}">Go back</a></p></section>`);

/* ---------- admin side ---------- */
const STATUS = { active: t('Active'), suspended: t('Suspended') };
const age = (s) => s.stock_updated_on ? daysBetween(s.stock_updated_on, today()) : null;
const overdue = (s) => age(s) == null || age(s) > 7;
const ago = (n) => n === 0 ? t('Today') : tr`${count(n, 'day')} ago`;
// The history is stored in English; these are the entries with a name in them.
const ACTIONS = [[/^Edited (?!store details$)(.+)$/, 'Edited {0}'], [/^Uploaded (.+)$/, 'Uploaded {0}'], [/^Made a new password link for (.+)$/, 'Made a new password link for {0}'], [/^Turned on (.+)’s login$/, 'Turned on {0}’s login'], [/^Turned off (.+)’s login$/, 'Turned off {0}’s login']];
const action = (a) => { for (const [re, k] of ACTIONS) { const m = a.match(re); if (m) return new Msg(k, m[1]); } return t(a); };
export const admin = (c, stores, activity) => {
  const late = stores.filter((s) => s.status === 'active' && overdue(s));
  return page(c, 'All stores', html`<div class="head"><h1>All stores</h1><a class="btn" href="/admin/new">Register a store</a></div>
${late.length ? html`<p class="note">${late.length === 1 ? html`${age(late[0]) == null ? tr`${html`<b>${late[0].name}</b>`} has not entered any stock yet.` : tr`${html`<b>${late[0].name}</b>`} has not updated its stock for ${count(age(late[0]), 'day')}.`} <a href="/manage/${late[0].id}">Open the store</a>` : tr`${html`<b>${late.length}</b>`} stores are past their weekly stock update.`}</p>` : ''}
${table(['Store', 'Stock last updated', ['Medicines', 'num'], ['Low', 'num'], ['Expired', 'num'], 'Public page', 'Status'], stores.map((s) => html`<tr><th scope="row"><a href="/manage/${s.id}">${s.name}</a><small>${inDistrict(s.district)}</small></th>
<td>${dots(age(s) ?? 7)}${overdue(s) ? html`<b class="warn">${age(s) == null ? t('Never') : tr`${ago(age(s))}, more than a week`}</b>` : ago(age(s))}</td><td class="num">${s.meds}</td><td class="num">${s.low}</td><td class="num ${s.expired ? 'warn' : ''}">${s.expired}</td>
<td>${s.published ? html`<a href="/${s.slug}">/${s.slug}</a>` : t('Not published')}</td><td>${STATUS[s.status]}</td></tr>`), 'No stores yet. Register your first one.', 'roomy')}
<section><h2>Recent account changes</h2>${table(['When (UTC)', 'Who', 'Store', 'What'], activity.map((a) => html`<tr><td class="nw">${showDate(a.created_at.slice(0, 10))}, ${a.created_at.slice(11, 16)}</td><td>${a.by_name ?? t('Visitor')}</td><td>${a.store}</td><td>${action(a.action)}</td></tr>`), 'Nothing yet.')}</section>`);
};
export const newStore = (c, v, e) => page(c, 'Register a store', html`<h1>Register a store</h1>${err(e)}<form method="post" class="sheet">
${group('The store', '', html`${input('Store name', 'name', v)}${input('Page address', 'slug', v, { optional: true, hint: tr`${c.base}/store-name. Leave blank to make it from the store name.` })}${input('Address', 'address', v, { optional: true, hint: 'With the area and PIN code. Customers search by these.' })}${districtField(v)}${input('Drug licence number', 'licence_no', v, { optional: true, wide: true })}`, { cls: 'grid two' })}
${group('The shopkeeper', 'You will get a link to send them. They choose their own password.', html`${input('Shopkeeper’s name', 'owner', v)}${input('Shopkeeper’s mobile or email', 'login', v, { hint: t('They sign in with this.') })}`, { cls: 'grid two' })}
<button class="tall">Register store</button></form>`);
export const invite = (c, s, u, link) => page(c, 'Sign-in link', html`<section class="card wide"><h1>Send this link to ${u.name}</h1><p>It lets them set a password for ${s.name}. It works once, for 7 days, and is shown only now. Anyone with the link can use it, so send it only to them.</p>
<p class="copy"><input id="link" readonly value="${link}" aria-label="Sign-in link"><button type="button" data-copy="link">Copy</button></p><p>${tr`They sign in with ${html`<b>${u.login}</b>`}.`}</p><p><a href="/manage/${s.id}">Open ${s.name}</a></p></section>`);

/* ---------- store side (shopkeeper, and admin working on a store) ---------- */
export const shop = (c, title, body, o = {}) => {
  const s = c.store, b = `/manage/${s.id}`, here = (p) => c.path === b + p || p && c.path.startsWith(`${b}${p}/`), tab = (p, l) => html`<a href="${b}${p}" ${here(p) ? raw('aria-current="page"') : ''}>${t(l)}</a>`;
  return page(c, html`${t(title)} · ${s.name}`, html`${s.status !== 'active' ? html`<p class="note bad">This store is suspended.</p>` : ''}${body}`, {
    ...o, nav: html`<div class="board"><div class="in"><div class="name"><strong class="painted">${s.name}</strong><button type="button" class="menu" data-menu aria-expanded="false" aria-controls="tabs">Menu</button>
${c.canEdit ? html`<div class="acts"><a class="btn ghost" href="${b}/purchase" ${here('/purchase') ? raw('aria-current="page"') : ''}>Add purchase</a><a class="btn sun" href="${b}/sale" ${here('/sale') ? raw('aria-current="page"') : ''}>Record sale</a></div>` : ''}</div>
<nav class="tabs" id="tabs" aria-label="Store pages">${tab('', 'Overview')}${tab('/medicines', 'Medicines')}${tab('/registers', 'Registers')}${c.canEdit ? tab('/upload', 'Upload file') : ''}${tab('/details', 'Store details')}</nav></div></div>`,
  });
};
export const missing = (s) => [['licence_no', 'drug licence number'], ['licence_holder', 'licence holder’s name'], ['address', 'address'], ['pharmacist', 'pharmacist’s name'], ['pharmacist_reg', 'pharmacist’s registration number'], ['pharmacist_photo', 'pharmacist’s photo']].filter(([k]) => !s[k]).map(([, l]) => t(l));
export const overview = (c, k, recent) => {
  const s = c.store, b = `/manage/${s.id}`, gone = missing(s), days = age(s), late = days == null || days > 7;
  const lic = s.licence_until ? daysBetween(today(), s.licence_until) : null;
  const todo = [
    k.unset && [k.unset === 1 ? tr`${count(k.unset, 'medicine')} has no schedule set, so H1 and X sales could be missed in the registers.` : tr`${count(k.unset, 'medicine')} have no schedule set, so H1 and X sales could be missed in the registers.`, 'Set schedule', '/medicines?filter=unset'],
    k.expired && [k.expired === 1 ? tr`${count(k.expired, 'medicine')} has expired stock. Take it off the shelf and record it.` : tr`${count(k.expired, 'medicine')} have expired stock. Take it off the shelf and record it.`, 'See expired', '/medicines?filter=expired'],
    lic != null && lic < 60 && [lic < 0 ? tr`The drug licence date passed on ${showDate(s.licence_until)}.` : tr`The drug licence is due on ${showDate(s.licence_until)}.`, 'Store details', '/details'],
    gone.length && [tr`Missing from your public page: ${gone.join(', ')}.`, c.canEdit ? t('Add') : t('See details'), '/details'],
  ].filter(Boolean);
  return shop(c, 'Overview', html`<section class="week ${late ? 'late' : ''}"><div><h1>${days == null ? t('No stock entered yet') : days > 7 ? tr`Stock is ${days} days old` : days === 0 ? t('Stock updated today') : tr`Stock updated ${count(days, 'day')} ago`}</h1>
<p>${days == null ? t('Upload your stock file, or add your first purchase.') : days > 7 ? t('Update it at least once a week. Upload a new count, or confirm that nothing has changed.') : tr`Next weekly update is due by ${html`<span class="nw">${showDate(addDays(s.stock_updated_on, 7))}</span>`}.`}</p>
${c.canEdit ? html`<div class="acts"><a class="btn ${late ? 'sun' : ''}" href="${b}/upload">Upload stock file</a>${days ? html`<form method="post" action="${b}/confirm"><button class="outline">Stock is still correct</button></form>` : ''}</div>` : ''}</div>
${days == null ? '' : strip(weekFrom(s.stock_updated_on), days)}</section>
<nav class="figs" aria-label="Stock at a glance">${[['', k.total, k.total === 1 ? 'medicine' : 'medicines'], ['low', k.low, 'running low'], ['out', k.out, 'out of stock'], ['soon', k.soon, 'expiring in 90 days'], ['expired', k.expired, 'with expired stock']].map(([f, n, l]) => html`<a class="${n && f && f !== 'soon' ? 'hot' : ''}" href="${b}/medicines${f ? '?filter=' + f : ''}"><b>${n}</b>${t(l)}</a>`)}</nav>
<div class="cols"><section><h2>Needs your attention</h2>${todo.length ? html`<ul class="todo">${todo.map(([what, l, h]) => html`<li><span>${what}</span><a href="${b}${h}">${t(l)}</a></li>`)}</ul>` : html`<p class="empty">Nothing right now.</p>`}</section>
<aside><h2>Your public page</h2><div class="plate"><b class="painted">${s.name}</b><span>${s.published ? `${c.base.replace(/^https?:\/\//, '')}/${s.slug}` : c.user.role === 'admin' ? t('Not published yet. Customers can’t see it.') : t('Not live yet. The site admin publishes it.')}</span>
<p class="links">${s.published ? html`<a href="/${s.slug}">Open page</a><a href="${b}/poster">Print QR poster</a>` : html`<a href="/${s.slug}">Preview it</a>${c.user.role === 'admin' ? html`<a href="${b}/details">Publish it</a>` : ''}`}</p></div></aside></div>
<section><h2>Latest entries</h2>${entries(c, recent, 'Nothing recorded yet.')}${recent.length ? html`<p class="links"><a href="${b}/registers">See all registers</a></p>` : ''}</section>`);
};
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
const change = (n) => n < 0 ? 'minus' : 'plus';
/** The log as a ledger. Patient and supplier share a column, because an entry has only one of them. */
const entries = (c, rows, empty, kind = 'all') => table([['Date', 'ledger'], 'Entry', 'Medicine and batch', ['Change', 'num'], ['Left', 'num'], 'Bill', { purchase: t('Supplier'), sale: t('Patient and doctor'), H1: t('Patient and doctor') }[kind] ?? t('Patient or supplier'), 'By'], rows.map((r) => {
  const who = [r.supplier, r.patient].filter(Boolean).join(', ');
  const more = [r.supplier_licence && tr`Licence ${r.supplier_licence}`, r.patient_address, r.prescriber, r.prescription_no && html`<span class="nw">No. ${r.prescription_no}</span>`].filter(Boolean).map((x, i) => html`${i ? ' · ' : ''}${x}`);
  return html`<tr><td class="ledger">${showDate(r.on_date)}</td><td class="what">${TYPES[r.type]}${r.note ? html`<small>${r.type === 'count' && r.note.startsWith('Stock file: ') ? tr`Stock file: ${r.note.slice(12)}` : r.note}</small>` : ''}</td>
<th scope="row" class="med"><a href="/manage/${c.store.id}/medicines/${r.medicine_id}">${r.name}</a><small>${r.batch_no || t('No batch')}, ${showExpiry(r.expiry)}</small></th><td class="num ch ${change(r.delta)}">${signed(r.delta)}</td><td class="num left">${r.balance}</td><td class="bill-no">${r.bill_no}</td>
<td class="who">${who}${more.length ? html`<small>${more}</small>` : ''}</td><td class="by">${r.by_name}</td></tr>`;
}), empty, 'entries');
const FILTERS = { '': t('All'), low: t('Running low'), out: t('Out of stock'), soon: t('Expiring in 90 days'), expired: t('Expired stock'), rx: t('Schedule H1 and X'), unset: t('Schedule not set') };
export const medicinesPage = (c, meds, k, q, filter) => {
  const b = `/manage/${c.store.id}`, n = { ...k, '': k.total }, to = (f) => { const p = new URLSearchParams({ ...(q && { q }), ...(f && { filter: f }) }); return `${b}/medicines${p.size ? '?' + p : ''}`; };
  return shop(c, 'Medicines', html`<div class="head"><h1>Medicines</h1><a class="btn quiet" href="${b}/stock.csv">Download stock (CSV)</a></div>
<form class="find narrow"><label for="q">Medicine or salt name</label><div class="ask"><input id="q" name="q" type="search" value="${q}" placeholder="Try cefixime">${filter ? html`<input type="hidden" name="filter" value="${filter}">` : ''}<button>Search</button></div></form>
<nav class="chips" aria-label="Show">${Object.entries(FILTERS).map(([f, l]) => html`<a href="${to(f)}" ${f === filter ? raw('aria-current="true"') : ''}>${l} ${n[f]}</a>`)}</nav>
${table(['Medicine', 'Schedule', ['In stock', 'num'], ['Low level', 'num'], 'Next expiry', ['Expired', 'num']], meds.slice(0, 500).map((m) => html`<tr><th scope="row" class="med"><a href="${b}/medicines/${m.id}">${m.name}</a><small>${[m.generic, m.pack, m.maker].filter(Boolean).join(' · ')}</small></th><td class="sch">${tag(m.schedule)}</td>
<td class="num left ${m.good <= m.min_qty && m.min_qty || !m.good ? 'warn' : ''}">${count(m.good, m.unit)}</td><td class="num low">${m.min_qty || '—'}</td><td class="exp nw">${m.next_expiry ? showExpiry(m.next_expiry) : '—'}${m.soon ? html`<small class="soon">Within 90 days</small>` : ''}</td><td class="num old ${m.bad ? 'warn' : ''}">${m.bad ? count(m.bad, m.unit) : '—'}</td></tr>`), q || filter ? t('No medicine matches. Clear the search or choose All.') : t('No medicines yet. Upload your stock file or add a purchase.'), 'meds')}
${meds.length > 500 ? html`<p class="sub">Showing 500 of ${meds.length}. Search to find the rest.</p>` : ''}`);
};
const medFields = (v, isNew) => html`${input('Salt / generic name', 'generic', v, { optional: true })}${input('Manufacturer', 'maker', v, { optional: true })}${input('Pack', 'pack', v, { optional: true, placeholder: '10 tablets' })}
${select('Counted in', 'unit', val(v, 'unit') || 'strip', val(v, 'unit') && !UNITS.includes(val(v, 'unit')) ? { ...unitOpts, [val(v, 'unit')]: val(v, 'unit') } : unitOpts)}${select('Schedule', 'schedule', val(v, 'schedule'), isNew ? { ...SCHEDULES, '': t('Choose…') } : SCHEDULES, { hint: t('Printed on the pack.') })}${input('Warn when stock falls to', 'min_qty', v, { type: 'number', optional: true, attr: 'min="0"' })}`;
export const medicinePage = (c, m, batches, log, v, e) => {
  const old = (b) => b.expiry && b.expiry < thisMonth(), good = batches.reduce((n, b) => old(b) ? n : n + b.qty, 0), what = val(v, 'type') || 'count';
  return shop(c, html`${m.name}`, html`<div><p class="links"><a href="/manage/${c.store.id}/medicines">Back to medicines</a></p><div class="titled"><h1>${m.name}</h1>${tag(m.schedule)}</div><p class="sub">${[m.generic, m.pack, m.maker].filter(Boolean).join(' · ')}</p></div>${err(e)}
<div class="tally"><p class="${!good || m.min_qty && good <= m.min_qty ? 'hot' : ''}"><b>${good}</b>${tr`${plural(good, m.unit)} you can sell`}${m.min_qty ? html`<small>You are warned at ${m.min_qty}.</small>` : ''}</p>
${table(['Batch', 'Expiry', ['MRP', 'num'], ['In stock', 'num']], batches.map((b) => html`<tr><th scope="row">${b.batch_no || t('(blank)')}</th><td class="${old(b) ? 'warn' : ''}">${showExpiry(b.expiry)}${old(b) ? t(', expired') : ''}</td><td class="num">${rupees(b.mrp)}</td><td class="num">${count(b.qty, m.unit)}</td></tr>`), 'No batches yet.')}</div>
${c.canEdit ? html`<div class="halves"><section><h2>Correct the stock</h2>${batches.length ? html`<form method="post" action="/manage/${c.store.id}/medicines/${m.id}/adjust" class="stack"><fieldset class="choices"><legend>What happened?</legend>
${choice('type', 'count', what === 'count', 'Counted the shelf', 'Sets the correct number')}${choice('type', 'writeoff', what === 'writeoff', 'Expired or damaged', 'Removes it from stock')}${choice('type', 'return_out', what === 'return_out', 'Returned to supplier', 'Removes it from stock')}${choice('type', 'return_in', what === 'return_in', 'Customer returned', 'Adds it back')}</fieldset>
<div class="grid two">${select('Batch', 'batch', val(v, 'batch'), Object.fromEntries(batches.map((b) => [`${b.id}`, tr`${b.batch_no || t('(blank)')} · ${b.qty} left`])))}${input('Quantity', 'qty', val(v, 'qty'), { type: 'number', attr: 'min="0"', hint: t('For a shelf count, enter what is actually there.') })}</div>${input('Reason', 'note', val(v, 'note'), { hint: t('It stays in the log.') })}<button>Save correction</button></form>` : html`<p class="empty">Add a purchase first.</p>`}</section>
<section><h2>Medicine details</h2><form method="post" class="stack">${input('Name', 'name', m)}<div class="grid two">${medFields(m)}</div>${check('Hide from the public page', 'hidden', m.hidden)}<button>Save details</button></form></section></div>` : ''}
<section><h2>History</h2>${entries(c, log, 'No entries yet.')}</section>`);
};
export const purchasePage = (c, names, v, e) => shop(c, 'Add purchase', html`<div><h1>Add purchase</h1><p>${tr`For a long supplier bill, ${html`<a href="/manage/${c.store.id}/upload">upload it as a file</a>`} instead.`}</p></div>${err(e)}
<form method="post" class="sheet">${group('Supplier’s bill', '', html`${input('Supplier', 'supplier', v, { hint: 'Name and address, as on the bill.' })}${input('Supplier’s licence number', 'supplier_licence', v, { optional: true, hint: 'Write it for every purchase. Schedule X needs it.' })}${input('Bill number', 'bill', v)}${input('Date', 'date', val(v, 'date') || today(), { type: 'date', attr: `max="${today()}"` })}`, { cls: 'grid two' })}
${group('Medicine', 'Copy these from the pack.', html`${input('Medicine name', 'name', v, { attr: 'list="names" autocomplete="off"', wide: true })}<datalist id="names">${names.map((n) => html`<option value="${n.name}">`)}</datalist>${input('Batch number', 'batch', v)}${input('Expiry', 'expiry', v, { placeholder: '08/2027', hint: t('Month and year') })}${input('Quantity', 'qty', v, { type: 'number', attr: 'min="1"' })}${input('MRP (₹)', 'mrp', v, { optional: true, attr: 'inputmode="decimal"' })}`, { cls: 'grid four' })}
${group('New medicine', 'Needed only the first time you add a medicine.', medFields(v ?? {}, true), { id: 'newmed' })}<button class="tall">Add to stock</button></form>`);
const label = (b) => tr`${b.name} · ${b.batch_no || t('no batch')} · ${showExpiry(b.expiry)} · ${b.qty} left #${b.id}`;
export const salePage = (c, batches, v, e) => {
  const items = list(v?.item), qtys = list(v?.qty), n = Math.max(1, items.length);
  return shop(c, 'Record sale', html`<h1>Record sale</h1>${err(e)}${batches.length ? html`<form method="post" class="sale"><div class="sheet"><div class="grid two">${input('Bill number', 'bill', v)}${input('Date', 'date', val(v, 'date') || today(), { type: 'date', attr: `max="${today()}"` })}</div>
<section><h2 class="under">Medicines sold</h2><div id="lines">${Array.from({ length: n }, (_, i) => html`<div class="line">${input('Medicine and batch', 'item', items[i] ?? '', { id: `item${i}`, attr: 'list="batches" autocomplete="off"', placeholder: 'Type a name, then pick from the list' })}${input('Quantity', 'qty', qtys[i] ?? '', { id: `qty${i}`, type: 'number', attr: 'min="1"' })}<button type="button" class="drop" data-remove>Remove</button><span class="tag" data-tag hidden></span></div>`)}</div>
<button type="button" class="quiet" data-add>Add another medicine</button><datalist id="batches">${batches.map((b) => html`<option value="${label(b)}" data-s="${b.schedule}">`)}</datalist></section></div>
<fieldset class="who-for" id="rx" aria-label="Patient and doctor"><div><h2>Patient and doctor</h2><p id="rxhint">Required for Schedule H1 and X medicines. Schedule X also needs the patient’s address and prescription number.</p></div>${input('Patient’s name', 'patient', v, { free: true })}${input('Doctor’s name and address', 'prescriber', v, { free: true })}${input('Prescription number', 'prescription_no', v, { optional: true })}${input('Patient’s address', 'patient_address', v, { optional: true })}</fieldset>
<button class="tall">Record sale</button></form>` : html`<p class="empty">${tr`There is no saleable stock. ${html`<a href="/manage/${c.store.id}/purchase">Add a purchase</a>`} or ${html`<a href="/manage/${c.store.id}/upload">upload your stock</a>`} first.`}</p>`}`);
};
const HEADINGS = ['Medicine', 'Quantity', 'Batch', 'Expiry', 'MRP', 'Schedule', 'Generic', 'Manufacturer', 'Pack', 'Unit'];
export const uploadPage = (c, v, e) => shop(c, 'Upload file', html`<div><h1>Upload a file</h1><p>You will see every row before anything changes.</p></div>${err(e)}
<form method="post" enctype="multipart/form-data" class="sheet"><fieldset class="choices big"><legend>What is in the file?</legend>
${choice('mode', 'count', val(v, 'mode') !== 'purchase', 'Current stock count', 'Sets each batch to the number in the file. Medicines not in the file stay as they are.')}
${choice('mode', 'purchase', val(v, 'mode') === 'purchase', 'A supplier’s bill', 'Adds the quantities to what you already have.')}</fieldset>
<fieldset class="grid" id="billbox" aria-label="Supplier’s bill details">${input('Supplier', 'supplier', v, { free: true })}${input('Bill number', 'bill', v, { free: true })}${input('Supplier’s licence number', 'supplier_licence', v, { optional: true })}</fieldset>
<div class="filerow">${input('Date', 'date', val(v, 'date') || today(), { type: 'date', attr: `max="${today()}"` })}<label><span>File</span><span class="drop-box"><input id="file" type="file" name="file" accept=".xlsx,.csv" required><small>Excel (.xlsx) or CSV, up to 5 MB</small></span></label></div><button class="tall">Check the file</button></form>
<section class="ruled"><h2>Headings the file can use</h2><p>Medicine and Quantity are needed. The others are read if they are there. <a href="/assets/stock-template.csv" download>Download the template</a></p><ul class="words">${HEADINGS.map((h) => html`<li>${h}${c.lang === 'hi' && h !== 'MRP' ? html` / ${t(h)}` : ''}</li>`)}</ul></section>`);
export const previewPage = (c, id, opt, res, e) => { const buying = opt.mode === 'purchase', again = `/manage/${c.store.id}/upload`; return shop(c, 'Check the file', html`<div class="head"><div><h1>${count(res.rows.length, 'row')} ready</h1><p>${buying ? tr`${opt.filename} adds to stock from ${opt.supplier}, bill ${opt.bill}, for ${showDate(opt.date)}.` : tr`${opt.filename} sets the stock count for ${showDate(opt.date)}.`}</p></div>
${res.rows.length ? html`<form method="post" action="${again}/${id}" class="acts"><a class="btn quiet" href="${again}">Choose another file</a><button>${buying ? t('Add to stock') : t('Update stock')}</button></form>` : html`<a class="btn" href="${again}">Choose another file</a>`}</div>${err(e)}
${res.problems.length || res.warnings.length ? html`<div class="halves notes">${res.problems.length ? html`<details class="note bad" open><summary>${count(res.problems.length, 'row')} will be skipped</summary><ul>${res.problems.slice(0, 50).map((p) => html`<li>Row ${p.line}: ${p.text}</li>`)}</ul>${res.problems.length > 50 ? t('And more.') : ''}</details>` : ''}
${res.warnings.length ? html`<details class="note" ${res.warnings.length < 4 ? 'open' : ''}><summary>${count(res.warnings.length, 'row')} to double-check</summary><ul>${res.warnings.slice(0, 100).map((p) => html`<li>Row ${p.line}: ${p.text}</li>`)}</ul></details>` : ''}</div>` : ''}
${table(['Row', 'Medicine', 'Schedule', 'Batch', 'Expiry', ['MRP', 'num'], [buying ? t('Add') : t('In stock now'), 'num'], ...(buying ? [] : [['Will become', 'num']])], res.rows.slice(0, 200).map((r) => html`<tr><td>${r.line}</td><th scope="row">${r.name}${r.isNew ? html` <span class="tag new">New</span>` : ''}</th><td>${tag(r.schedule || r.known || '')}</td><td>${r.batch || '—'}</td><td class="nw">${showExpiry(r.expiry)}</td><td class="num">${rupees(r.mrp)}</td>${buying ? html`<td class="num"><b>${r.qty}</b></td>` : html`<td class="num">${r.now}</td><td class="num"><b>${r.qty}</b><span class="diff ${r.qty === r.now ? '' : change(r.qty - r.now)}">${r.qty === r.now ? t('same') : signed(r.qty - r.now)}</span></td>`}</tr>`), 'No usable rows.', 'roomy')}${res.rows.length > 200 ? html`<p class="sub">Showing the first 200 rows.</p>` : ''}`); };
export const registersPage = (c, f, rows) => { const at = `/manage/${c.store.id}/registers`, qs = (x = {}) => new URLSearchParams({ ...f, ...x }); return shop(c, 'Registers', html`<div class="head"><h1>${REGISTERS[f.kind]}</h1><span class="acts"><a class="btn quiet" href="${at}.csv?${qs()}">Download (CSV)</a><button type="button" class="quiet" data-print>Print</button></span></div>
<div class="head noprint"><nav class="chips" aria-label="Register">${Object.entries(REGISTERS).map(([k, l]) => html`<a href="${at}?${qs({ kind: k })}" ${k === f.kind ? raw('aria-current="true"') : ''}>${l}</a>`)}</nav>
<form class="dates"><input type="hidden" name="kind" value="${f.kind}">${input('From', 'from', f.from, { type: 'date' })}${input('To', 'to', f.to, { type: 'date' })}<button class="quiet">Show</button></form></div>
<p class="sub">${rows.length === 1 ? tr`1 entry from ${showDate(f.from)} to ${showDate(f.to)}.` : tr`${rows.length} entries from ${showDate(f.from)} to ${showDate(f.to)}.`} Entries can’t be edited or deleted. A correction is added as a new entry.</p>${f.kind === 'X' ? html`<p class="note">For Schedule X, the Drugs Rules ask for a bound, page-numbered register signed at each sale. Keep that paper register as well.</p>` : ''}${entries(c, rows.slice(0, 1000), 'No entries in these dates.', f.kind)}${rows.length > 1000 ? html`<p class="sub">Showing 1,000. Download the CSV for all of them.</p>` : ''}`); };
export const details = (c, v, logins, e) => { const s = c.store, disabled = !c.canEdit, isAdmin = c.user.role === 'admin', shown = 'Shown on the public page.'; return shop(c, 'Store details', html`<h1>Store details</h1>${c.canEdit ? '' : html`<p class="note">You can view these details. Ask the site admin to change them.</p>`}${err(e)}
<form method="post" enctype="multipart/form-data" class="sheet">${group('Store', '', html`${input('Store name', 'name', v)}${input('Phone', 'phone', v, { optional: true, type: 'tel' })}${input('Address', 'address', v, { optional: true, hint: 'With the area and PIN code. Customers search by these.' })}${districtField(v)}`, { cls: 'grid two', disabled })}
${group('Drug licence', shown, html`${input('Licence number', 'licence_no', v, { optional: true })}${input('Licence holder’s name', 'licence_holder', v, { optional: true })}${input('Licence / fee due date', 'licence_until', v, { optional: true, type: 'date', hint: t('Only used to remind you. Never shown publicly.') })}`, { cls: 'grid two', disabled })}
${group('Pharmacist', shown, html`${input('Name', 'pharmacist', v, { optional: true })}${input('Registration number', 'pharmacist_reg', v, { optional: true })}<label class="wide"><span>Photo <i>optional</i></span><input id="photo" type="file" name="photo" accept="image/jpeg,image/png,image/webp"><small>${s.pharmacist_photo ? t('A photo is saved. Choose a file to replace it.') : t('JPG, PNG or WebP, up to 2 MB. Ask the pharmacist first: it is shown publicly.')}</small></label>`, { cls: 'grid two', disabled })}
${isAdmin ? '' : group('Public page', 'What customers see.', html`<p>${s.published ? tr`Your page is live at ${html`<a href="/${s.slug}">${c.base.replace(/^https?:\/\//, '')}/${s.slug}</a>`}.` : t('Your page is not live yet. The site admin publishes it.')}</p>
<p>${s.show_quantity ? t('Customers see exact quantities, except for Schedule X medicines.') : t('Customers see only “Available” or “Out of stock”, not quantities.')}</p>`, { cls: '' })}
${isAdmin ? html`<fieldset class="only-admin" aria-label="Only the admin sees this"><h2>Only you, the admin, see this</h2>${check('Publish the page', 'published', +val(v, 'published'), tr`Anyone can open ${c.base}/${s.slug}`)}${check('Show exact quantities', 'show_quantity', +val(v, 'show_quantity'), 'Off: customers see only “Available” or “Out of stock”. Schedule X quantities are never shown.')}<div class="grid two">${input('Page address', 'slug', v, { hint: t('Changing this breaks QR posters already printed.') })}${check('Shopkeeper can make changes', 'shop_can_edit', +val(v, 'shop_can_edit'), 'Off: the shopkeeper can see everything but only you can change it.')}</div></fieldset>` : ''}
${c.canEdit ? html`<button class="tall">Save details</button>` : ''}</form>
${isAdmin ? html`<section class="ruled"><h2>Logins for this store</h2>${table(['Name', 'Signs in with', 'Password', 'Change'], logins.map((u) => html`<tr><th scope="row">${u.name}</th><td>${u.login}</td><td>${!u.active ? t('Login turned off') : u.has ? t('Set') : t('Not set yet')}</td><td><form method="post" action="/admin/${s.id}/logins/${u.id}" class="acts small"><button name="do" value="link" class="quiet">New password link</button><button name="do" value="${u.active ? 'off' : 'on'}" class="quiet">${u.active ? t('Turn off') : t('Turn on')}</button></form></td></tr>`), 'No logins yet.')}
<form method="post" action="/admin/${s.id}/logins" class="addrow">${input('Name', 'name', '', { id: 'lname' })}${input('Mobile or email', 'login', '', { id: 'llogin' })}<button class="quiet">Add login</button></form></section>
<section class="ruled head"><div><h2>${s.status === 'active' ? t('Suspend this store') : t('This store is suspended')}</h2><p class="sub">${s.status === 'active' ? t('Hides its page and blocks its logins. Records are kept.') : t('Its page is hidden and its logins are blocked.')}</p></div><form method="post" action="/admin/${s.id}/status">${s.status === 'active' ? html`<button name="status" value="suspended" class="quiet">Suspend store</button>` : html`<button name="status" value="active">Make active</button>`}</form></section>` : ''}`); };
export const poster = (c, svg) => shop(c, 'QR poster', html`<div class="head noprint"><div><h1>QR poster</h1><p>Prints on one A4 page. Turn on “Background graphics” in the print window to keep the colours.</p></div><button type="button" data-print>Print</button></div>
<div class="sheet-a4"><div class="poster">${signboard(c.store, 'p')}<h2>Is it in stock?</h2><p>Scan to see our medicines, licence and pharmacist.</p><div class="qr">${raw(svg)}</div><p class="url">${c.base.replace(/^https?:\/\//, '')}/${c.store.slug}</p>
<div class="ledge" aria-hidden="true">${['paracetamol', 'antacid', 'cefixime', 'ors', 'calamine'].map((k) => SHELF[k])}</div></div></div><style>@page{size:A4;margin:0}</style>`, { cls: 'printposter' });
