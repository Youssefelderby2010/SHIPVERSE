import path from 'node:path';
import type { D1DatabaseLike, D1PreparedStatementLike } from '../../src/server/db/d1.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../../src/server/db/sqlite.ts';

/**
 * In-memory D1 stand-in for tests (node:sqlite + the repo migrations).
 * It never talks to Cloudflare, so no real/production D1 database is ever touched.
 */
export function createMockD1BackedBySqlite(): {
  d1: D1DatabaseLike;
  close: () => void;
  capturedSql: string[];
  queryOne: <T>(sql: string, params?: Array<string | number | null>) => T | undefined;
} {
  const sqlite = createSqliteAdapter(':memory:');
  applyMigrationsToSqlite(sqlite, path.resolve(process.cwd(), 'migrations'));
  const capturedSql: string[] = [];

  const makeStmt = (sql: string, boundValues: unknown[] = []): D1PreparedStatementLike => ({
    bind(...values: unknown[]) {
      return makeStmt(sql, values);
    },
    async first<T = unknown>() {
      capturedSql.push(sql);
      const stmt = sqlite.raw.prepare(sql);
      return (stmt.get(...(boundValues as Array<string | number | null>)) as T | undefined) ?? null;
    },
    async all<T = unknown>() {
      capturedSql.push(sql);
      const stmt = sqlite.raw.prepare(sql);
      const results = stmt.all(...(boundValues as Array<string | number | null>)) as T[];
      return { results, success: true };
    },
    async run() {
      capturedSql.push(sql);
      const stmt = sqlite.raw.prepare(sql);
      const meta = stmt.run(...(boundValues as Array<string | number | null>));
      return {
        success: true,
        meta: {
          changes: Number(meta.changes ?? 0),
          last_row_id: Number(meta.lastInsertRowid ?? 0),
        },
      };
    },
  });

  let batchQueue: Promise<unknown> = Promise.resolve();

  const d1: D1DatabaseLike = {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch(statements) {
      const runBatch = async () => {
        sqlite.raw.exec('BEGIN IMMEDIATE;');
        try {
          const results = [];
          for (const stmt of statements) {
            results.push(await stmt.run());
          }
          sqlite.raw.exec('COMMIT;');
          return results;
        } catch (err) {
          sqlite.raw.exec('ROLLBACK;');
          throw err;
        }
      };
      const pending = batchQueue.then(runBatch, runBatch);
      batchQueue = pending.catch(() => {});
      return pending;
    },
  };

  return {
    d1,
    close: () => sqlite.close?.(),
    capturedSql,
    queryOne: <T>(sql: string, params: Array<string | number | null> = []) =>
      sqlite.raw.prepare(sql).get(...params) as T | undefined,
  };
}
