import type { DatabaseAdapter } from '../db/types.ts';
import { AppError } from '../errors.ts';
import { assertPermission, type TenantAuthContext } from './auth.ts';
import type { ReportsSummaryDTO, ShipmentStatus } from '../../shared/types.ts';

function getScopedBranchId(auth: TenantAuthContext): string | null {
  if (auth.role !== 'branch_manager') return null;
  if (!auth.branchId) {
    throw new AppError(
      403,
      'BRANCH_SCOPE_REQUIRED',
      'Branch manager account must be assigned to a branch.',
    );
  }
  return auth.branchId;
}

/** Prevents spreadsheet formula injection when exporting CSV files. */
export function csvEscapeCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function getReportsSummary(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  options: { fromDate?: string | null; toDate?: string | null } = {},
): Promise<ReportsSummaryDTO> {
  assertPermission(auth, 'reports.read');
  const scopedBranchId = getScopedBranchId(auth);

  const shipmentWhere = [`s.tenant_id = ?`, `s.deleted_at IS NULL`];
  const shipmentParams: string[] = [auth.tenantId];
  if (scopedBranchId) {
    shipmentWhere.push(`s.branch_id = ?`);
    shipmentParams.push(scopedBranchId);
  }
  if (options.fromDate && /^\d{4}-\d{2}-\d{2}/.test(options.fromDate)) {
    shipmentWhere.push(`s.created_at >= ?`);
    shipmentParams.push(options.fromDate.slice(0, 10));
  }
  if (options.toDate && /^\d{4}-\d{2}-\d{2}/.test(options.toDate)) {
    shipmentWhere.push(`s.created_at <= ?`);
    shipmentParams.push(`${options.toDate.slice(0, 10)}T23:59:59.999Z`);
  }

  const colWhere = [`col.tenant_id = ?`];
  const colParams: string[] = [auth.tenantId];
  if (scopedBranchId) {
    colWhere.push(`col.branch_id = ?`);
    colParams.push(scopedBranchId);
  }

  const [
    statusRows,
    finRow,
    colTotalsRow,
    branchRows,
    courierRows,
    dailyRows,
    openComplaintsRow,
    pendingReturnsRow,
  ] = await Promise.all([
    db.all<{ status: ShipmentStatus; count: number }>(
      `SELECT s.status, COUNT(*) AS count
         FROM shipments s
         WHERE ${shipmentWhere.join(' AND ')}
         GROUP BY s.status`,
      shipmentParams,
    ),
    db.first<{ cod_cents: number; fee_cents: number }>(
      `SELECT
           COALESCE(SUM(CASE WHEN s.payment_type = 'cod' AND s.status != 'cancelled' THEN s.cod_amount_cents ELSE 0 END), 0) AS cod_cents,
           COALESCE(SUM(CASE WHEN s.status != 'cancelled' THEN s.delivery_fee_cents + s.cod_fee_cents ELSE 0 END), 0) AS fee_cents
         FROM shipments s
         WHERE ${shipmentWhere.join(' AND ')}`,
      shipmentParams,
    ),
    db.first<{ collected_cents: number; unsettled_cents: number; settled_cents: number }>(
      `SELECT
           COALESCE(SUM(col.total_collected_cents), 0) AS collected_cents,
           COALESCE(SUM(CASE WHEN col.status = 'collected' THEN col.total_collected_cents ELSE 0 END), 0) AS unsettled_cents,
           COALESCE(SUM(CASE WHEN col.status = 'settled' THEN col.total_collected_cents ELSE 0 END), 0) AS settled_cents
         FROM collections col
         WHERE ${colWhere.join(' AND ')}`,
      colParams,
    ),
    db.all<{
      branch_id: string;
      branch_name_ar: string;
      total_shipments: number;
      delivered_shipments: number;
      failed_shipments: number;
      cod_cents: number;
      fees_cents: number;
    }>(
      `SELECT b.id AS branch_id, b.name_ar AS branch_name_ar,
                COUNT(s.id) AS total_shipments,
                COALESCE(SUM(CASE WHEN s.status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered_shipments,
                COALESCE(SUM(CASE WHEN s.status = 'delivery_failed' THEN 1 ELSE 0 END), 0) AS failed_shipments,
                COALESCE(SUM(CASE WHEN s.payment_type = 'cod' AND s.status != 'cancelled' THEN s.cod_amount_cents ELSE 0 END), 0) AS cod_cents,
                COALESCE(SUM(CASE WHEN s.status != 'cancelled' THEN s.delivery_fee_cents + s.cod_fee_cents ELSE 0 END), 0) AS fees_cents
         FROM branches b
         LEFT JOIN shipments s ON s.branch_id = b.id AND s.tenant_id = b.tenant_id AND s.deleted_at IS NULL
         WHERE b.tenant_id = ? AND b.deleted_at IS NULL ${scopedBranchId ? 'AND b.id = ?' : ''}
         GROUP BY b.id, b.name_ar
         ORDER BY total_shipments DESC`,
      scopedBranchId ? [auth.tenantId, scopedBranchId] : [auth.tenantId],
    ),
    db.all<{
      courier_id: string;
      courier_name: string;
      assigned_shipments: number;
      delivered_shipments: number;
      failed_shipments: number;
      unsettled_cents: number;
      settled_cents: number;
    }>(
      `SELECT c.id AS courier_id, c.full_name AS courier_name,
                (SELECT COUNT(*) FROM shipments s WHERE s.tenant_id = c.tenant_id AND s.assigned_courier_id = c.id ${scopedBranchId ? 'AND s.branch_id = ?' : ''} AND s.deleted_at IS NULL) AS assigned_shipments,
                (SELECT COUNT(*) FROM shipments s WHERE s.tenant_id = c.tenant_id AND s.assigned_courier_id = c.id ${scopedBranchId ? 'AND s.branch_id = ?' : ''} AND s.status = 'delivered' AND s.deleted_at IS NULL) AS delivered_shipments,
                (SELECT COUNT(*) FROM shipments s WHERE s.tenant_id = c.tenant_id AND s.assigned_courier_id = c.id ${scopedBranchId ? 'AND s.branch_id = ?' : ''} AND s.status = 'delivery_failed' AND s.deleted_at IS NULL) AS failed_shipments,
                (SELECT COALESCE(SUM(col.total_collected_cents), 0) FROM collections col WHERE col.tenant_id = c.tenant_id AND col.courier_id = c.id ${scopedBranchId ? 'AND col.branch_id = ?' : ''} AND col.status = 'collected') AS unsettled_cents,
                (SELECT COALESCE(SUM(col.total_collected_cents), 0) FROM collections col WHERE col.tenant_id = c.tenant_id AND col.courier_id = c.id ${scopedBranchId ? 'AND col.branch_id = ?' : ''} AND col.status = 'settled') AS settled_cents
         FROM couriers c
         WHERE c.tenant_id = ? AND c.deleted_at IS NULL ${scopedBranchId ? 'AND c.branch_id = ?' : ''}
         ORDER BY delivered_shipments DESC, c.full_name ASC`,
      scopedBranchId
        ? [
            scopedBranchId,
            scopedBranchId,
            scopedBranchId,
            scopedBranchId,
            scopedBranchId,
            auth.tenantId,
            scopedBranchId,
          ]
        : [auth.tenantId],
    ),
    db.all<{ date: string; created: number; delivered: number }>(
      `SELECT substr(s.created_at, 1, 10) AS date,
                COUNT(*) AS created,
                COALESCE(SUM(CASE WHEN s.status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered
         FROM shipments s
         WHERE ${shipmentWhere.join(' AND ')}
         GROUP BY substr(s.created_at, 1, 10)
         ORDER BY date DESC
         LIMIT 14`,
      shipmentParams,
    ),
    db.first<{ count: number }>(
      `SELECT COUNT(*) AS count FROM complaints
         WHERE tenant_id = ? AND status IN ('open', 'investigating') ${scopedBranchId ? 'AND branch_id = ?' : ''}`,
      scopedBranchId ? [auth.tenantId, scopedBranchId] : [auth.tenantId],
    ),
    db.first<{ count: number }>(
      `SELECT COUNT(*) AS count FROM shipment_returns
         WHERE tenant_id = ? AND status IN ('requested', 'approved', 'picked_up', 'received_at_branch') ${scopedBranchId ? 'AND branch_id = ?' : ''}`,
      scopedBranchId ? [auth.tenantId, scopedBranchId] : [auth.tenantId],
    ),
  ]);

  const byStatusMap = new Map<ShipmentStatus, number>();
  let totalShipments = 0;
  for (const r of statusRows) {
    const n = Number(r.count ?? 0);
    byStatusMap.set(r.status, n);
    totalShipments += n;
  }

  const delivered = byStatusMap.get('delivered') ?? 0;
  const failed = byStatusMap.get('delivery_failed') ?? 0;
  const returned = byStatusMap.get('returned') ?? 0;
  const cancelled = byStatusMap.get('cancelled') ?? 0;
  const inProgress = Math.max(0, totalShipments - delivered - failed - returned - cancelled);
  const completedPool = delivered + failed + returned;
  const deliveryRatePct = completedPool > 0 ? Math.round((delivered / completedPool) * 100) : 0;

  return {
    currencyCode: auth.currencyCode,
    totals: {
      shipments: totalShipments,
      delivered,
      inProgress,
      failed,
      returned,
      cancelled,
      deliveryRatePct,
      codVolumeCents: Number(finRow?.cod_cents ?? 0),
      deliveryFeesCents: Number(finRow?.fee_cents ?? 0),
      collectedCents: Number(colTotalsRow?.collected_cents ?? 0),
      unsettledCents: Number(colTotalsRow?.unsettled_cents ?? 0),
      settledCents: Number(colTotalsRow?.settled_cents ?? 0),
      openComplaints: Number(openComplaintsRow?.count ?? 0),
      pendingReturns: Number(pendingReturnsRow?.count ?? 0),
    },
    byStatus: statusRows.map((r) => ({ status: r.status, count: Number(r.count ?? 0) })),
    byBranch: branchRows.map((b) => ({
      branchId: b.branch_id,
      branchNameAr: b.branch_name_ar,
      totalShipments: Number(b.total_shipments ?? 0),
      deliveredShipments: Number(b.delivered_shipments ?? 0),
      failedShipments: Number(b.failed_shipments ?? 0),
      codCents: Number(b.cod_cents ?? 0),
      feesCents: Number(b.fees_cents ?? 0),
    })),
    byCourier: courierRows.map((c) => ({
      courierId: c.courier_id,
      courierName: c.courier_name,
      assignedShipments: Number(c.assigned_shipments ?? 0),
      deliveredShipments: Number(c.delivered_shipments ?? 0),
      failedShipments: Number(c.failed_shipments ?? 0),
      unsettledCents: Number(c.unsettled_cents ?? 0),
      settledCents: Number(c.settled_cents ?? 0),
    })),
    dailyVolume: dailyRows.reverse().map((d) => ({
      date: d.date,
      created: Number(d.created ?? 0),
      delivered: Number(d.delivered ?? 0),
    })),
  };
}

export async function exportShipmentsCsv(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<string> {
  assertPermission(auth, 'reports.read');
  const scopedBranchId = getScopedBranchId(auth);

  const rows = await db.all<{
    tracking_number: string;
    status: string;
    origin_city: string;
    recipient_name: string;
    recipient_city: string;
    payment_type: string;
    cod_amount_cents: number;
    delivery_fee_cents: number;
    total_due_cents: number;
    currency_code: string;
    created_at: string;
    delivered_at: string | null;
  }>(
    `SELECT tracking_number, status, origin_city, recipient_name, recipient_city,
            payment_type, cod_amount_cents, delivery_fee_cents, total_due_cents,
            currency_code, created_at, delivered_at
     FROM shipments
     WHERE tenant_id = ? AND deleted_at IS NULL ${scopedBranchId ? 'AND branch_id = ?' : ''}
     ORDER BY created_at DESC
     LIMIT 2000`,
    scopedBranchId ? [auth.tenantId, scopedBranchId] : [auth.tenantId],
  );

  const header = [
    'tracking_number',
    'status',
    'origin_city',
    'recipient_name',
    'recipient_city',
    'payment_type',
    'cod_amount',
    'delivery_fee',
    'total_due',
    'currency',
    'created_at',
    'delivered_at',
  ]
    .map(csvEscapeCell)
    .join(',');

  const lines = rows.map((r) =>
    [
      r.tracking_number,
      r.status,
      r.origin_city,
      r.recipient_name,
      r.recipient_city,
      r.payment_type,
      (Number(r.cod_amount_cents) / 100).toFixed(2),
      (Number(r.delivery_fee_cents) / 100).toFixed(2),
      (Number(r.total_due_cents) / 100).toFixed(2),
      r.currency_code,
      r.created_at,
      r.delivered_at ?? '',
    ]
      .map(csvEscapeCell)
      .join(','),
  );

  return [header, ...lines].join('\r\n');
}
