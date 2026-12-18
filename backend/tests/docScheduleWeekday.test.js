import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createDocScheduleRecoveryRouter } from "../src/docScheduleRecoveryRoutes.js";
import { MemoryDocScheduleStore, MySqlDocScheduleStore } from "../src/docScheduleStore.js";
import { DOC_SCHEDULE_WEEKDAYS, encodeDocScheduleWeekdays, getDocScheduleWeekday, getDocScheduleWeekdays, isValidDocScheduleTodoTime } from "../../shared/docScheduleTiming.mjs";

const weekly = {
  id: "weekly-todo",
  schedule_date: "7026-11-09",
  record_type: "weekly",
  period_start: "2026-11-09",
  block_type: "todo",
  content: "完成本周测试",
  completed: false,
  parent_category: "工作",
  category: "测试",
  todo_time: null,
  sequence: 1000
};

async function setup(todoTime = null) {
  const store = new MemoryDocScheduleStore();
  await store.create(7, { ...weekly, todo_time: todoTime });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.auth = { session: { user: { id: 7 } } };
    next();
  });
  app.use("/blocks", createDocScheduleRecoveryRouter(store));
  const save = (next, expected) => request(app).put("/blocks/weekly-todo/save").send({
    changes: { todo_time: next },
    expected: { todo_time: expected }
  });
  return { store, save };
}

describe("weekly todo weekday scheduling", () => {
  it.each(DOC_SCHEDULE_WEEKDAYS)("saves and reloads $label through the auto-save API", async ({ value }) => {
    const { store, save } = await setup();
    const response = await save(value, null).expect(200);
    expect(response.body.item).toMatchObject({ ...weekly, todo_time: value });
    const reloaded = await store.list(7, weekly.period_start, weekly.period_start, { recordType: "weekly" });
    expect(reloaded[0].todo_time).toBe(value);
    await save(null, value).expect(200);
    expect((await store.list(7, weekly.period_start, weekly.period_start, { recordType: "weekly" }))[0].todo_time).toBeNull();
  });

  it("replaces a legacy weekly clock time only when a weekday is selected", async () => {
    const { save } = await setup("16:30");
    expect(getDocScheduleWeekday("16:30")).toBeNull();
    expect((await save("weekday:3", "16:30").expect(200)).body.item.todo_time).toBe("weekday:3");
  });

  it("accepts a repeated save and rejects conflicting edits from another page", async () => {
    const { save } = await setup();
    await save("weekday:1", null).expect(200);
    await save("weekday:1", null).expect(200);
    const conflict = await save("weekday:5", null).expect(409);
    expect(conflict.body.current.todo_time).toBe("weekday:1");
  });

  it("round-trips every weekday combination within the existing database width", () => {
    for (let mask = 0; mask < 128; mask++) {
      const values = DOC_SCHEDULE_WEEKDAYS.filter((day, index) => mask & (1 << index)).map(day => day.value);
      const encoded = encodeDocScheduleWeekdays([...values].reverse());
      expect(encoded?.length || 0).toBeLessThanOrEqual(10);
      expect(isValidDocScheduleTodoTime(encoded)).toBe(true);
      expect(getDocScheduleWeekdays(encoded).map(day => day.value)).toEqual(values);
    }
  });

  it.each(["wd:13", "wd:135", "wd:1234567"])("saves, reloads and clears multiple weekdays %s", async (value) => {
    const { store, save } = await setup("weekday:1");
    await save(value, "weekday:1").expect(200);
    const items = await store.list(7, weekly.period_start, weekly.period_start, { recordType: "weekly" });
    expect(items[0].todo_time).toBe(value);
    await save(value, "weekday:1").expect(200);
    const conflict = await save("weekday:2", "weekday:1").expect(409);
    expect(conflict.body.current.todo_time).toBe(value);
    await save(null, value).expect(200);
  });

  it.each(["weekday:0", "weekday:8", "weekday:01", "星期八", "25:00", "12:60", "", 3, "wd:", "wd:0", "wd:8", "wd:11", "wd:31", "wd:1,3", "wd:12345678"])(
    "rejects an invalid schedule %j",
    async (value) => {
      expect(isValidDocScheduleTodoTime(value)).toBe(false);
      const { save } = await setup();
      await save(value, null).expect(400);
    }
  );

  it.each(["00:00", "16:30", "23:59"])("continues accepting clock time %s", async (value) => {
    const { store, save } = await setup();
    await store.update(7, weekly.id, { record_type: "daily", period_start: null, schedule_date: "2026-11-09" });
    expect((await save(value, null).expect(200)).body.item.todo_time).toBe(value);
  });

  it.each(["weekday:7", "wd:135", "wd:1234567"])("persists %s through the MySQL transaction", async (value) => {
    const connection = {
      beginTransaction: vi.fn(),
      query: vi.fn(async (sql) => {
        if (sql.includes("FROM doc_schedule_blocks") && sql.includes("FOR UPDATE")) return [[{ ...weekly, user_id: 7 }]];
        if (sql.includes("FROM doc_schedule_category_meta")) return [[]];
        if (sql.includes("INSERT INTO doc_schedule_report_events") || sql.includes("UPDATE doc_schedule_blocks")) {
          return [{ affectedRows: 1 }];
        }
        throw new Error(`Unexpected weekly save query: ${sql}`);
      }),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn()
    };
    const store = new MySqlDocScheduleStore({ getConnection: async () => connection });
    const result = await store.saveWithExpected(7, weekly.id, { todo_time: value }, { todo_time: null });
    expect(result.item.todo_time).toBe(value);
    const updates = connection.query.mock.calls.filter(([sql]) => sql.includes("UPDATE doc_schedule_blocks"));
    expect(updates).toHaveLength(1);
    expect(updates[0][1]).toMatchObject({ id: weekly.id, userId: 7, todo_time: value });
    const events = connection.query.mock.calls.filter(([sql]) => sql.includes("INSERT INTO doc_schedule_report_events"));
    expect(events.map(([, params]) => [params.kind, params.date, JSON.parse(params.snapshot).block.todo_time]))
      .toEqual([["before_edit", null, null], ["edit", null, value]]);
    expect(connection.rollback).not.toHaveBeenCalled();
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
  });
});
