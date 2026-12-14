import { MySqlAdminUserDataStore } from "../src/adminUserDataStore.js";
import { agendaSourceId } from "../src/agendaProjection.js";
import assert from "node:assert/strict";
import { make, board } from "./agendaActionScenarios.js";
import { viewer } from "./agendaSample.js";
import { MySqlNotificationStore } from "../src/notificationStore.js";
import { MySqlWebPushStore } from "../src/webPushStore.js";
import { startWebPushWorker } from "../src/webPushService.js";
import { createAgendaInbox } from "../src/agendaInbox.js";
import { dispatchAgendaReminders } from "../src/agendaReminders.js";
import { mutateAgenda } from "../src/agendaService.js";

// 只由确认空库的演练入口调用。设备地址为保留域名，发送器只向本地数组记录结果。
export async function exerciseDeliveryMysql(pool, store) {
  const notificationStore = new MySqlNotificationStore(pool),
    pushStore = new MySqlWebPushStore(pool);
  await pool.query(
    "CREATE TABLE users (id BIGINT UNSIGNED PRIMARY KEY, status VARCHAR(16) NOT NULL, username VARCHAR(64),display_name VARCHAR(64),role VARCHAR(32))",
  );
  await pool.query("INSERT INTO users (id,status) VALUES (1,'active'),(2,'active')");
  for (const userId of [1, 2])
    await pushStore.save(userId, {
      endpoint: "https://push.invalid/" + userId,
      keys: { auth: "test", p256dh: "test" },
    });
  const services = {
    store,
    notificationStore,
    pushStore,
    todoStore: { getWorkspaceMembers: async () => [{ userId: 1 }, { userId: 2 }] },
    viewerFor: async (id) => viewer(Number(id)),
  };
  const inbox = createAgendaInbox(services);
  const [[{ due }]] = await pool.query(
    "SELECT DATE_FORMAT(DATE_SUB(NOW(3), INTERVAL 1 MINUTE),'%Y-%m-%d %H:%i:%s.123') due",
  );
  const date = due.slice(0, 10);
  const result = await mutateAgenda(
    store,
    viewer(),
    make({ title: "设备演练", date, reminder: { type: "absolute", at: due } }, board),
    date + "T00:00",
    "todo/6001",
  );
  assert.equal(result.itemId, agendaSourceId("todo/6001"));
  const counts = async () =>
    (
      await pool.query(`SELECT (SELECT COUNT(*) FROM user_notifications) notices,
 (SELECT COUNT(*) FROM agenda_deliveries) receipts,(SELECT COUNT(*) FROM web_push_deliveries) jobs`)
    )[0][0];
  const broken = {
    ensureSchema: () => pushStore.ensureSchema(),
    async enqueue(...args) {
      await pushStore.enqueue(...args);
      if (args[2] === 2) throw new Error("队列中断");
    },
  };
  await assert.rejects(dispatchAgendaReminders({ ...services, pushStore: broken }, due), /队列中断/);
  assert.deepEqual(await counts(), { notices: 0, receipts: 0, jobs: 0 });
  const sent = await Promise.all([
    dispatchAgendaReminders(services, due),
    dispatchAgendaReminders(services, due),
  ]);
  assert.equal(sent.flat().length, 2);
  assert.deepEqual(await counts(), { notices: 2, receipts: 2, jobs: 2 });
  const map = await inbox.links(1);
  assert.equal(await notificationStore.countUnread(1, map), 1);
  const [first] = await notificationStore.listRecent(1, 5, map);
  assert.equal((await inbox.detail(viewer(1), first.agendaNotice)).entry.itemId, result.itemId);
  await pool.query(
    "UPDATE personal_todo_workspace_members SET is_active=0 WHERE workspace_id=7 AND user_id=2",
  );
  assert.equal((await inbox.links(2)).size, 0);
  const received = [],
    errors = [];
  const worker = startWebPushWorker({
    store: pushStore,
    service: {
      enabled: true,
      status: async () => ({ enabled: true }),
      send: async (_, payload) => received.push(payload),
    },
    enabled: false,
    agendaInbox: inbox,
    logger: { error: (...args) => errors.push(args) },
  });
  await worker.tick();
  await worker.tick();
  assert.deepEqual(errors, []);
  assert.equal(received.length, 1);
  assert.match(received[0].url, new RegExp("agendaNotice=" + first.id + "&"));
  const [jobs] = await pool.query("SELECT status FROM web_push_deliveries ORDER BY user_id");
  assert.deepEqual(
    jobs.map((j) => j.status),
    ["sent", "canceled"],
  );
  await pool.query(
    "UPDATE personal_todo_workspace_members SET is_active=1 WHERE workspace_id=7 AND user_id=2",
  );
  await inbox.markPeers(1, first.id);
  assert.equal(await notificationStore.countUnread(2, await inbox.links(2)), 0);
  await notificationStore.clearThrough(1, first.id);
  assert.equal((await inbox.links(1)).size, 0);
  assert.deepEqual(await counts(), { notices: 1, receipts: 2, jobs: 2 });
  await mutateAgenda(store, viewer(), make({ title: "私人事项", date }), date + "T00:00");
  const admin = new MySqlAdminUserDataStore(pool, store);
  const filters = { userId: null, page: 1, pageSize: 5, startDate: date, endDate: date };
  const { items } = await admin.todos(filters);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 6001);
  assert.equal(items[0].content, "设备演练");
  await pool.query(
    "CREATE TABLE doc_schedule_blocks(user_id BIGINT,is_deleted INT, record_type VARCHAR(10),schedule_date DATE)",
  );
  await pool.query(
    "CREATE TABLE accounting_transactions(book_id BIGINT,is_deleted INT, kind VARCHAR(10),amount DECIMAL(10,2),transaction_date DATE)",
  );
  await pool.query("CREATE TABLE accounting_books(id BIGINT,owner_user_id BIGINT)");
  assert.equal((await admin.overview(filters)).totals.todoCount, 1);
  const personal = { ...viewer(2), workspace: { id: 8, type: "personal", ownerUserId: 2 } };
  await mutateAgenda(
    store,
    personal,
    make({ date: "2031-03-15", title: "转入样例" }, { view: "list", expectedWorkspaceId: "8" }),
    "2031-03-12T08:00",
  );
  await mutateAgenda(store, personal, make({ date: "2031-03-15", title: "私人样例" }), "2031-03-12T08:00");
  const connection = await pool.getConnection();
  try {
    assert.equal(await store.personalToShared(2, 8), 1);
    await connection.beginTransaction();
    assert.equal(await store.personalToShared(2, 8, { id: 7, ownerUserId: 1 }, connection), 1);
    await connection.rollback();
    assert.equal(await store.personalToShared(2, 8), 1);
    await connection.beginTransaction();
    assert.equal(await store.personalToShared(2, 8, { id: 7, ownerUserId: 1 }, connection), 1);
    await connection.commit();
    assert.equal(await store.personalToShared(2, 8), 0);
  } finally {
    connection.release();
  }
  return {
    sharedTransfer: true,
    adminPrivateExcluded: true,
    rolledBack: true,
    notifications: 2,
    device: jobs.map((j) => j.status),
    preserved: 2,
  };
}
