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
  city: z.string().trim().max(100).optional(),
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
  roleCode: z.enum(['company_admin', 'branch_manager', 'operations_staff']),
});

export const updateTenantUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(32).nullable().optional(),
  branchId: z.string().trim().max(80).nullable().optional(),
  status: z.enum(['active', 'suspended']).optional(),
  roleCode: z.enum(['company_admin', 'branch_manager', 'operations_staff']).optional(),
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

export function parseLimitOffset(url: URL, defaultLimit = 50, maxLimit = 100) {
  const rawLimit = Number(url.searchParams.get('limit') ?? defaultLimit);
  const rawOffset = Number(url.searchParams.get('offset') ?? 0);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(maxLimit, Math.trunc(rawLimit)))
    : defaultLimit;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;
  return { limit, offset };
}
