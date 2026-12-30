import { addDays, repeatLabels } from "../../../shared/calendarEvents.mjs";
import { selectAgenda } from "../../../shared/agendaItems.mjs";
import { dailyEvents } from "./calendarEventLayout.js";

export function scopeText(entry) {
  return entry.visibility === "private" ? "仅自己" : entry.visibility === "shared" ? "共同清单" : "个人清单";
}
export function timeText(entry) {
  if (entry.kind === "date") return "未定时";
  if (entry.kind === "allDay") return "全天";
  const end = entry.end.slice(0, 10);
  const prefix = end === entry.date ? "" : end === addDays(entry.date, 1) ? "次日" : end.slice(5) + " ";
  return entry.start.slice(11) + "–" + prefix + entry.end.slice(11);
}
export function taskInfo(entry) {
  return [
    scopeText(entry),
    entry.kind === "date" ? null : timeText(entry),
    entry.repeat !== "none" ? repeatLabels[entry.repeat] : null,
    entry.status === "unmarked" ? "历史未标记" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function asTask(entry) {
  return {
    id: entry.occurrenceKey,
    entry,
    content: entry.title,
    todo_date: entry.date,
    completed: entry.status === "done",
    quadrant: entry.quadrant,
    sort_order: entry.sortOrder,
    revision: entry.version,
    workspace_id: entry.workspaceId,
    carryover_since: entry.carryoverSince,
    remind_at: entry.reminder?.at?.replace("T", " ") ?? null,
    reminder_state: entry.reminder?.state ?? (entry.reminder ? "pending" : "none"),
  };
}
export function taskDays(rows, from, to) {
  const days = new Map();
  for (const row of rows) {
    const e = row.entry;
    const last = e?.end
      ? e.end.endsWith("T00:00")
        ? addDays(e.end.slice(0, 10), -1)
        : e.end.slice(0, 10)
      : row.todo_date;
    for (
      let day = row.todo_date < from ? from : row.todo_date;
      day && day <= last && day <= to;
      day = addDays(day, 1)
    ) {
      if (!days.has(day)) days.set(day, []);
      days.get(day).push(row);
    }
  }
  return days;
}
// 翻到远处月份时只取可见日历与当前清单两个窗口，避免读取中间整年的实例。
export async function readAgendaList(fetchWindow, month, selected) {
  const separated = month[1] < selected[0] || selected[1] < month[0];
  const from = month[0] < selected[0] ? month[0] : selected[0];
  const to = month[1] > selected[1] ? month[1] : selected[1];
  const windows = separated ? [month, selected] : [[from, to]];
  const responses = await Promise.all(
    windows.map(([from, to]) => fetchWindow(agendaQuery("list", from, to))),
  );
  const workspaceId = responses[0].workspaceId;
  if (responses.some((r) => r.workspaceId !== workspaceId))
    throw Object.assign(new Error("清单已切换，请刷新后再试。"), { status: 409 });
  const items = selectAgenda(
    responses.flatMap((result) => result.items),
    from,
    to,
  );
  const orders = Object.assign({}, ...responses.map(result => result.orders));
  return { workspaceId, items, orders };
}
export function recentAgenda(rows, [from, to]) {
  return rows.filter(
    (row) =>
      row.entry.status === "open" &&
      row.todo_date <= to &&
      (row.todo_date >= from || row.entry.end > from + "T00:00"),
  );
}
export function agendaWindow(rows, from, to) {
  const items = selectAgenda(rows, from, to);
  const timed = items
    .filter((i) => i.kind !== "date")
    .map((entry) => ({
      ...entry,
      id: entry.itemId,
      allDay: entry.kind === "allDay",
      series: entry.repeat !== "none",
      entry,
    }));
  const groups = dailyEvents(timed, from, to),
    tasks = new Map(),
    marked = new Set(groups.keys());
  for (const entry of items) {
    if (entry.kind !== "date") continue;
    if (!tasks.has(entry.date)) tasks.set(entry.date, []);
    tasks.get(entry.date).push({ ...entry, key: entry.occurrenceKey, label: "未定时", entry });
    marked.add(entry.date);
  }
  return { groups, tasks, marked };
}
export function calendarRows(events, tasks, finished, unified) {
  if (unified) return [...events, ...tasks];
  return [
    ...events.map((event) => ({ ...event, key: "event:" + event.key, legacyEvent: true })),
    ...[...tasks, ...finished].map((task) => ({
      key: "todo:" + task.id,
      title: task.content,
      label: task.label,
      status: task.completed ? "done" : "open",
      task,
    })),
  ];
}
// 月格优先显示未完成待办，同时给当天日程留一个位置。格内最多三行，实际行数由可用高度决定。
export function monthPreviews(events, tasks) {
  const previews = [];
  const total = events.length + tasks.length;
  const limit = Math.min(3, total);
  if (!limit) return previews;
  function add(item, event) {
    if (!item || previews.length === limit) return;
    previews.push({
      key: (event ? "event:" : "todo:") + (item.key ?? item.id),
      title: item.title ?? item.content,
      time: event ? (item.allDay ? "全天" : item.label.slice(0, 5)) : "",
      done: item.status === "done",
      remaining: total - previews.length - 1,
    });
  }
  for (const done of [false, true]) {
    const matches = (item) => (item.status === "done") === done;
    const todos = tasks.filter(matches);
    const schedule = events.filter(matches);
    for (let i = 0; i < Math.max(todos.length, schedule.length); i++) {
      add(todos[i], false);
      add(schedule[i], true);
      if (previews.length === limit) return previews;
    }
  }
  return previews;
}
export function monthStats(cells) {
  const items = new Map();
  for (const cell of cells)
    if (cell && !cell.style.adj) for (const row of cell.arrangements) items.set(row.key, row);
  const unique = [...items.values()];
  return {
    total: unique.length,
    open: unique.filter((item) => item.status === "open").length,
    done: unique.filter((item) => item.status === "done").length,
  };
}
export function agendaAccess(view, workspaceId) {
  return {
    view,
    ...(workspaceId
      ? {
          expectedWorkspaceId: String(workspaceId),
          ...(view === "calendar" ? { calendarWorkspaceId: String(workspaceId) } : {}),
        }
      : {}),
  };
}
export function agendaTarget(view, entry) {
  return {
    ...agendaAccess(view, entry.workspaceId),
    occurrenceKey: entry.occurrenceKey,
    version: entry.version,
    instanceVersion: entry.instanceVersion,
  };
}
export function carryoverItems(rows, date) {
  return rows
    .filter(
      ({ entry: e }) =>
        e?.workspaceId &&
        e.status === "open" &&
        e.date === addDays(date, -1) &&
        e.kind === "date" &&
        e.repeat === "none" &&
        e.overflowMode === "carryover",
    )
    .map(({ entry: e }) => ({ itemId: e.itemId, version: e.version }));
}
export function agendaQuery(view, from, to, workspaceId, summary = false) {
  return {
    view,
    from,
    to,
    mode: summary ? "summary" : "detail",
    ...(view === "calendar" && workspaceId ? { calendarWorkspaceId: String(workspaceId) } : {}),
  };
}
