import { addDays, minute, stamp, nowInChina, addMinutes } from "../../../shared/calendarEvents.mjs";
export function clockText(n) {
  return [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, "0")).join(":");
}
export function dailyEvents(items, from, to) {
  const groups = new Map();
  for (const item of items) {
    const first = item.start.slice(0, 10);
    for (
      let day = first < from ? from : first;
      day && day <= to && day + "T00:00" < item.end;
      day = addDays(day, 1)
    ) {
      const start = minute(day + "T00:00");
      const begin = Math.max(0, minute(item.start) - start),
        finish = Math.min(1440, minute(item.end) - start);
      if (finish <= begin) continue;
      if (!groups.has(day)) groups.set(day, []);
      groups.get(day).push({
        ...item,
        key: item.occurrenceKey ?? item.id + "/" + item.originalDate,
        begin,
        finish,
        label: item.allDay ? "全天" : clockText(begin) + "–" + clockText(finish),
      });
    }
  }
  for (const rows of groups.values())
    rows.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.begin - b.begin || b.finish - a.finish);
  return groups;
}
// 同一簇中的区间共享列宽，结束点与下一开始点相等时复用该列。
export function arrangeTimed(events, limit) {
  const blocks = [];
  let group = [],
    ends = [],
    end = 0;
  function flush() {
    if (!group.length) return;
    if (ends.length > limit) {
      blocks.push({ key: group[0].key, begin: group[0].begin, finish: end, items: group, column: 0, columns: 1 });
    } else for (const item of group) blocks.push({ ...item, columns: ends.length });
    group = [];
    ends = [];
    end = 0;
  }
  for (const item of events) {
    if (item.allDay) continue;
    if (item.begin >= end) flush();
    const available = ends.findIndex((value) => value <= item.begin);
    const column = available === -1 ? ends.length : available;
    ends[column] = item.finish;
    end = Math.max(end, item.finish);
    group.push({ ...item, column });
  }
  flush();
  return blocks;
}
export function newEvent(date, time) {
  const now = nowInChina();
  const nextHour = stamp((Math.floor(now / 60) + 1) * 60);
  const start = time
    ? date + "T" + time
    : stamp(now).startsWith(date)
      ? nextHour.startsWith(date)
        ? nextHour
        : date + "T23:30"
      : date + "T09:00";
  return {
    title: "",
    location: "",
    notes: "",
    start,
    end: addMinutes(start, 60),
    allDay: false,
    repeat: "none",
    until: null,
    reminder: null,
  };
}
export function toForm(item) {
  return {
    title: item.title,
    location: item.location,
    notes: item.notes,
    allDay: item.allDay,
    startDate: item.start.slice(0, 10),
    startTime: item.allDay ? "09:00" : item.start.slice(11),
    endDate: item.allDay ? addDays(item.end.slice(0, 10), -1) : item.end.slice(0, 10),
    endTime: item.allDay ? "10:00" : item.end.slice(11),
    repeat: item.repeat,
    until: item.until || "",
    reminder: item.reminder,
  };
}
export function fromForm(f) {
  return {
    title: f.title,
    location: f.location,
    notes: f.notes,
    allDay: f.allDay,
    start: f.startDate + "T" + (f.allDay ? "00:00" : f.startTime),
    end: f.allDay ? addDays(f.endDate, 1) + "T00:00" : f.endDate + "T" + f.endTime,
    repeat: f.repeat,
    until: f.repeat === "none" ? null : f.until || null,
    reminder: f.reminder,
  };
}
