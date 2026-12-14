import { addDays, minute, validDay } from "../../../shared/calendarEvents.mjs";
import { newEvent, toForm } from "./calendarEventLayout.js";

export function initialForm({ entry, date, time, quadrant, visibility }) {
  const event = entry?.start
    ? { ...entry, allDay: entry.kind === "allDay" }
    : newEvent(entry?.date ?? date, time === "all" ? "00:00" : time);
  const fields = toForm(event);
  const rule = entry?.reminder;
  return {
    ...fields,
    title: entry?.title ?? "",
    location: entry?.location ?? "",
    notes: entry?.notes ?? "",
    kind: entry?.kind ?? (time === "all" ? "allDay" : time ? "timed" : "date"),
    repeat: entry?.repeat ?? "none",
    until: entry?.until ?? "",
    visibility: entry?.visibility ?? visibility,
    quadrant: entry?.quadrant ?? quadrant ?? null,
    reminder: rule?.type ?? "none",
    minutesBefore: rule?.minutesBefore ?? 10,
    at: rule?.type === "absolute" ? rule.at.replace(" ", "T").slice(0, 16) : fields.startDate + "T09:00",
  };
}

export function shiftDate(form, date) {
  if (!validDay(date) || !validDay(form.startDate)) return;
  const diff = (minute(date + "T00:00") - minute(form.startDate + "T00:00")) / 1440;
  form.startDate = date;
  if (validDay(form.endDate)) form.endDate = addDays(form.endDate, diff) || date;
  if (validDay(form.at?.slice(0, 10)))
    form.at = (addDays(form.at.slice(0, 10), diff) || date) + form.at.slice(10);
}
export function formValues(form) {
  const result = {
    title: form.title.trim(),
    date: form.startDate,
    kind: form.kind,
    quadrant: form.quadrant,
    location: form.location.trim(),
    notes: form.notes,
    repeat: form.repeat,
    until: form.repeat === "none" ? null : form.until || null,
    reminder: null,
    start: null,
    end: null,
  };
  if (form.kind === "timed") {
    result.start = form.startDate + "T" + form.startTime;
    result.end = form.endDate + "T" + form.endTime;
  } else if (form.kind === "allDay") {
    result.start = form.startDate + "T00:00";
    result.end = addDays(form.endDate, 1) + "T00:00";
  }
  if (form.reminder === "absolute") result.reminder = { type: "absolute", at: form.at };
  if (form.reminder === "relative" && form.kind !== "date")
    result.reminder = { type: "relative", minutesBefore: Number(form.minutesBefore) };
  return result;
}
export function formChanges(form, original, entry, scope) {
  const values = formValues(form);
  if (!values.title) throw new Error("请填写事项标题");
  if (!validDay(values.date)) throw new Error("请选择有效的开始日期");
  if (values.kind !== "date" && (!validDay(form.endDate) || values.end <= values.start))
    throw new Error("结束时间须晚于开始时间");
  if (values.reminder?.type === "absolute" && !values.reminder.at) throw new Error("请选择提醒时间");
  if (!entry) return { ...values, overflowMode: values.kind === "date" ? "carryover" : "none" };
  const before = formValues(original),
    changes = {};
  for (const [key, value] of Object.entries(values)) {
    if (JSON.stringify(value) !== JSON.stringify(before[key])) changes[key] = value;
  }
  // 日期移动由服务端统一平移，保留原始毫秒和发送状态。更改时段时需要传入完整起止。
  if ("date" in changes) {
    const shifted = { ...original };
    shiftDate(shifted, values.date);
    const projected = formValues(shifted);
    if (JSON.stringify(projected.reminder) === JSON.stringify(values.reminder)) delete changes.reminder;
    if (projected.start === values.start) delete changes.start;
    if (projected.end === values.end) delete changes.end;
  }
  if (entry.repeat !== "none" && scope === "single") {
    delete changes.repeat;
    delete changes.until;
  }
  if (!Object.keys(changes).length) throw new Error("尚未修改事项");
  return changes;
}

export function editorDraftKey(account, target) {
  const identity = target.entry?.occurrenceKey ?? "new/" + target.date;
  return (
    "agenda:draft:" +
    JSON.stringify([
      account,
      target.entry?.workspaceId ?? (target.visibility === "private" ? "private" : target.workspace?.id),
      identity,
    ])
  );
}
export function readDraft(key, entry) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key));
    if (!draft?.form || !validDay(draft.form.startDate) || !draft.requestId) return null;
    if (entry && (draft.version !== entry.version || draft.instanceVersion !== entry.instanceVersion))
      return { ...draft, stale: true };
    return draft;
  } catch {
    return null;
  }
}
