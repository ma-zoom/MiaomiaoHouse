// 站内通知存储：提醒到期时由调度器写入，供前端轮询展示与标记已读。
const DEFAULT_LIMIT = 50;

// 统一事项先按当前账号、菜单及成员关系过滤，再分页和统计。旧通知保留原查询路径。
function agendaFilter(links) {
  return links ? " AND (type NOT IN ('agenda_reminder','calendar_reminder','todo_reminder') OR id IN (:agendaIds))" : " AND type <> 'agenda_reminder'";
}
function agendaIds(links) {
  return links?.size ? [...links.keys()] : [0];
}
function visible(row, links) {
  if (!links) return row.type !== "agenda_reminder";
  return !["agenda_reminder", "calendar_reminder", "todo_reminder"].includes(row.type) || links.has(Number(row.id));
}
function withTarget(item, links) {
  const link = links?.get(item.id);
  if (!link) return item;
  if (link.legacy) return link.workspace_id ? { ...item, workspaceId: link.workspace_id } : item;
  return { ...item, workspaceId: link.workspace_id, agendaNotice: String(item.id) };
}

// Read receipt scope: existing reminders for the same shared todo, not todo completion.
// The owned source row and both active memberships prevent cross-workspace updates.
function sharedReadSql(single) {
  return `UPDATE user_notifications target
    JOIN user_notifications source
      ON source.user_id = :userId ${single ? "AND source.id = :id" : ""}
      AND (target.id = source.id OR (source.type = 'todo_reminder'
        AND target.type = source.type AND target.todo_id = source.todo_id))
    LEFT JOIN personal_todos todo ON todo.id = source.todo_id
    LEFT JOIN personal_todo_workspaces workspace ON workspace.id = todo.workspace_id
      AND workspace.workspace_type = 'shared' AND workspace.status = 'active'
    LEFT JOIN personal_todo_workspace_members actor ON actor.workspace_id = workspace.id
      AND actor.user_id = source.user_id AND actor.is_active = 1
    LEFT JOIN personal_todo_workspace_members recipient ON recipient.workspace_id = workspace.id
      AND recipient.user_id = target.user_id AND recipient.is_active = 1
    LEFT JOIN users recipient_account ON recipient_account.id = target.user_id
      AND recipient_account.status = 'active'
    SET target.is_read = 1
    WHERE (target.id = source.id OR (actor.user_id IS NOT NULL
      AND recipient.user_id IS NOT NULL AND recipient_account.id IS NOT NULL))
      ${single ? "" : "AND target.is_read = 0"}`;
}

function toNotification(row) {
  return {
    id: Number(row.id),
    type: row.type || "todo_reminder",
    title: row.title,
    body: row.body || "",
    todoId: row.todo_id === null || row.todo_id === undefined ? null : Number(row.todo_id),
    todoDate: row.todo_date || null,
    isRead: !!row.is_read,
    createdAt: row.created_at || null
  };
}

export class MySqlNotificationStore {
  constructor(pool) {
    this.pool = pool;
    this.schemaReadyPromise = null;
  }

  async ensureSchema() {
    if (!this.schemaReadyPromise) {
      this.schemaReadyPromise = this.ensureSchemaInternal().catch((error) => {
        this.schemaReadyPromise = null;
        throw error;
      });
    }
    return this.schemaReadyPromise;
  }

  async ensureSchemaInternal() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS user_notifications (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        type VARCHAR(24) NOT NULL DEFAULT 'todo_reminder',
        title VARCHAR(120) NOT NULL,
        body VARCHAR(500) NOT NULL DEFAULT '',
        todo_id BIGINT UNSIGNED NULL,
        todo_date DATE NULL,
        is_read TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_user_notifications_user_unread (user_id, is_read, id),
        INDEX idx_user_notifications_user_recent (user_id, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  }

  async create(notification, connection = null) {
    if (!connection) await this.ensureSchema();
    const executor = connection || this.pool;
    const [result] = await executor.query(
      `INSERT INTO user_notifications (user_id, type, title, body, todo_id, todo_date)
       VALUES (:userId, :type, :title, :body, :todoId, :todoDate)`,
      {
        userId: Number(notification.userId),
        type: String(notification.type || "todo_reminder"),
        title: String(notification.title || "").slice(0, 120),
        body: String(notification.body || "").slice(0, 500),
        todoId: notification.todoId == null ? null : Number(notification.todoId),
        todoDate: notification.todoDate || null
      }
    );
    const [rows] = await executor.query(
      "SELECT * FROM user_notifications WHERE id = :id LIMIT 1",
      { id: result.insertId }
    );
    return rows.length ? toNotification(rows[0]) : null;
  }

  async listRecent(userId, limit = DEFAULT_LIMIT, links) {
    await this.ensureSchema();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, type, title, body, todo_id,
              DATE_FORMAT(todo_date, '%Y-%m-%d') AS todo_date,
              is_read,
              DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
         FROM user_notifications
        WHERE user_id = :userId${agendaFilter(links)}
        ORDER BY id DESC
        LIMIT :limit`,
      { userId: Number(userId), limit: Math.max(1, Math.min(200, Number(limit) || DEFAULT_LIMIT)), agendaIds: agendaIds(links) }
    );
    return rows.map(row => withTarget(toNotification(row),links));
  }

  async countUnread(userId, links) {
    await this.ensureSchema();
    const [rows] = await this.pool.query(
      "SELECT COUNT(*) AS count FROM user_notifications WHERE user_id = :userId AND is_read = 0" + agendaFilter(links),
      { userId: Number(userId), agendaIds: agendaIds(links) }
    );
    return Number(rows[0]?.count || 0);
  }

  async markRead(userId, id, { todoStore, links } = {}) {
    await this.ensureSchema();
    if (todoStore) await todoStore.ensureSchema();
    const [result] = await this.pool.query(
      todoStore ? sharedReadSql(true) : "UPDATE user_notifications SET is_read = 1 WHERE user_id = :userId AND id = :id" + (links ? agendaFilter(links) : ""),
      { userId: Number(userId), id: Number(id), agendaIds: agendaIds(links) }
    );
    return result.affectedRows > 0;
  }

  async markAllRead(userId, { todoStore, links } = {}) {
    await this.ensureSchema();
    if (todoStore) await todoStore.ensureSchema();
    const [result] = await this.pool.query(
      todoStore ? sharedReadSql(false) : "UPDATE user_notifications SET is_read = 1 WHERE user_id = :userId AND is_read = 0" + (links ? agendaFilter(links) : ""),
      { userId: Number(userId), agendaIds: agendaIds(links) }
    );
    return Number(result.affectedRows || 0);
  }

  async clearThrough(userId, throughId) {
    await this.ensureSchema();
    const [result] = await this.pool.query(
      "DELETE FROM user_notifications WHERE user_id = :userId AND id <= :throughId",
      { userId: Number(userId), throughId: Number(throughId) }
    );
    return Number(result.affectedRows || 0);
  }
}

export class MemoryNotificationStore {
  constructor() {
    this.nextId = 1;
    this.notifications = [];
  }

  async ensureSchema() {}

  async create(notification) {
    const record = {
      id: this.nextId++,
      user_id: Number(notification.userId),
      type: String(notification.type || "todo_reminder"),
      title: String(notification.title || "").slice(0, 120),
      body: String(notification.body || "").slice(0, 500),
      todo_id: notification.todoId == null ? null : Number(notification.todoId),
      todo_date: notification.todoDate || null,
      is_read: 0,
      created_at: new Date().toISOString()
    };
    this.notifications.push(record);
    return toNotification(record);
  }

  async listRecent(userId, limit = DEFAULT_LIMIT, links) {
    return this.notifications
      .filter((item) => item.user_id === Number(userId) && visible(item, links))
      .sort((a, b) => b.id - a.id)
      .slice(0, Math.max(1, Math.min(200, Number(limit) || DEFAULT_LIMIT)))
      .map((item) => withTarget(toNotification(item),links));
  }

  async countUnread(userId, links) {
    return this.notifications.filter(
      (item) => item.user_id === Number(userId) && !item.is_read && visible(item, links)
    ).length;
  }

  async markExistingRead(records, { todoStore, userStore } = {}) {
    const targets = new Set(records);
    // In-memory counterpart of the joined MySQL update; no persistent store access.
    for (const source of records) {
      if (source.type !== "todo_reminder" || !source.todo_id) continue;
      const todo = todoStore?.todos?.get(source.todo_id);
      const workspace = todoStore?.workspaces?.get(todo?.workspace_id);
      if (!workspace?.isShared || (workspace.status && workspace.status !== "active")) continue;
      const members = await todoStore.getWorkspaceMembers(workspace.id);
      const memberIds = new Set(members.map(member => member.userId));
      if (!memberIds.has(source.user_id)) continue;
      for (const target of this.notifications) {
        if (target.type !== source.type || target.todo_id !== source.todo_id || !memberIds.has(target.user_id)) continue;
        if (userStore && (await userStore.findById(target.user_id))?.status !== "active") continue;
        targets.add(target);
      }
    }
    let count = 0;
    for (const target of targets) {
      if (!target.is_read) { target.is_read = 1; count++; }
    }
    return count;
  }

  async markRead(userId, id, context = {}) {
    const record = this.notifications.find(
      (item) => item.user_id === Number(userId) && item.id === Number(id)
    );
    if (!record || (context.links && !visible(record, context.links))) return false;
    await this.markExistingRead([record], context);
    return true;
  }

  async markAllRead(userId, context = {}) {
    return this.markExistingRead(this.notifications.filter(item => item.user_id === Number(userId) && (!context.links || visible(item, context.links))), context);
  }

  async clearThrough(userId, throughId) {
    const previousCount = this.notifications.length;
    this.notifications = this.notifications.filter(
      (item) => item.user_id !== Number(userId) || item.id > Number(throughId)
    );
    return previousCount - this.notifications.length;
  }
}

// 所有有效工作区成员都有独立通知；一次待办的通知和状态原子提交。
export async function dispatchDueTodoReminders({ todoStore, notificationStore, pushStore = null, isUserActive = null, limit = 50 }) {
  await notificationStore.ensureSchema();
  if (pushStore) await pushStore.ensureSchema();
  const dueTodos = await todoStore.listDueReminders(limit);
  const dispatched = [];
  for (const todo of dueTodos) {
    const createdIds = [];
    const result = await todoStore.deliverDueReminder(todo, async (current, recipients, connection) => {
      try {
        const items = [];
        for (const userId of new Set(recipients)) {
          if (isUserActive && !(await isUserActive(userId))) continue;
          const notification = await notificationStore.create({
            userId, type: "todo_reminder", title: "待办提醒", body: current.content,
            todoId: current.id, todoDate: current.todo_date
          }, connection);
          createdIds.push(notification.id);
          if (pushStore) await pushStore.enqueue(notification, current, userId, connection);
          items.push(notification);
        }
        return items;
      } catch (error) {
        // 内存替身模拟事务回滚；MySQL 由 deliverDueReminder 回滚整个事务。
        if (notificationStore instanceof MemoryNotificationStore) {
          notificationStore.notifications = notificationStore.notifications.filter((item) => !createdIds.includes(item.id));
        }
        throw error;
      }
    });
    dispatched.push(...result);
  }
  return dispatched;
}

// 轻量调度器：每分钟扫描到期提醒并生成站内通知。
// enabled=false 时仅不启动定时器，tick 仍可手动调用（测试场景）。
export function startTodoReminderScheduler({
  todoStore,
  notificationStore,
  pushStore = null,
  isUserActive = null,
  enabled = true,
  intervalMs = 60_000,
  limit = 50,
  logger = console
}) {
  let stopped = false;
  let running = false;
  const tick = async () => {
    if (stopped || running) return;
    running = true;
    try {
      await dispatchDueTodoReminders({ todoStore, notificationStore, pushStore, isUserActive, limit });
    } catch (error) {
      logger.error?.("待办提醒调度失败:", error?.message || error);
    } finally {
      running = false;
    }
  };
  let timer = null;
  if (enabled) {
    timer = setInterval(() => void tick(), intervalMs);
    timer.unref?.();
  }
  return {
    tick,
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
    }
  };
}
