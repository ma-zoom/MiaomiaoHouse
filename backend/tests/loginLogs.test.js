import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { generateDynamicToken } from "../src/dynamicToken.js";
import { LoginAttemptLimiter } from "../src/loginAttemptLimiter.js";
import { MemoryLoginLogStore, normalizeLoginLogFilters } from "../src/loginLogStore.js";
import { createSessionService, MemorySessionStore } from "../src/sessionService.js";
import { hashPassword, MemoryUserStore } from "../src/userService.js";
import { MemoryRoleStore } from "../src/roleService.js";
import crypto from "node:crypto";

function hashSHA256(password) {
  return crypto.createHash("sha256").update(password).digest("hex");
}

const TEST_MAMA_PASSWORD = hashSHA256("mamaSecretPassword");
const TEST_MAMA_PASSWORD_FIELDS = await hashPassword(TEST_MAMA_PASSWORD);

function mamaCredentials(overrides = {}) {
  return {
    username: "MAMA",
    dynamicToken: generateDynamicToken(new Date()),
    password: TEST_MAMA_PASSWORD,
    ...overrides
  };
}

function createTestApp(options = {}) {
  const sessionStore = new MemorySessionStore();
  const loginLogStore = new MemoryLoginLogStore();
  const userStore = new MemoryUserStore({
    defaultSuperAdminPasswordFields: TEST_MAMA_PASSWORD_FIELDS
  });
  const sessionService = createSessionService({ store: sessionStore, idleMinutes: 10 });
  const loginAttemptLimiter =
    options.loginAttemptLimiter ??
    new LoginAttemptLimiter({ maxAttempts: 3, windowMinutes: 10, lockMinutes: 10 });

  return {
    app: createApp({
      sessionService,
      loginAttemptLimiter,
      loginLogStore,
      userStore,
      roleStore: new MemoryRoleStore()
    }),
    sessionStore,
    loginLogStore,
    userStore
  };
}

describe("login log store", () => {
  it("normalizes filters with defaults", () => {
    const filters = normalizeLoginLogFilters({
      username: "  mama ",
      status: "unknown",
      page: "0",
      pageSize: "999",
      startDate: "not-a-date"
    });

    expect(filters.username).toBe("mama");
    expect(filters.status).toBe("");
    expect(filters.page).toBe(1);
    expect(filters.pageSize).toBe(100);
    expect(filters.startDate).toBe("");
  });

  it("lists logs with filters, pagination and newest first", async () => {
    const store = new MemoryLoginLogStore();
    await store.create({ username: "MAMA", status: "success", ipAddress: "127.0.0.1" });
    await store.create({ username: "alice", status: "failed", ipAddress: "10.0.0.2" });
    await store.create({ username: "alice", status: "locked", ipAddress: "10.0.0.2" });

    const all = await store.list({ page: 1, pageSize: 10 });
    expect(all.total).toBe(3);
    expect(all.items.map((item) => item.status)).toEqual(["locked", "failed", "success"]);

    const failedOnly = await store.list({ status: "failed" });
    expect(failedOnly.total).toBe(1);
    expect(failedOnly.items[0].username).toBe("alice");

    const fuzzy = await store.list({ username: "mam" });
    expect(fuzzy.total).toBe(1);
    expect(fuzzy.items[0].username).toBe("MAMA");

    const paged = await store.list({ page: 2, pageSize: 2 });
    expect(paged.total).toBe(3);
    expect(paged.items.length).toBe(1);
    expect(paged.items[0].status).toBe("success");
  });

  it("cleans logs older than threshold", async () => {
    const store = new MemoryLoginLogStore();
    await store.create({ username: "old", status: "failed" });
    store.logs[0].createdAt = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
    await store.create({ username: "new", status: "success" });

    const removed = await store.cleanOlderThan(new Date(Date.now() - 90 * 24 * 60 * 60 * 1000));
    expect(removed).toBe(1);
    expect((await store.list({})).total).toBe(1);
  });
});

describe("login log api", () => {
  it("records success, failed and locked login attempts", async () => {
    const { app } = createTestApp();

    await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials({ password: "wrong-password" }))
      .set("User-Agent", "vitest-agent")
      .expect(401);

    await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials({ password: "wrong-password" }))
      .expect(401);

    // 第三次失败触发锁定（maxAttempts = 3）
    await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials({ password: "wrong-password" }))
      .expect(429);

    // 已锁定期间的再次尝试直接被拒
    await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials({ password: "wrong-password" }))
      .expect(429);

    // 原来源 IP 已被锁定，换一个来源 IP 模拟另一客户端正常登录
    const login = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.7")
      .set("User-Agent", "vitest-agent")
      .send(mamaCredentials())
      .expect(200);

    const auth = `Bearer ${login.body.token}`;
    const logs = await request(app)
      .get("/api/auth/login-logs")
      .set("Authorization", auth)
      .expect(200);

    const statuses = logs.body.items.map((item) => item.status);
    expect(statuses.filter((status) => status === "failed").length).toBe(3);
    expect(statuses.filter((status) => status === "locked").length).toBe(2);
    expect(statuses.filter((status) => status === "success").length).toBe(1);

    const successLog = logs.body.items.find((item) => item.status === "success");
    expect(successLog.username).toBe("MAMA");
    expect(successLog.userId).toBe(1);
    expect(successLog.userAgent).toBe("vitest-agent");
  });

  it("filters login logs by status and paginates", async () => {
    const { app, loginLogStore } = createTestApp();
    for (let i = 0; i < 5; i += 1) {
      await loginLogStore.create({ username: `user-${i}`, status: i % 2 === 0 ? "success" : "failed" });
    }

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const auth = `Bearer ${login.body.token}`;

    const failedPage = await request(app)
      .get("/api/auth/login-logs?status=failed&page=1&pageSize=2")
      .set("Authorization", auth)
      .expect(200);

    expect(failedPage.body.total).toBe(2);
    expect(failedPage.body.items.length).toBe(2);
    failedPage.body.items.forEach((item) => expect(item.status).toBe("failed"));

    const byUsername = await request(app)
      .get("/api/auth/login-logs?username=user-4")
      .set("Authorization", auth)
      .expect(200);
    expect(byUsername.body.total).toBe(1);
    expect(byUsername.body.items[0].username).toBe("user-4");
  });

  it("rejects login log access for non super admin", async () => {
    const { app } = createTestApp();
    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const auth = `Bearer ${login.body.token}`;

    await request(app)
      .post("/api/users")
      .set("Authorization", auth)
      .send({ username: "bob", displayName: "Bob", password: hashSHA256("bobPass123"), role: "user", status: "active" })
      .expect(201);

    const bobLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "bob", password: hashSHA256("bobPass123") })
      .expect(200);
    const bobAuth = `Bearer ${bobLogin.body.token}`;

    await request(app)
      .get("/api/auth/login-logs")
      .set("Authorization", bobAuth)
      .expect(403);

    await request(app)
      .get("/api/auth/online-users")
      .set("Authorization", bobAuth)
      .expect(403);

    await request(app)
      .get("/api/auth/login-logs")
      .expect(401);
  });
});

describe("online users api", () => {
  it("lists online users grouped by user and kicks their sessions", async () => {
    const { app } = createTestApp();
    const adminLogin = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const adminAuth = `Bearer ${adminLogin.body.token}`;

    await request(app)
      .post("/api/users")
      .set("Authorization", adminAuth)
      .send({ username: "carol", displayName: "Carol", password: hashSHA256("carolPass123"), role: "user", status: "active" })
      .expect(201);

    const carolLogin1 = await request(app)
      .post("/api/auth/login")
      .send({ username: "carol", password: hashSHA256("carolPass123") })
      .expect(200);
    const carolToken1 = carolLogin1.body.token;

    const carolLogin2 = await request(app)
      .post("/api/auth/login")
      .send({ username: "carol", password: hashSHA256("carolPass123") })
      .expect(200);
    const carolToken2 = carolLogin2.body.token;

    const online = await request(app)
      .get("/api/auth/online-users")
      .set("Authorization", adminAuth)
      .expect(200);

    expect(online.body.onlineUserCount).toBe(2);
    expect(online.body.totalSessions).toBe(3);

    const carolEntry = online.body.items.find((item) => item.username === "carol");
    expect(carolEntry.sessionCount).toBe(2);
    expect(carolEntry.displayName).toBe("Carol");
    expect(carolEntry.lastActiveAt).toBeTruthy();

    // carol 的会话仍然可用
    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${carolToken1}`)
      .expect(200);

    // 强制下线 carol
    const kick = await request(app)
      .post(`/api/auth/online-users/${carolEntry.userId}/kick`)
      .set("Authorization", adminAuth)
      .expect(200);
    expect(kick.body.success).toBe(true);
    expect(kick.body.username).toBe("carol");
    expect(kick.body.revokedCount).toBe(2);

    // carol 的两个会话都失效
    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${carolToken1}`)
      .expect(401);
    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${carolToken2}`)
      .expect(401);

    // 管理员不受影响
    const after = await request(app)
      .get("/api/auth/online-users")
      .set("Authorization", adminAuth)
      .expect(200);
    expect(after.body.onlineUserCount).toBe(1);
    expect(after.body.items[0].username).toBe("MAMA");

    // 踢不存在的用户返回 404
    await request(app)
      .post("/api/auth/online-users/99999/kick")
      .set("Authorization", adminAuth)
      .expect(404);
  });
});
