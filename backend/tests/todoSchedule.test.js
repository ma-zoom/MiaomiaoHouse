import { describe, expect, it, vi } from "vitest";
import { MemoryPersonalTodoStore, MySqlPersonalTodoStore, normalizeTodoInput } from "../src/personalTodoStore.js";
import { MemoryPersonalTodoWorkspaceStore, MySqlPersonalTodoWorkspaceStore } from "../src/personalTodoWorkspaceStore.js";
import { MemoryNotificationStore, dispatchDueTodoReminders } from "../src/notificationStore.js";

function memoryFixture(shared) {
  const store = shared ? new MemoryPersonalTodoWorkspaceStore() : new MemoryPersonalTodoStore();
  const workspace = shared ? store.ensureWorkspace(1, "personal") : null;
  return {
    store,
    create: data => shared ? store.create(workspace, 1, data) : store.create(1, data),
    carry: date => shared ? store.carryoverPrevious(workspace.id, 1, date) : store.carryoverPrevious(1, date),
    get: id => store.todos.get(id)
  };
}

for (const shared of [false, true]) {
  describe(shared ? "workspace carryover schedule" : "legacy carryover schedule", () => {
    it.each(["pending", "sent", "canceled"])("moves %s reminders to the target day and preserves clock time", async state => {
      const f = memoryFixture(shared);
      const todo = await f.create({ todo_date: "2026-09-08", quadrant: 2, content: "带时间待办", remind_at: "2026-09-08 07:20:35" });
      f.get(todo.id).reminder_state = state;
      expect((await f.carry("2026-09-09")).count).toBe(1);
      expect(f.get(todo.id)).toMatchObject({ todo_date: "2026-09-09", remind_at: "2026-09-09 07:20:35", reminder_state: "pending", carryover_since: "2026-09-08" });
      expect((await f.carry("2026-09-09")).count).toBe(0);
      await f.carry("2026-09-10");
      expect(f.get(todo.id).remind_at).toBe("2026-09-10 07:20:35");
      expect(f.get(todo.id).carryover_since).toBe("2026-09-08");
      if (shared) expect(f.get(todo.id).revision).toBe(3);
    });

    it("preserves empty reminders and skips completed, deleted and older todos", async () => {
      const f = memoryFixture(shared);
      const base = { todo_date: "2026-09-08", quadrant: 1, content: "任务" };
      const empty = await f.create(base);
      const done = await f.create({ ...base, completed: true, remind_at: "2026-09-08 08:00" });
      const older = await f.create({ ...base, todo_date: "2026-09-07", remind_at: "2026-09-07 08:00" });
      const deleted = await f.create(base); f.get(deleted.id).is_deleted = true;
      expect((await f.carry("2026-09-09")).count).toBe(1);
      expect(f.get(empty.id)).toMatchObject({ todo_date: "2026-09-09", remind_at: null, reminder_state: "none" });
      expect(f.get(done.id).remind_at).toBe("2026-09-08 08:00:00");
      expect(f.get(older.id).todo_date).toBe("2026-09-07");
      expect(f.get(deleted.id).todo_date).toBe("2026-09-08");
    });

    it.each([["2026-12-31", "2027-01-01"], ["2028-02-29", "2028-03-01"]])("carries across %s / %s", async (source, target) => {
      const f = memoryFixture(shared);
      const todo = await f.create({ todo_date: source, quadrant: 1, content: "跨日", remind_at: `${source} 23:59:00` });
      await f.carry(target);
      expect(f.get(todo.id).remind_at).toBe(`${target} 23:59:00`);
    });
  });
}

describe("date edits", () => {
  const current = { todo_date: "2026-09-08", quadrant: 1, content: "改期", completed: false, remind_at: "2026-09-08 07:20:00", reminder_state: "sent" };
  it("re-arms existing reminders when only the date is edited", () => {
    expect(normalizeTodoInput({ todo_date: "2026-09-10" }, current)).toMatchObject({ remind_at: "2026-09-10 07:20:00", reminder_state: "pending" });
  });
  it("honors an explicit reminder or removal while editing the date", () => {
    expect(normalizeTodoInput({ todo_date: "2026-09-10", remind_at: null }, current)).toMatchObject({ remind_at: null, reminder_state: "none" });
    expect(normalizeTodoInput({ todo_date: "2026-09-10", remind_at: "2026-09-10 10:30" }, current).remind_at).toBe("2026-09-10 10:30:00");
  });
  it("does not re-arm sent reminders for content-only changes or completed tasks", () => {
    expect(normalizeTodoInput({ content: "只改文字" }, current).reminder_state).toBe("sent");
    expect(normalizeTodoInput({ todo_date: "2026-09-10" }, { ...current, completed: true }).reminder_state).toBe("canceled");
  });
});

it("dispatches a carried reminder at its new time, without consuming an old snapshot", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 8, 9, 6, 0));
    const f = memoryFixture(true);
    const notificationStore = new MemoryNotificationStore();
    await f.create({ todo_date: "2026-09-08", quadrant: 1, content: "今日七点二十", remind_at: "2026-09-08 07:20" });
    const [stale] = await f.store.listDueReminders();
    await f.carry("2026-09-09");
    expect(await f.store.listDueReminders()).toEqual([]);
    const deliverStale = vi.fn();
    expect(await f.store.deliverDueReminder(stale, deliverStale)).toEqual([]);
    expect(deliverStale).not.toHaveBeenCalled();
    vi.setSystemTime(new Date(2026, 8, 9, 7, 21));
    const delivered = await dispatchDueTodoReminders({ todoStore: f.store, notificationStore });
    expect(delivered).toHaveLength(1);
    expect(notificationStore.notifications[0].todo_date).toBe("2026-09-09");
    expect(await dispatchDueTodoReminders({ todoStore: f.store, notificationStore })).toEqual([]);
  } finally { vi.useRealTimers(); }
});

it.each([false, true])("SQL carryover keeps scope and reminder update in the same statement (workspace=%s)", async shared => {
  const query = vi.fn(async sql => sql.includes("SELECT") ? [[]] : [{ affectedRows: 1 }]);
  const connection = { query, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  const pool = { query, getConnection: async () => connection };
  const store = shared ? new MySqlPersonalTodoWorkspaceStore(pool) : new MySqlPersonalTodoStore(pool);
  if (shared) store.ensureSchema = async () => {};
  if (shared) await store.carryoverPrevious(9, 1, "2026-09-09");
  else await store.carryoverPrevious(1, "2026-09-09");
  const [sql, params] = query.mock.calls.find(([sql]) => sql.includes("UPDATE personal_todos"));
  expect(sql).toContain("TIMESTAMP(:targetDate, TIME(remind_at))");
  expect(sql).toContain("WHEN remind_at IS NULL THEN 'none' ELSE 'pending'");
  expect(sql).toContain("completed = 0");
  expect(sql).toContain("is_deleted = 0");
  expect(params).toMatchObject({ targetDate: "2026-09-09", sourceDate: "2026-09-08", ...(shared ? { workspaceId: 9 } : { userId: 1 }) });
});
