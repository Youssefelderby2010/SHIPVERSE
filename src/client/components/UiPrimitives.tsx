import { useEffect, type ReactNode } from 'react';
import type { Locale } from '../../shared/types.ts';
import { statusLabel } from '../i18n.ts';
import { AppIcon, type ShipverseIconName } from '../icons.tsx';

/**
 * Refined enterprise status badge — compact bordered label pairing semantic color + explicit text.
 * Never communicates status by hue alone.
 */
export function StatusText({ status, locale }: { status: string; locale: Locale }) {
  const tone =
    status === 'active' ||
    status === 'approved' ||
    status === 'success' ||
    status === 'delivered' ||
    status === 'collected' ||
    status === 'settled' ||
    status === 'completed' ||
    status === 'resolved'
      ? 'text-[var(--sv-success-text)] bg-[var(--sv-success-soft)] border-[var(--sv-success-soft-border)]'
      : status === 'pending_review' ||
          status === 'trial' ||
          status === 'past_due' ||
          status === 'out_for_delivery' ||
          status === 'in_transit' ||
          status === 'picked_up' ||
          status === 'requested' ||
          status === 'investigating' ||
          status === 'return_requested' ||
          status === 'received_at_branch' ||
          status === 'open'
        ? 'text-[var(--sv-warning-text)] bg-[var(--sv-warning-soft)] border-[var(--sv-warning-soft-border)]'
        : status === 'suspended' ||
            status === 'rejected' ||
            status === 'denied' ||
            status === 'failure' ||
            status === 'cancelled' ||
            status === 'delivery_failed' ||
            status === 'disputed' ||
            status === 'returned'
          ? 'text-[var(--sv-danger-text)] bg-[var(--sv-danger-soft)] border-[var(--sv-danger-soft-border)]'
          : status === 'confirmed' || status === 'created'
            ? 'text-[var(--sv-accent-text)] bg-[var(--sv-accent-soft)] border-[var(--sv-accent-soft-border)]'
            : 'text-[var(--sv-text-muted)] bg-[var(--sv-surface-subtle)] border-[var(--sv-border)]';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold leading-4 rounded-md border whitespace-nowrap ${tone}`}
    >
      {statusLabel(locale, status)}
    </span>
  );
}

export function KpiCard({
  label,
  value,
  sublabel,
  icon,
  progress,
}: {
  label: string;
  value: number | string;
  sublabel?: string;
  icon: ShipverseIconName;
  progress?: number | null;
}) {
  const pct =
    typeof progress === 'number' && Number.isFinite(progress)
      ? Math.max(0, Math.min(100, progress))
      : null;

  return (
    <div className="group bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl p-3.5 sm:p-5 shadow-[var(--sv-shadow-xs)] hover:border-[var(--sv-border-strong)] transition-colors min-w-0">
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        <span className="text-[11px] sm:text-xs font-medium text-[var(--sv-text-subtle)] leading-4 sm:leading-5 min-w-0 break-words">
          {label}
        </span>
        <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-[var(--sv-accent-soft)] to-[var(--sv-blue-soft)] border border-[var(--sv-accent-soft-border)] flex items-center justify-center text-[var(--sv-accent-text)] shrink-0 shadow-[var(--sv-shadow-xs)] transition-transform duration-200 group-hover:scale-105">
          <AppIcon name={icon} variant="kpi" duotone />
        </span>
      </div>
      <div className="mt-2.5 sm:mt-3 flex flex-wrap items-baseline gap-1.5 sm:gap-2 min-w-0">
        <span className="text-xl sm:text-[28px] font-semibold tracking-tight text-[var(--sv-text)] tabular-nums truncate">
          {value}
        </span>
        {sublabel ? (
          <span className="text-[11px] sm:text-xs font-medium text-[var(--sv-text-subtle)] tabular-nums truncate">
            {sublabel}
          </span>
        ) : null}
      </div>
      {pct !== null ? (
        <div className="mt-3 sm:mt-3.5 h-1.5 w-full bg-[var(--sv-chart-track)] rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${pct}%`,
              backgroundColor:
                pct >= 100
                  ? 'var(--sv-danger)'
                  : pct >= 80
                    ? 'var(--sv-warning)'
                    : 'var(--sv-accent)',
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Backwards-compatible alias kept for any shared caller */
export function MetricBlock({
  label,
  value,
  sublabel,
  icon = 'analytics',
}: {
  label: string;
  value: number | string;
  sublabel?: string;
  icon?: ShipverseIconName;
}) {
  return <KpiCard label={label} value={value} sublabel={sublabel} icon={icon} />;
}

export function SectionCard({
  title,
  subtitle,
  action,
  children,
  padded = true,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  padded?: boolean;
}) {
  return (
    <section className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl shadow-[var(--sv-shadow-xs)] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[var(--sv-border-subtle)]">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--sv-text)]">{title}</h2>
          {subtitle ? (
            <p className="mt-0.5 text-xs text-[var(--sv-text-subtle)]">{subtitle}</p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className={padded ? 'p-4 sm:p-5' : ''}>{children}</div>
    </section>
  );
}

export function DataToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  filters,
  count,
  countLabel,
  hasActiveFilters,
  onClearFilters,
  clearLabel,
}: {
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder: string;
  filters?: ReactNode;
  count: number;
  countLabel: string;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  clearLabel: string;
}) {
  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl p-3 shadow-[var(--sv-shadow-xs)]">
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 min-w-0">
        <div className="relative flex-1 min-w-0 max-w-md">
          <AppIcon
            name="search"
            variant="table"
            className="absolute top-1/2 -translate-y-1/2 start-3 text-[var(--sv-text-subtle)] pointer-events-none"
          />
          <input
            type="search"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full min-h-[44px] sm:min-h-0 sm:h-9 ps-9 pe-3 text-base sm:text-sm bg-[var(--sv-surface-inset)] border border-[var(--sv-border)] rounded-xl sm:rounded-lg text-[var(--sv-text)] placeholder:text-[var(--sv-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--sv-accent)]/25 focus:border-[var(--sv-accent)] transition-colors"
          />
        </div>
        {filters ? (
          <div className="flex flex-wrap items-center gap-2">
            <AppIcon
              name="filter"
              variant="table"
              className="text-[var(--sv-text-subtle)] hidden sm:block"
            />
            {filters}
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 px-1">
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--sv-accent-text)] hover:underline cursor-pointer whitespace-nowrap"
          >
            <AppIcon name="clearFilters" variant="inline" />
            <span>{clearLabel}</span>
          </button>
        ) : null}
        <span className="text-xs font-medium text-[var(--sv-text-subtle)] tabular-nums whitespace-nowrap">
          {count} {countLabel}
        </span>
      </div>
    </div>
  );
}

export function IconButton({
  icon,
  label,
  onClick,
  tone = 'neutral',
  disabled = false,
}: {
  icon: ShipverseIconName;
  label: string;
  onClick: () => void;
  tone?: 'neutral' | 'accent' | 'danger';
  disabled?: boolean;
}) {
  const toneClass =
    tone === 'danger'
      ? 'text-[var(--sv-danger-text)] hover:bg-[var(--sv-danger-soft)] hover:border-[var(--sv-danger-soft-border)]'
      : tone === 'accent'
        ? 'text-[var(--sv-accent-text)] hover:bg-[var(--sv-accent-soft)] hover:border-[var(--sv-accent-soft-border)]'
        : 'text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`group inline-flex items-center justify-center w-10 h-10 sm:w-8 sm:h-8 rounded-xl sm:rounded-lg border border-transparent transition-all duration-150 cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]/35 ${toneClass}`}
    >
      <AppIcon name={icon} variant="table" className="transition-transform duration-150 group-hover:scale-105" />
    </button>
  );
}

export function AlertBanner({
  tone,
  message,
  onDismiss,
  dismissLabel,
}: {
  tone: 'error' | 'success' | 'warning';
  message: string;
  onDismiss?: () => void;
  dismissLabel?: string;
}) {
  const cls =
    tone === 'error'
      ? errorBannerClass
      : tone === 'success'
        ? noticeBannerClass
        : warningBannerClass;
  const icon: ShipverseIconName =
    tone === 'error' ? 'error' : tone === 'success' ? 'success' : 'warning';

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`${cls} flex items-center justify-between gap-3`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-7 h-7 rounded-lg bg-current/10 inline-flex items-center justify-center shrink-0">
          <AppIcon name={icon} variant="action" duotone />
        </span>
        <span className="leading-snug">{message}</span>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          title={dismissLabel}
          aria-label={dismissLabel ?? 'Dismiss'}
          className="p-1 rounded-md opacity-75 hover:opacity-100 transition-opacity cursor-pointer shrink-0"
        >
          <AppIcon name="close" variant="table" />
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon = 'info',
  action,
}: {
  title: string;
  description: string;
  icon?: ShipverseIconName;
  action?: ReactNode;
}) {
  return (
    <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl px-6 py-12 text-center shadow-[var(--sv-shadow-xs)]">
      <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[var(--sv-accent-soft)] to-[var(--sv-surface-subtle)] border border-[var(--sv-border)] shadow-[var(--sv-shadow-xs)] flex items-center justify-center text-[var(--sv-accent-text)] mx-auto">
        <AppIcon name={icon} size={24} duotone />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-[var(--sv-text)]">{title}</h3>
      <p className="mt-1.5 text-sm text-[var(--sv-text-subtle)] max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function TableSkeleton({ rows = 4, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl overflow-hidden shadow-[var(--sv-shadow-xs)]">
      <div className="h-11 bg-[var(--sv-surface-subtle)] border-b border-[var(--sv-border)]" />
      <div className="divide-y divide-[var(--sv-border-subtle)]">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            className="grid gap-4 px-5 py-4"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((__, cIdx) => (
              <div key={cIdx} className="h-4 bg-[var(--sv-skeleton)] rounded animate-pulse" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  wide = false,
  closeLabel = 'Close',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  closeLabel?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[var(--sv-overlay)] backdrop-blur-[2px] p-0 sm:p-4 sv-animate-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shipverse-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'} bg-[var(--sv-surface)] border-t sm:border border-[var(--sv-border)] rounded-t-3xl sm:rounded-xl shadow-[var(--sv-shadow-modal)] max-h-[92dvh] sm:max-h-[90vh] flex flex-col sv-animate-modal`}
      >
        {/* Mobile sheet drag handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <span className="w-10 h-1 rounded-full bg-[var(--sv-border-strong)]" />
        </div>
        <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-3 sm:py-4 border-b border-[var(--sv-border)] shrink-0">
          <h2
            id="shipverse-modal-title"
            className="text-base font-semibold text-[var(--sv-text)] truncate"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-xl sm:rounded-lg text-[var(--sv-text-subtle)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] transition-colors cursor-pointer shrink-0 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]/35"
            aria-label={closeLabel}
            title={closeLabel}
          >
            <AppIcon name="close" variant="action" />
          </button>
        </div>
        <div className="p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6 overflow-y-auto overscroll-contain">
          {children}
        </div>
      </div>
    </div>
  );
}

export function FormField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-[var(--sv-text-secondary)]">{label}</span>
      {children}
      {hint ? <span className="block text-[11px] text-[var(--sv-text-subtle)]">{hint}</span> : null}
    </label>
  );
}

export const inputClass =
  'w-full min-h-[44px] sm:min-h-0 sm:h-10 px-3 text-base sm:text-sm bg-[var(--sv-surface-inset)] border border-[var(--sv-border-strong)] rounded-xl sm:rounded-lg text-[var(--sv-text)] placeholder:text-[var(--sv-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--sv-accent)]/25 focus:border-[var(--sv-accent)] disabled:opacity-60 disabled:bg-[var(--sv-surface-subtle)] transition-colors';

export const textareaClass =
  'w-full px-3 py-2.5 text-base sm:text-sm bg-[var(--sv-surface-inset)] border border-[var(--sv-border-strong)] rounded-xl sm:rounded-lg text-[var(--sv-text)] placeholder:text-[var(--sv-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--sv-accent)]/25 focus:border-[var(--sv-accent)] disabled:opacity-60 disabled:bg-[var(--sv-surface-subtle)] transition-colors';

export const filterSelectClass =
  'min-h-[40px] sm:min-h-0 sm:h-9 px-3 text-xs font-medium bg-[var(--sv-surface-inset)] border border-[var(--sv-border)] rounded-xl sm:rounded-lg text-[var(--sv-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--sv-accent)]/25 focus:border-[var(--sv-accent)] transition-colors cursor-pointer';

export const primaryBtnClass =
  'inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-0 sm:h-10 px-4 text-sm font-medium text-[var(--sv-accent-contrast)] bg-[var(--sv-accent)] hover:bg-[var(--sv-accent-hover)] rounded-xl sm:rounded-lg shadow-[var(--sv-shadow-xs)] transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]/40';

export const secondaryBtnClass =
  'inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-0 sm:h-10 px-4 text-sm font-medium text-[var(--sv-text-secondary)] bg-[var(--sv-surface)] border border-[var(--sv-border)] hover:bg-[var(--sv-surface-subtle)] hover:border-[var(--sv-border-strong)] rounded-xl sm:rounded-lg shadow-[var(--sv-shadow-xs)] transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]/30';

export const dangerBtnClass =
  'inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-0 sm:h-10 px-4 text-sm font-medium text-white bg-[var(--sv-danger)] hover:bg-[var(--sv-danger-hover)] rounded-xl sm:rounded-lg shadow-[var(--sv-shadow-xs)] transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40';

export const errorBannerClass =
  'px-4 py-3 text-sm text-[var(--sv-danger-text)] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-soft-border)] rounded-xl sm:rounded-lg';

export const noticeBannerClass =
  'px-4 py-3 text-sm text-[var(--sv-accent-text)] bg-[var(--sv-accent-soft)] border border-[var(--sv-accent-soft-border)] rounded-xl sm:rounded-lg';

export const warningBannerClass =
  'px-3.5 py-2.5 text-xs text-[var(--sv-warning-text)] bg-[var(--sv-warning-soft)] border border-[var(--sv-warning-soft-border)] rounded-xl sm:rounded-lg';

export const tableCardClass =
  'bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl overflow-x-auto [-webkit-overflow-scrolling:touch] shadow-[var(--sv-shadow-xs)]';

export const tableHeadClass =
  'bg-[var(--sv-surface-subtle)] border-b border-[var(--sv-border)] text-xs font-medium text-[var(--sv-text-muted)]';

export const tableBodyClass = 'divide-y divide-[var(--sv-border-subtle)]';

export const tableRowClass = 'hover:bg-[var(--sv-surface-hover)] transition-colors';

export function formatDateTime(iso: string | null, locale: Locale): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-u-nu-latn' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
