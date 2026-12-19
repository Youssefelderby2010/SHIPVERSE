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

async function seedOpsFixture() {
  const db = createSqliteAdapter(':memory:');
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
        nameAr: 'سريع للشحن',
        slug: 'saree-ship',
        email: 'ops@saree.test',
        phone: '0500001000',
        hqCity: 'Riyadh',
        adminName: 'Admin',
        adminEmail: 'admin@saree.test',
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
      body: JSON.stringify({ email: 'admin@saree.test', password: 'AdminPassword!2026' }),
    }),
    db,
    ENV,
  );
  const { token: adminToken } = (await adminLogin.json()) as { token: string };

  // Two couriers
  const c1Res = await handleApiRequest(
    api('/api/tenant/couriers', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        branchId: co.branchId,
        code: 'C01',
        fullName: 'Courier One',
        phone: '0501110001',
        vehicleType: 'van',
      }),
    }),
    db,
    ENV,
  );
  const c1 = (await c1Res.json()) as { id: string };

  const c2Res = await handleApiRequest(
    api('/api/tenant/couriers', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        branchId: co.branchId,
        code: 'C02',
        fullName: 'Courier Two',
        phone: '0501110002',
        vehicleType: 'car',
      }),
    }),
    db,
    ENV,
  );
  const c2 = (await c2Res.json()) as { id: string };

  // Linked user accounts for both couriers
  const u1Res = await handleApiRequest(
    api('/api/tenant/users', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Courier One User',
        email: 'c1@saree.test',
        password: 'CourierPassword!2026',
        branchId: co.branchId,
        roleCode: 'courier',
        courierId: c1.id,
      }),
    }),
    db,
    ENV,
  );
  expect(u1Res.status).toBe(201);

  const c1Login = await handleApiRequest(
    api('/api/auth/tenant/login', undefined, {
      method: 'POST',
      body: JSON.stringify({ email: 'c1@saree.test', password: 'CourierPassword!2026' }),
    }),
    db,
    ENV,
  );
  const { token: courier1Token } = (await c1Login.json()) as { token: string };

  // Pricing rule: 20 SAR base + 5 SAR per extra kg above 1kg
  const prRes = await handleApiRequest(
    api('/api/tenant/pricing-rules', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Default Riyadh',
        originCity: 'Riyadh',
        destinationCity: 'Jeddah',
        baseFeeCents: 2000,
        extraKgFeeCents: 500,
        weightIncludedGrams: 1000,
        codFeeCents: 300,
        isDefault: false,
      }),
    }),
    db,
    ENV,
  );
  expect(prRes.status).toBe(201);

  return { db, adminToken, courier1Token, hqBranchId: co.branchId, c1Id: c1.id, c2Id: c2.id };
}

describe('Shipments Lifecycle, Pricing Snapshots, Distribution & Courier Isolation', () => {
  it('computes server-side price snapshot, distributes, transitions safely, and sanitizes public tracking', async () => {
    const { db, adminToken, courier1Token, hqBranchId, c1Id, c2Id } = await seedOpsFixture();
    try {
      // Create shipment (3kg -> 2000 + 2*500 + 300 COD = 3300 cents)
      const s1Res = await handleApiRequest(
        api('/api/tenant/shipments', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: hqBranchId,
            originCity: 'Riyadh',
            recipientName: 'Secret Recipient',
            recipientPhone: '0550000222',
            recipientCity: 'Jeddah',
            recipientAddress: '123 Private Street, Apt 9',
            weightGrams: 3000,
            paymentType: 'cod',
            codAmountCents: 15000,
          }),
        }),
        db,
        ENV,
      );
      expect(s1Res.status).toBe(201);
      const s1 = (await s1Res.json()) as {
        id: string;
        trackingNumber: string;
        totalDueCents: number;
      };
      expect(s1.totalDueCents).toBe(18300);

      const s1Detail = (await (
        await handleApiRequest(api(`/api/tenant/shipments/${s1.id}`, adminToken), db, ENV)
      ).json()) as { shipment: { deliveryFeeCents: number; codFeeCents: number } };
      expect(s1Detail.shipment.deliveryFeeCents).toBe(3000);
      expect(s1Detail.shipment.codFeeCents).toBe(300);

      // Second shipment for distribution + courier isolation check
      const s2Res = await handleApiRequest(
        api('/api/tenant/shipments', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: hqBranchId,
            originCity: 'Riyadh',
            recipientName: 'Recipient 2',
            recipientPhone: '0550000444',
            recipientCity: 'Jeddah',
            recipientAddress: '456 Private Blvd',
            weightGrams: 1000,
            paymentType: 'prepaid',
            codAmountCents: 0,
          }),
        }),
        db,
        ENV,
      );
      expect(s2Res.status).toBe(201);
      const s2 = (await s2Res.json()) as { id: string };

      // Bulk distribute with round_robin
      const distRes = await handleApiRequest(
        api('/api/tenant/shipments/distribute', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            shipmentIds: [s1.id, s2.id],
            strategy: 'round_robin',
            courierIds: [c1Id, c2Id],
          }),
        }),
        db,
        ENV,
      );
      expect(distRes.status).toBe(200);
      const distBody = (await distRes.json()) as { assignedCount: number };
      expect(distBody.assignedCount).toBe(2);

      // Courier 1 can see ONLY their assigned shipment, not Courier 2's
      const c1ListRes = await handleApiRequest(
        api('/api/tenant/shipments', courier1Token),
        db,
        ENV,
      );
      expect(c1ListRes.status).toBe(200);
      const c1List = (await c1ListRes.json()) as {
        shipments: Array<{ id: string; assignedCourierId: string }>;
      };
      expect(c1List.shipments.length).toBe(1);
      expect(c1List.shipments[0].assignedCourierId).toBe(c1Id);

      const otherShipmentId = c1List.shipments[0].id === s1.id ? s2.id : s1.id;
      const ownShipmentId = c1List.shipments[0].id;

      // Courier 1 denied from viewing another courier's shipment or managing pricing
      const otherDetail = await handleApiRequest(
        api(`/api/tenant/shipments/${otherShipmentId}`, courier1Token),
        db,
        ENV,
      );
      expect(otherDetail.status).toBe(404);

      const courierPricing = await handleApiRequest(
        api('/api/tenant/pricing-rules', courier1Token),
        db,
        ENV,
      );
      expect(courierPricing.status).toBe(403);

      // Invalid transition rejected (created/confirmed -> delivered directly)
      const invalidTrans = await handleApiRequest(
        api(`/api/tenant/shipments/${ownShipmentId}/transition`, courier1Token, {
          method: 'POST',
          body: JSON.stringify({ toStatus: 'delivered' }),
        }),
        db,
        ENV,
      );
      expect(invalidTrans.status).toBe(409);

      // Concurrent duplicate transition (confirmed -> picked_up): exactly 1 wins
      const [rA, rB] = await Promise.all([
        handleApiRequest(
          api(`/api/tenant/shipments/${ownShipmentId}/transition`, courier1Token, {
            method: 'POST',
            body: JSON.stringify({ toStatus: 'picked_up' }),
          }),
          db,
          ENV,
        ),
        handleApiRequest(
          api(`/api/tenant/shipments/${ownShipmentId}/transition`, courier1Token, {
            method: 'POST',
            body: JSON.stringify({ toStatus: 'picked_up' }),
          }),
          db,
          ENV,
        ),
      ]);
      expect([rA.status, rB.status].sort()).toEqual([200, 409]);

      // Complete valid lifecycle: picked_up -> out_for_delivery -> delivered
      const outRes = await handleApiRequest(
        api(`/api/tenant/shipments/${ownShipmentId}/transition`, courier1Token, {
          method: 'POST',
          body: JSON.stringify({ toStatus: 'out_for_delivery' }),
        }),
        db,
        ENV,
      );
      expect(outRes.status).toBe(200);

      const delivRes = await handleApiRequest(
        api(`/api/tenant/shipments/${ownShipmentId}/transition`, courier1Token, {
          method: 'POST',
          body: JSON.stringify({ toStatus: 'delivered' }),
        }),
        db,
        ENV,
      );
      expect(delivRes.status).toBe(200);

      // Public tracking must contain zero PII (no phone, full name, or street address)
      const trackRes = await handleApiRequest(
        api(`/api/public/track/${s1.trackingNumber}`),
        db,
        ENV,
      );
      expect(trackRes.status).toBe(200);
      const trackText = await trackRes.text();
      expect(trackText).not.toContain('0550000111');
      expect(trackText).not.toContain('0550000222');
      expect(trackText).not.toContain('Secret Recipient');
      expect(trackText).not.toContain('123 Private Street');
      expect(trackText).toContain('Jeddah');
    } finally {
      db.close?.();
    }
  });
});
