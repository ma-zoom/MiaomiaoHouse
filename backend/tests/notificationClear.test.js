import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { createApp } from "../src/app.js";
import { generateDynamicToken } from "../src/dynamicToken.js";
import { MemoryNotificationStore, MySqlNotificationStore } from "../src/notificationStore.js";
import { MemoryPersonalTodoWorkspaceStore } from "../src/personalTodoWorkspaceStore.js";
import { createSessionService, MemorySessionStore } from "../src/sessionService.js";
import { hashPassword, MemoryUserStore } from "../src/userService.js";
import { MemoryRoleStore } from "../src/roleService.js";
import { MemoryLoginLogStore } from "../src/loginLogStore.js";

const password = createHash("sha256").update("notification-clear-test").digest("hex");
const passwordFields = await hashPassword(password);
async function fixture() {
  const notifications = new MemoryNotificationStore();
  const todos = new MemoryPersonalTodoWorkspaceStore();
  const app = createApp({
    notificationStore: notifications, personalTodoStore: todos,
    sessionService: createSessionService({ store: new MemorySessionStore(), idleMinutes: 10 }),
    userStore: new MemoryUserStore({ defaultSuperAdminPasswordFields: passwordFields }),
    roleStore: new MemoryRoleStore(), loginLogStore: new MemoryLoginLogStore()
  });
  const login = await request(app).post("/api/auth/login").send({
    username: "MAMA", password, dynamicToken: generateDynamicToken(new Date())
  }).expect(200);
  const authorization = `Bearer ${login.body.token}`;
  const userId = login.body.user.id;
  return { app, notifications, todos, authorization, userId };
}

describe("清空本人通知，保留待办", () => {
  it("要求登录", async () => {
    const { app, notifications } = await fixture();
    const clear = vi.spyOn(notifications, "clearThrough");
    await request(app).delete("/api/notifications").send({ throughId: 1 }).expect(401);
    expect(clear).not.toHaveBeenCalled();
  });

  it.each([undefined, null, 0, -1, 1.5, "1", [], {}, Number.MAX_SAFE_INTEGER + 1])("拒绝不明确的删除边界 %j", async (throughId) => {
    const { app, notifications, authorization } = await fixture();
    const clear = vi.spyOn(notifications, "clearThrough");
    await request(app).delete("/api/notifications").set("Authorization", authorization).send({ throughId }).expect(400);
    expect(clear).not.toHaveBeenCalled();
  });

  it("清理超过 50 条的已读/未读记录，保留新提醒、他人通知和关联待办，重复请求幂等", async () => {
    const { app, notifications, authorization, userId } = await fixture();
    const created = await request(app).post("/api/personal-todos").set("Authorization", authorization)
      .send({ content: "不能因清空通知而删除", todo_date: "2026-09-10", quadrant: 1 }).expect(201);
    const todo = created.body.item;
    for (let i = 0; i < 80; i++) {
      const item = await notifications.create({ userId, title: "待办提醒", todoId: todo.id });
      if (i % 2 === 0) await notifications.markRead(userId, item.id);
    }
    const other = await notifications.create({ userId: userId + 1, title: "另一成员的提醒", todoId: todo.id });
    const before = await request(app).get("/api/notifications?limit=50").set("Authorization", authorization).expect(200);
    expect(before.body.items).toHaveLength(50);
    const throughId = before.body.items[0].id;
    const incoming = await notifications.create({ userId, title: "点击之后的新通知", todoId: todo.id });
    const cleared = await request(app).delete("/api/notifications").set("Authorization", authorization)
      .send({ throughId, userId: userId + 1 }).expect(200);
    expect(cleared.body).toMatchObject({ deletedCount: 80, unreadCount: 1, throughId });
    expect(await notifications.listRecent(userId)).toEqual([incoming]);
    expect(await notifications.listRecent(userId + 1)).toEqual([other]);
    const todoList = await request(app).get("/api/personal-todos?startDate=2026-09-10&endDate=2026-09-10")
      .set("Authorization", authorization).expect(200);
    expect(todoList.body.items).toEqual([todo]);
    const retry = await request(app).delete("/api/notifications").set("Authorization", authorization).send({ throughId }).expect(200);
    expect(retry.body).toMatchObject({ deletedCount: 0, unreadCount: 1 });
  });

  it("存储失败时不返回清理成功", async () => {
    const { app, notifications, authorization } = await fixture();
    vi.spyOn(notifications, "clearThrough").mockRejectedValueOnce(new Error("simulated failure"));
    await request(app).delete("/api/notifications").set("Authorization", authorization).send({ throughId: 1 }).expect(500);
  });

  it("MySQL 清理语句限定用户与边界，不操作待办表（模拟连接）", async () => {
    const pool = { query: vi.fn(async () => [{ affectedRows: 81 }]) };
    const store = new MySqlNotificationStore(pool);
    store.schemaReadyPromise = Promise.resolve();
    expect(await store.clearThrough(7, 100)).toBe(81);
    expect(pool.query).toHaveBeenCalledExactlyOnceWith(
      "DELETE FROM user_notifications WHERE user_id = :userId AND id <= :throughId", { userId: 7, throughId: 100 }
    );
  });
});
