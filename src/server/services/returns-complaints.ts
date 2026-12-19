import { randomBytes } from 'node:crypto';
import type { DatabaseAdapter } from '../db/types.ts';
import { AppError, isConstraintError } from '../errors.ts';
import { generateId } from '../security/crypto.ts';
import { buildAuditStatement } from './audit.ts';
import { assertPermission, type RequestMeta, type TenantAuthContext } from './auth.ts';
import { buildNotificationStatement } from './notifications.ts';
import {
  COMPLAINT_TRANSITIONS,
  RETURN_TRANSITIONS,
  type ComplaintCategory,
  type ComplaintDTO,
  type ComplaintPriority,
  type ComplaintStatus,
  type ReturnStatus,
  type ShipmentReturnDTO,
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

function generateTicketCode(): string {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const rand = randomBytes(2).toString('hex').toUpperCase();
  return `CMP-${datePart}-${rand}`;
}

// ---------------------------------------------------------------------------
// Returns Management
// ---------------------------------------------------------------------------

export async function listReturns(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  statusFilter?: string | null,
): Promise<ShipmentReturnDTO[]> {
  assertPermission(auth, 'returns.read');
  const scopedBranchId = getScopedBranchId(auth);

  const whereParts = [`r.tenant_id = ?`];
  const params: string[] = [auth.tenantId];
  if (scopedBranchId) {
    whereParts.push(`r.branch_id = ?`);
    params.push(scopedBranchId);
  }
  if (statusFilter && statusFilter in RETURN_TRANSITIONS) {
    whereParts.push(`r.status = ?`);
    params.push(statusFilter);
  }

  const rows = await db.all<{
    id: string;
    branch_id: string;
    branch_name_ar: string | null;
    shipment_id: string;
    tracking_number: string;
    courier_id: string | null;
    courier_name: string | null;
    reason: string;
    status: ReturnStatus;
    return_fee_cents: number;
    currency_code: string;
    notes: string | null;
    requested_at: string;
    completed_at: string | null;
    updated_at: string;
  }>(
    `SELECT r.id, r.branch_id, b.name_ar AS branch_name_ar, r.shipment_id,
            s.tracking_number, r.courier_id, c.full_name AS courier_name,
            r.reason, r.status, r.return_fee_cents, s.currency_code, r.notes,
            r.requested_at, r.completed_at, r.updated_at
     FROM shipment_returns r
     INNER JOIN branches b ON b.id = r.branch_id AND b.tenant_id = r.tenant_id
     INNER JOIN shipments s ON s.id = r.shipment_id AND s.tenant_id = r.tenant_id
     LEFT JOIN couriers c ON c.id = r.courier_id AND c.tenant_id = r.tenant_id
     WHERE ${whereParts.join(' AND ')}
     ORDER BY r.requested_at DESC
     LIMIT 100`,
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
    reason: r.reason,
    status: r.status,
    returnFeeCents: Number(r.return_fee_cents),
    currencyCode: r.currency_code,
    notes: r.notes,
    requestedAt: r.requested_at,
    completedAt: r.completed_at,
    updatedAt: r.updated_at,
  }));
}

export async function createReturnRequest(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: { shipmentId: string; reason: string; notes?: string },
  meta: RequestMeta,
): Promise<{ id: string }> {
  assertPermission(auth, 'returns.write');
  const scopedBranchId = getScopedBranchId(auth);

  const shipment = await db.first<{
    id: string;
    tracking_number: string;
    branch_id: string;
    assigned_courier_id: string | null;
    status: string;
    return_fee_cents: number;
    recipient_city: string;
  }>(
    `SELECT id, tracking_number, branch_id, assigned_courier_id, status, return_fee_cents, recipient_city
     FROM shipments WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [input.shipmentId, auth.tenantId],
  );
  if (!shipment || (scopedBranchId && shipment.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
  }
  if (shipment.status === 'cancelled' || shipment.status === 'returned') {
    throw new AppError(409, 'RETURN_NOT_ALLOWED', 'Cannot open a return for this shipment status.');
  }

  const id = generateId('ret');
  const now = new Date().toISOString();

  try {
    await db.batch([
      {
        sql: `INSERT INTO shipment_returns (
          id, tenant_id, branch_id, shipment_id, courier_id, reason, status,
          return_fee_cents, notes, requested_by, requested_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?, ?, ?, ?)`,
        params: [
          id,
          auth.tenantId,
          shipment.branch_id,
          shipment.id,
          shipment.assigned_courier_id,
          input.reason,
          Number(shipment.return_fee_cents),
          input.notes || null,
          auth.userId,
          now,
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO shipment_events (
          id, tenant_id, shipment_id, event_type, status_from, status_to,
          location_city, actor_type, actor_id, actor_name, note, is_public, created_at
        ) VALUES (?, ?, ?, 'return_opened', ?, ?, ?, 'tenant', ?, ?, ?, 1, ?)`,
        params: [
          generateId('evt'),
          auth.tenantId,
          shipment.id,
          shipment.status,
          shipment.status,
          shipment.recipient_city,
          auth.userId,
          auth.fullName,
          input.reason,
          now,
        ],
      },
      buildAuditStatement({
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'return.created',
        resourceType: 'return',
        resourceId: id,
        outcome: 'success',
        metadata: { shipmentId: shipment.id, trackingNumber: shipment.tracking_number },
        ipAddress: meta.ipAddress,
      }),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(
        409,
        'RETURN_ALREADY_EXISTS',
        'A return record already exists for this shipment.',
      );
    }
    throw error;
  }

  return { id };
}

export async function updateReturnStatus(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  returnId: string,
  input: { status: Exclude<ReturnStatus, 'requested'>; notes?: string },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'returns.write');
  const scopedBranchId = getScopedBranchId(auth);

  const existing = await db.first<{
    id: string;
    branch_id: string;
    shipment_id: string;
    status: ReturnStatus;
  }>(
    `SELECT id, branch_id, shipment_id, status FROM shipment_returns WHERE id = ? AND tenant_id = ?`,
    [returnId, auth.tenantId],
  );
  if (!existing || (scopedBranchId && existing.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'RETURN_NOT_FOUND', 'Return record not found.');
  }

  const allowed = RETURN_TRANSITIONS[existing.status] ?? [];
  if (!allowed.includes(input.status)) {
    throw new AppError(
      409,
      'INVALID_RETURN_TRANSITION',
      `Cannot transition return from ${existing.status} to ${input.status}.`,
    );
  }

  const now = new Date().toISOString();
  const returnAudit = buildAuditStatement({
    tenantId: auth.tenantId,
    actorType: 'tenant',
    actorId: auth.userId,
    actorEmail: auth.email,
    action: `return.${input.status}`,
    resourceType: 'return',
    resourceId: returnId,
    outcome: 'success',
    metadata: { from: existing.status, to: input.status },
    ipAddress: meta.ipAddress,
  });
  const returnUpdatedGuard = `EXISTS (
    SELECT 1 FROM shipment_returns
    WHERE id = ? AND tenant_id = ? AND status = ? AND updated_at = ?
      ${scopedBranchId ? 'AND branch_id = ?' : ''}
  )`;
  const returnUpdatedGuardParams = [
    returnId,
    auth.tenantId,
    input.status,
    now,
    ...(scopedBranchId ? [scopedBranchId] : []),
  ];
  const stmts: Array<{ sql: string; params: ReadonlyArray<string | number | null> }> = [
    {
      sql: `UPDATE shipment_returns
            SET status = ?,
                notes = COALESCE(?, notes),
                resolved_by = CASE WHEN ? IN ('completed', 'rejected') THEN ? ELSE resolved_by END,
                completed_at = CASE WHEN ? IN ('completed', 'rejected') THEN ? ELSE completed_at END,
                updated_at = ?
            WHERE id = ? AND tenant_id = ? AND status = ?
              ${scopedBranchId ? 'AND branch_id = ?' : ''}`,
      params: [
        input.status,
        input.notes ?? null,
        input.status,
        auth.userId,
        input.status,
        now,
        now,
        returnId,
        auth.tenantId,
        existing.status,
        ...(scopedBranchId ? [scopedBranchId] : []),
      ],
    },
    {
      sql: `INSERT INTO audit_logs (
              id, tenant_id, actor_type, actor_id, actor_email,
              action, resource_type, resource_id, outcome,
              metadata_json, ip_address, created_at
            )
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE ${returnUpdatedGuard}`,
      params: [...returnAudit.params, ...returnUpdatedGuardParams],
    },
  ];

  if (input.status === 'completed') {
    stmts.push({
      sql: `UPDATE shipments
            SET status = 'returned', updated_at = ?
            WHERE id = ? AND tenant_id = ?
              ${scopedBranchId ? 'AND branch_id = ?' : ''}
              AND status IN ('return_requested', 'delivery_failed', 'out_for_delivery', 'in_transit', 'picked_up')
              AND ${returnUpdatedGuard}`,
      params: [
        now,
        existing.shipment_id,
        auth.tenantId,
        ...(scopedBranchId ? [scopedBranchId] : []),
        ...returnUpdatedGuardParams,
      ],
    });
  }

  const results = await db.batch(stmts);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new AppError(
      409,
      'RETURN_UPDATE_CONFLICT',
      'Return status changed concurrently or is outside your scope.',
    );
  }
}

// ---------------------------------------------------------------------------
// Post-Delivery Complaints
// ---------------------------------------------------------------------------

export async function listComplaints(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  statusFilter?: string | null,
): Promise<ComplaintDTO[]> {
  assertPermission(auth, 'complaints.read');
  const scopedBranchId = getScopedBranchId(auth);

  const whereParts = [`cmp.tenant_id = ?`];
  const params: string[] = [auth.tenantId];
  if (scopedBranchId) {
    whereParts.push(`cmp.branch_id = ?`);
    params.push(scopedBranchId);
  }
  if (statusFilter && statusFilter in COMPLAINT_TRANSITIONS) {
    whereParts.push(`cmp.status = ?`);
    params.push(statusFilter);
  }

  const rows = await db.all<{
    id: string;
    branch_id: string | null;
    branch_name_ar: string | null;
    ticket_code: string;
    shipment_id: string | null;
    tracking_number: string | null;
    customer_id: string | null;
    merchant_id: string | null;
    category: ComplaintCategory;
    priority: ComplaintPriority;
    subject: string;
    description: string;
    status: ComplaintStatus;
    assigned_to: string | null;
    resolution_notes: string | null;
    resolved_at: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT cmp.id, cmp.branch_id, b.name_ar AS branch_name_ar, cmp.ticket_code,
            cmp.shipment_id, s.tracking_number, cmp.customer_id, cmp.merchant_id,
            cmp.category, cmp.priority, cmp.subject, cmp.description, cmp.status,
            cmp.assigned_to, cmp.resolution_notes, cmp.resolved_at,
            cmp.created_at, cmp.updated_at
     FROM complaints cmp
     LEFT JOIN branches b ON b.id = cmp.branch_id AND b.tenant_id = cmp.tenant_id
     LEFT JOIN shipments s ON s.id = cmp.shipment_id AND s.tenant_id = cmp.tenant_id
     WHERE ${whereParts.join(' AND ')}
     ORDER BY cmp.created_at DESC
     LIMIT 100`,
    params,
  );

  return rows.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    branchNameAr: r.branch_name_ar,
    ticketCode: r.ticket_code,
    shipmentId: r.shipment_id,
    trackingNumber: r.tracking_number,
    customerId: r.customer_id,
    merchantId: r.merchant_id,
    category: r.category,
    priority: r.priority,
    subject: r.subject,
    description: r.description,
    status: r.status,
    assignedTo: r.assigned_to,
    resolutionNotes: r.resolution_notes,
    resolvedAt: r.resolved_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createComplaint(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    shipmentId?: string | null;
    customerId?: string | null;
    merchantId?: string | null;
    branchId?: string | null;
    category: ComplaintCategory;
    priority: ComplaintPriority;
    subject: string;
    description: string;
  },
  meta: RequestMeta,
): Promise<{ id: string; ticketCode: string }> {
  assertPermission(auth, 'complaints.write');
  const scopedBranchId = getScopedBranchId(auth);

  let effectiveBranchId = scopedBranchId ?? (input.branchId || null);
  if (!scopedBranchId && effectiveBranchId) {
    const branch = await db.first<{ id: string }>(
      `SELECT id FROM branches WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'`,
      [effectiveBranchId, auth.tenantId],
    );
    if (!branch) {
      throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
    }
  }

  const shipmentId = input.shipmentId || null;
  if (shipmentId) {
    const shp = await db.first<{ id: string; branch_id: string }>(
      `SELECT id, branch_id FROM shipments WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      [shipmentId, auth.tenantId],
    );
    if (!shp || (scopedBranchId && shp.branch_id !== scopedBranchId)) {
      throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found in your company.');
    }
    effectiveBranchId = shp.branch_id;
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

  const id = generateId('cmp');
  const ticketCode = generateTicketCode();
  const now = new Date().toISOString();

  await db.batch([
    {
      sql: `INSERT INTO complaints (
        id, tenant_id, branch_id, ticket_code, shipment_id, customer_id, merchant_id,
        category, priority, subject, description, status, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
      params: [
        id,
        auth.tenantId,
        effectiveBranchId,
        ticketCode,
        shipmentId,
        customerId,
        merchantId,
        input.category,
        input.priority,
        input.subject,
        input.description,
        auth.userId,
        now,
        now,
      ],
    },
    buildNotificationStatement({
      tenantId: auth.tenantId,
      type: 'complaint_opened',
      titleAr: 'تم فتح شكوى جديدة',
      titleEn: 'New complaint opened',
      bodyAr: `${ticketCode} — ${input.subject}`,
      bodyEn: `${ticketCode} — ${input.subject}`,
      entityType: 'complaint',
      entityId: id,
    }),
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'complaint.created',
      resourceType: 'complaint',
      resourceId: id,
      outcome: 'success',
      metadata: { ticketCode, category: input.category, priority: input.priority },
      ipAddress: meta.ipAddress,
    }),
  ]);

  return { id, ticketCode };
}

export async function updateComplaint(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  complaintId: string,
  input: {
    status: ComplaintStatus;
    priority?: ComplaintPriority;
    assignedTo?: string | null;
    resolutionNotes?: string | null;
  },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'complaints.write');
  const scopedBranchId = getScopedBranchId(auth);

  const existing = await db.first<{
    id: string;
    branch_id: string | null;
    status: ComplaintStatus;
  }>(`SELECT id, branch_id, status FROM complaints WHERE id = ? AND tenant_id = ?`, [
    complaintId,
    auth.tenantId,
  ]);
  if (!existing || (scopedBranchId && existing.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'COMPLAINT_NOT_FOUND', 'Complaint not found.');
  }

  if (input.status !== existing.status) {
    const allowed = COMPLAINT_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(input.status)) {
      throw new AppError(
        409,
        'INVALID_COMPLAINT_TRANSITION',
        `Cannot transition complaint from ${existing.status} to ${input.status}.`,
      );
    }
  }

  const assignedTo = input.assignedTo || null;
  if (assignedTo) {
    const assignee = await db.first<{ id: string; branch_id: string | null }>(
      `SELECT id, branch_id FROM users
       WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'`,
      [assignedTo, auth.tenantId],
    );
    if (!assignee || (scopedBranchId && assignee.branch_id !== scopedBranchId)) {
      throw new AppError(404, 'ASSIGNEE_NOT_FOUND', 'Assigned user not found in your scope.');
    }
  }

  const now = new Date().toISOString();
  const auditStmt = buildAuditStatement({
    tenantId: auth.tenantId,
    actorType: 'tenant',
    actorId: auth.userId,
    actorEmail: auth.email,
    action: 'complaint.updated',
    resourceType: 'complaint',
    resourceId: complaintId,
    outcome: 'success',
    metadata: { status: input.status, priority: input.priority ?? null },
    ipAddress: meta.ipAddress,
  });
  const results = await db.batch([
    {
      sql: `UPDATE complaints
            SET status = ?,
                priority = COALESCE(?, priority),
                assigned_to = ?,
                resolution_notes = COALESCE(?, resolution_notes),
                resolved_at = CASE WHEN ? IN ('resolved', 'closed') THEN COALESCE(resolved_at, ?) ELSE NULL END,
                updated_at = ?
            WHERE id = ? AND tenant_id = ? AND status = ?
              ${scopedBranchId ? 'AND branch_id = ?' : ''}`,
      params: [
        input.status,
        input.priority ?? null,
        assignedTo,
        input.resolutionNotes ?? null,
        input.status,
        now,
        now,
        complaintId,
        auth.tenantId,
        existing.status,
        ...(scopedBranchId ? [scopedBranchId] : []),
      ],
    },
    {
      sql: `INSERT INTO audit_logs (
              id, tenant_id, actor_type, actor_id, actor_email,
              action, resource_type, resource_id, outcome,
              metadata_json, ip_address, created_at
            )
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE EXISTS (
              SELECT 1 FROM complaints
              WHERE id = ? AND tenant_id = ? AND status = ? AND updated_at = ?
                ${scopedBranchId ? 'AND branch_id = ?' : ''}
            )`,
      params: [
        ...auditStmt.params,
        complaintId,
        auth.tenantId,
        input.status,
        now,
        ...(scopedBranchId ? [scopedBranchId] : []),
      ],
    },
  ]);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new AppError(
      409,
      'COMPLAINT_UPDATE_CONFLICT',
      'Complaint changed concurrently or is outside your scope.',
    );
  }
}
