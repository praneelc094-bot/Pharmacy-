// All records live in Supabase Postgres, in the private "pharmacy" schema. Nothing is written to this computer.
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { UserError } from './util.js';

/** Dates with time come back as UTC text; counts come back as ordinary numbers. */
export const PARSERS = { 20: Number, 1184: (s) => s };
const cache = new Map();
/** Lets queries be written with ? (or ?1, ?2 to reuse a value). */
const numbered = (q) => {
  if (!cache.has(q)) { let n = 0; cache.set(q, q.replace(/\?(\d+)?/g, (_, d) => '$' + (d ?? ++n))); }
  return cache.get(q);
};

/** query(sql, values) runs one statement; begin(fn) runs fn with a query that belongs to one transaction. */
export function makeDb(query, begin, close) {
  const all = async (q, ...a) => {
    try { return (await query(numbered(q), a)).rows; }
    catch (e) { if (e.code === '23505') throw new UserError('That already exists. Check and try again.'); throw e; }
  };
  const db = {
    all, run: all,
    get: async (q, ...a) => (await all(q, ...a))[0],
    insert: async (q, ...a) => (await all(q + ' RETURNING id', ...a))[0].id,
    audit: (user, storeId, action) => all('INSERT INTO audit(store_id,user_id,action) VALUES(?,?,?)', storeId ?? null, user?.id ?? null, action),
    /** Everything done with the given db succeeds together or is undone together. */
    tx: (fn) => begin ? begin((q) => fn(makeDb(q))) : fn(db),
    close,
  };
  return db;
}

export function connect(connectionString) {
  let url;
  try { url = new URL(connectionString); } catch { throw new Error('DATABASE_URL is not a valid address. If the password has symbols, use one with only letters and numbers.'); }
  url.searchParams.delete('sslmode'); // the certificate below is always checked
  const pool = new pg.Pool({
    connectionString: url.href, max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000,
    onConnect: (c) => c.query("SET search_path TO pharmacy; SET TIME ZONE 'UTC'"),
    ssl: { ca: readFileSync(new URL('./supabase-ca.crt', import.meta.url), 'utf8') },
    types: { getTypeParser: (oid, format) => PARSERS[oid] ?? pg.types.getTypeParser(oid, format) },
  });
  pool.on('error', (e) => console.error('Database connection dropped:', e.message));
  return makeDb((q, a) => pool.query(q, a), async (fn) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn((q, a) => c.query(q, a));
      await c.query('COMMIT');
      c.release();
      return r;
    } catch (e) {
      try { await c.query('ROLLBACK'); c.release(); } catch { c.release(true); }
      throw e;
    }
  }, () => pool.end());
}
