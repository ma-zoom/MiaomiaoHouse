import { createHash } from "node:crypto";
import { minute, occursOn, stamp, validDay, validateEvent } from "../../shared/calendarEvents.mjs";
import { agendaOccurrenceKey } from "../../shared/agendaItems.mjs";
import { agendaSourceId } from "./agendaProjection.js";

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}
export function checkAgendaBatchId(batchId) {
  requireValue(typeof batchId === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(batchId), "批次编号无效");
}
function identifier(value) {
  requireValue(
    (typeof value === "string" || Number.isSafeInteger(value)) &&
      /^[1-9]\d{0,19}$/.test(value) &&
      BigInt(value) <= 18446744073709551615n,
    "编号无效",
  );
  return String(value);
}
function sqlTime(value) {
  return value == null ? null : value.replace("T", " ") + ":00";
}
function timestamp(value) {
  if (value == null) return null;
  requireValue(
    typeof value === "string" &&
      /^\d{4}-\d\d-\d\d [0-2]\d:[0-5]\d:[0-5]\d(?:\.\d{1,3})?$/.test(value) &&
      validDay(value.slice(0, 10)) &&
      Number(value.slice(11, 13)) < 24,
    "时间无效",
  );
  return value.slice(0, 19) + "." + value.slice(20).padEnd(3, "0");
}

// MySQL JSON 读回时键顺序可能改变。校验值覆盖例外、映射及提醒进度，不能只看记录版本。
export function digest(value) {
  const canonical = JSON.stringify(value, (_, v) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return v;
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, v[k]]),
    );
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export function recordHash({ item, occurrences, reminder, ref }) {
  const { content_hash, ...metadata } = ref;
  const sorted = [...occurrences].sort((a, b) => a.original_key.localeCompare(b.original_key));
  return digest({ item, ref: metadata, reminder, occurrences: sorted });
}

function base(row, key, version, batchId) {
  const item_id = agendaSourceId(key);
  const userId = identifier(row.user_id);
  requireValue(Number.isSafeInteger(version) && version > 0 && version <= 4294967295, "版本无效");
  return {
    item: {
      item_id,
      owner_user_id: userId,
      workspace_id: null,
      visibility: "private",
      title: null,
      location: null,
      notes: null,
      item_date: null,
      kind: "deleted",
      start_at: null,
      end_at: null,
      repeat_type: "none",
      repeat_until: null,
      quadrant: null,
      sort_order: 0,
      overflow_mode: "none",
      carryover_since: null,
      version,
      is_deleted: 0,
      created_by_user_id: null,
      updated_by_user_id: null,
      created_at: null,
      updated_at: timestamp(row.updated_at),
    },
    occurrences: [],
    reminder: {
      item_id,
      minutes_before: null,
      remind_at: null,
      reminder_state: null,
      next_due: null,
      last_fired: null,
      version: 1,
    },
    ref: {
      source_key: key,
      item_id,
      batch_id: batchId,
      source_version: version,
      source_user_id: userId,
      mutation_hash: null,
      create_key: null,
      first_day: null,
      last_day: null,
    },
  };
}

function instance(id, date, override, completion) {
  return {
    item_id: id,
    original_key: date ?? "once",
    occurrence_key: agendaOccurrenceKey(id, date),
    override_payload: override,
    actual_start: sqlTime(override?.start),
    actual_end: sqlTime(override?.end),
    is_canceled: date && override === null ? 1 : 0,
    completion,
    completed_by_user_id: null,
    completed_at: null,
    version: 1,
  };
}

function calendarRecord(row, batchId) {
  requireValue(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(row.event_id), "日程编号无效");
  const record = base(row, "calendar/" + identifier(row.user_id) + "/" + row.event_id, row.version, batchId);
  const { item, reminder, ref } = record;
  ref.mutation_hash = row.mutation_hash;
  requireValue(/^[0-9a-f]{64}$/.test(ref.mutation_hash), "日程请求摘要无效");
  requireValue(
    (row.first_day == null || validDay(row.first_day)) && (row.last_day == null || validDay(row.last_day)),
    "日程索引日期无效",
  );
  ref.first_day = row.first_day ?? null;
  ref.last_day = row.last_day ?? null;
  for (const field of ["next_due", "last_fired"]) {
    if (row[field] == null) continue;
    requireValue(/^-?\d+$/.test(row[field]) && Number.isSafeInteger(Number(row[field])), "提醒进度无效");
    reminder[field] = String(row[field]);
  }
  if (row.payload === null) {
    item.is_deleted = 1;
    return record;
  }

  const data = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
  const { event, exceptions } = data;
  requireValue(
    !validateEvent(event) && exceptions && typeof exceptions === "object" && !Array.isArray(exceptions),
    "日程内容无效",
  );
  Object.assign(item, {
    title: event.title,
    location: event.location ?? "",
    notes: event.notes ?? "",
    kind: event.allDay ? "allDay" : "timed",
    item_date: event.start.slice(0, 10),
    start_at: sqlTime(event.start),
    end_at: sqlTime(event.end),
    repeat_type: event.repeat,
    repeat_until: event.until ?? null,
  });
  reminder.minutes_before = event.reminder ?? null;
  for (const [date, override] of Object.entries(exceptions)) {
    requireValue(
      event.repeat !== "none" &&
        occursOn(event, date) &&
        (override === null || (override.repeat === "none" && !validateEvent(override))),
      "重复例外无效",
    );
    record.occurrences.push(instance(item.item_id, date, structuredClone(override), null));
  }
  return record;
}

function todoRecord(row, workspaces, batchId) {
  const record = base(row, "todo/" + identifier(row.id), row.revision, batchId);
  const { item, reminder, ref } = record;
  const workspace = workspaces.get(String(row.workspace_id));
  requireValue(
    workspace &&
      workspace.status === "active" &&
      ["personal", "shared"].includes(workspace.workspace_type) &&
      identifier(workspace.owner_user_id) === item.owner_user_id,
    "待办工作区或归属异常",
  );
  requireValue(
    validDay(row.todo_date) &&
      typeof row.content === "string" &&
      row.content.trim() &&
      [...row.content].length <= 500,
    "待办日期或内容无效",
  );
  requireValue(
    [0, 1, false, true].includes(row.completed) &&
      [0, 1, false, true].includes(row.is_deleted) &&
      [null, 1, 2, 3, 4].includes(row.quadrant) &&
      ["none", "carryover"].includes(row.overflow_mode) &&
      ["none", "pending", "sent", "canceled"].includes(row.reminder_state),
    "待办状态无效",
  );
  Object.assign(item, {
    workspace_id: identifier(workspace.id),
    visibility: workspace.workspace_type,
    title: row.content,
    item_date: row.todo_date,
    kind: "date",
    quadrant: row.quadrant,
    sort_order: row.sort_order,
    overflow_mode: row.overflow_mode,
    carryover_since: row.carryover_since ?? null,
    is_deleted: Number(row.is_deleted),
    created_at: timestamp(row.created_at),
    created_by_user_id: row.created_by_user_id == null ? null : identifier(row.created_by_user_id),
    updated_by_user_id: row.updated_by_user_id == null ? null : identifier(row.updated_by_user_id),
  });
  requireValue(row.create_key == null || /^[0-9a-f]{64}$/.test(row.create_key), "创建去重键无效");
  requireValue(
    Number.isInteger(row.sort_order) && row.sort_order >= -2147483648 && row.sort_order <= 2147483647,
    "排序无效",
  );
  requireValue(row.carryover_since == null || validDay(row.carryover_since), "转入日期无效");
  ref.create_key = row.create_key ?? null;
  reminder.remind_at = timestamp(row.remind_at);
  reminder.reminder_state = row.reminder_state;
  record.occurrences.push(instance(item.item_id, null, null, row.completed ? "done" : "open"));
  return record;
}

// 只做内存盘点，不返回任何正文到错误报告。存在未归属或异常记录时禁止整批写入。
export function planAgendaMigration(source, { batchId, cutover }) {
  checkAgendaBatchId(batchId);
  requireValue(typeof cutover === "string" && cutover && stamp(minute(cutover)) === cutover, "切换时间无效");
  const workspaces = new Map(source.workspaces.map((w) => [identifier(w.id), w]));
  const records = [],
    issues = [],
    seen = new Set(),
    requests = new Set();
  function add(kind, row, convert) {
    try {
      const record = convert();
      const ref = record.ref;
      requireValue(
        !seen.has(ref.source_key) && (!ref.create_key || !requests.has(ref.create_key)),
        "重复来源或创建请求",
      );
      seen.add(ref.source_key);
      if (ref.create_key) requests.add(ref.create_key);
      ref.content_hash = recordHash(record);
      records.push(record);
    } catch (error) {
      issues.push({
        kind,
        userId: row.user_id,
        id: row.event_id ?? row.id,
        reason: error instanceof SyntaxError || error instanceof TypeError ? "来源结构无效" : error.message,
      });
    }
  }
  for (const row of source.events) add("calendar", row, () => calendarRecord(row, batchId));
  for (const row of source.todos) add("todo", row, () => todoRecord(row, workspaces, batchId));
  records.sort((a, b) => (a.ref.source_key < b.ref.source_key ? -1 : 1));
  const manifest = digest({ cutover, hashes: records.map((r) => r.ref.content_hash) });
  const counts = {
    sources: source.events.length + source.todos.length,
    mapped: records.length,
    invalid: issues.length,
    deleted: 0,
    repeating: 0,
    overrides: 0,
    canceled: 0,
    completed: 0,
    todoReminders: { none: 0, pending: 0, sent: 0, canceled: 0 },
  };
  for (const { item, occurrences, reminder } of records) {
    counts.deleted += item.is_deleted;
    if (item.repeat_type !== "none") counts.repeating++;
    if (reminder.reminder_state) counts.todoReminders[reminder.reminder_state]++;
    for (const row of occurrences) {
      if (row.override_payload) counts.overrides++;
      if (row.is_canceled) counts.canceled++;
      if (row.completion === "done") counts.completed++;
    }
  }
  return { batchId, cutover, manifest, records, issues, counts };
}
