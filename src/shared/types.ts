export type Locale = 'ar' | 'en';

export type TenantStatus = 'active' | 'suspended' | 'pending_review' | 'archived';
export type BranchStatus = 'active' | 'inactive' | 'archived';
export type UserStatus = 'active' | 'invited' | 'suspended' | 'archived';
export type CourierStatus = 'active' | 'inactive' | 'suspended' | 'archived';
export type VehicleType = 'motorcycle' | 'car' | 'van' | 'truck' | 'bicycle';
export type RegistrationStatus = 'pending_review' | 'approved' | 'rejected';
export type SubscriptionPlan = 'starter' | 'growth' | 'enterprise' | 'custom';
export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
export type BillingCycle = 'monthly' | 'annual';
export type PlatformRole = 'platform_owner' | 'platform_admin' | 'platform_auditor';
export type TenantRoleCode = 'company_admin' | 'branch_manager' | 'operations_staff' | 'courier';

export type ShipmentStatus =
  | 'created'
  | 'confirmed'
  | 'picked_up'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'delivery_failed'
  | 'return_requested'
  | 'returned'
  | 'cancelled';

export type ShipmentPaymentType = 'prepaid' | 'cod';
export type CollectionPaymentMethod = 'cash' | 'card' | 'bank_transfer';
export type CollectionStatus = 'collected' | 'settled' | 'disputed';
export type SettlementStatus = 'settled' | 'cancelled';
export type ReturnStatus =
  'requested' | 'approved' | 'picked_up' | 'received_at_branch' | 'completed' | 'rejected';
export type ComplaintCategory =
  'delay' | 'damage' | 'missing_item' | 'wrong_amount' | 'courier_behavior' | 'other';
export type ComplaintPriority = 'low' | 'normal' | 'high' | 'urgent';
export type ComplaintStatus = 'open' | 'investigating' | 'resolved' | 'closed';

/**
 * Authoritative Shipment State Machine transitions (enforced server-side).
 */
export const SHIPMENT_TRANSITIONS: Record<ShipmentStatus, readonly ShipmentStatus[]> = {
  created: ['confirmed', 'picked_up', 'cancelled'],
  confirmed: ['picked_up', 'cancelled'],
  picked_up: ['in_transit', 'out_for_delivery', 'delivery_failed', 'return_requested'],
  in_transit: ['out_for_delivery', 'delivery_failed', 'return_requested'],
  out_for_delivery: ['delivered', 'delivery_failed', 'return_requested'],
  delivery_failed: ['out_for_delivery', 'return_requested', 'cancelled'],
  return_requested: ['returned'],
  delivered: [],
  returned: [],
  cancelled: [],
};

/**
 * Transitions allowed for a logged-in courier account on their own assigned shipments only.
 */
export const COURIER_ALLOWED_SHIPMENT_TRANSITIONS: readonly ShipmentStatus[] = [
  'picked_up',
  'out_for_delivery',
  'delivered',
  'delivery_failed',
  'return_requested',
];

export const RETURN_TRANSITIONS: Record<ReturnStatus, readonly ReturnStatus[]> = {
  requested: ['approved', 'rejected'],
  approved: ['picked_up', 'rejected'],
  picked_up: ['received_at_branch'],
  received_at_branch: ['completed'],
  completed: [],
  rejected: [],
};

export const COMPLAINT_TRANSITIONS: Record<ComplaintStatus, readonly ComplaintStatus[]> = {
  open: ['investigating', 'resolved', 'closed'],
  investigating: ['resolved', 'closed'],
  resolved: ['closed', 'investigating'],
  closed: [],
};

export interface RegionPreset {
  countryCode: string;
  currencyCode: string;
  timezone: string;
  nameAr: string;
  nameEn: string;
  defaultCityAr: string;
  defaultCityEn: string;
  secondaryCityAr: string;
  secondaryCityEn: string;
  phonePlaceholder: string;
  intlLocale: string;
  regionGroup: 'egypt' | 'gulf';
}

export const SUPPORTED_REGIONS: readonly RegionPreset[] = [
  {
    countryCode: 'EG',
    currencyCode: 'EGP',
    timezone: 'Africa/Cairo',
    nameAr: 'مصر',
    nameEn: 'Egypt',
    defaultCityAr: 'القاهرة',
    defaultCityEn: 'Cairo',
    secondaryCityAr: 'الإسكندرية',
    secondaryCityEn: 'Alexandria',
    phonePlaceholder: '01012345678',
    intlLocale: 'ar-EG-u-nu-latn',
    regionGroup: 'egypt',
  },
  {
    countryCode: 'SA',
    currencyCode: 'SAR',
    timezone: 'Asia/Riyadh',
    nameAr: 'السعودية',
    nameEn: 'Saudi Arabia',
    defaultCityAr: 'الرياض',
    defaultCityEn: 'Riyadh',
    secondaryCityAr: 'جدة',
    secondaryCityEn: 'Jeddah',
    phonePlaceholder: '0501234567',
    intlLocale: 'ar-SA-u-nu-latn',
    regionGroup: 'gulf',
  },
  {
    countryCode: 'AE',
    currencyCode: 'AED',
    timezone: 'Asia/Dubai',
    nameAr: 'الإمارات',
    nameEn: 'United Arab Emirates',
    defaultCityAr: 'دبي',
    defaultCityEn: 'Dubai',
    secondaryCityAr: 'أبوظبي',
    secondaryCityEn: 'Abu Dhabi',
    phonePlaceholder: '0501234567',
    intlLocale: 'ar-AE-u-nu-latn',
    regionGroup: 'gulf',
  },
  {
    countryCode: 'KW',
    currencyCode: 'KWD',
    timezone: 'Asia/Kuwait',
    nameAr: 'الكويت',
    nameEn: 'Kuwait',
    defaultCityAr: 'الكويت',
    defaultCityEn: 'Kuwait City',
    secondaryCityAr: 'حولي',
    secondaryCityEn: 'Hawalli',
    phonePlaceholder: '50123456',
    intlLocale: 'ar-KW-u-nu-latn',
    regionGroup: 'gulf',
  },
  {
    countryCode: 'QA',
    currencyCode: 'QAR',
    timezone: 'Asia/Qatar',
    nameAr: 'قطر',
    nameEn: 'Qatar',
    defaultCityAr: 'الدوحة',
    defaultCityEn: 'Doha',
    secondaryCityAr: 'الريان',
    secondaryCityEn: 'Al Rayyan',
    phonePlaceholder: '50123456',
    intlLocale: 'ar-QA-u-nu-latn',
    regionGroup: 'gulf',
  },
  {
    countryCode: 'BH',
    currencyCode: 'BHD',
    timezone: 'Asia/Bahrain',
    nameAr: 'البحرين',
    nameEn: 'Bahrain',
    defaultCityAr: 'المنامة',
    defaultCityEn: 'Manama',
    secondaryCityAr: 'المحرق',
    secondaryCityEn: 'Muharraq',
    phonePlaceholder: '36123456',
    intlLocale: 'ar-BH-u-nu-latn',
    regionGroup: 'gulf',
  },
  {
    countryCode: 'OM',
    currencyCode: 'OMR',
    timezone: 'Asia/Muscat',
    nameAr: 'عُمان',
    nameEn: 'Oman',
    defaultCityAr: 'مسقط',
    defaultCityEn: 'Muscat',
    secondaryCityAr: 'صلالة',
    secondaryCityEn: 'Salalah',
    phonePlaceholder: '91234567',
    intlLocale: 'ar-OM-u-nu-latn',
    regionGroup: 'gulf',
  },
] as const;

export function getRegionByCountry(countryCode?: string | null): RegionPreset | null {
  if (!countryCode) return null;
  const code = countryCode.trim().toUpperCase();
  return SUPPORTED_REGIONS.find((r) => r.countryCode === code) ?? null;
}

export function getRegionByCurrency(currencyCode?: string | null): RegionPreset | null {
  if (!currencyCode) return null;
  const code = currencyCode.trim().toUpperCase();
  return SUPPORTED_REGIONS.find((r) => r.currencyCode === code) ?? null;
}

export function resolveTimezoneForCountry(countryCode?: string | null): string {
  return getRegionByCountry(countryCode)?.timezone ?? 'Africa/Cairo';
}

/** Format integer minor units (piastres/halalas/cents) safely with zero float rounding drift. */
export function formatMinorUnits(
  cents: number,
  currencyCode = 'EGP',
  locale: Locale = 'ar',
): string {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0;
  const amount = safe / 100;
  const activeCurrency = (currencyCode || 'EGP').toUpperCase();
  const intlLocale =
    locale === 'ar'
      ? (getRegionByCurrency(activeCurrency)?.intlLocale ?? 'ar-u-nu-latn')
      : 'en-US';
  try {
    return new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency: activeCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${activeCurrency}`;
  }
}

export interface BootstrapStatus {
  ownerInitialized: boolean;
  passcodeRequired: boolean;
  setupAllowed: boolean;
}

export interface SessionUserInfo {
  subjectType: 'platform' | 'tenant';
  id: string;
  email: string;
  fullName: string;
  role: string;
  isPrimaryOwner?: boolean;
  tenantId: string | null;
  branchId?: string | null;
  courierId?: string | null;
  tenantNameAr?: string | null;
  tenantNameEn?: string | null;
  tenantSlug?: string | null;
  tenantStatus?: TenantStatus | null;
  currencyCode?: string | null;
  permissions: string[];
  expiresAt: string;
}

export interface PlatformOverview {
  totalTenants: number;
  activeTenants: number;
  suspendedTenants: number;
  pendingRequests: number;
  totalBranches: number;
  totalUsers: number;
  totalCouriers: number;
  totalShipments: number;
  recentAuditCount: number;
}

export interface TenantSubscriptionDTO {
  id: string;
  tenantId: string;
  tenantNameAr?: string;
  tenantSlug?: string;
  tenantStatus?: TenantStatus;
  planCode: SubscriptionPlan;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  maxBranches: number;
  maxUsers: number;
  maxCouriers: number;
  startsAt: string;
  endsAt: string | null;
  isExpired?: boolean;
  notes: string | null;
  updatedAt: string;
}

export interface TenantSummaryDTO {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string | null;
  email: string;
  phone: string;
  countryCode: string;
  currencyCode: string;
  timezone: string;
  status: TenantStatus;
  branchCount: number;
  userCount: number;
  courierCount: number;
  subscription: TenantSubscriptionDTO | null;
  createdAt: string;
  updatedAt: string;
}

export interface RegistrationRequestDTO {
  id: string;
  companyNameAr: string;
  companyNameEn: string | null;
  slug: string;
  adminName: string;
  adminEmail: string;
  adminPhone: string;
  countryCode: string;
  currencyCode: string;
  city: string;
  notes: string | null;
  status: RegistrationStatus;
  rejectionReason: string | null;
  reviewedAt: string | null;
  approvedTenantId: string | null;
  createdAt: string;
}

export interface TenantOverview {
  tenant: {
    id: string;
    slug: string;
    nameAr: string;
    nameEn: string | null;
    email: string;
    phone: string;
    countryCode: string;
    currencyCode: string;
    timezone: string;
    status: TenantStatus;
  };
  subscription: {
    planCode: SubscriptionPlan;
    status: SubscriptionStatus;
    billingCycle: BillingCycle;
    maxBranches: number;
    maxUsers: number;
    maxCouriers: number;
    endsAt: string | null;
    isExpired?: boolean;
  } | null;
  counts: {
    branches: number;
    users: number;
    couriers: number;
    auditLogs: number;
    shipments?: number;
    deliveredShipments?: number;
    merchants?: number;
    openComplaints?: number;
    unreadNotifications?: number;
  };
}

export interface BranchDTO {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  city: string;
  address: string | null;
  phone: string | null;
  isHeadquarters: boolean;
  status: BranchStatus;
  courierCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TenantUserDTO {
  id: string;
  branchId: string | null;
  branchNameAr: string | null;
  linkedCourierId?: string | null;
  linkedCourierName?: string | null;
  email: string;
  fullName: string;
  phone: string | null;
  status: UserStatus;
  roleCodes: string[];
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoleDTO {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  scope: 'platform' | 'tenant';
  permissions: string[];
}

export interface CourierDTO {
  id: string;
  branchId: string;
  branchNameAr: string | null;
  linkedUserId?: string | null;
  linkedUserEmail?: string | null;
  code: string;
  fullName: string;
  phone: string;
  nationalId: string | null;
  vehicleType: VehicleType;
  vehiclePlate: string | null;
  status: CourierStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogDTO {
  id: string;
  tenantId: string | null;
  tenantNameAr: string | null;
  actorType: 'platform' | 'tenant' | 'system';
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: 'success' | 'denied' | 'failure';
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Operations DTOs (Phase 02–05 Full Development)
// ---------------------------------------------------------------------------

export interface MerchantDTO {
  id: string;
  branchId: string | null;
  branchNameAr: string | null;
  code: string;
  name: string;
  contactName: string | null;
  phone: string;
  email: string | null;
  city: string;
  address: string | null;
  notes: string | null;
  status: 'active' | 'inactive' | 'archived';
  shipmentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerDTO {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  city: string;
  district: string | null;
  address: string | null;
  notes: string | null;
  status: 'active' | 'archived';
  shipmentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PricingRuleDTO {
  id: string;
  name: string;
  originCity: string | null;
  destinationCity: string | null;
  isDefault: boolean;
  baseFeeCents: number;
  weightIncludedGrams: number;
  extraKgFeeCents: number;
  codFeeCents: number;
  returnFeeCents: number;
  currencyCode: string;
  status: 'active' | 'inactive' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface PricingQuoteDTO {
  pricingRuleId: string | null;
  pricingRuleName: string | null;
  currencyCode: string;
  deliveryFeeCents: number;
  codFeeCents: number;
  returnFeeCents: number;
  codAmountCents: number;
  totalDueCents: number;
}

export interface ShipmentDTO {
  id: string;
  trackingNumber: string;
  branchId: string;
  branchNameAr: string | null;
  merchantId: string | null;
  merchantName: string | null;
  customerId: string | null;
  assignedCourierId: string | null;
  assignedCourierName: string | null;
  pricingRuleId: string | null;
  recipientName: string;
  recipientPhone: string;
  recipientCity: string;
  recipientAddress: string;
  originCity: string;
  weightGrams: number;
  pieces: number;
  paymentType: ShipmentPaymentType;
  currencyCode: string;
  deliveryFeeCents: number;
  codAmountCents: number;
  codFeeCents: number;
  returnFeeCents: number;
  totalDueCents: number;
  status: ShipmentStatus;
  failureReason: string | null;
  deliveryNotes: string | null;
  externalRef: string | null;
  hasCollection: boolean;
  collectionStatus: CollectionStatus | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShipmentEventDTO {
  id: string;
  shipmentId: string;
  eventType: string;
  statusFrom: string | null;
  statusTo: string | null;
  locationCity: string | null;
  actorType: 'platform' | 'tenant' | 'courier' | 'system';
  actorName: string | null;
  note: string | null;
  isPublic: boolean;
  createdAt: string;
}

export interface PublicTrackingDTO {
  trackingNumber: string;
  companyNameAr: string;
  companyNameEn: string | null;
  status: ShipmentStatus;
  originCity: string;
  recipientCity: string;
  pieces: number;
  paymentType: ShipmentPaymentType;
  createdAt: string;
  updatedAt: string;
  deliveredAt: string | null;
  events: Array<{
    statusTo: string | null;
    eventType: string;
    locationCity: string | null;
    note: string | null;
    createdAt: string;
  }>;
}

export interface CollectionDTO {
  id: string;
  branchId: string;
  branchNameAr: string | null;
  shipmentId: string;
  trackingNumber: string;
  courierId: string;
  courierName: string;
  settlementId: string | null;
  currencyCode: string;
  codAmountCents: number;
  deliveryFeeCents: number;
  totalCollectedCents: number;
  paymentMethod: CollectionPaymentMethod;
  status: CollectionStatus;
  notes: string | null;
  collectedAt: string;
  settledAt: string | null;
  createdAt: string;
}

export interface CourierBalanceDTO {
  courierId: string;
  courierCode: string;
  courierName: string;
  branchNameAr: string | null;
  unsettledCount: number;
  unsettledCodCents: number;
  unsettledFeeCents: number;
  unsettledTotalCents: number;
  settledTotalCents: number;
  currencyCode: string;
}

export interface CourierSettlementDTO {
  id: string;
  branchId: string | null;
  courierId: string;
  courierName: string;
  referenceCode: string;
  currencyCode: string;
  collectionsCount: number;
  totalCodCents: number;
  totalFeeCents: number;
  netAmountCents: number;
  status: SettlementStatus;
  notes: string | null;
  settledAt: string;
  createdAt: string;
}

export interface ShipmentReturnDTO {
  id: string;
  branchId: string;
  branchNameAr: string | null;
  shipmentId: string;
  trackingNumber: string;
  courierId: string | null;
  courierName: string | null;
  reason: string;
  status: ReturnStatus;
  returnFeeCents: number;
  currencyCode: string;
  notes: string | null;
  requestedAt: string;
  completedAt: string | null;
  updatedAt: string;
}

export interface ComplaintDTO {
  id: string;
  branchId: string | null;
  branchNameAr: string | null;
  ticketCode: string;
  shipmentId: string | null;
  trackingNumber: string | null;
  customerId: string | null;
  merchantId: string | null;
  category: ComplaintCategory;
  priority: ComplaintPriority;
  subject: string;
  description: string;
  status: ComplaintStatus;
  assignedTo: string | null;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDTO {
  id: string;
  userId: string | null;
  courierId: string | null;
  type: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface ReportsSummaryDTO {
  currencyCode: string;
  totals: {
    shipments: number;
    delivered: number;
    inProgress: number;
    failed: number;
    returned: number;
    cancelled: number;
    deliveryRatePct: number;
    codVolumeCents: number;
    deliveryFeesCents: number;
    collectedCents: number;
    unsettledCents: number;
    settledCents: number;
    openComplaints: number;
    pendingReturns: number;
  };
  byStatus: Array<{ status: ShipmentStatus; count: number }>;
  byBranch: Array<{
    branchId: string;
    branchNameAr: string;
    totalShipments: number;
    deliveredShipments: number;
    failedShipments: number;
    codCents: number;
    feesCents: number;
  }>;
  byCourier: Array<{
    courierId: string;
    courierName: string;
    assignedShipments: number;
    deliveredShipments: number;
    failedShipments: number;
    unsettledCents: number;
    settledCents: number;
  }>;
  dailyVolume: Array<{ date: string; created: number; delivered: number }>;
}
