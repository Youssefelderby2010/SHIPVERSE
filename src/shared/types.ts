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
export type TenantRoleCode = 'company_admin' | 'branch_manager' | 'operations_staff';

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
  tenantNameAr?: string | null;
  tenantNameEn?: string | null;
  tenantSlug?: string | null;
  tenantStatus?: TenantStatus | null;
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
  } | null;
  counts: {
    branches: number;
    users: number;
    couriers: number;
    auditLogs: number;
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
