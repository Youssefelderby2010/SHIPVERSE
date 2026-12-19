import { useState } from 'react';
import type { Locale, NotificationDTO } from '../../shared/types.ts';
import { apiRequest, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import { EmptyState, formatDateTime, secondaryBtnClass } from './UiPrimitives.tsx';

export function NotificationsView({
  locale,
  notifications,
  unreadCount,
  onReload,
  onError,
}: {
  locale: Locale;
  notifications: NotificationDTO[];
  unreadCount: number;
  onReload: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  const handleMarkRead = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/tenant/notifications/${id}/read`, { method: 'POST' });
      await onReload();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleMarkAll = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/tenant/notifications/read-all', { method: 'POST' });
      await onReload();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--sv-text-subtle)]">
          {locale === 'ar'
            ? `لديك ${unreadCount} إشعار غير مقروء.`
            : `You have ${unreadCount} unread notifications.`}
        </p>
        {unreadCount > 0 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleMarkAll()}
            className={secondaryBtnClass}
          >
            <AppIcon name="checkAll" variant="table" />
            <span>{locale === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all as read'}</span>
          </button>
        ) : null}
      </div>

      {notifications.length === 0 ? (
        <EmptyState
          icon="notifications"
          title={locale === 'ar' ? 'لا توجد إشعارات بعد' : 'No notifications yet'}
          description={
            locale === 'ar'
              ? 'ستصل الإشعارات تلقائيًا عند تعيين الشحنات أو تغيير حالتها أو تحديث الاشتراك.'
              : 'Notifications appear automatically for assignments, shipment updates, and subscription changes.'
          }
        />
      ) : (
        <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl divide-y divide-[var(--sv-border-subtle)] overflow-hidden shadow-[var(--sv-shadow-xs)]">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4 transition-colors ${
                n.isRead ? '' : 'bg-[var(--sv-accent-soft)]/35'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  {!n.isRead ? (
                    <span className="w-2 h-2 rounded-full bg-[var(--sv-accent)] shrink-0" />
                  ) : null}
                  <h3 className="text-sm font-semibold text-[var(--sv-text)]">
                    {locale === 'ar' ? n.titleAr : n.titleEn}
                  </h3>
                </div>
                <p className="text-xs text-[var(--sv-text-secondary)] leading-relaxed">
                  {locale === 'ar' ? n.bodyAr : n.bodyEn}
                </p>
                <p className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums">
                  {formatDateTime(n.createdAt, locale)}
                </p>
              </div>
              {!n.isRead ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleMarkRead(n.id)}
                  className="shrink-0 min-h-[40px] sm:min-h-0 sm:h-8 px-3 text-xs font-medium rounded-xl sm:rounded-lg border border-[var(--sv-border)] hover:bg-[var(--sv-surface-subtle)] active:scale-95 transition-all text-[var(--sv-text-secondary)] cursor-pointer self-start"
                >
                  {locale === 'ar' ? 'تمت القراءة' : 'Mark read'}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
