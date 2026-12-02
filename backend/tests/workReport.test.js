import crypto from "node:crypto";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import {
  MemoryDocScheduleStore,
  MySqlDocScheduleStore,
} from "../src/docScheduleStore.js";
import {
  MemoryDocScheduleCategoryStore,
  MySqlDocScheduleCategoryStore,
} from "../src/docScheduleCategoryStore.js";
import {
  MemoryWorkReportStore,
  MySqlWorkReportStore,
} from "../src/workReportStore.js";
import {
  captureReportSource,
  listArchivedReportSources,
} from "../src/workReportSources.js";
import {
  createWorkReportService,
  normalizeReportRange,
} from "../src/workReportService.js";
import { createWorkReportRouter } from "../src/workReportRoutes.js";
import {
  chinaDate,
  recentReportRange,
  groupWorkReportSources,
} from "../../shared/workReport.mjs";
import { createApp } from "../src/app.js";
import { MemoryUserStore } from "../src/userService.js";
import { MemoryRoleStore } from "../src/roleService.js";
import { MemoryLoginLogStore } from "../src/loginLogStore.js";

const range = recentReportRange("2026-12-01");
const row = (id, date = "2026-11-30", extra = {}) => ({
  id,
  schedule_date: date,
  record_type: "daily",
  block_type: "todo",
  content: `处理${id}接口`,
  completed: false,
  parent_category: "Portal",
  category: "合同流转",
  sequence: 1000,
  ...extra,
});
const inputFor = (source) => ({
  ...source.range,
  sourceVersion: source.version,
  sourceIds: source.sources.map((item) => item.id),
  requestId: crypto.randomUUID(),
});

async function fixture() {
  const blocks = new MemoryDocScheduleStore();
  const categories = new MemoryDocScheduleCategoryStore(blocks);
  await blocks.create(1, row("a", "2026-11-24", { completed: true }));
  await blocks.create(1, row("b"));
  await blocks.create(
    1,
    row("c", "2026-11-27", { parent_category: "Notes", category: "合同流转" }),
  );
  await blocks.create(1, row("today", "2026-12-01"));
  await blocks.create(1, row("old", "2026-11-23"));
  await blocks.create(
    1,
    row("private", "2099-12-31", { record_type: "private_todo" }),
  );
  await blocks.create(2, row("other-user"));
  await categories.save(1, {
    schedule_date: "2026-11-30",
    parent_category: "Portal",
    category: "合同流转",
    stage: "development",
    development_progress: 60,
    expected_revision: 0,
  });
  let behavior = null;
  const provider = {
    listModels: () => [{ key: "mock", models: [{ key: "allowed" }] }],
    assertModelAvailable: vi.fn((key, model) => {
      if (key !== "mock" || model !== "allowed")
        throw Object.assign(new Error("所选模型不在允许列表中。"), {
          code: "model_unavailable",
          status: 400,
        });
    }),
    streamChat: vi.fn((args) =>
      (async function* () {
        if (behavior) {
          yield* behavior(args);
          return;
        }
        const material = JSON.parse(args.messages[1].content);
        const text = material.sources
          .map(
            (source) =>
              `${source.parent} / ${source.category}【${source.stage}】\n${source.content}`,
          )
          .join("\n\n");
        const value = JSON.stringify({
          oral: "模型早会原文\n" + text,
          detail: "模型详版原文\n" + text,
        });
        yield { type: "text_delta", delta: value.slice(0, 35) };
        yield { type: "text_delta", delta: value.slice(35) };
        yield { type: "usage", promptTokens: 15, completionTokens: 8 };
        yield { type: "finish", reason: "stop" };
      })(),
    ),
  };
  const store = new MemoryWorkReportStore();
  const service = createWorkReportService({
    blockStore: blocks,
    categoryStore: categories,
    store,
    providerService: provider,
    now: () => new Date("2026-12-01T01:00:00Z"),
  });
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use((req, _res, next) => {
    req.auth = { session: { user: { id: Number(req.get("test-user") || 1) } } };
    next();
  });
  app.use(
    "/reports",
    createWorkReportRouter({
      service,
      canUseAi: async (user) => user.id === 1,
    }),
  );
  return {
    blocks,
    categories,
    service,
    store,
    provider,
    app,
    behave: (value) => {
      behavior = value;
    },
    prepare: async () =>
      service.prepare(1, inputFor(await service.sources(1, range))),
  };
}
const aiInput = (report, extra = {}) => ({
  revision: report.revision,
  providerKey: "mock",
  modelKey: "allowed",
  requestId: crypto.randomUUID(),
  ...extra,
});

describe("morning briefing date boundaries", () => {
  it("uses the previous seven calendar days, including weekends and excluding today", () => {
    expect(normalizeReportRange({}, new Date("2026-11-30T16:01:00Z"))).toEqual(
      range,
    );
    expect(chinaDate(new Date("2026-11-30T16:01:00Z"))).toBe("2026-12-01");
  });
  it.each([
    ["2027-01-03", "2026-12-27", "2027-01-02"],
    ["2028-03-01", "2028-02-23", "2028-02-29"],
    ["2026-11-30", "2026-11-23", "2026-11-29"],
  ])("handles month/year/leap boundaries for %s", (date, startDate, endDate) =>
    expect(recentReportRange(date)).toMatchObject({ startDate, endDate }),
  );
  it.each([
    { reportDate: "2026-02-30" },
    { ...range, endDate: "2026-12-01" },
    { ...range, startDate: "2026-10-01" },
    { ...range, startDate: "2026-12-01" },
  ])("rejects invalid or incomplete ranges %j", (value) =>
    expect(() => normalizeReportRange(value)).toThrow(),
  );
});

describe("source snapshots and traceability", () => {
  it("reads the whole range across months, isolates users and excludes private/today/old rows", async () => {
    const f = await fixture();
    const result = await f.service.sources(1, range);
    expect(result.sources.map((item) => item.blockId).sort()).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(groupWorkReportSources(result.sources)).toHaveLength(2);
    expect(
      groupWorkReportSources(result.sources).find(
        (group) => group.parent === "Portal",
      ).stageText,
    ).toBe("开发中：60%");
  });
  it("retains the original date and tag after a single row moves to weekly", async () => {
    const f = await fixture();
    await f.blocks.update(1, "b", {
      schedule_date: "7026-11-30",
      record_type: "weekly",
      period_start: "2026-11-30",
      parent_category: "本周",
    });
    const source = (await f.service.sources(1, range)).sources.find(
      (item) => item.blockId === "b",
    );
    expect(source).toMatchObject({
      date: "2026-11-30",
      kind: "archived",
      parent: "Portal",
      meta: { stage: "development", development_progress: 60 },
    });
    expect((await f.service.sources(1, range)).candidates).toEqual([]);
  });
  it("retains every row and its tag after a whole daily subcategory moves", async () => {
    const f = await fixture();
    await f.blocks.create(1, row("d"));
    await f.categories.transferDaily(1, {
      source_date: "2026-11-30",
      target_date: "7026-11-30",
      period_start: "2026-11-30",
      parent_category: "Portal",
      target_parent: "本周",
      category: "合同流转",
      expected_ids: ["b", "d"],
    });
    const result = await f.service.sources(1, range);
    expect(
      result.sources.filter((source) => ["b", "d"].includes(source.blockId)),
    ).toHaveLength(2);
    expect(
      result.sources
        .filter((source) => ["b", "d"].includes(source.blockId))
        .every((source) => source.meta.development_progress === 60),
    ).toBe(true);
    expect(f.blocks.reportEvents.some((event) => event.kind === "move")).toBe(
      true,
    );
  });
  it("uses post-move completion and labels recorded before the cutoff, excluding today's edits", async () => {
    const f = await fixture();
    await f.blocks.update(1, "b", {
      schedule_date: "7026-11-30",
      record_type: "weekly",
      period_start: "2026-11-30",
      parent_category: "本周",
    });
    await f.blocks.update(1, "b", { completed: true });
    const meta = (await f.categories.list(1, "7026-11-30", "7026-11-30"))[0];
    await f.categories.save(1, {
      schedule_date: "7026-11-30",
      parent_category: "本周",
      category: "合同流转",
      stage: "testing",
      development_progress: null,
      expected_revision: meta.revision,
    });
    for (const event of f.blocks.reportEvents.filter(
      (event) => event.block.id === "b" && event.block.record_type === "weekly",
    ))
      event.recordedAt = "2026-11-30T04:00:00.000Z";
    const index = f.blocks.reportEvents.length;
    await f.blocks.update(1, "b", { completed: false });
    for (const event of f.blocks.reportEvents.slice(index))
      event.recordedAt = "2026-12-01T01:00:00.000Z";
    const source = (await f.service.sources(1, range)).sources.find(
      (source) => source.blockId === "b",
    );
    expect(source).toMatchObject({
      date: "2026-11-30",
      stateDate: "2026-11-30",
      completed: true,
      meta: { stage: "testing" },
    });
    expect(f.blocks.blocks.get("b").completed).toBe(false);
  });
  it("does not reclassify known out-of-range history as an unknown weekly candidate", async () => {
    const f = await fixture();
    await f.blocks.update(1, "old", {
      schedule_date: "7026-11-30",
      record_type: "weekly",
      period_start: "2026-11-30",
    });
    const result = await f.service.sources(1, range);
    expect(
      [...result.sources, ...result.candidates].some(
        (source) => source.blockId === "old",
      ),
    ).toBe(false);
  });
  it("lists pre-existing weekly rows as unselected, undated candidates", async () => {
    const f = await fixture();
    await f.blocks.create(
      1,
      row("legacy", "7026-11-30", {
        record_type: "weekly",
        period_start: "2026-11-30",
        todo_time: "wd:135",
      }),
    );
    const result = await f.service.sources(1, range);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      date: null,
      blockId: "legacy",
      kind: "candidate",
    });
    const report = await f.service.prepare(1, inputFor(result));
    expect(report.sources.some((source) => source.blockId === "legacy")).toBe(
      false,
    );
  });
  it("cleared labels stay cleared rather than reverting to an earlier percentage", async () => {
    const f = await fixture();
    await f.categories.save(1, {
      schedule_date: "2026-11-30",
      parent_category: "Portal",
      category: "合同流转",
      stage: null,
      development_progress: null,
      expected_revision: 1,
    });
    expect(
      groupWorkReportSources((await f.service.sources(1, range)).sources).find(
        (group) => group.parent === "Portal",
      ).stageText,
    ).toBe("");
  });
  it("uses current daily edits and excludes deleted source rows", async () => {
    const f = await fixture();
    await f.blocks.update(1, "b", { content: "修改后的接口内容" });
    await f.blocks.remove(1, "a");
    const result = await f.service.sources(1, range);
    expect(result.sources.find((item) => item.blockId === "b").content).toBe(
      "修改后的接口内容",
    );
    expect(result.sources.some((item) => item.blockId === "a")).toBe(false);
  });
  it("keeps category metadata for manually included candidates", async () => {
    expect(
      groupWorkReportSources([
        {
          id: "x",
          parent: "P",
          category: "C",
          date: null,
          meta: { stage: "custom", custom_label: "客户评审" },
        },
      ])[0].stageText,
    ).toBe("客户评审");
  });
});

describe("snapshot drafts, revisions and AI generation", () => {
  it("selects all records for a date across categories, including archived daily sources but excluding other dates and undated weekly items", async () => {
    const f = await fixture();
    await f.blocks.create(
      1,
      row("same-day-other-project", "2026-11-30", {
        parent_category: "另一个项目",
      }),
    );
    await f.blocks.update(1, "b", {
      schedule_date: "7026-11-30",
      record_type: "weekly",
      period_start: "2026-11-30",
    });
    await f.blocks.create(
      1,
      row("undated", "7026-11-30", {
        record_type: "weekly",
        period_start: "2026-11-30",
      }),
    );
    const available = await f.service.sources(1, range);
    const report = await f.service.prepare(1, {
      ...available.range,
      sourceVersion: available.version,
      sourceDates: ["2026-11-30"],
      requestId: crypto.randomUUID(),
    });
    expect(report.sources.map((source) => source.blockId).sort()).toEqual([
      "b",
      "same-day-other-project",
    ]);
    expect(report.selectedDates).toEqual(["2026-11-30"]);
    expect(report.detail).toContain("开发中：60%");
  });
  it("keeps date-based preparation idempotent regardless of date selection order", async () => {
    const f = await fixture();
    const available = await f.service.sources(1, range);
    const input = {
      ...available.range,
      sourceVersion: available.version,
      sourceDates: ["2026-11-24", "2026-11-30"],
      requestId: crypto.randomUUID(),
    };
    const report = await f.service.prepare(1, input);
    expect(
      (
        await f.service.prepare(1, {
          ...input,
          sourceDates: [...input.sourceDates].reverse(),
        })
      ).id,
    ).toBe(report.id);
    expect(report.sources.map((source) => source.blockId).sort()).toEqual([
      "a",
      "b",
    ]);
  });
  it("rejects empty, duplicate, out-of-range and empty-day selections, without accepting mixed detail IDs", async () => {
    const f = await fixture();
    const available = await f.service.sources(1, range);
    const base = {
      ...available.range,
      sourceVersion: available.version,
      requestId: crypto.randomUUID(),
    };
    for (const sourceDates of [
      [],
      ["2026-11-30", "2026-11-30"],
      ["2026-12-01"],
      ["2026-11-25"],
    ])
      await expect(
        f.service.prepare(1, { ...base, sourceDates }),
      ).rejects.toThrow();
    await expect(
      f.service.prepare(1, {
        ...base,
        sourceDates: ["2026-11-30"],
        sourceIds: [available.sources[0].id],
      }),
    ).rejects.toThrow("不要同时提交");
    expect(await f.store.list(1)).toEqual([]);
  });
  it("creates rule drafts with trusted labels and idempotent preparation", async () => {
    const f = await fixture();
    const input = inputFor(await f.service.sources(1, range));
    const report = await f.service.prepare(1, input);
    await f.blocks.update(1, "b", { content: "之后的修改" });
    expect((await f.service.prepare(1, input)).id).toBe(report.id);
    expect(report.detail).toContain("开发中：60%");
    expect(report.detail).not.toContain("之后的修改");
    await expect(
      f.service.prepare(1, { ...input, sourceIds: [] }),
    ).rejects.toThrow("请求编号");
  });
  it("rejects stale source versions and foreign source IDs", async () => {
    const f = await fixture();
    const input = inputFor(await f.service.sources(1, range));
    await f.blocks.update(1, "b", { completed: true });
    await expect(f.service.prepare(1, input)).rejects.toThrow("来源记录已变化");
    const fresh = inputFor(await f.service.sources(1, range));
    await expect(
      f.service.prepare(1, { ...fresh, sourceIds: ["foreign"] }),
    ).rejects.toThrow("来源已不存在");
  });
  it("generates two outputs with isolated messages, no web search, usage and a new report ID", async () => {
    const f = await fixture();
    const original = await f.prepare();
    const input = aiInput(original);
    const progress = vi.fn();
    const result = await f.service.generate(
      1,
      original.id,
      input,
      undefined,
      progress,
    );
    expect(result.id).not.toBe(original.id);
    expect(result.oral).toContain("开发中：60%");
    expect(result.detail).toContain("Notes / 合同流转");
    expect(result.usage).toEqual({ promptTokens: 15, completionTokens: 8 });
    expect(f.provider.streamChat).toHaveBeenCalledOnce();
    expect(
      f.provider.streamChat.mock.calls.every(
        ([args]) =>
          args.webSearchEnabled === false &&
          args.messages.length === 2 &&
          args.messages[0].role === "system",
      ),
    ).toBe(true);
    const calls = f.provider.streamChat.mock.calls.length;
    expect((await f.service.generate(1, original.id, input)).id).toBe(
      result.id,
    );
    expect(f.provider.streamChat).toHaveBeenCalledTimes(calls);
    expect((await f.service.find(1, original.id)).mode).toBe("rules");
    expect(await f.store.list(1)).toEqual([]);
    expect(progress).toHaveBeenLastCalledWith({ completed: 1, total: 1 });
  });
  it("supports regenerating one project while retaining the others", async () => {
    const f = await fixture();
    const original = await f.prepare();
    const key = groupWorkReportSources(original.sources)[0].key;
    const result = await f.service.generate(
      1,
      original.id,
      aiInput(original, { groupKey: key, style: "brief" }),
    );
    expect(f.provider.streamChat).toHaveBeenCalledOnce();
    expect(result.sections).toEqual([]);
    const material = JSON.parse(
      f.provider.streamChat.mock.calls[0][0].messages[1].content,
    );
    expect(material.focusProject).toEqual(JSON.parse(key));
    expect(material.previousReport.oral).toBe(original.oral);
    expect(material.sources).toHaveLength(original.sources.length);
    expect(result.sources).toEqual(original.sources);
  });
  it("does not average progress, infer completion or alter analysis/custom label text", async () => {
    const f = await fixture();
    await f.categories.save(1, {
      schedule_date: "2026-11-27",
      parent_category: "Notes",
      category: "合同流转",
      stage: "analysis",
      development_progress: 35,
      expected_revision: 0,
    });
    const result = await f.prepare();
    expect(result.detail).toContain("分析中：35%");
    expect(result.detail).toContain("开发中：60%");
    expect(result.detail).not.toContain("47.5");
    expect(result.detail).toContain("持续推进：");
  });
  it.each(["length", null])(
    "rejects truncated or disconnected provider output (%s)",
    async (finish) => {
      const f = await fixture();
      const original = await f.prepare();
      f.behave(async function* () {
        yield { type: "text_delta", delta: "{}" };
        if (finish) yield { type: "finish", reason: finish };
      });
      await expect(
        f.service.generate(1, original.id, aiInput(original)),
      ).rejects.toThrow("未完整结束");
      expect(await f.store.list(1)).toHaveLength(0);
    },
  );
  it("keeps the original after malformed output and allows a retry", async () => {
    const f = await fixture();
    const original = await f.prepare();
    f.behave(async function* () {
      yield { type: "text_delta", delta: "not JSON" };
      yield { type: "finish", reason: "stop" };
    });
    await expect(
      f.service.generate(1, original.id, aiInput(original)),
    ).rejects.toThrow("格式无法解析");
    f.behave(null);
    expect(
      (await f.service.generate(1, original.id, aiInput(original))).mode,
    ).toBe("ai");
  });
  it("cancels before submitting data and rejects models outside the allowlist", async () => {
    const f = await fixture();
    const original = await f.prepare();
    const abort = new AbortController();
    abort.abort();
    await expect(
      f.service.generate(1, original.id, aiInput(original), abort.signal),
    ).rejects.toThrow("停止");
    expect(f.provider.streamChat).not.toHaveBeenCalled();
    await expect(
      f.service.generate(
        1,
        original.id,
        aiInput(original, { modelKey: "unauthorized" }),
      ),
    ).rejects.toThrow("允许列表");
  });
  it("sends complete large materials in one request without rewriting model text", async () => {
    const f = await fixture();
    for (let i = 0; i < 50; i++)
      await f.blocks.create(
        1,
        row(`batch${i}`, "2026-11-29", {
          content: `记录${i}：${"接口核对".repeat(60)}`,
        }),
      );
    const original = await f.prepare();
    const result = await f.service.generate(1, original.id, aiInput(original));
    expect(f.provider.streamChat).toHaveBeenCalledOnce();
    const material = JSON.parse(
      f.provider.streamChat.mock.calls[0][0].messages[1].content,
    );
    expect(material.sources).toHaveLength(original.sources.length);
    expect(result.detail).toContain("记录49");
    expect(result.sections).toEqual([]);
  });
});

describe("report API and immutable confirmation", () => {
  it("keeps preparations and repeated generations out of history until an explicit save", async () => {
    const f = await fixture();
    const original = await f.prepare();
    const first = await f.service.generate(1, original.id, aiInput(original));
    const second = await f.service.generate(1, first.id, aiInput(first));
    expect(first.saved).toBe(false);
    expect(second.saved).toBe(false);
    expect((await request(f.app).get("/reports")).body.items).toEqual([]);
    const saved = (
      await request(f.app)
        .put(`/reports/${second.id}`)
        .send({
          oral: second.oral,
          detail: second.detail,
          revision: second.revision,
          status: "draft",
        })
        .expect(200)
    ).body.item;
    expect(saved.saved).toBe(true);
    expect(
      (await request(f.app).get("/reports")).body.items.map((item) => item.id),
    ).toEqual([second.id]);
    const third = await f.service.generate(1, saved.id, aiInput(saved));
    expect(third.saved).toBe(false);
    expect(await f.store.list(1)).toHaveLength(1);
  });
  it("preserves an unsaved preview when explicit saving fails", async () => {
    const f = await fixture();
    const original = await f.prepare();
    vi.spyOn(f.store, "create").mockRejectedValueOnce(
      new Error("storage unavailable"),
    );
    await request(f.app)
      .put(`/reports/${original.id}`)
      .send({
        oral: "手工编辑",
        detail: "完整详版",
        revision: original.revision,
        status: "draft",
      })
      .expect(500);
    expect(await f.store.list(1)).toEqual([]);
    expect((await f.service.find(1, original.id)).saved).toBe(false);
  });
  it("deletes one, selected and all saved reports while isolating users", async () => {
    const f = await fixture();
    const original = await f.prepare();
    const rows = [];
    for (let i = 0; i < 4; i++)
      rows.push(await f.store.create(1, { ...original, oral: `稿${i}` }));
    const other = await f.store.create(2, original);
    await request(f.app).delete(`/reports/${other.id}`).expect(404);
    expect(
      (await request(f.app).delete(`/reports/${rows[0].id}`).expect(200)).body
        .deletedCount,
    ).toBe(1);
    expect(
      (
        await request(f.app)
          .delete("/reports")
          .send({ ids: [rows[1].id, rows[2].id, other.id] })
          .expect(200)
      ).body.deletedCount,
    ).toBe(2);
    expect(
      (await request(f.app).delete("/reports").send({ all: true }).expect(200))
        .body.deletedCount,
    ).toBe(1);
    expect(await f.store.list(1)).toEqual([]);
    expect(await f.store.find(2, other.id)).not.toBeNull();
    // A temporary preview is not a history record and is unaffected by clearing history.
    expect((await f.service.find(1, original.id)).saved).toBe(false);
  });
  it.each([
    {},
    { ids: [] },
    { all: false },
    { all: true, ids: [] },
    { ids: ["not-a-uuid"] },
  ])("rejects ambiguous deletion parameters %j", async (body) => {
    const f = await fixture();
    await request(f.app).delete("/reports").send(body).expect(400);
  });
  it("does not truncate the history count or delete only the first fifty", async () => {
    const f = await fixture();
    const original = await f.prepare();
    for (let i = 0; i < 58; i++) await f.store.create(1, original);
    expect((await request(f.app).get("/reports")).body.items).toHaveLength(58);
    expect(
      (await request(f.app).delete("/reports").send({ all: true })).body
        .deletedCount,
    ).toBe(58);
    expect(await f.store.list(1)).toEqual([]);
  });
  it("uses owner-scoped parameterized SQL for batch and all history deletion", async () => {
    const query = vi.fn(async () => [{ affectedRows: 2 }]);
    const store = new MySqlWorkReportStore({ query });
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    expect(await store.remove(8, { ids })).toBe(2);
    expect(query.mock.calls[0][0]).toContain(
      "WHERE user_id = :userId AND id IN (:id0,:id1)",
    );
    expect(query.mock.calls[0][1]).toEqual({
      userId: 8,
      id0: ids[0],
      id1: ids[1],
    });
    await store.remove(8, { all: true });
    expect(query.mock.calls[1][0]).toBe(
      "DELETE FROM doc_schedule_work_reports WHERE user_id = :userId",
    );
    await store.remove(8, { ids: [] });
    expect(query).toHaveBeenCalledTimes(2);
  });
  it("stores and streams the exact model bodies without semantic rewriting or source-text substitution", async () => {
    const f = await fixture();
    const original = await f.prepare();
    const oral =
      "  模型自己的标题\n" + "独立重点与重复文字\n".repeat(70) + "保留结尾\n  ";
    const detail = "AI详版原文\n完成部分并继续推进，99% 等措辞不由程序替换。\n";
    f.behave(async function* () {
      yield { type: "text_delta", delta: JSON.stringify({ oral, detail }) };
      yield { type: "finish", reason: "stop" };
    });
    const preview = vi.fn();
    const result = await f.service.generate(
      1,
      original.id,
      aiInput(original),
      undefined,
      undefined,
      preview,
    );
    expect(result.oral).toBe(oral);
    expect(result.detail).toBe(detail);
    expect(preview.mock.calls.at(-1)[0]).toMatchObject({ oral, detail });
    expect(await f.store.find(1, result.id)).toBeNull();
    const { item: saved } = await f.service.save(1, result.id, {
      oral,
      detail,
      status: "draft",
      revision: result.revision,
    });
    expect(saved.oral).toBe(oral);
    expect(saved.detail).toBe(detail);
    expect(saved.sources).toEqual(original.sources);
    expect(saved.corrections).toBeNull();
    expect((await f.service.find(1, original.id)).oral).toBe(original.oral);
  });
  it("protects AI permission and user isolation independently of report reading", async () => {
    const f = await fixture();
    const original = await f.prepare();
    expect(
      (await request(f.app).get("/reports/options").set("test-user", "2")).body,
    ).toEqual({ canUseAi: false, providers: [], defaultProvider: null });
    await request(f.app)
      .get(`/reports/${original.id}`)
      .set("test-user", "2")
      .expect(404);
    await request(f.app)
      .post(`/reports/${original.id}/generate`)
      .set("test-user", "2")
      .send(aiInput(original))
      .expect(403);
  });
  it("streams progress and a complete result rather than an unvalidated partial draft", async () => {
    const f = await fixture();
    const original = await f.prepare();
    const response = await request(f.app)
      .post(`/reports/${original.id}/generate`)
      .send(aiInput(original))
      .expect(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const events = response.text
      .split("\n\n")
      .filter((part) => part.startsWith("data:"))
      .map((part) => JSON.parse(part.slice(5)));
    expect(events[0]).toMatchObject({ type: "progress", completed: 0 });
    expect(events.at(-1).type).toBe("completed");
    expect(events.at(-1).item.detail).toContain("开发中：60%");
  });
  it("streams a safe failure and keeps the previous draft on upstream errors", async () => {
    const f = await fixture();
    const original = await f.prepare();
    f.behave(async function* () {
      throw new Error("private-upstream-secret");
    });
    const response = await request(f.app)
      .post(`/reports/${original.id}/generate`)
      .send(aiInput(original))
      .expect(200);
    expect(response.text).toContain('"type":"error"');
    expect(response.text).not.toContain("private-upstream-secret");
    expect(await f.store.list(1)).toHaveLength(0);
  });
  it("saves edits, rejects revision conflicts, confirms idempotently and forks a new draft", async () => {
    const f = await fixture();
    const original = await f.prepare();
    const input = {
      oral: "人工口播",
      detail: "人工详版",
      status: "draft",
      revision: 1,
    };
    const saved = (
      await request(f.app)
        .put(`/reports/${original.id}`)
        .send(input)
        .expect(200)
    ).body.item;
    expect(saved.revision).toBe(2);
    await request(f.app)
      .put(`/reports/${original.id}`)
      .send({ ...input, oral: "不能覆盖" })
      .expect(409);
    const confirm = { ...input, status: "confirmed", revision: 2 };
    const confirmed = (
      await request(f.app)
        .put(`/reports/${original.id}`)
        .send(confirm)
        .expect(200)
    ).body.item;
    expect(
      (
        await request(f.app)
          .put(`/reports/${original.id}`)
          .send(confirm)
          .expect(200)
      ).body.item.revision,
    ).toBe(confirmed.revision);
    await request(f.app)
      .put(`/reports/${original.id}`)
      .send({ ...confirm, oral: "不能改确认稿", revision: confirmed.revision })
      .expect(409);
    const copy = (
      await request(f.app)
        .post(`/reports/${original.id}/copy`)
        .send({ ...input, requestId: crypto.randomUUID() })
        .expect(200)
    ).body.item;
    expect(copy.id).not.toBe(original.id);
    expect(copy.status).toBe("draft");
    expect(copy.saved).toBe(false);
    expect(await f.store.list(1)).toHaveLength(1);
    expect(copy.sources).toEqual(original.sources);
  });
});

describe("MySQL atomic source preservation", () => {
  it("records source dates and metadata in the same connection, with no weekly date guessing", async () => {
    const connection = { query: vi.fn(async () => [[]]) };
    await captureReportSource(
      connection,
      1,
      row("a"),
      { stage: "development", development_progress: 60 },
      "move",
    );
    const archived = connection.query.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO doc_schedule_report_sources"),
    );
    expect(archived[1]).toMatchObject({ userId: 1, date: "2026-11-30" });
    expect(JSON.parse(archived[1].meta).development_progress).toBe(60);
    expect(
      connection.query.mock.calls.some(([sql]) =>
        sql.includes("INSERT INTO doc_schedule_report_events"),
      ),
    ).toBe(true);
  });
  it("rolls back a single-row edit if its source archive cannot be saved", async () => {
    const connection = {
      beginTransaction: vi.fn(),
      rollback: vi.fn(),
      commit: vi.fn(),
      release: vi.fn(),
      query: vi.fn(async (sql) => {
        if (sql.includes("FROM doc_schedule_blocks")) return [[row("a")]];
        if (sql.includes("FROM doc_schedule_category_meta")) return [[]];
        if (sql.includes("INSERT INTO doc_schedule_report_sources"))
          throw new Error("archive failed");
        return [{ affectedRows: 1 }];
      }),
    };
    const store = new MySqlDocScheduleStore({
      getConnection: async () => connection,
    });
    await expect(
      store.saveWithExpected(
        1,
        "a",
        { content: "new" },
        { content: row("a").content },
      ),
    ).rejects.toThrow("archive failed");
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
  });
  it("joins archived rows to live owned records, excluding deleted/private records", async () => {
    const pool = {
      query: vi.fn(async () => [
        [{ snapshot: JSON.stringify(row("a")), meta_snapshot: null }],
      ]),
    };
    const result = await listArchivedReportSources(
      { pool },
      8,
      range.startDate,
      range.endDate,
    );
    expect(result[0].block.id).toBe("a");
    const [sql, args] = pool.query.mock.calls[0];
    expect(sql).toContain("b.is_deleted = 0");
    expect(sql).toContain("b.user_id = s.user_id");
    expect(args.userId).toBe(8);
    expect(args.cutoff).toBe("2026-11-30 16:00:00");
  });
});

describe("workbench integration", () => {
  async function appFixture() {
    const f = await fixture();
    const user = {
      id: 1,
      username: "briefing-test",
      role: "user",
      permissions: { menuKeys: ["doc-schedule"] },
    };
    const app = createApp({
      docScheduleStore: f.blocks,
      docScheduleCategoryStore: f.categories,
      workReportStore: f.store,
      aiProviderService: f.provider,
      userStore: new MemoryUserStore(),
      roleStore: new MemoryRoleStore(),
      loginLogStore: new MemoryLoginLogStore(),
      sessionService: {
        verifyToken: async (token) =>
          token === "test-token" ? { user } : null,
      },
      userService: { validateUserActive: async () => user },
      roleService: {
        userCanAccessMenu: async (value, key) =>
          value.permissions.menuKeys.includes(key),
      },
      enableReminderScheduler: false,
    });
    return { ...f, app, user };
  }
  it("enforces authentication, daily-report access and separate AI access on the real application routes", async () => {
    const f = await appFixture();
    await request(f.app)
      .get("/api/doc-schedule/work-reports/options")
      .expect(401);
    const options = await request(f.app)
      .get("/api/doc-schedule/work-reports/options")
      .set("Authorization", "Bearer test-token")
      .expect(200);
    expect(options.body.canUseAi).toBe(false);
    expect(options.body.providers).toEqual([]);
    f.user.permissions.menuKeys.push("ai-chat");
    expect(
      (
        await request(f.app)
          .get("/api/doc-schedule/work-reports/options")
          .set("Authorization", "Bearer test-token")
          .expect(200)
      ).body.providers,
    ).toHaveLength(1);
    f.user.permissions.menuKeys = ["ai-chat"];
    await request(f.app)
      .get("/api/doc-schedule/work-reports")
      .set("Authorization", "Bearer test-token")
      .expect(403);
  });
  it("accepts a full edited report beyond the ordinary 32KB API body limit", async () => {
    const f = await appFixture();
    const available = (
      await request(f.app)
        .get(
          `/api/doc-schedule/work-reports/sources?${new URLSearchParams(range)}`,
        )
        .set("Authorization", "Bearer test-token")
        .expect(200)
    ).body;
    const report = (
      await request(f.app)
        .post("/api/doc-schedule/work-reports")
        .set("Authorization", "Bearer test-token")
        .send(inputFor(available))
        .expect(200)
    ).body.item;
    const text = "工作进展记录。".repeat(4000);
    const saved = (
      await request(f.app)
        .put(`/api/doc-schedule/work-reports/${report.id}`)
        .set("Authorization", "Bearer test-token")
        .send({
          oral: text,
          detail: text,
          status: "draft",
          revision: report.revision,
        })
        .expect(200)
    ).body.item;
    expect(saved.oral).toBe(text);
    expect(saved.sources).toEqual(report.sources);
  });
});
