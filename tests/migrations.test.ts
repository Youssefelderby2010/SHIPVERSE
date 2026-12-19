import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../src/server/db/sqlite.ts';

const migrationsDir = path.resolve(process.cwd(), 'migrations');

describe('Migrations Validation & Schema Integrity', () => {
  it('contains ordered, additive migrations with no DROP TABLE or fake seed data', () => {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    expect(files).toEqual([
      '0001_phase_a_core.sql',
      '0002_phase_b_platform_rbac.sql',
      '0003_phase_b_indexes_and_constraints.sql',
      '0004_operations_core.sql',
    ]);

    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const statementsOnly = sql.replace(/--.*$/gm, '');
      expect(statementsOnly.toUpperCase()).not.toContain('DROP TABLE');
      expect(statementsOnly).not.toMatch(
        /INSERT\s+(OR\s+IGNORE\s+)?INTO\s+(tenants|users|couriers|branches|platform_users|merchants|customers|shipments|collections|courier_settlements|shipment_returns|complaints|notifications)/i,
      );
    }
  });

  it('applies cleanly and idempotently on local SQLite with empty business tables', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      const firstRun = applyMigrationsToSqlite(db, migrationsDir);
      expect(firstRun.length).toBe(4);

      const secondRun = applyMigrationsToSqlite(db, migrationsDir);
      expect(secondRun).toEqual([]);

      const expectedTables = [
        'tenants',
        'branches',
        'users',
        'couriers',
        'sessions',
        'audit_logs',
        'platform_users',
        'tenant_registration_requests',
        'tenant_subscriptions',
        'roles',
        'permissions',
        'role_permissions',
        'user_roles',
        'auth_attempts',
        'courier_user_links',
        'merchants',
        'customers',
        'pricing_rules',
        'shipments',
        'shipment_events',
        'courier_settlements',
        'collections',
        'shipment_returns',
        'complaints',
        'notifications',
      ];
      for (const table of expectedTables) {
        const row = await db.first<{ name: string }>(
          `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`,
          [table],
        );
        expect(row?.name).toBe(table);
      }

      // Zero fake business rows
      for (const businessTable of [
        'tenants',
        'branches',
        'users',
        'couriers',
        'platform_users',
        'merchants',
        'customers',
        'pricing_rules',
        'shipments',
        'shipment_events',
        'collections',
        'courier_settlements',
        'shipment_returns',
        'complaints',
        'notifications',
      ]) {
        const count = await db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM ${businessTable}`,
        );
        expect(Number(count?.count)).toBe(0);
      }

      // Static RBAC catalog populated (including role_courier)
      const roleCount = await db.first<{ count: number }>(`SELECT COUNT(*) AS count FROM roles`);
      expect(Number(roleCount?.count)).toBeGreaterThanOrEqual(7);
      const courierRole = await db.first<{ code: string }>(
        `SELECT code FROM roles WHERE code = 'courier'`,
      );
      expect(courierRole?.code).toBe('courier');
    } finally {
      db.close?.();
    }
  });

  it('enforces single primary platform owner and cross-tenant foreign key protection in DB', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, migrationsDir);
      const now = new Date().toISOString();

      await db.run(
        `INSERT INTO platform_users (id, email, full_name, password_hash, role, is_primary_owner, status, created_at, updated_at)
         VALUES ('own_1', 'a@shipverse.test', 'Owner A', 'hash', 'platform_owner', 1, 'active', ?, ?)`,
        [now, now],
      );
      await expect(
        db.run(
          `INSERT INTO platform_users (id, email, full_name, password_hash, role, is_primary_owner, status, created_at, updated_at)
           VALUES ('own_2', 'b@shipverse.test', 'Owner B', 'hash', 'platform_owner', 1, 'active', ?, ?)`,
          [now, now],
        ),
      ).rejects.toThrow();

      // Create two tenants and a branch in tenant A
      await db.run(
        `INSERT INTO tenants (id, slug, name_ar, email, phone, status, created_at, updated_at)
         VALUES ('ten_a', 'co-a', 'شركة أ', 'a@co.test', '0500000001', 'active', ?, ?)`,
        [now, now],
      );
      await db.run(
        `INSERT INTO tenants (id, slug, name_ar, email, phone, status, created_at, updated_at)
         VALUES ('ten_b', 'co-b', 'شركة ب', 'b@co.test', '0500000002', 'active', ?, ?)`,
        [now, now],
      );
      await db.run(
        `INSERT INTO branches (id, tenant_id, code, name_ar, city, is_headquarters, status, created_at, updated_at)
         VALUES ('brn_a', 'ten_a', 'HQ', 'الرياض', 'Riyadh', 1, 'active', ?, ?)`,
        [now, now],
      );

      // Composite FK MUST block inserting a courier for tenant B referencing tenant A's branch
      await expect(
        db.run(
          `INSERT INTO couriers (id, tenant_id, branch_id, code, full_name, phone, vehicle_type, status, created_at, updated_at)
           VALUES ('cur_x', 'ten_b', 'brn_a', 'C01', 'Test', '0500000099', 'car', 'active', ?, ?)`,
          [now, now],
        ),
      ).rejects.toThrow();
    } finally {
      db.close?.();
    }
  });
});
