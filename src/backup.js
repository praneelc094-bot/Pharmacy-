// Encrypted copies of the whole database, and putting one back. Used by scripts/backup.js and scripts/restore.js.
import { randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

/** Parents come before the tables that point to them. Open sign-ins are left out on purpose. */
export const TABLES = ['stores', 'users', 'medicines', 'batches', 'movements', 'imports', 'photos', 'audit'];
const NOT_COPIED = ['sessions'], MAGIC = Buffer.from('PHARMLOG1\n');
const KEY = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const keyFrom = (secret, salt) => {
  if (typeof secret !== 'string' || secret.trim().length < 20) throw new Error('BACKUP_KEY must be at least 20 characters. Let your password manager make one, and keep it there.');
  return scryptSync(secret.trim(), salt, 32, KEY);
};
export function seal(data, secret) {
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', keyFrom(secret, salt), iv);
  const body = Buffer.concat([c.update(gzipSync(Buffer.from(JSON.stringify(data)))), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}
export function open(file, secret) {
  let at = MAGIC.length;
  if (!file.subarray(0, at).equals(MAGIC)) throw new Error('This is not a Pharmacy Log backup.');
  const take = (n) => file.subarray(at, at += n), salt = take(16), iv = take(12), mark = take(16);
  const d = createDecipheriv('aes-256-gcm', keyFrom(secret, salt), iv).setAuthTag(mark);
  try { return JSON.parse(gunzipSync(Buffer.concat([d.update(file.subarray(at)), d.final()])).toString()); }
  catch { throw new Error('The backup could not be opened: BACKUP_KEY is wrong, or the file is damaged.'); }
}

const columns = (q, t) => q.all("SELECT column_name n, is_identity FROM information_schema.columns WHERE table_schema='pharmacy' AND table_name=? ORDER BY ordinal_position", t);

/** Reads every table at one single moment, so stock and entries always agree. */
export const collect = (db) => db.tx(async (q) => {
  await q.run('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
  const found = (await q.all("SELECT table_name n FROM information_schema.tables WHERE table_schema='pharmacy' AND table_type='BASE TABLE'")).map((r) => r.n);
  const strange = found.filter((n) => !TABLES.includes(n) && !NOT_COPIED.includes(n));
  if (strange.length) throw new Error(`New tables are missing from src/backup.js: ${strange.join(', ')}`);
  const tables = {};
  for (const t of TABLES) {
    const names = (await columns(q, t)).map((c) => c.n);
    // Postgres writes each row as JSON itself, which keeps exact times and photo bytes.
    tables[t] = (await q.all(`SELECT to_jsonb(x) j FROM ${t} x ORDER BY ${names.includes('id') ? 'id' : 'name'}`)).map((r) => typeof r.j === 'string' ? JSON.parse(r.j) : r.j);
  }
  return { made: new Date().toISOString(), tables };
});
export const counts = (data) => TABLES.map((t) => `${data.tables[t].length} ${t}`).join(', ');

/** Fills an empty database. It refuses if there is anything in it, so it can never overwrite live records. */
export const putBack = (db, data) => db.tx(async (q) => {
  for (const t of TABLES) if (await q.get(`SELECT 1 FROM ${t} LIMIT 1`)) throw new Error(`The database is not empty (${t} has records). Restore only into a new, empty project.`);
  for (const t of TABLES) {
    const cols = await columns(q, t), names = cols.map((c) => `"${c.n}"`).join(','), own = cols.some((c) => c.is_identity === 'YES');
    const extra = Object.keys(data.tables[t][0] ?? {}).filter((k) => !cols.some((c) => c.n === k));
    if (extra.length) throw new Error(`The backup has columns this database lacks: ${t}.${extra.join(', ')}`);
    for (let i = 0; i < data.tables[t].length; i += 200) {
      await q.run(`INSERT INTO ${t}(${names}) ${own ? 'OVERRIDING SYSTEM VALUE' : ''} SELECT ${names} FROM jsonb_populate_recordset(NULL::${t}, ?::jsonb)`, JSON.stringify(data.tables[t].slice(i, i + 200)));
    }
    if (own) await q.run(`SELECT setval(pg_get_serial_sequence('pharmacy.${t}', 'id'), GREATEST((SELECT MAX(id) FROM ${t}), 1), EXISTS(SELECT 1 FROM ${t}))`);
  }
});
