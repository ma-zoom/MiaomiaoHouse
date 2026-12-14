import {
  addDays,
  addMinutes,
  minute,
  occursOn,
  occurrences,
  repeatLabels,
  stamp,
  upcoming,
  validDay,
} from "../../shared/calendarEvents.mjs";
import { dueMinute } from "./agendaDeliveryStore.js";
import { agendaOccurrenceKey } from "../../shared/agendaItems.mjs";

export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
const keys = [
  "title",
  "date",
  "kind",
  "start",
  "end",
  "repeat",
  "until",
  "reminder",
  "location",
  "notes",
  "sortOrder",
  "quadrant",
  "overflowMode",
];
export const sqlMinute = (value) => (value ? value.replace("T", " ") + ":00" : null);
const wallTime = (value) => value?.slice(0, 16).replace(" ", "T") ?? null;
const validTime = (s) => typeof s === "string" && s.length === 16 && stamp(minute(s)) === s;
const delta = (from, to) => minute(to + "T00:00") - minute(from + "T00:00");
const relative = (minutesBefore) => (minutesBefore == null ? null : { type: "relative", minutesBefore });

export function master({ item, reminder }) {
  return {
    title: item.title,
    date: item.item_date,
    kind: item.kind,
    start: wallTime(item.start_at),
    end: wallTime(item.end_at),
    repeat: item.repeat_type,
    until: item.repeat_until,
    location: item.location ?? "",
    notes: item.notes ?? "",
    quadrant: item.quadrant,
    sortOrder: item.sort_order,
    overflowMode: item.overflow_mode,
    reminder: reminder.remind_at
      ? { type: "absolute", at: reminder.remind_at, state: reminder.reminder_state }
      : relative(reminder.minutes_before),
  };
}

export function shift(fields, date) {
  const minutes = delta(fields.date, date);
  const next = { ...fields, date };
  if (fields.start) {
    next.start = addMinutes(fields.start, minutes);
    next.end = addMinutes(fields.end, minutes);
  }
  const rule = fields.reminder;
  if (rule?.type === "absolute" && rule.state === "pending") {
    const at = addDays(rule.at.slice(0, 10), minutes / 1440) + rule.at.slice(10);
    next.reminder = { ...rule, at };
  }
  return next;
}

function parseReminder(value) {
  if (value === null) return null;
  if (value?.type === "relative") {
    check(
      Number.isInteger(value.minutesBefore) && value.minutesBefore >= 0 && value.minutesBefore <= 10080,
      "提前量应为 0 至 10080 分钟",
    );
    return relative(value.minutesBefore);
  }
  check(value?.type === "absolute" && typeof value.at === "string", "提醒方式无效");
  const at = value.at.replace("T", " ");
  check(
    /^\d{4}-\d\d-\d\d \d\d:\d\d(?::[0-5]\d(?:\.\d{1,3})?)?$/.test(at) && validTime(wallTime(at)),
    "提醒时间无效",
  );
  return {
    type: "absolute",
    at: at.slice(0, 19).padEnd(19, ":00") + "." + at.slice(20).padEnd(3, "0"),
    state: "pending",
  };
}

export function patchFields(previous, changes) {
  check(
    changes &&
      typeof changes === "object" &&
      !Array.isArray(changes) &&
      Object.keys(changes).every((k) => keys.includes(k)),
    "事项字段无效",
  );
  const date = changes.date ?? changes.start?.slice?.(0, 10) ?? previous?.date;
  check(validDay(date), "日期无效");
  const defaults = {
    date,
    kind: "date",
    start: null,
    end: null,
    location: "",
    notes: "",
    repeat: "none",
    until: null,
    reminder: null,
    quadrant: null,
    sortOrder: 0,
    overflowMode: "none",
  };
  const fields = { ...(previous ? shift(previous, date) : defaults), ...changes };
  check(
    validDay(fields.date) &&
      typeof fields.title === "string" &&
      fields.title.trim() &&
      [...fields.title].length <= 500,
    "日期或标题无效",
  );
  fields.title = fields.title.trim();
  check(
    typeof fields.notes === "string" &&
      fields.notes.length <= 4000 &&
      typeof fields.location === "string" &&
      fields.location.length <= 200,
    "地点或备注无效",
  );
  check(
    [null, 1, 2, 3, 4].includes(fields.quadrant) &&
      Number.isInteger(fields.sortOrder) &&
      fields.sortOrder >= -2147483648 &&
      fields.sortOrder <= 2147483647,
    "分类或排序无效",
  );
  check(["none", "carryover"].includes(fields.overflowMode), "转入设置无效");
  check(typeof fields.repeat === "string" && Object.hasOwn(repeatLabels, fields.repeat), "重复方式无效");
  if (fields.repeat === "none") fields.until = null;
  check(fields.until === null || (validDay(fields.until) && fields.until >= fields.date), "重复截止日无效");
  if (fields.kind === "date") {
    check(changes.start == null && changes.end == null, "仅日期事项不能包含时段");
    fields.start = fields.end = null;
  } else {
    check(
      ["timed", "allDay"].includes(fields.kind) &&
        validTime(fields.start) &&
        validTime(fields.end) &&
        fields.start.slice(0, 10) === date &&
        fields.end > fields.start,
      "请核对起止时间",
    );
    if (fields.kind === "allDay")
      check(fields.start.endsWith("T00:00") && fields.end.endsWith("T00:00"), "全天事项须覆盖完整自然日");
  }
  if (Object.hasOwn(changes, "reminder")) fields.reminder = parseReminder(changes.reminder);
  check(
    fields.kind !== "date" || fields.reminder?.type !== "relative",
    "取消时段时请选择指定提醒时间或清除提醒",
  );
  return fields;
}

export function applyFields(record, fields) {
  const { item, reminder } = record;
  Object.assign(item, {
    title: fields.title,
    item_date: fields.date,
    kind: fields.kind,
    start_at: sqlMinute(fields.start),
    end_at: sqlMinute(fields.end),
    location: fields.location,
    notes: fields.notes,
    repeat_type: fields.repeat,
    repeat_until: fields.until,
    quadrant: fields.quadrant,
    sort_order: fields.sortOrder,
    overflow_mode: fields.overflowMode,
  });
  const rule = fields.reminder;
  reminder.minutes_before = rule?.minutesBefore ?? null;
  reminder.remind_at = rule?.at ?? null;
  reminder.reminder_state = rule?.state ?? null;
}

export function newRecord(itemId, scope, actor, now, fields) {
  const record = {
    item: {
      item_id: itemId,
      visibility: scope.visibility,
      owner_user_id: scope.ownerUserId,
      workspace_id: scope.workspaceId,
      carryover_since: null,
      version: 1,
      is_deleted: 0,
      created_by_user_id: actor,
      updated_by_user_id: actor,
      created_at: sqlMinute(now),
      updated_at: sqlMinute(now),
    },
    reminder: { item_id: itemId, next_due: null, last_fired: null, version: 1 },
    occurrences: [],
  };
  applyFields(record, fields);
  return record;
}

// 仅日期的内部区间只参与重复日历运算，永远不作为时段返回。
function event(fields) {
  const start = fields.start ?? fields.date + "T00:00";
  const rule = fields.reminder;
  const reminder =
    rule?.type === "relative"
      ? rule.minutesBefore
      : rule?.state === "pending"
        ? minute(start) + (fields.kind === "allDay" ? 540 : 0) - minute(wallTime(rule.at))
        : null;
  return {
    start,
    end: fields.end ?? fields.date + "T00:01",
    repeat: fields.repeat,
    until: fields.until,
    allDay: fields.kind === "allDay",
    reminder,
  };
}

export function matches(fields, day) {
  return fields.repeat === "none" ? day === "once" : occursOn(event(fields), day);
}
export function keyFor(record, day) {
  return agendaOccurrenceKey(record.segment?.root_id ?? record.item.item_id, day === "once" ? null : day);
}

export function occurrenceRow(record, day) {
  return {
    item_id: record.item.item_id,
    original_key: day,
    occurrence_key: keyFor(record, day),
    version: 0,
    override_payload: null,
    actual_start: null,
    actual_end: null,
    is_canceled: 0,
    completion: null,
    completed_by_user_id: null,
    completed_at: null,
  };
}

export function setOverride(row, fields) {
  row.override_payload = { fields };
  row.actual_start = sqlMinute(fields.start ?? fields.date + "T00:00");
  row.actual_end = sqlMinute(fields.end ?? fields.date + "T00:01");
}

// 旧日程例外保存整次日程。未来的新例外还可保存纯日期、象限和完成后取消提醒的标记。
export function actual(base, day, row) {
  const fields = day === "once" ? base : shift(base, day);
  const override = row?.override_payload;
  if (override?.fields) return { ...override.fields, repeat: base.repeat, until: base.until };
  if (!override?.start) return fields;
  return {
    ...fields,
    kind: override.allDay ? "allDay" : "timed",
    date: override.start.slice(0, 10),
    start: override.start,
    end: override.end,
    title: override.title,
    location: override.location ?? "",
    notes: override.notes ?? "",
    reminder: relative(override.reminder),
  };
}

export function occurrenceStatus(record, fields, row) {
  return (
    row?.completion ?? (record.cutover && fields.end && fields.end <= record.cutover ? "unmarked" : "open")
  );
}

export function reminderAt(fields) {
  const rule = fields.reminder;
  if (!rule) return null;
  return rule.type === "absolute"
    ? wallTime(rule.at)
    : addMinutes(fields.start, (fields.kind === "allDay" ? 540 : 0) - rule.minutesBefore);
}

function dto(record, base, day, row) {
  const fields = actual(base, day, row);
  const status = occurrenceStatus(record, fields, row);
  let reminder = fields.reminder;
  if (reminder) {
    reminder = { ...reminder, at: reminder.at ?? reminderAt(fields) };
    if (row?.override_payload?.firedVersion) {
      reminder.state = "sent";
      reminder.sentVersion = row.override_payload.firedVersion;
    }
    if ((row?.override_payload?.suppressed || status === "done") && reminder.state !== "sent")
      reminder.state = "canceled";
  }
  const { item } = record;
  return {
    ...fields,
    reminder,
    status,
    itemId: item.item_id,
    originalDate: day === "once" ? null : day,
    occurrenceKey: row?.occurrence_key ?? keyFor(record, day),
    version: item.version,
    instanceVersion: row?.version ?? 0,
    visibility: item.visibility,
    workspaceId: item.workspace_id,
    ownerUserId: item.owner_user_id,
    carryoverSince: item.carryover_since ?? null,
    completedBy: row?.completed_by_user_id ?? null,
    completedAt: row?.completed_at ?? null,
  };
}

export function resolveInstance(record, key) {
  const base = master(record);
  const referenced = record.occurrences.find((r) => r.occurrence_key === key);
  const day = referenced?.original_key ?? (base.repeat === "none" ? "once" : key?.split("/").at(-1));
  const row = referenced ?? record.occurrences.find((r) => r.original_key === day);
  check(
    matches(base, day) && !row?.is_canceled && key === (row?.occurrence_key ?? keyFor(record, day)),
    "本次事项已变化",
    409,
  );
  return { base, day, row, entry: dto(record, base, day, row) };
}

export function calendarData(record, schedule = false) {
  const base = master(record);
  const exceptions = {};
  for (const row of record.occurrences) {
    const key = row.original_key === "once" ? base.date : row.original_key;
    if (
      row.is_canceled ||
      (schedule &&
        (row.completion === "done" || row.override_payload?.suppressed || row.override_payload?.firedVersion))
    )
      exceptions[key] = null;
    else if (row.override_payload?.fields || row.override_payload?.start)
      exceptions[key] = { ...event(actual(base, row.original_key, row)), originalDate: key };
  }
  return { event: event(base), exceptions };
}

export function* expandRecord(record, from, to) {
  const base = master(record);
  const rows = new Map(record.occurrences.map((r) => [r.original_key, r]));
  for (const occ of occurrences(calendarData(record), from, to)) {
    const day = base.repeat === "none" ? "once" : occ.originalDate;
    yield dto(record, base, day, rows.get(day));
  }
}

// 编辑事务只计算候选时间，投递事务核对实例和收件人后再推进游标。
export function refreshDue(record, now) {
  const { item, reminder } = record;
  const cursor = Math.max(
    Math.min(minute(now), dueMinute(record) ?? Infinity),
    reminder.last_fired == null ? -Infinity : Number(reminder.last_fired) + 1,
  );
  const due = item.is_deleted ? null : upcoming(calendarData(record, true), cursor).at;
  reminder.next_due = due == null ? null : String(due);
}
