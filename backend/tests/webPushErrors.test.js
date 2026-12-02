import { describe, expect, it, vi } from "vitest";
import { describeWebPushError, logWebPushFailure } from "../src/webPushErrors.js";
import { createWebPushService } from "../src/webPushService.js";
import webpush from "web-push";
import { randomBytes } from "node:crypto";

const endpoint = "https://fcm.googleapis.com/fcm/send/private-subscription-token";

describe("推送故障分类", () => {
  it.each([
    [{ code: "ETIMEDOUT" }, "PUSH_NETWORK_TIMEOUT"],
    [new Error("Socket timeout"), "PUSH_NETWORK_TIMEOUT"],
    [{ code: "ENOTFOUND" }, "PUSH_DNS_ERROR"],
    [{ code: "EAI_AGAIN" }, "PUSH_DNS_ERROR"],
    [{ code: "ECONNRESET" }, "PUSH_NETWORK_ERROR"],
    [{ code: "ENETUNREACH" }, "PUSH_NETWORK_ERROR"],
    [{ code: "CERT_HAS_EXPIRED" }, "PUSH_TLS_ERROR"],
    [{ statusCode: 401 }, "PUSH_AUTH_REJECTED"],
    [{ statusCode: 403 }, "PUSH_AUTH_REJECTED"],
    [{ statusCode: 404 }, "PUSH_SUBSCRIPTION_EXPIRED"],
    [{ statusCode: 410 }, "PUSH_SUBSCRIPTION_EXPIRED"],
    [{ statusCode: 429 }, "PUSH_RATE_LIMITED"],
    [{ statusCode: 503 }, "PUSH_PROVIDER_UNAVAILABLE"],
    [{ statusCode: 400 }, "PUSH_REQUEST_REJECTED"],
    [{ code: "ERR_MODULE_NOT_FOUND" }, "PUSH_LIBRARY_LOAD_FAILED"],
    [{ status: 400 }, "PUSH_SUBSCRIPTION_INVALID"],
    [new Error("unexpected error"), "PUSH_SEND_FAILED"]
  ])("分类 %#", (error, code) => {
    expect(describeWebPushError(error, endpoint)).toMatchObject({ code, serviceHost: "fcm.googleapis.com" });
  });
  it("识别 Node 多地址连接的 AggregateError", () => {
    const error = new AggregateError([{ code: "ENETUNREACH" }, { code: "ETIMEDOUT" }]);
    expect(describeWebPushError(error, endpoint).code).toBe("PUSH_NETWORK_TIMEOUT");
  });
  it("限制递归且不会输出任意错误码、URL、正文、密钥或堆栈", () => {
    const secret = "must-never-leak";
    const error = { message: secret, code: secret, body: secret, endpoint: `${endpoint}${secret}`, stack: secret };
    error.cause = error;
    const failure = describeWebPushError(error, endpoint);
    const logger = { warn: vi.fn() };
    logWebPushFailure(logger, "test", failure);
    const output = JSON.stringify({ failure, calls: logger.warn.mock.calls });
    expect(output).not.toContain(secret);
    expect(output).not.toContain("private-subscription-token");
  });
});

describe("服务端推送代理", () => {
  function fixture(proxy) {
    const vapid = webpush.generateVAPIDKeys();
    const sendNotification = vi.fn(async () => ({ statusCode: 201 }));
    const service = createWebPushService({ env: {
      WEB_PUSH_ENABLED: "true", WEB_PUSH_VAPID_PUBLIC_KEY: vapid.publicKey,
      WEB_PUSH_VAPID_PRIVATE_KEY: vapid.privateKey, WEB_PUSH_CONTACT: "https://www.maflash.online",
      ...(proxy === undefined ? {} : { WEB_PUSH_PROXY: proxy })
    }, loadLibrary: async () => ({ sendNotification }) });
    return { service, sendNotification };
  }
  const subscription = () => ({ endpoint, keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") } });
  it("未配置代理时保留直连", async () => {
    const { service, sendNotification } = fixture(); await service.send(subscription(), { title: "test" });
    expect(sendNotification.mock.calls[0][2]).not.toHaveProperty("proxy");
  });
  it("HTTP 代理传给真实库支持的 proxy 选项，不向客户端暴露凭据", async () => {
    const proxy = "http://proxy-user:private-password@proxy.example.com:8080";
    const { service, sendNotification } = fixture(proxy);
    await service.send(subscription(), { title: "test" });
    expect(sendNotification.mock.calls[0][2].proxy).toBe(proxy);
    expect(JSON.stringify(await service.status())).not.toContain("private-password");
  });
  it.each(["socks5://localhost:1080", "not-a-url", "http://proxy.example.com/config", "https://proxy.example.com/?secret=test"])("拒绝无效或未支持的代理 %s", async (proxy) => {
    const { service, sendNotification } = fixture(proxy);
    expect(await service.status()).toMatchObject({ enabled: false });
    await expect(service.send(subscription(), {})).rejects.toThrow("代理地址不正确");
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
