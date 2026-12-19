import type { DatabaseAdapter } from '../db/types.ts';
import { AppError, isConstraintError } from '../errors.ts';
import { generateId } from '../security/crypto.ts';
import { buildAuditStatement } from './audit.ts';
import { assertPermission, type RequestMeta, type TenantAuthContext } from './auth.ts';
import type { CustomerDTO, MerchantDTO } from '../../shared/types.ts';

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

// ---------------------------------------------------------------------------
// Merchants
// ---------------------------------------------------------------------------

export async function listMerchants(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  options: { search?: string | null; status?: string | null; limit?: number; offset?: number } = {},
): Promise<MerchantDTO[]> {
  assertPermission(auth, 'merchants.read');
  const scopedBranchId = getScopedBranchId(auth);
  const limit = options.limit ?? 100;
  const offset = options.offset ?? 0;

  const whereParts = [`m.tenant_id = ?`, `m.deleted_at IS NULL`];
  const params: Array<string | number> = [auth.tenantId];

  if (scopedBranchId) {
    whereParts.push(`(m.branch_id = ? OR m.branch_id IS NULL)`);
    params.push(scopedBranchId);
  }
  if (options.status && ['active', 'inactive'].includes(options.status)) {
    whereParts.push(`m.status = ?`);
    params.push(options.status);
  }
  if (options.search?.trim()) {
    const pattern = `%${options.search.trim().toLowerCase()}%`;
    whereParts.push(
      `(LOWER(m.name) LIKE ? OR LOWER(m.code) LIKE ? OR LOWER(m.phone) LIKE ? OR LOWER(m.city) LIKE ?)`,
    );
    params.push(pattern, pattern, pattern, pattern);
  }
  params.push(limit, offset);

  const countBranchSql = scopedBranchId ? 'AND s.branch_id = ?' : '';
  const queryParams = scopedBranchId ? [scopedBranchId, ...params] : params;

  const rows = await db.all<{
    id: string;
    branch_id: string | null;
    branch_name_ar: string | null;
    code: string;
    name: string;
    contact_name: string | null;
    phone: string;
    email: string | null;
    city: string;
    address: string | null;
    notes: string | null;
    status: MerchantDTO['status'];
    shipment_count: number;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       m.id, m.branch_id, b.name_ar AS branch_name_ar, m.code, m.name, m.contact_name,
       m.phone, m.email, m.city, m.address, m.notes, m.status, m.created_at, m.updated_at,
       (SELECT COUNT(*) FROM shipments s WHERE s.tenant_id = m.tenant_id AND s.merchant_id = m.id ${countBranchSql} AND s.deleted_at IS NULL) AS shipment_count
     FROM merchants m
     LEFT JOIN branches b ON b.id = m.branch_id AND b.tenant_id = m.tenant_id
     WHERE ${whereParts.join(' AND ')}
     ORDER BY m.created_at DESC
     LIMIT ? OFFSET ?`,
    queryParams,
  );

  return rows.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    branchNameAr: r.branch_name_ar,
    code: r.code,
    name: r.name,
    contactName: r.contact_name,
    phone: r.phone,
    email: r.email,
    city: r.city,
    address: r.address,
    notes: r.notes,
    status: r.status,
    shipmentCount: Number(r.shipment_count ?? 0),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createMerchant(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    branchId?: string | null;
    code: string;
    name: string;
    contactName?: string;
    phone: string;
    email?: string;
    city: string;
    address?: string;
    notes?: string;
  },
  meta: RequestMeta,
): Promise<{ id: string }> {
  assertPermission(auth, 'merchants.write');
  const scopedBranchId = getScopedBranchId(auth);
  const effectiveBranchId = scopedBranchId ?? (input.branchId || null);

  if (effectiveBranchId) {
    const branch = await db.first<{ id: string }>(
      `SELECT id FROM branches WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'`,
      [effectiveBranchId, auth.tenantId],
    );
    if (!branch) {
      throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
    }
  }

  const id = generateId('mer');
  const now = new Date().toISOString();

  try {
    await db.batch([
      {
        sql: `INSERT INTO merchants (
          id, tenant_id, branch_id, code, name, contact_name, phone, email, city, address, notes, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        params: [
          id,
          auth.tenantId,
          effectiveBranchId,
          input.code,
          input.name,
          input.contactName || null,
          input.phone,
          input.email || null,
          input.city,
          input.address || null,
          input.notes || null,
          now,
          now,
        ],
      },
      buildAuditStatement({
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'merchant.created',
        resourceType: 'merchant',
        resourceId: id,
        outcome: 'success',
        metadata: { code: input.code, name: input.name },
        ipAddress: meta.ipAddress,
      }),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(409, 'DUPLICATE_MERCHANT_CODE', 'Merchant code already exists.');
    }
    throw error;
  }

  return { id };
}

export async function updateMerchant(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  merchantId: string,
  input: {
    branchId?: string | null;
    name: string;
    contactName?: string | null;
    phone: string;
    email?: string | null;
    city: string;
    address?: string | null;
    notes?: string | null;
    status?: 'active' | 'inactive';
  },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'merchants.write');
  const scopedBranchId = getScopedBranchId(auth);

  const existing = await db.first<{ id: string; branch_id: string | null }>(
    `SELECT id, branch_id FROM merchants WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [merchantId, auth.tenantId],
  );
  if (!existing || (scopedBranchId && existing.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found in your company.');
  }

  const effectiveBranchId =
    scopedBranchId ?? (input.branchId === undefined ? existing.branch_id : input.branchId || null);
  if (effectiveBranchId) {
    const branch = await db.first<{ id: string }>(
      `SELECT id FROM branches WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'`,
      [effectiveBranchId, auth.tenantId],
    );
    if (!branch) {
      throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
    }
  }

  const now = new Date().toISOString();
  const updateWhere = scopedBranchId
    ? `WHERE id = ? AND tenant_id = ? AND branch_id = ? AND deleted_at IS NULL`
    : `WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`;
  const updateParams = scopedBranchId
    ? [
        effectiveBranchId,
        input.name,
        input.contactName ?? null,
        input.phone,
        input.email || null,
        input.city,
        input.address ?? null,
        input.notes ?? null,
        input.status ?? null,
        now,
        merchantId,
        auth.tenantId,
        scopedBranchId,
      ]
    : [
        effectiveBranchId,
        input.name,
        input.contactName ?? null,
        input.phone,
        input.email || null,
        input.city,
        input.address ?? null,
        input.notes ?? null,
        input.status ?? null,
        now,
        merchantId,
        auth.tenantId,
      ];
  const updatedAudit = buildAuditStatement({
    tenantId: auth.tenantId,
    actorType: 'tenant',
    actorId: auth.userId,
    actorEmail: auth.email,
    action: 'merchant.updated',
    resourceType: 'merchant',
    resourceId: merchantId,
    outcome: 'success',
    metadata: { status: input.status ?? null },
    ipAddress: meta.ipAddress,
  });
  const results = await db.batch([
    {
      sql: `UPDATE merchants
            SET branch_id = ?, name = ?, contact_name = ?, phone = ?, email = ?,
                city = ?, address = ?, notes = ?, status = COALESCE(?, status), updated_at = ?
            ${updateWhere}`,
      params: updateParams,
    },
    {
      sql: `INSERT INTO audit_logs (
              id, tenant_id, actor_type, actor_id, actor_email,
              action, resource_type, resource_id, outcome,
              metadata_json, ip_address, created_at
            )
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE EXISTS (
              SELECT 1 FROM merchants
              WHERE id = ? AND tenant_id = ? AND updated_at = ? AND deleted_at IS NULL
                ${scopedBranchId ? 'AND branch_id = ?' : ''}
            )`,
      params: [
        ...updatedAudit.params,
        merchantId,
        auth.tenantId,
        now,
        ...(scopedBranchId ? [scopedBranchId] : []),
      ],
    },
  ]);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found in your scope.');
  }
}

export async function archiveMerchant(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  merchantId: string,
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'merchants.write');
  const scopedBranchId = getScopedBranchId(auth);

  const existing = await db.first<{ id: string; branch_id: string | null }>(
    `SELECT id, branch_id FROM merchants WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [merchantId, auth.tenantId],
  );
  if (!existing || (scopedBranchId && existing.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found in your company.');
  }

  const now = new Date().toISOString();
  const archiveAudit = buildAuditStatement({
    tenantId: auth.tenantId,
    actorType: 'tenant',
    actorId: auth.userId,
    actorEmail: auth.email,
    action: 'merchant.archived',
    resourceType: 'merchant',
    resourceId: merchantId,
    outcome: 'success',
    ipAddress: meta.ipAddress,
  });
  const results = await db.batch([
    {
      sql: `UPDATE merchants SET status = 'archived', deleted_at = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL
              ${scopedBranchId ? 'AND branch_id = ?' : ''}`,
      params: scopedBranchId
        ? [now, now, merchantId, auth.tenantId, scopedBranchId]
        : [now, now, merchantId, auth.tenantId],
    },
    {
      sql: `INSERT INTO audit_logs (
              id, tenant_id, actor_type, actor_id, actor_email,
              action, resource_type, resource_id, outcome,
              metadata_json, ip_address, created_at
            )
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE EXISTS (
              SELECT 1 FROM merchants
              WHERE id = ? AND tenant_id = ? AND deleted_at = ?
                ${scopedBranchId ? 'AND branch_id = ?' : ''}
            )`,
      params: [
        ...archiveAudit.params,
        merchantId,
        auth.tenantId,
        now,
        ...(scopedBranchId ? [scopedBranchId] : []),
      ],
    },
  ]);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found in your scope.');
  }
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export async function listCustomers(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  options: { search?: string | null; limit?: number; offset?: number } = {},
): Promise<CustomerDTO[]> {
  assertPermission(auth, 'customers.read');
  const scopedBranchId = getScopedBranchId(auth);
  const limit = options.limit ?? 100;
  const offset = options.offset ?? 0;

  const whereParts = [`c.tenant_id = ?`, `c.deleted_at IS NULL`];
  const params: Array<string | number> = [auth.tenantId];

  if (options.search?.trim()) {
    const pattern = `%${options.search.trim().toLowerCase()}%`;
    whereParts.push(`(LOWER(c.full_name) LIKE ? OR LOWER(c.phone) LIKE ? OR LOWER(c.city) LIKE ?)`);
    params.push(pattern, pattern, pattern);
  }
  params.push(limit, offset);

  const countBranchSql = scopedBranchId ? 'AND s.branch_id = ?' : '';
  const queryParams = scopedBranchId ? [scopedBranchId, ...params] : params;

  const rows = await db.all<{
    id: string;
    full_name: string;
    phone: string;
    email: string | null;
    city: string;
    district: string | null;
    address: string | null;
    notes: string | null;
    status: CustomerDTO['status'];
    shipment_count: number;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       c.id, c.full_name, c.phone, c.email, c.city, c.district, c.address, c.notes, c.status,
       c.created_at, c.updated_at,
       (SELECT COUNT(*) FROM shipments s WHERE s.tenant_id = c.tenant_id AND s.customer_id = c.id ${countBranchSql} AND s.deleted_at IS NULL) AS shipment_count
     FROM customers c
     WHERE ${whereParts.join(' AND ')}
     ORDER BY c.created_at DESC
     LIMIT ? OFFSET ?`,
    queryParams,
  );

  return rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    phone: r.phone,
    email: r.email,
    city: r.city,
    district: r.district,
    address: r.address,
    notes: r.notes,
    status: r.status,
    shipmentCount: Number(r.shipment_count ?? 0),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createCustomer(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    fullName: string;
    phone: string;
    email?: string;
    city: string;
    district?: string;
    address?: string;
    notes?: string;
  },
  meta: RequestMeta,
): Promise<{ id: string }> {
  assertPermission(auth, 'customers.write');
  const id = generateId('cus');
  const now = new Date().toISOString();

  await db.batch([
    {
      sql: `INSERT INTO customers (
        id, tenant_id, full_name, phone, email, city, district, address, notes, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      params: [
        id,
        auth.tenantId,
        input.fullName,
        input.phone,
        input.email || null,
        input.city,
        input.district || null,
        input.address || null,
        input.notes || null,
        now,
        now,
      ],
    },
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'customer.created',
      resourceType: 'customer',
      resourceId: id,
      outcome: 'success',
      metadata: { city: input.city },
      ipAddress: meta.ipAddress,
    }),
  ]);

  return { id };
}

export async function updateCustomer(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  customerId: string,
  input: {
    fullName: string;
    phone: string;
    email?: string | null;
    city: string;
    district?: string | null;
    address?: string | null;
    notes?: string | null;
  },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'customers.write');
  const existing = await db.first<{ id: string }>(
    `SELECT id FROM customers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [customerId, auth.tenantId],
  );
  if (!existing) {
    throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found in your company.');
  }

  const now = new Date().toISOString();
  await db.batch([
    {
      sql: `UPDATE customers
            SET full_name = ?, phone = ?, email = ?, city = ?, district = ?, address = ?, notes = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      params: [
        input.fullName,
        input.phone,
        input.email || null,
        input.city,
        input.district ?? null,
        input.address ?? null,
        input.notes ?? null,
        now,
        customerId,
        auth.tenantId,
      ],
    },
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'customer.updated',
      resourceType: 'customer',
      resourceId: customerId,
      outcome: 'success',
      ipAddress: meta.ipAddress,
    }),
  ]);
}

export async function archiveCustomer(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  customerId: string,
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'customers.write');
  const existing = await db.first<{ id: string }>(
    `SELECT id FROM customers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [customerId, auth.tenantId],
  );
  if (!existing) {
    throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found in your company.');
  }

  const now = new Date().toISOString();
  await db.batch([
    {
      sql: `UPDATE customers SET status = 'archived', deleted_at = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      params: [now, now, customerId, auth.tenantId],
    },
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'customer.archived',
      resourceType: 'customer',
      resourceId: customerId,
      outcome: 'success',
      ipAddress: meta.ipAddress,
    }),
  ]);
}
