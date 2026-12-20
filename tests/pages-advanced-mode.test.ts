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
