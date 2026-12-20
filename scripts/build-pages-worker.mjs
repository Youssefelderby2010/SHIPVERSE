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
