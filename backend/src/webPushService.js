import { createECDH } from "node:crypto";
import { describeWebPushError, logWebPushFailure } from "./webPushErrors.js";

function inputError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

// 只允许浏览器厂商的 HTTPS 推送地址，避免把订阅接口变成任意 URL 请求器。
export function validatePushEndpoint(value) {
  if (typeof value !== "string" || value.length > 2048) throw inputError("推送地址不正确。");
  let url;
  try { url = new URL(value); } catch { throw inputError("推送地址不正确。"); }
  const host = url.hostname.toLowerCase();
  const allowed = host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com"
    || host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com");
  if (!allowed || url.protocol !== "https:" || url.username || url.password
    || (url.port && url.port !== "443") || url.hash) throw inputError("不支持此推送服务地址。");
  return url.href;
}

function decodeKey(value, length) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw inputError("推送订阅密钥不正确。");
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length !== length || bytes.toString("base64url") !== value) throw inputError("推送订阅密钥不正确。");
  return bytes;
}

export function validatePushSubscription(value) {
  const endpoint = validatePushEndpoint(value?.endpoint);
  const publicKey = decodeKey(value?.keys?.p256dh, 65);
  decodeKey(value?.keys?.auth, 16);
  try {
    // 验证 P-256 点，发送阶段不接受伪造或无效的加密公钥。
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    ecdh.computeSecret(publicKey);
  } catch { throw inputError("推送订阅公钥不正确。"); }
  return { endpoint, keys: { p256dh: value.keys.p256dh, auth: value.keys.auth } };
}

export function createWebPushService({ env = process.env, loadLibrary = () => import("web-push") } = {}) {
  const enabled = env.WEB_PUSH_ENABLED === "true";
  const publicKey = env.WEB_PUSH_VAPID_PUBLIC_KEY || "";
  const privateKey = env.WEB_PUSH_VAPID_PRIVATE_KEY || "";
  const subject = env.WEB_PUSH_CONTACT || "";
  // 可选的服务端 HTTP(S) 代理；默认直连，地址/凭据不返回前端或写入日志。
  const proxy = String(env.WEB_PUSH_PROXY || "").trim();
  let libraryPromise;
  const load = () => libraryPromise ||= loadLibrary().then((mod) => mod.default || mod).catch((error) => {
    libraryPromise = null;
    throw error;
  });
  function configurationError() {
    if (!enabled) return "服务器尚未开启设备推送，站内通知仍可使用。";
    if (proxy) {
      try {
        const url = new URL(proxy);
        if (!["http:", "https:"].includes(url.protocol) || !url.hostname
          || (url.pathname && url.pathname !== "/") || url.search || url.hash) throw new Error("proxy");
      } catch { return "服务器推送代理地址不正确，请使用 HTTP 或 HTTPS 代理。"; }
    }
    try {
      const publicBytes = decodeKey(publicKey, 65);
      const ecdh = createECDH("prime256v1");
      ecdh.setPrivateKey(decodeKey(privateKey, 32));
      if (!ecdh.getPublicKey().equals(publicBytes)) throw new Error("key mismatch");
      const contact = new URL(subject);
      if (!["mailto:", "https:"].includes(contact.protocol) || !contact.pathname) throw new Error("contact");
    } catch { return "服务器推送密钥或联系地址尚未正确配置。"; }
    return "";
  }
  const reason = configurationError();
  return {
    enabled: enabled && !reason,
    async status() {
      if (reason) return { enabled: false, publicKey: "", message: reason };
      try { await load(); }
      catch { return { enabled: false, publicKey: "", message: "服务器推送依赖尚未安装。" }; }
      return { enabled: true, publicKey, message: "" };
    },
    async send(subscription, payload, { ttl = 900 } = {}) {
      if (reason) throw inputError(reason, 503);
      const safeSubscription = validatePushSubscription(subscription);
      const library = await load();
      return library.sendNotification(safeSubscription, JSON.stringify(payload), {
        vapidDetails: { subject, publicKey, privateKey },
        TTL: Math.max(1, Math.min(900, Math.floor(ttl))),
        timeout: 10_000,
        urgency: "normal",
        ...(proxy ? { proxy } : {})
      });
    }
  };
}

export function startWebPushWorker({ store, service, agendaInbox = null, enabled = true, intervalMs = 15_000, logger = console }) {
  let running = false;
  let stopped = false;
  const tick = async () => {
    if (running || stopped || !service.enabled) return;
    running = true;
    try {
      if (!(await service.status()).enabled) return;
      await store.ensureSchema();
      // 每次只领取一条，租约不会在前序网络请求中消耗。
      for (let count = 0; count < 20 && !stopped; count += 1) {
        const job = await store.claim(agendaInbox);
        if (!job) break;
        if (job.uncertain) { await store.finish(job, "unknown"); continue; }
        if (!job.eligible) { await store.finish(job, "canceled"); continue; }
        try {
          await service.send(job.subscription, job.payload, { ttl: job.ttl });
          await store.finish(job, "sent");
        } catch (error) {
          logWebPushFailure(logger, "reminder", describeWebPushError(error, job.subscription?.endpoint));
          const status = Number(error.statusCode) || 0;
          if (job.agenda && !status) {
            await store.finish(job, "unknown", 0);
            continue;
          }
          const gone = status === 404 || status === 410;
          if (gone) await store.invalidate(job.subscriptionId, job.bindingVersion);
          const retry = !gone && (status === 0 || status === 429 || status >= 500) && job.attempts < 3;
          await store.finish(job, retry ? "pending" : "failed", status);
        }
      }
    } catch (error) {
      // 不把含 endpoint / 密钥的网络错误正文写入日志。
      logger.error?.("设备推送调度失败", { code: error?.code || "PUSH_WORKER_ERROR" });
    } finally { running = false; }
  };
  const timer = enabled && service.enabled ? setInterval(() => void tick(), intervalMs) : null;
  timer?.unref?.();
  return { tick, stop() { stopped = true; if (timer) clearInterval(timer); } };
}
