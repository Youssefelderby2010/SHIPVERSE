-- SHIPVERSE Migration 0004: Full Operations Core Schema
-- Rules: Strictly additive, NO DROP TABLE, NO modification to 0001-0003,
-- zero fake/mock business rows, strict composite Foreign Keys for tenant isolation.
-- Monetary amounts are stored strictly as INTEGER minor units (e.g. halalas/cents).
-- Compatible with SQLite and Cloudflare D1.

-- 1. Link table between tenant user accounts (role='courier') and courier profiles
CREATE TABLE IF NOT EXISTS courier_user_links (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  courier_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, courier_id),
  UNIQUE (tenant_id, user_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE
);

-- 2. Merchants (Shipping clients / stores)
CREATE TABLE IF NOT EXISTS merchants (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  branch_id TEXT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  contact_name TEXT,
  phone TEXT NOT NULL,
  email TEXT,
  city TEXT NOT NULL,
  address TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);

-- 3. Customers (Recipients)
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  city TEXT NOT NULL,
  district TEXT,
  address TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, id)
);

-- 4. Shipment Pricing Rules (minor units: integer cents/halalas)
CREATE TABLE IF NOT EXISTS pricing_rules (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  origin_city TEXT,
  destination_city TEXT,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  base_fee_cents INTEGER NOT NULL CHECK (base_fee_cents >= 0),
  weight_included_grams INTEGER NOT NULL DEFAULT 1000 CHECK (weight_included_grams >= 0),
  extra_kg_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (extra_kg_fee_cents >= 0),
  cod_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (cod_fee_cents >= 0),
  return_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (return_fee_cents >= 0),
  currency_code TEXT NOT NULL DEFAULT 'SAR',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, id)
);

-- 5. Shipments (core operational entity with server-side financial snapshot)
CREATE TABLE IF NOT EXISTS shipments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  tracking_number TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  merchant_id TEXT,
  customer_id TEXT,
  assigned_courier_id TEXT,
  pricing_rule_id TEXT,
  recipient_name TEXT NOT NULL,
  recipient_phone TEXT NOT NULL,
  recipient_city TEXT NOT NULL,
  recipient_address TEXT NOT NULL,
  origin_city TEXT NOT NULL,
  weight_grams INTEGER NOT NULL DEFAULT 1000 CHECK (weight_grams > 0 AND weight_grams <= 1000000),
  pieces INTEGER NOT NULL DEFAULT 1 CHECK (pieces >= 1 AND pieces <= 500),
  payment_type TEXT NOT NULL DEFAULT 'cod' CHECK (payment_type IN ('prepaid', 'cod')),
  currency_code TEXT NOT NULL DEFAULT 'SAR',
  delivery_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_cents >= 0),
  cod_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (cod_amount_cents >= 0),
  cod_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (cod_fee_cents >= 0),
  return_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (return_fee_cents >= 0),
  total_due_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_due_cents >= 0),
  status TEXT NOT NULL DEFAULT 'created' CHECK (
    status IN (
      'created',
      'confirmed',
      'picked_up',
      'in_transit',
      'out_for_delivery',
      'delivered',
      'delivery_failed',
      'return_requested',
      'returned',
      'cancelled'
    )
  ),
  failure_reason TEXT,
  delivery_notes TEXT,
  external_ref TEXT,
  created_by TEXT,
  assigned_at TEXT,
  picked_up_at TEXT,
  delivered_at TEXT,
  cancelled_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, merchant_id) REFERENCES merchants(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_courier_id) REFERENCES couriers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, pricing_rule_id) REFERENCES pricing_rules(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, tracking_number),
  UNIQUE (tracking_number),
  UNIQUE (tenant_id, id)
);

-- 6. Immutable Shipment Tracking Timeline
CREATE TABLE IF NOT EXISTS shipment_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  shipment_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  status_from TEXT,
  status_to TEXT,
  location_city TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('platform', 'tenant', 'courier', 'system')),
  actor_id TEXT,
  actor_name TEXT,
  note TEXT,
  is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0, 1)),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, shipment_id) REFERENCES shipments(tenant_id, id) ON DELETE CASCADE
);

-- 7. Courier Settlements (remittance / payout batches)
CREATE TABLE IF NOT EXISTS courier_settlements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  branch_id TEXT,
  courier_id TEXT NOT NULL,
  reference_code TEXT NOT NULL,
  currency_code TEXT NOT NULL DEFAULT 'SAR',
  collections_count INTEGER NOT NULL DEFAULT 0 CHECK (collections_count >= 0),
  total_cod_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cod_cents >= 0),
  total_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_fee_cents >= 0),
  net_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (net_amount_cents >= 0),
  status TEXT NOT NULL DEFAULT 'settled' CHECK (status IN ('settled', 'cancelled')),
  notes TEXT,
  settled_by TEXT,
  settled_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, reference_code),
  UNIQUE (tenant_id, id)
);

-- 8. Collections (strictly one collection per shipment prevents double-collection!)
CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  shipment_id TEXT NOT NULL,
  courier_id TEXT NOT NULL,
  settlement_id TEXT,
  currency_code TEXT NOT NULL DEFAULT 'SAR',
  cod_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (cod_amount_cents >= 0),
  delivery_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_cents >= 0),
  total_collected_cents INTEGER NOT NULL CHECK (total_collected_cents >= 0),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'card', 'bank_transfer')),
  status TEXT NOT NULL DEFAULT 'collected' CHECK (status IN ('collected', 'settled', 'disputed')),
  collected_by TEXT,
  notes TEXT,
  collected_at TEXT NOT NULL,
  settled_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, shipment_id) REFERENCES shipments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, settlement_id) REFERENCES courier_settlements(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, shipment_id),
  UNIQUE (tenant_id, id)
);

-- 9. Returns Management
CREATE TABLE IF NOT EXISTS shipment_returns (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  shipment_id TEXT NOT NULL,
  courier_id TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'approved', 'picked_up', 'received_at_branch', 'completed', 'rejected')),
  return_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (return_fee_cents >= 0),
  notes TEXT,
  requested_by TEXT,
  resolved_by TEXT,
  requested_at TEXT NOT NULL,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, shipment_id) REFERENCES shipments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, shipment_id),
  UNIQUE (tenant_id, id)
);

-- 10. Post-delivery Complaints & Support Tickets
CREATE TABLE IF NOT EXISTS complaints (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  branch_id TEXT,
  ticket_code TEXT NOT NULL,
  shipment_id TEXT,
  customer_id TEXT,
  merchant_id TEXT,
  category TEXT NOT NULL DEFAULT 'other'
    CHECK (category IN ('delay', 'damage', 'missing_item', 'wrong_amount', 'courier_behavior', 'other')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'investigating', 'resolved', 'closed')),
  assigned_to TEXT,
  resolution_notes TEXT,
  created_by TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, shipment_id) REFERENCES shipments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, merchant_id) REFERENCES merchants(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, ticket_code),
  UNIQUE (tenant_id, id)
);

-- 11. Real In-App Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT,
  courier_id TEXT,
  type TEXT NOT NULL,
  title_ar TEXT NOT NULL,
  title_en TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  body_en TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  read_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers(tenant_id, id) ON DELETE CASCADE
);

-- Performance & Isolation Indexes
CREATE INDEX IF NOT EXISTS idx_merchants_tenant ON merchants(tenant_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_customers_tenant_phone ON customers(tenant_id, phone) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_pricing_rules_tenant ON pricing_rules(tenant_id, status, is_default) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_shipments_tenant_status ON shipments(tenant_id, status, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_shipments_branch_status ON shipments(tenant_id, branch_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_shipments_courier_status ON shipments(tenant_id, assigned_courier_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_shipments_merchant ON shipments(tenant_id, merchant_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_shipments_tracking ON shipments(tracking_number);
CREATE INDEX IF NOT EXISTS idx_shipment_events_shipment ON shipment_events(tenant_id, shipment_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_collections_tenant_status ON collections(tenant_id, status, collected_at DESC);
CREATE INDEX IF NOT EXISTS idx_collections_courier ON collections(tenant_id, courier_id, status);
CREATE INDEX IF NOT EXISTS idx_settlements_tenant ON courier_settlements(tenant_id, courier_id, settled_at DESC);
CREATE INDEX IF NOT EXISTS idx_returns_tenant_status ON shipment_returns(tenant_id, status, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_complaints_tenant_status ON complaints(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_tenant_user ON notifications(tenant_id, user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_tenant_courier ON notifications(tenant_id, courier_id, is_read, created_at DESC);

-- Static System Role: courier (strictly scoped to assigned shipments & personal collections)
INSERT OR IGNORE INTO roles (id, tenant_id, code, name_ar, name_en, scope, is_system, created_at, updated_at)
VALUES
  ('role_courier', NULL, 'courier', 'مندوب توصيل', 'Courier', 'tenant', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

-- Static Operations Permissions (catalog metadata only)
INSERT OR IGNORE INTO permissions (id, code, scope, module, description_ar, description_en, created_at)
VALUES
  ('perm_t_merchants_read', 'merchants.read', 'tenant', 'merchants', 'عرض التجار', 'View merchants', '2026-01-01T00:00:00.000Z'),
  ('perm_t_merchants_write', 'merchants.write', 'tenant', 'merchants', 'إضافة وتعديل وأرشفة التجار', 'Manage merchants', '2026-01-01T00:00:00.000Z'),
  ('perm_t_customers_read', 'customers.read', 'tenant', 'customers', 'عرض العملاء', 'View customers', '2026-01-01T00:00:00.000Z'),
  ('perm_t_customers_write', 'customers.write', 'tenant', 'customers', 'إضافة وتعديل وأرشفة العملاء', 'Manage customers', '2026-01-01T00:00:00.000Z'),
  ('perm_t_pricing_read', 'pricing.read', 'tenant', 'pricing', 'عرض قواعد التسعير', 'View pricing rules', '2026-01-01T00:00:00.000Z'),
  ('perm_t_pricing_write', 'pricing.write', 'tenant', 'pricing', 'إدارة قواعد التسعير', 'Manage pricing rules', '2026-01-01T00:00:00.000Z'),
  ('perm_t_shipments_read', 'shipments.read', 'tenant', 'shipments', 'عرض الشحنات والتتبع', 'View shipments and tracking', '2026-01-01T00:00:00.000Z'),
  ('perm_t_shipments_write', 'shipments.write', 'tenant', 'shipments', 'إنشاء وتعديل وتعيين الشحنات', 'Create, update, and assign shipments', '2026-01-01T00:00:00.000Z'),
  ('perm_t_shipments_deliver', 'shipments.deliver', 'tenant', 'shipments', 'تحديث حالات التسليم الميداني للشحنات المسندة', 'Update field delivery status for assigned shipments', '2026-01-01T00:00:00.000Z'),
  ('perm_t_finance_read', 'finance.read', 'tenant', 'finance', 'عرض التحصيلات والتسويات المالية', 'View collections and settlements', '2026-01-01T00:00:00.000Z'),
  ('perm_t_finance_collect', 'finance.collect', 'tenant', 'finance', 'تسجيل التحصيل النقدي للشحنات المسلمة', 'Record COD collections for delivered shipments', '2026-01-01T00:00:00.000Z'),
  ('perm_t_finance_settle', 'finance.settle', 'tenant', 'finance', 'اعتماد التسويات المالية للمندوبين', 'Settle courier collections', '2026-01-01T00:00:00.000Z'),
  ('perm_t_returns_read', 'returns.read', 'tenant', 'returns', 'عرض المرتجعات', 'View returns', '2026-01-01T00:00:00.000Z'),
  ('perm_t_returns_write', 'returns.write', 'tenant', 'returns', 'إدارة دورة المرتجعات', 'Manage returns lifecycle', '2026-01-01T00:00:00.000Z'),
  ('perm_t_complaints_read', 'complaints.read', 'tenant', 'complaints', 'عرض الشكاوى', 'View complaints', '2026-01-01T00:00:00.000Z'),
  ('perm_t_complaints_write', 'complaints.write', 'tenant', 'complaints', 'إدارة الشكاوى وما بعد التسليم', 'Manage post-delivery complaints', '2026-01-01T00:00:00.000Z'),
  ('perm_t_reports_read', 'reports.read', 'tenant', 'reports', 'عرض التقارير والتحليلات وتصديرها', 'View and export reports', '2026-01-01T00:00:00.000Z'),
  ('perm_t_notifications_read', 'notifications.read', 'tenant', 'notifications', 'عرض الإشعارات وإدارتها', 'View and manage notifications', '2026-01-01T00:00:00.000Z');

-- Static Role-Permission Mappings
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
VALUES
  -- Company Admin: full operations access
  ('role_company_admin', 'perm_t_merchants_read'),
  ('role_company_admin', 'perm_t_merchants_write'),
  ('role_company_admin', 'perm_t_customers_read'),
  ('role_company_admin', 'perm_t_customers_write'),
  ('role_company_admin', 'perm_t_pricing_read'),
  ('role_company_admin', 'perm_t_pricing_write'),
  ('role_company_admin', 'perm_t_shipments_read'),
  ('role_company_admin', 'perm_t_shipments_write'),
  ('role_company_admin', 'perm_t_shipments_deliver'),
  ('role_company_admin', 'perm_t_finance_read'),
  ('role_company_admin', 'perm_t_finance_collect'),
  ('role_company_admin', 'perm_t_finance_settle'),
  ('role_company_admin', 'perm_t_returns_read'),
  ('role_company_admin', 'perm_t_returns_write'),
  ('role_company_admin', 'perm_t_complaints_read'),
  ('role_company_admin', 'perm_t_complaints_write'),
  ('role_company_admin', 'perm_t_reports_read'),
  ('role_company_admin', 'perm_t_notifications_read'),

  -- Branch Manager: full branch-scoped operations (no pricing rule writes)
  ('role_branch_manager', 'perm_t_merchants_read'),
  ('role_branch_manager', 'perm_t_merchants_write'),
  ('role_branch_manager', 'perm_t_customers_read'),
  ('role_branch_manager', 'perm_t_customers_write'),
  ('role_branch_manager', 'perm_t_pricing_read'),
  ('role_branch_manager', 'perm_t_shipments_read'),
  ('role_branch_manager', 'perm_t_shipments_write'),
  ('role_branch_manager', 'perm_t_shipments_deliver'),
  ('role_branch_manager', 'perm_t_finance_read'),
  ('role_branch_manager', 'perm_t_finance_collect'),
  ('role_branch_manager', 'perm_t_finance_settle'),
  ('role_branch_manager', 'perm_t_returns_read'),
  ('role_branch_manager', 'perm_t_returns_write'),
  ('role_branch_manager', 'perm_t_complaints_read'),
  ('role_branch_manager', 'perm_t_complaints_write'),
  ('role_branch_manager', 'perm_t_reports_read'),
  ('role_branch_manager', 'perm_t_notifications_read'),

  -- Operations Staff: day-to-day shipments, CRM, returns, complaints, collections
  ('role_operations_staff', 'perm_t_merchants_read'),
  ('role_operations_staff', 'perm_t_merchants_write'),
  ('role_operations_staff', 'perm_t_customers_read'),
  ('role_operations_staff', 'perm_t_customers_write'),
  ('role_operations_staff', 'perm_t_pricing_read'),
  ('role_operations_staff', 'perm_t_shipments_read'),
  ('role_operations_staff', 'perm_t_shipments_write'),
  ('role_operations_staff', 'perm_t_finance_read'),
  ('role_operations_staff', 'perm_t_finance_collect'),
  ('role_operations_staff', 'perm_t_returns_read'),
  ('role_operations_staff', 'perm_t_returns_write'),
  ('role_operations_staff', 'perm_t_complaints_read'),
  ('role_operations_staff', 'perm_t_complaints_write'),
  ('role_operations_staff', 'perm_t_reports_read'),
  ('role_operations_staff', 'perm_t_notifications_read'),

  -- Courier: strictly assigned shipments, delivery status, own collections & notifications
  ('role_courier', 'perm_t_profile_read'),
  ('role_courier', 'perm_t_shipments_read'),
  ('role_courier', 'perm_t_shipments_deliver'),
  ('role_courier', 'perm_t_finance_read'),
  ('role_courier', 'perm_t_finance_collect'),
  ('role_courier', 'perm_t_notifications_read');
