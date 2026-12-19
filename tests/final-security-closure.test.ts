import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleApiRequest } from '../src/server/app.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../src/server/db/sqlite.ts';

const ENV = { SHIPVERSE_OWNER_PASSCODE: 'StrongPass#2026!XYZ', SHIPVERSE_ENV: 'test' };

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

async function seedWorld() {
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

  const coARes = await handleApiRequest(
    api('/api/platform/tenants', ownerToken, {
      method: 'POST',
      body: JSON.stringify({
        nameAr: 'شركة ألف الأمنية',
        slug: 'sec-alpha',
        email: 'a@sec.test',
        phone: '0501110001',
        hqCity: 'Riyadh',
        adminName: 'Admin A',
        adminEmail: 'admin.a@sec.test',
        adminPassword: 'AdminPassword!2026',
        maxBranches: 10,
        maxUsers: 20,
        maxCouriers: 20,
      }),
    }),
    db,
    ENV,
  );
  const coA = (await coARes.json()) as { tenantId: string; branchId: string };

  const coBRes = await handleApiRequest(
    api('/api/platform/tenants', ownerToken, {
      method: 'POST',
      body: JSON.stringify({
        nameAr: 'شركة باء الأمنية',
        slug: 'sec-beta',
        email: 'b@sec.test',
        phone: '0502220002',
        hqCity: 'Jeddah',
        adminName: 'Admin B',
        adminEmail: 'admin.b@sec.test',
        adminPassword: 'AdminPassword!2026',
      }),
    }),
    db,
    ENV,
  );
  const coB = (await coBRes.json()) as { tenantId: string; branchId: string };

  const loginToken = async (email: string, password: string) => {
    const res = await handleApiRequest(
      api('/api/auth/tenant/login', undefined, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }),
      db,
      ENV,
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { token: string }).token;
  };

  const adminAToken = await loginToken('admin.a@sec.test', 'AdminPassword!2026');
  const adminBToken = await loginToken('admin.b@sec.test', 'AdminPassword!2026');

  // Create Branch 2 in Tenant A
  const br2Res = await handleApiRequest(
    api('/api/tenant/branches', adminAToken, {
      method: 'POST',
      body: JSON.stringify({ code: 'BR2', nameAr: 'فرع جدة', city: 'Jeddah' }),
    }),
    db,
    ENV,
  );
  const { id: br2Id } = (await br2Res.json()) as { id: string };

  // Create branch_manager for HQ (Branch 1)
  const mgrRes = await handleApiRequest(
    api('/api/tenant/users', adminAToken, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'HQ Manager',
        email: 'mgr1@sec.test',
        password: 'ManagerPassword!2026',
        branchId: coA.branchId,
        roleCode: 'branch_manager',
      }),
    }),
    db,
    ENV,
  );
  const { id: mgr1Id } = (await mgrRes.json()) as { id: string };
  const mgr1Token = await loginToken('mgr1@sec.test', 'ManagerPassword!2026');

  // Create user in Branch 2
  const user2Res = await handleApiRequest(
    api('/api/tenant/users', adminAToken, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Branch 2 User',
        email: 'u2@sec.test',
        password: 'UserPassword!2026',
        branchId: br2Id,
        roleCode: 'operations_staff',
      }),
    }),
    db,
    ENV,
  );
  const { id: user2Id } = (await user2Res.json()) as { id: string };

  return {
    db,
    ownerToken,
    coA,
    coB,
    br2Id,
    adminAToken,
    adminBToken,
    mgr1Id,
    mgr1Token,
    user2Id,
    loginToken,
  };
}

describe('Final Security Closure — Comprehensive Verification', () => {
  it('enforces branch isolation on merchants (archive/update/shipment_count), complaints (ownership & assignee), reports, and courier settlements after reassignment', async () => {
    const w = await seedWorld();
    try {
      const { db, coA, coB, br2Id, adminAToken, adminBToken, mgr1Token, user2Id } = w;

      // Create global merchant, Branch 1 merchant, Branch 2 merchant, and Tenant B customer
      const mGlobalRes = await handleApiRequest(
        api('/api/tenant/merchants', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: null,
            code: 'MG01',
            name: 'Global Merchant',
            phone: '0500001001',
            city: 'Riyadh',
          }),
        }),
        db,
        ENV,
      );
      const { id: mGlobalId } = (await mGlobalRes.json()) as { id: string };

      const m1Res = await handleApiRequest(
        api('/api/tenant/merchants', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: coA.branchId,
            code: 'MB01',
            name: 'Branch 1 Merchant',
            phone: '0500001002',
            city: 'Riyadh',
          }),
        }),
        db,
        ENV,
      );
      const { id: m1Id } = (await m1Res.json()) as { id: string };

      const m2Res = await handleApiRequest(
        api('/api/tenant/merchants', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: br2Id,
            code: 'MB02',
            name: 'Branch 2 Merchant',
            phone: '0500001003',
            city: 'Jeddah',
          }),
        }),
        db,
        ENV,
      );
      const { id: m2Id } = (await m2Res.json()) as { id: string };

      const custBRes = await handleApiRequest(
        api('/api/tenant/customers', adminBToken, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Tenant B Customer',
            phone: '0599990001',
            city: 'Jeddah',
          }),
        }),
        db,
        ENV,
      );
      const { id: custBId } = (await custBRes.json()) as { id: string };

      // 1. branch_manager cannot archive Branch 2 merchant or global merchant
      const archB2 = await handleApiRequest(
        api(`/api/tenant/merchants/${m2Id}`, mgr1Token, { method: 'DELETE' }),
        db,
        ENV,
      );
      expect(archB2.status).toBe(404);

      const archGlobal = await handleApiRequest(
        api(`/api/tenant/merchants/${mGlobalId}`, mgr1Token, { method: 'DELETE' }),
        db,
        ENV,
      );
      expect(archGlobal.status).toBe(404);

      // 2. branch_manager cannot update global merchant
      const updGlobal = await handleApiRequest(
        api(`/api/tenant/merchants/${mGlobalId}`, mgr1Token, {
          method: 'PATCH',
          body: JSON.stringify({
            name: 'Hijacked Global',
            phone: '0500001001',
            city: 'Riyadh',
          }),
        }),
        db,
        ENV,
      );
      expect(updGlobal.status).toBe(404);

      // 3. branch_manager CAN update own Branch 1 merchant
      const updOwn = await handleApiRequest(
        api(`/api/tenant/merchants/${m1Id}`, mgr1Token, {
          method: 'PATCH',
          body: JSON.stringify({
            name: 'Updated Branch 1 Merchant',
            phone: '0500001002',
            city: 'Riyadh',
          }),
        }),
        db,
        ENV,
      );
      expect(updOwn.status).toBe(200);

      // 4. Shipment linked to Branch 2 merchant by Branch 1 manager must fail
      const crossMerShipment = await handleApiRequest(
        api('/api/tenant/shipments', mgr1Token, {
          method: 'POST',
          body: JSON.stringify({
            branchId: coA.branchId,
            merchantId: m2Id,
            originCity: 'Riyadh',
            recipientName: 'Rec',
            recipientPhone: '0551112233',
            recipientCity: 'Riyadh',
            recipientAddress: 'Addr',
            paymentType: 'cod',
            codAmountCents: 10000,
          }),
        }),
        db,
        ENV,
      );
      expect(crossMerShipment.status).toBe(404);

      // 5. Global merchant shipment counts for Branch 1 manager exclude Branch 2 shipments
      const s1Res = await handleApiRequest(
        api('/api/tenant/shipments', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: coA.branchId,
            merchantId: mGlobalId,
            originCity: 'Riyadh',
            recipientName: 'R1',
            recipientPhone: '0551110001',
            recipientCity: 'Riyadh',
            recipientAddress: 'Addr 1',
            paymentType: 'cod',
            codAmountCents: 10000,
          }),
        }),
        db,
        ENV,
      );
      expect(s1Res.status).toBe(201);

      const s2Res = await handleApiRequest(
        api('/api/tenant/shipments', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: br2Id,
            merchantId: mGlobalId,
            originCity: 'Jeddah',
            recipientName: 'R2',
            recipientPhone: '0551110002',
            recipientCity: 'Jeddah',
            recipientAddress: 'Addr 2',
            paymentType: 'cod',
            codAmountCents: 20000,
          }),
        }),
        db,
        ENV,
      );
      const { id: s2Id } = (await s2Res.json()) as { id: string };

      const mgrMerchants = (await (
        await handleApiRequest(api('/api/tenant/merchants', mgr1Token), db, ENV)
      ).json()) as { merchants: Array<{ id: string; shipmentCount: number }> };
      const globalForMgr = mgrMerchants.merchants.find((m) => m.id === mGlobalId);
      expect(globalForMgr?.shipmentCount).toBe(1);

      // 6. Complaints: cross-tenant customerId, cross-branch merchantId, cross-branch branchId, and cross-branch assignedTo are rejected
      const badCustCmp = await handleApiRequest(
        api('/api/tenant/complaints', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            customerId: custBId,
            category: 'other',
            priority: 'normal',
            subject: 'Cross tenant',
            description: 'Must be rejected cleanly',
          }),
        }),
        db,
        ENV,
      );
      expect(badCustCmp.status).toBe(404);

      const badMerCmp = await handleApiRequest(
        api('/api/tenant/complaints', mgr1Token, {
          method: 'POST',
          body: JSON.stringify({
            merchantId: m2Id,
            category: 'other',
            priority: 'normal',
            subject: 'Cross branch merchant',
            description: 'Must be rejected cleanly',
          }),
        }),
        db,
        ENV,
      );
      expect(badMerCmp.status).toBe(404);

      const badBrCmp = await handleApiRequest(
        api('/api/tenant/complaints', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: coB.branchId,
            category: 'other',
            priority: 'normal',
            subject: 'Cross tenant branch',
            description: 'Must be rejected cleanly',
          }),
        }),
        db,
        ENV,
      );
      expect(badBrCmp.status).toBe(404);

      // Company-wide (branch_id NULL) complaint is hidden from branch_manager and cannot be modified by branch_manager
      const globalCmpRes = await handleApiRequest(
        api('/api/tenant/complaints', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            category: 'delay',
            priority: 'normal',
            subject: 'HQ Global Ticket',
            description: 'Unassigned branch complaint',
          }),
        }),
        db,
        ENV,
      );
      const { id: globalCmpId } = (await globalCmpRes.json()) as { id: string };

      const mgrCmpList = (await (
        await handleApiRequest(api('/api/tenant/complaints', mgr1Token), db, ENV)
      ).json()) as { complaints: Array<{ id: string }> };
      expect(mgrCmpList.complaints.some((c) => c.id === globalCmpId)).toBe(false);

      const mgrOverview = (await (
        await handleApiRequest(api('/api/tenant/overview', mgr1Token), db, ENV)
      ).json()) as { counts: { openComplaints: number } };
      expect(mgrOverview.counts.openComplaints).toBe(0);

      const mgrUpdGlobalCmp = await handleApiRequest(
        api(`/api/tenant/complaints/${globalCmpId}`, mgr1Token, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'investigating' }),
        }),
        db,
        ENV,
      );
      expect(mgrUpdGlobalCmp.status).toBe(404);

      // Own branch complaint created by mgr1 cannot be assigned to Branch 2 user
      const ownCmpRes = await handleApiRequest(
        api('/api/tenant/complaints', mgr1Token, {
          method: 'POST',
          body: JSON.stringify({
            category: 'delay',
            priority: 'normal',
            subject: 'Branch 1 Ticket',
            description: 'Scoped to branch 1',
          }),
        }),
        db,
        ENV,
      );
      expect(ownCmpRes.status).toBe(201);
      const { id: ownCmpId } = (await ownCmpRes.json()) as { id: string };

      const badAssignee = await handleApiRequest(
        api(`/api/tenant/complaints/${ownCmpId}`, mgr1Token, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'investigating', assignedTo: user2Id }),
        }),
        db,
        ENV,
      );
      expect(badAssignee.status).toBe(404);

      // 7. Reassigned courier: Branch 1 manager reports & settlements MUST NOT include Branch 2 shipments/collections
      const curRes = await handleApiRequest(
        api('/api/tenant/couriers', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: br2Id,
            code: 'MOV1',
            fullName: 'Moving Courier',
            phone: '0557778888',
            vehicleType: 'van',
          }),
        }),
        db,
        ENV,
      );
      const { id: courierId } = (await curRes.json()) as { id: string };

      // Assign Branch 2 shipment to courier, deliver & collect COD in Branch 2
      expect(
        (
          await handleApiRequest(
            api(`/api/tenant/shipments/${s2Id}/assign`, adminAToken, {
              method: 'POST',
              body: JSON.stringify({ courierId }),
            }),
            db,
            ENV,
          )
        ).status,
      ).toBe(200);

      for (const toStatus of ['picked_up', 'out_for_delivery', 'delivered']) {
        const res = await handleApiRequest(
          api(`/api/tenant/shipments/${s2Id}/transition`, adminAToken, {
            method: 'POST',
            body: JSON.stringify(
              toStatus === 'delivered' ? { toStatus, recordCollection: true } : { toStatus },
            ),
          }),
          db,
          ENV,
        );
        expect(res.status).toBe(200);
      }

      // Now reassign courier to Branch 1
      expect(
        (
          await handleApiRequest(
            api(`/api/tenant/couriers/${courierId}`, adminAToken, {
              method: 'PATCH',
              body: JSON.stringify({
                branchId: coA.branchId,
                fullName: 'Moving Courier',
                phone: '0557778888',
                vehicleType: 'van',
              }),
            }),
            db,
            ENV,
          )
        ).status,
      ).toBe(200);

      // Branch 1 manager report for that courier MUST show 0 shipments & 0 unsettled cents from Branch 2
      const mgrReport = (await (
        await handleApiRequest(api('/api/tenant/reports/summary', mgr1Token), db, ENV)
      ).json()) as {
        summary: {
          byCourier: Array<{
            courierId: string;
            assignedShipments: number;
            deliveredShipments: number;
            unsettledCents: number;
          }>;
        };
      };
      const curRow = mgrReport.summary.byCourier.find((c) => c.courierId === courierId);
      expect(curRow?.assignedShipments).toBe(0);
      expect(curRow?.deliveredShipments).toBe(0);
      expect(curRow?.unsettledCents).toBe(0);

      // Branch 1 manager trying to settle that courier MUST get 409 NO_UNSETTLED_COLLECTIONS
      const crossSettle = await handleApiRequest(
        api('/api/tenant/settlements', mgr1Token, {
          method: 'POST',
          body: JSON.stringify({ courierId }),
        }),
        db,
        ENV,
      );
      expect(crossSettle.status).toBe(409);
    } finally {
      w.db.close?.();
    }
  });

  it('blocks courier from pricing quote endpoint, enforces subscription starts_at on login and existing sessions, and rejects spoofed cf-connecting-ip when not on Workers', async () => {
    const w = await seedWorld();
    try {
      const { db, coA, adminAToken, loginToken } = w;

      // Create courier + linked user
      const curRes = await handleApiRequest(
        api('/api/tenant/couriers', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: coA.branchId,
            code: 'QCUR',
            fullName: 'Quote Tester',
            phone: '0552223333',
            vehicleType: 'car',
          }),
        }),
        db,
        ENV,
      );
      const { id: curId } = (await curRes.json()) as { id: string };

      const uRes = await handleApiRequest(
        api('/api/tenant/users', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Quote Courier User',
            email: 'qcur@sec.test',
            password: 'CourierPassword!2026',
            branchId: coA.branchId,
            roleCode: 'courier',
            courierId: curId,
          }),
        }),
        db,
        ENV,
      );
      expect(uRes.status).toBe(201);
      const courierToken = await loginToken('qcur@sec.test', 'CourierPassword!2026');

      // Courier MUST get 403 on pricing quote endpoint
      const courierQuote = await handleApiRequest(
        api('/api/tenant/pricing-rules/quote', courierToken, {
          method: 'POST',
          body: JSON.stringify({
            originCity: 'Riyadh',
            destinationCity: 'Jeddah',
            weightGrams: 1000,
            paymentType: 'cod',
            codAmountCents: 10000,
          }),
        }),
        db,
        ENV,
      );
      expect(courierQuote.status).toBe(403);

      // Admin CAN call pricing quote endpoint
      const adminQuote = await handleApiRequest(
        api('/api/tenant/pricing-rules/quote', adminAToken, {
          method: 'POST',
          body: JSON.stringify({
            originCity: 'Riyadh',
            destinationCity: 'Jeddah',
            weightGrams: 1000,
            paymentType: 'cod',
            codAmountCents: 10000,
          }),
        }),
        db,
        ENV,
      );
      expect(adminQuote.status).toBe(200);

      // Future-dated starts_at MUST block BOTH old sessions AND fresh logins while keeping data intact
      const futureStart = new Date(Date.now() + 7 * 86_400_000).toISOString();
      await db.run(`UPDATE tenant_subscriptions SET starts_at = ? WHERE tenant_id = ?`, [
        futureStart,
        coA.tenantId,
      ]);

      const oldSessionRes = await handleApiRequest(
        api('/api/tenant/overview', adminAToken),
        db,
        ENV,
      );
      expect(oldSessionRes.status).toBe(401);

      const loginBeforeStart = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          body: JSON.stringify({ email: 'admin.a@sec.test', password: 'AdminPassword!2026' }),
        }),
        db,
        ENV,
      );
      expect(loginBeforeStart.status).toBe(403);
      expect(((await loginBeforeStart.json()) as { error: string }).error).toBe(
        'SUBSCRIPTION_NOT_STARTED',
      );

      // Spoofed cf-connecting-ip MUST be ignored when trustCfConnectingIp is not enabled
      for (let i = 0; i < 10; i++) {
        await handleApiRequest(
          api('/api/auth/tenant/login', undefined, {
            method: 'POST',
            headers: { 'cf-connecting-ip': `203.0.113.${i}` },
            body: JSON.stringify({ email: `no${i}@sec.test`, password: 'WrongPassword!123' }),
          }),
          db,
          ENV,
          { trustedClientIp: '127.0.0.1', trustCfConnectingIp: false },
        );
      }
      const blocked = await handleApiRequest(
        api('/api/auth/tenant/login', undefined, {
          method: 'POST',
          headers: { 'cf-connecting-ip': '198.51.100.77' },
          body: JSON.stringify({ email: 'fresh@sec.test', password: 'WrongPassword!123' }),
        }),
        db,
        ENV,
        { trustedClientIp: '127.0.0.1', trustCfConnectingIp: false },
      );
      expect(blocked.status).toBe(429);

      // Verify migrations 0001-0004 pass PRAGMA foreign_key_check cleanly
      const fkViolations = db.raw.prepare('PRAGMA foreign_key_check').all();
      expect(fkViolations).toEqual([]);
    } finally {
      w.db.close?.();
    }
  });
});
