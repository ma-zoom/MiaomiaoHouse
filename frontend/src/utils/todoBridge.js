import { dayOffset, daysBetween, isDateKey, shanghaiToday } from "./calendarDates.js";
import { nowInChina, stamp } from "../../../shared/calendarEvents.mjs";

export function todoRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function recentTodoRange(today = shanghaiToday()) {
  return [dayOffset(today, -1), dayOffset(today, 7)];
}

export function recentTodos(rows, range) {
  return rows.filter((row) => !row.completed && row.todo_date >= range[0] && row.todo_date <= range[1]);
}

// 只有仍待投递的提醒随任务移动，跨日时保留相对天数。
export function shiftedReminder(item, date) {
  if (!item?.remind_at || item.reminder_state !== "pending" || item.completed) return null;
  const delta = daysBetween(item.todo_date, date);
  const origin = item.remind_at.slice(0, 10);
  if (delta == null || !isDateKey(origin)) return null;
  const day = dayOffset(origin, delta);
  return day ? day + " " + item.remind_at.slice(11) : null;
}

export function pastReminder(value, now = nowInChina()) {
  return !!value && value.slice(0, 16).replace(" ", "T") < stamp(now);
}

export function todoTarget(task) {
  return { date: task.todo_date, todoId: String(task.id), workspaceId: String(task.workspace_id) };
}

export function validTarget(query) {
  if (!isDateKey(query.date)) return false;
  return [query.todoId, query.workspaceId].every(
    (value) => typeof value === "string" && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)),
  );
}

// 只广播失效信号，接收页重新按自己当前的权限读取。
export function listenForTodos(reload) {
  const listener = (event) => {
    if (event.key === "personal-todos:changed") reload();
  };
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}
