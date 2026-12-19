import { useState, type FormEvent } from 'react';
import {
  COMPLAINT_TRANSITIONS,
  RETURN_TRANSITIONS,
  formatMinorUnits,
  type ComplaintCategory,
  type ComplaintDTO,
  type ComplaintPriority,
  type ComplaintStatus,
  type Locale,
  type ReturnStatus,
  type ShipmentDTO,
  type ShipmentReturnDTO,
} from '../../shared/types.ts';
import { apiRequest, ApiError } from '../api.ts';
import { statusLabel, t } from '../i18n.ts';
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

export function ReturnsComplaintsView({
  locale,
  shipments,
  returnsList,
  complaints,
  canWriteReturns,
  canWriteComplaints,
  onReload,
  onNotify,
  onError,
}: {
  locale: Locale;
  shipments: ShipmentDTO[];
  returnsList: ShipmentReturnDTO[];
  complaints: ComplaintDTO[];
  canWriteReturns: boolean;
  canWriteComplaints: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'returns' | 'complaints'>('returns');
  const [busy, setBusy] = useState(false);

  // Create return modal
  const [retOpen, setRetOpen] = useState(false);
  const [retShipmentId, setRetShipmentId] = useState('');
  const [retReason, setRetReason] = useState('');
  const [retNotes, setRetNotes] = useState('');

  // Update return modal
  const [retTarget, setRetTarget] = useState<ShipmentReturnDTO | null>(null);
  const [retNextStatus, setRetNextStatus] = useState<ReturnStatus>('approved');
  const [retUpdateNotes, setRetUpdateNotes] = useState('');

  // Create complaint modal
  const [cmpOpen, setCmpOpen] = useState(false);
  const [cmpShipmentId, setCmpShipmentId] = useState('');
  const [cmpCategory, setCmpCategory] = useState<ComplaintCategory>('delay');
  const [cmpPriority, setCmpPriority] = useState<ComplaintPriority>('normal');
  const [cmpSubject, setCmpSubject] = useState('');
  const [cmpDesc, setCmpDesc] = useState('');

  // Update complaint modal
  const [cmpTarget, setCmpTarget] = useState<ComplaintDTO | null>(null);
  const [cmpNextStatus, setCmpNextStatus] = useState<ComplaintStatus>('investigating');
  const [cmpResNotes, setCmpResNotes] = useState('');

  const handleCreateReturn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/tenant/returns', {
        method: 'POST',
        body: {
          shipmentId: retShipmentId,
          reason: retReason,
          notes: retNotes || undefined,
        },
      });
      setRetOpen(false);
      await onReload();
      onNotify(locale === 'ar' ? 'تم تسجيل طلب الإرجاع.' : 'Return request created.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateReturn = async (e: FormEvent) => {
    e.preventDefault();
    if (!retTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/api/tenant/returns/${retTarget.id}`, {
        method: 'PATCH',
        body: { status: retNextStatus, notes: retUpdateNotes || undefined },
      });
      setRetTarget(null);
      await onReload();
      onNotify(locale === 'ar' ? 'تم تحديث حالة الإرجاع.' : 'Return status updated.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateComplaint = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/tenant/complaints', {
        method: 'POST',
        body: {
          shipmentId: cmpShipmentId || null,
          category: cmpCategory,
          priority: cmpPriority,
          subject: cmpSubject,
          description: cmpDesc,
        },
      });
      setCmpOpen(false);
      await onReload();
      onNotify(locale === 'ar' ? 'تم فتح تذكرة الشكوى بنجاح.' : 'Complaint ticket created.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateComplaint = async (e: FormEvent) => {
    e.preventDefault();
    if (!cmpTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/api/tenant/complaints/${cmpTarget.id}`, {
        method: 'PATCH',
        body: { status: cmpNextStatus, resolutionNotes: cmpResNotes || null },
      });
      setCmpTarget(null);
      await onReload();
      onNotify(locale === 'ar' ? 'تم تحديث حالة الشكوى.' : 'Complaint updated.');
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
            onClick={() => setTab('returns')}
            className={`px-3.5 min-h-[40px] sm:min-h-0 sm:h-8 text-xs font-medium rounded-xl sm:rounded-md cursor-pointer whitespace-nowrap transition-all active:scale-[0.98] ${
              tab === 'returns'
                ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-contrast)]'
                : 'text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)]'
            }`}
          >
            {locale === 'ar'
              ? `المرتجعات (${returnsList.length})`
              : `Returns (${returnsList.length})`}
          </button>
          <button
            type="button"
            onClick={() => setTab('complaints')}
            className={`px-3.5 min-h-[40px] sm:min-h-0 sm:h-8 text-xs font-medium rounded-xl sm:rounded-md cursor-pointer whitespace-nowrap transition-all active:scale-[0.98] ${
              tab === 'complaints'
                ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-contrast)]'
                : 'text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-subtle)]'
            }`}
          >
            {locale === 'ar'
              ? `الشكاوى (${complaints.length})`
              : `Complaints (${complaints.length})`}
          </button>
        </div>

        {tab === 'returns' && canWriteReturns && shipments.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setRetShipmentId(shipments[0]?.id ?? '');
              setRetReason('');
              setRetNotes('');
              setRetOpen(true);
            }}
            className={`${primaryBtnClass} w-full sm:w-auto`}
          >
            <AppIcon name="add" variant="table" />
            <span>{locale === 'ar' ? 'طلب إرجاع' : 'New Return'}</span>
          </button>
        ) : null}

        {tab === 'complaints' && canWriteComplaints ? (
          <button
            type="button"
            onClick={() => {
              setCmpShipmentId('');
              setCmpCategory('delay');
              setCmpPriority('normal');
              setCmpSubject('');
              setCmpDesc('');
              setCmpOpen(true);
            }}
            className={`${primaryBtnClass} w-full sm:w-auto`}
          >
            <AppIcon name="add" variant="table" />
            <span>{locale === 'ar' ? 'فتح شكوى' : 'New Complaint'}</span>
          </button>
        ) : null}
      </div>

      {tab === 'returns' ? (
        returnsList.length === 0 ? (
          <EmptyState
            icon="returns"
            title={locale === 'ar' ? 'لا توجد مرتجعات مسجلة' : 'No return requests yet'}
            description={
              locale === 'ar'
                ? 'عند إتمام الإرجاع تتحول حالة الشحنة تلقائيًا إلى مرتجعة.'
                : 'Completing a return automatically marks the shipment as returned.'
            }
          />
        ) : (
          <>
            <div className="md:hidden space-y-3">
              {returnsList.map((r) => {
                const nextOpts = RETURN_TRANSITIONS[r.status] ?? [];
                return (
                  <article
                    key={r.id}
                    className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl p-4 space-y-2.5 shadow-[var(--sv-shadow-xs)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold truncate" dir="ltr">
                          {r.trackingNumber}
                        </p>
                        <p className="text-xs text-[var(--sv-text-secondary)] mt-0.5">{r.reason}</p>
                      </div>
                      <StatusText status={r.status} locale={locale} />
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-[var(--sv-border-subtle)] text-xs">
                      <span className="text-[var(--sv-text-subtle)] tabular-nums">
                        {formatDateTime(r.requestedAt, locale)}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatMinorUnits(r.returnFeeCents, r.currencyCode, locale)}
                      </span>
                    </div>
                    {canWriteReturns && nextOpts.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRetTarget(r);
                          setRetNextStatus(nextOpts[0]);
                          setRetUpdateNotes(r.notes ?? '');
                        }}
                        className={`${secondaryBtnClass} w-full`}
                      >
                        {locale === 'ar' ? 'تحديث الحالة' : 'Advance Status'}
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
            <div className={`hidden md:block ${tableCardClass}`}>
              <table className="w-full text-sm text-start">
                <thead className={tableHeadClass}>
                  <tr>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'رقم التتبع' : 'Tracking'}
                    </th>
                    <th className="px-4 py-3 text-start">{locale === 'ar' ? 'السبب' : 'Reason'}</th>
                    <th className="px-4 py-3 text-start">
                      {locale === 'ar' ? 'رسوم الإرجاع' : 'Return Fee'}
                    </th>
                    <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                    <th className="px-4 py-3 text-start">{t(locale, 'timestampLabel')}</th>
                    {canWriteReturns ? (
                      <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {returnsList.map((r) => {
                    const nextOpts = RETURN_TRANSITIONS[r.status] ?? [];
                    return (
                      <tr key={r.id} className={tableRowClass}>
                        <td className="px-4 py-3 font-mono text-xs" dir="ltr">
                          {r.trackingNumber}
                        </td>
                        <td className="px-4 py-3 text-xs">{r.reason}</td>
                        <td className="px-4 py-3 text-xs tabular-nums">
                          {formatMinorUnits(r.returnFeeCents, r.currencyCode, locale)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText status={r.status} locale={locale} />
                        </td>
                        <td className="px-4 py-3 text-xs text-[var(--sv-text-subtle)] tabular-nums">
                          {formatDateTime(r.requestedAt, locale)}
                        </td>
                        {canWriteReturns ? (
                          <td className="px-4 py-3 text-end">
                            {nextOpts.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setRetTarget(r);
                                  setRetNextStatus(nextOpts[0]);
                                  setRetUpdateNotes(r.notes ?? '');
                                }}
                                className={`${secondaryBtnClass} !h-8 !px-3 text-xs`}
                              >
                                {locale === 'ar' ? 'تحديث' : 'Advance'}
                              </button>
                            ) : null}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )
      ) : complaints.length === 0 ? (
        <EmptyState
          icon="complaints"
          title={locale === 'ar' ? 'لا توجد شكاوى مسجلة' : 'No complaints found'}
          description={
            locale === 'ar'
              ? 'إدارة شكاوى ما بعد التسليم مع أولويات وتتبع الحل.'
              : 'Track post-delivery complaints with priority levels and resolution notes.'
          }
        />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {complaints.map((c) => {
              const nextOpts = COMPLAINT_TRANSITIONS[c.status] ?? [];
              return (
                <article
                  key={c.id}
                  className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-2xl p-4 space-y-2.5 shadow-[var(--sv-shadow-xs)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold truncate" dir="ltr">
                        {c.ticketCode}
                      </p>
                      <p className="text-sm font-semibold text-[var(--sv-text)] mt-0.5">
                        {c.subject}
                      </p>
                    </div>
                    <StatusText status={c.status} locale={locale} />
                  </div>
                  <p className="text-xs text-[var(--sv-text-secondary)] line-clamp-2">
                    {c.description}
                  </p>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--sv-border-subtle)] text-xs text-[var(--sv-text-subtle)]">
                    <span>{c.category}</span>
                    <span className="uppercase font-medium">{c.priority}</span>
                  </div>
                  {canWriteComplaints && nextOpts.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCmpTarget(c);
                        setCmpNextStatus(nextOpts[0]);
                        setCmpResNotes(c.resolutionNotes ?? '');
                      }}
                      className={`${secondaryBtnClass} w-full`}
                    >
                      {locale === 'ar' ? 'متابعة الشكوى' : 'Update Complaint'}
                    </button>
                  ) : null}
                </article>
              );
            })}
          </div>
          <div className={`hidden md:block ${tableCardClass}`}>
            <table className="w-full text-sm text-start">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="px-4 py-3 text-start">{locale === 'ar' ? 'التذكرة' : 'Ticket'}</th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'الموضوع' : 'Subject'}
                  </th>
                  <th className="px-4 py-3 text-start">{locale === 'ar' ? 'الفئة' : 'Category'}</th>
                  <th className="px-4 py-3 text-start">
                    {locale === 'ar' ? 'الأولوية' : 'Priority'}
                  </th>
                  <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                  {canWriteComplaints ? (
                    <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {complaints.map((c) => {
                  const nextOpts = COMPLAINT_TRANSITIONS[c.status] ?? [];
                  return (
                    <tr key={c.id} className={tableRowClass}>
                      <td className="px-4 py-3 font-mono text-xs" dir="ltr">
                        {c.ticketCode}
                        {c.trackingNumber ? (
                          <p className="text-[10px] text-[var(--sv-text-subtle)]">
                            {c.trackingNumber}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs font-medium text-[var(--sv-text)]">{c.subject}</p>
                        <p className="text-[11px] text-[var(--sv-text-subtle)] truncate max-w-xs">
                          {c.description}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs">{c.category}</td>
                      <td className="px-4 py-3 text-xs uppercase font-medium">{c.priority}</td>
                      <td className="px-4 py-3">
                        <StatusText status={c.status} locale={locale} />
                      </td>
                      {canWriteComplaints ? (
                        <td className="px-4 py-3 text-end">
                          {nextOpts.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setCmpTarget(c);
                                setCmpNextStatus(nextOpts[0]);
                                setCmpResNotes(c.resolutionNotes ?? '');
                              }}
                              className={`${secondaryBtnClass} !h-8 !px-3 text-xs`}
                            >
                              {locale === 'ar' ? 'متابعة' : 'Update'}
                            </button>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Create Return Modal */}
      <Modal
        open={retOpen}
        title={locale === 'ar' ? 'تسجيل طلب إرجاع' : 'Create Return Request'}
        onClose={() => setRetOpen(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleCreateReturn} className="space-y-4">
          <FormField label={locale === 'ar' ? 'الشحنة' : 'Shipment'}>
            <select
              required
              className={inputClass}
              value={retShipmentId}
              onChange={(e) => setRetShipmentId(e.target.value)}
            >
              {shipments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.trackingNumber} — {s.recipientName}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={locale === 'ar' ? 'سبب الإرجاع' : 'Reason'}>
            <input
              required
              className={inputClass}
              value={retReason}
              onChange={(e) => setRetReason(e.target.value)}
            />
          </FormField>
          <FormField label={t(locale, 'notesLabel')}>
            <textarea
              rows={2}
              className={textareaClass}
              value={retNotes}
              onChange={(e) => setRetNotes(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={secondaryBtnClass} onClick={() => setRetOpen(false)}>
              {t(locale, 'cancel')}
            </button>
            <button type="submit" disabled={busy || !retShipmentId} className={primaryBtnClass}>
              {busy ? t(locale, 'saving') : t(locale, 'create')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Update Return Modal */}
      <Modal
        open={Boolean(retTarget)}
        title={locale === 'ar' ? 'تحديث حالة الإرجاع' : 'Update Return Status'}
        onClose={() => setRetTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        {retTarget ? (
          <form onSubmit={handleUpdateReturn} className="space-y-4">
            <FormField label={locale === 'ar' ? 'الحالة التالية' : 'Next Status'}>
              <select
                className={inputClass}
                value={retNextStatus}
                onChange={(e) => setRetNextStatus(e.target.value as ReturnStatus)}
              >
                {(RETURN_TRANSITIONS[retTarget.status] ?? []).map((st) => (
                  <option key={st} value={st}>
                    {statusLabel(locale, st)}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t(locale, 'notesLabel')}>
              <textarea
                rows={2}
                className={textareaClass}
                value={retUpdateNotes}
                onChange={(e) => setRetUpdateNotes(e.target.value)}
              />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className={secondaryBtnClass}
                onClick={() => setRetTarget(null)}
              >
                {t(locale, 'cancel')}
              </button>
              <button type="submit" disabled={busy} className={primaryBtnClass}>
                {busy ? t(locale, 'saving') : t(locale, 'save')}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Create Complaint Modal */}
      <Modal
        open={cmpOpen}
        title={locale === 'ar' ? 'فتح تذكرة شكوى' : 'Open Complaint Ticket'}
        onClose={() => setCmpOpen(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleCreateComplaint} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label={locale === 'ar' ? 'الشحنة (اختياري)' : 'Shipment (optional)'}>
              <select
                className={inputClass}
                value={cmpShipmentId}
                onChange={(e) => setCmpShipmentId(e.target.value)}
              >
                <option value="">—</option>
                {shipments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.trackingNumber}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={locale === 'ar' ? 'الفئة' : 'Category'}>
              <select
                className={inputClass}
                value={cmpCategory}
                onChange={(e) => setCmpCategory(e.target.value as ComplaintCategory)}
              >
                <option value="delay">delay</option>
                <option value="damage">damage</option>
                <option value="missing_item">missing_item</option>
                <option value="wrong_amount">wrong_amount</option>
                <option value="courier_behavior">courier_behavior</option>
                <option value="other">other</option>
              </select>
            </FormField>
            <FormField label={locale === 'ar' ? 'الأولوية' : 'Priority'}>
              <select
                className={inputClass}
                value={cmpPriority}
                onChange={(e) => setCmpPriority(e.target.value as ComplaintPriority)}
              >
                <option value="low">low</option>
                <option value="normal">normal</option>
                <option value="high">high</option>
                <option value="urgent">urgent</option>
              </select>
            </FormField>
          </div>
          <FormField label={locale === 'ar' ? 'عنوان الشكوى' : 'Subject'}>
            <input
              required
              className={inputClass}
              value={cmpSubject}
              onChange={(e) => setCmpSubject(e.target.value)}
            />
          </FormField>
          <FormField label={locale === 'ar' ? 'التفاصيل' : 'Description'}>
            <textarea
              required
              rows={3}
              className={textareaClass}
              value={cmpDesc}
              onChange={(e) => setCmpDesc(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={secondaryBtnClass} onClick={() => setCmpOpen(false)}>
              {t(locale, 'cancel')}
            </button>
            <button type="submit" disabled={busy} className={primaryBtnClass}>
              {busy ? t(locale, 'saving') : t(locale, 'create')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Update Complaint Modal */}
      <Modal
        open={Boolean(cmpTarget)}
        title={locale === 'ar' ? 'متابعة الشكوى' : 'Update Complaint'}
        onClose={() => setCmpTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        {cmpTarget ? (
          <form onSubmit={handleUpdateComplaint} className="space-y-4">
            <FormField label={t(locale, 'status')}>
              <select
                className={inputClass}
                value={cmpNextStatus}
                onChange={(e) => setCmpNextStatus(e.target.value as ComplaintStatus)}
              >
                {(COMPLAINT_TRANSITIONS[cmpTarget.status] ?? []).map((st) => (
                  <option key={st} value={st}>
                    {statusLabel(locale, st)}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={locale === 'ar' ? 'ملاحظات الحل' : 'Resolution Notes'}>
              <textarea
                rows={3}
                className={textareaClass}
                value={cmpResNotes}
                onChange={(e) => setCmpResNotes(e.target.value)}
              />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className={secondaryBtnClass}
                onClick={() => setCmpTarget(null)}
              >
                {t(locale, 'cancel')}
              </button>
              <button type="submit" disabled={busy} className={primaryBtnClass}>
                {busy ? t(locale, 'saving') : t(locale, 'save')}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
