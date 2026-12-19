import type { DatabaseAdapter } from '../db/types.ts';
import { AppError } from '../errors.ts';
import { generateId } from '../security/crypto.ts';
import { buildAuditStatement } from './audit.ts';
import { assertPermission, type RequestMeta, type TenantAuthContext } from './auth.ts';
import type { PricingQuoteDTO, PricingRuleDTO, ShipmentPaymentType } from '../../shared/types.ts';

function normalizeCity(city?: string | null): string | null {
  const trimmed = city?.trim();
  return trimmed ? trimmed : null;
}

export async function listPricingRules(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<PricingRuleDTO[]> {
  assertPermission(auth, 'pricing.read');

  const rows = await db.all<{
    id: string;
    name: string;
    origin_city: string | null;
    destination_city: string | null;
    is_default: number;
    base_fee_cents: number;
    weight_included_grams: number;
    extra_kg_fee_cents: number;
    cod_fee_cents: number;
    return_fee_cents: number;
    currency_code: string;
    status: PricingRuleDTO['status'];
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, name, origin_city, destination_city, is_default,
            base_fee_cents, weight_included_grams, extra_kg_fee_cents,
            cod_fee_cents, return_fee_cents, currency_code, status,
            created_at, updated_at
     FROM pricing_rules
     WHERE tenant_id = ? AND deleted_at IS NULL
     ORDER BY is_default DESC, created_at DESC`,
    [auth.tenantId],
  );

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    originCity: r.origin_city,
    destinationCity: r.destination_city,
    isDefault: r.is_default === 1,
    baseFeeCents: Number(r.base_fee_cents),
    weightIncludedGrams: Number(r.weight_included_grams),
    extraKgFeeCents: Number(r.extra_kg_fee_cents),
    codFeeCents: Number(r.cod_fee_cents),
    returnFeeCents: Number(r.return_fee_cents),
    currencyCode: r.currency_code,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createPricingRule(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  input: {
    name: string;
    originCity?: string | null;
    destinationCity?: string | null;
    isDefault?: boolean;
    baseFeeCents: number;
    weightIncludedGrams: number;
    extraKgFeeCents: number;
    codFeeCents: number;
    returnFeeCents: number;
  },
  meta: RequestMeta,
): Promise<{ id: string }> {
  assertPermission(auth, 'pricing.write');
  const id = generateId('prc');
  const now = new Date().toISOString();
  const isDefault = Boolean(input.isDefault);

  const stmts: Array<{ sql: string; params: ReadonlyArray<string | number | null> }> = [];
  if (isDefault) {
    stmts.push({
      sql: `UPDATE pricing_rules SET is_default = 0, updated_at = ?
            WHERE tenant_id = ? AND is_default = 1 AND deleted_at IS NULL`,
      params: [now, auth.tenantId],
    });
  }
  stmts.push({
    sql: `INSERT INTO pricing_rules (
      id, tenant_id, name, origin_city, destination_city, is_default,
      base_fee_cents, weight_included_grams, extra_kg_fee_cents,
      cod_fee_cents, return_fee_cents, currency_code, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    params: [
      id,
      auth.tenantId,
      input.name,
      normalizeCity(input.originCity),
      normalizeCity(input.destinationCity),
      isDefault ? 1 : 0,
      input.baseFeeCents,
      input.weightIncludedGrams,
      input.extraKgFeeCents,
      input.codFeeCents,
      input.returnFeeCents,
      auth.currencyCode,
      now,
      now,
    ],
  });
  stmts.push(
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'pricing_rule.created',
      resourceType: 'pricing_rule',
      resourceId: id,
      outcome: 'success',
      metadata: {
        name: input.name,
        baseFeeCents: input.baseFeeCents,
        isDefault,
      },
      ipAddress: meta.ipAddress,
    }),
  );

  await db.batch(stmts);
  return { id };
}

export async function updatePricingRule(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  ruleId: string,
  input: {
    name: string;
    originCity?: string | null;
    destinationCity?: string | null;
    isDefault?: boolean;
    baseFeeCents: number;
    weightIncludedGrams: number;
    extraKgFeeCents: number;
    codFeeCents: number;
    returnFeeCents: number;
    status?: 'active' | 'inactive';
  },
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'pricing.write');
  const existing = await db.first<{ id: string }>(
    `SELECT id FROM pricing_rules WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [ruleId, auth.tenantId],
  );
  if (!existing) {
    throw new AppError(404, 'PRICING_RULE_NOT_FOUND', 'Pricing rule not found.');
  }

  const now = new Date().toISOString();
  const isDefault = Boolean(input.isDefault);
  const stmts: Array<{ sql: string; params: ReadonlyArray<string | number | null> }> = [];
  if (isDefault) {
    stmts.push({
      sql: `UPDATE pricing_rules SET is_default = 0, updated_at = ?
            WHERE tenant_id = ? AND id != ? AND is_default = 1 AND deleted_at IS NULL`,
      params: [now, auth.tenantId, ruleId],
    });
  }
  stmts.push({
    sql: `UPDATE pricing_rules
          SET name = ?, origin_city = ?, destination_city = ?, is_default = ?,
              base_fee_cents = ?, weight_included_grams = ?, extra_kg_fee_cents = ?,
              cod_fee_cents = ?, return_fee_cents = ?, status = COALESCE(?, status), updated_at = ?
          WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    params: [
      input.name,
      normalizeCity(input.originCity),
      normalizeCity(input.destinationCity),
      isDefault ? 1 : 0,
      input.baseFeeCents,
      input.weightIncludedGrams,
      input.extraKgFeeCents,
      input.codFeeCents,
      input.returnFeeCents,
      input.status ?? null,
      now,
      ruleId,
      auth.tenantId,
    ],
  });
  stmts.push(
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'pricing_rule.updated',
      resourceType: 'pricing_rule',
      resourceId: ruleId,
      outcome: 'success',
      metadata: {
        name: input.name,
        baseFeeCents: input.baseFeeCents,
        status: input.status ?? null,
      },
      ipAddress: meta.ipAddress,
    }),
  );

  await db.batch(stmts);
}

export async function archivePricingRule(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  ruleId: string,
  meta: RequestMeta,
): Promise<void> {
  assertPermission(auth, 'pricing.write');
  const existing = await db.first<{ id: string }>(
    `SELECT id FROM pricing_rules WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [ruleId, auth.tenantId],
  );
  if (!existing) {
    throw new AppError(404, 'PRICING_RULE_NOT_FOUND', 'Pricing rule not found.');
  }

  const now = new Date().toISOString();
  await db.batch([
    {
      sql: `UPDATE pricing_rules SET status = 'archived', is_default = 0, deleted_at = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      params: [now, now, ruleId, auth.tenantId],
    },
    buildAuditStatement({
      tenantId: auth.tenantId,
      actorType: 'tenant',
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'pricing_rule.archived',
      resourceType: 'pricing_rule',
      resourceId: ruleId,
      outcome: 'success',
      ipAddress: meta.ipAddress,
    }),
  ]);
}

/**
 * Deterministic server-side integer pricing quote calculation.
 * Never trusts client-supplied delivery fees — always matches exact route > city wildcard > default rule.
 */
export async function calculateShipmentQuote(
  db: DatabaseAdapter,
  tenantId: string,
  currencyCode: string,
  input: {
    originCity: string;
    destinationCity: string;
    weightGrams: number;
    paymentType: ShipmentPaymentType;
    codAmountCents: number;
  },
): Promise<PricingQuoteDTO> {
  const originLower = input.originCity.trim().toLowerCase();
  const destLower = input.destinationCity.trim().toLowerCase();

  const rules = await db.all<{
    id: string;
    name: string;
    origin_city: string | null;
    destination_city: string | null;
    is_default: number;
    base_fee_cents: number;
    weight_included_grams: number;
    extra_kg_fee_cents: number;
    cod_fee_cents: number;
    return_fee_cents: number;
    currency_code: string;
  }>(
    `SELECT id, name, origin_city, destination_city, is_default,
            base_fee_cents, weight_included_grams, extra_kg_fee_cents,
            cod_fee_cents, return_fee_cents, currency_code
     FROM pricing_rules
     WHERE tenant_id = ? AND status = 'active' AND deleted_at IS NULL`,
    [tenantId],
  );

  // Specificity priority: exact origin+dest > dest only > origin only > default rule
  let best =
    rules.find(
      (r) =>
        r.origin_city?.toLowerCase() === originLower &&
        r.destination_city?.toLowerCase() === destLower,
    ) ??
    rules.find((r) => !r.origin_city && r.destination_city?.toLowerCase() === destLower) ??
    rules.find((r) => r.origin_city?.toLowerCase() === originLower && !r.destination_city) ??
    rules.find((r) => r.is_default === 1) ??
    null;

  const codAmount = input.paymentType === 'cod' ? Math.max(0, Math.trunc(input.codAmountCents)) : 0;

  if (!best) {
    return {
      pricingRuleId: null,
      pricingRuleName: null,
      currencyCode,
      deliveryFeeCents: 0,
      codFeeCents: 0,
      returnFeeCents: 0,
      codAmountCents: codAmount,
      totalDueCents: codAmount,
    };
  }

  const extraGrams = Math.max(
    0,
    Math.trunc(input.weightGrams) - Number(best.weight_included_grams),
  );
  const extraKgUnits = extraGrams > 0 ? Math.ceil(extraGrams / 1000) : 0;
  const deliveryFeeCents =
    Number(best.base_fee_cents) + extraKgUnits * Number(best.extra_kg_fee_cents);
  const codFeeCents = input.paymentType === 'cod' ? Number(best.cod_fee_cents) : 0;
  const returnFeeCents = Number(best.return_fee_cents);
  const totalDueCents =
    input.paymentType === 'cod' ? codAmount + deliveryFeeCents + codFeeCents : 0;

  return {
    pricingRuleId: best.id,
    pricingRuleName: best.name,
    currencyCode: best.currency_code || currencyCode,
    deliveryFeeCents,
    codFeeCents,
    returnFeeCents,
    codAmountCents: codAmount,
    totalDueCents,
  };
}
