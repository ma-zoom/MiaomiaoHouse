import { dayOffset, weekday } from "./calendarDates.js";
import { annualNotices } from "./calendarHolidays.js";
import { shiftWorkday } from "./calendarWorkdays.js";
import { recentTodoRange } from "./todoBridge.js";

export const filterNames = {
  day: "当天全部",
  open: "未完成",
  done: "已完成",
  recent: "近期未完成",
  backlog: "遗留待办",
};

// 遗留按任务开始日分段，跨日安排结束前不算遗留，不重复列入相邻区间。
export function planningRange(filter, selected, today) {
  if (filter === "backlog") return [dayOffset(selected, -29), selected];
  if (filter === "recent") return recentTodoRange(today);
  return [selected, selected];
}

export function backlogTasks(rows, range, today) {
  return rows.filter(
    (row) =>
      isPendingTask(row) &&
      row.todo_date >= range[0] &&
      row.todo_date <= range[1] &&
      row.todo_date < today &&
      (!row.entry?.end || row.entry.end <= today + "T00:00"),
  );
}

export function isPendingTask(task) {
  return task.entry ? task.entry.status === "open" : !task.completed;
}

// 筛选只改变列表可见项。日进度与各象限的完成进度始终按完整日期计算。
export function taskProgress(rows) {
  let done = 0, pending = 0;
  for (const row of rows) {
    if (row.completed) done++;
    else if (isPendingTask(row)) pending++;
  }
  return { total: done + pending, done, pending };
}

export function planningTargets(today, overrides, ready) {
  const next = shiftWorkday(today, 1, overrides);
  return [
    { key: "today", label: "今天", date: today },
    { key: "tomorrow", label: "明天", date: dayOffset(today, 1) },
    {
      key: "workday",
      label: "下一工作日",
      date: next,
      estimate: !ready || !annualNotices[today.slice(0, 4)] || !annualNotices[next.slice(0, 4)],
    },
    { key: "monday", label: "下周一", date: dayOffset(today, 7 - weekday(today)) },
  ];
}
export function needsIndividualEdit(row) {
  return !!(row.remind_at || row.entry?.reminder || (row.entry && row.entry.repeat !== "none"));
}
