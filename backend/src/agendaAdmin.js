import { agendaWindows } from "../../shared/agendaItems.mjs";
import { expandRecord } from "./agendaDomain.js";

// 管理端待办数据仅来自工作区。私人日程和工作区事项的备注、地点均不进入管理端结果。
export async function adminAgendaTodos(store, pool, { userId, startDate, endDate }, summary = false) {
  agendaWindows(startDate, endDate);
  const [metadata] = await pool.query(
    `SELECT w.id AS workspaceId,w.workspace_type AS workspaceType,
    w.name AS workspaceName,u.id AS userId,u.username,u.display_name AS displayName,u.role,u.status
    FROM personal_todo_workspaces w JOIN users u ON u.id=w.owner_user_id
    WHERE (:userId IS NULL OR u.id=:userId)`,
    { userId },
  );
  const workspaces = new Map(metadata.map((w) => [String(w.workspaceId), w]));
  const records = await store.transaction((tx) => tx.workspaceRecords(userId, startDate, endDate));
  const counts = new Map(),
    items = [];
  for (const record of records) {
    const { item } = record;
    const workspace = workspaces.get(item.workspace_id);
    if (
      !workspace ||
      workspace.workspaceType !== item.visibility ||
      String(workspace.userId) !== item.owner_user_id
    )
      continue;
    for (const entry of expandRecord(record, startDate, endDate)) {
      // 管理端按事项开始日期统计，跨天事项只统计一次。
      if (entry.date < startDate || entry.date > endDate) continue;
      const completed = entry.status === "done";
      const key = Number(workspace.userId);
      const row = counts.get(key) ?? { todoCount: 0, completedTodoCount: 0 };
      row.todoCount++;
      if (completed) row.completedTodoCount++;
      counts.set(key, row);
      if (summary) continue;
      const legacy = record.legacyKey ?? record.ref?.source_key;
      items.push({
        ...workspace,
        id:
          legacy?.startsWith("todo/") &&
          entry.repeat === "none" &&
          Number.isSafeInteger(Number(legacy.slice(5)))
            ? Number(legacy.slice(5))
            : entry.occurrenceKey,
        recordDate: entry.date,
        content: entry.title,
        quadrant: entry.quadrant,
        completed,
        sortOrder: entry.sortOrder,
        overflowMode: entry.overflowMode,
        carryoverSince: item.carryover_since,
        creatorUserId: Number(item.created_by_user_id) || null,
        createdAt: item.created_at,
        updatedAt: item.updated_at,
      });
    }
  }
  if (summary) return counts;
  items.sort(
    (a, b) =>
      b.recordDate.localeCompare(a.recordDate) ||
      a.userId - b.userId ||
      a.quadrant - b.quadrant ||
      a.sortOrder - b.sortOrder ||
      String(a.id).localeCompare(String(b.id)),
  );
  return items;
}
