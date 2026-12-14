import { dateName, isDateKey } from "./calendarDates.js";

// 输入保持服务端的象限、手工排序、编号顺序，稳定排序只提前当天的有效提醒。
export function groupCalendarTodos(items, workspaceId, start, end, completed = false) {
  const seen = new Set(),
    groups = new Map();
  for (const item of items) {
    const date = item.todo_date;
    if (
      String(item.workspace_id) !== String(workspaceId) ||
      Boolean(item.completed) !== completed ||
      !item.id ||
      seen.has(item.id) ||
      !isDateKey(date) ||
      date < start ||
      date > end
    )
      continue;
    seen.add(item.id);
    const reminder = /^(\d{4}-\d{2}-\d{2})[ T]([01]\d:[0-5]\d|2[0-3]:[0-5]\d)(?::[0-5]\d)?$/.exec(
      item.remind_at,
    );
    const active = reminder && isDateKey(reminder[1]) && !["canceled", "none"].includes(item.reminder_state);
    const time = active && reminder[1] === date ? reminder[2] : "";
    const other =
      active && !time
        ? dateName(reminder[1], reminder[1].slice(0, 4) !== date.slice(0, 4)) + " " + reminder[2] + " 提醒"
        : "";
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push({
      ...item,
      workspaceId,
      date,
      content: item.content,
      time,
      other,
      label: completed
        ? "已完成"
        : (time ? time + " 提醒" : other || "未定时") +
          (active && item.reminder_state === "sent" ? " · 已提醒" : ""),
    });
  }
  for (const rows of groups.values()) rows.sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
  return groups;
}
