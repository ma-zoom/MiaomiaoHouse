import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { MemoryDocScheduleStore } from "../src/docScheduleStore.js";
import { MemoryDocScheduleCategoryStore, MySqlDocScheduleCategoryStore } from "../src/docScheduleCategoryStore.js";
import { createDocScheduleCategoryRouter } from "../src/docScheduleCategoryRoutes.js";

const input = { source_date: "7026-11-16", period_start: "2026-11-16", parent_category: "本周", category: "功能/B",
  target_date: "2026-11-17", target_parent: "项目/A", expected_ids: ["a", "b", "c"] };
const weeklyRow = (id, rest = {}) => ({ id, schedule_date: input.source_date, record_type: "weekly", period_start: input.period_start,
  parent_category: input.parent_category, category: input.category, block_type: "todo", content: `任务${id}`, completed: false, todo_time: "wd:135", sequence: 1000, ...rest });
const source = [weeklyRow("a", { sequence: 1000 }), weeklyRow("b", { block_type: "text", content: "方案说明\n保留换行", todo_time: null, sequence: 2000 }),
  weeklyRow("c", { completed: true, todo_time: "weekday:7", sequence: 3000 })];
const target = { id: "daily", schedule_date: input.target_date, record_type: "daily", period_start: null,
  parent_category: input.target_parent, category: input.category, block_type: "todo", content: "既有日报待办", completed: false, todo_time: "15:30", sequence: 8000 };

async function setup({ emptyTarget = false, lastCategory = false } = {}) {
  const blocks = new MemoryDocScheduleStore();
  for (const row of source) await blocks.create(7, row);
  if (!lastCategory) await blocks.create(7, weeklyRow("other-category", { category: "另一个子分类", sequence: 4000 }));
  await blocks.create(8, weeklyRow("other-user"));
  if (!emptyTarget) await blocks.create(7, target);
  const store = new MemoryDocScheduleCategoryStore(blocks);
  if (!emptyTarget) await store.save(7, { schedule_date: input.target_date, parent_category: input.target_parent, category: input.category,
    stage: "development", development_progress: 60, expected_revision: 0 });
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.auth = { session: { user: { id: Number(req.get("test-user") || 7) } } }; next(); });
  app.use(createDocScheduleCategoryRouter(store));
  const move = (value = input, user = 7) => request(app).post("/categories/transfer-weekly").set("test-user", String(user)).send(value);
  return { blocks, store, app, move };
}

describe("moving a weekly subcategory to a daily report", () => {
  it("moves all original IDs, text and completed todos in order, clears weekdays and keeps the destination label", async () => {
    const { blocks, store, move } = await setup();
    const before = JSON.parse(JSON.stringify(blocks.blocks.get("daily")));
    const result = (await move().expect(200)).body;
    expect(result.movedIds).toEqual(["a", "b", "c"]);
    expect(result.weeklyItems.map((item) => item.id)).toEqual(["other-category"]);
    expect(result.dailyItems.map((item) => item.id)).toEqual(["daily", "a", "b", "c"]);
    expect(result.dailyItems.slice(1).map((item) => item.sequence)).toEqual([9000, 10000, 11000]);
    for (const original of source) expect(blocks.blocks.get(original.id)).toMatchObject({ id: original.id, record_type: "daily",
      schedule_date: input.target_date, period_start: null, parent_category: "项目/A", category: "功能/B", content: original.content,
      completed: original.completed, block_type: original.block_type, todo_time: null });
    expect(blocks.blocks.get("daily")).toEqual(before);
    expect((await store.list(7))[0]).toMatchObject({ stage: "development", development_progress: 60, revision: 1 });
    expect(blocks.blocks.get("other-user").record_type).toBe("weekly");
    expect(blocks.blocks.get("other-category").record_type).toBe("weekly");
  });

  it("moves an entire historical week category using its source period rather than the current week", async () => {
    const { blocks, move } = await setup();
    for (const row of source) await blocks.update(7, row.id, { period_start: "2026-11-09", schedule_date: "7026-11-09" });
    const result = (await move({ ...input, period_start: "2026-11-09", source_date: "7026-11-09" }).expect(200)).body;
    expect(result.movedIds).toHaveLength(3);
    expect(result.weeklyItems).toHaveLength(1);
    expect(result.weeklyItems[0]).toMatchObject({ content: "", parent_category: "本周", category: "本周计划", period_start: "2026-11-09" });
    expect(blocks.blocks.get("other-category").period_start).toBe("2026-11-16");
  });

  it("creates the subcategory under the default parent when today is empty and leaves one weekly placeholder", async () => {
    const { blocks, move } = await setup({ emptyTarget: true, lastCategory: true });
    const result = (await move({ ...input, target_parent: "默认" }).expect(200)).body;
    expect(result.dailyItems).toHaveLength(3);
    expect(result.dailyItems.every((row) => row.parent_category === "默认" && row.category === input.category)).toBe(true);
    expect(result.weeklyItems).toHaveLength(1);
    expect(result.weeklyItems[0]).toMatchObject({ record_type: "weekly", period_start: input.period_start, content: "", block_type: "text", completed: false, todo_time: null,
      parent_category: "本周", category: "本周计划" });
    expect([...blocks.blocks.values()].filter((row) => row.user_id === 7)).toHaveLength(4);
  });

  it("is idempotent after a lost response and does not move later additions or overwrite subsequent daily edits", async () => {
    const { blocks, move } = await setup({ emptyTarget: true, lastCategory: true });
    const value = { ...input, target_parent: "默认" };
    const first = (await move(value).expect(200)).body;
    await blocks.update(7, "a", { content: "移入后继续编辑", completed: true });
    await blocks.create(7, weeklyRow("later-addition"));
    const second = (await move(value).expect(200)).body;
    expect(second.alreadyMoved).toBe(true);
    expect(second.weeklyItems.map((row) => row.id)).toContain(first.weeklyItems[0].id);
    expect(second.weeklyItems).toHaveLength(2);
    expect(blocks.blocks.get("later-addition").record_type).toBe("weekly");
    expect(blocks.blocks.get("a")).toMatchObject({ content: "移入后继续编辑", completed: true });
    expect(second.dailyItems).toHaveLength(3);
    expect(second.dailyItems[0].sequence).toBe(first.dailyItems[0].sequence);
  });

  it("rejects changed source membership before moving any record", async () => {
    const { blocks, move } = await setup();
    await blocks.create(7, weeklyRow("new-row"));
    const before = JSON.stringify([...blocks.blocks]);
    const result = await move().expect(409);
    expect(result.body.code).toBe("source_changed");
    expect(JSON.stringify([...blocks.blocks])).toBe(before);
  });

  it("rejects a deleted target parent without altering the weekly category", async () => {
    const { blocks, move } = await setup();
    await blocks.remove(7, "daily");
    const before = JSON.stringify([...blocks.blocks]);
    expect((await move().expect(409)).body.code).toBe("target_missing");
    expect(JSON.stringify([...blocks.blocks])).toBe(before);
  });

  it("keeps the category on the server when a source row was removed or belongs to another user", async () => {
    const { blocks, move } = await setup();
    await move(input, 8).expect(409);
    expect(blocks.blocks.get("a").record_type).toBe("weekly");
    await blocks.remove(7, "b");
    await move().expect(409);
    expect(blocks.blocks.get("a").record_type).toBe("weekly");
    expect(blocks.blocks.get("c").record_type).toBe("weekly");
  });

  it("keeps legacy clock times using the same rule as individual todo transfers", async () => {
    const { blocks, move } = await setup();
    await blocks.update(7, "a", { todo_time: "16:30" });
    await move().expect(200);
    expect(blocks.blocks.get("a").todo_time).toBe("16:30");
    expect(blocks.blocks.get("c").todo_time).toBeNull();
  });

  it.each([
    { expected_ids: [] }, { expected_ids: ["a", "a"] }, { expected_ids: [1] }, { expected_ids: ["a".repeat(37)] },
    { source_date: "2026-11-16" }, { period_start: "2026-02-30" }, { target_date: "2099-12-31" },
    { target_date: "7026-11-17" }, { target_parent: "" }, { category: null }
  ])("rejects malformed transfer input %j", async (changes) => {
    const { blocks, move } = await setup();
    const before = JSON.stringify([...blocks.blocks]);
    await move({ ...input, ...changes }).expect(400);
    expect(JSON.stringify([...blocks.blocks])).toBe(before);
  });
});

describe("MySQL weekly category move transaction", () => {
  function database({ failUpdate = false, failPlaceholder = false, otherCategory = false } = {}) {
    let updates = 0;
    const rows = [...source, ...(otherCategory ? [weeklyRow("other", { category: "其他" })] : []), target].map((row) => ({ ...row, user_id: 7, is_deleted: 0 }));
    const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), query: vi.fn(async (sql) => {
      if (sql.startsWith("SELECT")) return [rows];
      if (sql.startsWith("UPDATE") && ++updates === 2 && failUpdate) throw new Error("second update failed");
      if (sql.startsWith("INSERT INTO doc_schedule_blocks") && failPlaceholder) throw new Error("placeholder failed");
      return [{ affectedRows: 1 }];
    }) };
    return { connection, store: new MySqlDocScheduleCategoryStore({ getConnection: async () => connection }) };
  }

  it("locks both reports and commits all updates and the placeholder together, preserving content columns", async () => {
    const { connection, store } = database();
    const result = await store.transferWeekly(7, input);
    expect(result.movedIds).toHaveLength(3);
    expect(connection.query.mock.calls[0][0]).toContain("FOR UPDATE");
    const updates = connection.query.mock.calls.filter(([sql]) => sql.startsWith("UPDATE"));
    expect(updates).toHaveLength(3);
    expect(updates.every(([sql]) => !sql.includes("content =") && !sql.includes("completed ="))).toBe(true);
    expect(updates.every(([, params]) => params.userId === 7)).toBe(true);
    expect(connection.query.mock.calls.filter(([sql]) => sql.startsWith("INSERT INTO doc_schedule_blocks"))).toHaveLength(1);
    expect(connection.query.mock.calls.filter(([sql]) => sql.startsWith("INSERT INTO doc_schedule_report_events"))).toHaveLength(3);
    expect(connection.commit).toHaveBeenCalledOnce(); expect(connection.release).toHaveBeenCalledOnce();
  });

  it.each([{ failUpdate: true }, { failPlaceholder: true }])("rolls back every write when any step fails %j", async (options) => {
    const { connection, store } = database(options);
    await expect(store.transferWeekly(7, input)).rejects.toThrow(/failed/);
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled(); expect(connection.release).toHaveBeenCalledOnce();
  });

  it("rolls back a source conflict before performing any write", async () => {
    const { connection, store } = database();
    expect((await store.transferWeekly(7, { ...input, expected_ids: ["a"] })).conflict).toBe("source_changed");
    expect(connection.query).toHaveBeenCalledOnce(); expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
  });
});
