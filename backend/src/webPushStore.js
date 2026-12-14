import { createHash, randomUUID } from "node:crypto";
import { buildTodoPushContent } from "./todoPushContent.js";

const endpointHash = (endpoint) => createHash("sha256").update(endpoint).digest("hex");

export class MySqlWebPushStore {
  constructor(pool) { this.pool = pool; this.schemaReadyPromise = null; }

  async ensureSchema() {
    this.schemaReadyPromise ||= this.ensureSchemaInternal().catch((error) => {
      this.schemaReadyPromise = null;
      throw error;
    });
    return this.schemaReadyPromise;
  }

  async ensureSchemaInternal() {
    // 启用推送后才创建；沿用项目现有的幂等建表机制。
    await this.pool.query(`CREATE TABLE IF NOT EXISTS web_push_subscriptions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT UNSIGNED NOT NULL,
      endpoint_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      endpoint TEXT NOT NULL,
      p256dh VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      auth VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      binding_version INT UNSIGNED NOT NULL DEFAULT 1,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      last_test_at DATETIME(3) NULL,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uk_web_push_endpoint (endpoint_hash),
      INDEX idx_web_push_user (user_id, is_active)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS web_push_deliveries (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      notification_id BIGINT UNSIGNED NOT NULL,
      subscription_id BIGINT UNSIGNED NOT NULL,
      binding_version INT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      workspace_id BIGINT UNSIGNED NOT NULL,
      remind_at DATETIME(3) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      attempts INT UNSIGNED NOT NULL DEFAULT 0,
      lease_token CHAR(36) CHARACTER SET ascii NULL,
      lease_until DATETIME(3) NULL,
      next_attempt_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      expires_at DATETIME(3) NOT NULL,
      last_status INT NOT NULL DEFAULT 0,
      sent_at DATETIME(3) NULL,
      UNIQUE KEY uk_web_push_notification_device (notification_id, subscription_id),
      INDEX idx_web_push_pending (status, next_attempt_at),
      INDEX idx_web_push_lease (status, lease_until)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
  }

  async save(userId, subscription) {
    await this.ensureSchema();
    await this.pool.query(`INSERT INTO web_push_subscriptions (user_id, endpoint_hash, endpoint, p256dh, auth)
      VALUES (:userId, :hash, :endpoint, :p256dh, :auth)
      ON DUPLICATE KEY UPDATE
        binding_version = binding_version + IF(user_id <> VALUES(user_id) OR is_active = 0
          OR p256dh <> VALUES(p256dh) OR auth <> VALUES(auth), 1, 0),
        user_id = VALUES(user_id), endpoint = VALUES(endpoint), p256dh = VALUES(p256dh),
        auth = VALUES(auth), is_active = 1, updated_at = NOW(3)`,
    { userId, hash: endpointHash(subscription.endpoint), endpoint: subscription.endpoint, ...subscription.keys });
  }

  async current(userId, endpoint) {
    await this.ensureSchema();
    const [rows] = await this.pool.query(`SELECT id, binding_version, endpoint, p256dh, auth
      FROM web_push_subscriptions WHERE endpoint_hash = :hash AND user_id = :userId AND is_active = 1`,
    { hash: endpointHash(endpoint), userId });
    if (!rows.length) return null;
    const row = rows[0];
    return { id: Number(row.id), bindingVersion: Number(row.binding_version),
      subscription: { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } } };
  }

  async disable(userId, endpoint) {
    await this.ensureSchema();
    await this.pool.query(`UPDATE web_push_subscriptions SET is_active = 0, binding_version = binding_version + 1
      WHERE endpoint_hash = :hash AND user_id = :userId AND is_active = 1`, { hash: endpointHash(endpoint), userId });
  }

  async invalidate(id, bindingVersion) {
    await this.pool.query(`UPDATE web_push_subscriptions SET is_active = 0
      WHERE id = :id AND binding_version = :bindingVersion`, { id, bindingVersion });
  }

  async reserveTest(id, userId, bindingVersion) {
    const [result] = await this.pool.query(`UPDATE web_push_subscriptions SET last_test_at = NOW(3)
      WHERE id = :id AND user_id = :userId AND binding_version = :bindingVersion AND is_active = 1
        AND (last_test_at IS NULL OR last_test_at < DATE_SUB(NOW(3), INTERVAL 60 SECOND))`,
    { id, userId, bindingVersion });
    return result.affectedRows > 0;
  }

  async enqueue(notification, todo, userId, connection) {
    if (!connection) throw new Error("Push deliveries require the notification transaction");
    // 超过 15 分钟的旧提醒仍存站内历史，不在恢复运行时轰炸设备。
    await connection.query(`INSERT INTO web_push_deliveries
      (notification_id, subscription_id, binding_version, user_id, workspace_id, remind_at, expires_at)
      SELECT :notificationId, id, binding_version, user_id, :workspaceId, :remindAt,
        DATE_ADD(:remindAt, INTERVAL 15 MINUTE)
      FROM web_push_subscriptions WHERE user_id = :userId AND is_active = 1
        AND DATE_ADD(:remindAt, INTERVAL 15 MINUTE) > NOW(3)`,
    { notificationId: notification.id, workspaceId: todo.workspace_id, remindAt: todo.remind_at, userId });
  }

  async claim(agendaInbox = null) {
    const connection = await this.pool.getConnection();
    const leaseToken = randomUUID();
    let id, expiredLease;
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(`SELECT id, status FROM web_push_deliveries
        WHERE (status = 'pending' AND next_attempt_at <= NOW(3))
           OR (status = 'sending' AND lease_until < NOW(3))
        ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!rows.length) { await connection.rollback(); return null; }
      id = Number(rows[0].id);
      expiredLease = rows[0].status === 'sending';
      await connection.query(`UPDATE web_push_deliveries SET status = 'sending', attempts = attempts + 1,
        lease_token = :leaseToken, lease_until = DATE_ADD(NOW(3), INTERVAL 60 SECOND) WHERE id = :id`, { id, leaseToken });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    // 领取后重新检查绑定、成员资格、账号状态和待办状态，避免重试向旧成员/旧账号泄露内容。
    const [rows] = await this.pool.query(`SELECT d.*, s.endpoint, s.p256dh, s.auth,
      n.type, n.title, n.body, n.todo_id, DATE_FORMAT(n.todo_date, '%Y-%m-%d') AS todo_date,
      DATE_FORMAT(d.remind_at, '%Y-%m-%d %H:%i:%s') AS reminder_display_time,
      LEFT(DATE_FORMAT(d.remind_at, '%Y-%m-%d %H:%i:%s.%f'), 23) AS legacy_due,
      TIMESTAMPDIFF(SECOND, NOW(3), d.expires_at) AS ttl,
      (s.is_active = 1 AND s.binding_version = d.binding_version AND s.user_id = d.user_id
        AND u.status = 'active' AND m.is_active = 1 AND w.status = 'active'
        AND (w.workspace_type = 'shared' OR w.owner_user_id = d.user_id)
        AND (n.type = 'agenda_reminder' OR (t.workspace_id = d.workspace_id AND t.completed = 0 AND t.is_deleted = 0
        AND t.reminder_state = 'sent' AND t.remind_at = d.remind_at)) AND n.is_read = 0
        AND d.expires_at > NOW(3) AND d.attempts <= 3) AS eligible
      FROM web_push_deliveries d
      LEFT JOIN web_push_subscriptions s ON s.id = d.subscription_id
      LEFT JOIN user_notifications n ON n.id = d.notification_id AND n.user_id = d.user_id
      LEFT JOIN personal_todos t ON t.id = n.todo_id
      LEFT JOIN personal_todo_workspaces w ON w.id = d.workspace_id
      LEFT JOIN personal_todo_workspace_members m ON m.workspace_id = d.workspace_id AND m.user_id = d.user_id
      LEFT JOIN users u ON u.id = d.user_id
      WHERE d.id = :id AND d.lease_token = :leaseToken`, { id, leaseToken });
    const row = rows[0];
    if (!row) return null;
    const agenda = row.type === "agenda_reminder";
    const payload = agenda && row.eligible && !expiredLease ? await agendaInbox?.push(row) : null;
    if (!agenda && row.eligible && agendaInbox && !await agendaInbox.legacyPush(row)) row.eligible = 0;
    return { id, leaseToken, attempts: Number(row.attempts), agenda, uncertain: agenda && expiredLease,
      eligible: !!row.eligible && (!agenda || !!payload),
      subscriptionId: Number(row.subscription_id), bindingVersion: Number(row.binding_version), ttl: Number(row.ttl),
      subscription: { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      payload: agenda ? payload : { ...buildTodoPushContent({ content: row.body || row.title, todoDate: row.todo_date,
        remindAt: row.reminder_display_time }),
        tag: `ma-notification-${row.notification_id}`,
        url: `/personal-todo?todoId=${row.todo_id}&date=${row.todo_date}&workspaceId=${row.workspace_id}` }
    };
  }

  async finish(job, status, httpStatus = 0) {
    await this.pool.query(`UPDATE web_push_deliveries SET status = :status, last_status = :httpStatus,
      next_attempt_at = DATE_ADD(NOW(3), INTERVAL :delay SECOND),
      sent_at = IF(:status = 'sent', NOW(3), sent_at), lease_token = NULL, lease_until = NULL
      WHERE id = :id AND lease_token = :leaseToken`,
    { id: job.id, leaseToken: job.leaseToken, status, httpStatus, delay: Math.min(300, 30 * (2 ** job.attempts)) });
  }
}
