import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tempDb } from '../scripts/temp-db.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { today, addDays, expiry, csv, html } from '../src/util.js';
import { checkTable, parseCsv } from '../src/import.js';
import { untranslated, tr, Msg, inLanguage } from '../src/lang.js';
import HI from '../src/hi.js';
import { DISTRICTS, districtsFor } from '../src/districts.js';
import { collect, seal, open, putBack, TABLES } from '../src/backup.js';
import { newPassword, newLoginId } from '../src/check.js';

let db, srv, base;
const PW = 'correct-horse-1', jar = {};
const call = (who, url, body, o = {}) => fetch(base + url, {
  method: body ? 'POST' : 'GET', redirect: 'manual',
  headers: { ...(jar[who] && { cookie: jar[who] }), ...(body && { origin: base }), ...o.headers },
  body: body instanceof FormData ? body : body && new URLSearchParams(body),
});
const text = async (r) => (await r).text();
const signIn = async (who, login, password = PW) => { const r = await call(null, '/login', { login, password }); jar[who] = r.headers.get('set-cookie')?.split(';')[0]; return r; };
const qty = async (n) => (await db.get('SELECT SUM(b.qty) q FROM batches b JOIN medicines m ON m.id=b.medicine_id WHERE m.name=?', n))?.q;
const year = +today().slice(0, 4);
const buy = (o) => ({ supplier: 'S', bill: 'B1', date: today(), batch: 'X1', expiry: `08/${year + 1}`, qty: '10', schedule: 'OTC', ...o });
const item = async (n) => '#' + (await db.get('SELECT b.id FROM batches b JOIN medicines m ON m.id=b.medicine_id WHERE m.name=?', n)).id;

before(async () => {
  db = await tempDb();
  const h = await hashPassword(PW);
  await db.run("INSERT INTO stores(slug,name,published) VALUES('one','Store One',1),('two','Store Two',0)");
  await db.run("INSERT INTO users(store_id,role,name,login,password) VALUES(NULL,'admin','Admin','a@x.test',?),(1,'shop','One','9000000001',?),(2,'shop','Two','9000000002',?)", h, h, h);
  let real;
  srv = http.createServer((q, p) => real(q, p));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  real = createApp({ db, base, setupKey: 'k', contact: { phone: '9876500000', email: 'owner@x.test' }, mailCheck: async (d) => d !== 'nomail.test' });
  await signIn('admin', 'a@x.test'); await signIn('one', '+91 90000 00001'); await signIn('two', '9000000002');
});
after(async () => { srv.close(); await db.close(); });

test('sign-in rejects a wrong password and unknown login the same way', async () => {
  const a = await text(call(null, '/login', { login: '9000000001', password: 'nope' })), b = await text(call(null, '/login', { login: '9000000009', password: 'nope' }));
  assert.match(a, /don’t match/); assert.match(b, /don’t match/);
});
test('a shopkeeper cannot reach another store or the admin side', async () => {
  for (const u of ['/manage/2', '/manage/2/registers.csv', '/manage/2/stock.csv', '/admin']) assert.equal((await call('one', u)).status, 404, u);
  assert.equal((await call('one', '/manage/2/purchase', buy({ name: 'Z' }))).status, 404);
  assert.equal((await call('one', '/admin/1/status', { status: 'suspended' })).status, 404);
  assert.equal((await call(null, '/manage/1')).status, 302);
});
test('forms sent from another site are blocked', async () => {
  assert.equal((await call('one', '/manage/1/confirm', { a: 1 }, { headers: { origin: 'https://evil.test' } })).status, 403);
  assert.equal((await fetch(base + '/manage/1/confirm', { method: 'POST', headers: { cookie: jar.one } })).status, 403);
});
test('purchase adds, sale subtracts, overselling is refused', async () => {
  assert.equal((await call('one', '/manage/1/purchase', buy({ name: 'Para' }))).status, 303);
  assert.equal((await call('one', '/manage/1/sale', { bill: 'S1', date: today(), item: await item('Para'), qty: '4' })).status, 303);
  assert.equal(await qty('Para'), 6);
  const r = await call('one', '/manage/1/sale', { bill: 'S2', date: today(), item: await item('Para'), qty: '7' });
  assert.equal(r.status, 422); assert.match(await r.text(), /Only 6 left/); assert.equal(await qty('Para'), 6);
});
test('one bad line cancels the whole bill', async () => {
  await call('one', '/manage/1/purchase', buy({ name: 'Multi' }));
  const p = new URLSearchParams([['bill', 'S9'], ['date', today()], ['item', await item('Multi')], ['qty', '2'], ['item', await item('Para')], ['qty', '999']]);
  assert.equal((await call('one', '/manage/1/sale', p)).status, 422);
  assert.equal(await qty('Multi'), 10);
});
test('Schedule H1 and X sales need patient and doctor details', async () => {
  await call('one', '/manage/1/purchase', buy({ name: 'HOne', schedule: 'H1' }));
  assert.match(await text(call('one', '/manage/1/purchase', buy({ name: 'Ex', schedule: 'X' }))), /supplier’s licence/);
  await call('one', '/manage/1/purchase', buy({ name: 'Ex', schedule: 'X', supplier_licence: 'L1' }));
  const s = { bill: 'S3', date: today(), qty: '1' };
  assert.match(await text(call('one', '/manage/1/sale', { ...s, item: await item('HOne') })), /Schedule H1/);
  assert.equal((await call('one', '/manage/1/sale', { ...s, item: await item('HOne'), patient: 'Pat Ent', prescriber: 'Dr D' })).status, 303);
  assert.match(await text(call('one', '/manage/1/sale', { ...s, item: await item('Ex'), patient: 'P', prescriber: 'Dr D' })), /Schedule X/);
  const reg = await text(call('one', '/manage/1/registers.csv?kind=H1'));
  assert.match(reg, /HOne/); assert.match(reg, /Pat Ent/); assert.doesNotMatch(reg, /Para/);
});
test('expired stock cannot be bought or sold, only written off', async () => {
  assert.match(await text(call('one', '/manage/1/purchase', buy({ name: 'Old', expiry: `01/${year - 1}` }))), /expired/);
  const m = await db.insert("INSERT INTO medicines(store_id,name,schedule) VALUES(1,'Old','OTC')");
  const b = await db.insert('INSERT INTO batches(medicine_id,batch_no,expiry,qty) VALUES(?,?,?,5)', m, 'O1', `${year - 1}-01`);
  assert.match(await text(call('one', '/manage/1/sale', { bill: 'S4', date: today(), item: '#' + b, qty: '1' })), /cannot be sold/);
  assert.equal((await call('one', `/manage/1/medicines/${m}/adjust`, { type: 'writeoff', batch: b, qty: '5', note: 'Expired' })).status, 303);
  assert.equal(await qty('Old'), 0);
});
test('a store cannot sell or adjust another store’s batch', async () => {
  assert.match(await text(call('two', '/manage/2/sale', { bill: 'S', date: today(), item: await item('Para'), qty: '1' })), /from the list/);
  assert.equal((await call('two', '/manage/2/medicines/1/adjust', { type: 'writeoff', batch: 1, qty: '1', note: 'x' })).status, 404);
});
test('log entries cannot be edited or deleted, and they add up to the stock', async () => {
  for (const q of ['DELETE FROM movements', 'UPDATE movements SET delta=0', 'TRUNCATE movements']) await assert.rejects(db.run(q), /cannot be changed or deleted/);
  for (const r of await db.all('SELECT b.qty, COALESCE(SUM(v.delta),0) s FROM batches b JOIN movements v ON v.batch_id=b.id WHERE b.batch_no<>? GROUP BY b.id', 'O1')) assert.equal(r.qty, r.s);
});
test('two sales at once cannot sell the same last strip', async () => {
  await call('one', '/manage/1/purchase', buy({ name: 'Last', qty: '1' }));
  const it = await item('Last'), sell = (n) => call('one', '/manage/1/sale', { bill: 'R' + n, date: today(), item: it, qty: '1' });
  assert.deepEqual((await Promise.all([sell(1), sell(2)])).map((r) => r.status).sort(), [303, 422]);
  assert.equal(await qty('Last'), 0);
});
test('file upload: preview changes nothing, applying sets the count, twice is refused', async () => {
  const f = new FormData(); f.set('mode', 'count'); f.set('date', today());
  f.set('file', new Blob([`My shop,,\nItem Name,Batch No.,Exp,Qty\nPara,X1,08/${year + 1},25\n"New, one",N1,Aug-${year + 1},7\nBad,B,xx,3\n`]), 'stock.csv');
  const r = await call('one', '/manage/1/upload', f), at = r.headers.get('location');
  assert.equal(r.status, 303);
  const p = await text(call('one', at));
  assert.match(p, /2 rows ready/); assert.match(p, /Row 5/); assert.equal(await qty('Para'), 6);
  assert.equal((await call('two', at.replace('/1/', '/2/'), { a: 1 })).status, 409);
  assert.equal((await call('one', at, { a: 1 })).status, 303);
  assert.equal(await qty('Para'), 25); assert.equal(await qty('New, one'), 7);
  assert.equal((await call('one', at, { a: 1 })).status, 409);
});
test('view-only shopkeepers see everything and change nothing', async () => {
  await db.run('UPDATE stores SET shop_can_edit=0 WHERE id=1');
  assert.equal((await call('one', '/manage/1/registers')).status, 200);
  assert.equal((await call('one', '/manage/1/purchase', buy({ name: 'Para' }))).status, 403);
  assert.equal((await call('admin', '/manage/1/purchase', buy({ name: 'Para', bill: 'B7' }))).status, 303);
  await db.run('UPDATE stores SET shop_can_edit=1 WHERE id=1');
});
test('public page: no patient data, no quantities unless allowed, hidden until published', async () => {
  let p = await text(call(null, '/one'));
  assert.match(p, /Para/); assert.match(p, /Available/); assert.doesNotMatch(p, /Pat Ent|35 strip/);
  await db.run('UPDATE stores SET show_quantity=1 WHERE id=1');
  p = await text(call(null, '/one'));
  assert.match(p, /35 strips/); assert.doesNotMatch(p, /10 strips<\/em><\/li><li><div><b>H/);
  assert.match(p.match(/<b>Ex<\/b>.*?<\/li>/s)[0], /Available/);
  assert.equal((await call(null, '/two')).status, 404);
  assert.equal((await call('two', '/two')).status, 200);
});
test('a shopkeeper cannot change the page address or their own permission', async () => {
  const f = new FormData(); for (const [k, v] of Object.entries({ name: 'Store Two', slug: 'hacked', shop_can_edit: '' })) f.set(k, v);
  assert.equal((await call('two', '/manage/2/details', f)).status, 303);
  const s = await db.get('SELECT * FROM stores WHERE id=2'); assert.equal(s.slug, 'two'); assert.equal(s.shop_can_edit, 1);
});
test('photo upload accepts pictures only', async () => {
  const f = new FormData(); f.set('name', 'Store Two'); f.set('photo', new Blob(['<svg onload=alert(1)>']), 'a.png');
  assert.equal((await call('two', '/manage/2/details', f)).status, 422);
});
test('only the admin can register a store', async () => {
  const b = { name: 'Admin', owner: 'Neha', login: '9000000005', licence_no: 'L' }, count = async () => (await db.get('SELECT COUNT(*) n FROM stores')).n, n = await count();
  for (const who of [null, 'one']) for (const u of ['/register', '/admin/new']) {
    assert.notEqual((await call(who, u)).status, 200, u);
    assert.ok([401, 404].includes((await call(who, u, b)).status), u);
  }
  assert.equal(await count(), n);
  for (const who of [null, 'one']) for (const u of ['/', '/login']) assert.doesNotMatch(await text(call(who, u)), /register/i);
  assert.match(await text(call('admin', '/admin')), /Register a store/);
  assert.equal((await call('admin', '/admin/new', b)).status, 200);
  const s = await db.get("SELECT * FROM stores WHERE name='Admin'"); assert.equal(s.slug, 'admin-2'); assert.equal(s.licence_no, 'L');
});
test('suspending a store signs its shopkeeper out', async () => {
  assert.equal((await call('two', '/manage/2')).status, 200);
  await call('admin', '/admin/2/status', { status: 'suspended' });
  assert.equal((await call('two', '/manage/2')).status, 404);
  assert.match(await text(call(null, '/login', { login: '9000000002', password: PW })), /suspended/);
  await call('admin', '/admin/2/status', { status: 'active' });
});
test('password link works once', async () => {
  const p = await text(call('admin', '/admin/new', { name: 'Four', owner: 'F', login: '9000000006' })), link = p.match(/\/invite\/[\w-]+/)[0];
  assert.equal((await call(null, link, { password: 'short', again: 'short' })).status, 422);
  assert.match(await text(call(null, link, { password: PW, again: PW + 'x' })), /two passwords are not the same/);
  assert.match(await text(call(null, link, { password: '9000000006ab', again: '9000000006ab' })), /too easy/);
  assert.equal((await call(null, link, { password: PW, again: PW })).status, 303);
  assert.match(await text(call(null, link)), /no longer works/);
  assert.equal((await signIn('four', '9000000006')).status, 303);
});
test('setup is closed once an admin exists', async () => {
  assert.equal((await call(null, '/setup')).status, 404);
  assert.equal((await call(null, '/setup', { key: 'k', name: 'E', login: 'e@x.test', password: PW })).status, 404);
});
test('only the admin can publish or hide a page', async () => {
  const live = async (id) => (await db.get('SELECT published p FROM stores WHERE id=?', id)).p;
  assert.doesNotMatch(await (await call('two', '/manage/2/details')).text(), /name="published"/);
  assert.doesNotMatch(await (await call('two', '/manage/2')).text(), /Publish it/);
  assert.match(await (await call('admin', '/manage/2/details')).text(), /name="published"/);
  const was = await live(2);
  assert.equal((await call('two', '/manage/2/details', { name: 'Store Two', ...(was ? {} : { published: '1' }) })).status, 303);
  assert.equal(await live(2), was, 'a forged form changes nothing');
  await db.run('UPDATE stores SET published=1 WHERE id=2');
  assert.equal((await call('two', '/manage/2/details', { name: 'Store Two' })).status, 303);
  assert.equal(await live(2), 1, 'saving other details keeps a live page live');
  assert.equal((await call('admin', '/manage/2/details', { name: 'Store Two', slug: 'two', shop_can_edit: '1' })).status, 303);
  assert.equal(await live(2), 0);
  assert.equal((await call('admin', '/manage/2/details', { name: 'Store Two', slug: 'two', shop_can_edit: '1', published: '1' })).status, 303);
  assert.equal(await live(2), 1);
  await db.run('UPDATE stores SET published=? WHERE id=2', was);
});
test('only the admin can choose to show exact quantities', async () => {
  const shown = async () => (await db.get('SELECT show_quantity q FROM stores WHERE id=2')).q;
  assert.doesNotMatch(await (await call('two', '/manage/2/details')).text(), /name="show_quantity"/);
  assert.match(await (await call('admin', '/manage/2/details')).text(), /name="show_quantity"/);
  await db.run('UPDATE stores SET show_quantity=0 WHERE id=2');
  assert.equal((await call('two', '/manage/2/details', { name: 'Store Two', show_quantity: '1' })).status, 303);
  assert.equal(await shown(), 0, 'a forged form changes nothing');
  assert.equal((await call('admin', '/manage/2/details', { name: 'Store Two', slug: 'two', shop_can_edit: '1', show_quantity: '1' })).status, 303);
  assert.equal(await shown(), 1);
  assert.equal((await call('two', '/manage/2/details', { name: 'Store Two' })).status, 303);
  assert.equal(await shown(), 1, 'saving other details keeps the admin’s choice');
  await db.run('UPDATE stores SET show_quantity=0 WHERE id=2');
});
test('a photo is kept in the database and replaced cleanly', async () => {
  const png = Buffer.from('89504e470d0a1a0a00ff', 'hex'), send = async () => { const f = new FormData(); f.set('name', 'Store Two'); f.set('photo', new Blob([png]), 'a.png'); return (await call('two', '/manage/2/details', f)).status; };
  assert.equal(await send(), 303); assert.equal(await send(), 303);
  assert.equal((await db.get('SELECT COUNT(*) n FROM photos')).n, 1);
  const r = await call(null, '/photos/' + (await db.get('SELECT pharmacist_photo p FROM stores WHERE id=2')).p);
  assert.equal(r.headers.get('content-type'), 'image/png'); assert.deepEqual(Buffer.from(await r.arrayBuffer()), png);
});
test('a 5,000-row file goes in as one step and adds up', async () => {
  const f = new FormData(); f.set('mode', 'count'); f.set('date', today());
  f.set('file', new Blob(['Medicine,Batch,Expiry,Qty,MRP\n' + Array.from({ length: 5000 }, (_, i) => `Bulk ${i >> 1},B${i},08/${year + 1},${i % 50 + 1},12.5`).join('\n')]), 'big.csv');
  const at = (await call('two', '/manage/2/upload', f)).headers.get('location');
  assert.equal((await call('two', at, { a: 1 })).status, 303);
  assert.deepEqual(await db.get('SELECT COUNT(*) n, SUM(delta) d FROM movements WHERE store_id=2'), { n: 5000, d: 127500 });
  assert.equal((await db.get('SELECT COUNT(*) n FROM medicines WHERE store_id=2')).n, 2500);
});
test('the password is the only way in, and it is never stored as typed', async () => {
  for (const u of ['/auth/google', '/auth/callback?code=x']) assert.equal((await call(null, u)).status, 404, u);
  for (const u of ['/admin', '/admin-login']) assert.equal((await call(null, u)).headers.get('location'), '/login');
  assert.doesNotMatch(await (await call(null, '/login')).text(), /google/i);
  for (const { password } of await db.all('SELECT password FROM users WHERE password IS NOT NULL')) assert.match(password, /^[\w+/=]{24}\.[\w+/=]{44}$/);
});
test('every page opens', async () => {
  for (const u of ['/', '/login', '/assets/style.css', '/assets/fonts/mukta-latin-400-normal.woff2']) assert.equal((await call(null, u)).status, 200, u);
  for (const u of ['/admin', '/admin/new', '/account', ...['', '/medicines', '/medicines?filter=low&q=a%25', '/medicines/1', '/purchase', '/sale', '/upload', '/registers', '/registers?kind=X', '/details', '/poster', '/stock.csv'].map((x) => '/manage/1' + x)]) assert.equal((await call('admin', u)).status, 200, u);
});
test('Hindi: every page and message is translated, and what people typed is left alone', async () => {
  for (const [en, hi] of Object.entries(HI)) assert.deepEqual((hi.match(/\{\d+\}/g) ?? []).sort(), (en.match(/\{\d+\}/g) ?? []).sort(), en);
  for (const [k, who] of [['hadmin', 'admin'], ['hshop', 'one']]) jar[k] = `${jar[who]}; lang=hi`;
  jar.hvisitor = 'lang=hi';
  await db.run("INSERT INTO medicines(store_id,name,schedule) VALUES(1,'Sale','')"); // a medicine whose name is also a word on the site
  untranslated.clear();
  const pages = ['', '/medicines', '/medicines?filter=low&q=zz', '/medicines?q=Sale', '/medicines/1', '/purchase', '/sale', '/upload', '/registers', '/registers?kind=H1', '/registers?kind=X', '/details', '/poster'].map((x) => '/manage/1' + x);
  for (const [who, list] of [['hvisitor', ['/', '/?q=zzz', '/?district=Lucknow', '/?district=Agra&q=x', '/login', '/one', '/one?q=zzz', '/nothing-here', '/invite/x']], ['hshop', ['/', '/account', ...pages, '/manage/2']], ['hadmin', ['/', '/admin', '/admin/new', ...pages, '/manage/2', '/manage/2/details', '/two']]]) {
    for (const u of list) { const h = await text(call(who, u)); assert.match(h, /<html lang="hi">/, u); assert.match(h, /href="\/lang\/en\?back=/, u); }
  }
  assert.match(await text(call('hshop', '/manage/1/medicines?q=Sale')), />Sale<\/a>/);
  const bad = [['/purchase', {}], ['/purchase', buy({ name: '' })], ['/purchase', buy({ name: 'Q', expiry: '99' })], ['/purchase', buy({ name: 'Q', schedule: '' })], ['/purchase', buy({ name: 'Q', date: '2999-01-01' })], ['/purchase', buy({ name: 'Q', schedule: 'X' })], ['/sale', { bill: 'B', item: 'x', qty: '1' }], ['/sale', { bill: 'B', item: await item('Para'), qty: '99999' }], ['/details', { name: '' }]];
  for (const [u, body] of bad) { const h = await text(call('hshop', '/manage/1' + u, body)); assert.match(h.match(/role="alert">([^<]*)/)[1], /[\u0900-\u097f]/, u); }
  const f = new FormData(); f.set('mode', 'count'); f.set('date', today()); f.set('file', new Blob(['दवा,मात्रा,बैच,एक्सपायरी\nक्रोसिन,5,K1,01/2020\nक्रोसिन,x,K2,\nक्रोसिन,3,,']), 'g.csv');
  const p = await text(call('hshop', (await call('hshop', '/manage/1/upload', f)).headers.get('location')));
  assert.match(p, /क्रोसिन: बैच K1 एक्सपायर/); assert.match(p, /मात्रा: पूरी संख्या लिखें/);
  // a sale picked from the Hindi list is saved like any other
  const sheet = await text(call('hshop', '/manage/1/sale')), picked = sheet.match(/<option value="([^"]*बाकी #\d+)" data-s="OTC"/)[1], was = (await db.get('SELECT COUNT(*) n FROM movements')).n;
  assert.equal((await call('hshop', '/manage/1/sale', { bill: 'HI-1', item: picked, qty: '1', date: today() })).status, 303);
  assert.equal(+(await db.get('SELECT COUNT(*) n FROM movements')).n, +was + 1);
  for (const [who, u, body, name] of [['hadmin', '/admin/new', { login: 'x@@y' }], ['hadmin', '/admin/new', { login: 'ravi@gmial.com' }], ['hadmin', '/admin/new', { login: 'ravi@nomail.test' }], ['hadmin', '/admin/new', { login: '12345' }],
    ['hshop', '/account', { current: PW, password: 'aaa' }], ['hshop', '/account', { current: PW, password: PW }], ['hshop', '/account', { current: PW, password: 'onlyletters' }], ['hshop', '/account', { current: PW, password: 'Pharmacy@2026' }], ['hshop', '/account', { current: PW, password: 'neem-tree-72x' }]]) {
    assert.match((await text(call(who, u, { name: 'Z', owner: 'Z', ...body }))).match(/role="alert">([^<]*)/)[1], /[\u0900-\u097f]/, JSON.stringify(body));
  }
  assert.deepEqual([...untranslated], []);
  assert.equal(inLanguage('hi', () => String(html`<p>${tr`${html`<b>${'<Sale>'}</b>`} already exists in this store.`}</p>`)), '<p><b>&lt;Sale&gt;</b> इस दुकान में पहले से है।</p>');
  assert.equal(String(Msg.from(JSON.parse(JSON.stringify(tr`Row ${3}: ${tr`${'A'}: no expiry`}`)))), 'Row 3: A: no expiry');
});
test('the language switch remembers the choice and never leaves the site', async () => {
  const go = (u) => call(null, u), r = await go('/lang/hi?back=' + encodeURIComponent('/one?q=para'));
  assert.equal(r.headers.get('location'), '/one?q=para'); assert.match(r.headers.get('set-cookie'), /^lang=hi;/);
  for (const b of ['//evil.test', '/\\evil.test', 'https://evil.test', 'javascript:1', '/a\nb', '']) assert.equal((await go('/lang/hi?back=' + encodeURIComponent(b))).headers.get('location'), '/', b);
  assert.equal((await go('/lang/fr')).status, 404);
  assert.match(await text(go('/')), /<html lang="en">[\s\S]*हिन्दी<\/a>/);
  assert.doesNotMatch(await text(call('one', '/manage/1/purchase', {})), /class="lang"/, 'not offered on the reply to a form');
});
test('customers find a store by district, area or PIN code, in Hindi or English', async () => {
  assert.equal(Object.keys(DISTRICTS).length, 75);
  const was = await db.all('SELECT id,address,district,published FROM stores');
  await db.run("UPDATE stores SET district='Lucknow', address='5 Hazratganj, 226001' WHERE id=1");
  await db.run("UPDATE stores SET district='Rampur', address='100% Road', published=1 WHERE id=2");
  await db.run("UPDATE stores SET published=0 WHERE id>2");
  const find = async (u) => [...(await text(call(null, u))).matchAll(/class="plate" href="\/([^"]+)"/g)].map((m) => m[1]).join();
  for (const [u, want] of [['/', 'one,two'], ['/?district=Lucknow', 'one'], ['/?district=Agra', ''], ['/?district=nowhere', 'one,two'], ['/?q=hazratganj', 'one'], ['/?q=226001', 'one'], ['/?q=226+001', 'one'], ['/?q=Hazratganj,+Lucknow', 'one'], ['/?q=Hazratganj+Rampur', ''],
    ['/?q=' + encodeURIComponent('लखनऊ'), 'one'], ['/?q=' + encodeURIComponent('रामपुर'), 'two'], ['/?district=Lucknow&q=two', ''], ['/?q=100%25', 'two'], ['/?q=_', '']]) assert.equal(await find(u), want, u);
  assert.deepEqual([districtsFor('मुजफ्फरनगर'), districtsFor('इलाहाबाद'), districtsFor('Noida'), districtsFor('x')], [['Muzaffarnagar'], ['Prayagraj'], ['Gautam Buddha Nagar'], []]);
  assert.match(await text(call(null, '/one')), /href="https:\/\/www\.google\.com\/maps\/dir\/\?api=1&amp;destination=Store%20One[^"]*Hazratganj[^"]*Lucknow[^"]*" target="_blank" rel="noopener noreferrer">Get directions/);
  await db.run('UPDATE stores SET published=0');
  const soon = await text(call(null, '/')); assert.match(soon, /Stores are coming soon/); assert.doesNotMatch(soon, /name="q"|id="stores"/);
  assert.match(await text(call('hvisitor', '/')), /दुकानें जल्द/); assert.deepEqual([...untranslated], []);
  for (const s of was) await db.run('UPDATE stores SET address=?, district=?, published=? WHERE id=?', s.address, s.district, s.published, s.id);
  assert.match(await text(call('admin', '/admin/new', { name: 'Zed', owner: 'Z', login: '9000000031', district: 'Atlantis' })), /Choose the district from the list/);
});
test('the site owner can be called, messaged on WhatsApp or emailed', async () => {
  for (const u of ['/', '/login']) { const h = await text(call(null, u)); for (const x of ['tel:+919876500000', 'https://wa.me/919876500000', 'mailto:owner@x.test']) assert.ok(h.includes(`href="${x}"`), u + x); }
  assert.match(await text(call(null, '/one')), /href="\/#contact"/);
});
test('a first password must be hard to guess', () => {
  const ok = (p, ...a) => newPassword({ password: p, again: p }, ...a);
  for (const p of ['neem-tree-72x', 'correct-horse-1', 'K9v2mQx7Lp', 'सुबह की चाय 42', 'blueKite77river']) assert.equal(ok(p, 'ravi@x.test', 'Ravi', 'Gomti Pharmacy'), p);
  for (const p of ['Password123', 'P@ssw0rd2026', '1234567890a', 'qwerty12345', 'aaaaaaaaa1', 'ab1ab1ab1ab1', 'Ravi@123456', 'ravikumar1990', 'Gomti@2026!', '9000000006ab', 'Admin@12345', 'medicalstore1']) assert.throws(() => ok(p, '9000000006', 'Ravi Kumar', 'Gomti Pharmacy'), /too easy/, p);
  assert.throws(() => ok('short1'), /at least 10/); assert.throws(() => ok('onlyletters'), /one number/); assert.throws(() => ok('7391640285'), /one letter/); assert.throws(() => newPassword({ password: 'neem-tree-72x' }), /not the same/);
});
test('a new login must be a real-looking email or mobile number', async () => {
  const yes = async () => true;
  for (const [v, want] of [[' Ravi.K+shop@Gmail.com ', 'ravi.k+shop@gmail.com'], ['a@ymail.com', 'a@ymail.com'], ['x@clinic.co.in', 'x@clinic.co.in'], ['+91 90000-00006', '9000000006']]) assert.equal(await newLoginId(v, yes), want);
  for (const v of ['ravi@', '@gmail.com', 'ravi@clinic..com', 'ra..vi@x.com', '.ravi@x.com', 'ra vi@x.com', 'ravi@x', 'a@b@x.com', 'ravi@-x.com', 'ravi@x.c1']) await assert.rejects(newLoginId(v, yes), /not right/, v);
  for (const d of ['gmial.com', 'gmail.con', 'gamil.com', 'gmai.com', 'gmaill.com', 'gmail.co', 'gmail.in', 'gmail', 'gmail..com']) await assert.rejects(newLoginId('ravi@' + d, yes), /ravi@gmail\.com/, d);
  for (const v of ['12345', '1234567890', '90000000061']) await assert.rejects(newLoginId(v, yes), /10 digits/, v);
  await assert.rejects(newLoginId('ravi', yes), /email address or/);
  await assert.rejects(newLoginId('ravi@nomail.test', async () => false), /does not receive email/);
});
test('a backup opens only with its key and restores everything', async () => {
  const key = 'a-long-test-key-for-backups', photo = Buffer.from([0, 255, 137, 80, 10, 13]);
  await db.run("INSERT INTO photos(name,store_id,mime,data) VALUES('t.png',1,'image/png',?)", photo);
  const data = await collect(db), file = seal(data, key), other = await tempDb();
  assert.ok(data.tables.movements.length > 3 && data.tables.audit.length > 3);
  assert.ok(!file.includes('Store One') && !('sessions' in data.tables));
  assert.throws(() => open(file, 'another-long-key-altogether'), /BACKUP_KEY is wrong/); assert.throws(() => seal(data, 'short'), /at least 20/);
  const broken = Buffer.from(file); broken[broken.length - 3] ^= 1; assert.throws(() => open(broken, key), /damaged/);
  await putBack(other, open(file, key));
  assert.deepEqual((await collect(other)).tables, data.tables);
  assert.deepEqual(Buffer.from((await other.get("SELECT data FROM photos WHERE name='t.png'")).data), photo);
  const max = (await db.get('SELECT MAX(id) n FROM stores')).n;
  assert.equal(await other.insert("INSERT INTO stores(slug,name) VALUES('after','After')"), max + 1, 'new records continue the numbering');
  await assert.rejects(other.run('DELETE FROM movements'), /cannot be changed/, 'the log is still permanent');
  await assert.rejects(putBack(db, data), /not empty/, 'live records are never overwritten');
  for (const t of TABLES) assert.ok(t in data.tables);
  await other.close();
});
test('small helpers', () => {
  assert.equal(expiry('31/08/2027'), '2027-08'); assert.equal(expiry('8/27'), '2027-08'); assert.equal(expiry('AUG 2027'), '2027-08'); assert.equal(expiry(new Date('2027-08-01')), '2027-08'); assert.throws(() => expiry('13/27'));
  assert.equal(String(html`<b>${'<i>"'}</b>`), '<b>&lt;i&gt;&quot;</b>');
  assert.match(csv([['=1+1', -3]]), /'=1\+1,-3/); assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.deepEqual(parseCsv('a;b\r\n"x;1";"y ""q"""'), [['a', 'b'], ['x;1', 'y "q"']]);
  assert.throws(() => checkTable([['foo']]), /headings/);
});
