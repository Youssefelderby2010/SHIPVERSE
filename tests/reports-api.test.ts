import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleApiRequest } from '../src/server/app.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../src/server/db/sqlite.ts';
import { csvEscapeCell } from '../src/server/services/reports.ts';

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

describe('Reports API Aggregates & CSV Formula-Injection Protection', () => {
  it('neutralizes spreadsheet formula prefixes in csvEscapeCell', () => {
    expect(csvEscapeCell('=CMD()')).toBe('"\'=CMD()"');
    expect(csvEscapeCell('+1+1')).toBe('"\'+1+1"');
    expect(csvEscapeCell('-2')).toBe('"\'-2"');
    expect(csvEscapeCell('@SUM(A1)')).toBe('"\'@SUM(A1)"');
    expect(csvEscapeCell('Normal, "Text"')).toBe('"Normal, ""Text"""');
  });

  it('computes accurate database-backed report aggregates and exports safe CSV', async () => {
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
            nameAr: 'التقارير',
            slug: 'rep-co',
            email: 'rep@repco.test',
            phone: '0504440000',
            hqCity: 'Riyadh',
            adminName: 'Admin',
            adminEmail: 'admin@repco.test',
            adminPassword: 'AdminPassword!2026',
          }),
        }),
        db,
        ENV,
      );
      const co = (await coRes.json()) as { branchId: string };

      const adminToken = (
        (await (
          await handleApiRequest(
            api('/api/auth/tenant/login', undefined, {
              method: 'POST',
              body: JSON.stringify({ email: 'admin@repco.test', password: 'AdminPassword!2026' }),
            }),
            db,
            ENV,
          )
        ).json()) as { token: string }
      ).token;

      // Seed one shipment with potential formula injection in recipient name
      const sRes = await handleApiRequest(
        api('/api/tenant/shipments', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            branchId: co.branchId,
            originCity: 'Riyadh',
            recipientName: '=HYPERLINK("http://evil.test")',
            recipientPhone: '0551000002',
            recipientCity: 'Jeddah',
            recipientAddress: 'Addr',
            paymentType: 'cod',
            codAmountCents: 5000,
          }),
        }),
        db,
        ENV,
      );
      expect(sRes.status).toBe(201);

      const summaryRes = await handleApiRequest(
        api('/api/tenant/reports/summary', adminToken),
        db,
        ENV,
      );
      expect(summaryRes.status).toBe(200);
      const { summary } = (await summaryRes.json()) as {
        summary: { totals: { shipments: number; codVolumeCents: number } };
      };
      expect(summary.totals.shipments).toBe(1);
      expect(summary.totals.codVolumeCents).toBe(5000);

      const csvRes = await handleApiRequest(
        api('/api/tenant/reports/export/shipments.csv', adminToken),
        db,
        ENV,
      );
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get('Content-Type')).toContain('text/csv');
      const csvText = await csvRes.text();
      expect(csvText).toContain('"\'=HYPERLINK');
    } finally {
      db.close?.();
    }
  });
});
