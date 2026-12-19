import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, {
  type Express,
  type Request as ExpressReq,
  type Response as ExpressRes,
} from 'express';
import { createServer as createViteServer } from 'vite';
import { handleApiRequest } from './src/server/app.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from './src/server/db/sqlite.ts';
import type { DatabaseAdapter } from './src/server/db/types.ts';
import type { ServerEnv } from './src/server/services/auth.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

/**
 * Safe trust-proxy resolver:
 * Defaults to `false` so client-supplied `X-Forwarded-For` headers can never spoof `req.ip`
 * when Express is reached directly. Operators running behind a known reverse proxy must opt in
 * explicitly via `SHIPVERSE_TRUST_PROXY` (e.g. a hop count like `1`, or explicit IP/CIDR/subnet
 * names like `loopback`). Blanket `true` is deliberately rejected.
 */
export function resolveTrustProxy(raw?: string): boolean | number | string | string[] {
  const value = raw?.trim();
  if (!value || value === 'false' || value === '0' || value === 'off' || value === 'no') {
    return false;
  }
  if (value.toLowerCase() === 'true') {
    return false;
  }
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    return hops > 0 ? hops : false;
  }
  const entries = value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (entries.length === 0) return false;
  return entries.length === 1 ? entries[0] : entries;
}

async function toWebRequest(req: ExpressReq): Promise<Request> {
  const trustProxyEnabled = Boolean(req.app.get('trust proxy'));
  const protoHeader = trustProxyEnabled ? req.headers['x-forwarded-proto'] : undefined;
  const proto = Array.isArray(protoHeader)
    ? protoHeader[0]
    : (protoHeader?.split(',')[0]?.trim() ?? req.protocol ?? 'http');
  const hostHeader =
    (trustProxyEnabled ? req.headers['x-forwarded-host'] : undefined) ??
    req.headers.host ??
    `localhost:${PORT}`;
  const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader.split(',')[0].trim();
  const url = `${proto}://${host}${req.originalUrl}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }

  const method = req.method.toUpperCase();
  let body: BodyInit | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    body = Buffer.concat(chunks);
  }

  return new Request(url, { method, headers, body });
}

async function sendWebResponse(res: ExpressRes, webRes: Response): Promise<void> {
  res.status(webRes.status);
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') {
      return;
    }
    res.setHeader(key, value);
  });
  const setCookies =
    typeof (webRes.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie ===
    'function'
      ? (webRes.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
      : [];
  if (setCookies.length > 0) {
    res.setHeader('Set-Cookie', setCookies);
  } else {
    const singleCookie = webRes.headers.get('set-cookie');
    if (singleCookie) res.setHeader('Set-Cookie', singleCookie);
  }
  const buffer = Buffer.from(await webRes.arrayBuffer());
  res.send(buffer);
}

export function createApiExpressApp(
  db: DatabaseAdapter,
  options: {
    env?: ServerEnv;
    trustProxy?: string;
  } = {},
): Express {
  const app = express();
  app.set('trust proxy', resolveTrustProxy(options.trustProxy));
  app.disable('x-powered-by');

  // Shared SHIPVERSE API router
  app.all('/api/*', async (req, res) => {
    const webReq = await toWebRequest(req);
    const trustedIp = req.ip || req.socket.remoteAddress || null;
    const webRes = await handleApiRequest(
      webReq,
      db,
      options.env ?? {
        SHIPVERSE_OWNER_PASSCODE: process.env.SHIPVERSE_OWNER_PASSCODE,
        SHIPVERSE_ENV: process.env.SHIPVERSE_ENV ?? 'development',
      },
      { trustedClientIp: trustedIp, trustCfConnectingIp: false },
    );
    await sendWebResponse(res, webRes);
  });

  return app;
}

async function start(): Promise<void> {
  // Local dev/preview SQLite database ONLY — never Cloudflare D1 production.
  const sqlitePath = process.env.SHIPVERSE_SQLITE_PATH?.trim() || '.data/shipverse.local.sqlite';
  const db = createSqliteAdapter(sqlitePath);
  applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));

  const app = createApiExpressApp(db, {
    trustProxy: process.env.SHIPVERSE_TRUST_PROXY,
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SHIPVERSE local server listening on http://localhost:${PORT}`);
  });
}

const isMainModule =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  start().catch((error) => {
    console.error(
      'Failed to start SHIPVERSE server:',
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  });
}
