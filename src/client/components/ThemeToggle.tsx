import type { Locale } from '../../shared/types.ts';
import { t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import { useTheme } from '../theme.tsx';

/**
 * Accessible global theme toggle powered by the centralized Lucide icon registry.
 * Displays Sun icon in Light Mode and Moon icon in Dark Mode with tooltips & AR/EN ARIA labels.
 */
export function ThemeToggle({ locale }: { locale: Locale }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const label = isDark ? t(locale, 'switchToLightMode') : t(locale, 'switchToDarkMode');
  const currentLabel = isDark ? t(locale, 'themeDark') : t(locale, 'themeLight');

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      className="group inline-flex items-center justify-center gap-1.5 w-10 h-10 sm:w-auto sm:h-9 px-0 sm:px-3 text-xs font-medium text-[var(--sv-text-secondary)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl sm:rounded-lg hover:bg-[var(--sv-surface-subtle)] hover:border-[var(--sv-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]/40 transition-all active:scale-95 whitespace-nowrap shrink-0 cursor-pointer shadow-[var(--sv-shadow-xs)]"
    >
      <AppIcon
        name={isDark ? 'moon' : 'sun'}
        variant="header"
        duotone
        className={`transition-transform duration-200 group-hover:rotate-12 ${
          isDark ? 'text-[var(--sv-accent-text)]' : 'text-amber-500'
        }`}
      />
      <span className="hidden sm:inline">{currentLabel}</span>
    </button>
  );
}
