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
  assertPermission,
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
import { changeOwnPassword } from './services/auth.ts';
import {
  archiveCustomer,
  archiveMerchant,
  createCustomer,
  createMerchant,
  listCustomers,
  listMerchants,
  updateCustomer,
  updateMerchant,
} from './services/crm.ts';
import {
  archivePricingRule,
  calculateShipmentQuote,
  createPricingRule,
  listPricingRules,
  updatePricingRule,
} from './services/pricing.ts';
import {
  assignShipmentToCourier,
  bulkDistributeShipments,
  createShipment,
  getPublicTrackingByNumber,
  getShipmentDetail,
  listShipments,
  transitionShipmentStatus,
} from './services/shipments.ts';
import {
  createCourierSettlement,
  listCollections,
  listCourierBalances,
  listSettlements,
  recordCollection,
} from './services/finance.ts';
import {
  createComplaint,
  createReturnRequest,
  listComplaints,
  listReturns,
  updateComplaint,
  updateReturnStatus,
} from './services/returns-complaints.ts';
import { exportShipmentsCsv, getReportsSummary } from './services/reports.ts';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './services/notifications.ts';
import {
  assignShipmentSchema,
  bulkDistributeShipmentsSchema,
  changePasswordSchema,
  createComplaintSchema,
  createCustomerSchema,
  createMerchantSchema,
  createPricingRuleSchema,
  createReturnSchema,
  createSettlementSchema,
  createShipmentSchema,
  pricingQuoteSchema,
  recordCollectionSchema,
  transitionShipmentSchema,
  updateComplaintSchema,
  updateCustomerSchema,
  updateMerchantSchema,
  updatePricingRuleSchema,
  updateReturnStatusSchema,
} from './security/validation.ts';

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
  isHttps = false,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...extraHeaders,
  });
  if (isHttps) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

function getRequestMeta(
  request: Request,
  options?: { trustedClientIp?: string | null; trustCfConnectingIp?: boolean },
): RequestMeta {
  // Never trust client-spoofable leftmost X-Forwarded-For headers.
  // - When a runtime provides trustedClientIp (Express req.ip), use only that and never fall back to cf-connecting-ip.
  // - Read Cloudflare Edge cf-connecting-ip only when explicitly enabled (Workers) or when no Express trustedClientIp option is supplied.
  const hasTrustedOption = options !== undefined && 'trustedClientIp' in options;
  const allowCfIp =
    options?.trustCfConnectingIp === true ||
    (!hasTrustedOption && options?.trustCfConnectingIp !== false);
  const cfIp = allowCfIp ? request.headers.get('cf-connecting-ip')?.trim() || null : null;
  const candidate = (options?.trustedClientIp?.trim() || cfIp || null)?.slice(0, 64) || null;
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
  options?: { trustedClientIp?: string | null; trustCfConnectingIp?: boolean },
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();
  const meta = getRequestMeta(request, options);
  const isHttps = isRequestHttps(request);
  const respond = (payload: unknown, status = 200, extraHeaders?: Record<string, string>) =>
    jsonResponse(payload, status, extraHeaders, isHttps);

  try {
    // Minimal non-sensitive health check (no DB IDs, env vars, or stack traces)
    if (path === '/api/health' && method === 'GET') {
      return respond({ status: 'ok', service: 'shipverse' }, 200);
    }

    // Bootstrap & Public Auth Routes
    if (path === '/api/auth/bootstrap-status' && method === 'GET') {
      const status = await getOwnerBootstrapStatus(db, env);
      return respond(status, 200);
    }

    if (path === '/api/setup/owner' && method === 'POST') {
      const body = parseOrThrow(ownerSetupSchema, await readJsonBody(request));
      const result = await bootstrapPrimaryOwner(db, env, body, meta);
      return respond({ token: result.token, user: result.user }, 201, {
        'Set-Cookie': buildSessionCookie(result.token, SESSION_TTL_SECONDS, isHttps),
      });
    }

    if (path === '/api/auth/platform/login' && method === 'POST') {
      const body = parseOrThrow(loginSchema, await readJsonBody(request));
      const result = await loginPlatformUser(db, body, meta);
      return respond({ token: result.token, user: result.user }, 200, {
        'Set-Cookie': buildSessionCookie(result.token, SESSION_TTL_SECONDS, isHttps),
      });
    }

    if (path === '/api/auth/platform/reset-owner-password' && method === 'POST') {
      const body = parseOrThrow(resetOwnerPasswordSchema, await readJsonBody(request));
      await resetPrimaryOwnerPassword(db, env, body, meta);
      return respond({ ok: true }, 200);
    }

    if (path === '/api/auth/tenant/login' && method === 'POST') {
      const body = parseOrThrow(loginSchema, await readJsonBody(request));
      const result = await loginTenantUser(db, body, meta);
      return respond({ token: result.token, user: result.user }, 200, {
        'Set-Cookie': buildSessionCookie(result.token, SESSION_TTL_SECONDS, isHttps),
      });
    }

    if (path === '/api/auth/me' && method === 'GET') {
      const { token } = extractSessionToken(request);
      const auth = await resolveSession(db, token);
      if (!auth) {
        return respond({ authenticated: false, user: null }, 200);
      }
      return respond({ authenticated: true, user: toSessionUserInfo(auth) }, 200);
    }

    if (path === '/api/auth/change-password' && method === 'POST') {
      const { auth } = await requireAuth(db, request);
      const body = parseOrThrow(changePasswordSchema, await readJsonBody(request));
      await changeOwnPassword(db, auth, body, meta);
      return respond({ ok: true }, 200);
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      const { token, source } = extractSessionToken(request);
      if (source === 'cookie' && !verifyCsrfForCookieMutation(request)) {
        throw new AppError(403, 'CSRF_REJECTED', 'Cross-site request validation failed.');
      }
      const auth = await resolveSession(db, token);
      await revokeSession(db, token, auth, meta);
      return respond({ ok: true }, 200, { 'Set-Cookie': buildClearSessionCookie(isHttps) });
    }

    // Public self-service company registration (always created as pending_review)
    if (path === '/api/public/register-company' && method === 'POST') {
      const body = parseOrThrow(registerCompanySchema, await readJsonBody(request));
      const created = await createRegistrationRequest(db, body, meta);
      return respond(created, 201);
    }

    // Public shipment tracking (sanitized: zero PII, zero cross-tenant IDs)
    const publicTrackMatch = path.match(/^\/api\/public\/track\/([a-zA-Z0-9_-]+)$/);
    if (publicTrackMatch && method === 'GET') {
      const tracking = await getPublicTrackingByNumber(db, publicTrackMatch[1]);
      return respond({ tracking }, 200);
    }

    // -----------------------------------------------------------------------
    // Platform Owner Routes (/api/platform/*)
    // -----------------------------------------------------------------------
    if (path.startsWith('/api/platform/')) {
      const { auth } = await requireAuth(db, request);
      const platformAuth = assertPlatformAuth(auth);

      if (path === '/api/platform/overview' && method === 'GET') {
        const overview = await getPlatformOverview(db, platformAuth);
        return respond(overview, 200);
      }

      if (path === '/api/platform/tenants' && method === 'GET') {
        const { limit, offset } = parseLimitOffset(url);
        const statusFilter = url.searchParams.get('status');
        const tenants = await listTenants(db, platformAuth, limit, offset, statusFilter);
        return respond({ tenants }, 200);
      }

      if (path === '/api/platform/tenants' && method === 'POST') {
        const body = parseOrThrow(createCompanyDirectSchema, await readJsonBody(request));
        const created = await createTenantDirect(db, platformAuth, body, meta);
        return respond(created, 201);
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
        return respond({ ok: true }, 200);
      }

      if (path === '/api/platform/requests' && method === 'GET') {
        const statusFilter = url.searchParams.get('status');
        const requests = await listRegistrationRequests(db, platformAuth, statusFilter);
        return respond({ requests }, 200);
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
        return respond(result, 200);
      }

      if (path === '/api/platform/subscriptions' && method === 'GET') {
        const subscriptions = await listSubscriptions(db, platformAuth);
        return respond({ subscriptions }, 200);
      }

      const subMatch = path.match(/^\/api\/platform\/subscriptions\/([a-zA-Z0-9_-]+)$/);
      if (subMatch && method === 'PATCH') {
        const body = parseOrThrow(updateSubscriptionSchema, await readJsonBody(request));
        await updateSubscription(db, platformAuth, subMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }

      if (path === '/api/platform/audit-logs' && method === 'GET') {
        const { limit, offset } = parseLimitOffset(url, 80, 200);
        const logs = await listPlatformAuditLogs(db, platformAuth, limit, offset);
        return respond({ logs }, 200);
      }

      return respond({ error: 'NOT_FOUND', message: 'Endpoint not found.' }, 404);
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
        return respond(overview, 200);
      }

      if (path === '/api/tenant/profile' && method === 'PATCH') {
        const body = parseOrThrow(updateTenantProfileSchema, await readJsonBody(request));
        await updateTenantProfile(db, tenantAuth, body, meta);
        return respond({ ok: true }, 200);
      }

      if (path === '/api/tenant/roles' && method === 'GET') {
        const roles = await listTenantRoles(db, tenantAuth);
        return respond({ roles }, 200);
      }

      if (path === '/api/tenant/branches' && method === 'GET') {
        const branches = await listBranches(db, tenantAuth);
        return respond({ branches }, 200);
      }

      if (path === '/api/tenant/branches' && method === 'POST') {
        const body = parseOrThrow(createBranchSchema, await readJsonBody(request));
        const created = await createBranch(db, tenantAuth, body, meta);
        return respond(created, 201);
      }

      const branchMatch = path.match(/^\/api\/tenant\/branches\/([a-zA-Z0-9_-]+)$/);
      if (branchMatch && method === 'PATCH') {
        const body = parseOrThrow(updateBranchSchema, await readJsonBody(request));
        await updateBranch(db, tenantAuth, branchMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }
      if (branchMatch && method === 'DELETE') {
        await archiveBranch(db, tenantAuth, branchMatch[1], meta);
        return respond({ ok: true }, 200);
      }

      if (path === '/api/tenant/users' && method === 'GET') {
        const users = await listTenantUsers(db, tenantAuth);
        return respond({ users }, 200);
      }

      if (path === '/api/tenant/users' && method === 'POST') {
        const body = parseOrThrow(createTenantUserSchema, await readJsonBody(request));
        const created = await createTenantUser(db, tenantAuth, body, meta);
        return respond(created, 201);
      }

      const userMatch = path.match(/^\/api\/tenant\/users\/([a-zA-Z0-9_-]+)$/);
      if (userMatch && method === 'PATCH') {
        const body = parseOrThrow(updateTenantUserSchema, await readJsonBody(request));
        await updateTenantUser(db, tenantAuth, userMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }
      if (userMatch && method === 'DELETE') {
        await archiveTenantUser(db, tenantAuth, userMatch[1], meta);
        return respond({ ok: true }, 200);
      }

      if (path === '/api/tenant/couriers' && method === 'GET') {
        const couriers = await listCouriers(db, tenantAuth);
        return respond({ couriers }, 200);
      }

      if (path === '/api/tenant/couriers' && method === 'POST') {
        const body = parseOrThrow(createCourierSchema, await readJsonBody(request));
        const created = await createCourier(db, tenantAuth, body, meta);
        return respond(created, 201);
      }

      const courierMatch = path.match(/^\/api\/tenant\/couriers\/([a-zA-Z0-9_-]+)$/);
      if (courierMatch && method === 'PATCH') {
        const body = parseOrThrow(updateCourierSchema, await readJsonBody(request));
        await updateCourier(db, tenantAuth, courierMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }
      if (courierMatch && method === 'DELETE') {
        await archiveCourier(db, tenantAuth, courierMatch[1], meta);
        return respond({ ok: true }, 200);
      }

      // Merchants
      if (path === '/api/tenant/merchants' && method === 'GET') {
        const { limit, offset } = parseLimitOffset(url, 100, 200);
        const merchants = await listMerchants(db, tenantAuth, {
          search: url.searchParams.get('search'),
          status: url.searchParams.get('status'),
          limit,
          offset,
        });
        return respond({ merchants }, 200);
      }
      if (path === '/api/tenant/merchants' && method === 'POST') {
        const body = parseOrThrow(createMerchantSchema, await readJsonBody(request));
        const created = await createMerchant(db, tenantAuth, body, meta);
        return respond(created, 201);
      }
      const merchantMatch = path.match(/^\/api\/tenant\/merchants\/([a-zA-Z0-9_-]+)$/);
      if (merchantMatch && method === 'PATCH') {
        const body = parseOrThrow(updateMerchantSchema, await readJsonBody(request));
        await updateMerchant(db, tenantAuth, merchantMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }
      if (merchantMatch && method === 'DELETE') {
        await archiveMerchant(db, tenantAuth, merchantMatch[1], meta);
        return respond({ ok: true }, 200);
      }

      // Customers
      if (path === '/api/tenant/customers' && method === 'GET') {
        const { limit, offset } = parseLimitOffset(url, 100, 200);
        const customers = await listCustomers(db, tenantAuth, {
          search: url.searchParams.get('search'),
          limit,
          offset,
        });
        return respond({ customers }, 200);
      }
      if (path === '/api/tenant/customers' && method === 'POST') {
        const body = parseOrThrow(createCustomerSchema, await readJsonBody(request));
        const created = await createCustomer(db, tenantAuth, body, meta);
        return respond(created, 201);
      }
      const customerMatch = path.match(/^\/api\/tenant\/customers\/([a-zA-Z0-9_-]+)$/);
      if (customerMatch && method === 'PATCH') {
        const body = parseOrThrow(updateCustomerSchema, await readJsonBody(request));
        await updateCustomer(db, tenantAuth, customerMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }
      if (customerMatch && method === 'DELETE') {
        await archiveCustomer(db, tenantAuth, customerMatch[1], meta);
        return respond({ ok: true }, 200);
      }

      // Pricing Rules & Quotes
      if (path === '/api/tenant/pricing-rules' && method === 'GET') {
        const rules = await listPricingRules(db, tenantAuth);
        return respond({ rules }, 200);
      }
      if (path === '/api/tenant/pricing-rules' && method === 'POST') {
        const body = parseOrThrow(createPricingRuleSchema, await readJsonBody(request));
        const created = await createPricingRule(db, tenantAuth, body, meta);
        return respond(created, 201);
      }
      if (path === '/api/tenant/pricing-rules/quote' && method === 'POST') {
        assertPermission(tenantAuth, 'pricing.read');
        const body = parseOrThrow(pricingQuoteSchema, await readJsonBody(request));
        const quote = await calculateShipmentQuote(
          db,
          tenantAuth.tenantId,
          tenantAuth.currencyCode,
          body,
        );
        return respond({ quote }, 200);
      }
      const pricingMatch = path.match(/^\/api\/tenant\/pricing-rules\/([a-zA-Z0-9_-]+)$/);
      if (pricingMatch && method === 'PATCH') {
        const body = parseOrThrow(updatePricingRuleSchema, await readJsonBody(request));
        await updatePricingRule(db, tenantAuth, pricingMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }
      if (pricingMatch && method === 'DELETE') {
        await archivePricingRule(db, tenantAuth, pricingMatch[1], meta);
        return respond({ ok: true }, 200);
      }

      // Shipments & Distribution & Lifecycle
      if (path === '/api/tenant/shipments' && method === 'GET') {
        const { limit, offset } = parseLimitOffset(url, 80, 200);
        const shipments = await listShipments(db, tenantAuth, {
          status: url.searchParams.get('status'),
          branchId: url.searchParams.get('branchId'),
          courierId: url.searchParams.get('courierId'),
          merchantId: url.searchParams.get('merchantId'),
          search: url.searchParams.get('search'),
          limit,
          offset,
        });
        return respond({ shipments }, 200);
      }
      if (path === '/api/tenant/shipments' && method === 'POST') {
        const body = parseOrThrow(createShipmentSchema, await readJsonBody(request));
        const created = await createShipment(db, tenantAuth, body, meta);
        return respond(created, 201);
      }
      if (path === '/api/tenant/shipments/distribute' && method === 'POST') {
        const body = parseOrThrow(bulkDistributeShipmentsSchema, await readJsonBody(request));
        const result = await bulkDistributeShipments(db, tenantAuth, body, meta);
        return respond(result, 200);
      }
      const shipmentAssignMatch = path.match(
        /^\/api\/tenant\/shipments\/([a-zA-Z0-9_-]+)\/assign$/,
      );
      if (shipmentAssignMatch && method === 'POST') {
        const body = parseOrThrow(assignShipmentSchema, await readJsonBody(request));
        await assignShipmentToCourier(
          db,
          tenantAuth,
          shipmentAssignMatch[1],
          body.courierId,
          body.note,
          meta,
        );
        return respond({ ok: true }, 200);
      }
      const shipmentTransMatch = path.match(
        /^\/api\/tenant\/shipments\/([a-zA-Z0-9_-]+)\/transition$/,
      );
      if (shipmentTransMatch && method === 'POST') {
        const body = parseOrThrow(transitionShipmentSchema, await readJsonBody(request));
        await transitionShipmentStatus(db, tenantAuth, shipmentTransMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }
      const shipmentDetailMatch = path.match(/^\/api\/tenant\/shipments\/([a-zA-Z0-9_-]+)$/);
      if (shipmentDetailMatch && method === 'GET') {
        const detail = await getShipmentDetail(db, tenantAuth, shipmentDetailMatch[1]);
        return respond(detail, 200);
      }

      // Finance: Collections, Courier Balances & Settlements
      if (path === '/api/tenant/collections' && method === 'GET') {
        const { limit } = parseLimitOffset(url, 100, 300);
        const collections = await listCollections(db, tenantAuth, {
          courierId: url.searchParams.get('courierId'),
          status: url.searchParams.get('status'),
          limit,
        });
        return respond({ collections }, 200);
      }
      if (path === '/api/tenant/collections' && method === 'POST') {
        const body = parseOrThrow(recordCollectionSchema, await readJsonBody(request));
        const created = await recordCollection(db, tenantAuth, body, meta);
        return respond(created, 201);
      }
      if (path === '/api/tenant/finance/balances' && method === 'GET') {
        const balances = await listCourierBalances(db, tenantAuth);
        return respond({ balances }, 200);
      }
      if (path === '/api/tenant/settlements' && method === 'GET') {
        const settlements = await listSettlements(db, tenantAuth);
        return respond({ settlements }, 200);
      }
      if (path === '/api/tenant/settlements' && method === 'POST') {
        const body = parseOrThrow(createSettlementSchema, await readJsonBody(request));
        const created = await createCourierSettlement(db, tenantAuth, body, meta);
        return respond(created, 201);
      }

      // Returns
      if (path === '/api/tenant/returns' && method === 'GET') {
        const returns = await listReturns(db, tenantAuth, url.searchParams.get('status'));
        return respond({ returns }, 200);
      }
      if (path === '/api/tenant/returns' && method === 'POST') {
        const body = parseOrThrow(createReturnSchema, await readJsonBody(request));
        const created = await createReturnRequest(db, tenantAuth, body, meta);
        return respond(created, 201);
      }
      const returnMatch = path.match(/^\/api\/tenant\/returns\/([a-zA-Z0-9_-]+)$/);
      if (returnMatch && method === 'PATCH') {
        const body = parseOrThrow(updateReturnStatusSchema, await readJsonBody(request));
        await updateReturnStatus(db, tenantAuth, returnMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }

      // Post-delivery Complaints
      if (path === '/api/tenant/complaints' && method === 'GET') {
        const complaints = await listComplaints(db, tenantAuth, url.searchParams.get('status'));
        return respond({ complaints }, 200);
      }
      if (path === '/api/tenant/complaints' && method === 'POST') {
        const body = parseOrThrow(createComplaintSchema, await readJsonBody(request));
        const created = await createComplaint(db, tenantAuth, body, meta);
        return respond(created, 201);
      }
      const complaintMatch = path.match(/^\/api\/tenant\/complaints\/([a-zA-Z0-9_-]+)$/);
      if (complaintMatch && method === 'PATCH') {
        const body = parseOrThrow(updateComplaintSchema, await readJsonBody(request));
        await updateComplaint(db, tenantAuth, complaintMatch[1], body, meta);
        return respond({ ok: true }, 200);
      }

      // Reports & CSV Export
      if (path === '/api/tenant/reports/summary' && method === 'GET') {
        const summary = await getReportsSummary(db, tenantAuth, {
          fromDate: url.searchParams.get('fromDate'),
          toDate: url.searchParams.get('toDate'),
        });
        return respond({ summary }, 200);
      }
      if (path === '/api/tenant/reports/export/shipments.csv' && method === 'GET') {
        const csv = await exportShipmentsCsv(db, tenantAuth);
        const csvHeaders = new Headers({
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="shipverse-shipments.csv"',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
        });
        if (isHttps) {
          csvHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }
        return new Response(csv, { status: 200, headers: csvHeaders });
      }

      // Notifications
      if (path === '/api/tenant/notifications' && method === 'GET') {
        const { limit } = parseLimitOffset(url, 60, 150);
        const result = await listNotifications(db, tenantAuth, limit);
        return respond(result, 200);
      }
      if (path === '/api/tenant/notifications/read-all' && method === 'POST') {
        await markAllNotificationsRead(db, tenantAuth);
        return respond({ ok: true }, 200);
      }
      const notifReadMatch = path.match(/^\/api\/tenant\/notifications\/([a-zA-Z0-9_-]+)\/read$/);
      if (notifReadMatch && method === 'POST') {
        await markNotificationRead(db, tenantAuth, notifReadMatch[1]);
        return respond({ ok: true }, 200);
      }

      if (path === '/api/tenant/audit-logs' && method === 'GET') {
        const { limit, offset } = parseLimitOffset(url, 60, 200);
        const logs = await listTenantAuditLogs(db, tenantAuth, limit, offset);
        return respond({ logs }, 200);
      }

      return respond({ error: 'NOT_FOUND', message: 'Endpoint not found.' }, 404);
    }

    return respond({ error: 'NOT_FOUND', message: 'API route not found.' }, 404);
  } catch (error) {
    if (error instanceof AppError) {
      return respond({ error: error.code, message: error.message }, error.status);
    }
    return respond(
      { error: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
      500,
    );
  }
}
