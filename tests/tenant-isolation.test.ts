import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleApiRequest } from '../src/server/app.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../src/server/db/sqlite.ts';

function api(urlPath: string, token?: string, init: RequestInit = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'shipverse',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`http://localhost:3000${urlPath}`, {
    ...init,
    headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
  });
}

describe('Tenant Isolation & Authorization Enforcement', () => {
  it('blocks cross-tenant access, ignores client tenantId, enforces RBAC, and revokes suspended companies', async () => {
    const db = createSqliteAdapter(':memory:');
    const env = { SHIPVERSE_OWNER_PASSCODE: 'OwnerSecret#1234', SHIPVERSE_ENV: 'test' };
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));

      // Setup platform owner
      const ownerRes = await handleApiRequest(
        api('/api/setup/owner', undefined, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Platform Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: 'OwnerSecret#1234',
          }),
        }),
        db,
        env,
      );
      const { token: ownerToken } = (await ownerRes.json()) as { token: string };

      // Create Tenant A & Tenant B directly via Platform Owner
      const createA = await handleApiRequest(
        api('/api/platform/tenants', ownerToken, {
          method: 'POST',
          body: JSON.stringify({
            nameAr: 'شركة ألف',
            slug: 'tenant-alpha',
            email: 'alpha@co.test',
            phone: '0501111111',
            hqCity: 'Riyadh',
            adminName: 'Admin A',
            adminEmail: 'admin.a@co.test',
            adminPassword: 'AlphaPassword!2026',
          }),
        }),
        db,
        env,
      );
      const tenantA = (await createA.json()) as { tenantId: string; branchId: string };

      const createB = await handleApiRequest(
        api('/api/platform/tenants', ownerToken, {
          method: 'POST',
          body: JSON.stringify({
            nameAr: 'شركة باء',
            slug: 'tenant-beta',
            email: 'beta@co.test',
            phone: '0502222222',
            hqCity: 'Jeddah',
            adminName: 'Admin B',
            adminEmail: 'admin.b@co.test',
            adminPassword: 'BetaPassword!2026',
          }),
        }),
        db,
        env,
      );
      const tenantB = (await createB.json()) as { tenantId: string; branchId: string };

      // Log in both Company Admins
      const loginA = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin.a@co.test', password: 'AlphaPassword!2026' }),
        }),
        db,
        env,
      );
      const { token: tokenA } = (await loginA.json()) as { token: string };

      const loginB = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin.b@co.test', password: 'BetaPassword!2026' }),
        }),
        db,
        env,
      );
      const { token: tokenB } = (await loginB.json()) as { token: string };

      // Tenant A creates a courier in Branch A
      const courierRes = await handleApiRequest(
        api('/api/tenant/couriers', tokenA, {
          method: 'POST',
          body: JSON.stringify({
            branchId: tenantA.branchId,
            code: 'CR01',
            fullName: 'Courier Alpha',
            phone: '0551112222',
            vehicleType: 'van',
          }),
        }),
        db,
        env,
      );
      expect(courierRes.status).toBe(201);
      const { id: courierAId } = (await courierRes.json()) as { id: string };

      // Tenant B tries to supply tenantId=tenantA.tenantId in query string -> MUST be ignored
      const listB = await handleApiRequest(
        api(`/api/tenant/branches?tenantId=${tenantA.tenantId}`, tokenB),
        db,
        env,
      );
      const branchesB = (await listB.json()) as { branches: Array<{ id: string }> };
      expect(branchesB.branches.map((b) => b.id)).toEqual([tenantB.branchId]);

      // Tenant B tries to archive Tenant A's branch -> MUST fail 404
      const crossDeleteBranch = await handleApiRequest(
        api(`/api/tenant/branches/${tenantA.branchId}`, tokenB, { method: 'DELETE' }),
        db,
        env,
      );
      expect(crossDeleteBranch.status).toBe(404);

      // Tenant B tries to update or archive Tenant A's courier -> MUST fail 404
      const crossArchiveCourier = await handleApiRequest(
        api(`/api/tenant/couriers/${courierAId}`, tokenB, { method: 'DELETE' }),
        db,
        env,
      );
      expect(crossArchiveCourier.status).toBe(404);

      // Tenant B tries to create a courier linked to Tenant A's branch -> MUST fail 404
      const crossCourierCreate = await handleApiRequest(
        api('/api/tenant/couriers', tokenB, {
          method: 'POST',
          body: JSON.stringify({
            branchId: tenantA.branchId,
            code: 'CR99',
            fullName: 'Malicious',
            phone: '0559999999',
            vehicleType: 'car',
          }),
        }),
        db,
        env,
      );
      expect(crossCourierCreate.status).toBe(404);

      // Tenant A's company admin tries to access Platform Owner endpoint -> MUST fail 403
      const escalated = await handleApiRequest(api('/api/platform/tenants', tokenA), db, env);
      expect(escalated.status).toBe(403);

      // Operations Staff role cannot create branches or couriers
      const createStaff = await handleApiRequest(
        api('/api/tenant/users', tokenA, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Staff One',
            email: 'staff.a@co.test',
            password: 'StaffPassword!2026',
            branchId: tenantA.branchId,
            roleCode: 'operations_staff',
          }),
        }),
        db,
        env,
      );
      expect(createStaff.status).toBe(201);

      const staffLogin = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'staff.a@co.test', password: 'StaffPassword!2026' }),
        }),
        db,
        env,
      );
      const { token: staffToken } = (await staffLogin.json()) as { token: string };

      const staffWriteAttempt = await handleApiRequest(
        api('/api/tenant/branches', staffToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'NEW1', nameAr: 'فرع غير مصرح', city: 'Dammam' }),
        }),
        db,
        env,
      );
      expect(staffWriteAttempt.status).toBe(403);

      // Suspending Tenant A MUST immediately revoke Tenant A's active sessions
      const suspendRes = await handleApiRequest(
        api(`/api/platform/tenants/${tenantA.tenantId}/status`, ownerToken, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'suspended', reason: 'Security test' }),
        }),
        db,
        env,
      );
      expect(suspendRes.status).toBe(200);

      const afterSuspend = await handleApiRequest(api('/api/tenant/overview', tokenA), db, env);
      expect(afterSuspend.status).toBe(401);
    } finally {
      db.close?.();
    }
  });
});
