import { randomUUID } from "node:crypto";
import { addDays } from "../../shared/calendarEvents.mjs";
import { digest } from "./agendaImportPlan.js";
import {
  actual,
  applyFields,
  check,
  master,
  matches,
  newRecord,
  occurrenceRow,
  occurrenceStatus,
  patchFields,
  reminderAt,
  setOverride,
  shift,
  sqlMinute,
} from "./agendaDomain.js";

export function scopeOf(item) {
  return { visibility: item.visibility, ownerUserId: item.owner_user_id, workspaceId: item.workspace_id };
}
function copyItem(record, actor, now, fields) {
  const copy = newRecord(randomUUID(), scopeOf(record.item), actor, now, fields);
  copy.reminder.last_fired = record.reminder.last_fired;
  copy.reminder.version = record.reminder.version;
  copy.cutover = record.cutover;
  return copy;
}
export function checkReminder(before, after, now) {
  const at = reminderAt(after);
  if (
    after.reminder &&
    after.reminder.state !== "sent" &&
    after.reminder.state !== "canceled" &&
    (!before || at !== reminderAt(before) || ["sent", "canceled"].includes(before.reminder?.state))
  ) {
    check(at && at >= now, "提醒时间已过，请修改时间或清除提醒");
  }
}

export function touch(record, userId, now) {
  record.item.updated_at = sqlMinute(now);
  record.item.updated_by_user_id = userId;
  record.item.version++;
}

export function modifySingle(record, selected, command, actor, now) {
  const { row, day, base } = selected;
  if (command.action === "delete") {
    if (base.repeat === "none") record.item.is_deleted = 1;
    else {
      row.is_canceled = 1;
      row.version++;
    }
    return;
  }
  const changes = command.changes;
  const before = actual(base, day, row);
  const firedVersion = row.override_payload?.firedVersion;
  const fields = patchFields({ ...before, repeat: "none", until: null }, changes);
  check(
    !Object.hasOwn(changes, "repeat") && !Object.hasOwn(changes, "until"),
    "修改重复规则请使用整个系列或本次及以后",
  );
  if (
    !(row.completion === "done" || row.override_payload?.suppressed) ||
    Object.hasOwn(changes, "reminder")
  ) {
    checkReminder(before, fields, now);
  }
  const suppressed =
    (row.completion === "done" && !!fields.reminder) ||
    (row.override_payload?.suppressed && !Object.hasOwn(changes, "reminder"));
  if (base.repeat === "none") {
    applyFields(record, fields);
    row.override_payload = suppressed ? { suppressed: true } : null;
    if (row.completion === "done" && record.reminder.reminder_state === "pending")
      record.reminder.reminder_state = "canceled";
  } else {
    setOverride(row, fields);
    if (suppressed) row.override_payload.suppressed = true;
  }
  if (firedVersion && !Object.hasOwn(changes, "reminder"))
    row.override_payload = { ...row.override_payload, firedVersion };
  row.version++;
}

export function completeInstance(record, selected, status, actor, now) {
  check(["open", "done"].includes(status), "完成状态无效");
  const { row, base, day } = selected;
  if (status === "done") {
    const rule = actual(base, day, row).reminder;
    if (rule && !row.override_payload?.firedVersion && !["sent", "canceled"].includes(rule.state)) {
      row.override_payload = { ...row.override_payload, suppressed: true };
      if (base.repeat === "none" && record.reminder.reminder_state === "pending")
        record.reminder.reminder_state = "canceled";
    }
  }
  row.completion = status;
  row.completed_by_user_id = status === "done" ? actor : null;
  row.completed_at = status === "done" ? sqlMinute(now) : null;
  row.version++;
}

// 按原定日期划分系列。只处理已有例外与完成行，永远不枚举无限重复。
export function reviseSeries(record, selected, cmd, actor, now, nextBoundary) {
  const base = master(record);
  const split = cmd.scope === "future" && selected.day !== base.date;
  const boundary = split ? selected.day : base.date;
  const remove = cmd.action === "delete";
  const before = shift(base, boundary);
  const after = remove ? before : patchFields(before, cmd.changes);
  if (!remove) {
    check(!split || after.date >= boundary, "新系列不能提前到分界日之前");
    check(!record.segment || after.date >= record.segment.boundary_date, "新开始日期越过上一段");
    check(
      !nextBoundary || (after.repeat === "none" ? after.date : (after.until ?? "9999-12-31")) < nextBoundary,
      "重复范围与后续系列重叠",
    );
    if (Object.hasOwn(cmd.changes, "reminder") || after.date >= now.slice(0, 10))
      checkReminder(before, after, now);
  }
  const earlier = [],
    later = [],
    conflicts = [];
  // 单次改为重复时，将本次状态交给第一条；取消重复时保留分界日的实例。
  function correspondingDay(row) {
    if (remove) return row.original_key;
    if (base.repeat === "none" && after.repeat !== "none" && row.original_key === "once") return after.date;
    if (base.repeat !== "none" && after.repeat === "none" && row.original_key === boundary) return "once";
    return row.original_key;
  }
  for (const row of record.occurrences) {
    if (split && row.original_key < boundary) {
      earlier.push(row);
      continue;
    }
    later.push(row);
    if (!remove && !row.override_payload?.reserved && !matches(after, correspondingDay(row)))
      conflicts.push(row.occurrence_key);
  }
  const affected = later
    .map((r) => ({
      key: r.occurrence_key,
      version: r.version,
      status: r.completion,
      canceled: !!r.is_canceled,
      changed: !!(r.override_payload?.fields || r.override_payload?.start),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
  const previewToken = digest({
    itemId: record.item.item_id,
    version: record.item.version,
    action: cmd.action,
    scope: cmd.scope,
    boundary,
    after,
    affected,
  });
  if (cmd.preview)
    return {
      preview: {
        boundary,
        affected,
        conflicts,
        previewToken,
        split,
        beforeReminder: reminderAt(before),
        afterReminder: remove ? null : reminderAt(after),
      },
    };
  check(cmd.previewToken === previewToken, "请先预览并确认当前系列的变更范围", 409);
  check(!conflicts.length || ["keep", "cancel"].includes(cmd.conflictPolicy), "请处理无法匹配的例外", 409);

  const additions = [];
  let target = record;
  if (split) {
    record.item.repeat_until = addDays(boundary, -1);
    record.occurrences = earlier;
    target = copyItem(record, actor, now, after);
    target.segment = {
      item_id: target.item.item_id,
      root_id: record.segment?.root_id ?? record.item.item_id,
      parent_id: record.item.item_id,
      boundary_date: boundary,
    };
    additions.push(target);
  } else {
    applyFields(record, after);
    record.occurrences = [];
  }
  if (remove) target.item.is_deleted = 1;
  for (const row of later) {
    const original_key = correspondingDay(row);
    if (row.override_payload?.reserved) {
      target.occurrences.push({ ...row, original_key, item_id: target.item.item_id });
      continue;
    }
    const value = actual(base, row.original_key, row);
    // 脱离新规则的例外保留原实例键。明确取消时仍保留已完成历史及删除标记。
    if (!remove && !matches(after, original_key)) {
      const standalone = copyItem(record, actor, now, { ...value, repeat: "none", until: null });
      standalone.item.is_deleted = Number(!!row.is_canceled || cmd.conflictPolicy === "cancel");
      standalone.occurrences = [
        {
          ...row,
          item_id: standalone.item.item_id,
          original_key: "once",
          actual_start: null,
          actual_end: null,
          override_payload: row.override_payload?.firedVersion
            ? { firedVersion: row.override_payload.firedVersion }
            : row.override_payload?.suppressed
              ? { suppressed: true }
              : null,
          version: row.version + 1,
        },
      ];
      additions.push(standalone);
      // 原键已随独立事项移走。若日后改回旧频率，新的那一次必须有独立身份。
      const reserved = occurrenceRow(target, row.original_key);
      reserved.version = 1;
      reserved.occurrence_key = randomUUID() + "/" + row.original_key;
      reserved.override_payload = { reserved: true };
      target.occurrences.push(reserved);
      continue;
    }
    if (!remove && !row.is_canceled && occurrenceStatus(record, value, row) === "done") {
      const suppressed = row.override_payload?.suppressed;
      const firedVersion = row.override_payload?.firedVersion;
      setOverride(row, value);
      if (firedVersion) row.override_payload.firedVersion = firedVersion;
      if (suppressed) row.override_payload.suppressed = true;
    }
    target.occurrences.push({ ...row, original_key, item_id: target.item.item_id });
  }
  if (!remove && (reminderAt(before) !== reminderAt(after) || Object.hasOwn(cmd.changes, "reminder")))
    target.reminder.version++;
  return { target, additions, affected: affected.length };
}
