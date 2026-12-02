import { describe, expect, it, vi } from "vitest";
import { MemoryPersonalTodoWorkspaceStore, MySqlPersonalTodoWorkspaceStore } from "../src/personalTodoWorkspaceStore.js";
import { dispatchDueTodoReminders, MemoryNotificationStore, MySqlNotificationStore } from "../src/notificationStore.js";

async function fixture() {
  const todoStore = new MemoryPersonalTodoWorkspaceStore();
  const notificationStore = new MemoryNotificationStore();
  const shared = todoStore.ensureWorkspace(1, "shared");
  await todoStore.setSharedMember(1, 2, { enabled: true });
  await todoStore.setSharedMember(1, 3, { enabled: true });
  const todo = await todoStore.create(shared, 2, {
    todo_date: "2026-09-08", quadrant: 2, content: "共同待办",
    remind_at: "2000-01-01 08:00"
  });
  return { todoStore, notificationStore, todo, shared };
}

describe("共同待办提醒投递", () => {
  it("通知所有有效成员，而不只通知创建者；已移出成员、停用账号和外人不收到", async () => {
    const context = await fixture();
    await context.todoStore.setSharedMember(1, 4, { enabled: true });
    await context.todoStore.setSharedMember(1, 3, { enabled: false });
    const dispatch = () => dispatchDueTodoReminders({ ...context, isUserActive: async (id) => id !== 4 });
    expect(await dispatch()).toHaveLength(2);
    expect(context.notificationStore.notifications.map((n) => n.user_id)).toEqual([1, 2]);
    expect(await dispatch()).toHaveLength(0);
    expect(await context.notificationStore.countUnread(99)).toBe(0);
    await context.notificationStore.markAllRead(1);
    expect(await context.notificationStore.countUnread(2)).toBe(1);
  });

  it("个人工作区仅通知所有者", async () => {
    const { todoStore, notificationStore } = await fixture();
    const personal = todoStore.ensureWorkspace(8, "personal");
    await todoStore.create(personal, 8, { todo_date: "2026-09-08", quadrant: 1, content: "私事", remind_at: "2000-01-01 08:00" });
    await dispatchDueTodoReminders({ todoStore, notificationStore });
    const privateNotifications = notificationStore.notifications.filter((n) => n.body === "私事");
    expect(privateNotifications.map((n) => n.user_id)).toEqual([8]);
  });

  it("成员通知写到一半失败时回滚，下次可完整重试", async () => {
    const context = await fixture();
    const original = context.notificationStore.create.bind(context.notificationStore);
    vi.spyOn(context.notificationStore, "create").mockImplementation(async (notification) => {
      if (notification.userId === 2) throw new Error("simulated insert failure");
      return original(notification);
    });
    await expect(dispatchDueTodoReminders(context)).rejects.toThrow("simulated insert failure");
    expect(context.notificationStore.notifications).toEqual([]);
    expect(context.todoStore.todos.get(context.todo.id).reminder_state).toBe("pending");
    context.notificationStore.create.mockRestore();
    expect(await dispatchDueTodoReminders(context)).toHaveLength(3);
  });

  it("并发调度不会重复生成成员通知", async () => {
    const context = await fixture();
    const batches = await Promise.all([dispatchDueTodoReminders(context), dispatchDueTodoReminders(context)]);
    expect(batches.flat()).toHaveLength(3);
    expect(context.notificationStore.notifications).toHaveLength(3);
  });

  it.each(["reschedule", "complete", "delete"])("扫描后 %s 不再按旧快照提醒", async (change) => {
    const context = await fixture();
    const originalList = context.todoStore.listDueReminders.bind(context.todoStore);
    context.todoStore.listDueReminders = async () => {
      const snapshot = await originalList();
      const row = context.todoStore.todos.get(context.todo.id);
      if (change === "reschedule") { row.remind_at = "2999-01-01 08:00:00"; row.revision++; }
      if (change === "complete") row.completed = true;
      if (change === "delete") row.is_deleted = true;
      return snapshot;
    };
    expect(await dispatchDueTodoReminders(context)).toEqual([]);
    expect(context.notificationStore.notifications).toEqual([]);
  });
});

describe("MySQL 事务边界（模拟连接，不连接数据库）", () => {
  it("成员插入失败时只回滚，不把待办提交成 sent", async () => {
    const connection = {
      beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(),
      query: vi.fn(async (sql) => {
        if (sql.includes("FROM personal_todos")) return [[{ id: 1, workspace_id: 1, revision: 2, remind_at: "2000-01-01 08:00:00", content: "任务" }]];
        if (sql.includes("SELECT member.user_id")) return [[{ userId: 1 }, { userId: 2 }]];
        if (sql.includes("INSERT INTO user_notifications")) throw new Error("write failed");
        return [[], []];
      })
    };
    const pool = { getConnection: vi.fn(async () => connection), query: vi.fn() };
    const todoStore = new MySqlPersonalTodoWorkspaceStore(pool);
    todoStore.ensureSchema = vi.fn();
    const notificationStore = new MySqlNotificationStore(pool);
    notificationStore.ensureSchema = vi.fn();
    todoStore.listDueReminders = async () => [{ id: 1, revision: 2, remind_at: "2000-01-01 08:00:00" }];
    await expect(dispatchDueTodoReminders({ todoStore, notificationStore })).rejects.toThrow("write failed");
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
    expect(pool.query).not.toHaveBeenCalled();
    expect(connection.query.mock.calls.some(([sql]) => sql.includes("SET reminder_state = 'sent'"))).toBe(false);
    expect(connection.query.mock.calls[0][0]).toContain("FOR UPDATE");
  });
});
