// The stock rules. Every change of quantity goes through move(), so count = sum of the log.
import { UserError, text, need, whole, money, pastDate, expiry, today, thisMonth, addDays, list, showExpiry, recordId } from './util.js';
import { t as say, tr } from './lang.js';

const named = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, say(v)]));

export const SCHEDULES = named({ '': 'Not set', OTC: 'No prescription (OTC)', G: 'Schedule G', H: 'Schedule H', H1: 'Schedule H1', X: 'Schedule X' });
export const TYPES = named({ purchase: 'Purchase', sale: 'Sale', return_in: 'Customer return', return_out: 'Return to supplier', writeoff: 'Expired / damaged', count: 'Count correction' });
export const UNITS = ['strip', 'tablet', 'bottle', 'tube', 'vial', 'ampoule', 'packet', 'piece'];
const strict = (s) => s === 'H1' || s === 'X';

export function parseSchedule(v) {
  const s = text(v, 60).toUpperCase().replace(/^SCH(EDULE)?[.\s-]*/, '').replace(/[\s-]/g, '');
  if (['', 'NOTSET', 'NA', 'N/A'].includes(s)) return '';
  if (['OTC', 'NONE', 'GENERAL', 'NO', 'NOPRESCRIPTION(OTC)'].includes(s)) return 'OTC';
  if (['G', 'H', 'H1', 'X'].includes(s)) return s;
  throw new UserError(tr`Schedule "${text(v, 60)}" is not one of OTC, G, H, H1 or X.`);
}

/** Takes the store's lock, so two people changing the same stock wait for each other. */
const lock = (db, store) => db.get('SELECT id FROM stores WHERE id=? FOR UPDATE', store.id);

async function move(db, store, user, batch, type, delta, d) {
  if (!delta && type !== 'count') throw new UserError('Quantity cannot be zero.');
  const row = await db.get('SELECT b.*, m.name, m.unit FROM batches b JOIN medicines m ON m.id=b.medicine_id WHERE b.id=? AND m.store_id=?', batch, store.id);
  if (!row) throw new UserError('That batch does not belong to this store.');
  if (row.qty + delta < 0) throw new UserError(tr`Only ${row.qty} left of ${row.name}, batch ${row.batch_no || say('(blank)')}.`);
  await db.run('UPDATE batches SET qty=qty+? WHERE id=?', delta, batch);
  await db.run(`INSERT INTO movements(store_id,batch_id,type,delta,on_date,bill_no,supplier,supplier_licence,patient,patient_address,prescriber,prescription_no,note,user_id)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, store.id, batch, type, delta, d.date, d.bill ?? '', d.supplier ?? '', d.supplierLicence ?? '',
    d.patient ?? '', d.patientAddress ?? '', d.prescriber ?? '', d.prescriptionNo ?? '', d.note ?? '', user.id);
  await db.run('UPDATE stores SET stock_updated_on=? WHERE id=?', today(), store.id);
}

const findMedicine = (db, store, name) => db.get('SELECT * FROM medicines WHERE store_id=? AND lower(name)=lower(?)', store.id, name);
const medicineFields = (b) => ({
  generic: text(b.generic), maker: text(b.maker), pack: text(b.pack, 60), unit: text(b.unit, 20).toLowerCase() || 'strip',
  schedule: parseSchedule(b.schedule), min_qty: b.min_qty ? whole(b.min_qty, 'Low-stock level') : 0,
});
const wrongExpiry = (name, batch, exp) => new UserError(tr`${name} batch ${batch || say('(blank)')} is already recorded with expiry ${showExpiry(exp)}. Check the pack.`);

export async function updateMedicine(db, store, med, b) {
  const name = need(b.name, 'Medicine name', 120), f = medicineFields(b), other = await findMedicine(db, store, name);
  if (other && other.id !== med.id) throw new UserError(tr`${name} already exists in this store.`);
  await db.run('UPDATE medicines SET name=?,generic=?,maker=?,pack=?,unit=?,schedule=?,min_qty=?,hidden=? WHERE id=?', name, f.generic, f.maker, f.pack, f.unit, f.schedule, f.min_qty, b.hidden ? 1 : 0, med.id);
}

export async function purchase(db, store, user, b) {
  const d = { date: pastDate(b.date, 'Purchase date'), bill: need(b.bill, 'Bill number', 60), supplier: need(b.supplier, 'Supplier'), supplierLicence: text(b.supplier_licence, 80) };
  const name = need(b.name, 'Medicine name', 120), batchNo = need(b.batch, 'Batch number', 40), qty = whole(b.qty, 'Quantity', 1), mrp = money(b.mrp), exp = expiry(need(b.expiry, 'Expiry'));
  if (exp < thisMonth()) throw new UserError(tr`This batch expired in ${showExpiry(exp)}. Do not add it to stock.`);
  return db.tx(async (t) => {
    await lock(t, store);
    let med = await findMedicine(t, store, name);
    if (!med) {
      if (!text(b.schedule)) throw new UserError(tr`${name} is new to this store. Choose its schedule (printed on the pack).`);
      const f = medicineFields(b);
      med = { ...f, name, id: await t.insert('INSERT INTO medicines(store_id,name,generic,maker,pack,unit,schedule,min_qty) VALUES(?,?,?,?,?,?,?,?)', store.id, name, f.generic, f.maker, f.pack, f.unit, f.schedule, f.min_qty) };
    } else if (!med.schedule && parseSchedule(b.schedule)) {
      med.schedule = parseSchedule(b.schedule);
      await t.run('UPDATE medicines SET schedule=? WHERE id=?', med.schedule, med.id);
    }
    if (med.schedule === 'X' && !d.supplierLicence) throw new UserError('Schedule X purchases need the supplier’s licence number.');
    const found = await t.get('SELECT * FROM batches WHERE medicine_id=? AND lower(batch_no)=lower(?)', med.id, batchNo);
    if (found?.expiry && found.expiry !== exp) throw wrongExpiry(med.name, batchNo, found.expiry);
    if (found) await t.run('UPDATE batches SET expiry=?, mrp=COALESCE(?,mrp) WHERE id=?', exp, mrp, found.id);
    const id = found?.id ?? await t.insert('INSERT INTO batches(medicine_id,batch_no,expiry,mrp) VALUES(?,?,?,?)', med.id, batchNo, exp, mrp);
    await move(t, store, user, id, 'purchase', qty, d);
    return med;
  });
}

/** One bill, one or more medicines. Batches arrive as "Name · batch · … #id". */
export async function sale(db, store, user, b) {
  const d = {
    date: pastDate(b.date, 'Sale date'), bill: need(b.bill, 'Bill number', 60), patient: text(b.patient), patientAddress: text(b.patient_address, 300),
    prescriber: text(b.prescriber, 300), prescriptionNo: text(b.prescription_no, 60),
  };
  const items = list(b.item), qtys = list(b.qty);
  return db.tx(async (t) => {
    await lock(t, store);
    let n = 0;
    for (const [i, it] of items.entries()) {
      if (!text(it) && !text(qtys[i])) continue;
      const id = recordId(String(it).match(/#(\d+)\s*$/)?.[1]);
      const bt = await t.get('SELECT b.*, m.name, m.schedule FROM batches b JOIN medicines m ON m.id=b.medicine_id WHERE b.id=? AND m.store_id=?', id, store.id);
      if (!bt) throw new UserError(tr`Line ${i + 1}: pick the medicine and batch from the list.`);
      if (bt.expiry && bt.expiry < d.date.slice(0, 7)) throw new UserError(tr`${bt.name} batch ${bt.batch_no} expired in ${showExpiry(bt.expiry)} and cannot be sold.`);
      if (strict(bt.schedule)) {
        if (!d.patient || !d.prescriber) throw new UserError(tr`${bt.name} is Schedule ${bt.schedule}. Enter the patient’s name and the doctor’s name and address.`);
        if (bt.schedule === 'X' && (!d.patientAddress || !d.prescriptionNo)) throw new UserError(tr`${bt.name} is Schedule X. Enter the patient’s address and the prescription number too.`);
      }
      await move(t, store, user, id, 'sale', -whole(qtys[i], tr`Line ${i + 1} quantity`, 1), d);
      n++;
    }
    if (!n) throw new UserError('Add at least one medicine to the bill.');
    return n;
  });
}

export async function adjust(db, store, user, med, b) {
  const type = text(b.type), d = { date: pastDate(b.date), note: text(b.note, 300) }, qty = whole(b.qty, 'Quantity', type === 'count' ? 0 : 1);
  if (!d.note) throw new UserError('Write a short reason. It stays in the log.');
  const sign = { return_in: 1, return_out: -1, writeoff: -1 }[type];
  if (!sign && type !== 'count') throw new UserError('Choose what happened.');
  await db.tx(async (t) => {
    await lock(t, store);
    const bt = await t.get('SELECT * FROM batches WHERE id=? AND medicine_id=?', recordId(b.batch), med.id);
    if (!bt) throw new UserError('Choose a batch.');
    if (type === 'count' && qty === bt.qty) throw new UserError(tr`The log already says ${qty}. Nothing to correct.`);
    await move(t, store, user, bt.id, type, type === 'count' ? qty - bt.qty : sign * qty, d);
  });
}

const low = (s) => s.toLowerCase();
/** The store's medicines and batches, ready to look up by name and batch number. */
export async function shelf(db, store) {
  const meds = await db.all('SELECT id,name,schedule FROM medicines WHERE store_id=?', store.id);
  const batches = await db.all('SELECT b.* FROM batches b JOIN medicines m ON m.id=b.medicine_id WHERE m.store_id=?', store.id);
  const byName = new Map(meds.map((m) => [low(m.name), { ...m, batches: new Map() }])), byId = new Map([...byName.values()].map((m) => [m.id, m]));
  for (const b of batches) byId.get(b.medicine_id).batches.set(low(b.batch_no), b);
  return { byName, find: (r) => { const med = byName.get(low(r.name)); return { med, batch: med?.batches.get(low(r.batch)) }; } };
}

/** Applies checked file rows. mode 'count' sets the count; 'purchase' adds to it. Sent in a few large steps, so big files stay quick. */
export function applyRows(db, store, user, rows, opt) {
  return db.tx(async (t) => {
    await lock(t, store);
    const { byName } = await shelf(t, store), buying = opt.mode === 'purchase';
    const newMeds = [], newBatches = [], changedMeds = new Map(), changedBatches = new Map(), log = [], seen = new Set();
    for (const r of rows) {
      const fail = (m) => { throw new UserError(tr`Row ${r.line}: ${say(m)}`); };
      let med = byName.get(low(r.name));
      if (!med) {
        med = { name: r.name, schedule: r.schedule, row: r, batches: new Map() };
        byName.set(low(r.name), med); newMeds.push(med);
      } else if (!med.schedule && r.schedule) {
        med.schedule = r.schedule;
        if (med.id) changedMeds.set(med.id, { id: med.id, schedule: r.schedule });
      }
      if (buying && r.expiry && r.expiry < thisMonth()) fail(tr`${med.name} expired in ${showExpiry(r.expiry)}. Remove it from the purchase file.`);
      if (buying && med.schedule === 'X' && !opt.supplierLicence) fail('Schedule X purchases need the supplier’s licence number.');
      let b = med.batches.get(low(r.batch));
      if (!b) {
        b = { med, batch_no: r.batch, expiry: r.expiry, mrp: r.mrp, qty: 0 };
        med.batches.set(low(r.batch), b); newBatches.push(b);
      } else {
        if (r.expiry && b.expiry && r.expiry !== b.expiry) throw new UserError(tr`Row ${r.line}: ${wrongExpiry(med.name, r.batch, b.expiry).msg}`);
        if (b.id && ((r.expiry && !b.expiry) || (r.mrp != null && r.mrp !== b.mrp))) changedBatches.set(b.id, b);
        b.expiry ??= r.expiry; b.mrp = r.mrp ?? b.mrp;
      }
      if (!buying && seen.has(b)) fail('The same medicine and batch appears twice in the file.');
      seen.add(b);
      const delta = buying ? r.qty : r.qty - b.qty;
      if (buying && !delta) fail('Quantity cannot be zero.');
      if (delta) { b.qty += delta; log.push({ b, delta }); if (b.id) changedBatches.set(b.id, b); }
    }
    if (changedMeds.size) await t.run('UPDATE medicines m SET schedule=x.schedule FROM jsonb_to_recordset(?::jsonb) x(id int, schedule text) WHERE m.id=x.id', JSON.stringify([...changedMeds.values()]));
    if (newMeds.length) {
      const got = await t.all(`INSERT INTO medicines(store_id,name,generic,maker,pack,unit,schedule)
        SELECT ?,x.name,x.generic,x.maker,x.pack,x.unit,x.schedule FROM jsonb_to_recordset(?::jsonb) x(name text,generic text,maker text,pack text,unit text,schedule text) RETURNING id,name`,
        store.id, JSON.stringify(newMeds.map((m) => ({ name: m.name, generic: m.row.generic ?? '', maker: m.row.maker ?? '', pack: m.row.pack ?? '', unit: low(m.row.unit ?? '') || 'strip', schedule: m.schedule ?? '' }))));
      for (const g of got) byName.get(low(g.name)).id = g.id;
    }
    if (changedBatches.size) await t.run('UPDATE batches b SET expiry=x.expiry, mrp=x.mrp, qty=x.qty FROM jsonb_to_recordset(?::jsonb) x(id int,expiry text,mrp int,qty int) WHERE b.id=x.id',
      JSON.stringify([...changedBatches.values()].map((b) => ({ id: b.id, expiry: b.expiry, mrp: b.mrp, qty: b.qty }))));
    if (newBatches.length) {
      const got = await t.all(`INSERT INTO batches(medicine_id,batch_no,expiry,mrp,qty)
        SELECT x.m,x.n,x.expiry,x.mrp,x.qty FROM jsonb_to_recordset(?::jsonb) x(m int,n text,expiry text,mrp int,qty int) RETURNING id,medicine_id,batch_no`,
        JSON.stringify(newBatches.map((b) => ({ m: b.med.id, n: b.batch_no, expiry: b.expiry, mrp: b.mrp, qty: b.qty }))));
      const ids = new Map(got.map((g) => [`${g.medicine_id}|${g.batch_no}`, g.id]));
      for (const b of newBatches) b.id = ids.get(`${b.med.id}|${b.batch_no}`);
    }
    if (log.length) await t.run(`INSERT INTO movements(store_id,user_id,batch_id,type,delta,on_date,bill_no,supplier,supplier_licence,note)
      SELECT ?,?,x.b,?,x.d,?,?,?,?,? FROM jsonb_to_recordset(?::jsonb) x(b int,d int,n int) ORDER BY x.n`,
      store.id, user.id, buying ? 'purchase' : 'count', opt.date, opt.bill ?? '', opt.supplier ?? '', opt.supplierLicence ?? '', buying ? '' : `Stock file: ${opt.filename}`,
      JSON.stringify(log.map((l, n) => ({ b: l.b.id, d: l.delta, n }))));
    await t.run('UPDATE stores SET stock_updated_on=? WHERE id=?', today(), store.id);
    return log.length;
  });
}

export function medicines(db, store, { q = '', filter = '', publicOnly = false } = {}) {
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const having = {
    low: 'AND good<=min_qty AND min_qty>0', out: 'AND good=0', expired: 'AND bad>0', soon: 'AND soon>0', unset: "AND schedule=''",
    rx: "AND schedule IN ('H1','X')",
  }[filter] ?? '';
  return db.all(`SELECT * FROM (SELECT m.*,
      COALESCE(SUM(CASE WHEN b.expiry IS NULL OR b.expiry>=?1 THEN b.qty END),0) good,
      COALESCE(SUM(CASE WHEN b.expiry<?1 THEN b.qty END),0) bad,
      COALESCE(SUM(CASE WHEN b.expiry>=?1 AND b.expiry<=?2 THEN b.qty END),0) soon,
      MIN(CASE WHEN b.qty>0 AND b.expiry>=?1 THEN b.expiry END) next_expiry
    FROM medicines m LEFT JOIN batches b ON b.medicine_id=m.id
    WHERE m.store_id=?3 AND (m.name ILIKE ?4 OR m.generic ILIKE ?4) ${publicOnly ? 'AND m.hidden=0' : ''}
    GROUP BY m.id) z WHERE TRUE ${having} ORDER BY lower(name)`, thisMonth(), addDays(today(), 90).slice(0, 7), store.id, like);
}

export const saleable = (db, store) => db.all(`SELECT b.id,b.batch_no,b.expiry,b.qty,m.name,m.unit,m.schedule FROM batches b JOIN medicines m ON m.id=b.medicine_id
  WHERE m.store_id=? AND b.qty>0 AND (b.expiry IS NULL OR b.expiry>=?) ORDER BY lower(m.name), b.expiry`, store.id, thisMonth());

export const REGISTERS = named({ all: 'All entries', purchase: 'Purchases', sale: 'Sales', H1: 'Schedule H1 register', X: 'Schedule X register' });
export function register(db, store, { kind = 'all', from, to, medicine, limit } = {}) {
  const where = { purchase: "type='purchase'", sale: "type='sale'", H1: "schedule='H1' AND type IN ('sale','return_in')", X: "schedule='X'" }[kind] ?? 'TRUE';
  return db.all(`SELECT * FROM (SELECT v.*, m.id medicine_id, m.name, m.unit, m.maker, m.schedule, b.batch_no, b.expiry, u.name by_name,
      SUM(v.delta) OVER (PARTITION BY m.id ORDER BY v.id) balance
    FROM movements v JOIN batches b ON b.id=v.batch_id JOIN medicines m ON m.id=b.medicine_id JOIN users u ON u.id=v.user_id
    WHERE v.store_id=?) z WHERE on_date BETWEEN ? AND ? AND ${where} ${medicine ? 'AND medicine_id=' + Number(medicine) : ''}
    ORDER BY ${kind === 'X' ? 'lower(name),id' : 'id DESC'} ${limit ? 'LIMIT ' + Number(limit) : ''}`, store.id, from ?? '0000', to ?? '9999');
}
