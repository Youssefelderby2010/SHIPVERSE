import { handleApiRequest } from './server/app.ts';
import type { D1DatabaseLike } from './server/db/d1.ts';
import { resolveWorkerDatabase } from './server/db/worker-factory.ts';
import type { ServerEnv } from './server/services/auth.ts';

interface StaticAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface ShipverseWorkerEnv extends ServerEnv {
  DB?: D1DatabaseLike;
  ASSETS?: StaticAssetsBinding;
}

/**
 * Cloudflare Workers entry point for SHIPVERSE.
 * Strictly binds to Cloudflare D1 (env.DB) — never imports node:sqlite.
 */
export default {
  async fetch(request: Request, env: ShipverseWorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        const db = resolveWorkerDatabase(env);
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
        return new Response(
          JSON.stringify({
            error: 'DATABASE_BINDING_UNAVAILABLE',
            message: 'Service database binding is not configured.',
          }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            },
          },
        );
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
