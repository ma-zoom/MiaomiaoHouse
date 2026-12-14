// 日期键表示公历自然日，UTC 仅用作日历运算的坐标系。
export const calendarViews = { year: "年", month: "月", week: "周", day: "日" };
export const weekdays = [..."一二三四五六日"];
const china = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function shanghaiToday(now = new Date()) {
  const parts = Object.fromEntries(china.formatToParts(now).map(({ type, value }) => [type, value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}
export function isDateKey(date) {
  if (typeof date !== "string" || !/^[1-9]\d{3}-\d\d-\d\d$/.test(date)) return false;
  const value = new Date(date + "T12:00:00Z");
  return Number.isFinite(+value) && value.toISOString().startsWith(date);
}
export function resolveCalendarQuery(query, preferred, today) {
  const mode = Object.hasOwn(query, "view") || Object.hasOwn(query, "date") ? query.view : preferred;
  const view = typeof mode === "string" && Object.hasOwn(calendarViews, mode) ? mode : "month";
  return { view, date: isDateKey(query.date) ? query.date : today };
}
export function dayOffset(date, step) {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + step);
  return value.getUTCFullYear() >= 1000 && value.getUTCFullYear() <= 9999 ? value.toISOString().slice(0, 10) : "";
}
export function weekday(date) {
  return (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7;
}
export function calendarWeek(date) {
  const monday = -weekday(date);
  return Array.from({ length: 7 }, (_, index) => dayOffset(date, monday + index));
}
export function shiftCalendarMonth(month, offset) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.getUTCFullYear() >= 1000 && date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 7) : month;
}

export function calendarMonthDays(month) {
  if (!shiftCalendarMonth(month, 0)) return [];
  const first = month + "-01";
  const offset = weekday(first);
  return Array.from({ length: 42 }, (_, index) => {
    const key = dayOffset(first, index - offset);
    return { date: key, day: Number(key.slice(-2)), inMonth: key.startsWith(month + "-") };
  });
}

// 翻页越界保留原日期，手动推算越界则交给表单提示。
export function shiftPeriod(date, view, step, preferredDay) {
  return calendarOffset(date, view, step, preferredDay) || date;
}
export function calendarOffset(date, unit, step, preferredDay) {
  if (!isDateKey(date) || !Object.hasOwn(calendarViews, unit) || !Number.isSafeInteger(step)) return "";
  if (unit === "day" || unit === "week") return dayOffset(date, step * (unit === "week" ? 7 : 1));
  const current = date.slice(0, 7);
  const month = shiftCalendarMonth(current, step * (unit === "year" ? 12 : 1));
  if (month === current) return step === 0 ? date : "";
  preferredDay ??= Number(date.slice(-2));
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  return month + "-" + String(Math.min(preferredDay, last)).padStart(2, "0");
}
export function daysBetween(from, to) {
  if (!isDateKey(from) || !isDateKey(to)) return null;
  return (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000;
}
export function monthTarget(month, date, today) {
  if (date.startsWith(month)) return date;
  return today.startsWith(month) ? today : month + "-01";
}
export function dateName(date, year = true) {
  return (year ? date.slice(0, 4) + " 年 " : "") + +date.slice(5, 7) + " 月 " + +date.slice(8) + " 日";
}
export function rangeLabel(date, view, compact = false) {
  if (view === "year") return date.slice(0, 4) + " 年";
  if (view === "month") return date.slice(0, 4) + " 年 " + +date.slice(5, 7) + " 月";
  if (view === "day") return dateName(date);
  const week = calendarWeek(date).filter(Boolean),
    start = week[0],
    end = week.at(-1);
  const crossYear = start.slice(0, 4) !== end.slice(0, 4);
  if (compact && start.slice(0, 7) !== end.slice(0, 7)) {
    const short = (d) => (crossYear ? d.slice(0, 4) + "/" : "") + +d.slice(5, 7) + "/" + +d.slice(8);
    return short(start) + " – " + short(end);
  }
  return (
    dateName(start, !compact) +
    " – " +
    (start.slice(0, 7) === end.slice(0, 7) ? +end.slice(8) + " 日" : dateName(end, crossYear))
  );
}
