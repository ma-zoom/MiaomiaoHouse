import { stamp, nowInChina } from "../../shared/calendarEvents.mjs";

export const PICKUP_CODE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS personal_pickup_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  workspace_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  item_name VARCHAR(120) NOT NULL DEFAULT '',
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  request_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  line_number SMALLINT UNSIGNED NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  picked_at_ms BIGINT UNSIGNED NULL,
  picked_by_user_id BIGINT UNSIGNED NULL,
  deleted_at DATETIME(3) NULL,
  UNIQUE KEY uk_pickup_import (workspace_id, created_by_user_id, request_id, line_number),
  INDEX idx_pickup_active (workspace_id, deleted_at, picked_at_ms, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
`;

const dayMs = 86400000;
function dayStart(time) {
  return Date.parse(stamp(nowInChina(time)).slice(0, 10) + "T00:00:00+08:00");
}

export async function pickupSnapshot(store, workspaceId) {
  const start = dayStart(Date.now());
  const rows = await store.list(workspaceId, start);
  const items = rows.map(row => ({
    id: "pickup-" + row.id, code: row.code, name: row.item_name,
    revision: row.revision, done: row.picked_at_ms != null
  }));
  return { workspaceId, items, refreshAfter: Math.max(0, start + dayMs - Date.now()) };
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

// 同一批次超时后可原样重试，编辑过的记录不能被重放覆盖。
function replay(previous, items) {
  if (!previous.length) return false;
  if (previous.length !== items.length || previous.some((row, i) =>
    row.deleted_at || row.code !== items[i].code || row.item_name !== items[i].name)) {
    fail(409, "这批取件码已保存且内容有变化，请刷新后核对。");
  }
  return true;
}

function change(row, actorId, action) {
  const now = Date.now();
  if (!row || row.deleted_at || (row.picked_at_ms != null && row.picked_at_ms < dayStart(now))) {
    fail(404, "取件码已删除或已过展示时间。");
  }
  if (action.type === "complete" && row.picked_at_ms != null) return false;
  if (row.revision !== action.revision) fail(409, "取件码已变更，请核对最新内容后重试。");
  switch (action.type) {
    case "edit":
      row.code = action.code;
      row.item_name = action.name;
      break;
    case "complete":
      row.picked_at_ms = now;
      row.picked_by_user_id = actorId;
      break;
    case "reopen":
      row.picked_at_ms = row.picked_by_user_id = null;
      break;
    case "delete":
      row.deleted_at = new Date(now);
      break;
    default:
      fail(400, "取件操作无效。");
  }
  row.revision++;
  return true;
}

export class MySqlPickupCodeStore {
  constructor(pool) { this.pool = pool; }

  async list(workspaceId, start) {
    const [rows] = await this.pool.execute(
      `SELECT id, code, item_name, revision, picked_at_ms FROM personal_pickup_codes
       WHERE workspace_id = ? AND deleted_at IS NULL AND (picked_at_ms IS NULL OR picked_at_ms >= ?)
       ORDER BY id`, [workspaceId, start]);
    return rows;
  }

  async write(workspaceId, actorId, action) {
    const db = await this.pool.getConnection();
    try {
      await db.beginTransaction();
      // 与成员退出及同一账号的并发导入互斥，取件状态另按记录加锁。
      const [members] = await db.execute(
        `SELECT user_id FROM personal_todo_workspace_members
         WHERE workspace_id = ? AND user_id = ? AND is_active = 1 AND member_role IN ('owner','editor')
         FOR UPDATE`, [workspaceId, actorId]);
      if (!members.length) fail(403, "清单权限已变化。");
      if (action.type === "import") {
        const batch = [workspaceId, actorId, action.requestId];
        const [previous] = await db.execute(
          `SELECT code, item_name, deleted_at FROM personal_pickup_codes
           WHERE workspace_id = ? AND created_by_user_id = ? AND request_id = ? ORDER BY line_number`, batch);
        if (!replay(previous, action.items)) {
          const values = action.items.map(({ code, name }, i) => [...batch, i, code, name]);
          await db.query(
            `INSERT INTO personal_pickup_codes
             (workspace_id, created_by_user_id, request_id, line_number, code, item_name) VALUES ?`, [values]);
        }
      } else {
        const [[row]] = await db.execute(
          `SELECT code, item_name, revision, picked_at_ms, picked_by_user_id, deleted_at
           FROM personal_pickup_codes WHERE workspace_id = ? AND id = ? FOR UPDATE`, [workspaceId, action.id]);
        if (change(row, actorId, action)) {
          await db.execute(
            `UPDATE personal_pickup_codes SET code = ?, item_name = ?, revision = ?, picked_at_ms = ?,
               picked_by_user_id = ?, deleted_at = ? WHERE workspace_id = ? AND id = ?`,
            [row.code, row.item_name, row.revision, row.picked_at_ms, row.picked_by_user_id, row.deleted_at,
              workspaceId, action.id]);
        }
      }
      await db.commit();
    } catch (error) {
      await db.rollback();
      throw error;
    } finally {
      db.release();
    }
  }
}

export class MemoryPickupCodeStore {
  rows = [];
  async list(workspaceId, start) {
    return this.rows.filter(row => row.workspaceId === workspaceId && !row.deleted_at &&
      (row.picked_at_ms == null || row.picked_at_ms >= start));
  }
  async write(workspaceId, actorId, action) {
    if (action.type === "import") {
      const previous = this.rows.filter(row => row.workspaceId === workspaceId &&
        row.actorId === actorId && row.requestId === action.requestId);
      if (replay(previous, action.items)) return;
      for (const { code, name } of action.items) {
        this.rows.push({ id: this.rows.length + 1, workspaceId, actorId, requestId: action.requestId,
          code, item_name: name, revision: 1, picked_at_ms: null });
      }
    } else {
      change(this.rows.find(row => row.workspaceId === workspaceId && String(row.id) === action.id), actorId, action);
    }
  }
}
