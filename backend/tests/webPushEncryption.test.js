import { createECDH, createPublicKey, randomBytes, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import webpush from "web-push";
import ece from "http_ece";
import { createWebPushService } from "../src/webPushService.js";

// 使用真实发送库构造请求并在本地解密/验签；不调用 sendNotification，不发送网络请求。
describe("真实 Web Push 库离线兼容性", () => {
  it("默认加载器能加载已安装的发送库", async () => {
    const vapid = webpush.generateVAPIDKeys();
    const service = createWebPushService({ env: {
      WEB_PUSH_ENABLED: "true", WEB_PUSH_CONTACT: "https://www.maflash.online",
      WEB_PUSH_VAPID_PUBLIC_KEY: vapid.publicKey, WEB_PUSH_VAPID_PRIVATE_KEY: vapid.privateKey
    } });
    expect(await service.status()).toMatchObject({ enabled: true, publicKey: vapid.publicKey });
  });

  it.each([
    "https://web.push.apple.com/offline-test",
    "https://fcm.googleapis.com/fcm/send/offline-test",
    "https://wns2-test.notify.windows.com/w/?token=offline-test"
  ])("生成可解密且 VAPID 签名正确的请求：%s", async (endpoint) => {
    const vapid = webpush.generateVAPIDKeys();
    const recipient = createECDH("prime256v1"); recipient.generateKeys();
    const auth = randomBytes(16).toString("base64url");
    const subscription = { endpoint, keys: { p256dh: recipient.getPublicKey().toString("base64url"), auth } };
    const payload = { title: "共同待办提醒", body: "所有有效成员均接收提醒。", url: "/personal-todo?todoId=7&date=2026-09-08" };
    let details;
    const service = createWebPushService({ env: {
      WEB_PUSH_ENABLED: "true", WEB_PUSH_CONTACT: "https://www.maflash.online",
      WEB_PUSH_VAPID_PUBLIC_KEY: vapid.publicKey, WEB_PUSH_VAPID_PRIVATE_KEY: vapid.privateKey
    }, loadLibrary: async () => ({ sendNotification: (sub, body, options) => {
      details = webpush.generateRequestDetails(sub, body, options);
      return Promise.resolve({ statusCode: 201 });
    } }) });
    await service.send(subscription, payload, { ttl: 60 });
    expect(details.method).toBe("POST");
    expect(details.headers.TTL).toBe(60);
    expect(details.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(details.body.includes(Buffer.from(payload.body))).toBe(false);
    const plaintext = ece.decrypt(details.body, { version: "aes128gcm", privateKey: recipient, authSecret: auth });
    expect(JSON.parse(plaintext.toString("utf8"))).toEqual(payload);

    const authorization = details.headers.Authorization;
    const token = authorization.match(/^vapid t=([^,]+)/)[1];
    const [header, body, signature] = token.split(".");
    const claims = JSON.parse(Buffer.from(body, "base64url"));
    expect(claims.aud).toBe(new URL(endpoint).origin);
    expect(claims.sub).toBe("https://www.maflash.online");
    expect(claims.exp).toBeGreaterThan(Date.now() / 1000);
    const publicBytes = Buffer.from(vapid.publicKey, "base64url");
    const publicKey = createPublicKey({ format: "jwk", key: {
      kty: "EC", crv: "P-256", x: publicBytes.subarray(1, 33).toString("base64url"), y: publicBytes.subarray(33).toString("base64url")
    } });
    expect(verify("sha256", Buffer.from(`${header}.${body}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
  });
});
