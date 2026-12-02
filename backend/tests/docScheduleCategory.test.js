import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { MemoryDocScheduleStore } from "../src/docScheduleStore.js";
import { MemoryDocScheduleCategoryStore, MySqlDocScheduleCategoryStore } from "../src/docScheduleCategoryStore.js";
import { createDocScheduleCategoryRouter } from "../src/docScheduleCategoryRoutes.js";
import { attachCategoryMeta, categoryStageText } from "../../shared/docScheduleCategory.mjs";

const key = { schedule_date: "2026-11-16", parent_category: "项目/A", category: "功能/B" };
const state = { ...key, stage: "development", development_progress: 60, expected_revision: 0 };
const row = (id, extra = {}) => ({ id, ...key, block_type: "todo", content: "验收接口", completed: false, sequence: 1000, ...extra });
async function setup() {
  const blocks = new MemoryDocScheduleStore();
  await blocks.create(7, row("a"));
  await blocks.create(7, row("b", { content: "历史内容", schedule_date: "2026-11-15" }));
  await blocks.create(8, row("other-user"));
  const store = new MemoryDocScheduleCategoryStore(blocks);
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.auth = { session: { user: { id: Number(req.get("test-user") || 7) } } }; next(); });
  app.use(createDocScheduleCategoryRouter(store));
  return { app, store, blocks };
}

describe("daily subcategory status", () => {
  it("saves, reloads, clears and retries a label without changing todo completion or history", async () => {
    const { app, blocks } = await setup();
    const first = await request(app).put("/category-meta").send(state).expect(200);
    expect(categoryStageText(first.body.item)).toBe("开发中：60%");
    const retry = await request(app).put("/category-meta").send(state).expect(200);
    expect(retry.body.item.revision).toBe(1);
    const loaded = await request(app).get("/category-meta?startDate=2026-11-16&endDate=2026-11-16").expect(200);
    expect(loaded.body.items).toHaveLength(1);
    expect(loaded.body.items[0]).toMatchObject({ ...key, stage: "development", development_progress: 60 });
    expect(blocks.blocks.get("a").completed).toBe(false);
    expect((await request(app).get("/category-meta?endDate=2026-11-15")).body.items).toEqual([]);
    await request(app).put("/category-meta").send({ ...key, stage: null, development_progress: null, expected_revision: 1 }).expect(200);
    expect((await request(app).get("/category-meta")).body.items[0].stage).toBeNull();
  });
  it.each([0, 100])("accepts development progress boundary %s", async (progress) => {
    const { app } = await setup();
    await request(app).put("/category-meta").send({ ...state, development_progress: progress }).expect(200);
  });
  it.each([-1, 101, 60.5, "60", null, "", {}, true])("rejects invalid development progress %j", async (progress) => {
    const { app, store } = await setup();
    await request(app).put("/category-meta").send({ ...state, development_progress: progress }).expect(400);
    expect(await store.list(7)).toHaveLength(0);
  });
  it.each(["pending_development", "pending_testing", "testing", "pending_release", "released"])("accepts %s without inventing a development percentage", async (stage) => {
    const { app } = await setup();
    const response = await request(app).put("/category-meta").send({ ...state, stage, development_progress: null }).expect(200);
    expect(categoryStageText(response.body.item)).not.toContain("%");
  });
  it.each([0, 60, 100])("saves and reloads analysis progress %s", async (progress) => {
    const { app } = await setup();
    await request(app).put("/category-meta").send({ ...state, stage: "analysis", development_progress: progress }).expect(200);
    const response = await request(app).get("/category-meta").expect(200);
    expect(response.body.items[0]).toMatchObject({ stage: "analysis", development_progress: progress });
    expect(categoryStageText(response.body.items[0])).toBe(`分析中：${progress}%`);
  });
  it.each([-1, 101, 60.5, "60", "", {}, true])("rejects invalid analysis progress %j", async (progress) => {
    const { app, store } = await setup();
    await request(app).put("/category-meta").send({ ...state, stage: "analysis", development_progress: progress }).expect(400);
    expect(await store.list(7)).toHaveLength(0);
  });
  it("keeps legacy analysis labels and displays their missing percentage as zero", async () => {
    const { app } = await setup();
    const response = await request(app).put("/category-meta").send({ ...state, stage: "analysis", development_progress: null }).expect(200);
    expect(categoryStageText(response.body.item)).toBe("分析中：0%");
  });
  it("isolates users, parent names and dates", async () => {
    const { app, blocks } = await setup();
    await request(app).put("/category-meta").send(state).expect(200);
    expect((await request(app).get("/category-meta").set("test-user", "8")).body.items).toEqual([]);
    await blocks.create(7, row("second-parent", { parent_category: "项目/C" }));
    await request(app).put("/category-meta").send({ ...state, parent_category: "项目/C", development_progress: 20 }).expect(200);
    await request(app).put("/category-meta").send({ ...state, schedule_date: "2026-11-15", development_progress: 10 }).expect(200);
    expect((await request(app).get("/category-meta")).body.items.map((item) => item.development_progress).sort()).toEqual([10, 20, 60]);
  });
  it("rejects stale writes and missing, private or invalid categories", async () => {
    const { app } = await setup();
    await request(app).put("/category-meta").send(state).expect(200);
    const conflict = await request(app).put("/category-meta").send({ ...state, development_progress: 30 }).expect(409);
    expect(conflict.body.current.development_progress).toBe(60);
    await request(app).put("/category-meta").send({ ...state, category: "不存在" }).expect(404);
    await request(app).put("/category-meta").send({ ...state, schedule_date: "7026-11-16" }).expect(404);
    for (const schedule_date of ["2099-12-31", "2026-02-30"]) await request(app).put("/category-meta").send({ ...state, schedule_date }).expect(400);
    await request(app).put("/category-meta").send({ ...state, stage: "unknown" }).expect(400);
  });
  it("retains the development number while testing, then returns to development", async () => {
    const { store } = await setup();
    await store.save(7, state);
    await store.save(7, { ...state, stage: "testing", expected_revision: 1 });
    expect((await store.list(7))[0]).toMatchObject({ stage: "testing", development_progress: 60, revision: 2 });
  });
  it("renames and moves whole categories with their metadata and original row IDs", async () => {
    const { store, blocks } = await setup();
    await store.save(7, state);
    let result = await store.change(7, { ...key, action: "rename", target_category: "发布验收" });
    expect(result.metaItems[0]).toMatchObject({ category: "发布验收", development_progress: 60 });
    result = await store.change(7, { ...key, category: "发布验收", action: "move", target_parent: "交付" });
    expect(result.metaItems[0]).toMatchObject({ parent_category: "交付", category: "发布验收", development_progress: 60 });
    result = await store.change(7, { ...key, parent_category: "交付", action: "rename_parent", target_parent: "客户" });
    expect(result.metaItems[0].parent_category).toBe("客户");
    expect(blocks.blocks.get("a")).toMatchObject({ parent_category: "客户", category: "发布验收", content: "验收接口", completed: false });
  });
  it("keeps the destination label when merging and removes stale metadata when deleting", async () => {
    const { store, blocks } = await setup();
    await store.save(7, state);
    await blocks.create(7, row("destination", { parent_category: "交付" }));
    await store.save(7, { ...state, parent_category: "交付", stage: "released", development_progress: null });
    const moved = await store.change(7, { ...key, action: "move", target_parent: "交付" });
    expect(moved.merged).toBe(true);
    expect(moved.metaItems).toHaveLength(1);
    expect(moved.metaItems[0].stage).toBe("released");
    await store.change(7, { ...key, parent_category: "交付", action: "remove" });
    expect(await store.list(7)).toEqual([]);
    expect(blocks.blocks.get("a").is_deleted).toBe(true);
    expect(blocks.blocks.get("other-user").is_deleted).toBe(false);
  });
  it("prunes a label after its last row is moved and does not resurrect it for a new same-name category", async () => {
    const { store, blocks } = await setup();
    await store.save(7, state);
    await blocks.update(7, "a", { category: "新分类" });
    await store.prune(7);
    await blocks.create(7, row("replacement"));
    expect(await store.list(7)).toEqual([]);
  });
  it("coalesces labeled direct rows for export without changing the input or repeating a heading", () => {
    const group = { date: key.schedule_date, parentCategories: [{ name: key.parent_category, categories: [
      { name: "常规", key: "direct:1", blocks: [row("1")] }, { name: "常规", key: "direct:2", blocks: [row("2")] }
    ] }] };
    const decorated = attachCategoryMeta([group], [{ ...state, category: "常规" }]);
    expect(decorated[0].parentCategories[0].categories).toHaveLength(1);
    expect(decorated[0].parentCategories[0].categories[0].blocks).toHaveLength(2);
    expect(group.parentCategories[0].categories).toHaveLength(2);
  });
});

describe("MySQL category transactions", () => {
  function database(failWrite = false) {
    const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), query: vi.fn(async (sql) => {
      if (sql.includes("FROM doc_schedule_blocks")) return [[{ ...row("a"), user_id: 7, record_type: "daily" }]];
      if (sql.includes("SELECT *") && sql.includes("doc_schedule_category_meta")) return [[]];
      if (failWrite) throw new Error("database write failed");
      return [{ affectedRows: 1 }];
    }) };
    return { connection, store: new MySqlDocScheduleCategoryStore({ getConnection: async () => connection }) };
  }
  it("locks the category and writes both status fields and revision before commit", async () => {
    const { store, connection } = database();
    await store.save(7, state);
    expect(connection.query.mock.calls[0][0]).toContain("FOR UPDATE");
    expect(connection.query.mock.calls[2][1]).toMatchObject({ stage: "development", development_progress: 60, revision: 1, user_id: 7 });
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
  });
  it("rolls back a failed category mutation without committing half of it", async () => {
    const { store, connection } = database(true);
    await expect(store.change(7, { ...key, action: "rename", target_category: "新分类" })).rejects.toThrow("database write failed");
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
  });
});
