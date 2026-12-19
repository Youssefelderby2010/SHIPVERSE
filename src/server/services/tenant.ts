import type { DatabaseAdapter } from '../db/types.ts';
import { AppError, isConstraintError } from '../errors.ts';
import { generateId, hashPassword } from '../security/crypto.ts';
import {
  buildAuditStatement,
  sanitizeAuditMetadata,
  writeAuditLog,
  type AuditEntry,
} from './audit.ts';
import { assertPermission, type RequestMeta, type TenantAuthContext } from './auth.ts';
import type {
  AuditLogDTO,
  BillingCycle,
  BranchDTO,
  CourierDTO,
  RoleDTO,
  SubscriptionPlan,
  SubscriptionStatus,
  TenantOverview,
  TenantRoleCode,
  TenantStatus,
  TenantUserDTO,
  VehicleType,
} from '../../shared/types.ts';

function parseMetaJson(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Unified branch archiving dependency policy (A.9):
 * Any non-archived user (`deleted_at IS NULL AND status != 'archived'`, covering
 * 'active', 'invited', and 'suspended') blocks branch archiving so suspended or
 * invited accounts are never orphaned on an archived branch when later reactivated.
 * The same rule applies to non-archived couriers ('active', 'inactive', 'suspended').
 * Archived records (`status = 'archived'` or `deleted_at IS NOT NULL`) are preserved
 * intact and do not block archiving.
 */
const BLOCKING_USER_CONDITION = `deleted_at IS NULL AND status != 'archived'`;
const BLOCKING_COURIER_CONDITION = `deleted_at IS NULL AND status != 'archived'`;

function buildConditionalAuditStatement(
  entry: AuditEntry,
  whereClause: string,
  whereParams: ReadonlyArray<string | null> = [],
) {
  const safeMeta = sanitizeAuditMetadata(entry.metadata);
  return {
    sql: `
      INSERT INTO audit_logs (
        id, tenant_id, actor_type, actor_id, actor_email,
        action, resource_type, resource_id, outcome,
        metadata_json, ip_address, created_at
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE ${whereClause}
    `,
    params: [
      generateId('aud'),
      entry.tenantId ?? null,
      entry.actorType,
      entry.actorId ?? null,
      entry.actorEmail ?? null,
      entry.action,
      entry.resourceType,
      entry.resourceId ?? null,
      entry.outcome ?? 'success',
      safeMeta ? JSON.stringify(safeMeta) : null,
      entry.ipAddress ?? null,
      new Date().toISOString(),
      ...whereParams,
    ] as const,
  };
}

/**
 * Resolves the mandatory branch scope for branch_manager accounts from the
 * server-verified auth session (never from client input). Fails closed if missing.
 */
function getScopedBranchId(auth: TenantAuthContext): string | null {
  if (auth.role !== 'branch_manager') {
    return null;
  }
  if (!auth.branchId) {
    throw new AppError(
      403,
      'BRANCH_SCOPE_REQUIRED',
      'Branch manager account must be assigned to a branch.',
    );
  }
  return auth.branchId;
}

async function assertBranchBelongsToTenant(
  db: DatabaseAdapter,
  tenantId: string,
  branchId: string,
): Promise<void> {
  const row = await db.first<{ id: string }>(
    `SELECT id FROM branches WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [branchId, tenantId],
  );
  if (!row) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
  }
}

async function getTenantSubscriptionLimits(
  db: DatabaseAdapter,
  tenantId: string,
): Promise<{ maxBranches: number; maxUsers: number; maxCouriers: number } | null> {
  const sub = await db.first<{
    max_branches: number;
    max_users: number;
    max_couriers: number;
  }>(
    `SELECT max_branches, max_users, max_couriers
     FROM tenant_subscriptions
     WHERE tenant_id = ?`,
    [tenantId],
  );
  if (!sub) return null;
  return {
    maxBranches: Number(sub.max_branches),
    maxUsers: Number(sub.max_users),
    maxCouriers: Number(sub.max_couriers),
  };
}

export async function getTenantOverview(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<TenantOverview> {
  assertPermission(auth, 'tenant.profile.read');

  // tenantId (and branchId for branch_manager) are strictly sourced from the verified session.
  const tenantId = auth.tenantId;
  const scopedBranchId = getScopedBranchId(auth);

  const [
    tenant,
    sub,
    branches,
    users,
    couriers,
    audits,
    shipmentsCount,
    deliveredCount,
    merchantsCount,
    openComplaintsCount,
    unreadNotificationsCount,
  ] = await Promise.all([
    db.first<{
      id: string;
      slug: string;
      name_ar: string;
      name_en: string | null;
      email: string;
      phone: string;
      country_code: string;
      currency_code: string;
      timezone: string;
      status: TenantStatus;
    }>(
      `SELECT id, slug, name_ar, name_en, email, phone, country_code, currency_code, timezone, status
       FROM tenants WHERE id = ? AND deleted_at IS NULL`,
      [tenantId],
    ),
    db.first<{
      plan_code: SubscriptionPlan;
      status: SubscriptionStatus;
      billing_cycle: BillingCycle;
      max_branches: number;
      max_users: number;
      max_couriers: number;
      ends_at: string | null;
    }>(
      `SELECT plan_code, status, billing_cycle, max_branches, max_users, max_couriers, ends_at
       FROM tenant_subscriptions WHERE tenant_id = ?`,
      [tenantId],
    ),
    scopedBranchId
      ? db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM branches WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL`,
          [tenantId, scopedBranchId],
        )
      : db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM branches WHERE tenant_id = ? AND deleted_at IS NULL`,
          [tenantId],
        ),
    scopedBranchId
      ? db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM users WHERE tenant_id = ? AND branch_id = ? AND deleted_at IS NULL`,
          [tenantId, scopedBranchId],
        )
      : db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM users WHERE tenant_id = ? AND deleted_at IS NULL`,
          [tenantId],
        ),
    scopedBranchId
      ? db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM couriers WHERE tenant_id = ? AND branch_id = ? AND deleted_at IS NULL`,
          [tenantId, scopedBranchId],
        )
      : db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM couriers WHERE tenant_id = ? AND deleted_at IS NULL`,
          [tenantId],
        ),
    scopedBranchId
      ? Promise.resolve({ count: 0 })
      : db.first<{ count: number }>(
          `SELECT COUNT(*) AS count FROM audit_logs WHERE tenant_id = ?`,
          [tenantId],
        ),
    scopedBranchId
      ? db
          .first<{ count: number }>(
            `SELECT COUNT(*) AS count FROM shipments WHERE tenant_id = ? AND branch_id = ? AND deleted_at IS NULL`,
            [tenantId, scopedBranchId],
          )
          .catch(() => ({ count: 0 }))
      : db
          .first<{ count: number }>(
            `SELECT COUNT(*) AS count FROM shipments WHERE tenant_id = ? AND deleted_at IS NULL`,
            [tenantId],
          )
          .catch(() => ({ count: 0 })),
    scopedBranchId
      ? db
          .first<{ count: number }>(
            `SELECT COUNT(*) AS count FROM shipments WHERE tenant_id = ? AND branch_id = ? AND status = 'delivered' AND deleted_at IS NULL`,
            [tenantId, scopedBranchId],
          )
          .catch(() => ({ count: 0 }))
      : db
          .first<{ count: number }>(
            `SELECT COUNT(*) AS count FROM shipments WHERE tenant_id = ? AND status = 'delivered' AND deleted_at IS NULL`,
            [tenantId],
          )
          .catch(() => ({ count: 0 })),
    scopedBranchId
      ? db
          .first<{ count: number }>(
            `SELECT COUNT(*) AS count FROM merchants WHERE tenant_id = ? AND (branch_id = ? OR branch_id IS NULL) AND deleted_at IS NULL`,
            [tenantId, scopedBranchId],
          )
          .catch(() => ({ count: 0 }))
      : db
          .first<{ count: number }>(
            `SELECT COUNT(*) AS count FROM merchants WHERE tenant_id = ? AND deleted_at IS NULL`,
            [tenantId],
          )
          .catch(() => ({ count: 0 })),
    scopedBranchId
      ? db
          .first<{ count: number }>(
            `SELECT COUNT(*) AS count FROM complaints WHERE tenant_id = ? AND branch_id = ? AND status IN ('open', 'investigating')`,
            [tenantId, scopedBranchId],
          )
          .catch(() => ({ count: 0 }))
      : db
          .first<{ count: number }>(
            `SELECT COUNT(*) AS count FROM complaints WHERE tenant_id = ? AND status IN ('open', 'investigating')`,
            [tenantId],
          )
          .catch(() => ({ count: 0 })),
    db
      .first<{ count: number }>(
        `SELECT COUNT(*) AS count FROM notifications WHERE tenant_id = ? AND (user_id IS NULL OR user_id = ?) AND is_read = 0`,
        [tenantId, auth.userId],
      )
      .catch(() => ({ count: 0 })),
  ]);

  if (!tenant) {
    throw new AppError(404, 'TENANT_NOT_FOUND', 'Company record not found.');
  }

  return {
    tenant: {
      id: tenant.id,
      slug: tenant.slug,
      nameAr: tenant.name_ar,
      nameEn: tenant.name_en,
      email: tenant.email,
      phone: tenant.phone,
      countryCode: tenant.country_code,
      currencyCode: tenant.currency_code,
      timezone: tenant.timezone,
      status: tenant.status,
    },
    subscription: sub
      ? {
          planCode: sub.plan_code,
          status: sub.status,
          billingCycle: sub.billing_cycle,
          maxBranches: Number(sub.max_branches),
          maxUsers: Number(sub.max_users),
          maxCouriers: Number(sub.max_couriers),
          endsAt: sub.ends_at,
          isExpired: Boolean(sub.ends_at && Date.parse(sub.ends_at) <= Date.now()),
        }
      : null,
    counts: {
      branches: Number(branches?.count ?? 0),
      users: Number(users?.count ?? 0),
      couriers: Number(couriers?.count ?? 0),
      auditLogs: Number(audits?.count ?? 0),
      shipments: Number(shipmentsCount?.count ?? 0),
      deliveredShipments: Number(deliveredCount?.count ?? 0),
      merchants: Number(merchantsCount?.count ?? 0),
      openComplaints: Number(openComplaintsCount?.count ?? 0),
      unreadNotifications: Number(unreadNotificationsCount?.count ?? 0),
    },
  };
}

export async function updateTenantProfile(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    nameAr: string;
    nameEn?: string | null;
    phone: string;
    city?: string;
    timezone?: string;
    currencyCode?: string;
  },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'tenant.profile.write');
  const now = new Date().toISOString();

  const stmts: Array<{ sql: string; params: ReadonlyArray<string | null> }> = [
    {
      sql: `UPDATE tenants
            SET name_ar = ?,
                name_en = ?,
                phone = ?,
                timezone = COALESCE(?, timezone),
                currency_code = COALESCE(?, currency_code),
                updated_at = ?
            WHERE id = ? AND deleted_at IS NULL`,
      params: [
        input.nameAr,
        input.nameEn ?? null,
        input.phone,
        input.timezone ?? null,
        input.currencyCode ?? null,
        now,
        auth.tenantId,
      ],
    },
  ];
  if (input.city) {
    stmts.push({
      sql: `UPDATE branches
            SET city = ?, updated_at = ?
            WHERE tenant_id = ? AND is_headquarters = 1 AND deleted_at IS NULL`,
      params: [input.city, now, auth.tenantId],
    });
  }
  stmts.push(
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'tenant.profile.updated',
      resourceType: 'tenant',
      resourceId: auth.tenantId,
      outcome: 'success',
      metadata: { nameAr: input.nameAr, city: input.city ?? null },
      ipAddress: meta.ipAddress,
    }),
  );

  await db.batch(stmts);
}

export async function listBranches(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<BranchDTO[]> {
  assertPermission(auth, 'branches.read');
  const scopedBranchId = getScopedBranchId(auth);

  const whereSql = scopedBranchId
    ? `WHERE b.tenant_id = ? AND b.id = ? AND b.deleted_at IS NULL`
    : `WHERE b.tenant_id = ? AND b.deleted_at IS NULL`;
  const params = scopedBranchId ? [auth.tenantId, scopedBranchId] : [auth.tenantId];

  const rows = await db.all<{
    id: string;
    code: string;
    name_ar: string;
    name_en: string | null;
    city: string;
    address: string | null;
    phone: string | null;
    is_headquarters: number;
    status: BranchDTO['status'];
    courier_count: number;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       b.id, b.code, b.name_ar, b.name_en, b.city, b.address, b.phone,
       b.is_headquarters, b.status, b.created_at, b.updated_at,
       (SELECT COUNT(*) FROM couriers c WHERE c.tenant_id = b.tenant_id AND c.branch_id = b.id AND c.deleted_at IS NULL) AS courier_count
     FROM branches b
     ${whereSql}
     ORDER BY b.is_headquarters DESC, b.created_at DESC`,
    params,
  );

  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    city: row.city,
    address: row.address,
    phone: row.phone,
    isHeadquarters: row.is_headquarters === 1,
    status: row.status,
    courierCount: Number(row.courier_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function createBranch(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    code: string;
    nameAr: string;
    nameEn?: string;
    city: string;
    address?: string;
    phone?: string;
    isHeadquarters?: boolean;
  },
  meta: RequestMeta,
): Promise<{ id: string }> {
  assertPermission(auth, 'branches.write');
  if (getScopedBranchId(auth) !== null) {
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Branch managers cannot create branches.');
  }

  const limits = await getTenantSubscriptionLimits(db, auth.tenantId);
  if (limits) {
    const countRow = await db.first<{ count: number }>(
      `SELECT COUNT(*) AS count FROM branches WHERE tenant_id = ? AND deleted_at IS NULL`,
      [auth.tenantId],
    );
    if (Number(countRow?.count ?? 0) >= limits.maxBranches) {
      throw new AppError(403, 'PLAN_LIMIT_REACHED', 'Branch limit reached for your current plan.');
    }
  }

  const id = generateId('brn');
  const now = new Date().toISOString();

  try {
    await db.batch([
      {
        sql: `INSERT INTO branches (
          id, tenant_id, code, name_ar, name_en, city, address, phone,
          is_headquarters, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        params: [
          id,
          auth.tenantId,
          input.code,
          input.nameAr,
          input.nameEn || null,
          input.city,
          input.address || null,
          input.phone || null,
          input.isHeadquarters ? 1 : 0,
          now,
          now,
        ],
      },
      buildAuditStatement({
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'branch.created',
        resourceType: 'branch',
        resourceId: id,
        outcome: 'success',
        metadata: { code: input.code, city: input.city },
        ipAddress: meta.ipAddress,
      }),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(
        409,
        'DUPLICATE_BRANCH_CODE',
        'Branch code already exists in your company.',
      );
    }
    throw error;
  }

  return { id };
}

export async function updateBranch(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  branchId: string,
  input: {
    nameAr: string;
    nameEn?: string | null;
    city: string;
    address?: string | null;
    phone?: string | null;
    status?: 'active' | 'inactive';
  },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'branches.write');
  const scopedBranchId = getScopedBranchId(auth);
  if (scopedBranchId !== null && branchId !== scopedBranchId) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'branch.update',
      resourceType: 'branch',
      resourceId: branchId,
      outcome: 'denied',
      metadata: { reason: 'branch_scope_violation' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'You can only manage your assigned branch.');
  }
  await assertBranchBelongsToTenant(db, auth.tenantId, branchId);

  const now = new Date().toISOString();
  await db.batch([
    {
      sql: `UPDATE branches
            SET name_ar = ?, name_en = ?, city = ?, address = ?, phone = ?,
                status = COALESCE(?, status), updated_at = ?
            WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      params: [
        input.nameAr,
        input.nameEn ?? null,
        input.city,
        input.address ?? null,
        input.phone ?? null,
        input.status ?? null,
        now,
        branchId,
        auth.tenantId,
      ],
    },
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'branch.updated',
      resourceType: 'branch',
      resourceId: branchId,
      outcome: 'success',
      metadata: { nameAr: input.nameAr, status: input.status ?? null },
      ipAddress: meta.ipAddress,
    }),
  ]);
}

export async function archiveBranch(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  branchId: string,
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'branches.write');
  const scopedBranchId = getScopedBranchId(auth);

  const branch = await db.first<{ id: string; is_headquarters: number }>(
    `SELECT id, is_headquarters FROM branches WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [branchId, auth.tenantId],
  );
  if (!branch) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'branch.archive',
      resourceType: 'branch',
      resourceId: branchId,
      outcome: 'denied',
      metadata: { reason: 'not_in_tenant' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
  }

  if (scopedBranchId !== null && branch.id !== scopedBranchId) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'branch.archive',
      resourceType: 'branch',
      resourceId: branchId,
      outcome: 'denied',
      metadata: { reason: 'branch_scope_violation' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'You can only manage your assigned branch.');
  }

  if (branch.is_headquarters === 1) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'branch.archive',
      resourceType: 'branch',
      resourceId: branchId,
      outcome: 'denied',
      metadata: { reason: 'headquarters_protected' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(
      409,
      'CANNOT_ARCHIVE_HEADQUARTERS',
      'Cannot archive the headquarters branch.',
    );
  }

  // Atomic check-and-archive inside a single transaction batch (SQLite & Cloudflare D1).
  // Guards against concurrent user/courier creation or duplicate archive requests.
  const now = new Date().toISOString();
  const [archiveResult] = await db.batch([
    {
      sql: `UPDATE branches
            SET status = 'archived', deleted_at = ?, updated_at = ?
            WHERE id = ?
              AND tenant_id = ?
              AND deleted_at IS NULL
              AND is_headquarters = 0
              AND NOT EXISTS (
                SELECT 1 FROM users
                WHERE users.tenant_id = branches.tenant_id
                  AND users.branch_id = branches.id
                  AND ${BLOCKING_USER_CONDITION}
              )
              AND NOT EXISTS (
                SELECT 1 FROM couriers
                WHERE couriers.tenant_id = branches.tenant_id
                  AND couriers.branch_id = branches.id
                  AND ${BLOCKING_COURIER_CONDITION}
              )`,
      params: [now, now, branchId, auth.tenantId],
    },
    buildConditionalAuditStatement(
      {
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'branch.archived',
        resourceType: 'branch',
        resourceId: branchId,
        outcome: 'success',
        ipAddress: meta.ipAddress,
      },
      `changes() > 0`,
    ),
  ]);

  if ((archiveResult?.changes ?? 0) === 1) {
    return;
  }

  // Diagnose why the atomic archive declined so we return the exact status & audit reason.
  const currentBranch = await db.first<{
    id: string;
    is_headquarters: number;
    deleted_at: string | null;
  }>(`SELECT id, is_headquarters, deleted_at FROM branches WHERE id = ? AND tenant_id = ?`, [
    branchId,
    auth.tenantId,
  ]);
  if (!currentBranch || currentBranch.deleted_at !== null) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'branch.archive',
      resourceType: 'branch',
      resourceId: branchId,
      outcome: 'denied',
      metadata: { reason: currentBranch ? 'already_archived' : 'not_in_tenant' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
  }

  if (currentBranch.is_headquarters === 1) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'branch.archive',
      resourceType: 'branch',
      resourceId: branchId,
      outcome: 'denied',
      metadata: { reason: 'headquarters_protected' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(
      409,
      'CANNOT_ARCHIVE_HEADQUARTERS',
      'Cannot archive the headquarters branch.',
    );
  }

  const blockingUsers = await db.first<{ count: number }>(
    `SELECT COUNT(*) AS count
     FROM users
     WHERE tenant_id = ? AND branch_id = ? AND ${BLOCKING_USER_CONDITION}`,
    [auth.tenantId, branchId],
  );
  if (Number(blockingUsers?.count ?? 0) > 0) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'branch.archive',
      resourceType: 'branch',
      resourceId: branchId,
      outcome: 'denied',
      metadata: { reason: 'branch_has_users', blockingCount: Number(blockingUsers?.count ?? 0) },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(
      409,
      'BRANCH_HAS_USERS',
      'Cannot archive a branch that still has non-archived users (active, invited, or suspended) assigned.',
    );
  }

  const blockingCouriers = await db.first<{ count: number }>(
    `SELECT COUNT(*) AS count
     FROM couriers
     WHERE tenant_id = ? AND branch_id = ? AND ${BLOCKING_COURIER_CONDITION}`,
    [auth.tenantId, branchId],
  );
  if (Number(blockingCouriers?.count ?? 0) > 0) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'branch.archive',
      resourceType: 'branch',
      resourceId: branchId,
      outcome: 'denied',
      metadata: {
        reason: 'branch_has_couriers',
        blockingCount: Number(blockingCouriers?.count ?? 0),
      },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(
      409,
      'BRANCH_HAS_COURIERS',
      'Cannot archive a branch that still has non-archived couriers (active, inactive, or suspended) assigned.',
    );
  }

  await writeAuditLog(db, {
    tenantId: auth.tenantId,
    actorType: 'tenant',
    actorId: auth.userId,
    actorEmail: auth.email,
    action: 'branch.archive',
    resourceType: 'branch',
    resourceId: branchId,
    outcome: 'denied',
    metadata: { reason: 'archive_conflict' },
    ipAddress: meta.ipAddress,
  });
  throw new AppError(
    409,
    'BRANCH_ARCHIVE_CONFLICT',
    'Branch could not be archived due to a concurrent update. Please try again.',
  );
}

export async function listTenantRoles(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<RoleDTO[]> {
  assertPermission(auth, 'users.read');

  const roles = await db.all<{
    id: string;
    code: string;
    name_ar: string;
    name_en: string;
    scope: 'platform' | 'tenant';
  }>(
    `SELECT id, code, name_ar, name_en, scope FROM roles WHERE scope = 'tenant' ORDER BY code ASC`,
  );

  const perms = await db.all<{ role_id: string; code: string }>(
    `SELECT rp.role_id, p.code
     FROM role_permissions rp
     INNER JOIN permissions p ON p.id = rp.permission_id
     INNER JOIN roles r ON r.id = rp.role_id
     WHERE r.scope = 'tenant' AND p.scope = 'tenant'`,
  );

  const byRole = new Map<string, string[]>();
  for (const row of perms) {
    const arr = byRole.get(row.role_id) ?? [];
    arr.push(row.code);
    byRole.set(row.role_id, arr);
  }

  return roles.map((r) => ({
    id: r.id,
    code: r.code,
    nameAr: r.name_ar,
    nameEn: r.name_en,
    scope: r.scope,
    permissions: byRole.get(r.id) ?? [],
  }));
}

export async function listTenantUsers(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<TenantUserDTO[]> {
  assertPermission(auth, 'users.read');
  const scopedBranchId = getScopedBranchId(auth);

  const whereSql = scopedBranchId
    ? `WHERE u.tenant_id = ? AND u.branch_id = ? AND u.deleted_at IS NULL`
    : `WHERE u.tenant_id = ? AND u.deleted_at IS NULL`;
  const params = scopedBranchId ? [auth.tenantId, scopedBranchId] : [auth.tenantId];

  const users = await db.all<{
    id: string;
    branch_id: string | null;
    branch_name_ar: string | null;
    email: string;
    full_name: string;
    phone: string | null;
    status: TenantUserDTO['status'];
    last_login_at: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       u.id, u.branch_id, b.name_ar AS branch_name_ar, u.email, u.full_name,
       u.phone, u.status, u.last_login_at, u.created_at, u.updated_at
     FROM users u
     LEFT JOIN branches b ON b.id = u.branch_id AND b.tenant_id = u.tenant_id
     ${whereSql}
     ORDER BY u.created_at DESC`,
    params,
  );

  const roleAssignments = await db.all<{ user_id: string; code: string }>(
    `SELECT ur.user_id, r.code
     FROM user_roles ur
     INNER JOIN roles r ON r.id = ur.role_id
     WHERE ur.tenant_id = ? AND r.scope = 'tenant'`,
    [auth.tenantId],
  );

  const roleMap = new Map<string, string[]>();
  for (const row of roleAssignments) {
    const arr = roleMap.get(row.user_id) ?? [];
    arr.push(row.code);
    roleMap.set(row.user_id, arr);
  }

  const courierLinks = await db
    .all<{ user_id: string; courier_id: string; courier_name: string }>(
      `SELECT l.user_id, l.courier_id, c.full_name AS courier_name
       FROM courier_user_links l
       INNER JOIN couriers c ON c.id = l.courier_id AND c.tenant_id = l.tenant_id
       WHERE l.tenant_id = ?`,
      [auth.tenantId],
    )
    .catch(() => []);
  const courierMap = new Map(courierLinks.map((l) => [l.user_id, l]));

  return users.map((u) => {
    const link = courierMap.get(u.id);
    return {
      id: u.id,
      branchId: u.branch_id,
      branchNameAr: u.branch_name_ar,
      linkedCourierId: link?.courier_id ?? null,
      linkedCourierName: link?.courier_name ?? null,
      email: u.email,
      fullName: u.full_name,
      phone: u.phone,
      status: u.status,
      roleCodes: roleMap.get(u.id) ?? [],
      lastLoginAt: u.last_login_at,
      createdAt: u.created_at,
      updatedAt: u.updated_at,
    };
  });
}

export async function createTenantUser(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
    branchId?: string | null;
    roleCode: TenantRoleCode;
    courierId?: string | null;
  },
  meta: RequestMeta,
): Promise<{ id: string }> {
  assertPermission(auth, 'users.write');
  const scopedBranchId = getScopedBranchId(auth);

  if (scopedBranchId !== null && input.branchId !== scopedBranchId) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'user.create',
      resourceType: 'user',
      outcome: 'denied',
      metadata: { reason: 'branch_scope_violation' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'You can only add users to your own branch.');
  }

  if (input.roleCode === 'branch_manager' && !input.branchId) {
    throw new AppError(
      400,
      'BRANCH_REQUIRED_FOR_MANAGER',
      'A branch must be assigned when creating a branch manager.',
    );
  }

  const normalizedCourierId = input.courierId?.trim() || null;
  if (normalizedCourierId) {
    const courierRow = await db.first<{ id: string; branch_id: string }>(
      `SELECT id, branch_id FROM couriers
       WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'`,
      [normalizedCourierId, auth.tenantId],
    );
    if (!courierRow || (scopedBranchId !== null && courierRow.branch_id !== scopedBranchId)) {
      throw new AppError(404, 'COURIER_NOT_FOUND', 'Courier not found in your company.');
    }
    const existingLink = await db.first<{ user_id: string }>(
      `SELECT user_id FROM courier_user_links WHERE tenant_id = ? AND courier_id = ?`,
      [auth.tenantId, normalizedCourierId],
    );
    if (existingLink) {
      throw new AppError(
        409,
        'COURIER_ALREADY_LINKED',
        'This courier is already linked to another user account.',
      );
    }
  }

  const limits = await getTenantSubscriptionLimits(db, auth.tenantId);
  if (limits) {
    const countRow = await db.first<{ count: number }>(
      `SELECT COUNT(*) AS count FROM users WHERE tenant_id = ? AND deleted_at IS NULL`,
      [auth.tenantId],
    );
    if (Number(countRow?.count ?? 0) >= limits.maxUsers) {
      throw new AppError(403, 'PLAN_LIMIT_REACHED', 'User limit reached for your current plan.');
    }
  }

  if (input.branchId) {
    await assertBranchBelongsToTenant(db, auth.tenantId, input.branchId);
  }

  const role = await db.first<{ id: string }>(
    `SELECT id FROM roles WHERE scope = 'tenant' AND code = ?`,
    [input.roleCode],
  );
  if (!role) {
    throw new AppError(400, 'INVALID_ROLE', 'Invalid company role.');
  }

  const userId = generateId('usr');
  const userRoleId = generateId('url');
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(input.password);

  try {
    if (input.branchId) {
      const batchStmts: Array<{ sql: string; params: ReadonlyArray<string | null> }> = [
        {
          sql: `INSERT INTO users (
            id, tenant_id, branch_id, email, full_name, phone, password_hash, status, created_at, updated_at
          )
          SELECT ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?
          WHERE EXISTS (
            SELECT 1 FROM branches
            WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'
          )`,
          params: [
            userId,
            auth.tenantId,
            input.branchId,
            input.email,
            input.fullName,
            input.phone || null,
            passwordHash,
            now,
            now,
            input.branchId,
            auth.tenantId,
          ],
        },
        {
          sql: `INSERT INTO user_roles (id, tenant_id, user_id, role_id, assigned_by, created_at)
                SELECT ?, ?, ?, ?, ?, ?
                WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND tenant_id = ?)`,
          params: [
            userRoleId,
            auth.tenantId,
            userId,
            role.id,
            auth.userId,
            now,
            userId,
            auth.tenantId,
          ],
        },
      ];
      if (normalizedCourierId) {
        batchStmts.push({
          sql: `INSERT INTO courier_user_links (tenant_id, user_id, courier_id, created_at)
                SELECT ?, ?, ?, ?
                WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND tenant_id = ?)
                  AND EXISTS (SELECT 1 FROM couriers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived')`,
          params: [
            auth.tenantId,
            userId,
            normalizedCourierId,
            now,
            userId,
            auth.tenantId,
            normalizedCourierId,
            auth.tenantId,
          ],
        });
      }
      batchStmts.push(
        buildConditionalAuditStatement(
          {
            tenantId: auth.tenantId,
            actorType: 'tenant',
            actorId: auth.userId,
            actorEmail: auth.email,
            action: 'user.created',
            resourceType: 'user',
            resourceId: userId,
            outcome: 'success',
            metadata: {
              email: input.email,
              roleCode: input.roleCode,
              courierId: normalizedCourierId,
            },
            ipAddress: meta.ipAddress,
          },
          `EXISTS (SELECT 1 FROM users WHERE id = ? AND tenant_id = ?)`,
          [userId, auth.tenantId],
        ),
      );
      const [userInsert] = await db.batch(batchStmts);
      if ((userInsert?.changes ?? 0) === 0) {
        throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
      }
    } else {
      const batchStmts: Array<{ sql: string; params: ReadonlyArray<string | null> }> = [
        {
          sql: `INSERT INTO users (
            id, tenant_id, branch_id, email, full_name, phone, password_hash, status, created_at, updated_at
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, 'active', ?, ?)`,
          params: [
            userId,
            auth.tenantId,
            input.email,
            input.fullName,
            input.phone || null,
            passwordHash,
            now,
            now,
          ],
        },
        {
          sql: `INSERT INTO user_roles (id, tenant_id, user_id, role_id, assigned_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?)`,
          params: [userRoleId, auth.tenantId, userId, role.id, auth.userId, now],
        },
      ];
      if (normalizedCourierId) {
        batchStmts.push({
          sql: `INSERT INTO courier_user_links (tenant_id, user_id, courier_id, created_at)
                SELECT ?, ?, ?, ?
                WHERE EXISTS (SELECT 1 FROM couriers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL)`,
          params: [
            auth.tenantId,
            userId,
            normalizedCourierId,
            now,
            normalizedCourierId,
            auth.tenantId,
          ],
        });
      }
      batchStmts.push(
        buildAuditStatement({
          tenantId: auth.tenantId,
          actorType: 'tenant',
          actorId: auth.userId,
          actorEmail: auth.email,
          action: 'user.created',
          resourceType: 'user',
          resourceId: userId,
          outcome: 'success',
          metadata: {
            email: input.email,
            roleCode: input.roleCode,
            courierId: normalizedCourierId,
          },
          ipAddress: meta.ipAddress,
        }),
      );
      await db.batch(batchStmts);
    }
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(
        409,
        normalizedCourierId ? 'USER_OR_COURIER_CONFLICT' : 'EMAIL_TAKEN',
        normalizedCourierId
          ? 'Email is already registered or courier is already linked to another user.'
          : 'This email address is already registered.',
      );
    }
    throw error;
  }

  return { id: userId };
}

export async function updateTenantUser(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  targetUserId: string,
  input: {
    fullName: string;
    phone?: string | null;
    branchId?: string | null;
    status?: 'active' | 'suspended';
    roleCode?: TenantRoleCode;
    courierId?: string | null;
  },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'users.write');
  const scopedBranchId = getScopedBranchId(auth);

  const existing = await db.first<{ id: string; branch_id: string | null; updated_at: string }>(
    `SELECT id, branch_id, updated_at FROM users WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [targetUserId, auth.tenantId],
  );
  if (!existing || (scopedBranchId !== null && existing.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found in your company.');
  }

  const effectiveBranchId = input.branchId === undefined ? existing.branch_id : input.branchId;

  if (scopedBranchId !== null && effectiveBranchId !== scopedBranchId) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'user.update',
      resourceType: 'user',
      resourceId: targetUserId,
      outcome: 'denied',
      metadata: { reason: 'branch_scope_violation' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'You cannot move users to a different branch.');
  }

  if (targetUserId === auth.userId && input.status === 'suspended') {
    throw new AppError(400, 'SELF_SUSPEND_FORBIDDEN', 'You cannot suspend your own account.');
  }

  let effectiveRoleCode = input.roleCode;
  if (!effectiveRoleCode) {
    const existingRole = await db.first<{ code: string }>(
      `SELECT r.code
       FROM user_roles ur
       INNER JOIN roles r ON r.id = ur.role_id
       WHERE ur.tenant_id = ? AND ur.user_id = ? AND r.scope = 'tenant'
       LIMIT 1`,
      [auth.tenantId, targetUserId],
    );
    effectiveRoleCode = existingRole?.code as TenantRoleCode | undefined;
  }
  if (effectiveRoleCode === 'branch_manager' && !effectiveBranchId) {
    throw new AppError(
      400,
      'BRANCH_REQUIRED_FOR_MANAGER',
      'A branch must be assigned to a branch manager account.',
    );
  }

  let roleIdToAssign: string | null = null;
  if (input.roleCode) {
    if (targetUserId === auth.userId && input.roleCode !== 'company_admin') {
      throw new AppError(400, 'SELF_DEMOTION_FORBIDDEN', 'You cannot remove your own admin role.');
    }
    const role = await db.first<{ id: string }>(
      `SELECT id FROM roles WHERE scope = 'tenant' AND code = ?`,
      [input.roleCode],
    );
    if (!role) {
      throw new AppError(400, 'INVALID_ROLE', 'Invalid company role.');
    }
    roleIdToAssign = role.id;
  }

  if (effectiveBranchId) {
    await assertBranchBelongsToTenant(db, auth.tenantId, effectiveBranchId);
  }

  const normalizedCourierId =
    input.courierId === undefined ? undefined : input.courierId?.trim() || null;
  if (typeof normalizedCourierId === 'string') {
    const courierRow = await db.first<{ id: string; branch_id: string }>(
      `SELECT id, branch_id FROM couriers
       WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'`,
      [normalizedCourierId, auth.tenantId],
    );
    if (!courierRow || (scopedBranchId !== null && courierRow.branch_id !== scopedBranchId)) {
      throw new AppError(404, 'COURIER_NOT_FOUND', 'Courier not found in your company.');
    }
    const existingLink = await db.first<{ user_id: string }>(
      `SELECT user_id FROM courier_user_links WHERE tenant_id = ? AND courier_id = ? AND user_id != ?`,
      [auth.tenantId, normalizedCourierId, targetUserId],
    );
    if (existingLink) {
      throw new AppError(
        409,
        'COURIER_ALREADY_LINKED',
        'This courier is already linked to another user account.',
      );
    }
  }

  // Ensure monotonic timestamp so follow-up statements gated on `updated_at = now`
  // execute strictly when this UPDATE actually modified the row (even within the same ms).
  const prevUpdatedMs = Date.parse(existing.updated_at || '');
  const nowMs =
    Number.isFinite(prevUpdatedMs) && prevUpdatedMs >= Date.now() ? prevUpdatedMs + 1 : Date.now();
  const now = new Date(nowMs).toISOString();

  const whereParts = [`id = ?`, `tenant_id = ?`, `deleted_at IS NULL`];
  const whereParams: Array<string | null> = [targetUserId, auth.tenantId];
  if (scopedBranchId !== null) {
    whereParts.push(`branch_id = ?`);
    whereParams.push(scopedBranchId);
  }
  if (effectiveBranchId !== null) {
    whereParts.push(
      `EXISTS (SELECT 1 FROM branches WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived')`,
    );
    whereParams.push(effectiveBranchId, auth.tenantId);
  }

  const updatedRowGuard = `EXISTS (SELECT 1 FROM users WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND updated_at = ?)`;
  const updatedRowGuardParams = [targetUserId, auth.tenantId, now];

  const statements: Array<{ sql: string; params: ReadonlyArray<string | null> }> = [
    {
      sql: `UPDATE users
            SET full_name = ?, phone = ?, branch_id = ?,
                status = COALESCE(?, status), updated_at = ?
            WHERE ${whereParts.join(' AND ')}`,
      params: [
        input.fullName,
        input.phone ?? null,
        effectiveBranchId,
        input.status ?? null,
        now,
        ...whereParams,
      ],
    },
  ];

  if (roleIdToAssign) {
    statements.push({
      sql: `DELETE FROM user_roles WHERE tenant_id = ? AND user_id = ? AND ${updatedRowGuard}`,
      params: [auth.tenantId, targetUserId, ...updatedRowGuardParams],
    });
    statements.push({
      sql: `INSERT INTO user_roles (id, tenant_id, user_id, role_id, assigned_by, created_at)
            SELECT ?, ?, ?, ?, ?, ?
            WHERE ${updatedRowGuard}`,
      params: [
        generateId('url'),
        auth.tenantId,
        targetUserId,
        roleIdToAssign,
        auth.userId,
        now,
        ...updatedRowGuardParams,
      ],
    });
  }

  if (normalizedCourierId !== undefined) {
    statements.push({
      sql: `DELETE FROM courier_user_links WHERE tenant_id = ? AND user_id = ? AND ${updatedRowGuard}`,
      params: [auth.tenantId, targetUserId, ...updatedRowGuardParams],
    });
    if (typeof normalizedCourierId === 'string') {
      statements.push({
        sql: `INSERT INTO courier_user_links (tenant_id, user_id, courier_id, created_at)
              SELECT ?, ?, ?, ?
              WHERE ${updatedRowGuard}
                AND EXISTS (SELECT 1 FROM couriers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived')`,
        params: [
          auth.tenantId,
          targetUserId,
          normalizedCourierId,
          now,
          ...updatedRowGuardParams,
          normalizedCourierId,
          auth.tenantId,
        ],
      });
    }
  } else if (input.roleCode && input.roleCode !== 'courier') {
    statements.push({
      sql: `DELETE FROM courier_user_links WHERE tenant_id = ? AND user_id = ? AND ${updatedRowGuard}`,
      params: [auth.tenantId, targetUserId, ...updatedRowGuardParams],
    });
  }

  if (input.status === 'suspended') {
    statements.push({
      sql: `UPDATE sessions
            SET revoked_at = ?
            WHERE tenant_id = ? AND subject_type = 'tenant' AND subject_id = ? AND revoked_at IS NULL
              AND ${updatedRowGuard}`,
      params: [now, auth.tenantId, targetUserId, ...updatedRowGuardParams],
    });
  }

  statements.push(
    buildConditionalAuditStatement(
      {
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'user.updated',
        resourceType: 'user',
        resourceId: targetUserId,
        outcome: 'success',
        metadata: {
          branchId: effectiveBranchId,
          roleCode: input.roleCode ?? null,
          status: input.status ?? null,
        },
        ipAddress: meta.ipAddress,
      },
      updatedRowGuard,
      updatedRowGuardParams,
    ),
  );

  const [updateResult] = await db.batch(statements);
  if ((updateResult?.changes ?? 0) === 1) {
    return;
  }

  const currentUser = await db.first<{ id: string; branch_id: string | null }>(
    `SELECT id, branch_id FROM users WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [targetUserId, auth.tenantId],
  );
  if (!currentUser || (scopedBranchId !== null && currentUser.branch_id !== scopedBranchId)) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'user.update',
      resourceType: 'user',
      resourceId: targetUserId,
      outcome: 'denied',
      metadata: { reason: !currentUser ? 'not_in_tenant' : 'branch_scope_violation' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found in your company.');
  }

  if (effectiveBranchId !== null) {
    const activeBranch = await db.first<{ id: string }>(
      `SELECT id FROM branches
       WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'`,
      [effectiveBranchId, auth.tenantId],
    );
    if (!activeBranch) {
      await writeAuditLog(db, {
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'user.update',
        resourceType: 'user',
        resourceId: targetUserId,
        outcome: 'denied',
        metadata: { reason: 'target_branch_unavailable', branchId: effectiveBranchId },
        ipAddress: meta.ipAddress,
      });
      throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
    }
  }

  await writeAuditLog(db, {
    tenantId: auth.tenantId,
    actorType: 'tenant',
    actorId: auth.userId,
    actorEmail: auth.email,
    action: 'user.update',
    resourceType: 'user',
    resourceId: targetUserId,
    outcome: 'denied',
    metadata: { reason: 'update_conflict' },
    ipAddress: meta.ipAddress,
  });
  throw new AppError(
    409,
    'USER_UPDATE_CONFLICT',
    'User could not be updated due to a concurrent update. Please try again.',
  );
}

export async function archiveTenantUser(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  targetUserId: string,
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'users.write');
  const scopedBranchId = getScopedBranchId(auth);

  if (targetUserId === auth.userId) {
    throw new AppError(400, 'SELF_ARCHIVE_FORBIDDEN', 'You cannot archive your own account.');
  }

  const existing = await db.first<{ id: string; branch_id: string | null }>(
    `SELECT id, branch_id FROM users WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [targetUserId, auth.tenantId],
  );
  if (!existing || (scopedBranchId !== null && existing.branch_id !== scopedBranchId)) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found in your company.');
  }

  const now = new Date().toISOString();
  const archivedGuard = `EXISTS (
    SELECT 1 FROM users
    WHERE id = ? AND tenant_id = ? AND deleted_at = ?
      ${scopedBranchId !== null ? 'AND branch_id = ?' : ''}
  )`;
  const archivedGuardParams = [
    targetUserId,
    auth.tenantId,
    now,
    ...(scopedBranchId !== null ? [scopedBranchId] : []),
  ];
  const results = await db.batch([
    {
      sql: `UPDATE users SET status = 'archived', deleted_at = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL
              ${scopedBranchId !== null ? 'AND branch_id = ?' : ''}`,
      params:
        scopedBranchId !== null
          ? [now, now, targetUserId, auth.tenantId, scopedBranchId]
          : [now, now, targetUserId, auth.tenantId],
    },
    {
      sql: `UPDATE sessions SET revoked_at = ?
            WHERE tenant_id = ? AND subject_type = 'tenant' AND subject_id = ? AND revoked_at IS NULL
              AND ${archivedGuard}`,
      params: [now, auth.tenantId, targetUserId, ...archivedGuardParams],
    },
    buildConditionalAuditStatement(
      {
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'user.archived',
        resourceType: 'user',
        resourceId: targetUserId,
        outcome: 'success',
        ipAddress: meta.ipAddress,
      },
      archivedGuard,
      archivedGuardParams,
    ),
  ]);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found in your scope.');
  }
}

export async function listCouriers(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<CourierDTO[]> {
  assertPermission(auth, 'couriers.read');
  const scopedBranchId = getScopedBranchId(auth);

  const whereSql = scopedBranchId
    ? `WHERE c.tenant_id = ? AND c.branch_id = ? AND c.deleted_at IS NULL`
    : `WHERE c.tenant_id = ? AND c.deleted_at IS NULL`;
  const params = scopedBranchId ? [auth.tenantId, scopedBranchId] : [auth.tenantId];

  const rows = await db.all<{
    id: string;
    branch_id: string;
    branch_name_ar: string | null;
    code: string;
    full_name: string;
    phone: string;
    national_id: string | null;
    vehicle_type: VehicleType;
    vehicle_plate: string | null;
    status: CourierDTO['status'];
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       c.id, c.branch_id, b.name_ar AS branch_name_ar, c.code, c.full_name,
       c.phone, c.national_id, c.vehicle_type, c.vehicle_plate, c.status,
       c.created_at, c.updated_at
     FROM couriers c
     INNER JOIN branches b ON b.id = c.branch_id AND b.tenant_id = c.tenant_id
     ${whereSql}
     ORDER BY c.created_at DESC`,
    params,
  );

  const userLinks = await db
    .all<{ courier_id: string; user_id: string; email: string }>(
      `SELECT l.courier_id, l.user_id, u.email
       FROM courier_user_links l
       INNER JOIN users u ON u.id = l.user_id AND u.tenant_id = l.tenant_id
       WHERE l.tenant_id = ?`,
      [auth.tenantId],
    )
    .catch(() => []);
  const userLinkMap = new Map(userLinks.map((l) => [l.courier_id, l]));

  return rows.map((row) => {
    const link = userLinkMap.get(row.id);
    return {
      id: row.id,
      branchId: row.branch_id,
      branchNameAr: row.branch_name_ar,
      linkedUserId: link?.user_id ?? null,
      linkedUserEmail: link?.email ?? null,
      code: row.code,
      fullName: row.full_name,
      phone: row.phone,
      nationalId: row.national_id,
      vehicleType: row.vehicle_type,
      vehiclePlate: row.vehicle_plate,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

export async function createCourier(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    branchId: string;
    code: string;
    fullName: string;
    phone: string;
    nationalId?: string;
    vehicleType: VehicleType;
    vehiclePlate?: string;
  },
  meta: RequestMeta,
): Promise<{ id: string }> {
  assertPermission(auth, 'couriers.write');
  const scopedBranchId = getScopedBranchId(auth);

  if (scopedBranchId !== null && input.branchId !== scopedBranchId) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'courier.create',
      resourceType: 'courier',
      outcome: 'denied',
      metadata: { reason: 'branch_scope_violation' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(
      403,
      'BRANCH_ACCESS_DENIED',
      'You can only add couriers to your assigned branch.',
    );
  }

  const limits = await getTenantSubscriptionLimits(db, auth.tenantId);
  if (limits) {
    const countRow = await db.first<{ count: number }>(
      `SELECT COUNT(*) AS count FROM couriers WHERE tenant_id = ? AND deleted_at IS NULL`,
      [auth.tenantId],
    );
    if (Number(countRow?.count ?? 0) >= limits.maxCouriers) {
      throw new AppError(403, 'PLAN_LIMIT_REACHED', 'Courier limit reached for your current plan.');
    }
  }

  // Explicitly ensure branch belongs to the caller's tenant.
  await assertBranchBelongsToTenant(db, auth.tenantId, input.branchId);

  const id = generateId('cur');
  const now = new Date().toISOString();

  try {
    const [courierInsert] = await db.batch([
      {
        sql: `INSERT INTO couriers (
          id, tenant_id, branch_id, code, full_name, phone, national_id,
          vehicle_type, vehicle_plate, status, created_at, updated_at
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?
        WHERE EXISTS (
          SELECT 1 FROM branches
          WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'
        )`,
        params: [
          id,
          auth.tenantId,
          input.branchId,
          input.code,
          input.fullName,
          input.phone,
          input.nationalId || null,
          input.vehicleType,
          input.vehiclePlate || null,
          now,
          now,
          input.branchId,
          auth.tenantId,
        ],
      },
      buildConditionalAuditStatement(
        {
          tenantId: auth.tenantId,
          actorType: 'tenant',
          actorId: auth.userId,
          actorEmail: auth.email,
          action: 'courier.created',
          resourceType: 'courier',
          resourceId: id,
          outcome: 'success',
          metadata: { code: input.code, branchId: input.branchId },
          ipAddress: meta.ipAddress,
        },
        `changes() > 0`,
      ),
    ]);
    if ((courierInsert?.changes ?? 0) === 0) {
      throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
    }
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(
        409,
        'DUPLICATE_COURIER_CODE',
        'Courier code already exists in your company.',
      );
    }
    throw error;
  }

  return { id };
}

export async function updateCourier(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  courierId: string,
  input: {
    branchId: string;
    fullName: string;
    phone: string;
    nationalId?: string | null;
    vehicleType: VehicleType;
    vehiclePlate?: string | null;
    status?: 'active' | 'inactive' | 'suspended';
  },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'couriers.write');
  const scopedBranchId = getScopedBranchId(auth);

  const existing = await db.first<{ id: string; branch_id: string }>(
    `SELECT id, branch_id FROM couriers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [courierId, auth.tenantId],
  );
  if (!existing || (scopedBranchId !== null && existing.branch_id !== scopedBranchId)) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'courier.update',
      resourceType: 'courier',
      resourceId: courierId,
      outcome: 'denied',
      metadata: { reason: !existing ? 'not_in_tenant' : 'courier_outside_branch' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(404, 'COURIER_NOT_FOUND', 'Courier not found in your company.');
  }

  if (scopedBranchId !== null && input.branchId !== scopedBranchId) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'courier.update',
      resourceType: 'courier',
      resourceId: courierId,
      outcome: 'denied',
      metadata: { reason: 'branch_scope_violation' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(
      403,
      'BRANCH_ACCESS_DENIED',
      'You cannot move couriers to a different branch.',
    );
  }

  await assertBranchBelongsToTenant(db, auth.tenantId, input.branchId);

  const now = new Date().toISOString();
  const whereParts = [
    `id = ?`,
    `tenant_id = ?`,
    `deleted_at IS NULL`,
    `EXISTS (SELECT 1 FROM branches WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived')`,
  ];
  const whereParams: Array<string | null> = [
    courierId,
    auth.tenantId,
    input.branchId,
    auth.tenantId,
  ];
  if (scopedBranchId !== null) {
    whereParts.push(`branch_id = ?`);
    whereParams.push(scopedBranchId);
  }

  const [updateResult] = await db.batch([
    {
      sql: `UPDATE couriers
            SET branch_id = ?, full_name = ?, phone = ?, national_id = ?,
                vehicle_type = ?, vehicle_plate = ?, status = COALESCE(?, status), updated_at = ?
            WHERE ${whereParts.join(' AND ')}`,
      params: [
        input.branchId,
        input.fullName,
        input.phone,
        input.nationalId ?? null,
        input.vehicleType,
        input.vehiclePlate ?? null,
        input.status ?? null,
        now,
        ...whereParams,
      ],
    },
    buildConditionalAuditStatement(
      {
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'courier.updated',
        resourceType: 'courier',
        resourceId: courierId,
        outcome: 'success',
        metadata: { branchId: input.branchId, status: input.status ?? null },
        ipAddress: meta.ipAddress,
      },
      `changes() > 0`,
    ),
  ]);

  if ((updateResult?.changes ?? 0) === 1) {
    return;
  }

  const currentCourier = await db.first<{ id: string; branch_id: string }>(
    `SELECT id, branch_id FROM couriers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [courierId, auth.tenantId],
  );
  if (!currentCourier || (scopedBranchId !== null && currentCourier.branch_id !== scopedBranchId)) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'courier.update',
      resourceType: 'courier',
      resourceId: courierId,
      outcome: 'denied',
      metadata: { reason: !currentCourier ? 'not_in_tenant' : 'courier_outside_branch' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(404, 'COURIER_NOT_FOUND', 'Courier not found in your company.');
  }

  const activeBranch = await db.first<{ id: string }>(
    `SELECT id FROM branches
     WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL AND status != 'archived'`,
    [input.branchId, auth.tenantId],
  );
  if (!activeBranch) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'courier.update',
      resourceType: 'courier',
      resourceId: courierId,
      outcome: 'denied',
      metadata: { reason: 'target_branch_unavailable', branchId: input.branchId },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found in your company.');
  }

  await writeAuditLog(db, {
    tenantId: auth.tenantId,
    actorType: 'tenant',
    actorId: auth.userId,
    actorEmail: auth.email,
    action: 'courier.update',
    resourceType: 'courier',
    resourceId: courierId,
    outcome: 'denied',
    metadata: { reason: 'update_conflict' },
    ipAddress: meta.ipAddress,
  });
  throw new AppError(
    409,
    'COURIER_UPDATE_CONFLICT',
    'Courier could not be updated due to a concurrent update. Please try again.',
  );
}

export async function archiveCourier(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  courierId: string,
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'couriers.write');
  const scopedBranchId = getScopedBranchId(auth);

  const existing = await db.first<{ id: string; branch_id: string }>(
    `SELECT id, branch_id FROM couriers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [courierId, auth.tenantId],
  );
  if (!existing || (scopedBranchId !== null && existing.branch_id !== scopedBranchId)) {
    await writeAuditLog(db, {
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'courier.archive',
      resourceType: 'courier',
      resourceId: courierId,
      outcome: 'denied',
      metadata: { reason: !existing ? 'not_in_tenant' : 'courier_outside_branch' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(404, 'COURIER_NOT_FOUND', 'Courier not found in your company.');
  }

  const now = new Date().toISOString();
  const archivedGuard = `EXISTS (
    SELECT 1 FROM couriers
    WHERE id = ? AND tenant_id = ? AND deleted_at = ?
      ${scopedBranchId !== null ? 'AND branch_id = ?' : ''}
  )`;
  const archivedGuardParams = [
    courierId,
    auth.tenantId,
    now,
    ...(scopedBranchId !== null ? [scopedBranchId] : []),
  ];
  const results = await db.batch([
    {
      sql: `UPDATE couriers SET status = 'archived', deleted_at = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL
              ${scopedBranchId !== null ? 'AND branch_id = ?' : ''}`,
      params:
        scopedBranchId !== null
          ? [now, now, courierId, auth.tenantId, scopedBranchId]
          : [now, now, courierId, auth.tenantId],
    },
    buildConditionalAuditStatement(
      {
        tenantId: auth.tenantId,
        actorType: 'tenant',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'courier.archived',
        resourceType: 'courier',
        resourceId: courierId,
        outcome: 'success',
        ipAddress: meta.ipAddress,
      },
      archivedGuard,
      archivedGuardParams,
    ),
  ]);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new AppError(404, 'COURIER_NOT_FOUND', 'Courier not found in your scope.');
  }
}

export async function listTenantAuditLogs(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  limit = 60,
  offset = 0,
): Promise<AuditLogDTO[]> {
  assertPermission(auth, 'audit.read');

  const rows = await db.all<{
    id: string;
    tenant_id: string | null;
    actor_type: AuditLogDTO['actorType'];
    actor_id: string | null;
    actor_email: string | null;
    action: string;
    resource_type: string;
    resource_id: string | null;
    outcome: AuditLogDTO['outcome'];
    metadata_json: string | null;
    ip_address: string | null;
    created_at: string;
  }>(
    `SELECT
       id, tenant_id, actor_type, actor_id, actor_email, action,
       resource_type, resource_id, outcome, metadata_json, ip_address, created_at
     FROM audit_logs
     WHERE tenant_id = ?
     ORDER BY created_at DESC
     LIMIT ? OFFSET ?`,
    [auth.tenantId, limit, offset],
  );

  return rows.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    tenantNameAr: auth.tenantNameAr,
    actorType: row.actor_type,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    outcome: row.outcome,
    metadata: parseMetaJson(row.metadata_json),
    ipAddress: row.ip_address,
    createdAt: row.created_at,
  }));
}
