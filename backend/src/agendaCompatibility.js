import { Router } from "express";
import { randomUUID } from "node:crypto";
import { addDays, cleanEvent, nowInChina, stamp, validDay } from "../../shared/calendarEvents.mjs";
import { agendaWindows } from "../../shared/agendaItems.mjs";
import { agendaAccess, agendaSourceId } from "./agendaProjection.js";
import { actual, check, master, resolveInstance } from "./agendaDomain.js";
import { mutateAgenda } from "./agendaService.js";
import { digest } from "./agendaImportPlan.js";
import { agendaViewer } from "./agendaRoutes.js";
import { calendarWindow } from "./calendarEventRoutes.js";
import { normalizeTodoInput } from "./personalTodoStore.js";

const incompatible = "事项包含新版字段或需要确认修改范围，请刷新后使用新版事项编辑";
const missing = "事项不存在或无权访问";
const keyOf = (record) => record.legacyKey ?? record.ref?.source_key;
const handler = (action) => async (req, res, next) => {
  try {
    await action(req, res);
  } catch (e) {
    next(e);
  }
};
const eventId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function event(fields) {
  const { title, start, end, repeat, until, notes, location, kind, reminder } = fields;
  return {
    title,
    start,
    end,
    repeat,
    until,
    notes,
    location,
    allDay: kind === "allDay",
    reminder: reminder?.minutesBefore ?? null,
  };
}
function oldEvent(record) {
  const base = master(record);
  check(base.kind !== "date" && base.reminder?.type !== "absolute", incompatible, 409);
  const exceptions = {};
  for (const row of record.occurrences) {
    if (row.is_canceled) exceptions[row.original_key] = null;
    else if (row.override_payload?.fields || row.override_payload?.start) {
      const fields = actual(base, row.original_key, row);
      check(fields.kind !== "date" && fields.reminder?.type !== "absolute", incompatible, 409);
      exceptions[row.original_key] = { ...event(fields), repeat: "none", until: null };
    }
  }
  return {
    id: keyOf(record).split("/").at(-1),
    version: record.item.version,
    data: { event: event(base), exceptions },
  };
}
function oldTodo(record) {
  const { item } = record,
    source = keyOf(record);
  check(
    item.kind === "date" && item.repeat_type === "none" && Number.isSafeInteger(Number(source.slice(5))),
    incompatible,
    409,
  );
  const { entry } = resolveInstance(record, item.item_id + "/once");
  return {
    id: Number(source.slice(5)),
    workspace_id: Number(item.workspace_id),
    todo_date: entry.date,
    content: entry.title,
    completed: entry.status === "done",
    sort_order: entry.sortOrder,
    overflow_mode: entry.overflowMode,
    quadrant: entry.quadrant,
    carryover_since: item.carryover_since,
    revision: entry.version,
    remind_at: entry.reminder?.at?.slice(0, 19) ?? null,
    reminder_state: entry.reminder?.state ?? "none",
    created_by_user_id: Number(item.created_by_user_id),
    updated_by_user_id: Number(item.updated_by_user_id),
    created_at: item.created_at,
    updated_at: item.updated_at,
  };
}

// 仅处理有原编号的事项。历史引用与兼容入口产生的新引用不会写回旧业务表。
export function createAgendaCompatibility({ store, roleService, personalTodoStore, enrich }, calendar) {
  const router = Router();
  router.use(async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const viewer = await agendaViewer(req.auth.session.user, roleService, personalTodoStore);
      const access = agendaAccess(viewer, { view: calendar ? "calendar" : "list" });
      const expected = req.body?.expectedWorkspaceId ?? req.query.expectedWorkspaceId;
      if (!calendar) {
        check(access.workspace, "工作区不可用", 403);
        check(
          expected == null || String(expected) === access.workspace.workspaceId,
          "待办工作区已变化，请刷新后重新确认",
          409,
        );
      }
      const scope = calendar
        ? { view: "calendar" }
        : { view: "list", expectedWorkspaceId: access.workspace.workspaceId };
      const prefix = calendar ? "calendar/" + access.userId + "/" : "todo/";
      const readable = (r) =>
        r &&
        !r.item.is_deleted &&
        keyOf(r)?.startsWith(prefix) &&
        (calendar
          ? r.item.visibility === "private" && r.item.owner_user_id === access.userId
          : r.item.workspace_id === access.workspace.workspaceId &&
            r.item.visibility === access.workspace.visibility &&
            r.item.owner_user_id === access.workspace.ownerUserId);
      const read = (action) =>
        store.transaction(async (tx) => {
          if (!calendar) check(await tx.checkWorkspace(access.userId, access.workspace, false), missing, 404);
          return action(tx);
        });
      async function one(id) {
        check(
          calendar ? eventId.test(id) : /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)),
          "事项编号无效",
        );
        const result = await read((tx) => tx.getRecord(agendaSourceId(prefix + id)));
        check(readable(result) && keyOf(result) === prefix + id, missing, 404);
        return result;
      }
      async function range(from, to) {
        agendaWindows(from, to);
        return read(async (tx) =>
          (await tx.visible({ ...access, events: calendar }, from, to)).filter(readable),
        );
      }
      const write = (cmd, key) => mutateAgenda(store, viewer, { ...scope, ...cmd }, undefined, key);
      const receipt = (requestId) => read((tx) => tx.getOperation(access.userId, requestId));
      res.locals.legacy = { one, range, write, prefix, viewer, receipt };
      next();
    } catch (error) {
      next(error);
    }
  });
  router.get(
    "/",
    handler(async (req, res) => {
      const { range, viewer } = res.locals.legacy;
      if (calendar) {
        const { from, to, summary } = req.query;
        return res.json(
          await calendarWindow(
            { list: async () => (await range(from, to)).map(oldEvent) },
            viewer.userId,
            from,
            to,
            summary === "1",
          ),
        );
      }
      const today = stamp(nowInChina()).slice(0, 10);
      const from = req.query.startDate ?? addDays(today, -15),
        to = req.query.endDate ?? addDays(today, 45);
      const rows = (await range(from, to))
        .filter((r) => r.item.item_date >= from && r.item.item_date <= to)
        .map(oldTodo);
      rows.sort(
        (a, b) => a.todo_date.localeCompare(b.todo_date) || a.sort_order - b.sort_order || a.id - b.id,
      );
      res.json({ workspaceId: viewer.workspace.id, items: await enrich(rows) });
    }),
  );
  router.get(
    "/:id",
    handler(async (req, res) => {
      const row = await res.locals.legacy.one(req.params.id);
      if (calendar) {
        const { version, data } = oldEvent(row);
        return res.json({ version, ...data });
      }
      res.json({ item: (await enrich([oldTodo(row)]))[0] });
    }),
  );
  if (!calendar)
    router.post(
      "/carryover",
      handler(async (req, res) => {
        const { range, write } = res.locals.legacy;
        const date = req.body?.targetDate ?? req.body?.target_date;
        check(validDay(date) && date === stamp(nowInChina()).slice(0, 10), "目标日期无效");
        const day = addDays(date, -1);
        const items = (await range(day, day))
          .filter(
            (r) =>
              r.item.item_date === day &&
              r.item.kind === "date" &&
              r.item.repeat_type === "none" &&
              r.item.overflow_mode === "carryover" &&
              !oldTodo(r).completed,
          )
          .map((r) => ({ itemId: r.item.item_id, version: r.item.version }));
        const moved = items.length
          ? (await write({ action: "carryover", date, items, requestId: digest(["carryover", date, items]) }))
              .moved.length
          : 0;
        res.json({ count: moved, sourceDate: day, targetDate: date });
      }),
    );
  for (const [method, path, action] of [
    ["post", "/", "create"],
    ["put", "/:id", "update"],
    ["delete", "/:id", "delete"],
  ]) {
    router[method](
      path,
      handler(async (req, res) => {
        const ctx = res.locals.legacy,
          body = req.body ?? {};
        if (calendar) return writeCalendar(ctx, action, req.params.id ?? body.id, body, res);
        if (action !== "create")
          check(
            body.expectedWorkspaceId != null || req.query.expectedWorkspaceId != null,
            "请先确认工作区",
            409,
          );
        const id = await writeTodo(ctx, action, req.params.id, body, req.query);
        if (action === "delete") return res.json({ success: true });
        res
          .status(action === "create" ? 201 : 200)
          .json({ item: (await enrich([oldTodo(await ctx.one(id))]))[0] });
      }),
    );
  }
  router.use((_req, res) => res.status(404).json({ message: missing }));
  return router;
}

async function writeTodo({ one, write, viewer }, action, id, body, query) {
  const requestId = body.requestId ?? randomUUID();
  const record = action === "create" ? null : await one(id);
  const current = record ? oldTodo(record) : {};
  const cmd = { action, requestId };
  if (record) {
    const { item } = record;
    check(!item.notes && !item.location, incompatible, 409);
    const { entry } = resolveInstance(record, item.item_id + "/once");
    Object.assign(cmd, {
      itemId: item.item_id,
      occurrenceKey: entry.occurrenceKey,
      instanceVersion: entry.instanceVersion,
      version: Number(body.revision ?? query.revision),
    });
    check(cmd.version === entry.version, "待办已变化，请刷新后重新核对", 409);
    if (action === "delete") {
      await write(cmd);
      return id;
    }
  }
  let data;
  try {
    data = normalizeTodoInput(body, current);
  } catch {
    check(false, "请核对待办内容、日期、象限与提醒时间");
  }
  const changes = {};
  for (const [field, name] of [
    ["content", "title"],
    ["todo_date", "date"],
    ["quadrant", "quadrant"],
    ["overflow_mode", "overflowMode"],
  ]) {
    if (data[field] !== current[field]) changes[name] = data[field];
  }
  if (!record || Object.hasOwn(body, "remind_at") || Object.hasOwn(body, "remindAt")) {
    if (data.remind_at !== current.remind_at)
      changes.reminder = data.remind_at ? { type: "absolute", at: data.remind_at } : null;
  }
  if (!!data.completed !== !!current.completed) {
    check(record && Object.keys(changes).length === 0, incompatible, 409);
    cmd.action = "completion";
    cmd.status = data.completed ? "done" : "open";
  } else cmd.changes = changes;
  if (!record) {
    // 同一账号重复提交同一请求编号时，返回相同旧式数字编号。由服务端生成，冲突时禁止覆盖。
    id = String(parseInt(digest(["legacy-todo", viewer.userId, requestId]).slice(0, 13), 16) + 1);
    await write(cmd, "todo/" + id);
  } else if (cmd.action !== "update" || Object.keys(changes).length) await write(cmd);
  return id;
}

async function writeCalendar({ one, write, prefix, receipt }, action, id, body, res) {
  check(typeof id === "string" && eventId.test(id), "日程编号无效");
  check(["single", "series"].includes(body.scope), "修改范围无效");
  const cmd = { action, requestId: digest([prefix, id, action, body]) };
  // 旧日程协议没有单独的请求编号。对完整原请求取摘要，重试时先找回执，
  // 避免读取已变更的实例版本或已被本次操作删除的例外。
  const prior = await receipt(cmd.requestId);
  if (prior) {
    check(
      !prior.workspace_id && prior.item_id === agendaSourceId(prefix + id) && prior.action_name === action,
      incompatible,
      409,
    );
    return res.json({ id, version: prior.result_json.version });
  }
  let previous;
  if (action === "create") check(body.version === 0 && body.scope === "series", "日程版本无效");
  else {
    const record = await one(id);
    const base = master(record);
    const single = body.scope === "single";
    check((base.repeat !== "none") === single && (!single || validDay(body.originalDate)), incompatible, 409);
    const key = record.item.item_id + "/" + (single ? body.originalDate : "once");
    const { entry } = resolveInstance(record, key);
    previous = entry;
    check(
      entry.kind !== "date" &&
        !entry.quadrant &&
        entry.status !== "done" &&
        entry.reminder?.type !== "absolute",
      incompatible,
      409,
    );
    Object.assign(cmd, {
      itemId: record.item.item_id,
      version: body.version,
      scope: "single",
      occurrenceKey: key,
      instanceVersion: entry.instanceVersion,
    });
  }
  if (action !== "delete") {
    const { allDay, reminder, repeat, until, title, start, end, location, notes } = cleanEvent(body.event);
    check(action === "create" || repeat === "none", incompatible, 409);
    cmd.changes = {
      title,
      start,
      end,
      location: location ?? "",
      notes: notes ?? "",
      kind: allDay ? "allDay" : "timed",
      reminder: reminder == null ? null : { type: "relative", minutesBefore: reminder },
    };
    if (previous && (previous.reminder?.minutesBefore ?? null) === reminder) delete cmd.changes.reminder;
    if (action === "create") Object.assign(cmd.changes, { repeat, until: until ?? null });
  }
  const result = await write(cmd, action === "create" ? prefix + id : null);
  res.json({ id, version: result.version });
}
