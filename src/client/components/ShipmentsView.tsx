import { useState, type FormEvent } from 'react';
import {
  SHIPMENT_TRANSITIONS,
  formatMinorUnits,
  type BranchDTO,
  type CourierDTO,
  type CustomerDTO,
  type Locale,
  type MerchantDTO,
  type ShipmentDTO,
  type ShipmentEventDTO,
  type ShipmentStatus,
} from '../../shared/types.ts';
import { apiRequest, ApiError } from '../api.ts';
import { statusLabel, t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import {
  DataToolbar,
  EmptyState,
  FormField,
  IconButton,
  Modal,
  StatusText,
  filterSelectClass,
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

export function ShipmentsView({
  locale,
  currencyCode,
  branches,
  couriers,
  merchants,
  customers,
  shipments,
  canWrite,
  onReload,
  onNotify,
  onError,
}: {
  locale: Locale;
  currencyCode: string;
  branches: BranchDTO[];
  couriers: CourierDTO[];
  merchants: MerchantDTO[];
  customers: CustomerDTO[];
  shipments: ShipmentDTO[];
  canWrite: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [courierFilter, setCourierFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Create shipment modal
  const [createOpen, setCreateOpen] = useState(false);
  const [branchId, setBranchId] = useState('');
  const [merchantId, setMerchantId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientCity, setRecipientCity] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [originCity, setOriginCity] = useState('');
  const [weightGrams, setWeightGrams] = useState('1000');
  const [pieces, setPieces] = useState('1');
  const [paymentType, setPaymentType] = useState<'cod' | 'prepaid'>('cod');
  const [codAmount, setCodAmount] = useState('0');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [assignedCourierId, setAssignedCourierId] = useState('');

  // Assign modal
  const [assignTarget, setAssignTarget] = useState<ShipmentDTO | null>(null);
  const [assignCourierId, setAssignCourierId] = useState('');
  const [assignNote, setAssignNote] = useState('');

  // Bulk distribute modal
  const [distOpen, setDistOpen] = useState(false);
  const [distCouriers, setDistCouriers] = useState<string[]>([]);
  const [distStrategy, setDistStrategy] = useState<'least_loaded' | 'round_robin'>('least_loaded');

  // Detail & transition modal
  const [detailTarget, setDetailTarget] = useState<ShipmentDTO | null>(null);
  const [detailEvents, setDetailEvents] = useState<ShipmentEventDTO[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [nextStatus, setNextStatus] = useState<ShipmentStatus | ''>('');
  const [transNote, setTransNote] = useState('');
  const [failureReason, setFailureReason] = useState('');
  const [locationCity, setLocationCity] = useState('');
  const [recordCol, setRecordCol] = useState(true);
  const [payMethod, setPayMethod] = useState<'cash' | 'card' | 'bank_transfer'>('cash');

  const q = search.trim().toLowerCase();
  const filtered = shipments.filter((s) => {
    if (statusFilter && s.status !== statusFilter) return false;
    if (branchFilter && s.branchId !== branchFilter) return false;
    if (courierFilter && s.assignedCourierId !== courierFilter) return false;
    if (!q) return true;
    return [
      s.trackingNumber,
      s.recipientName,
      s.recipientPhone,
      s.recipientCity,
      s.merchantName ?? '',
      s.assignedCourierName ?? '',
    ].some((v) => v.toLowerCase().includes(q));
  });

  const activeCouriers = couriers.filter((c) => c.status === 'active');

  const openCreate = () => {
    const defaultBranch = branches.find((b) => b.isHeadquarters) ?? branches[0];
    setBranchId(defaultBranch?.id ?? '');
    setOriginCity(defaultBranch?.city ?? '');
    setMerchantId('');
    setCustomerId('');
    setRecipientName('');
    setRecipientPhone('');
    setRecipientCity(defaultBranch?.city ?? '');
    setRecipientAddress('');
    setWeightGrams('1000');
    setPieces('1');
    setPaymentType('cod');
    setCodAmount('0');
    setDeliveryNotes('');
    setExternalRef('');
    setAssignedCourierId('');
    setCreateOpen(true);
  };

  const handleSelectCustomer = (id: string) => {
    setCustomerId(id);
    const found = customers.find((c) => c.id === id);
    if (found) {
      setRecipientName(found.fullName);
      setRecipientPhone(found.phone);
      setRecipientCity(found.city);
      setRecipientAddress(found.address || found.district || found.city);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const codCents =
        paymentType === 'cod' ? Math.max(0, Math.round((Number(codAmount) || 0) * 100)) : 0;
      await apiRequest('/api/tenant/shipments', {
        method: 'POST',
        body: {
          branchId,
          merchantId: merchantId || null,
          customerId: customerId || null,
          recipientName,
          recipientPhone,
          recipientCity,
          recipientAddress,
          originCity,
          weightGrams: Math.max(1, Math.trunc(Number(weightGrams) || 1000)),
          pieces: Math.max(1, Math.trunc(Number(pieces) || 1)),
          paymentType,
          codAmountCents: codCents,
          deliveryNotes,
          externalRef,
          assignedCourierId: assignedCourierId || null,
        },
      });
      setCreateOpen(false);
      await onReload();
      onNotify(
        locale === 'ar'
          ? 'تم إنشاء الشحنة واحتساب الرسوم بنجاح.'
          : 'Shipment created successfully.',
      );
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (s: ShipmentDTO) => {
    setDetailTarget(s);
    setDetailEvents([]);
    setDetailLoading(true);
    const allowed = SHIPMENT_TRANSITIONS[s.status] ?? [];
    setNextStatus(allowed[0] ?? '');
    setTransNote('');
    setFailureReason('');
    setLocationCity(s.recipientCity);
    setRecordCol(s.paymentType === 'cod');
    setPayMethod('cash');
    try {
      const res = await apiRequest<{ shipment: ShipmentDTO; events: ShipmentEventDTO[] }>(
        `/api/tenant/shipments/${s.id}`,
      );
      setDetailTarget(res.shipment);
      setDetailEvents(res.events);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setDetailLoading(false);
    }
  };

  const handleAssign = async (e: FormEvent) => {
    e.preventDefault();
    if (!assignTarget || !assignCourierId) return;
    setBusy(true);
    try {
      await apiRequest(`/api/tenant/shipments/${assignTarget.id}/assign`, {
        method: 'POST',
        body: { courierId: assignCourierId, note: assignNote || undefined },
      });
      setAssignTarget(null);
      await onReload();
      onNotify(locale === 'ar' ? 'تم تعيين المندوب للشحنة.' : 'Courier assigned to shipment.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleBulkDistribute = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0 || distCouriers.length === 0) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ assignedCount: number }>('/api/tenant/shipments/distribute', {
        method: 'POST',
        body: {
          shipmentIds: selectedIds,
          courierIds: distCouriers,
          strategy: distStrategy,
        },
      });
      setDistOpen(false);
      setSelectedIds([]);
      setDistCouriers([]);
      await onReload();
      onNotify(
        locale === 'ar'
          ? `تم توزيع ${res.assignedCount} شحنة بنجاح.`
          : `Distributed ${res.assignedCount} shipments successfully.`,
      );
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailTarget || !nextStatus) return;
    setBusy(true);
    try {
      await apiRequest(`/api/tenant/shipments/${detailTarget.id}/transition`, {
        method: 'POST',
        body: {
          toStatus: nextStatus,
          note: transNote || undefined,
          failureReason: nextStatus === 'delivery_failed' ? failureReason || undefined : undefined,
          locationCity: locationCity || undefined,
          recordCollection: nextStatus === 'delivered' ? recordCol : undefined,
          paymentMethod: nextStatus === 'delivered' && recordCol ? payMethod : undefined,
        },
      });
      await onReload();
      await openDetail({ ...detailTarget, status: nextStatus });
      onNotify(locale === 'ar' ? 'تم تحديث حالة الشحنة بنجاح.' : 'Shipment status updated.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleAllVisible = () => {
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((s) => s.id));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2 min-w-0">
          {canWrite && selectedIds.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setDistCouriers(activeCouriers.slice(0, 2).map((c) => c.id));
                setDistOpen(true);
              }}
              className={secondaryBtnClass}
            >
              <AppIcon name="route" variant="table" />
              <span>
                {locale === 'ar'
                  ? `توزيع تلقائي (${selectedIds.length})`
                  : `Distribute (${selectedIds.length})`}
              </span>
            </button>
          ) : null}
        </div>
        {canWrite ? (
          <button
            type="button"
            onClick={openCreate}
            className={`${primaryBtnClass} w-full sm:w-auto`}
          >
            <AppIcon name="add" variant="table" />
            <span>{locale === 'ar' ? 'إنشاء شحنة' : 'Create Shipment'}</span>
          </button>
        ) : null}
      </div>

      <DataToolbar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={
          locale === 'ar'
            ? 'ابحث برقم التتبع أو المستلم أو الهاتف أو المندوب...'
            : 'Search tracking number, recipient, phone, or courier...'
        }
        filters={
          <>
            <select
              className={filterSelectClass}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">{t(locale, 'allStatuses')}</option>
              {(Object.keys(SHIPMENT_TRANSITIONS) as ShipmentStatus[]).map((st) => (
                <option key={st} value={st}>
                  {statusLabel(locale, st)}
                </option>
              ))}
            </select>
            <select
              className={filterSelectClass}
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
            >
              <option value="">{locale === 'ar' ? 'جميع الفروع' : 'All branches'}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nameAr}
                </option>
              ))}
            </select>
            <select
              className={filterSelectClass}
              value={courierFilter}
              onChange={(e) => setCourierFilter(e.target.value)}
            >
              <option value="">{locale === 'ar' ? 'جميع المندوبين' : 'All couriers'}</option>
              {couriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName}
                </option>
              ))}
            </select>
          </>
        }
        count={filtered.length}
        countLabel={t(locale, 'recordsLabel')}
        hasActiveFilters={Boolean(search || statusFilter || branchFilter || courierFilter)}
        onClearFilters={() => {
          setSearch('');
          setStatusFilter('');
          setBranchFilter('');
          setCourierFilter('');
        }}
        clearLabel={t(locale, 'clearFilters')}
      />

      {filtered.length === 0 ? (
        <EmptyState
          icon="shipments"
          title={locale === 'ar' ? 'لا توجد شحنات بعد' : 'No shipments yet'}
          description={
            locale === 'ar'
              ? 'أنشئ أول شحنة ليتم توليد رقم التتبع واحتساب الرسوم من قواعد التسعير.'
              : 'Create your first shipment to generate a tracking number and server-side quote.'
          }
        />
      ) : (
        <>
          {/* Mobile shipment card list */}
          <div className="md:hidden space-y-3">
            {filtered.map((s) => (
              <article
                key={s.id}
                className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {canWrite ? (
                      <input
                        type="checkbox"
                        className="mt-1 w-4 h-4 shrink-0"
                        checked={selectedIds.includes(s.id)}
                        onChange={() => toggleSelect(s.id)}
                        aria-label={s.trackingNumber}
                      />
                    ) : null}
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => void openDetail(s)}
                        className="font-mono text-sm font-semibold text-[var(--sv-accent-text)] hover:underline cursor-pointer truncate block max-w-full"
                        dir="ltr"
                      >
                        {s.trackingNumber}
                      </button>
                      <p className="text-xs font-medium text-[var(--sv-text)] mt-0.5 truncate">
                        {s.recipientName}
                      </p>
                      <p
                        className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums"
                        dir="ltr"
                      >
                        {s.recipientPhone}
                      </p>
                    </div>
                  </div>
                  <StatusText status={s.status} locale={locale} />
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[var(--sv-border-subtle)]">
                  <div className="min-w-0">
                    <span className="text-[10px] text-[var(--sv-text-subtle)] block">
                      {locale === 'ar' ? 'المسار' : 'Route'}
                    </span>
                    <span className="text-[var(--sv-text-secondary)] truncate block">
                      {s.originCity} → {s.recipientCity}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] text-[var(--sv-text-subtle)] block">
                      {locale === 'ar' ? 'المندوب' : 'Courier'}
                    </span>
                    <span className="text-[var(--sv-text-secondary)] truncate block">
                      {s.assignedCourierName || (locale === 'ar' ? 'غير معيّن' : 'Unassigned')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sv-border-subtle)]">
                  <div className="min-w-0">
                    <span className="text-sm font-semibold text-[var(--sv-text)] tabular-nums">
                      {formatMinorUnits(s.totalDueCents, s.currencyCode, locale)}
                    </span>
                    <span className="ms-1.5 text-[10px] text-[var(--sv-text-subtle)] uppercase">
                      {s.paymentType}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {canWrite &&
                    s.status !== 'delivered' &&
                    s.status !== 'returned' &&
                    s.status !== 'cancelled' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAssignTarget(s);
                          setAssignCourierId(s.assignedCourierId || activeCouriers[0]?.id || '');
                          setAssignNote('');
                        }}
                        className="min-h-[40px] px-3 rounded-xl border border-[var(--sv-accent-soft-border)] bg-[var(--sv-accent-soft)] text-[var(--sv-accent-text)] text-xs font-medium inline-flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                      >
                        <AppIcon name="couriers" variant="inline" />
                        <span>{locale === 'ar' ? 'تعيين' : 'Assign'}</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void openDetail(s)}
                      className="min-h-[40px] px-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text-secondary)] text-xs font-medium inline-flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                    >
                      <AppIcon name="showPassword" variant="inline" />
                      <span>{locale === 'ar' ? 'التفاصيل' : 'Details'}</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {/* Desktop table */}
          <div className={`hidden md:block ${tableCardClass}`}>
            <table className="w-full text-sm text-start">
              <thead className={tableHeadClass}>
                <tr>
                  {canWrite ? (
                    <th className="px-3 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={selectedIds.length === filtered.length && filtered.length > 0}
                        onChange={toggleAllVisible}
                        aria-label="Select all"
                      />
                    </th>
                  ) : null}
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'رقم التتبع' : 'Tracking'}
                  </th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'المستلم' : 'Recipient'}
                  </th>
                  <th className="px-4 py-3 text-start">{locale === 'ar' ? 'المسار' : 'Route'}</th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'المندوب' : 'Courier'}
                  </th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'المستحق' : 'Amount Due'}
                  </th>
                  <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                  <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {filtered.map((s) => (
                  <tr key={s.id} className={tableRowClass}>
                    {canWrite ? (
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(s.id)}
                          onChange={() => toggleSelect(s.id)}
                          aria-label={s.trackingNumber}
                        />
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => void openDetail(s)}
                        className="font-mono text-xs font-semibold text-[var(--sv-accent-text)] hover:underline cursor-pointer"
                        dir="ltr"
                      >
                        {s.trackingNumber}
                      </button>
                      {s.merchantName ? (
                        <p className="text-[11px] text-[var(--sv-text-subtle)]">{s.merchantName}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[var(--sv-text)] text-xs">{s.recipientName}</p>
                      <p
                        className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums"
                        dir="ltr"
                      >
                        {s.recipientPhone}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--sv-text-secondary)]">
                      {s.originCity} → {s.recipientCity}
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--sv-text-secondary)]">
                      {s.assignedCourierName || (
                        <span className="text-[var(--sv-text-subtle)]">
                          {locale === 'ar' ? 'غير معيّن' : 'Unassigned'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      <p className="font-semibold text-[var(--sv-text)]">
                        {formatMinorUnits(s.totalDueCents, s.currencyCode, locale)}
                      </p>
                      <p className="text-[10px] text-[var(--sv-text-subtle)] uppercase">
                        {s.paymentType}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={s.status} locale={locale} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {canWrite &&
                        s.status !== 'delivered' &&
                        s.status !== 'returned' &&
                        s.status !== 'cancelled' ? (
                          <IconButton
                            icon="couriers"
                            tone="accent"
                            label={locale === 'ar' ? 'تعيين مندوب' : 'Assign Courier'}
                            onClick={() => {
                              setAssignTarget(s);
                              setAssignCourierId(
                                s.assignedCourierId || activeCouriers[0]?.id || '',
                              );
                              setAssignNote('');
                            }}
                          />
                        ) : null}
                        <IconButton
                          icon="showPassword"
                          label={locale === 'ar' ? 'التفاصيل والخط الزمني' : 'Details & Timeline'}
                          onClick={() => void openDetail(s)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Create Shipment Modal */}
      <Modal
        open={createOpen}
        wide
        title={locale === 'ar' ? 'إنشاء شحنة جديدة' : 'Create Shipment'}
        onClose={() => setCreateOpen(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label={t(locale, 'branchLabel')}>
              <select
                required
                className={inputClass}
                value={branchId}
                onChange={(e) => {
                  const id = e.target.value;
                  setBranchId(id);
                  const br = branches.find((b) => b.id === id);
                  if (br) setOriginCity(br.city);
                }}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nameAr} ({b.city})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={locale === 'ar' ? 'التاجر (اختياري)' : 'Merchant (optional)'}>
              <select
                className={inputClass}
                value={merchantId}
                onChange={(e) => setMerchantId(e.target.value)}
              >
                <option value="">—</option>
                {merchants.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.code})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              label={locale === 'ar' ? 'اختيار من العملاء (اختياري)' : 'Saved Customer (optional)'}
            >
              <select
                className={inputClass}
                value={customerId}
                onChange={(e) => handleSelectCustomer(e.target.value)}
              >
                <option value="">—</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} — {c.phone}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              label={locale === 'ar' ? 'تعيين لمندوب (اختياري)' : 'Assign Courier (optional)'}
            >
              <select
                className={inputClass}
                value={assignedCourierId}
                onChange={(e) => setAssignedCourierId(e.target.value)}
              >
                <option value="">{locale === 'ar' ? 'لاحقًا' : 'Assign later'}</option>
                {activeCouriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.code})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={locale === 'ar' ? 'اسم المستلم' : 'Recipient Name'}>
              <input
                required
                className={inputClass}
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'هاتف المستلم' : 'Recipient Phone'}>
              <input
                required
                dir="ltr"
                className={inputClass}
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'مدينة المصدر' : 'Origin City'}>
              <input
                required
                className={inputClass}
                value={originCity}
                onChange={(e) => setOriginCity(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'مدينة الوجهة' : 'Recipient City'}>
              <input
                required
                className={inputClass}
                value={recipientCity}
                onChange={(e) => setRecipientCity(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'الوزن (جرام)' : 'Weight (grams)'}>
              <input
                type="number"
                min={1}
                required
                className={inputClass}
                value={weightGrams}
                onChange={(e) => setWeightGrams(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'عدد القطع' : 'Pieces'}>
              <input
                type="number"
                min={1}
                required
                className={inputClass}
                value={pieces}
                onChange={(e) => setPieces(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'نوع الدفع' : 'Payment Type'}>
              <select
                className={inputClass}
                value={paymentType}
                onChange={(e) => setPaymentType(e.target.value as 'cod' | 'prepaid')}
              >
                <option value="cod">
                  {locale === 'ar' ? 'دفع عند الاستلام (COD)' : 'Cash on Delivery (COD)'}
                </option>
                <option value="prepaid">{locale === 'ar' ? 'مدفوع مسبقًا' : 'Prepaid'}</option>
              </select>
            </FormField>
            <FormField
              label={
                locale === 'ar' ? `مبلغ التحصيل (${currencyCode})` : `COD Amount (${currencyCode})`
              }
            >
              <input
                type="number"
                step="0.01"
                min={0}
                disabled={paymentType !== 'cod'}
                className={inputClass}
                value={codAmount}
                onChange={(e) => setCodAmount(e.target.value)}
              />
            </FormField>
          </div>
          <FormField label={locale === 'ar' ? 'عنوان التوصيل التفصيلي' : 'Delivery Address'}>
            <input
              required
              className={inputClass}
              value={recipientAddress}
              onChange={(e) => setRecipientAddress(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField
              label={locale === 'ar' ? 'رقم مرجعي خارجي (اختياري)' : 'External Ref (optional)'}
            >
              <input
                dir="ltr"
                className={inputClass}
                value={externalRef}
                onChange={(e) => setExternalRef(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'ملاحظات التوصيل' : 'Delivery Notes'}>
              <input
                className={inputClass}
                value={deliveryNotes}
                onChange={(e) => setDeliveryNotes(e.target.value)}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className={secondaryBtnClass}
              onClick={() => setCreateOpen(false)}
            >
              {t(locale, 'cancel')}
            </button>
            <button type="submit" disabled={busy} className={primaryBtnClass}>
              {busy ? t(locale, 'creating') : t(locale, 'create')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Single Assign Modal */}
      <Modal
        open={Boolean(assignTarget)}
        title={locale === 'ar' ? 'تعيين مندوب للشحنة' : 'Assign Courier'}
        onClose={() => setAssignTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleAssign} className="space-y-4">
          <p className="text-xs text-[var(--sv-text-subtle)] font-mono" dir="ltr">
            {assignTarget?.trackingNumber}
          </p>
          <FormField label={locale === 'ar' ? 'اختر المندوب' : 'Select Courier'}>
            <select
              required
              className={inputClass}
              value={assignCourierId}
              onChange={(e) => setAssignCourierId(e.target.value)}
            >
              <option value="">—</option>
              {activeCouriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.code}) — {c.branchNameAr}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t(locale, 'notesLabel')}>
            <input
              className={inputClass}
              value={assignNote}
              onChange={(e) => setAssignNote(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className={secondaryBtnClass}
              onClick={() => setAssignTarget(null)}
            >
              {t(locale, 'cancel')}
            </button>
            <button type="submit" disabled={busy || !assignCourierId} className={primaryBtnClass}>
              {busy ? t(locale, 'saving') : t(locale, 'confirm')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Distribute Modal */}
      <Modal
        open={distOpen}
        title={locale === 'ar' ? 'توزيع متوازن للشحنات' : 'Balanced Shipment Distribution'}
        onClose={() => setDistOpen(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleBulkDistribute} className="space-y-4">
          <p className="text-xs text-[var(--sv-text-subtle)]">
            {locale === 'ar'
              ? `سيتم توزيع ${selectedIds.length} شحنة محددة على المندوبين المختارين.`
              : `Distributing ${selectedIds.length} selected shipments across chosen couriers.`}
          </p>
          <FormField label={locale === 'ar' ? 'خوارزمية التوزيع' : 'Distribution Strategy'}>
            <select
              className={inputClass}
              value={distStrategy}
              onChange={(e) => setDistStrategy(e.target.value as 'least_loaded' | 'round_robin')}
            >
              <option value="least_loaded">
                {locale === 'ar' ? 'الأقل حملاً أولاً (Least Loaded)' : 'Least Loaded First'}
              </option>
              <option value="round_robin">
                {locale === 'ar' ? 'توزيع دائري متساوٍ (Round Robin)' : 'Round Robin'}
              </option>
            </select>
          </FormField>
          <div className="space-y-2 max-h-48 overflow-y-auto border border-[var(--sv-border)] rounded-lg p-3">
            {activeCouriers.map((c) => {
              const checked = distCouriers.includes(c.id);
              return (
                <label key={c.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setDistCouriers((prev) =>
                        checked ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                      )
                    }
                  />
                  <span className="font-medium text-[var(--sv-text)]">{c.fullName}</span>
                  <span className="text-[var(--sv-text-subtle)]">({c.branchNameAr})</span>
                </label>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={secondaryBtnClass} onClick={() => setDistOpen(false)}>
              {t(locale, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={busy || distCouriers.length === 0}
              className={primaryBtnClass}
            >
              {busy ? t(locale, 'saving') : locale === 'ar' ? 'تنفيذ التوزيع' : 'Distribute Now'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Shipment Detail + Timeline + State Transition Modal */}
      <Modal
        open={Boolean(detailTarget)}
        wide
        title={detailTarget ? detailTarget.trackingNumber : ''}
        onClose={() => setDetailTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        {detailTarget ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[var(--sv-surface-subtle)] p-4 rounded-xl border border-[var(--sv-border-subtle)]">
              <div>
                <p className="text-[var(--sv-text-subtle)]">{t(locale, 'status')}</p>
                <div className="mt-1">
                  <StatusText status={detailTarget.status} locale={locale} />
                </div>
              </div>
              <div>
                <p className="text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'المستلم' : 'Recipient'}
                </p>
                <p className="mt-1 font-medium text-[var(--sv-text)]">
                  {detailTarget.recipientName}
                </p>
                <p className="text-[var(--sv-text-subtle)]" dir="ltr">
                  {detailTarget.recipientPhone}
                </p>
              </div>
              <div>
                <p className="text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'رسوم التوصيل' : 'Delivery Fee'}
                </p>
                <p className="mt-1 font-semibold tabular-nums">
                  {formatMinorUnits(
                    detailTarget.deliveryFeeCents,
                    detailTarget.currencyCode,
                    locale,
                  )}
                </p>
              </div>
              <div>
                <p className="text-[var(--sv-text-subtle)]">
                  {locale === 'ar' ? 'الإجمالي المستحق' : 'Total Due'}
                </p>
                <p className="mt-1 font-semibold text-[var(--sv-accent-text)] tabular-nums">
                  {formatMinorUnits(detailTarget.totalDueCents, detailTarget.currencyCode, locale)}
                </p>
              </div>
            </div>

            {canWrite && (SHIPMENT_TRANSITIONS[detailTarget.status] ?? []).length > 0 ? (
              <form
                onSubmit={handleTransition}
                className="space-y-3 p-4 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)]"
              >
                <h3 className="text-xs font-semibold text-[var(--sv-text)]">
                  {locale === 'ar' ? 'تحديث حالة الشحنة' : 'Update Shipment Status'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={locale === 'ar' ? 'الحالة الجديدة' : 'Next Status'}>
                    <select
                      className={inputClass}
                      value={nextStatus}
                      onChange={(e) => setNextStatus(e.target.value as ShipmentStatus)}
                    >
                      {(SHIPMENT_TRANSITIONS[detailTarget.status] ?? []).map((st) => (
                        <option key={st} value={st}>
                          {statusLabel(locale, st)}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label={locale === 'ar' ? 'المدينة الحالية' : 'Location City'}>
                    <input
                      className={inputClass}
                      value={locationCity}
                      onChange={(e) => setLocationCity(e.target.value)}
                    />
                  </FormField>
                </div>
                {nextStatus === 'delivery_failed' ? (
                  <FormField label={locale === 'ar' ? 'سبب فشل التوصيل' : 'Failure Reason'}>
                    <input
                      required
                      className={inputClass}
                      value={failureReason}
                      onChange={(e) => setFailureReason(e.target.value)}
                    />
                  </FormField>
                ) : null}
                {nextStatus === 'delivered' &&
                detailTarget.paymentType === 'cod' &&
                !detailTarget.hasCollection ? (
                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={recordCol}
                        onChange={(e) => setRecordCol(e.target.checked)}
                      />
                      <span>
                        {locale === 'ar'
                          ? 'تسجيل التحصيل المالي فورًا'
                          : 'Record collection immediately'}
                      </span>
                    </label>
                    {recordCol ? (
                      <select
                        className={filterSelectClass}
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
                    ) : null}
                  </div>
                ) : null}
                <FormField label={t(locale, 'notesLabel')}>
                  <textarea
                    rows={2}
                    className={textareaClass}
                    value={transNote}
                    onChange={(e) => setTransNote(e.target.value)}
                  />
                </FormField>
                <div className="flex justify-end">
                  <button type="submit" disabled={busy || !nextStatus} className={primaryBtnClass}>
                    {busy
                      ? t(locale, 'saving')
                      : locale === 'ar'
                        ? 'تحديث الحالة'
                        : 'Apply Transition'}
                  </button>
                </div>
              </form>
            ) : null}

            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[var(--sv-text)]">
                {locale === 'ar' ? 'الخط الزمني غير القابل للتعديل' : 'Immutable Event Timeline'}
              </h3>
              {detailLoading ? (
                <p className="text-xs text-[var(--sv-text-subtle)]">{t(locale, 'loading')}</p>
              ) : detailEvents.length === 0 ? (
                <p className="text-xs text-[var(--sv-text-subtle)]">{t(locale, 'noData')}</p>
              ) : (
                <ol className="space-y-3 ps-5 border-s border-[var(--sv-border)]">
                  {detailEvents.map((ev) => (
                    <li key={ev.id} className="relative text-xs">
                      <span className="absolute -start-[25px] top-1.5 w-2 h-2 rounded-full bg-[var(--sv-accent)]" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <StatusText status={ev.statusTo || ev.eventType} locale={locale} />
                          {ev.actorName ? (
                            <span className="text-[var(--sv-text-subtle)]">({ev.actorName})</span>
                          ) : null}
                        </div>
                        <span className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums">
                          {formatDateTime(ev.createdAt, locale)}
                        </span>
                      </div>
                      {ev.note ? (
                        <p className="mt-1 text-[var(--sv-text-secondary)]">{ev.note}</p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
