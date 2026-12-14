// 由隔离测试运行器传入临时库，不读取应用 .env，不执行整份 init.sql。
import { exerciseDeliveryMysql } from "./agendaDeliveryMysql.js";
import { MySqlNotificationStore } from "../src/notificationStore.js";
import { createAgendaInbox } from "../src/agendaInbox.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { legacyRows, options } from "./agendaLegacySample.js";
import { agendaSample, monday, query, viewer } from "./agendaSample.js";
import { MySqlAgendaStore, readAgendaSource } from "../src/agendaStore.js";
import {
  migrateAgenda,
  readStagedAgenda,
  rollbackAgendaMigration,
  stagedSnapshot,
} from "../src/agendaMigration.js";
import { projectAgenda } from "../src/agendaProjection.js";
import { exerciseAgenda, board, change, now } from "./agendaActionScenarios.js";
import { listAgenda, mutateAgenda } from "../src/agendaService.js";

export async function rehearseAgendaMysql(pool) {
  const [[info]] = await pool.query("SELECT DATABASE() AS name, VERSION() AS version");
  assert.match(info.name, /^agenda_rehearsal_[0-9a-f]{16}$/);
  const [previous] = await pool.query("SHOW TABLES");
  assert.equal(previous.length, 0);
  const sql = (name) => readFileSync(new URL("../../database/" + name, import.meta.url), "utf8");
  const legacy = sql("init.sql");
  for (const table of [
    "calendar_events",
    "personal_todos",
    "personal_todo_workspaces",
    "personal_todo_workspace_members",
  ]) {
    const start = legacy.indexOf("CREATE TABLE IF NOT EXISTS " + table + " (");
    assert.ok(start > 0);
    await pool.query(legacy.slice(start, legacy.indexOf(";", start)));
  }
  const ddl = (sql("agenda.sql") + "\n" + sql("agenda-management.sql") + "\n" + sql("agenda-deliveries.sql"))
    .split(";")
    .filter((s) => s.trim());
  for (const statement of [...ddl, ...ddl]) await pool.query(statement);
  const seed = legacyRows();
  for (const row of seed.workspaces)
    await pool.query("INSERT INTO personal_todo_workspaces SET ?", [{ ...row, name: "样例工作区" }]);
  await pool.query(
    "INSERT INTO personal_todo_workspace_members (workspace_id,user_id,member_role,added_by_user_id) VALUES (7,1,'owner',1),(7,2,'editor',1),(8,2,'owner',2)",
  );
  for (const row of seed.events)
    await pool.query("INSERT INTO calendar_events SET ?", [
      { ...row, payload: row.payload && JSON.stringify(row.payload) },
    ]);
  for (const row of seed.todos) await pool.query("INSERT INTO personal_todos SET ?", [row]);

  const source = await readAgendaSource(pool);
  assert.deepEqual(source, seed);
  const store = new MySqlAgendaStore(pool);
  const first = await migrateAgenda(store, source, options);
  const second = await migrateAgenda(store, await readAgendaSource(pool), options);
  assert.equal(first.inserted, 6);
  assert.equal(second.reused, 6);
  const staged = await readStagedAgenda(store, options.batchId);
  const snapshot = stagedSnapshot(staged);
  for (const id of [1, 2])
    for (const view of ["calendar", "list"])
      for (const mode of ["detail", "summary"]) {
        const request = { ...query(view, monday, "2026-12-31"), mode };
        assert.deepEqual(
          projectAgenda(snapshot, viewer(id), request),
          projectAgenda(agendaSample(), viewer(id), request),
        );
      }
  const [[tableCounts]] = await pool.query(`SELECT (SELECT COUNT(*) FROM agenda_items) AS items,
    (SELECT COUNT(*) FROM agenda_occurrences) AS instances,(SELECT COUNT(*) FROM agenda_refs) AS refs,
    (SELECT COUNT(*) FROM agenda_reminders) AS reminders`);
  assert.deepEqual(tableCounts, { items: 6, instances: 5, refs: 6, reminders: 6 });

  // 只在刚创建的空白测试库中模拟切换后发生写入，确认不会直接删除新数据。
  const record = staged.records.find((r) => r.ref.source_key === "todo/12");
  const changeMigrationVersion = (version) =>
    pool.execute("UPDATE agenda_items SET version=? WHERE item_id=?", [version, record.item.item_id]);
  await changeMigrationVersion(record.item.version + 1);
  await assert.rejects(rollbackAgendaMigration(store, options.batchId), {
    code: "AGENDA_MIGRATION_CONFLICT",
  });
  await changeMigrationVersion(record.item.version);
  const removed = await rollbackAgendaMigration(store, options.batchId);
  assert.equal(removed, 6);
  assert.equal(await rollbackAgendaMigration(store, options.batchId), 0);
  for (const table of ["agenda_items", "agenda_occurrences", "agenda_refs", "agenda_reminders"]) {
    const [[{ count }]] = await pool.query("SELECT COUNT(*) AS count FROM " + table);
    assert.equal(count, 0);
  }
  // 在第二页最后一条已插入、尚未提交进度时打断，确认整页一起回滚。
  const retry = { ...options, batchId: "interrupted" };
  let writes = 0;
  const interrupted = {
    transaction: (action) =>
      store.transaction(async (tx) => {
        const insert = tx.insert.bind(tx);
        tx.insert = async (record) => {
          await insert(record);
          if (++writes === 4) throw new Error("模拟分批中断");
        };
        return action(tx);
      }),
  };
  await assert.rejects(migrateAgenda(interrupted, source, retry), /模拟分批中断/);
  const [[checkpoint]] = await pool.query(
    "SELECT processed, status, (SELECT COUNT(*) FROM agenda_items) AS item_count FROM agenda_batches WHERE batch_id=?",
    [retry.batchId],
  );
  assert.deepEqual(checkpoint, { processed: 2, status: "loading", item_count: 2 });
  const resumed = await migrateAgenda(store, source, retry);
  assert.equal(resumed.inserted, 4);
  assert.equal(resumed.reused, 2);
  assert.equal(await rollbackAgendaMigration(store, retry.batchId), 6);
  assert.deepEqual(await readAgendaSource(pool), seed);
  const delivery = await exerciseDeliveryMysql(pool, store);
  const actions = await exerciseAgenda(store);
  const active = { ...options, batchId: "writable_sample" };
  await migrateAgenda(store, source, active);
  const sharedRows = async () => (await listAgenda(store, viewer(2), query("list", monday))).items;
  assert.equal((await sharedRows()).length, 0);
  // 仅在本次独立测试库模拟激活。正式切换由后续阶段执行。
  await pool.execute("UPDATE agenda_batches SET status='active' WHERE batch_id=?", [active.batchId]);
  const rows = await sharedRows();
  assert.equal(rows.length, 2);
  const imported = rows.find((row) => row.title === "交周报");
  const notificationStore = new MySqlNotificationStore(pool);
  const inbox = createAgendaInbox({ store, notificationStore, viewerFor: (id) => viewer(Number(id)) });
  const old = await notificationStore.create({
    type: "todo_reminder",
    userId: 2,
    todoId: 12,
    todoDate: monday,
  });
  const oldCalendar = await notificationStore.create({
    type: "calendar_reminder",
    userId: 2,
    todoDate: monday,
  });
  const oldList = async () => notificationStore.listRecent(2, 10, await inbox.links(2));
  assert.equal((await oldList()).find((n) => n.id === old.id).workspaceId, "7");
  assert.equal((await oldList()).find((n) => n.id === oldCalendar.id).agendaNotice, undefined);
  const complete = change(imported, "completion", { ...board, status: "done" });
  await mutateAgenda(store, viewer(2), complete, now);
  assert.equal((await sharedRows()).find((row) => row.itemId === imported.itemId).status, "done");
  await pool.query(
    "UPDATE personal_todo_workspace_members SET is_active=0 WHERE workspace_id=7 AND user_id=2",
  );
  assert.equal((await sharedRows()).length, 0);
  await assert.rejects(mutateAgenda(store, viewer(2), complete, now), { status: 403 });
  await assert.rejects(rollbackAgendaMigration(store, active.batchId), { code: "AGENDA_MIGRATION_CONFLICT" });
  assert.deepEqual(
    (await oldList()).map((n) => n.id),
    [oldCalendar.id],
  );
  assert.equal(await notificationStore.countUnread(2, await inbox.links(2)), 1);
  const visible = await inbox.links(2);
  assert.equal(await notificationStore.markRead(2, old.id, { links: visible }), false);
  assert.equal(await notificationStore.markAllRead(2, { links: visible }), 1);
  assert.equal(await notificationStore.countUnread(2, visible), 0);
  actions.historyFiltered = true;
  actions.migratedWrite = true;
  actions.revokedReplayBlocked = true;
  assert.deepEqual(await readAgendaSource(pool), seed);
  return {
    actions,
    delivery,
    version: info.version,
    first,
    second,
    tableCounts,
    removed,
    checkpoint,
    resumed,
    sourceUnchanged: true,
  };
}
