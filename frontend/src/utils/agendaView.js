import { agendaCounts, selectAgenda } from "../../../shared/agendaItems.mjs";

// 全天、时间轴和未定时清单互斥。纯日期事项即使有提醒也不占用时间轴。
export function calendarAgenda(items, date) {
  const visible = selectAgenda(items, date, date);
  const allDay = [],
    timed = [],
    unscheduled = [];
  for (const item of visible) {
    if (item.kind === "allDay") allDay.push(item);
    else if (item.kind === "timed") timed.push(item);
    else unscheduled.push(item);
  }
  return { allDay, timed, unscheduled, counts: agendaCounts(visible) };
}

const statusOrder = { open: 0, done: 1, unmarked: 2 };

// 多日窗口按实例合计。同一天优先展示未完成事项，再保留各组内的时间和手工排序。
export function todoAgenda(items, from, to, { openOnly = false } = {}) {
  const visible = selectAgenda(items, from, to);
  const rows = openOnly ? visible.filter((item) => item.status === "open") : visible;
  rows.sort((a, b) => a.date.localeCompare(b.date) || statusOrder[a.status] - statusOrder[b.status]);
  return { items: rows, counts: agendaCounts(rows) };
}
