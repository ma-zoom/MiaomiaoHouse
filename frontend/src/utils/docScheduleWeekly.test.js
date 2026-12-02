import test from "node:test";
import assert from "node:assert/strict";
import { isEmptyWeeklyPlaceholder, loadWeeklyWorkspace, planWeeklyTodoImport } from "./docScheduleWeekly.js";

const todo = (content, values = {}) => ({
  block_type: "todo", content, completed: false, parent_category: "本周", category: "开发", ...values
});

test("initializes a missing historical week in that week and uses its server identity", async () => {
  const calls = [];
  const items = await loadWeeklyWorkspace({ periodStart: "2025-12-29", id: () => "new-row",
    list: async (period) => { calls.push(period); return { items: [] }; },
    create: async (block) => { calls.push(block); return { item: { ...block, sequence: 2000 } }; }
  });
  assert.equal(calls[0], "2025-12-29");
  assert.equal(calls[1].schedule_date, "7025-12-29");
  assert.equal(items[0].period_start, "2025-12-29");
  assert.equal(items[0].parent_category, "本周");
  assert.equal(items[0].category, "本周计划");
  assert.equal(items[0].sequence, 2000);
});

test("a failed read cannot create an empty week over existing data", async () => {
  let created = false;
  await assert.rejects(loadWeeklyWorkspace({ periodStart: "2026-11-16", id: () => "new",
    list: async () => { throw Error("offline"); }, create: async () => { created = true; }
  }), /offline/);
  assert.equal(created, false);
});

test("existing weeks never receive another initialization row; failed initialization propagates", async () => {
  const existing = [todo("已有事项")];
  assert.equal(await loadWeeklyWorkspace({ periodStart: "2026-11-16", list: async () => ({ items: existing }),
    create: () => assert.fail("must not create") }), existing);
  await assert.rejects(loadWeeklyWorkspace({ periodStart: "2026-11-16", list: async () => ({ items: [] }),
    id: () => "new", create: async () => { throw Error("create failed"); } }), /create failed/);
});

test("import skips completed destination tasks, repeated source tasks, source text and finished tasks", () => {
  const { rows } = planWeeklyTodoImport([
    todo("已处理"), todo("新任务", { todo_time: "wd:135" }), todo(" 新任务 "),
    todo("说明", { block_type: "text" }), todo("源已完成", { completed: true }), todo("  ")
  ], [todo("已处理", { completed: true, sequence: 8500 })], "2026-11-23", () => "new");
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { id: "new", schedule_date: "7026-11-23", record_type: "weekly", period_start: "2026-11-23",
    block_type: "todo", content: "新任务", completed: false, parent_category: "本周", category: "开发", todo_time: "wd:135", sequence: 9500 });
});

test("re-reading after partial success or a lost acknowledgement imports only the missing tasks", () => {
  const source = [todo("甲"), todo("乙"), todo("丙")];
  const acknowledged = planWeeklyTodoImport(source, [], "2026-11-23", () => "created").rows[0];
  const retried = planWeeklyTodoImport(source, [acknowledged], "2026-11-23", () => "retry").rows;
  assert.deepEqual(retried.map((row) => row.content), ["乙", "丙"]);
  assert.equal(planWeeklyTodoImport(source, [acknowledged, ...retried], "2026-11-23", () => "again").rows.length, 0);
});

test("category names containing the old separator remain distinct", () => {
  const source = [todo("任务", { parent_category: "A###B", category: "C" }), todo("任务", { parent_category: "A", category: "B###C" })];
  assert.equal(planWeeklyTodoImport(source, [], "2026-11-23", () => "id").rows.length, 2);
});

test("cleanup removes only inactive initialization placeholders", () => {
  const blank = { block_type: "text", content: "", parent_category: "本周", category: "本周计划" };
  assert.equal(isEmptyWeeklyPlaceholder(blank), true);
  assert.equal(isEmptyWeeklyPlaceholder({ ...blank, parent_category: "默认", category: "常规" }), true);
  for (const changes of [{ content: "备注" }, { completed: true }, { todo_time: "wd:1" }, { block_type: "todo" }, { category: "自己的分类" }]) {
    assert.equal(isEmptyWeeklyPlaceholder({ ...blank, ...changes }), false);
  }
});
