import { useState, type FormEvent } from 'react';
import {
  formatMinorUnits,
  type CollectionDTO,
  type CourierBalanceDTO,
  type CourierSettlementDTO,
  type Locale,
  type ShipmentDTO,
} from '../../shared/types.ts';
import { apiRequest, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import {
  EmptyState,
  FormField,
  Modal,
  StatusText,
  formatDateTime,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableHeadClass,
  tableRowClass,
  textareaClass,
} from './UiPrimitives.tsx';

export function FinanceView({
  locale,
  currencyCode,
  collections,
  balances,
  settlements,
  shipments,
  canWrite,
  onReload,
  onNotify,
  onError,
}: {
  locale: Locale;
  currencyCode: string;
  collections: CollectionDTO[];
  balances: CourierBalanceDTO[];
  settlements: CourierSettlementDTO[];
  shipments: ShipmentDTO[];
  canWrite: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'balances' | 'collections' | 'settlements'>('balances');
  const [busy, setBusy] = useState(false);

  // Record collection modal
  const [colOpen, setColOpen] = useState(false);
  const [colShipmentId, setColShipmentId] = useState('');
  const [colMethod, setColMethod] = useState<'cash' | 'card' | 'bank_transfer'>('cash');
  const [colNotes, setColNotes] = useState('');

  // Create settlement modal
  const [settleTarget, setSettleTarget] = useState<CourierBalanceDTO | null>(null);
  const [settleNotes, setSettleNotes] = useState('');

  const eligibleShipments = shipments.filter(
    (s) => s.status === 'delivered' && !s.hasCollection && s.assignedCourierId,
  );

  const handleRecordCollection = async (e: FormEvent) => {
    e.preventDefault();
    if (!colShipmentId) return;
    setBusy(true);
    try {
      await apiRequest('/api/tenant/collections', {
        method: 'POST',
        body: {
          shipmentId: colShipmentId,
          paymentMethod: colMethod,
          notes: colNotes || undefined,
        },
      });
      setColOpen(false);
      await onReload();
      onNotify(
        locale === 'ar' ? 'تم تسجيل التحصيل المالي بنجاح.' : 'Collection recorded successfully.',
      );
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSettlement = async (e: FormEvent) => {
    e.preventDefault();
    if (!settleTarget) return;
    setBusy(true);
    try {
      await apiRequest('/api/tenant/settlements', {
        method: 'POST',
        body: {
          courierId: settleTarget.courierId,
          notes: settleNotes || undefined,
        },
      });
      setSettleTarget(null);
      setSettleNotes('');
      await onReload();
      onNotify(locale === 'ar' ? 'تمت تسوية عهدة المندوب بنجاح.' : 'Courier settlement completed.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex overflow-x-auto sv-no-scrollbar rounded-2xl sm:rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 gap-1">
          <button
            type="button"
            onClick={() => setTab('balances')}
            className={`shrink-0 px-3.5 min-h-[40px] sm:min-h-0 sm:h-8 text-xs font-medium rounded-xl sm:rounded-md cursor-pointer whitespace-nowrap active:scale-[0.98] transition-all ${
              tab === 'balances'
                ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-contrast)]'
                : 'text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)]'
            }`}
          >
            {locale === 'ar' ? 'أرصدة المندوبين' : 'Courier Balances'}
          </button>
          <button
            type="button"
            onClick={() => setTab('collections')}
            className={`shrink-0 px-3.5 min-h-[40px] sm:min-h-0 sm:h-8 text-xs font-medium rounded-xl sm:rounded-md cursor-pointer whitespace-nowrap active:scale-[0.98] transition-all ${
              tab === 'collections'
                ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-contrast)]'
                : 'text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)]'
            }`}
          >
            {locale === 'ar'
              ? `التحصيلات (${collections.length})`
              : `Collections (${collections.length})`}
          </button>
          <button
            type="button"
            onClick={() => setTab('settlements')}
            className={`shrink-0 px-3.5 min-h-[40px] sm:min-h-0 sm:h-8 text-xs font-medium rounded-xl sm:rounded-md cursor-pointer whitespace-nowrap active:scale-[0.98] transition-all ${
              tab === 'settlements'
                ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-contrast)]'
                : 'text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)]'
            }`}
          >
            {locale === 'ar'
              ? `التسويات (${settlements.length})`
              : `Settlements (${settlements.length})`}
          </button>
        </div>

        {canWrite && eligibleShipments.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setColShipmentId(eligibleShipments[0]?.id ?? '');
              setColMethod('cash');
              setColNotes('');
              setColOpen(true);
            }}
            className={`${primaryBtnClass} w-full sm:w-auto`}
          >
            <AppIcon name="add" variant="table" />
            <span>{locale === 'ar' ? 'تسجيل تحصيل' : 'Record Collection'}</span>
          </button>
        ) : null}
      </div>

      {tab === 'balances' ? (
        balances.length === 0 ? (
          <EmptyState
            icon="finance"
            title={locale === 'ar' ? 'لا توجد عهد مندوبين بعد' : 'No courier custody records yet'}
            description={
              locale === 'ar'
                ? 'ستظهر أرصدة المندوبين غير المسواة والمسواة تلقائيًا عند تسجيل أول تحصيل.'
                : 'Unsettled and settled courier custody totals appear after recording collections.'
            }
          />
        ) : (
          <>
            <div className="md:hidden space-y-3">
              {balances.map((b) => (
                <article
                  key={b.courierId}
                  className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[var(--sv-text)] truncate">
                        {b.courierName}
                      </p>
                      <p className="text-[11px] text-[var(--sv-text-subtle)] truncate">
                        {b.branchNameAr}
                      </p>
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-[var(--sv-text-secondary)]">
                      {b.unsettledCount} {locale === 'ar' ? 'معلّقة' : 'pending'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-xs pt-2 border-t border-[var(--sv-border-subtle)]">
                    <div>
                      <span className="text-[10px] text-[var(--sv-text-subtle)] block">
                        {locale === 'ar' ? 'إجمالي العهدة' : 'Total Custody'}
                      </span>
                      <span className="font-bold tabular-nums text-[var(--sv-warning-text)]">
                        {formatMinorUnits(
                          b.unsettledTotalCents,
                          b.currencyCode || currencyCode,
                          locale,
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[var(--sv-text-subtle)] block">
                        {locale === 'ar' ? 'تمت تسويته' : 'Settled Total'}
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--sv-success-text)]">
                        {formatMinorUnits(
                          b.settledTotalCents,
                          b.currencyCode || currencyCode,
                          locale,
                        )}
                      </span>
                    </div>
                  </div>
                  {canWrite ? (
                    <button
                      type="button"
                      disabled={b.unsettledCount === 0}
                      onClick={() => {
                        setSettleTarget(b);
                        setSettleNotes('');
                      }}
                      className={`${secondaryBtnClass} w-full`}
                    >
                      {locale === 'ar' ? 'تسوية العهدة' : 'Settle'}
                    </button>
                  ) : null}
                </article>
              ))}
            </div>
            <div className={`hidden md:block ${tableCardClass}`}>
              <table className="w-full text-sm text-start">
                <thead className={tableHeadClass}>
                  <tr>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'المندوب' : 'Courier'}
                    </th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'تحصيلات معلّقة' : 'Unsettled Count'}
                    </th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'مبلغ COD معلق' : 'Unsettled COD'}
                    </th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'رسوم معلقة' : 'Unsettled Fees'}
                    </th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'إجمالي العهدة' : 'Total Custody'}
                    </th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'تمت تسويته' : 'Settled Total'}
                    </th>
                    {canWrite ? (
                      <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {balances.map((b) => (
                    <tr key={b.courierId} className={tableRowClass}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[var(--sv-text)]">{b.courierName}</p>
                        <p className="text-[11px] text-[var(--sv-text-subtle)]">{b.branchNameAr}</p>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-xs font-semibold">
                        {b.unsettledCount}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-xs">
                        {formatMinorUnits(
                          b.unsettledCodCents,
                          b.currencyCode || currencyCode,
                          locale,
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-xs">
                        {formatMinorUnits(
                          b.unsettledFeeCents,
                          b.currencyCode || currencyCode,
                          locale,
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-xs font-semibold text-[var(--sv-warning-text)]">
                        {formatMinorUnits(
                          b.unsettledTotalCents,
                          b.currencyCode || currencyCode,
                          locale,
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-xs text-[var(--sv-success-text)]">
                        {formatMinorUnits(
                          b.settledTotalCents,
                          b.currencyCode || currencyCode,
                          locale,
                        )}
                      </td>
                      {canWrite ? (
                        <td className="px-4 py-3 text-end">
                          <button
                            type="button"
                            disabled={b.unsettledCount === 0}
                            onClick={() => {
                              setSettleTarget(b);
                              setSettleNotes('');
                            }}
                            className={`${secondaryBtnClass} !h-8 !px-3 text-xs`}
                          >
                            {locale === 'ar' ? 'تسوية العهدة' : 'Settle'}
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )
      ) : null}

      {tab === 'collections' ? (
        collections.length === 0 ? (
          <EmptyState
            icon="finance"
            title={locale === 'ar' ? 'لا توجد تحصيلات مسجلة' : 'No collections recorded'}
            description={
              locale === 'ar'
                ? 'يمكن تسجيل التحصيل للشحنات التي تم تسليمها فقط لمنع التكرار.'
                : 'Collections can only be recorded once per delivered shipment.'
            }
          />
        ) : (
          <>
            <div className="md:hidden space-y-2.5">
              {collections.map((c) => (
                <article
                  key={c.id}
                  className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl p-4 space-y-2 shadow-[var(--sv-shadow-xs)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold truncate" dir="ltr">
                        {c.trackingNumber}
                      </p>
                      <p className="text-xs text-[var(--sv-text-secondary)] truncate">
                        {c.courierName}
                      </p>
                    </div>
                    <StatusText status={c.status} locale={locale} />
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--sv-border-subtle)] text-xs">
                    <span className="text-[var(--sv-text-subtle)] uppercase tabular-nums">
                      {c.paymentMethod} · {formatDateTime(c.collectedAt, locale)}
                    </span>
                    <span className="font-bold text-sm tabular-nums text-[var(--sv-text)]">
                      {formatMinorUnits(c.totalCollectedCents, c.currencyCode, locale)}
                    </span>
                  </div>
                </article>
              ))}
            </div>
            <div className={`hidden md:block ${tableCardClass}`}>
              <table className="w-full text-sm text-start">
                <thead className={tableHeadClass}>
                  <tr>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'رقم التتبع' : 'Tracking'}
                    </th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'المندوب' : 'Courier'}
                    </th>
                    <th className="px-4 py-3 text-start">{locale === 'ar' ? 'COD' : 'COD'}</th>
                    <th className="px-4 py-3 text-start">{locale === 'ar' ? 'الرسوم' : 'Fee'}</th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'الإجمالي' : 'Total'}
                    </th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'الطريقة' : 'Method'}
                    </th>
                    <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                    <th className="px-4 py-3 text-start">{t(locale, 'timestampLabel')}</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {collections.map((c) => (
                    <tr key={c.id} className={tableRowClass}>
                      <td className="px-4 py-3 font-mono text-xs" dir="ltr">
                        {c.trackingNumber}
                      </td>
                      <td className="px-4 py-3 text-xs">{c.courierName}</td>
                      <td className="px-4 py-3 tabular-nums text-xs">
                        {formatMinorUnits(c.codAmountCents, c.currencyCode, locale)}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-xs">
                        {formatMinorUnits(c.deliveryFeeCents, c.currencyCode, locale)}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-xs font-semibold">
                        {formatMinorUnits(c.totalCollectedCents, c.currencyCode, locale)}
                      </td>
                      <td className="px-4 py-3 text-xs uppercase">{c.paymentMethod}</td>
                      <td className="px-4 py-3">
                        <StatusText status={c.status} locale={locale} />
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--sv-text-subtle)] tabular-nums">
                        {formatDateTime(c.collectedAt, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )
      ) : null}

      {tab === 'settlements' ? (
        settlements.length === 0 ? (
          <EmptyState
            icon="finance"
            title={locale === 'ar' ? 'لا توجد تسويات بعد' : 'No settlements yet'}
            description={
              locale === 'ar'
                ? 'التسويات تحوّل تحصيلات المندوب المعلّقة إلى مسوّاة في عملية ذرية واحدة.'
                : 'Settlements atomically reconcile a courier’s pending collections.'
            }
          />
        ) : (
          <>
            <div className="md:hidden space-y-2.5">
              {settlements.map((st) => (
                <article
                  key={st.id}
                  className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl p-4 space-y-2 shadow-[var(--sv-shadow-xs)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold truncate" dir="ltr">
                        {st.referenceCode}
                      </p>
                      <p className="text-xs text-[var(--sv-text-secondary)] truncate">
                        {st.courierName}
                      </p>
                    </div>
                    <StatusText status={st.status} locale={locale} />
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--sv-border-subtle)] text-xs">
                    <span className="text-[var(--sv-text-subtle)] tabular-nums">
                      {st.collectionsCount} · {formatDateTime(st.settledAt, locale)}
                    </span>
                    <span className="font-bold text-sm tabular-nums text-[var(--sv-success-text)]">
                      {formatMinorUnits(st.netAmountCents, st.currencyCode, locale)}
                    </span>
                  </div>
                </article>
              ))}
            </div>
            <div className={`hidden md:block ${tableCardClass}`}>
              <table className="w-full text-sm text-start">
                <thead className={tableHeadClass}>
                  <tr>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'المرجع' : 'Reference'}
                    </th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'المندوب' : 'Courier'}
                    </th>
                    <th className="px-4 py-3 text-start">{locale === 'ar' ? 'العدد' : 'Count'}</th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'الصافي' : 'Net Amount'}
                    </th>
                    <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                    <th className="px-4 py-3 text-start">{t(locale, 'timestampLabel')}</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {settlements.map((st) => (
                    <tr key={st.id} className={tableRowClass}>
                      <td className="px-4 py-3 font-mono text-xs" dir="ltr">
                        {st.referenceCode}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">{st.courierName}</td>
                      <td className="px-4 py-3 tabular-nums text-xs">{st.collectionsCount}</td>
                      <td className="px-4 py-3 tabular-nums text-xs font-semibold text-[var(--sv-success-text)]">
                        {formatMinorUnits(st.netAmountCents, st.currencyCode, locale)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={st.status} locale={locale} />
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--sv-text-subtle)] tabular-nums">
                        {formatDateTime(st.settledAt, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )
      ) : null}

      <Modal
        open={colOpen}
        title={locale === 'ar' ? 'تسجيل تحصيل مالي' : 'Record Collection'}
        onClose={() => setColOpen(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleRecordCollection} className="space-y-4">
          <FormField label={locale === 'ar' ? 'الشحنة المسلّمة' : 'Delivered Shipment'}>
            <select
              required
              className={inputClass}
              value={colShipmentId}
              onChange={(e) => setColShipmentId(e.target.value)}
            >
              {eligibleShipments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.trackingNumber} — {formatMinorUnits(s.totalDueCents, s.currencyCode, locale)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={locale === 'ar' ? 'طريقة الدفع' : 'Payment Method'}>
            <select
              className={inputClass}
              value={colMethod}
              onChange={(e) => setColMethod(e.target.value as 'cash' | 'card' | 'bank_transfer')}
            >
              <option value="cash">{locale === 'ar' ? 'نقدًا' : 'Cash'}</option>
              <option value="card">{locale === 'ar' ? 'بطاقة' : 'Card'}</option>
              <option value="bank_transfer">
                {locale === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}
              </option>
            </select>
          </FormField>
          <FormField label={t(locale, 'notesLabel')}>
            <textarea
              rows={2}
              className={textareaClass}
              value={colNotes}
              onChange={(e) => setColNotes(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={secondaryBtnClass} onClick={() => setColOpen(false)}>
              {t(locale, 'cancel')}
            </button>
            <button type="submit" disabled={busy || !colShipmentId} className={primaryBtnClass}>
              {busy ? t(locale, 'saving') : t(locale, 'confirm')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(settleTarget)}
        title={locale === 'ar' ? 'تأكيد تسوية العهدة' : 'Confirm Courier Settlement'}
        onClose={() => setSettleTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        {settleTarget ? (
          <form onSubmit={handleCreateSettlement} className="space-y-4">
            <div className="p-4 rounded-lg bg-[var(--sv-surface-subtle)] border border-[var(--sv-border-subtle)] text-xs space-y-1">
              <p className="font-semibold text-[var(--sv-text)]">{settleTarget.courierName}</p>
              <p className="text-[var(--sv-text-secondary)]">
                {locale === 'ar' ? 'عدد التحصيلات:' : 'Collections:'} {settleTarget.unsettledCount}
              </p>
              <p className="font-bold text-[var(--sv-accent-text)] tabular-nums">
                {locale === 'ar' ? 'الإجمالي:' : 'Total:'}{' '}
                {formatMinorUnits(
                  settleTarget.unsettledTotalCents,
                  settleTarget.currencyCode || currencyCode,
                  locale,
                )}
              </p>
            </div>
            <FormField label={t(locale, 'notesLabel')}>
              <textarea
                rows={2}
                className={textareaClass}
                value={settleNotes}
                onChange={(e) => setSettleNotes(e.target.value)}
              />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className={secondaryBtnClass}
                onClick={() => setSettleTarget(null)}
              >
                {t(locale, 'cancel')}
              </button>
              <button type="submit" disabled={busy} className={primaryBtnClass}>
                {busy ? t(locale, 'saving') : locale === 'ar' ? 'اعتماد التسوية' : 'Settle Now'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
