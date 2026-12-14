import { isDateKey } from "./calendarDates.js";

function validId(value) {
  return typeof value === "string" && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
}
export function agendaDestination(item) {
  if (item?.type !== "agenda_reminder" || !validId(item.agendaNotice) || !isDateKey(item.todoDate))
    return null;
  const query = { agendaNotice: item.agendaNotice, date: item.todoDate };
  if (item.workspaceId == null) return { name: "calendar", query: { ...query, view: "day" } };
  if (!validId(String(item.workspaceId))) return null;
  return { name: "personal-todo", query: { ...query, workspaceId: String(item.workspaceId) } };
}
export function agendaNoticeId(name, query) {
  if (!validId(query.agendaNotice) || !isDateKey(query.date) || query.todoId != null) return null;
  if (name === "calendar" && query.view === "day" && query.workspaceId == null) return query.agendaNotice;
  if (name === "personal-todo" && validId(query.workspaceId)) return query.agendaNotice;
  return null;
}
