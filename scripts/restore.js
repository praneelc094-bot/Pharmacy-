// Puts a backup into a NEW, EMPTY Supabase project: npm run restore -- backups/file.backup
// First run the files in supabase/migrations there, then point DATABASE_URL at it. It refuses a database that has records.
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { open, putBack, collect, counts } from '../src/backup.js';

const { DATABASE_URL, BACKUP_KEY } = process.env, file = process.argv[2];
let db;
try {
  if (!file) throw new Error('say which file, for example: npm run restore -- backups/pharmacy-2027-01-01T2000.backup');
  const data = open(readFileSync(file), BACKUP_KEY);
  console.log(`Backup made ${data.made}: ${counts(data)}`);
  if (!DATABASE_URL) throw new Error('DATABASE_URL is missing.');
  db = connect(DATABASE_URL);
  await putBack(db, data);
  if (counts(await collect(db)) !== counts(data)) throw new Error('the restored records do not match the backup.');
  console.log('Restored. Everyone signs in again with the password they had.');
} catch (e) { console.error(`Restore failed: ${e.message}`); process.exitCode = 1; }
finally { await db?.close(); }
