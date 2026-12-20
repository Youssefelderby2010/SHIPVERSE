import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleApiRequest } from '../src/server/app.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../src/server/db/sqlite.ts';
import { evaluateSubscriptionAccess } from '../src/server/services/subscription.ts';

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

describe('Subscription Date Validation (SUBSCRIPTION_INVALID_DATES)', () => {
  const NOW = '2026-06-15T12:00:00.000Z';

  it('denies access with SUBSCRIPTION_INVALID_DATES for invalid starts_at', async () => {
    const unitEval = evaluateSubscriptionAccess(
      { status: 'active', startsAt: 'not-a-valid-date', endsAt: '2026-12-31T00:00:00.000Z' },
      NOW,
    );
    expect(unitEval.allowed).toBe(false);
    expect(unitEval.isExpired).toBe(false);
    expect(unitEval.code).toBe('SUBSCRIPTION_INVALID_DATES');

    const emptyEval = evaluateSubscriptionAccess(
      { status: 'active', startsAt: '   ', endsAt: null },
      NOW,
    );
    expect(emptyEval.allowed).toBe(false);
    expect(emptyEval.code).toBe('SUBSCRIPTION_INVALID_DATES');

    const { db, tenantToken, tenantId } = await setupPlatformAndTenant();
    try {
      await db.run(`UPDATE tenant_subscriptions SET starts_at = ? WHERE tenant_id = ?`, [
        'invalid-start',
        tenantId,
      ]);

      const loginRes = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@testsub.test', password: 'AdminPassword!2026' }),
        }),
        db,
        ENV,
      );
      expect(loginRes.status).toBe(403);
      expect(((await loginRes.json()) as { error: string }).error).toBe(
        'SUBSCRIPTION_INVALID_DATES',
      );

      const meRes = await handleApiRequest(api('/api/auth/me', tenantToken), db, ENV);
      expect(meRes.status).toBe(200);
      expect(((await meRes.json()) as { authenticated: boolean }).authenticated).toBe(false);
    } finally {
      db.close?.();
    }
  });

  it('denies access with SUBSCRIPTION_INVALID_DATES for invalid ends_at', async () => {
    const unitEval = evaluateSubscriptionAccess(
      { status: 'active', startsAt: '2026-01-01T00:00:00.000Z', endsAt: 'bad-end-date' },
      NOW,
    );
    expect(unitEval.allowed).toBe(false);
    expect(unitEval.isExpired).toBe(false);
    expect(unitEval.code).toBe('SUBSCRIPTION_INVALID_DATES');

    const emptyEval = evaluateSubscriptionAccess(
      { status: 'active', startsAt: '2026-01-01T00:00:00.000Z', endsAt: '' },
      NOW,
    );
    expect(emptyEval.allowed).toBe(false);
    expect(emptyEval.code).toBe('SUBSCRIPTION_INVALID_DATES');

    const { db, tenantToken, tenantId } = await setupPlatformAndTenant();
    try {
      await db.run(`UPDATE tenant_subscriptions SET ends_at = ? WHERE tenant_id = ?`, [
        '99/99/2026',
        tenantId,
      ]);

      const loginRes = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@testsub.test', password: 'AdminPassword!2026' }),
        }),
        db,
        ENV,
      );
      expect(loginRes.status).toBe(403);
      expect(((await loginRes.json()) as { error: string }).error).toBe(
        'SUBSCRIPTION_INVALID_DATES',
      );

      const meRes = await handleApiRequest(api('/api/auth/me', tenantToken), db, ENV);
      expect(meRes.status).toBe(200);
      expect(((await meRes.json()) as { authenticated: boolean }).authenticated).toBe(false);
    } finally {
      db.close?.();
    }
  });

  it('denies access with SUBSCRIPTION_NOT_STARTED for valid future starts_at', () => {
    const result = evaluateSubscriptionAccess(
      { status: 'active', startsAt: '2026-07-01T00:00:00.000Z', endsAt: '2027-07-01T00:00:00.000Z' },
      NOW,
    );
    expect(result.allowed).toBe(false);
    expect(result.isExpired).toBe(false);
    expect(result.code).toBe('SUBSCRIPTION_NOT_STARTED');
  });

  it('denies access with SUBSCRIPTION_EXPIRED for expired ends_at', () => {
    const result = evaluateSubscriptionAccess(
      { status: 'active', startsAt: '2026-01-01T00:00:00.000Z', endsAt: '2026-06-15T12:00:00.000Z' },
      NOW,
    );
    expect(result.allowed).toBe(false);
    expect(result.isExpired).toBe(true);
    expect(result.code).toBe('SUBSCRIPTION_EXPIRED');
  });

  it('allows access for a valid active subscription (with or without ends_at)', () => {
    const bounded = evaluateSubscriptionAccess(
      { status: 'active', startsAt: '2026-01-01T00:00:00.000Z', endsAt: '2026-12-31T23:59:59.000Z' },
      NOW,
    );
    expect(bounded.allowed).toBe(true);
    expect(bounded.isExpired).toBe(false);
    expect(bounded.code).toBe('OK');

    const openEnded = evaluateSubscriptionAccess(
      { status: 'active', startsAt: '2026-01-01T00:00:00.000Z', endsAt: null },
      NOW,
    );
    expect(openEnded.allowed).toBe(true);
    expect(openEnded.isExpired).toBe(false);
    expect(openEnded.code).toBe('OK');
  });
});
