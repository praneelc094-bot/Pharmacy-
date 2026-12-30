// Makes one encrypted copy of everything in Supabase: npm run backup -- [folder]
// It needs DATABASE_URL and BACKUP_KEY. Without the same BACKUP_KEY the copy can never be opened.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { connect } from '../src/db.js';
import { collect, seal, open, counts } from '../src/backup.js';

const { DATABASE_URL, BACKUP_KEY } = process.env, folder = process.argv[2] ?? 'backups';
let db;
try {
  if (!DATABASE_URL) throw new Error('DATABASE_URL is missing.');
  db = connect(DATABASE_URL);
  const data = await collect(db), file = path.join(folder, `pharmacy-${data.made.slice(0, 16).replace(/:/g, '')}.backup`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, seal(data, BACKUP_KEY));
  if (counts(open(readFileSync(file), BACKUP_KEY)) !== counts(data)) throw new Error('The saved copy does not match the database.');
  console.log(`Saved and checked: ${file}\n${counts(data)}`);
} catch (e) { console.error(`Backup failed: ${e.message}`); process.exitCode = 1; }
finally { await db?.close(); }
