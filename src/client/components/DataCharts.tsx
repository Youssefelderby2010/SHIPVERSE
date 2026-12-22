import type { AuditLogDTO, Locale } from '../../shared/types.ts';
import { t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import { formatDateTime, StatusText } from './UiPrimitives.tsx';

export interface DistributionSegment {
  key: string;
  label: string;
  count: number;
  color: string;
}

/**
 * Real-data-only horizontal distribution bar chart.
 * Displays a dignified empty state when total count is zero — never fabricates metrics.
 */
export function DistributionChart({
  segments,
  emptyText,
}: {
  segments: DistributionSegment[];
  emptyText: string;
}) {
  const total = segments.reduce((sum, item) => sum + item.count, 0);

  if (total === 0) {
    return (
      <div className="py-8 text-center">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[var(--sv-accent-soft)] to-[var(--sv-surface-subtle)] border border-[var(--sv-border)] shadow-[var(--sv-shadow-xs)] flex items-center justify-center text-[var(--sv-accent-text)] mx-auto">
          <AppIcon name="analytics" size={22} duotone />
        </div>
        <p className="mt-3 text-xs text-[var(--sv-text-subtle)] max-w-xs mx-auto leading-relaxed">
          {emptyText}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Stacked proportional SVG/CSS bar */}
      <div
        className="h-3 w-full bg-[var(--sv-chart-track)] rounded-full overflow-hidden flex gap-0.5"
        role="img"
        aria-label={segments.map((s) => `${s.label}: ${s.count}`).join(', ')}
      >
        {segments
          .filter((s) => s.count > 0)
          .map((segment) => (
            <div
              key={segment.key}
              style={{
                width: `${(segment.count / total) * 100}%`,
                backgroundColor: segment.color,
              }}
              className="h-full first:rounded-s-full last:rounded-e-full transition-all duration-300"
              title={`${segment.label}: ${segment.count}`}
            />
          ))}
      </div>

      {/* Tabular legend */}
      <div className="space-y-2.5">
        {segments.map((segment) => {
          const pct = Math.round((segment.count / total) * 100);
          return (
            <div key={segment.key} className="flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: segment.color }}
                  aria-hidden="true"
                />
                <span className="text-[var(--sv-text-secondary)] truncate">{segment.label}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0 tabular-nums">
                <span className="text-[var(--sv-text-subtle)]">{pct}%</span>
                <span className="font-semibold text-[var(--sv-text)] min-w-[2ch] text-end">
                  {segment.count}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface QuotaItem {
  key: string;
  label: string;
  used: number;
  max: number;
  icon: 'branches' | 'users' | 'couriers';
}

export function QuotaMeters({ items }: { items: QuotaItem[] }) {
  return (
    <div className="space-y-5">
      {items.map((item) => {
        const pct = item.max > 0 ? Math.min(100, Math.round((item.used / item.max) * 100)) : 0;
        const barColor =
          pct >= 100 ? 'var(--sv-danger)' : pct >= 80 ? 'var(--sv-warning)' : 'var(--sv-accent)';
        return (
          <div key={item.key} className="space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-[var(--sv-text-secondary)] font-medium">
                <span className="w-6 h-6 rounded-md bg-[var(--sv-surface-subtle)] border border-[var(--sv-border-subtle)] inline-flex items-center justify-center text-[var(--sv-accent-text)] shrink-0">
                  <AppIcon name={item.icon} variant="inline" duotone />
                </span>
                <span>{item.label}</span>
              </div>
              <div className="tabular-nums text-[var(--sv-text)] font-semibold">
                {item.used}{' '}
                <span className="text-[var(--sv-text-subtle)] font-normal">/ {item.max}</span>
                <span className="ms-2 text-[var(--sv-text-subtle)] font-normal">({pct}%)</span>
              </div>
            </div>
            <div className="h-2 w-full bg-[var(--sv-chart-track)] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${pct}%`, backgroundColor: barColor }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ActivityFeed({
  logs,
  locale,
  showTenant = false,
}: {
  logs: AuditLogDTO[];
  locale: Locale;
  showTenant?: boolean;
}) {
  if (logs.length === 0) {
    return (
      <div className="py-8 text-center">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[var(--sv-accent-soft)] to-[var(--sv-surface-subtle)] border border-[var(--sv-border)] shadow-[var(--sv-shadow-xs)] flex items-center justify-center text-[var(--sv-accent-text)] mx-auto">
          <AppIcon name="clock" size={22} duotone />
        </div>
        <p className="mt-3 text-xs text-[var(--sv-text-subtle)]">{t(locale, 'noActivityYet')}</p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-[var(--sv-border-subtle)]">
      {logs.slice(0, 6).map((log) => (
        <div
          key={log.id}
          className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-mono font-medium text-[var(--sv-text)] truncate">
                {log.action}
              </span>
              <StatusText status={log.outcome} locale={locale} />
            </div>
            <div className="text-xs text-[var(--sv-text-subtle)] truncate">
              <span className="font-mono">{log.actorEmail ?? log.actorType}</span>
              {showTenant && log.tenantNameAr ? <span> · {log.tenantNameAr}</span> : null}
            </div>
          </div>
          <span className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums whitespace-nowrap shrink-0">
            {formatDateTime(log.createdAt, locale)}
          </span>
        </div>
      ))}
    </div>
  );
}
