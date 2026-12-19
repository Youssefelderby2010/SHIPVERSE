import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleApiRequest } from '../src/server/app.ts';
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

  it('executes single-statement A.8 rate limiting and atomic A.9 branch guards cleanly through createD1Adapter', async () => {
    const mock = createMockD1BackedBySqlite();
    const env = { SHIPVERSE_OWNER_PASSCODE: 'D1TestPasscode#2026', SHIPVERSE_ENV: 'test' };
    try {
      const adapter = createD1Adapter(mock.d1);
      const req = (urlPath: string, init: RequestInit = {}, token?: string) =>
        new Request(`http://localhost:3000${urlPath}`, {
          ...init,
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'shipverse',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(init.headers ?? {}),
          },
        });

      // A.8 concurrent burst through D1 adapter
      const burst = await Promise.all(
        Array.from({ length: 14 }, (_, i) =>
          handleApiRequest(
            req('/api/auth/platform/login', {
              method: 'POST',
              headers: { 'cf-connecting-ip': '203.0.113.150' },
              body: JSON.stringify({
                email: `d1-spray-${i}@shipverse.test`,
                password: 'WrongPassword!2026',
              }),
            }),
            adapter,
            env,
          ),
        ),
      );
      expect(burst.filter((r) => r.status === 401).length).toBe(10);
      expect(burst.filter((r) => r.status === 429).length).toBe(4);

      // A.9 setup + archive vs move through D1 adapter
      const ownerRes = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'D1 Owner',
            email: 'owner@d1.test',
            password: 'OwnerPassword!2026',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
          }),
        }),
        adapter,
        env,
      );
      const { token: ownerToken } = (await ownerRes.json()) as { token: string };

      const coRes = await handleApiRequest(
        req(
          '/api/platform/tenants',
          {
            method: 'POST',
            body: JSON.stringify({
              nameAr: 'شركة D1 اختبار',
              slug: 'd1-guard-co',
              email: 'co@d1.test',
              phone: '0500001122',
              hqCity: 'Riyadh',
              adminName: 'D1 Admin',
              adminEmail: 'admin@d1.test',
              adminPassword: 'AdminPassword!2026',
            }),
          },
          ownerToken,
        ),
        adapter,
        env,
      );
      const co = (await coRes.json()) as { tenantId: string; branchId: string };

      const loginRes = await handleApiRequest(
        req('/api/auth/tenant/login', {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@d1.test', password: 'AdminPassword!2026' }),
        }),
        adapter,
        env,
      );
      const { token: adminToken } = (await loginRes.json()) as { token: string };

      const brRes = await handleApiRequest(
        req(
          '/api/tenant/branches',
          {
            method: 'POST',
            body: JSON.stringify({ code: 'D1B', nameAr: 'فرع D1', city: 'Jeddah' }),
          },
          adminToken,
        ),
        adapter,
        env,
      );
      const { id: brId } = (await brRes.json()) as { id: string };

      const dupArchive = await Promise.all(
        Array.from({ length: 4 }, () =>
          handleApiRequest(
            req(`/api/tenant/branches/${brId}`, { method: 'DELETE' }, adminToken),
            adapter,
            env,
          ),
        ),
      );
      expect(dupArchive.filter((r) => r.status === 200).length).toBe(1);
      expect(dupArchive.filter((r) => r.status === 404).length).toBe(3);

      const audits = await adapter.first<{ count: number }>(
        `SELECT COUNT(*) AS count FROM audit_logs WHERE tenant_id = ? AND action = 'branch.archived' AND resource_id = ?`,
        [co.tenantId, brId],
      );
      expect(Number(audits?.count ?? 0)).toBe(1);
    } finally {
      mock.close();
    }
  });
});
