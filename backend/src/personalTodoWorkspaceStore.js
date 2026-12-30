import { createHash } from "node:crypto";
import { DEFAULT_TODO_QUADRANT } from "../../shared/todoPreferences.mjs";
import { validDay } from "../../shared/calendarEvents.mjs";
import { ensureTodoQuadrantNullable, normalizeTodoInput } from "./personalTodoStore.js";

const MAMA_USERNAME = "MAMA";

function isValidDateKey(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

export function isMamaUser(user) {
  return String(user?.username || "").trim().toUpperCase() === MAMA_USERNAME;
}

function previousDateKey(value) {
  if (!isValidDateKey(value)) throw new Error("Invalid target date");
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - 1);
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function conflictError() {
  const error = new Error("Todo revision conflict");
  error.code = "TODO_REVISION_CONFLICT";
  error.status = 409;
  return error;
}

function createKey(actorId, requestId) {
  if (requestId === undefined) return null;
  if (typeof requestId !== "string" || !/^[a-f0-9-]{32,36}$/i.test(requestId)) throw new Error("Invalid request id");
  return createHash("sha256").update(actorId + "/" + requestId).digest("hex");
}

function replayCreate(current, data) {
  if (!current || current.todo_date !== data.todo_date || current.content !== data.content
      || (current.quadrant ?? DEFAULT_TODO_QUADRANT) !== data.quadrant || current.remind_at !== data.remind_at) {
    throw Object.assign(new Error("上次新建可能已保存，请刷新并核对待办。"), { status: 409 });
  }
  return current;
}

function workspaceInput(todo, current) {
  const data = normalizeTodoInput(todo, current);
  if (!validDay(data.todo_date)) throw new Error("Invalid todo date");
  if (current && todo.expectedWorkspaceId != null && data.todo_date !== current.todo_date
      && current.remind_at && !Object.hasOwn(todo, "remind_at")) {
    throw new Error("Invalid reminder choice");
  }
  return data;
}

function expectedRevision(value) {
  if (value === undefined || value === null || value === "") return null;
  const revision = Number(value);
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("Invalid revision");
  return revision;
}

function toTodo(row) {
  return {
    id: Number(row.id),
    workspace_id: Number(row.workspace_id || 0),
    todo_date: row.todo_date,
    quadrant: row.quadrant == null ? null : Number(row.quadrant),
    content: row.content,
    completed: !!row.completed,
    overflow_mode: row.overflow_mode || "none",
    carryover_since: row.carryover_since || null,
    sort_order: Number(row.sort_order || 0),
    remind_at: row.remind_at || null,
    reminder_state: row.reminder_state || "none",
    created_by_user_id: Number(row.created_by_user_id || row.user_id || 0),
    updated_by_user_id: Number(row.updated_by_user_id || row.created_by_user_id || row.user_id || 0),
    revision: Number(row.revision || 1),
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

function toWorkspace(row, memberRole = "owner") {
  return {
    id: Number(row.id),
    name: row.name,
    type: row.workspace_type,
    ownerUserId: Number(row.owner_user_id),
    isShared: row.workspace_type === "shared",
    memberRole
  };
}

const TODO_COLUMNS = `
  id, workspace_id, user_id,
  DATE_FORMAT(todo_date, '%Y-%m-%d') AS todo_date,
  quadrant, content, completed, overflow_mode,
  DATE_FORMAT(carryover_since, '%Y-%m-%d') AS carryover_since,
  sort_order,
  DATE_FORMAT(remind_at, '%Y-%m-%d %H:%i:%s') AS remind_at,
  reminder_state,
  created_by_user_id, updated_by_user_id, revision, created_at, updated_at
`;

export class MySqlPersonalTodoWorkspaceStore {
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
    await ensureTodoQuadrantNullable(this.pool);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS personal_todo_workspaces (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        owner_user_id BIGINT UNSIGNED NOT NULL,
        workspace_type VARCHAR(16) NOT NULL DEFAULT 'personal',
        name VARCHAR(96) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'active',
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_personal_todo_workspace_owner_type (owner_user_id, workspace_type),
        INDEX idx_personal_todo_workspace_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS personal_todo_workspace_members (
        workspace_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        member_role VARCHAR(16) NOT NULL DEFAULT 'editor',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        added_by_user_id BIGINT UNSIGNED NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (workspace_id, user_id),
        INDEX idx_personal_todo_member_user (user_id, is_active)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS personal_todo_activity_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        workspace_id BIGINT UNSIGNED NOT NULL,
        todo_id BIGINT UNSIGNED NULL,
        actor_user_id BIGINT UNSIGNED NOT NULL,
        action VARCHAR(24) NOT NULL,
        before_json JSON NULL,
        after_json JSON NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_personal_todo_activity_workspace (workspace_id, created_at),
        INDEX idx_personal_todo_activity_todo (todo_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    const columns = [
      ["workspace_id", "BIGINT UNSIGNED NULL AFTER id"],
      ["create_key", "CHAR(64) CHARACTER SET ascii NULL UNIQUE"],
      ["created_by_user_id", "BIGINT UNSIGNED NULL AFTER user_id"],
      ["updated_by_user_id", "BIGINT UNSIGNED NULL AFTER created_by_user_id"],
      ["remind_at", "DATETIME(3) NULL AFTER sort_order"],
      ["reminder_state", "VARCHAR(16) NOT NULL DEFAULT 'none' AFTER remind_at"],
      ["revision", "INT UNSIGNED NOT NULL DEFAULT 1 AFTER sort_order"]
    ];
    for (const [name, definition] of columns) {
      const [rows] = await this.pool.query(`SHOW COLUMNS FROM personal_todos LIKE '${name}'`);
      if (!rows.length) await this.pool.query(`ALTER TABLE personal_todos ADD COLUMN ${name} ${definition}`);
    }
    const [indexRows] = await this.pool.query(
      "SHOW INDEX FROM personal_todos WHERE Key_name = 'idx_personal_todos_workspace_date'"
    );
    if (!indexRows.length) {
      await this.pool.query(
        "ALTER TABLE personal_todos ADD INDEX idx_personal_todos_workspace_date (workspace_id, is_deleted, todo_date)"
      );
    }
    const [reminderIndexRows] = await this.pool.query(
      "SHOW INDEX FROM personal_todos WHERE Key_name = 'idx_personal_todos_reminder'"
    );
    if (!reminderIndexRows.length) {
      await this.pool.query(
        "ALTER TABLE personal_todos ADD INDEX idx_personal_todos_reminder (reminder_state, remind_at)"
      );
    }

    await this.pool.query(`
      INSERT INTO personal_todo_workspaces (owner_user_id, workspace_type, name, status)
      SELECT id,
             CASE WHEN UPPER(username) = 'MAMA' THEN 'shared' ELSE 'personal' END,
             CASE WHEN UPPER(username) = 'MAMA' THEN 'MAMA 共同待办' ELSE CONCAT(COALESCE(NULLIF(display_name, ''), username), '的个人待办') END,
             'active'
        FROM users
      ON DUPLICATE KEY UPDATE name = VALUES(name), status = 'active'
    `);
    await this.pool.query(`
      INSERT INTO personal_todo_workspace_members
        (workspace_id, user_id, member_role, is_active, added_by_user_id)
      SELECT id, owner_user_id, 'owner', 1, owner_user_id FROM personal_todo_workspaces
      ON DUPLICATE KEY UPDATE member_role = 'owner', is_active = 1
    `);
    await this.pool.query(`
      UPDATE personal_todos AS todo
      JOIN users AS account ON account.id = todo.user_id
      JOIN personal_todo_workspaces AS workspace
        ON workspace.owner_user_id = account.id
       AND workspace.workspace_type = CASE WHEN UPPER(account.username) = 'MAMA' THEN 'shared' ELSE 'personal' END
         SET todo.workspace_id = workspace.id,
             todo.created_by_user_id = COALESCE(todo.created_by_user_id, todo.user_id),
             todo.updated_by_user_id = COALESCE(todo.updated_by_user_id, todo.user_id),
             todo.revision = COALESCE(NULLIF(todo.revision, 0), 1)
       WHERE todo.workspace_id IS NULL OR todo.created_by_user_id IS NULL OR todo.updated_by_user_id IS NULL
    `);
  }

  async ensureWorkspace(ownerUserId, type, name = "") {
    await this.ensureSchema();
    const workspaceName = name || (type === "shared" ? "MAMA 共同待办" : "个人待办");
    await this.pool.query(
      `INSERT INTO personal_todo_workspaces (owner_user_id, workspace_type, name, status)
       VALUES (:ownerUserId, :type, :workspaceName, 'active')
       ON DUPLICATE KEY UPDATE name = VALUES(name), status = 'active'`,
      { ownerUserId, type, workspaceName }
    );
    const [rows] = await this.pool.query(
      `SELECT id, owner_user_id, workspace_type, name FROM personal_todo_workspaces
        WHERE owner_user_id = :ownerUserId AND workspace_type = :type LIMIT 1`,
      { ownerUserId, type }
    );
    const workspace = rows[0];
    await this.pool.query(
      `INSERT INTO personal_todo_workspace_members
         (workspace_id, user_id, member_role, is_active, added_by_user_id)
       VALUES (:workspaceId, :ownerUserId, 'owner', 1, :ownerUserId)
       ON DUPLICATE KEY UPDATE member_role = 'owner', is_active = 1`,
      { workspaceId: workspace.id, ownerUserId }
    );
    return toWorkspace(workspace);
  }

  async getActiveWorkspaceForUser(user, { readOnly = false } = {}) {
    await this.ensureSchema();
    const userId = Number(user?.id);
    if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Invalid user");
    if (!readOnly && isMamaUser(user)) return this.ensureWorkspace(userId, "shared", "MAMA 共同待办");

    const [rows] = await this.pool.query(
      `SELECT workspace.id, workspace.owner_user_id, workspace.workspace_type, workspace.name, member.member_role
         FROM personal_todo_workspace_members AS member
         JOIN personal_todo_workspaces AS workspace
           ON workspace.id = member.workspace_id AND workspace.status = 'active'
         JOIN users AS owner_account
           ON owner_account.id = workspace.owner_user_id AND UPPER(owner_account.username) = 'MAMA'
        WHERE member.user_id = :userId AND member.is_active = 1 AND workspace.workspace_type = 'shared'
        ORDER BY workspace.id ASC LIMIT 1`,
      { userId }
    );
    if (rows.length) return toWorkspace(rows[0], rows[0].member_role);
    // 链接访问只能读取已存在且启用的工作区，不走会创建或重新激活成员的 ensureWorkspace。
    if (readOnly) {
      if (isMamaUser(user)) return null;
      const [personal] = await this.pool.execute(
        `SELECT w.id, w.owner_user_id, w.workspace_type, w.name
           FROM personal_todo_workspaces w JOIN personal_todo_workspace_members m ON m.workspace_id = w.id
          WHERE w.owner_user_id = :userId AND w.workspace_type = 'personal' AND w.status = 'active'
            AND m.user_id = :userId AND m.member_role = 'owner' AND m.is_active = 1`,
        { userId }
      );
      return personal.length ? toWorkspace(personal[0]) : null;
    }
    return this.ensureWorkspace(userId, "personal", `${user.displayName || user.username || "用户"}的个人待办`);
  }

  async getWorkspaceMembers(workspaceId) {
    await this.ensureSchema();
    const [rows] = await this.pool.query(
      `SELECT member.user_id, member.member_role, account.username, account.display_name, account.status
         FROM personal_todo_workspace_members AS member
         JOIN users AS account ON account.id = member.user_id
        WHERE member.workspace_id = :workspaceId AND member.is_active = 1
        ORDER BY CASE WHEN member.member_role = 'owner' THEN 0 ELSE 1 END, account.id ASC`,
      { workspaceId }
    );
    return rows.map((row) => ({
      userId: Number(row.user_id), username: row.username,
      displayName: row.display_name || row.username, role: row.member_role, status: row.status
    }));
  }

  async getSharedMemberIds(mamaUserId) {
    const workspace = await this.ensureWorkspace(mamaUserId, "shared", "MAMA 共同待办");
    const [rows] = await this.pool.query(
      `SELECT user_id FROM personal_todo_workspace_members
        WHERE workspace_id = :workspaceId AND is_active = 1 AND user_id <> :mamaUserId`,
      { workspaceId: workspace.id, mamaUserId }
    );
    return rows.map((row) => Number(row.user_id));
  }

  async countIncompletePersonalTodos(userId, agendaStore = null) {
    const workspace = await this.ensureWorkspace(userId, "personal", "个人待办");
    if (agendaStore) return agendaStore.personalToShared(userId, workspace.id);
    const [rows] = await this.pool.query(
      `SELECT COUNT(*) AS count FROM personal_todos
        WHERE workspace_id = :workspaceId AND is_deleted = 0 AND completed = 0`,
      { workspaceId: workspace.id }
    );
    return Number(rows[0]?.count || 0);
  }

  async setSharedMember(mamaUserId, targetUserId, options = {}) {
    await this.ensureSchema();
    const shared = await this.ensureWorkspace(mamaUserId, "shared", "MAMA 共同待办");
    const personal = await this.ensureWorkspace(targetUserId, "personal", "个人待办");
    const enabled = options.enabled === true;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      if (enabled) {
        await connection.query(
          `INSERT INTO personal_todo_workspace_members
             (workspace_id, user_id, member_role, is_active, added_by_user_id)
           VALUES (:workspaceId, :targetUserId, 'editor', 1, :mamaUserId)
           ON DUPLICATE KEY UPDATE member_role = 'editor', is_active = 1, added_by_user_id = VALUES(added_by_user_id)`,
          { workspaceId: shared.id, targetUserId, mamaUserId }
        );
      } else {
        await connection.query(
          `UPDATE personal_todo_workspace_members SET is_active = 0, added_by_user_id = :mamaUserId
            WHERE workspace_id = :workspaceId AND user_id = :targetUserId AND member_role <> 'owner'`,
          { workspaceId: shared.id, targetUserId, mamaUserId }
        );
      }
      let migratedCount = 0;
      if (enabled && options.migrateIncomplete === true && options.agendaStore) {
        migratedCount = await options.agendaStore.personalToShared(targetUserId, personal.id, shared, connection);
      } else if (enabled && options.migrateIncomplete === true) {
        const [result] = await connection.query(
          `UPDATE personal_todos
              SET workspace_id = :sharedId, user_id = :mamaUserId,
                  updated_by_user_id = :mamaUserId, revision = revision + 1
            WHERE workspace_id = :personalId AND is_deleted = 0 AND completed = 0`,
          { sharedId: shared.id, personalId: personal.id, mamaUserId }
        );
        migratedCount = Number(result.affectedRows || 0);
      }
      await connection.query(
        `INSERT INTO personal_todo_activity_logs
           (workspace_id, todo_id, actor_user_id, action, before_json, after_json)
         VALUES (:workspaceId, NULL, :mamaUserId, :action, NULL, :afterJson)`,
        {
          workspaceId: shared.id,
          mamaUserId,
          action: enabled ? "member_add" : "member_remove",
          afterJson: JSON.stringify({ targetUserId: Number(targetUserId), migratedCount })
        }
      );
      // 切换清单后永久撤掉旧链接，避免日后重新加入时恢复访问。
      await options.watchTodoStore?.keepOnlyWorkspace(targetUserId, enabled ? shared.id : personal.id, connection);
      await connection.commit();
      return { enabled, migratedCount, workspace: shared };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async findById(executor, workspaceId, id) {
    const [rows] = await executor.query(
      `SELECT ${TODO_COLUMNS} FROM personal_todos
        WHERE workspace_id = :workspaceId AND id = :id AND is_deleted = 0`,
      { workspaceId, id }
    );
    return rows.length ? toTodo(rows[0]) : null;
  }

  async appendActivity(executor, workspaceId, todoId, actorUserId, action, before, after) {
    await executor.query(
      `INSERT INTO personal_todo_activity_logs
         (workspace_id, todo_id, actor_user_id, action, before_json, after_json)
       VALUES (:workspaceId, :todoId, :actorUserId, :action, :beforeJson, :afterJson)`,
      {
        workspaceId, todoId: todoId || null, actorUserId, action,
        beforeJson: before ? JSON.stringify(before) : null,
        afterJson: after ? JSON.stringify(after) : null
      }
    );
  }

  async list(workspaceId, startDate, endDate) {
    await this.ensureSchema();
    if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) throw new Error("Invalid date range");
    const [rows] = await this.pool.query(
      `SELECT ${TODO_COLUMNS} FROM personal_todos
        WHERE workspace_id = :workspaceId AND is_deleted = 0 AND todo_date BETWEEN :startDate AND :endDate
        ORDER BY todo_date ASC, quadrant ASC, sort_order ASC, id ASC`,
      { workspaceId, startDate, endDate }
    );
    return rows.map(toTodo);
  }

  async get(workspaceId, id) {
    await this.ensureSchema();
    return this.findById(this.pool, workspaceId, id);
  }

  async create(workspace, actorUserId, todo) {
    await this.ensureSchema();
    const key = createKey(actorUserId, todo.requestId);
    const data = workspaceInput(todo);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.query(
        `INSERT INTO personal_todos
           (workspace_id, user_id, created_by_user_id, updated_by_user_id, todo_date, quadrant,
            content, completed, overflow_mode, sort_order, remind_at, reminder_state, revision, create_key)
         VALUES (:workspaceId, :ownerUserId, :actorUserId, :actorUserId, :todo_date, :quadrant,
                 :content, :completed, :overflow_mode, :sortOrder, :remind_at, :reminder_state, 1, :key)`,
        { key, workspaceId: workspace.id, ownerUserId: workspace.ownerUserId, actorUserId, ...data,
          sortOrder: Number(todo.sort_order ?? todo.sortOrder ?? 0) }
      );
      const created = await this.findById(connection, workspace.id, result.insertId);
      await this.appendActivity(connection, workspace.id, created.id, actorUserId, "create", null, created);
      await connection.commit();
      return created;
    } catch (error) {
      await connection.rollback();
      if (key && error.code === "ER_DUP_ENTRY") {
        const [rows] = await connection.query(
          `SELECT ${TODO_COLUMNS} FROM personal_todos WHERE create_key = :key AND workspace_id = :workspaceId AND is_deleted = 0`,
          { key, workspaceId: workspace.id }
        );
        return replayCreate(rows.length ? toTodo(rows[0]) : null, data);
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  async update(workspaceId, actorUserId, id, todo) {
    await this.ensureSchema();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const current = await this.findById(connection, workspaceId, id);
      if (!current) { await connection.rollback(); return null; }
      const wantedRevision = expectedRevision(todo.revision);
      if (wantedRevision !== null && wantedRevision !== current.revision) throw conflictError();
      const data = workspaceInput(todo, current);
      const [result] = await connection.query(
        `UPDATE personal_todos SET todo_date = :todo_date, quadrant = :quadrant, content = :content,
                completed = :completed, overflow_mode = :overflow_mode, sort_order = :sortOrder,
                remind_at = :remind_at, reminder_state = :reminder_state,
                updated_by_user_id = :actorUserId, revision = revision + 1
          WHERE workspace_id = :workspaceId AND id = :id AND is_deleted = 0 AND revision = :currentRevision`,
        { workspaceId, actorUserId, id, currentRevision: current.revision, ...data,
          sortOrder: Number(todo.sort_order ?? todo.sortOrder ?? current.sort_order) }
      );
      if (!result.affectedRows) throw conflictError();
      const updated = await this.findById(connection, workspaceId, id);
      await this.appendActivity(connection, workspaceId, id, actorUserId, "update", current, updated);
      await connection.commit();
      return updated;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async remove(workspaceId, actorUserId, id, revision = null) {
    await this.ensureSchema();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const current = await this.findById(connection, workspaceId, id);
      if (!current) { await connection.rollback(); return false; }
      const wantedRevision = expectedRevision(revision);
      if (wantedRevision !== null && wantedRevision !== current.revision) throw conflictError();
      const [result] = await connection.query(
        `UPDATE personal_todos SET is_deleted = 1, updated_by_user_id = :actorUserId, revision = revision + 1
          WHERE workspace_id = :workspaceId AND id = :id AND is_deleted = 0 AND revision = :currentRevision`,
        { workspaceId, actorUserId, id, currentRevision: current.revision }
      );
      if (!result.affectedRows) throw conflictError();
      await this.appendActivity(connection, workspaceId, id, actorUserId, "delete", current, null);
      await connection.commit();
      return true;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async carryoverPrevious(workspaceId, actorUserId, targetDate) {
    await this.ensureSchema();
    const sourceDate = previousDateKey(targetDate);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        `SELECT ${TODO_COLUMNS} FROM personal_todos
          WHERE workspace_id = :workspaceId AND is_deleted = 0 AND completed = 0 AND todo_date = :sourceDate`,
        { workspaceId, sourceDate }
      );
      const beforeItems = rows.map(toTodo);
      const [result] = await connection.query(
        `UPDATE personal_todos SET carryover_since = COALESCE(carryover_since, todo_date),
                reminder_state = CASE WHEN remind_at IS NULL THEN 'none' ELSE 'pending' END,
                remind_at = CASE WHEN remind_at IS NULL THEN NULL ELSE TIMESTAMP(:targetDate, TIME(remind_at)) END,
                todo_date = :targetDate, updated_by_user_id = :actorUserId, revision = revision + 1
          WHERE workspace_id = :workspaceId AND is_deleted = 0 AND completed = 0 AND todo_date = :sourceDate`,
        { workspaceId, actorUserId, sourceDate, targetDate }
      );
      for (const before of beforeItems) {
        const after = await this.findById(connection, workspaceId, before.id);
        await this.appendActivity(connection, workspaceId, before.id, actorUserId, "carryover", before, after);
      }
      await connection.commit();
      return { count: Number(result.affectedRows || 0), sourceDate, targetDate };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  // 提醒调度：列出已到期待发出的提醒（按 remind_at 升序），供调度器消费。
  async listDueReminders(limit = 50) {
    await this.ensureSchema();
    const [rows] = await this.pool.query(
      `SELECT ${TODO_COLUMNS} FROM personal_todos
        WHERE is_deleted = 0 AND completed = 0
          AND reminder_state = 'pending' AND remind_at IS NOT NULL AND remind_at <= NOW(3)
        ORDER BY remind_at ASC, id ASC
        LIMIT :limit`,
      { limit: Number(limit) || 50 }
    );
    return rows.map(toTodo);
  }

  // 锁定后复核快照；通知及设备投递任务与 sent 状态一起提交。
  async deliverDueReminder(snapshot, deliver) {
    await this.ensureSchema();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        `SELECT ${TODO_COLUMNS} FROM personal_todos
          WHERE id = :id AND is_deleted = 0 AND completed = 0
            AND reminder_state = 'pending' AND remind_at <= NOW(3)
            AND revision = :revision AND remind_at = :remindAt FOR UPDATE`,
        { id: snapshot.id, revision: snapshot.revision, remindAt: snapshot.remind_at }
      );
      if (!rows.length) { await connection.rollback(); return []; }
      const todo = toTodo(rows[0]);
      const [members] = await connection.query(
        `SELECT member.user_id AS userId FROM personal_todo_workspace_members member
          JOIN personal_todo_workspaces workspace ON workspace.id = member.workspace_id
          JOIN users account ON account.id = member.user_id
         WHERE member.workspace_id = :workspaceId AND member.is_active = 1
           AND workspace.status = 'active' AND account.status = 'active'
           AND (workspace.workspace_type = 'shared' OR member.user_id = workspace.owner_user_id)
         ORDER BY member.user_id`, { workspaceId: todo.workspace_id }
      );
      const result = await deliver(todo, members.map((member) => Number(member.userId)), connection);
      // 同步递增 revision，防止并发编辑把旧快照的 pending 状态覆盖回来。
      await connection.query("UPDATE personal_todos SET reminder_state = 'sent', revision = revision + 1 WHERE id = :id", { id: todo.id });
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  // 旧接口保留供兼容调用；正式调度改用 deliverDueReminder。
  async markReminderSent(todoId) {
    const [result] = await this.pool.query(
      `UPDATE personal_todos SET reminder_state = 'sent'
         WHERE id = :todoId AND is_deleted = 0 AND reminder_state = 'pending'`,
      { todoId: Number(todoId) }
    );
    return result.affectedRows > 0;
  }
}

export class MemoryPersonalTodoWorkspaceStore {
  constructor() {
    this.nextId = 1;
    this.nextWorkspaceId = 1;
    this.todos = new Map();
    this.workspaces = new Map();
    this.members = new Map();
    this.activityLogs = [];
    this.reminderClaims = new Set();
  }

  membershipKey(workspaceId, userId) { return `${workspaceId}:${userId}`; }

  ensureWorkspace(ownerUserId, type, name = "") {
    let workspace = [...this.workspaces.values()].find(
      (item) => item.ownerUserId === Number(ownerUserId) && item.type === type
    );
    if (!workspace) {
      workspace = { id: this.nextWorkspaceId++, ownerUserId: Number(ownerUserId), type,
        name: name || (type === "shared" ? "MAMA 共同待办" : "个人待办"),
        isShared: type === "shared", memberRole: "owner" };
      this.workspaces.set(workspace.id, workspace);
    }
    this.members.set(this.membershipKey(workspace.id, ownerUserId), {
      workspaceId: workspace.id, userId: Number(ownerUserId), role: "owner", active: true
    });
    return { ...workspace };
  }

  async ensureSchema() {}

  async getActiveWorkspaceForUser(user, { readOnly = false } = {}) {
    const userId = Number(user?.id);
    if (!readOnly && isMamaUser(user)) return this.ensureWorkspace(userId, "shared", "MAMA 共同待办");
    const membership = [...this.members.values()].find((member) =>
      member.userId === userId && member.active && this.workspaces.get(member.workspaceId)?.type === "shared"
    );
    if (membership) return { ...this.workspaces.get(membership.workspaceId), memberRole: membership.role };
    if (readOnly) {
      if (isMamaUser(user)) return null;
      const personal = [...this.workspaces.values()].find(w => w.ownerUserId === userId && w.type === "personal");
      return personal && this.members.get(this.membershipKey(personal.id, userId))?.active ? { ...personal } : null;
    }
    return this.ensureWorkspace(userId, "personal", `${user?.displayName || user?.username || "用户"}的个人待办`);
  }

  async getWorkspaceMembers(workspaceId) {
    return [...this.members.values()]
      .filter((member) => member.workspaceId === Number(workspaceId) && member.active)
      .sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : a.userId - b.userId))
      .map((member) => ({ userId: member.userId, role: member.role }));
  }

  async getSharedMemberIds(mamaUserId) {
    const workspace = this.ensureWorkspace(mamaUserId, "shared", "MAMA 共同待办");
    return [...this.members.values()].filter((member) =>
      member.workspaceId === workspace.id && member.active && member.userId !== Number(mamaUserId)
    ).map((member) => member.userId);
  }

  async countIncompletePersonalTodos(userId, agendaStore = null) {
    const workspace = this.ensureWorkspace(userId, "personal", "个人待办");
    if (agendaStore) return agendaStore.personalToShared(userId, workspace.id);
    return [...this.todos.values()].filter((todo) =>
      todo.workspace_id === workspace.id && !todo.is_deleted && !todo.completed
    ).length;
  }

  async setSharedMember(mamaUserId, targetUserId, options = {}) {
    const shared = this.ensureWorkspace(mamaUserId, "shared", "MAMA 共同待办");
    const personal = this.ensureWorkspace(targetUserId, "personal", "个人待办");
    const enabled = options.enabled === true;
    let migratedCount = 0;
    if (enabled && options.migrateIncomplete === true && options.agendaStore) {
      migratedCount = await options.agendaStore.personalToShared(targetUserId, personal.id, shared);
    } else if (enabled && options.migrateIncomplete === true) {
      for (const todo of this.todos.values()) {
        if (todo.workspace_id === personal.id && !todo.is_deleted && !todo.completed) {
          todo.workspace_id = shared.id;
          todo.user_id = Number(mamaUserId);
          todo.updated_by_user_id = Number(mamaUserId);
          todo.revision += 1;
          migratedCount += 1;
        }
      }
    }
    await options.watchTodoStore?.keepOnlyWorkspace(targetUserId, enabled ? shared.id : personal.id);
    this.members.set(this.membershipKey(shared.id, targetUserId), {
      workspaceId: shared.id, userId: Number(targetUserId), role: "editor", active: enabled
    });
    this.activityLogs.push({
      workspaceId: shared.id,
      todoId: null,
      actorUserId: Number(mamaUserId),
      action: enabled ? "member_add" : "member_remove",
      targetUserId: Number(targetUserId),
      migratedCount
    });
    return { enabled, migratedCount, workspace: shared };
  }

  async list(workspaceId, startDate, endDate) {
    if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) throw new Error("Invalid date range");
    return [...this.todos.values()].filter((todo) =>
      todo.workspace_id === Number(workspaceId) && !todo.is_deleted
      && todo.todo_date >= startDate && todo.todo_date <= endDate
    ).sort((a, b) => a.todo_date.localeCompare(b.todo_date) || a.id - b.id).map(toTodo);
  }

  async get(workspaceId, id) {
    const row = this.todos.get(Number(id));
    return row && !row.is_deleted && row.workspace_id === Number(workspaceId) ? toTodo(row) : null;
  }

  async create(workspace, actorUserId, todo) {
    const key = createKey(actorUserId, todo.requestId);
    const data = workspaceInput(todo);
    const prior = key && [...this.todos.values()].find(row => row.create_key === key);
    if (prior) return replayCreate(await this.get(workspace.id, prior.id), data);
    const record = {
      create_key: key,
      id: this.nextId++, workspace_id: Number(workspace.id), user_id: Number(workspace.ownerUserId),
      created_by_user_id: Number(actorUserId), updated_by_user_id: Number(actorUserId),
      ...data, carryover_since: null,
      sort_order: Number(todo.sort_order ?? todo.sortOrder ?? 0), revision: 1, is_deleted: false,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString()
    };
    this.todos.set(record.id, record);
    this.activityLogs.push({ workspaceId: workspace.id, todoId: record.id, actorUserId, action: "create" });
    return toTodo(record);
  }

  async update(workspaceId, actorUserId, id, todo) {
    const record = this.todos.get(Number(id));
    if (!record || record.workspace_id !== Number(workspaceId) || record.is_deleted) return null;
    const wantedRevision = expectedRevision(todo.revision);
    if (wantedRevision !== null && wantedRevision !== record.revision) throw conflictError();
    Object.assign(record, workspaceInput(todo, toTodo(record)));
    record.sort_order = Number(todo.sort_order ?? todo.sortOrder ?? record.sort_order);
    record.updated_by_user_id = Number(actorUserId);
    record.revision += 1;
    record.updated_at = new Date().toISOString();
    this.activityLogs.push({ workspaceId, todoId: record.id, actorUserId, action: "update" });
    return toTodo(record);
  }

  async remove(workspaceId, actorUserId, id, revision = null) {
    const record = this.todos.get(Number(id));
    if (!record || record.workspace_id !== Number(workspaceId) || record.is_deleted) return false;
    const wantedRevision = expectedRevision(revision);
    if (wantedRevision !== null && wantedRevision !== record.revision) throw conflictError();
    record.is_deleted = true;
    record.updated_by_user_id = Number(actorUserId);
    record.revision += 1;
    this.activityLogs.push({ workspaceId, todoId: record.id, actorUserId, action: "delete" });
    return true;
  }

  async carryoverPrevious(workspaceId, actorUserId, targetDate) {
    const sourceDate = previousDateKey(targetDate);
    let count = 0;
    for (const todo of this.todos.values()) {
      if (todo.workspace_id === Number(workspaceId) && !todo.is_deleted && !todo.completed && todo.todo_date === sourceDate) {
        todo.carryover_since = todo.carryover_since || todo.todo_date;
        Object.assign(todo, normalizeTodoInput({ todo_date: targetDate }, todo));
        todo.updated_by_user_id = Number(actorUserId);
        todo.revision += 1;
        this.activityLogs.push({ workspaceId, todoId: todo.id, actorUserId, action: "carryover" });
        count += 1;
      }
    }
    return { count, sourceDate, targetDate };
  }

  // 提醒调度：与 MySql 版语义一致，便于测试与内存模式复用。
  async listDueReminders(limit = 50) {
    const now = new Date();
    return [...this.todos.values()]
      .filter((todo) => !todo.is_deleted && !todo.completed
        && todo.reminder_state === "pending" && todo.remind_at && new Date(todo.remind_at) <= now)
      .sort((a, b) => String(a.remind_at).localeCompare(String(b.remind_at)) || a.id - b.id)
      .slice(0, Number(limit) || 50)
      .map(toTodo);
  }

  async deliverDueReminder(snapshot, deliver) {
    if (this.reminderClaims.has(snapshot.id)) return [];
    const todo = this.todos.get(snapshot.id);
    if (!todo || todo.is_deleted || todo.completed || todo.reminder_state !== "pending"
      || todo.revision !== snapshot.revision || todo.remind_at !== snapshot.remind_at
      || new Date(todo.remind_at) > new Date()) return [];
    this.reminderClaims.add(todo.id);
    try {
      const workspace = this.workspaces.get(todo.workspace_id);
      const members = await this.getWorkspaceMembers(todo.workspace_id);
      const recipients = members.filter((member) => member.status !== "disabled"
        && (workspace?.isShared || member.userId === workspace?.ownerUserId)).map((member) => member.userId);
      const result = await deliver(toTodo(todo), recipients, null);
      todo.reminder_state = "sent";
      todo.revision += 1;
      return result;
    } finally { this.reminderClaims.delete(todo.id); }
  }

  async markReminderSent(todoId) {
    const record = this.todos.get(Number(todoId));
    if (!record || record.is_deleted || record.reminder_state !== "pending") return false;
    record.reminder_state = "sent";
    return true;
  }
}
