export type SqlParam = string | number | boolean | null | Uint8Array;

export interface RunMeta {
  changes: number;
  lastRowId?: number;
}

export interface BatchStatement {
  sql: string;
  params?: ReadonlyArray<SqlParam>;
}

export type DatabaseRuntime = 'd1' | 'sqlite';

/**
 * Unified Database Adapter interface shared between local SQLite (tests/dev)
 * and Cloudflare D1 (Workers runtime). Business logic must depend only on
 * this interface and never import node:sqlite directly.
 */
export interface DatabaseAdapter {
  readonly runtime: DatabaseRuntime;
  first<T = Record<string, unknown>>(
    sql: string,
    params?: ReadonlyArray<SqlParam>,
  ): Promise<T | null>;
  all<T = Record<string, unknown>>(sql: string, params?: ReadonlyArray<SqlParam>): Promise<T[]>;
  run(sql: string, params?: ReadonlyArray<SqlParam>): Promise<RunMeta>;
  batch(statements: ReadonlyArray<BatchStatement>): Promise<RunMeta[]>;
  close?(): void;
}
