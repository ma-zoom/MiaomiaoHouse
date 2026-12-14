import { it, expect } from "vitest";
import { MemoryAgendaStore } from "../src/agendaStore.js";
import { recordHash } from "../src/agendaImportPlan.js";
import { migrateAgenda, readStagedAgenda, rollbackAgendaMigration } from "../src/agendaMigration.js";
import { agendaViewers, inventoryAgenda } from "../src/agendaInventory.js";
import {
  previewAgendaCutover,
  assertAgendaHandoff,
  verifyAgendaRestore,
  reviewAgendaCutover,
  compareAgendaWindows,
} from "../src/agendaCutover.js";
import { cutoverSample, rehearsalOptions as options } from "./agendaCutoverSample.js";

async function scenario(source = cutoverSample()) {
  const store = new MemoryAgendaStore();
  await migrateAgenda(store, source, options);
  const staged = await readStagedAgenda(store, options.batchId);
  const batch = store.batches.get(options.batchId);
  const restoredHash = verifyAgendaRestore(source, structuredClone(source));
  const report = await reviewAgendaCutover(source, staged, options, { restoredHash });
  const activity = { operations: 0, deliveries: 0, otherItems: 0, segments: 0, links: 0 };
  const state = { source, batch, records: staged.records, from: "staged", activity };
  return { store, report, state, staged };
}

function mockSnapshotPool(source, fail = false) {
  const sqls = [];
  const events = [];
  const tables = {
    personal_todo_workspaces: "workspaces",
    personal_todo_workspace_members: "members",
    calendar_events: "events",
    personal_todos: "todos",
    users: "accounts",
    roles: "roles",
    role_menu_permissions: "permissions",
    web_push_deliveries: "jobs",
    user_notifications: "notifications",
  };
  const connection = {
    async query(options) {
      if (typeof options === "string") {
        sqls.push(options);
        return;
      }
      const { sql } = options;
      sqls.push(sql);
      if (fail && sql.includes("FROM users")) throw new Error("快照中断");
      expect(options).toMatchObject({ dateStrings: true, supportBigNumbers: true, bigNumberStrings: true });
      return [source[tables[sql.match(/FROM (\w+)/)[1]]]];
    },
    commit: () => events.push("commit"),
    release: () => events.push("release"),
    rollback: () => events.push("rollback"),
  };
  return { sqls, events, getConnection: async () => connection };
}
it("副本预检只读一个一致性快照，支持 MySQL 的字符串标记且不直接放行", async () => {
  const s = cutoverSample();
  for (const account of s.accounts) account.shared_owner = String(account.shared_owner);
  const pool = mockSnapshotPool(s);
  const report = await previewAgendaCutover(pool, options);
  expect(report).toMatchObject({ readOnly: true, readyForRehearsal: false, comparison: { differences: 0 } });
  expect(report.inventory.problems).toEqual({});
  expect(pool.sqls[1]).toContain("WITH CONSISTENT SNAPSHOT, READ ONLY");
  expect(pool.sqls.slice(2).every((sql) => sql.startsWith("SELECT "))).toBe(true);
  expect(pool.sqls.join(" ")).not.toMatch(/password|endpoint|FOR UPDATE|FOR SHARE/i);
  expect(pool.events).toEqual(["commit", "release"]);
  const broken = mockSnapshotPool(s, true);
  await expect(previewAgendaCutover(broken, options)).rejects.toThrow(/快照中断/);
  expect(broken.events).toEqual(["rollback", "release"]);
});
it("异常载荷仅汇总错误且不进入读取或放行流程", async () => {
  const s = cutoverSample();
  s.events[0].payload = "内容不应外泄";
  const report = await previewAgendaCutover(mockSnapshotPool(s), options);
  expect(report.inventory.counts.invalid).toBe(1);
  expect(report.comparison).toBeNull();
  expect(JSON.stringify(report)).not.toContain("内容不应外泄");
  expect(() => inventoryAgenda({ ...s, jobs: undefined }, options)).toThrow(/缺少切换盘点/);
});
it("核对权限、历史、跨年、跨天与改期，检查结果无标题、正文和推送载荷", async () => {
  const { report, state, store } = await scenario();
  expect(report.problems).toEqual({});
  expect(report.readyForRehearsal).toBe(true);
  expect(report.comparison).toMatchObject({ differences: 0, hidden: 0 });
  expect(report.comparison.denied).toBeGreaterThan(0);
  expect(report.comparison.expected).toBe(report.comparison.actual);
  expect(report.inventory).toMatchObject({ maxTitleLength: 500, dueNow: 2, users: 5 });
  expect(JSON.stringify(report)).not.toMatch(/交周报|产品评审|切换成员后可见|内部资料|会议室/);
  expect(() => assertAgendaHandoff(report, state)).not.toThrow();
  state.from = state.batch.status = "active";
  expect(() => assertAgendaHandoff(report, state)).not.toThrow();
  const checks = await compareAgendaWindows(state.source, store, options.cutover);
  expect(checks).toEqual(report.comparison);
});
it("退出共同清单、停用和缺少单个菜单的用户按最新授权核对", () => {
  const s = cutoverSample();
  expect(agendaViewers(s)[1].workspace.id).toBe("7");
  s.members[1].is_active = 0;
  const people = agendaViewers(s);
  expect(people[1].workspace.id).toBe("8");
  expect(people[2].canReadCalendar).toBe(false);
  expect(people[3]).toMatchObject({ canReadCalendar: false, canReadTodos: false });
  expect(people[4].canReadTodos).toBe(false);
});
it("发现孤立成员、缺失所有者、未完成推送和错误提醒时禁止放行", async () => {
  const s = cutoverSample();
  s.jobs.push({ status: "pending" }, { status: "sending" }, { status: "sent" });
  s.members.push({ ...s.members[0], user_id: "987" });
  s.members[0].is_active = 0;
  s.todos[0].remind_at = null;
  const summary = inventoryAgenda(s, options);
  expect(summary.problems).toMatchObject({
    orphanMember: 1,
    missingOwnerMembership: 1,
    pendingPush: 1,
    inFlightPush: 1,
    invalidPendingReminder: 1,
  });
  expect(summary.push.sent).toBe(1);
  expect((await scenario(s)).report.readyForRehearsal).toBe(false);
});
it("核对缺失、错位或倒退的日程游标，区分推送结果未知与不支持的队列状态", () => {
  const source = cutoverSample();
  const meeting = source.events[0];
  for (const due of [null, String(Number(meeting.next_due) + 1)]) {
    const s = structuredClone(source);
    s.events[0].next_due = due;
    expect(inventoryAgenda(s, options).problems.calendarCursor).toBe(1);
  }
  meeting.last_fired = meeting.next_due;
  source.jobs.push({ status: "unknown" }, { status: "invalid" });
  const inventory = inventoryAgenda(source, options);
  expect(inventory.push.unknown).toBe(1);
  expect(inventory.problems).toMatchObject({ calendarCursor: 1, unconfirmedPush: 1, unknownQueueState: 1 });
});
it("必须验证备份恢复，数据变化不能沿用上一次验证结果", async () => {
  const { state, staged } = await scenario();
  const noRestore = await reviewAgendaCutover(state.source, staged, options);
  expect(noRestore.problems.restoreUnverified).toBe(1);
  expect(() => assertAgendaHandoff(noRestore, state)).toThrow(/未通过/);
  const changed = structuredClone(state.source);
  changed.todos[0].content += "修改";
  expect(() => verifyAgendaRestore(state.source, changed)).toThrow(/恢复副本/);
});
it("最终复查阻断无版本变动的修改、游标、权限、推送与通知变化", async () => {
  const { report, state } = await scenario();
  for (const change of [
    (s) => (s.events[0].next_due = null),
    (s) => (s.events[0].last_fired = "7"),
    (s) => (s.todos[0].content = "变更"),
    (s) => (s.members[1].is_active = 0),
    (s) => (s.permissions[1].can_access = 0),
    (s) => (s.accounts[0].status = "disabled"),
    (s) => s.jobs.push({ status: "sending" }),
    (s) => s.notifications.push({ id: "42" }),
    (s) => (s.workspaces[0].status = "disabled"),
  ]) {
    const source = structuredClone(state.source);
    change(source);
    expect(() => assertAgendaHandoff(report, { ...state, source })).toThrow(/变化/);
  }
});
it("新增写入、投递或系列拆分后不得直接回退，批次不一致也不得放行", async () => {
  const { report, state } = await scenario();
  state.batch.status = state.from = "active";
  for (const field of Object.keys(state.activity))
    expect(() =>
      assertAgendaHandoff(report, { ...state, activity: { ...state.activity, [field]: 1 } }),
    ).toThrow(/保留增量/);
  state.batch.processed--;
  expect(() => assertAgendaHandoff(report, state)).toThrow(/批次状态/);
});
it("整批校验可发现来源引用与行级校验值一起变化", async () => {
  const { report, state, store } = await scenario();
  const record = store.records.values().next().value;
  record.item.title = "替换";
  record.ref.content_hash = recordHash(record);
  state.records = [...store.records.values()];
  expect(() => assertAgendaHandoff(report, state)).toThrow(/内容或进度/);
  await expect(readStagedAgenda(store, options.batchId)).rejects.toThrow(/清单/);
  await expect(rollbackAgendaMigration(store, options.batchId)).rejects.toThrow(/清单/);
});
it("报告识别同一实例内容、授权范围不符，最多保留 25 条不含原文的差异", async () => {
  const { state, store } = await scenario();
  state.batch.status = "active";
  const record = [...store.records.values()].find((r) => r.ref.source_key === "todo/12");
  record.item.title = "禁止写入报告的私密标题";
  const mismatch = await compareAgendaWindows(state.source, store, options.cutover);
  expect(mismatch.samples.some((s) => s.reason === "title")).toBe(true);
  expect(JSON.stringify(mismatch)).not.toContain(record.item.title);
  const leaked = await compareAgendaWindows(
    state.source,
    {
      transaction: (fn) =>
        store.transaction(fn).then((r) =>
          r.items
            ? {
                ...r,
                items: [
                  ...r.items,
                  ...Array.from({ length: 40 }, (_, i) => ({
                    occurrenceKey: "unseen/" + i,
                    title: record.item.title,
                  })),
                ],
              }
            : r,
        ),
    },
    options.cutover,
  );
  expect(leaked.hidden).toBeGreaterThan(25);
  expect(leaked.samples).toHaveLength(25);
  expect(JSON.stringify(leaked)).not.toContain(record.item.title);
});
