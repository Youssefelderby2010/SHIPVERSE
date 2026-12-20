import type { DatabaseAdapter } from '../db/types.ts';
import { AppError } from '../errors.ts';
import type { SubscriptionStatus } from '../../shared/types.ts';

export interface SubscriptionState {
  status: SubscriptionStatus;
  startsAt?: string | null;
  endsAt: string | null;
}

export interface SubscriptionEvaluation {
  allowed: boolean;
  isExpired: boolean;
  code:
    | 'OK'
    | 'SUBSCRIPTION_MISSING'
    | 'SUBSCRIPTION_NOT_STARTED'
    | 'SUBSCRIPTION_EXPIRED'
    | 'SUBSCRIPTION_SUSPENDED'
    | 'SUBSCRIPTION_INVALID_DATES';
  message: string;
}

/**
 * Evaluates subscription validity independently of tenant status (A.12):
 * - Tenants remain `active` even if a subscription lapses or is suspended;
 *   we never auto-suspend the tenant record or delete any data.
 * - `trial` and `active` allow access only while within `[starts_at, ends_at]`.
 * - Any present but unparseable `starts_at` or `ends_at` fails closed with `SUBSCRIPTION_INVALID_DATES`.
 * - `past_due`, `suspended`, `cancelled`, not-yet-started, or expired `ends_at` block access cleanly.
 */
export function evaluateSubscriptionAccess(
  sub: SubscriptionState | null,
  nowIso = new Date().toISOString(),
): SubscriptionEvaluation {
  if (!sub) {
    return {
      allowed: false,
      isExpired: false,
      code: 'SUBSCRIPTION_MISSING',
      message:
        'No subscription is active for this company. Please contact the platform administrator.',
    };
  }

  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(nowMs)) {
    return {
      allowed: false,
      isExpired: false,
      code: 'SUBSCRIPTION_INVALID_DATES',
      message: 'Subscription evaluation timestamp is invalid.',
    };
  }

  let startsAtMs: number | null = null;
  if (sub.startsAt !== undefined && sub.startsAt !== null) {
    startsAtMs = Date.parse(sub.startsAt);
    if (!Number.isFinite(startsAtMs)) {
      return {
        allowed: false,
        isExpired: false,
        code: 'SUBSCRIPTION_INVALID_DATES',
        message:
          'Company subscription has an invalid start date. Please contact the platform administrator.',
      };
    }
  }

  let endsAtMs: number | null = null;
  if (sub.endsAt !== undefined && sub.endsAt !== null) {
    endsAtMs = Date.parse(sub.endsAt);
    if (!Number.isFinite(endsAtMs)) {
      return {
        allowed: false,
        isExpired: false,
        code: 'SUBSCRIPTION_INVALID_DATES',
        message:
          'Company subscription has an invalid end date. Please contact the platform administrator.',
      };
    }
  }

  const notStarted = startsAtMs !== null && startsAtMs > nowMs;
  const isExpired = endsAtMs !== null && endsAtMs <= nowMs;

  if (sub.status === 'suspended' || sub.status === 'cancelled') {
    return {
      allowed: false,
      isExpired,
      code: 'SUBSCRIPTION_SUSPENDED',
      message: `Company subscription is ${sub.status}. All company data is preserved until renewed.`,
    };
  }

  if (sub.status === 'past_due') {
    return {
      allowed: false,
      isExpired: true,
      code: 'SUBSCRIPTION_EXPIRED',
      message: 'Company subscription is past due. Please renew to restore access.',
    };
  }

  if (notStarted) {
    return {
      allowed: false,
      isExpired: false,
      code: 'SUBSCRIPTION_NOT_STARTED',
      message: 'Company subscription period has not started yet.',
    };
  }

  if (isExpired) {
    return {
      allowed: false,
      isExpired: true,
      code: 'SUBSCRIPTION_EXPIRED',
      message: 'Company subscription period has expired. Please renew to restore access.',
    };
  }

  return {
    allowed: true,
    isExpired: false,
    code: 'OK',
    message: 'OK',
  };
}

export async function getTenantSubscriptionState(
  db: DatabaseAdapter,
  tenantId: string,
): Promise<SubscriptionState | null> {
  const row = await db.first<{
    status: SubscriptionStatus;
    starts_at: string | null;
    ends_at: string | null;
  }>(`SELECT status, starts_at, ends_at FROM tenant_subscriptions WHERE tenant_id = ?`, [tenantId]);
  if (!row) return null;
  return { status: row.status, startsAt: row.starts_at, endsAt: row.ends_at };
}

export async function assertTenantSubscriptionActive(
  db: DatabaseAdapter,
  tenantId: string,
  nowIso = new Date().toISOString(),
): Promise<void> {
  const state = await getTenantSubscriptionState(db, tenantId);
  const evaluation = evaluateSubscriptionAccess(state, nowIso);
  if (!evaluation.allowed) {
    throw new AppError(403, evaluation.code, evaluation.message);
  }
}
