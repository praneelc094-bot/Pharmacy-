// A throwaway Postgres held in memory, for the demo and the tests. It uses the same tables as Supabase.
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { makeDb, PARSERS } from '../src/db.js';

export async function tempDb() {
  const lite = new PGlite({ parsers: PARSERS }), dir = new URL('../supabase/migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) await lite.exec(readFileSync(new URL(f, dir), 'utf8'));
  await lite.exec("SET search_path TO pharmacy; SET TIME ZONE 'UTC'");
  return makeDb((q, a) => lite.query(q, a), (fn) => lite.transaction((t) => fn((q, a) => t.query(q, a))), () => lite.close());
}
