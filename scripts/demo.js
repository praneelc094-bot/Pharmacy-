// Starts the site with made-up data so you can click around. It runs in memory: nothing is saved, and Supabase is never touched.
// Demo logins (they exist only in this demo):
//   Your side        admin@demo.test    demo-admin-1
//   Shopkeeper       9000000001         demo-shop-1
//   View-only shop   9000000002         demo-shop-2
import { tempDb } from './temp-db.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { purchase, sale, applyRows } from '../src/stock.js';
import { today, addDays } from '../src/util.js';

const db = await tempDb(), port = +process.env.PORT || 4100;
const user = async (store, role, name, login, pw) => ({ id: await db.insert('INSERT INTO users(store_id,role,name,login,password) VALUES(?,?,?,?,?)', store, role, name, login, await hashPassword(pw)) });
const admin = await user(null, 'admin', 'Site admin', 'admin@demo.test', 'demo-admin-1');
const store = async (slug, name, o = {}) => { const s = { status: 'active', published: 1, shop_can_edit: 1, district: 'Lucknow', address: '12 Sample Market, Hazratganj, 226001', owner: 'Demo owner', ...o };
  const k = Object.keys(s); const id = await db.insert(`INSERT INTO stores(slug,name,${k}) VALUES(?,?,${k.map(() => '?')})`, slug, name, ...Object.values(s)); return db.get('SELECT * FROM stores WHERE id=?', id); };
const a = await store('sample-medical-store', 'Sample Medical Store', { phone: '555-0101', licence_no: 'DEMO-20-0001, DEMO-21-0001', licence_holder: 'Demo owner', pharmacist: 'Demo pharmacist', pharmacist_reg: 'DEMO-1234' });
const b = await store('gomti-demo-pharmacy', 'Gomti Demo Pharmacy', { shop_can_edit: 0, district: 'Gorakhpur', address: '4 Example Road, Golghar, 273001' });
const keeper = await user(a.id, 'shop', 'Demo shopkeeper', '9000000001', 'demo-shop-1');
await user(b.id, 'shop', 'Second shopkeeper', '9000000002', 'demo-shop-2');

const y = +today().slice(0, 4), soon = addDays(today(), 50).slice(0, 7), T = today();
const buy = (s, name, generic, schedule, unit, pack, batch, expiry, mrp, qty, min_qty) => purchase(db, s, admin, { supplier: 'Demo Distributors', supplier_licence: 'DEMO-20B-77', bill: 'D-1041', date: addDays(T, -12), name, generic, schedule, unit, pack, maker: 'Example Pharma', batch, expiry, mrp, qty, min_qty });
await buy(a, 'Paracetamol 500', 'Paracetamol', 'OTC', 'strip', '10 tablets', 'PC2201', `${y + 2}-03`, 20, 120, 30);
await buy(a, 'Azithromycin 500', 'Azithromycin', 'H', 'strip', '3 tablets', 'AZ118', soon, 119.5, 24, 10);
await buy(a, 'Cefixime 200', 'Cefixime', 'H1', 'strip', '10 tablets', 'CF907', `${y + 1}-11`, 108, 40, 15);
await buy(a, 'Metformin 500', 'Metformin', 'H', 'strip', '15 tablets', 'MF330', `${y + 2}-01`, 32, 18, 25);
await buy(a, 'ORS sachet', 'Oral rehydration salts', 'OTC', 'packet', '21 g', 'OR55', `${y + 1}-08`, 22, 60, 20);
await buy(b, 'Paracetamol 650', 'Paracetamol', 'OTC', 'strip', '15 tablets', 'PX41', `${y + 2}-05`, 33, 50, 20);
await applyRows(db, a, admin, [{ line: 2, name: 'Cough syrup 100 ml', generic: 'Dextromethorphan', unit: 'bottle', schedule: '', batch: 'CS09', expiry: `${y - 1}-06`, mrp: 9500, qty: 4 }], { mode: 'count', date: T, filename: 'opening-stock.csv' });
const line = async (n) => { const r = await db.get('SELECT b.id FROM batches b JOIN medicines m ON m.id=b.medicine_id WHERE m.store_id=? AND m.name=?', a.id, n); return `#${r.id}`; };
await sale(db, a, keeper, { bill: 'S-201', date: addDays(T, -1), item: [await line('Paracetamol 500'), await line('ORS sachet')], qty: ['3', '2'] });
await sale(db, a, keeper, { bill: 'S-202', date: T, item: await line('Cefixime 200'), qty: '1', patient: 'Sample Patient', prescriber: 'Dr Example, 9 Clinic Lane', prescription_no: 'RX-88' });
await db.run('UPDATE stores SET stock_updated_on=? WHERE id=?', addDays(T, -12), b.id);

createApp({ db, base: `http://localhost:${port}`, site: 'Pharmacy Log', contact: { phone: '9876500000', email: 'owner@demo.test' } }).listen(port, '127.0.0.1', () => console.log(`Demo running at http://localhost:${port}\nDemo logins are listed at the top of scripts/demo.js`));
