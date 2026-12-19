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

describe('Finance Consistency — Integer Minor Units, COD Collections & Atomic Settlements', () => {
  it('prevents double collection and double settlement under concurrency and computes exact balances', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));

      const ownerRes = await handleApiRequest(
        api('/api/setup/owner', undefined, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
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
            nameAr: 'المالية',
            slug: 'fin-co',
            email: 'fin@finco.test',
            phone: '0502220000',
            hqCity: 'Riyadh',
            adminName: 'Admin',
            adminEmail: 'admin@finco.test',
            adminPassword: 'AdminPassword!2026',
          }),
        }),
        db,
        ENV,
      );
      const co = (await coRes.json()) as { tenantId: string; branchId: string };

      const adminLogin = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@finco.test', password: 'AdminPassword!2026' }),
        }),
        db,
        ENV,
      );
      const { token: adminToken } = (await adminLogin.json()) as { token: string };

      const courierRes = await handleApiRequest(
        api('/api/tenant/couriers', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: co.branchId,
            code: 'CF1',
            fullName: 'Finance Courier',
            phone: '0509998888',
            vehicleType: 'car',
          }),
        }),
        db,
        ENV,
      );
      const courier = (await courierRes.json()) as { id: string };

      const sRes = await handleApiRequest(
        api('/api/tenant/shipments', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: co.branchId,
            originCity: 'Riyadh',
            recipientName: 'Buyer A',
            recipientPhone: '0553334444',
            recipientCity: 'Riyadh',
            recipientAddress: 'Street 1',
            weightGrams: 1000,
            paymentType: 'cod',
            codAmountCents: 12550,
          }),
        }),
        db,
        ENV,
      );
      expect(sRes.status).toBe(201);
      const shipment = (await sRes.json()) as { id: string };

      await handleApiRequest(
        api(`/api/tenant/shipments/${shipment.id}/assign`, adminToken, {
          method: 'POST',
          body: JSON.stringify({ courierId: courier.id }),
        }),
        db,
        ENV,
      );
      for (const toStatus of ['picked_up', 'out_for_delivery', 'delivered']) {
        const res = await handleApiRequest(
          api(`/api/tenant/shipments/${shipment.id}/transition`, adminToken, {
            method: 'POST',
            body: JSON.stringify({ toStatus }),
          }),
          db,
          ENV,
        );
        expect(res.status).toBe(200);
      }

      // Concurrent COD collection attempts -> exactly 1 succeeds
      const [colA, colB] = await Promise.all([
        handleApiRequest(
          api('/api/tenant/collections', adminToken, {
            method: 'POST',
            body: JSON.stringify({ shipmentId: shipment.id, paymentMethod: 'cash' }),
          }),
          db,
          ENV,
        ),
        handleApiRequest(
          api('/api/tenant/collections', adminToken, {
            method: 'POST',
            body: JSON.stringify({ shipmentId: shipment.id, paymentMethod: 'cash' }),
          }),
          db,
          ENV,
        ),
      ]);
      expect([colA.status, colB.status].sort()).toEqual([201, 409]);

      // Verify courier balance is exact integer minor units
      const balRes = await handleApiRequest(
        api('/api/tenant/finance/balances', adminToken),
        db,
        ENV,
      );
      expect(balRes.status).toBe(200);
      const { balances } = (await balRes.json()) as {
        balances: Array<{ courierId: string; unsettledTotalCents: number; unsettledCount: number }>;
      };
      const row = balances.find((b) => b.courierId === courier.id);
      expect(row?.unsettledTotalCents).toBe(12550);
      expect(row?.unsettledCount).toBe(1);

      // Concurrent settlement attempts -> exactly 1 succeeds
      const [setA, setB] = await Promise.all([
        handleApiRequest(
          api('/api/tenant/settlements', adminToken, {
            method: 'POST',
            body: JSON.stringify({ courierId: courier.id, notes: 'Cash handoff' }),
          }),
          db,
          ENV,
        ),
        handleApiRequest(
          api('/api/tenant/settlements', adminToken, {
            method: 'POST',
            body: JSON.stringify({ courierId: courier.id, notes: 'Cash handoff dup' }),
          }),
          db,
          ENV,
        ),
      ]);
      expect([setA.status, setB.status].sort()).toEqual([201, 409]);

      // Balance drops to 0 after settlement
      const balAfterRes = await handleApiRequest(
        api('/api/tenant/finance/balances', adminToken),
        db,
        ENV,
      );
      const { balances: afterBalances } = (await balAfterRes.json()) as {
        balances: Array<{ courierId: string; unsettledTotalCents: number }>;
      };
      expect(afterBalances.find((b) => b.courierId === courier.id)?.unsettledTotalCents ?? 0).toBe(
        0,
      );
    } finally {
      db.close?.();
    }
  });
});
