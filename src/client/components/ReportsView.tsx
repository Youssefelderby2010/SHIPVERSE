import { useState } from 'react';
import { formatMinorUnits, type Locale, type ReportsSummaryDTO } from '../../shared/types.ts';
import { apiDownloadBlob } from '../api.ts';
import { statusLabel, t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import {
  EmptyState,
  KpiCard,
  SectionCard,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableHeadClass,
  tableRowClass,
} from './UiPrimitives.tsx';

export function ReportsView({
  locale,
  summary,
  onError,
}: {
  locale: Locale;
  summary: ReportsSummaryDTO | null;
  onError: (msg: string) => void;
}) {
  const [downloading, setDownloading] = useState(false);

  const handleDownloadCsv = async () => {
    setDownloading(true);
    try {
      const blob = await apiDownloadBlob('/api/tenant/reports/export/shipments.csv');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'shipverse-shipments.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      onError(t(locale, 'errorGeneric'));
    } finally {
      setDownloading(false);
    }
  };

  if (!summary) {
    return (
      <EmptyState
        icon="analytics"
        title={locale === 'ar' ? 'جاري تجهيز التقارير' : 'Preparing reports'}
        description={t(locale, 'realDataNotice')}
      />
    );
  }

  const maxStatusCount = Math.max(1, ...summary.byStatus.map((s) => s.count));
  const maxDaily = Math.max(1, ...summary.dailyVolume.map((d) => Math.max(d.created, d.delivered)));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-[var(--sv-text-subtle)]">{t(locale, 'realDataNotice')}</p>
        <button
          type="button"
          onClick={() => void handleDownloadCsv()}
          disabled={downloading}
          className={`${secondaryBtnClass} w-full sm:w-auto`}
        >
          <AppIcon name="download" variant="table" />
          <span>
            {downloading
              ? t(locale, 'loading')
              : locale === 'ar'
                ? 'تصدير الشحنات CSV'
                : 'Export Shipments CSV'}
          </span>
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <KpiCard
          label={locale === 'ar' ? 'إجمالي الشحنات' : 'Total Shipments'}
          value={summary.totals.shipments}
          sublabel={`${summary.totals.deliveryRatePct}% ${locale === 'ar' ? 'نجاح تسليم' : 'delivered'}`}
          progress={summary.totals.deliveryRatePct}
          icon="shipments"
        />
        <KpiCard
          label={locale === 'ar' ? 'إجمالي المحصّل' : 'Collected'}
          value={formatMinorUnits(summary.totals.collectedCents, summary.currencyCode, locale)}
          sublabel={`${locale === 'ar' ? 'مسوّى:' : 'Settled:'} ${formatMinorUnits(summary.totals.settledCents, summary.currencyCode, locale)}`}
          icon="finance"
        />
        <KpiCard
          label={locale === 'ar' ? 'عهد المندوبين غير المسواة' : 'Unsettled Custody'}
          value={formatMinorUnits(summary.totals.unsettledCents, summary.currencyCode, locale)}
          sublabel={`${locale === 'ar' ? 'رسوم توصيل:' : 'Fees:'} ${formatMinorUnits(summary.totals.deliveryFeesCents, summary.currencyCode, locale)}`}
          icon="couriers"
        />
        <KpiCard
          label={locale === 'ar' ? 'المرتجعات والشكاوى المفتوحة' : 'Pending Returns & Complaints'}
          value={summary.totals.pendingReturns + summary.totals.openComplaints}
          sublabel={`${summary.totals.pendingReturns} / ${summary.totals.openComplaints}`}
          icon="returns"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title={locale === 'ar' ? 'توزيع حالات الشحنات' : 'Shipments by Status'}
          subtitle={
            locale === 'ar' ? 'إحصائيات مباشرة من قاعدة البيانات' : 'Live database breakdown'
          }
        >
          {summary.byStatus.length === 0 ? (
            <p className="text-xs text-[var(--sv-text-subtle)]">{t(locale, 'noData')}</p>
          ) : (
            <div className="space-y-3">
              {summary.byStatus.map((row) => (
                <div key={row.status} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--sv-text-secondary)]">
                      {statusLabel(locale, row.status)}
                    </span>
                    <span className="font-semibold text-[var(--sv-text)] tabular-nums">
                      {row.count}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--sv-chart-track)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--sv-accent)] transition-all"
                      style={{ width: `${Math.round((row.count / maxStatusCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={
            locale === 'ar'
              ? 'الحركة اليومية (إنشاء مقابل تسليم)'
              : 'Daily Volume (Created vs Delivered)'
          }
          subtitle={
            locale === 'ar' ? 'آخر الأيام النشطة المسجلة' : 'Recent active days from live records'
          }
        >
          {summary.dailyVolume.length === 0 ? (
            <p className="text-xs text-[var(--sv-text-subtle)]">{t(locale, 'noData')}</p>
          ) : (
            <div className="space-y-3">
              {summary.dailyVolume.map((day) => (
                <div
                  key={day.date}
                  className="grid grid-cols-[88px_1fr_auto] items-center gap-3 text-xs"
                >
                  <span className="font-mono text-[var(--sv-text-subtle)] tabular-nums" dir="ltr">
                    {day.date}
                  </span>
                  <div className="space-y-1">
                    <div className="h-2 rounded-full bg-[var(--sv-chart-track)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--sv-accent)]"
                        style={{ width: `${Math.round((day.created / maxDaily) * 100)}%` }}
                      />
                    </div>
                    <div className="h-2 rounded-full bg-[var(--sv-chart-track)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--sv-success)]"
                        style={{ width: `${Math.round((day.delivered / maxDaily) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <span className="tabular-nums text-[var(--sv-text-secondary)] font-medium">
                    {day.created} / {day.delivered}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <SectionCard title={locale === 'ar' ? 'أداء الفروع' : 'Branch Performance'} padded={false}>
        {summary.byBranch.length === 0 ? (
          <div className="p-5 text-xs text-[var(--sv-text-subtle)]">{t(locale, 'noData')}</div>
        ) : (
          <div className="overflow-x-auto [-webkit-overflow-scrolling:touch]">
            <table className="w-full min-w-[540px] text-sm text-start">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="px-4 py-3 text-start">{t(locale, 'branchLabel')}</th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'الشحنات' : 'Shipments'}
                  </th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'مسلّمة' : 'Delivered'}
                  </th>
                  <th className="px-4 py-3 text-start">{locale === 'ar' ? 'فاشلة' : 'Failed'}</th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'حجم COD' : 'COD Volume'}
                  </th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'رسوم التوصيل' : 'Delivery Fees'}
                  </th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {summary.byBranch.map((b) => (
                  <tr key={b.branchId} className={tableRowClass}>
                    <td className="px-4 py-3 font-medium text-[var(--sv-text)]">
                      {b.branchNameAr}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs">{b.totalShipments}</td>
                    <td className="px-4 py-3 tabular-nums text-xs text-[var(--sv-success-text)] font-medium">
                      {b.deliveredShipments}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs text-[var(--sv-danger-text)]">
                      {b.failedShipments}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs">
                      {formatMinorUnits(b.codCents, summary.currencyCode, locale)}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs">
                      {formatMinorUnits(b.feesCents, summary.currencyCode, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SectionCard
        title={locale === 'ar' ? 'أداء المندوبين والعهد' : 'Courier Performance & Custody'}
        padded={false}
      >
        {summary.byCourier.length === 0 ? (
          <div className="p-5 text-xs text-[var(--sv-text-subtle)]">{t(locale, 'noData')}</div>
        ) : (
          <div className="overflow-x-auto [-webkit-overflow-scrolling:touch]">
            <table className="w-full min-w-[540px] text-sm text-start">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'المندوب' : 'Courier'}
                  </th>
                  <th className="px-4 py-3 text-start">{locale === 'ar' ? 'مسندة' : 'Assigned'}</th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'مسلّمة' : 'Delivered'}
                  </th>
                  <th className="px-4 py-3 text-start">{locale === 'ar' ? 'فاشلة' : 'Failed'}</th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'غير مسواة' : 'Unsettled'}
                  </th>
                  <th className="px-4 py-3 text-start">{locale === 'ar' ? 'مسواة' : 'Settled'}</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {summary.byCourier.map((c) => (
                  <tr key={c.courierId} className={tableRowClass}>
                    <td className="px-4 py-3 font-medium text-[var(--sv-text)]">{c.courierName}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{c.assignedShipments}</td>
                    <td className="px-4 py-3 tabular-nums text-xs text-[var(--sv-success-text)] font-medium">
                      {c.deliveredShipments}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs text-[var(--sv-danger-text)]">
                      {c.failedShipments}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs">
                      {formatMinorUnits(c.unsettledCents, summary.currencyCode, locale)}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs">
                      {formatMinorUnits(c.settledCents, summary.currencyCode, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
