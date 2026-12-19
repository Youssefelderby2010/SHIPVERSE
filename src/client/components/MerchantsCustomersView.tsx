import { useState, type FormEvent } from 'react';
import type { BranchDTO, CustomerDTO, Locale, MerchantDTO } from '../../shared/types.ts';
import { apiRequest, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import {
  DataToolbar,
  EmptyState,
  FormField,
  IconButton,
  Modal,
  StatusText,
  filterSelectClass,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableHeadClass,
  tableRowClass,
  textareaClass,
} from './UiPrimitives.tsx';

export function MerchantsCustomersView({
  locale,
  branches,
  merchants,
  customers,
  canWriteMerchants,
  canWriteCustomers,
  onReload,
  onNotify,
  onError,
}: {
  locale: Locale;
  branches: BranchDTO[];
  merchants: MerchantDTO[];
  customers: CustomerDTO[];
  canWriteMerchants: boolean;
  canWriteCustomers: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'merchants' | 'customers'>('merchants');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [busy, setBusy] = useState(false);

  // Merchant modal
  const [merchantModalOpen, setMerchantModalOpen] = useState(false);
  const [editingMerchant, setEditingMerchant] = useState<MerchantDTO | null>(null);
  const [mCode, setMCode] = useState('');
  const [mName, setMName] = useState('');
  const [mContact, setMContact] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mCity, setMCity] = useState('');
  const [mBranchId, setMBranchId] = useState('');
  const [mAddress, setMAddress] = useState('');
  const [mNotes, setMNotes] = useState('');
  const [mStatus, setMStatus] = useState<'active' | 'inactive'>('active');

  // Customer modal
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerDTO | null>(null);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cCity, setCCity] = useState('');
  const [cDistrict, setCDistrict] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cNotes, setCNotes] = useState('');

  const q = search.trim().toLowerCase();
  const filteredMerchants = merchants.filter((m) => {
    if (statusFilter && m.status !== statusFilter) return false;
    if (!q) return true;
    return [m.code, m.name, m.phone, m.city, m.contactName ?? ''].some((v) =>
      v.toLowerCase().includes(q),
    );
  });
  const filteredCustomers = customers.filter((c) => {
    if (!q) return true;
    return [c.fullName, c.phone, c.city, c.district ?? ''].some((v) => v.toLowerCase().includes(q));
  });

  const openNewMerchant = () => {
    setEditingMerchant(null);
    setMCode('');
    setMName('');
    setMContact('');
    setMPhone('');
    setMEmail('');
    setMCity('');
    setMBranchId(branches[0]?.id ?? '');
    setMAddress('');
    setMNotes('');
    setMStatus('active');
    setMerchantModalOpen(true);
  };

  const openEditMerchant = (m: MerchantDTO) => {
    setEditingMerchant(m);
    setMCode(m.code);
    setMName(m.name);
    setMContact(m.contactName ?? '');
    setMPhone(m.phone);
    setMEmail(m.email ?? '');
    setMCity(m.city);
    setMBranchId(m.branchId ?? '');
    setMAddress(m.address ?? '');
    setMNotes(m.notes ?? '');
    setMStatus(m.status === 'inactive' ? 'inactive' : 'active');
    setMerchantModalOpen(true);
  };

  const handleSaveMerchant = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingMerchant) {
        await apiRequest(`/api/tenant/merchants/${editingMerchant.id}`, {
          method: 'PATCH',
          body: {
            branchId: mBranchId || null,
            name: mName,
            contactName: mContact || null,
            phone: mPhone,
            email: mEmail || null,
            city: mCity,
            address: mAddress || null,
            notes: mNotes || null,
            status: mStatus,
          },
        });
      } else {
        await apiRequest('/api/tenant/merchants', {
          method: 'POST',
          body: {
            branchId: mBranchId || null,
            code: mCode,
            name: mName,
            contactName: mContact,
            phone: mPhone,
            email: mEmail,
            city: mCity,
            address: mAddress,
            notes: mNotes,
          },
        });
      }
      setMerchantModalOpen(false);
      await onReload();
      onNotify(locale === 'ar' ? 'تم حفظ بيانات التاجر بنجاح.' : 'Merchant saved successfully.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveMerchant = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/tenant/merchants/${id}`, { method: 'DELETE' });
      await onReload();
      onNotify(locale === 'ar' ? 'تمت أرشفة التاجر.' : 'Merchant archived.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const openNewCustomer = () => {
    setEditingCustomer(null);
    setCName('');
    setCPhone('');
    setCEmail('');
    setCCity('');
    setCDistrict('');
    setCAddress('');
    setCNotes('');
    setCustomerModalOpen(true);
  };

  const openEditCustomer = (c: CustomerDTO) => {
    setEditingCustomer(c);
    setCName(c.fullName);
    setCPhone(c.phone);
    setCEmail(c.email ?? '');
    setCCity(c.city);
    setCDistrict(c.district ?? '');
    setCAddress(c.address ?? '');
    setCNotes(c.notes ?? '');
    setCustomerModalOpen(true);
  };

  const handleSaveCustomer = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingCustomer) {
        await apiRequest(`/api/tenant/customers/${editingCustomer.id}`, {
          method: 'PATCH',
          body: {
            fullName: cName,
            phone: cPhone,
            email: cEmail || null,
            city: cCity,
            district: cDistrict || null,
            address: cAddress || null,
            notes: cNotes || null,
          },
        });
      } else {
        await apiRequest('/api/tenant/customers', {
          method: 'POST',
          body: {
            fullName: cName,
            phone: cPhone,
            email: cEmail,
            city: cCity,
            district: cDistrict,
            address: cAddress,
            notes: cNotes,
          },
        });
      }
      setCustomerModalOpen(false);
      await onReload();
      onNotify(locale === 'ar' ? 'تم حفظ بيانات العميل بنجاح.' : 'Customer saved successfully.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveCustomer = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/tenant/customers/${id}`, { method: 'DELETE' });
      await onReload();
      onNotify(locale === 'ar' ? 'تمت أرشفة العميل.' : 'Customer archived.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="grid grid-cols-2 sm:inline-flex rounded-2xl sm:rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setTab('merchants');
              setSearch('');
              setStatusFilter('');
            }}
            className={`px-3.5 min-h-[40px] sm:min-h-0 sm:h-8 text-xs font-medium rounded-xl sm:rounded-md transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap ${
              tab === 'merchants'
                ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-contrast)]'
                : 'text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)]'
            }`}
          >
            {locale === 'ar' ? `التجار (${merchants.length})` : `Merchants (${merchants.length})`}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('customers');
              setSearch('');
              setStatusFilter('');
            }}
            className={`px-3.5 min-h-[40px] sm:min-h-0 sm:h-8 text-xs font-medium rounded-xl sm:rounded-md transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap ${
              tab === 'customers'
                ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-contrast)]'
                : 'text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)]'
            }`}
          >
            {locale === 'ar' ? `العملاء (${customers.length})` : `Customers (${customers.length})`}
          </button>
        </div>

        {tab === 'merchants' && canWriteMerchants ? (
          <button
            type="button"
            onClick={openNewMerchant}
            className={`${primaryBtnClass} w-full sm:w-auto`}
          >
            <AppIcon name="add" variant="table" />
            <span>{locale === 'ar' ? 'إضافة تاجر' : 'Add Merchant'}</span>
          </button>
        ) : null}
        {tab === 'customers' && canWriteCustomers ? (
          <button
            type="button"
            onClick={openNewCustomer}
            className={`${primaryBtnClass} w-full sm:w-auto`}
          >
            <AppIcon name="add" variant="table" />
            <span>{locale === 'ar' ? 'إضافة عميل' : 'Add Customer'}</span>
          </button>
        ) : null}
      </div>

      <DataToolbar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={
          tab === 'merchants'
            ? locale === 'ar'
              ? 'ابحث برمز التاجر أو الاسم أو المدينة...'
              : 'Search merchant code, name, or city...'
            : locale === 'ar'
              ? 'ابحث باسم العميل أو الهاتف أو المدينة...'
              : 'Search customer name, phone, or city...'
        }
        filters={
          tab === 'merchants' ? (
            <select
              className={filterSelectClass}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">{t(locale, 'allStatuses')}</option>
              <option value="active">{t(locale, 'status_active')}</option>
              <option value="inactive">{t(locale, 'status_inactive')}</option>
            </select>
          ) : undefined
        }
        count={tab === 'merchants' ? filteredMerchants.length : filteredCustomers.length}
        countLabel={t(locale, 'recordsLabel')}
        hasActiveFilters={Boolean(search || statusFilter)}
        onClearFilters={() => {
          setSearch('');
          setStatusFilter('');
        }}
        clearLabel={t(locale, 'clearFilters')}
      />

      {tab === 'merchants' ? (
        filteredMerchants.length === 0 ? (
          <EmptyState
            icon="merchants"
            title={locale === 'ar' ? 'لا يوجد تجار مسجلون' : 'No merchants found'}
            description={
              locale === 'ar'
                ? 'أضف حسابات التجار لربط الشحنات وتتبع أحجام الإرسال بدقة.'
                : 'Add merchant accounts to link shipments and track real shipping volumes.'
            }
          />
        ) : (
          <>
            <div className="md:hidden space-y-3">
              {filteredMerchants.map((m) => (
                <article
                  key={m.id}
                  className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl p-4 space-y-2.5 shadow-[var(--sv-shadow-xs)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[var(--sv-text)] truncate">
                        {m.name}
                      </p>
                      <p className="text-[11px] font-mono text-[var(--sv-text-subtle)]">{m.code}</p>
                    </div>
                    <StatusText status={m.status} locale={locale} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--sv-text-secondary)] pt-2 border-t border-[var(--sv-border-subtle)]">
                    <span>
                      {m.city} · <span dir="ltr">{m.phone}</span>
                    </span>
                    <span className="font-semibold tabular-nums">
                      {m.shipmentCount} {locale === 'ar' ? 'شحنة' : 'shipments'}
                    </span>
                  </div>
                  {canWriteMerchants ? (
                    <div className="flex justify-end gap-1.5 pt-1">
                      <IconButton
                        icon="edit"
                        label={t(locale, 'edit')}
                        onClick={() => openEditMerchant(m)}
                      />
                      <IconButton
                        icon="archive"
                        tone="danger"
                        label={t(locale, 'archive')}
                        disabled={busy}
                        onClick={() => void handleArchiveMerchant(m.id)}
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
                    <th className="px-4 py-3 text-start">{locale === 'ar' ? 'الرمز' : 'Code'}</th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'التاجر' : 'Merchant'}
                    </th>
                    <th className="px-4 py-3 text-start">{t(locale, 'phoneLabel')}</th>
                    <th className="px-4 py-3 text-start">{t(locale, 'cityLabel')}</th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'الشحنات' : 'Shipments'}
                    </th>
                    <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                    {canWriteMerchants ? (
                      <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {filteredMerchants.map((m) => (
                    <tr key={m.id} className={tableRowClass}>
                      <td className="px-4 py-3 font-mono text-xs text-[var(--sv-text-secondary)]">
                        {m.code}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[var(--sv-text)]">{m.name}</p>
                        {m.branchNameAr ? (
                          <p className="text-xs text-[var(--sv-text-subtle)]">{m.branchNameAr}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums" dir="ltr">
                        {m.phone}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--sv-text-secondary)]">
                        {m.city}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold tabular-nums">
                        {m.shipmentCount}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={m.status} locale={locale} />
                      </td>
                      {canWriteMerchants ? (
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            <IconButton
                              icon="edit"
                              label={t(locale, 'edit')}
                              onClick={() => openEditMerchant(m)}
                            />
                            <IconButton
                              icon="archive"
                              tone="danger"
                              label={t(locale, 'archive')}
                              disabled={busy}
                              onClick={() => void handleArchiveMerchant(m.id)}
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
        )
      ) : filteredCustomers.length === 0 ? (
        <EmptyState
          icon="customers"
          title={locale === 'ar' ? 'لا يوجد عملاء مسجلون' : 'No customers found'}
          description={
            locale === 'ar'
              ? 'سجّل بيانات المستلمين المتكررين لتسريع إنشاء الشحنات الجديدة.'
              : 'Save frequent recipients to speed up shipment creation.'
          }
        />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {filteredCustomers.map((c) => (
              <article
                key={c.id}
                className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl p-4 space-y-2.5 shadow-[var(--sv-shadow-xs)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-[var(--sv-text)] truncate">
                      {c.fullName}
                    </p>
                    <p className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums" dir="ltr">
                      {c.phone}
                    </p>
                  </div>
                  <span className="text-xs font-semibold tabular-nums text-[var(--sv-text-secondary)]">
                    {c.shipmentCount} {locale === 'ar' ? 'شحنة' : 'shipments'}
                  </span>
                </div>
                <p className="text-xs text-[var(--sv-text-secondary)] pt-2 border-t border-[var(--sv-border-subtle)]">
                  {c.city}
                  {c.district ? ` · ${c.district}` : ''}
                  {c.address ? ` — ${c.address}` : ''}
                </p>
                {canWriteCustomers ? (
                  <div className="flex justify-end gap-1.5 pt-1">
                    <IconButton
                      icon="edit"
                      label={t(locale, 'edit')}
                      onClick={() => openEditCustomer(c)}
                    />
                    <IconButton
                      icon="archive"
                      tone="danger"
                      label={t(locale, 'archive')}
                      disabled={busy}
                      onClick={() => void handleArchiveCustomer(c.id)}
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
                  <th className="px-4 py-3 text-start">{t(locale, 'fullNameLabel')}</th>
                  <th className="px-4 py-3 text-start">{t(locale, 'phoneLabel')}</th>
                  <th className="px-4 py-3 text-start">{t(locale, 'cityLabel')}</th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'الشحنات' : 'Shipments'}
                  </th>
                  {canWriteCustomers ? (
                    <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {filteredCustomers.map((c) => (
                  <tr key={c.id} className={tableRowClass}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[var(--sv-text)]">{c.fullName}</p>
                      {c.address ? (
                        <p className="text-xs text-[var(--sv-text-subtle)] truncate max-w-xs">
                          {c.address}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums" dir="ltr">
                      {c.phone}
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--sv-text-secondary)]">
                      {c.city}
                      {c.district ? ` · ${c.district}` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold tabular-nums">
                      {c.shipmentCount}
                    </td>
                    {canWriteCustomers ? (
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <IconButton
                            icon="edit"
                            label={t(locale, 'edit')}
                            onClick={() => openEditCustomer(c)}
                          />
                          <IconButton
                            icon="archive"
                            tone="danger"
                            label={t(locale, 'archive')}
                            disabled={busy}
                            onClick={() => void handleArchiveCustomer(c.id)}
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

      <Modal
        open={merchantModalOpen}
        title={
          editingMerchant
            ? locale === 'ar'
              ? 'تعديل التاجر'
              : 'Edit Merchant'
            : locale === 'ar'
              ? 'إضافة تاجر جديد'
              : 'Add Merchant'
        }
        onClose={() => setMerchantModalOpen(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleSaveMerchant} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!editingMerchant ? (
              <FormField label={locale === 'ar' ? 'رمز التاجر' : 'Merchant Code'}>
                <input
                  required
                  dir="ltr"
                  className={`${inputClass} uppercase font-mono`}
                  value={mCode}
                  onChange={(e) => setMCode(e.target.value)}
                  placeholder="MRC-01"
                />
              </FormField>
            ) : null}
            <FormField label={locale === 'ar' ? 'اسم التاجر / المتجر' : 'Merchant Name'}>
              <input
                required
                className={inputClass}
                value={mName}
                onChange={(e) => setMName(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'مسؤول التواصل' : 'Contact Name'}>
              <input
                className={inputClass}
                value={mContact}
                onChange={(e) => setMContact(e.target.value)}
              />
            </FormField>
            <FormField label={t(locale, 'phoneLabel')}>
              <input
                required
                dir="ltr"
                className={inputClass}
                value={mPhone}
                onChange={(e) => setMPhone(e.target.value)}
              />
            </FormField>
            <FormField label={t(locale, 'emailLabel')}>
              <input
                type="email"
                dir="ltr"
                className={inputClass}
                value={mEmail}
                onChange={(e) => setMEmail(e.target.value)}
              />
            </FormField>
            <FormField label={t(locale, 'cityLabel')}>
              <input
                required
                className={inputClass}
                value={mCity}
                onChange={(e) => setMCity(e.target.value)}
              />
            </FormField>
            <FormField label={t(locale, 'branchLabel')}>
              <select
                className={inputClass}
                value={mBranchId}
                onChange={(e) => setMBranchId(e.target.value)}
              >
                <option value="">{t(locale, 'allBranches')}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nameAr}
                  </option>
                ))}
              </select>
            </FormField>
            {editingMerchant ? (
              <FormField label={t(locale, 'status')}>
                <select
                  className={inputClass}
                  value={mStatus}
                  onChange={(e) => setMStatus(e.target.value as 'active' | 'inactive')}
                >
                  <option value="active">{t(locale, 'status_active')}</option>
                  <option value="inactive">{t(locale, 'status_inactive')}</option>
                </select>
              </FormField>
            ) : null}
          </div>
          <FormField label={t(locale, 'addressLabel')}>
            <input
              className={inputClass}
              value={mAddress}
              onChange={(e) => setMAddress(e.target.value)}
            />
          </FormField>
          <FormField label={t(locale, 'notesLabel')}>
            <textarea
              rows={2}
              className={textareaClass}
              value={mNotes}
              onChange={(e) => setMNotes(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className={secondaryBtnClass}
              onClick={() => setMerchantModalOpen(false)}
            >
              {t(locale, 'cancel')}
            </button>
            <button type="submit" disabled={busy} className={primaryBtnClass}>
              {busy ? t(locale, 'saving') : t(locale, 'save')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={customerModalOpen}
        title={
          editingCustomer
            ? locale === 'ar'
              ? 'تعديل بيانات العميل'
              : 'Edit Customer'
            : locale === 'ar'
              ? 'إضافة عميل جديد'
              : 'Add Customer'
        }
        onClose={() => setCustomerModalOpen(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleSaveCustomer} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label={t(locale, 'fullNameLabel')}>
              <input
                required
                className={inputClass}
                value={cName}
                onChange={(e) => setCName(e.target.value)}
              />
            </FormField>
            <FormField label={t(locale, 'phoneLabel')}>
              <input
                required
                dir="ltr"
                className={inputClass}
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
              />
            </FormField>
            <FormField label={t(locale, 'emailLabel')}>
              <input
                type="email"
                dir="ltr"
                className={inputClass}
                value={cEmail}
                onChange={(e) => setCEmail(e.target.value)}
              />
            </FormField>
            <FormField label={t(locale, 'cityLabel')}>
              <input
                required
                className={inputClass}
                value={cCity}
                onChange={(e) => setCCity(e.target.value)}
              />
            </FormField>
            <FormField label={locale === 'ar' ? 'الحي' : 'District'}>
              <input
                className={inputClass}
                value={cDistrict}
                onChange={(e) => setCDistrict(e.target.value)}
              />
            </FormField>
          </div>
          <FormField label={t(locale, 'addressLabel')}>
            <input
              className={inputClass}
              value={cAddress}
              onChange={(e) => setCAddress(e.target.value)}
            />
          </FormField>
          <FormField label={t(locale, 'notesLabel')}>
            <textarea
              rows={2}
              className={textareaClass}
              value={cNotes}
              onChange={(e) => setCNotes(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className={secondaryBtnClass}
              onClick={() => setCustomerModalOpen(false)}
            >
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
