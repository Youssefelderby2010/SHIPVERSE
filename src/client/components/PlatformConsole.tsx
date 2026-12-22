import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  SUPPORTED_REGIONS,
  getRegionByCountry,
  type AuditLogDTO,
  type BillingCycle,
  type Locale,
  type PlatformOverview,
  type RegistrationRequestDTO,
  type SessionUserInfo,
  type SubscriptionPlan,
  type SubscriptionStatus,
  type TenantSubscriptionDTO,
  type TenantSummaryDTO,
} from '../../shared/types.ts';
import { apiRequest, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import { AppShell, type NavGroup } from './AppShell.tsx';
import { ActivityFeed, DistributionChart } from './DataCharts.tsx';
import { PasswordChangeModal } from './PasswordChangeModal.tsx';
import {
  AlertBanner,
  dangerBtnClass,
  DataToolbar,
  EmptyState,
  filterSelectClass,
  formatDateTime,
  FormField,
  IconButton,
  inputClass,
  KpiCard,
  Modal,
  primaryBtnClass,
  secondaryBtnClass,
  SectionCard,
  StatusText,
  tableBodyClass,
  tableCardClass,
  tableHeadClass,
  tableRowClass,
  TableSkeleton,
  textareaClass,
} from './UiPrimitives.tsx';

export function PlatformConsole({
  locale,
  onToggleLocale,
  user,
  onSignOut,
}: {
  locale: Locale;
  onToggleLocale: () => void;
  user: SessionUserInfo;
  onSignOut: () => void;
}) {
  const [activeNav, setActiveNav] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [tenants, setTenants] = useState<TenantSummaryDTO[]>([]);
  const [requests, setRequests] = useState<RegistrationRequestDTO[]>([]);
  const [subscriptions, setSubscriptions] = useState<TenantSubscriptionDTO[]>([]);
  const [logs, setLogs] = useState<AuditLogDTO[]>([]);

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newCo, setNewCo] = useState({
    nameAr: '',
    nameEn: '',
    slug: '',
    email: '',
    phone: '',
    countryCode: 'EG',
    currencyCode: 'EGP',
    timezone: 'Africa/Cairo',
    hqCity: '',
    adminName: '',
    adminEmail: '',
    adminPassword: '',
    planCode: 'starter' as SubscriptionPlan,
    billingCycle: 'monthly' as BillingCycle,
    maxBranches: 5,
    maxUsers: 20,
    maxCouriers: 50,
  });

  const [reviewTarget, setReviewTarget] = useState<RegistrationRequestDTO | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'approve' | 'reject'>('approve');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewPlan, setReviewPlan] = useState<SubscriptionPlan>('starter');
  const [reviewCycle, setReviewCycle] = useState<BillingCycle>('monthly');
  const [reviewLimits, setReviewLimits] = useState({ branches: 5, users: 20, couriers: 50 });

  const [subTarget, setSubTarget] = useState<TenantSubscriptionDTO | null>(null);
  const [subDraft, setSubDraft] = useState({
    planCode: 'starter' as SubscriptionPlan,
    status: 'active' as SubscriptionStatus,
    billingCycle: 'monthly' as BillingCycle,
    maxBranches: 5,
    maxUsers: 20,
    maxCouriers: 50,
    endsAt: '',
    notes: '',
  });

  const [suspendTarget, setSuspendTarget] = useState<TenantSummaryDTO | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  const canWriteTenants = user.permissions.includes('platform.tenants.write');
  const canReview = user.permissions.includes('platform.requests.review');
  const canWriteSubs = user.permissions.includes('platform.subscriptions.write');

  const navGroups: NavGroup[] = [
    {
      id: 'command',
      label: t(locale, 'navGroupOverview'),
      items: [{ id: 'overview', label: t(locale, 'navOverview'), icon: 'dashboard' }],
    },
    {
      id: 'directory',
      label: t(locale, 'navGroupDirectory'),
      items: [
        { id: 'companies', label: t(locale, 'navCompanies'), icon: 'companies' },
        {
          id: 'requests',
          label: t(locale, 'navRequests'),
          icon: 'requests',
          badgeCount: overview?.pendingRequests ?? 0,
        },
        { id: 'subscriptions', label: t(locale, 'navSubscriptions'), icon: 'subscriptions' },
      ],
    },
    {
      id: 'governance',
      label: t(locale, 'navGroupGovernance'),
      items: [{ id: 'audit', label: t(locale, 'navAudit'), icon: 'audit' }],
    },
  ];

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, ten, req, sub, aud] = await Promise.all([
        apiRequest<PlatformOverview>('/api/platform/overview'),
        apiRequest<{ tenants: TenantSummaryDTO[] }>('/api/platform/tenants'),
        apiRequest<{ requests: RegistrationRequestDTO[] }>('/api/platform/requests'),
        apiRequest<{ subscriptions: TenantSubscriptionDTO[] }>('/api/platform/subscriptions'),
        apiRequest<{ logs: AuditLogDTO[] }>('/api/platform/audit-logs'),
      ]);
      setOverview(ov);
      setTenants(ten.tenants);
      setRequests(req.requests);
      setSubscriptions(sub.subscriptions);
      setLogs(aud.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function resetFilters() {
    setSearchQuery('');
    setStatusFilter('all');
    setPlanFilter('all');
  }

  function handleSelectNav(next: string) {
    setActiveNav(next);
    setNotice(null);
    resetFilters();
  }

  // Real filtered datasets
  const q = searchQuery.trim().toLowerCase();

  const filteredTenants = useMemo(
    () =>
      tenants.filter((item) => {
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (planFilter !== 'all' && item.subscription?.planCode !== planFilter) return false;
        if (!q) return true;
        return (
          item.nameAr.toLowerCase().includes(q) ||
          (item.nameEn ?? '').toLowerCase().includes(q) ||
          item.slug.toLowerCase().includes(q) ||
          item.email.toLowerCase().includes(q)
        );
      }),
    [tenants, statusFilter, planFilter, q],
  );

  const filteredRequests = useMemo(
    () =>
      requests.filter((item) => {
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (!q) return true;
        return (
          item.companyNameAr.toLowerCase().includes(q) ||
          item.slug.toLowerCase().includes(q) ||
          item.adminName.toLowerCase().includes(q) ||
          item.adminEmail.toLowerCase().includes(q) ||
          item.city.toLowerCase().includes(q)
        );
      }),
    [requests, statusFilter, q],
  );

  const filteredSubscriptions = useMemo(
    () =>
      subscriptions.filter((item) => {
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (planFilter !== 'all' && item.planCode !== planFilter) return false;
        if (!q) return true;
        return (
          (item.tenantNameAr ?? '').toLowerCase().includes(q) ||
          (item.tenantSlug ?? '').toLowerCase().includes(q) ||
          item.planCode.toLowerCase().includes(q)
        );
      }),
    [subscriptions, statusFilter, planFilter, q],
  );

  const filteredLogs = useMemo(
    () =>
      logs.filter((item) => {
        if (statusFilter !== 'all' && item.outcome !== statusFilter) return false;
        if (!q) return true;
        return (
          item.action.toLowerCase().includes(q) ||
          (item.actorEmail ?? '').toLowerCase().includes(q) ||
          (item.tenantNameAr ?? '').toLowerCase().includes(q) ||
          item.resourceType.toLowerCase().includes(q)
        );
      }),
    [logs, statusFilter, q],
  );

  // Real-data-only chart segments
  const statusSegments = useMemo(
    () => [
      {
        key: 'active',
        label: t(locale, 'status_active'),
        count: tenants.filter((x) => x.status === 'active').length,
        color: 'var(--sv-accent)',
      },
      {
        key: 'suspended',
        label: t(locale, 'status_suspended'),
        count: tenants.filter((x) => x.status === 'suspended').length,
        color: 'var(--sv-danger)',
      },
      {
        key: 'archived',
        label: t(locale, 'status_archived'),
        count: tenants.filter((x) => x.status === 'archived').length,
        color: 'var(--sv-text-subtle)',
      },
    ],
    [tenants, locale],
  );

  const planSegments = useMemo(
    () => [
      {
        key: 'starter',
        label: 'Starter',
        count: subscriptions.filter((s) => s.planCode === 'starter').length,
        color: 'var(--sv-accent)',
      },
      {
        key: 'growth',
        label: 'Growth',
        count: subscriptions.filter((s) => s.planCode === 'growth').length,
        color: 'var(--sv-blue)',
      },
      {
        key: 'enterprise',
        label: 'Enterprise',
        count: subscriptions.filter((s) => s.planCode === 'enterprise').length,
        color: 'var(--sv-text-secondary)',
      },
      {
        key: 'custom',
        label: 'Custom',
        count: subscriptions.filter((s) => s.planCode === 'custom').length,
        color: 'var(--sv-warning)',
      },
    ],
    [subscriptions],
  );

  const auditOutcomeSegments = useMemo(
    () => [
      {
        key: 'success',
        label: t(locale, 'outcome_success'),
        count: logs.filter((l) => l.outcome === 'success').length,
        color: 'var(--sv-accent)',
      },
      {
        key: 'denied',
        label: t(locale, 'outcome_denied'),
        count: logs.filter((l) => l.outcome === 'denied').length,
        color: 'var(--sv-warning)',
      },
      {
        key: 'failure',
        label: t(locale, 'outcome_failure'),
        count: logs.filter((l) => l.outcome === 'failure').length,
        color: 'var(--sv-danger)',
      },
    ],
    [logs, locale],
  );

  async function handleCreateCompany(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/platform/tenants', { method: 'POST', body: newCo });
      setCreateOpen(false);
      setNewCo({
        ...newCo,
        nameAr: '',
        nameEn: '',
        slug: '',
        email: '',
        phone: '',
        hqCity: '',
        adminName: '',
        adminEmail: '',
        adminPassword: '',
      });
      setNotice(t(locale, 'companyCreated'));
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleTenantStatus(
    tenant: TenantSummaryDTO,
    nextStatus: 'active' | 'suspended',
  ) {
    setError(null);
    try {
      await apiRequest(`/api/platform/tenants/${tenant.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setSuspendTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    }
  }

  async function handleReviewSubmit(e: FormEvent) {
    e.preventDefault();
    if (!reviewTarget) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/platform/requests/${reviewTarget.id}/review`, {
        method: 'POST',
        body: {
          decision: reviewDecision,
          rejectionReason: reviewDecision === 'reject' ? reviewReason : undefined,
          planCode: reviewPlan,
          billingCycle: reviewCycle,
          maxBranches: reviewLimits.branches,
          maxUsers: reviewLimits.users,
          maxCouriers: reviewLimits.couriers,
        },
      });
      setReviewTarget(null);
      setReviewReason('');
      setNotice(t(locale, 'requestReviewed'));
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    }
  }

  async function handleUpdateSub(e: FormEvent) {
    e.preventDefault();
    if (!subTarget) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/platform/subscriptions/${subTarget.tenantId}`, {
        method: 'PATCH',
        body: {
          planCode: subDraft.planCode,
          status: subDraft.status,
          billingCycle: subDraft.billingCycle,
          maxBranches: subDraft.maxBranches,
          maxUsers: subDraft.maxUsers,
          maxCouriers: subDraft.maxCouriers,
          endsAt: subDraft.endsAt ? new Date(subDraft.endsAt).toISOString() : null,
          notes: subDraft.notes || null,
        },
      });
      setSubTarget(null);
      setNotice(t(locale, 'subscriptionSaved'));
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    }
  }

  const hasFilters = q.length > 0 || statusFilter !== 'all' || planFilter !== 'all';

  return (
    <AppShell
      locale={locale}
      onToggleLocale={onToggleLocale}
      user={user}
      workspaceLabel={t(locale, 'platformWorkspace')}
      navGroups={navGroups}
      activeNav={activeNav}
      onSelectNav={handleSelectNav}
      onSignOut={onSignOut}
      headerActions={
        <button
          type="button"
          onClick={() => setPasswordModalOpen(true)}
          title={t(locale, 'changePassword')}
          aria-label={t(locale, 'changePassword')}
          className="inline-flex items-center justify-center gap-1.5 w-10 h-10 md:w-auto sm:h-9 px-0 md:px-2.5 text-xs font-medium text-[var(--sv-text-secondary)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl sm:rounded-lg hover:bg-[var(--sv-surface-subtle)] hover:border-[var(--sv-border-strong)] transition-all active:scale-95 whitespace-nowrap shrink-0 cursor-pointer shadow-[var(--sv-shadow-xs)]"
        >
          <AppIcon name="lock" variant="header" />
          <span className="hidden md:inline">{t(locale, 'changePassword')}</span>
        </button>
      }
    >
      <div className="space-y-6">
        {/* Welcome / Page header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sv-text)]">
              {activeNav === 'overview'
                ? `${t(locale, 'welcomeGreeting')} ${user.fullName}`
                : activeNav === 'companies'
                  ? t(locale, 'navCompanies')
                  : activeNav === 'requests'
                    ? t(locale, 'navRequests')
                    : activeNav === 'subscriptions'
                      ? t(locale, 'navSubscriptions')
                      : t(locale, 'navAudit')}
            </h1>
            <p className="text-sm text-[var(--sv-text-subtle)]">
              {activeNav === 'overview'
                ? t(locale, 'platformWelcomeDesc')
                : t(locale, 'realDataNotice')}
            </p>
          </div>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:shrink-0">
            <button
              type="button"
              onClick={() => void loadData()}
              className={`${secondaryBtnClass} flex-1 sm:flex-none`}
            >
              <AppIcon name="refresh" variant="action" />
              <span>{t(locale, 'refresh')}</span>
            </button>
            {canWriteTenants && (activeNav === 'overview' || activeNav === 'companies') ? (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className={`${primaryBtnClass} flex-1 sm:flex-none`}
              >
                <AppIcon name="add" variant="action" />
                <span>{t(locale, 'createCompany')}</span>
              </button>
            ) : null}
          </div>
        </div>

        {error ? (
          <AlertBanner
            tone="error"
            message={error}
            onDismiss={() => setError(null)}
            dismissLabel={t(locale, 'dismiss')}
          />
        ) : null}
        {notice ? (
          <AlertBanner
            tone="success"
            message={notice}
            onDismiss={() => setNotice(null)}
            dismissLabel={t(locale, 'dismiss')}
          />
        ) : null}

        {loading ? (
          <TableSkeleton rows={5} cols={4} />
        ) : activeNav === 'overview' ? (
          <div className="space-y-6">
            {/* Primary KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <KpiCard
                label={t(locale, 'totalCompanies')}
                value={overview?.totalTenants ?? 0}
                icon="companies"
              />
              <KpiCard
                label={t(locale, 'activeCompanies')}
                value={overview?.activeTenants ?? 0}
                icon="success"
              />
              <KpiCard
                label={t(locale, 'pendingRequests')}
                value={overview?.pendingRequests ?? 0}
                icon="requests"
              />
              <KpiCard
                label={t(locale, 'suspendedCompanies')}
                value={overview?.suspendedTenants ?? 0}
                icon="suspend"
              />
            </div>

            {/* Secondary Fleet / Governance KPI Row */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <KpiCard
                label={t(locale, 'totalBranches')}
                value={overview?.totalBranches ?? 0}
                icon="branches"
              />
              <KpiCard
                label={t(locale, 'totalUsers')}
                value={overview?.totalUsers ?? 0}
                icon="users"
              />
              <KpiCard
                label={t(locale, 'totalCouriers')}
                value={overview?.totalCouriers ?? 0}
                icon="couriers"
              />
              <KpiCard
                label={t(locale, 'totalShipments')}
                value={overview?.totalShipments ?? 0}
                icon="shipments"
              />
              <div className="col-span-2 lg:col-span-1">
                <KpiCard
                  label={t(locale, 'auditRecords')}
                  value={overview?.recentAuditCount ?? 0}
                  icon="audit"
                />
              </div>
            </div>

            {/* Analytics Row (Real Data Only) */}
            <div className="grid lg:grid-cols-3 gap-4">
              <SectionCard title={t(locale, 'companyStatusDistribution')}>
                <DistributionChart
                  segments={statusSegments}
                  emptyText={t(locale, 'noAnalyticsData')}
                />
              </SectionCard>
              <SectionCard title={t(locale, 'subscriptionBreakdown')}>
                <DistributionChart
                  segments={planSegments}
                  emptyText={t(locale, 'noAnalyticsData')}
                />
              </SectionCard>
              <SectionCard title={t(locale, 'auditOutcomeBreakdown')}>
                <DistributionChart
                  segments={auditOutcomeSegments}
                  emptyText={t(locale, 'noActivityYet')}
                />
              </SectionCard>
            </div>

            {/* Recent Activity */}
            <SectionCard
              title={t(locale, 'recentActivity')}
              action={
                <button
                  type="button"
                  onClick={() => handleSelectNav('audit')}
                  className="text-xs font-medium text-[var(--sv-accent-text)] hover:underline cursor-pointer"
                >
                  {t(locale, 'viewAll')}
                </button>
              }
            >
              <ActivityFeed logs={logs} locale={locale} showTenant />
            </SectionCard>
          </div>
        ) : activeNav === 'companies' ? (
          tenants.length === 0 ? (
            <EmptyState
              icon="companies"
              title={t(locale, 'noData')}
              description={t(locale, 'emptyCompaniesDesc')}
              action={
                canWriteTenants ? (
                  <button
                    type="button"
                    onClick={() => setCreateOpen(true)}
                    className={primaryBtnClass}
                  >
                    <AppIcon name="add" variant="action" />
                    <span>{t(locale, 'createCompany')}</span>
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-4">
              <DataToolbar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder={t(locale, 'searchCompanies')}
                count={filteredTenants.length}
                countLabel={t(locale, 'recordsLabel')}
                hasActiveFilters={hasFilters}
                onClearFilters={resetFilters}
                clearLabel={t(locale, 'clearFilters')}
                filters={
                  <>
                    <select
                      className={filterSelectClass}
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      aria-label={t(locale, 'status')}
                    >
                      <option value="all">{t(locale, 'allStatuses')}</option>
                      <option value="active">{t(locale, 'status_active')}</option>
                      <option value="suspended">{t(locale, 'status_suspended')}</option>
                      <option value="archived">{t(locale, 'status_archived')}</option>
                    </select>
                    <select
                      className={filterSelectClass}
                      value={planFilter}
                      onChange={(e) => setPlanFilter(e.target.value)}
                      aria-label={t(locale, 'planLabel')}
                    >
                      <option value="all">{t(locale, 'allPlans')}</option>
                      <option value="starter">Starter</option>
                      <option value="growth">Growth</option>
                      <option value="enterprise">Enterprise</option>
                      <option value="custom">Custom</option>
                    </select>
                  </>
                }
              />

              {filteredTenants.length === 0 ? (
                <EmptyState
                  icon="search"
                  title={t(locale, 'noMatchingResults')}
                  description={t(locale, 'tryAdjustingFilters')}
                />
              ) : (
                <>
                  <div className="md:hidden space-y-3">
                    {filteredTenants.map((tenant) => (
                      <div
                        key={tenant.id}
                        className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[var(--sv-text)] truncate">
                              {locale === 'ar' ? tenant.nameAr : tenant.nameEn || tenant.nameAr}
                            </div>
                            <div className="text-xs text-[var(--sv-text-subtle)] font-mono mt-0.5 truncate">
                              {tenant.slug}
                            </div>
                            <div className="text-xs text-[var(--sv-text-subtle)] font-mono truncate">
                              {tenant.email}
                            </div>
                          </div>
                          <div className="shrink-0">
                            <StatusText status={tenant.status} locale={locale} />
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-[var(--sv-border-subtle)] text-center">
                          <div className="rounded-xl bg-[var(--sv-surface-subtle)] py-2 px-1">
                            <div className="text-[11px] text-[var(--sv-text-subtle)]">
                              {t(locale, 'navBranches')}
                            </div>
                            <div className="text-sm font-semibold tabular-nums text-[var(--sv-text)]">
                              {tenant.branchCount}
                            </div>
                          </div>
                          <div className="rounded-xl bg-[var(--sv-surface-subtle)] py-2 px-1">
                            <div className="text-[11px] text-[var(--sv-text-subtle)]">
                              {t(locale, 'navUsers')}
                            </div>
                            <div className="text-sm font-semibold tabular-nums text-[var(--sv-text)]">
                              {tenant.userCount}
                            </div>
                          </div>
                          <div className="rounded-xl bg-[var(--sv-surface-subtle)] py-2 px-1">
                            <div className="text-[11px] text-[var(--sv-text-subtle)]">
                              {t(locale, 'navCouriers')}
                            </div>
                            <div className="text-sm font-semibold tabular-nums text-[var(--sv-text)]">
                              {tenant.courierCount}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-xs font-medium text-[var(--sv-text-muted)]">
                            {t(locale, 'planLabel')}: {tenant.subscription?.planCode ?? '—'}
                          </span>
                          {canWriteTenants ? (
                            tenant.status === 'active' ? (
                              <button
                                type="button"
                                onClick={() => setSuspendTarget(tenant)}
                                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-medium text-[var(--sv-danger-text)] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-soft-border)] rounded-xl active:scale-[0.98] transition-all cursor-pointer"
                              >
                                <AppIcon name="suspend" variant="inline" />
                                <span>{t(locale, 'suspendCompany')}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleToggleTenantStatus(tenant, 'active')}
                                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-medium text-[var(--sv-accent-text)] bg-[var(--sv-nav-active-bg)] border border-[var(--sv-nav-active-border)] rounded-xl active:scale-[0.98] transition-all cursor-pointer"
                              >
                                <AppIcon name="activate" variant="inline" />
                                <span>{t(locale, 'activateCompany')}</span>
                              </button>
                            )
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className={`hidden md:block ${tableCardClass}`}>
                    <table className="w-full text-sm text-start">
                      <thead className={tableHeadClass}>
                        <tr>
                          <th className="px-4 py-3 text-start">{t(locale, 'companyLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'navBranches')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'navUsers')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'navCouriers')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'planLabel')}</th>
                          <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                        </tr>
                      </thead>
                      <tbody className={tableBodyClass}>
                        {filteredTenants.map((tenant) => (
                          <tr key={tenant.id} className={tableRowClass}>
                            <td className="px-4 py-3.5">
                              <div className="font-medium text-[var(--sv-text)]">
                                {locale === 'ar' ? tenant.nameAr : tenant.nameEn || tenant.nameAr}
                              </div>
                              <div className="text-xs text-[var(--sv-text-subtle)] font-mono mt-0.5">
                                {tenant.slug} · {tenant.email}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <StatusText status={tenant.status} locale={locale} />
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-[var(--sv-text-secondary)]">
                              {tenant.branchCount}
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-[var(--sv-text-secondary)]">
                              {tenant.userCount}
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-[var(--sv-text-secondary)]">
                              {tenant.courierCount}
                            </td>
                            <td className="px-4 py-3.5 text-xs font-medium text-[var(--sv-text-muted)]">
                              {tenant.subscription?.planCode ?? '—'}
                            </td>
                            <td className="px-4 py-3.5 text-end">
                              <div className="inline-flex items-center gap-1">
                                {canWriteTenants ? (
                                  tenant.status === 'active' ? (
                                    <IconButton
                                      icon="suspend"
                                      label={t(locale, 'suspendCompany')}
                                      tone="danger"
                                      onClick={() => setSuspendTarget(tenant)}
                                    />
                                  ) : (
                                    <IconButton
                                      icon="activate"
                                      label={t(locale, 'activateCompany')}
                                      tone="accent"
                                      onClick={() =>
                                        void handleToggleTenantStatus(tenant, 'active')
                                      }
                                    />
                                  )
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )
        ) : activeNav === 'requests' ? (
          requests.length === 0 ? (
            <EmptyState
              icon="requests"
              title={t(locale, 'noData')}
              description={t(locale, 'emptyRequestsDesc')}
            />
          ) : (
            <div className="space-y-4">
              <DataToolbar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder={t(locale, 'searchRequests')}
                count={filteredRequests.length}
                countLabel={t(locale, 'recordsLabel')}
                hasActiveFilters={hasFilters}
                onClearFilters={resetFilters}
                clearLabel={t(locale, 'clearFilters')}
                filters={
                  <select
                    className={filterSelectClass}
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    aria-label={t(locale, 'status')}
                  >
                    <option value="all">{t(locale, 'allStatuses')}</option>
                    <option value="pending_review">{t(locale, 'status_pending_review')}</option>
                    <option value="approved">{t(locale, 'status_approved')}</option>
                    <option value="rejected">{t(locale, 'status_rejected')}</option>
                  </select>
                }
              />

              {filteredRequests.length === 0 ? (
                <EmptyState
                  icon="search"
                  title={t(locale, 'noMatchingResults')}
                  description={t(locale, 'tryAdjustingFilters')}
                />
              ) : (
                <>
                  <div className="md:hidden space-y-3">
                    {filteredRequests.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[var(--sv-text)] truncate">
                              {req.companyNameAr}
                            </div>
                            <div className="text-xs text-[var(--sv-text-subtle)] font-mono mt-0.5 truncate">
                              {req.slug}
                            </div>
                          </div>
                          <div className="shrink-0">
                            <StatusText status={req.status} locale={locale} />
                          </div>
                        </div>

                        <div className="space-y-1 pt-2.5 border-t border-[var(--sv-border-subtle)] text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[var(--sv-text-subtle)]">
                              {t(locale, 'adminNameLabel')}
                            </span>
                            <span className="font-medium text-[var(--sv-text)] truncate">
                              {req.adminName}
                            </span>
                          </div>
                          <div className="text-[var(--sv-text-subtle)] font-mono truncate">
                            {req.adminEmail}
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[var(--sv-text-secondary)]">
                              {req.city} · {req.countryCode}
                            </span>
                            <span className="text-[var(--sv-text-subtle)] tabular-nums">
                              {formatDateTime(req.createdAt, locale)}
                            </span>
                          </div>
                        </div>

                        {canReview && req.status === 'pending_review' ? (
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget(req);
                                setReviewDecision('approve');
                              }}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 text-xs font-medium text-[var(--sv-accent-text)] bg-[var(--sv-nav-active-bg)] border border-[var(--sv-nav-active-border)] rounded-xl active:scale-[0.98] transition-all cursor-pointer"
                            >
                              <AppIcon name="approve" variant="inline" />
                              <span>{t(locale, 'approve')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget(req);
                                setReviewDecision('reject');
                              }}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 text-xs font-medium text-[var(--sv-danger-text)] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-soft-border)] rounded-xl active:scale-[0.98] transition-all cursor-pointer"
                            >
                              <AppIcon name="reject" variant="inline" />
                              <span>{t(locale, 'reject')}</span>
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <div className={`hidden md:block ${tableCardClass}`}>
                    <table className="w-full text-sm text-start">
                      <thead className={tableHeadClass}>
                        <tr>
                          <th className="px-4 py-3 text-start">{t(locale, 'companyLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'adminNameLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'cityLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'timestampLabel')}</th>
                          <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                        </tr>
                      </thead>
                      <tbody className={tableBodyClass}>
                        {filteredRequests.map((req) => (
                          <tr key={req.id} className={tableRowClass}>
                            <td className="px-4 py-3.5">
                              <div className="font-medium text-[var(--sv-text)]">
                                {req.companyNameAr}
                              </div>
                              <div className="text-xs text-[var(--sv-text-subtle)] font-mono mt-0.5">
                                {req.slug}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="text-[var(--sv-text)]">{req.adminName}</div>
                              <div className="text-xs text-[var(--sv-text-subtle)] font-mono mt-0.5">
                                {req.adminEmail}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-[var(--sv-text-secondary)]">
                              {req.city} · {req.countryCode}
                            </td>
                            <td className="px-4 py-3.5">
                              <StatusText status={req.status} locale={locale} />
                            </td>
                            <td className="px-4 py-3.5 text-xs text-[var(--sv-text-subtle)] tabular-nums whitespace-nowrap">
                              {formatDateTime(req.createdAt, locale)}
                            </td>
                            <td className="px-4 py-3.5 text-end">
                              {canReview && req.status === 'pending_review' ? (
                                <div className="inline-flex items-center gap-1">
                                  <IconButton
                                    icon="approve"
                                    label={t(locale, 'approve')}
                                    tone="accent"
                                    onClick={() => {
                                      setReviewTarget(req);
                                      setReviewDecision('approve');
                                    }}
                                  />
                                  <IconButton
                                    icon="reject"
                                    label={t(locale, 'reject')}
                                    tone="danger"
                                    onClick={() => {
                                      setReviewTarget(req);
                                      setReviewDecision('reject');
                                    }}
                                  />
                                </div>
                              ) : (
                                <span className="text-xs text-[var(--sv-text-subtle)]">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )
        ) : activeNav === 'subscriptions' ? (
          subscriptions.length === 0 ? (
            <EmptyState
              icon="subscriptions"
              title={t(locale, 'noData')}
              description={t(locale, 'emptyCompaniesDesc')}
            />
          ) : (
            <div className="space-y-4">
              <DataToolbar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder={t(locale, 'searchSubscriptions')}
                count={filteredSubscriptions.length}
                countLabel={t(locale, 'recordsLabel')}
                hasActiveFilters={hasFilters}
                onClearFilters={resetFilters}
                clearLabel={t(locale, 'clearFilters')}
                filters={
                  <>
                    <select
                      className={filterSelectClass}
                      value={planFilter}
                      onChange={(e) => setPlanFilter(e.target.value)}
                      aria-label={t(locale, 'planLabel')}
                    >
                      <option value="all">{t(locale, 'allPlans')}</option>
                      <option value="starter">Starter</option>
                      <option value="growth">Growth</option>
                      <option value="enterprise">Enterprise</option>
                      <option value="custom">Custom</option>
                    </select>
                    <select
                      className={filterSelectClass}
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      aria-label={t(locale, 'status')}
                    >
                      <option value="all">{t(locale, 'allStatuses')}</option>
                      <option value="trial">{t(locale, 'status_trial')}</option>
                      <option value="active">{t(locale, 'status_active')}</option>
                      <option value="past_due">{t(locale, 'status_past_due')}</option>
                      <option value="suspended">{t(locale, 'status_suspended')}</option>
                      <option value="cancelled">{t(locale, 'status_cancelled')}</option>
                    </select>
                  </>
                }
              />

              {filteredSubscriptions.length === 0 ? (
                <EmptyState
                  icon="search"
                  title={t(locale, 'noMatchingResults')}
                  description={t(locale, 'tryAdjustingFilters')}
                />
              ) : (
                <>
                  <div className="md:hidden space-y-3">
                    {filteredSubscriptions.map((sub) => (
                      <div
                        key={sub.id}
                        className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[var(--sv-text)] truncate">
                              {sub.tenantNameAr}
                            </div>
                            <div className="text-xs text-[var(--sv-text-subtle)] font-mono mt-0.5 truncate">
                              {sub.tenantSlug}
                            </div>
                          </div>
                          <div className="shrink-0 text-end">
                            <StatusText status={sub.status} locale={locale} />
                            {sub.isExpired ? (
                              <div className="text-[11px] font-medium text-[var(--sv-danger-text)] mt-0.5">
                                {t(locale, 'subscriptionExpired')}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-xs text-[var(--sv-text-secondary)]">
                          <span className="font-medium">
                            {sub.planCode} · {sub.billingCycle}
                          </span>
                          {sub.endsAt && !sub.isExpired ? (
                            <span className="text-[var(--sv-text-subtle)] tabular-nums">
                              {formatDateTime(sub.endsAt, locale)}
                            </span>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-[var(--sv-border-subtle)] text-center">
                          <div className="rounded-xl bg-[var(--sv-surface-subtle)] py-2 px-1">
                            <div className="text-[11px] text-[var(--sv-text-subtle)]">
                              {t(locale, 'navBranches')}
                            </div>
                            <div className="text-sm font-semibold tabular-nums text-[var(--sv-text)]">
                              {sub.maxBranches}
                            </div>
                          </div>
                          <div className="rounded-xl bg-[var(--sv-surface-subtle)] py-2 px-1">
                            <div className="text-[11px] text-[var(--sv-text-subtle)]">
                              {t(locale, 'navUsers')}
                            </div>
                            <div className="text-sm font-semibold tabular-nums text-[var(--sv-text)]">
                              {sub.maxUsers}
                            </div>
                          </div>
                          <div className="rounded-xl bg-[var(--sv-surface-subtle)] py-2 px-1">
                            <div className="text-[11px] text-[var(--sv-text-subtle)]">
                              {t(locale, 'navCouriers')}
                            </div>
                            <div className="text-sm font-semibold tabular-nums text-[var(--sv-text)]">
                              {sub.maxCouriers}
                            </div>
                          </div>
                        </div>

                        {canWriteSubs ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSubTarget(sub);
                              setSubDraft({
                                planCode: sub.planCode,
                                status: sub.status,
                                billingCycle: sub.billingCycle,
                                maxBranches: sub.maxBranches,
                                maxUsers: sub.maxUsers,
                                maxCouriers: sub.maxCouriers,
                                endsAt: sub.endsAt ? sub.endsAt.slice(0, 10) : '',
                                notes: sub.notes ?? '',
                              });
                            }}
                            className={`${secondaryBtnClass} w-full`}
                          >
                            <AppIcon name="edit" variant="action" />
                            <span>{t(locale, 'editSubscription')}</span>
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <div className={`hidden md:block ${tableCardClass}`}>
                    <table className="w-full text-sm text-start">
                      <thead className={tableHeadClass}>
                        <tr>
                          <th className="px-4 py-3 text-start">{t(locale, 'companyLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'planLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'maxBranchesLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'maxUsersLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'maxCouriersLabel')}</th>
                          <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                        </tr>
                      </thead>
                      <tbody className={tableBodyClass}>
                        {filteredSubscriptions.map((sub) => (
                          <tr key={sub.id} className={tableRowClass}>
                            <td className="px-4 py-3.5">
                              <div className="font-medium text-[var(--sv-text)]">
                                {sub.tenantNameAr}
                              </div>
                              <div className="text-xs text-[var(--sv-text-subtle)] font-mono mt-0.5">
                                {sub.tenantSlug}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-[var(--sv-text-secondary)]">
                              {sub.planCode} · {sub.billingCycle}
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex flex-col gap-0.5">
                                <StatusText status={sub.status} locale={locale} />
                                {sub.isExpired ? (
                                  <span className="text-[11px] font-medium text-[var(--sv-danger-text)]">
                                    {t(locale, 'subscriptionExpired')}
                                  </span>
                                ) : sub.endsAt ? (
                                  <span className="text-[11px] text-[var(--sv-text-subtle)] tabular-nums">
                                    {formatDateTime(sub.endsAt, locale)}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-[var(--sv-text-secondary)]">
                              {sub.maxBranches}
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-[var(--sv-text-secondary)]">
                              {sub.maxUsers}
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-[var(--sv-text-secondary)]">
                              {sub.maxCouriers}
                            </td>
                            <td className="px-4 py-3.5 text-end">
                              {canWriteSubs ? (
                                <IconButton
                                  icon="edit"
                                  label={t(locale, 'editSubscription')}
                                  tone="accent"
                                  onClick={() => {
                                    setSubTarget(sub);
                                    setSubDraft({
                                      planCode: sub.planCode,
                                      status: sub.status,
                                      billingCycle: sub.billingCycle,
                                      maxBranches: sub.maxBranches,
                                      maxUsers: sub.maxUsers,
                                      maxCouriers: sub.maxCouriers,
                                      endsAt: sub.endsAt ? sub.endsAt.slice(0, 10) : '',
                                      notes: sub.notes ?? '',
                                    });
                                  }}
                                />
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )
        ) : logs.length === 0 ? (
          <EmptyState
            icon="audit"
            title={t(locale, 'noData')}
            description={t(locale, 'emptyAuditDesc')}
          />
        ) : (
          <div className="space-y-4">
            <DataToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t(locale, 'searchAudit')}
              count={filteredLogs.length}
              countLabel={t(locale, 'recordsLabel')}
              hasActiveFilters={hasFilters}
              onClearFilters={resetFilters}
              clearLabel={t(locale, 'clearFilters')}
              filters={
                <select
                  className={filterSelectClass}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label={t(locale, 'outcomeLabel')}
                >
                  <option value="all">{t(locale, 'allOutcomes')}</option>
                  <option value="success">{t(locale, 'outcome_success')}</option>
                  <option value="denied">{t(locale, 'outcome_denied')}</option>
                  <option value="failure">{t(locale, 'outcome_failure')}</option>
                </select>
              }
            />

            {filteredLogs.length === 0 ? (
              <EmptyState
                icon="search"
                title={t(locale, 'noMatchingResults')}
                description={t(locale, 'tryAdjustingFilters')}
              />
            ) : (
              <>
                <div className="md:hidden space-y-2.5">
                  {filteredLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-3.5 space-y-2 shadow-[var(--sv-shadow-xs)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-mono font-semibold text-[var(--sv-text)] break-all">
                          {log.action}
                        </div>
                        <div className="shrink-0">
                          <StatusText status={log.outcome} locale={locale} />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[var(--sv-text-subtle)]">
                        <span className="font-mono truncate max-w-full">
                          {log.actorEmail ?? log.actorType}
                        </span>
                        <span className="tabular-nums whitespace-nowrap">
                          {formatDateTime(log.createdAt, locale)}
                        </span>
                      </div>
                      {log.tenantNameAr ? (
                        <div className="text-xs text-[var(--sv-text-muted)] pt-1.5 border-t border-[var(--sv-border-subtle)]">
                          {log.tenantNameAr}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>

                <div className={`hidden md:block ${tableCardClass}`}>
                  <table className="w-full text-sm text-start">
                    <thead className={tableHeadClass}>
                      <tr>
                        <th className="px-4 py-3 text-start">{t(locale, 'timestampLabel')}</th>
                        <th className="px-4 py-3 text-start">{t(locale, 'actorLabel')}</th>
                        <th className="px-4 py-3 text-start">{t(locale, 'actionLabel')}</th>
                        <th className="px-4 py-3 text-start">{t(locale, 'companyLabel')}</th>
                        <th className="px-4 py-3 text-start">{t(locale, 'outcomeLabel')}</th>
                      </tr>
                    </thead>
                    <tbody className={tableBodyClass}>
                      {filteredLogs.map((log) => (
                        <tr key={log.id} className={tableRowClass}>
                          <td className="px-4 py-3.5 text-xs text-[var(--sv-text-subtle)] tabular-nums whitespace-nowrap">
                            {formatDateTime(log.createdAt, locale)}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[var(--sv-text-secondary)] font-mono">
                            {log.actorEmail ?? log.actorType}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-mono text-[var(--sv-text)]">
                            {log.action}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[var(--sv-text-muted)]">
                            {log.tenantNameAr ?? '—'}
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusText status={log.outcome} locale={locale} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Create company modal */}
      <Modal
        open={createOpen}
        title={t(locale, 'createCompany')}
        onClose={() => setCreateOpen(false)}
        closeLabel={t(locale, 'close')}
        wide
      >
        <form onSubmit={handleCreateCompany} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <FormField label={t(locale, 'companyNameArLabel')}>
              <input
                className={inputClass}
                required
                value={newCo.nameAr}
                onChange={(e) => setNewCo({ ...newCo, nameAr: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'companyNameEnLabel')}>
              <input
                className={inputClass}
                dir="ltr"
                value={newCo.nameEn}
                onChange={(e) => setNewCo({ ...newCo, nameEn: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'slugLabel')} hint={t(locale, 'slugHint')}>
              <input
                className={`${inputClass} font-mono`}
                required
                dir="ltr"
                value={newCo.slug}
                onChange={(e) => setNewCo({ ...newCo, slug: e.target.value.toLowerCase() })}
              />
            </FormField>
            <FormField label={t(locale, 'companyEmailLabel')}>
              <input
                type="email"
                className={inputClass}
                required
                dir="ltr"
                value={newCo.email}
                onChange={(e) => setNewCo({ ...newCo, email: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'phoneLabel')}>
              <input
                className={`${inputClass} font-mono`}
                required
                dir="ltr"
                placeholder={
                  (getRegionByCountry(newCo.countryCode) ?? SUPPORTED_REGIONS[0]).phonePlaceholder
                }
                value={newCo.phone}
                onChange={(e) => setNewCo({ ...newCo, phone: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'hqCityLabel')}>
              <input
                className={inputClass}
                required
                placeholder={
                  locale === 'ar'
                    ? (getRegionByCountry(newCo.countryCode) ?? SUPPORTED_REGIONS[0]).defaultCityAr
                    : (getRegionByCountry(newCo.countryCode) ?? SUPPORTED_REGIONS[0]).defaultCityEn
                }
                value={newCo.hqCity}
                onChange={(e) => setNewCo({ ...newCo, hqCity: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'countryLabel')}>
              <select
                className={inputClass}
                value={newCo.countryCode}
                onChange={(e) => {
                  const nextCode = e.target.value;
                  const preset = getRegionByCountry(nextCode);
                  setNewCo({
                    ...newCo,
                    countryCode: nextCode,
                    currencyCode: preset?.currencyCode ?? newCo.currencyCode,
                    timezone: preset?.timezone ?? newCo.timezone,
                  });
                }}
              >
                <optgroup label={t(locale, 'regionEgypt')}>
                  {SUPPORTED_REGIONS.filter((r) => r.regionGroup === 'egypt').map((r) => (
                    <option key={r.countryCode} value={r.countryCode}>
                      {locale === 'ar' ? r.nameAr : r.nameEn} ({r.countryCode})
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t(locale, 'regionGulf')}>
                  {SUPPORTED_REGIONS.filter((r) => r.regionGroup === 'gulf').map((r) => (
                    <option key={r.countryCode} value={r.countryCode}>
                      {locale === 'ar' ? r.nameAr : r.nameEn} ({r.countryCode})
                    </option>
                  ))}
                </optgroup>
              </select>
            </FormField>
            <FormField label={t(locale, 'currencyLabel')}>
              <select
                className={inputClass}
                value={newCo.currencyCode}
                onChange={(e) => setNewCo({ ...newCo, currencyCode: e.target.value })}
              >
                <optgroup label={t(locale, 'regionEgypt')}>
                  {SUPPORTED_REGIONS.filter((r) => r.regionGroup === 'egypt').map((r) => (
                    <option key={r.currencyCode} value={r.currencyCode}>
                      {locale === 'ar' ? r.nameAr : r.nameEn} — {r.currencyCode}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t(locale, 'regionGulf')}>
                  {SUPPORTED_REGIONS.filter((r) => r.regionGroup === 'gulf').map((r) => (
                    <option key={r.currencyCode} value={r.currencyCode}>
                      {locale === 'ar' ? r.nameAr : r.nameEn} — {r.currencyCode}
                    </option>
                  ))}
                </optgroup>
              </select>
            </FormField>
            <FormField label={t(locale, 'timezoneLabel')}>
              <select
                className={`${inputClass} font-mono`}
                value={newCo.timezone}
                onChange={(e) => setNewCo({ ...newCo, timezone: e.target.value })}
              >
                {SUPPORTED_REGIONS.map((r) => (
                  <option key={r.timezone} value={r.timezone}>
                    {r.timezone} ({locale === 'ar' ? r.nameAr : r.nameEn})
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="pt-4 border-t border-[var(--sv-border-subtle)] grid sm:grid-cols-2 gap-4">
            <FormField label={t(locale, 'adminNameLabel')}>
              <input
                className={inputClass}
                required
                value={newCo.adminName}
                onChange={(e) => setNewCo({ ...newCo, adminName: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'adminEmailLabel')}>
              <input
                type="email"
                className={inputClass}
                required
                dir="ltr"
                value={newCo.adminEmail}
                onChange={(e) => setNewCo({ ...newCo, adminEmail: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'adminPasswordLabel')} hint={t(locale, 'passwordHint')}>
              <input
                type="password"
                className={inputClass}
                required
                minLength={10}
                dir="ltr"
                value={newCo.adminPassword}
                onChange={(e) => setNewCo({ ...newCo, adminPassword: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'planLabel')}>
              <select
                className={inputClass}
                value={newCo.planCode}
                onChange={(e) =>
                  setNewCo({ ...newCo, planCode: e.target.value as SubscriptionPlan })
                }
              >
                <option value="starter">Starter</option>
                <option value="growth">Growth</option>
                <option value="enterprise">Enterprise</option>
                <option value="custom">Custom</option>
              </select>
            </FormField>
            <FormField label={t(locale, 'maxBranchesLabel')}>
              <input
                type="number"
                min={1}
                className={`${inputClass} tabular-nums`}
                value={newCo.maxBranches}
                onChange={(e) => setNewCo({ ...newCo, maxBranches: Number(e.target.value) })}
              />
            </FormField>
            <FormField label={t(locale, 'maxUsersLabel')}>
              <input
                type="number"
                min={1}
                className={`${inputClass} tabular-nums`}
                value={newCo.maxUsers}
                onChange={(e) => setNewCo({ ...newCo, maxUsers: Number(e.target.value) })}
              />
            </FormField>
            <FormField label={t(locale, 'maxCouriersLabel')}>
              <input
                type="number"
                min={0}
                className={`${inputClass} tabular-nums`}
                value={newCo.maxCouriers}
                onChange={(e) => setNewCo({ ...newCo, maxCouriers: Number(e.target.value) })}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-4 border-t border-[var(--sv-border-subtle)]">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className={secondaryBtnClass}
            >
              {t(locale, 'cancel')}
            </button>
            <button type="submit" disabled={creating} className={primaryBtnClass}>
              {creating ? t(locale, 'creating') : t(locale, 'create')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Review request modal */}
      <Modal
        open={reviewTarget !== null}
        title={reviewDecision === 'approve' ? t(locale, 'approveModalTitle') : t(locale, 'reject')}
        onClose={() => setReviewTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleReviewSubmit} className="space-y-4">
          <p className="text-sm font-medium text-[var(--sv-text)]">
            {reviewTarget?.companyNameAr}{' '}
            <span className="font-mono text-xs text-[var(--sv-text-subtle)]">
              ({reviewTarget?.slug})
            </span>
          </p>
          {reviewDecision === 'approve' ? (
            <>
              <p className="text-xs text-[var(--sv-text-subtle)]">
                {t(locale, 'approveModalDesc')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={t(locale, 'planLabel')}>
                  <select
                    className={inputClass}
                    value={reviewPlan}
                    onChange={(e) => setReviewPlan(e.target.value as SubscriptionPlan)}
                  >
                    <option value="starter">Starter</option>
                    <option value="growth">Growth</option>
                    <option value="enterprise">Enterprise</option>
                    <option value="custom">Custom</option>
                  </select>
                </FormField>
                <FormField label={t(locale, 'billingCycleLabel')}>
                  <select
                    className={inputClass}
                    value={reviewCycle}
                    onChange={(e) => setReviewCycle(e.target.value as BillingCycle)}
                  >
                    <option value="monthly">{t(locale, 'cycle_monthly')}</option>
                    <option value="annual">{t(locale, 'cycle_annual')}</option>
                  </select>
                </FormField>
                <FormField label={t(locale, 'maxBranchesLabel')}>
                  <input
                    type="number"
                    min={1}
                    className={`${inputClass} tabular-nums`}
                    value={reviewLimits.branches}
                    onChange={(e) =>
                      setReviewLimits({ ...reviewLimits, branches: Number(e.target.value) })
                    }
                  />
                </FormField>
                <FormField label={t(locale, 'maxUsersLabel')}>
                  <input
                    type="number"
                    min={1}
                    className={`${inputClass} tabular-nums`}
                    value={reviewLimits.users}
                    onChange={(e) =>
                      setReviewLimits({ ...reviewLimits, users: Number(e.target.value) })
                    }
                  />
                </FormField>
                <FormField label={t(locale, 'maxCouriersLabel')}>
                  <input
                    type="number"
                    min={0}
                    className={`${inputClass} tabular-nums`}
                    value={reviewLimits.couriers}
                    onChange={(e) =>
                      setReviewLimits({ ...reviewLimits, couriers: Number(e.target.value) })
                    }
                  />
                </FormField>
              </div>
            </>
          ) : (
            <FormField label={t(locale, 'rejectReasonLabel')}>
              <textarea
                className={textareaClass}
                rows={3}
                required
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
              />
            </FormField>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReviewTarget(null)}
              className={secondaryBtnClass}
            >
              {t(locale, 'cancel')}
            </button>
            <button
              type="submit"
              className={reviewDecision === 'approve' ? primaryBtnClass : dangerBtnClass}
            >
              {t(locale, 'confirm')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit subscription modal */}
      <Modal
        open={subTarget !== null}
        title={t(locale, 'editSubscription')}
        onClose={() => setSubTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleUpdateSub} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={t(locale, 'planLabel')}>
              <select
                className={inputClass}
                value={subDraft.planCode}
                onChange={(e) =>
                  setSubDraft({ ...subDraft, planCode: e.target.value as SubscriptionPlan })
                }
              >
                <option value="starter">Starter</option>
                <option value="growth">Growth</option>
                <option value="enterprise">Enterprise</option>
                <option value="custom">Custom</option>
              </select>
            </FormField>
            <FormField label={t(locale, 'status')}>
              <select
                className={inputClass}
                value={subDraft.status}
                onChange={(e) =>
                  setSubDraft({ ...subDraft, status: e.target.value as SubscriptionStatus })
                }
              >
                <option value="trial">{t(locale, 'status_trial')}</option>
                <option value="active">{t(locale, 'status_active')}</option>
                <option value="past_due">{t(locale, 'status_past_due')}</option>
                <option value="suspended">{t(locale, 'status_suspended')}</option>
                <option value="cancelled">{t(locale, 'status_cancelled')}</option>
              </select>
            </FormField>
            <FormField label={t(locale, 'maxBranchesLabel')}>
              <input
                type="number"
                min={1}
                className={`${inputClass} tabular-nums`}
                value={subDraft.maxBranches}
                onChange={(e) => setSubDraft({ ...subDraft, maxBranches: Number(e.target.value) })}
              />
            </FormField>
            <FormField label={t(locale, 'maxUsersLabel')}>
              <input
                type="number"
                min={1}
                className={`${inputClass} tabular-nums`}
                value={subDraft.maxUsers}
                onChange={(e) => setSubDraft({ ...subDraft, maxUsers: Number(e.target.value) })}
              />
            </FormField>
            <FormField label={t(locale, 'maxCouriersLabel')}>
              <input
                type="number"
                min={0}
                className={`${inputClass} tabular-nums`}
                value={subDraft.maxCouriers}
                onChange={(e) => setSubDraft({ ...subDraft, maxCouriers: Number(e.target.value) })}
              />
            </FormField>
            <FormField label={t(locale, 'endsAtLabel')}>
              <input
                type="date"
                className={`${inputClass} tabular-nums`}
                dir="ltr"
                value={subDraft.endsAt}
                onChange={(e) => setSubDraft({ ...subDraft, endsAt: e.target.value })}
              />
            </FormField>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              {
                label: locale === 'ar' ? '+30 يوم تجريبي' : '+30d Trial',
                days: 30,
                status: 'trial' as const,
              },
              {
                label: locale === 'ar' ? '+30 يوم نشط' : '+30d Active',
                days: 30,
                status: 'active' as const,
              },
              {
                label: locale === 'ar' ? '+سنة نشط' : '+1y Active',
                days: 365,
                status: 'active' as const,
              },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)] hover:border-[var(--sv-border-strong)] cursor-pointer"
                onClick={() => {
                  const target = new Date(Date.now() + preset.days * 86_400_000);
                  setSubDraft({
                    ...subDraft,
                    status: preset.status,
                    endsAt: target.toISOString().slice(0, 10),
                  });
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <FormField label={t(locale, 'notesLabel')}>
            <textarea
              className={textareaClass}
              rows={2}
              value={subDraft.notes}
              onChange={(e) => setSubDraft({ ...subDraft, notes: e.target.value })}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSubTarget(null)} className={secondaryBtnClass}>
              {t(locale, 'cancel')}
            </button>
            <button type="submit" className={primaryBtnClass}>
              {t(locale, 'save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Suspend company confirmation */}
      <Modal
        open={suspendTarget !== null}
        title={t(locale, 'confirmSuspendTitle')}
        onClose={() => setSuspendTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--sv-text-muted)]">{t(locale, 'confirmSuspendDesc')}</p>
          <p className="text-sm font-semibold text-[var(--sv-text)]">{suspendTarget?.nameAr}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSuspendTarget(null)}
              className={secondaryBtnClass}
            >
              {t(locale, 'cancel')}
            </button>
            <button
              type="button"
              onClick={() =>
                suspendTarget && void handleToggleTenantStatus(suspendTarget, 'suspended')
              }
              className={dangerBtnClass}
            >
              {t(locale, 'suspendCompany')}
            </button>
          </div>
        </div>
      </Modal>
      <PasswordChangeModal
        open={passwordModalOpen}
        locale={locale}
        onClose={() => setPasswordModalOpen(false)}
        onSuccess={() =>
          setNotice(
            locale === 'ar' ? 'تم تحديث كلمة المرور بنجاح.' : 'Password updated successfully.',
          )
        }
      />
    </AppShell>
  );
}
