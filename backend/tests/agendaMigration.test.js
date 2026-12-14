import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agendaSample, monday, query, viewer } from "./agendaSample.js";
import { legacyRows, options } from "./agendaLegacySample.js";
import { MemoryAgendaStore } from "../src/agendaStore.js";
import { planAgendaMigration } from "../src/agendaImportPlan.js";
import {
  migrateAgenda,
  rollbackAgendaMigration,
  readStagedAgenda,
  stagedSnapshot,
} from "../src/agendaMigration.js";
import { projectAgenda } from "../src/agendaProjection.js";

describe("统一事项 · 历史迁移", () => {
  it("增量和新装表结构一致，增量脚本只建新表", () => {
    const sql = (name) =>
      readFileSync(new URL("../../database/" + name, import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const schema = sql("agenda.sql");
    expect(sql("init.sql")).toContain(schema.trim());
    expect(schema.match(/CREATE TABLE IF NOT EXISTS agenda_/g)).toHaveLength(5);
    expect(schema).not.toMatch(/\b(DROP|TRUNCATE|INSERT|ALTER|UPDATE)\b/i);
  });

  it("只读盘点保留未知、删除、账号复合编号、单次覆盖、取消与投递进度", () => {
    const source = legacyRows();
    const before = structuredClone(source);
    const { records, issues, counts } = planAgendaMigration(source, options);
    expect(counts).toEqual({
      sources: 6,
      mapped: 6,
      invalid: 0,
      deleted: 2,
      repeating: 1,
      overrides: 1,
      canceled: 1,
      completed: 2,
      todoReminders: { none: 0, pending: 1, sent: 1, canceled: 1 },
    });
    expect(issues).toEqual([]);
    expect(records).toHaveLength(6);
    expect(source).toEqual(before);
    const series = records.find((r) => r.item.repeat_type === "weekly");
    const deleted = records.find((r) => r.item.kind === "deleted");
    expect(series.item).toMatchObject({
      visibility: "private",
      workspace_id: null,
      created_by_user_id: null,
      created_at: null,
    });
    expect(deleted.item).toMatchObject({ owner_user_id: "2", is_deleted: 1, title: null });
    expect(series.item.item_id).not.toBe(deleted.item.item_id);
    expect(series.reminder).toMatchObject({
      minutes_before: 10,
      next_due: source.events[0].next_due,
      last_fired: source.events[0].last_fired,
    });
    expect(series.occurrences).toMatchObject([
      { original_key: "2026-12-28", actual_start: "2026-12-29 09:30:00", is_canceled: 0 },
      { original_key: "2027-01-04", is_canceled: 1, override_payload: null },
    ]);
    const carried = records.find((r) => r.ref.source_key === "todo/12");
    expect(carried.item).toMatchObject({
      owner_user_id: "1",
      visibility: "shared",
      created_by_user_id: "2",
      carryover_since: "2026-12-20",
      quadrant: null,
    });
    expect(carried.ref.create_key).toBe(source.todos[0].create_key);
    expect(carried.reminder).toMatchObject({
      reminder_state: "pending",
      remind_at: "2026-12-21 14:50:27.123",
    });
    const completed = records.find((r) => r.ref.source_key === "todo/13");
    expect(completed.occurrences[0]).toMatchObject({
      original_key: "once",
      completion: "done",
      completed_at: null,
      completed_by_user_id: null,
    });
    expect(completed.reminder.reminder_state).toBe("sent");
    const hidden = records.find((r) => r.ref.source_key === "todo/9007199254740993");
    expect(hidden.item).toMatchObject({ visibility: "personal", is_deleted: 1, updated_by_user_id: null });
    expect(hidden.item.title).toHaveLength(500);
  });

  it("迁移两次、反转来源顺序、调整分批数，按两位成员的明细和摘要核对", async () => {
    const store = new MemoryAgendaStore();
    const source = legacyRows();
    expect(await migrateAgenda(store, source, options)).toMatchObject({ inserted: 6, reused: 0 });
    source.events.reverse();
    source.todos.reverse();
    expect(await migrateAgenda(store, source, { ...options, pageSize: 5 })).toMatchObject({
      inserted: 0,
      reused: 6,
    });
    const snapshot = stagedSnapshot(await readStagedAgenda(store, options.batchId));
    for (const id of [1, 2])
      for (const view of ["calendar", "list"])
        for (const mode of ["detail", "summary"]) {
          const request = { ...query(view, monday, "2026-12-31"), mode };
          expect(projectAgenda(snapshot, viewer(id), request)).toEqual(
            projectAgenda(agendaSample(), viewer(id), request),
          );
        }
    expect(projectAgenda(snapshot, viewer(), query("calendar", "2027-01-04")).items).toEqual([]);
  });

  it.each([
    (s) => (s.todos[0].workspace_id = null),
    (s) => (s.todos[0].user_id = "2"),
    (s) => (s.workspaces[0].status = "inactive"),
    (s) => (s.events[0].payload = "not json private title"),
    (s) => (s.events[0].payload.exceptions["2026-12-22"] = null),
    (s) => (s.todos[0].id = Number.MAX_SAFE_INTEGER + 1),
    (s) => s.todos.push({ ...s.todos[1] }),
    (s) => (s.todos[0].remind_at = "2026-02-29 12:20:12"),
    (s) => (s.todos[0].create_key = "invalid"),
    (s) => (s.events[0].next_due = ""),
    (s) => (s.todos[0].carryover_since = "2026-04-31"),
  ])("异常源数据阻止整批写入，报告不含正文 %#", async (corrupt) => {
    const store = new MemoryAgendaStore();
    const source = legacyRows();
    corrupt(source);
    const { issues } = planAgendaMigration(source, options);
    expect(issues.length).toBeGreaterThan(0);
    expect(JSON.stringify(issues)).not.toMatch(/private title|产品评审|交周报/);
    await expect(migrateAgenda(store, source, options)).rejects.toThrow("来源盘点异常");
    expect(store.batches.size).toBe(0);
    expect(store.records.size).toBe(0);
  });

  it("分批写入异常保留上一批进度，重试从断点继续", async () => {
    const store = new MemoryAgendaStore();
    const run = store.transaction.bind(store);
    let calls = 0;
    store.transaction = async (action) =>
      run((tx) =>
        action({
          ...tx,
          insert: async (record) => {
            if (++calls === 4) throw new Error("中断");
            await tx.insert(record);
          },
        }),
      );
    await expect(migrateAgenda(store, legacyRows(), options)).rejects.toThrow("中断");
    expect(store.records.size).toBe(2);
    expect(store.batches.get(options.batchId).processed).toBe(2);
    await expect(readStagedAgenda(store, options.batchId)).rejects.toThrow("尚未就绪");
    expect(await migrateAgenda(store, legacyRows(), options)).toMatchObject({ inserted: 4, reused: 2 });
  });

  it("相同业务版本但投递进度有变化，禁止静默覆盖或更换切换时间", async () => {
    const store = new MemoryAgendaStore();
    const source = legacyRows();
    await migrateAgenda(store, source, options);
    source.events[0].next_due = null;
    await expect(migrateAgenda(store, source, options)).rejects.toThrow("来源已变化");
    await expect(
      migrateAgenda(store, legacyRows(), { ...options, cutover: "2026-12-15T00:00" }),
    ).rejects.toThrow("来源已变化");
    await expect(migrateAgenda(store, legacyRows(), { ...options, batchId: "overlap" })).rejects.toThrow();
    expect(store.records.size).toBe(6);
  });

  it("回退只影响对应批次，可重复执行且不复活删除记录", async () => {
    const store = new MemoryAgendaStore();
    const source = legacyRows();
    const original = structuredClone(source);
    await migrateAgenda(store, { ...source, todos: [] }, options);
    await migrateAgenda(store, { ...source, events: [] }, { ...options, batchId: "other" });
    await expect(rollbackAgendaMigration(store, options.batchId + " ")).rejects.toThrow("批次编号无效");
    expect(await rollbackAgendaMigration(store, options.batchId)).toBe(3);
    expect(await rollbackAgendaMigration(store, options.batchId)).toBe(0);
    expect((await readStagedAgenda(store, "other")).records).toHaveLength(3);
    await expect(migrateAgenda(store, { ...source, todos: [] }, options)).rejects.toThrow("变化");
    expect(source).toEqual(original);
  });

  it("已启用、已写入或已投递的批次不可回退", async () => {
    for (const modify of [
      (store) => (store.batches.get(options.batchId).status = "active"),
      (store) => store.records.values().next().value.item.version++,
      (store) => (store.records.values().next().value.reminder.last_fired = "100"),
      (store) => store.records.values().next().value.occurrences.pop(),
    ]) {
      const store = new MemoryAgendaStore();
      await migrateAgenda(store, legacyRows(), options);
      modify(store);
      await expect(rollbackAgendaMigration(store, options.batchId)).rejects.toMatchObject({
        code: "AGENDA_MIGRATION_CONFLICT",
      });
      expect(store.records.size).toBe(6);
    }
  });
});
