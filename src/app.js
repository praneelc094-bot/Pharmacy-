import express from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { UserError, text, need, pastDate, today, addDays, showExpiry, csv, html, recordId } from './util.js';
import * as S from './stock.js';
import * as views from './views.js';
import { inLanguage, tr, Msg } from './lang.js';
import * as A from './auth.js';
import { district, districtsFor } from './districts.js';
import { newPassword, newLoginId, takesMail } from './check.js';
import { readFile } from './import.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Every page is drawn in the language of the person asking for it.
const V = Object.fromEntries(Object.entries(views).map(([k, fn]) => [k, (c, ...a) => inLanguage(c.lang, () => fn(c, ...a))]));
const RESERVED = new Set(['lang', 'admin', 'login', 'logout', 'register', 'account', 'manage', 'setup', 'invite', 'auth', 'admin-login', 'assets', 'photos', 'api', 'www', 'help', 'about', 'favicon.ico', 'robots.txt']);

export function createApp({ db, base = 'http://localhost:4100', site = 'Pharmacy Log', setupKey = null, trustProxy = 0, contact = {}, mailCheck = takesMail }) {
  const app = express(), secure = base.startsWith('https:'), COOKIE = secure ? '__Host-sid' : 'sid';
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  const signIn = A.limiter(10, 15 * 60e3), signInIp = A.limiter(50, 15 * 60e3);
  const upload = (field, mb) => async (req, res, next) => multer({ storage: multer.memoryStorage(), limits: { fileSize: mb * 1048576, files: 1, fields: 40 } }).single(field)(req, res, (e) => {
    if (e?.code === 'LIMIT_FILE_SIZE') e = new UserError(tr`That file is larger than ${mb} MB.`);
    if (e instanceof UserError) { req.uploadError = e; e = null; }
    req.body ??= {};
    next(e);
  });

  app.use(async (req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
      ...(secure && { 'Strict-Transport-Security': 'max-age=31536000' }),
    });
    next();
  });
  app.use('/assets/fonts', express.static(path.join(ROOT, 'node_modules/@fontsource/mukta/files'), { maxAge: '30d' }));
  app.use('/assets', express.static(path.join(ROOT, 'public'), { maxAge: secure ? '1h' : 0 }));
  app.get('/photos/:name', async (req, res) => {
    const p = await db.get('SELECT mime,data FROM photos WHERE name=?', req.params.name);
    if (!p) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=3600').type(p.mime).send(Buffer.from(p.data));
  });

  // A form may only be sent from this site itself.
  app.use(async (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const o = req.get('origin');
    if (o === new URL(base).origin || o === `${req.protocol}://${req.get('host')}`) return next();
    res.status(403).send('This form was sent from another site, so it was blocked.');
  });
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));
  app.use(async (req, res, next) => {
    const sid = (req.headers.cookie ?? '').split(/;\s*/).find((x) => x.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
    const user = await A.sessionUser(db, sid);
    req.sid = sid; req.body ??= {};
    const lang = /(?:^|;\s*)lang=hi(?:;|$)/.test(req.headers.cookie ?? '') ? 'hi' : 'en';
    // The language switch comes back to this same page. After a form is sent there is no such page, so it is left out.
    const here = req.method === 'GET' ? req.originalUrl.replace(/([?&])ok=[^&]*&?/, '$1').replace(/[?&]$/, '') : '';
    req.c = { site, base, contact, user, lang, here, ok: String(req.query.ok ?? ''), path: req.path.replace(/\/$/, '') };
    if (user) res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/lang/:to', async (req, res, next) => {
    if (!['hi', 'en'].includes(req.params.to)) return next();
    const back = String(req.query.back ?? '');
    res.cookie('lang', req.params.to, { httpOnly: true, sameSite: 'lax', secure, maxAge: 365 * 864e5, path: '/' });
    res.set('Cache-Control', 'no-store').redirect(/^\/(?![/\\])[^\s\\]*$/.test(back) ? back : '/'); // only ever to a page of this site
  });
  const startSession = async (res, id) => { const s = await A.startSession(db, id); res.cookie(COOKIE, s.value, { httpOnly: true, sameSite: 'lax', secure, maxAge: s.maxAge, path: '/' }); };
  const homeOf = (u) => u.role === 'admin' ? '/admin' : `/manage/${u.store_id}`;
  /** Runs a form action; on a mistake shows the same form again with what was typed. */
  const form = (act, again) => async (req, res) => {
    try { if (req.uploadError) throw req.uploadError; await act(req, res); }
    catch (e) { if (!(e instanceof UserError)) throw e; res.status(422).send(await again(req, e.msg)); }
  };

  async function freeSlug(db, name, wanted, id = 0) {
    let s = text(wanted || name, 80).toLowerCase().normalize('NFKD').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
    if (wanted && s !== text(wanted).toLowerCase()) throw new UserError('The page address can use only small letters, numbers and hyphens.');
    if (s.length < 3) { if (wanted) throw new UserError('The page address needs at least 3 letters.'); s = `store-${s || randomBytes(2).toString('hex')}`; }
    const taken = async (x) => RESERVED.has(x) || await db.get('SELECT 1 FROM stores WHERE slug=? AND id<>?', x, id);
    if (!await taken(s)) return s;
    if (wanted) throw new UserError(tr`The page address "${s}" is already taken.`);
    for (let i = 2; ; i++) if (!await taken(`${s}-${i}`)) return `${s}-${i}`;
  }
  /** A district from the list, or whatever the store already had. */
  const pickDistrict = (v, had = '') => {
    const s = text(v, 60), d = district(s);
    if (s && !d && s !== had) throw new UserError('Choose the district from the list.');
    return d ?? s;
  };
  const newLogin = async (db, storeId, name, login) => {
    if (await db.get('SELECT 1 FROM users WHERE login=?', login)) throw new UserError('That mobile number or email already has a login.');
    return db.insert("INSERT INTO users(store_id,role,name,login) VALUES(?,'shop',?,?)", storeId, name, login);
  };

  /* ---------- open to everyone ---------- */
  app.get('/', async (req, res) => {
    const LIVE = "status='active' AND published=1", q = text(req.query.q).slice(0, 80), d = district(text(req.query.district)) ?? '';
    const listed = [...new Set((await db.all(`SELECT DISTINCT district FROM stores WHERE ${LIVE}`)).map((r) => district(r.district) ?? ''))]; // empty when no store is public yet
    // Every word must appear in the name, the address or the district, so "Hazratganj Lucknow" and "226001" both work.
    const words = q.split(/[\s,]+/).filter(Boolean).slice(0, 8);
    const where = words.map(() => " AND (concat_ws(' ', name, address, district) ILIKE ? OR lower(district) = ANY(string_to_array(lower(?), '|')))").join('');
    const stores = await db.all(`SELECT slug,name,address,district,stock_updated_on FROM stores WHERE ${LIVE} AND (?::text='' OR lower(district)=lower(?))${where} ORDER BY lower(name) LIMIT 100`,
      d, d, ...words.flatMap((w) => [`%${w.replace(/[\\%_]/g, '\\$&')}%`, districtsFor(w).join('|')]));
    res.send(V.home(req.c, stores, { q, d, listed }));
  });
  app.get('/robots.txt', async (req, res) => res.type('text').send('User-agent: *\nDisallow: /manage/\nDisallow: /admin\nDisallow: /invite/\nDisallow: /lang/\n'));

  const mayEnter = (u) => {
    if (u.status === 'suspended') throw new UserError('This store is suspended. Contact the site admin.');
  };
  app.get('/login', async (req, res) => req.c.user ? res.redirect(homeOf(req.c.user)) : res.send(V.login(req.c, {})));
  app.post('/login', form(async (req, res) => {
    const id = A.normalLogin(req.body.login), k = `${req.ip}|${id}`;
    signIn.check(k); signInIp.check(req.ip);
    signIn.add(k); signInIp.add(req.ip);
    const u = await db.get('SELECT u.*, s.status FROM users u LEFT JOIN stores s ON s.id=u.store_id WHERE login=?', id);
    if (!await A.checkPassword(req.body.password, u?.password) || !u.active) throw new UserError('That login and password don’t match.');
    signIn.clear(k);
    mayEnter(u);
    await startSession(res, u.id);
    res.redirect(303, homeOf(u));
  }, (req, e) => V.login(req.c, { login: req.body.login }, e)));
  app.post('/logout', async (req, res) => { if (req.sid) await db.run('DELETE FROM sessions WHERE token_hash=?', A.sha(req.sid)); res.clearCookie(COOKIE, { path: '/', secure }); res.redirect(303, '/'); });

  app.get('/admin-login', async (req, res) => res.redirect('/login'));

  const storeName = async (u) => u.store_id ? (await db.get('SELECT name FROM stores WHERE id=?', u.store_id)).name : '';
  const inviteView = async (req, e) => { const u = await A.invited(db, req.params.t); return u ? V.setPassword(req.c, 'Set your password', tr`You will sign in with ${u.login}.`, e) : V.message(req.c, 'This link no longer works', 'It has been used or is more than 7 days old. Ask for a new one.'); };
  app.get('/invite/:t', async (req, res) => res.set('Cache-Control', 'no-store').send(await inviteView(req)));
  app.post('/invite/:t', form(async (req, res) => {
    const u = await A.invited(db, req.params.t);
    if (!u) throw new UserError('This link no longer works.');
    const hash = await A.hashPassword(newPassword(req.body, u.login, u.name, await storeName(u)));
    if (!await A.invited(db, req.params.t)) throw new UserError('This link no longer works.'); // used meanwhile in another tab
    await A.setPassword(db, u.id, hash);
    await db.audit(u, u.store_id, 'Set a password');
    res.redirect(303, '/login?ok=password');
  }, inviteView));

  // First run only: makes your admin login. The key is printed where the server was started.
  const noAdmin = async () => setupKey && !await db.get("SELECT 1 FROM users WHERE role='admin'");
  const setupView = (req, e) => V.setPassword(req.c, 'Create your admin login', 'This works once. The setup key is shown in the window where you started the server.', e,
    () => html`${views.input('Setup key', 'key', req.body)}${views.input('Your name', 'name', req.body)}${views.input('Your mobile number or email', 'login', req.body)}`);
  app.get('/setup', async (req, res, next) => await noAdmin() ? res.send(setupView(req)) : next());
  app.post('/setup', async (req, res, next) => await noAdmin() ? next() : res.status(404).end(), form(async (req, res) => {
    signIn.check('setup'); signIn.add('setup');
    if (A.sha(text(req.body.key)) !== A.sha(setupKey)) throw new UserError('That setup key is not right.');
    const name = need(req.body.name, 'Your name', 100), id = await newLoginId(req.body.login, mailCheck), hash = await A.hashPassword(newPassword(req.body, id, name));
    const uid = await db.tx(async (t) => {
      await t.run('LOCK TABLE users IN EXCLUSIVE MODE'); // two setups at once cannot both win
      if (await t.get("SELECT 1 FROM users WHERE role='admin'")) throw new UserError('An admin login already exists.');
      return t.insert("INSERT INTO users(role,name,login,password) VALUES('admin',?,?,?)", name, id, hash);
    });
    await startSession(res, uid);
    res.redirect(303, '/admin');
  }, setupView));

  /* ---------- signed in ---------- */
  const signedIn = async (req, res, next) => req.c.user ? next() : req.method === 'GET' ? res.redirect('/login') : res.status(401).send(V.message(req.c, 'Please sign in again', 'You were signed out, so this was not saved.', '/login'));
  const accountView = (req, e) => V.setPassword(req.c, 'Change your password', tr`Signed in as ${req.c.user.login}. Changing it signs you out everywhere else.`, e,
    () => views.input('Current password', 'current', '', { type: 'password', attr: 'autocomplete="current-password"' }));
  app.get('/account', signedIn, async (req, res) => res.send(accountView(req)));
  app.post('/account', signedIn, form(async (req, res) => {
    const u = req.c.user, k = `pw|${u.id}`;
    signIn.check(k); signIn.add(k);
    if (!await A.checkPassword(req.body.current, (await db.get('SELECT password FROM users WHERE id=?', u.id)).password)) throw new UserError('The current password is not right.');
    if (req.body.password === req.body.current) throw new UserError('Choose a password you are not using now.');
    await A.setPassword(db, u.id, await A.hashPassword(newPassword(req.body, u.login, u.name, await storeName(u))));
    signIn.clear(k); await startSession(res, u.id);
    res.redirect(303, homeOf(u) + '?ok=password');
  }, accountView));

  const load = (fn) => (req, res, next, id) => fn(req, res, next, id).catch(next);

  /* ---------- your side ---------- */
  const adm = express.Router();
  app.use('/admin', signedIn, async (req, res, next) => req.c.user.role === 'admin' ? next() : res.status(404).send(V.message(req.c, 'Page not found', 'There is nothing here.')), adm);
  adm.get('/', async (req, res) => {
    const m = today().slice(0, 7);
    res.send(V.admin(req.c, await db.all(`SELECT s.*, COUNT(x.id) meds, COUNT(*) FILTER (WHERE x.good<=x.min_qty AND x.min_qty>0) low, COUNT(*) FILTER (WHERE x.bad>0) expired FROM stores s
      LEFT JOIN (SELECT m.id, m.store_id, m.min_qty, COALESCE(SUM(CASE WHEN b.expiry IS NULL OR b.expiry>=?1 THEN b.qty END),0) good, COALESCE(SUM(CASE WHEN b.expiry<?1 THEN b.qty END),0) bad
        FROM medicines m LEFT JOIN batches b ON b.medicine_id=m.id GROUP BY m.id) x ON x.store_id=s.id GROUP BY s.id ORDER BY lower(s.name)`, m),
    await db.all('SELECT a.*, u.name by_name, s.name store FROM audit a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN stores s ON s.id=a.store_id ORDER BY a.id DESC LIMIT 15')));
  });
  const showInvite = async (req, res, storeId, userId) => res.set('Cache-Control', 'no-store').send(V.invite(req.c, await db.get('SELECT * FROM stores WHERE id=?', storeId), await db.get('SELECT * FROM users WHERE id=?', userId), `${base}/invite/${await A.makeInvite(db, userId)}`));
  adm.get('/new', async (req, res) => res.send(V.newStore(req.c, {})));
  adm.post('/new', form(async (req, res) => {
    const b = req.body, name = need(b.name, 'Store name', 100), owner = need(b.owner, 'Shopkeeper’s name', 100), login = await newLoginId(b.login, mailCheck);
    const [sid, uid] = await db.tx(async (t) => {
      const id = await t.insert('INSERT INTO stores(slug,name,owner,district,address,licence_no) VALUES(?,?,?,?,?,?)', await freeSlug(t, name, text(b.slug)), name, owner, pickDistrict(b.district), text(b.address, 300), text(b.licence_no, 100));
      await t.audit(req.c.user, id, 'Registered the store');
      return [id, await newLogin(t, id, owner, login)];
    });
    await showInvite(req, res, sid, uid);
  }, (req, e) => V.newStore(req.c, req.body, e)));
  adm.param('id', load(async (req, res, next, id) => (req.store = await db.get('SELECT * FROM stores WHERE id=?', recordId(id))) ? next() : res.status(404).send(V.message(req.c, 'Store not found', 'There is no such store.', '/admin'))));
  adm.post('/:id/status', async (req, res) => {
    const st = req.body.status;
    if (!['active', 'suspended'].includes(st)) throw new UserError('Unknown status.');
    await db.run('UPDATE stores SET status=? WHERE id=?', st, req.store.id);
    await db.audit(req.c.user, req.store.id, st === 'active' ? 'Made the store active' : 'Suspended the store');
    res.redirect(303, '/admin?ok=status');
  });
  adm.post('/:id/logins', async (req, res) => {
    const id = await newLogin(db, req.store.id, need(req.body.name, 'Name', 100), await newLoginId(req.body.login, mailCheck));
    await db.audit(req.c.user, req.store.id, 'Added a login');
    await showInvite(req, res, req.store.id, id);
  });
  adm.post('/:id/logins/:uid', async (req, res) => {
    const u = await db.get('SELECT * FROM users WHERE id=? AND store_id=?', recordId(req.params.uid), req.store.id);
    if (!u) throw new UserError('That login does not belong to this store.');
    if (req.body.do === 'link') { await db.audit(req.c.user, req.store.id, `Made a new password link for ${u.name}`); return showInvite(req, res, req.store.id, u.id); }
    const on = req.body.do === 'on' ? 1 : 0;
    await db.run('UPDATE users SET active=? WHERE id=?', on, u.id);
    if (!on) await db.run('DELETE FROM sessions WHERE user_id=?', u.id);
    await db.audit(req.c.user, req.store.id, `Turned ${on ? 'on' : 'off'} ${u.name}’s login`);
    res.redirect(303, `/manage/${req.store.id}/details?ok=login`);
  });

  /* ---------- the store side: its shopkeeper, or you ---------- */
  const m = express.Router({ mergeParams: true });
  app.use('/manage/:id', signedIn, async (req, res, next) => {
    const u = req.c.user, id = recordId(req.params.id), mine = u.role === 'admin' || u.store_id === id;
    const store = mine && await db.get('SELECT * FROM stores WHERE id=?', id);
    if (!store || (u.role !== 'admin' && store.status !== 'active')) return res.status(404).send(V.message(req.c, 'Store not found', 'You don’t have a store at this address.'));
    req.c.store = store;
    req.c.canEdit = u.role === 'admin' || !!store.shop_can_edit;
    if (req.method !== 'GET' && !req.c.canEdit) return res.status(403).send(V.message(req.c, 'View only', 'Your login can view this store but not change it. Ask the site admin for access.', `/manage/${id}`));
    next();
  }, m);
  const editOnly = async (req, res, next) => req.c.canEdit ? next() : res.redirect(`/manage/${req.c.store.id}`);
  const done = (req, res, p, ok) => res.redirect(303, `/manage/${req.c.store.id}${p}?ok=${ok}`);

  /** How many medicines need each kind of attention. The names match the filters on the medicines page. */
  const tally = (all) => {
    const n = (f) => all.filter(f).length;
    return { total: all.length, low: n((x) => x.min_qty && x.good <= x.min_qty), out: n((x) => !x.good), soon: n((x) => x.soon), expired: n((x) => x.bad), rx: n((x) => ['H1', 'X'].includes(x.schedule)), unset: n((x) => !x.schedule) };
  };
  m.get('/', async (req, res) => {
    const [all, recent] = await Promise.all([S.medicines(db, req.c.store), S.register(db, req.c.store, { from: addDays(today(), -30), limit: 10 })]);
    res.send(V.overview(req.c, tally(all), recent));
  });
  m.post('/confirm', async (req, res) => {
    await db.run('UPDATE stores SET stock_updated_on=? WHERE id=?', today(), req.c.store.id);
    await db.audit(req.c.user, req.c.store.id, 'Confirmed the stock is correct');
    done(req, res, '', 'confirmed');
  });
  m.get('/medicines', async (req, res) => {
    const q = text(req.query.q).slice(0, 80), f = text(req.query.filter, 20);
    const all = await S.medicines(db, req.c.store), shown = q || f ? await S.medicines(db, req.c.store, { q, filter: f }) : all;
    res.send(V.medicinesPage(req.c, shown, tally(all), q, f));
  });

  const sendCsv = (res, name, rows) => res.type('text/csv').attachment(`${name}-${today()}.csv`).send(csv(rows));
  m.get('/stock.csv', async (req, res) => sendCsv(res, `${req.c.store.slug}-stock`, [['Medicine', 'Generic', 'Manufacturer', 'Pack', 'Unit', 'Schedule', 'Batch', 'Expiry', 'MRP', 'Quantity'],
    ...(await db.all('SELECT m.*, b.batch_no, b.expiry, b.mrp, b.qty FROM medicines m JOIN batches b ON b.medicine_id=m.id WHERE m.store_id=? ORDER BY lower(m.name),b.expiry', req.c.store.id))
      .map((r) => [r.name, r.generic, r.maker, r.pack, r.unit, r.schedule, r.batch_no, r.expiry ?? '', r.mrp == null ? '' : r.mrp / 100, r.qty])]));

  m.param('med', load(async (req, res, next, id) => (req.med = await db.get('SELECT * FROM medicines WHERE id=? AND store_id=?', recordId(id), req.c.store.id)) ? next() : res.status(404).send(V.message(req.c, 'Medicine not found', 'It is not in this store.', `/manage/${req.c.store.id}/medicines`))));
  const medView = async (req, e) => V.medicinePage(req.c, req.med, await db.all('SELECT * FROM batches WHERE medicine_id=? ORDER BY qty=0, expiry', req.med.id), await S.register(db, req.c.store, { medicine: req.med.id, limit: 200 }), e ? req.body : {}, e);
  m.get('/medicines/:med', async (req, res) => res.send(await medView(req)));
  m.post('/medicines/:med', form(async (req, res) => { await S.updateMedicine(db, req.c.store, req.med, req.body); await db.audit(req.c.user, req.c.store.id, `Edited ${req.med.name}`); done(req, res, `/medicines/${req.med.id}`, 'saved'); }, medView));
  m.post('/medicines/:med/adjust', form(async (req, res) => { await S.adjust(db, req.c.store, req.c.user, req.med, req.body); done(req, res, `/medicines/${req.med.id}`, 'adjust'); }, medView));

  const buyView = async (req, e) => V.purchasePage(req.c, await db.all('SELECT name FROM medicines WHERE store_id=? ORDER BY lower(name)', req.c.store.id), req.body, e);
  m.get('/purchase', editOnly, async (req, res) => res.send(await buyView(req)));
  m.post('/purchase', form(async (req, res) => { await S.purchase(db, req.c.store, req.c.user, req.body); done(req, res, '/purchase', 'purchase'); }, buyView));
  const sellView = async (req, e) => V.salePage(req.c, await S.saleable(db, req.c.store), req.body, e);
  m.get('/sale', editOnly, async (req, res) => res.send(await sellView(req)));
  m.post('/sale', form(async (req, res) => { await S.sale(db, req.c.store, req.c.user, req.body); done(req, res, '/sale', 'sale'); }, sellView));

  const upView = (req, e) => V.uploadPage(req.c, req.body, e);
  m.get('/upload', editOnly, async (req, res) => res.send(upView(req)));
  m.post('/upload', upload('file', 5), form(async (req, res) => {
    const b = req.body, mode = b.mode === 'purchase' ? 'purchase' : 'count', opt = { mode, date: pastDate(b.date), filename: text(req.file?.originalname).slice(0, 120) };
    if (mode === 'purchase') Object.assign(opt, { supplier: need(b.supplier, 'Supplier'), bill: need(b.bill, 'Bill number', 60), supplierLicence: text(b.supplier_licence, 80) });
    const r = await readFile(req.file);
    await db.run("DELETE FROM imports WHERE store_id=? AND done=0", req.c.store.id);
    const id = await db.insert('INSERT INTO imports(store_id,user_id,filename,options,rows) VALUES(?,?,?,?,?)', req.c.store.id, req.c.user.id, opt.filename, JSON.stringify(opt), JSON.stringify(r));
    res.redirect(303, `/manage/${req.c.store.id}/upload/${id}`);
  }, upView));
  const gone = (req) => V.message(req.c, 'This upload is finished', 'It was already applied, or a newer file replaced it.', `/manage/${req.c.store.id}/upload`);
  const preview = async (req, e) => {
    const i = await db.get('SELECT * FROM imports WHERE id=? AND store_id=? AND done=0', recordId(req.params.imp), req.c.store.id);
    if (!i) return gone(req);
    const r = JSON.parse(i.rows), said = (x) => ({ ...x, text: Msg.from(x.text) }), { find } = await S.shelf(db, req.c.store);
    for (const x of r.rows.slice(0, 200)) { const { med, batch } = find(x); x.isNew = !med; x.known = med?.schedule; x.now = batch?.qty ?? 0; }
    return V.previewPage(req.c, i.id, JSON.parse(i.options), { ...r, problems: r.problems.map(said), warnings: r.warnings.map(said) }, e);
  };
  m.get('/upload/:imp', editOnly, async (req, res) => res.send(await preview(req)));
  m.post('/upload/:imp', form(async (req, res) => {
    const ok = await db.tx(async (t) => {
      const [mine] = await t.all('UPDATE imports SET done=1 WHERE id=? AND store_id=? AND done=0 RETURNING *', recordId(req.params.imp), req.c.store.id);
      if (!mine) return false;
      await S.applyRows(t, req.c.store, req.c.user, JSON.parse(mine.rows).rows, JSON.parse(mine.options));
      await t.run("UPDATE imports SET rows='' WHERE id=?", mine.id);
      await t.audit(req.c.user, req.c.store.id, `Uploaded ${mine.filename}`);
      return true;
    });
    if (!ok) return res.status(409).send(gone(req));
    done(req, res, '', 'imported');
  }, preview));

  const regFilter = (req) => { const k = text(req.query.kind, 20); return { kind: k in S.REGISTERS ? k : 'all', from: pastDate(req.query.from || addDays(today(), -30), 'From'), to: pastDate(req.query.to, 'To') }; };
  m.get('/registers', async (req, res) => { const f = regFilter(req); res.send(V.registersPage(req.c, f, await S.register(db, req.c.store, f))); });
  m.get('/registers.csv', async (req, res) => { const f = regFilter(req); sendCsv(res, `${req.c.store.slug}-${f.kind}`, [['Entry no.', 'Date', 'Entered at (UTC)', 'Entry', 'Medicine', 'Schedule', 'Manufacturer', 'Batch', 'Expiry', 'Change', 'Balance', 'Unit', 'Bill', 'Supplier', 'Supplier licence', 'Patient', 'Patient address', 'Doctor', 'Prescription no.', 'Note', 'By'],
    ...(await S.register(db, req.c.store, f)).map((r) => [r.id, r.on_date, r.created_at, S.TYPES[r.type], r.name, r.schedule, r.maker, r.batch_no, showExpiry(r.expiry), r.delta, r.balance, r.unit, r.bill_no, r.supplier, r.supplier_licence, r.patient, r.patient_address, r.prescriber, r.prescription_no, r.note, r.by_name])]); });

  const detView = async (req, e) => V.details(req.c, e ? { ...req.c.store, published: 0, show_quantity: 0, shop_can_edit: 0, ...req.body } : req.c.store, await db.all('SELECT id,name,login,active,password IS NOT NULL AS has FROM users WHERE store_id=? ORDER BY id', req.c.store.id), e);
  m.get('/details', async (req, res) => res.send(await detView(req)));
  m.post('/details', upload('photo', 2), form(async (req, res) => {
    const b = req.body, s = req.c.store, isAdmin = req.c.user.role === 'admin';
    const until = text(b.licence_until); if (until && !/^\d{4}-\d\d-\d\d$/.test(until)) throw new UserError('The licence date is not valid.');
    const v = [need(b.name, 'Store name', 100), text(b.phone, 30), text(b.address, 300), pickDistrict(b.district, s.district), text(b.licence_no, 100), text(b.licence_holder, 100), until, text(b.pharmacist, 100), text(b.pharmacist_reg, 60), ...(isAdmin ? [b.published ? 1 : 0, b.show_quantity ? 1 : 0] : [s.published, s.show_quantity])];
    const slug = isAdmin ? await freeSlug(db, s.name, need(b.slug, 'Page address'), s.id) : s.slug, edit = isAdmin ? (b.shop_can_edit ? 1 : 0) : s.shop_can_edit;
    let photo = s.pharmacist_photo, ext;
    if (req.file) {
      const h = req.file.buffer;
      ext = h.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpg' : h.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png' : h.subarray(0, 4).toString() === 'RIFF' && h.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
      if (!ext) throw new UserError('The photo must be a JPG, PNG or WebP picture.');
      photo = `${randomBytes(12).toString('hex')}.${ext}`;
    }
    await db.tx(async (t) => {
      if (req.file) {
        await t.run('INSERT INTO photos(name,store_id,mime,data) VALUES(?,?,?,?)', photo, s.id, `image/${ext === 'jpg' ? 'jpeg' : ext}`, req.file.buffer);
        await t.run('DELETE FROM photos WHERE store_id=? AND name<>?', s.id, photo);
      }
      await t.run('UPDATE stores SET name=?,phone=?,address=?,district=?,licence_no=?,licence_holder=?,licence_until=?,pharmacist=?,pharmacist_reg=?,published=?,show_quantity=?,slug=?,shop_can_edit=?,pharmacist_photo=? WHERE id=?', ...v, slug, edit, photo, s.id);
      await t.audit(req.c.user, s.id, 'Edited store details');
    });
    done(req, res, '/details', 'saved');
  }, detView));
  m.get('/poster', async (req, res) => res.send(V.poster(req.c, await QRCode.toString(`${base}/${req.c.store.slug}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }))));

  /* ---------- each store's own page: yourdomain/store-name ---------- */
  app.get('/:slug', async (req, res, next) => {
    const s = await db.get('SELECT * FROM stores WHERE slug=?', req.params.slug.toLowerCase());
    if (!s) return next();
    const u = req.c.user, own = u && (u.role === 'admin' || u.store_id === s.id), live = s.status === 'active' && s.published;
    if (!live && !own) return next();
    const q = text(req.query.q).slice(0, 80);
    res.send(V.storefront(req.c, s, await S.medicines(db, s, { q, publicOnly: true }), q, !live));
  });

  app.use(async (req, res) => res.status(404).send(V.message(req.c, 'Page not found', 'Check the address, or search for the store on the home page.')));
  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    const c = req.c ?? { site, base, contact };
    if (e instanceof UserError) return res.status(422).send(V.message(c, 'That didn’t work', e.msg, req.get('referer')?.startsWith(base) ? req.get('referer') : '/'));
    if (e.status >= 400 && e.status < 500) return res.status(e.status).send(V.message(c, 'That didn’t work', 'The request could not be read.'));
    console.error(e);
    res.status(500).send(V.message(c, 'Something went wrong', 'Nothing was saved. Try again.'));
  });
  return app;
}
