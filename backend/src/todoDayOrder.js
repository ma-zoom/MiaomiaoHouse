import { validDay } from "../../shared/calendarEvents.mjs";
import { listAgenda } from "./agendaService.js";

export const TODO_DAY_ORDER_SQL = `
CREATE TABLE IF NOT EXISTS personal_todo_day_orders (
  workspace_id BIGINT UNSIGNED NOT NULL,
  todo_date DATE NOT NULL,
  ordered_ids JSON NOT NULL,
  revision INT UNSIGNED NOT NULL,
  PRIMARY KEY (workspace_id, todo_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
`;

function conflict() {
  throw Object.assign(new Error("待办或排序已有变化，请刷新后重新排序。"), { status: 409 });
}

export class MySqlTodoDayOrders {
  constructor(pool) { this.pool = pool; }

  async read(workspaceId, from, to) {
    const [rows] = await this.pool.execute(
      `SELECT DATE_FORMAT(todo_date, '%Y-%m-%d') AS day_key, ordered_ids, revision
       FROM personal_todo_day_orders WHERE workspace_id = ? AND todo_date BETWEEN ? AND ?`,
      [workspaceId, from, to]
    );
    return rows.map(row => ({
      date: row.day_key, revision: row.revision,
      ids: typeof row.ordered_ids === "string" ? JSON.parse(row.ordered_ids) : row.ordered_ids
    }));
  }

  async save(workspaceId, userId, { date, ids, revision }) {
    // 清单权限和排序版本均在同一条写入语句内检查，不改动事项本身。
    const member = `m.workspace_id = ? AND m.user_id = ? AND m.is_active = 1 AND m.member_role IN ('owner','editor')`;
    try {
      const [result] = revision
        ? await this.pool.execute(
          `UPDATE personal_todo_day_orders o JOIN personal_todo_workspace_members m ON o.workspace_id = m.workspace_id
           SET o.ordered_ids = ?, o.revision = o.revision + 1 WHERE ${member} AND o.todo_date = ? AND o.revision = ?`,
          [JSON.stringify(ids), workspaceId, userId, date, revision])
        : await this.pool.execute(
          `INSERT INTO personal_todo_day_orders (workspace_id, todo_date, ordered_ids, revision)
           SELECT m.workspace_id, ?, ?, 1 FROM personal_todo_workspace_members m WHERE ${member}`,
          [date, JSON.stringify(ids), workspaceId, userId]);
      if (result.affectedRows !== 1) conflict();
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") conflict();
      throw error;
    }
  }
}

export class MemoryTodoDayOrders {
  rows = new Map();

  async read(workspaceId, from, to) {
    return [...this.rows.values()].filter(row => row.workspaceId === Number(workspaceId) && row.date >= from && row.date <= to);
  }

  async save(workspaceId, userId, { date, ids, revision }) {
    const key = workspaceId + "/" + date;
    if ((this.rows.get(key)?.revision ?? 0) !== revision) conflict();
    this.rows.set(key, { workspaceId: Number(workspaceId), date, ids, revision: revision + 1 });
  }
}

// 只返回本次查询实际可见的编号。共同清单中的个人日历记录不可被其他成员或手表读取。
export async function visibleDayOrders(store, workspaceId, from, to, items) {
  const visible = new Set(items.map(item => String(item.occurrenceKey ?? item.id)));
  const result = {};
  for (const { date, ids, revision } of await store.read(workspaceId, from, to)) {
    result[date] = { revision, ids: ids.filter(id => visible.has(id)) };
  }
  return result;
}

export function saveTodoDayOrder({ store, todos, agenda, viewerFor, resolveWorkspace }) {
  return async (req, res, next) => {
    try {
      const { date, ids, revision, expectedWorkspaceId } = req.body || {};
      if (!Number.isSafeInteger(expectedWorkspaceId) || typeof date !== "string" || !validDay(date)
        || !Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(ids) || ids.length < 2
        || ids.some(id => typeof id !== "string") || new Set(ids).size !== ids.length) {
        return res.status(400).json({ message: "待办顺序参数不正确。" });
      }
      const workspace = await resolveWorkspace(req);
      if (!["editor", "owner"].includes(workspace.memberRole)) {
        return res.status(403).json({ message: "没有调整此清单的权限。" });
      }
      const user = req.auth.session.user;
      let items;
      if (agenda) {
        const viewer = await viewerFor(user);
        const result = await listAgenda(agenda, viewer, { view: "list", from: date, to: date });
        if (result.workspaceId !== String(workspace.id)) conflict();
        items = result.items;
      } else {
        items = await todos.list(workspace.id, date, date);
      }
      const visible = new Set(items.map(item => String(item.occurrenceKey ?? item.id)));
      if (ids.length !== visible.size || ids.some(id => !visible.has(id))) conflict();
      const [previous] = await store.read(workspace.id, date, date);
      if ((previous?.revision ?? 0) !== revision) conflict();

      // 共同清单中各成员可见的私人日程可能不同。只替换本次有权排序的位置。
      let saved = ids;
      if (agenda && workspace.isShared && previous) {
        let index = 0;
        saved = previous.ids.map(id => visible.has(id) ? ids[index++] : id);
        saved.push(...ids.slice(index));
      }
      await store.save(workspace.id, user.id, { date, ids: saved, revision });
      res.json({ date, ids, revision: revision + 1, workspaceId: workspace.id });
    } catch (error) { next(error); }
  };
}
