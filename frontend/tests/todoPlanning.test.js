import test from "node:test";
import assert from "node:assert/strict";
import {
  planningRange,
  planningTargets,
  needsIndividualEdit,
  taskProgress,
  isPendingTask,
  backlogTasks,
} from "../src/utils/todoPlanning.js";

test("遗留分页以开始日去重，排除已完成、历史未标记和仍跨入今天的安排", () => {
  const today = "2026-12-15",
    range = planningRange("backlog", "2026-12-14", today);
  assert.deepEqual(range, ["2026-11-15", "2026-12-14"]);
  const rows = [
    { id: 1, todo_date: "2026-11-15" },
    { id: 2, todo_date: "2026-11-14" },
    { id: 3, todo_date: "2026-12-14", completed: true },
    { id: 4, todo_date: "2026-12-14", entry: { status: "unmarked" } },
    { id: 5, todo_date: "2026-12-14", entry: { status: "open", end: "2026-12-15T00:01" } },
    { id: 6, todo_date: "2026-12-14", entry: { status: "open", end: "2026-12-15T00:00" } },
  ];
  assert.deepEqual(
    backlogTasks(rows, range, today).map((x) => x.id),
    [1, 6],
  );
  assert.deepEqual(planningRange("recent", today, today), ["2026-12-14", "2026-12-22"]);
});
test("改期目标按周一及真实班休推算，提醒和重复单独编辑", () => {
  const rules = new Map([["2026-10-10", { type: "holiday" }]]);
  assert.equal(planningTargets("2026-10-09", rules, true)[2].date, "2026-10-12");
  assert.equal(planningTargets("2026-10-09", null, true)[2].date, "2026-10-10");
  assert.equal(planningTargets("2026-10-12", rules, true)[3].date, "2026-10-19");
  assert.equal(planningTargets("2027-12-31", rules, true)[2].estimate, true);
  assert.equal(needsIndividualEdit({ entry: { repeat: "weekly" } }), true);
  assert.equal(needsIndividualEdit({ remind_at: "2026-12-15 14:30" }), true);
  assert.equal(needsIndividualEdit({ entry: { repeat: "none" } }), false);
});

test("四象限完成进度以当天全部有效待办计算，排除历史未标记的日程", () => {
  const rows = [
    { completed: true }, { completed: false },
    { entry: { status: "open" }, completed: false },
    { entry: { status: "unmarked" }, completed: false },
    { entry: { status: "done" }, completed: true },
  ];
  assert.deepEqual(taskProgress(rows), { total: 4, pending: 2, done: 2 });
  assert.equal(rows.filter(isPendingTask).length, 2);
  assert.deepEqual(taskProgress([]), { total: 0, pending: 0, done: 0 });
});
