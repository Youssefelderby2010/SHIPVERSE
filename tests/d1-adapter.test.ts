import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createD1Adapter,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
} from '../src/server/db/d1.ts';
import { resolveWorkerDatabase } from '../src/server/db/worker-factory.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../src/server/db/sqlite.ts';

function createMockD1BackedBySqlite(): {
  d1: D1DatabaseLike;
  close: () => void;
  capturedSql: string[];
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

  const d1: D1DatabaseLike = {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch(statements) {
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
    },
  };

  return { d1, close: () => sqlite.close?.(), capturedSql };
}

describe('Cloudflare D1 Adapter Compatibility', () => {
  it('supports prepared statements, bind(), first(), all(), run(), and atomic batch()', async () => {
    const mock = createMockD1BackedBySqlite();
    try {
      const adapter = createD1Adapter(mock.d1);
      expect(adapter.runtime).toBe('d1');

      const now = new Date().toISOString();
      const batchRes = await adapter.batch([
        {
          sql: `INSERT INTO tenants (id, slug, name_ar, email, phone, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
          params: ['ten_d1', 'd1-co', 'شركة D1', 'd1@test.local', '0501234567', now, now],
        },
        {
          sql: `INSERT INTO branches (id, tenant_id, code, name_ar, city, is_headquarters, status, created_at, updated_at)
                VALUES (?, ?, 'HQ', 'الفرع الرئيسي', 'Jeddah', ?, 'active', ?, ?)`,
          params: ['brn_d1', 'ten_d1', true, now, now],
        },
      ]);
      expect(batchRes).toHaveLength(2);
      expect(batchRes[0].changes).toBe(1);

      const tenant = await adapter.first<{ id: string; slug: string }>(
        `SELECT id, slug FROM tenants WHERE id = ?`,
        ['ten_d1'],
      );
      expect(tenant?.slug).toBe('d1-co');

      const branches = await adapter.all<{ is_headquarters: number }>(
        `SELECT is_headquarters FROM branches WHERE tenant_id = ?`,
        ['ten_d1'],
      );
      expect(branches[0].is_headquarters).toBe(1);

      const upd = await adapter.run(`UPDATE tenants SET phone = ? WHERE id = ?`, [
        '0599999999',
        'ten_d1',
      ]);
      expect(upd.changes).toBe(1);
    } finally {
      mock.close();
    }
  });

  it('rejects missing D1 binding in Workers runtime resolver', () => {
    expect(() => resolveWorkerDatabase({})).toThrow(/Missing Cloudflare D1 binding/i);
  });

  it('keeps Cloudflare Worker files completely free of node:sqlite imports', () => {
    const workerFiles = [
      'src/worker.ts',
      'src/server/db/d1.ts',
      'src/server/db/worker-factory.ts',
      'src/server/db/types.ts',
      'src/server/app.ts',
    ];
    for (const rel of workerFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(content).not.toMatch(
        /from\s+['"]node:sqlite['"]|require\(\s*['"]node:sqlite['"]\s*\)/,
      );
      expect(content).not.toMatch(/from\s+['"][^'"]*\/sqlite(\.ts)?['"]/);
    }
  });
});
