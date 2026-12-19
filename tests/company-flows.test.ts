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

describe('Company Onboarding, Quotas & Health Endpoint', () => {
  it('returns minimal safe health payload without secrets or DB IDs', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      const res = await handleApiRequest(api('/api/health'), db, {
        SHIPVERSE_OWNER_PASSCODE: 'TopSecretPasscode',
      });
      expect(res.status).toBe(200);
      const body = await res.text();
      expect(JSON.parse(body)).toEqual({ status: 'ok', service: 'shipverse' });
      expect(body).not.toContain('7db0f24d');
      expect(body).not.toContain('TopSecretPasscode');
    } finally {
      db.close?.();
    }
  });

  it('supports self-service registration -> pending review -> approval -> quota enforcement', async () => {
    const db = createSqliteAdapter(':memory:');
    const env = { SHIPVERSE_OWNER_PASSCODE: 'Pass#123456789012', SHIPVERSE_ENV: 'test' };
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));

      const ownerRes = await handleApiRequest(
        api('/api/setup/owner', undefined, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: 'Pass#123456789012',
          }),
        }),
        db,
        env,
      );
      const { token: ownerToken } = (await ownerRes.json()) as { token: string };

      // Self-service registration submitted
      const regRes = await handleApiRequest(
        api('/api/public/register-company', undefined, {
          method: 'POST',
          body: JSON.stringify({
            companyNameAr: 'النقل السريع',
            companyNameEn: 'Fast Transit',
            slug: 'fast-transit',
            adminName: 'Company Admin',
            adminEmail: 'admin@fasttransit.test',
            adminPhone: '0503334444',
            adminPassword: 'TransitPassword!2026',
            city: 'Dammam',
          }),
        }),
        db,
        env,
      );
      expect(regRes.status).toBe(201);
      const regBody = (await regRes.json()) as { id: string; status: string };
      expect(regBody.status).toBe('pending_review');

      // Cannot log in before approval
      const preLogin = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({
            email: 'admin@fasttransit.test',
            password: 'TransitPassword!2026',
          }),
        }),
        db,
        env,
      );
      expect(preLogin.status).toBe(401);

      // Platform owner approves with maxBranches = 2
      const approveRes = await handleApiRequest(
        api(`/api/platform/requests/${regBody.id}/review`, ownerToken, {
          method: 'POST',
          body: JSON.stringify({
            decision: 'approve',
            planCode: 'starter',
            billingCycle: 'monthly',
            maxBranches: 2,
            maxUsers: 5,
            maxCouriers: 10,
          }),
        }),
        db,
        env,
      );
      expect(approveRes.status).toBe(200);

      // Now admin can log in
      const loginRes = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({
            email: 'admin@fasttransit.test',
            password: 'TransitPassword!2026',
          }),
        }),
        db,
        env,
      );
      expect(loginRes.status).toBe(200);
      const { token: adminToken } = (await loginRes.json()) as { token: string };

      // 1 HQ branch exists; adding 1 more succeeds, adding 3rd hits maxBranches=2 limit
      const b2 = await handleApiRequest(
        api('/api/tenant/branches', adminToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'BR2', nameAr: 'فرع الخبر', city: 'Khobar' }),
        }),
        db,
        env,
      );
      expect(b2.status).toBe(201);

      const b3 = await handleApiRequest(
        api('/api/tenant/branches', adminToken, {
          method: 'POST',
          body: JSON.stringify({ code: 'BR3', nameAr: 'فرع الجبيل', city: 'Jubail' }),
        }),
        db,
        env,
      );
      expect(b3.status).toBe(403);
    } finally {
      db.close?.();
    }
  });
});
