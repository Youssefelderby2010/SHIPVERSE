import type { DatabaseAdapter } from '../db/types.ts';
import { AppError, isConstraintError } from '../errors.ts';
import { generateId, hashPassword } from '../security/crypto.ts';
import { buildAuditStatement, writeAuditLog } from './audit.ts';
import { assertPermission, type PlatformAuthContext, type RequestMeta } from './auth.ts';
import { buildNotificationStatement } from './notifications.ts';
import {
  resolveTimezoneForCountry,
  type AuditLogDTO,
  type BillingCycle,
  type PlatformOverview,
  type RegistrationRequestDTO,
  type SubscriptionPlan,
  type SubscriptionStatus,
  type TenantStatus,
  type TenantSubscriptionDTO,
  type TenantSummaryDTO,
} from '../../shared/types.ts';

function parseMetaJson(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function createRegistrationRequest(
  db: DatabaseAdapter,
  input: {
    companyNameAr: string;
    companyNameEn?: string;
    slug: string;
    adminName: string;
    adminEmail: string;
    adminPhone: string;
    adminPassword: string;
    countryCode: string;
    currencyCode: string;
    city: string;
    notes?: string;
  },
  meta: RequestMeta,
): Promise<{ id: string; status: 'pending_review' }> {
  const existingTenant = await db.first<{ id: string }>(
    `SELECT id FROM tenants WHERE slug = ? AND deleted_at IS NULL`,
    [input.slug],
  );
  if (existingTenant) {
    throw new AppError(409, 'SLUG_TAKEN', 'This company identifier is already registered.');
  }

  const existingUser = await db.first<{ id: string }>(
    `SELECT id FROM users WHERE email = ? AND deleted_at IS NULL`,
    [input.adminEmail],
  );
  if (existingUser) {
    throw new AppError(409, 'EMAIL_TAKEN', 'This administrator email is already in use.');
  }

  const existingPending = await db.first<{ id: string }>(
    `SELECT id FROM tenant_registration_requests
     WHERE (slug = ? OR admin_email = ?) AND status = 'pending_review'`,
    [input.slug, input.adminEmail],
  );
  if (existingPending) {
    throw new AppError(
      409,
      'REQUEST_ALREADY_PENDING',
      'A registration request with this email or company identifier is already pending review.',
    );
  }

  const id = generateId('req');
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(input.adminPassword);

  try {
    await db.batch([
      {
        sql: `INSERT INTO tenant_registration_requests (
          id, company_name_ar, company_name_en, slug, admin_name, admin_email,
          admin_phone, admin_password_hash, country_code, currency_code, city,
          notes, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?)`,
        params: [
          id,
          input.companyNameAr,
          input.companyNameEn || null,
          input.slug,
          input.adminName,
          input.adminEmail,
          input.adminPhone,
          passwordHash,
          input.countryCode,
          input.currencyCode,
          input.city,
          input.notes || null,
          now,
          now,
        ],
      },
      buildAuditStatement({
        actorType: 'system',
        actorEmail: input.adminEmail,
        action: 'tenant_request.submitted',
        resourceType: 'registration_request',
        resourceId: id,
        outcome: 'success',
        metadata: { slug: input.slug, city: input.city },
        ipAddress: meta.ipAddress,
      }),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(409, 'DUPLICATE_REQUEST', 'Registration request already exists.');
    }
    throw error;
  }

  return { id, status: 'pending_review' };
}

export async function getPlatformOverview(
  db: DatabaseAdapter,
  auth: PlatformAuthContext,
): Promise<PlatformOverview> {
  assertPermission(auth, 'platform.tenants.read');

  const [tenants, requests, branches, users, couriers, shipments, audits] = await Promise.all([
    db.first<{ total: number; active: number; suspended: number }>(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
         SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) AS suspended
       FROM tenants WHERE deleted_at IS NULL`,
    ),
    db.first<{ count: number }>(
      `SELECT COUNT(*) AS count FROM tenant_registration_requests WHERE status = 'pending_review'`,
    ),
    db.first<{ count: number }>(`SELECT COUNT(*) AS count FROM branches WHERE deleted_at IS NULL`),
    db.first<{ count: number }>(`SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL`),
    db.first<{ count: number }>(`SELECT COUNT(*) AS count FROM couriers WHERE deleted_at IS NULL`),
    db
      .first<{ count: number }>(`SELECT COUNT(*) AS count FROM shipments WHERE deleted_at IS NULL`)
      .catch(() => ({ count: 0 })),
    db.first<{ count: number }>(`SELECT COUNT(*) AS count FROM audit_logs`),
  ]);

  return {
    totalTenants: Number(tenants?.total ?? 0),
    activeTenants: Number(tenants?.active ?? 0),
    suspendedTenants: Number(tenants?.suspended ?? 0),
    pendingRequests: Number(requests?.count ?? 0),
    totalBranches: Number(branches?.count ?? 0),
    totalUsers: Number(users?.count ?? 0),
    totalCouriers: Number(couriers?.count ?? 0),
    totalShipments: Number(shipments?.count ?? 0),
    recentAuditCount: Number(audits?.count ?? 0),
  };
}

export async function listTenants(
  db: DatabaseAdapter,
  auth: PlatformAuthContext,
  limit = 50,
  offset = 0,
  statusFilter?: string | null,
): Promise<TenantSummaryDTO[]> {
  assertPermission(auth, 'platform.tenants.read');

  const params: Array<string | number> = [];
  let whereSql = `WHERE t.deleted_at IS NULL`;
  if (
    statusFilter &&
    ['active', 'suspended', 'pending_review', 'archived'].includes(statusFilter)
  ) {
    whereSql += ` AND t.status = ?`;
    params.push(statusFilter);
  }
  params.push(limit, offset);

  const rows = await db.all<{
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
    branch_count: number;
    user_count: number;
    courier_count: number;
    sub_id: string | null;
    plan_code: SubscriptionPlan | null;
    sub_status: SubscriptionStatus | null;
    billing_cycle: BillingCycle | null;
    max_branches: number | null;
    max_users: number | null;
    max_couriers: number | null;
    starts_at: string | null;
    ends_at: string | null;
    sub_notes: string | null;
    sub_updated_at: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       t.id, t.slug, t.name_ar, t.name_en, t.email, t.phone,
       t.country_code, t.currency_code, t.timezone, t.status,
       t.created_at, t.updated_at,
       (SELECT COUNT(*) FROM branches b WHERE b.tenant_id = t.id AND b.deleted_at IS NULL) AS branch_count,
       (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.deleted_at IS NULL) AS user_count,
       (SELECT COUNT(*) FROM couriers c WHERE c.tenant_id = t.id AND c.deleted_at IS NULL) AS courier_count,
       s.id AS sub_id, s.plan_code, s.status AS sub_status, s.billing_cycle,
       s.max_branches, s.max_users, s.max_couriers, s.starts_at, s.ends_at,
       s.notes AS sub_notes, s.updated_at AS sub_updated_at
     FROM tenants t
     LEFT JOIN tenant_subscriptions s ON s.tenant_id = t.id
     ${whereSql}
     ORDER BY t.created_at DESC
     LIMIT ? OFFSET ?`,
    params,
  );

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    email: row.email,
    phone: row.phone,
    countryCode: row.country_code,
    currencyCode: row.currency_code,
    timezone: row.timezone,
    status: row.status,
    branchCount: Number(row.branch_count ?? 0),
    userCount: Number(row.user_count ?? 0),
    courierCount: Number(row.courier_count ?? 0),
    subscription: row.sub_id
      ? {
          id: row.sub_id,
          tenantId: row.id,
          planCode: row.plan_code ?? 'starter',
          status: row.sub_status ?? 'trial',
          billingCycle: row.billing_cycle ?? 'monthly',
          maxBranches: Number(row.max_branches ?? 5),
          maxUsers: Number(row.max_users ?? 20),
          maxCouriers: Number(row.max_couriers ?? 50),
          startsAt: row.starts_at ?? row.created_at,
          endsAt: row.ends_at,
          isExpired: Boolean(row.ends_at && Date.parse(row.ends_at) <= Date.now()),
          notes: row.sub_notes,
          updatedAt: row.sub_updated_at ?? row.updated_at,
        }
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function createTenantDirect(
  db: DatabaseAdapter,
  auth: PlatformAuthContext,
  input: {
    nameAr: string;
    nameEn?: string;
    slug: string;
    email: string;
    phone: string;
    countryCode: string;
    currencyCode: string;
    timezone: string;
    hqCity: string;
    adminName: string;
    adminEmail: string;
    adminPassword: string;
    planCode: SubscriptionPlan;
    billingCycle: BillingCycle;
    maxBranches: number;
    maxUsers: number;
    maxCouriers: number;
    initialStatus?: 'trial' | 'active';
    endsAt?: string | null;
  },
  meta: RequestMeta,
): Promise<{ tenantId: string; branchId: string; adminUserId: string }> {
  assertPermission(auth, 'platform.tenants.write');

  const now = new Date().toISOString();
  const tenantId = generateId('ten');
  const branchId = generateId('brn');
  const adminUserId = generateId('usr');
  const subId = generateId('sub');
  const userRoleId = generateId('url');
  const passwordHash = await hashPassword(input.adminPassword);

  const companyAdminRole = await db.first<{ id: string }>(
    `SELECT id FROM roles WHERE scope = 'tenant' AND code = 'company_admin'`,
  );
  if (!companyAdminRole) {
    throw new AppError(500, 'MISSING_SYSTEM_ROLE', 'System role company_admin is not configured.');
  }

  try {
    await db.batch([
      {
        sql: `INSERT INTO tenants (
          id, slug, name_ar, name_en, email, phone, country_code,
          currency_code, timezone, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        params: [
          tenantId,
          input.slug,
          input.nameAr,
          input.nameEn || null,
          input.email,
          input.phone,
          input.countryCode,
          input.currencyCode,
          input.timezone,
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO tenant_subscriptions (
          id, tenant_id, plan_code, status, billing_cycle,
          max_branches, max_users, max_couriers, starts_at, ends_at, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          subId,
          tenantId,
          input.planCode,
          input.initialStatus ?? 'active',
          input.billingCycle,
          input.maxBranches,
          input.maxUsers,
          input.maxCouriers,
          now,
          input.endsAt ?? null,
          auth.userId,
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO branches (
          id, tenant_id, code, name_ar, name_en, city, is_headquarters, status, created_at, updated_at
        ) VALUES (?, ?, 'HQ', 'الفرع الرئيسي', 'Headquarters', ?, 1, 'active', ?, ?)`,
        params: [branchId, tenantId, input.hqCity, now, now],
      },
      {
        sql: `INSERT INTO users (
          id, tenant_id, branch_id, email, full_name, phone, password_hash, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        params: [
          adminUserId,
          tenantId,
          branchId,
          input.adminEmail,
          input.adminName,
          input.phone,
          passwordHash,
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO user_roles (id, tenant_id, user_id, role_id, assigned_by, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [userRoleId, tenantId, adminUserId, companyAdminRole.id, auth.userId, now],
      },
      buildAuditStatement({
        tenantId,
        actorType: 'platform',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'platform.tenant.created',
        resourceType: 'tenant',
        resourceId: tenantId,
        outcome: 'success',
        metadata: { slug: input.slug, planCode: input.planCode, adminEmail: input.adminEmail },
        ipAddress: meta.ipAddress,
      }),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(
        409,
        'DUPLICATE_TENANT',
        'Company slug or administrator email already exists.',
      );
    }
    throw error;
  }

  return { tenantId, branchId, adminUserId };
}

export async function updateTenantStatus(
  db: DatabaseAdapter,
  auth: PlatformAuthContext,
  tenantId: string,
  status: 'active' | 'suspended' | 'archived',
  reason: string | undefined,
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'platform.tenants.write');

  const existing = await db.first<{ id: string; status: TenantStatus }>(
    `SELECT id, status FROM tenants WHERE id = ? AND deleted_at IS NULL`,
    [tenantId],
  );
  if (!existing) {
    throw new AppError(404, 'TENANT_NOT_FOUND', 'Company not found.');
  }

  const now = new Date().toISOString();
  const statements = [
    {
      sql: `UPDATE tenants
            SET status = ?, updated_at = ?, deleted_at = CASE WHEN ? = 'archived' THEN ? ELSE NULL END
            WHERE id = ?`,
      params: [status, now, status, now, tenantId],
    },
    buildAuditStatement({
      tenantId,
      actorType: 'platform',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: `platform.tenant.status_${status}`,
      resourceType: 'tenant',
      resourceId: tenantId,
      outcome: 'success',
      metadata: { previousStatus: existing.status, newStatus: status, reason: reason ?? null },
      ipAddress: meta.ipAddress,
    }),
  ];

  // Immediately revoke all active sessions when suspending or archiving a company.
  if (status === 'suspended' || status === 'archived') {
    statements.push({
      sql: `UPDATE sessions SET revoked_at = ? WHERE tenant_id = ? AND revoked_at IS NULL`,
      params: [now, tenantId],
    });
  }

  await db.batch(statements);
}

export async function listRegistrationRequests(
  db: DatabaseAdapter,
  auth: PlatformAuthContext,
  statusFilter?: string | null,
): Promise<RegistrationRequestDTO[]> {
  assertPermission(auth, 'platform.requests.read');

  const params: string[] = [];
  let whereSql = '';
  if (statusFilter && ['pending_review', 'approved', 'rejected'].includes(statusFilter)) {
    whereSql = `WHERE status = ?`;
    params.push(statusFilter);
  }

  const rows = await db.all<{
    id: string;
    company_name_ar: string;
    company_name_en: string | null;
    slug: string;
    admin_name: string;
    admin_email: string;
    admin_phone: string;
    country_code: string;
    currency_code: string;
    city: string;
    notes: string | null;
    status: RegistrationRequestDTO['status'];
    rejection_reason: string | null;
    reviewed_at: string | null;
    approved_tenant_id: string | null;
    created_at: string;
  }>(
    `SELECT
       id, company_name_ar, company_name_en, slug, admin_name, admin_email,
       admin_phone, country_code, currency_code, city, notes, status,
       rejection_reason, reviewed_at, approved_tenant_id, created_at
     FROM tenant_registration_requests
     ${whereSql}
     ORDER BY created_at DESC
     LIMIT 100`,
    params,
  );

  return rows.map((row) => ({
    id: row.id,
    companyNameAr: row.company_name_ar,
    companyNameEn: row.company_name_en,
    slug: row.slug,
    adminName: row.admin_name,
    adminEmail: row.admin_email,
    adminPhone: row.admin_phone,
    countryCode: row.country_code,
    currencyCode: row.currency_code,
    city: row.city,
    notes: row.notes,
    status: row.status,
    rejectionReason: row.rejection_reason,
    reviewedAt: row.reviewed_at,
    approvedTenantId: row.approved_tenant_id,
    createdAt: row.created_at,
  }));
}

export async function reviewRegistrationRequest(
  db: DatabaseAdapter,
  auth: PlatformAuthContext,
  requestId: string,
  input: {
    decision: 'approve' | 'reject';
    rejectionReason?: string;
    planCode: SubscriptionPlan;
    billingCycle: BillingCycle;
    maxBranches: number;
    maxUsers: number;
    maxCouriers: number;
  },
  meta: RequestMeta,
): Promise<{ status: 'approved' | 'rejected'; tenantId: string | null }> {
  assertPermission(auth, 'platform.requests.review');

  const reqRow = await db.first<{
    id: string;
    company_name_ar: string;
    company_name_en: string | null;
    slug: string;
    admin_name: string;
    admin_email: string;
    admin_phone: string;
    admin_password_hash: string;
    country_code: string;
    currency_code: string;
    city: string;
    status: string;
  }>(
    `SELECT
       id, company_name_ar, company_name_en, slug, admin_name, admin_email,
       admin_phone, admin_password_hash, country_code, currency_code, city, status
     FROM tenant_registration_requests
     WHERE id = ?`,
    [requestId],
  );

  if (!reqRow) {
    throw new AppError(404, 'REQUEST_NOT_FOUND', 'Registration request not found.');
  }
  if (reqRow.status !== 'pending_review') {
    throw new AppError(
      409,
      'REQUEST_ALREADY_REVIEWED',
      'Registration request has already been reviewed.',
    );
  }

  const now = new Date().toISOString();

  if (input.decision === 'reject') {
    const reason = input.rejectionReason?.trim() || 'Not approved';
    await db.batch([
      {
        sql: `UPDATE tenant_registration_requests
              SET status = 'rejected', rejection_reason = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
              WHERE id = ? AND status = 'pending_review'`,
        params: [reason, auth.userId, now, now, requestId],
      },
      buildAuditStatement({
        actorType: 'platform',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'platform.request.rejected',
        resourceType: 'registration_request',
        resourceId: requestId,
        outcome: 'success',
        metadata: { slug: reqRow.slug, reason },
        ipAddress: meta.ipAddress,
      }),
    ]);
    return { status: 'rejected', tenantId: null };
  }

  const companyAdminRole = await db.first<{ id: string }>(
    `SELECT id FROM roles WHERE scope = 'tenant' AND code = 'company_admin'`,
  );
  if (!companyAdminRole) {
    throw new AppError(500, 'MISSING_SYSTEM_ROLE', 'System role company_admin is not configured.');
  }

  const tenantId = generateId('ten');
  const branchId = generateId('brn');
  const adminUserId = generateId('usr');
  const subId = generateId('sub');
  const userRoleId = generateId('url');

  try {
    await db.batch([
      {
        sql: `INSERT INTO tenants (
          id, slug, name_ar, name_en, email, phone, country_code,
          currency_code, timezone, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        params: [
          tenantId,
          reqRow.slug,
          reqRow.company_name_ar,
          reqRow.company_name_en,
          reqRow.admin_email,
          reqRow.admin_phone,
          reqRow.country_code,
          reqRow.currency_code,
          resolveTimezoneForCountry(reqRow.country_code),
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO tenant_subscriptions (
          id, tenant_id, plan_code, status, billing_cycle,
          max_branches, max_users, max_couriers, starts_at, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, 'trial', ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          subId,
          tenantId,
          input.planCode,
          input.billingCycle,
          input.maxBranches,
          input.maxUsers,
          input.maxCouriers,
          now,
          auth.userId,
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO branches (
          id, tenant_id, code, name_ar, name_en, city, is_headquarters, status, created_at, updated_at
        ) VALUES (?, ?, 'HQ', 'الفرع الرئيسي', 'Headquarters', ?, 1, 'active', ?, ?)`,
        params: [branchId, tenantId, reqRow.city, now, now],
      },
      {
        sql: `INSERT INTO users (
          id, tenant_id, branch_id, email, full_name, phone, password_hash, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        params: [
          adminUserId,
          tenantId,
          branchId,
          reqRow.admin_email,
          reqRow.admin_name,
          reqRow.admin_phone,
          reqRow.admin_password_hash,
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO user_roles (id, tenant_id, user_id, role_id, assigned_by, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [userRoleId, tenantId, adminUserId, companyAdminRole.id, auth.userId, now],
      },
      {
        sql: `UPDATE tenant_registration_requests
              SET status = 'approved', reviewed_by = ?, reviewed_at = ?, approved_tenant_id = ?, updated_at = ?
              WHERE id = ? AND status = 'pending_review'`,
        params: [auth.userId, now, tenantId, now, requestId],
      },
      buildAuditStatement({
        tenantId,
        actorType: 'platform',
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'platform.request.approved',
        resourceType: 'registration_request',
        resourceId: requestId,
        outcome: 'success',
        metadata: { slug: reqRow.slug, approvedTenantId: tenantId },
        ipAddress: meta.ipAddress,
      }),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(
        409,
        'APPROVAL_CONFLICT',
        'Company slug or administrator email already exists.',
      );
    }
    throw error;
  }

  return { status: 'approved', tenantId };
}

export async function listSubscriptions(
  db: DatabaseAdapter,
  auth: PlatformAuthContext,
): Promise<TenantSubscriptionDTO[]> {
  assertPermission(auth, 'platform.subscriptions.read');

  const rows = await db.all<{
    id: string;
    tenant_id: string;
    tenant_name_ar: string;
    tenant_slug: string;
    tenant_status: TenantStatus;
    plan_code: SubscriptionPlan;
    status: SubscriptionStatus;
    billing_cycle: BillingCycle;
    max_branches: number;
    max_users: number;
    max_couriers: number;
    starts_at: string;
    ends_at: string | null;
    notes: string | null;
    updated_at: string;
  }>(
    `SELECT
       s.id, s.tenant_id, t.name_ar AS tenant_name_ar, t.slug AS tenant_slug,
       t.status AS tenant_status, s.plan_code, s.status, s.billing_cycle,
       s.max_branches, s.max_users, s.max_couriers, s.starts_at, s.ends_at,
       s.notes, s.updated_at
     FROM tenant_subscriptions s
     INNER JOIN tenants t ON t.id = s.tenant_id
     WHERE t.deleted_at IS NULL
     ORDER BY s.updated_at DESC`,
  );

  return rows.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    tenantNameAr: row.tenant_name_ar,
    tenantSlug: row.tenant_slug,
    tenantStatus: row.tenant_status,
    planCode: row.plan_code,
    status: row.status,
    billingCycle: row.billing_cycle,
    maxBranches: Number(row.max_branches),
    maxUsers: Number(row.max_users),
    maxCouriers: Number(row.max_couriers),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    isExpired: Boolean(row.ends_at && Date.parse(row.ends_at) <= Date.now()),
    notes: row.notes,
    updatedAt: row.updated_at,
  }));
}

export async function updateSubscription(
  db: DatabaseAdapter,
  auth: PlatformAuthContext,
  tenantId: string,
  input: {
    planCode: SubscriptionPlan;
    status: SubscriptionStatus;
    billingCycle: BillingCycle;
    maxBranches: number;
    maxUsers: number;
    maxCouriers: number;
    endsAt?: string | null;
    notes?: string | null;
  },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'platform.subscriptions.write');

  const existing = await db.first<{ id: string }>(
    `SELECT id FROM tenant_subscriptions WHERE tenant_id = ?`,
    [tenantId],
  );
  if (!existing) {
    throw new AppError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription record not found.');
  }

  const now = new Date().toISOString();
  const statements: Array<{ sql: string; params: ReadonlyArray<string | number | null> }> = [
    {
      sql: `UPDATE tenant_subscriptions
            SET plan_code = ?, status = ?, billing_cycle = ?,
                max_branches = ?, max_users = ?, max_couriers = ?,
                ends_at = ?, notes = ?, updated_by = ?, updated_at = ?
            WHERE tenant_id = ?`,
      params: [
        input.planCode,
        input.status,
        input.billingCycle,
        input.maxBranches,
        input.maxUsers,
        input.maxCouriers,
        input.endsAt ?? null,
        input.notes ?? null,
        auth.userId,
        now,
        tenantId,
      ],
    },
    buildAuditStatement({
      tenantId,
      actorType: 'platform',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'platform.subscription.updated',
      resourceType: 'subscription',
      resourceId: existing.id,
      outcome: 'success',
      metadata: {
        planCode: input.planCode,
        status: input.status,
        endsAt: input.endsAt ?? null,
        maxBranches: input.maxBranches,
        maxUsers: input.maxUsers,
        maxCouriers: input.maxCouriers,
      },
      ipAddress: meta.ipAddress,
    }),
  ];

  // Revoke active tenant sessions immediately if subscription is suspended/cancelled
  if (input.status === 'suspended' || input.status === 'cancelled') {
    statements.push({
      sql: `UPDATE sessions SET revoked_at = ? WHERE tenant_id = ? AND revoked_at IS NULL`,
      params: [now, tenantId],
    });
  } else {
    statements.push(
      buildNotificationStatement({
        tenantId,
        type: 'subscription_updated',
        titleAr: 'تم تحديث اشتراك الشركة',
        titleEn: 'Subscription updated',
        bodyAr: `الخطة: ${input.planCode} · الحالة: ${input.status}`,
        bodyEn: `Plan: ${input.planCode} · Status: ${input.status}`,
        entityType: 'subscription',
        entityId: existing.id,
      }),
    );
  }

  await db.batch(statements);
}

export async function listPlatformAuditLogs(
  db: DatabaseAdapter,
  auth: PlatformAuthContext,
  limit = 80,
  offset = 0,
): Promise<AuditLogDTO[]> {
  assertPermission(auth, 'platform.audit.read');

  const rows = await db.all<{
    id: string;
    tenant_id: string | null;
    tenant_name_ar: string | null;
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
       a.id, a.tenant_id, t.name_ar AS tenant_name_ar, a.actor_type, a.actor_id,
       a.actor_email, a.action, a.resource_type, a.resource_id, a.outcome,
       a.metadata_json, a.ip_address, a.created_at
     FROM audit_logs a
     LEFT JOIN tenants t ON t.id = a.tenant_id
     ORDER BY a.created_at DESC
     LIMIT ? OFFSET ?`,
    [limit, offset],
  );

  return rows.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    tenantNameAr: row.tenant_name_ar,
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
