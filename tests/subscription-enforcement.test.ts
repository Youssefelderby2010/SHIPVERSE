import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleApiRequest } from '../src/server/app.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../src/server/db/sqlite.ts';

const ENV = { SHIPVERSE_OWNER_PASSCODE: 'Pass#123456789012', SHIPVERSE_ENV: 'test' };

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

async function setupPlatformAndTenant() {
  const db = createSqliteAdapter(':memory:');
  applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));

  const ownerRes = await handleApiRequest(
    api('/api/setup/owner', undefined, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Platform Owner',
        email: 'owner@shipverse.test',
        password: 'OwnerPassword!2026',
        passcode: ENV.SHIPVERSE_OWNER_PASSCODE,
      }),
    }),
    db,
    ENV,
  );
  const { token: ownerToken } = (await ownerRes.json()) as { token: string };

  const coRes = await handleApiRequest(
    api('/api/platform/tenants', ownerToken, {
      method: 'POST',
      body: JSON.stringify({
        nameAr: 'شركة الاختبار',
        nameEn: 'Test Co',
        slug: 'test-sub-co',
        email: 'info@testsub.test',
        phone: '0501112222',
        hqCity: 'Riyadh',
        adminName: 'Admin One',
        adminEmail: 'admin@testsub.test',
        adminPassword: 'AdminPassword!2026',
        planCode: 'starter',
        billingCycle: 'monthly',
        maxBranches: 3,
        maxUsers: 10,
        maxCouriers: 20,
      }),
    }),
    db,
    ENV,
  );
  expect(coRes.status).toBe(201);
  const co = (await coRes.json()) as { tenantId: string };

  const loginRes = await handleApiRequest(
    api('/api/auth/tenant/login', undefined, {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@testsub.test', password: 'AdminPassword!2026' }),
    }),
    db,
    ENV,
  );
  expect(loginRes.status).toBe(200);
  const { token: tenantToken } = (await loginRes.json()) as { token: string };

  return { db, ownerToken, tenantToken, tenantId: co.tenantId };
}

describe('Subscription Lifecycle Enforcement & A.12 Decoupling', () => {
  it('blocks suspended/cancelled/expired subscriptions while preserving tenant status and data', async () => {
    const { db, ownerToken, tenantToken, tenantId } = await setupPlatformAndTenant();
    try {
      // Seed a branch under active subscription
      const brRes = await handleApiRequest(
        api('/api/tenant/branches', tenantToken, {
          method: 'POST',
          body: JSON.stringify({
            code: 'JED',
            nameAr: 'فرع جدة',
            city: 'Jeddah',
          }),
        }),
        db,
        ENV,
      );
      expect(brRes.status).toBe(201);

      // Suspend subscription only — tenant.status must stay 'active' (A.12)
      const suspendRes = await handleApiRequest(
        api(`/api/platform/subscriptions/${tenantId}`, ownerToken, {
          method: 'PATCH',
          body: JSON.stringify({
            planCode: 'starter',
            billingCycle: 'monthly',
            maxBranches: 3,
            maxUsers: 10,
            maxCouriers: 20,
            status: 'suspended',
          }),
        }),
        db,
        ENV,
      );
      expect(suspendRes.status).toBe(200);

      const tenantRow = await db.first<{ status: string }>(
        `SELECT status FROM tenants WHERE id = ?`,
        [tenantId],
      );
      expect(tenantRow?.status).toBe('active');

      // Existing session revoked after subscription suspension
      const meAfterSuspend = await handleApiRequest(api('/api/auth/me', tenantToken), db, ENV);
      expect(meAfterSuspend.status).toBe(200);
      expect(((await meAfterSuspend.json()) as { authenticated: boolean }).authenticated).toBe(
        false,
      );

      // Re-login blocked
      const reloginSuspended = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@testsub.test', password: 'AdminPassword!2026' }),
        }),
        db,
        ENV,
      );
      expect(reloginSuspended.status).toBe(403);

      // Set expired endsAt while status='active'
      const pastIso = new Date(Date.now() - 86_400_000).toISOString();
      const expireRes = await handleApiRequest(
        api(`/api/platform/subscriptions/${tenantId}`, ownerToken, {
          method: 'PATCH',
          body: JSON.stringify({
            planCode: 'starter',
            billingCycle: 'monthly',
            maxBranches: 3,
            maxUsers: 10,
            maxCouriers: 20,
            status: 'active',
            endsAt: pastIso,
          }),
        }),
        db,
        ENV,
      );
      expect(expireRes.status).toBe(200);

      const reloginExpired = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@testsub.test', password: 'AdminPassword!2026' }),
        }),
        db,
        ENV,
      );
      expect(reloginExpired.status).toBe(403);

      // Renew subscription -> login works again & previous data is intact
      const futureIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
      const renewRes = await handleApiRequest(
        api(`/api/platform/subscriptions/${tenantId}`, ownerToken, {
          method: 'PATCH',
          body: JSON.stringify({
            planCode: 'starter',
            billingCycle: 'monthly',
            maxBranches: 3,
            maxUsers: 10,
            maxCouriers: 20,
            status: 'active',
            endsAt: futureIso,
          }),
        }),
        db,
        ENV,
      );
      expect(renewRes.status).toBe(200);

      const reloginRenewed = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@testsub.test', password: 'AdminPassword!2026' }),
        }),
        db,
        ENV,
      );
      expect(reloginRenewed.status).toBe(200);
      const { token: freshToken } = (await reloginRenewed.json()) as { token: string };

      const branchesRes = await handleApiRequest(api('/api/tenant/branches', freshToken), db, ENV);
      expect(branchesRes.status).toBe(200);
      const { branches } = (await branchesRes.json()) as { branches: Array<{ code: string }> };
      expect(branches.some((b) => b.code === 'JED')).toBe(true);
    } finally {
      db.close?.();
    }
  });
});
