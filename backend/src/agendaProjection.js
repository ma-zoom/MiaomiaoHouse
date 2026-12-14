import { createHash } from "node:crypto";
import { minute, occurrences, stamp, triggerMinute, validDay } from "../../shared/calendarEvents.mjs";
import {
  agendaOccurrenceKey,
  agendaSummary,
  agendaWindows,
  selectAgenda,
} from "../../shared/agendaItems.mjs";

function id(value) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  return typeof value === "string" && /^[1-9]\d*$/.test(value) ? value : null;
}

// 同一份旧数据反复转换得到相同编号。旧日程的主键包含账号，旧待办的主键不随工作区转移。
export function agendaSourceId(key) {
  return createHash("sha256").update(key).digest("base64url");
}

export function agendaAccess(viewer, { view, calendarWorkspaceId }) {
  const userId = id(viewer.userId);
  const events = viewer.canReadCalendar === true;
  const todos = viewer.canReadTodos === true;
  if (!userId || !(view === "calendar" ? events : todos)) {
    throw Object.assign(new Error("无权访问此页面"), { status: 403 });
  }

  const result = { userId, events, workspace: null };
  const { workspace, membership } = viewer;
  const workspaceId = id(workspace?.id);
  const ownerUserId = id(workspace?.ownerUserId);
  if (
    !todos ||
    !workspaceId ||
    !ownerUserId ||
    (workspace.status != null && workspace.status !== "active") ||
    (view === "calendar" && id(calendarWorkspaceId) !== workspaceId)
  )
    return result;

  const personal = workspace.type === "personal" && ownerUserId === userId;
  const shared =
    workspace.type === "shared" &&
    membership?.active === true &&
    id(membership.userId) === userId &&
    id(membership.workspaceId) === workspaceId;
  if (personal || shared) result.workspace = { workspaceId, ownerUserId, visibility: workspace.type };
  return result;
}

function identity(itemId, originalDate, version, fallbackStatus, states) {
  const occurrenceKey = agendaOccurrenceKey(itemId, originalDate);
  const state = states?.get(occurrenceKey);
  if (state && !["open", "done", "unmarked"].includes(state.status)) {
    throw new Error("事项完成状态无效");
  }
  return {
    itemId,
    occurrenceKey,
    originalDate,
    version,
    instanceVersion: state?.version ?? 0,
    status: state?.status ?? fallbackStatus,
  };
}

function* calendarItems(snapshot, userId, windows) {
  for (const row of snapshot.events) {
    // 先过滤账号和删除标记，随后才读取内容、计算例外和完成状态。
    if (id(row.userId) !== userId || row.data == null) continue;
    if (!row.id) throw new Error("日程缺少来源编号");
    const itemId = agendaSourceId("calendar/" + userId + "/" + row.id);
    const { repeat, until } = row.data.event;
    for (const { from, to } of windows) {
      for (const item of occurrences(row.data, from, to)) {
        const original = repeat === "none" ? null : item.originalDate;
        const status = item.end <= snapshot.cutover ? "unmarked" : "open";
        yield {
          ...identity(itemId, original, row.version, status, snapshot.states),
          visibility: "private",
          ownerUserId: userId,
          workspaceId: null,
          kind: item.allDay ? "allDay" : "timed",
          date: item.start.slice(0, 10),
          start: item.start,
          end: item.end,
          title: item.title,
          location: item.location ?? "",
          notes: item.notes ?? "",
          repeat,
          until: until ?? null,
          quadrant: null,
          sortOrder: 0,
          reminder:
            item.reminder == null
              ? null
              : {
                  type: "relative",
                  minutesBefore: item.reminder,
                  at: stamp(triggerMinute(item)),
                },
        };
      }
    }
  }
}

function* todoItems(snapshot, workspace, from, to) {
  for (const row of snapshot.todos) {
    if (id(row.workspace_id) !== workspace.workspaceId || Number(row.is_deleted ?? 0) !== 0) continue;
    if (!validDay(row.todo_date) || !id(row.id)) throw new Error("待办的来源编号或日期无效");
    if (row.todo_date < from || row.todo_date > to) continue;
    const itemId = agendaSourceId("todo/" + row.id);
    const status = Number(row.completed) === 1 ? "done" : "open";
    yield {
      ...identity(itemId, null, row.revision, status, snapshot.states),
      ...workspace,
      kind: "date",
      date: row.todo_date,
      start: null,
      end: null,
      title: row.content,
      location: "",
      notes: "",
      repeat: "none",
      until: null,
      quadrant: row.quadrant ?? null,
      sortOrder: row.sort_order ?? 0,
      reminder:
        row.remind_at == null
          ? null
          : {
              type: "absolute",
              at: row.remind_at,
              state: row.reminder_state,
            },
    };
  }
}

/**
 * 只读转换。snapshot 是已解码的日程行（含归属 userId）、待办行、固定切换时刻和可选的按次状态。
 * viewer 由服务端会话、菜单授权、当前工作区及有效成员关系提供，不能从查询参数构造。
 * 这里不初始化存储、不投递提醒，也不改变任何来源对象。
 */
export function projectAgenda(snapshot, viewer, request) {
  const { view, from, to, mode = "detail" } = request;
  if (!["calendar", "list"].includes(view) || !["detail", "summary"].includes(mode)) {
    throw Object.assign(new Error("事项查询模式无效"), { status: 400 });
  }
  const { userId, events, workspace } = agendaAccess(viewer, request);
  const windows = agendaWindows(from, to);
  if (events && (!snapshot.cutover || stamp(minute(snapshot.cutover)) !== snapshot.cutover)) {
    throw new Error("缺少有效的历史日程切换时间");
  }
  function* visibleItems() {
    if (events) yield* calendarItems(snapshot, userId, windows);
    if (workspace) yield* todoItems(snapshot, workspace, from, to);
  }
  const items = selectAgenda(visibleItems(), from, to);
  if (mode === "summary") return { from, to, days: agendaSummary(items, from, to) };
  return { from, to, items };
}
