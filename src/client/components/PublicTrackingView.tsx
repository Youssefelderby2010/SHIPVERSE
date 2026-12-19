import { useEffect, useState, type FormEvent } from 'react';
import type { Locale, PublicTrackingDTO } from '../../shared/types.ts';
import type { Theme } from '../theme.tsx';
import { apiRequest, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { AppIcon, BrandLogo } from '../icons.tsx';
import {
  AlertBanner,
  StatusText,
  formatDateTime,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
} from './UiPrimitives.tsx';

export function PublicTrackingView({
  locale,
  theme,
  initialTrackingNumber = '',
  onToggleLocale,
  onToggleTheme,
  onBackToLogin,
}: {
  locale: Locale;
  theme: Theme;
  initialTrackingNumber?: string;
  onToggleLocale: () => void;
  onToggleTheme: () => void;
  onBackToLogin: () => void;
}) {
  const [query, setQuery] = useState(initialTrackingNumber);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicTrackingDTO | null>(null);

  const performLookup = async (rawNumber: string) => {
    const cleaned = rawNumber.trim().toUpperCase();
    if (cleaned.length < 4) {
      setError(
        locale === 'ar'
          ? 'أدخل رقم تتبع صحيح (4 أحرف على الأقل).'
          : 'Enter a valid tracking number (at least 4 characters).',
      );
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await apiRequest<{ tracking: PublicTrackingDTO }>(
        `/api/public/track/${encodeURIComponent(cleaned)}`,
      );
      setResult(data.tracking);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialTrackingNumber.trim().length >= 4) {
      void performLookup(initialTrackingNumber);
    }
  }, [initialTrackingNumber]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void performLookup(query);
  };

  return (
    <div className="min-h-screen bg-[var(--sv-canvas)] text-[var(--sv-text)] flex flex-col">
      <header className="sticky top-0 z-30 pt-safe bg-[var(--sv-header-bg)] backdrop-blur-md border-b border-[var(--sv-border)]">
        <div className="h-14 sm:h-16 px-3.5 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <BrandLogo size={28} />
            <div className="min-w-0">
              <span className="font-bold tracking-tight text-sm sm:text-base block leading-none truncate">
                {t(locale, 'brand')}
              </span>
              <span className="hidden sm:block text-[11px] text-[var(--sv-text-subtle)] mt-0.5 truncate">
                {locale === 'ar' ? 'تتبع الشحنات العام' : 'Public Shipment Tracking'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-10 h-10 sm:w-9 sm:h-9 inline-flex items-center justify-center rounded-xl sm:rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-subtle)] active:scale-95 transition-all cursor-pointer"
              aria-label={
                theme === 'dark' ? t(locale, 'switchToLightMode') : t(locale, 'switchToDarkMode')
              }
            >
              <AppIcon name={theme === 'dark' ? 'sun' : 'moon'} variant="table" />
            </button>
            <button
              type="button"
              onClick={onToggleLocale}
              aria-label={t(locale, 'langSwitch')}
              className="min-w-[40px] h-10 sm:h-9 px-2.5 sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-subtle)] active:scale-95 transition-all text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <AppIcon name="language" variant="inline" className="hidden sm:block" />
              <span className="sm:hidden font-semibold">{locale === 'ar' ? 'EN' : 'ع'}</span>
              <span className="hidden sm:inline">{t(locale, 'langSwitch')}</span>
            </button>
            <button
              type="button"
              onClick={onBackToLogin}
              className={`${secondaryBtnClass} min-h-[40px] sm:h-9 px-3 text-xs`}
            >
              {t(locale, 'signIn')}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-7 sm:py-10 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-5 sm:space-y-6">
        <div className="space-y-2 text-center">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--sv-text)]">
            {locale === 'ar' ? 'تتبع حالة شحنتك مباشرة' : 'Track your shipment live'}
          </h1>
          <p className="text-sm text-[var(--sv-text-subtle)] max-w-xl mx-auto">
            {locale === 'ar'
              ? 'أدخل رقم التتبع لعرض المسار والخط الزمني المحدّث. لا يتم عرض أي بيانات شخصية حساسة في الصفحة العامة.'
              : 'Enter your tracking number to inspect live status and timeline events without exposing personal recipient details.'}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl p-4 sm:p-5 shadow-[var(--sv-shadow-xs)] flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <AppIcon
              name="search"
              variant="table"
              className="absolute top-1/2 -translate-y-1/2 start-3 text-[var(--sv-text-subtle)] pointer-events-none"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={locale === 'ar' ? 'مثال: SV-20261219-ABC123' : 'e.g. SV-20261219-ABC123'}
              dir="ltr"
              className={`${inputClass} ps-9 font-mono uppercase`}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className={`${primaryBtnClass} w-full sm:w-auto`}
          >
            <AppIcon name="route" variant="table" />
            <span>
              {loading ? t(locale, 'loading') : locale === 'ar' ? 'تتبع الشحنة' : 'Track Shipment'}
            </span>
          </button>
        </form>

        {error ? <AlertBanner tone="error" message={error} /> : null}

        {result ? (
          <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl shadow-[var(--sv-shadow-xs)] overflow-hidden">
            <div className="p-5 border-b border-[var(--sv-border-subtle)] flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'رقم التتبع' : 'Tracking Number'}
                </p>
                <p className="mt-1 text-lg font-mono font-semibold text-[var(--sv-text)]" dir="ltr">
                  {result.trackingNumber}
                </p>
                <p className="mt-1 text-xs text-[var(--sv-text-subtle)]">
                  {locale === 'ar'
                    ? result.companyNameAr
                    : result.companyNameEn || result.companyNameAr}
                </p>
              </div>
              <StatusText status={result.status} locale={locale} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-5 border-b border-[var(--sv-border-subtle)] text-sm">
              <div>
                <p className="text-[11px] text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'مدينة المصدر' : 'Origin'}
                </p>
                <p className="mt-1 font-medium text-[var(--sv-text)]">{result.originCity}</p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'مدينة الوجهة' : 'Destination'}
                </p>
                <p className="mt-1 font-medium text-[var(--sv-text)]">{result.recipientCity}</p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'تاريخ الإنشاء' : 'Created'}
                </p>
                <p className="mt-1 font-medium text-[var(--sv-text)] text-xs tabular-nums">
                  {formatDateTime(result.createdAt, locale)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'آخر تحديث' : 'Last Updated'}
                </p>
                <p className="mt-1 font-medium text-[var(--sv-text)] text-xs tabular-nums">
                  {formatDateTime(result.updatedAt, locale)}
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[var(--sv-text)]">
                {locale === 'ar' ? 'الخط الزمني للشحنة' : 'Shipment Timeline'}
              </h2>
              {result.events.length === 0 ? (
                <p className="text-xs text-[var(--sv-text-subtle)]">
                  {locale === 'ar'
                    ? 'لا توجد تحديثات مسجلة بعد.'
                    : 'No tracking events recorded yet.'}
                </p>
              ) : (
                <ol className="relative space-y-4 ps-6 border-s border-[var(--sv-border)]">
                  {result.events.map((event, idx) => (
                    <li key={`${event.createdAt}-${idx}`} className="relative">
                      <span className="absolute -start-[29px] top-1.5 w-2.5 h-2.5 rounded-full bg-[var(--sv-accent)] ring-4 ring-[var(--sv-surface)]" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusText status={event.statusTo || event.eventType} locale={locale} />
                        <span className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums">
                          {formatDateTime(event.createdAt, locale)}
                        </span>
                      </div>
                      {event.locationCity ? (
                        <p className="mt-1 text-xs text-[var(--sv-text-secondary)]">
                          {event.locationCity}
                        </p>
                      ) : null}
                      {event.note ? (
                        <p className="mt-0.5 text-xs text-[var(--sv-text-subtle)]">{event.note}</p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
