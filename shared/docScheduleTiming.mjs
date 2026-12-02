export const DOC_SCHEDULE_WEEKDAYS = Object.freeze(
  ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"].map((label, index) => ({
    value: `weekday:${index + 1}`,
    label
  }))
);

export function getDocScheduleWeekday(value) {
  return DOC_SCHEDULE_WEEKDAYS.find((day) => day.value === value) || null;
}

export function getDocScheduleWeekdays(value) {
  const legacyDay = getDocScheduleWeekday(value);
  if (legacyDay) return [legacyDay];
  if (typeof value !== "string" || !/^wd:[1-7]{1,7}$/.test(value)) return [];
  const digits = value.slice(3);
  const days = DOC_SCHEDULE_WEEKDAYS.filter((day) => digits.includes(day.value.slice(-1)));
  return days.map((day) => day.value.slice(-1)).join("") === digits ? days : [];
}

export function encodeDocScheduleWeekdays(values) {
  const days = DOC_SCHEDULE_WEEKDAYS.filter((day) => values.includes(day.value));
  if (!days.length) return null;
  if (days.length === 1) return days[0].value;
  // Seven selected days fit the existing VARCHAR(10), without a database migration.
  return `wd:${days.map((day) => day.value.slice(-1)).join("")}`;
}

export function isValidDocScheduleTodoTime(value) {
  return value === null
    || (typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    || getDocScheduleWeekdays(value).length > 0;
}
