import { it, expect, vi } from "vitest";
import { MemoryPersonalTodoWorkspaceStore } from "../src/personalTodoWorkspaceStore.js";
import { MemoryAgendaStore } from "../src/agendaStore.js";
import { MemoryNotificationStore } from "../src/notificationStore.js";
import { dispatchAgendaReminders, startAgendaScheduler } from "../src/agendaReminders.js";
import { createAgendaInbox } from "../src/agendaInbox.js";
import { startWebPushWorker } from "../src/webPushService.js";
import { listAgenda, mutateAgenda } from "../src/agendaService.js";
import { make, change, board, now } from "./agendaActionScenarios.js";
import { monday, viewer, query } from "./agendaSample.js";
import { migrateAgenda } from "../src/agendaMigration.js";
import { legacyRows, options } from "./agendaLegacySample.js";

const due = monday + " 08:15:03.123";
const alarm = (at = due) => ({ type: "absolute", at });
const dateOnly = { title: "清单", date: monday, reminder: alarm() };
const weekly = {
  title: "评审",
  kind: "timed",
  start: monday + "T09:30",
  end: monday + "T10:30",
  repeat: "weekly",
  reminder: { type: "relative", minutesBefore: 10 },
};
function setup() {
  const store = new MemoryAgendaStore(),
    notificationStore = new MemoryNotificationStore();
  const denied = new Set();
  const services = {
    store,
    notificationStore,
    viewerFor: async (id) => (denied.has(Number(id)) ? null : viewer(Number(id))),
    todoStore: { getWorkspaceMembers: async () => [1, 2, 2].map((userId) => ({ userId })) },
  };
  const inbox = createAgendaInbox(services);
  const write = (cmd, stamp = now) => mutateAgenda(store, viewer(), cmd, stamp);
  const read = async (date = monday) => (await listAgenda(store, viewer(), query("list", date))).items;
  const tick = (time = due) => dispatchAgendaReminders(services, time);
  const visible = async (id = 1) => notificationStore.listRecent(id, 20, await inbox.links(id));
  return { store, notificationStore, services, inbox, write, read, tick, visible, denied };
}

it("共享预览与转入只包含未完成的个人清单单次事项，私人日程和系列不随成员迁移", async () => {
  const agendaStore = new MemoryAgendaStore(),
    todoStore = new MemoryPersonalTodoWorkspaceStore();
  const workspace = await todoStore.getActiveWorkspaceForUser({ id: 2, username: "member" });
  const who = { ...viewer(2), workspace };
  const personal = { visibility: "personal", view: "list", expectedWorkspaceId: String(workspace.id) };
  const write = (cmd) => mutateAgenda(agendaStore, who, cmd, now);
  await write(make({ title: "不共享", date: monday }));
  await write(make({ title: "应转入", date: monday }, personal));
  await write(make({ ...weekly, title: "系列" }, personal));
  await write(make({ title: "已完成", date: monday }, personal));
  const rows = (await listAgenda(agendaStore, who, query("list", monday))).items;
  await write(
    change(
      rows.find((r) => r.title === "已完成"),
      "completion",
      { ...personal, status: "done" },
    ),
  );
  expect(await todoStore.countIncompletePersonalTodos(2, agendaStore)).toBe(1);
  const result = await todoStore.setSharedMember(1, 2, {
    enabled: true,
    migrateIncomplete: true,
    agendaStore,
  });
  expect(result.migratedCount).toBe(1);
  const shared = {
    ...viewer(1),
    workspace: result.workspace,
    membership: { userId: 1, workspaceId: result.workspace.id, active: true },
  };
  const list = (await listAgenda(agendaStore, shared, query("list", monday))).items;
  expect(list.map((r) => r.title)).toEqual(["应转入"]);
  expect(todoStore.todos.size).toBe(0);
});
it("同一分钟重新指定稍晚的秒数时按新版本提醒，不重放上一版", async () => {
  const { write, read, tick, store } = setup();
  await write(make(dateOnly, board));
  expect(await tick()).toHaveLength(2);
  await write(
    change((await read())[0], "update", { ...board, changes: { reminder: alarm(monday + " 08:15:40.000") } }),
    monday + "T08:15",
  );
  expect(await tick(monday + " 08:15:39.999")).toEqual([]);
  expect(await tick(monday + " 08:15:40.000")).toHaveLength(2);
  expect([...store.deliveries.values()].map((r) => r.reminder_version)).toEqual([1, 1, 2, 2]);
});
it("旧日期通知和原编号仅在相应菜单及工作区仍可访问时显示", async () => {
  const { store, notificationStore, services, inbox } = setup();
  await migrateAgenda(store, legacyRows(), options);
  const prior = await notificationStore.create({
    userId: 2,
    type: "todo_reminder",
    todoId: 12,
    todoDate: monday,
  });
  await notificationStore.create({ userId: 2, type: "calendar_reminder", todoDate: monday });
  let viewer2 = viewer(2);
  const scoped = createAgendaInbox({ ...services, viewerFor: async () => viewer2 });
  const visible = async () => notificationStore.listRecent(2, 5, await scoped.links(2));
  expect(await visible()).toHaveLength(1);
  store.batches.get(options.batchId).status = "active";
  const list = await visible();
  expect(list).toHaveLength(2);
  expect(list[1]).toMatchObject({ todoId: 12, workspaceId: "7" });
  expect(list.every((n) => !n.agendaNotice)).toBe(true);
  await expect(inbox.detail(viewer2, prior.id)).rejects.toMatchObject({ status: 404 });
  viewer2.membership.active = false;
  expect(await visible()).toHaveLength(1);
  viewer2.canReadCalendar = false;
  expect(await visible()).toHaveLength(0);
  expect(await notificationStore.countUnread(2, await scoped.links(2))).toBe(0);
});
it("精确到毫秒，两次并发扫描、进程重建和清空后都不重复投递", async () => {
  const { store, services, write, notificationStore, tick, inbox, visible, read } = setup();
  await write(make(dateOnly, board));
  expect(await tick(monday + " 08:15:03.122")).toHaveLength(0);
  expect((await Promise.all([tick(), tick()])).flat()).toHaveLength(2);
  expect(await startAgendaScheduler(services, { enabled: false }).tick(due)).toHaveLength(0);
  const [item] = await visible();
  expect(item).toMatchObject({ agendaNotice: String(item.id), workspaceId: "7", body: "清单" });
  expect((await read())[0].reminder).toMatchObject({ state: "sent", sentVersion: 1 });
  expect(await notificationStore.countUnread(1)).toBe(0);
  await notificationStore.clearThrough(1, item.id);
  await expect(inbox.detail(viewer(), item.id)).rejects.toMatchObject({ status: 404 });
  expect(await tick()).toEqual([]);
  expect(store.deliveries.size).toBe(2);
});
it("设备排队失败整批回滚，修复后重试每人一条", async () => {
  const { store, services, write, tick, notificationStore } = setup();
  await write(make(dateOnly, board));
  services.pushStore = {
    ensureSchema: async () => {},
    enqueue: vi.fn().mockResolvedValueOnce().mockRejectedValueOnce(new Error("队列不可用")),
  };
  await expect(tick()).rejects.toThrow("队列不可用");
  expect(notificationStore.notifications).toEqual([]);
  expect(store.deliveries.size).toBe(0);
  expect(await tick()).toHaveLength(2);
});
it("私人日程移来的例外和正常实例同一分钟触发，两次独立定位，停机恢复跳过已结束项", async () => {
  const { write, read, tick, services, inbox } = setup();
  services.pushStore = { ensureSchema: async () => {}, enqueue: vi.fn() };
  await write(make(weekly));
  const [later] = await read("2026-12-28");
  await write(change(later, "update", { scope: "single", changes: { date: monday, title: "提前评审" } }));
  const notices = await tick(monday + " 09:21:00.000");
  expect(notices).toHaveLength(2);
  const keys = await Promise.all(
    notices.map(async (n) => (await inbox.detail(viewer(), n.id)).entry.occurrenceKey),
  );
  expect(new Set(keys).size).toBe(2);
  expect(keys).toContain(later.occurrenceKey);
  expect(services.pushStore.enqueue).not.toHaveBeenCalled();
  expect(await tick("2027-01-04 11:00:00.000")).toHaveLength(0);
  expect(await tick("2027-01-11 09:21:00.000")).toHaveLength(1);
});
it("共同已读仅同步同一次，改期仍可定位，撤权立即隐藏并取消设备投递", async () => {
  const { write, read, tick, visible, inbox, notificationStore, denied, store } = setup();
  await write(make(weekly, board));
  await tick(monday + " 09:21:00.000");
  const [first] = await visible();
  const row = store.deliveries.get(String(first.id));
  expect((await inbox.push(row)).url).toContain("agendaNotice=" + first.id);
  await expect(inbox.detail(viewer(2), first.id)).rejects.toMatchObject({ status: 404 });
  await write(
    change((await read())[0], "update", { ...board, scope: "single", changes: { date: "2026-12-22" } }),
  );
  expect((await inbox.detail(viewer(), first.id)).entry.date).toBe("2026-12-22");
  expect(await inbox.push(row)).toBeNull();
  await tick("2026-12-28 09:21:00.000");
  await inbox.markPeers(1, first.id);
  expect((await visible(2)).map((n) => n.isRead)).toEqual([false, true]);
  expect((await read("2026-12-28"))[0].status).toBe("open");
  denied.add(2);
  expect(await visible(2)).toEqual([]);
  expect(await notificationStore.countUnread(2, await inbox.links(2))).toBe(0);
  await inbox.markPeers(1);
  denied.delete(2);
  expect((await visible(2))[0].isRead).toBe(false);
  await inbox.markPeers(1);
  expect((await visible(2))[0].isRead).toBe(true);
  denied.add(1);
  expect(await inbox.push(store.deliveries.get(String((await visible(2))[0].id - 1)))).toBeNull();
});
it("完成再撤销不恢复提醒，显式重设可再发送，旧通知不能触发新推送", async () => {
  const { write, read, tick, store, inbox } = setup();
  await write(make(dateOnly, board));
  const update = async (action, more) => write(change((await read())[0], action, { ...more, ...board }));
  for (const status of ["done", "open"]) await update("completion", { status });
  expect(await tick()).toEqual([]);
  await update("update", { changes: { reminder: alarm() } });
  const [first] = await tick();
  await update("update", { changes: { reminder: alarm(monday + " 09:00") } });
  expect(await inbox.push(store.deliveries.get(String(first.id)))).toBeNull();
  expect(await tick(monday + " 09:00:00.000")).toHaveLength(2);
  expect(store.deliveries.size).toBe(4);
});
it("到点前停用的收件人不会在重新加入时补发，未投递前改标题不漏发", async () => {
  const { write, read, tick, denied } = setup();
  await write(make(dateOnly, board));
  await write(
    change((await read())[0], "update", { ...board, changes: { title: "改名" } }),
    monday + "T09:00",
  );
  denied.add(2);
  expect(await tick(monday + " 09:10:00.000")).toMatchObject([{ body: "改名" }]);
  denied.delete(2);
  expect(await tick(monday + " 10:10:00.000")).toEqual([]);
});
it("迁移的待办按原提醒状态恢复，暂存批次完全静默", async () => {
  const { tick, store } = setup();
  const rows = legacyRows();
  const todo = rows.todos.find((t) => t.id === "12");
  Object.assign(todo, { remind_at: due, reminder_state: "pending", completed: 0 });
  await migrateAgenda(store, rows, options);
  expect(await tick()).toEqual([]);
  store.batches.get(options.batchId).status = "active";
  expect((await tick()).filter((n) => n.body === todo.content)).toHaveLength(2);
  expect(await tick()).toEqual([]);
});
it("推送回执不明确或发送租约已过期时转为待核对，不自动重发", async () => {
  const jobs = [
    { agenda: true, eligible: true },
    { agenda: true, uncertain: true },
  ];
  const store = { ensureSchema: async () => {}, claim: async () => jobs.shift(), finish: vi.fn() };
  const service = {
    enabled: true,
    status: async () => ({ enabled: true }),
    send: vi.fn().mockRejectedValue(new Error("中断")),
  };
  await startWebPushWorker({ store, service, enabled: false, logger: {} }).tick();
  expect(service.send).toHaveBeenCalledTimes(1);
  expect(store.finish.mock.calls.map((c) => c[1])).toEqual(["unknown", "unknown"]);
});
