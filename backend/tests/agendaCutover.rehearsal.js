// 仅供 agendaCutover.local.js 在新建的本机临时实例中调用，拒绝业务库与非空起点。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cutoverSample, rehearsalOptions as options } from "./agendaCutoverSample.js";
import { change } from "./agendaActionScenarios.js";
import { MySqlAgendaStore, readAgendaSource, readAgendaSnapshot } from "../src/agendaStore.js";
import { migrateAgenda, readStagedAgenda } from "../src/agendaMigration.js";
import { agendaViewers, inventoryAgenda } from "../src/agendaInventory.js";
import {
  verifyAgendaRestore,
  reviewAgendaCutover,
  compareAgendaWindows,
  assertAgendaHandoff,
  previewAgendaCutover,
} from "../src/agendaCutover.js";
import { listAgenda, mutateAgenda } from "../src/agendaService.js";
import { dispatchAgendaReminders } from "../src/agendaReminders.js";
import { MySqlNotificationStore } from "../src/notificationStore.js";
import { digest } from "../src/agendaImportPlan.js";
import { agendaSourceId } from "../src/agendaProjection.js";

const snapshot = (pool) => readAgendaSource(pool, { audit: true });
const { batchId, cutover } = options;
const date = cutover.slice(0, 10),
  time = cutover.replace("T", " ") + ":00.000";
const blocked = { code: "AGENDA_CUTOVER_BLOCKED" };
async function sandbox(connection) {
  const [[info]] = await connection.query("SELECT DATABASE() AS db, VERSION() AS version");
  assert.match(info.db, /^agenda_rehearsal_[0-9a-f]{16}$/);
  return info.version;
}

export async function seedCutover(pool, extra = 1000) {
  await sandbox(pool);
  assert.equal((await pool.query("SHOW TABLES"))[0].length, 0);
  const sql = readFileSync(new URL("../../database/init.sql", import.meta.url), "utf8");
  const create = async (table) => {
    const start = sql.indexOf("CREATE TABLE IF NOT EXISTS " + table + " (");
    assert.ok(start >= 0);
    await pool.query(sql.slice(start, sql.indexOf(";", start)));
  };
  for (const table of [
    "users",
    "roles",
    "role_menu_permissions",
    "calendar_events",
    "personal_todos",
    "personal_todo_workspaces",
    "personal_todo_workspace_members",
    "web_push_deliveries",
    "user_notifications",
    "agenda_batches",
    "agenda_items",
    "agenda_occurrences",
    "agenda_reminders",
    "agenda_refs",
    "agenda_operations",
    "agenda_segments",
    "agenda_legacy_links",
    "agenda_deliveries",
  ])
    await create(table);
  const s = cutoverSample(extra);
  for (const { shared_owner, ...user } of s.accounts)
    await pool.query("INSERT INTO users SET ?", [
      {
        ...user,
        username: shared_owner ? "MAMA" : "sample" + user.id,
        display_name: "样例" + user.id,
      },
    ]);
  for (const role of s.roles) await pool.query("INSERT INTO roles SET ?", [{ ...role, name: role.role_key }]);
  for (const p of s.permissions) await pool.query("INSERT INTO role_menu_permissions SET ?", [p]);
  for (const board of s.workspaces)
    await pool.query("INSERT INTO personal_todo_workspaces SET ?", [{ ...board, name: "样例工作区" }]);
  for (const m of s.members)
    await pool.query("INSERT INTO personal_todo_workspace_members SET ?", [{ ...m, added_by_user_id: "1" }]);
  for (const e of s.events)
    await pool.query("INSERT INTO calendar_events SET ?", [
      { ...e, payload: e.payload && JSON.stringify(e.payload) },
    ]);
  const keys = Object.keys(s.todos[0]);
  for (let i = 0; i < s.todos.length; i += 200) {
    const batch = s.todos.slice(i, i + 200).map((row) => keys.map((k) => row[k]));
    await pool.query("INSERT INTO personal_todos (??) VALUES ?", [keys, batch]);
  }
  await pool.query(
    "INSERT INTO user_notifications(user_id,type,title,todo_id,todo_date) VALUES(1,'todo_reminder','历史提醒',13,?)",
    [date],
  );
  await pool.query(
    `INSERT INTO web_push_deliveries
  (notification_id,subscription_id,binding_version,user_id,workspace_id,remind_at,status,expires_at,sent_at)
  VALUES (1,1,1,1,7,?,'sending',DATE_ADD(?,INTERVAL 15 MINUTE),NULL)`,
    [time, time],
  );
  const inflight = inventoryAgenda(await snapshot(pool), options);
  assert.equal(inflight.problems.inFlightPush, 1);
  // 构造队列已排空的备份起点，不创建订阅或启动推送工作器。
  await pool.query("UPDATE web_push_deliveries SET status='sent',sent_at=? WHERE id=1", [time]);
  const baseline = await snapshot(pool);
  const info = inventoryAgenda(baseline, options);
  assert.deepEqual(info.problems, {});
  assert.equal(info.counts.sources, extra + 11);
  return baseline;
}

async function transition(store, report, from) {
  return store.transaction(async (tx) => {
    await sandbox(tx.connection);
    const batch = await tx.getBatch(batchId);
    const source = await readAgendaSnapshot(tx.connection, { audit: true, lock: true });
    const records = await tx.list(batchId);
    const activity = {};
    for (const [field, table] of Object.entries({
      operations: "agenda_operations",
      deliveries: "agenda_deliveries",
      segments: "agenda_segments",
      links: "agenda_legacy_links",
    })) {
      const [found] = await tx.connection.query("SELECT 1 FROM " + table + " LIMIT 1 FOR SHARE");
      activity[field] = found.length;
    }
    const [other] = await tx.connection.execute(
      `SELECT 1 FROM agenda_items i LEFT JOIN agenda_refs r ON i.item_id=r.item_id
      WHERE r.batch_id IS NULL OR r.batch_id<>? LIMIT 1 FOR SHARE`,
      [batchId],
    );
    activity.otherItems = other.length;
    assertAgendaHandoff(report, { source, batch, records, activity, from });
    batch.status = from === "staged" ? "active" : "staged";
    await tx.saveBatch(batch);
  });
}

function servicesFor(pool, store, source) {
  const viewers = agendaViewers(source);
  return {
    store,
    notificationStore: new MySqlNotificationStore(pool),
    todoStore: {
      getWorkspaceMembers: async (id) =>
        source.members
          .filter((m) => m.is_active && m.workspace_id === String(id))
          .map((m) => ({ userId: m.user_id })),
    },
    viewerFor: async (id) => viewers.find((v) => v.userId === String(id)),
  };
}

async function checkpoint(pool) {
  const [actions] = await pool.query("SELECT * FROM agenda_operations ORDER BY actor_user_id,request_id");
  const [receipts] = await pool.query("SELECT * FROM agenda_deliveries ORDER BY notification_id");
  const [notifications] = await pool.query("SELECT * FROM user_notifications ORDER BY id");
  const [push] = await pool.query("SELECT * FROM web_push_deliveries ORDER BY id");
  const store = new MySqlAgendaStore(pool);
  const records = await store.transaction((tx) => tx.list(batchId));
  return {
    actions: actions.length,
    receipts: receipts.length,
    notifications: notifications.length,
    jobs: push.length,
    hash: digest({
      actions,
      receipts,
      notifications,
      push,
      records: records.sort((a, b) => a.item.item_id.localeCompare(b.item.item_id)),
    }),
  };
}

export async function rehearseCutover(pool, baseline) {
  const version = await sandbox(pool);
  const store = new MySqlAgendaStore(pool);
  const source = await snapshot(pool);
  const preflight = await previewAgendaCutover(pool, options);
  assert.equal(preflight.readOnly, true);
  assert.equal(preflight.readyForRehearsal, false);
  assert.deepEqual(preflight.inventory.problems, {});
  assert.equal(preflight.comparison.differences, 0);
  assert.equal((await pool.query("SELECT 1 FROM agenda_batches"))[0].length, 0);
  const restoredHash = verifyAgendaRestore(baseline, source);
  const started = performance.now();
  let writes = 0;
  const interrupted = {
    transaction: (run) =>
      store.transaction(async (tx) => {
        const insert = tx.insert.bind(tx);
        tx.insert = async (row) => {
          await insert(row);
          if (++writes === options.pageSize + 2) throw new Error("模拟停机");
        };
        return run(tx);
      }),
  };
  await assert.rejects(migrateAgenda(interrupted, source, options), /模拟停机/);
  const [[saved]] = await pool.query(
    "SELECT processed,(SELECT COUNT(*) FROM agenda_items) AS item_count FROM agenda_batches",
  );
  assert.deepEqual(saved, { processed: options.pageSize, item_count: options.pageSize });
  const resumed = await migrateAgenda(store, source, options);
  assert.equal(resumed.reused, options.pageSize);
  const migrationMs = Math.round(performance.now() - started);
  const repeat = await migrateAgenda(store, source, options);
  assert.equal(repeat.inserted, 0);
  const staged = await readStagedAgenda(store, batchId);
  const checking = performance.now();
  const report = await reviewAgendaCutover(source, staged, options, { restoredHash });
  assert.deepEqual(report.problems, {});
  const services = servicesFor(pool, store, source);
  const visible = async () =>
    listAgenda(store, await services.viewerFor("1"), { view: "list", from: date, to: date });
  assert.equal((await visible()).items.length, 0);
  assert.equal((await dispatchAgendaReminders(services, time)).length, 0);
  // 核对完、最终提交前发生撤权和队列变化，都必须拒绝放行。
  await pool.query(
    "UPDATE personal_todo_workspace_members SET is_active=0 WHERE workspace_id=7 AND user_id=2",
  );
  await assert.rejects(transition(store, report, "staged"), blocked);
  await pool.query(
    "UPDATE personal_todo_workspace_members SET is_active=1 WHERE workspace_id=7 AND user_id=2",
  );
  await pool.query("UPDATE web_push_deliveries SET status='pending' WHERE id=1");
  await assert.rejects(transition(store, report, "staged"), blocked);
  await pool.query("UPDATE web_push_deliveries SET status='sent' WHERE id=1");
  await transition(store, report, "staged");
  const actual = await compareAgendaWindows(source, store, cutover);
  assert.deepEqual(actual, report.comparison);
  assert.deepEqual(actual, preflight.comparison);
  // 即使页面仍持有旧的授权快照，数据库撤权后也不能继续显示共同事项。
  await pool.query(
    "UPDATE personal_todo_workspace_members SET is_active=0 WHERE workspace_id=7 AND user_id=2",
  );
  const staleUser = await services.viewerFor("2");
  const request = { view: "list", from: date, to: date };
  const staleRows = await listAgenda(store, staleUser, request);
  assert.equal(
    staleRows.items.some((e) => e.workspaceId === "7"),
    false,
  );
  const fresh = agendaViewers(await snapshot(pool)).find((v) => v.userId === "2");
  const personal = await listAgenda(store, fresh, request);
  assert.ok(personal.items.some((e) => e.workspaceId === "8"));
  assert.equal(
    personal.items.some((e) => e.workspaceId === "7"),
    false,
  );
  await pool.query(
    "UPDATE personal_todo_workspace_members SET is_active=1 WHERE workspace_id=7 AND user_id=2",
  );
  const validationMs = Math.round(performance.now() - checking);
  await transition(store, report, "active");
  assert.equal((await visible()).items.length, 0);
  verifyAgendaRestore(source, await snapshot(pool));
  await transition(store, report, "staged");
  // 到期前一毫秒不投递，两名工作区成员和一名私人日程所有者分别获得一次。
  assert.equal((await dispatchAgendaReminders(services, "2026-12-21 09:19:59.999")).length, 0);
  const sent = await Promise.all([
    dispatchAgendaReminders(services, time),
    dispatchAgendaReminders(services, time),
  ]);
  assert.equal(sent.flat().length, 3);
  const [destinations] = await pool.query(
    "SELECT user_id,workspace_id FROM agenda_deliveries ORDER BY workspace_id,user_id",
  );
  assert.deepEqual(
    destinations.map((r) => [Number(r.user_id), Number(r.workspace_id)]),
    [
      [1, 0],
      [1, 7],
      [2, 7],
    ],
  );
  assert.equal((await dispatchAgendaReminders(services, time)).length, 0);
  await assert.rejects(transition(store, report, "active"), /保留增量/);
  const entry = (await visible()).items.find((i) => i.itemId === agendaSourceId("todo/12"));
  const command = change(entry, "completion", { view: "list", expectedWorkspaceId: "7", status: "done" });
  const result = await mutateAgenda(store, await services.viewerFor("1"), command, cutover);
  await assert.rejects(transition(store, report, "active"), /保留增量/);
  const after = await checkpoint(pool);
  assert.deepEqual([after.actions, after.receipts, after.notifications, after.jobs], [1, 3, 4, 1]);
  assert.equal(
    digest(await readAgendaSource(pool)),
    digest({ events: source.events, todos: source.todos, workspaces: source.workspaces }),
  );
  return {
    command,
    result,
    after,
    summary: {
      version,
      counts: report.inventory.counts,
      queue: report.inventory.push,
      comparison: actual,
      checkpoint: saved.processed,
      resumed: resumed.inserted,
      repeated: repeat.inserted,
      migrationMs,
      validationMs,
      restore: true,
      readOnlyPreview: true,
      revokedViewBlocked: true,
      revocationBlocked: true,
      queueBlocked: true,
      preWriteRollback: true,
      afterDeliveryBlocked: true,
      afterWriteBlocked: true,
      receipts: after.receipts,
      operations: after.actions,
    },
  };
}

export async function verifyRecoveredCutover(pool, { command, result, after }) {
  await sandbox(pool);
  const store = new MySqlAgendaStore(pool);
  const source = await snapshot(pool);
  const services = servicesFor(pool, store, source);
  assert.deepEqual(await checkpoint(pool), after);
  assert.deepEqual(await mutateAgenda(store, await services.viewerFor("1"), command, cutover), result);
  assert.equal((await dispatchAgendaReminders(services, time)).length, 0);
  const page = await listAgenda(store, await services.viewerFor("2"), {
    view: "calendar",
    from: date,
    to: date,
    calendarWorkspaceId: "7",
  });
  assert.equal(page.items.find((e) => e.itemId === command.itemId).status, "done");
  assert.deepEqual(await checkpoint(pool), after);
  return { recoveredOperations: after.actions, recoveredReceipts: after.receipts, replayedNotifications: 0 };
}
