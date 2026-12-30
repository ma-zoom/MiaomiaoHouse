import { randomUUID } from "node:crypto";
import { addDays, nowInChina, stamp } from "../../shared/calendarEvents.mjs";
import { DEFAULT_TODO_QUADRANT } from "../../shared/todoPreferences.mjs";
import { agendaSummary, agendaWindows, selectAgenda } from "../../shared/agendaItems.mjs";
import { agendaAccess, agendaSourceId } from "./agendaProjection.js";
import { digest } from "./agendaImportPlan.js";
import {
  applyFields,
  check,
  expandRecord,
  master,
  newRecord,
  occurrenceRow,
  patchFields,
  refreshDue,
  resolveInstance,
  sqlMinute,
} from "./agendaDomain.js";
import {
  checkReminder,
  completeInstance,
  modifySingle,
  reviseSeries,
  scopeOf,
  touch,
} from "./agendaSeries.js";

const validId = (id) => typeof id === "string" && /^[\w-]{1,64}$/.test(id);
const validKey = (key) => typeof key === "string" && /^[\w-]{1,64}\/(?:once|\d{4}-\d\d-\d\d)$/.test(key);
const missing = "事项不存在或无权访问";
const changed = "事项已变化，请刷新后重新核对";

function authorized(record, access) {
  if (!record || record.item.is_deleted) return false;
  const { visibility, owner_user_id, workspace_id } = record.item;
  if (visibility === "private")
    return access.events && owner_user_id === access.userId && workspace_id === null;
  return (
    access.workspace &&
    access.workspace.visibility === visibility &&
    access.workspace.workspaceId === workspace_id &&
    access.workspace.ownerUserId === owner_user_id
  );
}
async function context(tx, viewer, command, write) {
  check(["list", "calendar"].includes(command.view), "访问视图无效");
  const access = agendaAccess(viewer, command);
  const { workspace, userId } = access;
  if (
    write &&
    command.expectedWorkspaceId != null &&
    String(command.expectedWorkspaceId) !== String(viewer.workspace?.id)
  ) {
    check(false, "待办工作区已变化", 409);
  }
  if (workspace && !(await tx.checkWorkspace(userId, workspace, write))) access.workspace = null;
  return access;
}
function workspaceWrite(access, viewer, cmd) {
  check(access.workspace, "工作区不可用", 403);
  check(String(cmd.expectedWorkspaceId) === access.workspace.workspaceId, "待办工作区已变化", 409);
  const role = viewer.membership?.role ?? viewer.workspace?.memberRole;
  check(!role || ["editor", "owner"].includes(role), "无权修改此清单", 403);
}
async function readRecord(tx, access, id, lock = false) {
  check(validId(id), "事项编号无效");
  const record = await tx.getRecord(id, lock);
  check(authorized(record, access), missing, 404);
  return record;
}
function assertVersion(record, cmd) {
  check(record.item.version === cmd.version, changed, 409);
}
function current(record, cmd) {
  assertVersion(record, cmd);
  check(validKey(cmd.occurrenceKey), "缺少本次事项编号");
  const selected = resolveInstance(record, cmd.occurrenceKey);
  check(cmd.instanceVersion === selected.entry.instanceVersion, changed, 409);
  return selected;
}

export function listAgenda(store, viewer, request) {
  const { from, to, mode = "detail" } = request;
  agendaWindows(from, to);
  check(["summary", "detail"].includes(mode), "查询模式无效");
  return store.transaction(async (tx) => {
    const access = await context(tx, viewer, request, false);
    const candidates = await tx.visible(access, from, to);
    function* entries() {
      for (const record of candidates) if (authorized(record, access)) yield* expandRecord(record, from, to);
    }
    const items = selectAgenda(entries(), from, to);
    const workspaceId = access.workspace?.workspaceId ?? null;
    return mode === "summary"
      ? { from, to, workspaceId, days: agendaSummary(items, from, to) }
      : { from, to, workspaceId, items };
  });
}

export function agendaDetail(store, viewer, id, request) {
  return store.transaction(async (tx) => {
    const access = await context(tx, viewer, request, false);
    let record = await readRecord(tx, access, id);
    const key = request.occurrenceKey;
    if (key != null) {
      check(validKey(key), "实例编号无效");
      // 已拆出的实体例外仍可用旧引用定位。重新校验目标范围，不以引用代替授权。
      const alias = await tx.findAlias(key);
      const root = record.segment?.root_id ?? id;
      check(key.split("/")[0] === root || alias === id, missing, 404);
      if (alias && alias !== id) record = await readRecord(tx, access, alias);
      if (!alias && key.endsWith("/once") === false) {
        const day = key.split("/")[1];
        const parts = await tx.visible(access, day, day);
        const owner = parts.find(
          (r) =>
            authorized(r, access) &&
            r.segment?.root_id === root &&
            r.item.item_date <= day &&
            (!r.item.repeat_until || r.item.repeat_until >= day),
        );
        if (owner) record = owner;
      }
    }
    return {
      itemId: record.item.item_id,
      version: record.item.version,
      fields: master(record),
      ...scopeOf(record.item),
      entry: key ? resolveInstance(record, key).entry : null,
    };
  });
}

async function carryover(tx, access, viewer, cmd, now) {
  workspaceWrite(access, viewer, cmd);
  const today = now.slice(0, 10),
    yesterday = addDays(today, -1);
  check(
    cmd.date === today && Array.isArray(cmd.items) && cmd.items.length > 0 && cmd.items.length <= 100,
    "昨日转入范围无效",
  );
  const ids = new Set(cmd.items.map((i) => i?.itemId));
  check(ids.size === cmd.items.length && [...ids].every(validId), "转入事项编号无效或重复");
  const moved = [],
    skipped = [];
  // 固定加锁顺序，任何版本冲突都撤销本次转入。
  for (const request of [...cmd.items].sort((a, b) => a.itemId.localeCompare(b.itemId))) {
    const record = await readRecord(tx, access, request.itemId, true);
    assertVersion(record, request);
    const { item } = record;
    check(item.workspace_id === access.workspace.workspaceId, missing, 404);
    if (
      item.item_date !== yesterday ||
      item.kind !== "date" ||
      item.repeat_type !== "none" ||
      item.overflow_mode !== "carryover" ||
      record.occurrences.some((r) => r.completion === "done")
    ) {
      skipped.push(item.item_id);
      continue;
    }
    const before = master(record);
    const fields = patchFields(before, { date: today });
    checkReminder(before, fields, now);
    applyFields(record, fields);
    item.carryover_since ??= yesterday;
    touch(record, access.userId, now);
    refreshDue(record, now);
    await tx.put(record);
    moved.push({ itemId: item.item_id, version: item.version });
  }
  return { result: { moved, skipped }, workspaceId: access.workspace.workspaceId };
}

async function perform(tx, viewer, access, cmd, now, legacyKey) {
  const actor = access.userId;
  if (cmd.action === "carryover") return carryover(tx, access, viewer, cmd, now);
  if (cmd.action === "create") {
    const visibility = cmd.visibility ?? (cmd.view === "calendar" ? "private" : access.workspace?.visibility);
    let scope;
    if (visibility === "private") {
      check(access.events, "无权创建私人日程", 403);
      scope = { ownerUserId: actor, workspaceId: null, visibility };
    } else {
      workspaceWrite(access, viewer, cmd);
      check(access.workspace.visibility === visibility, "工作区已改变", 409);
      scope = access.workspace;
    }
    const fields = patchFields(null, cmd.changes);
    if (cmd.view === "list") fields.quadrant ??= DEFAULT_TODO_QUADRANT;
    checkReminder(null, fields, now);
    const id = legacyKey ? agendaSourceId(legacyKey) : randomUUID();
    if (legacyKey) check(!(await tx.getRecord(id, true)), "旧编号已存在，请刷新后重试", 409);
    const record = newRecord(id, scope, actor, now, fields);
    if (legacyKey) record.legacyKey = legacyKey;
    refreshDue(record, now);
    await tx.put(record, true);
    return { result: { itemId: record.item.item_id, version: 1 }, workspaceId: scope.workspaceId };
  }

  const record = await readRecord(tx, access, cmd.itemId, true);
  const workspaceId = record.item.workspace_id;
  if (workspaceId) workspaceWrite(access, viewer, cmd);
  const selected = current(record, cmd);
  const multi =
    cmd.action !== "completion" &&
    (selected.base.repeat !== "none" || (cmd.changes?.repeat && cmd.changes.repeat !== "none"));
  const scope = cmd.scope ?? (multi ? null : "single");
  check(["single", "series", "future"].includes(scope), "请选择修改范围");
  check(cmd.action !== "completion" || scope === "single", "仅能完成本次事项");
  check(scope !== "future" || selected.base.repeat !== "none", "单次事项没有后续系列");
  const series = scope !== "single";
  check(!cmd.preview || series, "仅系列变更可预览");
  let target = record,
    additions = [];
  if (series) {
    const limit = await tx.nextBoundary(
      record.segment?.root_id ?? record.item.item_id,
      record.segment?.boundary_date ?? "1000-01-01",
    );
    const revised = reviseSeries(record, selected, cmd, actor, now, limit);
    if (revised.preview) return { result: revised.preview, workspaceId };
    ({ target, additions } = revised);
  } else {
    if (!selected.row) {
      selected.row = occurrenceRow(record, selected.day);
      record.occurrences.push(selected.row);
    }
    if (selected.row.override_payload?.reserved) selected.row.override_payload = null;
    if (cmd.action === "completion") {
      if (cmd.status === selected.entry.status)
        return {
          result: { itemId: cmd.itemId, version: cmd.version, instanceVersion: cmd.instanceVersion },
          workspaceId,
        };
      completeInstance(record, selected, cmd.status, actor, now);
    } else {
      modifySingle(record, selected, cmd, actor, now);
      if (Object.hasOwn(cmd.changes ?? {}, "reminder")) {
        record.reminder.version++;
        // 显式重设单次提醒时，旧版本的分钟游标不能吃掉同一分钟内的新触发时间。
        if (selected.base.repeat === "none") record.reminder.last_fired = null;
      }
    }
  }
  touch(record, actor, now);
  refreshDue(record, now);
  await tx.put(record);
  for (const addition of additions) {
    refreshDue(addition, now);
    await tx.put(addition, true);
  }
  const result = { itemId: target.item.item_id, version: target.item.version };
  if (!series) result.instanceVersion = selected.row.version;
  if (target !== record) result.previousVersion = record.item.version;
  if (additions.length) result.createdIds = additions.map((r) => r.item.item_id);
  return { result, workspaceId };
}

export async function mutateAgenda(store, viewer, command, now = stamp(nowInChina()), legacyKey = null) {
  const cmd = structuredClone(command);
  check(cmd.scope === undefined || ["single", "series", "future"].includes(cmd.scope), "修改范围无效");
  check(["create", "update", "delete", "completion", "carryover"].includes(cmd.action), "操作无效");
  check(cmd.preview === undefined || typeof cmd.preview === "boolean", "预览参数无效");
  if (cmd.preview) check(["delete", "update"].includes(cmd.action), "不支持预览");
  else
    check(typeof cmd.requestId === "string" && /^[a-zA-Z0-9_-]{8,80}$/.test(cmd.requestId), "请求编号无效");
  if (cmd.action === "update") check(cmd.changes && Object.keys(cmd.changes).length > 0, "未指定变更");
  // legacyKey 仅由服务端兼容路由传入，客户端不能选择内部事项编号。
  const hash = digest(legacyKey ? { cmd, legacyKey } : cmd);
  const run = () =>
    store.transaction(async (tx) => {
      const access = await context(tx, viewer, cmd, true);
      const prior = cmd.preview ? null : await tx.getOperation(access.userId, cmd.requestId);
      if (prior) {
        check(prior.request_hash === hash, "请求编号已用于其他操作", 409);
        if (prior.workspace_id) {
          workspaceWrite(access, viewer, cmd);
          check(prior.workspace_id === access.workspace.workspaceId, missing, 404);
        } else check(access.events, missing, 404);
        return prior.result_json;
      }
      const { result, workspaceId } = await perform(tx, viewer, access, cmd, now, legacyKey);
      if (!cmd.preview)
        await tx.log({
          actor_user_id: access.userId,
          request_id: cmd.requestId,
          request_hash: hash,
          action_name: cmd.action,
          edit_scope: cmd.scope ?? null,
          workspace_id: workspaceId,
          item_id: cmd.itemId ?? result.itemId ?? null,
          result_json: result,
          created_at: sqlMinute(now),
        });
      return result;
    });
  try {
    return await run();
  } catch (error) {
    if (["ER_LOCK_DEADLOCK", "ER_DUP_ENTRY"].includes(error.code)) return run();
    throw error;
  }
}
