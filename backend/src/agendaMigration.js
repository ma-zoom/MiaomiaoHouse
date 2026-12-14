import { checkAgendaBatchId, digest, planAgendaMigration, recordHash } from "./agendaImportPlan.js";

function conflict(message) {
  throw Object.assign(new Error(message), { code: "AGENDA_MIGRATION_CONFLICT" });
}

// 调用者持有批次锁。包含已删除行、例外、完成状态、创建去重键和调度进度。
async function verify(tx, batch, plan) {
  const records = await tx.list(batch.batch_id);
  if (records.length !== batch.processed) conflict("批次记录数不符");
  const expected = plan && new Map(plan.records.map(({ ref }) => [ref.source_key, ref.content_hash]));
  for (const record of records) {
    const { ref } = record;
    if (
      !record.item ||
      !record.reminder ||
      ref.content_hash !== recordHash(record) ||
      (expected && expected.get(ref.source_key) !== ref.content_hash)
    ) {
      conflict("已导入事项发生变化，禁止覆盖或回退");
    }
  }
  // 整批再次校验，避免来源引用和单行校验值一起被改动后仍可通过恢复或回退检查。
  if (batch.processed === batch.source_count) {
    const sorted = [...records].sort((a, b) => (a.ref.source_key < b.ref.source_key ? -1 : 1));
    const hashes = sorted.map((r) => r.ref.content_hash);
    if (digest({ cutover: batch.cutover_at, hashes }) !== batch.manifest_hash)
      conflict("迁移清单与批次校验值不符");
  }
  return records;
}

export async function migrateAgenda(store, source, { batchId, cutover, pageSize = 100 }) {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new Error("分批数量无效");
  const plan = planAgendaMigration(source, { batchId, cutover });
  if (plan.issues.length) {
    throw Object.assign(new Error("来源盘点异常，未写入事项"), { issues: plan.issues });
  }
  let inserted = 0;
  for (;;) {
    const result = await store.transaction(async (tx) => {
      let batch = await tx.getBatch(batchId);
      if (!batch) {
        batch = {
          batch_id: batchId,
          cutover_at: cutover,
          manifest_hash: plan.manifest,
          source_count: plan.records.length,
          processed: 0,
          status: "loading",
        };
        await tx.createBatch(batch);
      }
      if (
        (batch.status === "staged" && batch.processed !== batch.source_count) ||
        batch.manifest_hash !== plan.manifest ||
        batch.source_count !== plan.records.length ||
        batch.cutover_at !== cutover ||
        !["loading", "staged"].includes(batch.status)
      ) {
        conflict("批次或来源已变化，请重新核对");
      }
      const page = plan.records.slice(batch.processed, batch.processed + pageSize);
      for (const record of page) await tx.insert(record);
      batch.processed += page.length;
      const complete = batch.processed === batch.source_count;
      if (complete) {
        await verify(tx, batch, plan);
        if (batch.status === "staged") return { complete, count: 0 };
        batch.status = "staged";
      }
      // 进度和本页数据一起提交，失败后可用同一份快照和批次编号继续。
      await tx.saveBatch(batch);
      return { complete, count: page.length };
    });
    inserted += result.count;
    if (result.complete) break;
  }
  return { batchId, total: plan.records.length, inserted, reused: plan.records.length - inserted };
}

export async function readStagedAgenda(store, batchId) {
  checkAgendaBatchId(batchId);
  return store.transaction(async (tx) => {
    const batch = await tx.getBatch(batchId);
    if (batch?.status !== "staged" || batch.processed !== batch.source_count) conflict("迁移批次尚未就绪");
    const records = await verify(tx, batch);
    return { cutover: batch.cutover_at, records };
  });
}

export async function rollbackAgendaMigration(store, batchId) {
  checkAgendaBatchId(batchId);
  return store.transaction(async (tx) => {
    const batch = await tx.getBatch(batchId);
    if (batch?.status === "rolled_back") return 0;
    if (!batch || !["loading", "staged"].includes(batch.status)) conflict("此批次不允许回退");
    const records = await verify(tx, batch);
    await tx.remove(batchId);
    batch.status = "rolled_back";
    await tx.saveBatch(batch);
    return records.length;
  });
}

// 由统一存储的实际字段还原第一批查询输入，用于切换前两页逐项对账。无权改变原工作区或调度。
export function stagedSnapshot({ cutover, records }) {
  const events = [],
    todos = [],
    states = new Map();
  for (const { item, ref, reminder, occurrences } of records) {
    if (item.is_deleted) continue;
    if (ref.source_key.startsWith("todo/")) {
      const once = occurrences.find((o) => o.original_key === "once");
      todos.push({
        id: ref.source_key.slice(5),
        workspace_id: item.workspace_id,
        todo_date: item.item_date,
        content: item.title,
        completed: once.completion === "done",
        quadrant: item.quadrant,
        sort_order: item.sort_order,
        revision: item.version,
        overflow_mode: item.overflow_mode,
        carryover_since: item.carryover_since,
        remind_at: reminder.remind_at,
        reminder_state: reminder.reminder_state,
      });
      continue;
    }
    const event = {
      title: item.title,
      start: item.start_at.slice(0, 16).replace(" ", "T"),
      end: item.end_at.slice(0, 16).replace(" ", "T"),
      allDay: item.kind === "allDay",
      location: item.location,
      notes: item.notes,
      repeat: item.repeat_type,
      until: item.repeat_until,
      reminder: reminder.minutes_before,
    };
    const exceptions = {};
    for (const row of occurrences) {
      if (row.is_canceled || row.override_payload)
        exceptions[row.original_key] = row.is_canceled ? null : row.override_payload;
      if (row.completion) states.set(row.occurrence_key, { version: row.version, status: row.completion });
    }
    events.push({
      userId: item.owner_user_id,
      id: ref.source_key.split("/")[2],
      version: item.version,
      data: { event, exceptions },
    });
  }
  return { cutover, events, todos, states };
}
