import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  SUPPORTED_REGIONS,
  type AuditLogDTO,
  type BranchDTO,
  type CollectionDTO,
  type ComplaintDTO,
  type CourierBalanceDTO,
  type CourierDTO,
  type CourierSettlementDTO,
  type CustomerDTO,
  type Locale,
  type MerchantDTO,
  type NotificationDTO,
  type PricingRuleDTO,
  type ReportsSummaryDTO,
  type RoleDTO,
  type SessionUserInfo,
  type ShipmentDTO,
  type ShipmentReturnDTO,
  type TenantOverview,
  type TenantRoleCode,
  type TenantUserDTO,
  type VehicleType,
} from '../../shared/types.ts';
import { apiRequest, ApiError } from '../api.ts';
import { roleLabel, t } from '../i18n.ts';
import { AppIcon } from '../icons.tsx';
import { AppShell, type NavGroup, type NavItem } from './AppShell.tsx';
import { ActivityFeed, QuotaMeters } from './DataCharts.tsx';
import { FinanceView } from './FinanceView.tsx';
import { MerchantsCustomersView } from './MerchantsCustomersView.tsx';
import { NotificationsView } from './NotificationsView.tsx';
import { PasswordChangeModal } from './PasswordChangeModal.tsx';
import { PricingView } from './PricingView.tsx';
import { PWAInstallButton } from './PwaComponents.tsx';
import { ReportsView } from './ReportsView.tsx';
import { ReturnsComplaintsView } from './ReturnsComplaintsView.tsx';
import { ShipmentsView } from './ShipmentsView.tsx';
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
} from './UiPrimitives.tsx';

export function TenantConsole({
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

  const [overview, setOverview] = useState<TenantOverview | null>(null);
  const [branches, setBranches] = useState<BranchDTO[]>([]);
  const [users, setUsers] = useState<TenantUserDTO[]>([]);
  const [roles, setRoles] = useState<RoleDTO[]>([]);
  const [couriers, setCouriers] = useState<CourierDTO[]>([]);
  const [logs, setLogs] = useState<AuditLogDTO[]>([]);
  const [merchants, setMerchants] = useState<MerchantDTO[]>([]);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [pricingRules, setPricingRules] = useState<PricingRuleDTO[]>([]);
  const [shipments, setShipments] = useState<ShipmentDTO[]>([]);
  const [collections, setCollections] = useState<CollectionDTO[]>([]);
  const [balances, setBalances] = useState<CourierBalanceDTO[]>([]);
  const [settlements, setSettlements] = useState<CourierSettlementDTO[]>([]);
  const [returnsList, setReturnsList] = useState<ShipmentReturnDTO[]>([]);
  const [complaints, setComplaints] = useState<ComplaintDTO[]>([]);
  const [reportsSummary, setReportsSummary] = useState<ReportsSummaryDTO | null>(null);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Permissions from verified server session
  const canEditProfile = user.permissions.includes('tenant.profile.write');
  const canReadBranches = user.permissions.includes('branches.read');
  const canWriteBranches = user.permissions.includes('branches.write');
  const canReadUsers = user.permissions.includes('users.read');
  const canWriteUsers = user.permissions.includes('users.write');
  const canReadCouriers = user.permissions.includes('couriers.read');
  const canWriteCouriers = user.permissions.includes('couriers.write');
  const canReadAudit = user.permissions.includes('audit.read');
  const canReadMerchants = user.permissions.includes('merchants.read');
  const canWriteMerchants = user.permissions.includes('merchants.write');
  const canReadCustomers = user.permissions.includes('customers.read');
  const canWriteCustomers = user.permissions.includes('customers.write');
  const canReadPricing = user.permissions.includes('pricing.read');
  const canWritePricing = user.permissions.includes('pricing.write');
  const canReadShipments = user.permissions.includes('shipments.read');
  const canWriteShipments = user.permissions.includes('shipments.write');
  const canReadFinance = user.permissions.includes('finance.read');
  const canWriteFinance = user.permissions.includes('finance.write');
  const canReadReturns = user.permissions.includes('returns.read');
  const canWriteReturns = user.permissions.includes('returns.write');
  const canReadComplaints = user.permissions.includes('complaints.read');
  const canWriteComplaints = user.permissions.includes('complaints.write');
  const canReadReports = user.permissions.includes('reports.read');
  const canReadNotifications = user.permissions.includes('notifications.read');

  // Profile form
  const [profileDraft, setProfileDraft] = useState({
    nameAr: '',
    nameEn: '',
    phone: '',
    timezone: '',
    currencyCode: '',
  });

  // Create/Edit Branch modal
  const [branchModal, setBranchModal] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchDTO | null>(null);
  const [branchDraft, setBranchDraft] = useState({
    code: '',
    nameAr: '',
    nameEn: '',
    city: '',
    address: '',
    phone: '',
    status: 'active' as 'active' | 'inactive',
  });

  // Create/Edit User modal
  const [userModal, setUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<TenantUserDTO | null>(null);
  const [userDraft, setUserDraft] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    branchId: '',
    courierId: '',
    roleCode: 'operations_staff' as TenantRoleCode,
    status: 'active' as 'active' | 'suspended',
  });

  // Create/Edit Courier modal
  const [courierModal, setCourierModal] = useState(false);
  const [editingCourier, setEditingCourier] = useState<CourierDTO | null>(null);
  const [courierDraft, setCourierDraft] = useState({
    branchId: '',
    code: '',
    fullName: '',
    phone: '',
    nationalId: '',
    vehicleType: 'car' as VehicleType,
    vehiclePlate: '',
    status: 'active' as 'active' | 'inactive' | 'suspended',
  });

  // Archive confirm modal
  const [archiveTarget, setArchiveTarget] = useState<{
    kind: 'branch' | 'user' | 'courier';
    id: string;
    label: string;
  } | null>(null);

  const opsItems: NavItem[] = [
    ...(canReadShipments
      ? [{ id: 'shipments', label: t(locale, 'navShipments'), icon: 'shipments' as const }]
      : []),
    ...(canReadPricing
      ? [{ id: 'pricing', label: t(locale, 'navPricing'), icon: 'pricing' as const }]
      : []),
    ...(canReadFinance
      ? [{ id: 'finance', label: t(locale, 'navFinance'), icon: 'finance' as const }]
      : []),
    ...(canReadReturns || canReadComplaints
      ? [{ id: 'returns', label: t(locale, 'navReturns'), icon: 'returns' as const }]
      : []),
    ...(canReadReports
      ? [{ id: 'reports', label: t(locale, 'navReports'), icon: 'analytics' as const }]
      : []),
    ...(canReadNotifications
      ? [
          {
            id: 'notifications',
            label: t(locale, 'navNotifications'),
            icon: 'notifications' as const,
            badgeCount: unreadNotifications,
          },
        ]
      : []),
    ...(canReadCouriers
      ? [{ id: 'couriers', label: t(locale, 'navCouriers'), icon: 'couriers' as const }]
      : []),
  ];

  const navGroups: NavGroup[] = [
    {
      id: 'command',
      label: t(locale, 'navGroupOverview'),
      items: [{ id: 'overview', label: t(locale, 'navOverview'), icon: 'dashboard' }],
    },
    ...(opsItems.length > 0
      ? [
          {
            id: 'ops',
            label: t(locale, 'navGroupOperations'),
            items: opsItems,
          },
        ]
      : []),
    {
      id: 'org',
      label: t(locale, 'navGroupOrganization'),
      items: [
        { id: 'profile', label: t(locale, 'navProfile'), icon: 'profile' },
        ...(canReadBranches
          ? [{ id: 'branches', label: t(locale, 'navBranches'), icon: 'branches' as const }]
          : []),
        ...(canReadUsers
          ? [{ id: 'users', label: t(locale, 'navUsers'), icon: 'users' as const }]
          : []),
        ...(canReadMerchants || canReadCustomers
          ? [{ id: 'merchants', label: t(locale, 'navMerchants'), icon: 'merchants' as const }]
          : []),
      ],
    },
  ];
  if (canReadAudit) {
    navGroups.push({
      id: 'gov',
      label: t(locale, 'navGroupGovernance'),
      items: [{ id: 'audit', label: t(locale, 'navAudit'), icon: 'audit' }],
    });
  }

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ov = await apiRequest<TenantOverview>('/api/tenant/overview');
      setOverview(ov);
      setProfileDraft({
        nameAr: ov.tenant.nameAr,
        nameEn: ov.tenant.nameEn ?? '',
        phone: ov.tenant.phone,
        timezone: ov.tenant.timezone,
        currencyCode: ov.tenant.currencyCode,
      });

      const tasks: Promise<void>[] = [];
      if (canReadBranches) {
        tasks.push(
          apiRequest<{ branches: BranchDTO[] }>('/api/tenant/branches').then((r) => {
            setBranches(r.branches);
            if (r.branches.length > 0) {
              setCourierDraft((prev) =>
                prev.branchId ? prev : { ...prev, branchId: r.branches[0].id },
              );
            }
          }),
        );
      }
      if (canReadUsers) {
        tasks.push(
          apiRequest<{ users: TenantUserDTO[] }>('/api/tenant/users').then((r) =>
            setUsers(r.users),
          ),
        );
        tasks.push(
          apiRequest<{ roles: RoleDTO[] }>('/api/tenant/roles').then((r) => setRoles(r.roles)),
        );
      }
      if (canReadCouriers) {
        tasks.push(
          apiRequest<{ couriers: CourierDTO[] }>('/api/tenant/couriers').then((r) =>
            setCouriers(r.couriers),
          ),
        );
      }
      if (canReadAudit) {
        tasks.push(
          apiRequest<{ logs: AuditLogDTO[] }>('/api/tenant/audit-logs').then((r) =>
            setLogs(r.logs),
          ),
        );
      }
      if (canReadMerchants) {
        tasks.push(
          apiRequest<{ merchants: MerchantDTO[] }>('/api/tenant/merchants').then((r) =>
            setMerchants(r.merchants),
          ),
        );
      }
      if (canReadCustomers) {
        tasks.push(
          apiRequest<{ customers: CustomerDTO[] }>('/api/tenant/customers').then((r) =>
            setCustomers(r.customers),
          ),
        );
      }
      if (canReadPricing) {
        tasks.push(
          apiRequest<{ rules: PricingRuleDTO[] }>('/api/tenant/pricing-rules').then((r) =>
            setPricingRules(r.rules),
          ),
        );
      }
      if (canReadShipments) {
        tasks.push(
          apiRequest<{ shipments: ShipmentDTO[] }>('/api/tenant/shipments').then((r) =>
            setShipments(r.shipments),
          ),
        );
      }
      if (canReadFinance) {
        tasks.push(
          apiRequest<{ collections: CollectionDTO[] }>('/api/tenant/collections').then((r) =>
            setCollections(r.collections),
          ),
          apiRequest<{ balances: CourierBalanceDTO[] }>('/api/tenant/finance/balances').then((r) =>
            setBalances(r.balances),
          ),
          apiRequest<{ settlements: CourierSettlementDTO[] }>('/api/tenant/settlements').then((r) =>
            setSettlements(r.settlements),
          ),
        );
      }
      if (canReadReturns) {
        tasks.push(
          apiRequest<{ returns: ShipmentReturnDTO[] }>('/api/tenant/returns').then((r) =>
            setReturnsList(r.returns),
          ),
        );
      }
      if (canReadComplaints) {
        tasks.push(
          apiRequest<{ complaints: ComplaintDTO[] }>('/api/tenant/complaints').then((r) =>
            setComplaints(r.complaints),
          ),
        );
      }
      if (canReadReports) {
        tasks.push(
          apiRequest<{ summary: ReportsSummaryDTO }>('/api/tenant/reports/summary').then((r) =>
            setReportsSummary(r.summary),
          ),
        );
      }
      if (canReadNotifications) {
        tasks.push(
          apiRequest<{ notifications: NotificationDTO[]; unreadCount: number }>(
            '/api/tenant/notifications',
          ).then((r) => {
            setNotifications(r.notifications);
            setUnreadNotifications(r.unreadCount);
          }),
        );
      }
      await Promise.all(tasks);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [
    canReadAudit,
    canReadBranches,
    canReadComplaints,
    canReadCouriers,
    canReadCustomers,
    canReadFinance,
    canReadMerchants,
    canReadNotifications,
    canReadPricing,
    canReadReports,
    canReadReturns,
    canReadShipments,
    canReadUsers,
    locale,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function resetFilters() {
    setSearchQuery('');
    setStatusFilter('all');
  }

  function handleSelectNav(next: string) {
    setActiveNav(next);
    setNotice(null);
    resetFilters();
  }

  const q = searchQuery.trim().toLowerCase();
  const hasFilters = q.length > 0 || statusFilter !== 'all';

  const filteredBranches = useMemo(
    () =>
      branches.filter((b) => {
        if (statusFilter !== 'all' && b.status !== statusFilter) return false;
        if (!q) return true;
        return (
          b.code.toLowerCase().includes(q) ||
          b.nameAr.toLowerCase().includes(q) ||
          (b.nameEn ?? '').toLowerCase().includes(q) ||
          b.city.toLowerCase().includes(q)
        );
      }),
    [branches, statusFilter, q],
  );

  const filteredUsers = useMemo(
    () =>
      users.filter((u) => {
        if (statusFilter !== 'all' && u.status !== statusFilter) return false;
        if (!q) return true;
        return (
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.branchNameAr ?? '').toLowerCase().includes(q)
        );
      }),
    [users, statusFilter, q],
  );

  const filteredCouriers = useMemo(
    () =>
      couriers.filter((c) => {
        if (statusFilter !== 'all' && c.status !== statusFilter) return false;
        if (!q) return true;
        return (
          c.code.toLowerCase().includes(q) ||
          c.fullName.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.branchNameAr ?? '').toLowerCase().includes(q)
        );
      }),
    [couriers, statusFilter, q],
  );

  const filteredLogs = useMemo(
    () =>
      logs.filter((l) => {
        if (statusFilter !== 'all' && l.outcome !== statusFilter) return false;
        if (!q) return true;
        return (
          l.action.toLowerCase().includes(q) ||
          (l.actorEmail ?? '').toLowerCase().includes(q) ||
          l.resourceType.toLowerCase().includes(q)
        );
      }),
    [logs, statusFilter, q],
  );

  // Handlers
  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/tenant/profile', {
        method: 'PATCH',
        body: {
          nameAr: profileDraft.nameAr,
          nameEn: profileDraft.nameEn || null,
          phone: profileDraft.phone,
          timezone: profileDraft.timezone,
          currencyCode: profileDraft.currencyCode,
        },
      });
      setNotice(t(locale, 'profileSaved'));
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    }
  }

  function openNewBranch() {
    setEditingBranch(null);
    setBranchDraft({
      code: '',
      nameAr: '',
      nameEn: '',
      city: '',
      address: '',
      phone: '',
      status: 'active',
    });
    setBranchModal(true);
  }

  function openEditBranch(b: BranchDTO) {
    setEditingBranch(b);
    setBranchDraft({
      code: b.code,
      nameAr: b.nameAr,
      nameEn: b.nameEn ?? '',
      city: b.city,
      address: b.address ?? '',
      phone: b.phone ?? '',
      status: b.status === 'inactive' ? 'inactive' : 'active',
    });
    setBranchModal(true);
  }

  async function handleSubmitBranch(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      if (editingBranch) {
        await apiRequest(`/api/tenant/branches/${editingBranch.id}`, {
          method: 'PATCH',
          body: {
            nameAr: branchDraft.nameAr,
            nameEn: branchDraft.nameEn || null,
            city: branchDraft.city,
            address: branchDraft.address || null,
            phone: branchDraft.phone || null,
            status: branchDraft.status,
          },
        });
        setNotice(t(locale, 'branchSaved'));
      } else {
        await apiRequest('/api/tenant/branches', {
          method: 'POST',
          body: {
            code: branchDraft.code,
            nameAr: branchDraft.nameAr,
            nameEn: branchDraft.nameEn,
            city: branchDraft.city,
            address: branchDraft.address,
            phone: branchDraft.phone,
          },
        });
      }
      setBranchModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    }
  }

  function openNewUser() {
    setEditingUser(null);
    setUserDraft({
      fullName: '',
      email: '',
      phone: '',
      password: '',
      branchId: '',
      courierId: '',
      roleCode: 'operations_staff',
      status: 'active',
    });
    setUserModal(true);
  }

  function openEditUser(u: TenantUserDTO) {
    setEditingUser(u);
    setUserDraft({
      fullName: u.fullName,
      email: u.email,
      phone: u.phone ?? '',
      password: '',
      branchId: u.branchId ?? '',
      courierId: u.linkedCourierId ?? '',
      roleCode: (u.roleCodes[0] as TenantRoleCode) ?? 'operations_staff',
      status: u.status === 'suspended' ? 'suspended' : 'active',
    });
    setUserModal(true);
  }

  async function handleSubmitUser(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const linkedCourier = userDraft.roleCode === 'courier' ? userDraft.courierId || null : null;
      if (editingUser) {
        await apiRequest(`/api/tenant/users/${editingUser.id}`, {
          method: 'PATCH',
          body: {
            fullName: userDraft.fullName,
            phone: userDraft.phone || null,
            branchId: userDraft.branchId || null,
            courierId: linkedCourier,
            status: userDraft.status,
            roleCode: userDraft.roleCode,
          },
        });
        setNotice(t(locale, 'userSaved'));
      } else {
        await apiRequest('/api/tenant/users', {
          method: 'POST',
          body: {
            fullName: userDraft.fullName,
            email: userDraft.email,
            phone: userDraft.phone,
            password: userDraft.password,
            branchId: userDraft.branchId || null,
            courierId: linkedCourier,
            roleCode: userDraft.roleCode,
          },
        });
      }
      setUserModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    }
  }

  function openNewCourier() {
    setEditingCourier(null);
    setCourierDraft({
      branchId: branches[0]?.id ?? '',
      code: '',
      fullName: '',
      phone: '',
      nationalId: '',
      vehicleType: 'car',
      vehiclePlate: '',
      status: 'active',
    });
    setCourierModal(true);
  }

  function openEditCourier(c: CourierDTO) {
    setEditingCourier(c);
    setCourierDraft({
      branchId: c.branchId,
      code: c.code,
      fullName: c.fullName,
      phone: c.phone,
      nationalId: c.nationalId ?? '',
      vehicleType: c.vehicleType,
      vehiclePlate: c.vehiclePlate ?? '',
      status:
        c.status === 'suspended' ? 'suspended' : c.status === 'inactive' ? 'inactive' : 'active',
    });
    setCourierModal(true);
  }

  async function handleSubmitCourier(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      if (editingCourier) {
        await apiRequest(`/api/tenant/couriers/${editingCourier.id}`, {
          method: 'PATCH',
          body: {
            branchId: courierDraft.branchId,
            fullName: courierDraft.fullName,
            phone: courierDraft.phone,
            nationalId: courierDraft.nationalId || null,
            vehicleType: courierDraft.vehicleType,
            vehiclePlate: courierDraft.vehiclePlate || null,
            status: courierDraft.status,
          },
        });
        setNotice(t(locale, 'courierSaved'));
      } else {
        await apiRequest('/api/tenant/couriers', {
          method: 'POST',
          body: {
            branchId: courierDraft.branchId,
            code: courierDraft.code,
            fullName: courierDraft.fullName,
            phone: courierDraft.phone,
            nationalId: courierDraft.nationalId,
            vehicleType: courierDraft.vehicleType,
            vehiclePlate: courierDraft.vehiclePlate,
          },
        });
      }
      setCourierModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    }
  }

  async function handleConfirmArchive() {
    if (!archiveTarget) return;
    setError(null);
    try {
      const path =
        archiveTarget.kind === 'branch'
          ? `/api/tenant/branches/${archiveTarget.id}`
          : archiveTarget.kind === 'user'
            ? `/api/tenant/users/${archiveTarget.id}`
            : `/api/tenant/couriers/${archiveTarget.id}`;
      await apiRequest(path, { method: 'DELETE' });
      setArchiveTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
      setArchiveTarget(null);
    }
  }

  const branchPct =
    overview?.subscription && overview.subscription.maxBranches > 0
      ? Math.round((overview.counts.branches / overview.subscription.maxBranches) * 100)
      : null;
  const userPct =
    overview?.subscription && overview.subscription.maxUsers > 0
      ? Math.round((overview.counts.users / overview.subscription.maxUsers) * 100)
      : null;
  const courierPct =
    overview?.subscription && overview.subscription.maxCouriers > 0
      ? Math.round((overview.counts.couriers / overview.subscription.maxCouriers) * 100)
      : null;

  return (
    <AppShell
      locale={locale}
      onToggleLocale={onToggleLocale}
      user={user}
      workspaceLabel={t(locale, 'companyWorkspace')}
      navGroups={navGroups}
      activeNav={activeNav}
      onSelectNav={handleSelectNav}
      onSignOut={onSignOut}
      headerActions={
        <>
          <PWAInstallButton locale={locale} compact />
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
        </>
      }
    >
      <div className="space-y-6">
        {/* Welcome / Page header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sv-text)]">
              {activeNav === 'overview'
                ? `${t(locale, 'welcomeGreeting')} ${user.fullName}`
                : activeNav === 'profile'
                  ? t(locale, 'navProfile')
                  : activeNav === 'branches'
                    ? t(locale, 'navBranches')
                    : activeNav === 'users'
                      ? t(locale, 'navUsers')
                      : activeNav === 'couriers'
                        ? t(locale, 'navCouriers')
                        : activeNav === 'shipments'
                          ? t(locale, 'navShipments')
                          : activeNav === 'pricing'
                            ? t(locale, 'navPricing')
                            : activeNav === 'merchants'
                              ? t(locale, 'navMerchants')
                              : activeNav === 'finance'
                                ? t(locale, 'navFinance')
                                : activeNav === 'returns'
                                  ? t(locale, 'navReturns')
                                  : activeNav === 'reports'
                                    ? t(locale, 'navReports')
                                    : activeNav === 'notifications'
                                      ? t(locale, 'navNotifications')
                                      : t(locale, 'navAudit')}
            </h1>
            <p className="text-sm text-[var(--sv-text-subtle)]">
              {overview?.tenant.slug ? (
                <span className="font-mono">{overview.tenant.slug}</span>
              ) : null}
              {overview?.subscription ? (
                <>
                  <span className="mx-2">·</span>
                  <span>
                    {overview.subscription.planCode} ({overview.subscription.billingCycle})
                  </span>
                </>
              ) : (
                t(locale, 'tenantWelcomeDesc')
              )}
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
            {activeNav === 'branches' && canWriteBranches ? (
              <button
                type="button"
                onClick={openNewBranch}
                className={`${primaryBtnClass} flex-1 sm:flex-none`}
              >
                <AppIcon name="add" variant="action" />
                <span>{t(locale, 'addBranch')}</span>
              </button>
            ) : null}
            {activeNav === 'users' && canWriteUsers ? (
              <button
                type="button"
                onClick={openNewUser}
                className={`${primaryBtnClass} flex-1 sm:flex-none`}
              >
                <AppIcon name="add" variant="action" />
                <span>{t(locale, 'addUser')}</span>
              </button>
            ) : null}
            {activeNav === 'couriers' && canWriteCouriers ? (
              <button
                type="button"
                onClick={openNewCourier}
                className={`${primaryBtnClass} flex-1 sm:flex-none`}
              >
                <AppIcon name="add" variant="action" />
                <span>{t(locale, 'addCourier')}</span>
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
          <TableSkeleton rows={4} cols={4} />
        ) : activeNav === 'overview' ? (
          <div className="space-y-6">
            {overview?.subscription &&
            (overview.subscription.isExpired ||
              ['past_due', 'suspended', 'cancelled'].includes(overview.subscription.status)) ? (
              <AlertBanner
                tone="error"
                message={
                  locale === 'ar'
                    ? `تنبيه الاشتراك: حالة اشتراك شركتك هي (${t(locale, `status_${overview.subscription.status}`)})${overview.subscription.isExpired ? ' وقد انتهت صلاحيته' : ''}. تواصل مع إدارة المنصة للتجديد.`
                    : `Subscription alert: status is (${t(locale, `status_${overview.subscription.status}`)})${overview.subscription.isExpired ? ' and expired' : ''}. Contact platform administration to renew.`
                }
              />
            ) : null}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <KpiCard
                label={t(locale, 'navBranches')}
                value={overview?.counts.branches ?? 0}
                sublabel={
                  overview?.subscription ? `/ ${overview.subscription.maxBranches}` : undefined
                }
                icon="branches"
                progress={branchPct}
              />
              <KpiCard
                label={t(locale, 'navUsers')}
                value={overview?.counts.users ?? 0}
                sublabel={
                  overview?.subscription ? `/ ${overview.subscription.maxUsers}` : undefined
                }
                icon="users"
                progress={userPct}
              />
              <KpiCard
                label={t(locale, 'navCouriers')}
                value={overview?.counts.couriers ?? 0}
                sublabel={
                  overview?.subscription ? `/ ${overview.subscription.maxCouriers}` : undefined
                }
                icon="couriers"
                progress={courierPct}
              />
              <KpiCard
                label={t(locale, 'auditRecords')}
                value={overview?.counts.auditLogs ?? 0}
                icon="audit"
              />
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <KpiCard
                label={t(locale, 'navShipments')}
                value={overview?.counts.shipments ?? 0}
                icon="shipments"
              />
              <KpiCard
                label={t(locale, 'status_delivered')}
                value={overview?.counts.deliveredShipments ?? 0}
                icon="success"
              />
              <KpiCard
                label={t(locale, 'navMerchants')}
                value={overview?.counts.merchants ?? 0}
                icon="merchants"
              />
              <KpiCard
                label={locale === 'ar' ? 'شكاوى مفتوحة' : 'Open Complaints'}
                value={overview?.counts.openComplaints ?? 0}
                icon="complaints"
              />
            </div>

            <div className="grid lg:grid-cols-2 gap-4">
              <SectionCard title={t(locale, 'planQuotaHeading')}>
                {overview?.subscription ? (
                  <QuotaMeters
                    items={[
                      {
                        key: 'branches',
                        label: t(locale, 'navBranches'),
                        used: overview.counts.branches,
                        max: overview.subscription.maxBranches,
                        icon: 'branches',
                      },
                      {
                        key: 'users',
                        label: t(locale, 'navUsers'),
                        used: overview.counts.users,
                        max: overview.subscription.maxUsers,
                        icon: 'users',
                      },
                      {
                        key: 'couriers',
                        label: t(locale, 'navCouriers'),
                        used: overview.counts.couriers,
                        max: overview.subscription.maxCouriers,
                        icon: 'couriers',
                      },
                    ]}
                  />
                ) : (
                  <p className="text-xs text-[var(--sv-text-subtle)] py-6 text-center">
                    {t(locale, 'noSubscriptionAssigned')}
                  </p>
                )}
              </SectionCard>

              <SectionCard
                title={t(locale, 'recentActivity')}
                action={
                  canReadAudit ? (
                    <button
                      type="button"
                      onClick={() => handleSelectNav('audit')}
                      className="text-xs font-medium text-[var(--sv-accent-text)] hover:underline cursor-pointer"
                    >
                      {t(locale, 'viewAll')}
                    </button>
                  ) : undefined
                }
              >
                <ActivityFeed logs={logs} locale={locale} />
              </SectionCard>
            </div>
          </div>
        ) : activeNav === 'profile' ? (
          <SectionCard title={t(locale, 'navProfile')}>
            <form onSubmit={handleSaveProfile} className="max-w-2xl space-y-5">
              <div className="grid sm:grid-cols-2 gap-4">
                <FormField label={t(locale, 'companyNameArLabel')}>
                  <input
                    className={inputClass}
                    disabled={!canEditProfile}
                    required
                    value={profileDraft.nameAr}
                    onChange={(e) => setProfileDraft({ ...profileDraft, nameAr: e.target.value })}
                  />
                </FormField>
                <FormField label={t(locale, 'companyNameEnLabel')}>
                  <input
                    className={inputClass}
                    disabled={!canEditProfile}
                    dir="ltr"
                    value={profileDraft.nameEn}
                    onChange={(e) => setProfileDraft({ ...profileDraft, nameEn: e.target.value })}
                  />
                </FormField>
                <FormField label={t(locale, 'phoneLabel')}>
                  <input
                    className={`${inputClass} font-mono`}
                    disabled={!canEditProfile}
                    required
                    dir="ltr"
                    value={profileDraft.phone}
                    onChange={(e) => setProfileDraft({ ...profileDraft, phone: e.target.value })}
                  />
                </FormField>
                <FormField label={t(locale, 'currencyLabel')}>
                  <select
                    className={inputClass}
                    disabled={!canEditProfile}
                    value={profileDraft.currencyCode}
                    onChange={(e) =>
                      setProfileDraft({
                        ...profileDraft,
                        currencyCode: e.target.value.toUpperCase(),
                      })
                    }
                  >
                    {profileDraft.currencyCode &&
                    !SUPPORTED_REGIONS.some((r) => r.currencyCode === profileDraft.currencyCode) ? (
                      <option value={profileDraft.currencyCode}>{profileDraft.currencyCode}</option>
                    ) : null}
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
                    disabled={!canEditProfile}
                    value={profileDraft.timezone}
                    onChange={(e) => setProfileDraft({ ...profileDraft, timezone: e.target.value })}
                  >
                    {profileDraft.timezone &&
                    !SUPPORTED_REGIONS.some((r) => r.timezone === profileDraft.timezone) ? (
                      <option value={profileDraft.timezone}>{profileDraft.timezone}</option>
                    ) : null}
                    <optgroup label={t(locale, 'regionEgypt')}>
                      {SUPPORTED_REGIONS.filter((r) => r.regionGroup === 'egypt').map((r) => (
                        <option key={r.timezone} value={r.timezone}>
                          {r.timezone} ({locale === 'ar' ? r.nameAr : r.nameEn})
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label={t(locale, 'regionGulf')}>
                      {SUPPORTED_REGIONS.filter((r) => r.regionGroup === 'gulf').map((r) => (
                        <option key={r.timezone} value={r.timezone}>
                          {r.timezone} ({locale === 'ar' ? r.nameAr : r.nameEn})
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </FormField>
              </div>
              {canEditProfile ? (
                <div className="pt-2">
                  <button type="submit" className={primaryBtnClass}>
                    {t(locale, 'save')}
                  </button>
                </div>
              ) : null}
            </form>
          </SectionCard>
        ) : activeNav === 'branches' ? (
          branches.length === 0 ? (
            <EmptyState
              icon="branches"
              title={t(locale, 'noData')}
              description={t(locale, 'emptyBranchesDesc')}
              action={
                canWriteBranches ? (
                  <button type="button" onClick={openNewBranch} className={primaryBtnClass}>
                    <AppIcon name="add" variant="action" />
                    <span>{t(locale, 'addBranch')}</span>
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-4">
              <DataToolbar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder={t(locale, 'searchBranches')}
                count={filteredBranches.length}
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
                    <option value="active">{t(locale, 'status_active')}</option>
                    <option value="inactive">{t(locale, 'status_inactive')}</option>
                  </select>
                }
              />

              {filteredBranches.length === 0 ? (
                <EmptyState
                  icon="search"
                  title={t(locale, 'noMatchingResults')}
                  description={t(locale, 'tryAdjustingFilters')}
                />
              ) : (
                <>
                  <div className="md:hidden space-y-3">
                    {filteredBranches.map((branch) => (
                      <div
                        key={branch.id}
                        className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[var(--sv-text)] truncate">
                              {branch.nameAr}
                            </div>
                            <div className="text-xs font-mono text-[var(--sv-text-subtle)] mt-0.5">
                              {branch.code}
                              {branch.isHeadquarters ? ` · ${t(locale, 'hqTag')}` : ''}
                            </div>
                          </div>
                          <div className="shrink-0">
                            <StatusText status={branch.status} locale={locale} />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-xs text-[var(--sv-text-secondary)] pt-2 border-t border-[var(--sv-border-subtle)]">
                          <span>{branch.city}</span>
                          <span className="tabular-nums">
                            {t(locale, 'navCouriers')}: {branch.courierCount}
                          </span>
                        </div>

                        {canWriteBranches ? (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => openEditBranch(branch)}
                              className={`${secondaryBtnClass} flex-1`}
                            >
                              <AppIcon name="edit" variant="action" />
                              <span>{t(locale, 'editBranch')}</span>
                            </button>
                            {!branch.isHeadquarters ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setArchiveTarget({
                                    kind: 'branch',
                                    id: branch.id,
                                    label: branch.nameAr,
                                  })
                                }
                                aria-label={t(locale, 'archive')}
                                className="inline-flex items-center justify-center w-11 min-h-[44px] text-[var(--sv-danger-text)] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-soft-border)] rounded-xl active:scale-95 transition-all cursor-pointer shrink-0"
                              >
                                <AppIcon name="archive" variant="action" />
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <div className={`hidden md:block ${tableCardClass}`}>
                    <table className="w-full text-sm text-start">
                      <thead className={tableHeadClass}>
                        <tr>
                          <th className="px-4 py-3 text-start">{t(locale, 'branchCodeLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'branchNameArLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'cityLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'navCouriers')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                          <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                        </tr>
                      </thead>
                      <tbody className={tableBodyClass}>
                        {filteredBranches.map((branch) => (
                          <tr key={branch.id} className={tableRowClass}>
                            <td className="px-4 py-3.5 font-mono text-xs text-[var(--sv-text)]">
                              {branch.code}
                              {branch.isHeadquarters ? ` · ${t(locale, 'hqTag')}` : ''}
                            </td>
                            <td className="px-4 py-3.5 font-medium text-[var(--sv-text)]">
                              {branch.nameAr}
                            </td>
                            <td className="px-4 py-3.5 text-[var(--sv-text-secondary)]">
                              {branch.city}
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-[var(--sv-text-secondary)]">
                              {branch.courierCount}
                            </td>
                            <td className="px-4 py-3.5">
                              <StatusText status={branch.status} locale={locale} />
                            </td>
                            <td className="px-4 py-3.5 text-end">
                              <div className="inline-flex items-center gap-1">
                                {canWriteBranches ? (
                                  <IconButton
                                    icon="edit"
                                    label={t(locale, 'editBranch')}
                                    tone="accent"
                                    onClick={() => openEditBranch(branch)}
                                  />
                                ) : null}
                                {canWriteBranches && !branch.isHeadquarters ? (
                                  <IconButton
                                    icon="archive"
                                    label={t(locale, 'archive')}
                                    tone="danger"
                                    onClick={() =>
                                      setArchiveTarget({
                                        kind: 'branch',
                                        id: branch.id,
                                        label: branch.nameAr,
                                      })
                                    }
                                  />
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
        ) : activeNav === 'users' ? (
          <div className="space-y-6">
            {users.length === 0 ? (
              <EmptyState
                icon="users"
                title={t(locale, 'noData')}
                description={t(locale, 'emptyUsersDesc')}
                action={
                  canWriteUsers ? (
                    <button type="button" onClick={openNewUser} className={primaryBtnClass}>
                      <AppIcon name="add" variant="action" />
                      <span>{t(locale, 'addUser')}</span>
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="space-y-4">
                <DataToolbar
                  searchValue={searchQuery}
                  onSearchChange={setSearchQuery}
                  searchPlaceholder={t(locale, 'searchUsers')}
                  count={filteredUsers.length}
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
                      <option value="active">{t(locale, 'status_active')}</option>
                      <option value="suspended">{t(locale, 'status_suspended')}</option>
                    </select>
                  }
                />

                {filteredUsers.length === 0 ? (
                  <EmptyState
                    icon="search"
                    title={t(locale, 'noMatchingResults')}
                    description={t(locale, 'tryAdjustingFilters')}
                  />
                ) : (
                  <>
                    <div className="md:hidden space-y-3">
                      {filteredUsers.map((u) => (
                        <div
                          key={u.id}
                          className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-[var(--sv-text)] truncate">
                                {u.fullName}
                              </div>
                              <div className="text-xs font-mono text-[var(--sv-text-subtle)] mt-0.5 truncate">
                                {u.email}
                              </div>
                            </div>
                            <div className="shrink-0">
                              <StatusText status={u.status} locale={locale} />
                            </div>
                          </div>

                          <div className="space-y-1 text-xs pt-2 border-t border-[var(--sv-border-subtle)]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[var(--sv-text-subtle)]">
                                {t(locale, 'roleLabel')}
                              </span>
                              <span className="text-[var(--sv-text-secondary)] font-medium text-end">
                                {u.roleCodes.map((r) => roleLabel(locale, r)).join(' · ') || '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[var(--sv-text-subtle)]">
                                {t(locale, 'branchLabel')}
                              </span>
                              <span className="text-[var(--sv-text-secondary)]">
                                {u.branchNameAr ?? '—'}
                              </span>
                            </div>
                            {u.linkedCourierName ? (
                              <div className="text-[11px] text-[var(--sv-accent-text)] pt-0.5">
                                {t(locale, 'linkedCourierLabel')}: {u.linkedCourierName}
                              </div>
                            ) : null}
                          </div>

                          {canWriteUsers ? (
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => openEditUser(u)}
                                className={`${secondaryBtnClass} flex-1`}
                              >
                                <AppIcon name="edit" variant="action" />
                                <span>{t(locale, 'editUser')}</span>
                              </button>
                              {u.id !== user.id ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setArchiveTarget({
                                      kind: 'user',
                                      id: u.id,
                                      label: u.fullName,
                                    })
                                  }
                                  aria-label={t(locale, 'archive')}
                                  className="inline-flex items-center justify-center w-11 min-h-[44px] text-[var(--sv-danger-text)] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-soft-border)] rounded-xl active:scale-95 transition-all cursor-pointer shrink-0"
                                >
                                  <AppIcon name="archive" variant="action" />
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>

                    <div className={`hidden md:block ${tableCardClass}`}>
                      <table className="w-full text-sm text-start">
                        <thead className={tableHeadClass}>
                          <tr>
                            <th className="px-4 py-3 text-start">{t(locale, 'fullNameLabel')}</th>
                            <th className="px-4 py-3 text-start">{t(locale, 'roleLabel')}</th>
                            <th className="px-4 py-3 text-start">{t(locale, 'branchLabel')}</th>
                            <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                            <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                          </tr>
                        </thead>
                        <tbody className={tableBodyClass}>
                          {filteredUsers.map((u) => (
                            <tr key={u.id} className={tableRowClass}>
                              <td className="px-4 py-3.5">
                                <div className="font-medium text-[var(--sv-text)]">
                                  {u.fullName}
                                </div>
                                <div className="text-xs text-[var(--sv-text-subtle)] font-mono mt-0.5">
                                  {u.email}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-xs text-[var(--sv-text-secondary)]">
                                <div>
                                  {u.roleCodes.map((r) => roleLabel(locale, r)).join(' · ') || '—'}
                                </div>
                                {u.linkedCourierName ? (
                                  <div className="text-[11px] text-[var(--sv-accent-text)] mt-0.5">
                                    {t(locale, 'linkedCourierLabel')}: {u.linkedCourierName}
                                  </div>
                                ) : null}
                              </td>
                              <td className="px-4 py-3.5 text-[var(--sv-text-secondary)]">
                                {u.branchNameAr ?? '—'}
                              </td>
                              <td className="px-4 py-3.5">
                                <StatusText status={u.status} locale={locale} />
                              </td>
                              <td className="px-4 py-3.5 text-end">
                                <div className="inline-flex items-center gap-1">
                                  {canWriteUsers ? (
                                    <IconButton
                                      icon="edit"
                                      label={t(locale, 'editUser')}
                                      tone="accent"
                                      onClick={() => openEditUser(u)}
                                    />
                                  ) : null}
                                  {canWriteUsers && u.id !== user.id ? (
                                    <IconButton
                                      icon="archive"
                                      label={t(locale, 'archive')}
                                      tone="danger"
                                      onClick={() =>
                                        setArchiveTarget({
                                          kind: 'user',
                                          id: u.id,
                                          label: u.fullName,
                                        })
                                      }
                                    />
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
            )}

            {roles.length > 0 ? (
              <SectionCard title={t(locale, 'rolesReferenceHeading')}>
                <div className="grid sm:grid-cols-3 gap-4">
                  {roles.map((role) => (
                    <div
                      key={role.id}
                      className="p-4 rounded-lg bg-[var(--sv-surface-subtle)] border border-[var(--sv-border-subtle)] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--sv-text)]">
                          {locale === 'ar' ? role.nameAr : role.nameEn}
                        </span>
                        <span className="text-xs font-medium text-[var(--sv-text-subtle)] tabular-nums">
                          {role.permissions.length} {t(locale, 'permissionsCount')}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-[var(--sv-text-subtle)]">
                        {role.code}
                      </div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            ) : null}
          </div>
        ) : activeNav === 'couriers' ? (
          couriers.length === 0 ? (
            <EmptyState
              icon="couriers"
              title={t(locale, 'noData')}
              description={t(locale, 'emptyCouriersDesc')}
              action={
                canWriteCouriers && branches.length > 0 ? (
                  <button type="button" onClick={openNewCourier} className={primaryBtnClass}>
                    <AppIcon name="add" variant="action" />
                    <span>{t(locale, 'addCourier')}</span>
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-4">
              <DataToolbar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder={t(locale, 'searchCouriers')}
                count={filteredCouriers.length}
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
                    <option value="active">{t(locale, 'status_active')}</option>
                    <option value="inactive">{t(locale, 'status_inactive')}</option>
                    <option value="suspended">{t(locale, 'status_suspended')}</option>
                  </select>
                }
              />

              {filteredCouriers.length === 0 ? (
                <EmptyState
                  icon="search"
                  title={t(locale, 'noMatchingResults')}
                  description={t(locale, 'tryAdjustingFilters')}
                />
              ) : (
                <>
                  <div className="md:hidden space-y-3">
                    {filteredCouriers.map((courier) => (
                      <div
                        key={courier.id}
                        className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4 space-y-3 shadow-[var(--sv-shadow-xs)]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[var(--sv-text)] truncate">
                              {courier.fullName}
                            </div>
                            <div className="text-xs font-mono text-[var(--sv-text-subtle)] mt-0.5">
                              {courier.code}
                            </div>
                            <div className="text-xs font-mono text-[var(--sv-text-subtle)]">
                              {courier.phone}
                            </div>
                            {courier.linkedUserEmail ? (
                              <div className="text-[11px] font-mono text-[var(--sv-accent-text)] truncate mt-0.5">
                                {courier.linkedUserEmail}
                              </div>
                            ) : null}
                          </div>
                          <div className="shrink-0">
                            <StatusText status={courier.status} locale={locale} />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--sv-text-secondary)] pt-2 border-t border-[var(--sv-border-subtle)]">
                          <span>{courier.branchNameAr ?? '—'}</span>
                          <span>
                            {t(locale, `vehicle_${courier.vehicleType}`)}
                            {courier.vehiclePlate ? ` · ${courier.vehiclePlate}` : ''}
                          </span>
                        </div>

                        {canWriteCouriers ? (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => openEditCourier(courier)}
                              className={`${secondaryBtnClass} flex-1`}
                            >
                              <AppIcon name="edit" variant="action" />
                              <span>{t(locale, 'editCourier')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setArchiveTarget({
                                  kind: 'courier',
                                  id: courier.id,
                                  label: courier.fullName,
                                })
                              }
                              aria-label={t(locale, 'archive')}
                              className="inline-flex items-center justify-center w-11 min-h-[44px] text-[var(--sv-danger-text)] bg-[var(--sv-danger-soft)] border border-[var(--sv-danger-soft-border)] rounded-xl active:scale-95 transition-all cursor-pointer shrink-0"
                            >
                              <AppIcon name="archive" variant="action" />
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
                          <th className="px-4 py-3 text-start">{t(locale, 'courierCodeLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'fullNameLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'branchLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'vehicleTypeLabel')}</th>
                          <th className="px-4 py-3 text-start">{t(locale, 'status')}</th>
                          <th className="px-4 py-3 text-end">{t(locale, 'actions')}</th>
                        </tr>
                      </thead>
                      <tbody className={tableBodyClass}>
                        {filteredCouriers.map((courier) => (
                          <tr key={courier.id} className={tableRowClass}>
                            <td className="px-4 py-3.5 font-mono text-xs text-[var(--sv-text)]">
                              {courier.code}
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="font-medium text-[var(--sv-text)]">
                                {courier.fullName}
                              </div>
                              <div className="text-xs text-[var(--sv-text-subtle)] font-mono mt-0.5">
                                {courier.phone}
                              </div>
                              {courier.linkedUserEmail ? (
                                <div className="text-[11px] text-[var(--sv-accent-text)] font-mono mt-0.5">
                                  {courier.linkedUserEmail}
                                </div>
                              ) : null}
                            </td>
                            <td className="px-4 py-3.5 text-[var(--sv-text-secondary)]">
                              {courier.branchNameAr ?? '—'}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-[var(--sv-text-secondary)]">
                              {t(locale, `vehicle_${courier.vehicleType}`)}
                              {courier.vehiclePlate ? ` · ${courier.vehiclePlate}` : ''}
                            </td>
                            <td className="px-4 py-3.5">
                              <StatusText status={courier.status} locale={locale} />
                            </td>
                            <td className="px-4 py-3.5 text-end">
                              <div className="inline-flex items-center gap-1">
                                {canWriteCouriers ? (
                                  <>
                                    <IconButton
                                      icon="edit"
                                      label={t(locale, 'editCourier')}
                                      tone="accent"
                                      onClick={() => openEditCourier(courier)}
                                    />
                                    <IconButton
                                      icon="archive"
                                      label={t(locale, 'archive')}
                                      tone="danger"
                                      onClick={() =>
                                        setArchiveTarget({
                                          kind: 'courier',
                                          id: courier.id,
                                          label: courier.fullName,
                                        })
                                      }
                                    />
                                  </>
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
        ) : activeNav === 'shipments' ? (
          <ShipmentsView
            locale={locale}
            currencyCode={overview?.tenant.currencyCode ?? user.currencyCode ?? 'EGP'}
            branches={branches}
            couriers={couriers}
            merchants={merchants}
            customers={customers}
            shipments={shipments}
            canWrite={canWriteShipments}
            onReload={loadData}
            onNotify={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
          />
        ) : activeNav === 'pricing' ? (
          <PricingView
            locale={locale}
            currencyCode={overview?.tenant.currencyCode ?? user.currencyCode ?? 'EGP'}
            rules={pricingRules}
            canWrite={canWritePricing}
            onReload={loadData}
            onNotify={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
          />
        ) : activeNav === 'merchants' ? (
          <MerchantsCustomersView
            locale={locale}
            branches={branches}
            merchants={merchants}
            customers={customers}
            canWriteMerchants={canWriteMerchants}
            canWriteCustomers={canWriteCustomers}
            onReload={loadData}
            onNotify={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
          />
        ) : activeNav === 'finance' ? (
          <FinanceView
            locale={locale}
            currencyCode={overview?.tenant.currencyCode ?? user.currencyCode ?? 'EGP'}
            collections={collections}
            balances={balances}
            settlements={settlements}
            shipments={shipments}
            canWrite={canWriteFinance}
            onReload={loadData}
            onNotify={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
          />
        ) : activeNav === 'returns' ? (
          <ReturnsComplaintsView
            locale={locale}
            shipments={shipments}
            returnsList={returnsList}
            complaints={complaints}
            canWriteReturns={canWriteReturns}
            canWriteComplaints={canWriteComplaints}
            onReload={loadData}
            onNotify={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
          />
        ) : activeNav === 'reports' ? (
          <ReportsView locale={locale} summary={reportsSummary} onError={(msg) => setError(msg)} />
        ) : activeNav === 'notifications' ? (
          <NotificationsView
            locale={locale}
            notifications={notifications}
            unreadCount={unreadNotifications}
            onReload={loadData}
            onError={(msg) => setError(msg)}
          />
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
                        <th className="px-4 py-3 text-start">{t(locale, 'outcomeLabel')}</th>
                      </tr>
                    </thead>
                    <tbody className={tableBodyClass}>
                      {filteredLogs.map((log) => (
                        <tr key={log.id} className={tableRowClass}>
                          <td className="px-4 py-3.5 text-xs text-[var(--sv-text-subtle)] tabular-nums whitespace-nowrap">
                            {formatDateTime(log.createdAt, locale)}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-mono text-[var(--sv-text-secondary)]">
                            {log.actorEmail ?? log.actorType}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-mono text-[var(--sv-text)]">
                            {log.action}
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

      {/* Add / Edit branch modal */}
      <Modal
        open={branchModal}
        title={editingBranch ? t(locale, 'editBranch') : t(locale, 'addBranch')}
        onClose={() => setBranchModal(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleSubmitBranch} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={t(locale, 'branchCodeLabel')}>
              <input
                className={`${inputClass} font-mono uppercase`}
                required
                disabled={Boolean(editingBranch)}
                dir="ltr"
                value={branchDraft.code}
                onChange={(e) =>
                  setBranchDraft({ ...branchDraft, code: e.target.value.toUpperCase() })
                }
              />
            </FormField>
            <FormField label={t(locale, 'cityLabel')}>
              <input
                className={inputClass}
                required
                value={branchDraft.city}
                onChange={(e) => setBranchDraft({ ...branchDraft, city: e.target.value })}
              />
            </FormField>
          </div>
          <FormField label={t(locale, 'branchNameArLabel')}>
            <input
              className={inputClass}
              required
              value={branchDraft.nameAr}
              onChange={(e) => setBranchDraft({ ...branchDraft, nameAr: e.target.value })}
            />
          </FormField>
          <FormField label={t(locale, 'branchNameEnLabel')}>
            <input
              className={inputClass}
              dir="ltr"
              value={branchDraft.nameEn}
              onChange={(e) => setBranchDraft({ ...branchDraft, nameEn: e.target.value })}
            />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={t(locale, 'phoneLabel')}>
              <input
                className={`${inputClass} font-mono`}
                dir="ltr"
                value={branchDraft.phone}
                onChange={(e) => setBranchDraft({ ...branchDraft, phone: e.target.value })}
              />
            </FormField>
            {editingBranch ? (
              <FormField label={t(locale, 'status')}>
                <select
                  className={inputClass}
                  value={branchDraft.status}
                  onChange={(e) =>
                    setBranchDraft({
                      ...branchDraft,
                      status: e.target.value as 'active' | 'inactive',
                    })
                  }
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
              value={branchDraft.address}
              onChange={(e) => setBranchDraft({ ...branchDraft, address: e.target.value })}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBranchModal(false)}
              className={secondaryBtnClass}
            >
              {t(locale, 'cancel')}
            </button>
            <button type="submit" className={primaryBtnClass}>
              {editingBranch ? t(locale, 'save') : t(locale, 'create')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit user modal */}
      <Modal
        open={userModal}
        title={editingUser ? t(locale, 'editUser') : t(locale, 'addUser')}
        onClose={() => setUserModal(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleSubmitUser} className="space-y-4">
          <FormField label={t(locale, 'fullNameLabel')}>
            <input
              className={inputClass}
              required
              value={userDraft.fullName}
              onChange={(e) => setUserDraft({ ...userDraft, fullName: e.target.value })}
            />
          </FormField>
          <FormField label={t(locale, 'emailLabel')}>
            <input
              type="email"
              className={inputClass}
              required
              disabled={Boolean(editingUser)}
              dir="ltr"
              value={userDraft.email}
              onChange={(e) => setUserDraft({ ...userDraft, email: e.target.value })}
            />
          </FormField>
          {!editingUser ? (
            <FormField label={t(locale, 'passwordLabel')} hint={t(locale, 'passwordHint')}>
              <input
                type="password"
                className={inputClass}
                required
                minLength={10}
                dir="ltr"
                value={userDraft.password}
                onChange={(e) => setUserDraft({ ...userDraft, password: e.target.value })}
              />
            </FormField>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={t(locale, 'roleLabel')}>
              <select
                className={inputClass}
                value={userDraft.roleCode}
                onChange={(e) =>
                  setUserDraft({ ...userDraft, roleCode: e.target.value as TenantRoleCode })
                }
              >
                {(roles.length > 0
                  ? roles
                  : [
                      {
                        code: 'company_admin',
                        nameAr: roleLabel(locale, 'company_admin'),
                        nameEn: 'Company Admin',
                      },
                      {
                        code: 'branch_manager',
                        nameAr: roleLabel(locale, 'branch_manager'),
                        nameEn: 'Branch Manager',
                      },
                      {
                        code: 'operations_staff',
                        nameAr: roleLabel(locale, 'operations_staff'),
                        nameEn: 'Operations Staff',
                      },
                    ]
                ).map((r) => (
                  <option key={r.code} value={r.code}>
                    {locale === 'ar' ? r.nameAr : r.nameEn}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t(locale, 'branchLabel')}>
              <select
                className={inputClass}
                value={userDraft.branchId}
                onChange={(e) => setUserDraft({ ...userDraft, branchId: e.target.value })}
              >
                <option value="">{t(locale, 'allBranches')}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nameAr}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t(locale, 'phoneLabel')}>
              <input
                className={`${inputClass} font-mono`}
                dir="ltr"
                value={userDraft.phone}
                onChange={(e) => setUserDraft({ ...userDraft, phone: e.target.value })}
              />
            </FormField>
            {editingUser && editingUser.id !== user.id ? (
              <FormField label={t(locale, 'status')}>
                <select
                  className={inputClass}
                  value={userDraft.status}
                  onChange={(e) =>
                    setUserDraft({
                      ...userDraft,
                      status: e.target.value as 'active' | 'suspended',
                    })
                  }
                >
                  <option value="active">{t(locale, 'status_active')}</option>
                  <option value="suspended">{t(locale, 'status_suspended')}</option>
                </select>
              </FormField>
            ) : null}
          </div>
          {userDraft.roleCode === 'courier' ? (
            <FormField label={t(locale, 'linkedCourierLabel')}>
              <select
                className={inputClass}
                value={userDraft.courierId}
                onChange={(e) => setUserDraft({ ...userDraft, courierId: e.target.value })}
              >
                <option value="">{t(locale, 'noLinkedCourier')}</option>
                {couriers
                  .filter(
                    (c) => !c.linkedUserId || (editingUser && c.linkedUserId === editingUser.id),
                  )
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.code})
                    </option>
                  ))}
              </select>
            </FormField>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUserModal(false)} className={secondaryBtnClass}>
              {t(locale, 'cancel')}
            </button>
            <button type="submit" className={primaryBtnClass}>
              {editingUser ? t(locale, 'save') : t(locale, 'create')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit courier modal */}
      <Modal
        open={courierModal}
        title={editingCourier ? t(locale, 'editCourier') : t(locale, 'addCourier')}
        onClose={() => setCourierModal(false)}
        closeLabel={t(locale, 'close')}
      >
        <form onSubmit={handleSubmitCourier} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={t(locale, 'courierCodeLabel')}>
              <input
                className={`${inputClass} font-mono uppercase`}
                required
                disabled={Boolean(editingCourier)}
                dir="ltr"
                value={courierDraft.code}
                onChange={(e) =>
                  setCourierDraft({ ...courierDraft, code: e.target.value.toUpperCase() })
                }
              />
            </FormField>
            <FormField label={t(locale, 'branchLabel')}>
              <select
                className={inputClass}
                required
                value={courierDraft.branchId}
                onChange={(e) => setCourierDraft({ ...courierDraft, branchId: e.target.value })}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nameAr}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <FormField label={t(locale, 'fullNameLabel')}>
            <input
              className={inputClass}
              required
              value={courierDraft.fullName}
              onChange={(e) => setCourierDraft({ ...courierDraft, fullName: e.target.value })}
            />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={t(locale, 'phoneLabel')}>
              <input
                className={`${inputClass} font-mono`}
                required
                dir="ltr"
                value={courierDraft.phone}
                onChange={(e) => setCourierDraft({ ...courierDraft, phone: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'vehicleTypeLabel')}>
              <select
                className={inputClass}
                value={courierDraft.vehicleType}
                onChange={(e) =>
                  setCourierDraft({ ...courierDraft, vehicleType: e.target.value as VehicleType })
                }
              >
                <option value="car">{t(locale, 'vehicle_car')}</option>
                <option value="van">{t(locale, 'vehicle_van')}</option>
                <option value="motorcycle">{t(locale, 'vehicle_motorcycle')}</option>
                <option value="truck">{t(locale, 'vehicle_truck')}</option>
                <option value="bicycle">{t(locale, 'vehicle_bicycle')}</option>
              </select>
            </FormField>
            <FormField label={t(locale, 'vehiclePlateLabel')}>
              <input
                className={inputClass}
                dir="ltr"
                value={courierDraft.vehiclePlate}
                onChange={(e) => setCourierDraft({ ...courierDraft, vehiclePlate: e.target.value })}
              />
            </FormField>
            <FormField label={t(locale, 'nationalIdLabel')}>
              <input
                className={`${inputClass} font-mono`}
                dir="ltr"
                value={courierDraft.nationalId}
                onChange={(e) => setCourierDraft({ ...courierDraft, nationalId: e.target.value })}
              />
            </FormField>
            {editingCourier ? (
              <FormField label={t(locale, 'status')}>
                <select
                  className={inputClass}
                  value={courierDraft.status}
                  onChange={(e) =>
                    setCourierDraft({
                      ...courierDraft,
                      status: e.target.value as 'active' | 'inactive' | 'suspended',
                    })
                  }
                >
                  <option value="active">{t(locale, 'status_active')}</option>
                  <option value="inactive">{t(locale, 'status_inactive')}</option>
                  <option value="suspended">{t(locale, 'status_suspended')}</option>
                </select>
              </FormField>
            ) : null}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCourierModal(false)}
              className={secondaryBtnClass}
            >
              {t(locale, 'cancel')}
            </button>
            <button type="submit" className={primaryBtnClass}>
              {editingCourier ? t(locale, 'save') : t(locale, 'create')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Archive confirmation */}
      <Modal
        open={archiveTarget !== null}
        title={t(locale, 'archiveConfirmTitle')}
        onClose={() => setArchiveTarget(null)}
        closeLabel={t(locale, 'close')}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--sv-text-muted)]">{t(locale, 'archiveConfirmDesc')}</p>
          <p className="text-sm font-semibold text-[var(--sv-text)]">{archiveTarget?.label}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setArchiveTarget(null)}
              className={secondaryBtnClass}
            >
              {t(locale, 'cancel')}
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmArchive()}
              className={dangerBtnClass}
            >
              {t(locale, 'archive')}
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
