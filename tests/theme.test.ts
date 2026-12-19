import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isValidTheme, resolveInitialTheme, THEME_STORAGE_KEY } from '../src/client/theme.tsx';
import { t } from '../src/client/i18n.ts';

describe('Global Light & Dark Theme System', () => {
  it('defaults to light mode when no stored preference or dark system preference exists', () => {
    expect(resolveInitialTheme(null, false)).toBe('light');
    expect(resolveInitialTheme(undefined, false)).toBe('light');
    expect(resolveInitialTheme('', false)).toBe('light');
    expect(resolveInitialTheme('invalid-value', false)).toBe('light');
  });

  it('respects system dark preference only when no explicit user preference is stored', () => {
    expect(resolveInitialTheme(null, true)).toBe('dark');
    expect(resolveInitialTheme('invalid-value', true)).toBe('dark');
    // Explicit user preference always overrides system preference
    expect(resolveInitialTheme('light', true)).toBe('light');
    expect(resolveInitialTheme('dark', false)).toBe('dark');
  });

  it('validates supported theme identifiers strictly', () => {
    expect(isValidTheme('light')).toBe(true);
    expect(isValidTheme('dark')).toBe(true);
    expect(isValidTheme('system')).toBe(false);
    expect(isValidTheme(null)).toBe(false);
    expect(THEME_STORAGE_KEY).toBe('shipverse_theme');
  });

  it('provides accessible Arabic and English labels for theme toggle', () => {
    expect(t('ar', 'switchToDarkMode').length).toBeGreaterThan(0);
    expect(t('ar', 'switchToLightMode').length).toBeGreaterThan(0);
    expect(t('ar', 'themeLight')).toBe('فاتح');
    expect(t('ar', 'themeDark')).toBe('داكن');

    expect(t('en', 'switchToDarkMode').length).toBeGreaterThan(0);
    expect(t('en', 'switchToLightMode').length).toBeGreaterThan(0);
    expect(t('en', 'themeLight')).toBe('Light');
    expect(t('en', 'themeDark')).toBe('Dark');
  });

  it('configures Tailwind v4 custom dark variant, CSS tokens, and no-flash head script', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('@custom-variant dark (&:where(.dark, .dark *));');
    expect(css).toContain(':root {');
    expect(css).toContain('.dark {');
    expect(css).toContain('--sv-canvas: #f4f6f9;');
    expect(css).toContain('--sv-canvas: #09101d;');
    expect(css).not.toContain('!important');
    expect(css).not.toContain('#000000');

    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('shipverse_theme');
    expect(html).toContain("root.classList.toggle('dark'");
  });
});
