// 统一用北京时间的墙上时间传输。UTC 只用于分钟数的整数运算，避免设备夏令时改变日期。
export const repeatLabels = { none: "不重复", daily: "每天", weekly: "每周", monthly: "每月", yearly: "每年" };
export const reminderChoices = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080];
export function reminderLabel(minutes, allDay) {
  if (minutes == null) return "不提醒";
  if (!minutes) return allDay ? "当天 09:00" : "开始时";
  if (minutes >= 1440) return "提前 " + minutes / 1440 + " 天" + (allDay ? " 09:00" : "");
  return "提前 " + (minutes >= 60 ? minutes / 60 + " 小时" : minutes + " 分钟");
}
const DAY = 1440;
export function minute(value) {
  return Date.parse(value + "Z") / 60000;
}
export function stamp(value) {
  const d = new Date(value * 60000);
  if (!Number.isFinite(+d) || d.getUTCFullYear() < 1000 || d.getUTCFullYear() > 9999) return "";
  return d.toISOString().slice(0, 16);
}
export function addMinutes(value, delta) {
  return stamp(minute(value) + delta);
}
export function addDays(date, delta) {
  return addMinutes(date + "T00:00", delta * DAY).slice(0, 10);
}
export function nowInChina(now = Date.now()) {
  return Math.floor(now / 60000) + 480;
}
export function validDay(value) {
  return typeof value === "string" && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
}
function validTime(value) {
  return (
    typeof value === "string" && /^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d$/.test(value) && addMinutes(value, 0) === value
  );
}
export function validateEvent(e) {
  if (!e || typeof e.title !== "string" || !e.title.trim() || e.title.trim().length > 120)
    return "请填写 1 至 120 个字的标题";
  if (typeof e.allDay !== "boolean" || !validTime(e.start) || !validTime(e.end))
    return "请填写有效的起止日期和时间";
  if (e.end <= e.start) return e.allDay ? "结束日期不能早于开始日期" : "结束时间必须晚于开始时间";
  if (e.allDay && (!e.start.endsWith("T00:00") || !e.end.endsWith("T00:00"))) return "全天日程须按完整自然日保存";
  if (typeof e.repeat !== "string" || !Object.hasOwn(repeatLabels, e.repeat)) return "请选择重复方式";
  if (e.until != null && (e.repeat === "none" || !validDay(e.until) || e.until < e.start.slice(0, 10)))
    return "重复截止日不能早于开始日期";
  if (e.reminder != null && (!reminderChoices.includes(e.reminder) || (e.allDay && e.reminder % DAY !== 0)))
    return "请选择提醒时间";
  if (typeof (e.location ?? "") !== "string" || (e.location?.length || 0) > 200) return "地点最多 200 个字";
  if (typeof (e.notes ?? "") !== "string" || (e.notes?.length || 0) > 4000) return "备注最多 4000 个字";
  return "";
}
export function cleanEvent(value) {
  const message = validateEvent(value);
  if (message) throw Object.assign(new Error(message), { status: 400 });
  return {
    title: value.title.trim(),
    allDay: value.allDay,
    start: value.start,
    end: value.end,
    location: value.location?.trim() || "",
    notes: value.notes?.trim() || "",
    repeat: value.repeat,
    until: value.until ?? null,
    reminder: value.reminder ?? null,
  };
}

// 每次都从原始日号生成，跳过不存在的日期。直接定位查询窗口附近，不从首日逐日遍历。
function* dates(event, from, to) {
  const first = event.start.slice(0, 10);
  const end = event.until && event.until < to ? event.until : to;
  if (first > end || from > end) return;
  if (event.repeat === "none") {
    if (first >= from) yield first;
    return;
  }
  if (event.repeat === "daily" || event.repeat === "weekly") {
    const step = event.repeat === "daily" ? 1 : 7;
    const diff = (minute(from + "T00:00") - minute(first + "T00:00")) / DAY;
    const offset = Math.max(0, Math.ceil(diff / step) * step);
    for (let d = addDays(first, offset); d && d <= end; d = addDays(d, step)) yield d;
    return;
  }
  const month = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
  const step = event.repeat === "monthly" ? 1 : 12;
  const anchor = month(first);
  let m = anchor + Math.max(0, Math.ceil((month(from) - anchor) / step)) * step;
  for (; m <= month(end); m += step) {
    const d = Math.floor(m / 12) + "-" + String((m % 12) + 1).padStart(2, "0") + first.slice(7);
    if (d >= from && d <= end && validDay(d)) yield d;
  }
}
export function occursOn(event, date) {
  return validDay(date) && !dates(event, date, date).next().done;
}
function atDate(event, date) {
  const start = date + event.start.slice(10);
  return { ...event, start, end: addMinutes(start, minute(event.end) - minute(event.start)) };
}
export function* occurrences(record, from, to) {
  const { event, exceptions } = record;
  const lower = from + "T00:00",
    upper = to + "T23:59";
  const first = addMinutes(lower, minute(event.start) - minute(event.end) + 1).slice(0, 10) || "1000-01-01";
  for (const date of dates(event, first, to)) {
    if (Object.hasOwn(exceptions, date)) continue;
    const item = atDate(event, date);
    if (item.end > lower && item.start <= upper) yield { ...item, originalDate: date };
  }
  // 单次改期可能跨越整个查询窗口，须独立求交。
  for (const [date, item] of Object.entries(exceptions)) {
    if (item && item.end > lower && item.start <= upper) yield { ...item, originalDate: date };
  }
}
export function triggerMinute(event) {
  return event.reminder == null ? null : minute(event.start) + (event.allDay ? 540 : 0) - event.reminder;
}
// 返回最早时刻的全部提醒，允许同一系列的不同例外在同一分钟触发。
export function upcoming(record, from) {
  const { event, exceptions } = record;
  let at = null,
    items = [];
  function consider(item) {
    const time = triggerMinute(item);
    if (time == null || time < from || !item.end) return false;
    if (at === null || time < at) {
      at = time;
      items = [];
    }
    if (time === at) items.push(item);
    return true;
  }
  if (event.reminder != null) {
    const first = stamp(from + event.reminder - (event.allDay ? 540 : 0)).slice(0, 10);
    if (first)
      for (const date of dates(event, first, "9999-12-31")) {
        if (!Object.hasOwn(exceptions, date) && consider(atDate(event, date))) break;
      }
  }
  for (const item of Object.values(exceptions)) if (item) consider(item);
  return { at, items };
}
