import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { MemoryAgendaStore } from "../src/agendaStore.js";
import { migrateAgenda } from "../src/agendaMigration.js";
import { legacyRows, options } from "./agendaLegacySample.js";
import { agendaDetail, listAgenda, mutateAgenda } from "../src/agendaService.js";
import { exerciseAgenda, now, make, change, board } from "./agendaActionScenarios.js";
import { monday, viewer, query } from "./agendaSample.js";

function setup() {
  const store = new MemoryAgendaStore();
  return {
    store,
    write: (command, actor = viewer()) => mutateAgenda(store, actor, command, now),
    read: async (from = monday, to = from, actor = viewer()) =>
      (await listAgenda(store, actor, query("list", from, to))).items,
  };
}

const repeating = { title: "检查项目", date: monday, repeat: "weekly" };
describe("统一事项第三阶段", () => {
  it("从待办清单新建默认使用不重要不紧急，保留指定象限与独立日程", async () => {
    const { write, read } = setup();
    await write(make({ title: "普通待办", date: monday }, board));
    await write(make({ title: "指定象限", date: monday, quadrant: 1 }, board));
    await write(make({ title: "日历事项", date: monday }));
    expect((await read()).map(({ title, quadrant }) => [title, quadrant])).toEqual(
      expect.arrayContaining([["普通待办", 3], ["指定象限", 1], ["日历事项", null]]),
    );
  });
  it("两种写入入口、单次改期后拆分、删除后续、旧引用、并发和转入", async () => {
    await exerciseAgenda(new MemoryAgendaStore());
  });
  it("增量表与新装保持一致，不修改已有表", () => {
    const sql = (name) =>
      readFileSync(new URL("../../database/" + name, import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const ddl = sql("agenda-management.sql");
    expect(sql("init.sql")).toContain(ddl.trim());
    expect(ddl.match(/CREATE TABLE IF NOT EXISTS/g)).toHaveLength(2);
    expect(ddl).not.toMatch(/\b(DROP|TRUNCATE|ALTER|UPDATE|DELETE FROM)\b/i);
  });

  it("核对中的迁移批次不可读写，启用后保留账号、归属、时间、改期与完成状态", async () => {
    const { store, write, read } = setup();
    await migrateAgenda(store, legacyRows(), options);
    expect(await read()).toEqual([]);
    await store.transaction(async (tx) => {
      const batch = await tx.getBatch(options.batchId);
      await tx.saveBatch({ ...batch, status: "active" });
    });
    const day = await read();
    expect(day).toHaveLength(4);
    expect(await read(monday, monday, viewer(2))).toHaveLength(2);
    const task = day.find((r) => r.title === "交周报");
    expect(task.reminder.at).toBe("2026-12-21 14:50:27.123");
    await write(change(task, "update", { ...board, changes: { date: "2026-12-22" } }));
    const moved = (await read("2026-12-22")).find((r) => r.itemId === task.itemId);
    expect(moved.reminder.at).toBe("2026-12-22 14:50:27.123");
    expect((await read("2026-12-29"))[0].originalDate).toBe("2026-12-28");
    expect(await read("2027-01-04")).toEqual([]);
    expect(day.find((r) => r.title === "归还投影仪").status).toBe("done");
  });

  it("按次编辑、整条合并编辑、完成、撤销均能保留先前属性与提醒处理进度", async () => {
    const { store, write, read } = setup();
    const task = await write(
      make({
        date: monday,
        title: "甲".repeat(500),
        quadrant: 4,
        sortOrder: 3,
        reminder: { type: "absolute", at: monday + "T14:45:01.345" },
      }),
    );
    const first = (await read())[0];
    await write(
      change(first, "update", {
        changes: { kind: "timed", start: monday + "T15:00", end: monday + "T16:00" },
      }),
    );
    const row = (await read())[0];
    expect(row).toMatchObject({
      itemId: task.itemId,
      occurrenceKey: first.occurrenceKey,
      quadrant: 4,
      sortOrder: 3,
      reminder: { at: "2026-12-21 14:45:01.345" },
    });
    await write(change(row, "completion", { status: "done" }));
    await write(change((await read())[0], "completion", { status: "open" }));
    expect((await read())[0].reminder.state).toBe("canceled");
    expect(store.records.get(task.itemId).reminder.next_due).toBeNull();
    await write(change((await read())[0], "update", { changes: { kind: "date", date: "2026-12-22" } }));
    expect((await read("2026-12-22"))[0]).toMatchObject({
      start: null,
      end: null,
      reminder: { state: "canceled", at: monday + " 14:45:01.345" },
    });
  });

  it("跨天、全天、无时间和重复摘要按日去重，全天相对提醒使用九点", async () => {
    const { write, read, store } = setup();
    await write(make({ title: "跨日", kind: "timed", start: monday + "T23:10", end: "2026-12-22T09:00" }));
    await write(
      make({
        title: "全天",
        kind: "allDay",
        start: monday + "T00:00",
        end: "2026-12-22T00:00",
        reminder: { type: "relative", minutesBefore: 0 },
      }),
    );
    await write(make({ title: "无时间", date: monday, repeat: "daily", until: "2026-12-22" }));
    expect((await read())[0].reminder.at).toBe(monday + "T09:00");
    expect(await read(monday, "2026-12-22")).toHaveLength(4);
    const summary = await listAgenda(store, viewer(), {
      ...query("calendar", monday, "2026-12-22"),
      mode: "summary",
    });
    expect(summary.days.map((d) => d.total)).toEqual([3, 2]);
    expect(summary).not.toHaveProperty("items");
  });

  it.each([
    ["monthly", "2027-01-31", "2027-03-31"],
    ["yearly", "2024-02-29", "2028-02-29"],
  ])("每月和每年跳过无效日 %s", async (repeat, from, to) => {
    const { write, read } = setup();
    await write(make({ title: repeat, repeat, date: from, until: to }));
    expect(await read(to)).toHaveLength(1);
    const invalid = repeat === "monthly" ? "2027-02-28" : "2025-02-28";
    expect(await read(invalid)).toHaveLength(0);
  });

  it.each(["keep", "cancel"])("变更重复方式丢失例外时要求显式处理 %s", async (policy) => {
    const { store, write, read } = setup();
    const item = await write(make(repeating));
    const old = (await read("2026-12-28"))[0];
    await write(
      change(old, "update", { scope: "single", changes: { date: "2026-12-30", title: "独立例外" } }),
    );
    const cmd = change((await read())[0], "update", { scope: "series", changes: { repeat: "monthly" } });
    const preview = await write({ ...cmd, preview: true });
    expect(preview.conflicts).toEqual([old.occurrenceKey]);
    expect(store.operations.size).toBe(2);
    await expect(write({ ...cmd, previewToken: preview.previewToken })).rejects.toMatchObject({
      status: 409,
    });
    expect((await read("2026-12-30"))[0].title).toBe("独立例外");
    await write({ ...cmd, previewToken: preview.previewToken, conflictPolicy: policy });
    const results = await read("2026-12-30");
    expect(results.length).toBe(policy === "keep" ? 1 : 0);
    if (policy === "keep") {
      expect(results[0].itemId).not.toBe(item.itemId);
      expect(results[0].occurrenceKey).toBe(old.occurrenceKey);
      const detail = await agendaDetail(store, viewer(), item.itemId, {
        ...query(),
        occurrenceKey: old.occurrenceKey,
      });
      expect(detail.entry.title).toBe("独立例外");
      const restore = change((await read())[0], "update", { scope: "series", changes: { repeat: "weekly" } });
      const verified = await write({ ...restore, preview: true });
      await write({ ...restore, previewToken: verified.previewToken });
      const week = await read("2026-12-28", "2026-12-30");
      expect(week).toHaveLength(2);
      expect(new Set(week.map((x) => x.occurrenceKey)).size).toBe(2);
      await write(change(week[0], "completion", { status: "done" }));
      expect((await read("2026-12-30"))[0].status).toBe("open");
    }
  });

  it("整个系列删除必须先预览，过期预览和重用请求号均不产生副作用", async () => {
    const { write, read, store } = setup();
    const cmd = make(repeating);
    await write(cmd);
    await expect(write({ ...cmd, changes: { ...repeating, title: "不同内容" } })).rejects.toMatchObject({
      status: 409,
    });
    const first = (await read())[0];
    const remove = change(first, "delete", { scope: "series" });
    const preview = await write({ ...remove, preview: true });
    await write(change(first, "completion", { status: "done" }));
    await expect(write({ ...remove, previewToken: preview.previewToken })).rejects.toMatchObject({
      status: 409,
    });
    const confirm = change((await read())[0], "delete", { scope: "series" });
    const deletion = { ...confirm, previewToken: (await write({ ...confirm, preview: true })).previewToken };
    expect(await write(deletion)).toEqual(await write(deletion));
    expect(await read()).toEqual([]);
    expect(await read("2026-12-28")).toEqual([]);
    expect(store.records.get(first.itemId).item.is_deleted).toBe(1);
    expect(store.operations.size).toBe(3);
  });

  it("禁止跨账号、越过菜单、越过工作区、伪造可见范围及成员撤权后重放", async () => {
    const { write, read, store } = setup();
    const first = await write(make(repeating));
    const privateRow = (await read())[0];
    await expect(
      write(change(privateRow, "completion", { status: "done" }), viewer(2)),
    ).rejects.toMatchObject({ status: 404 });
    await expect(agendaDetail(store, viewer(2), first.itemId, query())).rejects.toMatchObject({
      status: 404,
    });
    await expect(write(make(repeating), { ...viewer(), canReadCalendar: false })).rejects.toMatchObject({
      status: 403,
    });
    await expect(write(make({ ...repeating, workspaceId: "7" }))).rejects.toMatchObject({ status: 400 });
    await expect(write(make(repeating, { ...board, expectedWorkspaceId: 8 }))).rejects.toMatchObject({
      status: 409,
    });
    const cmd = make(repeating, board);
    await write(cmd, viewer(2));
    const revoked = { ...viewer(2), membership: null };
    await expect(write(cmd, revoked)).rejects.toMatchObject({ status: 403 });
    expect(await read(monday, monday, revoked)).toEqual([]);
    expect(store.operations.size).toBe(2);
  });

  it("单次改为重复保留本次完成和原引用，下一次独立", async () => {
    const { write, read } = setup();
    await write(make({ title: "锻炼", date: monday }));
    const original = (await read())[0];
    await write(change(original, "completion", { status: "done" }));
    const update = change((await read())[0], "update", { scope: "series", changes: { repeat: "daily" } });
    const preview = await write({ ...update, preview: true });
    expect(preview.conflicts).toEqual([]);
    await write({ ...update, previewToken: preview.previewToken });
    const both = await read(monday, "2026-12-22");
    expect(both[0]).toMatchObject({ occurrenceKey: original.occurrenceKey, status: "done" });
    expect(both[1].status).toBe("open");
  });

  it("同批转入发生版本冲突时整批撤销", async () => {
    const { store, write, read } = setup();
    const date = "2026-12-13";
    for (const title of ["A", "B"]) await write(make({ title, date, overflowMode: "carryover" }, board));
    const rows = (await read(date)).sort((a, b) => a.itemId.localeCompare(b.itemId));
    const batch = {
      action: "carryover",
      ...board,
      date: "2026-12-14",
      requestId: randomUUID(),
      items: rows.map((r, i) => ({ itemId: r.itemId, version: i + 1 })),
    };
    await expect(write(batch)).rejects.toMatchObject({ status: 409 });
    expect(await read(date)).toHaveLength(2);
    expect(store.operations.size).toBe(2);
  });

  it.each([
    { title: " " },
    { title: "甲".repeat(501) },
    { date: "2026-02-30" },
    { repeat: "unknown" },
    { until: "2026-11-30" },
    { kind: "timed", start: monday + "T10:00", end: monday + "T09:00" },
    { kind: "allDay", start: monday + "T09:00", end: "2026-12-22T00:00" },
    { reminder: { type: "absolute", at: "2026-12-13T15:00" } },
    { reminder: { type: "relative", minutesBefore: 10 } },
  ])("无效输入不落库 %#", async (fields) => {
    const { store, write } = setup();
    await expect(write(make({ ...repeating, ...fields }))).rejects.toMatchObject({ status: 400 });
    expect(store.records.size).toBe(0);
    expect(store.operations.size).toBe(0);
  });
});
