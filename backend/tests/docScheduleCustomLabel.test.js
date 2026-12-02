import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { MemoryDocScheduleStore, MySqlDocScheduleStore } from "../src/docScheduleStore.js";
import { MemoryDocScheduleCategoryStore, MySqlDocScheduleCategoryStore, ensureDocCategoryCustomLabel } from "../src/docScheduleCategoryStore.js";
import { createDocScheduleCategoryRouter } from "../src/docScheduleCategoryRoutes.js";
import { createDocScheduleRecoveryRouter } from "../src/docScheduleRecoveryRoutes.js";
import { categoryStageText } from "../../shared/docScheduleCategory.mjs";

const key = { schedule_date: "2026-11-26", parent_category: "项目", category: "需求" };
const state = { ...key, stage: "custom", custom_label: "客户确认中", development_progress: null, expected_revision: 0 };
const row = { id: "daily", ...key, record_type: "daily", period_start: null, block_type: "todo", content: "需求梳理", completed: false, todo_time: null, sequence: 1000 };
const weekly = { schedule_date: "7026-11-23", record_type: "weekly", period_start: "2026-11-23" };
async function setup() {
  const blocks = new MemoryDocScheduleStore(); await blocks.create(7, row);
  const store = new MemoryDocScheduleCategoryStore(blocks);
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.auth = { session: { user: { id: Number(req.get("test-user") || 7) } } }; next(); });
  app.use(createDocScheduleCategoryRouter(store));
  app.use("/blocks", createDocScheduleRecoveryRouter(blocks, { afterCategoryChange: id => store.prune(id) }));
  return { app, blocks, store, save: value => request(app).put("/category-meta").send(value) };
}

describe("custom subcategory labels", () => {
  it("saves, reloads, trims and retries a label, detecting changes to its text as conflicts", async () => {
    const { app, save } = await setup();
    const first = (await save({ ...state, custom_label: " 客户确认中 " }).expect(200)).body.item;
    expect(first).toMatchObject({ stage: "custom", custom_label: "客户确认中", revision: 1 });
    expect((await save(state).expect(200)).body.item.revision).toBe(1);
    expect((await request(app).get("/category-meta").expect(200)).body.items[0].custom_label).toBe("客户确认中");
    const changed = { ...state, custom_label: "客户评审通过" };
    expect((await save(changed).expect(409)).body.current.custom_label).toBe("客户确认中");
    const updated = (await save({ ...changed, expected_revision: 1 }).expect(200)).body.item;
    expect(updated.revision).toBe(2); expect(categoryStageText(updated)).toBe("客户评审通过");
    await save({ ...state, stage: null, custom_label: null, expected_revision: 2 }).expect(200);
    expect((await request(app).get("/category-meta")).body.items[0]).toMatchObject({ stage: null, custom_label: null });
  });

  it.each(["自".repeat(32), "🚀".repeat(32), "<b>客户 & 项目确认</b>"])("accepts bounded Unicode and plain text %s", async (label) => {
    const { save } = await setup();
    expect((await save({ ...state, custom_label: label }).expect(200)).body.item.custom_label).toBe(label);
  });
  it.each([null, undefined, "", "   ", 123, {}, "自".repeat(33), "多行\n标签", "回车\r标签", "制表\t标签", "空\u0000字符", "分行\u2028字符", "分段\u2029字符", "换行\u0085字符"])("rejects invalid custom text %j", async (custom_label) => {
    const { save, store } = await setup();
    await save({ ...state, custom_label }).expect(400); expect(await store.list(7)).toEqual([]);
  });
  it("clears custom text when selecting a preset and continues accepting old preset payloads", async () => {
    const { save, store } = await setup(); await save(state).expect(200);
    await save({ ...key, stage: "development", development_progress: 60, expected_revision: 1 }).expect(200);
    expect((await store.list(7))[0]).toMatchObject({ stage: "development", custom_label: null, development_progress: 60 });
    await save({ ...state, stage: "testing", custom_label: "旧自定义", expected_revision: 2 }).expect(400);
  });
  it("isolates custom content between users", async () => {
    const { app, save } = await setup(); await save(state).expect(200);
    expect((await request(app).get("/category-meta").set("test-user", "8")).body.items).toEqual([]);
  });
  it("retains custom text through both whole-category directions, rename and cleared-target merge", async () => {
    const { app, blocks, store, save } = await setup(); await save(state).expect(200);
    await store.transferDaily(7, { source_date: key.schedule_date, target_date: weekly.schedule_date, period_start: weekly.period_start,
      parent_category: key.parent_category, category: key.category, target_parent: key.parent_category, expected_ids: [row.id] });
    expect((await store.list(7, weekly.schedule_date, weekly.schedule_date))[0].custom_label).toBe(state.custom_label);
    await request(app).post("/categories/change").send({ ...key, schedule_date: weekly.schedule_date, action: "rename", target_category: "新需求" }).expect(200);
    await blocks.create(7, { ...row, ...weekly, id: "target", parent_category: "合并目标", category: "新需求" });
    await store.save(7, { ...state, schedule_date: weekly.schedule_date, parent_category: "合并目标", category: "新需求", stage: null, custom_label: null });
    await store.change(7, { schedule_date: weekly.schedule_date, parent_category: key.parent_category, category: "新需求", action: "move", target_parent: "合并目标" });
    expect((await store.list(7, weekly.schedule_date, weekly.schedule_date))[0].custom_label).toBe(state.custom_label);
    await store.transferWeekly(7, { source_date: weekly.schedule_date, period_start: weekly.period_start, target_date: key.schedule_date,
      parent_category: "合并目标", category: "新需求", target_parent: "默认", expected_ids: [row.id, "target"] });
    expect((await store.list(7, key.schedule_date, key.schedule_date))[0]).toMatchObject({ stage: "custom", custom_label: state.custom_label, category: "新需求" });
  });
  it("preserves a destination's custom text during a single-row move", async () => {
    const { app, blocks, store, save } = await setup(); await save(state).expect(200);
    await blocks.create(7, { ...row, ...weekly, id: "target" });
    await store.save(7, { ...state, schedule_date: weekly.schedule_date, custom_label: "目标标签优先" });
    await request(app).put("/blocks/daily/save").send({ changes: weekly, expected: { record_type: "daily", period_start: null, schedule_date: key.schedule_date } }).expect(200);
    expect((await store.list(7, weekly.schedule_date, weekly.schedule_date))[0].custom_label).toBe("目标标签优先");
  });
  it("inherits custom text during a single-row move into an unlabeled destination", async () => {
    const { app, store, save } = await setup(); await save(state).expect(200);
    await request(app).put("/blocks/daily/save").send({ changes: weekly, expected: { record_type: "daily", period_start: null, schedule_date: key.schedule_date } }).expect(200);
    expect((await store.list(7, weekly.schedule_date, weekly.schedule_date))[0]).toMatchObject({ stage: "custom", custom_label: state.custom_label });
  });
});

describe("custom label database compatibility", () => {
  it("adds the missing column once without rewriting existing values", async () => {
    let installed = false;
    const query = vi.fn(async sql => {
      if (sql.startsWith("SELECT")) return [[{ count: installed ? 1 : 0 }]];
      installed = true; return [{ affectedRows: 0 }];
    });
    await ensureDocCategoryCustomLabel({ query }); await ensureDocCategoryCustomLabel({ query });
    expect(query.mock.calls.filter(([sql]) => sql.startsWith("ALTER"))).toHaveLength(1);
    expect(query.mock.calls.every(([sql]) => !/UPDATE|DELETE/.test(sql))).toBe(true);
  });
  it("does not alter a current schema and propagates migration failures", async () => {
    const query = vi.fn(async () => [[{ count: "1" }]]);
    await ensureDocCategoryCustomLabel({ query }); expect(query).toHaveBeenCalledOnce();
    await expect(ensureDocCategoryCustomLabel({ query: async () => { throw Error("migration failed"); } })).rejects.toThrow("migration failed");
  });
  it("includes custom text in the SQL save and the same commit", async () => {
    const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), query: vi.fn(async sql => {
      if (sql.includes("FROM doc_schedule_blocks")) return [[row]];
      if (sql.startsWith("SELECT")) return [[]];
      return [{ affectedRows: 1 }];
    }) };
    await new MySqlDocScheduleCategoryStore({ getConnection: async () => connection }).save(7, state);
    const [sql, parameters] = connection.query.mock.calls.find(([sql]) => sql.startsWith("INSERT"));
    expect(sql).toContain("custom_label = VALUES(custom_label)"); expect(parameters.custom_label).toBe(state.custom_label);
    expect(connection.commit).toHaveBeenCalledOnce();
  });
  it("copies custom text with a row move and rolls back if the metadata write fails", async () => {
    let fail = false;
    const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), query: vi.fn(async sql => {
      if (sql.includes("FROM doc_schedule_blocks")) return [[{ ...row, user_id: 7 }]];
      if (sql.includes("FROM doc_schedule_category_meta")) return [[{ ...state, id: "meta", revision: 1 }]];
      if (sql.includes("INSERT INTO doc_schedule_category_meta") && fail) throw Error("custom label failed");
      return [{ affectedRows: 1 }];
    }) };
    const store = new MySqlDocScheduleStore({ getConnection: async () => connection });
    const expected = { record_type: "daily", period_start: null, schedule_date: key.schedule_date };
    await store.saveWithExpected(7, row.id, weekly, expected);
    expect(connection.query.mock.calls.find(([sql]) => sql.includes("INSERT INTO doc_schedule_category_meta"))[1].custom_label).toBe(state.custom_label);
    fail = true; connection.commit.mockClear();
    await expect(store.saveWithExpected(7, row.id, weekly, expected)).rejects.toThrow("custom label failed");
    expect(connection.rollback).toHaveBeenCalledOnce(); expect(connection.commit).not.toHaveBeenCalled();
  });
});
