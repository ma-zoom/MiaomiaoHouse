import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { MemoryDocScheduleStore } from "../src/docScheduleStore.js";
import { MemoryDocScheduleCategoryStore, MySqlDocScheduleCategoryStore } from "../src/docScheduleCategoryStore.js";
import { createDocScheduleCategoryRouter } from "../src/docScheduleCategoryRoutes.js";

const input = { source_date: "2026-11-24", target_date: "7026-11-23", period_start: "2026-11-23",
  parent_category: "项目/A", category: "功能/B", target_parent: "项目/A", expected_ids: ["a", "b", "c"] };
const row = (id, rest = {}) => ({ id, schedule_date: input.source_date, record_type: "daily", period_start: null,
  parent_category: input.parent_category, category: input.category, block_type: "todo", content: `任务${id}`,
  completed: false, todo_time: "15:30", sequence: 1000, ...rest });
const source = [row("a"), row("b", { block_type: "text", content: "说明\n换行", todo_time: null, sequence: 2000 }),
  row("c", { completed: true, sequence: 3000 })];
const target = row("weekly", { schedule_date: input.target_date, record_type: "weekly", period_start: input.period_start,
  todo_time: "wd:135", content: "周报已有待办", sequence: 8500 });
const meta = { schedule_date: input.source_date, parent_category: input.parent_category, category: input.category,
  stage: "analysis", development_progress: 60, expected_revision: 0 };

async function setup({ emptyWeekly = false, lastCategory = false } = {}) {
  const blocks = new MemoryDocScheduleStore();
  for (const item of source) await blocks.create(7, item);
  await blocks.create(8, row("other-user"));
  if (!lastCategory) await blocks.create(7, row("other-category", { category: "其他子分类" }));
  if (!emptyWeekly) await blocks.create(7, target);
  const store = new MemoryDocScheduleCategoryStore(blocks);
  await store.save(7, meta);
  if (!emptyWeekly) await store.save(7, { ...meta, schedule_date: input.target_date, stage: "testing", development_progress: 30 });
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.auth = { session: { user: { id: Number(req.get("test-user") || 7) } } }; next(); });
  app.use(createDocScheduleCategoryRouter(store));
  const move = (value = input, user = 7) => request(app).post("/categories/transfer-daily").set("test-user", String(user)).send(value);
  return { blocks, store, move };
}

describe("moving a daily subcategory to its weekly report", () => {
  it("moves every original row once, preserving text, completion, times and order, with the destination label taking priority", async () => {
    const { blocks, store, move } = await setup();
    const existing = { ...blocks.blocks.get("weekly") };
    const result = (await move().expect(200)).body;
    expect(result.movedIds).toEqual(["a", "b", "c"]);
    expect(result.dailyItems.map((item) => item.id)).toEqual(["other-category"]);
    expect(result.weeklyItems.map((item) => item.sequence)).toEqual([8500, 9500, 10500, 11500]);
    for (const item of source) expect(blocks.blocks.get(item.id)).toMatchObject({ ...item,
      record_type: "weekly", period_start: input.period_start, schedule_date: input.target_date,
      sequence: 9500 + source.indexOf(item) * 1000 });
    expect(blocks.blocks.get("weekly")).toEqual(existing);
    expect(blocks.blocks.get("other-user").record_type).toBe("daily");
    expect(await store.list(7, input.source_date, input.source_date)).toEqual([]);
    expect((await store.list(7, input.target_date, input.target_date))[0]).toMatchObject({ stage: "testing", development_progress: 30 });
  });

  it.each(["analysis", "development", "pending_testing"])("inherits %s and progress into an empty weekly report, leaving one editable daily row", async (stage) => {
    const { blocks, store, move } = await setup({ emptyWeekly: true, lastCategory: true });
    await store.save(7, { ...meta, stage, expected_revision: 1 });
    const result = (await move().expect(200)).body;
    expect(result.weeklyItems).toHaveLength(3);
    expect(result.weeklyItems.every((item) => item.parent_category === input.parent_category && item.category === input.category)).toBe(true);
    expect(result.dailyItems).toHaveLength(1);
    expect(result.dailyItems[0]).toMatchObject({ schedule_date: input.source_date, record_type: "daily", period_start: null,
      parent_category: "默认", category: "常规", block_type: "text", content: "", completed: false });
    expect((await store.list(7, input.target_date, input.target_date))[0]).toMatchObject({ stage, development_progress: 60 });
    expect([...blocks.blocks.values()].filter((item) => item.user_id === 7)).toHaveLength(4);
  });

  it("retries a lost acknowledgement without moving later additions, duplicating the placeholder or overwriting weekly edits", async () => {
    const { blocks, move } = await setup({ emptyWeekly: true, lastCategory: true });
    const first = (await move().expect(200)).body;
    await blocks.create(7, row("later"));
    await blocks.update(7, "a", { content: "周报继续编辑", todo_time: "wd:24" });
    const second = (await move().expect(200)).body;
    expect(second.alreadyMoved).toBe(true);
    expect(second.dailyItems.map((item) => item.id)).toEqual([first.dailyItems[0].id, "later"]);
    expect(second.weeklyItems).toHaveLength(3);
    expect(blocks.blocks.get("a")).toMatchObject({ content: "周报继续编辑", todo_time: "wd:24" });
    expect(blocks.blocks.get("later").record_type).toBe("daily");
  });

  it("rejects a changed, deleted or another user's source before writing anything", async () => {
    const { blocks, move } = await setup();
    let before = JSON.stringify([...blocks.blocks]);
    await move(input, 8).expect(409); expect(JSON.stringify([...blocks.blocks])).toBe(before);
    await blocks.create(7, row("new")); before = JSON.stringify([...blocks.blocks]);
    await move().expect(409); expect(JSON.stringify([...blocks.blocks])).toBe(before);
    await blocks.remove(7, "new"); await blocks.remove(7, "b"); before = JSON.stringify([...blocks.blocks]);
    await move().expect(409); expect(JSON.stringify([...blocks.blocks])).toBe(before);
  });

  it.each([
    { expected_ids: [] }, { expected_ids: ["a", "a"] }, { expected_ids: [1] }, { expected_ids: ["x".repeat(37)] },
    { source_date: "2099-12-31" }, { source_date: "7026-11-24" }, { source_date: "2026-11-30" },
    { period_start: "2026-02-30" }, { period_start: "2026-11-24" }, { target_date: "2026-11-23" },
    { category: "" }, { parent_category: "" }, { target_parent: "" }, { period_start: null }
  ])("rejects malformed or mismatched report input %j", async (changes) => {
    const { blocks, move } = await setup(); const before = JSON.stringify([...blocks.blocks]);
    await move({ ...input, ...changes }).expect(400); expect(JSON.stringify([...blocks.blocks])).toBe(before);
  });
});

describe("daily category transfer transaction", () => {
  function database(failure) {
    let writes = 0;
    const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), query: vi.fn(async (sql) => {
      if (sql.includes("FROM doc_schedule_category_meta")) return [[{ ...meta, id: "stage", revision: 1 }]];
      if (sql.startsWith("SELECT")) return [source];
      if (sql.startsWith("UPDATE") && ++writes === 2 && failure === "row") throw Error("row failed");
      if (sql.startsWith("INSERT INTO doc_schedule_category_meta") && failure === "meta") throw Error("meta failed");
      if (sql.startsWith("INSERT INTO doc_schedule_blocks") && failure === "placeholder") throw Error("placeholder failed");
      return [{ affectedRows: 1 }];
    }) };
    return { connection, store: new MySqlDocScheduleCategoryStore({ getConnection: async () => connection }) };
  }
  it("locks both reports and commits all rows, metadata and source placeholder together", async () => {
    const { connection, store } = database();
    const result = await store.transferDaily(7, input);
    expect(result.movedIds).toEqual(["a", "b", "c"]);
    expect(connection.query.mock.calls[0][0]).toContain("FOR UPDATE");
    expect(connection.query.mock.calls[0][1]).toMatchObject({ weeklyDate: input.target_date, dailyDate: input.source_date, userId: 7 });
    const updates = connection.query.mock.calls.filter(([sql]) => sql.startsWith("UPDATE"));
    expect(updates).toHaveLength(3);
    expect(updates.every(([sql, value]) => !sql.includes("content =") && !sql.includes("completed =")
      && value.record_type === "weekly" && value.period_start === input.period_start)).toBe(true);
    expect(connection.query.mock.calls.find(([sql]) => sql.startsWith("INSERT INTO doc_schedule_category_meta"))[1])
      .toMatchObject({ stage: "analysis", development_progress: 60, schedule_date: input.target_date });
    expect(connection.commit).toHaveBeenCalledOnce(); expect(connection.release).toHaveBeenCalledOnce();
  });
  it.each(["row", "meta", "placeholder"])("rolls back all changes after a %s write failure", async (failure) => {
    const { connection, store } = database(failure);
    await expect(store.transferDaily(7, input)).rejects.toThrow(/failed/);
    expect(connection.rollback).toHaveBeenCalledOnce(); expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
  });
  it("rejects a source conflict before the first mutation", async () => {
    const { connection, store } = database();
    expect((await store.transferDaily(7, { ...input, expected_ids: ["a"] })).conflict).toBe("source_changed");
    expect(connection.query).toHaveBeenCalledOnce(); expect(connection.rollback).toHaveBeenCalledOnce();
  });
});
