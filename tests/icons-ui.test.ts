import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ICON_SIZES, ICON_STROKE, ShipverseIcons } from '../src/client/icons.tsx';

describe('SHIPVERSE Iconography & UI Integrity', () => {
  it('registers stroke-based Lucide icons with consistent sizing and stroke width', () => {
    expect(ICON_STROKE).toBeGreaterThanOrEqual(1.8);
    expect(ICON_STROKE).toBeLessThanOrEqual(2);
    expect(ICON_SIZES.sidebar).toBeGreaterThanOrEqual(19);
    expect(ICON_SIZES.sidebar).toBeLessThanOrEqual(21);
    expect(ICON_SIZES.header).toBeGreaterThanOrEqual(19);
    expect(ICON_SIZES.header).toBeLessThanOrEqual(20);
    expect(ICON_SIZES.table).toBeGreaterThanOrEqual(16);
    expect(ICON_SIZES.table).toBeLessThanOrEqual(18);
    expect(ICON_SIZES.action).toBe(18);

    for (const [name, component] of Object.entries(ShipverseIcons)) {
      expect(component, `Missing icon component for "${name}"`).toBeDefined();
    }
  });

  it('uses lucide-react exclusively with zero emoji or hardcoded light-only classes in client UI', () => {
    const clientDir = path.resolve(process.cwd(), 'src/client');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
      }
    };
    walk(clientDir);
    files.push(path.resolve(process.cwd(), 'src/App.tsx'));

    // Match common pictographic emoji ranges
    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(emojiRegex.test(content), `Unexpected emoji found in ${file}`).toBe(false);
      expect(content).not.toMatch(/bg-white|bg-slate-|text-slate-|border-slate-|divide-slate-/);
      // Only src/client/icons.tsx imports lucide-react directly
      if (file !== path.resolve(process.cwd(), 'src/client/icons.tsx')) {
        expect(content, `Direct lucide-react import outside registry in ${file}`).not.toContain(
          "from 'lucide-react'",
        );
      }
    }
  });
});
