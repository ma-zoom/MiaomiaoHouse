import crypto from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { MemoryAccountingStore } from "../src/accountingStore.js";
import { generateDynamicToken } from "../src/dynamicToken.js";
import { MemoryLoginLogStore } from "../src/loginLogStore.js";
import { MemoryRoleStore } from "../src/roleService.js";
import { createSessionService, MemorySessionStore } from "../src/sessionService.js";
import { hashPassword, MemoryUserStore } from "../src/userService.js";

function hashSHA256(password) {
  return crypto.createHash("sha256").update(password).digest("hex");
}

const TEST_PASSWORD = hashSHA256("mamaSecretPassword");
const TEST_PASSWORD_FIELDS = await hashPassword(TEST_PASSWORD);

function credentials() {
  return {
    username: "MAMA",
    dynamicToken: generateDynamicToken(new Date()),
    password: TEST_PASSWORD
  };
}

function createTestApp() {
  const accountingStore = new MemoryAccountingStore();
  const userStore = new MemoryUserStore({
    defaultSuperAdminPasswordFields: TEST_PASSWORD_FIELDS
  });
  const roleStore = new MemoryRoleStore();
  const sessionService = createSessionService({
    store: new MemorySessionStore(),
    idleMinutes: 10
  });
  return {
    accountingStore,
    app: createApp({
      sessionService,
      loginLogStore: new MemoryLoginLogStore(),
      userStore,
      roleStore,
      accountingStore
    })
  };
}

async function login(app) {
  const response = await request(app)
    .post("/api/auth/login")
    .send(credentials())
    .expect(200);
  return `Bearer ${response.body.token}`;
}

describe("accounting api", () => {
  it("requires authentication", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/accounting/bootstrap").expect(401);
    await request(app).get("/api/accounting/transactions?date=2026-08-27").expect(401);
  });

  it("bootstraps defaults and performs the daily accounting CRUD flow", async () => {
    const { app } = createTestApp();
    const authorization = await login(app);
    const bootstrap = await request(app)
      .get("/api/accounting/bootstrap")
      .set("Authorization", authorization)
      .expect(200);

    expect(bootstrap.body.book.baseCurrency).toBe("CNY");
    expect(bootstrap.body.categories.length).toBeGreaterThanOrEqual(10);
    expect(bootstrap.body.categories).toContainEqual(expect.objectContaining({
      kind: "expense",
      name: "咖啡",
      icon: "Coffee"
    }));
    expect(bootstrap.body.accounts).toHaveLength(4);
    const expenseCategory = bootstrap.body.categories.find((item) => item.kind === "expense");
    const incomeCategory = bootstrap.body.categories.find((item) => item.kind === "income");
    const account = bootstrap.body.accounts[0];

    const expense = await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", authorization)
      .send({
        kind: "expense",
        amount: "28.5",
        transactionDate: "2026-08-27",
        transactionTime: "12:20",
        categoryId: expenseCategory.id,
        accountId: account.id,
        note: "午餐",
        clientRequestId: "expense-request-0001"
      })
      .expect(201);
    expect(expense.body.item.amount).toBe("28.50");
    expect(expense.body.item.revision).toBe(1);

    await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", authorization)
      .send({
        kind: "income",
        amount: "100.00",
        transactionDate: "2026-08-27",
        transactionTime: "09:00",
        categoryId: incomeCategory.id,
        accountId: account.id,
        note: "奖金",
        clientRequestId: "income-request-0001"
      })
      .expect(201);

    const day = await request(app)
      .get("/api/accounting/transactions?date=2026-08-27")
      .set("Authorization", authorization)
      .expect(200);
    expect(day.body.items).toHaveLength(2);
    expect(day.body.summary).toEqual({
      expense: "28.50",
      income: "100.00",
      net: "71.50",
      count: 2
    });

    const updated = await request(app)
      .put(`/api/accounting/transactions/${expense.body.item.id}`)
      .set("Authorization", authorization)
      .send({ amount: "30", note: "午餐加饮料", revision: 1 })
      .expect(200);
    expect(updated.body.item.amount).toBe("30.00");
    expect(updated.body.item.revision).toBe(2);

    const calendar = await request(app)
      .get("/api/accounting/calendar?month=2026-08")
      .set("Authorization", authorization)
      .expect(200);
    expect(calendar.body.days).toHaveLength(1);
    expect(calendar.body.days[0]).toMatchObject({
      date: "2026-08-27",
      expense: "30.00",
      income: "100.00",
      count: 2
    });

    await request(app)
      .delete(`/api/accounting/transactions/${expense.body.item.id}?revision=2`)
      .set("Authorization", authorization)
      .expect(200);

    const afterDelete = await request(app)
      .get("/api/accounting/transactions?date=2026-08-27")
      .set("Authorization", authorization)
      .expect(200);
    expect(afterDelete.body.items).toHaveLength(1);
    expect(afterDelete.body.summary.expense).toBe("0.00");
  });

  it("deduplicates creates and rejects stale revisions", async () => {
    const { app } = createTestApp();
    const authorization = await login(app);
    const bootstrap = await request(app)
      .get("/api/accounting/bootstrap")
      .set("Authorization", authorization)
      .expect(200);
    const category = bootstrap.body.categories.find((item) => item.kind === "expense");
    const payload = {
      kind: "expense",
      amount: "9.90",
      transactionDate: "2026-08-28",
      transactionTime: "18:30",
      categoryId: category.id,
      clientRequestId: "dedupe-request-0001"
    };

    const first = await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", authorization)
      .send(payload)
      .expect(201);
    const duplicate = await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", authorization)
      .send(payload)
      .expect(201);
    expect(duplicate.body.item.id).toBe(first.body.item.id);

    await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", authorization)
      .send({ ...payload, amount: "19.90" })
      .expect(409);

    await request(app)
      .put(`/api/accounting/transactions/${first.body.item.id}`)
      .set("Authorization", authorization)
      .send({ note: "第一次修改", revision: 1 })
      .expect(200);
    await request(app)
      .put(`/api/accounting/transactions/${first.body.item.id}`)
      .set("Authorization", authorization)
      .send({ note: "过期修改", revision: 1 })
      .expect(409);
  });

  it("validates money, dates and category ownership rules", async () => {
    const { app } = createTestApp();
    const authorization = await login(app);
    const bootstrap = await request(app)
      .get("/api/accounting/bootstrap")
      .set("Authorization", authorization)
      .expect(200);
    const incomeCategory = bootstrap.body.categories.find((item) => item.kind === "income");

    await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", authorization)
      .send({
        kind: "expense",
        amount: "0",
        transactionDate: "2026-02-30",
        transactionTime: "25:00",
        categoryId: incomeCategory.id,
        clientRequestId: "invalid-request-0001"
      })
      .expect(400);

    await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", authorization)
      .send({
        kind: "expense",
        amount: "10.00",
        transactionDate: "2026-08-27",
        transactionTime: "12:00",
        categoryId: incomeCategory.id,
        clientRequestId: "invalid-request-0002"
      })
      .expect(400);
  });

  it("requires the accounting menu permission", async () => {
    const { app } = createTestApp();
    const authorization = await login(app);
    await request(app)
      .post("/api/roles")
      .set("Authorization", authorization)
      .send({
        key: "without_accounting",
        name: "无记账权限",
        description: "仅允许主页",
        status: "active",
        menuKeys: ["home"]
      })
      .expect(201);
    const password = hashSHA256("limitedSecret123");
    const createdUser = await request(app)
      .post("/api/users")
      .set("Authorization", authorization)
      .send({
        username: "limited_accounting",
        displayName: "Limited Accounting",
        password,
        role: "without_accounting"
      })
      .expect(201);
    const limitedLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "limited_accounting", password })
      .expect(200);
    await request(app)
      .get("/api/accounting/bootstrap")
      .set("Authorization", `Bearer ${limitedLogin.body.token}`)
      .expect(403);
    await request(app)
      .put(`/api/accounting-sharing/${createdUser.body.item.id}`)
      .set("Authorization", authorization)
      .send({ enabled: true })
      .expect(400)
      .expect((res) => expect(res.body.message).toContain("日常记账菜单权限"));
  });

  it("keeps different users' books isolated at the store boundary", async () => {
    const store = new MemoryAccountingStore();
    const alice = { id: 11, username: "alice", displayName: "Alice" };
    const bob = { id: 12, username: "bob", displayName: "Bob" };
    const aliceBootstrap = await store.bootstrap(alice);
    await store.create(alice, {
      kind: "expense",
      amount: "12.00",
      transactionDate: "2026-08-27",
      transactionTime: "08:00",
      categoryId: aliceBootstrap.categories.find((item) => item.kind === "expense").id,
      accountId: aliceBootstrap.accounts[0].id,
      clientRequestId: "alice-request-0001"
    });
    const bobDay = await store.listDay(bob, "2026-08-27");
    expect(bobDay.items).toHaveLength(0);
    expect(bobDay.summary.expense).toBe("0.00");
  });

  it("lets MAMA share one accounting book and preserves the member's personal book on revoke", async () => {
    const { app, accountingStore } = createTestApp();
    const mamaAuth = await login(app);
    const mamaBootstrap = await request(app)
      .get("/api/accounting/bootstrap")
      .set("Authorization", mamaAuth)
      .expect(200);
    const mamaCategory = mamaBootstrap.body.categories.find((item) => item.kind === "expense");
    const mamaTransaction = await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", mamaAuth)
      .send({
        kind: "expense",
        amount: "20.00",
        transactionDate: "2026-08-30",
        transactionTime: "09:00",
        categoryId: mamaCategory.id,
        clientRequestId: "mama-shared-request-0001",
        note: "MAMA 共同账单"
      })
      .expect(201);

    const password = hashSHA256("aliceSecret123");
    const createdUser = await request(app)
      .post("/api/users")
      .set("Authorization", mamaAuth)
      .send({ username: "alice", displayName: "Alice", password, role: "user" })
      .expect(201);
    const aliceId = createdUser.body.item.id;
    const aliceLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "alice", password })
      .expect(200);
    const aliceAuth = `Bearer ${aliceLogin.body.token}`;
    const alicePersonalBootstrap = await request(app)
      .get("/api/accounting/bootstrap")
      .set("Authorization", aliceAuth)
      .expect(200);
    const aliceCategory = alicePersonalBootstrap.body.categories.find((item) => item.kind === "expense");
    await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", aliceAuth)
      .send({
        kind: "expense",
        amount: "8.00",
        transactionDate: "2026-08-30",
        transactionTime: "08:00",
        categoryId: aliceCategory.id,
        clientRequestId: "alice-private-request-0001",
        note: "Alice 原个人账单"
      })
      .expect(201);

    await request(app)
      .put(`/api/accounting/transactions/${mamaTransaction.body.item.id}`)
      .set("Authorization", aliceAuth)
      .send({ note: "越权修改", revision: 1 })
      .expect(404);
    await request(app).get("/api/accounting-sharing").set("Authorization", aliceAuth).expect(403);

    const sharing = await request(app)
      .get("/api/accounting-sharing")
      .set("Authorization", mamaAuth)
      .expect(200);
    expect(sharing.body.items.find((item) => item.userId === aliceId)).toMatchObject({
      shared: false,
      hasAccountingAccess: true
    });
    await request(app)
      .put(`/api/accounting-sharing/${aliceId}`)
      .set("Authorization", mamaAuth)
      .send({ enabled: true })
      .expect(200);

    const aliceSharedBootstrap = await request(app)
      .get("/api/accounting/bootstrap")
      .set("Authorization", aliceAuth)
      .expect(200);
    expect(aliceSharedBootstrap.body.book).toMatchObject({
      id: mamaBootstrap.body.book.id,
      isShared: true,
      memberCount: 2,
      memberRole: "editor"
    });
    const aliceSharedDay = await request(app)
      .get("/api/accounting/transactions?date=2026-08-30")
      .set("Authorization", aliceAuth)
      .expect(200);
    expect(aliceSharedDay.body.items.map((item) => item.note)).toEqual(["MAMA 共同账单"]);

    const aliceSharedCategory = aliceSharedBootstrap.body.categories.find((item) => item.kind === "expense");
    const sharedCreated = await request(app)
      .post("/api/accounting/transactions")
      .set("Authorization", aliceAuth)
      .send({
        kind: "expense",
        amount: "12.00",
        transactionDate: "2026-08-30",
        transactionTime: "10:00",
        categoryId: aliceSharedCategory.id,
        clientRequestId: "alice-shared-request-0001",
        note: "Alice 共同账单"
      })
      .expect(201);
    expect(sharedCreated.body.item.created_by_user_id).toBe(aliceId);
    expect(sharedCreated.body.item.created_by_display_name).toBe("Alice");
    const mamaSharedDay = await request(app)
      .get("/api/accounting/transactions?date=2026-08-30")
      .set("Authorization", mamaAuth)
      .expect(200);
    expect(mamaSharedDay.body.items.map((item) => item.note).sort()).toEqual([
      "Alice 共同账单",
      "MAMA 共同账单"
    ]);
    expect(accountingStore.activityLogs.some((log) =>
      log.action === "create" && log.actorUserId === aliceId
    )).toBe(true);

    await request(app)
      .put(`/api/accounting-sharing/${aliceId}`)
      .set("Authorization", mamaAuth)
      .send({ enabled: false })
      .expect(200);
    const aliceAfterRevoke = await request(app)
      .get("/api/accounting/transactions?date=2026-08-30")
      .set("Authorization", aliceAuth)
      .expect(200);
    expect(aliceAfterRevoke.body.items.map((item) => item.note)).toEqual(["Alice 原个人账单"]);
    const mamaAfterRevoke = await request(app)
      .get("/api/accounting/transactions?date=2026-08-30")
      .set("Authorization", mamaAuth)
      .expect(200);
    expect(mamaAfterRevoke.body.items.some((item) => item.note === "Alice 共同账单")).toBe(true);
  });
});
