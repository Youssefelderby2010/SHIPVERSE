import type { DatabaseAdapter } from '../db/types.ts';
import { AppError, isConstraintError } from '../errors.ts';
import {
  generateId,
  generateSessionToken,
  hashPassword,
  hashToken,
  safeCompare,
  verifyPassword,
} from '../security/crypto.ts';
import { MIN_OWNER_PASSCODE_LENGTH } from '../security/validation.ts';
import { buildAuditStatement, writeAuditLog } from './audit.ts';
import { evaluateSubscriptionAccess, getTenantSubscriptionState } from './subscription.ts';
import type { BootstrapStatus, SessionUserInfo, TenantStatus } from '../../shared/types.ts';

export { MIN_OWNER_PASSCODE_LENGTH };
export const SESSION_TTL_HOURS = 12;
export const SESSION_TTL_SECONDS = SESSION_TTL_HOURS * 3600;
export const RATE_LIMIT_WINDOW_MINUTES = 15;
export const RATE_LIMIT_MAX_FAILURES = 5;
export const LOGIN_IP_RATE_LIMIT_MAX_FAILURES = 10;
const OWNER_RECOVERY_GLOBAL_BUCKET = 'global:primary_owner_recovery';

export interface ServerEnv {
  SHIPVERSE_OWNER_PASSCODE?: string;
  SHIPVERSE_ENV?: string;
}

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

export interface PlatformAuthContext {
  subjectType: 'platform';
  sessionId: string;
  userId: string;
  email: string;
  fullName: string;
  role: string;
  isPrimaryOwner: boolean;
  permissions: Set<string>;
  expiresAt: string;
}

export interface TenantAuthContext {
  subjectType: 'tenant';
  sessionId: string;
  userId: string;
  tenantId: string;
  branchId: string | null;
  courierId: string | null;
  tenantNameAr: string;
  tenantNameEn: string | null;
  tenantSlug: string;
  tenantStatus: TenantStatus;
  currencyCode: string;
  email: string;
  fullName: string;
  role: string;
  permissions: Set<string>;
  expiresAt: string;
}

export type AuthContext = PlatformAuthContext | TenantAuthContext;

export function toSessionUserInfo(auth: AuthContext): SessionUserInfo {
  if (auth.subjectType === 'platform') {
    return {
      subjectType: 'platform',
      id: auth.userId,
      email: auth.email,
      fullName: auth.fullName,
      role: auth.role,
      isPrimaryOwner: auth.isPrimaryOwner,
      tenantId: null,
      branchId: null,
      courierId: null,
      tenantNameAr: null,
      tenantNameEn: null,
      tenantSlug: null,
      tenantStatus: null,
      currencyCode: null,
      permissions: Array.from(auth.permissions),
      expiresAt: auth.expiresAt,
    };
  }
  return {
    subjectType: 'tenant',
    id: auth.userId,
    email: auth.email,
    fullName: auth.fullName,
    role: auth.role,
    tenantId: auth.tenantId,
    branchId: auth.branchId,
    courierId: auth.courierId,
    tenantNameAr: auth.tenantNameAr,
    tenantNameEn: auth.tenantNameEn,
    tenantSlug: auth.tenantSlug,
    tenantStatus: auth.tenantStatus,
    currencyCode: auth.currencyCode,
    permissions: Array.from(auth.permissions),
    expiresAt: auth.expiresAt,
  };
}

export function assertPermission(auth: AuthContext, permission: string): void {
  if (!auth.permissions.has(permission)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
  }
}

export function assertPlatformAuth(auth: AuthContext): PlatformAuthContext {
  if (auth.subjectType !== 'platform') {
    throw new AppError(403, 'FORBIDDEN', 'Platform access is required.');
  }
  return auth;
}

export function assertTenantAuth(auth: AuthContext): TenantAuthContext {
  if (auth.subjectType !== 'tenant') {
    throw new AppError(403, 'FORBIDDEN', 'Company tenant session is required.');
  }
  return auth;
}

async function checkRateLimit(
  db: DatabaseAdapter,
  identifier: string,
  attemptType: 'tenant_login' | 'platform_login' | 'owner_setup',
  maxFailures = RATE_LIMIT_MAX_FAILURES,
): Promise<void> {
  const identifierHash = hashToken(`${attemptType}:${identifier.toLowerCase()}`);
  const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MINUTES * 60 * 1000).toISOString();

  const row = await db.first<{ count: number }>(
    `SELECT COUNT(*) AS count
     FROM auth_attempts
     WHERE identifier_hash = ?
       AND attempt_type = ?
       AND success = 0
       AND created_at >= ?`,
    [identifierHash, attemptType, windowStart],
  );

  if (Number(row?.count ?? 0) >= maxFailures) {
    throw new AppError(
      429,
      'TOO_MANY_ATTEMPTS',
      'Too many failed attempts. Please wait 15 minutes before trying again.',
    );
  }
}

interface LoginAttemptReservation {
  emailAttemptId: string;
  ipAttemptId: string | null;
}

async function releaseLoginAttemptSlots(
  db: DatabaseAdapter,
  reservation: { emailAttemptId: string | null; ipAttemptId: string | null },
): Promise<void> {
  const ids = [reservation.emailAttemptId, reservation.ipAttemptId].filter((id): id is string =>
    Boolean(id),
  );
  if (ids.length === 0) return;
  await db.batch(
    ids.map((id) => ({
      sql: `DELETE FROM auth_attempts WHERE id = ?`,
      params: [id],
    })),
  );
}

/**
 * Atomically reserves a failure slot in both the email bucket (max 5 / 15m) and,
 * when a trusted IP is present, the per-IP bucket (max 10 / 15m) in ONE single
 * SQL INSERT...SELECT statement before password verification runs. Because both
 * rows are emitted by a single statement, either both rows are inserted (changes = 2)
 * or zero rows are inserted (changes = 0) — eliminating any partial-reservation
 * window on both SQLite and Cloudflare D1 without requiring any schema migration.
 *
 * - On failed authentication, the reserved success=0 row(s) stay as the failure record.
 * - On successful authentication, the email row is flipped to success=1 and the IP row
 *   is deleted inside the login success batch.
 * - On unexpected errors prior to an auth decision, finally() deletes the reservation.
 */
async function reserveLoginAttemptSlots(
  db: DatabaseAdapter,
  email: string,
  ipAddress: string | null,
  attemptType: 'tenant_login' | 'platform_login',
): Promise<LoginAttemptReservation> {
  const trustedIp = ipAddress?.trim() || null;
  const now = new Date().toISOString();
  const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MINUTES * 60 * 1000).toISOString();
  const emailHash = hashToken(`${attemptType}:${email.toLowerCase()}`);
  const emailAttemptId = generateId('att');

  if (!trustedIp) {
    const emailResult = await db.run(
      `INSERT INTO auth_attempts (id, identifier_hash, ip_address, attempt_type, success, created_at)
       SELECT ?, ?, NULL, ?, 0, ?
       WHERE (
         SELECT COUNT(*)
         FROM auth_attempts
         WHERE identifier_hash = ?
           AND attempt_type = ?
           AND success = 0
           AND created_at >= ?
       ) < ?`,
      [
        emailAttemptId,
        emailHash,
        attemptType,
        now,
        emailHash,
        attemptType,
        windowStart,
        RATE_LIMIT_MAX_FAILURES,
      ],
    );
    if ((emailResult.changes ?? 0) !== 1) {
      if ((emailResult.changes ?? 0) > 0) {
        await releaseLoginAttemptSlots(db, { emailAttemptId, ipAttemptId: null });
      }
      throw new AppError(
        429,
        'TOO_MANY_ATTEMPTS',
        'Too many failed attempts. Please wait 15 minutes before trying again.',
      );
    }
    return { emailAttemptId, ipAttemptId: null };
  }

  const ipHash = hashToken(`${attemptType}:ip:${trustedIp}`);
  const ipAttemptId = generateId('att');
  const reserveResult = await db.run(
    `INSERT INTO auth_attempts (id, identifier_hash, ip_address, attempt_type, success, created_at)
     SELECT seed.id, seed.identifier_hash, ?, ?, 0, ?
     FROM (
       SELECT ? AS id, ? AS identifier_hash
       UNION ALL
       SELECT ? AS id, ? AS identifier_hash
     ) AS seed
     WHERE (
       SELECT COUNT(*)
       FROM auth_attempts
       WHERE identifier_hash = ?
         AND attempt_type = ?
         AND success = 0
         AND created_at >= ?
     ) < ?
     AND (
       SELECT COUNT(*)
       FROM auth_attempts
       WHERE identifier_hash = ?
         AND attempt_type = ?
         AND success = 0
         AND created_at >= ?
     ) < ?`,
    [
      trustedIp,
      attemptType,
      now,
      emailAttemptId,
      emailHash,
      ipAttemptId,
      ipHash,
      emailHash,
      attemptType,
      windowStart,
      RATE_LIMIT_MAX_FAILURES,
      ipHash,
      attemptType,
      windowStart,
      LOGIN_IP_RATE_LIMIT_MAX_FAILURES,
    ],
  );

  if ((reserveResult.changes ?? 0) !== 2) {
    if ((reserveResult.changes ?? 0) > 0) {
      await releaseLoginAttemptSlots(db, { emailAttemptId, ipAttemptId });
    }
    throw new AppError(
      429,
      'TOO_MANY_ATTEMPTS',
      'Too many failed attempts. Please wait 15 minutes before trying again.',
    );
  }

  return { emailAttemptId, ipAttemptId };
}

async function recordAttempt(
  db: DatabaseAdapter,
  identifier: string,
  attemptType: 'tenant_login' | 'platform_login' | 'owner_setup',
  success: boolean,
  ipAddress: string | null,
): Promise<void> {
  await db.run(
    `INSERT INTO auth_attempts (id, identifier_hash, ip_address, attempt_type, success, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      generateId('att'),
      hashToken(`${attemptType}:${identifier.toLowerCase()}`),
      ipAddress,
      attemptType,
      success ? 1 : 0,
      new Date().toISOString(),
    ],
  );
}

async function loadPlatformPermissions(db: DatabaseAdapter, roleCode: string): Promise<string[]> {
  const rows = await db.all<{ code: string }>(
    `SELECT p.code
     FROM roles r
     INNER JOIN role_permissions rp ON rp.role_id = r.id
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE r.scope = 'platform' AND r.code = ? AND p.scope = 'platform'`,
    [roleCode],
  );
  return rows.map((row) => row.code);
}

async function loadTenantUserRoleAndPermissions(
  db: DatabaseAdapter,
  tenantId: string,
  userId: string,
): Promise<{ roleCode: string; permissions: string[] }> {
  const roleRows = await db.all<{ code: string }>(
    `SELECT r.code
     FROM user_roles ur
     INNER JOIN roles r ON r.id = ur.role_id
     WHERE ur.tenant_id = ? AND ur.user_id = ? AND r.scope = 'tenant'
     ORDER BY r.code ASC`,
    [tenantId, userId],
  );

  const permRows = await db.all<{ code: string }>(
    `SELECT DISTINCT p.code
     FROM user_roles ur
     INNER JOIN roles r ON r.id = ur.role_id
     INNER JOIN role_permissions rp ON rp.role_id = r.id
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.tenant_id = ? AND ur.user_id = ? AND r.scope = 'tenant' AND p.scope = 'tenant'`,
    [tenantId, userId],
  );

  return {
    roleCode: roleRows[0]?.code ?? 'operations_staff',
    permissions: permRows.map((row) => row.code),
  };
}

function getConfiguredPasscode(env: ServerEnv): string | null {
  const raw = env.SHIPVERSE_OWNER_PASSCODE?.trim();
  return raw && raw.length > 0 ? raw : null;
}

export async function getOwnerBootstrapStatus(
  db: DatabaseAdapter,
  env: ServerEnv,
): Promise<BootstrapStatus> {
  const ownerRow = await db.first<{ count: number }>(
    `SELECT COUNT(*) AS count FROM platform_users WHERE is_primary_owner = 1 AND deleted_at IS NULL`,
  );
  const ownerInitialized = Number(ownerRow?.count ?? 0) > 0;
  const passcodeRequired = getConfiguredPasscode(env) !== null;
  return {
    ownerInitialized,
    passcodeRequired,
    setupAllowed: !ownerInitialized,
  };
}

export async function bootstrapPrimaryOwner(
  db: DatabaseAdapter,
  env: ServerEnv,
  input: { fullName: string; email: string; password: string; passcode?: string },
  meta: RequestMeta,
): Promise<{ token: string; user: SessionUserInfo }> {
  const rateId = meta.ipAddress ?? input.email;
  await checkRateLimit(db, rateId, 'owner_setup');

  const status = await getOwnerBootstrapStatus(db, env);
  if (status.ownerInitialized) {
    throw new AppError(
      409,
      'OWNER_ALREADY_INITIALIZED',
      'Primary platform owner is already initialized.',
    );
  }

  const configuredPasscode = getConfiguredPasscode(env);
  if (configuredPasscode) {
    if (configuredPasscode.length < MIN_OWNER_PASSCODE_LENGTH) {
      await writeAuditLog(db, {
        actorType: 'system',
        actorEmail: input.email,
        action: 'platform.owner.setup',
        resourceType: 'platform_user',
        outcome: 'denied',
        metadata: { reason: 'passcode_too_short' },
        ipAddress: meta.ipAddress,
      });
      throw new AppError(
        403,
        'SETUP_PASSCODE_TOO_SHORT',
        `Owner setup requires SHIPVERSE_OWNER_PASSCODE to be at least ${MIN_OWNER_PASSCODE_LENGTH} characters.`,
      );
    }

    const providedPasscode = input.passcode?.trim() ?? '';
    if (
      !providedPasscode ||
      providedPasscode.length < MIN_OWNER_PASSCODE_LENGTH ||
      !safeCompare(providedPasscode, configuredPasscode)
    ) {
      await recordAttempt(db, rateId, 'owner_setup', false, meta.ipAddress);
      await writeAuditLog(db, {
        actorType: 'system',
        actorEmail: input.email,
        action: 'platform.owner.setup',
        resourceType: 'platform_user',
        outcome: 'denied',
        metadata: { reason: 'invalid_passcode' },
        ipAddress: meta.ipAddress,
      });
      throw new AppError(403, 'INVALID_PASSCODE', 'Invalid owner setup passcode.');
    }
  }

  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const ownerId = generateId('own');
  const sessionId = generateId('ses');
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const passwordHash = await hashPassword(input.password);

  try {
    await db.batch([
      {
        sql: `INSERT INTO platform_users (
          id, email, full_name, password_hash, role, is_primary_owner, status,
          last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'platform_owner', 1, 'active', ?, ?, ?)`,
        params: [ownerId, input.email, input.fullName, passwordHash, now, now, now],
      },
      {
        sql: `INSERT INTO sessions (
          id, token_hash, subject_type, subject_id, tenant_id,
          ip_address, user_agent, created_at, expires_at, last_seen_at
        ) VALUES (?, ?, 'platform', ?, NULL, ?, ?, ?, ?, ?)`,
        params: [
          sessionId,
          tokenHash,
          ownerId,
          meta.ipAddress,
          meta.userAgent,
          now,
          expiresAt,
          now,
        ],
      },
      buildAuditStatement({
        actorType: 'platform',
        actorId: ownerId,
        actorEmail: input.email,
        action: 'platform.owner.initialized',
        resourceType: 'platform_user',
        resourceId: ownerId,
        outcome: 'success',
        metadata: { usedEnvPasscode: configuredPasscode !== null },
        ipAddress: meta.ipAddress,
      }),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      throw new AppError(
        409,
        'OWNER_ALREADY_INITIALIZED',
        'Primary platform owner has already been initialized.',
      );
    }
    throw error;
  }

  await recordAttempt(db, rateId, 'owner_setup', true, meta.ipAddress);
  const permissions = await loadPlatformPermissions(db, 'platform_owner');

  return {
    token: rawToken,
    user: {
      subjectType: 'platform',
      id: ownerId,
      email: input.email,
      fullName: input.fullName,
      role: 'platform_owner',
      isPrimaryOwner: true,
      tenantId: null,
      tenantNameAr: null,
      tenantNameEn: null,
      tenantSlug: null,
      tenantStatus: null,
      permissions,
      expiresAt,
    },
  };
}

export async function resetPrimaryOwnerPassword(
  db: DatabaseAdapter,
  env: ServerEnv,
  input: { email: string; passcode: string; newPassword: string },
  meta: RequestMeta,
): Promise<void> {
  const ipRateId = meta.ipAddress?.trim() || null;

  // Enforce both per-IP and fixed owner-recovery buckets using existing auth_attempts table.
  // The fixed bucket prevents multi-IP brute-force attacks or spoofed/missing IP headers.
  if (ipRateId) {
    await checkRateLimit(db, ipRateId, 'owner_setup');
  }
  await checkRateLimit(db, OWNER_RECOVERY_GLOBAL_BUCKET, 'owner_setup');

  const configuredPasscode = getConfiguredPasscode(env);
  if (!configuredPasscode) {
    throw new AppError(
      403,
      'RECOVERY_DISABLED',
      'Owner password recovery requires SHIPVERSE_OWNER_PASSCODE to be configured on the server.',
    );
  }
  if (configuredPasscode.length < MIN_OWNER_PASSCODE_LENGTH) {
    throw new AppError(
      403,
      'RECOVERY_PASSCODE_TOO_SHORT',
      `Owner password recovery requires SHIPVERSE_OWNER_PASSCODE to be at least ${MIN_OWNER_PASSCODE_LENGTH} characters.`,
    );
  }

  const normalizedPasscode = input.passcode.trim();
  const passcodeMatches = safeCompare(normalizedPasscode, configuredPasscode);
  const owner = await db.first<{
    id: string;
    email: string;
    status: string;
  }>(
    `SELECT id, email, status
     FROM platform_users
     WHERE email = ? AND is_primary_owner = 1 AND deleted_at IS NULL`,
    [input.email],
  );

  // Return uniform error to prevent email enumeration
  if (!passcodeMatches || !owner || owner.status !== 'active') {
    await recordAttempt(db, OWNER_RECOVERY_GLOBAL_BUCKET, 'owner_setup', false, ipRateId);
    if (ipRateId) {
      await recordAttempt(db, ipRateId, 'owner_setup', false, ipRateId);
    }
    await writeAuditLog(db, {
      actorType: 'system',
      actorEmail: input.email,
      action: 'platform.owner.password_reset',
      resourceType: 'platform_user',
      outcome: 'denied',
      metadata: { reason: !passcodeMatches ? 'invalid_passcode' : 'owner_mismatch' },
      ipAddress: ipRateId,
    });
    throw new AppError(
      403,
      'INVALID_RECOVERY_CREDENTIALS',
      'Invalid owner email or setup passcode.',
    );
  }

  // Checked only AFTER passcode & owner verification so attackers cannot oracle-test the secret.
  if (
    safeCompare(input.newPassword, configuredPasscode) ||
    safeCompare(input.newPassword.trim(), configuredPasscode)
  ) {
    await writeAuditLog(db, {
      actorType: 'platform',
      actorId: owner.id,
      actorEmail: owner.email,
      action: 'platform.owner.password_reset',
      resourceType: 'platform_user',
      resourceId: owner.id,
      outcome: 'denied',
      metadata: { reason: 'password_equals_passcode' },
      ipAddress: ipRateId,
    });
    throw new AppError(
      400,
      'PASSWORD_EQUALS_PASSCODE',
      'New password must be different from SHIPVERSE_OWNER_PASSCODE.',
    );
  }

  const now = new Date().toISOString();
  const newPasswordHash = await hashPassword(input.newPassword);
  const loginIdentifierHash = hashToken(`platform_login:${owner.email.toLowerCase()}`);

  await db.batch([
    {
      sql: `UPDATE platform_users
            SET password_hash = ?, updated_at = ?
            WHERE id = ? AND is_primary_owner = 1 AND deleted_at IS NULL`,
      params: [newPasswordHash, now, owner.id],
    },
    {
      // Immediately revoke all existing sessions for the owner
      sql: `UPDATE sessions
            SET revoked_at = ?
            WHERE subject_type = 'platform' AND subject_id = ? AND revoked_at IS NULL`,
      params: [now, owner.id],
    },
    {
      // Clear failed login lockouts after verified secret-based recovery
      sql: `DELETE FROM auth_attempts
            WHERE identifier_hash = ? AND attempt_type = 'platform_login' AND success = 0`,
      params: [loginIdentifierHash],
    },
    buildAuditStatement({
      actorType: 'platform',
      actorId: owner.id,
      actorEmail: owner.email,
      action: 'platform.owner.password_reset',
      resourceType: 'platform_user',
      resourceId: owner.id,
      outcome: 'success',
      metadata: { sessionsRevoked: true },
      ipAddress: ipRateId,
    }),
  ]);

  await recordAttempt(db, OWNER_RECOVERY_GLOBAL_BUCKET, 'owner_setup', true, ipRateId);
}

export async function loginPlatformUser(
  db: DatabaseAdapter,
  input: { email: string; password: string },
  meta: RequestMeta,
): Promise<{ token: string; user: SessionUserInfo }> {
  const reservation = await reserveLoginAttemptSlots(
    db,
    input.email,
    meta.ipAddress,
    'platform_login',
  );
  let keepReservation = false;

  try {
    const user = await db.first<{
      id: string;
      email: string;
      full_name: string;
      password_hash: string;
      role: string;
      is_primary_owner: number;
      status: string;
    }>(
      `SELECT id, email, full_name, password_hash, role, is_primary_owner, status
       FROM platform_users
       WHERE email = ? AND deleted_at IS NULL`,
      [input.email],
    );

    const valid = user ? await verifyPassword(input.password, user.password_hash) : false;
    if (!user || !valid || user.status !== 'active') {
      keepReservation = true;
      await writeAuditLog(db, {
        actorType: 'platform',
        actorId: user?.id ?? null,
        actorEmail: input.email,
        action: 'auth.platform_login',
        resourceType: 'session',
        outcome: 'denied',
        metadata: {
          reason: !user ? 'not_found' : user.status !== 'active' ? 'inactive' : 'bad_password',
        },
        ipAddress: meta.ipAddress,
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
    const sessionId = generateId('ses');
    const rawToken = generateSessionToken();
    const tokenHash = hashToken(rawToken);

    const successStatements: Array<{ sql: string; params: ReadonlyArray<string | null> }> = [
      {
        sql: `UPDATE platform_users SET last_login_at = ?, updated_at = ? WHERE id = ?`,
        params: [now, now, user.id],
      },
      {
        sql: `INSERT INTO sessions (
          id, token_hash, subject_type, subject_id, tenant_id,
          ip_address, user_agent, created_at, expires_at, last_seen_at
        ) VALUES (?, ?, 'platform', ?, NULL, ?, ?, ?, ?, ?)`,
        params: [
          sessionId,
          tokenHash,
          user.id,
          meta.ipAddress,
          meta.userAgent,
          now,
          expiresAt,
          now,
        ],
      },
      buildAuditStatement({
        actorType: 'platform',
        actorId: user.id,
        actorEmail: user.email,
        action: 'auth.platform_login',
        resourceType: 'session',
        resourceId: sessionId,
        outcome: 'success',
        ipAddress: meta.ipAddress,
      }),
      {
        sql: `UPDATE auth_attempts SET success = 1 WHERE id = ?`,
        params: [reservation.emailAttemptId],
      },
    ];
    if (reservation.ipAttemptId) {
      successStatements.push({
        sql: `DELETE FROM auth_attempts WHERE id = ?`,
        params: [reservation.ipAttemptId],
      });
    }

    await db.batch(successStatements);
    keepReservation = true;

    const permissions = await loadPlatformPermissions(db, user.role);

    return {
      token: rawToken,
      user: {
        subjectType: 'platform',
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        isPrimaryOwner: user.is_primary_owner === 1,
        tenantId: null,
        tenantNameAr: null,
        tenantNameEn: null,
        tenantSlug: null,
        tenantStatus: null,
        permissions,
        expiresAt,
      },
    };
  } finally {
    if (!keepReservation) {
      await releaseLoginAttemptSlots(db, reservation);
    }
  }
}

export async function loginTenantUser(
  db: DatabaseAdapter,
  input: { email: string; password: string },
  meta: RequestMeta,
): Promise<{ token: string; user: SessionUserInfo }> {
  const reservation = await reserveLoginAttemptSlots(
    db,
    input.email,
    meta.ipAddress,
    'tenant_login',
  );
  let keepReservation = false;

  try {
    const user = await db.first<{
      id: string;
      tenant_id: string;
      branch_id: string | null;
      email: string;
      full_name: string;
      password_hash: string;
      status: string;
      tenant_status: TenantStatus;
      tenant_name_ar: string;
      tenant_name_en: string | null;
      tenant_slug: string;
      currency_code: string;
      tenant_deleted_at: string | null;
    }>(
      `SELECT
         u.id, u.tenant_id, u.branch_id, u.email, u.full_name, u.password_hash, u.status,
         t.status AS tenant_status, t.name_ar AS tenant_name_ar,
         t.name_en AS tenant_name_en, t.slug AS tenant_slug,
         t.currency_code,
         t.deleted_at AS tenant_deleted_at
       FROM users u
       INNER JOIN tenants t ON t.id = u.tenant_id
       WHERE u.email = ? AND u.deleted_at IS NULL`,
      [input.email],
    );

    const valid = user ? await verifyPassword(input.password, user.password_hash) : false;
    if (!user || !valid) {
      keepReservation = true;
      await writeAuditLog(db, {
        tenantId: user?.tenant_id ?? null,
        actorType: 'tenant',
        actorId: user?.id ?? null,
        actorEmail: input.email,
        action: 'auth.tenant_login',
        resourceType: 'session',
        outcome: 'denied',
        metadata: { reason: 'invalid_credentials' },
        ipAddress: meta.ipAddress,
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (
      user.status !== 'active' ||
      user.tenant_deleted_at !== null ||
      user.tenant_status !== 'active'
    ) {
      keepReservation = true;
      await writeAuditLog(db, {
        tenantId: user.tenant_id,
        actorType: 'tenant',
        actorId: user.id,
        actorEmail: user.email,
        action: 'auth.tenant_login',
        resourceType: 'session',
        outcome: 'denied',
        metadata: { userStatus: user.status, tenantStatus: user.tenant_status },
        ipAddress: meta.ipAddress,
      });
      throw new AppError(403, 'ACCOUNT_UNAVAILABLE', 'Account or company is currently suspended.');
    }

    const subState = await getTenantSubscriptionState(db, user.tenant_id);
    const subEval = evaluateSubscriptionAccess(subState);
    if (!subEval.allowed) {
      keepReservation = true;
      await writeAuditLog(db, {
        tenantId: user.tenant_id,
        actorType: 'tenant',
        actorId: user.id,
        actorEmail: user.email,
        action: 'auth.tenant_login',
        resourceType: 'session',
        outcome: 'denied',
        metadata: { reason: subEval.code, subscriptionStatus: subState?.status ?? null },
        ipAddress: meta.ipAddress,
      });
      throw new AppError(403, subEval.code, subEval.message);
    }

    const [{ roleCode, permissions }, courierLink] = await Promise.all([
      loadTenantUserRoleAndPermissions(db, user.tenant_id, user.id),
      db
        .first<{ courier_id: string }>(
          `SELECT courier_id FROM courier_user_links WHERE tenant_id = ? AND user_id = ?`,
          [user.tenant_id, user.id],
        )
        .catch(() => null),
    ]);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
    const sessionId = generateId('ses');
    const rawToken = generateSessionToken();
    const tokenHash = hashToken(rawToken);

    const successStatements: Array<{ sql: string; params: ReadonlyArray<string | null> }> = [
      {
        sql: `UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`,
        params: [now, now, user.id, user.tenant_id],
      },
      {
        sql: `INSERT INTO sessions (
          id, token_hash, subject_type, subject_id, tenant_id,
          ip_address, user_agent, created_at, expires_at, last_seen_at
        ) VALUES (?, ?, 'tenant', ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          sessionId,
          tokenHash,
          user.id,
          user.tenant_id,
          meta.ipAddress,
          meta.userAgent,
          now,
          expiresAt,
          now,
        ],
      },
      buildAuditStatement({
        tenantId: user.tenant_id,
        actorType: 'tenant',
        actorId: user.id,
        actorEmail: user.email,
        action: 'auth.tenant_login',
        resourceType: 'session',
        resourceId: sessionId,
        outcome: 'success',
        ipAddress: meta.ipAddress,
      }),
      {
        sql: `UPDATE auth_attempts SET success = 1 WHERE id = ?`,
        params: [reservation.emailAttemptId],
      },
    ];
    if (reservation.ipAttemptId) {
      successStatements.push({
        sql: `DELETE FROM auth_attempts WHERE id = ?`,
        params: [reservation.ipAttemptId],
      });
    }

    await db.batch(successStatements);
    keepReservation = true;

    return {
      token: rawToken,
      user: {
        subjectType: 'tenant',
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: roleCode,
        tenantId: user.tenant_id,
        branchId: user.branch_id,
        courierId: courierLink?.courier_id ?? null,
        tenantNameAr: user.tenant_name_ar,
        tenantNameEn: user.tenant_name_en,
        tenantSlug: user.tenant_slug,
        tenantStatus: user.tenant_status,
        currencyCode: user.currency_code,
        permissions,
        expiresAt,
      },
    };
  } finally {
    if (!keepReservation) {
      await releaseLoginAttemptSlots(db, reservation);
    }
  }
}

export async function resolveSession(
  db: DatabaseAdapter,
  rawToken: string | null,
): Promise<AuthContext | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const now = new Date().toISOString();

  const session = await db.first<{
    id: string;
    subject_type: 'platform' | 'tenant';
    subject_id: string;
    tenant_id: string | null;
    expires_at: string;
    revoked_at: string | null;
  }>(
    `SELECT id, subject_type, subject_id, tenant_id, expires_at, revoked_at
     FROM sessions
     WHERE token_hash = ?`,
    [tokenHash],
  );

  if (!session || session.revoked_at !== null || session.expires_at <= now) {
    return null;
  }

  if (session.subject_type === 'platform') {
    const owner = await db.first<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      is_primary_owner: number;
      status: string;
    }>(
      `SELECT id, email, full_name, role, is_primary_owner, status
       FROM platform_users
       WHERE id = ? AND deleted_at IS NULL`,
      [session.subject_id],
    );
    if (!owner || owner.status !== 'active') return null;

    const permissions = await loadPlatformPermissions(db, owner.role);
    await db.run(`UPDATE sessions SET last_seen_at = ? WHERE id = ?`, [now, session.id]);

    return {
      subjectType: 'platform',
      sessionId: session.id,
      userId: owner.id,
      email: owner.email,
      fullName: owner.full_name,
      role: owner.role,
      isPrimaryOwner: owner.is_primary_owner === 1,
      permissions: new Set(permissions),
      expiresAt: session.expires_at,
    };
  }

  if (!session.tenant_id) return null;

  const user = await db.first<{
    id: string;
    tenant_id: string;
    branch_id: string | null;
    email: string;
    full_name: string;
    status: string;
    tenant_status: TenantStatus;
    tenant_name_ar: string;
    tenant_name_en: string | null;
    tenant_slug: string;
    currency_code: string;
    tenant_deleted_at: string | null;
  }>(
    `SELECT
       u.id, u.tenant_id, u.branch_id, u.email, u.full_name, u.status,
       t.status AS tenant_status, t.name_ar AS tenant_name_ar,
       t.name_en AS tenant_name_en, t.slug AS tenant_slug,
       t.currency_code,
       t.deleted_at AS tenant_deleted_at
     FROM users u
     INNER JOIN tenants t ON t.id = u.tenant_id
     WHERE u.id = ? AND u.tenant_id = ? AND u.deleted_at IS NULL`,
    [session.subject_id, session.tenant_id],
  );

  if (
    !user ||
    user.status !== 'active' ||
    user.tenant_deleted_at !== null ||
    user.tenant_status !== 'active'
  ) {
    return null;
  }

  const subState = await getTenantSubscriptionState(db, user.tenant_id);
  const subEval = evaluateSubscriptionAccess(subState, now);
  if (!subEval.allowed) {
    return null;
  }

  const [{ roleCode, permissions }, courierLink] = await Promise.all([
    loadTenantUserRoleAndPermissions(db, user.tenant_id, user.id),
    db
      .first<{ courier_id: string }>(
        `SELECT courier_id FROM courier_user_links WHERE tenant_id = ? AND user_id = ?`,
        [user.tenant_id, user.id],
      )
      .catch(() => null),
  ]);
  await db.run(`UPDATE sessions SET last_seen_at = ? WHERE id = ?`, [now, session.id]);

  return {
    subjectType: 'tenant',
    sessionId: session.id,
    userId: user.id,
    tenantId: user.tenant_id,
    branchId: user.branch_id,
    courierId: courierLink?.courier_id ?? null,
    tenantNameAr: user.tenant_name_ar,
    tenantNameEn: user.tenant_name_en,
    tenantSlug: user.tenant_slug,
    tenantStatus: user.tenant_status,
    currencyCode: user.currency_code,
    email: user.email,
    fullName: user.full_name,
    role: roleCode,
    permissions: new Set(permissions),
    expiresAt: session.expires_at,
  };
}

export async function revokeSession(
  db: DatabaseAdapter,
  rawToken: string | null,
  auth: AuthContext | null,
  meta: RequestMeta,
): Promise<void> {
  if (!rawToken) return;
  const now = new Date().toISOString();
  const tokenHash = hashToken(rawToken);
  await db.run(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`, [
    now,
    tokenHash,
  ]);
  if (auth) {
    await writeAuditLog(db, {
      tenantId: auth.subjectType === 'tenant' ? auth.tenantId : null,
      actorType: auth.subjectType,
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'auth.logout',
      resourceType: 'session',
      resourceId: auth.sessionId,
      outcome: 'success',
      ipAddress: meta.ipAddress,
    });
  }
}

export async function changeOwnPassword(
  db: DatabaseAdapter,
  auth: AuthContext,
  input: { currentPassword: string; newPassword: string },
  meta: RequestMeta,
): Promise<void> {
  const table = auth.subjectType === 'platform' ? 'platform_users' : 'users';
  const whereSql =
    auth.subjectType === 'platform'
      ? `id = ? AND deleted_at IS NULL`
      : `id = ? AND tenant_id = ? AND deleted_at IS NULL`;
  const whereParams =
    auth.subjectType === 'platform' ? [auth.userId] : [auth.userId, auth.tenantId];

  const row = await db.first<{ password_hash: string }>(
    `SELECT password_hash FROM ${table} WHERE ${whereSql}`,
    whereParams,
  );
  if (!row) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found.');
  }

  const valid = await verifyPassword(input.currentPassword, row.password_hash);
  if (!valid) {
    await writeAuditLog(db, {
      tenantId: auth.subjectType === 'tenant' ? auth.tenantId : null,
      actorType: auth.subjectType,
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'auth.password_change',
      resourceType: auth.subjectType === 'platform' ? 'platform_user' : 'user',
      resourceId: auth.userId,
      outcome: 'denied',
      metadata: { reason: 'invalid_current_password' },
      ipAddress: meta.ipAddress,
    });
    throw new AppError(401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
  }

  const now = new Date().toISOString();
  const nextHash = await hashPassword(input.newPassword);
  await db.batch([
    {
      sql: `UPDATE ${table} SET password_hash = ?, updated_at = ? WHERE ${whereSql}`,
      params: [nextHash, now, ...whereParams],
    },
    {
      // Revoke all other active sessions while preserving the current session.
      sql: `UPDATE sessions SET revoked_at = ?
            WHERE subject_type = ? AND subject_id = ? AND id != ? AND revoked_at IS NULL`,
      params: [now, auth.subjectType, auth.userId, auth.sessionId],
    },
    buildAuditStatement({
      tenantId: auth.subjectType === 'tenant' ? auth.tenantId : null,
      actorType: auth.subjectType,
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'auth.password_change',
      resourceType: auth.subjectType === 'platform' ? 'platform_user' : 'user',
      resourceId: auth.userId,
      outcome: 'success',
      ipAddress: meta.ipAddress,
    }),
  ]);
}
