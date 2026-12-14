import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

// 执行真实组件 setup 逻辑，模拟浏览器与网络，不启动页面、数据库或真实推送。
const source = readFileSync(new URL("../../frontend/src/components/NotificationCenter.vue", import.meta.url), "utf8")
  .split("<script setup>")[1].split("</script>")[0]
  .replace(/import\s+[\s\S]*?\s+from\s+["'][^"']+["'];\s*/g, "");
const oldItem = { id: 8, title: "旧提醒", isRead: false };
const newItem = { id: 9, title: "新提醒", isRead: false };
const flush = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function browser() {
  const events = new EventTarget();
  return Object.assign(events, { setInterval: () => 1, clearInterval: () => {}, matchMedia: () => ({ matches: false }) });
}
async function fixture({ window = browser(), userId = 1 } = {}) {
  const props = { userId, sessionToken: `token-${userId}`, variant: "sidebar" };
  const mounted = [], unmounted = [], watchers = [];
  const api = {
    getNotifications: vi.fn(async () => ({ items: [{ ...oldItem }], unreadCount: 1 })),
    clearNotifications: vi.fn(async () => ({ deletedCount: 80, unreadCount: 0 })),
    markNotificationRead: vi.fn(async () => ({})), markAllNotificationsRead: vi.fn(async () => ({}))
  };
  const context = {
    ...api, window, CustomEvent, props,
    defineProps: () => props, defineEmits: () => vi.fn(),
    ref: (value) => ({ value }), computed: (get) => ({ get value() { return get(); } }),
    nextTick: async () => {}, watch: (source, callback) => watchers.push({ source, callback }), useId: () => "test-panel",
    onMounted: (callback) => mounted.push(callback), onBeforeUnmount: (callback) => unmounted.push(callback),
    document: { addEventListener() {}, removeEventListener() {}, body: { style: { overflow: "" } } },
    useAppToastSource() {}, showAppToast: vi.fn(), dismissAppToast: vi.fn(), devicePush: {}, prepareDevicePush: vi.fn(),
    supportsPageNotifications: () => false, announcePageNotifications: vi.fn()
  };
  vm.runInNewContext(`${source}\nglobalThis.subject = { poll, clearAllNotifications, markRead, markAllRead, items, unreadCount, isClearing, errorMessage };`, context);
  mounted.forEach((callback) => callback());
  await flush();
  return { ...context.subject, api, context, props, watchers, window, unmount: () => unmounted.forEach((callback) => callback()) };
}

describe("通知中心清空并发行为", () => {
  it("已读旧通知仍提交同步，并使用服务端未读数而非重复扣减", async () => {
    const state = await fixture();
    state.items.value[0].isRead = true;
    state.unreadCount.value = 5;
    state.api.markNotificationRead.mockResolvedValue({ success: true, unreadCount: 3 });
    const refresh = deferred();
    state.api.getNotifications.mockReturnValue(refresh.promise);
    await state.markRead(state.items.value[0]);
    expect(state.api.markNotificationRead).toHaveBeenCalledWith("token-1", 8);
    expect(state.unreadCount.value).toBe(3);
    refresh.resolve({ items: [{ ...oldItem, isRead: true }], unreadCount: 3 });
    await flush();
    expect(state.items.value[0].isRead).toBe(true);
    state.unmount();
  });

  it("标记期间的旧轮询不能恢复未读，操作后重新拉取列表", async () => {
    const state = await fixture();
    const oldPoll = deferred(), marking = deferred();
    state.api.getNotifications.mockReturnValueOnce(oldPoll.promise)
      .mockResolvedValue({ items: [{ ...oldItem, isRead: true }], unreadCount: 0 });
    const poll = state.poll();
    state.api.markNotificationRead.mockReturnValue(marking.promise);
    const read = state.markRead(state.items.value[0]);
    marking.resolve({ unreadCount: 0 });
    await read;
    oldPoll.resolve({ items: [{ ...oldItem }], unreadCount: 1 });
    await poll; await flush();
    expect(state.items.value[0].isRead).toBe(true);
    expect(state.unreadCount.value).toBe(0);
    state.unmount();
  });

  it("旧轮询晚返回不会恢复通知或再次弹出，仍显示清空后的新提醒", async () => {
    const state = await fixture();
    const pending = deferred();
    state.api.getNotifications.mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ items: [newItem], unreadCount: 1 });
    const polling = state.poll();
    await state.clearAllNotifications();
    expect(state.items.value).toHaveLength(0);
    expect(state.api.clearNotifications).toHaveBeenCalledWith("token-1", 8);
    pending.resolve({ items: [oldItem], unreadCount: 1 });
    await polling;
    await flush();
    expect(state.items.value).toEqual([newItem]);
    expect(state.unreadCount.value).toBe(1);
    expect(state.context.announcePageNotifications).toHaveBeenCalledTimes(2); // 初次及新请求，旧响应被忽略
  });

  it("删除失败保留列表和错误，不显示成功", async () => {
    const state = await fixture();
    state.api.clearNotifications.mockRejectedValueOnce(new Error("网络不可用"));
    await state.clearAllNotifications();
    expect(state.items.value).toEqual([oldItem]);
    expect(state.unreadCount.value).toBe(1);
    expect(state.errorMessage.value).toBe("网络不可用");
    expect(state.isClearing.value).toBe(false);
    expect(state.context.showAppToast).not.toHaveBeenCalled();
  });

  it("同账号两入口同步清空，不影响其他账号，连续点击只发一次请求", async () => {
    const window = browser();
    const first = await fixture({ window });
    const second = await fixture({ window });
    const other = await fixture({ window, userId: 2 });
    first.api.getNotifications.mockResolvedValue({ items: [], unreadCount: 0 });
    second.api.getNotifications.mockResolvedValue({ items: [], unreadCount: 0 });
    const pending = deferred();
    first.api.clearNotifications.mockReturnValueOnce(pending.promise);
    const clearing = first.clearAllNotifications();
    await first.clearAllNotifications();
    expect(first.api.clearNotifications).toHaveBeenCalledOnce();
    pending.resolve({ deletedCount: 1, unreadCount: 0 });
    await clearing;
    await flush();
    expect(first.items.value).toHaveLength(0);
    expect(second.items.value).toHaveLength(0);
    expect(other.items.value).toEqual([oldItem]);
  });

  it("清理期间换账号，不把旧账号结果或成功提示带入新账号", async () => {
    const state = await fixture();
    const pending = deferred();
    state.api.clearNotifications.mockReturnValueOnce(pending.promise);
    const clearing = state.clearAllNotifications();
    state.props.userId = 2;
    state.props.sessionToken = "token-2";
    state.api.getNotifications.mockResolvedValue({ items: [newItem], unreadCount: 1 });
    state.watchers.find((watcher) => typeof watcher.source === "function").callback();
    pending.resolve({ deletedCount: 1, unreadCount: 0 });
    await clearing;
    await flush();
    expect(state.context.showAppToast).not.toHaveBeenCalled();
    expect(state.items.value).toEqual([newItem]);
    expect(state.api.getNotifications).toHaveBeenLastCalledWith("token-2", 50);
  });

  it("另一入口清理后，旧标记已读响应不扣减新通知的未读数", async () => {
    const state = await fixture();
    const pending = deferred();
    state.api.markNotificationRead.mockReturnValueOnce(pending.promise);
    const marking = state.markRead(state.items.value[0]);
    state.api.getNotifications.mockResolvedValue({ items: [newItem], unreadCount: 1 });
    state.window.dispatchEvent(new CustomEvent("ma-light-app:notifications-cleared", {
      detail: { userId: 1, throughId: 8, unreadCount: 1 }
    }));
    await flush();
    pending.resolve({});
    await marking;
    // Refresh now waits until the in-flight read mutation has finished.
    await flush();
    expect(state.items.value).toEqual([newItem]);
    expect(state.unreadCount.value).toBe(1);
  });

  it("面板组件卸载后清理响应不再更新页面或启动轮询", async () => {
    const state = await fixture();
    const pending = deferred();
    state.api.clearNotifications.mockReturnValueOnce(pending.promise);
    const clearing = state.clearAllNotifications();
    state.unmount();
    pending.resolve({ deletedCount: 1, unreadCount: 0 });
    await clearing;
    expect(state.context.showAppToast).not.toHaveBeenCalled();
    expect(state.api.getNotifications).toHaveBeenCalledOnce();
  });
});
