import { readFileSync } from "node:fs";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readTodoNotificationTarget } from "../../frontend/src/utils/todoNotificationLink.js";

vi.mock("../../frontend/src/api/client.js", () => ({
  deletePushSubscription: vi.fn(), getCurrentPushSubscription: vi.fn(), getPushSettings: vi.fn(),
  savePushSubscription: vi.fn(), sendPushTest: vi.fn()
}));
import * as api from "../../frontend/src/api/client.js";
import { announcePageNotifications, devicePush, prepareDevicePush, enableDevicePush, disableDevicePush, cancelDevicePushOperations } from "../../frontend/src/utils/deviceNotifications.js";

describe("通知链接", () => {
  it("解析有效待办、日期和工作区", () => {
    expect(readTodoNotificationTarget("?todoId=7&date=2026-09-08&workspaceId=3")).toEqual({ todoId: 7, todoDate: "2026-09-08", workspaceId: 3 });
  });
  it.each(["?todoId=-1&date=2026-09-08", "?todoId=7&date=2026-02-31", "?todoId=7&date=bad", ""])("忽略损坏的通知链接 %s", (search) => {
    expect(readTodoNotificationTarget(search)).toBeNull();
  });
});

describe("Service Worker（VM 模拟，不使用浏览器插件）", () => {
  function fixture() {
    const handlers = {};
    const showNotification = vi.fn();
    const focus = vi.fn();
    const navigate = vi.fn(async () => ({ focus }));
    const openWindow = vi.fn();
    const self = { location: { origin: "https://ma.example.com" }, addEventListener: (type, fn) => { handlers[type] = fn; },
      registration: { showNotification }, clients: { matchAll: async () => [{ url: "https://ma.example.com/", navigate }], openWindow } };
    vm.runInNewContext(readFileSync(new URL("../../frontend/public/sw.js", import.meta.url), "utf8"), { self, URL });
    return { handlers, showNotification, focus, navigate, openWindow };
  }
  it("Push 通过 showNotification 展示，携带通知深链", async () => {
    const { handlers, showNotification } = fixture(); let pending;
    handlers.push({ data: { json: () => ({ title: "提醒", body: "任务", tag: "ma-notification-9", url: "/personal-todo?todoId=7&date=2026-09-08" }) }, waitUntil: (promise) => { pending = promise; } });
    await pending;
    expect(showNotification).toHaveBeenCalledWith("提醒", expect.objectContaining({ tag: "ma-notification-9", data: { url: "https://ma.example.com/personal-todo?todoId=7&date=2026-09-08" } }));
  });
  it("损坏载荷仍展示默认通知", async () => {
    const { handlers, showNotification } = fixture(); let pending;
    handlers.push({ data: { json: () => { throw new Error("bad JSON"); } }, waitUntil: (promise) => { pending = promise; } });
    await pending; expect(showNotification).toHaveBeenCalledWith("待办提醒", expect.any(Object));
  });
  it("已导航到事项后，窗口无法获焦也不重复打开", async () => {
    const { handlers, navigate, focus, openWindow } = fixture();
    focus.mockRejectedValueOnce(new Error("focus denied"));
    let pending;
    const url = "/personal-todo?agendaNotice=9&workspaceId=7&date=2026-12-21";
    handlers.notificationclick({ notification: { close: vi.fn(), data: { url } }, waitUntil: (p) => { pending = p; } });
    await pending;
    expect(navigate).toHaveBeenCalledWith("https://ma.example.com" + url);
    expect(focus).toHaveBeenCalledOnce();
    expect(openWindow).not.toHaveBeenCalled();
  });
  it.each(["rejected", "null"])("现有窗口导航失败才回退到新窗口 %s", async (reason) => {
    const { handlers, navigate, focus, openWindow } = fixture();
    if (reason === "rejected") navigate.mockRejectedValueOnce(new Error("closed"));
    else navigate.mockResolvedValueOnce(null);
    let pending;
    const url = "/personal-todo?agendaNotice=9&workspaceId=7&date=2026-12-21";
    handlers.notificationclick({ notification: { close: vi.fn(), data: { url } }, waitUntil: (p) => { pending = p; } });
    await pending;
    expect(focus).not.toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledOnce();
    expect(openWindow).toHaveBeenCalledWith("https://ma.example.com" + url);
  });
  it("点击通知不能导航到站外地址", async () => {
    const { handlers, navigate, focus } = fixture(); let pending;
    handlers.notificationclick({ notification: { close: vi.fn(), data: { url: "https://evil.test/" } }, waitUntil: (promise) => { pending = promise; } });
    await pending; expect(navigate).toHaveBeenCalledWith("https://ma.example.com/personal-todo"); expect(focus).toHaveBeenCalledOnce();
  });
});

describe("设备通知与页面兼容逻辑", () => {
  let storage;
  let registration;
  let notificationConstructor;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("PROD", true);
    storage = new Map();
    vi.stubGlobal("localStorage", { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) });
    notificationConstructor = vi.fn(function () {});
    notificationConstructor.permission = "granted";
    notificationConstructor.requestPermission = vi.fn(async () => "granted");
    vi.stubGlobal("Notification", notificationConstructor);
    vi.stubGlobal("window", { isSecureContext: true, Notification: notificationConstructor, PushManager: {}, matchMedia: () => ({ matches: false }) });
    registration = { pushManager: { getSubscription: vi.fn(async () => null), subscribe: vi.fn() } };
    vi.stubGlobal("navigator", { userAgent: "Desktop", platform: "Win32", maxTouchPoints: 0, serviceWorker: { getRegistration: async () => registration, ready: Promise.resolve(registration) } });
    devicePush.token = ""; devicePush.subscribed = false; devicePush.busy = false; devicePush.error = "";
    api.getPushSettings.mockResolvedValue({ enabled: true, publicKey: "BAAA" });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("前台日程提醒只显示一次，已订阅设备推送也可收到站内提醒", () => {
    const show = vi.fn();
    const reminder = { id: 10, type: "calendar_reminder", title: "日程提醒", isRead: false };
    devicePush.subscribed = true;
    announcePageNotifications([], "calendar-test", show);
    announcePageNotifications([reminder], "calendar-test", show);
    announcePageNotifications([reminder], "calendar-test", show);
    expect(show).toHaveBeenCalledOnce();
    expect(show).toHaveBeenCalledWith([reminder]);
    expect(notificationConstructor).not.toHaveBeenCalled();
  });

  it("首次不弹历史、重复轮询不重弹、已读不弹", () => {
    announcePageNotifications([{ id: 1, title: "旧消息" }], "history-test");
    expect(notificationConstructor).not.toHaveBeenCalled();
    const list = [{ id: 3, title: "已读", isRead: true }, { id: 2, title: "新消息" }, { id: 1 }];
    announcePageNotifications(list, "history-test"); announcePageNotifications(list, "history-test");
    expect(notificationConstructor).toHaveBeenCalledOnce();
    expect(notificationConstructor).toHaveBeenCalledWith("新消息", expect.any(Object));
  });
  it("已订阅 Push 时页面不再弹第二次系统通知", () => {
    announcePageNotifications([], "push-test"); devicePush.subscribed = true;
    announcePageNotifications([{ id: 1 }], "push-test"); expect(notificationConstructor).not.toHaveBeenCalled();
  });
  it("iPhone 普通标签页展示主屏幕指引，不请求权限", async () => {
    navigator.userAgent = "iPhone";
    await prepareDevicePush("ios-test", 1);
    expect(devicePush.message).toContain("添加到主屏幕");
    expect(notificationConstructor.requestPermission).not.toHaveBeenCalled();
  });
  it("先由点击直接发起授权，再订阅和保存；服务器确认后才显示开启", async () => {
    await prepareDevicePush("enable-test", 1);
    const sub = { toJSON: () => ({ endpoint: "test" }), unsubscribe: vi.fn() };
    registration.pushManager.subscribe.mockResolvedValue(sub);
    await enableDevicePush("enable-test", 1);
    expect(notificationConstructor.requestPermission).toHaveBeenCalledOnce();
    expect(api.savePushSubscription).toHaveBeenCalledWith("enable-test", { endpoint: "test" });
    expect(devicePush.subscribed).toBe(true);
  });
  it("授权期间会话失效，不继续订阅", async () => {
    await prepareDevicePush("expire-test", 1);
    let resolvePermission;
    notificationConstructor.requestPermission.mockImplementation(() => new Promise((resolve) => { resolvePermission = resolve; }));
    const enable = enableDevicePush("expire-test", 1); cancelDevicePushOperations(); resolvePermission("granted"); await enable;
    expect(registration.pushManager.subscribe).not.toHaveBeenCalled();
  });
  it("账号切换取消前一账号的本地订阅", async () => {
    storage.set("ma-push-device-owner", "1");
    const unsubscribe = vi.fn(async () => true);
    registration.pushManager.getSubscription.mockResolvedValue({ endpoint: "old", unsubscribe });
    await prepareDevicePush("switch-test", 2);
    expect(unsubscribe).toHaveBeenCalledOnce(); expect(devicePush.subscribed).toBe(false);
  });
  it("取消通知时即使服务器不可达也尝试浏览器退订", async () => {
    const unsubscribe = vi.fn(async () => true);
    registration.pushManager.getSubscription.mockResolvedValue({ endpoint: "old", unsubscribe });
    api.deletePushSubscription.mockRejectedValueOnce(new Error("offline"));
    await expect(disableDevicePush("disable-test")).rejects.toThrow("offline");
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
