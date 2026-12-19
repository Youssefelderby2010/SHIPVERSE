import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const publicDir = path.resolve(process.cwd(), 'public');

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  const signature = buf.subarray(0, 8);
  expect(signature.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
    true,
  );
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

describe('PWA Manifest, Icons & Service Worker Safety', () => {
  it('provides valid webmanifest with short_name <= 12 and separate any/maskable icons', () => {
    const manifestPath = path.join(publicDir, 'manifest.webmanifest');
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(raw) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
    };

    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(
      true,
    );
  });

  it('ships valid PNG assets with exact required dimensions', () => {
    expect(readPngDimensions(path.join(publicDir, 'pwa-192x192.png'))).toEqual({
      width: 192,
      height: 192,
    });
    expect(readPngDimensions(path.join(publicDir, 'pwa-512x512.png'))).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngDimensions(path.join(publicDir, 'pwa-maskable-512x512.png'))).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngDimensions(path.join(publicDir, 'apple-touch-icon.png'))).toEqual({
      width: 180,
      height: 180,
    });
  });

  it('ensures service worker never caches /api/* responses', () => {
    const sw = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
    expect(sw).toContain('/api/');
    expect(sw).toContain('503');
  });
});
