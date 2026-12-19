import { randomBytes } from 'node:crypto';
import type { DatabaseAdapter } from '../db/types.ts';
import { AppError, isConstraintError } from '../errors.ts';
import { generateId } from '../security/crypto.ts';
import { buildAuditStatement } from './audit.ts';
import { assertPermission, type RequestMeta, type TenantAuthContext } from './auth.ts';
import { buildNotificationStatement } from './notifications.ts';
import type {
  CollectionDTO,
  CollectionPaymentMethod,
  CourierBalanceDTO,
  CourierSettlementDTO,
} from '../../shared/types.ts';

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

function getScopedCourierId(auth: TenantAuthContext): string | null {
  if (auth.role !== 'courier') return null;
  if (!auth.courierId) {
    throw new AppError(
      403,
      'COURIER_PROFILE_UNLINKED',
      'Your courier user account is not linked to a courier profile.',
    );
  }
  return auth.courierId;
}

function generateSettlementRef(): string {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const rand = randomBytes(2).toString('hex').toUpperCase();
  return `STL-${datePart}-${rand}`;
}

export async function listCollections(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  options: { courierId?: string | null; status?: string | null; limit?: number } = {},
): Promise<CollectionDTO[]> {
  assertPermission(auth, 'finance.read');
  const scopedBranchId = getScopedBranchId(auth);
  const scopedCourierId = getScopedCourierId(auth);
  const limit = options.limit ?? 100;

  const whereParts = [`col.tenant_id = ?`];
  const params: Array<string | number> = [auth.tenantId];

  if (scopedCourierId) {
    whereParts.push(`col.courier_id = ?`);
    params.push(scopedCourierId);
  } else if (scopedBranchId) {
    whereParts.push(`col.branch_id = ?`);
    params.push(scopedBranchId);
  }

  if (options.courierId && !scopedCourierId) {
    whereParts.push(`col.courier_id = ?`);
    params.push(options.courierId);
  }
  if (options.status && ['collected', 'settled', 'disputed'].includes(options.status)) {
    whereParts.push(`col.status = ?`);
    params.push(options.status);
  }
  params.push(limit);

  const rows = await db.all<{
    id: string;
    branch_id: string;
    branch_name_ar: string | null;
    shipment_id: string;
    tracking_number: string;
    courier_id: string;
    courier_name: string;
    settlement_id: string | null;
    currency_code: string;
    cod_amount_cents: number;
    delivery_fee_cents: number;
    total_collected_cents: number;
    payment_method: CollectionPaymentMethod;
    status: CollectionDTO['status'];
    notes: string | null;
    collected_at: string;
    settled_at: string | null;
    created_at: string;
  }>(
    `SELECT
       col.id, col.branch_id, b.name_ar AS branch_name_ar, col.shipment_id,
       s.tracking_number, col.courier_id, c.full_name AS courier_name,
       col.settlement_id, col.currency_code, col.cod_amount_cents,
       col.delivery_fee_cents, col.total_collected_cents, col.payment_method,
       col.status, col.notes, col.collected_at, col.settled_at, col.created_at
     FROM collections col
     INNER JOIN branches b ON b.id = col.branch_id AND b.tenant_id = col.tenant_id
     INNER JOIN shipments s ON s.id = col.shipment_id AND s.tenant_id = col.tenant_id
     INNER JOIN couriers c ON c.id = col.courier_id AND c.tenant_id = col.tenant_id
     WHERE ${whereParts.join(' AND ')}
     ORDER BY col.collected_at DESC
     LIMIT ?`,
    params,
  );

  return rows.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    branchNameAr: r.branch_name_ar,
    shipmentId: r.shipment_id,
    trackingNumber: r.tracking_number,
    courierId: r.courier_id,
    courierName: r.courier_name,
    settlementId: r.settlement_id,
    currencyCode: r.currency_code,
    codAmountCents: Number(r.cod_amount_cents),
    deliveryFeeCents: Number(r.delivery_fee_cents),
    totalCollectedCents: Number(r.total_collected_cents),
    paymentMethod: r.payment_method,
    status: r.status,
    notes: r.notes,
    collectedAt: r.collected_at,
    settledAt: r.settled_at,
    createdAt: r.created_at,
  }));
}

/**
 * Records a COD/fee collection atomically using server-side shipment amounts.
 * Prevents double-collection at both application and database levels (UNIQUE tenant_id, shipment_id).
 */
export async function recordCollection(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    shipmentId: string;
    paymentMethod: CollectionPaymentMethod;
    notes?: string;
  },
  meta: RequestMeta,
): Promise<{ id: string; totalCollectedCents: number }> {
  assertPermission(auth, 'finance.collect');
  const scopedBranchId = getScopedBranchId(auth);
  const scopedCourierId = getScopedCourierId(auth);

  const shipment = await db.first<{
    id: string;
    tracking_number: string;
    branch_id: string;
    assigned_courier_id: string | null;
    status: string;
    payment_type: string;
    currency_code: string;
    cod_amount_cents: number;
    delivery_fee_cents: number;
    cod_fee_cents: number;
  }>(
    `SELECT id, tracking_number, branch_id, assigned_courier_id, status, payment_type,
            currency_code, cod_amount_cents, delivery_fee_cents, cod_fee_cents
     FROM shipments WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [input.shipmentId, auth.tenantId],
  );

  if (
    !shipment ||
    (scopedBranchId && shipment.branch_id !== scopedBranchId) ||
    (scopedCourierId && shipment.assigned_courier_id !== scopedCourierId)
  ) {
    throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
  }

  if (shipment.status !== 'delivered') {
    throw new AppError(
      409,
      'SHIPMENT_NOT_DELIVERED',
      'Collections can only be recorded for delivered shipments.',
    );
  }

  if (!shipment.assigned_courier_id) {
    throw new AppError(
      409,
      'NO_COURIER_ASSIGNED',
      'Shipment must have an assigned courier before collection.',
    );
  }

  const codCents = shipment.payment_type === 'cod' ? Number(shipment.cod_amount_cents) : 0;
  const feeCents = Number(shipment.delivery_fee_cents) + Number(shipment.cod_fee_cents);
  const totalCollectedCents = shipment.payment_type === 'cod' ? codCents + feeCents : feeCents;

  const id = generateId('col');
  const now = new Date().toISOString();

  try {
    await db.batch([
      {
        sql: `INSERT INTO collections (
          id, tenant_id, branch_id, shipment_id, courier_id, currency_code,
          cod_amount_cents, delivery_fee_cents, total_collected_cents,
          payment_method, status, collected_by, notes, collected_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'collected', ?, ?, ?, ?, ?)`,
        params: [
          id,
          auth.tenantId,
          shipment.branch_id,
          shipment.id,
          shipment.assigned_courier_id,
          shipment.currency_code,
          codCents,
          feeCents,
          totalCollectedCents,
          input.paymentMethod,
          auth.userId,
          input.notes || null,
          now,
          now,
          now,
        ],
      },
      buildAuditStatement({
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'collection.recorded',
        resourceType: 'collection',
        resourceId: id,
        outcome: 'success',
        metadata: {
          shipmentId: shipment.id,
          trackingNumber: shipment.tracking_number,
          totalCollectedCents,
          paymentMethod: input.paymentMethod,
        },
        ipAddress: meta.ipAddress,
      }),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(
        409,
        'ALREADY_COLLECTED',
        'Collection has already been recorded for this shipment.',
      );
    }
    throw error;
  }

  return { id, totalCollectedCents };
}

export async function listCourierBalances(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<CourierBalanceDTO[]> {
  assertPermission(auth, 'finance.read');
  const scopedBranchId = getScopedBranchId(auth);
  const scopedCourierId = getScopedCourierId(auth);

  const whereParts = [`c.tenant_id = ?`, `c.deleted_at IS NULL`];
  const params: string[] = [auth.tenantId];
  if (scopedCourierId) {
    whereParts.push(`c.id = ?`);
    params.push(scopedCourierId);
  } else if (scopedBranchId) {
    whereParts.push(`c.branch_id = ?`);
    params.push(scopedBranchId);
  }

  const rows = await db.all<{
    courier_id: string;
    courier_code: string;
    courier_name: string;
    branch_name_ar: string | null;
    unsettled_count: number;
    unsettled_cod_cents: number;
    unsettled_fee_cents: number;
    unsettled_total_cents: number;
    settled_total_cents: number;
  }>(
    `SELECT
       c.id AS courier_id, c.code AS courier_code, c.full_name AS courier_name,
       b.name_ar AS branch_name_ar,
       COALESCE(SUM(CASE WHEN col.status = 'collected' THEN 1 ELSE 0 END), 0) AS unsettled_count,
       COALESCE(SUM(CASE WHEN col.status = 'collected' THEN col.cod_amount_cents ELSE 0 END), 0) AS unsettled_cod_cents,
       COALESCE(SUM(CASE WHEN col.status = 'collected' THEN col.delivery_fee_cents ELSE 0 END), 0) AS unsettled_fee_cents,
       COALESCE(SUM(CASE WHEN col.status = 'collected' THEN col.total_collected_cents ELSE 0 END), 0) AS unsettled_total_cents,
       COALESCE(SUM(CASE WHEN col.status = 'settled' THEN col.total_collected_cents ELSE 0 END), 0) AS settled_total_cents
     FROM couriers c
     INNER JOIN branches b ON b.id = c.branch_id AND b.tenant_id = c.tenant_id
     LEFT JOIN collections col ON col.courier_id = c.id AND col.tenant_id = c.tenant_id
     WHERE ${whereParts.join(' AND ')}
     GROUP BY c.id, c.code, c.full_name, b.name_ar
     ORDER BY unsettled_total_cents DESC, c.full_name ASC`,
    params,
  );

  return rows.map((r) => ({
    courierId: r.courier_id,
    courierCode: r.courier_code,
    courierName: r.courier_name,
    branchNameAr: r.branch_name_ar,
    unsettledCount: Number(r.unsettled_count ?? 0),
    unsettledCodCents: Number(r.unsettled_cod_cents ?? 0),
    unsettledFeeCents: Number(r.unsettled_fee_cents ?? 0),
    unsettledTotalCents: Number(r.unsettled_total_cents ?? 0),
    settledTotalCents: Number(r.settled_total_cents ?? 0),
    currencyCode: auth.currencyCode,
  }));
}

export async function listSettlements(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<CourierSettlementDTO[]> {
  assertPermission(auth, 'finance.read');
  const scopedBranchId = getScopedBranchId(auth);
  const scopedCourierId = getScopedCourierId(auth);

  const whereParts = [`st.tenant_id = ?`];
  const params: string[] = [auth.tenantId];
  if (scopedCourierId) {
    whereParts.push(`st.courier_id = ?`);
    params.push(scopedCourierId);
  } else if (scopedBranchId) {
    whereParts.push(`st.branch_id = ?`);
    params.push(scopedBranchId);
  }

  const rows = await db.all<{
    id: string;
    branch_id: string | null;
    courier_id: string;
    courier_name: string;
    reference_code: string;
    currency_code: string;
    collections_count: number;
    total_cod_cents: number;
    total_fee_cents: number;
    net_amount_cents: number;
    status: CourierSettlementDTO['status'];
    notes: string | null;
    settled_at: string;
    created_at: string;
  }>(
    `SELECT st.id, st.branch_id, st.courier_id, c.full_name AS courier_name,
            st.reference_code, st.currency_code, st.collections_count,
            st.total_cod_cents, st.total_fee_cents, st.net_amount_cents,
            st.status, st.notes, st.settled_at, st.created_at
     FROM courier_settlements st
     INNER JOIN couriers c ON c.id = st.courier_id AND c.tenant_id = st.tenant_id
     WHERE ${whereParts.join(' AND ')}
     ORDER BY st.settled_at DESC
     LIMIT 100`,
    params,
  );

  return rows.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    courierId: r.courier_id,
    courierName: r.courier_name,
    referenceCode: r.reference_code,
    currencyCode: r.currency_code,
    collectionsCount: Number(r.collections_count),
    totalCodCents: Number(r.total_cod_cents),
    totalFeeCents: Number(r.total_fee_cents),
    netAmountCents: Number(r.net_amount_cents),
    status: r.status,
    notes: r.notes,
    settledAt: r.settled_at,
    createdAt: r.created_at,
  }));
}

/**
 * Atomic courier settlement batch:
 * Claims ONLY currently-unsettled ('collected') rows with integer minor-unit totals.
 * Prevents double-settlement under concurrent requests using strict `WHERE status = 'collected'` guards.
 */
export async function createCourierSettlement(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    courierId: string;
    collectionIds?: string[];
    notes?: string;
  },
  meta: RequestMeta,
): Promise<{
  id: string;
  referenceCode: string;
  collectionsCount: number;
  netAmountCents: number;
}> {
  assertPermission(auth, 'finance.settle');
  const scopedBranchId = getScopedBranchId(auth);

  const courier = await db.first<{ id: string; branch_id: string; full_name: string }>(
    `SELECT id, branch_id, full_name FROM couriers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [input.courierId, auth.tenantId],
  );
  if (!courier || (scopedBranchId && courier.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'COURIER_NOT_FOUND', 'Courier not found in your scope.');
  }

  const filterSql =
    input.collectionIds && input.collectionIds.length > 0
      ? `AND id IN (${input.collectionIds.map(() => '?').join(',')})`
      : '';
  const filterParams =
    input.collectionIds && input.collectionIds.length > 0 ? input.collectionIds : [];

  const branchFilterSql = scopedBranchId ? 'AND branch_id = ?' : '';
  const branchFilterParams = scopedBranchId ? [scopedBranchId] : [];

  const rows = await db.all<{
    id: string;
    cod_amount_cents: number;
    delivery_fee_cents: number;
    total_collected_cents: number;
  }>(
    `SELECT id, cod_amount_cents, delivery_fee_cents, total_collected_cents
     FROM collections
     WHERE tenant_id = ? AND courier_id = ? ${branchFilterSql} AND status = 'collected' AND settlement_id IS NULL
     ${filterSql}`,
    [auth.tenantId, courier.id, ...branchFilterParams, ...filterParams],
  );

  if (rows.length === 0) {
    throw new AppError(
      409,
      'NO_UNSETTLED_COLLECTIONS',
      'No unsettled collections available for this courier.',
    );
  }

  const totalCodCents = rows.reduce((sum, r) => sum + Number(r.cod_amount_cents), 0);
  const totalFeeCents = rows.reduce((sum, r) => sum + Number(r.delivery_fee_cents), 0);
  const netAmountCents = rows.reduce((sum, r) => sum + Number(r.total_collected_cents), 0);
  const settlementId = generateId('stl');
  const referenceCode = generateSettlementRef();
  const now = new Date().toISOString();

  const claimedIds = rows.map((r) => r.id);
  const stmts: Array<{ sql: string; params: ReadonlyArray<string | number | null> }> = [
    {
      sql: `INSERT INTO courier_settlements (
        id, tenant_id, branch_id, courier_id, reference_code, currency_code,
        collections_count, total_cod_cents, total_fee_cents, net_amount_cents,
        status, notes, settled_by, settled_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'settled', ?, ?, ?, ?, ?)`,
      params: [
        settlementId,
        auth.tenantId,
        courier.branch_id,
        courier.id,
        referenceCode,
        auth.currencyCode,
        rows.length,
        totalCodCents,
        totalFeeCents,
        netAmountCents,
        input.notes || null,
        auth.userId,
        now,
        now,
        now,
      ],
    },
    {
      sql: `UPDATE collections
            SET status = 'settled', settlement_id = ?, settled_at = ?, updated_at = ?
            WHERE tenant_id = ? AND courier_id = ? ${branchFilterSql} AND status = 'collected' AND settlement_id IS NULL
              AND id IN (${claimedIds.map(() => '?').join(',')})`,
      params: [
        settlementId,
        now,
        now,
        auth.tenantId,
        courier.id,
        ...branchFilterParams,
        ...claimedIds,
      ],
    },
    buildNotificationStatement({
      tenantId: auth.tenantId,
      courierId: courier.id,
      type: 'settlement_completed',
      titleAr: 'تم اعتماد تسوية مالية',
      titleEn: 'Settlement completed',
      bodyAr: `المرجع: ${referenceCode} — ${rows.length} تحصيلات`,
      bodyEn: `Ref: ${referenceCode} — ${rows.length} collections`,
      entityType: 'settlement',
      entityId: settlementId,
    }),
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'settlement.created',
      resourceType: 'settlement',
      resourceId: settlementId,
      outcome: 'success',
      metadata: {
        courierId: courier.id,
        referenceCode,
        collectionsCount: rows.length,
        netAmountCents,
      },
      ipAddress: meta.ipAddress,
    }),
  ];

  const results = await db.batch(stmts);
  const claimedCount = results[1]?.changes ?? 0;

  if (claimedCount !== rows.length) {
    // Roll back by reconciling or fail hard cleanly — in D1 batch, we can reconcile exact count atomically
    await db.batch([
      {
        sql: `UPDATE courier_settlements
              SET collections_count = (SELECT COUNT(*) FROM collections WHERE tenant_id = ? AND settlement_id = ?),
                  total_cod_cents = COALESCE((SELECT SUM(cod_amount_cents) FROM collections WHERE tenant_id = ? AND settlement_id = ?), 0),
                  total_fee_cents = COALESCE((SELECT SUM(delivery_fee_cents) FROM collections WHERE tenant_id = ? AND settlement_id = ?), 0),
                  net_amount_cents = COALESCE((SELECT SUM(total_collected_cents) FROM collections WHERE tenant_id = ? AND settlement_id = ?), 0),
                  status = CASE WHEN (SELECT COUNT(*) FROM collections WHERE tenant_id = ? AND settlement_id = ?) = 0 THEN 'cancelled' ELSE 'settled' END
              WHERE id = ? AND tenant_id = ?`,
        params: [
          auth.tenantId,
          settlementId,
          auth.tenantId,
          settlementId,
          auth.tenantId,
          settlementId,
          auth.tenantId,
          settlementId,
          auth.tenantId,
          settlementId,
          settlementId,
          auth.tenantId,
        ],
      },
    ]);
    if (claimedCount === 0) {
      throw new AppError(
        409,
        'SETTLEMENT_CONFLICT',
        'These collections were already settled by another request.',
      );
    }
  }

  return { id: settlementId, referenceCode, collectionsCount: claimedCount, netAmountCents };
}
