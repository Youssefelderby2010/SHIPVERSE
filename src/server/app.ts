import type { DatabaseAdapter } from './db/types.ts';
import { AppError } from './errors.ts';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  extractSessionToken,
  isRequestHttps,
  verifyCsrfForCookieMutation,
} from './security/cookies.ts';
import {
  createBranchSchema,
  createCompanyDirectSchema,
  createCourierSchema,
  createTenantUserSchema,
  loginSchema,
  ownerSetupSchema,
  parseLimitOffset,
  registerCompanySchema,
  resetOwnerPasswordSchema,
  reviewRequestSchema,
  updateBranchSchema,
  updateCourierSchema,
  updateSubscriptionSchema,
  updateTenantProfileSchema,
  updateTenantStatusSchema,
  updateTenantUserSchema,
} from './security/validation.ts';
import {
  assertPlatformAuth,
  assertTenantAuth,
  bootstrapPrimaryOwner,
  getOwnerBootstrapStatus,
  loginPlatformUser,
  loginTenantUser,
  resetPrimaryOwnerPassword,
  resolveSession,
  revokeSession,
  SESSION_TTL_SECONDS,
  toSessionUserInfo,
  type AuthContext,
  type RequestMeta,
  type ServerEnv,
} from './services/auth.ts';
import {
  createRegistrationRequest,
  createTenantDirect,
  getPlatformOverview,
  listPlatformAuditLogs,
  listRegistrationRequests,
  listSubscriptions,
  listTenants,
  reviewRegistrationRequest,
  updateSubscription,
  updateTenantStatus,
} from './services/platform.ts';
import {
  archiveBranch,
  archiveCourier,
  archiveTenantUser,
  createBranch,
  createCourier,
  createTenantUser,
  getTenantOverview,
  listBranches,
  listCouriers,
  listTenantAuditLogs,
  listTenantRoles,
  listTenantUsers,
  updateBranch,
  updateCourier,
  updateTenantProfile,
  updateTenantUser,
} from './services/tenant.ts';

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders,
  });
  return new Response(JSON.stringify(payload), { status, headers });
}

function getRequestMeta(request: Request, trustedClientIp?: string | null): RequestMeta {
  // Never trust client-spoofable leftmost X-Forwarded-For headers.
  // Use runtime-provided trustedClientIp (Express req.ip) or Cloudflare Edge cf-connecting-ip only.
  const cfIp = request.headers.get('cf-connecting-ip')?.trim() || null;
  const candidate = (trustedClientIp?.trim() || cfIp || null)?.slice(0, 64) || null;
  const userAgent = request.headers.get('user-agent')?.slice(0, 240) ?? null;
  return { ipAddress: candidate, userAgent };
}

async function readJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected application/json request body.');
  }
  const text = await request.text();
  if (text.length > 64 * 1024) {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request payload is too large.');
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new AppError(400, 'INVALID_JSON', 'Invalid JSON body.');
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (data: unknown) => {
      success: boolean;
      data?: T;
      error?: { issues: Array<{ message: string; path: PropertyKey[] }> };
    };
  },
  data: unknown,
): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const first = parsed.error?.issues[0];
    const path = first?.path?.length ? `${first.path.join('.')}: ` : '';
    throw new AppError(400, 'VALIDATION_ERROR', `${path}${first?.message ?? 'Invalid input.'}`);
  }
  return parsed.data as T;
}

async function requireAuth(
  db: DatabaseAdapter,
  request: Request,
): Promise<{ auth: AuthContext; token: string; source: 'bearer' | 'cookie' }> {
  const { token, source } = extractSessionToken(request);
  if (!token || !source) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  if (source === 'cookie' && !verifyCsrfForCookieMutation(request)) {
    throw new AppError(403, 'CSRF_REJECTED', 'Cross-site request validation failed.');
  }
  const auth = await resolveSession(db, token);
  if (!auth) {
    throw new AppError(401, 'SESSION_EXPIRED', 'Session is invalid or has expired.');
  }
  return { auth, token, source };
}

/**
 * Shared framework-agnostic HTTP router for SHIPVERSE API routes.
 * Runs identically inside Node/Express (dev/preview) and Cloudflare Workers (production).
 */
export async function handleApiRequest(
  request: Request,
  db: DatabaseAdapter,
  env: ServerEnv,
  options?: { trustedClientIp?: string | null },
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();
  const meta = getRequestMeta(request, options?.trustedClientIp);
  const isHttps = isRequestHttps(request);

  try {
    // Minimal non-sensitive health check (no DB IDs, env vars, or stack traces)
    if (path === '/api/health' && method === 'GET') {
      return jsonResponse({ status: 'ok', service: 'shipverse' }, 200);
    }

    // Bootstrap & Public Auth Routes
    if (path === '/api/auth/bootstrap-status' && method === 'GET') {
      const status = await getOwnerBootstrapStatus(db, env);
      return jsonResponse(status, 200);
    }

    if (path === '/api/setup/owner' && method === 'POST') {
      const body = parseOrThrow(ownerSetupSchema, await readJsonBody(request));
      const result = await bootstrapPrimaryOwner(db, env, body, meta);
      return jsonResponse({ token: result.token, user: result.user }, 201, {
        'Set-Cookie': buildSessionCookie(result.token, SESSION_TTL_SECONDS, isHttps),
      });
    }

    if (path === '/api/auth/platform/login' && method === 'POST') {
      const body = parseOrThrow(loginSchema, await readJsonBody(request));
      const result = await loginPlatformUser(db, body, meta);
      return jsonResponse({ token: result.token, user: result.user }, 200, {
        'Set-Cookie': buildSessionCookie(result.token, SESSION_TTL_SECONDS, isHttps),
      });
    }

    if (path === '/api/auth/platform/reset-owner-password' && method === 'POST') {
      const body = parseOrThrow(resetOwnerPasswordSchema, await readJsonBody(request));
      await resetPrimaryOwnerPassword(db, env, body, meta);
      return jsonResponse({ ok: true }, 200);
    }

    if (path === '/api/auth/tenant/login' && method === 'POST') {
      const body = parseOrThrow(loginSchema, await readJsonBody(request));
      const result = await loginTenantUser(db, body, meta);
      return jsonResponse({ token: result.token, user: result.user }, 200, {
        'Set-Cookie': buildSessionCookie(result.token, SESSION_TTL_SECONDS, isHttps),
      });
    }

    if (path === '/api/auth/me' && method === 'GET') {
      const { token } = extractSessionToken(request);
      const auth = await resolveSession(db, token);
      if (!auth) {
        return jsonResponse({ authenticated: false, user: null }, 200);
      }
      return jsonResponse({ authenticated: true, user: toSessionUserInfo(auth) }, 200);
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      const { token, source } = extractSessionToken(request);
      if (source === 'cookie' && !verifyCsrfForCookieMutation(request)) {
        throw new AppError(403, 'CSRF_REJECTED', 'Cross-site request validation failed.');
      }
      const auth = await resolveSession(db, token);
      await revokeSession(db, token, auth, meta);
      return jsonResponse({ ok: true }, 200, { 'Set-Cookie': buildClearSessionCookie(isHttps) });
    }

    // Public self-service company registration (always created as pending_review)
    if (path === '/api/public/register-company' && method === 'POST') {
      const body = parseOrThrow(registerCompanySchema, await readJsonBody(request));
      const created = await createRegistrationRequest(db, body, meta);
      return jsonResponse(created, 201);
    }

    // -----------------------------------------------------------------------
    // Platform Owner Routes (/api/platform/*)
    // -----------------------------------------------------------------------
    if (path.startsWith('/api/platform/')) {
      const { auth } = await requireAuth(db, request);
      const platformAuth = assertPlatformAuth(auth);

      if (path === '/api/platform/overview' && method === 'GET') {
        const overview = await getPlatformOverview(db, platformAuth);
        return jsonResponse(overview, 200);
      }

      if (path === '/api/platform/tenants' && method === 'GET') {
        const { limit, offset } = parseLimitOffset(url);
        const statusFilter = url.searchParams.get('status');
        const tenants = await listTenants(db, platformAuth, limit, offset, statusFilter);
        return jsonResponse({ tenants }, 200);
      }

      if (path === '/api/platform/tenants' && method === 'POST') {
        const body = parseOrThrow(createCompanyDirectSchema, await readJsonBody(request));
        const created = await createTenantDirect(db, platformAuth, body, meta);
        return jsonResponse(created, 201);
      }

      const tenantStatusMatch = path.match(/^\/api\/platform\/tenants\/([a-zA-Z0-9_-]+)\/status$/);
      if (tenantStatusMatch && method === 'PATCH') {
        const body = parseOrThrow(updateTenantStatusSchema, await readJsonBody(request));
        await updateTenantStatus(
          db,
          platformAuth,
          tenantStatusMatch[1],
          body.status,
          body.reason,
          meta,
        );
        return jsonResponse({ ok: true }, 200);
      }

      if (path === '/api/platform/requests' && method === 'GET') {
        const statusFilter = url.searchParams.get('status');
        const requests = await listRegistrationRequests(db, platformAuth, statusFilter);
        return jsonResponse({ requests }, 200);
      }

      const reviewReqMatch = path.match(/^\/api\/platform\/requests\/([a-zA-Z0-9_-]+)\/review$/);
      if (reviewReqMatch && method === 'POST') {
        const body = parseOrThrow(reviewRequestSchema, await readJsonBody(request));
        const result = await reviewRegistrationRequest(
          db,
          platformAuth,
          reviewReqMatch[1],
          body,
          meta,
        );
        return jsonResponse(result, 200);
      }

      if (path === '/api/platform/subscriptions' && method === 'GET') {
        const subscriptions = await listSubscriptions(db, platformAuth);
        return jsonResponse({ subscriptions }, 200);
      }

      const subMatch = path.match(/^\/api\/platform\/subscriptions\/([a-zA-Z0-9_-]+)$/);
      if (subMatch && method === 'PATCH') {
        const body = parseOrThrow(updateSubscriptionSchema, await readJsonBody(request));
        await updateSubscription(db, platformAuth, subMatch[1], body, meta);
        return jsonResponse({ ok: true }, 200);
      }

      if (path === '/api/platform/audit-logs' && method === 'GET') {
        const { limit, offset } = parseLimitOffset(url, 80, 200);
        const logs = await listPlatformAuditLogs(db, platformAuth, limit, offset);
        return jsonResponse({ logs }, 200);
      }

      return jsonResponse({ error: 'NOT_FOUND', message: 'Endpoint not found.' }, 404);
    }

    // -----------------------------------------------------------------------
    // Tenant Company Routes (/api/tenant/*)
    // tenantId is ALWAYS sourced from verified server session, NEVER from client.
    // -----------------------------------------------------------------------
    if (path.startsWith('/api/tenant/')) {
      const { auth } = await requireAuth(db, request);
      const tenantAuth = assertTenantAuth(auth);

      if (path === '/api/tenant/overview' && method === 'GET') {
        const overview = await getTenantOverview(db, tenantAuth);
        return jsonResponse(overview, 200);
      }

      if (path === '/api/tenant/profile' && method === 'PATCH') {
        const body = parseOrThrow(updateTenantProfileSchema, await readJsonBody(request));
        await updateTenantProfile(db, tenantAuth, body, meta);
        return jsonResponse({ ok: true }, 200);
      }

      if (path === '/api/tenant/roles' && method === 'GET') {
        const roles = await listTenantRoles(db, tenantAuth);
        return jsonResponse({ roles }, 200);
      }

      if (path === '/api/tenant/branches' && method === 'GET') {
        const branches = await listBranches(db, tenantAuth);
        return jsonResponse({ branches }, 200);
      }

      if (path === '/api/tenant/branches' && method === 'POST') {
        const body = parseOrThrow(createBranchSchema, await readJsonBody(request));
        const created = await createBranch(db, tenantAuth, body, meta);
        return jsonResponse(created, 201);
      }

      const branchMatch = path.match(/^\/api\/tenant\/branches\/([a-zA-Z0-9_-]+)$/);
      if (branchMatch && method === 'PATCH') {
        const body = parseOrThrow(updateBranchSchema, await readJsonBody(request));
        await updateBranch(db, tenantAuth, branchMatch[1], body, meta);
        return jsonResponse({ ok: true }, 200);
      }
      if (branchMatch && method === 'DELETE') {
        await archiveBranch(db, tenantAuth, branchMatch[1], meta);
        return jsonResponse({ ok: true }, 200);
      }

      if (path === '/api/tenant/users' && method === 'GET') {
        const users = await listTenantUsers(db, tenantAuth);
        return jsonResponse({ users }, 200);
      }

      if (path === '/api/tenant/users' && method === 'POST') {
        const body = parseOrThrow(createTenantUserSchema, await readJsonBody(request));
        const created = await createTenantUser(db, tenantAuth, body, meta);
        return jsonResponse(created, 201);
      }

      const userMatch = path.match(/^\/api\/tenant\/users\/([a-zA-Z0-9_-]+)$/);
      if (userMatch && method === 'PATCH') {
        const body = parseOrThrow(updateTenantUserSchema, await readJsonBody(request));
        await updateTenantUser(db, tenantAuth, userMatch[1], body, meta);
        return jsonResponse({ ok: true }, 200);
      }
      if (userMatch && method === 'DELETE') {
        await archiveTenantUser(db, tenantAuth, userMatch[1], meta);
        return jsonResponse({ ok: true }, 200);
      }

      if (path === '/api/tenant/couriers' && method === 'GET') {
        const couriers = await listCouriers(db, tenantAuth);
        return jsonResponse({ couriers }, 200);
      }

      if (path === '/api/tenant/couriers' && method === 'POST') {
        const body = parseOrThrow(createCourierSchema, await readJsonBody(request));
        const created = await createCourier(db, tenantAuth, body, meta);
        return jsonResponse(created, 201);
      }

      const courierMatch = path.match(/^\/api\/tenant\/couriers\/([a-zA-Z0-9_-]+)$/);
      if (courierMatch && method === 'PATCH') {
        const body = parseOrThrow(updateCourierSchema, await readJsonBody(request));
        await updateCourier(db, tenantAuth, courierMatch[1], body, meta);
        return jsonResponse({ ok: true }, 200);
      }
      if (courierMatch && method === 'DELETE') {
        await archiveCourier(db, tenantAuth, courierMatch[1], meta);
        return jsonResponse({ ok: true }, 200);
      }

      if (path === '/api/tenant/audit-logs' && method === 'GET') {
        const { limit, offset } = parseLimitOffset(url, 60, 200);
        const logs = await listTenantAuditLogs(db, tenantAuth, limit, offset);
        return jsonResponse({ logs }, 200);
      }

      return jsonResponse({ error: 'NOT_FOUND', message: 'Endpoint not found.' }, 404);
    }

    return jsonResponse({ error: 'NOT_FOUND', message: 'API route not found.' }, 404);
  } catch (error) {
    if (error instanceof AppError) {
      return jsonResponse({ error: error.code, message: error.message }, error.status);
    }
    return jsonResponse(
      { error: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
      500,
    );
  }
}
