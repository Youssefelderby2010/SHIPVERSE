-- SHIPVERSE Migration 0002: Phase B Platform Owner, Onboarding, Subscriptions, RBAC & Auth Protection
-- Rules: No DROP TABLE, no fake business/company/user/courier/shipment data.
-- Only static system role & permission definitions are registered via INSERT OR IGNORE.

CREATE TABLE IF NOT EXISTS platform_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'platform_owner'
    CHECK (role IN ('platform_owner', 'platform_admin', 'platform_auditor')),
  is_primary_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_primary_owner IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'archived')),
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS tenant_registration_requests (
  id TEXT PRIMARY KEY,
  company_name_ar TEXT NOT NULL,
  company_name_en TEXT,
  slug TEXT NOT NULL,
  admin_name TEXT NOT NULL,
  admin_email TEXT NOT NULL,
  admin_phone TEXT NOT NULL,
  admin_password_hash TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'SA',
  currency_code TEXT NOT NULL DEFAULT 'SAR',
  city TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'approved', 'rejected')),
  rejection_reason TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  approved_tenant_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (reviewed_by) REFERENCES platform_users(id) ON DELETE SET NULL,
  FOREIGN KEY (approved_tenant_id) REFERENCES tenants(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tenant_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE,
  plan_code TEXT NOT NULL DEFAULT 'starter'
    CHECK (plan_code IN ('starter', 'growth', 'enterprise', 'custom')),
  status TEXT NOT NULL DEFAULT 'trial'
    CHECK (status IN ('trial', 'active', 'past_due', 'suspended', 'cancelled')),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly'
    CHECK (billing_cycle IN ('monthly', 'annual')),
  max_branches INTEGER NOT NULL DEFAULT 5 CHECK (max_branches >= 1),
  max_users INTEGER NOT NULL DEFAULT 20 CHECK (max_users >= 1),
  max_couriers INTEGER NOT NULL DEFAULT 50 CHECK (max_couriers >= 0),
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  notes TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by) REFERENCES platform_users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  code TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('platform', 'tenant')),
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE (scope, code)
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('platform', 'tenant')),
  module TEXT NOT NULL,
  description_ar TEXT NOT NULL,
  description_en TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL,
  permission_id TEXT NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_roles (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  assigned_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, user_id, role_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auth_attempts (
  id TEXT PRIMARY KEY,
  identifier_hash TEXT NOT NULL,
  ip_address TEXT,
  attempt_type TEXT NOT NULL CHECK (attempt_type IN ('tenant_login', 'platform_login', 'owner_setup')),
  success INTEGER NOT NULL DEFAULT 0 CHECK (success IN (0, 1)),
  created_at TEXT NOT NULL
);

-- Static System Roles (catalog metadata only, zero business/tenant/user records)
INSERT OR IGNORE INTO roles (id, tenant_id, code, name_ar, name_en, scope, is_system, created_at, updated_at)
VALUES
  ('role_platform_owner', NULL, 'platform_owner', 'مالك المنصة', 'Platform Owner', 'platform', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('role_platform_admin', NULL, 'platform_admin', 'مدير المنصة', 'Platform Admin', 'platform', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('role_platform_auditor', NULL, 'platform_auditor', 'مدقق المنصة', 'Platform Auditor', 'platform', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('role_company_admin', NULL, 'company_admin', 'مدير الشركة', 'Company Admin', 'tenant', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('role_branch_manager', NULL, 'branch_manager', 'مدير فرع', 'Branch Manager', 'tenant', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('role_operations_staff', NULL, 'operations_staff', 'موظف عمليات', 'Operations Staff', 'tenant', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

-- Static System Permissions
INSERT OR IGNORE INTO permissions (id, code, scope, module, description_ar, description_en, created_at)
VALUES
  ('perm_p_tenants_read', 'platform.tenants.read', 'platform', 'tenants', 'عرض شركات الشحن', 'View tenant companies', '2026-01-01T00:00:00.000Z'),
  ('perm_p_tenants_write', 'platform.tenants.write', 'platform', 'tenants', 'إنشاء وتعديل وإيقاف الشركات', 'Create, update, and suspend tenant companies', '2026-01-01T00:00:00.000Z'),
  ('perm_p_requests_read', 'platform.requests.read', 'platform', 'requests', 'عرض طلبات تسجيل الشركات', 'View company registration requests', '2026-01-01T00:00:00.000Z'),
  ('perm_p_requests_review', 'platform.requests.review', 'platform', 'requests', 'اعتماد ورفض طلبات التسجيل', 'Approve or reject registration requests', '2026-01-01T00:00:00.000Z'),
  ('perm_p_subs_read', 'platform.subscriptions.read', 'platform', 'subscriptions', 'عرض اشتراكات الشركات', 'View tenant subscriptions', '2026-01-01T00:00:00.000Z'),
  ('perm_p_subs_write', 'platform.subscriptions.write', 'platform', 'subscriptions', 'تعديل اشتراكات الشركات', 'Update tenant subscriptions', '2026-01-01T00:00:00.000Z'),
  ('perm_p_audit_read', 'platform.audit.read', 'platform', 'audit', 'عرض سجل التدقيق العام', 'View platform audit logs', '2026-01-01T00:00:00.000Z'),
  ('perm_p_owners_manage', 'platform.owners.manage', 'platform', 'platform_users', 'إدارة مسؤولي المنصة', 'Manage platform administrators', '2026-01-01T00:00:00.000Z'),
  ('perm_t_profile_read', 'tenant.profile.read', 'tenant', 'profile', 'عرض بيانات الشركة', 'View company profile', '2026-01-01T00:00:00.000Z'),
  ('perm_t_profile_write', 'tenant.profile.write', 'tenant', 'profile', 'تعديل بيانات الشركة', 'Update company profile', '2026-01-01T00:00:00.000Z'),
  ('perm_t_branches_read', 'branches.read', 'tenant', 'branches', 'عرض الفروع', 'View branches', '2026-01-01T00:00:00.000Z'),
  ('perm_t_branches_write', 'branches.write', 'tenant', 'branches', 'إضافة وتعديل وأرشفة الفروع', 'Create, update, and archive branches', '2026-01-01T00:00:00.000Z'),
  ('perm_t_users_read', 'users.read', 'tenant', 'users', 'عرض موظفي الشركة', 'View company staff users', '2026-01-01T00:00:00.000Z'),
  ('perm_t_users_write', 'users.write', 'tenant', 'users', 'إضافة وتعديل موظفي الشركة والصلاحيات', 'Manage company staff users and roles', '2026-01-01T00:00:00.000Z'),
  ('perm_t_couriers_read', 'couriers.read', 'tenant', 'couriers', 'عرض المندوبين', 'View couriers', '2026-01-01T00:00:00.000Z'),
  ('perm_t_couriers_write', 'couriers.write', 'tenant', 'couriers', 'إضافة وتعديل وأرشفة المندوبين', 'Create, update, and archive couriers', '2026-01-01T00:00:00.000Z'),
  ('perm_t_audit_read', 'audit.read', 'tenant', 'audit', 'عرض سجل تدقيق الشركة', 'View company audit logs', '2026-01-01T00:00:00.000Z');

-- Static Role-Permission Mappings
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
VALUES
  -- Platform Owner: all platform permissions
  ('role_platform_owner', 'perm_p_tenants_read'),
  ('role_platform_owner', 'perm_p_tenants_write'),
  ('role_platform_owner', 'perm_p_requests_read'),
  ('role_platform_owner', 'perm_p_requests_review'),
  ('role_platform_owner', 'perm_p_subs_read'),
  ('role_platform_owner', 'perm_p_subs_write'),
  ('role_platform_owner', 'perm_p_audit_read'),
  ('role_platform_owner', 'perm_p_owners_manage'),
  -- Platform Admin: all except managing owners
  ('role_platform_admin', 'perm_p_tenants_read'),
  ('role_platform_admin', 'perm_p_tenants_write'),
  ('role_platform_admin', 'perm_p_requests_read'),
  ('role_platform_admin', 'perm_p_requests_review'),
  ('role_platform_admin', 'perm_p_subs_read'),
  ('role_platform_admin', 'perm_p_subs_write'),
  ('role_platform_admin', 'perm_p_audit_read'),
  -- Platform Auditor: read-only
  ('role_platform_auditor', 'perm_p_tenants_read'),
  ('role_platform_auditor', 'perm_p_requests_read'),
  ('role_platform_auditor', 'perm_p_subs_read'),
  ('role_platform_auditor', 'perm_p_audit_read'),
  -- Company Admin: full tenant-scoped access
  ('role_company_admin', 'perm_t_profile_read'),
  ('role_company_admin', 'perm_t_profile_write'),
  ('role_company_admin', 'perm_t_branches_read'),
  ('role_company_admin', 'perm_t_branches_write'),
  ('role_company_admin', 'perm_t_users_read'),
  ('role_company_admin', 'perm_t_users_write'),
  ('role_company_admin', 'perm_t_couriers_read'),
  ('role_company_admin', 'perm_t_couriers_write'),
  ('role_company_admin', 'perm_t_audit_read'),
  -- Branch Manager: branches read, users read, couriers read/write
  ('role_branch_manager', 'perm_t_profile_read'),
  ('role_branch_manager', 'perm_t_branches_read'),
  ('role_branch_manager', 'perm_t_users_read'),
  ('role_branch_manager', 'perm_t_couriers_read'),
  ('role_branch_manager', 'perm_t_couriers_write'),
  -- Operations Staff: read-only operational directory
  ('role_operations_staff', 'perm_t_profile_read'),
  ('role_operations_staff', 'perm_t_branches_read'),
  ('role_operations_staff', 'perm_t_couriers_read');
