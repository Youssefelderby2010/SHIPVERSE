import type { DatabaseAdapter } from '../db/types.ts';
import { generateId } from '../security/crypto.ts';

const SENSITIVE_KEY_PATTERN =
  /(password|passcode|token|secret|hash|authorization|cookie|credential)/i;

export function sanitizeAuditMetadata(
  metadata?: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!metadata) return null;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      clean[key] = '[REDACTED]';
      continue;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      clean[key] = sanitizeAuditMetadata(value as Record<string, unknown>);
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

export interface AuditEntry {
  tenantId?: string | null;
  actorType: 'platform' | 'tenant' | 'system';
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome?: 'success' | 'denied' | 'failure';
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
}

export function buildAuditStatement(entry: AuditEntry) {
  const safeMeta = sanitizeAuditMetadata(entry.metadata);
  return {
    sql: `
      INSERT INTO audit_logs (
        id, tenant_id, actor_type, actor_id, actor_email,
        action, resource_type, resource_id, outcome,
        metadata_json, ip_address, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    ] as const,
  };
}

export async function writeAuditLog(db: DatabaseAdapter, entry: AuditEntry): Promise<void> {
  const stmt = buildAuditStatement(entry);
  await db.run(stmt.sql, stmt.params);
}
