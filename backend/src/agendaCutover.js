import { isDeepStrictEqual } from "node:util";
import { addDays } from "../../shared/calendarEvents.mjs";
import { agendaSummary } from "../../shared/agendaItems.mjs";
import { compareAgendaDay } from "./agendaComparison.js";
import { agendaViewers, inventoryAgenda, agendaSnapshotHash } from "./agendaInventory.js";
import { digest, recordHash, planAgendaMigration } from "./agendaImportPlan.js";
import { readAgendaSource } from "./agendaStore.js";
import { projectAgenda } from "./agendaProjection.js";
import { listAgenda } from "./agendaService.js";

function reject(reason) {
  throw Object.assign(new Error(reason), { code: "AGENDA_CUTOVER_BLOCKED" });
}

function windows(cutover) {
  const date = cutover.slice(0, 10),
    year = date.slice(0, 4);
  return [
    [addDays(date, -45), addDays(date, -1)],
    [date, date],
    [addDays(date, 1), addDays(date, 90)],
    [year + "-12-20", addDays(year + "-12-31", 15)],
  ];
}

// 只向查询服务提供本批次的副本，不修改状态、不启动调度。禁止用于路由。
function stagedReader(staged, source) {
  const members = new Set(
    source.members.filter((m) => m.is_active).map((m) => m.workspace_id + "/" + m.user_id),
  );
  const records = staged.records.map((record) => ({ ...record, cutover: staged.cutover }));
  return {
    transaction: async (run) =>
      run({
        checkWorkspace: (id, w) => members.has(w.workspaceId + "/" + id),
        visible: () => records,
      }),
  };
}

function legacySnapshot(source, cutover) {
  return {
    cutover,
    todos: source.todos,
    events: source.events.map((r) => ({
      id: r.event_id,
      userId: r.user_id,
      version: r.version,
      data: typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload,
    })),
  };
}

// 独立按旧表归属过滤，不能因为新旧查询共用菜单判断就把越权结果当成一致。
function expectedFor(snapshot, actor, query) {
  const isCalendar = query.view === "calendar";
  if (!(isCalendar ? actor.canReadCalendar : actor.canReadTodos)) return null;
  const ws = actor.workspace;
  const shared =
    ws?.type === "shared" &&
    actor.membership?.active &&
    actor.membership.workspaceId === ws.id &&
    actor.membership.userId === actor.userId;
  const personal = ws?.type === "personal" && ws.ownerUserId === actor.userId;
  const include =
    actor.canReadTodos && (shared || personal) && (!isCalendar || query.calendarWorkspaceId === ws.id);
  const scoped = {
    cutover: snapshot.cutover,
    events: actor.canReadCalendar ? snapshot.events.filter((e) => e.userId === actor.userId) : [],
    todos: include
      ? snapshot.todos.filter((t) => t.workspace_id === ws.id && t.user_id === ws.ownerUserId)
      : [],
  };
  return projectAgenda(scoped, actor, query);
}

async function readView(read) {
  try {
    return await read();
  } catch (error) {
    if (error.status === 403) return null;
    throw error;
  }
}

// 除了两个菜单，还分别核对关闭工作区、失去菜单和退出共同清单时的结果。
function scenarios(viewer) {
  const id = viewer.workspace?.id;
  const listed = { view: "list" };
  const calendar = { view: "calendar", ...(id ? { calendarWorkspaceId: id } : {}) };
  const result = [
    [viewer, calendar],
    [viewer, listed],
  ];
  if (viewer.canReadCalendar && id) result.push([viewer, { view: "calendar" }]);
  if (viewer.canReadTodos && viewer.canReadCalendar) {
    result.push(
      [{ ...viewer, canReadCalendar: false }, listed],
      [{ ...viewer, canReadTodos: false }, calendar],
    );
  }
  if (viewer.workspace?.type === "shared" && viewer.canReadTodos) {
    result.push([{ ...viewer, membership: { ...viewer.membership, active: false } }, listed]);
  }
  return result;
}

export async function compareAgendaWindows(source, store, cutover) {
  const snapshot = legacySnapshot(source, cutover);
  const results = { requests: 0, denied: 0, expected: 0, actual: 0, hidden: 0, differences: 0, samples: [] };
  function record(problem) {
    results.differences++;
    if (problem.reason === "hidden" || problem.reason === "unauthorized") results.hidden++;
    if (results.samples.length < 25) results.samples.push(problem);
  }
  for (const viewer of agendaViewers(source)) {
    for (const [actor, view] of scenarios(viewer)) {
      for (const [from, to] of windows(cutover)) {
        const query = { ...view, from, to };
        const identity = { userId: viewer.userId, view: view.view, from, to };
        const before = expectedFor(snapshot, actor, query);
        const after = await readView(() => listAgenda(store, actor, query));
        const summary = await readView(() => listAgenda(store, actor, { ...query, mode: "summary" }));
        results.requests++;
        if (!before || !after || !summary) {
          if (!before && !after && !summary) results.denied++;
          else record({ ...identity, reason: before ? "unexpectedDenial" : "unauthorized" });
          continue;
        }
        results.expected += before.items.length;
        results.actual += after.items.length;
        const allowedKeys = new Set(before.items.map((e) => e.occurrenceKey));
        for (const diff of compareAgendaDay({
          userId: viewer.userId,
          date: from,
          expected: before.items,
          actual: after.items,
          allowedKeys,
          compareFields: true,
        })) {
          record({ ...identity, ...diff });
        }
        if (!isDeepStrictEqual(summary.days, agendaSummary(before.items, from, to)) || "items" in summary)
          record({ ...identity, reason: "summary" });
      }
    }
  }
  return results;
}

export function verifyAgendaRestore(original, restored) {
  const hash = agendaSnapshotHash(original);
  if (hash !== agendaSnapshotHash(restored)) reject("恢复副本与备份来源不一致");
  return hash;
}

function matchesBatch(inventory, staged) {
  if (!staged || staged.cutover !== inventory.cutover || staged.records.length !== inventory.counts.sources)
    return false;
  const hashes = [];
  for (const record of staged.records) {
    if (record.ref.batch_id !== inventory.batchId || recordHash(record) !== record.ref.content_hash)
      return false;
    hashes.push([record.ref.source_key, record.ref.content_hash]);
  }
  hashes.sort(([a], [b]) => (a < b ? -1 : 1));
  return digest({ cutover: inventory.cutover, hashes: hashes.map((h) => h[1]) }) === inventory.manifest;
}

// 输出仅含数量、标识及原因，禁止序列化来源、备份或待导入对象到报告。
export async function reviewAgendaCutover(source, staged, options, { restoredHash } = {}) {
  const inventory = inventoryAgenda(source, options);
  const problems = { ...inventory.problems };
  if (restoredHash !== inventory.snapshotHash) problems.restoreUnverified = 1;
  const valid = matchesBatch(inventory, staged);
  if (!valid) problems.manifestMismatch = 1;
  let comparison = null;
  if (valid && !inventory.counts.invalid) {
    comparison = await compareAgendaWindows(source, stagedReader(staged, source), inventory.cutover);
    if (comparison.differences) problems.windowDifferences = comparison.differences;
    if (!comparison.requests || comparison.denied === comparison.requests) problems.noVisibleChecks = 1;
  }
  return { inventory, comparison, problems, readyForRehearsal: !Object.keys(problems).length };
}

// 脱敏副本预检入口。由调用方传入只读连接池，不加载环境配置，不需要在副本上建统一表。
// 即使内存模拟完全一致，也不能替代实库恢复、提交和投递验证。
export async function previewAgendaCutover(pool, options) {
  const source = await readAgendaSource(pool, { audit: true });
  const inventory = inventoryAgenda(source, options);
  let comparison = null;
  if (!inventory.counts.invalid) {
    const { cutover, records } = planAgendaMigration(source, options);
    comparison = await compareAgendaWindows(source, stagedReader({ cutover, records }, source), cutover);
  }
  return { inventory, comparison, readOnly: true, readyForRehearsal: false };
}

// 在隔离库的切换事务内再次检查，不接受早先的数量汇总作为最终依据。
// 这里只检查证据，不修改数据库，不提供线上激活接口。
export function assertAgendaHandoff(report, { source, batch, records, activity, from }) {
  const reviewed = report?.inventory;
  if (
    !reviewed ||
    report?.readyForRehearsal !== true ||
    Object.keys(report.problems).length ||
    !report.comparison ||
    report.comparison.differences !== 0 ||
    report.comparison.hidden !== 0 ||
    report.comparison.expected !== report.comparison.actual
  )
    reject("盘点、对账或备份恢复未通过");
  if (
    !["staged", "active"].includes(from) ||
    batch?.status !== from ||
    batch?.batch_id !== reviewed.batchId ||
    batch.manifest_hash !== reviewed.manifest ||
    batch.cutover_at !== reviewed.cutover ||
    batch.source_count !== reviewed.counts.sources ||
    batch.processed !== batch.source_count
  )
    reject("批次状态或切换时间已变化");
  if (["operations", "deliveries", "otherItems", "segments", "links"].some((k) => activity?.[k] !== 0))
    reject("存在新写入或投递，必须保留增量，禁止直接切回旧库");
  if (agendaSnapshotHash(source) !== reviewed.snapshotHash) reject("旧数据、授权、通知或推送队列已变化");
  if (!matchesBatch(reviewed, { cutover: batch.cutover_at, records })) reject("迁移后的内容或进度已变化");
}
