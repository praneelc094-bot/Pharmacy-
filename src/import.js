import { readSheet } from 'read-excel-file/node';
import { UserError, text, need, whole, money, expiry, thisMonth } from './util.js';
import { parseSchedule } from './stock.js';
import { tr } from './lang.js';

// Column headings shops and billing software commonly use.
const COLS = {
  name: ['medicine', 'medicinename', 'name', 'item', 'itemname', 'product', 'productname', 'drug', 'drugname', 'brand', 'brandname', 'particulars', 'दवा', 'दवाकानाम'],
  generic: ['generic', 'genericname', 'salt', 'composition', 'content', 'जेनेरिक', 'साल्ट'],
  maker: ['manufacturer', 'maker', 'company', 'mfg', 'mfr', 'mfgby', 'companyname', 'निर्माता', 'कंपनी'],
  pack: ['pack', 'packing', 'packsize', 'packaging', 'पैक'],
  unit: ['unit', 'uom', 'इकाई'],
  schedule: ['schedule', 'sch', 'drugschedule', 'शेड्यूल'],
  batch: ['batch', 'batchno', 'batchnumber', 'bno', 'lot', 'lotno', 'बैच', 'बैचनंबर'],
  expiry: ['expiry', 'exp', 'expirydate', 'expdate', 'expdt', 'expirymonth', 'एक्सपायरी'],
  mrp: ['mrp', 'mrprs', 'mrp₹', 'price', 'एमआरपी'],
  qty: ['quantity', 'qty', 'stock', 'closingstock', 'currentstock', 'balance', 'count', 'closing', 'stockqty', 'मात्रा'],
};
const key = (h) => String(h ?? '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}₹]/gu, '');

export function parseCsv(s) {
  const rows = []; let row = [], cell = '', quoted = false;
  s = s.replace(/^\ufeff/, '');
  const head = s.slice(0, s.search(/[\r\n]|$/));
  const sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export async function readFile(file) {
  if (!file?.size) throw new UserError('Choose a file to upload.');
  let table;
  if (file.buffer.subarray(0, 2).toString() === 'PK') {
    try { table = await readSheet(file.buffer); } catch { throw new UserError('That Excel file could not be opened. Save it again as .xlsx or .csv.'); }
  } else if (/\.(csv|txt)$/i.test(file.originalname)) table = parseCsv(file.buffer.toString('utf8'));
  else throw new UserError('Upload an Excel .xlsx or a .csv file. For an old .xls file, open it and use Save As → .xlsx.');
  return checkTable(table);
}

export function checkTable(table) {
  let at = -1, map;
  for (let i = 0; i < Math.min(table.length, 15) && at < 0; i++) {
    map = {};
    table[i].forEach((h, c) => { for (const f in COLS) if (!(f in map) && COLS[f].includes(key(h))) { map[f] = c; break; } });
    if ('name' in map && 'qty' in map) at = i;
  }
  if (at < 0) throw new UserError('Could not find the headings. The file needs a row with at least "Medicine" and "Quantity".');
  if (table.length - at > 10001) throw new UserError('That file has more than 10,000 rows. Split it into smaller files.');
  const rows = [], problems = [], warnings = [];
  table.slice(at + 1).forEach((r, i) => {
    const line = at + 2 + i, v = (f) => f in map ? r[map[f]] : null;
    if (r.every((c) => c == null || String(c).trim() === '')) return;
    try {
      const x = { line, name: need(v('name'), 'Medicine name', 120), generic: text(v('generic')), maker: text(v('maker')), pack: text(v('pack'), 60),
        unit: text(v('unit'), 20), schedule: parseSchedule(v('schedule')), batch: text(v('batch'), 40), expiry: expiry(v('expiry')), mrp: money(v('mrp')), qty: whole(v('qty'), 'Quantity') };
      if (!x.batch && ['H', 'H1', 'X'].includes(x.schedule)) throw new UserError(tr`Schedule ${x.schedule} medicines need a batch number.`);
      if (!x.batch || !x.expiry) warnings.push({ line, text: x.batch ? tr`${x.name}: no expiry` : tr`${x.name}: no batch number` });
      else if (x.expiry < thisMonth()) warnings.push({ line, text: tr`${x.name}: batch ${x.batch} has expired. It will be counted as expired stock, not for sale` });
      rows.push(x);
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      problems.push({ line, text: e.msg });
    }
  });
  if (!rows.length && !problems.length) throw new UserError('The file has headings but no medicines.');
  return { rows, problems, warnings };
}
