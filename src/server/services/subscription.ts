import type { DatabaseAdapter } from '../db/types.ts';
import { AppError } from '../errors.ts';
import type { SubscriptionStatus } from '../../shared/types.ts';

export interface SubscriptionState {
  status: SubscriptionStatus;
  endsAt: string | null;
}

export interface SubscriptionEvaluation {
  allowed: boolean;
  isExpired: boolean;
  code: 'OK' | 'SUBSCRIPTION_MISSING' | 'SUBSCRIPTION_EXPIRED' | 'SUBSCRIPTION_SUSPENDED';
  message: string;
}

/**
 * Evaluates subscription validity independently of tenant status (A.12):
 * - Tenants remain `active` even if a subscription lapses or is suspended;
 *   we never auto-suspend the tenant record or delete any data.
 * - `trial` and `active` allow access while `ends_at` is null or in the future.
 * - `past_due`, `suspended`, `cancelled`, or expired `ends_at` block access cleanly.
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

  const isExpired = Boolean(sub.endsAt && Date.parse(sub.endsAt) <= Date.parse(nowIso));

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
  const row = await db.first<{ status: SubscriptionStatus; ends_at: string | null }>(
    `SELECT status, ends_at FROM tenant_subscriptions WHERE tenant_id = ?`,
    [tenantId],
  );
  if (!row) return null;
  return { status: row.status, endsAt: row.ends_at };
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
