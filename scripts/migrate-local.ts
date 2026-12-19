import path from 'node:path';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../src/server/db/sqlite.ts';

if (process.env.SHIPVERSE_ENV === 'production' || process.env.DB_TARGET === 'd1-production') {
  console.error('Refusing to run local SQLite migration script against production.');
  process.exit(1);
}

const targetPath = process.env.SHIPVERSE_SQLITE_PATH?.trim() || '.data/shipverse.local.sqlite';
const migrationsDir = path.resolve(process.cwd(), 'migrations');

const db = createSqliteAdapter(targetPath);
try {
  const applied = applyMigrationsToSqlite(db, migrationsDir);
  if (applied.length === 0) {
    console.log(`No new local migrations to apply (${targetPath}).`);
  } else {
    console.log(`Applied ${applied.length} local migration(s) to ${targetPath}:`);
    for (const file of applied) {
      console.log(`  - ${file}`);
    }
  }
} finally {
  db.close?.();
}
