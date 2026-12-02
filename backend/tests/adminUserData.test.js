import crypto from "node:crypto";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { normalizeAdminUserDataQuery } from "../src/adminUserDataStore.js";
import { generateDynamicToken } from "../src/dynamicToken.js";
import { MemoryLoginLogStore } from "../src/loginLogStore.js";
import { MemoryRoleStore } from "../src/roleService.js";
import { createSessionService, MemorySessionStore } from "../src/sessionService.js";
import { hashPassword, MemoryUserStore } from "../src/userService.js";

function hashSHA256(password) {
  return crypto.createHash("sha256").update(password).digest("hex");
}

const MAMA_PASSWORD = hashSHA256("mamaSecretPassword");
const MAMA_PASSWORD_FIELDS = await hashPassword(MAMA_PASSWORD);

function createTestApp(adminUserDataStore) {
  const userStore = new MemoryUserStore({ defaultSuperAdminPasswordFields: MAMA_PASSWORD_FIELDS });
  const roleStore = new MemoryRoleStore();
  const sessionService = createSessionService({ store: new MemorySessionStore(), idleMinutes: 10 });
  const personalTodoStore = { ensureSchema: vi.fn(async () => undefined) };
  const accountingStore = { ensureSchema: vi.fn(async () => undefined) };
  const inertStore = {};
  return {
    app: createApp({
      sessionService,
      loginLogStore: new MemoryLoginLogStore(),
      userStore,
      roleStore,
      holidayOverrideStore: inertStore,
      docScheduleStore: inertStore,
      personalTodoStore,
      accountingStore,
      adminUserDataStore,
      foodRecipeStore: inertStore,
      stockWatchlistStore: inertStore,
      docLinkStore: inertStore,
      commandLibraryStore: inertStore,
      minesweeperStore: inertStore,
      reactionTestStore: inertStore,
      game2048Store: inertStore,
      slidingPuzzleStore: inertStore,
      memoryMatchStore: inertStore,
      lightsOutStore: inertStore,
      tetrisStore: inertStore,
      sudokuStore: inertStore,
      desktopAppService: inertStore
    }),
    personalTodoStore,
    accountingStore
  };
}

async function loginMama(app) {
  const response = await request(app).post("/api/auth/login").send({
    username: "MAMA",
    dynamicToken: generateDynamicToken(new Date()),
    password: MAMA_PASSWORD
  }).expect(200);
  return `Bearer ${response.body.token}`;
}

describe("admin user data", () => {
  it("normalizes type, date range and pagination safely", () => {
    expect(normalizeAdminUserDataQuery({}, new Date(2026, 7, 27, 12))).toEqual({
      type: "overview",
      userId: null,
      startDate: "2026-07-29",
      endDate: "2026-08-27",
      page: 1,
      pageSize: 30
    });
    expect(() => normalizeAdminUserDataQuery({ type: "unknown" })).toThrow("数据类型不正确");
    expect(() => normalizeAdminUserDataQuery({ startDate: "2026-09-01", endDate: "2026-08-01" }))
      .toThrow("开始日期不能晚于结束日期");
    expect(() => normalizeAdminUserDataQuery({ pageSize: "101" })).toThrow("每页条数需为 1-100");
  });

  it("allows only the super admin to use the read-only query", async () => {
    const adminUserDataStore = {
      query: vi.fn(async () => ({
        items: [{ id: "daily-1", userId: 2, content: "只读日报" }],
        pagination: { page: 2, pageSize: 20, total: 21, totalPages: 2, hasPrevious: true, hasNext: false }
      }))
    };
    const { app, personalTodoStore, accountingStore } = createTestApp(adminUserDataStore);

    await request(app).get("/api/admin/user-data").expect(401);

    const adminAuth = await loginMama(app);
    await request(app)
      .get("/api/admin/user-data?type=daily&userId=2&startDate=2026-08-01&endDate=2026-08-27&page=2&pageSize=20")
      .set("Authorization", adminAuth)
      .expect(200)
      .expect((response) => {
        expect(response.body.type).toBe("daily");
        expect(response.body.filters).toEqual({ userId: 2, startDate: "2026-08-01", endDate: "2026-08-27" });
        expect(response.body.items[0].content).toBe("只读日报");
      });

    expect(adminUserDataStore.query).toHaveBeenCalledWith({
      type: "daily", userId: 2, startDate: "2026-08-01", endDate: "2026-08-27", page: 2, pageSize: 20
    });
    expect(personalTodoStore.ensureSchema).toHaveBeenCalledOnce();
    expect(accountingStore.ensureSchema).toHaveBeenCalledOnce();

    await request(app)
      .get("/api/admin/user-data?startDate=bad-date")
      .set("Authorization", adminAuth)
      .expect(400);

    await request(app)
      .post("/api/users")
      .set("Authorization", adminAuth)
      .send({ username: "viewer", displayName: "Viewer", password: hashSHA256("secret123"), role: "user" })
      .expect(201);
    const userLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "viewer", password: hashSHA256("secret123") })
      .expect(200);
    await request(app)
      .get("/api/admin/user-data")
      .set("Authorization", `Bearer ${userLogin.body.token}`)
      .expect(403);
  });
});
