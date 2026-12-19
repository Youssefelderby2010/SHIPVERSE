import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { BatchStatement, DatabaseAdapter, RunMeta, SqlParam } from './types.ts';

function normalizeParams(params?: ReadonlyArray<SqlParam>): SQLInputValue[] {
  if (!params || params.length === 0) return [];
  return params.map((value) => (typeof value === 'boolean' ? (value ? 1 : 0) : value));
}

function assertLocalOnlyRuntime(): void {
  const isWorkers =
    typeof globalThis !== 'undefined' &&
    typeof (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ===
      'string' &&
    (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ===
      'Cloudflare-Workers';

  if (isWorkers) {
    throw new Error('node:sqlite adapter is strictly forbidden inside Cloudflare Workers runtime.');
  }

  if (process.env.SHIPVERSE_ENV === 'production' && !process.env.ALLOW_LOCAL_SQLITE_FOR_TEST) {
    throw new Error(
      'Local SQLite adapter cannot be used as the production database. Use Cloudflare D1 binding DB.',
    );
  }
}

/**
 * Local SQLite Adapter (Node 22 node:sqlite) strictly for local development
 * and automated Vitest tests. Never imported by src/worker.ts.
 */
export function createSqliteAdapter(
  filePath = ':memory:',
): DatabaseAdapter & { raw: DatabaseSync } {
  assertLocalOnlyRuntime();

  if (filePath !== ':memory:') {
    const resolved = path.resolve(filePath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    filePath = resolved;
  }

  const db = new DatabaseSync(filePath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (filePath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');

  return {
    runtime: 'sqlite',
    raw: db,

    async first<T = Record<string, unknown>>(
      sql: string,
      params?: ReadonlyArray<SqlParam>,
    ): Promise<T | null> {
      const stmt = db.prepare(sql);
      const row = stmt.get(...normalizeParams(params)) as T | undefined;
      return row ?? null;
    },

    async all<T = Record<string, unknown>>(
      sql: string,
      params?: ReadonlyArray<SqlParam>,
    ): Promise<T[]> {
      const stmt = db.prepare(sql);
      return stmt.all(...normalizeParams(params)) as T[];
    },

    async run(sql: string, params?: ReadonlyArray<SqlParam>): Promise<RunMeta> {
      const stmt = db.prepare(sql);
      const result = stmt.run(...normalizeParams(params));
      return {
        changes: Number(result.changes ?? 0),
        lastRowId:
          result.lastInsertRowid !== undefined ? Number(result.lastInsertRowid) : undefined,
      };
    },

    async batch(statements: ReadonlyArray<BatchStatement>): Promise<RunMeta[]> {
      if (statements.length === 0) return [];
      const results: RunMeta[] = [];
      db.exec('BEGIN IMMEDIATE;');
      try {
        for (const entry of statements) {
          const stmt = db.prepare(entry.sql);
          const result = stmt.run(...normalizeParams(entry.params));
          results.push({
            changes: Number(result.changes ?? 0),
            lastRowId:
              result.lastInsertRowid !== undefined ? Number(result.lastInsertRowid) : undefined,
          });
        }
        db.exec('COMMIT;');
        return results;
      } catch (error) {
        db.exec('ROLLBACK;');
        throw error;
      }
    },

    close(): void {
      db.close();
    },
  };
}

/**
 * Applies ordered SQL migration files from migrations/ onto a LOCAL SQLite
 * database only. Refuses to run against remote Cloudflare D1 or production.
 */
export function applyMigrationsToSqlite(
  adapter: DatabaseAdapter & { raw: DatabaseSync },
  migrationsDir: string,
): string[] {
  assertLocalOnlyRuntime();

  const resolvedDir = path.resolve(migrationsDir);
  if (!fs.existsSync(resolvedDir)) {
    throw new Error(`Migrations directory not found: ${resolvedDir}`);
  }

  adapter.raw.exec(`
    CREATE TABLE IF NOT EXISTS _shipverse_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const files = fs
    .readdirSync(resolvedDir)
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .sort((a, b) => a.localeCompare(b));

  const appliedRows = adapter.raw.prepare('SELECT name FROM _shipverse_migrations').all() as Array<{
    name: string;
  }>;
  const alreadyApplied = new Set(appliedRows.map((row) => row.name));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (alreadyApplied.has(file)) continue;
    const sqlPath = path.resolve(resolvedDir, file);
    if (!sqlPath.startsWith(resolvedDir + path.sep)) {
      throw new Error(`Refusing to read migration outside migrations directory: ${file}`);
    }
    const sql = fs.readFileSync(sqlPath, 'utf8');
    adapter.raw.exec('BEGIN IMMEDIATE;');
    try {
      adapter.raw.exec(sql);
      adapter.raw
        .prepare('INSERT INTO _shipverse_migrations (name, applied_at) VALUES (?, ?)')
        .run(file, new Date().toISOString());
      adapter.raw.exec('COMMIT;');
      newlyApplied.push(file);
    } catch (error) {
      adapter.raw.exec('ROLLBACK;');
      throw new Error(
        `Failed applying migration ${file}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return newlyApplied;
}
