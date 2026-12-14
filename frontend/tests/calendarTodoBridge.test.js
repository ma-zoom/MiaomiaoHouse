import assert from "node:assert/strict";
import test from "node:test";
import { groupCalendarTodos } from "../src/utils/calendarTodos.js";
import { shiftedReminder, pastReminder, recentTodoRange, recentTodos, todoTarget, validTarget } from "../src/utils/todoBridge.js";
import { createPageBindings } from "../src/navigation/pageBindings.js";
import { minute } from "../../shared/calendarEvents.mjs";

const row = { id: 1, workspace_id: 6, revision: 4, todo_date: "2028-03-01",
  content: "提交周报", remind_at: "2028-02-29 16:00:00", reminder_state: "pending" };

test("待办与已完成独立分组，保留版本、工作区与原日期", () => {
  const list = [row, row, { ...row, id: 2, completed: true }, { ...row, id: 3, workspace_id: 7 }];
  const args = [list, 6, "2028-02-29", "2028-03-01"];
  const active = groupCalendarTodos(...args);
  const done = groupCalendarTodos(...args, true);
  assert.equal(active.size, 1);
  assert.equal(active.get(row.todo_date).length, 1);
  assert.equal(active.get(row.todo_date)[0].revision, 4);
  assert.deepEqual(done.get(row.todo_date).map(t => t.id), [2]);
  assert.deepEqual(todoTarget(active.get(row.todo_date)[0]), { date: "2028-03-01", todoId: "1", workspaceId: "6" });
});

test("跨日改期保留相对提前量、秒精度，已取消已发出不重新投递", () => {
  assert.equal(shiftedReminder(row, "2028-01-01"), "2027-12-31 16:00:00");
  assert.equal(shiftedReminder({ ...row, remind_at: "2028-03-01 12:35:20" }, "2028-03-02"), "2028-03-02 12:35:20");
  for (const reminder_state of ["sent", "none", "canceled"])
    assert.equal(shiftedReminder({ ...row, reminder_state }, "2028-03-02"), null);
  assert.equal(shiftedReminder(row, "2027-02-29"), null);
  assert.equal(pastReminder(row.remind_at, minute("2028-02-29T16:01")), true);
  assert.equal(pastReminder(row.remind_at, minute("2028-02-29T15:59")), false);
});

test("近期筛选包含昨天、今天与未来七天，两端含边界且不改动原数据", () => {
  const range = recentTodoRange("2027-01-01");
  assert.deepEqual(range, ["2026-12-31", "2027-01-08"]);
  const items = ["2026-12-30", ...range, "2027-01-09", "2027-01-01"].map((todo_date,i) => ({ todo_date, completed:i===4 }));
  assert.deepEqual(recentTodos(items, range).map(t => t.todo_date),range);
  assert.equal(items.length,5);
});

test("任务反向链接要求完整的日期、工作区和编号，保留菜单权限", () => {
  const target = todoTarget(row);
  assert.ok(validTarget(target));
  for (const field of [{todoId:["1"]},{workspaceId:"0"},{date:"2026-02-29"},{todoId:"NaN"}])
    assert.equal(validTarget({ ...target,...field }),false);
  const ctx = { canAccess: key => key === "personal-todo", navigate: () => {} };
  assert.equal(createPageBindings("personal-todo",ctx).props.canOpenCalendar,false);
  assert.equal(createPageBindings("personal-todo",ctx).events.navigate,ctx.navigate);
});
