import { describe, expect, it, vi } from "vitest";
import {
  createPendingWriteTracker,
  getDocScheduleTransferTarget,
  transferDocScheduleBlock
} from "../../frontend/src/utils/docScheduleTransfer.js";
import { MemoryDocScheduleStore, MySqlDocScheduleStore } from "../src/docScheduleStore.js";

const dates = { today: "2026-09-02", weeklyPeriodStart: "2026-08-31" };
const daily = {
  id: "report-row", schedule_date: dates.today, record_type: "daily", period_start: null,
  block_type: "todo", content: "第一行工作\n第二行工作", completed: true,
  parent_category: "产品研发", category: "版本发布", todo_time: "16:30", sequence: 1000
};
const weeklyTarget = getDocScheduleTransferTarget(daily, dates);

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function options(overrides = {}) {
  return {
    token: "test-token", block: { ...daily }, target: weeklyTarget, localBlocks: [],
    listBlocks: vi.fn().mockResolvedValue({ items: [] }),
    updateBlock: vi.fn(async (token, id, payload) => ({ item: { id, ...payload } })),
    beforeMove: vi.fn().mockResolvedValue(undefined),
    ...overrides
  };
}

describe("daily / weekly content transfer", () => {
  it("uses the selected historical week and clears the period when moving back to today", () => {
    const target = getDocScheduleTransferTarget(daily, { ...dates, weeklyPeriodStart: "2025-12-29" });
    expect(target).toEqual({ record_type: "weekly", period_start: "2025-12-29", schedule_date: "7025-12-29" });
    expect(getDocScheduleTransferTarget({ ...daily, ...target }, dates)).toEqual({
      record_type: "daily", period_start: null, schedule_date: dates.today
    });
  });

  it("excludes empty placeholders but allows a completed or timed todo without text", () => {
    const empty = { ...daily, content: "  ", completed: false, todo_time: null };
    expect(getDocScheduleTransferTarget(empty, dates)).toBeNull();
    expect(getDocScheduleTransferTarget({ ...empty, completed: true }, dates)).toEqual(weeklyTarget);
    expect(getDocScheduleTransferTarget({ ...empty, todo_time: "09:00" }, dates)).toEqual(weeklyTarget);
  });

  it("does not offer transfer for private todos or historical daily records", () => {
    expect(getDocScheduleTransferTarget({ ...daily, record_type: "private_todo" }, dates)).toBeNull();
    expect(getDocScheduleTransferTarget({ ...daily, schedule_date: "2026-09-01" }, dates)).toBeNull();
    expect(getDocScheduleTransferTarget({ ...daily, record_type: undefined }, dates)).toEqual(weeklyTarget);
  });

  it("preserves the original ID and all content fields and appends after target rows outside the current page", async () => {
    const targetRow = { ...daily, ...weeklyTarget, id: "existing", sequence: 7000 };
    const args = options({ listBlocks: vi.fn().mockResolvedValue({ items: [targetRow] }) });
    const original = { ...args.block };
    const result = await transferDocScheduleBlock(args);
    expect(args.listBlocks).toHaveBeenCalledWith("test-token", null, null, { recordType: "weekly", periodStart: dates.weeklyPeriodStart });
    expect(args.updateBlock).toHaveBeenCalledTimes(1);
    expect(result.item).toEqual({ ...daily, ...weeklyTarget, sequence: 8000 });
    expect(result.targetItems).toEqual([targetRow]);
    expect(args.block).toEqual(original);
  });

  it("keeps local target ordering when the fetched target data is older", async () => {
    const args = options({
      localBlocks: [{ ...daily, ...weeklyTarget, id: "target", sequence: 9000 }],
      listBlocks: vi.fn().mockResolvedValue({ items: [{ ...daily, ...weeklyTarget, id: "target", sequence: 2000 }] })
    });
    expect((await transferDocScheduleBlock(args)).item.sequence).toBe(10000);
  });

  it("fetches today's actual date even when no daily report has been loaded", async () => {
    const block = { ...daily, ...weeklyTarget, block_type: "text", completed: false, todo_time: null };
    const args = options({ block, target: getDocScheduleTransferTarget(block, dates) });
    const result = await transferDocScheduleBlock(args);
    expect(args.listBlocks).toHaveBeenCalledWith("test-token", dates.today, dates.today, { recordType: "daily" });
    expect(result.item).toMatchObject({ id: daily.id, record_type: "daily", period_start: null, schedule_date: dates.today, block_type: "text", todo_time: null });
  });

  it.each(["weekday:3", "wd:135", "wd:1234567"])("clears weekly schedule %s when moving the todo into a daily report", async (value) => {
    const block = { ...daily, ...weeklyTarget, todo_time: value };
    const args = options({ block, target: getDocScheduleTransferTarget(block, dates) });
    const result = await transferDocScheduleBlock(args);
    expect(result.item).toMatchObject({ id: daily.id, content: daily.content, record_type: "daily", todo_time: null });
    expect(args.block.todo_time).toBe(value);
  });

  it("does not write anything when loading the destination fails", async () => {
    const args = options({ listBlocks: vi.fn().mockRejectedValue(new Error("offline")) });
    await expect(transferDocScheduleBlock(args)).rejects.toThrow("offline");
    expect(args.beforeMove).not.toHaveBeenCalled();
    expect(args.updateBlock).not.toHaveBeenCalled();
    expect(args.block).toEqual(daily);
  });

  it("retains the source when its required empty row cannot be created", async () => {
    const args = options({ beforeMove: vi.fn().mockRejectedValue(new Error("placeholder failed")) });
    await expect(transferDocScheduleBlock(args)).rejects.toThrow("placeholder failed");
    expect(args.updateBlock).not.toHaveBeenCalled();
    expect(args.block).toEqual(daily);
  });

  it("does not optimistically move local content after a failed update", async () => {
    const args = options({ updateBlock: vi.fn().mockRejectedValue(new Error("save failed")) });
    await expect(transferDocScheduleBlock(args)).rejects.toThrow("save failed");
    expect(args.block).toEqual(daily);
  });

  it("moves back and forth without duplication and replaces weekly categories with the daily default", async () => {
    const store = new MemoryDocScheduleStore();
    let block = await store.create(7, daily);
    const listBlocks = async (token, start, end, filters) => ({
      items: await store.list(7, start || filters.periodStart, end || filters.periodStart, filters)
    });
    const updateBlock = async (token, id, payload) => ({ item: await store.update(7, id, payload) });
    const move = async (target) => {
      const result = await transferDocScheduleBlock(options({ block, target, listBlocks, updateBlock }));
      block = result.item;
    };
    await move(weeklyTarget);
    expect(await store.list(7, dates.today, dates.today)).toHaveLength(0);
    expect((await store.listWeeklyReports(7))[0].blockCount).toBe(1);
    expect(await store.getDateRange(7)).toEqual({ firstDate: null, lastDate: null });
    await move(getDocScheduleTransferTarget(block, dates));
    expect(await store.listWeeklyReports(7)).toHaveLength(0);
    expect(await store.list(7, dates.today, dates.today)).toEqual([expect.objectContaining({
      ...daily, parent_category: "默认", category: "常规"
    })]);
    expect(await store.getDateRange(7)).toEqual({ firstDate: dates.today, lastDate: dates.today });
  });

  it("uses the selected daily parent and child category without carrying the weekly grouping", async () => {
    const block = { ...daily, ...weeklyTarget, todo_time: "wd:135" };
    const target = { ...getDocScheduleTransferTarget(block, dates), parent_category: "项目/A", category: "联调/B" };
    const targetRow = { ...daily, id: "destination", parent_category: "项目/A", category: "联调/B", sequence: 5000 };
    const args = options({ block, target, listBlocks: vi.fn().mockResolvedValue({ items: [targetRow] }) });
    const result = await transferDocScheduleBlock(args);
    expect(result.item).toEqual({ ...block, ...target, todo_time: null, sequence: 6000 });
    expect(args.block).toEqual(block);
  });

  it("allows the default daily category when today has no records", async () => {
    const block = { ...daily, ...weeklyTarget };
    const target = { ...getDocScheduleTransferTarget(block, dates), parent_category: "默认", category: "常规" };
    const result = await transferDocScheduleBlock(options({ block, target }));
    expect(result.item).toMatchObject({ parent_category: "默认", category: "常规" });
  });

  it.each([{ items: [] }, { items: [{ ...daily, parent_category: "另一项目", category: "其他" }] }])("rejects a removed destination before creating a placeholder or updating", async ({ items }) => {
    const block = { ...daily, ...weeklyTarget };
    const target = { ...getDocScheduleTransferTarget(block, dates), parent_category: "已删除", category: "旧分类" };
    const args = options({ block, target, listBlocks: vi.fn().mockResolvedValue({ items }) });
    await expect(transferDocScheduleBlock(args)).rejects.toThrow("目标分类已变化");
    expect(args.beforeMove).not.toHaveBeenCalled();
    expect(args.updateBlock).not.toHaveBeenCalled();
    expect(args.block).toEqual(block);
  });

  it("keeps the weekly source intact if saving its selected daily destination fails", async () => {
    const block = { ...daily, ...weeklyTarget };
    const target = { ...getDocScheduleTransferTarget(block, dates), parent_category: "默认", category: "常规" };
    const args = options({ block, target, updateBlock: vi.fn().mockRejectedValue(new Error("save failed")) });
    await expect(transferDocScheduleBlock(args)).rejects.toThrow("save failed");
    expect(args.block).toEqual(block);
  });

  it("does not add another source placeholder or increase ordering when retrying an acknowledged move", async () => {
    const block = { ...daily, sequence: 6000 };
    const args = options({ block, target: { record_type: "daily", period_start: null, schedule_date: dates.today },
      listBlocks: vi.fn().mockResolvedValue({ items: [{ ...daily, id: "destination", sequence: 5000 }, block] }) });
    const result = await transferDocScheduleBlock(args);
    expect(result.item.sequence).toBe(6000);
    expect(args.beforeMove).not.toHaveBeenCalled();
  });
});

describe("waiting for writes before moving", () => {
  it("waits for both an old auto-save and writes started while waiting", async () => {
    const tracker = createPendingWriteTracker();
    const oldSave = deferred();
    const followup = deferred();
    const oldRequest = tracker.track(() => oldSave.promise);
    const drained = vi.fn();
    const done = tracker.drain().then(drained);
    const followupRequest = tracker.track(() => followup.promise);
    oldSave.resolve();
    await oldRequest;
    await Promise.resolve();
    expect(drained).not.toHaveBeenCalled();
    followup.resolve();
    await followupRequest;
    await done;
    expect(drained).toHaveBeenCalledTimes(1);
  });

  it("waits for all saves before reporting a failure, and allows retry", async () => {
    const tracker = createPendingWriteTracker();
    const failed = deferred();
    const slow = deferred();
    void tracker.track(() => failed.promise).catch(() => {});
    void tracker.track(() => slow.promise);
    const rejected = vi.fn();
    const done = tracker.drain().catch(rejected);
    failed.reject(new Error("save failed"));
    await Promise.resolve();
    expect(rejected).not.toHaveBeenCalled();
    slow.resolve();
    await done;
    expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ message: "save failed" }));
    await expect(tracker.drain()).resolves.toBeUndefined();
  });
});

describe("MySQL transfer metadata", () => {
  it.each(["weekly", "daily"])("persists explicit %s metadata using the existing row ID and owner", async (type) => {
    const source = type === "weekly" ? daily : { ...daily, ...weeklyTarget };
    const target = getDocScheduleTransferTarget(source, dates);
    const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), query: vi.fn(async (sql) =>
      sql.includes("FROM doc_schedule_blocks") ? [[{ ...source, user_id: 7 }]] : sql.includes("FROM doc_schedule_category_meta") ? [[]] : [{ affectedRows: 1 }]) };
    const pool = { query: vi.fn().mockResolvedValueOnce([[{ ...source, user_id: 7 }]]), getConnection: async () => connection };
    const store = new MySqlDocScheduleStore(pool);
    const result = await store.update(7, source.id, { ...source, ...target });
    expect(result).toMatchObject({ ...daily, ...target, user_id: 7 });
    const update = connection.query.mock.calls.find(([sql]) => sql.includes("UPDATE doc_schedule_blocks"));
    expect(update[0]).toContain("AND user_id = :userId");
    expect(update[1]).toMatchObject({
      id: daily.id, userId: 7, ...target, completed: true, todo_time: "16:30"
    });
    expect(connection.commit).toHaveBeenCalledOnce();
  });
});
