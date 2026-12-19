import type { DatabaseAdapter } from '../db/types.ts';
import { generateId } from '../security/crypto.ts';
import { assertPermission, type TenantAuthContext } from './auth.ts';
import type { NotificationDTO } from '../../shared/types.ts';

export interface NotificationInsert {
  tenantId: string;
  userId?: string | null;
  courierId?: string | null;
  type: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  entityType?: string | null;
  entityId?: string | null;
}

export function buildNotificationStatement(entry: NotificationInsert) {
  return {
    sql: `INSERT INTO notifications (
      id, tenant_id, user_id, courier_id, type,
      title_ar, title_en, body_ar, body_en,
      entity_type, entity_id, is_read, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    params: [
      generateId('ntf'),
      entry.tenantId,
      entry.userId ?? null,
      entry.courierId ?? null,
      entry.type,
      entry.titleAr,
      entry.titleEn,
      entry.bodyAr,
      entry.bodyEn,
      entry.entityType ?? null,
      entry.entityId ?? null,
      new Date().toISOString(),
    ] as const,
  };
}

export async function listNotifications(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  limit = 60,
): Promise<{ notifications: NotificationDTO[]; unreadCount: number }> {
  assertPermission(auth, 'notifications.read');

  let whereSql: string;
  let params: Array<string | number>;

  if (auth.role === 'courier' && auth.courierId) {
    whereSql = `WHERE tenant_id = ? AND (courier_id = ? OR user_id = ?)`;
    params = [auth.tenantId, auth.courierId, auth.userId, limit];
  } else {
    whereSql = `WHERE tenant_id = ? AND (user_id IS NULL OR user_id = ?)`;
    params = [auth.tenantId, auth.userId, limit];
  }

  const rows = await db.all<{
    id: string;
    user_id: string | null;
    courier_id: string | null;
    type: string;
    title_ar: string;
    title_en: string;
    body_ar: string;
    body_en: string;
    entity_type: string | null;
    entity_id: string | null;
    is_read: number;
    read_at: string | null;
    created_at: string;
  }>(
    `SELECT id, user_id, courier_id, type, title_ar, title_en, body_ar, body_en,
            entity_type, entity_id, is_read, read_at, created_at
     FROM notifications
     ${whereSql}
     ORDER BY created_at DESC
     LIMIT ?`,
    params,
  );

  const countParams = params.slice(0, -1);
  const unreadRow = await db.first<{ count: number }>(
    `SELECT COUNT(*) AS count FROM notifications ${whereSql} AND is_read = 0`,
    countParams,
  );

  return {
    unreadCount: Number(unreadRow?.count ?? 0),
    notifications: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      courierId: r.courier_id,
      type: r.type,
      titleAr: r.title_ar,
      titleEn: r.title_en,
      bodyAr: r.body_ar,
      bodyEn: r.body_en,
      entityType: r.entity_type,
      entityId: r.entity_id,
      isRead: r.is_read === 1,
      readAt: r.read_at,
      createdAt: r.created_at,
    })),
  };
}

export async function markNotificationRead(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
  notificationId: string,
): Promise<void> {
  assertPermission(auth, 'notifications.read');
  const now = new Date().toISOString();
  if (auth.role === 'courier' && auth.courierId) {
    await db.run(
      `UPDATE notifications
       SET is_read = 1, read_at = ?
       WHERE id = ? AND tenant_id = ? AND (courier_id = ? OR user_id = ?) AND is_read = 0`,
      [now, notificationId, auth.tenantId, auth.courierId, auth.userId],
    );
    return;
  }
  await db.run(
    `UPDATE notifications
     SET is_read = 1, read_at = ?
     WHERE id = ? AND tenant_id = ? AND (user_id IS NULL OR user_id = ?) AND is_read = 0`,
    [now, notificationId, auth.tenantId, auth.userId],
  );
}

export async function markAllNotificationsRead(
  db: DatabaseAdapter,
  auth: TenantAuthContext,
): Promise<void> {
  assertPermission(auth, 'notifications.read');
  const now = new Date().toISOString();
  if (auth.role === 'courier' && auth.courierId) {
    await db.run(
      `UPDATE notifications
       SET is_read = 1, read_at = ?
       WHERE tenant_id = ? AND (courier_id = ? OR user_id = ?) AND is_read = 0`,
      [now, auth.tenantId, auth.courierId, auth.userId],
    );
    return;
  }
  await db.run(
    `UPDATE notifications
     SET is_read = 1, read_at = ?
     WHERE tenant_id = ? AND (user_id IS NULL OR user_id = ?) AND is_read = 0`,
    [now, auth.tenantId, auth.userId],
  );
}
