import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { generateDynamicToken } from "../src/dynamicToken.js";
import { MemoryPersonalTodoWorkspaceStore } from "../src/personalTodoWorkspaceStore.js";
import {
  createSessionService,
  MemorySessionStore
} from "../src/sessionService.js";
import { hashPassword, MemoryUserStore } from "../src/userService.js";
import { MemoryRoleStore } from "../src/roleService.js";
import { MemoryLoginLogStore } from "../src/loginLogStore.js";
import crypto from "node:crypto";

function hashSHA256(password) {
  if (!password) return "";
  return crypto.createHash("sha256").update(password).digest("hex");
}

const TEST_MAMA_PASSWORD = hashSHA256("mamaSecretPassword");
const TEST_MAMA_PASSWORD_FIELDS = await hashPassword(TEST_MAMA_PASSWORD);

function mamaCredentials() {
  return {
    username: "MAMA",
    dynamicToken: generateDynamicToken(new Date()),
    password: TEST_MAMA_PASSWORD
  };
}

function createTestApp() {
  const store = new MemorySessionStore();
  const personalTodoStore = new MemoryPersonalTodoWorkspaceStore();
  const userStore = new MemoryUserStore({
    defaultSuperAdminPasswordFields: TEST_MAMA_PASSWORD_FIELDS
  });
  const roleStore = new MemoryRoleStore();
  const sessionService = createSessionService({
    store,
    idleMinutes: 10
  });

  return {
    app: createApp({
      sessionService,
      loginLogStore: new MemoryLoginLogStore(),
      userStore,
      roleStore,
      personalTodoStore
    }),
    store,
    personalTodoStore
  };
}

describe("personal todo api", () => {
  it("shares one row across calendar and list, protects retries, scope, revisions and reminder changes", async () => {
    const { app } = createTestApp();
    const api = "/api/personal-todos";
    await request(app).get(api + "/1").expect(401);
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const auth = { Authorization: "Bearer " + login.body.token };
    const board = (await request(app).get("/api/personal-todo-workspace").set(auth).expect(200)).body.workspace.id;
    const draft = { expectedWorkspaceId: board, requestId: crypto.randomUUID(), todo_date: "2028-02-29", content: "提交周报",
      remind_at: "2028-02-28 16:00:00", quadrant: null };
    const create = body => request(app).post(api).set(auth).send(body);
    await create({ ...draft, expectedWorkspaceId: board + 1 }).expect(409);
    await create({ ...draft, todo_date: "2027-02-29" }).expect(400);
    const item = (await create(draft).expect(201)).body.item;
    expect((await create(draft).expect(201)).body.item.id).toBe(item.id);
    await create({ ...draft, content: "另一条" }).expect(409);
    const url = api + "/" + item.id;
    const put = patch => request(app).put(url).set(auth).send({ expectedWorkspaceId: board, ...patch });
    await request(app).get(url).set(auth).query({ expectedWorkspaceId: board + 1 }).expect(409);
    await put({ todo_date: "2028-03-01", revision: 1 }).expect(400);
    await put({ expectedWorkspaceId: board + 1, revision: 1, completed: true }).expect(409);
    await put({ revision: 1, todo_date: "2028-03-01", remind_at: "2028-02-29 16:00:00" }).expect(200);
    await put({ revision: 1, completed: true }).expect(409);
    const moved = (await request(app).get(url).set(auth).expect(200)).body.item;
    expect(moved).toMatchObject({ id: item.id, revision: 2, todo_date: "2028-03-01", quadrant: null });
    expect((await put({ revision: 2, completed: true }).expect(200)).body.item.reminder_state).toBe("canceled");
    expect((await put({ revision: 3, completed: false }).expect(200)).body.item.reminder_state).toBe("canceled");
    const rows = (await request(app).get(api).set(auth).query({ startDate: "2028-02-29", endDate: "2028-03-01" })).body.items;
    expect(rows).toHaveLength(1);
    await request(app).delete(url).set(auth).query({ revision: 4 }).expect(200);
    await request(app).get(url).set(auth).expect(404);
    await create(draft).expect(409);
  });

  it("persists account view preferences and isolates shared board members", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/auth/me/todo-preferences").expect(401);
    await request(app).put("/api/auth/me/todo-preferences").send({ mode: "simple", quadrantLayout: "grid" }).expect(401);
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const auth = `Bearer ${login.body.token}`;
    const initial = await request(app).get("/api/auth/me/todo-preferences").set("Authorization", auth).expect(200);
    expect(initial.body.preferences).toBeNull();
    await request(app).put("/api/auth/me/todo-preferences").set("Authorization", auth)
      .send({ mode: "simple", quadrantLayout: "list", userId: 999 }).expect(200);
    await request(app).post("/api/users").set("Authorization", auth)
      .send({ username: "prefuser", displayName: "Preference", password: hashSHA256("secret123"), role: "user" }).expect(201);
    const other = await request(app).post("/api/auth/login").send({ username: "prefuser", password: hashSHA256("secret123") }).expect(200);
    const otherAuth = `Bearer ${other.body.token}`;
    const fresh = await request(app).get("/api/auth/me/todo-preferences").set("Authorization", otherAuth).expect(200);
    expect(fresh.body.preferences).toBeNull();
    await request(app).put("/api/auth/me/todo-preferences").set("Authorization", otherAuth)
      .send({ mode: "quadrant", quadrantLayout: "grid" }).expect(200);
    const secondLogin = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const restored = await request(app).get("/api/auth/me/todo-preferences")
      .set("Authorization", `Bearer ${secondLogin.body.token}`).expect(200);
    expect(restored.body.preferences).toEqual({ mode: "simple", quadrantLayout: "list" });
    for (const payload of [{}, { mode: "invalid", quadrantLayout: "grid" }, { mode: "simple", quadrantLayout: "bad" }]) {
      await request(app).put("/api/auth/me/todo-preferences").set("Authorization", auth).send(payload).expect(400);
    }
  });

  it("creates, classifies, edits and carries unclassified tasks without losing reminder or revision data", async () => {
    const { app } = createTestApp();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const auth = `Bearer ${login.body.token}`;
    const created = await request(app).post("/api/personal-todos").set("Authorization", auth)
      .send({ todo_date: "2026-11-16", quadrant: null, content: "清单任务", remind_at: "2026-11-16 12:30:00" }).expect(201);
    let item = created.body.item;
    expect(item.quadrant).toBeNull();
    const classify = await request(app).put(`/api/personal-todos/${item.id}`).set("Authorization", auth)
      .send({ quadrant: 4, revision: item.revision }).expect(200);
    item = classify.body.item;
    const edited = await request(app).put(`/api/personal-todos/${item.id}`).set("Authorization", auth)
      .send({ content: "编辑清单", revision: item.revision }).expect(200);
    expect(edited.body.item.quadrant).toBe(4);
    const cleared = await request(app).put(`/api/personal-todos/${item.id}`).set("Authorization", auth)
      .send({ quadrant: null, revision: edited.body.item.revision }).expect(200);
    expect(cleared.body.item.quadrant).toBeNull();
    await request(app).post("/api/personal-todos/carryover").set("Authorization", auth).send({ targetDate: "2026-11-17" }).expect(200);
    const list = await request(app).get("/api/personal-todos?startDate=2026-11-17&endDate=2026-11-17").set("Authorization", auth).expect(200);
    expect(list.body.items[0]).toMatchObject({ id: item.id, quadrant: null, todo_date: "2026-11-17", remind_at: "2026-11-17 12:30:00" });
    await request(app).delete(`/api/personal-todos/${item.id}?revision=${list.body.items[0].revision}`).set("Authorization", auth).expect(200);
  });

  it("ignores enabled local push configuration unless a test service is explicitly injected", async () => {
    const pair = crypto.createECDH("prime256v1");
    pair.generateKeys();
    vi.stubEnv("WEB_PUSH_ENABLED", "true");
    vi.stubEnv("WEB_PUSH_VAPID_PUBLIC_KEY", pair.getPublicKey().toString("base64url"));
    vi.stubEnv("WEB_PUSH_VAPID_PRIVATE_KEY", pair.getPrivateKey().toString("base64url"));
    vi.stubEnv("WEB_PUSH_CONTACT", "https://www.maflash.online");
    try {
      const { app } = createTestApp();
      const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
      const settings = await request(app).get("/api/notification-push")
        .set("Authorization", `Bearer ${login.body.token}`).expect(200);
      expect(settings.body.enabled).toBe(false);
      expect(settings.body.publicKey).toBe("");
    } finally { vi.unstubAllEnvs(); }
  });

  it("requires authentication", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/personal-todos").expect(401);
  });

  it("performs CRUD operations on personal todos", async () => {
    const { app } = createTestApp();

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    const created = await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({
        todo_date: "2026-08-18",
        quadrant: 2,
        content: "完成季度汇报"
      })
      .expect(201);
    expect(created.body.item.quadrant).toBe(2);
    expect(created.body.item.content).toBe("完成季度汇报");

    const id = created.body.item.id;

    const updated = await request(app)
      .put(`/api/personal-todos/${id}`)
      .set("Authorization", authorization)
      .send({ quadrant: 4, content: "完成季度汇报 PPT", completed: true })
      .expect(200);
    expect(updated.body.item.quadrant).toBe(4);
    expect(updated.body.item.completed).toBe(true);

    const list = await request(app)
      .get("/api/personal-todos?startDate=2026-08-01&endDate=2026-08-31")
      .set("Authorization", authorization)
      .expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].content).toBe("完成季度汇报 PPT");

    await request(app)
      .delete(`/api/personal-todos/${id}`)
      .set("Authorization", authorization)
      .expect(200);

    const afterDelete = await request(app)
      .get("/api/personal-todos?startDate=2026-08-01&endDate=2026-08-31")
      .set("Authorization", authorization)
      .expect(200);
    expect(afterDelete.body.items).toHaveLength(0);
  });

  it("rejects invalid payloads", async () => {
    const { app } = createTestApp();

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({ todo_date: "2026-08-18", quadrant: 9, content: "错误象限" })
      .expect(400);

    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({ todo_date: "2026-08-18", quadrant: 1, content: "" })
      .expect(400);

    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({ todo_date: "2026-08-18", quadrant: 1, content: "提醒时间非法", remind_at: "not-a-date" })
      .expect(400);
  });

  it("saves, clears and re-arms todo reminders", async () => {
    const { app } = createTestApp();

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    const created = await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({ todo_date: "2026-08-18", quadrant: 2, content: "带提醒的任务", remind_at: "2026-08-18T09:30" })
      .expect(201);
    expect(created.body.item.remind_at).toBe("2026-08-18 09:30:00");
    expect(created.body.item.reminder_state).toBe("pending");

    const id = created.body.item.id;

    const cleared = await request(app)
      .put(`/api/personal-todos/${id}`)
      .set("Authorization", authorization)
      .send({ remind_at: null, revision: created.body.item.revision })
      .expect(200);
    expect(cleared.body.item.remind_at).toBeNull();
    expect(cleared.body.item.reminder_state).toBe("none");

    const reArmed = await request(app)
      .put(`/api/personal-todos/${id}`)
      .set("Authorization", authorization)
      .send({ remind_at: "2026-08-18 10:00", revision: cleared.body.item.revision })
      .expect(200);
    expect(reArmed.body.item.remind_at).toBe("2026-08-18 10:00:00");
    expect(reArmed.body.item.reminder_state).toBe("pending");

    // 完成待办：未发出的提醒应转为 canceled。
    const completed = await request(app)
      .put(`/api/personal-todos/${id}`)
      .set("Authorization", authorization)
      .send({ completed: true, revision: reArmed.body.item.revision })
      .expect(200);
    expect(completed.body.item.reminder_state).toBe("canceled");
  });

  it("dispatches due reminders into notifications once", async () => {
    const { app } = createTestApp();

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    // 过去时间的提醒立即到期。
    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({ todo_date: "2026-08-18", quadrant: 2, content: "已到期的提醒", remind_at: "2000-01-01 08:00" })
      .expect(201);

    // 未到期的提醒不应产生通知。
    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({ todo_date: "2026-08-18", quadrant: 2, content: "未来的提醒", remind_at: "2999-01-01 08:00" })
      .expect(201);

    await app.locals.reminderScheduler.tick();

    const list = await request(app)
      .get("/api/notifications")
      .set("Authorization", authorization)
      .expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].body).toBe("已到期的提醒");
    expect(list.body.items[0].type).toBe("todo_reminder");
    expect(list.body.unreadCount).toBe(1);

    // 再次调度不重复发送。
    await app.locals.reminderScheduler.tick();
    const listAgain = await request(app)
      .get("/api/notifications")
      .set("Authorization", authorization)
      .expect(200);
    expect(listAgain.body.items).toHaveLength(1);

    // 标记已读。
    const notificationId = list.body.items[0].id;
    await request(app)
      .put(`/api/notifications/${notificationId}/read`)
      .set("Authorization", authorization)
      .expect(200);
    const afterRead = await request(app)
      .get("/api/notifications")
      .set("Authorization", authorization)
      .expect(200);
    expect(afterRead.body.unreadCount).toBe(0);

    // 全部已读幂等。
    await request(app)
      .put("/api/notifications/read-all")
      .set("Authorization", authorization)
      .expect(200);
  });

  it("requires authentication for notifications", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/notifications").expect(401);
  });

  it("does not carry over while listing and manually carries all incomplete todos from the previous day", async () => {
    const { app } = createTestApp();

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({
        todo_date: "2026-08-17",
        quadrant: 2,
        content: "顺延任务"
      })
      .expect(201);

    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({
        todo_date: "2026-08-17",
        quadrant: 1,
        content: "旧版不顺延任务",
        overflow_mode: "none"
      })
      .expect(201);

    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({
        todo_date: "2026-08-17",
        quadrant: 3,
        content: "已经完成的任务",
        completed: true,
        overflow_mode: "carryover"
      })
      .expect(201);

    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({
        todo_date: "2026-08-16",
        quadrant: 4,
        content: "更早的顺延任务",
        overflow_mode: "carryover"
      })
      .expect(201);

    const beforeManualCarryover = await request(app)
      .get("/api/personal-todos?startDate=2026-08-15&endDate=2026-08-19")
      .set("Authorization", authorization)
      .expect(200);

    expect(beforeManualCarryover.body.items.find((t) => t.content === "顺延任务").todo_date).toBe("2026-08-17");

    const carriedResult = await request(app)
      .post("/api/personal-todos/carryover")
      .set("Authorization", authorization)
      .send({ targetDate: "2026-08-18" })
      .expect(200);
    expect(carriedResult.body).toEqual({
      count: 2,
      sourceDate: "2026-08-17",
      targetDate: "2026-08-18"
    });

    const list = await request(app)
      .get("/api/personal-todos?startDate=2026-08-15&endDate=2026-08-19")
      .set("Authorization", authorization)
      .expect(200);

    const carried = list.body.items.find((t) => t.content === "顺延任务");
    const legacyNone = list.body.items.find((t) => t.content === "旧版不顺延任务");
    expect(carried.todo_date).toBe("2026-08-18");
    expect(carried.carryover_since).toBe("2026-08-17");
    expect(legacyNone.todo_date).toBe("2026-08-18");
    expect(legacyNone.carryover_since).toBe("2026-08-17");
    expect(list.body.items.find((t) => t.content === "已经完成的任务").todo_date).toBe("2026-08-17");
    expect(list.body.items.find((t) => t.content === "更早的顺延任务").todo_date).toBe("2026-08-16");

    const repeated = await request(app)
      .post("/api/personal-todos/carryover")
      .set("Authorization", authorization)
      .send({ targetDate: "2026-08-18" })
      .expect(200);
    expect(repeated.body.count).toBe(0);

    await request(app)
      .post("/api/personal-todos/carryover")
      .set("Authorization", authorization)
      .send({ targetDate: "not-a-date" })
      .expect(400);
  });

  it("lets MAMA configure one shared board, optionally migrate incomplete items, and revoke access", async () => {
    const { app, personalTodoStore } = createTestApp();
    const mamaLogin = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const mamaAuth = `Bearer ${mamaLogin.body.token}`;

    const createdUser = await request(app)
      .post("/api/users")
      .set("Authorization", mamaAuth)
      .send({
        username: "alice",
        displayName: "Alice",
        password: hashSHA256("secret123"),
        role: "user"
      })
      .expect(201);
    const aliceId = createdUser.body.item.id;
    const aliceLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "alice", password: hashSHA256("secret123") })
      .expect(200);
    const aliceAuth = `Bearer ${aliceLogin.body.token}`;

    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", aliceAuth)
      .send({ todo_date: "2026-08-20", quadrant: 2, content: "Alice 原有未完成" })
      .expect(201);
    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", aliceAuth)
      .send({ todo_date: "2026-08-19", quadrant: 4, content: "Alice 原有已完成", completed: true })
      .expect(201);
    const mamaCreated = await request(app)
      .post("/api/personal-todos")
      .set("Authorization", mamaAuth)
      .send({ todo_date: "2026-08-20", quadrant: 1, content: "MAMA 共享事项" })
      .expect(201);

    await request(app)
      .put(`/api/personal-todos/${mamaCreated.body.item.id}`)
      .set("Authorization", aliceAuth)
      .send({ content: "越权修改", revision: mamaCreated.body.item.revision })
      .expect(404);

    const sharing = await request(app)
      .get("/api/personal-todo-sharing")
      .set("Authorization", mamaAuth)
      .expect(200);
    expect(sharing.body.items.find((item) => item.userId === aliceId)).toMatchObject({
      shared: false,
      hasTodoAccess: true,
      incompletePersonalTodoCount: 1
    });

    await request(app)
      .get("/api/personal-todo-sharing")
      .set("Authorization", aliceAuth)
      .expect(403);
    await request(app)
      .put(`/api/personal-todo-sharing/${aliceId}`)
      .set("Authorization", aliceAuth)
      .send({ enabled: true })
      .expect(403);

    await request(app)
      .put(`/api/personal-todo-sharing/${aliceId}`)
      .set("Authorization", mamaAuth)
      .send({ enabled: true, migrateIncomplete: true })
      .expect(200)
      .expect((res) => {
        expect(res.body.item.shared).toBe(true);
        expect(res.body.item.migratedCount).toBe(1);
      });

    const aliceWorkspace = await request(app)
      .get("/api/personal-todo-workspace")
      .set("Authorization", aliceAuth)
      .expect(200);
    expect(aliceWorkspace.body.workspace).toMatchObject({ isShared: true, memberCount: 2 });

    const createdBob = await request(app)
      .post("/api/users")
      .set("Authorization", mamaAuth)
      .send({ username: "bob", displayName: "Bob", password: hashSHA256("secret123"), role: "user" })
      .expect(201);
    const bobLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "bob", password: hashSHA256("secret123") })
      .expect(200);
    const bobAuth = `Bearer ${bobLogin.body.token}`;
    await request(app)
      .put(`/api/personal-todo-sharing/${createdBob.body.item.id}`)
      .set("Authorization", mamaAuth)
      .send({ enabled: true })
      .expect(200);
    const bobWorkspace = await request(app)
      .get("/api/personal-todo-workspace")
      .set("Authorization", bobAuth)
      .expect(200);
    expect(bobWorkspace.body.workspace).toMatchObject({
      id: aliceWorkspace.body.workspace.id,
      isShared: true,
      memberCount: 3
    });

    const sharedList = await request(app)
      .get("/api/personal-todos?startDate=2026-08-01&endDate=2026-08-31")
      .set("Authorization", aliceAuth)
      .expect(200);
    expect(sharedList.body.items.map((item) => item.content).sort()).toEqual([
      "Alice 原有未完成",
      "MAMA 共享事项"
    ]);

    await request(app)
      .post("/api/personal-todos")
      .set("Authorization", aliceAuth)
      .send({ todo_date: "2026-08-21", quadrant: 3, content: "Alice 在共享板新建" })
      .expect(201);
    const mamaList = await request(app)
      .get("/api/personal-todos?startDate=2026-08-01&endDate=2026-08-31")
      .set("Authorization", mamaAuth)
      .expect(200);
    expect(mamaList.body.items.some((item) => item.content === "Alice 在共享板新建")).toBe(true);
    const bobList = await request(app)
      .get("/api/personal-todos?startDate=2026-08-01&endDate=2026-08-31")
      .set("Authorization", bobAuth)
      .expect(200);
    expect(bobList.body.items.some((item) => item.content === "Alice 在共享板新建")).toBe(true);
    expect(personalTodoStore.activityLogs.some((log) =>
      log.actorUserId === aliceId && log.action === "create"
    )).toBe(true);

    await request(app)
      .put(`/api/personal-todo-sharing/${aliceId}`)
      .set("Authorization", mamaAuth)
      .send({ enabled: false })
      .expect(200);
    const aliceAfterRevoke = await request(app)
      .get("/api/personal-todos?startDate=2026-08-01&endDate=2026-08-31")
      .set("Authorization", aliceAuth)
      .expect(200);
    expect(aliceAfterRevoke.body.items.map((item) => item.content)).toEqual(["Alice 原有已完成"]);
    const mamaAfterRevoke = await request(app)
      .get("/api/personal-todos?startDate=2026-08-01&endDate=2026-08-31")
      .set("Authorization", mamaAuth)
      .expect(200);
    expect(mamaAfterRevoke.body.items.some((item) => item.content === "Alice 在共享板新建")).toBe(true);
  });

  it("rejects stale shared todo revisions instead of silently overwriting", async () => {
    const { app } = createTestApp();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const authorization = `Bearer ${login.body.token}`;
    const created = await request(app)
      .post("/api/personal-todos")
      .set("Authorization", authorization)
      .send({ todo_date: "2026-08-22", quadrant: 1, content: "并发事项" })
      .expect(201);
    expect(created.body.item.revision).toBe(1);

    await request(app)
      .put(`/api/personal-todos/${created.body.item.id}`)
      .set("Authorization", authorization)
      .send({ content: "第一次修改", revision: 1 })
      .expect(200)
      .expect((res) => expect(res.body.item.revision).toBe(2));

    await request(app)
      .put(`/api/personal-todos/${created.body.item.id}`)
      .set("Authorization", authorization)
      .send({ content: "过期修改", revision: 1 })
      .expect(409);
  });

  it("requires the target user to have personal-todo menu access before MAMA can add them", async () => {
    const { app } = createTestApp();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const authorization = `Bearer ${login.body.token}`;
    await request(app)
      .post("/api/roles")
      .set("Authorization", authorization)
      .send({
        key: "without_todo",
        name: "无待办权限",
        description: "仅允许主页",
        status: "active",
        menuKeys: ["home"]
      })
      .expect(201);
    const user = await request(app)
      .post("/api/users")
      .set("Authorization", authorization)
      .send({
        username: "limited",
        displayName: "Limited",
        password: hashSHA256("secret123"),
        role: "without_todo"
      })
      .expect(201);
    await request(app)
      .put(`/api/personal-todo-sharing/${user.body.item.id}`)
      .set("Authorization", authorization)
      .send({ enabled: true })
      .expect(400)
      .expect((res) => expect(res.body.message).toContain("个人待办菜单权限"));
  });
});
