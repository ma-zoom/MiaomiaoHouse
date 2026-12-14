import { describe, it, expect } from "vitest";
import request from "supertest";
import express from "express";
import { MemoryCalendarStore } from "../src/calendarEventStore.js";
import { MemoryNotificationStore } from "../src/notificationStore.js";
import {
  calendarWindow,
  createCalendarEventRouter,
  saveCalendarEvent,
  dispatchCalendarReminders,
} from "../src/calendarEventRoutes.js";
import { minute, cleanEvent, triggerMinute, upcoming, occurrences } from "../../shared/calendarEvents.mjs";

const id = "317604a9-f41a-4748-b836-e5e82ad2afc1";
const event = {
  title: "项目例会",
  start: "2026-10-10T09:00",
  end: "2026-10-10T10:00",
  repeat: "none",
  allDay: false,
  reminder: 15,
};
const now = minute("2026-10-10T08:45");
const base = { id, event, scope: "series", version: 0 };
const from = "2026-10-01",
  to = "2026-10-31";
function setup() {
  const store = new MemoryCalendarStore(),
    notificationStore = new MemoryNotificationStore();
  const save = (body = base, action = "create", user = 1) =>
    saveCalendarEvent(store, user, id, action, body, now - 60);
  const list = async (a = from, b = to, user = 1) => (await calendarWindow(store, user, a, b, false)).items;
  const tick = (at = now, allowed = true) =>
    dispatchCalendarReminders({ store, notificationStore, now: at, canNotify: async () => allowed });
  return { store, notificationStore, save, list, tick };
}
describe("日程与重复实例", () => {
  it("CRUD、隔离、重复提交、版本冲突和删除重试", async () => {
    const { save, list } = setup();
    await Promise.all([save(), save()]);
    expect(await list()).toHaveLength(1);
    expect(await list(from, to, 2)).toEqual([]);
    const edit = { ...base, version: 1, event: { ...event, title: "新标题" } };
    await expect(save(edit, "edit", 2)).rejects.toMatchObject({ status: 404 });
    await save(edit, "edit");
    await save(edit, "edit");
    await expect(save({ ...base, version: 1 }, "edit")).rejects.toMatchObject({ status: 409 });
    expect((await list())[0]).toMatchObject({ title: "新标题", version: 2 });
    await save({ ...base, version: 2 }, "delete");
    await save({ ...base, version: 2 }, "delete");
    expect(await list()).toEqual([]);
    await expect(save()).rejects.toMatchObject({ status: 409 });
  });
  it("表单和日期在服务端重新校验", async () => {
    for (const patch of [
      { title: " " },
      { end: event.start },
      { start: "2026-02-29T13:00" },
      { allDay: true },
      { repeat: "custom" },
      { reminder: -5 },
      { until: from },
    ]) {
      expect(() => cleanEvent({ ...event, ...patch })).toThrow();
    }
    await expect(calendarWindow(new MemoryCalendarStore(), 1, from, "2026-12-01", false)).rejects.toMatchObject({
      status: 400,
    });
  });
  it("结束零点不占次日，年度汇总仅返回有日程的日期", async () => {
    const { save, list, store } = setup();
    await save({
      ...base,
      event: { ...event, start: from + "T00:00", end: "2026-10-03T00:00", allDay: true, reminder: 1440 },
    });
    expect(await list("2026-10-03", to)).toEqual([]);
    expect(await calendarWindow(store, 1, from, to, true)).toEqual({ days: [from, "2026-10-02"] });
    expect(triggerMinute((await list())[0])).toBe(minute("2026-09-30T09:00"));
  });
  it("跨午夜的实例在两个窗口中保留相同主键", async () => {
    const { save, list } = setup();
    await save({ ...base, event: { ...event, start: "2026-09-30T23:00", end: "2026-10-01T00:01" } });
    expect((await list())[0]).toEqual((await list("2026-09-30", "2026-09-30"))[0]);
  });
  it("单次改期跨月、仅删一次、修改系列和截止日", async () => {
    const { save, list } = setup();
    const weekly = { ...event, repeat: "weekly", until: "2026-10-24" };
    await save({ ...base, event: weekly });
    expect(await list()).toHaveLength(3);
    const single = {
      version: 1,
      scope: "single",
      originalDate: "2026-10-17",
      event: { ...event, start: "2026-11-01T08:00", end: "2026-11-01T09:00" },
    };
    await save(single, "edit");
    expect((await list("2026-11-01", "2026-11-02"))[0].originalDate).toBe("2026-10-17");
    await save({ ...single, version: 2, originalDate: "2026-10-24" }, "delete");
    await save({ ...base, event: { ...weekly, title: "新系列" }, version: 3 }, "edit");
    expect((await list()).map((e) => e.title)).toEqual(["新系列"]);
    await save({ ...base, version: 4 }, "delete");
    expect(await list("2026-11-01", "2026-11-02")).toEqual([]);
  });
  it("日、月和年重复保留原始日号，跳过不存在的日期", () => {
    const dates = (repeat, day, until) =>
      [
        ...occurrences(
          { event: { ...event, start: day + "T09:00", end: day + "T10:00", repeat, until }, exceptions: {} },
          day,
          until,
        ),
      ].map((x) => x.originalDate);
    expect(dates("monthly", "2026-01-31", "2026-03-31")).toEqual(["2026-01-31", "2026-03-31"]);
    expect(dates("yearly", "2028-02-29", "2032-02-29")).toEqual(["2028-02-29", "2032-02-29"]);
    expect(dates("daily", "2026-12-31", "2027-01-01")).toHaveLength(2);
  });
  it("从登录态读取所有者，调用方无法指定其他账号", async () => {
    const { store } = setup();
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.auth = { session: { user: { id: 1 } } };
      next();
    });
    app.use(createCalendarEventRouter(store));
    await request(app)
      .post("/")
      .send({ ...base, userId: 2 })
      .expect(200);
    expect((await request(app).get("/").query({ from, to }).expect(200)).body.items[0].title).toBe(event.title);
    await request(app)
      .put("/" + id)
      .send({ ...base, version: 1 })
      .expect(200);
    await request(app)
      .delete("/" + id)
      .send({ scope: "series", version: 2 })
      .expect(200);
  });
});
describe("站内日程提醒", () => {
  it("并发扫描只触发一次，次日继续触发，编辑后不重发", async () => {
    const { save, notificationStore, tick } = setup();
    const daily = { ...event, repeat: "daily" };
    await save({ ...base, event: daily });
    await tick(now - 1);
    expect(await notificationStore.countUnread(1)).toBe(0);
    await Promise.all([tick(), tick()]);
    await save({ ...base, version: 1, event: { ...daily, title: "更新" } }, "edit");
    await tick();
    await tick(now + 1440);
    const rows = await notificationStore.listRecent(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ type: "calendar_reminder", todoId: null, todoDate: "2026-10-11" });
    expect(rows[0].body).toContain("更新");
  });
  it("未授权、删除、关闭提醒或到期结束均不投递", async () => {
    for (const action of ["deny", "delete", "disable", "late"]) {
      const { save, notificationStore, tick } = setup();
      await save();
      if (action === "delete") await save({ ...base, version: 1 }, "delete");
      if (action === "disable") await save({ ...base, version: 1, event: { ...event, reminder: null } }, "edit");
      await tick(action === "late" ? now + 75 : now, action !== "deny");
      expect(await notificationStore.countUnread(1)).toBe(0);
    }
  });
  it("例外的独立提醒优先，写入失败后保留待投递状态", async () => {
    const { save, notificationStore, tick } = setup();
    expect(
      upcoming({ event: { ...event, repeat: "weekly", reminder: null }, exceptions: { "2026-10-17": event } }, now)
        .at,
    ).toBe(now);
    await save();
    const original = notificationStore.create;
    notificationStore.create = async () => {
      throw new Error("retry");
    };
    await expect(tick()).rejects.toThrow("retry");
    notificationStore.create = original;
    await tick();
    expect(await notificationStore.countUnread(1)).toBe(1);
  });
});
