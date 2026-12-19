-- SHIPVERSE Migration 0003: Phase B Security Constraints & Performance Indexes
-- Rules: Additive only, no DROP TABLE, safe for Cloudflare D1.

CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_users_single_primary_owner
  ON platform_users(is_primary_owner)
  WHERE is_primary_owner = 1 AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_reg_requests_pending_email
  ON tenant_registration_requests(admin_email)
  WHERE status = 'pending_review';

CREATE UNIQUE INDEX IF NOT EXISTS idx_reg_requests_pending_slug
  ON tenant_registration_requests(slug)
  WHERE status = 'pending_review';

CREATE INDEX IF NOT EXISTS idx_reg_requests_status_created
  ON tenant_registration_requests(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscriptions_status
  ON tenant_subscriptions(status, ends_at);

CREATE INDEX IF NOT EXISTS idx_user_roles_tenant_user
  ON user_roles(tenant_id, user_id);

CREATE INDEX IF NOT EXISTS idx_auth_attempts_lookup
  ON auth_attempts(identifier_hash, attempt_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_actor_created
  ON audit_logs(actor_type, actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sessions_active_lookup
  ON sessions(token_hash)
  WHERE revoked_at IS NULL;
