import test from "node:test";
import assert from "node:assert/strict";
import { agendaDestination, agendaNoticeId } from "../src/utils/agendaNotificationLink.js";
const notice = {
  type: "agenda_reminder",
  agendaNotice: "15",
  todoDate: "2026-12-21",
  body: "不应出现在地址里",
};
test("站内提醒、设备通知和刷新都按收件箱编号定位，不在网址中传递标题", () => {
  for (const workspaceId of [null, "7"]) {
    const { name, query } = agendaDestination({ ...notice, workspaceId });
    assert.equal(name, workspaceId ? "personal-todo" : "calendar");
    assert.equal(query.date, notice.todoDate);
    assert.equal(agendaNoticeId(name, query), "15");
    assert.equal(agendaNoticeId("home", query), null);
    assert.equal(JSON.stringify(query).includes(notice.body), false);
    if (workspaceId)
      assert.deepEqual(
        query,
        Object.fromEntries(new URLSearchParams("agendaNotice=15&date=2026-12-21&workspaceId=7")),
      );
    else assert.equal(query.view, "day");
  }
});
test("旧链接维持原处理，拒绝多值、混合编号和越界日期", () => {
  for (const type of ["todo_reminder", "calendar_reminder"])
    assert.equal(agendaDestination({ ...notice, type }), null);
  const { name, query } = agendaDestination(notice);
  for (const agendaNotice of ["0", "-3", "3.1", "1/2", ["1", "2"], "9007199254740993", null])
    assert.equal(agendaNoticeId(name, { ...query, agendaNotice }), null);
  for (const patch of [{ todoId: "3" }, { view: "year" }, { date: "2026-02-29" }, { workspaceId: "7" }])
    assert.equal(agendaNoticeId(name, { ...query, ...patch }), null);
  assert.equal(agendaDestination({ ...notice, workspaceId: "xx" }), null);
});
