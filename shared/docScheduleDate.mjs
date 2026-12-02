const dateKey = /^\d{4}-\d{2}-\d{2}$/;
const timestamp =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/;
const chinaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function validDate(value) {
  if (!dateKey.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

// period_start is a business calendar date, never a UTC timestamp in the API.
// Older responses serialized China-midnight SQL DATE objects as the previous
// day's 16:00Z. Convert those instants back to China before computing a week.
export function normalizeDocSchedulePeriodStart(value) {
  if (typeof value === "string") {
    const text = value.trim();
    if (dateKey.test(text)) return validDate(text) ? text : "";
    const match = timestamp.exec(text);
    if (
      !match ||
      !validDate(match[1]) ||
      Number(match[2]) > 23 ||
      Number(match[3]) > 59 ||
      Number(match[4] || 0) > 59
    )
      return "";
    if (!match[5]) return match[1];
    value = new Date(text.replace(" ", "T"));
  }
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) return "";
  const parts = Object.fromEntries(
    chinaDate.formatToParts(value).map((part) => [part.type, part.value]),
  );
  const result = `${parts.year}-${parts.month}-${parts.day}`;
  return validDate(result) ? result : "";
}

export function normalizeDocSchedulePeriod(item) {
  if (!item || item.period_start == null) return item;
  const period = normalizeDocSchedulePeriodStart(item.period_start);
  return period && period !== item.period_start
    ? { ...item, period_start: period }
    : item;
}

export function normalizeDocScheduleResponse(data) {
  if (!data || typeof data !== "object") return data;
  const next = { ...data };
  if (data.item) next.item = normalizeDocSchedulePeriod(data.item);
  for (const key of ["items", "weeklyItems", "dailyItems", "changedItems"])
    if (Array.isArray(data[key]))
      next[key] = data[key].map(normalizeDocSchedulePeriod);
  return next;
}

export function weeklyReportRange(periodStart, fallback = "") {
  const start =
    normalizeDocSchedulePeriodStart(periodStart) ||
    normalizeDocSchedulePeriodStart(fallback);
  if (!start) return null;
  const end = new Date(`${start}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 6);
  return { start, end: end.toISOString().slice(0, 10) };
}

export function weeklyReportTitle(periodStart, fallback = "") {
  const range = weeklyReportRange(periodStart, fallback);
  return range
    ? `周报（${range.start} 至 ${range.end}）`
    : "周报（日期待确认）";
}
