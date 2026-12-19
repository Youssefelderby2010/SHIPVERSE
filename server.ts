import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request as ExpressReq, type Response as ExpressRes } from 'express';
import { createServer as createViteServer } from 'vite';
import { handleApiRequest } from './src/server/app.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from './src/server/db/sqlite.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function toWebRequest(req: ExpressReq): Promise<Request> {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(protoHeader)
    ? protoHeader[0]
    : (protoHeader?.split(',')[0]?.trim() ?? req.protocol ?? 'http');
  const hostHeader = req.headers['x-forwarded-host'] ?? req.headers.host ?? `localhost:${PORT}`;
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

async function start(): Promise<void> {
  // Local dev/preview SQLite database ONLY — never Cloudflare D1 production.
  const sqlitePath = process.env.SHIPVERSE_SQLITE_PATH?.trim() || '.data/shipverse.local.sqlite';
  const db = createSqliteAdapter(sqlitePath);
  applyMigrationsToSqlite(db, path.resolve(process.cwd(), 'migrations'));

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Shared SHIPVERSE API router
  app.all('/api/*', async (req, res) => {
    const webReq = await toWebRequest(req);
    const webRes = await handleApiRequest(
      webReq,
      db,
      {
        SHIPVERSE_OWNER_PASSCODE: process.env.SHIPVERSE_OWNER_PASSCODE,
        SHIPVERSE_ENV: process.env.SHIPVERSE_ENV ?? 'development',
      },
      { trustedClientIp: req.ip ?? req.socket.remoteAddress ?? null },
    );
    await sendWebResponse(res, webRes);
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

start().catch((error) => {
  console.error(
    'Failed to start SHIPVERSE server:',
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
