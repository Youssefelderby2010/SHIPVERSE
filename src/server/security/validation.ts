import { z } from 'zod';

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const codeRegex = /^[A-Za-z0-9_-]{2,32}$/;

export const emailSchema = z.string().trim().toLowerCase().email('Invalid email address').max(160);

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password is too long');

export const MIN_OWNER_PASSCODE_LENGTH = 16;

export const ownerSetupSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: passwordSchema,
  passcode: z
    .string()
    .trim()
    .transform((val) => (val === '' ? undefined : val))
    .pipe(
      z
        .string()
        .min(
          MIN_OWNER_PASSCODE_LENGTH,
          `Owner setup passcode must be at least ${MIN_OWNER_PASSCODE_LENGTH} characters`,
        )
        .max(256)
        .optional(),
    )
    .optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: passwordSchema,
});

export const resetOwnerPasswordSchema = z.object({
  email: emailSchema,
  passcode: z.string().trim().min(1, 'Setup passcode is required').max(256),
  newPassword: passwordSchema,
});

export const registerCompanySchema = z.object({
  companyNameAr: z.string().trim().min(2).max(140),
  companyNameEn: z.string().trim().max(140).optional().or(z.literal('')),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(60)
    .regex(slugRegex, 'Slug must contain lowercase letters, numbers, and hyphens only'),
  adminName: z.string().trim().min(2).max(120),
  adminEmail: emailSchema,
  adminPhone: z.string().trim().min(7).max(32),
  adminPassword: passwordSchema,
  countryCode: z.string().trim().toUpperCase().length(2).default('SA'),
  currencyCode: z.string().trim().toUpperCase().length(3).default('SAR'),
  city: z.string().trim().min(2).max(100),
  notes: z.string().trim().max(600).optional().or(z.literal('')),
});

export const createCompanyDirectSchema = z.object({
  nameAr: z.string().trim().min(2).max(140),
  nameEn: z.string().trim().max(140).optional().or(z.literal('')),
  slug: z.string().trim().toLowerCase().min(3).max(60).regex(slugRegex),
  email: emailSchema,
  phone: z.string().trim().min(7).max(32),
  countryCode: z.string().trim().toUpperCase().length(2).default('SA'),
  currencyCode: z.string().trim().toUpperCase().length(3).default('SAR'),
  timezone: z.string().trim().min(3).max(64).default('Asia/Riyadh'),
  hqCity: z.string().trim().min(2).max(100),
  adminName: z.string().trim().min(2).max(120),
  adminEmail: emailSchema,
  adminPassword: passwordSchema,
  planCode: z.enum(['starter', 'growth', 'enterprise', 'custom']).default('starter'),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  maxBranches: z.coerce.number().int().min(1).max(500).default(5),
  maxUsers: z.coerce.number().int().min(1).max(2000).default(20),
  maxCouriers: z.coerce.number().int().min(0).max(10000).default(50),
  initialStatus: z.enum(['trial', 'active']).optional(),
  endsAt: z.string().datetime().nullable().optional(),
});

export const updateTenantStatusSchema = z.object({
  status: z.enum(['active', 'suspended', 'archived']),
  reason: z.string().trim().max(400).optional(),
});

export const reviewRequestSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  rejectionReason: z.string().trim().max(400).optional(),
  planCode: z.enum(['starter', 'growth', 'enterprise', 'custom']).default('starter'),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  maxBranches: z.coerce.number().int().min(1).max(500).default(5),
  maxUsers: z.coerce.number().int().min(1).max(2000).default(20),
  maxCouriers: z.coerce.number().int().min(0).max(10000).default(50),
});

export const updateSubscriptionSchema = z.object({
  planCode: z.enum(['starter', 'growth', 'enterprise', 'custom']),
  status: z.enum(['trial', 'active', 'past_due', 'suspended', 'cancelled']),
  billingCycle: z.enum(['monthly', 'annual']),
  maxBranches: z.coerce.number().int().min(1).max(500),
  maxUsers: z.coerce.number().int().min(1).max(2000),
  maxCouriers: z.coerce.number().int().min(0).max(10000),
  endsAt: z.string().datetime().nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const updateTenantProfileSchema = z.object({
  nameAr: z.string().trim().min(2).max(140),
  nameEn: z.string().trim().max(140).nullable().optional(),
  phone: z.string().trim().min(7).max(32),
  city: z.string().trim().min(2).max(100).optional(),
  timezone: z.string().trim().min(3).max(64).optional(),
  currencyCode: z.string().trim().toUpperCase().length(3).optional(),
});

export const createBranchSchema = z.object({
  code: z.string().trim().toUpperCase().regex(codeRegex),
  nameAr: z.string().trim().min(2).max(140),
  nameEn: z.string().trim().max(140).optional().or(z.literal('')),
  city: z.string().trim().min(2).max(100),
  address: z.string().trim().max(260).optional().or(z.literal('')),
  phone: z.string().trim().max(32).optional().or(z.literal('')),
  isHeadquarters: z.boolean().optional(),
});

export const updateBranchSchema = z.object({
  nameAr: z.string().trim().min(2).max(140),
  nameEn: z.string().trim().max(140).nullable().optional(),
  city: z.string().trim().min(2).max(100),
  address: z.string().trim().max(260).nullable().optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export const createTenantUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: emailSchema,
  phone: z.string().trim().max(32).optional().or(z.literal('')),
  password: passwordSchema,
  branchId: z.string().trim().max(80).nullable().optional(),
  roleCode: z.enum(['company_admin', 'branch_manager', 'operations_staff', 'courier']),
  courierId: z.string().trim().max(80).nullable().optional(),
});

export const updateTenantUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(32).nullable().optional(),
  branchId: z.string().trim().max(80).nullable().optional(),
  status: z.enum(['active', 'suspended']).optional(),
  roleCode: z.enum(['company_admin', 'branch_manager', 'operations_staff', 'courier']).optional(),
  courierId: z.string().trim().max(80).nullable().optional(),
});

export const createCourierSchema = z.object({
  branchId: z.string().trim().min(3).max(80),
  code: z.string().trim().toUpperCase().regex(codeRegex),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(32),
  nationalId: z.string().trim().max(40).optional().or(z.literal('')),
  vehicleType: z.enum(['motorcycle', 'car', 'van', 'truck', 'bicycle']).default('car'),
  vehiclePlate: z.string().trim().max(40).optional().or(z.literal('')),
});

export const updateCourierSchema = z.object({
  branchId: z.string().trim().min(3).max(80),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(32),
  nationalId: z.string().trim().max(40).nullable().optional(),
  vehicleType: z.enum(['motorcycle', 'car', 'van', 'truck', 'bicycle']),
  vehiclePlate: z.string().trim().max(40).nullable().optional(),
  status: z.enum(['active', 'inactive', 'suspended']).optional(),
});

// ---------------------------------------------------------------------------
// Operations Schemas
// ---------------------------------------------------------------------------

export const createMerchantSchema = z.object({
  branchId: z.string().trim().max(80).nullable().optional(),
  code: z.string().trim().toUpperCase().regex(codeRegex),
  name: z.string().trim().min(2).max(140),
  contactName: z.string().trim().max(120).optional().or(z.literal('')),
  phone: z.string().trim().min(7).max(32),
  email: z.string().trim().toLowerCase().email().max(160).optional().or(z.literal('')),
  city: z.string().trim().min(2).max(100),
  address: z.string().trim().max(260).optional().or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

export const updateMerchantSchema = z.object({
  branchId: z.string().trim().max(80).nullable().optional(),
  name: z.string().trim().min(2).max(140),
  contactName: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().min(7).max(32),
  email: z.string().trim().toLowerCase().email().max(160).nullable().optional().or(z.literal('')),
  city: z.string().trim().min(2).max(100),
  address: z.string().trim().max(260).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export const createCustomerSchema = z.object({
  fullName: z.string().trim().min(2).max(140),
  phone: z.string().trim().min(7).max(32),
  email: z.string().trim().toLowerCase().email().max(160).optional().or(z.literal('')),
  city: z.string().trim().min(2).max(100),
  district: z.string().trim().max(100).optional().or(z.literal('')),
  address: z.string().trim().max(260).optional().or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

export const updateCustomerSchema = createCustomerSchema.partial().extend({
  fullName: z.string().trim().min(2).max(140),
  phone: z.string().trim().min(7).max(32),
  city: z.string().trim().min(2).max(100),
});

export const createPricingRuleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  originCity: z.string().trim().max(100).nullable().optional().or(z.literal('')),
  destinationCity: z.string().trim().max(100).nullable().optional().or(z.literal('')),
  isDefault: z.boolean().optional(),
  baseFeeCents: z.coerce.number().int().min(0).max(100_000_000),
  weightIncludedGrams: z.coerce.number().int().min(0).max(1_000_000).default(1000),
  extraKgFeeCents: z.coerce.number().int().min(0).max(10_000_000).default(0),
  codFeeCents: z.coerce.number().int().min(0).max(10_000_000).default(0),
  returnFeeCents: z.coerce.number().int().min(0).max(10_000_000).default(0),
});

export const updatePricingRuleSchema = createPricingRuleSchema.extend({
  status: z.enum(['active', 'inactive']).optional(),
});

export const pricingQuoteSchema = z.object({
  originCity: z.string().trim().min(1).max(100),
  destinationCity: z.string().trim().min(1).max(100),
  weightGrams: z.coerce.number().int().min(1).max(1_000_000).default(1000),
  paymentType: z.enum(['prepaid', 'cod']).default('cod'),
  codAmountCents: z.coerce.number().int().min(0).max(100_000_000).default(0),
});

export const createShipmentSchema = z.object({
  branchId: z.string().trim().min(3).max(80),
  merchantId: z.string().trim().max(80).nullable().optional().or(z.literal('')),
  customerId: z.string().trim().max(80).nullable().optional().or(z.literal('')),
  recipientName: z.string().trim().min(2).max(140),
  recipientPhone: z.string().trim().min(7).max(32),
  recipientCity: z.string().trim().min(2).max(100),
  recipientAddress: z.string().trim().min(3).max(300),
  originCity: z.string().trim().min(2).max(100),
  weightGrams: z.coerce.number().int().min(1).max(1_000_000).default(1000),
  pieces: z.coerce.number().int().min(1).max(500).default(1),
  paymentType: z.enum(['prepaid', 'cod']).default('cod'),
  codAmountCents: z.coerce.number().int().min(0).max(100_000_000).default(0),
  deliveryNotes: z.string().trim().max(500).optional().or(z.literal('')),
  externalRef: z.string().trim().max(80).optional().or(z.literal('')),
  assignedCourierId: z.string().trim().max(80).nullable().optional().or(z.literal('')),
});

export const assignShipmentSchema = z.object({
  courierId: z.string().trim().min(3).max(80),
  note: z.string().trim().max(300).optional(),
});

export const bulkDistributeShipmentsSchema = z.object({
  shipmentIds: z.array(z.string().trim().min(3).max(80)).min(1).max(100),
  courierIds: z.array(z.string().trim().min(3).max(80)).min(1).max(50),
  strategy: z.enum(['round_robin', 'least_loaded']).default('least_loaded'),
});

export const transitionShipmentSchema = z.object({
  toStatus: z.enum([
    'created',
    'confirmed',
    'picked_up',
    'in_transit',
    'out_for_delivery',
    'delivered',
    'delivery_failed',
    'return_requested',
    'returned',
    'cancelled',
  ]),
  note: z.string().trim().max(400).optional(),
  failureReason: z.string().trim().max(300).optional(),
  locationCity: z.string().trim().max(100).optional(),
  recordCollection: z.boolean().optional(),
  paymentMethod: z.enum(['cash', 'card', 'bank_transfer']).optional(),
});

export const recordCollectionSchema = z.object({
  shipmentId: z.string().trim().min(3).max(80),
  paymentMethod: z.enum(['cash', 'card', 'bank_transfer']).default('cash'),
  notes: z.string().trim().max(400).optional(),
});

export const createSettlementSchema = z.object({
  courierId: z.string().trim().min(3).max(80),
  collectionIds: z.array(z.string().trim().min(3).max(80)).min(1).max(200).optional(),
  notes: z.string().trim().max(400).optional(),
});

export const createReturnSchema = z.object({
  shipmentId: z.string().trim().min(3).max(80),
  reason: z.string().trim().min(3).max(300),
  notes: z.string().trim().max(500).optional(),
});

export const updateReturnStatusSchema = z.object({
  status: z.enum(['approved', 'picked_up', 'received_at_branch', 'completed', 'rejected']),
  notes: z.string().trim().max(500).optional(),
});

export const createComplaintSchema = z.object({
  shipmentId: z.string().trim().max(80).nullable().optional().or(z.literal('')),
  customerId: z.string().trim().max(80).nullable().optional().or(z.literal('')),
  merchantId: z.string().trim().max(80).nullable().optional().or(z.literal('')),
  branchId: z.string().trim().max(80).nullable().optional().or(z.literal('')),
  category: z
    .enum(['delay', 'damage', 'missing_item', 'wrong_amount', 'courier_behavior', 'other'])
    .default('other'),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  subject: z.string().trim().min(3).max(160),
  description: z.string().trim().min(5).max(1200),
});

export const updateComplaintSchema = z.object({
  status: z.enum(['open', 'investigating', 'resolved', 'closed']),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  assignedTo: z.string().trim().max(80).nullable().optional(),
  resolutionNotes: z.string().trim().max(1000).nullable().optional(),
});

export function parseLimitOffset(url: URL, defaultLimit = 50, maxLimit = 100) {
  const rawLimit = Number(url.searchParams.get('limit') ?? defaultLimit);
  const rawOffset = Number(url.searchParams.get('offset') ?? 0);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(maxLimit, Math.trunc(rawLimit)))
    : defaultLimit;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;
  return { limit, offset };
}
