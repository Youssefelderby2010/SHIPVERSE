import { useState, type FormEvent } from 'react';
import {
  SUPPORTED_REGIONS,
  formatMinorUnits,
  getRegionByCurrency,
  type Locale,
  type PricingQuoteDTO,
  type PricingRuleDTO,
} from '../../shared/types.ts';
import { apiRequest, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import {
  EmptyState,
  FormField,
  IconButton,
  Modal,
  SectionCard,
  StatusText,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableHeadClass,
  tableRowClass,
} from './UiPrimitives.tsx';

export function PricingView({
  locale,
  currencyCode,
  rules,
  canWrite,
  onReload,
  onNotify,
  onError,
}: {
  locale: Locale;
  currencyCode: string;
  rules: PricingRuleDTO[];
  canWrite: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PricingRuleDTO | null>(null);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState('');
  const [originCity, setOriginCity] = useState('');
  const [destinationCity, setDestinationCity] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [baseFee, setBaseFee] = useState('20');
  const [weightIncludedGrams, setWeightIncludedGrams] = useState('1000');
  const [extraKgFee, setExtraKgFee] = useState('5');
  const [codFee, setCodFee] = useState('5');
  const [returnFee, setReturnFee] = useState('10');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');

  // Quote calculator
  const initialRegion = getRegionByCurrency(currencyCode) ?? SUPPORTED_REGIONS[0];
  const [qOrigin, setQOrigin] = useState(
    locale === 'ar' ? initialRegion.defaultCityAr : initialRegion.defaultCityEn,
  );
  const [qDest, setQDest] = useState(
    locale === 'ar' ? initialRegion.secondaryCityAr : initialRegion.secondaryCityEn,
  );
  const [qWeight, setQWeight] = useState('2000');
  const [qPayType, setQPayType] = useState<'cod' | 'prepaid'>('cod');
  const [qCodAmount, setQCodAmount] = useState('150');
  const [quote, setQuote] = useState<PricingQuoteDTO | null>(null);
  const [quoting, setQuoting] = useState(false);

  const toCents = (val: string) => Math.max(0, Math.round((Number(val) || 0) * 100));

  const openNew = () => {
    setEditing(null);
    setName('');
    setOriginCity('');
    setDestinationCity('');
    setIsDefault(rules.length === 0);
    setBaseFee('20');
    setWeightIncludedGrams('1000');
    setExtraKgFee('5');
    setCodFee('5');
    setReturnFee('10');
    setStatus('active');
    setModalOpen(true);
  };

  const openEdit = (r: PricingRuleDTO) => {
    setEditing(r);
    setName(r.name);
    setOriginCity(r.originCity ?? '');
    setDestinationCity(r.destinationCity ?? '');
    setIsDefault(r.isDefault);
    setBaseFee((r.baseFeeCents / 100).toFixed(2));
    setWeightIncludedGrams(String(r.weightIncludedGrams));
    setExtraKgFee((r.extraKgFeeCents / 100).toFixed(2));
    setCodFee((r.codFeeCents / 100).toFixed(2));
    setReturnFee((r.returnFeeCents / 100).toFixed(2));
    setStatus(r.status === 'inactive' ? 'inactive' : 'active');
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name,
        originCity: originCity.trim() || null,
        destinationCity: destinationCity.trim() || null,
        isDefault,
        baseFeeCents: toCents(baseFee),
        weightIncludedGrams: Math.max(0, Math.trunc(Number(weightIncludedGrams) || 0)),
        extraKgFeeCents: toCents(extraKgFee),
        codFeeCents: toCents(codFee),
        returnFeeCents: toCents(returnFee),
        ...(editing ? { status } : {}),
      };
      if (editing) {
        await apiRequest(`/api/tenant/pricing-rules/${editing.id}`, {
          method: 'PATCH',
          body: payload,
        });
      } else {
        await apiRequest('/api/tenant/pricing-rules', {
          method: 'POST',
          body: payload,
        });
      }
      setModalOpen(false);
      await onReload();
      onNotify(locale === 'ar' ? 'تم حفظ قاعدة التسعير بنجاح.' : 'Pricing rule saved.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/tenant/pricing-rules/${id}`, { method: 'DELETE' });
      await onReload();
      onNotify(locale === 'ar' ? 'تمت أرشفة قاعدة التسعير.' : 'Pricing rule archived.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleQuote = async (e: FormEvent) => {
    e.preventDefault();
    setQuoting(true);
    try {
      const res = await apiRequest<{ quote: PricingQuoteDTO }>('/api/tenant/pricing-rules/quote', {
        method: 'POST',
        body: {
          originCity: qOrigin,
          destinationCity: qDest,
          weightGrams: Math.max(1, Math.trunc(Number(qWeight) || 1000)),
          paymentType: qPayType,
          codAmountCents: qPayType === 'cod' ? toCents(qCodAmount) : 0,
        },
      });
      setQuote(res.quote);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setQuoting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--sv-text-subtle)]">
          {locale === 'ar'
            ? 'يتم احتساب رسوم التوصيل والدفع عند الاستلام على الخادم بالوحدات الصغرى الصحيحة لمنع أي تلاعب.'
            : 'Delivery and COD fees are calculated server-side in integer minor units to prevent rounding drift.'}
        </p>
        {canWrite ? (
          <button type="button" onClick={openNew} className={`${primaryBtnClass} w-full sm:w-auto`}>
            <AppIcon name="add" variant="table" />
            <span>{locale === 'ar' ? 'إضافة قاعدة تسعير' : 'Add Pricing Rule'}</span>
          </button>
        ) : null}
      </div>

      {rules.length === 0 ? (
        <EmptyState
          icon="pricing"
          title={locale === 'ar' ? 'لا توجد قواعد تسعير بعد' : 'No pricing rules yet'}
          description={
            locale === 'ar'
              ? 'أضف قاعدة افتراضية أو قواعد بين المدن ليتم تسعير الشحنات تلقائيًا.'
              : 'Create a default rule or city-pair tariff for automatic shipment quoting.'
          }
        />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {rules.map((r) => (
              <article
                key={r.id}
                className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-[var(--sv-text)]">{r.name}</span>
                      {r.isDefault ? (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--sv-accent-soft)] text-[var(--sv-accent-text)]">
                          {locale === 'ar' ? 'افتراضية' : 'Default'}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-[var(--sv-text-secondary)] mt-0.5">
                      {r.originCity || (locale === 'ar' ? 'أي مدينة' : 'Any')} →{' '}
                      {r.destinationCity || (locale === 'ar' ? 'أي مدينة' : 'Any')}
                    </p>
                  </div>
                  <StatusText status={r.status} locale={locale} />
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[var(--sv-border-subtle)]">
                  <div>
                    <span className="text-[10px] text-[var(--sv-text-subtle)] block">
                      {locale === 'ar' ? 'الأساسي' : 'Base Fee'}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatMinorUnits(r.baseFeeCents, r.currencyCode, locale)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--sv-text-subtle)] block">
                      {locale === 'ar' ? 'لكل كجم إضافي' : 'Extra kg'}
                    </span>
                    <span className="tabular-nums">
                      {formatMinorUnits(r.extraKgFeeCents, r.currencyCode, locale)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--sv-text-subtle)] block">
                      {locale === 'ar' ? 'رسوم COD' : 'COD Fee'}
                    </span>
                    <span className="tabular-nums">
                      {formatMinorUnits(r.codFeeCents, r.currencyCode, locale)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--sv-text-subtle)] block">
                      {locale === 'ar' ? 'رسوم الإرجاع' : 'Return'}
                    </span>
                    <span className="tabular-nums">
                      {formatMinorUnits(r.returnFeeCents, r.currencyCode, locale)}
                    </span>
                  </div>
                </div>
                {canWrite ? (
                  <div className="flex justify-end gap-1.5 pt-1">
                    <IconButton icon="edit" label={t(locale, 'edit')} onClick={() => openEdit(r)} />
                    <IconButton
                      icon="archive"
                      tone="danger"
                      label={t(locale, 'archive')}
                      disabled={busy}
                      onClick={() => void handleArchive(r.id)}
                    />
                  </div>
                ) : null}
              </article>
            ))}
          </div>
          <div className={`hidden md:block ${tableCardClass}`}>
            <table className="w-full text-sm text-start">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="px-4 py-3 text-start">{locale === 'ar' ? 'القاعدة' : 'Rule'}</th>
                  <th className="px-4 py-3 text-start">{locale === 'ar' ? 'المسار' : 'Route'}</th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'الأساسي' : 'Base Fee'}
                  </th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'لكل كجم إضافي' : 'Extra kg'}
                  </th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'رسوم COD' : 'COD Fee'}
                  </th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'رسوم الإرجاع' : 'Return'}
                  </th>
                  <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                  {canWrite ? <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th> : null}
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {rules.map((r) => (
                  <tr key={r.id} className={tableRowClass}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[var(--sv-text)]">{r.name}</span>
                        {r.isDefault ? (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--sv-accent-soft)] text-[var(--sv-accent-text)]">
                            {locale === 'ar' ? 'افتراضية' : 'Default'}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--sv-text-secondary)]">
                      {r.originCity || (locale === 'ar' ? 'أي مدينة' : 'Any')} →{' '}
                      {r.destinationCity || (locale === 'ar' ? 'أي مدينة' : 'Any')}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium tabular-nums">
                      {formatMinorUnits(r.baseFeeCents, r.currencyCode, locale)}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      {formatMinorUnits(r.extraKgFeeCents, r.currencyCode, locale)}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      {formatMinorUnits(r.codFeeCents, r.currencyCode, locale)}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      {formatMinorUnits(r.returnFeeCents, r.currencyCode, locale)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={r.status} locale={locale} />
                    </td>
                    {canWrite ? (
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <IconButton
                            icon="edit"
                            label={t(locale, 'edit')}
                            onClick={() => openEdit(r)}
                          />
                          <IconButton
                            icon="archive"
                            tone="danger"
                            label={t(locale, 'archive')}
                            disabled={busy}
                            onClick={() => void handleArchive(r.id)}
                          />
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <SectionCard
        title={
          locale === 'ar'
            ? 'حاسبة التسعير الفورية (من الخادم)'
            : 'Live Server-Side Quote Calculator'
        }
        subtitle={
          locale === 'ar'
            ? 'اختبر مطابقة القواعد والرسوم النهائية قبل إنشاء الشحنة.'
            : 'Verify rule matching and integer pricing before creating a shipment.'
        }
      >
        <form
          onSubmit={handleQuote}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <FormField label={locale === 'ar' ? 'مدينة المصدر' : 'Origin'}>
            <input
              className={inputClass}
              value={qOrigin}
              onChange={(e) => setQOrigin(e.target.value)}
              required
            />
          </FormField>
          <FormField label={locale === 'ar' ? 'مدينة الوجهة' : 'Destination'}>
            <input
              className={inputClass}
              value={qDest}
              onChange={(e) => setQDest(e.target.value)}
              required
            />
          </FormField>
          <FormField label={locale === 'ar' ? 'الوزن (جرام)' : 'Weight (g)'}>
            <input
              type="number"
              min={1}
              className={inputClass}
              value={qWeight}
              onChange={(e) => setQWeight(e.target.value)}
              required
            />
          </FormField>
          <FormField label={locale === 'ar' ? 'طريقة الدفع' : 'Payment'}>
            <select
              className={inputClass}
              value={qPayType}
              onChange={(e) => setQPayType(e.target.value as 'cod' | 'prepaid')}
            >
              <option value="cod">{locale === 'ar' ? 'دفع عند الاستلام (COD)' : 'COD'}</option>
              <option value="prepaid">{locale === 'ar' ? 'مدفوع مسبقًا' : 'Prepaid'}</option>
            </select>
          </FormField>
          <FormField
            label={locale === 'ar' ? `مبلغ COD (${currencyCode})` : `COD (${currencyCode})`}
          >
            <input
              type="number"
              step="0.01"
              min={0}
              disabled={qPayType !== 'cod'}
              className={inputClass}
              value={qCodAmount}
              onChange={(e) => setQCodAmount(e.target.value)}
            />
          </FormField>
          <button type="submit" disabled={quoting} className={primaryBtnClass}>
            {quoting ? t(locale, 'loading') : locale === 'ar' ? 'احسب السعر' : 'Calculate'}
          </button>
        </form>

        {quote ? (
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[var(--sv-border-subtle)] text-xs">
            <div className="p-3 rounded-lg bg-[var(--sv-surface-subtle)]">
              <p className="text-[var(--sv-text-subtle)]">
                {locale === 'ar' ? 'القاعدة المطبقة' : 'Matched Rule'}
              </p>
              <p className="mt-1 font-semibold text-[var(--sv-text)]">
                {quote.pricingRuleName || (locale === 'ar' ? 'بدون قاعدة (0)' : 'None (0)')}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[var(--sv-surface-subtle)]">
              <p className="text-[var(--sv-text-subtle)]">
                {locale === 'ar' ? 'رسوم التوصيل' : 'Delivery Fee'}
              </p>
              <p className="mt-1 font-semibold text-[var(--sv-text)] tabular-nums">
                {formatMinorUnits(quote.deliveryFeeCents, quote.currencyCode, locale)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[var(--sv-surface-subtle)]">
              <p className="text-[var(--sv-text-subtle)]">
                {locale === 'ar' ? 'رسوم التحصيل' : 'COD Fee'}
              </p>
              <p className="mt-1 font-semibold text-[var(--sv-text)] tabular-nums">
                {formatMinorUnits(quote.codFeeCents, quote.currencyCode, locale)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[var(--sv-accent-soft)]">
              <p className="text-[var(--sv-accent-text)]">
                {locale === 'ar' ? 'الإجمالي المستحق' : 'Total Due'}
              </p>
              <p className="mt-1 font-bold text-[var(--sv-accent-text)] tabular-nums">
                {formatMinorUnits(quote.totalDueCents, quote.currencyCode, locale)}
              </p>
            </div>
          </div>
        ) : null}
      </SectionCard>

      <Modal
        open={modalOpen}
        title={
          editing
            ? locale === 'ar'
              ? 'تعديل قاعدة التسعير'
              : 'Edit Pricing Rule'
            : locale === 'ar'
              ? 'إضافة قاعدة تسعير'
              : 'Add Pricing Rule'
        }
        onClose={() => setModalOpen(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <FormField label={locale === 'ar' ? 'اسم القاعدة' : 'Rule Name'}>
            <input
              required
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField
              label={locale === 'ar' ? 'مدينة المصدر (اختياري)' : 'Origin City (optional)'}
            >
              <input
                className={inputClass}
                value={originCity}
                onChange={(e) => setOriginCity(e.target.value)}
                placeholder={locale === 'ar' ? initialRegion.defaultCityAr : initialRegion.defaultCityEn}
              />
            </FormField>
            <FormField
              label={locale === 'ar' ? 'مدينة الوجهة (اختياري)' : 'Destination City (optional)'}
            >
              <input
                className={inputClass}
                value={destinationCity}
                onChange={(e) => setDestinationCity(e.target.value)}
                placeholder={locale === 'ar' ? initialRegion.secondaryCityAr : initialRegion.secondaryCityEn}
              />
            </FormField>
            <FormField
              label={
                locale === 'ar' ? `الرسوم الأساسية (${currencyCode})` : `Base Fee (${currencyCode})`
              }
            >
              <input
                type="number"
                step="0.01"
                min={0}
                required
                className={inputClass}
                value={baseFee}
                onChange={(e) => setBaseFee(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'الوزن المشمول (جرام)' : 'Included Weight (g)'}>
              <input
                type="number"
                min={0}
                required
                className={inputClass}
                value={weightIncludedGrams}
                onChange={(e) => setWeightIncludedGrams(e.target.value)}
              />
            </FormField>
            <FormField
              label={
                locale === 'ar'
                  ? `لكل كجم إضافي (${currencyCode})`
                  : `Extra kg Fee (${currencyCode})`
              }
            >
              <input
                type="number"
                step="0.01"
                min={0}
                required
                className={inputClass}
                value={extraKgFee}
                onChange={(e) => setExtraKgFee(e.target.value)}
              />
            </FormField>
            <FormField
              label={locale === 'ar' ? `رسوم COD (${currencyCode})` : `COD Fee (${currencyCode})`}
            >
              <input
                type="number"
                step="0.01"
                min={0}
                required
                className={inputClass}
                value={codFee}
                onChange={(e) => setCodFee(e.target.value)}
              />
            </FormField>
            <FormField
              label={
                locale === 'ar' ? `رسوم الإرجاع (${currencyCode})` : `Return Fee (${currencyCode})`
              }
            >
              <input
                type="number"
                step="0.01"
                min={0}
                required
                className={inputClass}
                value={returnFee}
                onChange={(e) => setReturnFee(e.target.value)}
              />
            </FormField>
            {editing ? (
              <FormField label={t(locale, 'status')}>
                <select
                  className={inputClass}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                >
                  <option value="active">{t(locale, 'status_active')}</option>
                  <option value="inactive">{t(locale, 'status_inactive')}</option>
                </select>
              </FormField>
            ) : null}
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--sv-text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="rounded border-[var(--sv-border-strong)]"
            />
            <span>
              {locale === 'ar' ? 'تعيين كقاعدة افتراضية للشركة' : 'Set as default company rule'}
            </span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={secondaryBtnClass} onClick={() => setModalOpen(false)}>
              {t(locale, 'cancel')}
            </button>
            <button type="submit" disabled={busy} className={primaryBtnClass}>
              {busy ? t(locale, 'saving') : t(locale, 'save')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
