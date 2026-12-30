export const PERSISTENT_TODO_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS personal_persistent_todos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  workspace_id BIGINT UNSIGNED NOT NULL,
  content VARCHAR(500) NOT NULL,
  sort_order INT UNSIGNED NULL,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  request_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  deleted_by_user_id BIGINT UNSIGNED NULL,
  UNIQUE KEY uk_persistent_request (workspace_id, created_by_user_id, request_id),
  INDEX idx_persistent_list (workspace_id, deleted_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
`;

// 使用独立编号，避免把长期项的编号误传给普通待办的完成、编辑等接口。
function present(row) {
  return { id: "long-" + row.id, content: row.content };
}

function replay(row, content) {
  if (!row || row.deleted_at || row.content !== content) {
    throw Object.assign(new Error("上次提交的长期待办已变化，请刷新清单。"), { status: 409 });
  }
  return present(row);
}

// 未排序的旧数据和新增项都按创建顺序排在手动排序之后。
const listSql = `SELECT id, content FROM personal_persistent_todos
  WHERE workspace_id = :workspaceId AND deleted_at IS NULL
  ORDER BY sort_order IS NULL, sort_order, id`;

function orderedRows(rows, originalIds, ids) {
  const matches = keys => rows.length === keys.length && rows.every((row, i) => "long-" + row.id === keys[i]);
  // 重试时若已按本次请求排好，直接返回成功。其他成员增删或调序后拒绝覆盖。
  if (matches(ids)) return rows;
  if (!matches(originalIds)) {
    throw Object.assign(new Error("长期待办已变化，请刷新清单后重新排序。"), { status: 409 });
  }
  const byId = new Map(rows.map(row => ["long-" + row.id, row]));
  return ids.map(id => byId.get(id));
}

export class MySqlPersistentTodoStore {
  constructor(pool) { this.pool = pool; }

  async list(workspaceId) {
    const [rows] = await this.pool.execute(listSql, { workspaceId });
    return rows.map(present);
  }

  async reorder(workspaceId, actorId, originalIds, ids) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [members] = await connection.execute(
        `SELECT user_id FROM personal_todo_workspace_members
          WHERE workspace_id = :workspaceId AND user_id = :actorId AND is_active = 1
            AND member_role IN ('owner','editor') FOR SHARE`, { workspaceId, actorId }
      );
      if (!members.length) throw Object.assign(new Error("清单权限已变化。"), { status: 403 });
      const [rows] = await connection.execute(listSql + " FOR UPDATE", { workspaceId });
      const ordered = orderedRows(rows, originalIds, ids);
      if (rows !== ordered) {
        await connection.execute(
          `UPDATE personal_persistent_todos t
           JOIN JSON_TABLE(?, '$[*]' COLUMNS (
             position_no FOR ORDINALITY, todo_id BIGINT UNSIGNED PATH '$'
           )) AS positions ON positions.todo_id = t.id
           SET t.sort_order = positions.position_no
           WHERE t.workspace_id = ? AND t.deleted_at IS NULL`,
          [JSON.stringify(ordered.map(row => row.id)), workspaceId]
        );
      }
      await connection.commit();
      return ordered.map(present);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async create(workspaceId, actorId, content, requestId) {
    const params = { workspaceId, actorId, content, requestId };
    try {
      // 写入时再次核对有效成员，防止已离开共同清单的用户写入旧清单。
      const [result] = await this.pool.execute(
        `INSERT INTO personal_persistent_todos (workspace_id, content, created_by_user_id, request_id)
         SELECT workspace_id, :content, user_id, :requestId FROM personal_todo_workspace_members
         WHERE workspace_id = :workspaceId AND user_id = :actorId AND is_active = 1
           AND member_role IN ('owner','editor')`, params
      );
      if (!result.affectedRows) throw Object.assign(new Error("清单权限已变化。"), { status: 403 });
      return present({ id: result.insertId, content });
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      const [[row]] = await this.pool.execute(
        `SELECT id, content, deleted_at FROM personal_persistent_todos
         WHERE workspace_id = :workspaceId AND created_by_user_id = :actorId AND request_id = :requestId`, params
      );
      return replay(row, content);
    }
  }

  async remove(workspaceId, actorId, id) {
    const [result] = await this.pool.execute(
      `UPDATE personal_persistent_todos AS t
         JOIN personal_todo_workspace_members AS m ON m.workspace_id = t.workspace_id AND m.user_id = :actorId
          SET t.deleted_at = NOW(3), t.deleted_by_user_id = :actorId
        WHERE t.workspace_id = :workspaceId AND t.id = :id AND t.deleted_at IS NULL
          AND m.is_active = 1 AND m.member_role IN ('owner','editor')`,
      { workspaceId, actorId, id }
    );
    return result.affectedRows === 1;
  }
}

export class MemoryPersistentTodoStore {
  rows = new Map();

  activeRows(workspaceId) {
    return [...this.rows.values()].filter(row => row.workspaceId === workspaceId && !row.deleted_at)
      .sort((a, b) => (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) || a.id - b.id);
  }

  async list(workspaceId) {
    return this.activeRows(workspaceId).map(present);
  }

  async reorder(workspaceId, actorId, originalIds, ids) {
    const ordered = orderedRows(this.activeRows(workspaceId), originalIds, ids);
    ordered.forEach((row, i) => { row.sort_order = i + 1; });
    return ordered.map(present);
  }

  async create(workspaceId, actorId, content, requestId) {
    const prior = [...this.rows.values()].find(row =>
      row.workspaceId === workspaceId && row.actorId === actorId && row.requestId === requestId);
    if (prior) return replay(prior, content);
    const row = { id: this.rows.size + 1, workspaceId, content, actorId, requestId };
    this.rows.set(row.id, row);
    return present(row);
  }

  async remove(workspaceId, actorId, id) {
    const row = this.rows.get(id);
    if (!row || row.workspaceId !== workspaceId || row.deleted_at) return false;
    row.deleted_at = new Date();
    row.deleted_by_user_id = actorId;
    return true;
  }
}
