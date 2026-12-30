import request from "supertest";
import { MemoryWorkPreferencesStore, MySqlWorkPreferencesStore } from "../src/workPreferencesStore.js";
import { MemoryLaunchPreferencesStore } from "../src/launchPreferencesStore.js";
import { MemoryHomePreferencesStore, MySqlHomePreferencesStore } from "../src/homePreferencesStore.js";
import { DEFAULT_HOME_PREFERENCES, normalizeHomePreferences } from "../../shared/homePreferences.mjs";
import { DEFAULT_WORK_SCHEDULE, normalizeWorkPreferences } from "../../shared/workPreferences.mjs";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import * as database from "../src/db.js";
import { generateDynamicToken, getAcceptedDynamicTokens } from "../src/dynamicToken.js";
import { MemoryDocScheduleStore } from "../src/docScheduleStore.js";
import { MemoryHolidayOverrideStore } from "../src/holidayOverrideStore.js";
import {
  createSessionService,
  hashToken,
  MemorySessionStore
} from "../src/sessionService.js";
import { MemoryFoodRecipeStore } from "../src/foodRecipeStore.js";
import { MemoryStockWatchlistStore } from "../src/stockWatchlistStore.js";
import { hashPassword, MemoryUserStore } from "../src/userService.js";
import { MemoryRoleStore } from "../src/roleService.js";
import { MemoryCommandLibraryStore } from "../src/commandLibraryStore.js";
import { MemoryLoginLogStore } from "../src/loginLogStore.js";
import crypto from "node:crypto";

function hashSHA256(password) {
  if (!password) return "";
  return crypto.createHash("sha256").update(password).digest("hex");
}

// This suite verifies HTTP/auth behavior; accidental SQL access must fail locally.
vi.mock("../src/db.js",()=>({
  getPool:()=>({
    query:async()=>{throw new Error("Database access is disabled in app API tests");},
    execute:async()=>{throw new Error("Database access is disabled in app API tests");},
    getConnection:async()=>{throw new Error("Database access is disabled in app API tests");}
  })
}));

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
  const store = new MemorySessionStore();
  const holidayOverrideStore = new MemoryHolidayOverrideStore();
  const foodRecipeStore = new MemoryFoodRecipeStore();
  const stockWatchlistStore = new MemoryStockWatchlistStore();
  const commandLibraryStore = new MemoryCommandLibraryStore();
  const defaultSuperAdminPasswordFields =
    "defaultSuperAdminPasswordFields" in options
      ? options.defaultSuperAdminPasswordFields
      : TEST_MAMA_PASSWORD_FIELDS;
  const userStore = new MemoryUserStore({ defaultSuperAdminPasswordFields });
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
      holidayOverrideStore,
      docScheduleStore: new MemoryDocScheduleStore(),
      foodRecipeStore,
      stockWatchlistStore,
      commandLibraryStore,
      desktopAppService: options.desktopAppService,
      codexQuotaService: options.codexQuotaService,
      aiChatService: options.aiChatService,
      exchangeRateService: options.exchangeRateService,
      weatherComparisonService: options.weatherComparisonService,
      weatherLocationService: options.weatherLocationService,
      weatherAddressService: options.weatherAddressService,
      dailyNewsService: options.dailyNewsService,
      weatherService: options.weatherService,
      launchPreferencesStore: options.launchPreferencesStore
    }),
    store,
    roleStore,
    holidayOverrideStore,
    foodRecipeStore,
    stockWatchlistStore,
    commandLibraryStore
  };
}

describe("auth api", () => {
  it("protects calendar events and delivers a due reminder through the signed-in notification center once", async () => {
    const { app } = createTestApp();
    const url = "/api/calendar/events";
    await request(app).get(url).expect(401);
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const auth = `Bearer ${login.body.token}`;
    const fixed = Date.now();
    const time = fixed + 8 * 3600000;
    const key = offset => new Date(time + offset * 60000).toISOString().slice(0, 16);
    const id = crypto.randomUUID();
    const payload = { id, version: 0, scope: "series", event: {
      title: "本周例会", start: key(15), end: key(75), allDay: false, repeat: "weekly", reminder: 15
    } };
    const clock = vi.spyOn(Date, "now").mockReturnValue(fixed);
    try {
      await request(app).post(url).set("Authorization", auth).send(payload).expect(200);
      await request(app).get(url + "/" + id).set("Authorization", auth).expect(200)
        .expect(res => expect(res.body.event.title).toBe("本周例会"));
      await app.locals.calendarScheduler.tick();
      await app.locals.calendarScheduler.tick();
    } finally {
      clock.mockRestore();
    }
    const messages = await request(app).get("/api/notifications").set("Authorization", auth).expect(200);
    expect(messages.body.items).toHaveLength(1);
    expect(messages.body.items[0]).toMatchObject({ type: "calendar_reminder", todoId: null, todoDate: payload.event.start.slice(0, 10) });
    await request(app).delete(url + "/" + id).set("Authorization", auth)
      .send({ version: 1, scope: "series" }).expect(200);
    await request(app).get(url + "/" + id).set("Authorization", auth).expect(404);
  });

  it("saves launch preferences per account and synchronizes login and session responses", async () => {
    const launchPreferencesStore = new MemoryLaunchPreferencesStore();
    const { app, roleStore } = createTestApp({ launchPreferencesStore });
    await request(app).get("/api/auth/me/launch-preferences").expect(401);
    await request(app).put("/api/auth/me/launch-preferences").send({ mobileStartPage: "home" }).expect(401);
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const auth = `Bearer ${login.body.token}`;
    await request(app).put("/api/auth/me/launch-preferences").set("Authorization", auth).send({ mobileStartPage: "accounting" }).expect(200);
    const accountingMe = await request(app).get("/api/auth/me").set("Authorization", auth).expect(200);
    expect(accountingMe.body.user.launchPreferences.mobileStartPage).toBe("accounting");
    await request(app).put("/api/auth/me/launch-preferences").set("Authorization", auth).send({ mobileStartPage: "weather", userId: 99 }).expect(200);
    const me = await request(app).get("/api/auth/me").set("Authorization", auth).expect(200);
    expect(me.body.user.launchPreferences.mobileStartPage).toBe("weather");
    const again = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    expect(again.body.user.launchPreferences.mobileStartPage).toBe("weather");
    expect((await launchPreferencesStore.get(99)).mobileStartPage).toBe("personal-todo");
    const fresh = createTestApp({ launchPreferencesStore });
    const anotherBrowser = await request(fresh.app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    expect(anotherBrowser.body.user.launchPreferences.mobileStartPage).toBe("weather");
    await request(app).put("/api/auth/me/launch-preferences").set("Authorization", auth).send({ mobileStartPage: "users" }).expect(400);
    await request(app).put("/api/auth/me/launch-preferences").set("Authorization", auth).send({}).expect(400);
    const read = await request(app).get("/api/auth/me/launch-preferences").set("Authorization", auth).expect(200);
    expect(read.headers["cache-control"]).toBe("no-store");
    expect(read.body.preferences.mobileStartPage).toBe("weather");
    await request(app).post("/api/users").set("Authorization", auth).send({ username: "launch-test", displayName: "Launch test", password: hashSHA256("secret123"), role: "user" }).expect(201);
    const other = await request(app).post("/api/auth/login").send({ username: "launch-test", password: hashSHA256("secret123") }).expect(200);
    const otherAuth = `Bearer ${other.body.token}`;
    await request(app).put("/api/auth/me/launch-preferences").set("Authorization", otherAuth).send({ mobileStartPage: "accounting" }).expect(200);
    await request(app).put("/api/auth/me/launch-preferences").set("Authorization", otherAuth).send({ mobileStartPage: "home" }).expect(200);
    const unchanged = await request(app).get("/api/auth/me/launch-preferences").set("Authorization", auth).expect(200);
    expect(unchanged.body.preferences.mobileStartPage).toBe("weather");
    await roleStore.setMenuKeys("user", ["home"]);
    await request(app).put("/api/auth/me/launch-preferences").set("Authorization", otherAuth).send({ mobileStartPage: "weather" }).expect(403);
    await request(app).put("/api/auth/me/launch-preferences").set("Authorization", otherAuth).send({ mobileStartPage: "accounting" }).expect(403);
  });
  it("protects detailed address lookups and passes coordinate system and accuracy without HTTP caching", async () => {
    const weatherAddressService = { getAddress: vi.fn(async () => ({ status: "available", address: { name: "示例小区" } })) };
    const { app, roleStore } = createTestApp({ weatherAddressService });
    const url = "/api/weather/address?lat=36.671234&lon=117.223456&coordinateSystem=wgs84&accuracy=30";
    await request(app).get(url).expect(401);
    expect(weatherAddressService.getAddress).not.toHaveBeenCalled();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    await request(app).get(url).set("Authorization", `Bearer ${login.body.token}`).expect(200).expect("Cache-Control", "no-store");
    expect(weatherAddressService.getAddress).toHaveBeenCalledWith("36.671234", "117.223456", { coordinateSystem: "wgs84", accuracy: "30" });
    await request(app).post("/api/users").set("Authorization", `Bearer ${login.body.token}`).send({ username: "address-denied", displayName: "Address test", password: hashSHA256("secret123"), role: "user" }).expect(201);
    await roleStore.setMenuKeys("user", ["home"]);
    const other = await request(app).post("/api/auth/login").send({ username: "address-denied", password: hashSHA256("secret123") }).expect(200);
    await request(app).get(url).set("Authorization", `Bearer ${other.body.token}`).expect(403);
    expect(weatherAddressService.getAddress).toHaveBeenCalledTimes(1);
  });

  it("每日资讯和热榜沿用 ai-news 权限，只有获授权的请求才会读取数据", async () => {
    const dailyNewsService = {
      getHeadlines: vi.fn(async () => ({ leads: [], latest: [] })),
      getBoard: vi.fn(async () => ({ items: [] }))
    };
    const { app, roleStore } = createTestApp({ dailyNewsService });
    const paths = ["/api/ai-news/headlines", "/api/ai-news/boards/paper?refresh=1"];
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const auth = "Bearer " + login.body.token;
    const user = { username: "news-denied", password: hashSHA256("secret123") };
    await request(app).post("/api/users").set("Authorization", auth)
      .send({ ...user, role: "user", displayName: "资讯权限测试" }).expect(201);
    await roleStore.setMenuKeys("user", ["home"]);
    const restricted = await request(app).post("/api/auth/login").send(user).expect(200);
    for (const path of paths) {
      await request(app).get(path).expect(401);
      await request(app).get(path).set("Authorization", "Bearer " + restricted.body.token).expect(403);
      await request(app).get(path).set("Authorization", auth).expect(200).expect("Cache-Control", "no-store");
    }
    expect(dailyNewsService.getHeadlines).toHaveBeenCalledExactlyOnceWith(false);
    expect(dailyNewsService.getBoard).toHaveBeenCalledExactlyOnceWith("paper", true);
  });

  it("AI 早报刷新遇到空频道或缺失正文时不覆盖归档、不报告成功", async () => {
    const { app } = createTestApp();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const upstream = vi.spyOn(globalThis, "fetch");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const overview = "<h2>概览</h2><h3>要闻</h3><p><code>#1</code> 只有目录</p>";
      for (const body of [
        "",
        "<item><title>2026-12-30</title></item>",
        "<item><title>2026-12-30</title><content:encoded><![CDATA[" + overview + "]]></content:encoded></item>"
      ]) {
        upstream.mockResolvedValueOnce(new Response("<rss><channel>" + body + "</channel></rss>"));
        const result = await request(app).post("/api/ai-news/rss/refresh")
          .set("Authorization", "Bearer " + login.body.token).expect(500);
        expect(result.body.message).toContain("未返回可用的 AI 早报");
      }
    } finally {
      upstream.mockRestore();
      log.mockRestore();
    }
  });

  it("AI 早报仅归档含编号的正文，兼容实体转义和 CDATA", async () => {
    const { app } = createTestApp();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const html = '<h2>要闻</h2><h3 id="s9"><a>示例</a> <code>#1</code></h3>';
    const item = (date, body) => "<item><title>" + date + "</title><content:encoded>" + body + "</content:encoded></item>";
    const escaped = item("2026-12-30", html.replaceAll("<", "&lt;").replaceAll(">", "&gt;"));
    const cdata = item("2026-12-29", "<![CDATA[" + html + "]]>");
    const invalid = item("2026-12-28", "");
    const upstream = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<rss><channel>" + escaped + cdata + invalid + "</channel></rss>")
    );
    const query = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([])
      .mockResolvedValueOnce([[{ xml_content: escaped }, { xml_content: cdata }]]);
    const pool = vi.spyOn(database, "getPool").mockReturnValue({ query });
    try {
      const result = await request(app).post("/api/ai-news/rss/refresh")
        .set("Authorization", "Bearer " + login.body.token).expect(200);
      expect(query).toHaveBeenCalledTimes(3);
      expect(query.mock.calls.slice(0, 2).map(([, args]) => args[3])).toEqual([escaped, cdata]);
      expect(result.text).toContain(escaped);
      expect(result.text).toContain(cdata);
      expect(result.text).not.toContain(invalid);
    } finally {
      upstream.mockRestore();
      pool.mockRestore();
    }
  });

  it("returns weather refresh cooldowns through HTTP with Retry-After and no caching", async () => {
    const weatherService = { getWeatherForecast: vi.fn(async () => { throw Object.assign(new Error("天气查询较频繁，请稍后再刷新。"), { status: 429, retryAfterSeconds: 60 }); }) };
    const { app } = createTestApp({ weatherService });
    const url = "/api/weather/forecast?lat=36.67&lon=117.22&refresh=1";
    await request(app).get(url).expect(401);
    expect(weatherService.getWeatherForecast).not.toHaveBeenCalled();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const result = await request(app).get(url).set("Authorization", `Bearer ${login.body.token}`).expect(429).expect("Retry-After", "60").expect("Cache-Control", "no-store");
    expect(result.body.retryAfterSeconds).toBe(60);
    expect(weatherService.getWeatherForecast).toHaveBeenCalledWith(expect.any(Number), "36.67", "117.22", true);
  });

  it("preserves a retry hint when a weather provider batch fails", async () => {
    const weatherService = { getWeatherForecast: vi.fn(async () => { throw Object.assign(new Error("upstream failed"), { retryAfterSeconds: 60 }); }) };
    const { app } = createTestApp({ weatherService });
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    const result = await request(app).get("/api/weather/forecast?lat=36&lon=117").set("Authorization", `Bearer ${login.body.token}`).expect(503).expect("Retry-After", "60");
    expect(result.body.retryAfterSeconds).toBe(60);
    expect(result.body.message).not.toContain("upstream");
  });

  it("authenticates coordinate region lookups and prevents HTTP caching", async () => {
    const result = { status: "available", location: { name: "历城" } };
    const weatherLocationService = { getLocation: vi.fn(async () => result) };
    const { app } = createTestApp({ weatherLocationService });
    await request(app).get("/api/weather/location?lat=36.67&lon=117.22").expect(401);
    expect(weatherLocationService.getLocation).not.toHaveBeenCalled();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    await request(app).get("/api/weather/location?lat=36.67&lon=117.22").set("Authorization", `Bearer ${login.body.token}`)
      .expect(200).expect("Cache-Control", "no-store").expect(result);
    expect(weatherLocationService.getLocation).toHaveBeenCalledWith("36.67", "117.22");
  });

  it("protects weather comparisons and returns isolated no-store results", async () => {
    const result = { status: "available", referenceDate: "2026-11-06", source: "qweather" };
    const weatherComparisonService = { getComparison: vi.fn(async () => result) };
    const { app } = createTestApp({ weatherComparisonService });
    await request(app).get("/api/weather/comparison?lat=36.67&lon=117").expect(401);
    expect(weatherComparisonService.getComparison).not.toHaveBeenCalled();
    const login = await request(app).post("/api/auth/login").send(mamaCredentials()).expect(200);
    await request(app).get("/api/weather/comparison?lat=36.67&lon=117")
      .set("Authorization", `Bearer ${login.body.token}`).expect(200).expect("Cache-Control", "no-store").expect(result);
    expect(weatherComparisonService.getComparison).toHaveBeenCalledWith("36.67", "117");
  });

  it("protects AI chat models behind authentication and menu access", async () => {
    const aiChatService = {
      listModels: vi.fn(() => ({
        defaultProvider: "deepseek",
        providers: [{ key: "deepseek", label: "DeepSeek", models: [] }]
      }))
    };
    const { app } = createTestApp({ aiChatService });

    await request(app).get("/api/ai-chat/models").expect(401);

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    await request(app)
      .get("/api/ai-chat/models")
      .set("Authorization", `Bearer ${login.body.token}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.defaultProvider).toBe("deepseek");
      });
    expect(aiChatService.listModels).toHaveBeenCalledTimes(1);
  });

  it("reads Codex quota only for authenticated local users", async () => {
    const quotaResult = {
      five_hour_remaining: 75,
      seven_day_remaining: 60,
      updated_at: "2026-07-30T06:00:00.000Z",
      stale: false
    };
    const codexQuotaService = {
      getQuota: vi.fn(async () => quotaResult)
    };
    const { app } = createTestApp({ codexQuotaService });
    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const auth = `Bearer ${login.body.token}`;

    await request(app)
      .get("/api/codex-quota")
      .set("Authorization", auth)
      .expect(200)
      .expect(quotaResult);

    await request(app)
      .get("/api/codex-quota")
      .set("Authorization", auth)
      .set("X-Forwarded-For", "203.0.113.10")
      .expect(403);

    expect(codexQuotaService.getQuota).toHaveBeenCalledTimes(1);
  });

  it("lists and launches only server-configured desktop apps for local signed-in users", async () => {
    const desktopAppService = {
      list: vi.fn(() => [{ id: "notepad", name: "记事本", available: true }]),
      launch: vi.fn(async (id) => ({ id, name: "记事本" }))
    };
    const { app } = createTestApp({ desktopAppService });
    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const auth = `Bearer ${login.body.token}`;

    await request(app)
      .get("/api/desktop-apps")
      .set("Authorization", auth)
      .expect(200)
      .expect({ items: [{ id: "notepad", name: "记事本", available: true }] });

    await request(app)
      .post("/api/desktop-apps/notepad/launch")
      .set("Authorization", auth)
      .expect(200)
      .expect((res) => expect(res.body.item).toEqual({ id: 1, name: "记事本" }));

    expect(desktopAppService.launch).toHaveBeenCalledWith(1, "notepad");
  });

  it("blocks remote requests from launching desktop apps", async () => {
    const { app } = createTestApp();
    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);

    await request(app)
      .get("/api/desktop-apps")
      .set("Authorization", `Bearer ${login.body.token}`)
      .set("X-Forwarded-For", "203.0.113.10")
      .expect(403);
  });

  it("keeps desktop app configuration scoped to the authenticated user", async () => {
    const desktopAppService = {
      list: vi.fn(async () => []),
      create: vi.fn(async (_userId, input) => ({ id: 7, ...input })),
      update: vi.fn(async (_userId, id, input) => ({ id: Number(id), ...input })),
      remove: vi.fn(async () => true),
      launch: vi.fn()
    };
    const { app } = createTestApp({ desktopAppService });
    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const auth = `Bearer ${login.body.token}`;
    const payload = {
      name: "测试应用",
      description: "测试",
      executable: "D:\\Apps\\test.exe",
      args: [],
      icon: "AppWindow",
      accent: "teal",
      sortOrder: 0
    };

    await request(app).post("/api/desktop-apps").set("Authorization", auth).send(payload).expect(201);
    await request(app).put("/api/desktop-apps/7").set("Authorization", auth).send(payload).expect(200);
    await request(app).delete("/api/desktop-apps/7").set("Authorization", auth).expect(200);

    expect(desktopAppService.create).toHaveBeenCalledWith(1, payload);
    expect(desktopAppService.update).toHaveBeenCalledWith(1, "7", payload);
    expect(desktopAppService.remove).toHaveBeenCalledWith(1, "7");
  });

  it("allows local frontend origins for CORS preflight", async () => {
    const { app } = createTestApp();

    await request(app)
      .options("/api/auth/login")
      .set("Origin", "http://127.0.0.1:8787")
      .set("Access-Control-Request-Method", "POST")
      .expect(204)
      .expect("Access-Control-Allow-Origin", "http://127.0.0.1:8787");
  });

  it("logs in with the current dynamic token and accesses /me", async () => {
    const { app, store } = createTestApp();
    const login = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "203.0.113.10")
      .send(mamaCredentials())
      .expect(200);

    expect(login.body.token).toBeTruthy();
    expect(store.sessions.get(hashToken(login.body.token)).ipAddress).toBe("203.0.113.10");

    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${login.body.token}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.authenticated).toBe(true);
      });
  });

  it("rejects an invalid dynamic token", async () => {
    const { app } = createTestApp();
    const acceptedTokens = getAcceptedDynamicTokens(new Date());
    const invalidToken = Array.from({ length: 10000 }, (_item, index) =>
      String(index).padStart(4, "0")
    ).find((candidate) => !acceptedTokens.has(candidate));

    await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials({ dynamicToken: invalidToken }))
      .expect(401);
  });

  it("revokes a token on logout", async () => {
    const { app } = createTestApp();
    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);

    await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${login.body.token}`)
      .expect(200);

    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${login.body.token}`)
      .expect(401);
  });

  it("always enforces dual verification for MAMA", async () => {
    const token = generateDynamicToken(new Date());

    // 1. 后端未配置密码时，即使令牌和请求密码存在也必须拒绝登录
    const { app: unconfiguredApp } = createTestApp({
      defaultSuperAdminPasswordFields: {}
    });
    await request(unconfiguredApp)
      .post("/api/auth/login")
      .send(mamaCredentials({ dynamicToken: token }))
      .expect(401)
      .expect((res) => expect(res.body.message).toContain("密码尚未配置"));

    const { app } = createTestApp();

    // 2. 仅凭令牌（无密码或空密码）必须被拒绝
    await request(app)
      .post("/api/auth/login")
      .send({ username: "MAMA", dynamicToken: token })
      .expect(401);

    // 3. 令牌正确但密码错误必须被拒绝
    await request(app)
      .post("/api/auth/login")
      .send({ username: "MAMA", dynamicToken: token, password: hashSHA256("wrongPassword") })
      .expect(401);

    // 4. 只有令牌和密码都正确才能登录
    await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials({ dynamicToken: token }))
      .expect(200);
  });

  it("lets the super admin manage password users and blocks normal users from user management", async () => {
    const { app } = createTestApp();
    const adminLogin = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const adminAuth = `Bearer ${adminLogin.body.token}`;

    const createUserRes = await request(app)
      .post("/api/users")
      .set("Authorization", adminAuth)
      .send({
        username: "alice",
        displayName: "Alice",
        password: hashSHA256("secret123"),
        role: "user"
      })
      .expect(201);

    expect(createUserRes.body.item).toMatchObject({
      username: "alice",
      displayName: "Alice",
      role: "user",
      status: "active",
      authType: "password"
    });
    expect(createUserRes.body.item.passwordHash).toBeUndefined();

    const userLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "alice", password: hashSHA256("secret123") })
      .expect(200);

    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${userLogin.body.token}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.user.username).toBe("alice");
        expect(res.body.user.permissions.canManageUsers).toBe(false);
        expect(res.body.user.permissions.showSidebarPet).toBe(true);
        expect(res.body.user.permissions.sidebarPetIds).toEqual([
          "yier-bubu",
          "kabi",
          "pearl-idol",
          "tide-muse",
          "mini-elon"
        ]);
      });

    await request(app)
      .get("/api/users")
      .set("Authorization", `Bearer ${userLogin.body.token}`)
      .expect(403);

    await request(app)
      .delete(`/api/users/${createUserRes.body.item.id}`)
      .set("Authorization", adminAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.item.status).toBe("disabled");
      });

    await request(app)
      .post("/api/auth/login")
      .send({ username: "alice", password: hashSHA256("secret123") })
      .expect(401);
  });

  it("lets the super admin manage roles and enforces menu permissions", async () => {
    const { app } = createTestApp();
    const adminLogin = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const adminAuth = `Bearer ${adminLogin.body.token}`;

    await request(app)
      .get("/api/roles")
      .set("Authorization", adminAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.menuCatalog.some((item) => item.key === "doc-schedule")).toBe(true);
        expect(res.body.menuCatalog.find((item) => item.key === "doc-schedule")?.parentKey).toBe("daily");
        expect(res.body.menuCatalog.find((item) => item.key === "daily")?.type).toBe("group");
        expect(res.body.menuCatalog.find((item) => item.key === "dev-guide")).toMatchObject({
          parentKey: "daily",
          path: "/dev-guide",
          type: "page",
          iconName: "BookOpen"
        });
        expect(res.body.petCatalog.map((item) => item.id)).toEqual([
          "house-companion",
          "yier-bubu",
          "kabi",
          "pearl-idol",
          "tide-muse",
          "mini-elon"
        ]);
        expect(res.body.items.some((item) => item.key === "super_admin")).toBe(true);
        expect(res.body.items.some((item) => item.key === "user")).toBe(true);
        expect(res.body.items.find((item) => item.key === "super_admin")?.menuKeys).toContain("dev-guide");
        expect(res.body.items.find((item) => item.key === "user")?.menuKeys).toContain("dev-guide");
      });

    const roleRes = await request(app)
      .post("/api/roles")
      .set("Authorization", adminAuth)
      .send({
        key: "reporter",
        name: "日报人员",
        description: "只能查看主页和工作日报",
        showSidebarPet: false,
        menuKeys: ["home", "doc-schedule"]
      })
      .expect(201);

    expect(roleRes.body.item).toMatchObject({
      key: "reporter",
      name: "日报人员",
      status: "active",
      isSystem: false,
      showSidebarPet: false,
      sidebarPetIds: []
    });
    expect(roleRes.body.item.menuKeys).toEqual(["home", "daily", "doc-schedule"]);

    await request(app)
      .post("/api/users")
      .set("Authorization", adminAuth)
      .send({
        username: "reportuser",
        displayName: "Report User",
        password: hashSHA256("secret123"),
        role: "reporter"
      })
      .expect(201)
      .expect((res) => {
        expect(res.body.item.role).toBe("reporter");
        expect(res.body.item.roleName).toBe("日报人员");
        expect(res.body.item.permissions.showSidebarPet).toBe(false);
        expect(res.body.item.permissions.sidebarPetIds).toEqual([]);
        expect(res.body.item.permissions.menuKeys).toEqual(["home", "daily", "doc-schedule"]);
      });

    const userLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "reportuser", password: hashSHA256("secret123") })
      .expect(200);
    const userAuth = `Bearer ${userLogin.body.token}`;

    expect(userLogin.body.user.permissions.canManageRoles).toBe(false);
    expect(userLogin.body.user.permissions.showSidebarPet).toBe(false);
    expect(userLogin.body.user.permissions.sidebarPetIds).toEqual([]);
    expect(userLogin.body.user.permissions.menuKeys).toEqual(["home", "daily", "doc-schedule"]);
    await request(app).get("/api/calendar/events").set("Authorization", userAuth).expect(403);
    await request(app).post("/api/calendar/events").set("Authorization", userAuth).send({}).expect(403);

    await request(app)
      .put("/api/roles/reporter")
      .set("Authorization", adminAuth)
      .send({
        name: "日报人员",
        description: "只能查看主页和工作日报",
        status: "active",
        showSidebarPet: true,
        sidebarPetIds: ["kabi", "tide-muse", "unknown-pet"]
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.item.showSidebarPet).toBe(true);
        expect(res.body.item.sidebarPetIds).toEqual(["kabi", "tide-muse"]);
      });

    await request(app)
      .get("/api/auth/me")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.user.permissions.showSidebarPet).toBe(true);
        expect(res.body.user.permissions.sidebarPetIds).toEqual(["kabi", "tide-muse"]);
      });

    await request(app)
      .get("/api/roles")
      .set("Authorization", userAuth)
      .expect(403);

    await request(app)
      .get("/api/exchange-rates")
      .set("Authorization", userAuth)
      .expect(403);

    await request(app)
      .get("/api/doc-schedule/blocks?startDate=2026-06-01&endDate=2026-06-02")
      .set("Authorization", userAuth)
      .expect(200);

    await request(app)
      .put("/api/roles/reporter/menu-permissions")
      .set("Authorization", adminAuth)
      .send({ menuKeys: ["home", "conversion"] })
      .expect(200)
      .expect((res) => {
        expect(res.body.item.menuKeys).toEqual(["home", "tools", "conversion"]);
      });
  });

  it("lets only the super admin persist the global sidebar pet visibility setting", async () => {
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
        username: "petuser",
        displayName: "Pet User",
        password: hashSHA256("secret123"),
        role: "user"
      })
      .expect(201);

    const userLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "petuser", password: hashSHA256("secret123") })
      .expect(200);
    const userAuth = `Bearer ${userLogin.body.token}`;

    await request(app)
      .get("/api/settings/sidebar-pet")
      .set("Authorization", userAuth)
      .expect(403);

    await request(app)
      .put("/api/settings/sidebar-pet")
      .set("Authorization", adminAuth)
      .send({ showSidebarPet: "false" })
      .expect(400);

    await request(app)
      .put("/api/settings/sidebar-pet")
      .set("Authorization", adminAuth)
      .send({ showSidebarPet: false })
      .expect(200)
      .expect({ showSidebarPet: false });

    await request(app)
      .get("/api/settings/sidebar-pet")
      .set("Authorization", adminAuth)
      .expect(200)
      .expect({ showSidebarPet: false });

    await request(app)
      .get("/api/auth/me")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.user.permissions.globalSidebarPetVisible).toBe(false);
        expect(res.body.user.permissions.showSidebarPet).toBe(false);
        expect(res.body.user.permissions.sidebarPetIds).toEqual([]);
      });

    await request(app)
      .put("/api/settings/sidebar-pet")
      .set("Authorization", adminAuth)
      .send({ showSidebarPet: true })
      .expect(200)
      .expect({ showSidebarPet: true });

    await request(app)
      .get("/api/auth/me")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.user.permissions.globalSidebarPetVisible).toBe(true);
        expect(res.body.user.permissions.showSidebarPet).toBe(true);
        expect(res.body.user.permissions.sidebarPetIds).toEqual([
          "yier-bubu",
          "kabi",
          "pearl-idol",
          "tide-muse",
          "mini-elon"
        ]);
      });
  });

  it("lets only the super admin control the global Codex quota settings", async () => {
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
        username: "quotauser",
        displayName: "Quota User",
        password: hashSHA256("secret123"),
        role: "user"
      })
      .expect(201);
    const userLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "quotauser", password: hashSHA256("secret123") })
      .expect(200);
    const userAuth = `Bearer ${userLogin.body.token}`;

    await request(app)
      .put("/api/settings/codex-quota")
      .set("Authorization", userAuth)
      .send({ showCodexQuota: false, refreshMinutes: 3 })
      .expect(403);

    await request(app)
      .put("/api/settings/codex-quota")
      .set("Authorization", adminAuth)
      .send({ showCodexQuota: "false", refreshMinutes: 3 })
      .expect(400);

    await request(app)
      .put("/api/settings/codex-quota")
      .set("Authorization", adminAuth)
      .send({ showCodexQuota: false, refreshMinutes: "7" })
      .expect(400);

    await request(app)
      .put("/api/settings/codex-quota")
      .set("Authorization", adminAuth)
      .send({ showCodexQuota: false, refreshMinutes: 61 })
      .expect(400);

    await request(app)
      .put("/api/settings/codex-quota")
      .set("Authorization", adminAuth)
      .send({ showCodexQuota: false, refreshMinutes: 7 })
      .expect(200)
      .expect({ showCodexQuota: false, refreshMinutes: 7 });

    await request(app)
      .get("/api/settings/codex-quota")
      .set("Authorization", adminAuth)
      .expect(200)
      .expect({ showCodexQuota: false, refreshMinutes: 7 });

    await request(app)
      .get("/api/auth/me")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.user.permissions.showCodexQuota).toBe(false);
        expect(res.body.user.permissions.codexQuotaRefreshMinutes).toBe(7);
      });
  });

  it("publishes the theme schedule and lets only the super admin update it", async () => {
    const { app } = createTestApp();

    await request(app)
      .get("/api/settings/theme")
      .expect(200)
      .expect({
        enabled: false,
        darkStart: "19:00",
        darkEnd: "07:00",
        timeZone: "Asia/Shanghai"
      });

    await request(app)
      .put("/api/settings/theme")
      .send({ enabled: true, darkStart: "20:30", darkEnd: "06:15" })
      .expect(401);

    const adminLogin = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const adminAuth = `Bearer ${adminLogin.body.token}`;

    await request(app)
      .post("/api/users")
      .set("Authorization", adminAuth)
      .send({
        username: "themeuser",
        displayName: "Theme User",
        password: hashSHA256("secret123"),
        role: "user"
      })
      .expect(201);
    const userLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "themeuser", password: hashSHA256("secret123") })
      .expect(200);
    const userAuth = `Bearer ${userLogin.body.token}`;

    await request(app)
      .put("/api/settings/theme")
      .set("Authorization", userAuth)
      .send({ enabled: true, darkStart: "20:30", darkEnd: "06:15" })
      .expect(403);

    await request(app)
      .put("/api/settings/theme")
      .set("Authorization", adminAuth)
      .send(null)
      .expect(400);

    await request(app)
      .put("/api/settings/theme")
      .set("Authorization", adminAuth)
      .send({ enabled: "true", darkStart: "20:30", darkEnd: "06:15" })
      .expect(400);

    await request(app)
      .put("/api/settings/theme")
      .set("Authorization", adminAuth)
      .send({ enabled: true, darkStart: "24:00", darkEnd: "06:15" })
      .expect(400);

    await request(app)
      .put("/api/settings/theme")
      .set("Authorization", adminAuth)
      .send({ enabled: true, darkStart: "06:15", darkEnd: "06:15" })
      .expect(400);

    await request(app)
      .put("/api/settings/theme")
      .set("Authorization", adminAuth)
      .send({ enabled: true, darkStart: "20:30", darkEnd: "06:15" })
      .expect(200)
      .expect({
        enabled: true,
        darkStart: "20:30",
        darkEnd: "06:15",
        timeZone: "Asia/Shanghai"
      });

    await request(app)
      .get("/api/settings/theme")
      .expect(200)
      .expect({
        enabled: true,
        darkStart: "20:30",
        darkEnd: "06:15",
        timeZone: "Asia/Shanghai"
      });
  });

  it("rate limits repeated invalid login attempts from the same ip", async () => {
    const { app } = createTestApp();
    const acceptedTokens = getAcceptedDynamicTokens(new Date());
    const invalidToken = Array.from({ length: 10000 }, (_item, index) =>
      String(index).padStart(4, "0")
    ).find((candidate) => !acceptedTokens.has(candidate));

    for (let index = 0; index < 4; index += 1) {
      await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", "198.51.100.20")
        .send(mamaCredentials({ dynamicToken: invalidToken }))
        .expect(401);
    }

    await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.20")
      .send(mamaCredentials({ dynamicToken: invalidToken }))
      .expect(429)
      .expect("Retry-After", "600");
  });

  it("stores, lists, updates and deletes holiday overrides", async () => {
    const { app } = createTestApp();
    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const authorization = `Bearer ${login.body.token}`;

    await request(app)
      .put("/api/holiday-overrides/2026-06-19")
      .set("Authorization", authorization)
      .send({ type: "workday", name: "公司上班" })
      .expect(200)
      .expect((res) => {
        expect(res.body.item).toMatchObject({
          date: "2026-06-19",
          type: "workday",
          name: "公司上班"
        });
      });

    await request(app)
      .get("/api/holiday-overrides")
      .set("Authorization", authorization)
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toHaveLength(1);
      });

    await request(app)
      .put("/api/holiday-overrides/2026-06-19")
      .set("Authorization", authorization)
      .send({ type: "holiday", name: "公司放假" })
      .expect(200)
      .expect((res) => {
        expect(res.body.item.type).toBe("holiday");
      });

    await request(app)
      .delete("/api/holiday-overrides/2026-06-19")
      .set("Authorization", authorization)
      .expect(200);

    await request(app)
      .get("/api/holiday-overrides")
      .set("Authorization", authorization)
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toEqual([]);
      });
  });

  it("requires authentication and validates holiday override input", async () => {
    const { app } = createTestApp();

    await request(app)
      .get("/api/holiday-overrides")
      .expect(401);

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);

    await request(app)
      .put("/api/holiday-overrides/2026-02-30")
      .set("Authorization", `Bearer ${login.body.token}`)
      .send({ type: "holiday", name: "错误日期" })
      .expect(400);
  });

  it("shares holiday overrides globally while restricting modifications by permission", async () => {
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
        username: "bob",
        displayName: "Bob",
        password: hashSHA256("secret123"),
        role: "user"
      })
      .expect(201);

    const bobLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "bob", password: hashSHA256("secret123") })
      .expect(200);
    const bobAuth = `Bearer ${bobLogin.body.token}`;

    await request(app)
      .put("/api/holiday-overrides/2026-06-19")
      .set("Authorization", adminAuth)
      .send({ type: "holiday", name: "全员放假" })
      .expect(200);

    await request(app)
      .get("/api/holiday-overrides")
      .set("Authorization", bobAuth)
      .expect(200)
      .expect((res) => {
        expect(res.headers["cache-control"]).toBe("no-store");
        expect(res.body.items).toEqual([
          expect.objectContaining({
            date: "2026-06-19",
            type: "holiday",
            name: "全员放假"
          })
        ]);
      });

    await request(app)
      .put("/api/roles/user/menu-permissions")
      .set("Authorization", adminAuth)
      .send({ menuKeys: ["accounting"] })
      .expect(200);

    await request(app)
      .get("/api/holiday-overrides")
      .set("Authorization", bobAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items[0]).toMatchObject({
          date: "2026-06-19",
          type: "holiday",
          name: "全员放假"
        });
      });

    await request(app)
      .put("/api/holiday-overrides/2026-06-19")
      .set("Authorization", bobAuth)
      .send({ type: "workday", name: "公司上班" })
      .expect(403);

    await request(app)
      .delete("/api/holiday-overrides/2026-06-19")
      .set("Authorization", bobAuth)
      .expect(403);

    await request(app)
      .put("/api/roles/user/menu-permissions")
      .set("Authorization", adminAuth)
      .send({ menuKeys: ["home", "holiday-override-edit"] })
      .expect(200);

    await request(app)
      .put("/api/holiday-overrides/2026-06-19")
      .set("Authorization", bobAuth)
      .send({ type: "workday", name: "统一调休上班" })
      .expect(200);

    await request(app)
      .get("/api/holiday-overrides")
      .set("Authorization", adminAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toEqual([
          expect.objectContaining({
            date: "2026-06-19",
            type: "workday",
            name: "统一调休上班"
          })
        ]);
      });

    await request(app)
      .delete("/api/holiday-overrides/2026-06-19")
      .set("Authorization", bobAuth)
      .expect(200);

    await request(app)
      .get("/api/holiday-overrides")
      .set("Authorization", adminAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toEqual([]);
      });
  });

  it("allows super admin to customize role menu permissions display order", async () => {
    const { app, roleStore } = createTestApp();
    const adminLogin = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);
    const adminAuth = `Bearer ${adminLogin.body.token}`;

    await request(app)
      .post("/api/users")
      .set("Authorization", adminAuth)
      .send({
        username: "bob2",
        displayName: "Bob2",
        password: hashSHA256("secret123"),
        role: "user"
      })
      .expect(201);

    const bobLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "bob2", password: hashSHA256("secret123") })
      .expect(200);
    const bobAuth = `Bearer ${bobLogin.body.token}`;

    const meResBefore = await request(app)
      .get("/api/auth/me")
      .set("Authorization", bobAuth)
      .expect(200);
    
    const initialKeys = meResBefore.body.user.permissions.menuKeys;
    expect(initialKeys[0]).toBe("home");

    const newOrder = ["home", "daily", "weather", "conversion", "doc-schedule", "food-wheel", "tools", "formatter"];
    await request(app)
      .put("/api/roles/user/menu-permissions")
      .set("Authorization", adminAuth)
      .send({
        menuKeys: newOrder,
        menuLayout: [{ key: "conversion", parentKey: "daily", sortOrder: 30 }]
      })
      .expect(200);

    const meResAfter = await request(app)
      .get("/api/auth/me")
      .set("Authorization", bobAuth)
      .expect(200);

    const afterKeys = meResAfter.body.user.permissions.menuKeys;
    expect(afterKeys.slice(0, 5)).toEqual(["home", "daily", "weather", "conversion", "doc-schedule"]);
    expect(meResAfter.body.user.permissions.menuLayout.find((item) => item.key === "conversion")?.parentKey).toBe("daily");

    const newAdminOrder = ["home", "holiday-override-edit", "daily", "weather", "conversion", "doc-schedule", "food-wheel", "tools", "formatter", "system", "users"];
    await request(app)
      .put("/api/roles/super_admin/menu-permissions")
      .set("Authorization", adminAuth)
      .send({
        menuKeys: newAdminOrder,
        menuLayout: [{ key: "conversion", parentKey: "daily", sortOrder: 30 }]
      })
      .expect(200);

    const adminMeRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", adminAuth)
      .expect(200);

    const adminAfterKeys = adminMeRes.body.user.permissions.menuKeys;
    expect(adminAfterKeys.slice(0, 6)).toEqual(["home", "holiday-override-edit", "daily", "weather", "conversion", "doc-schedule"]);

    // 7. 模拟服务重启二次调用初始化
    await roleStore.ensureDefaults();

    // 8. 验证重启后，普通用户和超级管理员的自定义排序依旧完好无损！
    const meResRestart = await request(app)
      .get("/api/auth/me")
      .set("Authorization", bobAuth)
      .expect(200);
    expect(meResRestart.body.user.permissions.menuKeys.slice(0, 5)).toEqual(["home", "daily", "weather", "conversion", "doc-schedule"]);

    const adminMeResRestart = await request(app)
      .get("/api/auth/me")
      .set("Authorization", adminAuth)
      .expect(200);
    expect(adminMeResRestart.body.user.permissions.menuKeys.slice(0, 6)).toEqual(["home", "holiday-override-edit", "daily", "weather", "conversion", "doc-schedule"]);
  });

  it("returns authenticated exchange rates from the rate service", async () => {
    const exchangeRateService = {
      getLatestRates: vi.fn().mockResolvedValue({
        base: "CNY",
        rates: { CNY: 1, USD: 0.147 },
        updatedAt: "2026-06-11T00:00:00.000Z",
        source: { id: "boc", name: "中国银行外汇牌价" },
        cached: false,
        stale: false
      })
    };
    const { app } = createTestApp({ exchangeRateService });

    await request(app).get("/api/exchange-rates").expect(401);

    const login = await request(app)
      .post("/api/auth/login")
      .send(mamaCredentials())
      .expect(200);

    await request(app)
      .get("/api/exchange-rates?refresh=1")
      .set("Authorization", `Bearer ${login.body.token}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.source.id).toBe("boc");
        expect(res.body.rates.USD).toBe(0.147);
      });

    expect(exchangeRateService.getLatestRates).toHaveBeenCalledWith({ force: true });
  });

  describe("command library api", () => {
    it("requires authentication", async () => {
      const { app } = createTestApp();

      await request(app).get("/api/dev-guide/command-library").expect(401);
      await request(app).post("/api/dev-guide/command-categories").send({ name: "Git" }).expect(401);
    });

    it("requires dev-guide permission and rejects malformed payloads", async () => {
      const { app } = createTestApp();
      const adminLogin = await request(app)
        .post("/api/auth/login")
        .send(mamaCredentials())
        .expect(200);
      const adminAuth = `Bearer ${adminLogin.body.token}`;

      await request(app)
        .post("/api/roles")
        .set("Authorization", adminAuth)
        .send({ key: "commandless", name: "无命令库", description: "仅主页", menuKeys: ["home"] })
        .expect(201);
      await request(app)
        .post("/api/users")
        .set("Authorization", adminAuth)
        .send({
          username: "commandless-user",
          displayName: "Commandless User",
          password: hashSHA256("secret123"),
          role: "commandless"
        })
        .expect(201);
      const userLogin = await request(app)
        .post("/api/auth/login")
        .send({ username: "commandless-user", password: hashSHA256("secret123") })
        .expect(200);

      await request(app)
        .get("/api/dev-guide/command-library")
        .set("Authorization", `Bearer ${userLogin.body.token}`)
        .expect(403);
      await request(app)
        .post("/api/dev-guide/command-categories")
        .set("Authorization", adminAuth)
        .set("Content-Type", "application/json")
        .send("null")
        .expect(400);
      await request(app)
        .post("/api/dev-guide/commands")
        .set("Authorization", adminAuth)
        .send({ categoryId: true, title: "非法命令", commandText: "echo test" })
        .expect(400);
    });

    it("creates, reorders, updates and deletes user commands", async () => {
      const { app } = createTestApp();
      const login = await request(app)
        .post("/api/auth/login")
        .send(mamaCredentials())
        .expect(200);
      const authorization = `Bearer ${login.body.token}`;

      const shellResponse = await request(app)
        .post("/api/dev-guide/command-categories")
        .set("Authorization", authorization)
        .send({ name: "Shell", description: "终端命令" })
        .expect(201);
      const gitResponse = await request(app)
        .post("/api/dev-guide/command-categories")
        .set("Authorization", authorization)
        .send({ name: "Git", description: "版本控制" })
        .expect(201);
      const shellId = shellResponse.body.item.id;
      const gitId = gitResponse.body.item.id;

      await request(app)
        .put("/api/dev-guide/command-categories/reorder")
        .set("Authorization", authorization)
        .send({ categoryIds: [gitId, shellId] })
        .expect(200);

      const statusResponse = await request(app)
        .post("/api/dev-guide/commands")
        .set("Authorization", authorization)
        .send({ categoryId: gitId, title: "查看状态", description: "", commandText: "git status" })
        .expect(201);
      const logResponse = await request(app)
        .post("/api/dev-guide/commands")
        .set("Authorization", authorization)
        .send({ categoryId: gitId, title: "查看日志", description: "", commandText: "git log --oneline" })
        .expect(201);

      await request(app)
        .put("/api/dev-guide/commands/reorder")
        .set("Authorization", authorization)
        .send({ categoryId: gitId, commandIds: [logResponse.body.item.id, statusResponse.body.item.id] })
        .expect(200);

      await request(app)
        .put(`/api/dev-guide/commands/${statusResponse.body.item.id}`)
        .set("Authorization", authorization)
        .send({ categoryId: shellId, title: "查看目录", description: "显示文件", commandText: "ls -la" })
        .expect(200);

      await request(app)
        .get("/api/dev-guide/command-library")
        .set("Authorization", authorization)
        .expect(200)
        .expect((res) => {
          expect(res.body.categories.map((item) => item.name)).toEqual(["Git", "Shell"]);
          expect(res.body.categories[0].commands).toHaveLength(1);
          expect(res.body.categories[1].commands[0]).toMatchObject({ title: "查看目录", commandText: "ls -la" });
        });

      await request(app)
        .delete(`/api/dev-guide/command-categories/${shellId}`)
        .set("Authorization", authorization)
        .expect(200);
      await request(app)
        .put("/api/dev-guide/command-categories/reorder")
        .set("Authorization", authorization)
        .send({ categoryIds: [] })
        .expect(400);
    });
  });

  describe("food recipes api", () => {
    it("requires authentication for listing and syncing food recipes", async () => {
      const { app } = createTestApp();

      await request(app).get("/api/food-recipes").expect(401);
      await request(app).post("/api/food-recipes/sync").send({ recipes: [] }).expect(401);
    });

    it("can sync and list food recipes", async () => {
      const { app } = createTestApp();
      const login = await request(app)
        .post("/api/auth/login")
        .send(mamaCredentials())
        .expect(200);
      const authorization = `Bearer ${login.body.token}`;

      // Get empty list initially
      await request(app)
        .get("/api/food-recipes")
        .set("Authorization", authorization)
        .expect(200)
        .expect((res) => {
          expect(res.body.items).toEqual([]);
        });

      // Sync some recipes
      const testRecipes = [
        { id: "1", name: "黄焖鸡", weight: 3, sequence: 0 },
        { id: "2", name: "麻辣烫", weight: 5, sequence: 1 }
      ];
      await request(app)
        .post("/api/food-recipes/sync")
        .set("Authorization", authorization)
        .send({ recipes: testRecipes })
        .expect(200)
        .expect((res) => {
          expect(res.body.success).toBe(true);
        });

      // List them back
      await request(app)
        .get("/api/food-recipes")
        .set("Authorization", authorization)
        .expect(200)
        .expect((res) => {
          expect(res.body.items).toHaveLength(2);
          expect(res.body.items[0]).toMatchObject({ id: "1", name: "黄焖鸡", weight: 3 });
          expect(res.body.items[1]).toMatchObject({ id: "2", name: "麻辣烫", weight: 5 });
        });
    });
  });

  describe("stock watchlist api", () => {
    it("requires authentication for listing and syncing stock watchlists", async () => {
      const { app } = createTestApp();

      await request(app).get("/api/stock/watchlist").expect(401);
      await request(app).post("/api/stock/watchlist/sync").send({}).expect(401);
    });

    it("can sync and list stock watchlists", async () => {
      const { app } = createTestApp();
      const login = await request(app)
        .post("/api/auth/login")
        .send(mamaCredentials())
        .expect(200);
      const authorization = `Bearer ${login.body.token}`;

      // Get empty list initially
      await request(app)
        .get("/api/stock/watchlist")
        .set("Authorization", authorization)
        .expect(200)
        .expect((res) => {
          expect(res.body.watchlist).toEqual([]);
          expect(res.body.pinnedCodes).toEqual([]);
          expect(res.body.fundWatchlist).toEqual([]);
          expect(res.body.fundPinnedCodes).toEqual([]);
        });

      // Sync some watchlists
      const syncData = {
        watchlist: ["sh600000", "sz000002"],
        pinnedCodes: ["sh600000"],
        fundWatchlist: ["001811"],
        fundPinnedCodes: ["001811"]
      };

      await request(app)
        .post("/api/stock/watchlist/sync")
        .set("Authorization", authorization)
        .send(syncData)
        .expect(200)
        .expect((res) => {
          expect(res.body.success).toBe(true);
        });

      // List them back
      await request(app)
        .get("/api/stock/watchlist")
        .set("Authorization", authorization)
        .expect(200)
        .expect((res) => {
          expect(res.body.watchlist).toEqual(["sh600000", "sz000002"]);
          expect(res.body.pinnedCodes).toEqual(["sh600000"]);
          expect(res.body.fundWatchlist).toEqual(["001811"]);
          expect(res.body.fundPinnedCodes).toEqual(["001811"]);
        });
    });
  });

  describe("stock holdings api", () => {
    it("requires authentication for reading and updating holdings", async () => {
      const { app } = createTestApp();

      await request(app).get("/api/stock/holdings").expect(401);
      await request(app).put("/api/stock/holdings").send({ holdings: {}, fundHoldings: {} }).expect(401);
    });

    it("stores stock and fund holdings on the current user", async () => {
      const { app } = createTestApp();
      const login = await request(app)
        .post("/api/auth/login")
        .send(mamaCredentials())
        .expect(200);
      const authorization = `Bearer ${login.body.token}`;
      const payload = {
        holdings: {
          sh600519: { price: 1423.5678, count: 100 },
          sz002373: { price: 7.066, count: 4000, purchaseBasis: { date: "2026-11-20", count: 4000, cost: 28264 } }
        },
        fundHoldings: {
          "001811": { price: 1.234567, count: 321.45 }
        }
      };

      await request(app)
        .put("/api/stock/holdings")
        .set("Authorization", authorization)
        .send(payload)
        .expect(200)
        .expect((res) => {
          expect(res.body.success).toBe(true);
          expect(res.body.holdings).toEqual(payload.holdings);
          expect(res.body.fundHoldings).toEqual(payload.fundHoldings);
        });

      await request(app)
        .get("/api/stock/holdings")
        .set("Authorization", authorization)
        .expect(200)
        .expect((res) => {
          expect(res.body.holdings).toEqual(payload.holdings);
          expect(res.body.fundHoldings).toEqual(payload.fundHoldings);
        });
    });

    it("rejects invalid holdings without overwriting saved data", async () => {
      const { app } = createTestApp();
      const login = await request(app)
        .post("/api/auth/login")
        .send(mamaCredentials())
        .expect(200);
      const authorization = `Bearer ${login.body.token}`;

      await request(app)
        .put("/api/stock/holdings")
        .set("Authorization", authorization)
        .send({ holdings: { sh600000: { price: 10, count: 1.5 } }, fundHoldings: {} })
        .expect(400);

      await request(app)
        .put("/api/stock/holdings")
        .set("Authorization", authorization)
        .send({
          holdings: { sz002373: { price: 7.066, count: 4000, purchaseBasis: { date: "2026-11-20", count: 4100, cost: 28264 } } },
          fundHoldings: {}
        })
        .expect(400);

      await request(app)
        .get("/api/stock/holdings")
        .set("Authorization", authorization)
        .expect(200)
        .expect((res) => {
          expect(res.body.holdings).toEqual({});
          expect(res.body.fundHoldings).toEqual({});
        });
    });

    it("isolates holdings between users", async () => {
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
          username: "holding-user",
          displayName: "Holding User",
          password: hashSHA256("secret123"),
          role: "user"
        })
        .expect(201);
      const userLogin = await request(app)
        .post("/api/auth/login")
        .send({ username: "holding-user", password: hashSHA256("secret123") })
        .expect(200);
      const userAuth = `Bearer ${userLogin.body.token}`;

      await request(app)
        .put("/api/stock/holdings")
        .set("Authorization", adminAuth)
        .send({ holdings: { sh600519: { price: 1000, count: 10 } }, fundHoldings: {} })
        .expect(200);

      await request(app)
        .get("/api/stock/holdings")
        .set("Authorization", userAuth)
        .expect(200)
        .expect((res) => {
          expect(res.body.holdings).toEqual({});
          expect(res.body.fundHoldings).toEqual({});
        });

      await request(app)
        .put("/api/stock/holdings")
        .set("Authorization", userAuth)
        .send({ holdings: {}, fundHoldings: { "001811": { price: 1.2, count: 50 } } })
        .expect(200);

      await request(app)
        .get("/api/stock/holdings")
        .set("Authorization", adminAuth)
        .expect(200)
        .expect((res) => {
          expect(res.body.holdings).toEqual({ sh600519: { price: 1000, count: 10 } });
          expect(res.body.fundHoldings).toEqual({});
        });
    });
  });

  describe("session and state synchronization", () => {
    it("immediately blocks request if the user is disabled during active session", async () => {
      const { app } = createTestApp();
      const adminLogin = await request(app)
        .post("/api/auth/login")
        .send(mamaCredentials())
        .expect(200);
      const adminAuth = `Bearer ${adminLogin.body.token}`;

      const createUserRes = await request(app)
        .post("/api/users")
        .set("Authorization", adminAuth)
        .send({
          username: "bob",
          displayName: "Bob",
          password: hashSHA256("secret123"),
          role: "user"
        })
        .expect(201);
      const userId = createUserRes.body.item.id;

      const userLogin = await request(app)
        .post("/api/auth/login")
        .send({ username: "bob", password: hashSHA256("secret123") })
        .expect(200);
      const userAuth = `Bearer ${userLogin.body.token}`;

      await request(app)
        .get("/api/auth/me")
        .set("Authorization", userAuth)
        .expect(200);

      await request(app)
        .delete(`/api/users/${userId}`)
        .set("Authorization", adminAuth)
        .expect(200);

      await request(app)
        .get("/api/auth/me")
        .set("Authorization", userAuth)
        .expect(401);
    });

    it("immediately enforces permission changes when user role is modified or role is disabled", async () => {
      const { app } = createTestApp();
      const adminLogin = await request(app)
        .post("/api/auth/login")
        .send(mamaCredentials())
        .expect(200);
      const adminAuth = `Bearer ${adminLogin.body.token}`;

      await request(app)
        .post("/api/roles")
        .set("Authorization", adminAuth)
        .send({
          key: "tester",
          name: "测试角色",
          description: "测试角色",
          menuKeys: ["home", "conversion"]
        })
        .expect(201);

      await request(app)
        .post("/api/users")
        .set("Authorization", adminAuth)
        .send({
          username: "testeruser",
          displayName: "Tester User",
          password: hashSHA256("secret123"),
          role: "tester"
        })
        .expect(201);

      const userLogin = await request(app)
        .post("/api/auth/login")
        .send({ username: "testeruser", password: hashSHA256("secret123") })
        .expect(200);
      const userAuth = `Bearer ${userLogin.body.token}`;

      await request(app)
        .get("/api/exchange-rates")
        .set("Authorization", userAuth)
        .expect(200);

      await request(app)
        .put("/api/roles/tester/menu-permissions")
        .set("Authorization", adminAuth)
        .send({ menuKeys: ["home"] })
        .expect(200);

      await request(app)
        .get("/api/exchange-rates")
        .set("Authorization", userAuth)
        .expect(403);

      await request(app)
        .delete("/api/roles/tester")
        .set("Authorization", adminAuth)
        .expect(200);

      await request(app)
        .get("/api/exchange-rates")
        .set("Authorization", userAuth)
        .expect(401);
    });

    it("supports menus dynamic CRUD operations and validation", async () => {
      const { app } = createTestApp();
      const adminLogin = await request(app)
        .post("/api/auth/login")
        .send(mamaCredentials())
        .expect(200);
      const adminAuth = `Bearer ${adminLogin.body.token}`;

      const getRes = await request(app)
        .get("/api/menus")
        .set("Authorization", adminAuth)
        .expect(200);
      expect(Array.isArray(getRes.body)).toBe(true);
      const homeMenu = getRes.body.find(m => m.key === "home");
      expect(homeMenu).toBeDefined();
      expect(homeMenu.type).toBe("page");
      expect(getRes.body.find(m => m.key === "dev-guide")).toMatchObject({
        parentKey: "daily",
        path: "/dev-guide",
        icon: "BookOpen"
      });

      const createRes = await request(app)
        .post("/api/menus")
        .set("Authorization", adminAuth)
        .send({
          key: "custom_group",
          label: "我的分组",
          description: "测试自定义分组",
          type: "group",
          icon: "Sparkles",
          sortOrder: 200
        })
        .expect(201);
      expect(createRes.body.item.key).toBe("custom_group");
      expect(createRes.body.item.icon).toBe("Sparkles");

      const updateRes = await request(app)
        .put("/api/menus/formatter")
        .set("Authorization", adminAuth)
        .send({
          label: "新格式化",
          description: "格式化代码",
          parentKey: "custom_group",
          icon: "Braces"
        })
        .expect(200);
      expect(updateRes.body.item.parentKey).toBe("custom_group");
      expect(updateRes.body.item.label).toBe("新格式化");

      await request(app)
        .delete("/api/menus/custom_group")
        .set("Authorization", adminAuth)
        .expect(200);

      const getResAfter = await request(app)
        .get("/api/menus")
        .set("Authorization", adminAuth)
        .expect(200);
      const updatedFormatter = getResAfter.body.find(m => m.key === "formatter");
      expect(updatedFormatter.parentKey).toBeNull();

      // 验证内置的分组 daily 也支持被删除
      await request(app)
        .delete("/api/menus/daily")
        .set("Authorization", adminAuth)
        .expect(200);

      // 验证内置分组 daily 删掉后，其子页面 doc-schedule 的 parentKey 变为 NULL
      const getResAfterDaily = await request(app)
        .get("/api/menus")
        .set("Authorization", adminAuth)
        .expect(200);
      const docSchedule = getResAfterDaily.body.find(m => m.key === "doc-schedule");
      expect(docSchedule.parentKey).toBeNull();

      // 验证非 group 且是系统内置的菜单（如 home 页面）依然拒绝被删除
      await request(app)
        .delete("/api/menus/home")
        .set("Authorization", adminAuth)
        .expect(400);

      await request(app)
        .delete("/api/menus/dev-guide")
        .set("Authorization", adminAuth)
        .expect(400);
    });
  });
});

const workPreferencesPath = "/api/auth/me/work-preferences";
const workPreferencesInput = overrides => ({ schedule: {...DEFAULT_WORK_SCHEDULE, showEarnings: true, salaryAmount: 12000, overtimeHourlyRate: 80}, skippedOvertimeDates: ["2026-11-05"], revision: 0, ...overrides });

async function workPreferencesFixture() {
  const userStore = new MemoryUserStore();
  const secondUser = await userStore.create({username: "other", displayName: "Other", role: "user", status: "active", authType: "password"});
  const sessionService = createSessionService({ store: new MemorySessionStore() });
  const authFor = async user => `Bearer ${(await sessionService.issueToken({user})).token}`;
  const firstUser = await userStore.findById(1);
  const auth = await authFor(firstUser);
  const anotherBrowser = await authFor(firstUser);
  const otherAuth = await authFor(secondUser);
  const workPreferencesStore = new MemoryWorkPreferencesStore();
  const app = createApp({userStore, roleStore: new MemoryRoleStore(), sessionService, workPreferencesStore, enableReminderScheduler: false});
  return {app, auth, anotherBrowser, otherAuth, workPreferencesStore};
}

describe("account work preferences API", () => {
  it("requires authentication for both reading and writing", async () => {
    const {app} = await workPreferencesFixture();
    await request(app).get(workPreferencesPath).expect(401);
    await request(app).put(workPreferencesPath).send(workPreferencesInput()).expect(401);
  });

  it("reads persisted settings from another login session and isolates users", async () => {
    const {app, auth, anotherBrowser, otherAuth} = await workPreferencesFixture();
    await request(app).get(workPreferencesPath).set("Authorization", auth).expect(200, {preferences: null});
    const saved = await request(app).put(workPreferencesPath).set("Authorization", auth).send(workPreferencesInput({userId: 2})).expect(200);
    expect(saved.body.preferences.revision).toBe(1);
    const read = await request(app).get(workPreferencesPath).set("Authorization", anotherBrowser).expect(200);
    expect(read.body.preferences).toEqual(saved.body.preferences);
    expect(read.headers["cache-control"]).toBe("no-store");
    await request(app).get(workPreferencesPath).set("Authorization", otherAuth).expect(200, {preferences: null});
    await request(app).put(workPreferencesPath).set("Authorization", otherAuth).send(workPreferencesInput({schedule: {...DEFAULT_WORK_SCHEDULE, salaryAmount: 5000}})).expect(200);
    expect((await request(app).get(workPreferencesPath).set("Authorization", auth)).body.preferences.schedule.salaryAmount).toBe(12000);
  });

  it("rejects concurrent initialization and stale versions without overwriting", async () => {
    const {app, auth, anotherBrowser} = await workPreferencesFixture();
    const results = await Promise.all([
      request(app).put(workPreferencesPath).set("Authorization", auth).send(workPreferencesInput()),
      request(app).put(workPreferencesPath).set("Authorization", anotherBrowser).send(workPreferencesInput({schedule: {...DEFAULT_WORK_SCHEDULE, salaryAmount: 1}}))
    ]);
    expect(results.map(res => res.status).sort()).toEqual([200, 409]);
    await request(app).put(workPreferencesPath).set("Authorization", auth).send(workPreferencesInput({revision: 1, skippedOvertimeDates: []})).expect(200);
    await request(app).put(workPreferencesPath).set("Authorization", anotherBrowser).send(workPreferencesInput({revision: 1})).expect(409);
    const read = await request(app).get(workPreferencesPath).set("Authorization", anotherBrowser).expect(200);
    expect(read.body.preferences.revision).toBe(2);
    expect(read.body.preferences.skippedOvertimeDates).toEqual([]);
  });

  it.each([
    {revision: -1}, {revision: "0"}, {revision: undefined},
    {schedule: null}, {schedule: []},
    {schedule: {...DEFAULT_WORK_SCHEDULE, workEnd: "07:00"}},
    {schedule: {...DEFAULT_WORK_SCHEDULE, overtimeDays: [9]}},
    {schedule: {...DEFAULT_WORK_SCHEDULE, showEarnings: true, salaryAmount: -1}},
    {schedule: {...DEFAULT_WORK_SCHEDULE, showEarnings: true, overtimeHourlyRate: "100"}},
    {schedule: {...DEFAULT_WORK_SCHEDULE, showEarnings: true, monthlyWorkDays: 0}},
    {skippedOvertimeDates: ["2026-02-30"]}, {skippedOvertimeDates: ["2026-1-1"]},
    {skippedOvertimeDates: Array(367).fill("2026-11-05")}
  ])("rejects invalid settings %j", async override => {
    const {app, auth, workPreferencesStore} = await workPreferencesFixture();
    await request(app).put(workPreferencesPath).set("Authorization", auth).send(workPreferencesInput(override)).expect(400);
    expect(await workPreferencesStore.get(1)).toBe(null);
  });

  it("propagates storage failures instead of claiming settings were saved", async () => {
    const {app, auth, workPreferencesStore} = await workPreferencesFixture();
    workPreferencesStore.save = async () => { throw new Error("database unavailable"); };
    await request(app).put(workPreferencesPath).set("Authorization", auth).send(workPreferencesInput()).expect(500);
  });
});

describe("MySqlWorkPreferencesStore", () => {
  it("reads only the requested user's JSON settings and database version", async () => {
    const values = workPreferencesInput();
    const pool = {execute: vi.fn().mockResolvedValue([[{schedule_json: JSON.stringify(values.schedule), skipped_overtime_dates_json: values.skippedOvertimeDates, revision: 3, updated_at: new Date("2026-11-05T00:00:00Z")} ]])};
    const store = new MySqlWorkPreferencesStore(pool);
    expect(await store.get(7)).toEqual({...values, revision: 3, updatedAt: "2026-11-05T00:00:00.000Z"});
    expect(pool.execute.mock.calls[0][0]).toContain("WHERE user_id = :userId");
    expect(pool.execute.mock.calls[0][1]).toEqual({userId: 7});
  });

  it("initializes with an insert that does not overwrite duplicate account rows", async () => {
    const pool = {execute: vi.fn().mockResolvedValueOnce([{affectedRows: 1}]).mockRejectedValueOnce(Object.assign(new Error("duplicate"), {code: "ER_DUP_ENTRY"}))};
    const store = new MySqlWorkPreferencesStore(pool);
    expect((await store.save(7, workPreferencesInput())).revision).toBe(1);
    expect(await store.save(7, workPreferencesInput())).toBe(null);
    expect(pool.execute.mock.calls[0][1].userId).toBe(7);
    expect(pool.execute.mock.calls[0][0]).not.toContain("ON DUPLICATE KEY UPDATE");
  });

  it("uses both owner and expected revision in updates and detects stale writes", async () => {
    const pool = {execute: vi.fn().mockResolvedValueOnce([{affectedRows: 1}]).mockResolvedValueOnce([{affectedRows: 0}])};
    const store = new MySqlWorkPreferencesStore(pool);
    expect((await store.save(7, workPreferencesInput({revision: 2}))).revision).toBe(3);
    expect(await store.save(7, workPreferencesInput({revision: 2}))).toBe(null);
    expect(pool.execute.mock.calls[0][0]).toContain("WHERE user_id = :userId AND revision = :revision");
    expect(pool.execute.mock.calls[0][1]).toMatchObject({userId: 7, revision: 2});
  });

  it("does not hide database errors other than duplicate initialization", async () => {
    const pool = {execute: vi.fn().mockRejectedValue(new Error("connection lost"))};
    await expect(new MySqlWorkPreferencesStore(pool).save(7, workPreferencesInput())).rejects.toThrow("connection lost");
  });

  it("normalizes old settings and strips client-supplied ownership fields", () => {
    const normalized = normalizeWorkPreferences(workPreferencesInput({schedule: {workStart: "09:00", overtimeEnabled: false, overtimeEnd: ""}, userId: 123, skippedOvertimeDates: ["2026-11-05", "2026-11-05"]}));
    expect(normalized.schedule.workStart).toBe("09:00");
    expect(normalized.schedule.showEarnings).toBe(false);
    expect(normalized.schedule.overtimeEnd).toBe("20:30");
    expect(normalized.skippedOvertimeDates).toEqual(["2026-11-05"]);
    expect(normalized.userId).toBeUndefined();
  });
});

describe("Home Preferences API and store", () => {
  const homePreferencesPath = "/api/auth/me/home-preferences";

  async function homePreferencesFixture() {
    const userStore = new MemoryUserStore();
    const secondUser = await userStore.create({ username: "bob", displayName: "Bob", role: "user", status: "active", authType: "password" });
    const sessionService = createSessionService({ store: new MemorySessionStore() });
    const authFor = async user => `Bearer ${(await sessionService.issueToken({ user })).token}`;
    const firstUser = await userStore.findById(1);
    const homePreferencesStore = new MemoryHomePreferencesStore();
    const app = createApp({ userStore, roleStore: new MemoryRoleStore(), sessionService, homePreferencesStore, enableReminderScheduler: false });
    return {
      app,
      homePreferencesStore,
      auth: await authFor(firstUser),
      anotherBrowser: await authFor(firstUser),
      otherAuth: await authFor(secondUser)
    };
  }

  it("requires authentication to read or update home preferences", async () => {
    const { app } = await homePreferencesFixture();
    await request(app).get(homePreferencesPath).expect(401);
    await request(app).put(homePreferencesPath).send({ fluidBackgroundEnabled: false }).expect(401);
  });

  it("defaults fluid background to enabled and isolates saved preferences per user", async () => {
    const { app, auth, anotherBrowser, otherAuth } = await homePreferencesFixture();
    await request(app).get(homePreferencesPath).set("Authorization", auth).expect(200, { preferences: { fluidBackgroundEnabled: true } });

    const saved = await request(app).put(homePreferencesPath).set("Authorization", auth).send({ fluidBackgroundEnabled: false, userId: 2 }).expect(200);
    expect(saved.body.preferences).toEqual({ fluidBackgroundEnabled: false });

    const readAgain = await request(app).get(homePreferencesPath).set("Authorization", anotherBrowser).expect(200);
    expect(readAgain.body.preferences).toEqual({ fluidBackgroundEnabled: false });
    expect(readAgain.headers["cache-control"]).toBe("no-store");

    await request(app).get(homePreferencesPath).set("Authorization", otherAuth).expect(200, { preferences: { fluidBackgroundEnabled: true } });
    await request(app).put(homePreferencesPath).set("Authorization", otherAuth).send({ fluidBackgroundEnabled: true }).expect(200);
    expect((await request(app).get(homePreferencesPath).set("Authorization", auth)).body.preferences).toEqual({ fluidBackgroundEnabled: false });
  });

  it.each([null, {}, { fluidBackgroundEnabled: "false" }, { fluidBackgroundEnabled: 0 }])("rejects invalid home preference payload %j", async payload => {
    const { app, auth } = await homePreferencesFixture();
    await request(app).put(homePreferencesPath).set("Authorization", auth).send(payload).expect(400);
  });

  it("reads and persists per-user row in MySqlHomePreferencesStore", async () => {
    const pool = {
      execute: vi.fn()
        .mockResolvedValueOnce([[{ fluid_background_enabled: 0 }]])
        .mockResolvedValueOnce([[]])
        .mockResolvedValueOnce([{ affectedRows: 1 }])
    };
    const store = new MySqlHomePreferencesStore(pool);
    expect(await store.get(7)).toEqual({ fluidBackgroundEnabled: false });
    expect(await store.get(8)).toEqual(DEFAULT_HOME_PREFERENCES);
    expect(await store.save(7, normalizeHomePreferences({ fluidBackgroundEnabled: false }))).toEqual({ fluidBackgroundEnabled: false });
    expect(pool.execute.mock.calls[2][1]).toEqual({ userId: 7, fluidEnabled: 0 });
  });
});
