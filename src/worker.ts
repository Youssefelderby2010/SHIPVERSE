import { handleApiRequest } from './server/app.ts';
import type { D1DatabaseLike } from './server/db/d1.ts';
import type { DatabaseAdapter } from './server/db/types.ts';
import { resolveWorkerDatabase } from './server/db/worker-factory.ts';
import type { ServerEnv } from './server/services/auth.ts';

interface StaticAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface ShipverseWorkerEnv extends ServerEnv {
  DB?: D1DatabaseLike;
  ASSETS?: StaticAssetsBinding;
}

function jsonError(status: number, error: string, message: string): Response {
  return new Response(JSON.stringify({ error, message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/**
 * Cloudflare entry point for SHIPVERSE.
 * - Cloudflare Pages Advanced Mode: bundled to dist/_worker.js (scripts/build-pages-worker.mjs).
 *   public/_routes.json sends only /api/* here; everything else is served from static assets.
 * - Strictly binds to Cloudflare D1 (env.DB) — never imports node:sqlite.
 */
export default {
  async fetch(request: Request, env: ShipverseWorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      let db: DatabaseAdapter;
      try {
        db = resolveWorkerDatabase(env);
      } catch {
        return jsonError(
          503,
          'DATABASE_BINDING_UNAVAILABLE',
          'Service database binding is not configured.',
        );
      }

      try {
        return await handleApiRequest(
          request,
          db,
          {
            SHIPVERSE_OWNER_PASSCODE: env.SHIPVERSE_OWNER_PASSCODE,
            SHIPVERSE_ENV: env.SHIPVERSE_ENV,
          },
          { trustCfConnectingIp: true },
        );
      } catch {
        // Never leak internals, secrets or stack traces; never mislabel as a binding problem.
        return jsonError(500, 'INTERNAL_ERROR', 'Unexpected server error.');
      }
    }

    if (env.ASSETS) {
      const response = await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy', 'no-referrer');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    return new Response('Not Found', { status: 404 });
  },
};
