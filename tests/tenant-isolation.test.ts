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

  it('enforces branch_id isolation for branch_manager while preserving company_admin and operations_staff boundaries (A.1)', async () => {
    const db = createSqliteAdapter(':memory:');
    const env = { SHIPVERSE_OWNER_PASSCODE: 'OwnerSecret#2026!', SHIPVERSE_ENV: 'test' };
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));

      const ownerRes = await handleApiRequest(
        api('/api/setup/owner', undefined, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
          }),
        }),
        db,
        env,
      );
      const { token: ownerToken } = (await ownerRes.json()) as { token: string };

      const createA = await handleApiRequest(
        api('/api/platform/tenants', ownerToken, {
          method: 'POST',
          body: JSON.stringify({
            nameAr: 'شركة ألف',
            slug: 'alpha-branches',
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
            slug: 'beta-branches',
            email: 'beta@co.test',
            phone: '0502222222',
            hqCity: 'Dammam',
            adminName: 'Admin B',
            adminEmail: 'admin.b@co.test',
            adminPassword: 'BetaPassword!2026',
          }),
        }),
        db,
        env,
      );
      const tenantB = (await createB.json()) as { tenantId: string; branchId: string };

      const adminALogin = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin.a@co.test', password: 'AlphaPassword!2026' }),
        }),
        db,
        env,
      );
      const { token: adminAToken } = (await adminALogin.json()) as { token: string };

      // Create branch 2 inside Tenant A
      const branch2Res = await handleApiRequest(
        api('/api/tenant/branches', adminAToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'JED', nameAr: 'فرع جدة', city: 'Jeddah' }),
        }),
        db,
        env,
      );
      expect(branch2Res.status).toBe(201);
      const { id: branch2Id } = (await branch2Res.json()) as { id: string };

      // Creating a branch_manager without branchId must be rejected
      const badManager = await handleApiRequest(
        api('/api/tenant/users', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'No Branch Manager',
            email: 'nobrn@co.test',
            password: 'ManagerPassword!2026',
            branchId: null,
            roleCode: 'branch_manager',
          }),
        }),
        db,
        env,
      );
      expect(badManager.status).toBe(400);

      // Create branch_manager assigned to HQ (tenantA.branchId)
      const mgrRes = await handleApiRequest(
        api('/api/tenant/users', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'HQ Manager',
            email: 'mgr.hq@co.test',
            password: 'ManagerPassword!2026',
            branchId: tenantA.branchId,
            roleCode: 'branch_manager',
          }),
        }),
        db,
        env,
      );
      expect(mgrRes.status).toBe(201);
      const { id: mgrUserId } = (await mgrRes.json()) as { id: string };

      // Create a user in branch 2
      const otherUserRes = await handleApiRequest(
        api('/api/tenant/users', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Jeddah Staff',
            email: 'jed.staff@co.test',
            password: 'StaffPassword!2026',
            branchId: branch2Id,
            roleCode: 'operations_staff',
          }),
        }),
        db,
        env,
      );
      expect(otherUserRes.status).toBe(201);
      const { id: branch2UserId } = (await otherUserRes.json()) as { id: string };

      // Create courier in HQ and courier in branch 2
      const courierHqRes = await handleApiRequest(
        api('/api/tenant/couriers', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: tenantA.branchId,
            code: 'HQ01',
            fullName: 'HQ Courier',
            phone: '0551110001',
            vehicleType: 'car',
          }),
        }),
        db,
        env,
      );
      const { id: courierHqId } = (await courierHqRes.json()) as { id: string };

      const courierB2Res = await handleApiRequest(
        api('/api/tenant/couriers', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: branch2Id,
            code: 'JD01',
            fullName: 'Jeddah Courier',
            phone: '0551110002',
            vehicleType: 'van',
          }),
        }),
        db,
        env,
      );
      const { id: courierB2Id } = (await courierB2Res.json()) as { id: string };

      // Log in as branch_manager and verify branchId is populated in session info
      const mgrLogin = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'mgr.hq@co.test', password: 'ManagerPassword!2026' }),
        }),
        db,
        env,
      );
      expect(mgrLogin.status).toBe(200);
      const mgrLoginBody = (await mgrLogin.json()) as {
        token: string;
        user: { branchId: string };
      };
      const mgrToken = mgrLoginBody.token;
      expect(mgrLoginBody.user.branchId).toBe(tenantA.branchId);

      // 1. Sees own branch only (even with spoofed query param branchId)
      const mgrBranches = await handleApiRequest(
        api(`/api/tenant/branches?branchId=${branch2Id}`, mgrToken),
        db,
        env,
      );
      const mgrBranchIds = ((await mgrBranches.json()) as { branches: Array<{ id: string }> })
        .branches;
      expect(mgrBranchIds.map((b) => b.id)).toEqual([tenantA.branchId]);

      // 2. Sees own branch users only
      const mgrUsers = await handleApiRequest(api('/api/tenant/users', mgrToken), db, env);
      const mgrUserIds = ((await mgrUsers.json()) as { users: Array<{ id: string }> }).users.map(
        (u) => u.id,
      );
      expect(mgrUserIds).toContain(mgrUserId);
      expect(mgrUserIds).not.toContain(branch2UserId);

      // 3. Sees own branch couriers only
      const mgrCouriers = await handleApiRequest(api('/api/tenant/couriers', mgrToken), db, env);
      const mgrCourierIds = (
        (await mgrCouriers.json()) as { couriers: Array<{ id: string }> }
      ).couriers.map((c) => c.id);
      expect(mgrCourierIds).toEqual([courierHqId]);

      // 4. Cannot create courier in another branch
      const badCreateCourier = await handleApiRequest(
        api('/api/tenant/couriers', mgrToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: branch2Id,
            code: 'JD99',
            fullName: 'Unauthorized Courier',
            phone: '0559990001',
            vehicleType: 'car',
          }),
        }),
        db,
        env,
      );
      expect(badCreateCourier.status).toBe(403);

      // 5. Cannot update courier in another branch
      const badUpdateCourier = await handleApiRequest(
        api(`/api/tenant/couriers/${courierB2Id}`, mgrToken, {
          method: 'PATCH',
          body: JSON.stringify({
            branchId: tenantA.branchId,
            fullName: 'Hacked',
            phone: '0559990002',
            vehicleType: 'van',
          }),
        }),
        db,
        env,
      );
      expect(badUpdateCourier.status).toBe(404);

      // 6. Cannot archive courier in another branch
      const badArchiveCourier = await handleApiRequest(
        api(`/api/tenant/couriers/${courierB2Id}`, mgrToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(badArchiveCourier.status).toBe(404);

      // 7. Cannot move own courier to another branch
      const badMoveCourier = await handleApiRequest(
        api(`/api/tenant/couriers/${courierHqId}`, mgrToken, {
          method: 'PATCH',
          body: JSON.stringify({
            branchId: branch2Id,
            fullName: 'HQ Courier',
            phone: '0551110001',
            vehicleType: 'car',
          }),
        }),
        db,
        env,
      );
      expect(badMoveCourier.status).toBe(403);

      // 8. Cannot move self to another branch (blocked by RBAC + branch scope)
      const selfMove = await handleApiRequest(
        api(`/api/tenant/users/${mgrUserId}`, mgrToken, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: 'HQ Manager',
            branchId: branch2Id,
          }),
        }),
        db,
        env,
      );
      expect(selfMove.status).toBe(403);

      // 9. Company admin keeps full company-wide access
      const adminBranches = await handleApiRequest(
        api('/api/tenant/branches', adminAToken),
        db,
        env,
      );
      expect(((await adminBranches.json()) as { branches: unknown[] }).branches.length).toBe(2);
      const adminCouriers = await handleApiRequest(
        api('/api/tenant/couriers', adminAToken),
        db,
        env,
      );
      expect(((await adminCouriers.json()) as { couriers: unknown[] }).couriers.length).toBe(2);

      // 10. Cannot access another company's branch via branch_manager
      const crossTenantCreate = await handleApiRequest(
        api('/api/tenant/couriers', mgrToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: tenantB.branchId,
            code: 'XT01',
            fullName: 'Cross Tenant',
            phone: '0558880001',
            vehicleType: 'car',
          }),
        }),
        db,
        env,
      );
      expect(crossTenantCreate.status).toBe(403);

      // 11. Spoofed request headers/body cannot override branch scope; null branch_id fails closed
      await db.run(`UPDATE users SET branch_id = NULL WHERE id = ?`, [mgrUserId]);
      const nullScopeRes = await handleApiRequest(
        api('/api/tenant/couriers', mgrToken, { headers: { 'x-branch-id': branch2Id } }),
        db,
        env,
      );
      expect(nullScopeRes.status).toBe(403);
    } finally {
      db.close?.();
    }
  });

  it('prevents archiving HQ, branches with active users, branches with active couriers, or cross-tenant branches (A.9)', async () => {
    const db = createSqliteAdapter(':memory:');
    const env = { SHIPVERSE_OWNER_PASSCODE: 'OwnerSecret#2026!', SHIPVERSE_ENV: 'test' };
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));

      const ownerRes = await handleApiRequest(
        api('/api/setup/owner', undefined, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
          }),
        }),
        db,
        env,
      );
      const { token: ownerToken } = (await ownerRes.json()) as { token: string };

      const createA = await handleApiRequest(
        api('/api/platform/tenants', ownerToken, {
          method: 'POST',
          body: JSON.stringify({
            nameAr: 'شركة ألف',
            slug: 'archive-alpha',
            email: 'alpha@arch.test',
            phone: '0501111111',
            hqCity: 'Riyadh',
            adminName: 'Admin A',
            adminEmail: 'admin.a@arch.test',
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
            slug: 'archive-beta',
            email: 'beta@arch.test',
            phone: '0502222222',
            hqCity: 'Jeddah',
            adminName: 'Admin B',
            adminEmail: 'admin.b@arch.test',
            adminPassword: 'BetaPassword!2026',
          }),
        }),
        db,
        env,
      );
      const tenantB = (await createB.json()) as { tenantId: string; branchId: string };

      const adminALogin = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin.a@arch.test', password: 'AlphaPassword!2026' }),
        }),
        db,
        env,
      );
      const { token: adminAToken } = (await adminALogin.json()) as { token: string };

      // 1. Cannot archive HQ branch
      const archiveHq = await handleApiRequest(
        api(`/api/tenant/branches/${tenantA.branchId}`, adminAToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveHq.status).toBe(409);
      expect(((await archiveHq.json()) as { error: string }).error).toBe(
        'CANNOT_ARCHIVE_HEADQUARTERS',
      );

      // Create non-HQ branch with an active user
      const brUserRes = await handleApiRequest(
        api('/api/tenant/branches', adminAToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'BRU', nameAr: 'فرع مستخدم', city: 'Khobar' }),
        }),
        db,
        env,
      );
      const { id: brUserId } = (await brUserRes.json()) as { id: string };

      await handleApiRequest(
        api('/api/tenant/users', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Active Branch User',
            email: 'active.u@arch.test',
            password: 'StaffPassword!2026',
            branchId: brUserId,
            roleCode: 'operations_staff',
          }),
        }),
        db,
        env,
      );

      // 2. Cannot archive branch with active user
      const archiveWithUser = await handleApiRequest(
        api(`/api/tenant/branches/${brUserId}`, adminAToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveWithUser.status).toBe(409);
      expect(((await archiveWithUser.json()) as { error: string }).error).toBe('BRANCH_HAS_USERS');

      // Create non-HQ branch with an active courier
      const brCurRes = await handleApiRequest(
        api('/api/tenant/branches', adminAToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'BRC', nameAr: 'فرع مندوب', city: 'Abha' }),
        }),
        db,
        env,
      );
      const { id: brCurId } = (await brCurRes.json()) as { id: string };

      await handleApiRequest(
        api('/api/tenant/couriers', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: brCurId,
            code: 'CR01',
            fullName: 'Active Courier',
            phone: '0552223334',
            vehicleType: 'car',
          }),
        }),
        db,
        env,
      );

      // 3. Cannot archive branch with active courier
      const archiveWithCourier = await handleApiRequest(
        api(`/api/tenant/branches/${brCurId}`, adminAToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveWithCourier.status).toBe(409);
      expect(((await archiveWithCourier.json()) as { error: string }).error).toBe(
        'BRANCH_HAS_COURIERS',
      );

      // 4. Can archive clean non-HQ branch with no active users or couriers
      const cleanBrRes = await handleApiRequest(
        api('/api/tenant/branches', adminAToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'CLN', nameAr: 'فرع نظيف', city: 'Tabuk' }),
        }),
        db,
        env,
      );
      const { id: cleanBrId } = (await cleanBrRes.json()) as { id: string };

      const archiveClean = await handleApiRequest(
        api(`/api/tenant/branches/${cleanBrId}`, adminAToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveClean.status).toBe(200);

      // 5. Cannot archive another tenant's branch
      const archiveCross = await handleApiRequest(
        api(`/api/tenant/branches/${tenantB.branchId}`, adminAToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveCross.status).toBe(404);
    } finally {
      db.close?.();
    }
  });

  it('enforces unified non-archived dependency policy (including suspended users) and prevents branch archiving races (A.9 concurrency)', async () => {
    const db = createSqliteAdapter(':memory:');
    const env = { SHIPVERSE_OWNER_PASSCODE: 'OwnerSecret#2026!', SHIPVERSE_ENV: 'test' };
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));

      const ownerRes = await handleApiRequest(
        api('/api/setup/owner', undefined, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
          }),
        }),
        db,
        env,
      );
      const { token: ownerToken } = (await ownerRes.json()) as { token: string };

      const createCo = await handleApiRequest(
        api('/api/platform/tenants', ownerToken, {
          method: 'POST',
          body: JSON.stringify({
            nameAr: 'شركة سباق الأرشفة',
            slug: 'archive-race-co',
            email: 'race@arch.test',
            phone: '0503333333',
            hqCity: 'Riyadh',
            adminName: 'Admin',
            adminEmail: 'admin@race.test',
            adminPassword: 'AlphaPassword!2026',
          }),
        }),
        db,
        env,
      );
      const { tenantId, branchId: hqBranchId } = (await createCo.json()) as {
        tenantId: string;
        branchId: string;
      };

      // Raise plan limits so we can create multiple branches/users/couriers for concurrency checks
      await db.run(
        `UPDATE tenant_subscriptions SET max_branches = 30, max_users = 30, max_couriers = 30 WHERE tenant_id = ?`,
        [tenantId],
      );

      const loginRes = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@race.test', password: 'AlphaPassword!2026' }),
        }),
        db,
        env,
      );
      const { token: adminToken } = (await loginRes.json()) as { token: string };

      // 1. HQ archive is blocked with 409 and denied audit log
      const hqAttempt = await handleApiRequest(
        api(`/api/tenant/branches/${hqBranchId}`, adminToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(hqAttempt.status).toBe(409);
      const hqAudit = await db.first<{ outcome: string; metadata_json: string | null }>(
        `SELECT outcome, metadata_json FROM audit_logs
         WHERE tenant_id = ? AND action = 'branch.archive' AND resource_id = ?
         ORDER BY created_at DESC LIMIT 1`,
        [tenantId, hqBranchId],
      );
      expect(hqAudit?.outcome).toBe('denied');
      expect(hqAudit?.metadata_json ?? '').toContain('headquarters_protected');

      // 2. Suspended user STILL blocks archiving (unified non-archived policy)
      const brSuspRes = await handleApiRequest(
        api('/api/tenant/branches', adminToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'SUSP', nameAr: 'فرع موقوف', city: 'Jeddah' }),
        }),
        db,
        env,
      );
      const { id: brSuspId } = (await brSuspRes.json()) as { id: string };

      const userRes = await handleApiRequest(
        api('/api/tenant/users', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Suspended Staff',
            email: 'susp@race.test',
            password: 'StaffPassword!2026',
            branchId: brSuspId,
            roleCode: 'operations_staff',
          }),
        }),
        db,
        env,
      );
      const { id: suspUserId } = (await userRes.json()) as { id: string };

      const suspendUser = await handleApiRequest(
        api(`/api/tenant/users/${suspUserId}`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: 'Suspended Staff',
            status: 'suspended',
          }),
        }),
        db,
        env,
      );
      expect(suspendUser.status).toBe(200);

      const archiveWithSuspended = await handleApiRequest(
        api(`/api/tenant/branches/${brSuspId}`, adminToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveWithSuspended.status).toBe(409);
      expect(((await archiveWithSuspended.json()) as { error: string }).error).toBe(
        'BRANCH_HAS_USERS',
      );
      const suspAudit = await db.first<{ outcome: string; metadata_json: string | null }>(
        `SELECT outcome, metadata_json FROM audit_logs
         WHERE tenant_id = ? AND action = 'branch.archive' AND resource_id = ?
         ORDER BY created_at DESC LIMIT 1`,
        [tenantId, brSuspId],
      );
      expect(suspAudit?.outcome).toBe('denied');
      expect(suspAudit?.metadata_json ?? '').toContain('branch_has_users');

      // Archiving the suspended user allows archiving the branch without deleting user history
      const archiveUser = await handleApiRequest(
        api(`/api/tenant/users/${suspUserId}`, adminToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveUser.status).toBe(200);

      const archiveAfterUserArchived = await handleApiRequest(
        api(`/api/tenant/branches/${brSuspId}`, adminToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveAfterUserArchived.status).toBe(200);

      const preservedUser = await db.first<{ status: string; deleted_at: string | null }>(
        `SELECT status, deleted_at FROM users WHERE id = ? AND tenant_id = ?`,
        [suspUserId, tenantId],
      );
      expect(preservedUser?.status).toBe('archived');
      expect(preservedUser?.deleted_at).not.toBeNull();

      // 3. Suspended courier also blocks archiving; archiving courier unblocks while preserving row
      const brCurRes = await handleApiRequest(
        api('/api/tenant/branches', adminToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'CSUSP', nameAr: 'فرع مندوب موقوف', city: 'Dammam' }),
        }),
        db,
        env,
      );
      const { id: brCurId } = (await brCurRes.json()) as { id: string };

      const courierRes = await handleApiRequest(
        api('/api/tenant/couriers', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: brCurId,
            code: 'CR55',
            fullName: 'Suspended Courier',
            phone: '0554445556',
            vehicleType: 'van',
          }),
        }),
        db,
        env,
      );
      const { id: courierId } = (await courierRes.json()) as { id: string };

      await handleApiRequest(
        api(`/api/tenant/couriers/${courierId}`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({
            branchId: brCurId,
            fullName: 'Suspended Courier',
            phone: '0554445556',
            vehicleType: 'van',
            status: 'suspended',
          }),
        }),
        db,
        env,
      );

      const archiveWithSuspCourier = await handleApiRequest(
        api(`/api/tenant/branches/${brCurId}`, adminToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveWithSuspCourier.status).toBe(409);
      expect(((await archiveWithSuspCourier.json()) as { error: string }).error).toBe(
        'BRANCH_HAS_COURIERS',
      );

      await handleApiRequest(
        api(`/api/tenant/couriers/${courierId}`, adminToken, { method: 'DELETE' }),
        db,
        env,
      );
      const archiveAfterCourierArchived = await handleApiRequest(
        api(`/api/tenant/branches/${brCurId}`, adminToken, { method: 'DELETE' }),
        db,
        env,
      );
      expect(archiveAfterCourierArchived.status).toBe(200);
      const preservedCourier = await db.first<{ status: string }>(
        `SELECT status FROM couriers WHERE id = ? AND tenant_id = ?`,
        [courierId, tenantId],
      );
      expect(preservedCourier?.status).toBe('archived');

      // 4. Concurrent duplicate archiveBranch requests: exactly 1 succeeds, 4 fail, 1 success audit
      const dupBrRes = await handleApiRequest(
        api('/api/tenant/branches', adminToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'DUP', nameAr: 'فرع متزامن', city: 'Hail' }),
        }),
        db,
        env,
      );
      const { id: dupBrId } = (await dupBrRes.json()) as { id: string };

      const dupResults = await Promise.all(
        Array.from({ length: 5 }, () =>
          handleApiRequest(
            api(`/api/tenant/branches/${dupBrId}`, adminToken, { method: 'DELETE' }),
            db,
            env,
          ),
        ),
      );
      const dupStatuses = dupResults.map((r) => r.status);
      expect(dupStatuses.filter((s) => s === 200).length).toBe(1);
      expect(dupStatuses.filter((s) => s === 404).length).toBe(4);

      const successAudits = await db.first<{ count: number }>(
        `SELECT COUNT(*) AS count FROM audit_logs
         WHERE tenant_id = ? AND action = 'branch.archived' AND resource_id = ? AND outcome = 'success'`,
        [tenantId, dupBrId],
      );
      expect(Number(successAudits?.count ?? 0)).toBe(1);

      // 5. Concurrent archive vs createUser/createCourier race: NEVER leave non-archived child on archived branch
      for (let i = 0; i < 6; i++) {
        const raceBrRes = await handleApiRequest(
          api('/api/tenant/branches', adminToken, {
            method: 'POST',
            body: JSON.stringify({
              code: `RC${i}`,
              nameAr: `فرع سباق ${i}`,
              city: 'Riyadh',
            }),
          }),
          db,
          env,
        );
        const { id: raceBrId } = (await raceBrRes.json()) as { id: string };

        await Promise.all([
          handleApiRequest(
            api(`/api/tenant/branches/${raceBrId}`, adminToken, { method: 'DELETE' }),
            db,
            env,
          ),
          handleApiRequest(
            api('/api/tenant/couriers', adminToken, {
              method: 'POST',
              body: JSON.stringify({
                branchId: raceBrId,
                code: `RCC${i}`,
                fullName: `Race Courier ${i}`,
                phone: `055000001${i}`,
                vehicleType: 'car',
              }),
            }),
            db,
            env,
          ),
          handleApiRequest(
            api('/api/tenant/users', adminToken, {
              method: 'POST',
              body: JSON.stringify({
                fullName: `Race User ${i}`,
                email: `race.user.${i}@race.test`,
                password: 'StaffPassword!2026',
                branchId: raceBrId,
                roleCode: 'operations_staff',
              }),
            }),
            db,
            env,
          ),
        ]);

        const brState = await db.first<{ deleted_at: string | null }>(
          `SELECT deleted_at FROM branches WHERE id = ? AND tenant_id = ?`,
          [raceBrId, tenantId],
        );
        const childUsers = await db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM users
           WHERE tenant_id = ? AND branch_id = ? AND deleted_at IS NULL AND status != 'archived'`,
          [tenantId, raceBrId],
        );
        const childCouriers = await db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM couriers
           WHERE tenant_id = ? AND branch_id = ? AND deleted_at IS NULL AND status != 'archived'`,
          [tenantId, raceBrId],
        );
        const hasChildren =
          Number(childUsers?.count ?? 0) > 0 || Number(childCouriers?.count ?? 0) > 0;
        if (brState?.deleted_at !== null) {
          expect(hasChildren).toBe(false);
        }
      }
    } finally {
      db.close?.();
    }
  });
});
