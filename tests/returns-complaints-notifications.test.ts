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

describe('Returns, Post-Delivery Complaints & Notifications Isolation', () => {
  it('completes return -> marks shipment returned, resolves complaints, and isolates notifications by tenant', async () => {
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

      const co1Res = await handleApiRequest(
        api('/api/platform/tenants', ownerToken, {
          method: 'POST',
          body: JSON.stringify({
            nameAr: 'شركة 1',
            slug: 'rc-co-1',
            email: 'a@rc1.test',
            phone: '0501111111',
            hqCity: 'Riyadh',
            adminName: 'Admin 1',
            adminEmail: 'admin1@rc1.test',
            adminPassword: 'AdminPassword!2026',
          }),
        }),
        db,
        ENV,
      );
      const co1 = (await co1Res.json()) as { branchId: string };

      await handleApiRequest(
        api('/api/platform/tenants', ownerToken, {
          method: 'POST',
          body: JSON.stringify({
            nameAr: 'شركة 2',
            slug: 'rc-co-2',
            email: 'b@rc2.test',
            phone: '0502222222',
            hqCity: 'Jeddah',
            adminName: 'Admin 2',
            adminEmail: 'admin2@rc2.test',
            adminPassword: 'AdminPassword!2026',
          }),
        }),
        db,
        ENV,
      );

      const t1 = (
        (await (
          await handleApiRequest(
            api('/api/auth/tenant/login', undefined, {
              method: 'POST',
              body: JSON.stringify({ email: 'admin1@rc1.test', password: 'AdminPassword!2026' }),
            }),
            db,
            ENV,
          )
        ).json()) as { token: string }
      ).token;

      const t2 = (
        (await (
          await handleApiRequest(
            api('/api/auth/tenant/login', undefined, {
              method: 'POST',
              body: JSON.stringify({ email: 'admin2@rc2.test', password: 'AdminPassword!2026' }),
            }),
            db,
            ENV,
          )
        ).json()) as { token: string }
      ).token;

      // Create shipment & return request
      const sRes = await handleApiRequest(
        api('/api/tenant/shipments', t1, {
          method: 'POST',
          body: JSON.stringify({
            branchId: co1.branchId,
            originCity: 'Riyadh',
            recipientName: 'Customer',
            recipientPhone: '0550000200',
            recipientCity: 'Riyadh',
            recipientAddress: 'Main St',
            paymentType: 'prepaid',
          }),
        }),
        db,
        ENV,
      );
      expect(sRes.status).toBe(201);
      const shipment = (await sRes.json()) as { id: string };

      for (const toStatus of ['picked_up', 'out_for_delivery', 'delivery_failed']) {
        const tr = await handleApiRequest(
          api(`/api/tenant/shipments/${shipment.id}/transition`, t1, {
            method: 'POST',
            body: JSON.stringify(
              toStatus === 'delivery_failed'
                ? { toStatus, failureReason: 'Recipient unavailable' }
                : { toStatus },
            ),
          }),
          db,
          ENV,
        );
        expect(tr.status).toBe(200);
      }

      const retRes = await handleApiRequest(
        api('/api/tenant/returns', t1, {
          method: 'POST',
          body: JSON.stringify({ shipmentId: shipment.id, reason: 'Recipient unavailable' }),
        }),
        db,
        ENV,
      );
      expect(retRes.status).toBe(201);
      const ret = (await retRes.json()) as { id: string };

      // Tenant 2 cannot update Tenant 1's return
      const crossRet = await handleApiRequest(
        api(`/api/tenant/returns/${ret.id}`, t2, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'approved' }),
        }),
        db,
        ENV,
      );
      expect(crossRet.status).toBe(404);

      // Advance return: requested -> approved -> picked_up -> received_at_branch -> completed
      for (const status of ['approved', 'picked_up', 'received_at_branch', 'completed']) {
        const res = await handleApiRequest(
          api(`/api/tenant/returns/${ret.id}`, t1, {
            method: 'PATCH',
            body: JSON.stringify({ status }),
          }),
          db,
          ENV,
        );
        expect(res.status).toBe(200);
      }

      // Shipment should now be marked 'returned'
      const sDetail = await handleApiRequest(
        api(`/api/tenant/shipments/${shipment.id}`, t1),
        db,
        ENV,
      );
      const sBody = (await sDetail.json()) as { shipment: { status: string } };
      expect(sBody.shipment.status).toBe('returned');

      // Complaint lifecycle
      const compRes = await handleApiRequest(
        api('/api/tenant/complaints', t1, {
          method: 'POST',
          body: JSON.stringify({
            shipmentId: shipment.id,
            category: 'delay',
            priority: 'high',
            subject: 'Late delivery',
            description: 'Package delayed by 2 days',
          }),
        }),
        db,
        ENV,
      );
      expect(compRes.status).toBe(201);
      const comp = (await compRes.json()) as { id: string };

      const resolveRes = await handleApiRequest(
        api(`/api/tenant/complaints/${comp.id}`, t1, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'resolved', resolutionNotes: 'Refunded shipping fee' }),
        }),
        db,
        ENV,
      );
      expect(resolveRes.status).toBe(200);

      // Notifications created for tenant 1 only
      const n1Res = await handleApiRequest(api('/api/tenant/notifications', t1), db, ENV);
      const n1 = (await n1Res.json()) as {
        notifications: Array<{ id: string }>;
        unreadCount: number;
      };
      expect(n1.unreadCount).toBeGreaterThanOrEqual(2);

      const n2Res = await handleApiRequest(api('/api/tenant/notifications', t2), db, ENV);
      const n2 = (await n2Res.json()) as {
        notifications: Array<{ id: string }>;
        unreadCount: number;
      };
      expect(n2.unreadCount).toBe(0);

      // Mark all read
      const markAll = await handleApiRequest(
        api('/api/tenant/notifications/read-all', t1, { method: 'POST' }),
        db,
        ENV,
      );
      expect(markAll.status).toBe(200);
      const n1After = (await (
        await handleApiRequest(api('/api/tenant/notifications', t1), db, ENV)
      ).json()) as { unreadCount: number };
      expect(n1After.unreadCount).toBe(0);
    } finally {
      db.close?.();
    }
  });
});
