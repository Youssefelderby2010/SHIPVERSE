import { createD1Adapter, isD1Binding, type D1DatabaseLike } from './d1.ts';
import type { DatabaseAdapter } from './types.ts';

export interface WorkerDatabaseEnv {
  DB?: D1DatabaseLike;
  SHIPVERSE_ENV?: string;
}

/**
 * Resolves the Cloudflare D1 adapter strictly for Workers runtimes.
 * Never falls back to SQLite in Cloudflare Workers.
 */
export function resolveWorkerDatabase(env: WorkerDatabaseEnv): DatabaseAdapter {
  if (!env.DB || !isD1Binding(env.DB)) {
    throw new Error(
      'Missing Cloudflare D1 binding "DB". Refusing to start without a real D1 binding in Workers runtime.',
    );
  }
  return createD1Adapter(env.DB);
}
