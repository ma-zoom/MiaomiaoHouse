import { createECDH, randomBytes } from "node:crypto";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createWebPushService, startWebPushWorker, validatePushEndpoint, validatePushSubscription } from "../src/webPushService.js";
import { registerWebPushRoutes } from "../src/webPushRoutes.js";
import { MySqlWebPushStore } from "../src/webPushStore.js";

function keys() {
  const pair = createECDH("prime256v1"); pair.generateKeys();
  return { publicKey: pair.getPublicKey().toString("base64url"), privateKey: pair.getPrivateKey().toString("base64url") };
}
function subscription() {
  return { endpoint: "https://web.push.apple.com/example", keys: { p256dh: keys().publicKey, auth: randomBytes(16).toString("base64url") } };
}
function serviceFixture() {
  const pair = keys();
  const sendNotification = vi.fn(async () => ({ statusCode: 201 }));
  const service = createWebPushService({ env: { WEB_PUSH_ENABLED: "true", WEB_PUSH_CONTACT: "mailto:test@example.com",
    WEB_PUSH_VAPID_PUBLIC_KEY: pair.publicKey, WEB_PUSH_VAPID_PRIVATE_KEY: pair.privateKey },
  loadLibrary: async () => ({ sendNotification }) });
  return { service, sendNotification, pair };
}

describe("Web Push 发送适配", () => {
  it("默认关闭，不加载依赖或产生网络请求", async () => {
    const loadLibrary = vi.fn();
    const service = createWebPushService({ env: {}, loadLibrary });
    expect((await service.status()).enabled).toBe(false);
    expect(loadLibrary).not.toHaveBeenCalled();
  });
  it("发送有效载荷及 TTL/超时/VAPID 参数", async () => {
    const { service, sendNotification, pair } = serviceFixture();
    const sub = subscription();
    await service.send(sub, { title: "测试" }, { ttl: 60 });
    expect(sendNotification).toHaveBeenCalledWith(sub, JSON.stringify({ title: "测试" }), expect.objectContaining({
      TTL: 60, timeout: 10000, vapidDetails: expect.objectContaining(pair)
    }));
  });
  it.each(["http://web.push.apple.com/x", "https://127.0.0.1/x", "https://web.push.apple.com.evil.test/x", "https://fcm.googleapis.com:444/x", "https://u:p@fcm.googleapis.com/x"])("拒绝非厂商或不安全 endpoint：%s", (endpoint) => {
    expect(() => validatePushEndpoint(endpoint)).toThrow();
  });
  it("拒绝无效加密密钥", () => {
    expect(() => validatePushSubscription({ ...subscription(), keys: { p256dh: "invalid", auth: "invalid" } })).toThrow();
  });
  it("缺失发送依赖时提供可理解的未启用状态", async () => {
    const pair = keys();
    const service = createWebPushService({ env: { WEB_PUSH_ENABLED: "true", WEB_PUSH_CONTACT: "mailto:test@example.com",
      WEB_PUSH_VAPID_PUBLIC_KEY: pair.publicKey, WEB_PUSH_VAPID_PRIVATE_KEY: pair.privateKey }, loadLibrary: async () => { throw new Error("missing"); } });
    expect(await service.status()).toMatchObject({ enabled: false, message: "服务器推送依赖尚未安装。" });
  });
});

describe("推送投递与重试", () => {
  function fixture(error = null, extra = {}) {
    const job = { id: 1, eligible: true, attempts: 1, subscriptionId: 8, bindingVersion: 2, subscription: subscription(), payload: { title: "任务" }, ttl: 50, ...extra };
    const store = { ensureSchema: vi.fn(), claim: vi.fn().mockResolvedValueOnce(job).mockResolvedValue(null), finish: vi.fn(), invalidate: vi.fn() };
    const service = { enabled: true, status: async () => ({ enabled: true }), send: error ? vi.fn().mockRejectedValue(error) : vi.fn() };
    return { store, service, job, worker: startWebPushWorker({ store, service, enabled: false }) };
  }
  it("成功受理后标记 sent", async () => {
    const { worker, store, job } = fixture(); await worker.tick();
    expect(store.finish).toHaveBeenCalledWith(job, "sent");
  });
  it.each([0, 429, 503])("网络或服务错误 %s 可重试", async (statusCode) => {
    const { worker, store, job } = fixture({ statusCode }); await worker.tick();
    expect(store.finish).toHaveBeenCalledWith(job, "pending", statusCode);
  });
  it("第三次失败后停止重试", async () => {
    const { worker, store, job } = fixture({ statusCode: 503 }, { attempts: 3 }); await worker.tick();
    expect(store.finish).toHaveBeenCalledWith(job, "failed", 503);
  });
  it("失效订阅只注销原绑定版本", async () => {
    const { worker, store, job } = fixture({ statusCode: 410 }); await worker.tick();
    expect(store.invalidate).toHaveBeenCalledWith(8, 2);
    expect(store.finish).toHaveBeenCalledWith(job, "failed", 410);
  });
  it("成员退出、待办改变或设备换绑后已无资格的任务不发送", async () => {
    const { worker, store, service, job } = fixture(null, { eligible: false }); await worker.tick();
    expect(service.send).not.toHaveBeenCalled();
    expect(store.finish).toHaveBeenCalledWith(job, "canceled");
  });
});

describe("推送接口隔离（模拟存储/推送，无真实网络投递）", () => {
  function fixture() {
    const app = express(); app.use(express.json());
    const sub = subscription();
    const store = { save: vi.fn(), disable: vi.fn(), current: vi.fn(async (userId) => userId === 1 ? { id: 5, bindingVersion: 1, subscription: sub } : null), reserveTest: vi.fn(async () => true), invalidate: vi.fn() };
    const service = { status: async () => ({ enabled: true, publicKey: keys().publicKey }), send: vi.fn() };
    const logger = { warn: vi.fn() };
    registerWebPushRoutes(app, { store, service, logger, requireAuth: (req, res, next) => {
      const userId = Number(req.headers["x-test-user"]);
      if (!userId) return res.sendStatus(401);
      req.auth = { session: { user: { id: userId } } }; next();
    } });
    return { app, store, service, sub, logger };
  }
  it("所有推送接口要求登录", async () => {
    const { app, service } = fixture();
    await request(app).get("/api/notification-push").expect(401);
    await request(app).put("/api/notification-push/current").expect(401);
    await request(app).delete("/api/notification-push/current").expect(401);
    await request(app).post("/api/notification-push/current").expect(401);
    await request(app).post("/api/notification-push/test").expect(401);
    expect(service.send).not.toHaveBeenCalled();
  });
  it("忽略客户端 userId，订阅绑定已认证用户", async () => {
    const { app, store, sub } = fixture();
    await request(app).put("/api/notification-push/current").set("x-test-user", "2").send({ userId: 1, subscription: sub }).expect(200);
    expect(store.save).toHaveBeenCalledWith(2, sub);
  });
  it("不能向其他用户的设备发送测试通知", async () => {
    const { app, service, sub } = fixture();
    await request(app).post("/api/notification-push/test").set("x-test-user", "2").send({ endpoint: sub.endpoint }).expect(404);
    expect(service.send).not.toHaveBeenCalled();
  });
  it("取消订阅也限定当前用户", async () => {
    const { app, store, sub } = fixture();
    await request(app).delete("/api/notification-push/current").set("x-test-user", "2").send({ endpoint: sub.endpoint }).expect(200);
    expect(store.disable).toHaveBeenCalledWith(2, sub.endpoint);
  });
  it("测试通知限流", async () => {
    const { app, store, service, sub } = fixture(); store.reserveTest.mockResolvedValue(false);
    await request(app).post("/api/notification-push/test").set("x-test-user", "1").send({ endpoint: sub.endpoint }).expect(429);
    expect(service.send).not.toHaveBeenCalled();
  });
  it("连接超时返回明确的网络提示和不含订阅秘密的日志", async () => {
    const { app, service, sub, logger } = fixture();
    const secret = "do-not-expose-subscription-token";
    service.send.mockRejectedValue(Object.assign(new Error(`failed ${secret}`), { code: "ETIMEDOUT", endpoint: `https://web.push.apple.com/${secret}`, body: secret }));
    const response = await request(app).post("/api/notification-push/test").set("x-test-user", "1").send({ endpoint: sub.endpoint }).expect(504);
    expect(response.body).toMatchObject({ code: "PUSH_NETWORK_TIMEOUT", serviceHost: "web.push.apple.com" });
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(JSON.stringify({ response: response.body, logs: logger.warn.mock.calls })).not.toContain(secret);
  });
  it.each([401, 403])("厂商 HTTP %s 不误报为本站登录失效", async (statusCode) => {
    const { app, service, sub, store } = fixture();
    service.send.mockRejectedValue({ statusCode, body: "private-provider-response" });
    const response = await request(app).post("/api/notification-push/test").set("x-test-user", "1").send({ endpoint: sub.endpoint }).expect(502);
    expect(response.body).toMatchObject({ code: "PUSH_AUTH_REJECTED", upstreamStatus: statusCode });
    expect(store.invalidate).not.toHaveBeenCalled();
    expect(JSON.stringify(response.body)).not.toContain("private-provider-response");
  });
  it("404/410 保留订阅清理行为", async () => {
    const { app, service, sub, store } = fixture(); service.send.mockRejectedValue({ statusCode: 410 });
    const response = await request(app).post("/api/notification-push/test").set("x-test-user", "1").send({ endpoint: sub.endpoint }).expect(410);
    expect(response.body.code).toBe("PUSH_SUBSCRIPTION_EXPIRED");
    expect(store.invalidate).toHaveBeenCalledWith(5, 1);
  });
});

describe("持久化投递约束", () => {
  it("任务写入复用通知事务，并设置原提醒时间后的过期窗口", async () => {
    const connection = { query: vi.fn() };
    const store = new MySqlWebPushStore({ query: vi.fn() });
    await store.enqueue({ id: 10 }, { workspace_id: 2, remind_at: "2026-09-08 09:00:00" }, 3, connection);
    const [sql, values] = connection.query.mock.calls[0];
    expect(sql).toContain("binding_version");
    expect(sql).toContain("INTERVAL 15 MINUTE");
    expect(values).toMatchObject({ notificationId: 10, workspaceId: 2, userId: 3 });
  });
  it("领取连接提交并释放后，再做成员/设备/过期状态检查", async () => {
    const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(),
      query: vi.fn().mockResolvedValueOnce([[{ id: 1 }]]).mockResolvedValue([{}]) };
    const pool = { getConnection: async () => connection, query: vi.fn(async () => [[{ id: 1, eligible: 0, attempts: 1 }]]) };
    const store = new MySqlWebPushStore(pool);
    expect((await store.claim()).eligible).toBe(false);
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
    expect(connection.query.mock.calls[0][0]).toContain("SKIP LOCKED");
    const sql = pool.query.mock.calls[0][0];
    expect(sql).toContain("s.binding_version = d.binding_version");
    expect(sql).toContain("m.is_active = 1");
    expect(sql).toContain("t.remind_at = d.remind_at");
    expect(sql).toContain("d.expires_at > NOW(3)");
  });
});
