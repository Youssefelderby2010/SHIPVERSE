import type { BatchStatement, DatabaseAdapter, RunMeta, SqlParam } from './types.ts';

/**
 * Structural subset of Cloudflare D1Database used by this adapter so it stays
 * strictly decoupled from Node.js APIs and works cleanly in Workers runtime.
 */
export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = unknown>(colName?: string): Promise<T | null>;
  all<T = unknown>(): Promise<{ results?: T[]; success: boolean }>;
  run<T = unknown>(): Promise<{
    meta?: { changes?: number; last_row_id?: number };
    success: boolean;
  }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(
    statements: D1PreparedStatementLike[],
  ): Promise<
    Array<{
      results?: T[];
      meta?: { changes?: number; last_row_id?: number };
      success: boolean;
    }>
  >;
}

export function isD1Binding(value: unknown): value is D1DatabaseLike {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.prepare === 'function' && typeof candidate.batch === 'function';
}

function normalizeParams(params?: ReadonlyArray<SqlParam>): unknown[] {
  if (!params || params.length === 0) return [];
  return params.map((value) => (typeof value === 'boolean' ? (value ? 1 : 0) : value));
}

function prepare(
  db: D1DatabaseLike,
  sql: string,
  params?: ReadonlyArray<SqlParam>,
): D1PreparedStatementLike {
  const stmt = db.prepare(sql);
  const normalized = normalizeParams(params);
  return normalized.length > 0 ? stmt.bind(...normalized) : stmt;
}

/**
 * Cloudflare D1 Adapter — strictly Workers-compatible, zero node:sqlite usage.
 * Uses prepared statements with bind(), first(), all(), run(), and atomic batch().
 */
export function createD1Adapter(db: D1DatabaseLike): DatabaseAdapter {
  if (!isD1Binding(db)) {
    throw new Error(
      'Invalid Cloudflare D1 binding: expected D1Database instance with prepare() and batch().',
    );
  }

  return {
    runtime: 'd1',

    async first<T = Record<string, unknown>>(
      sql: string,
      params?: ReadonlyArray<SqlParam>,
    ): Promise<T | null> {
      const result = await prepare(db, sql, params).first<T>();
      return result ?? null;
    },

    async all<T = Record<string, unknown>>(
      sql: string,
      params?: ReadonlyArray<SqlParam>,
    ): Promise<T[]> {
      const response = await prepare(db, sql, params).all<T>();
      if (!response.success) {
        throw new Error('D1 query execution failed.');
      }
      return response.results ?? [];
    },

    async run(sql: string, params?: ReadonlyArray<SqlParam>): Promise<RunMeta> {
      const response = await prepare(db, sql, params).run();
      if (!response.success) {
        throw new Error('D1 statement execution failed.');
      }
      return {
        changes: response.meta?.changes ?? 0,
        lastRowId: response.meta?.last_row_id,
      };
    },

    async batch(statements: ReadonlyArray<BatchStatement>): Promise<RunMeta[]> {
      if (statements.length === 0) return [];
      const prepared = statements.map((entry) => prepare(db, entry.sql, entry.params));
      const responses = await db.batch(prepared);
      return responses.map((response) => {
        if (!response.success) {
          throw new Error('D1 batch statement failed.');
        }
        return {
          changes: response.meta?.changes ?? 0,
          lastRowId: response.meta?.last_row_id,
        };
      });
    },
  };
}
