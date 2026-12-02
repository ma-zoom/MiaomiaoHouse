import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { MemoryDocScheduleStore, MySqlDocScheduleStore } from "../src/docScheduleStore.js";
import { MemoryDocScheduleCategoryStore } from "../src/docScheduleCategoryStore.js";
import { createDocScheduleRecoveryRouter } from "../src/docScheduleRecoveryRoutes.js";
import { createDocScheduleCategoryRouter } from "../src/docScheduleCategoryRoutes.js";
import { categoryMetaDateLabel } from "../../shared/docScheduleCategory.mjs";

const daily = { id: "daily-row", schedule_date: "2026-11-17", record_type: "daily", period_start: null,
  parent_category: "项目", category: "需求", block_type: "todo", content: "完成需求", completed: false, todo_time: null, sequence: 1000 };
const weekly = { record_type: "weekly", period_start: "2026-11-16", schedule_date: "7026-11-16" };
const metadata = { id: "meta", user_id: 7, schedule_date: daily.schedule_date, parent_category: daily.parent_category,
  category: daily.category, stage: "development", development_progress: 60, revision: 1 };

async function setup() {
  const blocks = new MemoryDocScheduleStore();
  await blocks.create(7, daily);
  await blocks.create(7, { ...daily, ...weekly, id: "weekly-placeholder", category: "本周计划", content: "", block_type: "text" });
  const metas = new MemoryDocScheduleCategoryStore(blocks);
  await metas.save(7, { ...metadata, expected_revision: 0 });
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.auth = { session: { user: { id: 7 } } }; next(); });
  app.use(createDocScheduleCategoryRouter(metas));
  app.use("/blocks", createDocScheduleRecoveryRouter(blocks, { afterCategoryChange: (userId) => metas.prune(userId) }));
  const move = (changes, expected) => request(app).put(`/blocks/${daily.id}/save`).send({ changes, expected });
  return { blocks, metas, app, move };
}

describe("category labels across daily and weekly reports", () => {
  it("carries the label and development percentage when a daily todo is saved into this week", async () => {
    const { metas, app, move, blocks } = await setup();
    await move(weekly, { record_type: "daily", period_start: null, schedule_date: daily.schedule_date }).expect(200);
    const weeklyMeta = (await request(app).get("/category-meta?startDate=7026-11-16&endDate=7026-11-16").expect(200)).body.items;
    expect(weeklyMeta).toHaveLength(1);
    expect(weeklyMeta[0]).toMatchObject({ schedule_date: weekly.schedule_date, stage: "development", development_progress: 60, parent_category: "项目", category: "需求" });
    expect(await metas.list(7, daily.schedule_date, daily.schedule_date)).toEqual([]);
    expect(blocks.blocks.get(daily.id)).toMatchObject({ ...weekly, content: daily.content, completed: false });
  });

  it("keeps the daily snapshot when other rows remain, and preserves an already labeled weekly destination", async () => {
    const { metas, blocks, move } = await setup();
    await blocks.create(7, { ...daily, id: "remaining" });
    await blocks.create(7, { ...daily, ...weekly, id: "destination" });
    await metas.save(7, { ...metadata, ...weekly, stage: "testing", development_progress: 30, expected_revision: 0 });
    await move(weekly, { record_type: "daily", period_start: null, schedule_date: daily.schedule_date }).expect(200);
    expect((await metas.list(7, daily.schedule_date, daily.schedule_date))[0].development_progress).toBe(60);
    expect((await metas.list(7, weekly.schedule_date, weekly.schedule_date))[0]).toMatchObject({ stage: "testing", development_progress: 30 });
  });

  it("allows weekly stage edits and preserves them through rename and a move back into today's new category", async () => {
    const { metas, app, move } = await setup();
    await move(weekly, { record_type: "daily", period_start: null, schedule_date: daily.schedule_date }).expect(200);
    await request(app).put("/category-meta").send({ ...metadata, ...weekly, stage: "development", development_progress: 80, expected_revision: 1 }).expect(200);
    await request(app).post("/categories/change").send({ ...weekly, parent_category: "项目", category: "需求", action: "rename", target_category: "新版需求" }).expect(200);
    expect((await metas.list(7, weekly.schedule_date, weekly.schedule_date))[0]).toMatchObject({ category: "新版需求", development_progress: 80 });
    await move({ record_type: "daily", period_start: null, schedule_date: daily.schedule_date, parent_category: "今天", category: "验收" },
      { ...weekly, parent_category: "项目", category: "新版需求" }).expect(200);
    expect((await metas.list(7, daily.schedule_date, daily.schedule_date))[0]).toMatchObject({ parent_category: "今天", category: "验收", development_progress: 80 });
    expect(await metas.list(7, weekly.schedule_date, weekly.schedule_date)).toEqual([]);
  });

  it("carries weekly metadata on a bulk move and clears it from the empty weekly placeholder", async () => {
    const { blocks, metas } = await setup();
    await blocks.update(7, daily.id, { ...weekly });
    await blocks.remove(7, "weekly-placeholder");
    await metas.prune(7);
    const moved = await metas.transferWeekly(7, { source_date: weekly.schedule_date, period_start: weekly.period_start,
      parent_category: "项目", category: "需求", target_date: daily.schedule_date, target_parent: "默认", expected_ids: [daily.id] });
    expect(moved.weeklyItems).toHaveLength(1);
    expect((await metas.list(7, daily.schedule_date, daily.schedule_date))[0]).toMatchObject({ parent_category: "默认", category: "需求", stage: "development", development_progress: 60 });
    expect(await metas.list(7, weekly.schedule_date, weekly.schedule_date)).toEqual([]);
    expect(categoryMetaDateLabel(weekly.schedule_date)).toBe("周报 2026-11-16");
  });

  it("keeps weekly labels when unrelated rows are created or removed and isolates the other user's label", async () => {
    const { blocks, metas, move } = await setup();
    await blocks.create(8, { ...daily, ...weekly, id: "other-user" });
    await metas.save(8, { ...metadata, ...weekly, stage: "released", development_progress: null, expected_revision: 0 });
    await move(weekly, { record_type: "daily", period_start: null, schedule_date: daily.schedule_date }).expect(200);
    await blocks.remove(7, "weekly-placeholder"); await metas.prune(7);
    expect((await metas.list(7))[0].stage).toBe("development");
    expect((await metas.list(8))[0].stage).toBe("released");
  });
});

describe("atomic MySQL category-label transfer", () => {
  function database(failMeta = false, targetStage = null) {
    const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), query: vi.fn(async (sql) => {
      if (sql.includes("FROM doc_schedule_blocks")) return [[{ ...daily, user_id: 7 }]];
      if (sql.includes("FROM doc_schedule_category_meta")) return [[metadata, ...(targetStage ? [{ ...metadata, ...weekly, id: "target-meta", stage: targetStage }] : [])]];
      if (sql.includes("INSERT INTO doc_schedule_category_meta") && failMeta) throw new Error("label save failed");
      return [{ affectedRows: 1 }];
    }) };
    return { connection, store: new MySqlDocScheduleStore({ getConnection: async () => connection, query: async () => [[{ ...daily, user_id: 7 }]] }) };
  }
  it.each(["saveWithExpected", "update"])("%s stores the weekly label inside the same commit as the moved row", async (method) => {
    const { connection, store } = database();
    if (method === "saveWithExpected") await store.saveWithExpected(7, daily.id, weekly, { record_type: "daily", period_start: null, schedule_date: daily.schedule_date });
    else await store.update(7, daily.id, { ...daily, ...weekly });
    const labelWrite = connection.query.mock.calls.find(([sql]) => sql.includes("INSERT INTO doc_schedule_category_meta"));
    expect(labelWrite[1]).toMatchObject({ user_id: 7, schedule_date: weekly.schedule_date, stage: "development", development_progress: 60 });
    expect(connection.commit).toHaveBeenCalledOnce(); expect(connection.release).toHaveBeenCalledOnce();
  });
  it("does not overwrite the destination stage", async () => {
    const { connection, store } = database(false, "testing");
    await store.saveWithExpected(7, daily.id, weekly, { record_type: "daily", period_start: null, schedule_date: daily.schedule_date });
    expect(connection.query.mock.calls.some(([sql]) => sql.includes("INSERT INTO doc_schedule_category_meta"))).toBe(false);
  });
  it("rolls back the row move if copying its category label fails", async () => {
    const { connection, store } = database(true);
    await expect(store.saveWithExpected(7, daily.id, weekly, { record_type: "daily", period_start: null, schedule_date: daily.schedule_date })).rejects.toThrow("label save failed");
    expect(connection.rollback).toHaveBeenCalledOnce(); expect(connection.commit).not.toHaveBeenCalled();
  });
});
