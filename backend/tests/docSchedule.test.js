import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { generateDynamicToken } from "../src/dynamicToken.js";
import { MemoryDocScheduleStore } from "../src/docScheduleStore.js";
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
  const docScheduleStore = new MemoryDocScheduleStore();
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
      docScheduleStore
    }),
    store,
    docScheduleStore
  };
}

describe("doc schedule api", () => {
  it("requires authentication", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/doc-schedule/blocks").expect(401);
    await request(app).get("/api/doc-schedule/calendar?month=2026-11").expect(401);
    await request(app).get("/api/doc-schedule/category-meta").expect(401);
    await request(app).put("/api/doc-schedule/category-meta").send({}).expect(401);
    await request(app).post("/api/doc-schedule/categories/change").send({}).expect(401);
    await request(app).post("/api/doc-schedule/categories/transfer-weekly").send({}).expect(401);
  });

  it("performs CRUD operations on doc schedule blocks", async () => {
    const { app, docScheduleStore } = createTestApp();

    // 1. 登录
    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    // 2. 创建一个块
    const blockData = {
      schedule_date: "2026-06-15",
      block_type: "todo",
      content: "开发流式日程",
      completed: false,
      parent_category: "工作",
      category: "会议",
      sequence: 1
    };

    const createRes = await request(app)
      .post("/api/doc-schedule/blocks")
      .set("Authorization", authorization)
      .send(blockData)
      .expect(200);

    expect(createRes.body.item).toMatchObject({
      block_type: "todo",
      content: "开发流式日程",
      completed: false,
      parent_category: "工作",
      category: "会议",
      sequence: 1,
      schedule_date: "2026-06-15"
    });
    expect(createRes.body.item.id).toBeTruthy();

    const createdId = createRes.body.item.id;

    // 3. 获取列表
    const listRes = await request(app)
      .get("/api/doc-schedule/blocks?startDate=2026-06-01&endDate=2026-06-20")
      .set("Authorization", authorization)
      .expect(200);

    expect(listRes.body.items).toHaveLength(1);
    expect(listRes.body.items[0].id).toBe(createdId);
    expect(listRes.body.items[0].parent_category).toBe("工作");

    // 4. 更新该块
    const updateRes = await request(app)
      .put(`/api/doc-schedule/blocks/${createdId}`)
      .set("Authorization", authorization)
      .send({
        schedule_date: "2026-06-15",
        block_type: "todo",
        content: "开发流式日程 - 已完成",
        completed: true,
        parent_category: "个人",
        category: "会议",
        sequence: 1
      })
      .expect(200);

    expect(updateRes.body.item).toMatchObject({
      content: "开发流式日程 - 已完成",
      completed: true,
      parent_category: "个人"
    });

    // 5. 批量重排
    await request(app)
      .put("/api/doc-schedule/blocks/reorder")
      .set("Authorization", authorization)
      .send({
        blocks: [
          { id: createdId, sequence: 5, schedule_date: "2026-06-15" }
        ]
      })
      .expect(200);

    const listRes2 = await request(app)
      .get("/api/doc-schedule/blocks?startDate=2026-06-01&endDate=2026-06-20")
      .set("Authorization", authorization)
      .expect(200);

    expect(listRes2.body.items[0].sequence).toBe(5);

    // 6. 删除块 (非空块 -> 软删除)
    await request(app)
      .delete(`/api/doc-schedule/blocks/${createdId}`)
      .set("Authorization", authorization)
      .expect(200);

    const listRes3 = await request(app)
      .get("/api/doc-schedule/blocks?startDate=2026-06-01&endDate=2026-06-20")
      .set("Authorization", authorization)
      .expect(200);

    expect(listRes3.body.items).toHaveLength(0);

    // 内存桩中该软删除行依然保留，但被标记为 is_deleted = true
    const rawBlock = docScheduleStore.blocks.get(createdId);
    expect(rawBlock).toBeDefined();
    expect(rawBlock.is_deleted).toBe(true);

    // 7. 新建空常规行 -> 应硬删除
    const emptyId = "test-empty-row-id";
    await docScheduleStore.create({
      id: emptyId,
      schedule_date: "2026-06-15",
      block_type: "text",
      content: "",
      completed: false,
      sequence: 10
    });
    
    expect(docScheduleStore.blocks.get(emptyId)).toBeDefined();

    await request(app)
      .delete(`/api/doc-schedule/blocks/${emptyId}`)
      .set("Authorization", authorization)
      .expect(200);

    // 验证空行是否被物理抹除
    expect(docScheduleStore.blocks.get(emptyId)).toBeUndefined();
  });

  it("paginates doc schedule blocks by unique dates", async () => {
    const { app } = createTestApp();

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    const blocks = [
      { schedule_date: "2026-06-30", content: "date-a-1", sequence: 1 },
      { schedule_date: "2026-06-30", content: "date-a-2", sequence: 2 },
      { schedule_date: "2026-06-29", content: "date-b-1", sequence: 1 },
      { schedule_date: "2026-06-28", content: "date-c-1", sequence: 1 },
      { schedule_date: "2099-12-31", content: "private", sequence: 1 },
      { schedule_date: "5026-06-30", content: "weekly-plan", sequence: 1 }
    ];

    for (const block of blocks) {
      await request(app)
        .post("/api/doc-schedule/blocks")
        .set("Authorization", authorization)
        .send({
          ...block,
          block_type: "text",
          completed: false
        })
        .expect(200);
    }

    const pageOne = await request(app)
      .get("/api/doc-schedule/blocks?page=1&pageSize=2")
      .set("Authorization", authorization)
      .expect(200);

    expect(pageOne.body.pagination).toMatchObject({
      page: 1,
      pageSize: 2,
      totalDates: 3,
      totalPages: 2,
      hasPrevPage: false,
      hasNextPage: true
    });
    expect(pageOne.body.items.map((item) => item.schedule_date)).toEqual([
      "2026-06-30",
      "2026-06-30",
      "2026-06-29"
    ]);

    const pageTwo = await request(app)
      .get("/api/doc-schedule/blocks?page=2&pageSize=2")
      .set("Authorization", authorization)
      .expect(200);

    expect(pageTwo.body.pagination).toMatchObject({
      page: 2,
      pageSize: 2,
      totalDates: 3,
      totalPages: 2,
      hasPrevPage: true,
      hasNextPage: false
    });
    expect(pageTwo.body.items.map((item) => item.schedule_date)).toEqual([
      "2026-06-28"
    ]);

    await request(app)
      .get("/api/doc-schedule/blocks?page=abc&pageSize=2")
      .set("Authorization", authorization)
      .expect(400);
  });

  it("stores weekly reports by type and period, and lists their history separately", async () => {
    const { app } = createTestApp();
    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    await request(app)
      .post("/api/doc-schedule/blocks")
      .set("Authorization", authorization)
      .send({
        schedule_date: "7026-06-29",
        record_type: "weekly",
        period_start: "2026-06-29",
        block_type: "todo",
        content: "weekly task",
        completed: false,
        sequence: 1
      })
      .expect(200);

    const weeklyBlocks = await request(app)
      .get("/api/doc-schedule/blocks?recordType=weekly&periodStart=2026-06-29")
      .set("Authorization", authorization)
      .expect(200);
    expect(weeklyBlocks.body.items).toHaveLength(1);
    expect(weeklyBlocks.body.items[0]).toMatchObject({
      record_type: "weekly",
      period_start: "2026-06-29"
    });

    const history = await request(app)
      .get("/api/doc-schedule/weekly-reports")
      .set("Authorization", authorization)
      .expect(200);
    expect(history.body.items).toEqual([
      expect.objectContaining({ period_start: "2026-06-29", blockCount: 1 })
    ]);

    const dailyPage = await request(app)
      .get("/api/doc-schedule/blocks?page=1&pageSize=5")
      .set("Authorization", authorization)
      .expect(200);
    expect(dailyPage.body.pagination.totalDates).toBe(0);
  });

  it("moves one record daily to weekly and back through the API with its ID and details intact", async () => {
    const { app } = createTestApp();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const authorization = `Bearer ${login.body.token}`;
    const details = {
      block_type: "todo", content: "移动内容\n保留换行", completed: true,
      parent_category: "研发", category: "发布", todo_time: "16:30", sequence: 1000
    };
    const created = await request(app).post("/api/doc-schedule/blocks")
      .set("Authorization", authorization)
      .send({ ...details, schedule_date: "2026-09-02", record_type: "daily" }).expect(200);
    const id = created.body.item.id;
    const weekly = { record_type: "weekly", period_start: "2026-08-31", schedule_date: "7026-08-31" };
    const moved = await request(app).put(`/api/doc-schedule/blocks/${id}`)
      .set("Authorization", authorization).send({ ...details, ...weekly }).expect(200);
    expect(moved.body.item).toMatchObject({ id, ...details, ...weekly });
    const dailyPage = await request(app).get("/api/doc-schedule/blocks?page=1&pageSize=5")
      .set("Authorization", authorization).expect(200);
    expect(dailyPage.body.items).toHaveLength(0);
    expect(dailyPage.body.pagination.totalDates).toBe(0);
    const weeklyList = await request(app).get("/api/doc-schedule/blocks?recordType=weekly&periodStart=2026-08-31")
      .set("Authorization", authorization).expect(200);
    expect(weeklyList.body.items).toEqual([expect.objectContaining({ id, ...details, ...weekly })]);
    const restored = await request(app).put(`/api/doc-schedule/blocks/${id}`)
      .set("Authorization", authorization)
      .send({ ...details, schedule_date: "2026-09-02", record_type: "daily", period_start: null }).expect(200);
    expect(restored.body.item).toMatchObject({ id, ...details, schedule_date: "2026-09-02", record_type: "daily", period_start: null });
    const history = await request(app).get("/api/doc-schedule/weekly-reports")
      .set("Authorization", authorization).expect(200);
    expect(history.body.items).toHaveLength(0);
    const range = await request(app).get("/api/doc-schedule/date-range")
      .set("Authorization", authorization).expect(200);
    expect(range.body).toEqual({ firstDate: "2026-09-02", lastDate: "2026-09-02" });
  });

  it("returns the daily date range independently of pagination, excluding private and weekly records", async () => {
    const { app } = createTestApp();

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    const blocks = [
      { schedule_date: "2026-06-30", block_type: "text", content: "日报文本", completed: false, sequence: 1 },
      { schedule_date: "2026-06-30", block_type: "todo", content: "完成事项", completed: true, sequence: 2 },
      { schedule_date: "2026-06-29", block_type: "todo", content: "未完成事项", completed: false, sequence: 1 },
      { schedule_date: "2026-06-28", block_type: "text", content: "另一条日报", completed: false, sequence: 1 },
      { schedule_date: "2099-12-31", block_type: "todo", content: "私有待办", completed: false, sequence: 1 },
      { schedule_date: "2099-12-31", block_type: "todo", content: "", completed: false, sequence: 2 },
      { schedule_date: "5026-06-30", block_type: "todo", content: "本周计划", completed: false, sequence: 1 }
    ];

    for (const block of blocks) {
      await request(app)
        .post("/api/doc-schedule/blocks")
        .set("Authorization", authorization)
        .send(block)
        .expect(200);
    }

    const pageOne = await request(app)
      .get("/api/doc-schedule/blocks?page=1&pageSize=1")
      .set("Authorization", authorization)
      .expect(200);

    expect(pageOne.body.pagination).toMatchObject({
      totalDates: 3,
      pageSize: 1
    });
    expect([...new Set(pageOne.body.items.map((item) => item.schedule_date))]).toEqual(["2026-06-30"]);

    const rangeRes = await request(app)
      .get("/api/doc-schedule/date-range")
      .set("Authorization", authorization)
      .expect(200);

    expect(rangeRes.body).toEqual({ firstDate: "2026-06-28", lastDate: "2026-06-30" });
    await request(app).get("/api/doc-schedule/stats").set("Authorization", authorization).expect(404);
  });

  it("isolates doc schedule blocks by authenticated user", async () => {
    const { app } = createTestApp();

    const adminLogin = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const adminAuth = `Bearer ${adminLogin.body.token}`;

    await request(app)
      .post("/api/users")
      .set("Authorization", adminAuth)
      .send({
        username: "dailyuser",
        displayName: "Daily User",
        password: hashSHA256("secret123"),
        role: "user"
      })
      .expect(201);

    const userLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "dailyuser", password: hashSHA256("secret123") })
      .expect(200);
    const userAuth = `Bearer ${userLogin.body.token}`;

    const adminBlock = await request(app)
      .post("/api/doc-schedule/blocks")
      .set("Authorization", adminAuth)
      .send({
        schedule_date: "2026-06-26",
        block_type: "todo",
        content: "管理员日报",
        completed: false,
        sequence: 1
      })
      .expect(200);

    const userBlock = await request(app)
      .post("/api/doc-schedule/blocks")
      .set("Authorization", userAuth)
      .send({
        schedule_date: "2026-06-26",
        block_type: "todo",
        content: "普通用户日报",
        completed: false,
        sequence: 1
      })
      .expect(200);

    await request(app)
      .get("/api/doc-schedule/blocks?startDate=2026-06-26&endDate=2026-06-26")
      .set("Authorization", adminAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toHaveLength(1);
        expect(res.body.items[0].id).toBe(adminBlock.body.item.id);
        expect(res.body.items[0].content).toBe("管理员日报");
      });

    await request(app)
      .get("/api/doc-schedule/blocks?startDate=2026-06-26&endDate=2026-06-26")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toHaveLength(1);
        expect(res.body.items[0].id).toBe(userBlock.body.item.id);
        expect(res.body.items[0].content).toBe("普通用户日报");
      });

    await request(app)
      .put(`/api/doc-schedule/blocks/${adminBlock.body.item.id}`)
      .set("Authorization", userAuth)
      .send({
        schedule_date: "2026-06-26",
        block_type: "todo",
        content: "越权修改",
        completed: true,
        sequence: 2
      })
      .expect(404);

    await request(app)
      .put(`/api/doc-schedule/blocks/${adminBlock.body.item.id}`)
      .set("Authorization", userAuth)
      .send({
        schedule_date: "7026-08-31", record_type: "weekly", period_start: "2026-08-31",
        block_type: "todo", content: "越权移动", completed: false, sequence: 1000
      })
      .expect(404);

    await request(app)
      .delete(`/api/doc-schedule/blocks/${adminBlock.body.item.id}`)
      .set("Authorization", userAuth)
      .expect(404);

    await request(app)
      .get("/api/doc-schedule/blocks?startDate=2026-06-26&endDate=2026-06-26")
      .set("Authorization", adminAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toHaveLength(1);
        expect(res.body.items[0].content).toBe("管理员日报");
        expect(res.body.items[0].completed).toBe(false);
      });
  });
});
