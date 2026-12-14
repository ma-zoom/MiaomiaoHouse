import { describe, expect, it } from "vitest";
import { projectAgenda } from "../src/agendaProjection.js";
import { MemoryCalendarStore } from "../src/calendarEventStore.js";
import { saveCalendarEvent } from "../src/calendarEventRoutes.js";
import { MemoryPersonalTodoWorkspaceStore } from "../src/personalTodoWorkspaceStore.js";
import { minute } from "../../shared/calendarEvents.mjs";
import { compareAgendaDay } from "../src/agendaComparison.js";
import { agendaSample, monday, query, viewer } from "./agendaSample.js";

describe("方案 C · 两页共用只读事项", () => {
  it.each([
    [1, 4, 3],
    [2, 2, 1],
  ])("账号 %i 的列表、日历与摘要一致", (id, total, open) => {
    const snapshot = agendaSample();
    const before = structuredClone(snapshot);
    const calendar = projectAgenda(snapshot, viewer(id), query());
    const list = projectAgenda(snapshot, viewer(id), query("list"));
    expect(calendar).toEqual(list);
    expect(list.items).toHaveLength(total);
    expect(new Set(list.items.map((x) => x.occurrenceKey)).size).toBe(total);
    expect(list.items.filter((x) => x.status === "open")).toHaveLength(open);
    const summary = projectAgenda(snapshot, viewer(id), { ...query(), mode: "summary" });
    expect(summary.days).toEqual([{ date: monday, total, open, done: 1, unmarked: 0 }]);
    expect(summary).not.toHaveProperty("items");
    expect(JSON.stringify(summary)).not.toContain("周报");
    if (id === 2) {
      expect(JSON.stringify(calendar)).not.toContain("内部资料");
      expect(projectAgenda(snapshot, viewer(id), query("list", "2026-12-22")).items).toEqual([]);
    }
    expect(snapshot).toEqual(before);
  });

  it("展示开关和旧工作区编号只能缩小日历范围，不影响个人待办", () => {
    const data = agendaSample();
    for (const calendarWorkspaceId of [null, "9", undefined]) {
      const calendar = projectAgenda(data, viewer(), { ...query(), calendarWorkspaceId });
      expect(calendar.items.map((x) => x.visibility)).toEqual(["private", "private"]);
      expect(projectAgenda(data, viewer(), { ...query("list"), calendarWorkspaceId }).items).toHaveLength(4);
    }
  });

  it("撤销任一菜单，另一页不再返回其内容，原页面拒绝访问", () => {
    const data = agendaSample();
    const calendarOnly = { ...viewer(), canReadTodos: false };
    const listOnly = { ...viewer(), canReadCalendar: false };
    expect(projectAgenda(data, calendarOnly, query()).items.every((x) => x.visibility === "private")).toBe(
      true,
    );
    expect(projectAgenda(data, listOnly, query("list")).items.map((x) => x.title)).toEqual([
      "交周报",
      "归还投影仪",
    ]);
    expect(() => projectAgenda(data, calendarOnly, query("list"))).toThrowError(
      expect.objectContaining({ status: 403 }),
    );
    expect(() => projectAgenda(data, listOnly, query())).toThrowError(
      expect.objectContaining({ status: 403 }),
    );
  });

  it("共享资格绑定账号与工作区，失效成员、错配成员和空工作区均不能读", () => {
    const data = agendaSample();
    const user = viewer(2);
    for (const membership of [
      null,
      viewer(1).membership,
      { ...user.membership, active: false },
      { ...user.membership, workspaceId: 8 },
    ]) {
      const actor = { ...user, membership };
      expect(projectAgenda(data, actor, query("list")).items).toEqual([]);
      expect(projectAgenda(data, actor, { ...query(), mode: "summary" }).days).toEqual([]);
    }
    for (const workspace of [
      null,
      { ...user.workspace, status: "inactive" },
      { ...user.workspace, type: "personal" },
    ]) {
      expect(projectAgenda(data, { ...user, workspace }, query("list")).items).toEqual([]);
    }
    const personal = { ...user.workspace, type: "personal", ownerUserId: 2 };
    const items = projectAgenda(data, { ...user, workspace: personal }, query("list")).items;
    expect(items.map((x) => x.visibility)).toEqual(["personal", "personal"]);
  });

  it("超长标题、提醒精度和未分类保留，删除、无工作区、其他工作区和窗口外的待办被排除", () => {
    const data = agendaSample();
    const todo = data.todos[0];
    todo.content = "甲".repeat(500);
    data.todos.push(
      { ...todo, id: 14, is_deleted: 1 },
      { ...todo, id: 15, workspace_id: null },
      { ...todo, id: 16, workspace_id: 9 },
      { ...todo, id: 17, todo_date: "2026-12-20" },
    );
    data.events.push({ ...data.events[0], id: "deleted", data: null });
    const { items } = projectAgenda(data, viewer(), query());
    expect(items).toHaveLength(4);
    expect(items.find((x) => x.title === todo.content)).toMatchObject({
      kind: "date",
      date: monday,
      start: null,
      end: null,
      quadrant: null,
      sortOrder: 2,
      version: 3,
      reminder: { type: "absolute", at: todo.remind_at, state: "pending" },
    });
    expect(items.find((x) => x.title === "产品评审")).toMatchObject({
      repeat: "weekly",
      location: "会议室",
      notes: "内部资料",
      workspaceId: null,
      version: 2,
      reminder: { type: "relative", minutesBefore: 10, at: "2026-12-21T09:20" },
    });
  });

  it("两账号重复使用同一个旧编号不冲突，两个同名待办不合并，单次改期不改键", () => {
    const data = agendaSample();
    data.events.push({ ...data.events[0], userId: 2 });
    data.todos[1].content = data.todos[0].content;
    const first = projectAgenda(data, viewer(), query()).items;
    const second = projectAgenda(data, viewer(2), query()).items;
    const sharedKeys = (rows) =>
      rows.filter((row) => row.visibility === "shared").map((row) => row.occurrenceKey);
    expect(first[0].itemId).not.toBe(second[0].itemId);
    expect(new Set(sharedKeys(first)).size).toBe(2);
    expect(sharedKeys(first)).toEqual(sharedKeys(second));
    const night = data.events[1].data.event;
    night.start = "2026-12-23T23:00";
    night.end = "2026-12-24T01:00";
    data.todos[0].todo_date = "2026-12-23";
    const later = projectAgenda(data, viewer(), query("list", "2026-12-23")).items;
    const originalNight = first.find((x) => x.title === night.title);
    const originalTodo = first.find((x) => x.visibility === "shared" && x.status === "open");
    expect(later.map((x) => x.occurrenceKey)).toEqual([
      originalNight.occurrenceKey,
      originalTodo.occurrenceKey,
    ]);
  });

  it("单次改期保留原日期，完成一周不影响下一周，取消不会再展开", () => {
    const data = agendaSample();
    const first = projectAgenda(data, viewer(), query()).items[0];
    data.states.set(first.occurrenceKey, { status: "done", version: 3 });
    const rows = projectAgenda(data, viewer(), query("list", monday, "2026-12-29")).items;
    expect(rows[0]).toMatchObject({ status: "done", instanceVersion: 3 });
    expect(rows.at(-1)).toMatchObject({
      itemId: first.itemId,
      date: "2026-12-29",
      originalDate: "2026-12-28",
      status: "open",
      reminder: { at: "2026-12-29T09:20" },
    });
    expect(projectAgenda(data, viewer(), query("calendar", "2026-12-28")).items).toEqual([]);
    const moved = projectAgenda(data, viewer(), query("calendar", "2026-12-29")).items[0];
    expect(moved.occurrenceKey).toBe(rows.at(-1).occurrenceKey);
    data.events[0].data.exceptions["2026-12-28"] = null;
    expect(projectAgenda(data, viewer(), query("list", "2026-12-29")).items).toEqual([]);
  });

  it("同一系列两次落在同一天仍可独立标记", () => {
    const data = agendaSample();
    const exceptions = data.events[0].data.exceptions;
    exceptions[monday] = { ...exceptions["2026-12-28"] };
    const read = () => projectAgenda(data, viewer(), query("list", "2026-12-29")).items;
    const both = read();
    expect(both).toHaveLength(2);
    expect(both[0].occurrenceKey).not.toBe(both[1].occurrenceKey);
    data.states.set(both[1].occurrenceKey, { status: "done", version: 1 });
    expect(read().map((x) => x.status)).toEqual(["open", "done"]);
  });

  it("历史未标记以固定切换时间和实际结束时间为界，可补记，旧待办保持原状态", () => {
    const data = agendaSample();
    data.cutover = "2026-12-21T10:30";
    const read = () => projectAgenda(data, viewer(), query()).items;
    expect(read().map((x) => x.status)).toEqual(["unmarked", "open", "open", "done"]);
    data.states.set(read()[0].occurrenceKey, { status: "open", version: 1 });
    expect(read()[0].status).toBe("open");
    expect(projectAgenda(data, viewer(), query("list", "2026-12-29")).items[0].status).toBe("open");
  });

  it.each([
    ["monthly", "2027-01-31", "2027-03-31", ["2027-01-31", "2027-03-31"]],
    ["yearly", "2024-02-29", "2025-03-01", []],
    ["yearly", "2024-02-29", "2028-03-01", ["2028-02-29"]],
  ])("按原日号展开 %s，截止日 %s 至 %s", (repeat, start, until, expected) => {
    const data = agendaSample();
    const event = data.events[0].data.event;
    Object.assign(event, { repeat, start: start + "T09:30", end: start + "T10:30", until });
    data.events[0].data.exceptions = {};
    const from = until.slice(0, 4) + "-01-01";
    const rows = projectAgenda(data, viewer(), query("calendar", from, until)).items;
    expect(rows.map((x) => x.date)).toEqual(expected);
  });

  it("无效日期、反向或过长窗口、无效查询类型及非法身份被拒绝", () => {
    for (const patch of [
      { from: "2026-02-29" },
      { to: "2026-12-20" },
      { to: "2027-12-22" },
      { view: "admin" },
      { mode: "raw" },
    ]) {
      expect(() => projectAgenda(agendaSample(), viewer(), { ...query(), ...patch })).toThrow();
    }
    expect(() => projectAgenda(agendaSample(), viewer(0), query())).toThrow();
    const data = agendaSample();
    const key = projectAgenda(data, viewer(), query()).items[0].occurrenceKey;
    data.states.set(key, { status: "unknown", version: 1 });
    expect(() => projectAgenda(data, viewer(), query())).toThrow("事项完成状态无效");
    data.cutover = "2026-02-29T09:00";
    expect(() => projectAgenda(data, viewer(), query())).toThrow("缺少有效的历史日程切换时间");
  });

  it("直接使用现有两种内存存储的读取结果，查询不修改版本、活动或提醒进度", async () => {
    const events = new MemoryCalendarStore();
    const todos = new MemoryPersonalTodoWorkspaceStore();
    const actor = viewer();
    const data = agendaSample();
    const { id, data: series } = data.events[0];
    await saveCalendarEvent(
      events,
      actor.userId,
      id,
      "create",
      { scope: "series", version: 0, event: series.event },
      minute(data.cutover),
    );
    await todos.create(actor.workspace, actor.userId, {
      content: "交周报",
      todo_date: monday,
      remind_at: "2026-12-21 14:50:27",
      quadrant: 2,
    });
    const snapshot = async () => ({
      cutover: data.cutover,
      events: await events.list(actor.userId, monday, monday),
      todos: await todos.list(actor.workspace.id, monday, monday),
    });
    const before = await snapshot();
    const rows = projectAgenda(before, actor, query()).items;
    expect(rows.map((x) => x.title)).toEqual(["产品评审", "交周报"]);
    expect(rows[1]).toMatchObject({ quadrant: 2, reminder: { at: "2026-12-21 14:50:27" } });
    expect(todos.activityLogs).toHaveLength(1);
    expect(await snapshot()).toEqual(before);
  });

  it("闰年摘要跨 366 天，跨段只按当天实例数统计，截止日后不再生成", () => {
    const data = agendaSample();
    const { event } = data.events[0].data;
    Object.assign(event, {
      start: "2028-01-01T23:00",
      end: "2028-01-02T01:00",
      repeat: "daily",
      until: "2028-12-30",
    });
    data.events[0].data.exceptions = {};
    const { days } = projectAgenda(data, viewer(), {
      ...query("calendar", "2028-01-01", "2028-12-31"),
      mode: "summary",
    });
    expect(days).toHaveLength(366);
    expect(days[0].total).toBe(1);
    expect(days.at(-1).total).toBe(1);
    expect(days.slice(1, -1).every((d) => d.total === 2)).toBe(true);
  });

  it("差异逐项标注账号、工作区、日期与实例键，无权项目不输出标题", () => {
    const all = projectAgenda(agendaSample(), viewer(), query()).items;
    const [privateItem, , open, done] = all;
    const actual = [privateItem, { ...open, status: "done" }, { ...done, occurrenceKey: "extra" }];
    const differences = compareAgendaDay({
      userId: 2,
      date: monday,
      expected: [open, done],
      actual,
      allowedKeys: new Set([open.occurrenceKey, done.occurrenceKey, "extra"]),
    });
    expect(differences.map((d) => d.reason).sort()).toEqual(["extra", "hidden", "missing", "status"]);
    expect(differences.find((d) => d.reason === "hidden")).toEqual({
      userId: 2,
      date: monday,
      workspaceId: null,
      occurrenceKey: privateItem.occurrenceKey,
      reason: "hidden",
    });
    expect(JSON.stringify(differences)).not.toContain("产品评审");
  });
});
