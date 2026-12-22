import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  formatMinorUnits,
  type CollectionDTO,
  type CourierBalanceDTO,
  type Locale,
  type NotificationDTO,
  type SessionUserInfo,
  type ShipmentDTO,
  type ShipmentStatus,
} from '../../shared/types.ts';
import type { Theme } from '../theme.tsx';
import { apiRequest, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { AppIcon, BrandLogo } from '../icons.tsx';
import { PasswordChangeModal } from './PasswordChangeModal.tsx';
import { PWAInstallButton } from './PwaComponents.tsx';
import {
  AlertBanner,
  EmptyState,
  FormField,
  Modal,
  StatusText,
  formatDateTime,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
} from './UiPrimitives.tsx';

type CourierTab = 'tasks' | 'finance' | 'notifications' | 'account';

export function CourierPwaView({
  user,
  locale,
  theme,
  onToggleLocale,
  onToggleTheme,
  onLogout,
}: {
  user: SessionUserInfo;
  locale: Locale;
  theme: Theme;
  onToggleLocale: () => void;
  onToggleTheme: () => void;
  onLogout: () => Promise<void>;
}) {
  const [tab, setTab] = useState<CourierTab>('tasks');
  const [taskFilter, setTaskFilter] = useState<'all' | 'active' | 'delivered'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [shipments, setShipments] = useState<ShipmentDTO[]>([]);
  const [collections, setCollections] = useState<CollectionDTO[]>([]);
  const [balances, setBalances] = useState<CourierBalanceDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pwModalOpen, setPwModalOpen] = useState(false);

  // Fail delivery modal
  const [failTarget, setFailTarget] = useState<ShipmentDTO | null>(null);
  const [failReason, setFailReason] = useState('');

  // Deliver modal (optional COD method)
  const [deliverTarget, setDeliverTarget] = useState<ShipmentDTO | null>(null);
  const [payMethod, setPayMethod] = useState<'cash' | 'card' | 'bank_transfer'>('cash');

  const currency = user.currencyCode || 'EGP';

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sRes, cRes, bRes, nRes] = await Promise.all([
        apiRequest<{ shipments: ShipmentDTO[] }>('/api/tenant/shipments'),
        apiRequest<{ collections: CollectionDTO[] }>('/api/tenant/collections'),
        apiRequest<{ balances: CourierBalanceDTO[] }>('/api/tenant/finance/balances'),
        apiRequest<{ notifications: NotificationDTO[]; unreadCount: number }>(
          '/api/tenant/notifications',
        ),
      ]);
      setShipments(sRes.shipments);
      setCollections(cRes.collections);
      setBalances(bRes.balances);
      setNotifications(nRes.notifications);
      setUnreadCount(nRes.unreadCount);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const quickTransition = async (
    shipment: ShipmentDTO,
    toStatus: ShipmentStatus,
    extra?: {
      failureReason?: string;
      recordCollection?: boolean;
      paymentMethod?: 'cash' | 'card' | 'bank_transfer';
    },
  ) => {
    setBusyId(shipment.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/tenant/shipments/${shipment.id}/transition`, {
        method: 'POST',
        body: {
          toStatus,
          locationCity: shipment.recipientCity,
          ...extra,
        },
      });
      await loadAll();
      setNotice(
        locale === 'ar'
          ? `تم تحديث الشحنة ${shipment.trackingNumber} بنجاح.`
          : `Updated ${shipment.trackingNumber}.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusyId(null);
    }
  };

  const handleFailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!failTarget) return;
    await quickTransition(failTarget, 'delivery_failed', { failureReason: failReason });
    setFailTarget(null);
    setFailReason('');
  };

  const handleDeliverSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!deliverTarget) return;
    await quickTransition(deliverTarget, 'delivered', {
      recordCollection: deliverTarget.paymentType === 'cod' && !deliverTarget.hasCollection,
      paymentMethod: payMethod,
    });
    setDeliverTarget(null);
  };

  const markAllRead = async () => {
    try {
      await apiRequest('/api/tenant/notifications/read-all', { method: 'POST' });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    }
  };

  const handleCopyTracking = async (id: string, trackingNumber: string) => {
    try {
      await navigator.clipboard?.writeText(trackingNumber);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const ownBalance = balances[0] ?? null;
  const activeTasks = shipments.filter(
    (s) => !['delivered', 'returned', 'cancelled'].includes(s.status),
  );
  const completedTasks = shipments.filter((s) => s.status === 'delivered');
  const visibleShipments =
    taskFilter === 'active' ? activeTasks : taskFilter === 'delivered' ? completedTasks : shipments;

  const navItems: Array<{
    id: CourierTab;
    icon: 'shipments' | 'finance' | 'notifications' | 'user';
    label: string;
    badge?: number;
  }> = [
    {
      id: 'tasks',
      icon: 'shipments',
      label: locale === 'ar' ? 'مهامي' : 'Tasks',
      badge: activeTasks.length || undefined,
    },
    { id: 'finance', icon: 'finance', label: locale === 'ar' ? 'عهدتي' : 'Custody' },
    {
      id: 'notifications',
      icon: 'notifications',
      label: locale === 'ar' ? 'التنبيهات' : 'Alerts',
      badge: unreadCount || undefined,
    },
    { id: 'account', icon: 'user', label: locale === 'ar' ? 'حسابي' : 'Account' },
  ];

  return (
    <div className="min-h-screen bg-[var(--sv-canvas)] text-[var(--sv-text)] flex flex-col">
      {/* Top App Bar — frosted translucent & slimmed for 15% mobile chrome budget */}
      <header className="sticky top-0 z-30 pt-safe bg-[var(--sv-header-bg)] backdrop-blur-md border-b border-[var(--sv-border)] shrink-0">
        <div className="h-14 lg:h-16 px-3.5 lg:px-8 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size={28} />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-none truncate">
                {user.tenantNameAr || 'SHIPVERSE'}
              </p>
              <p className="text-[11px] text-[var(--sv-text-subtle)] mt-0.5 truncate">
                {locale === 'ar' ? 'تطبيق المندوب' : 'Courier App'} · {user.fullName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton locale={locale} compact />
            <button
              type="button"
              onClick={() => void loadAll()}
              className="w-10 h-10 inline-flex items-center justify-center rounded-xl sm:rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-subtle)] active:scale-95 transition-all cursor-pointer"
              aria-label={t(locale, 'refresh')}
            >
              <AppIcon name="refresh" variant="table" />
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-10 h-10 inline-flex items-center justify-center rounded-xl sm:rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-subtle)] active:scale-95 transition-all cursor-pointer"
              aria-label={
                theme === 'dark' ? t(locale, 'switchToLightMode') : t(locale, 'switchToDarkMode')
              }
            >
              <AppIcon name={theme === 'dark' ? 'sun' : 'moon'} variant="table" />
            </button>
            <button
              type="button"
              onClick={onToggleLocale}
              className="h-10 px-3 hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-subtle)] text-xs font-medium cursor-pointer"
            >
              <AppIcon name="language" variant="inline" />
              <span>{t(locale, 'langSwitch')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Desktop horizontal tab nav */}
      <div className="hidden lg:block bg-[var(--sv-surface)] border-b border-[var(--sv-border)] px-8">
        <div className="max-w-6xl mx-auto flex items-center gap-2 h-12">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-current={tab === item.id ? 'page' : undefined}
              className={`h-9 px-4 rounded-lg inline-flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[var(--sv-accent-soft)] text-[var(--sv-accent-text)]'
                  : 'text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)]'
              }`}
            >
              <AppIcon name={item.icon} variant="table" duotone={tab === item.id} />
              <span>{item.label}</span>
              {item.badge ? (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-[var(--sv-accent)] text-white tabular-nums">
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-3.5 sm:px-4 lg:px-8 py-4 sm:py-5 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-10 space-y-4">
        {error ? (
          <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />
        ) : null}
        {notice ? (
          <AlertBanner tone="success" message={notice} onDismiss={() => setNotice(null)} />
        ) : null}

        {loading ? (
          <div className="py-16 text-center text-sm text-[var(--sv-text-subtle)]">
            {t(locale, 'loading')}
          </div>
        ) : null}

        {!loading && tab === 'tasks' ? (
          <div className="space-y-3.5 sm:space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
              <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl p-3.5 sm:p-4 min-w-0">
                <p className="text-[11px] sm:text-xs text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'شحنات نشطة' : 'Active Tasks'}
                </p>
                <p className="mt-1 text-xl sm:text-2xl font-bold tabular-nums">
                  {activeTasks.length}
                </p>
              </div>
              <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl p-3.5 sm:p-4 min-w-0">
                <p className="text-[11px] sm:text-xs text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'تم تسليمها' : 'Delivered'}
                </p>
                <p className="mt-1 text-xl sm:text-2xl font-bold text-[var(--sv-success-text)] tabular-nums">
                  {completedTasks.length}
                </p>
              </div>
              <div className="col-span-2 lg:col-span-1 bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl p-3.5 sm:p-4 min-w-0">
                <p className="text-[11px] sm:text-xs text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'العهدة غير المسواة' : 'Unsettled Custody'}
                </p>
                <p className="mt-1 text-xl sm:text-2xl font-bold text-[var(--sv-warning-text)] tabular-nums truncate">
                  {formatMinorUnits(ownBalance?.unsettledTotalCents ?? 0, currency, locale)}
                </p>
              </div>
            </div>

            {shipments.length > 0 ? (
              <div
                className="grid grid-cols-3 gap-1 p-1 bg-[var(--sv-surface-subtle)] border border-[var(--sv-border-subtle)] rounded-2xl sm:rounded-xl max-w-md"
                role="tablist"
              >
                {(
                  [
                    [
                      'all',
                      locale === 'ar' ? `الكل (${shipments.length})` : `All (${shipments.length})`,
                    ],
                    [
                      'active',
                      locale === 'ar'
                        ? `نشطة (${activeTasks.length})`
                        : `Active (${activeTasks.length})`,
                    ],
                    [
                      'delivered',
                      locale === 'ar'
                        ? `مسلّمة (${completedTasks.length})`
                        : `Done (${completedTasks.length})`,
                    ],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={taskFilter === id}
                    onClick={() => setTaskFilter(id)}
                    className={`min-h-[40px] px-2 text-xs font-medium rounded-xl sm:rounded-lg border transition-all cursor-pointer active:scale-[0.98] whitespace-nowrap truncate ${
                      taskFilter === id
                        ? 'bg-[var(--sv-surface)] text-[var(--sv-text)] border-[var(--sv-border)] shadow-[var(--sv-shadow-xs)]'
                        : 'text-[var(--sv-text-muted)] border-transparent hover:text-[var(--sv-text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}

            {visibleShipments.length === 0 ? (
              <EmptyState
                icon="shipments"
                title={
                  shipments.length === 0
                    ? locale === 'ar'
                      ? 'لا توجد شحنات مسندة إليك'
                      : 'No assigned shipments'
                    : locale === 'ar'
                      ? 'لا توجد شحنات ضمن هذا التصنيف'
                      : 'No shipments in this filter'
                }
                description={
                  shipments.length === 0
                    ? locale === 'ar'
                      ? 'ستظهر هنا جميع الشحنات المسندة لحسابك الميداني فور تعيينها.'
                      : 'Assigned shipments will appear here automatically once dispatched.'
                    : locale === 'ar'
                      ? 'جرّب التبديل إلى تبويب «الكل» لعرض جميع المهام المسندة إليك.'
                      : 'Switch to "All" to see all assigned shipments.'
                }
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
                {visibleShipments.map((s) => {
                  const busy = busyId === s.id;
                  const copied = copiedId === s.id;
                  return (
                    <article
                      key={s.id}
                      className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p
                              className="font-mono text-sm font-bold text-[var(--sv-text)] truncate"
                              dir="ltr"
                            >
                              {s.trackingNumber}
                            </p>
                            <button
                              type="button"
                              onClick={() => void handleCopyTracking(s.id, s.trackingNumber)}
                              aria-label={
                                locale === 'ar' ? 'نسخ رقم التتبع' : 'Copy tracking number'
                              }
                              className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[var(--sv-text-subtle)] hover:text-[var(--sv-accent-text)] hover:bg-[var(--sv-surface-subtle)] active:scale-95 transition-all cursor-pointer shrink-0"
                            >
                              <AppIcon name={copied ? 'approve' : 'copy'} variant="inline" />
                            </button>
                          </div>
                          <p className="text-xs text-[var(--sv-text-secondary)] truncate">
                            {s.recipientName}
                          </p>
                        </div>
                        <StatusText status={s.status} locale={locale} />
                      </div>

                      <div className="space-y-2 text-xs text-[var(--sv-text-secondary)]">
                        <div className="flex items-start gap-2">
                          <AppIcon
                            name="mapPin"
                            variant="inline"
                            className="text-[var(--sv-text-subtle)] mt-0.5"
                          />
                          <span className="leading-relaxed">
                            {s.recipientCity} — {s.recipientAddress}
                          </span>
                        </div>
                        <a
                          href={`tel:${s.recipientPhone}`}
                          className="min-h-[42px] px-3 rounded-xl bg-[var(--sv-surface-subtle)] border border-[var(--sv-border-subtle)] flex items-center justify-between gap-2 text-[var(--sv-accent-text)] font-medium hover:border-[var(--sv-accent-soft-border)] active:scale-[0.99] transition-all"
                        >
                          <span className="inline-flex items-center gap-2">
                            <AppIcon name="phone" variant="inline" />
                            <span>{locale === 'ar' ? 'اتصال بالمستلم' : 'Call recipient'}</span>
                          </span>
                          <span className="font-mono text-xs" dir="ltr">
                            {s.recipientPhone}
                          </span>
                        </a>
                      </div>

                      <div className="flex items-center justify-between pt-2.5 border-t border-[var(--sv-border-subtle)] text-xs">
                        <span className="text-[var(--sv-text-subtle)] font-medium">
                          {s.paymentType === 'cod'
                            ? locale === 'ar'
                              ? 'تحصيل عند الاستلام'
                              : 'Collect COD'
                            : locale === 'ar'
                              ? 'مدفوع مسبقًا'
                              : 'Prepaid'}
                        </span>
                        <span className="text-sm font-bold text-[var(--sv-text)] tabular-nums">
                          {formatMinorUnits(s.totalDueCents, s.currencyCode, locale)}
                        </span>
                      </div>

                      {/* Touch-friendly >= 44px action buttons */}
                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        {s.status === 'created' || s.status === 'confirmed' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void quickTransition(s, 'picked_up')}
                            className="col-span-2 min-h-[46px] rounded-xl bg-[var(--sv-accent)] hover:bg-[var(--sv-accent-hover)] text-[var(--sv-accent-contrast)] font-semibold text-sm cursor-pointer active:scale-[0.98] transition-all disabled:opacity-50"
                          >
                            {locale === 'ar' ? 'تأكيد الاستلام من التاجر' : 'Confirm Pickup'}
                          </button>
                        ) : null}

                        {s.status === 'picked_up' ||
                        s.status === 'in_transit' ||
                        s.status === 'delivery_failed' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void quickTransition(s, 'out_for_delivery')}
                            className="col-span-2 min-h-[46px] rounded-xl bg-[var(--sv-accent)] hover:bg-[var(--sv-accent-hover)] text-[var(--sv-accent-contrast)] font-semibold text-sm cursor-pointer active:scale-[0.98] transition-all disabled:opacity-50"
                          >
                            {locale === 'ar' ? 'خارج للتوصيل الآن' : 'Start Out for Delivery'}
                          </button>
                        ) : null}

                        {s.status === 'out_for_delivery' ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setDeliverTarget(s);
                                setPayMethod('cash');
                              }}
                              className="min-h-[46px] rounded-xl bg-[var(--sv-success)] text-white font-semibold text-sm cursor-pointer active:scale-[0.98] transition-all disabled:opacity-50"
                            >
                              {locale === 'ar' ? 'تم التسليم' : 'Delivered'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setFailTarget(s);
                                setFailReason('');
                              }}
                              className="min-h-[46px] rounded-xl bg-[var(--sv-danger)] text-white font-semibold text-sm cursor-pointer active:scale-[0.98] transition-all disabled:opacity-50"
                            >
                              {locale === 'ar' ? 'تعذّر التسليم' : 'Failed'}
                            </button>
                          </>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {!loading && tab === 'finance' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl p-5">
                <p className="text-xs text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'إجمالي العهدة غير المسواة' : 'Unsettled Balance'}
                </p>
                <p className="mt-2 text-2xl font-bold text-[var(--sv-warning-text)] tabular-nums">
                  {formatMinorUnits(ownBalance?.unsettledTotalCents ?? 0, currency, locale)}
                </p>
              </div>
              <div className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl p-5">
                <p className="text-xs text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'إجمالي المسلّم للشركة' : 'Settled Total'}
                </p>
                <p className="mt-2 text-2xl font-bold text-[var(--sv-success-text)] tabular-nums">
                  {formatMinorUnits(ownBalance?.settledTotalCents ?? 0, currency, locale)}
                </p>
              </div>
            </div>

            {collections.length === 0 ? (
              <EmptyState
                icon="finance"
                title={locale === 'ar' ? 'لا توجد تحصيلات مسجلة' : 'No collections yet'}
                description={
                  locale === 'ar'
                    ? 'ستظهر هنا المبالغ التي قمت بتحصيلها وحالة تسويتها مع الشركة.'
                    : 'Your collected COD amounts and settlement status appear here.'
                }
              />
            ) : (
              <div className="space-y-2.5">
                {collections.map((c) => (
                  <div
                    key={c.id}
                    className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl p-4 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-mono text-xs font-semibold" dir="ltr">
                        {c.trackingNumber}
                      </p>
                      <p className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums">
                        {formatDateTime(c.collectedAt, locale)}
                      </p>
                    </div>
                    <div className="text-end space-y-1">
                      <p className="text-sm font-bold tabular-nums">
                        {formatMinorUnits(c.totalCollectedCents, c.currencyCode, locale)}
                      </p>
                      <StatusText status={c.status} locale={locale} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {!loading && tab === 'notifications' ? (
          <div className="space-y-3">
            {unreadCount > 0 ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className={`${secondaryBtnClass} min-h-[44px]`}
                >
                  <AppIcon name="checkAll" variant="table" />
                  <span>{locale === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}</span>
                </button>
              </div>
            ) : null}
            {notifications.length === 0 ? (
              <EmptyState
                icon="notifications"
                title={locale === 'ar' ? 'لا توجد تنبيهات' : 'No alerts'}
                description={
                  locale === 'ar'
                    ? 'ستصلك تنبيهات الشحنات المسندة إليك هنا.'
                    : 'Alerts for your assigned shipments appear here.'
                }
              />
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl p-4 space-y-1 ${
                    n.isRead ? '' : 'border-[var(--sv-accent)]'
                  }`}
                >
                  <p className="text-sm font-semibold">{locale === 'ar' ? n.titleAr : n.titleEn}</p>
                  <p className="text-xs text-[var(--sv-text-secondary)]">
                    {locale === 'ar' ? n.bodyAr : n.bodyEn}
                  </p>
                  <p className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums">
                    {formatDateTime(n.createdAt, locale)}
                  </p>
                </div>
              ))
            )}
          </div>
        ) : null}

        {!loading && tab === 'account' ? (
          <div className="max-w-lg mx-auto bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl sm:rounded-xl p-5 space-y-4 shadow-[var(--sv-shadow-xs)]">
            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[var(--sv-accent-soft)] to-[var(--sv-blue-soft)] border border-[var(--sv-accent-soft-border)] shadow-[var(--sv-shadow-xs)] flex items-center justify-center text-[var(--sv-accent-text)] font-bold shrink-0"
                aria-hidden="true"
              >
                <AppIcon name="user" size={22} duotone />
              </div>
              <div className="min-w-0">
                <p className="text-base font-semibold truncate">{user.fullName}</p>
                <p className="text-xs text-[var(--sv-text-subtle)] font-mono truncate" dir="ltr">
                  {user.email}
                </p>
              </div>
            </div>
            <div className="space-y-2.5 pt-3 border-t border-[var(--sv-border-subtle)]">
              <button
                type="button"
                onClick={onToggleTheme}
                className={`${secondaryBtnClass} w-full justify-between`}
              >
                <span className="inline-flex items-center gap-2">
                  <AppIcon name={theme === 'dark' ? 'moon' : 'sun'} variant="table" />
                  <span>{locale === 'ar' ? 'المظهر' : 'Theme'}</span>
                </span>
                <span className="font-semibold">
                  {theme === 'dark' ? t(locale, 'themeDark') : t(locale, 'themeLight')}
                </span>
              </button>
              <button
                type="button"
                onClick={onToggleLocale}
                className={`${secondaryBtnClass} w-full justify-between`}
              >
                <span className="inline-flex items-center gap-2">
                  <AppIcon name="language" variant="table" />
                  <span>{locale === 'ar' ? 'اللغة' : 'Language'}</span>
                </span>
                <span className="font-semibold">{t(locale, 'langSwitch')}</span>
              </button>
              <button
                type="button"
                onClick={() => setPwModalOpen(true)}
                className={`${secondaryBtnClass} w-full`}
              >
                <AppIcon name="key" variant="table" />
                <span>{t(locale, 'changePassword')}</span>
              </button>
              <button
                type="button"
                onClick={() => void onLogout()}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--sv-danger)] hover:bg-[var(--sv-danger-hover)] active:scale-[0.98] transition-all text-white text-sm font-semibold cursor-pointer"
              >
                <AppIcon name="signOut" variant="table" />
                <span>{t(locale, 'signOut')}</span>
              </button>
            </div>
          </div>
        ) : null}
      </main>

      {/* Fixed Mobile Bottom Tab Bar — frosted & slimmed */}
      <nav
        aria-label={locale === 'ar' ? 'أقسام تطبيق المندوب' : 'Courier app navigation'}
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 pb-safe bg-[var(--sv-header-bg)] backdrop-blur-md border-t border-[var(--sv-border)]"
      >
        <div className="grid grid-cols-4 h-[60px] px-1">
          {navItems.map((item) => {
            const isActive = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-medium cursor-pointer active:scale-95 transition-all ${
                  isActive
                    ? 'text-[var(--sv-accent-text)] font-semibold'
                    : 'text-[var(--sv-text-subtle)] hover:text-[var(--sv-text)]'
                }`}
              >
                {isActive ? (
                  <span
                    className="absolute top-0 inset-x-5 h-0.5 rounded-full bg-[var(--sv-accent)]"
                    aria-hidden="true"
                  />
                ) : null}
                <span
                  className={`relative inline-flex items-center justify-center px-3.5 py-1 rounded-full transition-colors duration-150 ${
                    isActive ? 'bg-[var(--sv-accent-soft)]' : ''
                  }`}
                >
                  <AppIcon name={item.icon} variant="header" duotone={isActive} />
                  {item.badge ? (
                    <span className="absolute -top-1 end-0.5 px-1 min-w-[16px] h-[16px] text-[9px] font-bold rounded-full bg-[var(--sv-accent)] text-[var(--sv-accent-contrast)] inline-flex items-center justify-center tabular-nums ring-2 ring-[var(--sv-surface)]">
                      {item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Deliver Modal */}
      <Modal
        open={Boolean(deliverTarget)}
        title={locale === 'ar' ? 'تأكيد التسليم' : 'Confirm Delivery'}
        onClose={() => setDeliverTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        {deliverTarget ? (
          <form onSubmit={handleDeliverSubmit} className="space-y-4">
            <p className="text-sm font-mono font-semibold" dir="ltr">
              {deliverTarget.trackingNumber}
            </p>
            <p className="text-xs text-[var(--sv-text-secondary)]">
              {locale === 'ar' ? 'المبلغ المستحق:' : 'Amount Due:'}{' '}
              <strong className="tabular-nums">
                {formatMinorUnits(deliverTarget.totalDueCents, deliverTarget.currencyCode, locale)}
              </strong>
            </p>
            {deliverTarget.paymentType === 'cod' && !deliverTarget.hasCollection ? (
              <FormField label={locale === 'ar' ? 'طريقة التحصيل' : 'Collection Method'}>
                <select
                  className={`${inputClass} min-h-[44px]`}
                  value={payMethod}
                  onChange={(e) =>
                    setPayMethod(e.target.value as 'cash' | 'card' | 'bank_transfer')
                  }
                >
                  <option value="cash">{locale === 'ar' ? 'نقدًا' : 'Cash'}</option>
                  <option value="card">{locale === 'ar' ? 'بطاقة' : 'Card'}</option>
                  <option value="bank_transfer">
                    {locale === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}
                  </option>
                </select>
              </FormField>
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className={`${secondaryBtnClass} min-h-[44px]`}
                onClick={() => setDeliverTarget(null)}
              >
                {t(locale, 'cancel')}
              </button>
              <button type="submit" className={`${primaryBtnClass} min-h-[44px]`}>
                {locale === 'ar' ? 'تأكيد التسليم' : 'Confirm Delivered'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Fail Delivery Modal */}
      <Modal
        open={Boolean(failTarget)}
        title={locale === 'ar' ? 'تسجيل فشل التوصيل' : 'Report Failed Delivery'}
        onClose={() => setFailTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleFailSubmit} className="space-y-4">
          <FormField label={locale === 'ar' ? 'سبب تعذّر التسليم' : 'Failure Reason'}>
            <input
              required
              className={`${inputClass} min-h-[44px]`}
              value={failReason}
              onChange={(e) => setFailReason(e.target.value)}
              placeholder={
                locale === 'ar'
                  ? 'العميل لم يرد / عنوان غير واضح...'
                  : 'No answer / wrong address...'
              }
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className={`${secondaryBtnClass} min-h-[44px]`}
              onClick={() => setFailTarget(null)}
            >
              {t(locale, 'cancel')}
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-lg bg-[var(--sv-danger)] text-white text-sm font-semibold cursor-pointer"
            >
              {t(locale, 'confirm')}
            </button>
          </div>
        </form>
      </Modal>

      <PasswordChangeModal
        open={pwModalOpen}
        locale={locale}
        onClose={() => setPwModalOpen(false)}
        onSuccess={() =>
          setNotice(
            locale === 'ar' ? 'تم تحديث كلمة المرور بنجاح.' : 'Password updated successfully.',
          )
        }
      />
    </div>
  );
}
