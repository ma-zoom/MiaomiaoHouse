import { reactive } from "vue";
import { deletePushSubscription, getCurrentPushSubscription, getPushSettings, savePushSubscription, sendPushTest } from "../api/client.js";

const OWNER_KEY = "ma-push-device-owner";
export const devicePush = reactive({ ready: false, subscribed: false, busy: false, message: "正在检查设备通知…", error: "", token: "" });
let registration = null;
let publicKey = "";
let preparing = null;
let foregroundToken = "";
let foregroundMaxId = 0;

export function supportsPageNotifications() {
  const mobile = /iPad|iPhone|iPod|Android/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return window.isSecureContext && "Notification" in window && !mobile;
}

export function announcePageNotifications(items, token, onCalendarReminder) {
  const maxId = items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
  if (foregroundToken !== token) { foregroundToken = token; foregroundMaxId = maxId; return; }
  const fresh = items.filter((item) => Number(item.id) > foregroundMaxId && !item.isRead);
  foregroundMaxId = Math.max(foregroundMaxId, maxId);
  // 侧栏与移动顶栏共用同一轮询水位，只提示一次。日程不进入待办设备推送队列。
  const isCalendar = item => item.type === "calendar_reminder" || (item.type === "agenda_reminder" && !item.workspaceId);
  const calendar = fresh.filter(isCalendar);
  const visible = !globalThis.document?.hidden;
  if (calendar.length && visible) onCalendarReminder?.(calendar);
  if (devicePush.subscribed || !supportsPageNotifications() || Notification.permission !== "granted") return;
  for (const item of fresh.filter((item) => !visible || !isCalendar(item)).slice(0, 3)) {
    try { new Notification(item.title, { body: item.body, tag: `ma-notification-${item.id}`, icon: "/icons/icon-192.png" }); }
    catch { /* 页面通知失败不影响站内记录。 */ }
  }
}

export function cancelDevicePushOperations() {
  // 取消正在进行的授权/保存，不删除自然过期会话的有效设备订阅。
  devicePush.token = "";
  devicePush.ready = false;
}

function decodePublicKey(value) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function unsupportedReason() {
  if (!window.isSecureContext) return "设备通知需要 HTTPS，请使用安全地址访问。";
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (ios && !standalone) return "iPhone 请先在 Safari 分享菜单中选择“添加到主屏幕”，再从主屏幕打开并开启通知（需 iOS 16.4 或以上）。";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "当前浏览器不支持设备推送，站内通知仍可使用。";
  if (!import.meta.env.PROD) return "设备推送请在 HTTPS 的正式构建或预览环境中开启。";
  if (Notification.permission === "denied") return "系统通知已被拒绝，请到浏览器或系统的通知设置中重新允许。";
  return "";
}

async function activeRegistration() {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (!existing) await navigator.serviceWorker.register("/sw.js");
  let timer;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("通知服务准备超时，请刷新后重试。")), 10_000); })
    ]);
  } finally { clearTimeout(timer); }
}

// 顶栏和侧栏共用一份状态，避免同时授权或创建重复订阅。
export function prepareDevicePush(token, userId) {
  if (preparing?.token === token) return preparing.promise;
  if (devicePush.token !== token) devicePush.subscribed = false;
  devicePush.token = token;
  devicePush.ready = false;
  const promise = (async () => {
    try {
      const reason = unsupportedReason();
      if (reason) { devicePush.message = reason; return; }
      const reg = await activeRegistration();
      if (devicePush.token !== token) return;
      let subscription = await reg.pushManager.getSubscription();
      // 账号切换时先取消前一账号的本地订阅；会话自然过期不取消后台提醒。
      if (subscription && localStorage.getItem(OWNER_KEY) !== String(userId)) {
        await subscription.unsubscribe();
        subscription = null;
        localStorage.removeItem(OWNER_KEY);
      }
      const settings = subscription
        ? await getCurrentPushSubscription(token, subscription.endpoint) : await getPushSettings(token);
      if (devicePush.token !== token) return;
      registration = reg;
      publicKey = settings.publicKey || "";
      devicePush.subscribed = !!settings.subscribed;
      devicePush.ready = settings.enabled && !!publicKey;
      devicePush.message = settings.enabled
        ? (devicePush.subscribed ? "本设备已开启通知，页面关闭后也可接收提醒。" : "开启后，本设备可接收个人及共同待办提醒。")
        : settings.message;
    } catch (error) {
      if (devicePush.token === token) devicePush.message = error.message || "无法检查设备通知，请稍后重试。";
    }
  })().finally(() => { if (preparing?.promise === promise) preparing = null; });
  preparing = { token, promise };
  return promise;
}

export async function enableDevicePush(token, userId) {
  if (devicePush.busy || !devicePush.ready || devicePush.token !== token) return;
  devicePush.busy = true;
  devicePush.error = "";
  let subscription;
  try {
    // 直接在按钮点击中请求授权；不先等待网络，保留 iOS 的用户手势。
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("尚未允许系统通知，可在设备通知设置中调整。");
    if (devicePush.token !== token) return;
    subscription = await registration.pushManager.getSubscription();
    const expectedKey = decodePublicKey(publicKey);
    const existingKey = subscription?.options?.applicationServerKey;
    if (subscription && (!existingKey || String(new Uint8Array(existingKey)) !== String(expectedKey))) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: expectedKey });
    if (devicePush.token !== token) { await subscription.unsubscribe(); return; }
    await savePushSubscription(token, subscription.toJSON());
    if (devicePush.token !== token) { await subscription.unsubscribe(); return; }
    localStorage.setItem(OWNER_KEY, String(userId));
    devicePush.subscribed = true;
    devicePush.message = "本设备已开启通知，页面关闭后也可接收提醒。";
  } catch (error) {
    devicePush.error = error.message || "开启通知失败，请稍后重试。";
  } finally { devicePush.busy = false; }
}

export async function disableDevicePush(token) {
  devicePush.busy = true;
  devicePush.error = "";
  try {
    const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration("/") : null;
    const subscription = await reg?.pushManager?.getSubscription();
    if (subscription) {
      // 即使服务器断网，也尝试取消浏览器订阅，避免退出后继续接收。
      const results = await Promise.allSettled([
        deletePushSubscription(token, subscription.endpoint), subscription.unsubscribe()
      ]);
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
    }
    localStorage.removeItem(OWNER_KEY);
    devicePush.subscribed = false;
    devicePush.message = "本设备通知已关闭，站内通知仍会保留。";
  } catch (error) {
    devicePush.error = error.message || "关闭通知失败，请重试。";
    throw error;
  } finally { devicePush.busy = false; }
}

export async function testDevicePush(token) {
  if (devicePush.busy || !devicePush.subscribed) return;
  devicePush.busy = true;
  devicePush.error = "";
  try {
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) throw new Error("设备订阅已失效，请重新开启通知。");
    const result = await sendPushTest(token, subscription.endpoint);
    devicePush.message = result.message;
  } catch (error) { devicePush.error = error.message || "测试通知发送失败。"; }
  finally { devicePush.busy = false; }
}
