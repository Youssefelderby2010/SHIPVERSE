# SHIPVERSE — Cloudflare Pages Advanced Mode (full change set for AI Studio)

You are editing my React + Vite + TypeScript project SHIPVERSE. Apply EXACTLY the changes below, file by file. Do not refactor anything else.

## Why
The site is deployed as a Cloudflare Pages project (static only, no Functions). The API lives in `src/worker.ts` but is never deployed, so `/api/*` returns the SPA `index.html` and the UI wrongly says `SHIPVERSE_OWNER_PASSCODE` is not set. Fix = Pages Advanced Mode (`dist/_worker.js` + `public/_routes.json`) and stop the misleading UI message.

## Hard rules
- Do NOT touch `migrations/`, any SQL, `vite.config.ts`, or any other file not listed here.
- Do NOT rename env vars (`SHIPVERSE_OWNER_PASSCODE`) or the D1 binding (`DB`).
- Do NOT add `pages_build_output_dir` to `wrangler.toml` and do not change any functional setting in it (comment block only).
- Do NOT create a `functions/` folder and do NOT add `_redirects`.
- Do NOT deploy anything.

## PART 1 — Create these NEW files with EXACTLY this content

### `scripts/build-pages-worker.mjs`
````
#!/usr/bin/env node
/**
 * Bundles src/worker.ts into dist/_worker.js (Cloudflare Pages "Advanced Mode").
 *
 * - Runs AFTER `vite build` (vite empties dist/ first), see the "build" script in package.json.
 * - Pages serves /api/* through this Worker (public/_routes.json) and static files from dist/.
 * - Only `node:crypto` may stay external (provided at runtime by nodejs_compat).
 *   Any other external import (e.g. node:sqlite, express) fails the build on purpose.
 *
 * Usage: node scripts/build-pages-worker.mjs [--outfile=<path>]
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_EXTERNALS = new Set(['node:crypto']);

const outArg = process.argv.find((arg) => arg.startsWith('--outfile='));
const outfile = path.resolve(outArg ? outArg.slice('--outfile='.length) : path.join(root, 'dist', '_worker.js'));

const result = await build({
  entryPoints: [path.join(root, 'src', 'worker.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  conditions: ['workerd', 'worker', 'browser'],
  mainFields: ['module', 'main'],
  external: ['node:*'],
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
});

const output = Object.values(result.metafile.outputs)[0];
const externals = [...new Set(output.imports.filter((i) => i.external).map((i) => i.path))];
const forbidden = externals.filter((p) => !ALLOWED_EXTERNALS.has(p));
if (forbidden.length > 0) {
  fs.rmSync(outfile, { force: true });
  throw new Error(`_worker.js imports modules that are not available in Pages: ${forbidden.join(', ')}`);
}

const code = fs.readFileSync(outfile, 'utf8');
if (!/export\s*\{[^}]*\bas default\b[^}]*\}|export default/.test(code)) {
  fs.rmSync(outfile, { force: true });
  throw new Error('_worker.js has no default export (expected an ES module Worker with fetch()).');
}

const kb = (fs.statSync(outfile).size / 1024).toFixed(1);
console.log(`built ${path.relative(root, outfile)} (${kb} kB), externals: ${externals.join(', ') || 'none'}`);
````

### `public/_routes.json`
````
{
  "version": 1,
  "include": ["/api/*"],
  "exclude": []
}
````

### `src/client/bootstrap.ts`
````
import type { BootstrapStatus } from '../shared/types.ts';

/** Runtime guard: a bootstrap payload is only trusted when all three flags are real booleans. */
export function isBootstrapStatus(value: unknown): value is BootstrapStatus {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.ownerInitialized === 'boolean' &&
    typeof v.passcodeRequired === 'boolean' &&
    typeof v.setupAllowed === 'boolean'
  );
}
````

### `tests/helpers/mock-d1.ts`
````
import path from 'node:path';
import type { D1DatabaseLike, D1PreparedStatementLike } from '../../src/server/db/d1.ts';
import { applyMigrationsToSqlite, createSqliteAdapter } from '../../src/server/db/sqlite.ts';

/**
 * In-memory D1 stand-in for tests (node:sqlite + the repo migrations).
 * It never talks to Cloudflare, so no real/production D1 database is ever touched.
 */
export function createMockD1BackedBySqlite(): {
  d1: D1DatabaseLike;
  close: () => void;
  capturedSql: string[];
  queryOne: <T>(sql: string, params?: Array<string | number | null>) => T | undefined;
} {
  const sqlite = createSqliteAdapter(':memory:');
  applyMigrationsToSqlite(sqlite, path.resolve(process.cwd(), 'migrations'));
  const capturedSql: string[] = [];

  const makeStmt = (sql: string, boundValues: unknown[] = []): D1PreparedStatementLike => ({
    bind(...values: unknown[]) {
      return makeStmt(sql, values);
    },
    async first<T = unknown>() {
      capturedSql.push(sql);
      const stmt = sqlite.raw.prepare(sql);
      return (stmt.get(...(boundValues as Array<string | number | null>)) as T | undefined) ?? null;
    },
    async all<T = unknown>() {
      capturedSql.push(sql);
      const stmt = sqlite.raw.prepare(sql);
      const results = stmt.all(...(boundValues as Array<string | number | null>)) as T[];
      return { results, success: true };
    },
    async run() {
      capturedSql.push(sql);
      const stmt = sqlite.raw.prepare(sql);
      const meta = stmt.run(...(boundValues as Array<string | number | null>));
      return {
        success: true,
        meta: {
          changes: Number(meta.changes ?? 0),
          last_row_id: Number(meta.lastInsertRowid ?? 0),
        },
      };
    },
  });

  let batchQueue: Promise<unknown> = Promise.resolve();

  const d1: D1DatabaseLike = {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch(statements) {
      const runBatch = async () => {
        sqlite.raw.exec('BEGIN IMMEDIATE;');
        try {
          const results = [];
          for (const stmt of statements) {
            results.push(await stmt.run());
          }
          sqlite.raw.exec('COMMIT;');
          return results;
        } catch (err) {
          sqlite.raw.exec('ROLLBACK;');
          throw err;
        }
      };
      const pending = batchQueue.then(runBatch, runBatch);
      batchQueue = pending.catch(() => {});
      return pending;
    },
  };

  return {
    d1,
    close: () => sqlite.close?.(),
    capturedSql,
    queryOne: <T>(sql: string, params: Array<string | number | null> = []) =>
      sqlite.raw.prepare(sql).get(...params) as T | undefined,
  };
}
````

### `tests/pages-advanced-mode.test.ts`
````
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sourceWorker from '../src/worker.ts';
import { createMockD1BackedBySqlite } from './helpers/mock-d1.ts';

type WorkerLike = {
  fetch(request: Request, env: Record<string, unknown>): Promise<Response>;
};

const ROOT = process.cwd();
const PASSCODE = 'Recover-Secret-2026!'; // 20 chars, test-only value

function req(urlPath: string, init: RequestInit = {}) {
  return new Request(`https://shipverse.test${urlPath}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'shipverse',
      ...(init.headers ?? {}),
    },
  });
}

function post(urlPath: string, body: unknown) {
  return req(urlPath, { method: 'POST', body: JSON.stringify(body) });
}

describe('Pages Advanced Mode wiring (static checks)', () => {
  it('routes only /api/* to the Worker and ships no conflicting Pages Functions', () => {
    const routes = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/_routes.json'), 'utf8'));
    expect(routes).toEqual({ version: 1, include: ['/api/*'], exclude: [] });
    expect(fs.existsSync(path.join(ROOT, 'functions'))).toBe(false);
  });

  it('builds the static site first, then the _worker.js bundle', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts.build).toBe('vite build && npm run build:worker');
    expect(pkg.scripts['build:worker']).toBe('node scripts/build-pages-worker.mjs');
  });

  it('keeps wrangler.toml as Workers-only config: no Pages source-of-truth switch, one DB binding', () => {
    const toml = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
    const active = toml
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    // pages_build_output_dir would make this file override the dashboard (D1 binding, vars).
    expect(active).not.toMatch(/pages_build_output_dir/);
    expect(active.match(/binding\s*=\s*"DB"/g)?.length).toBe(1);
    expect(active.match(/database_id\s*=/g)?.length).toBe(1);
    expect(active).toMatch(/nodejs_compat/);
  });
});

describe.each([
  ['src/worker.ts (source)', 'source'],
  ['dist/_worker.js bundle (built by scripts/build-pages-worker.mjs)', 'bundle'],
] as const)('SHIPVERSE Worker runtime: %s', (_label, kind) => {
  let worker: WorkerLike;
  let tmpDir = '';

  beforeAll(async () => {
    if (kind === 'source') {
      worker = sourceWorker as unknown as WorkerLike;
      return;
    }
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shipverse-worker-'));
    const outfile = path.join(tmpDir, '_worker.mjs');
    execFileSync('node', ['scripts/build-pages-worker.mjs', `--outfile=${outfile}`], {
      cwd: ROOT,
      stdio: 'pipe',
    });
    const code = fs.readFileSync(outfile, 'utf8');
    expect(code).toMatch(/export\s*\{[^}]*\bas default\b/);
    expect(code).not.toMatch(/node:sqlite/);
    const imports = [...code.matchAll(/from\s+"(node:[^"]+)"/g)].map((m) => m[1]);
    expect(new Set(imports)).toEqual(new Set(['node:crypto']));
    worker = (await import(pathToFileURL(outfile).href)).default as WorkerLike;
  }, 60_000);

  afterAll(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeEnv(extra: Record<string, unknown> = {}) {
    const mock = createMockD1BackedBySqlite();
    const assetCalls: string[] = [];
    const env = {
      DB: mock.d1,
      ASSETS: {
        fetch: async (request: Request) => {
          assetCalls.push(new URL(request.url).pathname);
          return new Response('<html>static</html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          });
        },
      },
      SHIPVERSE_ENV: 'test',
      ...extra,
    };
    return { env, mock, assetCalls };
  }

  it('serves /api/* from the Worker (JSON) and everything else from static assets', async () => {
    const { env, assetCalls, mock } = makeEnv({ SHIPVERSE_OWNER_PASSCODE: PASSCODE });
    try {
      const health = await worker.fetch(req('/api/health'), env);
      expect(health.status).toBe(200);
      expect(health.headers.get('content-type')).toContain('json');
      expect(await health.json()).toMatchObject({ status: 'ok', service: 'shipverse' });
      expect(assetCalls).toEqual([]);

      const page = await worker.fetch(req('/', { method: 'GET' }), env);
      expect(await page.text()).toContain('static');
      expect(page.headers.get('x-content-type-options')).toBe('nosniff');
      expect(assetCalls).toEqual(['/']);
    } finally {
      mock.close();
    }
  });

  it('delivers the D1 binding (env.DB) to the request handlers', async () => {
    const { env, mock } = makeEnv({ SHIPVERSE_OWNER_PASSCODE: PASSCODE });
    try {
      const res = await worker.fetch(req('/api/auth/bootstrap-status'), env);
      expect(res.status).toBe(200);
      expect(mock.capturedSql.length).toBeGreaterThan(0);
    } finally {
      mock.close();
    }
  });

  it('reports a missing D1 binding as 503 DATABASE_BINDING_UNAVAILABLE without leaking the secret', async () => {
    const res = await worker.fetch(req('/api/auth/bootstrap-status'), {
      SHIPVERSE_OWNER_PASSCODE: PASSCODE,
      SHIPVERSE_ENV: 'test',
    });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text).error).toBe('DATABASE_BINDING_UNAVAILABLE');
    expect(text).not.toContain(PASSCODE);
  });

  it('does not mislabel unexpected database failures as a missing binding', async () => {
    const broken = {
      prepare() {
        throw new Error('boom: internal detail');
      },
      batch() {
        throw new Error('boom');
      },
    };
    const res = await worker.fetch(req('/api/auth/bootstrap-status'), {
      DB: broken,
      SHIPVERSE_OWNER_PASSCODE: PASSCODE,
      SHIPVERSE_ENV: 'test',
    });
    const text = await res.text();
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(text).not.toContain('DATABASE_BINDING_UNAVAILABLE');
    expect(text).not.toContain('internal detail');
    expect(text).not.toContain(PASSCODE);
  });

  it('delivers SHIPVERSE_OWNER_PASSCODE to bootstrap-status (set, unset, blank)', async () => {
    const cases: Array<[Record<string, unknown>, boolean]> = [
      [{ SHIPVERSE_OWNER_PASSCODE: PASSCODE }, true],
      [{}, false],
      [{ SHIPVERSE_OWNER_PASSCODE: '   ' }, false],
    ];
    for (const [extra, expected] of cases) {
      const { env, mock } = makeEnv(extra);
      try {
        const res = await worker.fetch(req('/api/auth/bootstrap-status'), env);
        expect(res.status).toBe(200);
        const body = (await res.json()) as { passcodeRequired: boolean };
        expect(body.passcodeRequired).toBe(expected);
        expect(JSON.stringify(body)).not.toContain(PASSCODE);
      } finally {
        mock.close();
      }
    }
  });

  it('runs the full owner recovery flow with the secret from env and revokes old sessions', async () => {
    const { env, mock } = makeEnv({ SHIPVERSE_OWNER_PASSCODE: PASSCODE });
    try {
      const setup = await worker.fetch(
        post('/api/setup/owner', {
          fullName: 'Owner',
          email: 'owner@shipverse.test',
          password: 'OldPassword!2026',
          passcode: PASSCODE,
        }),
        env,
      );
      expect(setup.status).toBe(201);
      const { token: oldToken } = (await setup.json()) as { token: string };

      const meBefore = await worker.fetch(
        req('/api/auth/me', { headers: { Authorization: `Bearer ${oldToken}` } }),
        env,
      );
      expect(((await meBefore.json()) as { authenticated: boolean }).authenticated).toBe(true);

      const wrong = await worker.fetch(
        post('/api/auth/platform/reset-owner-password', {
          email: 'owner@shipverse.test',
          passcode: 'Wrong-Passcode-0000',
          newPassword: 'NewPassword!2026',
        }),
        env,
      );
      expect(wrong.status).toBe(403);
      expect(await wrong.text()).not.toContain(PASSCODE);

      const tooShort = await worker.fetch(
        post('/api/auth/platform/reset-owner-password', {
          email: 'owner@shipverse.test',
          passcode: PASSCODE,
          newPassword: 'short',
        }),
        env,
      );
      expect(tooShort.status).toBe(400);

      const reset = await worker.fetch(
        post('/api/auth/platform/reset-owner-password', {
          email: 'owner@shipverse.test',
          passcode: PASSCODE,
          newPassword: 'NewPassword!2026',
        }),
        env,
      );
      expect(reset.status).toBe(200);
      expect(await reset.text()).not.toContain(PASSCODE);

      const meAfter = await worker.fetch(
        req('/api/auth/me', { headers: { Authorization: `Bearer ${oldToken}` } }),
        env,
      );
      expect(((await meAfter.json()) as { authenticated: boolean }).authenticated).toBe(false);

      const login = await worker.fetch(
        post('/api/auth/platform/login', {
          email: 'owner@shipverse.test',
          password: 'NewPassword!2026',
        }),
        env,
      );
      expect(login.status).toBe(200);
    } finally {
      mock.close();
    }
  }, 30_000);

  it('rejects recovery when the secret is missing or shorter than 16 characters, naming only the variable', async () => {
    const attempts: Array<[Record<string, unknown>, string]> = [
      [{}, 'RECOVERY_DISABLED'],
      [{ SHIPVERSE_OWNER_PASSCODE: 'short-15-chars!!' .slice(0, 15) }, 'RECOVERY_PASSCODE_TOO_SHORT'],
    ];
    for (const [extra, code] of attempts) {
      const { env, mock } = makeEnv(extra);
      try {
        const res = await worker.fetch(
          post('/api/auth/platform/reset-owner-password', {
            email: 'owner@shipverse.test',
            passcode: 'whatever-passcode-value',
            newPassword: 'NewPassword!2026',
          }),
          env,
        );
        expect(res.status).toBe(403);
        const text = await res.text();
        expect(JSON.parse(text).error).toBe(code);
        if (extra.SHIPVERSE_OWNER_PASSCODE) {
          expect(text).not.toContain(String(extra.SHIPVERSE_OWNER_PASSCODE));
        }
      } finally {
        mock.close();
      }
    }
  });
});
````

### `tests/api-client-errors.test.ts`
````
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest } from '../src/client/api.ts';
import { isBootstrapStatus } from '../src/client/bootstrap.ts';
import { t } from '../src/client/i18n.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(response: Response) {
  vi.stubGlobal('fetch', vi.fn(async () => response));
}

describe('client API error handling (no misleading "secret not set" state)', () => {
  it('rejects an HTML 200 (SPA fallback when no Worker serves /api/*) instead of returning {}', async () => {
    stubFetch(
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    await expect(apiRequest('/api/auth/bootstrap-status')).rejects.toMatchObject({
      code: 'INVALID_API_RESPONSE',
    });
    await expect(apiRequest('/api/auth/bootstrap-status')).rejects.toBeInstanceOf(ApiError);
  });

  it('still returns JSON payloads and preserves server error codes', async () => {
    stubFetch(
      new Response(JSON.stringify({ passcodeRequired: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await apiRequest('/api/auth/bootstrap-status')).toEqual({ passcodeRequired: true });

    stubFetch(
      new Response(JSON.stringify({ error: 'RECOVERY_DISABLED', message: 'disabled' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(apiRequest('/api/auth/platform/reset-owner-password')).rejects.toMatchObject({
      status: 403,
      code: 'RECOVERY_DISABLED',
    });
  });

  it('only trusts a complete bootstrap payload', () => {
    expect(isBootstrapStatus({})).toBe(false);
    expect(isBootstrapStatus(null)).toBe(false);
    expect(isBootstrapStatus({ ownerInitialized: true, passcodeRequired: true })).toBe(false);
    expect(
      isBootstrapStatus({ ownerInitialized: true, passcodeRequired: false, setupAllowed: false }),
    ).toBe(true);
  });

  it('has a distinct, non-secret "service unavailable" message in both languages', () => {
    for (const locale of ['ar', 'en'] as const) {
      const unavailable = t(locale, 'apiUnavailableNote');
      expect(unavailable.length).toBeGreaterThan(10);
      expect(unavailable).not.toBe(t(locale, 'ownerResetUnavailableNote'));
      expect(unavailable).not.toContain('SHIPVERSE_OWNER_PASSCODE');
    }
  });
});
````

## PART 2 — REPLACE the whole content of `src/worker.ts` with:

````ts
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
````

## PART 3 — Apply these diffs to EXISTING files
Each block is a unified diff (lines starting with `-` are removed, `+` are added, other lines are context). Apply every hunk exactly; keep all other code untouched.

### `package.json`
````diff
diff --git a/package.json b/package.json
index e234938..2524a2a 100644
--- a/package.json
+++ b/package.json
@@ -5,9 +5,10 @@
   "type": "module",
   "scripts": {
     "dev": "tsx server.ts",
     "start": "tsx server.ts",
-    "build": "vite build",
+    "build": "vite build && npm run build:worker",
+    "build:worker": "node scripts/build-pages-worker.mjs",
     "preview": "vite preview",
     "clean": "rm -rf dist server.js",
     "lint": "tsc --noEmit",
     "typecheck": "tsc --noEmit",
````

### `src/App.tsx`
````diff
diff --git a/src/App.tsx b/src/App.tsx
index 62b4364..e6eb751 100644
--- a/src/App.tsx
+++ b/src/App.tsx
@@ -1,6 +1,7 @@
 import { useCallback, useEffect, useState } from 'react';
 import type { BootstrapStatus, Locale, SessionUserInfo } from './shared/types.ts';
+import { isBootstrapStatus } from './client/bootstrap.ts';
 import { apiRequest, setMemorySessionToken } from './client/api.ts';
 import { AuthView } from './client/components/AuthView.tsx';
 import { CourierPwaView } from './client/components/CourierPwaView.tsx';
 import { PlatformConsole } from './client/components/PlatformConsole.tsx';
@@ -30,24 +31,38 @@ function AppContent() {
     ownerInitialized: true,
     passcodeRequired: false,
     setupAllowed: false,
   });
+  const [apiUnavailable, setApiUnavailable] = useState(false);
 
   useEffect(() => {
     document.documentElement.lang = locale;
     document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
   }, [locale]);
 
   const hydrate = useCallback(async () => {
     try {
-      const [boot, me] = await Promise.all([
+      // Independent requests: a failing /me must not hide a valid bootstrap status (and vice versa).
+      const [bootResult, meResult] = await Promise.allSettled([
         apiRequest<BootstrapStatus>('/api/auth/bootstrap-status'),
         apiRequest<{ authenticated: boolean; user: SessionUserInfo | null }>('/api/auth/me'),
       ]);
-      setBootstrap(boot);
-      setUser(me.authenticated ? me.user : null);
-    } catch {
-      setUser(null);
+
+      if (bootResult.status === 'fulfilled' && isBootstrapStatus(bootResult.value)) {
+        setBootstrap(bootResult.value);
+        setApiUnavailable(false);
+      } else {
+        // Never fall back to the default "passcode not configured" state: that would blame the
+        // secret for what is really an unreachable/misrouted API.
+        setApiUnavailable(true);
+      }
+
+      if (meResult.status === 'fulfilled') {
+        const me = meResult.value;
+        setUser(me.authenticated === true ? me.user : null);
+      } else {
+        setUser(null);
+      }
     } finally {
       setInitializing(false);
     }
   }, []);
@@ -116,8 +131,9 @@ function AppContent() {
           locale={locale}
           onToggleLocale={handleToggleLocale}
           onOpenTracking={() => setShowPublicTrack(true)}
           bootstrap={bootstrap}
+          serviceUnavailable={apiUnavailable}
           onAuthenticated={(authenticatedUser) => {
             setShowPublicTrack(false);
             setUser(authenticatedUser);
             setBootstrap((prev) => ({
````

### `src/client/api.ts`
````diff
diff --git a/src/client/api.ts b/src/client/api.ts
index e5d2594..3b9e0d8 100644
--- a/src/client/api.ts
+++ b/src/client/api.ts
@@ -40,8 +40,19 @@ export async function apiRequest<T>(
     credentials: 'include',
     body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
   });
 
+  // A healthy SHIPVERSE API always answers JSON. HTML (e.g. the SPA fallback when no Worker serves
+  // /api/*) or any other body means the API is unreachable/misrouted — never treat it as success.
+  const contentType = response.headers.get('content-type') ?? '';
+  if (!contentType.toLowerCase().includes('json')) {
+    throw new ApiError(
+      response.status,
+      'INVALID_API_RESPONSE',
+      'The API returned an unexpected non-JSON response.',
+    );
+  }
+
   const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
   if (!response.ok) {
     throw new ApiError(
       response.status,
````

### `src/client/components/AuthView.tsx`
````diff
diff --git a/src/client/components/AuthView.tsx b/src/client/components/AuthView.tsx
index ae063e4..b945c34 100644
--- a/src/client/components/AuthView.tsx
+++ b/src/client/components/AuthView.tsx
@@ -201,14 +201,17 @@ export function AuthView({
   locale,
   onToggleLocale,
   onOpenTracking,
   bootstrap,
+  serviceUnavailable = false,
   onAuthenticated,
 }: {
   locale: Locale;
   onToggleLocale: () => void;
   onOpenTracking?: () => void;
   bootstrap: BootstrapStatus;
+  /** True when /api/auth/bootstrap-status could not be loaded or returned an invalid payload. */
+  serviceUnavailable?: boolean;
   onAuthenticated: (user: SessionUserInfo) => void;
 }) {
   const [mode, setMode] = useState<AuthMode>('tenant_login');
   const [regStep, setRegStep] = useState<1 | 2>(1);
@@ -251,8 +254,10 @@ export function AuthView({
   const isRtl = locale === 'ar';
   const showOwnerSetup =
     mode === 'platform_login' && bootstrap.setupAllowed && !bootstrap.ownerInitialized;
   const showOwnerReset = mode === 'platform_login' && !showOwnerSetup && ownerResetOpen;
+  // Recovery needs a reachable API AND a configured passcode; the two causes get different messages.
+  const recoveryDisabled = serviceUnavailable || !bootstrap.passcodeRequired;
 
   const pillars: Array<{ icon: ShipverseIconName; title: string; desc: string }> = [
     {
       icon: 'security',
@@ -642,8 +647,13 @@ export function AuthView({
                 })}
               </div>
             ) : null}
 
+            {serviceUnavailable ? (
+              <div className="mb-5">
+                <AlertBanner tone="warning" message={t(locale, 'apiUnavailableNote')} />
+              </div>
+            ) : null}
             {error ? (
               <div className="mb-5">
                 <AlertBanner
                   tone="error"
@@ -1018,9 +1028,9 @@ export function AuthView({
                   <AppIcon name={isRtl ? 'arrowRight' : 'arrowLeft'} variant="inline" />
                   <span>{t(locale, 'backToLogin')}</span>
                 </button>
 
-                {!bootstrap.passcodeRequired ? (
+                {!serviceUnavailable && !bootstrap.passcodeRequired ? (
                   <AlertBanner tone="warning" message={t(locale, 'ownerResetUnavailableNote')} />
                 ) : null}
 
                 <FormField label={t(locale, 'emailLabel')}>
@@ -1033,17 +1043,17 @@ export function AuthView({
                     autoComplete="email"
                     placeholder={t(locale, 'emailPlaceholder')}
                     value={resetEmail}
                     onChange={setResetEmail}
-                    disabled={!bootstrap.passcodeRequired}
+                    disabled={recoveryDisabled}
                   />
                 </FormField>
 
                 <FormField label={t(locale, 'passcodeLabel')}>
                   <PasswordInput
                     locale={locale}
                     required
-                    disabled={!bootstrap.passcodeRequired}
+                    disabled={recoveryDisabled}
                     value={resetPasscode}
                     onChange={setResetPasscode}
                   />
                 </FormField>
@@ -1052,9 +1062,9 @@ export function AuthView({
                   <PasswordInput
                     locale={locale}
                     required
                     minLength={10}
-                    disabled={!bootstrap.passcodeRequired}
+                    disabled={recoveryDisabled}
                     autoComplete="new-password"
                     showStrength
                     value={resetNewPassword}
                     onChange={setResetNewPassword}
@@ -1062,9 +1072,9 @@ export function AuthView({
                 </FormField>
 
                 <button
                   type="submit"
-                  disabled={loading || !bootstrap.passcodeRequired}
+                  disabled={loading || recoveryDisabled}
                   className={`${primaryBtnClass} w-full h-11 mt-1`}
                 >
                   {loading ? (
                     <span className="w-4 h-4 rounded-full border-2 border-current/30 border-t-current animate-spin" />
````

### `src/client/i18n.ts`
````diff
diff --git a/src/client/i18n.ts b/src/client/i18n.ts
index 88075fa..44568fd 100644
--- a/src/client/i18n.ts
+++ b/src/client/i18n.ts
@@ -127,8 +127,10 @@ export const translations = {
     ownerResetDesc:
       'أدخل بريد مالك المنصة ورمز التهيئة SHIPVERSE_OWNER_PASSCODE (16 حرفًا على الأقل) لتعيين كلمة مرور جديدة مختلفة عن الرمز. سيتم إنهاء جميع الجلسات النشطة تلقائيًا.',
     ownerResetUnavailableNote:
       'استعادة كلمة المرور غير مفعّلة لأن متغير البيئة SHIPVERSE_OWNER_PASSCODE غير مضبوط (أو أقل من 16 حرفًا) على الخادم. اضبطه في إعدادات الأسرار (Secrets) ثم أعد المحاولة.',
+    apiUnavailableNote:
+      'تعذّر الاتصال بخدمة SHIPVERSE أو أنها لا ترد بشكل صحيح، لذلك لا يمكن التحقق من إعدادات الخادم الآن. أعد المحاولة بعد قليل أو تواصل مع مسؤول النظام.',
     newPasswordLabel: 'كلمة المرور الجديدة',
     resetPasswordButton: 'تحديث كلمة المرور',
     resettingPassword: 'جاري التحديث...',
     ownerResetSuccess: 'تم تحديث كلمة المرور وإنهاء جميع الجلسات السابقة. يمكنك تسجيل الدخول الآن.',
@@ -435,8 +437,10 @@ export const translations = {
     ownerResetDesc:
       'Enter the primary owner email and the server SHIPVERSE_OWNER_PASSCODE secret (at least 16 characters) to set a new password different from the passcode. All active sessions will be revoked.',
     ownerResetUnavailableNote:
       'Password recovery is unavailable because SHIPVERSE_OWNER_PASSCODE is not configured (or is shorter than 16 characters) on the server. Set it in your Secrets settings and try again.',
+    apiUnavailableNote:
+      'Cannot reach the SHIPVERSE service, or it is not responding correctly, so server settings cannot be checked right now. Try again shortly or contact your system administrator.',
     newPasswordLabel: 'New password',
     resetPasswordButton: 'Update password',
     resettingPassword: 'Updating...',
     ownerResetSuccess: 'Password updated and previous sessions revoked. You can sign in now.',
````

### `wrangler.toml`
````diff
diff --git a/wrangler.toml b/wrangler.toml
index 67b412b..7a70a15 100644
--- a/wrangler.toml
+++ b/wrangler.toml
@@ -2,8 +2,18 @@
 # IMPORTANT: Do NOT run `wrangler deploy` or `wrangler d1 migrations apply --remote`
 # without explicit operator approval.
 # Never store secrets or passcodes in this file.
 # Set secrets via: wrangler secret put SHIPVERSE_OWNER_PASSCODE --env production
+#
+# NOTE (actual deployment = Cloudflare Pages, Advanced Mode):
+# The live site is the Pages project "shipverse" connected to GitHub. Pages does NOT read this
+# file (it has no `pages_build_output_dir`), so `main`, `[assets]` and `[env.*]` below are
+# Workers-only settings and are ignored there. Pages uses its dashboard configuration:
+# D1 binding `DB`, secret SHIPVERSE_OWNER_PASSCODE and compatibility settings (a compatibility
+# date >= 2026-08-04 enables nodejs_compat by default).
+# Do NOT add `pages_build_output_dir` here: it would make this file the source of truth and
+# override the dashboard bindings. The API is built into dist/_worker.js by
+# `npm run build` (scripts/build-pages-worker.mjs); public/_routes.json routes /api/* to it.
 
 name = "shipverse"
 main = "src/worker.ts"
 compatibility_date = "2025-02-01"
````

### `CLOUDFLARE_SETUP.md`
````diff
diff --git a/CLOUDFLARE_SETUP.md b/CLOUDFLARE_SETUP.md
index fe15e07..047341c 100644
--- a/CLOUDFLARE_SETUP.md
+++ b/CLOUDFLARE_SETUP.md
@@ -2,8 +2,19 @@
 
 هذا الدليل مخصص لتشغيل SHIPVERSE على Cloudflare Workers وقاعدة بيانات Cloudflare D1 الحقيقية بأمان تام.
 **لم يتم تنفيذ أي اتصال أو ترحيل أو نشر على قاعدة الإنتاج في هذه المهمة.**
 
+## 0. النشر الفعلي: Cloudflare Pages (Advanced Mode)
+
+الموقع منشور كمشروع **Cloudflare Pages** باسم `shipverse` متصل بـ GitHub، وليس كـ Worker مستقل.
+
+- أمر البناء `npm run build` ينفّذ `vite build` ثم `node scripts/build-pages-worker.mjs`، فيُنتج `dist/_worker.js` (واجهة الـ API من `src/worker.ts`).
+- الملف `public/_routes.json` يوجّه `/api/*` فقط إلى الـ Worker؛ بقية الطلبات تُخدَم من الملفات الثابتة في `dist`.
+- الإعدادات (ربط D1 باسم `DB`، والسر `SHIPVERSE_OWNER_PASSCODE`، وتاريخ التوافق) تُدار من لوحة تحكم Pages، لأن Pages لا يقرأ `wrangler.toml` الحالي.
+- الأسرار في Pages منفصلة بين **Production** و**Preview**؛ اضبطها لكل بيئة تحتاجها، ولا تربط Preview بقاعدة الإنتاج.
+- تحقق سريع بعد أي نشر: `GET /api/health` يجب أن يرجع JSON، و`GET /api/auth/bootstrap-status` يجب أن يرجع `passcodeRequired: true` عند ضبط السر بطول 16 حرفًا أو أكثر.
+- أقسام `wrangler deploy` الواردة أدناه خاصة بنمط Worker المستقل ولا تُستخدم في النشر الحالي.
+
 ## 1. بيانات قاعدة البيانات المعتمدة (Production)
 
 - **Database Name:** `shipverse-db`
 - **Database ID:** `7db0f24d-a692-4cc8-900e-b90198f0c094`
````

## PART 4 — Verify (run and report the output)
1. `npm run typecheck` must pass.
2. `npx vitest run` must pass (expected: 16 test files, 66 tests).
3. `npm run build` must print `built dist/_worker.js ... externals: node:crypto`, and `dist/` must contain `_worker.js` and `_routes.json`.
4. List every file you created or modified. Do not deploy.

If something does not apply cleanly, STOP and tell me which hunk failed instead of improvising.
