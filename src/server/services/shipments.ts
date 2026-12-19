import { randomBytes } from 'node:crypto';
import type { DatabaseAdapter } from '../db/types.ts';
import { AppError, isConstraintError } from '../errors.ts';
import { generateId } from '../security/crypto.ts';
import { buildAuditStatement } from './audit.ts';
import { assertPermission, type RequestMeta, type TenantAuthContext } from './auth.ts';
import { buildNotificationStatement } from './notifications.ts';
import { calculateShipmentQuote } from './pricing.ts';
import {
  COURIER_ALLOWED_SHIPMENT_TRANSITIONS,
  SHIPMENT_TRANSITIONS,
  type CollectionPaymentMethod,
  type PublicTrackingDTO,
  type ShipmentDTO,
  type ShipmentEventDTO,
  type ShipmentPaymentType,
  type ShipmentStatus,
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

function generateTrackingNumber(): string {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const rand = randomBytes(3).toString('hex').toUpperCase();
  return `SV-${datePart}-${rand}`;
}

export async function listShipments(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  options: {
    status?: string | null;
    branchId?: string | null;
    courierId?: string | null;
    merchantId?: string | null;
    search?: string | null;
    limit?: number;
    offset?: number;
  } = {},
): Promise<ShipmentDTO[]> {
  assertPermission(auth, 'shipments.read');
  const scopedBranchId = getScopedBranchId(auth);
  const scopedCourierId = getScopedCourierId(auth);
  const limit = options.limit ?? 80;
  const offset = options.offset ?? 0;

  const whereParts = [`s.tenant_id = ?`, `s.deleted_at IS NULL`];
  const params: Array<string | number> = [auth.tenantId];

  if (scopedCourierId) {
    whereParts.push(`s.assigned_courier_id = ?`);
    params.push(scopedCourierId);
  } else if (scopedBranchId) {
    whereParts.push(`s.branch_id = ?`);
    params.push(scopedBranchId);
  } else if (options.branchId) {
    whereParts.push(`s.branch_id = ?`);
    params.push(options.branchId);
  }

  if (options.courierId && !scopedCourierId) {
    if (options.courierId === 'unassigned') {
      whereParts.push(`s.assigned_courier_id IS NULL`);
    } else {
      whereParts.push(`s.assigned_courier_id = ?`);
      params.push(options.courierId);
    }
  }

  if (options.merchantId) {
    whereParts.push(`s.merchant_id = ?`);
    params.push(options.merchantId);
  }

  if (options.status && options.status in SHIPMENT_TRANSITIONS) {
    whereParts.push(`s.status = ?`);
    params.push(options.status);
  }

  if (options.search?.trim()) {
    const pattern = `%${options.search.trim().toLowerCase()}%`;
    whereParts.push(
      `(LOWER(s.tracking_number) LIKE ? OR LOWER(s.recipient_name) LIKE ? OR LOWER(s.recipient_phone) LIKE ? OR LOWER(s.recipient_city) LIKE ? OR LOWER(COALESCE(s.external_ref, '')) LIKE ?)`,
    );
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  params.push(limit, offset);

  const rows = await db.all<{
    id: string;
    tracking_number: string;
    branch_id: string;
    branch_name_ar: string | null;
    merchant_id: string | null;
    merchant_name: string | null;
    customer_id: string | null;
    assigned_courier_id: string | null;
    assigned_courier_name: string | null;
    pricing_rule_id: string | null;
    recipient_name: string;
    recipient_phone: string;
    recipient_city: string;
    recipient_address: string;
    origin_city: string;
    weight_grams: number;
    pieces: number;
    payment_type: ShipmentPaymentType;
    currency_code: string;
    delivery_fee_cents: number;
    cod_amount_cents: number;
    cod_fee_cents: number;
    return_fee_cents: number;
    total_due_cents: number;
    status: ShipmentStatus;
    failure_reason: string | null;
    delivery_notes: string | null;
    external_ref: string | null;
    collection_status: ShipmentDTO['collectionStatus'];
    assigned_at: string | null;
    picked_up_at: string | null;
    delivered_at: string | null;
    cancelled_at: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       s.id, s.tracking_number, s.branch_id, b.name_ar AS branch_name_ar,
       s.merchant_id, m.name AS merchant_name, s.customer_id,
       s.assigned_courier_id, c.full_name AS assigned_courier_name,
       s.pricing_rule_id, s.recipient_name, s.recipient_phone,
       s.recipient_city, s.recipient_address, s.origin_city,
       s.weight_grams, s.pieces, s.payment_type, s.currency_code,
       s.delivery_fee_cents, s.cod_amount_cents, s.cod_fee_cents,
       s.return_fee_cents, s.total_due_cents, s.status,
       s.failure_reason, s.delivery_notes, s.external_ref,
       col.status AS collection_status,
       s.assigned_at, s.picked_up_at, s.delivered_at, s.cancelled_at,
       s.created_at, s.updated_at
     FROM shipments s
     INNER JOIN branches b ON b.id = s.branch_id AND b.tenant_id = s.tenant_id
     LEFT JOIN merchants m ON m.id = s.merchant_id AND m.tenant_id = s.tenant_id
     LEFT JOIN couriers c ON c.id = s.assigned_courier_id AND c.tenant_id = s.tenant_id
     LEFT JOIN collections col ON col.shipment_id = s.id AND col.tenant_id = s.tenant_id
     WHERE ${whereParts.join(' AND ')}
     ORDER BY s.created_at DESC
     LIMIT ? OFFSET ?`,
    params,
  );

  return rows.map((r) => ({
    id: r.id,
    trackingNumber: r.tracking_number,
    branchId: r.branch_id,
    branchNameAr: r.branch_name_ar,
    merchantId: r.merchant_id,
    merchantName: r.merchant_name,
    customerId: r.customer_id,
    assignedCourierId: r.assigned_courier_id,
    assignedCourierName: r.assigned_courier_name,
    pricingRuleId: r.pricing_rule_id,
    recipientName: r.recipient_name,
    recipientPhone: r.recipient_phone,
    recipientCity: r.recipient_city,
    recipientAddress: r.recipient_address,
    originCity: r.origin_city,
    weightGrams: Number(r.weight_grams),
    pieces: Number(r.pieces),
    paymentType: r.payment_type,
    currencyCode: r.currency_code,
    deliveryFeeCents: Number(r.delivery_fee_cents),
    codAmountCents: Number(r.cod_amount_cents),
    codFeeCents: Number(r.cod_fee_cents),
    returnFeeCents: Number(r.return_fee_cents),
    totalDueCents: Number(r.total_due_cents),
    status: r.status,
    failureReason: r.failure_reason,
    deliveryNotes: r.delivery_notes,
    externalRef: r.external_ref,
    hasCollection: r.collection_status !== null,
    collectionStatus: r.collection_status,
    assignedAt: r.assigned_at,
    pickedUpAt: r.picked_up_at,
    deliveredAt: r.delivered_at,
    cancelledAt: r.cancelled_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function getShipmentDetail(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  shipmentId: string,
): Promise<{ shipment: ShipmentDTO; events: ShipmentEventDTO[] }> {
  assertPermission(auth, 'shipments.read');
  const scopedBranchId = getScopedBranchId(auth);
  const scopedCourierId = getScopedCourierId(auth);

  const row = await db.first<{
    id: string;
    tracking_number: string;
    branch_id: string;
    branch_name_ar: string | null;
    merchant_id: string | null;
    merchant_name: string | null;
    customer_id: string | null;
    assigned_courier_id: string | null;
    assigned_courier_name: string | null;
    pricing_rule_id: string | null;
    recipient_name: string;
    recipient_phone: string;
    recipient_city: string;
    recipient_address: string;
    origin_city: string;
    weight_grams: number;
    pieces: number;
    payment_type: ShipmentPaymentType;
    currency_code: string;
    delivery_fee_cents: number;
    cod_amount_cents: number;
    cod_fee_cents: number;
    return_fee_cents: number;
    total_due_cents: number;
    status: ShipmentStatus;
    failure_reason: string | null;
    delivery_notes: string | null;
    external_ref: string | null;
    collection_status: ShipmentDTO['collectionStatus'];
    assigned_at: string | null;
    picked_up_at: string | null;
    delivered_at: string | null;
    cancelled_at: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       s.id, s.tracking_number, s.branch_id, b.name_ar AS branch_name_ar,
       s.merchant_id, m.name AS merchant_name, s.customer_id,
       s.assigned_courier_id, c.full_name AS assigned_courier_name,
       s.pricing_rule_id, s.recipient_name, s.recipient_phone,
       s.recipient_city, s.recipient_address, s.origin_city,
       s.weight_grams, s.pieces, s.payment_type, s.currency_code,
       s.delivery_fee_cents, s.cod_amount_cents, s.cod_fee_cents,
       s.return_fee_cents, s.total_due_cents, s.status,
       s.failure_reason, s.delivery_notes, s.external_ref,
       col.status AS collection_status,
       s.assigned_at, s.picked_up_at, s.delivered_at, s.cancelled_at,
       s.created_at, s.updated_at
     FROM shipments s
     INNER JOIN branches b ON b.id = s.branch_id AND b.tenant_id = s.tenant_id
     LEFT JOIN merchants m ON m.id = s.merchant_id AND m.tenant_id = s.tenant_id
     LEFT JOIN couriers c ON c.id = s.assigned_courier_id AND c.tenant_id = s.tenant_id
     LEFT JOIN collections col ON col.shipment_id = s.id AND col.tenant_id = s.tenant_id
     WHERE s.id = ? AND s.tenant_id = ? AND s.deleted_at IS NULL`,
    [shipmentId, auth.tenantId],
  );

  if (
    !row ||
    (scopedBranchId && row.branch_id !== scopedBranchId) ||
    (scopedCourierId && row.assigned_courier_id !== scopedCourierId)
  ) {
    throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
  }

  const eventsRows = await db.all<{
    id: string;
    shipment_id: string;
    event_type: string;
    status_from: string | null;
    status_to: string | null;
    location_city: string | null;
    actor_type: ShipmentEventDTO['actorType'];
    actor_name: string | null;
    note: string | null;
    is_public: number;
    created_at: string;
  }>(
    `SELECT id, shipment_id, event_type, status_from, status_to, location_city,
            actor_type, actor_name, note, is_public, created_at
     FROM shipment_events
     WHERE tenant_id = ? AND shipment_id = ?
     ORDER BY created_at ASC`,
    [auth.tenantId, shipmentId],
  );

  return {
    shipment: {
      id: row.id,
      trackingNumber: row.tracking_number,
      branchId: row.branch_id,
      branchNameAr: row.branch_name_ar,
      merchantId: row.merchant_id,
      merchantName: row.merchant_name,
      customerId: row.customer_id,
      assignedCourierId: row.assigned_courier_id,
      assignedCourierName: row.assigned_courier_name,
      pricingRuleId: row.pricing_rule_id,
      recipientName: row.recipient_name,
      recipientPhone: row.recipient_phone,
      recipientCity: row.recipient_city,
      recipientAddress: row.recipient_address,
      originCity: row.origin_city,
      weightGrams: Number(row.weight_grams),
      pieces: Number(row.pieces),
      paymentType: row.payment_type,
      currencyCode: row.currency_code,
      deliveryFeeCents: Number(row.delivery_fee_cents),
      codAmountCents: Number(row.cod_amount_cents),
      codFeeCents: Number(row.cod_fee_cents),
      returnFeeCents: Number(row.return_fee_cents),
      totalDueCents: Number(row.total_due_cents),
      status: row.status,
      failureReason: row.failure_reason,
      deliveryNotes: row.delivery_notes,
      externalRef: row.external_ref,
      hasCollection: row.collection_status !== null,
      collectionStatus: row.collection_status,
      assignedAt: row.assigned_at,
      pickedUpAt: row.picked_up_at,
      deliveredAt: row.delivered_at,
      cancelledAt: row.cancelled_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
    events: eventsRows.map((e) => ({
      id: e.id,
      shipmentId: e.shipment_id,
      eventType: e.event_type,
      statusFrom: e.status_from,
      statusTo: e.status_to,
      locationCity: e.location_city,
      actorType: e.actor_type,
      actorName: e.actor_name,
      note: e.note,
      isPublic: e.is_public === 1,
      createdAt: e.created_at,
    })),
  };
}

export async function createShipment(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    branchId: string;
    merchantId?: string | null;
    customerId?: string | null;
    recipientName: string;
    recipientPhone: string;
    recipientCity: string;
    recipientAddress: string;
    originCity: string;
    weightGrams: number;
    pieces: number;
    paymentType: ShipmentPaymentType;
    codAmountCents: number;
    deliveryNotes?: string;
    externalRef?: string;
    assignedCourierId?: string | null;
  },
  meta: RequestMeta,
): Promise<{ id: string; trackingNumber: string; totalDueCents: number }> {
  assertPermission(auth, 'shipments.write');
  const scopedBranchId = getScopedBranchId(auth);
  if (scopedBranchId && input.branchId !== scopedBranchId) {
    throw new AppError(
      403,
      'BRANCH_ACCESS_DENIED',
      'You can only create shipments for your assigned branch.',
    );
  }

  const branch = await db.first<{ id: string }>(
    `SELECT id FROM branches WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'`,
    [input.branchId, auth.tenantId],
  );
  if (!branch) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
  }

  const merchantId = input.merchantId || null;
  if (merchantId) {
    const merchant = await db.first<{ id: string; branch_id: string | null }>(
      `SELECT id, branch_id FROM merchants WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      [merchantId, auth.tenantId],
    );
    if (
      !merchant ||
      (scopedBranchId && merchant.branch_id !== null && merchant.branch_id !== scopedBranchId)
    ) {
      throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found in your company.');
    }
  }

  const customerId = input.customerId || null;
  if (customerId) {
    const customer = await db.first<{ id: string }>(
      `SELECT id FROM customers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      [customerId, auth.tenantId],
    );
    if (!customer) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found in your company.');
    }
  }

  const assignedCourierId = input.assignedCourierId || null;
  if (assignedCourierId) {
    const courier = await db.first<{ id: string; branch_id: string }>(
      `SELECT id, branch_id FROM couriers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status = 'active'`,
      [assignedCourierId, auth.tenantId],
    );
    if (!courier || (scopedBranchId && courier.branch_id !== scopedBranchId)) {
      throw new AppError(404, 'COURIER_NOT_FOUND', 'Active courier not found in your company.');
    }
  }

  // Authoritative server-side pricing snapshot (prevents client price tampering)
  const quote = await calculateShipmentQuote(db, auth.tenantId, auth.currencyCode, {
    originCity: input.originCity,
    destinationCity: input.recipientCity,
    weightGrams: input.weightGrams,
    paymentType: input.paymentType,
    codAmountCents: input.codAmountCents,
  });

  const id = generateId('shp');
  const trackingNumber = generateTrackingNumber();
  const now = new Date().toISOString();

  const stmts: Array<{ sql: string; params: ReadonlyArray<string | number | null> }> = [
    {
      sql: `INSERT INTO shipments (
        id, tenant_id, tracking_number, branch_id, merchant_id, customer_id,
        assigned_courier_id, pricing_rule_id, recipient_name, recipient_phone,
        recipient_city, recipient_address, origin_city, weight_grams, pieces,
        payment_type, currency_code, delivery_fee_cents, cod_amount_cents,
        cod_fee_cents, return_fee_cents, total_due_cents, status,
        delivery_notes, external_ref, created_by, assigned_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, ?, ?, ?, ?, ?)`,
      params: [
        id,
        auth.tenantId,
        trackingNumber,
        input.branchId,
        merchantId,
        customerId,
        assignedCourierId,
        quote.pricingRuleId,
        input.recipientName,
        input.recipientPhone,
        input.recipientCity,
        input.recipientAddress,
        input.originCity,
        input.weightGrams,
        input.pieces,
        input.paymentType,
        quote.currencyCode,
        quote.deliveryFeeCents,
        quote.codAmountCents,
        quote.codFeeCents,
        quote.returnFeeCents,
        quote.totalDueCents,
        input.deliveryNotes || null,
        input.externalRef || null,
        auth.userId,
        assignedCourierId ? now : null,
        now,
        now,
      ],
    },
    {
      sql: `INSERT INTO shipment_events (
        id, tenant_id, shipment_id, event_type, status_from, status_to,
        location_city, actor_type, actor_id, actor_name, note, is_public, created_at
      ) VALUES (?, ?, ?, 'shipment_created', NULL, 'created', ?, 'tenant', ?, ?, ?, 1, ?)`,
      params: [
        generateId('evt'),
        auth.tenantId,
        id,
        input.originCity,
        auth.userId,
        auth.fullName,
        input.deliveryNotes || null,
        now,
      ],
    },
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'shipment.created',
      resourceType: 'shipment',
      resourceId: id,
      outcome: 'success',
      metadata: {
        trackingNumber,
        branchId: input.branchId,
        paymentType: input.paymentType,
        totalDueCents: quote.totalDueCents,
      },
      ipAddress: meta.ipAddress,
    }),
  ];

  if (assignedCourierId) {
    stmts.push({
      sql: `INSERT INTO shipment_events (
        id, tenant_id, shipment_id, event_type, status_from, status_to,
        location_city, actor_type, actor_id, actor_name, note, is_public, created_at
      ) VALUES (?, ?, ?, 'courier_assigned', 'created', 'created', ?, 'tenant', ?, ?, NULL, 0, ?)`,
      params: [
        generateId('evt'),
        auth.tenantId,
        id,
        input.originCity,
        auth.userId,
        auth.fullName,
        now,
      ],
    });
    stmts.push(
      buildNotificationStatement({
        tenantId: auth.tenantId,
        courierId: assignedCourierId,
        type: 'shipment_assigned',
        titleAr: 'تم إسناد شحنة جديدة لك',
        titleEn: 'New shipment assigned',
        bodyAr: `رقم التتبع: ${trackingNumber} — ${input.recipientCity}`,
        bodyEn: `Tracking: ${trackingNumber} — ${input.recipientCity}`,
        entityType: 'shipment',
        entityId: id,
      }),
    );
  }

  try {
    await db.batch(stmts);
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(
        409,
        'SHIPMENT_CONFLICT',
        'Unable to create shipment due to duplicate reference.',
      );
    }
    throw error;
  }

  return { id, trackingNumber, totalDueCents: quote.totalDueCents };
}

export async function assignShipmentToCourier(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  shipmentId: string,
  courierId: string,
  note: string | undefined,
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'shipments.write');
  const scopedBranchId = getScopedBranchId(auth);

  const shipment = await db.first<{
    id: string;
    tracking_number: string;
    branch_id: string;
    status: ShipmentStatus;
    recipient_city: string;
  }>(
    `SELECT id, tracking_number, branch_id, status, recipient_city
     FROM shipments WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [shipmentId, auth.tenantId],
  );
  if (!shipment || (scopedBranchId && shipment.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
  }
  if (['delivered', 'returned', 'cancelled'].includes(shipment.status)) {
    throw new AppError(409, 'SHIPMENT_FINALIZED', 'Cannot reassign a finalized shipment.');
  }

  const courier = await db.first<{ id: string; branch_id: string; full_name: string }>(
    `SELECT id, branch_id, full_name FROM couriers
     WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status = 'active'`,
    [courierId, auth.tenantId],
  );
  if (!courier || (scopedBranchId && courier.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'COURIER_NOT_FOUND', 'Active courier not found in your scope.');
  }

  const now = new Date().toISOString();
  const assignGuard = `EXISTS (
    SELECT 1 FROM shipments
    WHERE id = ? AND tenant_id = ? AND assigned_courier_id = ? AND updated_at = ?
      ${scopedBranchId ? 'AND branch_id = ?' : ''}
  )`;
  const assignGuardParams = [
    shipment.id,
    auth.tenantId,
    courier.id,
    now,
    ...(scopedBranchId ? [scopedBranchId] : []),
  ];
  const assignNotification = buildNotificationStatement({
    tenantId: auth.tenantId,
    courierId: courier.id,
    type: 'shipment_assigned',
    titleAr: 'تم إسناد شحنة لك',
    titleEn: 'Shipment assigned to you',
    bodyAr: `رقم التتبع: ${shipment.tracking_number} — ${shipment.recipient_city}`,
    bodyEn: `Tracking: ${shipment.tracking_number} — ${shipment.recipient_city}`,
    entityType: 'shipment',
    entityId: shipment.id,
  });
  const assignAudit = buildAuditStatement({
    tenantId: auth.tenantId,
    actorType: 'tenant',
    actorId: auth.userId,
    actorEmail: auth.email,
    action: 'shipment.assigned',
    resourceType: 'shipment',
    resourceId: shipment.id,
    outcome: 'success',
    metadata: { courierId: courier.id, trackingNumber: shipment.tracking_number },
    ipAddress: meta.ipAddress,
  });
  const results = await db.batch([
    {
      sql: `UPDATE shipments
            SET assigned_courier_id = ?, assigned_at = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ?
              ${scopedBranchId ? 'AND branch_id = ?' : ''}
              AND deleted_at IS NULL
              AND status NOT IN ('delivered', 'returned', 'cancelled')`,
      params: [
        courier.id,
        now,
        now,
        shipment.id,
        auth.tenantId,
        ...(scopedBranchId ? [scopedBranchId] : []),
      ],
    },
    {
      sql: `INSERT INTO shipment_events (
        id, tenant_id, shipment_id, event_type, status_from, status_to,
        location_city, actor_type, actor_id, actor_name, note, is_public, created_at
      )
      SELECT ?, ?, ?, 'courier_assigned', ?, ?, ?, 'tenant', ?, ?, ?, 0, ?
      WHERE ${assignGuard}`,
      params: [
        generateId('evt'),
        auth.tenantId,
        shipment.id,
        shipment.status,
        shipment.status,
        shipment.recipient_city,
        auth.userId,
        auth.fullName,
        note || `Assigned to ${courier.full_name}`,
        now,
        ...assignGuardParams,
      ],
    },
    {
      sql: `INSERT INTO notifications (
              id, tenant_id, user_id, courier_id, type,
              title_ar, title_en, body_ar, body_en,
              entity_type, entity_id, is_read, created_at
            )
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?
            WHERE ${assignGuard}`,
      params: [...assignNotification.params, ...assignGuardParams],
    },
    {
      sql: `INSERT INTO audit_logs (
              id, tenant_id, actor_type, actor_id, actor_email,
              action, resource_type, resource_id, outcome,
              metadata_json, ip_address, created_at
            )
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE ${assignGuard}`,
      params: [...assignAudit.params, ...assignGuardParams],
    },
  ]);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new AppError(
      409,
      'SHIPMENT_ASSIGN_CONFLICT',
      'Shipment is finalized or outside your scope.',
    );
  }
}

export async function bulkDistributeShipments(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    shipmentIds: string[];
    courierIds: string[];
    strategy: 'round_robin' | 'least_loaded';
  },
  meta: RequestMeta,
): Promise<{
  assignedCount: number;
  assignments: Array<{ shipmentId: string; courierId: string }>;
}> {
  assertPermission(auth, 'shipments.write');
  const scopedBranchId = getScopedBranchId(auth);

  const uniqueCourierIds = Array.from(new Set(input.courierIds));
  const uniqueShipmentIds = Array.from(new Set(input.shipmentIds));

  const courierRows = await db.all<{
    id: string;
    branch_id: string;
    full_name: string;
    active_load: number;
  }>(
    `SELECT c.id, c.branch_id, c.full_name,
            (SELECT COUNT(*) FROM shipments s
             WHERE s.tenant_id = c.tenant_id
               AND s.assigned_courier_id = c.id
               AND s.deleted_at IS NULL
               AND s.status NOT IN ('delivered', 'returned', 'cancelled')) AS active_load
     FROM couriers c
     WHERE c.tenant_id = ?
       AND c.deleted_at IS NULL
       AND c.status = 'active'
       AND c.id IN (${uniqueCourierIds.map(() => '?').join(',')})`,
    [auth.tenantId, ...uniqueCourierIds],
  );
  const validCouriers = scopedBranchId
    ? courierRows.filter((c) => c.branch_id === scopedBranchId)
    : courierRows;

  if (validCouriers.length === 0) {
    throw new AppError(
      400,
      'NO_ACTIVE_COURIERS',
      'No eligible active couriers found in your scope.',
    );
  }

  const shipmentRows = await db.all<{
    id: string;
    tracking_number: string;
    branch_id: string;
    status: ShipmentStatus;
    recipient_city: string;
  }>(
    `SELECT id, tracking_number, branch_id, status, recipient_city
     FROM shipments
     WHERE tenant_id = ?
       AND deleted_at IS NULL
       AND status NOT IN ('delivered', 'returned', 'cancelled')
       AND id IN (${uniqueShipmentIds.map(() => '?').join(',')})`,
    [auth.tenantId, ...uniqueShipmentIds],
  );
  const eligibleShipments = scopedBranchId
    ? shipmentRows.filter((s) => s.branch_id === scopedBranchId)
    : shipmentRows;

  if (eligibleShipments.length === 0) {
    throw new AppError(400, 'NO_ELIGIBLE_SHIPMENTS', 'No eligible shipments found to distribute.');
  }

  const loadMap = new Map(validCouriers.map((c) => [c.id, Number(c.active_load)]));
  const now = new Date().toISOString();
  const assignments: Array<{ shipmentId: string; courierId: string }> = [];
  const stmts: Array<{ sql: string; params: ReadonlyArray<string | number | null> }> = [];

  eligibleShipments.forEach((shp, idx) => {
    let target = validCouriers[idx % validCouriers.length];
    if (input.strategy === 'least_loaded') {
      target = validCouriers.reduce((best, curr) =>
        (loadMap.get(curr.id) ?? 0) < (loadMap.get(best.id) ?? 0) ? curr : best,
      );
    }
    loadMap.set(target.id, (loadMap.get(target.id) ?? 0) + 1);
    assignments.push({ shipmentId: shp.id, courierId: target.id });

    const itemGuard = `EXISTS (
      SELECT 1 FROM shipments
      WHERE id = ? AND tenant_id = ? AND assigned_courier_id = ? AND updated_at = ?
        ${scopedBranchId ? 'AND branch_id = ?' : ''}
    )`;
    const itemGuardParams = [
      shp.id,
      auth.tenantId,
      target.id,
      now,
      ...(scopedBranchId ? [scopedBranchId] : []),
    ];
    const itemNotification = buildNotificationStatement({
      tenantId: auth.tenantId,
      courierId: target.id,
      type: 'shipment_assigned',
      titleAr: 'تم إسناد شحنة لك',
      titleEn: 'Shipment assigned to you',
      bodyAr: `رقم التتبع: ${shp.tracking_number} — ${shp.recipient_city}`,
      bodyEn: `Tracking: ${shp.tracking_number} — ${shp.recipient_city}`,
      entityType: 'shipment',
      entityId: shp.id,
    });

    stmts.push({
      sql: `UPDATE shipments
            SET assigned_courier_id = ?, assigned_at = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ?
              ${scopedBranchId ? 'AND branch_id = ?' : ''}
              AND deleted_at IS NULL
              AND status NOT IN ('delivered', 'returned', 'cancelled')`,
      params: [
        target.id,
        now,
        now,
        shp.id,
        auth.tenantId,
        ...(scopedBranchId ? [scopedBranchId] : []),
      ],
    });
    stmts.push({
      sql: `INSERT INTO shipment_events (
        id, tenant_id, shipment_id, event_type, status_from, status_to,
        location_city, actor_type, actor_id, actor_name, note, is_public, created_at
      )
      SELECT ?, ?, ?, 'courier_assigned', ?, ?, ?, 'tenant', ?, ?, ?, 0, ?
      WHERE ${itemGuard}`,
      params: [
        generateId('evt'),
        auth.tenantId,
        shp.id,
        shp.status,
        shp.status,
        shp.recipient_city,
        auth.userId,
        auth.fullName,
        `Bulk distributed (${input.strategy}) to ${target.full_name}`,
        now,
        ...itemGuardParams,
      ],
    });
    stmts.push({
      sql: `INSERT INTO notifications (
              id, tenant_id, user_id, courier_id, type,
              title_ar, title_en, body_ar, body_en,
              entity_type, entity_id, is_read, created_at
            )
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?
            WHERE ${itemGuard}`,
      params: [...itemNotification.params, ...itemGuardParams],
    });
  });

  stmts.push(
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'shipment.bulk_distributed',
      resourceType: 'shipment',
      outcome: 'success',
      metadata: {
        strategy: input.strategy,
        assignedCount: assignments.length,
        courierCount: validCouriers.length,
      },
      ipAddress: meta.ipAddress,
    }),
  );

  await db.batch(stmts);
  return { assignedCount: assignments.length, assignments };
}

/**
 * Atomic shipment state transition with strict concurrency protection (`WHERE status = ?`).
 * Prevents duplicate or illegal transitions even under simultaneous requests.
 */
export async function transitionShipmentStatus(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  shipmentId: string,
  input: {
    toStatus: ShipmentStatus;
    note?: string;
    failureReason?: string;
    locationCity?: string;
    recordCollection?: boolean;
    paymentMethod?: CollectionPaymentMethod;
  },
  meta: RequestMeta,
): Promise<{ status: ShipmentStatus }> {
  const isCourier = auth.role === 'courier';
  if (isCourier) {
    assertPermission(auth, 'shipments.deliver');
    if (!COURIER_ALLOWED_SHIPMENT_TRANSITIONS.includes(input.toStatus)) {
      throw new AppError(
        403,
        'FORBIDDEN_TRANSITION',
        'Couriers are not allowed to set this status.',
      );
    }
  } else {
    assertPermission(auth, 'shipments.write');
  }

  const scopedBranchId = getScopedBranchId(auth);
  const scopedCourierId = getScopedCourierId(auth);

  const shipment = await db.first<{
    id: string;
    tracking_number: string;
    branch_id: string;
    assigned_courier_id: string | null;
    status: ShipmentStatus;
    recipient_city: string;
    payment_type: ShipmentPaymentType;
    currency_code: string;
    cod_amount_cents: number;
    delivery_fee_cents: number;
    cod_fee_cents: number;
    return_fee_cents: number;
    total_due_cents: number;
    updated_at: string;
  }>(
    `SELECT id, tracking_number, branch_id, assigned_courier_id, status, recipient_city,
            payment_type, currency_code, cod_amount_cents, delivery_fee_cents, cod_fee_cents,
            return_fee_cents, total_due_cents, updated_at
     FROM shipments WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [shipmentId, auth.tenantId],
  );

  if (
    !shipment ||
    (scopedBranchId && shipment.branch_id !== scopedBranchId) ||
    (scopedCourierId && shipment.assigned_courier_id !== scopedCourierId)
  ) {
    throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
  }

  const allowedNext = SHIPMENT_TRANSITIONS[shipment.status] ?? [];
  if (!allowedNext.includes(input.toStatus)) {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot transition shipment from ${shipment.status} to ${input.toStatus}.`,
    );
  }

  if (input.toStatus === 'delivery_failed' && !input.failureReason?.trim()) {
    throw new AppError(400, 'FAILURE_REASON_REQUIRED', 'Failure reason is required.');
  }

  const prevMs = Date.parse(shipment.updated_at || '');
  const nowMs = Number.isFinite(prevMs) && prevMs >= Date.now() ? prevMs + 1 : Date.now();
  const now = new Date(nowMs).toISOString();

  const pickedUpExpr = input.toStatus === 'picked_up' ? now : null;
  const deliveredExpr = input.toStatus === 'delivered' ? now : null;
  const cancelledExpr = input.toStatus === 'cancelled' ? now : null;

  const updatedGuard = `EXISTS (
    SELECT 1 FROM shipments
    WHERE id = ? AND tenant_id = ? AND status = ? AND updated_at = ?
      ${scopedBranchId ? 'AND branch_id = ?' : ''}
      ${isCourier && scopedCourierId ? 'AND assigned_courier_id = ?' : ''}
  )`;
  const updatedGuardParams = [
    shipment.id,
    auth.tenantId,
    input.toStatus,
    now,
    ...(scopedBranchId ? [scopedBranchId] : []),
    ...(isCourier && scopedCourierId ? [scopedCourierId] : []),
  ];

  const stmts: Array<{ sql: string; params: ReadonlyArray<string | number | null> }> = [
    {
      sql: `UPDATE shipments
            SET status = ?,
                failure_reason = CASE WHEN ? = 'delivery_failed' THEN ? ELSE failure_reason END,
                picked_up_at = COALESCE(?, picked_up_at),
                delivered_at = COALESCE(?, delivered_at),
                cancelled_at = COALESCE(?, cancelled_at),
                updated_at = ?
            WHERE id = ? AND tenant_id = ? AND status = ? AND deleted_at IS NULL
              ${scopedBranchId ? 'AND branch_id = ?' : ''}
              ${isCourier && scopedCourierId ? 'AND assigned_courier_id = ?' : ''}`,
      params: [
        input.toStatus,
        input.toStatus,
        input.failureReason?.trim() || null,
        pickedUpExpr,
        deliveredExpr,
        cancelledExpr,
        now,
        shipment.id,
        auth.tenantId,
        shipment.status,
        ...(scopedBranchId ? [scopedBranchId] : []),
        ...(isCourier && scopedCourierId ? [scopedCourierId] : []),
      ],
    },
    {
      sql: `INSERT INTO shipment_events (
        id, tenant_id, shipment_id, event_type, status_from, status_to,
        location_city, actor_type, actor_id, actor_name, note, is_public, created_at
      )
      SELECT ?, ?, ?, 'status_changed', ?, ?, ?, ?, ?, ?, ?, 1, ?
      WHERE ${updatedGuard}`,
      params: [
        generateId('evt'),
        auth.tenantId,
        shipment.id,
        shipment.status,
        input.toStatus,
        input.locationCity?.trim() || shipment.recipient_city,
        isCourier ? 'courier' : 'tenant',
        auth.userId,
        auth.fullName,
        input.failureReason?.trim() || input.note?.trim() || null,
        now,
        ...updatedGuardParams,
      ],
    },
  ];

  // Auto-create collection entry atomically if delivering COD with recordCollection=true
  if (
    input.toStatus === 'delivered' &&
    input.recordCollection &&
    shipment.assigned_courier_id &&
    auth.permissions.has('finance.collect')
  ) {
    const totalCollected =
      shipment.payment_type === 'cod'
        ? Number(shipment.cod_amount_cents) +
          Number(shipment.delivery_fee_cents) +
          Number(shipment.cod_fee_cents)
        : 0;
    if (totalCollected > 0) {
      stmts.push({
        sql: `INSERT OR IGNORE INTO collections (
          id, tenant_id, branch_id, shipment_id, courier_id, currency_code,
          cod_amount_cents, delivery_fee_cents, total_collected_cents,
          payment_method, status, collected_by, notes, collected_at, created_at, updated_at
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'collected', ?, ?, ?, ?, ?
        WHERE ${updatedGuard}`,
        params: [
          generateId('col'),
          auth.tenantId,
          shipment.branch_id,
          shipment.id,
          shipment.assigned_courier_id,
          shipment.currency_code,
          Number(shipment.cod_amount_cents),
          Number(shipment.delivery_fee_cents) + Number(shipment.cod_fee_cents),
          totalCollected,
          input.paymentMethod ?? 'cash',
          auth.userId,
          input.note?.trim() || null,
          now,
          now,
          now,
          ...updatedGuardParams,
        ],
      });
    }
  }

  // Create return request record if transitioning to return_requested
  if (input.toStatus === 'return_requested') {
    stmts.push({
      sql: `INSERT OR IGNORE INTO shipment_returns (
        id, tenant_id, branch_id, shipment_id, courier_id, reason, status,
        return_fee_cents, notes, requested_by, requested_at, created_at, updated_at
      )
      SELECT ?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?, ?, ?, ?
      WHERE ${updatedGuard}`,
      params: [
        generateId('ret'),
        auth.tenantId,
        shipment.branch_id,
        shipment.id,
        shipment.assigned_courier_id,
        input.note?.trim() || input.failureReason?.trim() || 'Return requested',
        Number(shipment.return_fee_cents),
        input.note?.trim() || null,
        auth.userId,
        now,
        now,
        now,
        ...updatedGuardParams,
      ],
    });
  }

  if (['delivered', 'delivery_failed', 'return_requested'].includes(input.toStatus)) {
    stmts.push({
      sql: `INSERT INTO notifications (
        id, tenant_id, user_id, courier_id, type, title_ar, title_en,
        body_ar, body_en, entity_type, entity_id, is_read, created_at
      )
      SELECT ?, ?, NULL, NULL, ?, ?, ?, ?, ?, 'shipment', ?, 0, ?
      WHERE ${updatedGuard}`,
      params: [
        generateId('ntf'),
        auth.tenantId,
        `shipment_${input.toStatus}`,
        input.toStatus === 'delivered'
          ? 'تم تسليم شحنة بنجاح'
          : input.toStatus === 'delivery_failed'
            ? 'تعذر تسليم شحنة'
            : 'تم طلب إرجاع شحنة',
        input.toStatus === 'delivered'
          ? 'Shipment delivered'
          : input.toStatus === 'delivery_failed'
            ? 'Delivery attempt failed'
            : 'Return requested',
        `رقم التتبع: ${shipment.tracking_number}`,
        `Tracking: ${shipment.tracking_number}`,
        shipment.id,
        now,
        ...updatedGuardParams,
      ],
    });
  }

  stmts.push({
    sql: `INSERT INTO audit_logs (
      id, tenant_id, actor_type, actor_id, actor_email, action, resource_type,
      resource_id, outcome, metadata_json, ip_address, created_at
    )
    SELECT ?, ?, 'tenant', ?, ?, 'shipment.status_changed', 'shipment', ?, 'success', ?, ?, ?
    WHERE ${updatedGuard}`,
    params: [
      generateId('aud'),
      auth.tenantId,
      auth.userId,
      auth.email,
      shipment.id,
      JSON.stringify({
        trackingNumber: shipment.tracking_number,
        from: shipment.status,
        to: input.toStatus,
      }),
      meta.ipAddress ?? null,
      now,
      ...updatedGuardParams,
    ],
  });

  const [updateResult] = await db.batch(stmts);
  if ((updateResult?.changes ?? 0) !== 1) {
    throw new AppError(
      409,
      'SHIPMENT_TRANSITION_CONFLICT',
      'Shipment status was updated concurrently. Please refresh and try again.',
    );
  }

  return { status: input.toStatus };
}

/**
 * Public sanitized shipment tracking endpoint.
 * NEVER leaks recipient phone, street address, merchant identity, courier PII, or cross-tenant data.
 */
export async function getPublicTrackingByNumber(
  db: DatabaseAdapter,
  trackingNumber: string,
): Promise<PublicTrackingDTO> {
  const normalized = trackingNumber.trim().toUpperCase();
  if (!normalized || normalized.length < 4 || normalized.length > 40) {
    throw new AppError(400, 'INVALID_TRACKING_NUMBER', 'Invalid tracking number format.');
  }

  const row = await db.first<{
    id: string;
    tenant_id: string;
    tracking_number: string;
    name_ar: string;
    name_en: string | null;
    status: ShipmentStatus;
    origin_city: string;
    recipient_city: string;
    pieces: number;
    payment_type: ShipmentPaymentType;
    created_at: string;
    updated_at: string;
    delivered_at: string | null;
  }>(
    `SELECT s.id, s.tenant_id, s.tracking_number, t.name_ar, t.name_en,
            s.status, s.origin_city, s.recipient_city, s.pieces, s.payment_type,
            s.created_at, s.updated_at, s.delivered_at
     FROM shipments s
     INNER JOIN tenants t ON t.id = s.tenant_id
     WHERE UPPER(s.tracking_number) = ? AND s.deleted_at IS NULL AND t.deleted_at IS NULL`,
    [normalized],
  );

  if (!row) {
    throw new AppError(404, 'TRACKING_NOT_FOUND', 'Shipment not found for this tracking number.');
  }

  const events = await db.all<{
    status_to: string | null;
    event_type: string;
    location_city: string | null;
    note: string | null;
    created_at: string;
  }>(
    `SELECT status_to, event_type, location_city, note, created_at
     FROM shipment_events
     WHERE tenant_id = ? AND shipment_id = ? AND is_public = 1
     ORDER BY created_at ASC`,
    [row.tenant_id, row.id],
  );

  return {
    trackingNumber: row.tracking_number,
    companyNameAr: row.name_ar,
    companyNameEn: row.name_en,
    status: row.status,
    originCity: row.origin_city,
    recipientCity: row.recipient_city,
    pieces: Number(row.pieces),
    paymentType: row.payment_type,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deliveredAt: row.delivered_at,
    events: events.map((e) => ({
      statusTo: e.status_to,
      eventType: e.event_type,
      locationCity: e.location_city,
      note: e.note,
      createdAt: e.created_at,
    })),
  };
}
