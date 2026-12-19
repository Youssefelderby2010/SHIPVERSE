import http from 'node:http';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApiExpressApp, resolveTrustProxy } from '../server.ts';
import { handleApiRequest } from '../src/server/app.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../src/server/db/sqlite.ts';
import { hashPassword, hashToken, verifyPassword } from '../src/server/security/crypto.ts';
import { sanitizeAuditMetadata } from '../src/server/services/audit.ts';
import {
  bootstrapPrimaryOwner,
  LOGIN_IP_RATE_LIMIT_MAX_FAILURES,
} from '../src/server/services/auth.ts';

function req(urlPath: string, init: RequestInit = {}) {
  return new Request(`http://localhost:3000${urlPath}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'shipverse',
      ...(init.headers ?? {}),
    },
  });
}

describe('Authentication, scrypt & Owner Bootstrap Security', () => {
  it('hashes passwords with scrypt and verifies them securely', async () => {
    const h1 = await hashPassword('StrongPass!2026');
    const h2 = await hashPassword('StrongPass!2026');
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword('StrongPass!2026', h1)).toBe(true);
    expect(await verifyPassword('WrongPass!2026', h1)).toBe(false);
  });

  it('scrubs secrets and passwords from audit log metadata', () => {
    const clean = sanitizeAuditMetadata({
      email: 'owner@shipverse.test',
      password: 'secret-value',
      passcode: '123456',
      sessionToken: 'abc',
      nested: { passwordHash: 'xyz', note: 'ok' },
    });
    expect(clean).toEqual({
      email: 'owner@shipverse.test',
      password: '[REDACTED]',
      passcode: '[REDACTED]',
      sessionToken: '[REDACTED]',
      nested: { passwordHash: '[REDACTED]', note: 'ok' },
    });
  });

  it('enforces SHIPVERSE_OWNER_PASSCODE, locks setup after claim, and hashes session tokens', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
      const env = { SHIPVERSE_OWNER_PASSCODE: 'TestPasscode#9988', SHIPVERSE_ENV: 'test' };

      const statusBefore = await handleApiRequest(req('/api/auth/bootstrap-status'), db, env);
      expect(await statusBefore.json()).toEqual({
        ownerInitialized: false,
        passcodeRequired: true,
        setupAllowed: true,
      });

      // Wrong passcode rejected
      const badSetup = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: 'wrong-code-123456',
          }),
        }),
        db,
        env,
      );
      expect(badSetup.status).toBe(403);

      // Correct passcode succeeds
      const goodSetup = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Primary Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: 'TestPasscode#9988',
          }),
        }),
        db,
        env,
      );
      expect(goodSetup.status).toBe(201);
      const setupJson = (await goodSetup.json()) as { token: string };
      expect(setupJson.token.length).toBeGreaterThan(20);

      // Raw token MUST NOT exist in DB
      const rawInDb = await db.first(`SELECT id FROM sessions WHERE token_hash = ?`, [
        setupJson.token,
      ]);
      expect(rawInDb).toBeNull();
      const hashedInDb = await db.first(`SELECT id FROM sessions WHERE token_hash = ?`, [
        hashToken(setupJson.token),
      ]);
      expect(hashedInDb).not.toBeNull();

      // Second owner setup MUST be locked
      const secondSetup = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Second Owner',
            email: 'owner2@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: 'TestPasscode#9988',
          }),
        }),
        db,
        env,
      );
      expect(secondSetup.status).toBe(409);

      // Passcode is NOT stored plaintext anywhere in platform_users
      const ownerRow = await db.first<{ password_hash: string }>(
        `SELECT password_hash FROM platform_users WHERE email = ?`,
        ['owner@shipverse.test'],
      );
      expect(ownerRow?.password_hash.startsWith('scrypt$')).toBe(true);
      expect(ownerRow?.password_hash).not.toContain('TestPasscode#9988');

      // Logout revokes session immediately
      const logoutRes = await handleApiRequest(
        req('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${setupJson.token}` },
        }),
        db,
        env,
      );
      expect(logoutRes.status).toBe(200);

      const meAfterLogout = await handleApiRequest(
        req('/api/auth/me', { headers: { Authorization: `Bearer ${setupJson.token}` } }),
        db,
        env,
      );
      expect(((await meAfterLogout.json()) as { authenticated: boolean }).authenticated).toBe(
        false,
      );

      // Expired session rejected
      const expiredToken = 'expired_token_value_1234567890';
      await db.run(
        `INSERT INTO sessions (id, token_hash, subject_type, subject_id, created_at, expires_at, last_seen_at)
         VALUES ('ses_exp', ?, 'platform', (SELECT id FROM platform_users LIMIT 1), '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z', '2020-01-01T00:00:00Z')`,
        [hashToken(expiredToken)],
      );
      const meExpired = await handleApiRequest(
        req('/api/auth/me', { headers: { Authorization: `Bearer ${expiredToken}` } }),
        db,
        env,
      );
      expect(((await meExpired.json()) as { authenticated: boolean }).authenticated).toBe(false);
    } finally {
      db.close?.();
    }
  });

  it('locks account after 5 consecutive failed login attempts', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
      const env = { SHIPVERSE_ENV: 'test' };
      await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'rate@shipverse.test',
            password: 'CorrectPassword!2026',
          }),
        }),
        db,
        env,
      );

      for (let i = 0; i < 5; i++) {
        const res = await handleApiRequest(
          req('/api/auth/platform/login', {
            method: 'POST',
            body: JSON.stringify({ email: 'rate@shipverse.test', password: 'wrong' }),
          }),
          db,
          env,
        );
        expect(res.status).toBe(401);
      }

      const locked = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          body: JSON.stringify({ email: 'rate@shipverse.test', password: 'CorrectPassword!2026' }),
        }),
        db,
        env,
      );
      expect(locked.status).toBe(429);
    } finally {
      db.close?.();
    }
  });

  it('recovers primary owner password only with valid SHIPVERSE_OWNER_PASSCODE and revokes old sessions', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
      const env = { SHIPVERSE_OWNER_PASSCODE: 'RecoverSecret#4321', SHIPVERSE_ENV: 'test' };

      const setupRes = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OldPassword!2026',
            passcode: 'RecoverSecret#4321',
          }),
        }),
        db,
        env,
      );
      expect(setupRes.status).toBe(201);
      const { token: oldToken } = (await setupRes.json()) as { token: string };

      // Disabled when secret is unset
      const disabledRes = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: 'RecoverSecret#4321',
            newPassword: 'NewPassword!2026',
          }),
        }),
        db,
        { SHIPVERSE_ENV: 'test' },
      );
      expect(disabledRes.status).toBe(403);

      // Rejects wrong passcode and wrong email uniformly
      const wrongPasscode = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: 'WrongPasscode',
            newPassword: 'NewPassword!2026',
          }),
        }),
        db,
        env,
      );
      expect(wrongPasscode.status).toBe(403);

      const wrongEmail = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: 'other@shipverse.test',
            passcode: 'RecoverSecret#4321',
            newPassword: 'NewPassword!2026',
          }),
        }),
        db,
        env,
      );
      expect(wrongEmail.status).toBe(403);

      // Trigger 5 failed logins to verify recovery also clears login lockout
      for (let i = 0; i < 5; i++) {
        await handleApiRequest(
          req('/api/auth/platform/login', {
            method: 'POST',
            body: JSON.stringify({ email: 'owner@shipverse.test', password: 'wrong' }),
          }),
          db,
          env,
        );
      }

      // Valid recovery succeeds
      const okReset = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: 'RecoverSecret#4321',
            newPassword: 'NewPassword!2026',
          }),
        }),
        db,
        env,
      );
      expect(okReset.status).toBe(200);

      // Old session must be revoked immediately
      const oldMe = await handleApiRequest(
        req('/api/auth/me', { headers: { Authorization: `Bearer ${oldToken}` } }),
        db,
        env,
      );
      expect(((await oldMe.json()) as { authenticated: boolean }).authenticated).toBe(false);

      // Old password rejected, new password accepted
      const oldLogin = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          body: JSON.stringify({ email: 'owner@shipverse.test', password: 'OldPassword!2026' }),
        }),
        db,
        env,
      );
      expect(oldLogin.status).toBe(401);

      const newLogin = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          body: JSON.stringify({ email: 'owner@shipverse.test', password: 'NewPassword!2026' }),
        }),
        db,
        env,
      );
      expect(newLogin.status).toBe(200);
    } finally {
      db.close?.();
    }
  });

  it('rejects passcodes shorter than 16 characters, rejects password equal to passcode, and trims surrounding whitespace', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
      const shortEnv = { SHIPVERSE_OWNER_PASSCODE: 'ShortPass#123', SHIPVERSE_ENV: 'test' };
      const strongPasscode = 'StrongRecovery#2026!';
      const strongEnv = { SHIPVERSE_OWNER_PASSCODE: strongPasscode, SHIPVERSE_ENV: 'test' };

      const setupRes = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'InitialPassword!2026',
            passcode: strongPasscode,
          }),
        }),
        db,
        strongEnv,
      );
      expect(setupRes.status).toBe(201);

      // Shorter than 16 chars must be refused
      const shortRes = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: 'ShortPass#123',
            newPassword: 'UpdatedPassword!2026',
          }),
        }),
        db,
        shortEnv,
      );
      expect(shortRes.status).toBe(403);
      expect(((await shortRes.json()) as { error: string }).error).toBe(
        'RECOVERY_PASSCODE_TOO_SHORT',
      );

      // Wrong passcode must not oracle-leak PASSWORD_EQUALS_PASSCODE
      const oracleAttempt = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: 'WrongPasscode#999999',
            newPassword: strongPasscode,
          }),
        }),
        db,
        strongEnv,
      );
      expect(oracleAttempt.status).toBe(403);
      expect(((await oracleAttempt.json()) as { error: string }).error).toBe(
        'INVALID_RECOVERY_CREDENTIALS',
      );

      // Setting newPassword equal to passcode (exact or with surrounding spaces) is rejected
      const equalExact = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: strongPasscode,
            newPassword: strongPasscode,
          }),
        }),
        db,
        strongEnv,
      );
      expect(equalExact.status).toBe(400);
      expect(((await equalExact.json()) as { error: string }).error).toBe(
        'PASSWORD_EQUALS_PASSCODE',
      );

      const equalPadded = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: strongPasscode,
            newPassword: `  ${strongPasscode}  `,
          }),
        }),
        db,
        strongEnv,
      );
      expect(equalPadded.status).toBe(400);

      // Passcode with surrounding spaces is trimmed consistently and succeeds
      const trimmedOk = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: '  owner@shipverse.test  ',
            passcode: `   ${strongPasscode}   `,
            newPassword: 'CompletelyNewPassword!99',
          }),
        }),
        db,
        strongEnv,
      );
      expect(trimmedOk.status).toBe(200);

      const loginNew = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            password: 'CompletelyNewPassword!99',
          }),
        }),
        db,
        strongEnv,
      );
      expect(loginNew.status).toBe(200);
    } finally {
      db.close?.();
    }
  });

  it('rate-limits owner recovery both per IP and globally across multiple IPs / spoofed X-Forwarded-For', async () => {
    // Part 1: Single IP limit
    const dbIp = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(dbIp, path.resolve(process.cwd(), 'migrations'));
      const env = { SHIPVERSE_OWNER_PASSCODE: 'GlobalRecovery#2026!', SHIPVERSE_ENV: 'test' };
      await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'InitialPassword!2026',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
          }),
        }),
        dbIp,
        env,
      );

      for (let i = 0; i < 5; i++) {
        const res = await handleApiRequest(
          req('/api/auth/platform/reset-owner-password', {
            method: 'POST',
            headers: { 'cf-connecting-ip': '203.0.113.10' },
            body: JSON.stringify({
              email: 'owner@shipverse.test',
              passcode: 'WrongPasscodeAttempt123',
              newPassword: 'UpdatedPassword!2026',
            }),
          }),
          dbIp,
          env,
        );
        expect(res.status).toBe(403);
      }

      const ipLocked = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          headers: { 'cf-connecting-ip': '203.0.113.10' },
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
            newPassword: 'UpdatedPassword!2026',
          }),
        }),
        dbIp,
        env,
      );
      expect(ipLocked.status).toBe(429);
    } finally {
      dbIp.close?.();
    }

    // Part 2: Distributed multi-IP + spoofed X-Forwarded-For must still hit fixed owner bucket
    const dbGlobal = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(dbGlobal, path.resolve(process.cwd(), 'migrations'));
      const env = { SHIPVERSE_OWNER_PASSCODE: 'GlobalRecovery#2026!', SHIPVERSE_ENV: 'test' };
      await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'InitialPassword!2026',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
          }),
        }),
        dbGlobal,
        env,
      );

      for (let i = 0; i < 5; i++) {
        const res = await handleApiRequest(
          req('/api/auth/platform/reset-owner-password', {
            method: 'POST',
            headers: {
              'cf-connecting-ip': `198.51.100.${i + 1}`,
              'x-forwarded-for': `10.0.0.${i + 1}, 172.16.0.${i + 1}`,
            },
            body: JSON.stringify({
              email: 'owner@shipverse.test',
              passcode: `BadGuessNumber-${i}-XXXX`,
              newPassword: 'UpdatedPassword!2026',
            }),
          }),
          dbGlobal,
          env,
        );
        expect(res.status).toBe(403);
      }

      const globalLocked = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          headers: {
            'cf-connecting-ip': '198.51.100.250',
            'x-forwarded-for': '192.0.2.99',
          },
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
            newPassword: 'UpdatedPassword!2026',
          }),
        }),
        dbGlobal,
        env,
      );
      expect(globalLocked.status).toBe(429);
    } finally {
      dbGlobal.close?.();
    }
  });

  it('revokes all active owner sessions while leaving company admin sessions and logins unaffected', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
      const env = { SHIPVERSE_OWNER_PASSCODE: 'StrongOwnerSecret#26', SHIPVERSE_ENV: 'test' };

      // Initialize owner (session 1)
      const setupRes = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Primary Owner',
            email: 'owner@shipverse.test',
            password: 'OldOwnerPassword!2026',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
          }),
        }),
        db,
        env,
      );
      expect(setupRes.status).toBe(201);
      const { token: ownerSession1 } = (await setupRes.json()) as { token: string };

      // Second owner login (session 2)
      const login2 = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            password: 'OldOwnerPassword!2026',
          }),
        }),
        db,
        env,
      );
      expect(login2.status).toBe(200);
      const { token: ownerSession2 } = (await login2.json()) as { token: string };

      // Create a shipping company + admin account
      const createCo = await handleApiRequest(
        req('/api/platform/tenants', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerSession1}` },
          body: JSON.stringify({
            nameAr: 'شركة الاختبار',
            nameEn: 'Test Shipping Co',
            slug: 'test-shipping-co',
            email: 'ops@test-shipping.test',
            phone: '+966500000001',
            countryCode: 'SA',
            currencyCode: 'SAR',
            timezone: 'Asia/Riyadh',
            hqCity: 'Riyadh',
            adminName: 'Company Admin',
            adminEmail: 'admin@test-shipping.test',
            adminPassword: 'CompanyAdminPass!2026',
          }),
        }),
        db,
        env,
      );
      expect(createCo.status).toBe(201);

      const tenantLogin = await handleApiRequest(
        req('/api/auth/tenant/login', {
          method: 'POST',
          body: JSON.stringify({
            email: 'admin@test-shipping.test',
            password: 'CompanyAdminPass!2026',
          }),
        }),
        db,
        env,
      );
      expect(tenantLogin.status).toBe(200);
      const { token: companySession } = (await tenantLogin.json()) as { token: string };

      // Reset owner password
      const resetRes = await handleApiRequest(
        req('/api/auth/platform/reset-owner-password', {
          method: 'POST',
          body: JSON.stringify({
            email: 'owner@shipverse.test',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
            newPassword: 'BrandNewOwnerPass!2026',
          }),
        }),
        db,
        env,
      );
      expect(resetRes.status).toBe(200);

      // BOTH owner sessions must be revoked
      for (const tok of [ownerSession1, ownerSession2]) {
        const me = await handleApiRequest(
          req('/api/auth/me', { headers: { Authorization: `Bearer ${tok}` } }),
          db,
          env,
        );
        expect(((await me.json()) as { authenticated: boolean }).authenticated).toBe(false);
      }

      // Company admin session AND fresh login remain unaffected
      const companyMe = await handleApiRequest(
        req('/api/auth/me', { headers: { Authorization: `Bearer ${companySession}` } }),
        db,
        env,
      );
      expect(((await companyMe.json()) as { authenticated: boolean }).authenticated).toBe(true);

      const companyRelogin = await handleApiRequest(
        req('/api/auth/tenant/login', {
          method: 'POST',
          body: JSON.stringify({
            email: 'admin@test-shipping.test',
            password: 'CompanyAdminPass!2026',
          }),
        }),
        db,
        env,
      );
      expect(companyRelogin.status).toBe(200);
    } finally {
      db.close?.();
    }
  });

  it('enforces MIN_OWNER_PASSCODE_LENGTH (16) in both schema and bootstrapPrimaryOwner service (A.7)', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
      const passcode15 = '123456789012345'; // 15 chars
      const passcode16 = '1234567890123456'; // 16 chars

      // HTTP validation rejects 15-char passcode
      const httpShort = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: passcode15,
          }),
        }),
        db,
        { SHIPVERSE_OWNER_PASSCODE: passcode16, SHIPVERSE_ENV: 'test' },
      );
      expect(httpShort.status).toBe(400);

      // Direct service call rejects short configured env passcode (< 16)
      await expect(
        bootstrapPrimaryOwner(
          db,
          { SHIPVERSE_OWNER_PASSCODE: passcode15, SHIPVERSE_ENV: 'test' },
          {
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: passcode15,
          },
          { ipAddress: '198.51.100.1', userAgent: 'vitest' },
        ),
      ).rejects.toMatchObject({ status: 403, code: 'SETUP_PASSCODE_TOO_SHORT' });

      // Direct service call rejects short provided passcode even when env passcode is valid
      await expect(
        bootstrapPrimaryOwner(
          db,
          { SHIPVERSE_OWNER_PASSCODE: passcode16, SHIPVERSE_ENV: 'test' },
          {
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: passcode15,
          },
          { ipAddress: '198.51.100.2', userAgent: 'vitest' },
        ),
      ).rejects.toMatchObject({ status: 403, code: 'INVALID_PASSCODE' });

      // Exact 16-char passcode succeeds
      const okSetup = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: passcode16,
          }),
        }),
        db,
        { SHIPVERSE_OWNER_PASSCODE: passcode16, SHIPVERSE_ENV: 'test' },
      );
      expect(okSetup.status).toBe(201);

      // Audit logs and platform_users must never contain plaintext passcode
      const audits = await db.all<{ metadata_json: string | null }>(
        `SELECT metadata_json FROM audit_logs`,
      );
      for (const row of audits) {
        expect(row.metadata_json ?? '').not.toContain(passcode15);
        expect(row.metadata_json ?? '').not.toContain(passcode16);
      }
      const ownerRow = await db.first<{ password_hash: string }>(
        `SELECT password_hash FROM platform_users WHERE email = ?`,
        ['owner@shipverse.test'],
      );
      expect(ownerRow?.password_hash).not.toContain(passcode16);
      expect(ownerRow?.password_hash.startsWith('scrypt$')).toBe(true);
    } finally {
      db.close?.();
    }
  });

  it('enforces per-IP rate limits on platform_login and tenant_login without trusting spoofed X-Forwarded-For (A.8)', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
      const env = { SHIPVERSE_OWNER_PASSCODE: 'StrongPasscode#2026', SHIPVERSE_ENV: 'test' };

      const ownerRes = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
          }),
        }),
        db,
        env,
      );
      const { token: ownerToken } = (await ownerRes.json()) as { token: string };

      await handleApiRequest(
        req('/api/platform/tenants', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({
            nameAr: 'شركة اختبار',
            slug: 'rate-limit-co',
            email: 'info@rl.test',
            phone: '0500000001',
            hqCity: 'Riyadh',
            adminName: 'Admin',
            adminEmail: 'admin@rl.test',
            adminPassword: 'AdminPassword!2026',
          }),
        }),
        db,
        env,
      );

      // Successful login must not count as a failure
      const okPlatform = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          headers: { 'cf-connecting-ip': '203.0.113.50' },
          body: JSON.stringify({ email: 'owner@shipverse.test', password: 'OwnerPassword!2026' }),
        }),
        db,
        env,
      );
      expect(okPlatform.status).toBe(200);

      // Spraying different emails from the same IP (with spoofed X-Forwarded-For) hits IP cap
      for (let i = 0; i < LOGIN_IP_RATE_LIMIT_MAX_FAILURES; i++) {
        const res = await handleApiRequest(
          req('/api/auth/platform/login', {
            method: 'POST',
            headers: {
              'cf-connecting-ip': '203.0.113.50',
              'x-forwarded-for': `10.0.0.${i + 1}`,
            },
            body: JSON.stringify({ email: `spray${i}@shipverse.test`, password: 'wrong-password' }),
          }),
          db,
          env,
        );
        expect(res.status).toBe(401);
      }

      // Even a valid owner account on the locked IP is rejected with 429
      const platformIpBlocked = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          headers: { 'cf-connecting-ip': '203.0.113.50', 'x-forwarded-for': '192.0.2.77' },
          body: JSON.stringify({ email: 'owner@shipverse.test', password: 'OwnerPassword!2026' }),
        }),
        db,
        env,
      );
      expect(platformIpBlocked.status).toBe(429);

      // Different IP is unaffected
      const otherIpPlatform = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          headers: { 'cf-connecting-ip': '203.0.113.99' },
          body: JSON.stringify({ email: 'owner@shipverse.test', password: 'OwnerPassword!2026' }),
        }),
        db,
        env,
      );
      expect(otherIpPlatform.status).toBe(200);

      // Tenant login IP cap across multiple emails
      for (let i = 0; i < LOGIN_IP_RATE_LIMIT_MAX_FAILURES; i++) {
        const res = await handleApiRequest(
          req('/api/auth/tenant/login', {
            method: 'POST',
            headers: {
              'cf-connecting-ip': '198.51.100.40',
              'x-forwarded-for': `172.16.0.${i + 1}`,
            },
            body: JSON.stringify({ email: `u${i}@rl.test`, password: 'wrong-password' }),
          }),
          db,
          env,
        );
        expect(res.status).toBe(401);
      }

      const tenantIpBlocked = await handleApiRequest(
        req('/api/auth/tenant/login', {
          method: 'POST',
          headers: { 'cf-connecting-ip': '198.51.100.40', 'x-forwarded-for': '192.0.2.88' },
          body: JSON.stringify({ email: 'admin@rl.test', password: 'AdminPassword!2026' }),
        }),
        db,
        env,
      );
      expect(tenantIpBlocked.status).toBe(429);

      // Missing IP does NOT lock out valid logins (email bucket remains enforced)
      const noIpLogin = await handleApiRequest(
        req('/api/auth/tenant/login', {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@rl.test', password: 'AdminPassword!2026' }),
        }),
        db,
        env,
      );
      expect(noIpLogin.status).toBe(200);

      // Old attempts outside the 15-minute window do not affect current logins
      const staleTime = new Date(Date.now() - 20 * 60 * 1000).toISOString();
      await db.run(`UPDATE auth_attempts SET created_at = ? WHERE ip_address = ?`, [
        staleTime,
        '198.51.100.40',
      ]);
      const afterWindow = await handleApiRequest(
        req('/api/auth/tenant/login', {
          method: 'POST',
          headers: { 'cf-connecting-ip': '198.51.100.40' },
          body: JSON.stringify({ email: 'admin@rl.test', password: 'AdminPassword!2026' }),
        }),
        db,
        env,
      );
      expect(afterWindow.status).toBe(200);
    } finally {
      db.close?.();
    }
  });

  it('enforces concurrent IP and email rate limits atomically and keeps platform_login and tenant_login isolated (A.8 concurrency)', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
      const env = { SHIPVERSE_OWNER_PASSCODE: 'StrongPasscode#2026', SHIPVERSE_ENV: 'test' };
      const testSecretPassword = 'WrongSecretPassword!2026';

      const ownerRes = await handleApiRequest(
        req('/api/setup/owner', {
          method: 'POST',
          body: JSON.stringify({
            fullName: 'Owner',
            email: 'owner@shipverse.test',
            password: 'OwnerPassword!2026',
            passcode: env.SHIPVERSE_OWNER_PASSCODE,
          }),
        }),
        db,
        env,
      );
      const { token: ownerToken } = (await ownerRes.json()) as { token: string };

      await handleApiRequest(
        req('/api/platform/tenants', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({
            nameAr: 'شركة تزامن',
            slug: 'concurrent-rl-co',
            email: 'info@crl.test',
            phone: '0500000002',
            hqCity: 'Riyadh',
            adminName: 'Admin',
            adminEmail: 'admin@crl.test',
            adminPassword: 'AdminPassword!2026',
          }),
        }),
        db,
        env,
      );

      // 1. 20 concurrent platform_login failures from same IP with distinct emails & spoofed XFF
      const sharedIp = '203.0.113.77';
      const platformBurst = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          handleApiRequest(
            req('/api/auth/platform/login', {
              method: 'POST',
              headers: {
                'cf-connecting-ip': sharedIp,
                'x-forwarded-for': `10.10.0.${i + 1}`,
              },
              body: JSON.stringify({
                email: `plat-spray-${i}@shipverse.test`,
                password: testSecretPassword,
              }),
            }),
            db,
            env,
          ),
        ),
      );
      const platformStatuses = platformBurst.map((r) => r.status);
      expect(platformStatuses.filter((s) => s === 401).length).toBe(
        LOGIN_IP_RATE_LIMIT_MAX_FAILURES,
      );
      expect(platformStatuses.filter((s) => s === 429).length).toBe(
        20 - LOGIN_IP_RATE_LIMIT_MAX_FAILURES,
      );

      const platformIpRows = await db.first<{ count: number }>(
        `SELECT COUNT(*) AS count
         FROM auth_attempts
         WHERE identifier_hash = ? AND attempt_type = 'platform_login' AND success = 0`,
        [hashToken(`platform_login:ip:${sharedIp}`)],
      );
      expect(Number(platformIpRows?.count ?? 0)).toBe(LOGIN_IP_RATE_LIMIT_MAX_FAILURES);

      // 2. tenant_login on the EXACT same IP remains independent and enforces its own atomic cap
      const tenantBurst = await Promise.all(
        Array.from({ length: 15 }, (_, i) =>
          handleApiRequest(
            req('/api/auth/tenant/login', {
              method: 'POST',
              headers: {
                'cf-connecting-ip': sharedIp,
                'x-forwarded-for': `172.16.1.${i + 1}`,
              },
              body: JSON.stringify({
                email: `tenant-spray-${i}@crl.test`,
                password: testSecretPassword,
              }),
            }),
            db,
            env,
          ),
        ),
      );
      const tenantStatuses = tenantBurst.map((r) => r.status);
      expect(tenantStatuses.filter((s) => s === 401).length).toBe(LOGIN_IP_RATE_LIMIT_MAX_FAILURES);
      expect(tenantStatuses.filter((s) => s === 429).length).toBe(
        15 - LOGIN_IP_RATE_LIMIT_MAX_FAILURES,
      );

      const tenantIpRows = await db.first<{ count: number }>(
        `SELECT COUNT(*) AS count
         FROM auth_attempts
         WHERE identifier_hash = ? AND attempt_type = 'tenant_login' AND success = 0`,
        [hashToken(`tenant_login:ip:${sharedIp}`)],
      );
      expect(Number(tenantIpRows?.count ?? 0)).toBe(LOGIN_IP_RATE_LIMIT_MAX_FAILURES);

      // 3. Concurrent email cap (12 simultaneous attempts from 12 distinct IPs -> strictly 5 x 401, 7 x 429)
      const emailBurst = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          handleApiRequest(
            req('/api/auth/tenant/login', {
              method: 'POST',
              headers: { 'cf-connecting-ip': `198.51.100.${i + 10}` },
              body: JSON.stringify({
                email: 'same-target@crl.test',
                password: testSecretPassword,
              }),
            }),
            db,
            env,
          ),
        ),
      );
      const emailStatuses = emailBurst.map((r) => r.status);
      expect(emailStatuses.filter((s) => s === 401).length).toBe(5);
      expect(emailStatuses.filter((s) => s === 429).length).toBe(7);

      // 4. Missing IP must NOT trigger a shared global lockout across different emails
      const noIpBurst = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          handleApiRequest(
            req('/api/auth/tenant/login', {
              method: 'POST',
              body: JSON.stringify({
                email: `no-ip-${i}@crl.test`,
                password: testSecretPassword,
              }),
            }),
            db,
            env,
          ),
        ),
      );
      expect(noIpBurst.every((r) => r.status === 401)).toBe(true);

      const validNoIp = await handleApiRequest(
        req('/api/auth/tenant/login', {
          method: 'POST',
          body: JSON.stringify({ email: 'admin@crl.test', password: 'AdminPassword!2026' }),
        }),
        db,
        env,
      );
      expect(validNoIp.status).toBe(200);

      // 5. Verify spoofed X-Forwarded-For values and passwords are never persisted in auth_attempts
      const allAttempts = await db.all<{
        identifier_hash: string;
        ip_address: string | null;
      }>(`SELECT identifier_hash, ip_address FROM auth_attempts`);
      for (const row of allAttempts) {
        expect(row.identifier_hash).not.toContain(testSecretPassword);
        expect(row.identifier_hash).not.toContain('AdminPassword!2026');
        expect(row.ip_address ?? '').not.toMatch(/^10\.10\.0\./);
        expect(row.ip_address ?? '').not.toMatch(/^172\.16\.1\./);
      }
    } finally {
      db.close?.();
    }
  });

  it('uses a single atomic INSERT for email+IP reservation with zero partial rows when either limit is full (A.8)', async () => {
    const db = createSqliteAdapter(':memory:');
    try {
      applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
      const env = { SHIPVERSE_OWNER_PASSCODE: 'StrongPasscode#2026', SHIPVERSE_ENV: 'test' };
      const testIp = '203.0.113.88';
      const lockedEmail = 'locked@shipverse.test';
      const freshIp = '203.0.113.89';

      // Track every INSERT INTO auth_attempts statement issued during a single login attempt
      const authInserts: string[] = [];
      const originalRun = db.run.bind(db);
      const originalBatch = db.batch.bind(db);
      db.run = async (sql, params) => {
        if (/INSERT\s+INTO\s+auth_attempts/i.test(sql)) authInserts.push(sql);
        return originalRun(sql, params);
      };
      db.batch = async (stmts) => {
        for (const s of stmts) {
          if (/INSERT\s+INTO\s+auth_attempts/i.test(s.sql)) authInserts.push(s.sql);
        }
        return originalBatch(stmts);
      };

      // Single failed login with email+IP must issue EXACTLY ONE INSERT statement
      const oneFail = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          headers: { 'cf-connecting-ip': testIp },
          body: JSON.stringify({ email: lockedEmail, password: 'wrong-password-1' }),
        }),
        db,
        env,
      );
      expect(oneFail.status).toBe(401);
      expect(authInserts.length).toBe(1);

      // Exhaust email bucket (4 more failures -> total 5)
      for (let i = 0; i < 4; i++) {
        const res = await handleApiRequest(
          req('/api/auth/platform/login', {
            method: 'POST',
            headers: { 'cf-connecting-ip': testIp },
            body: JSON.stringify({ email: lockedEmail, password: 'wrong-password-1' }),
          }),
          db,
          env,
        );
        expect(res.status).toBe(401);
      }

      // Now lockedEmail is capped (5), freshIp has 0 failures.
      // Rejected attempt MUST NOT leave any partial/orphan row in freshIp bucket!
      const blockedByEmail = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          headers: { 'cf-connecting-ip': freshIp },
          body: JSON.stringify({ email: lockedEmail, password: 'wrong-password-1' }),
        }),
        db,
        env,
      );
      expect(blockedByEmail.status).toBe(429);
      const freshIpCount = await db.first<{ count: number }>(
        `SELECT COUNT(*) AS count FROM auth_attempts WHERE identifier_hash = ? AND attempt_type = 'platform_login'`,
        [hashToken(`platform_login:ip:${freshIp}`)],
      );
      expect(Number(freshIpCount?.count ?? 0)).toBe(0);

      // Exhaust testIp bucket with 5 more distinct emails (total 10 on testIp)
      for (let i = 0; i < 5; i++) {
        const res = await handleApiRequest(
          req('/api/auth/platform/login', {
            method: 'POST',
            headers: { 'cf-connecting-ip': testIp },
            body: JSON.stringify({ email: `fill-${i}@shipverse.test`, password: 'wrong-password' }),
          }),
          db,
          env,
        );
        expect(res.status).toBe(401);
      }

      // Now testIp is capped (10), brandNewEmail has 0 failures.
      // Rejected attempt MUST NOT leave any partial/orphan row in brandNewEmail bucket!
      const brandNewEmail = 'untouched@shipverse.test';
      const blockedByIp = await handleApiRequest(
        req('/api/auth/platform/login', {
          method: 'POST',
          headers: { 'cf-connecting-ip': testIp },
          body: JSON.stringify({ email: brandNewEmail, password: 'wrong-password' }),
        }),
        db,
        env,
      );
      expect(blockedByIp.status).toBe(429);
      const untouchedEmailCount = await db.first<{ count: number }>(
        `SELECT COUNT(*) AS count FROM auth_attempts WHERE identifier_hash = ? AND attempt_type = 'platform_login'`,
        [hashToken(`platform_login:${brandNewEmail}`)],
      );
      expect(Number(untouchedEmailCount?.count ?? 0)).toBe(0);
    } finally {
      db.close?.();
    }
  });

  it('ignores spoofed X-Forwarded-For and cf-connecting-ip headers on the real Express HTTP path (A.8 trust proxy)', async () => {
    expect(resolveTrustProxy(undefined)).toBe(false);
    expect(resolveTrustProxy('false')).toBe(false);
    expect(resolveTrustProxy('true')).toBe(false);
    expect(resolveTrustProxy('0')).toBe(false);
    expect(resolveTrustProxy('1')).toBe(1);
    expect(resolveTrustProxy('loopback')).toBe('loopback');
    expect(resolveTrustProxy('127.0.0.1, 10.0.0.0/8')).toEqual(['127.0.0.1', '10.0.0.0/8']);

    const db = createSqliteAdapter(':memory:');
    applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));
    const env = { SHIPVERSE_OWNER_PASSCODE: 'StrongPasscode#2026', SHIPVERSE_ENV: 'test' };
    const app = createApiExpressApp(db, { env }); // default trustProxy = undefined -> false
    const server = http.createServer(app);

    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP address');
      const baseUrl = `http://127.0.0.1:${address.port}`;

      // 15 real HTTP requests with spoofed X-Forwarded-For AND spoofed cf-connecting-ip
      const responses = await Promise.all(
        Array.from({ length: 15 }, (_, i) =>
          fetch(`${baseUrl}/api/auth/platform/login`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'shipverse',
              'X-Forwarded-For': `10.99.0.${i + 1}`,
              'CF-Connecting-IP': `198.51.100.${i + 1}`,
            },
            body: JSON.stringify({
              email: `express-spray-${i}@shipverse.test`,
              password: 'WrongPassword!2026',
            }),
          }),
        ),
      );
      const statuses = responses.map((r) => r.status);
      expect(statuses.filter((s) => s === 401).length).toBe(LOGIN_IP_RATE_LIMIT_MAX_FAILURES);
      expect(statuses.filter((s) => s === 429).length).toBe(15 - LOGIN_IP_RATE_LIMIT_MAX_FAILURES);

      // Verify recorded IPs are strictly the real socket IP, never spoofed headers
      const ipRows = await db.all<{ ip_address: string | null }>(
        `SELECT DISTINCT ip_address FROM auth_attempts WHERE attempt_type = 'platform_login'`,
      );
      expect(ipRows.length).toBe(1);
      expect(ipRows[0]?.ip_address).toMatch(/^(127\.0\.0\.1|::ffff:127\.0\.0\.1)$/);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      db.close?.();
    }
  });
});
