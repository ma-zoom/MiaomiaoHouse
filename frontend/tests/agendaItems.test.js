import assert from "node:assert/strict";
import test from "node:test";
import { agendaWindows } from "../../shared/agendaItems.mjs";
import { calendarAgenda, todoAgenda } from "../src/utils/agendaView.js";
import { projectAgenda } from "../../backend/src/agendaProjection.js";
import { compareAgendaDay } from "../../backend/src/agendaComparison.js";
import { agendaSample, monday, query, viewer } from "../../backend/tests/agendaSample.js";

// 仅在 Node 测试中串起后端和前端，使用真实的 JSON 传输边界。
function read(data, request, id = 1) {
  return JSON.parse(JSON.stringify(projectAgenda(data, viewer(id), request))).items;
}

test("日历三个区域互斥，提醒不产生额外时间块，未完成与全部共用实例", () => {
  const rows = read(agendaSample(), query());
  const original = structuredClone(rows);
  const { allDay, timed, unscheduled, counts } = calendarAgenda(rows, monday);
  assert.deepEqual(allDay, []);
  assert.deepEqual(
    timed.map((x) => x.title),
    ["产品评审", "跨天事项"],
  );
  assert.deepEqual(
    unscheduled.map((x) => x.title),
    ["交周报", "归还投影仪"],
  );
  assert.deepEqual(counts, { total: 4, open: 3, done: 1, unmarked: 0 });
  const list = todoAgenda(rows, monday, monday);
  assert.deepEqual(list.counts, counts);
  assert.deepEqual(
    list.items.map((x) => x.occurrenceKey),
    [...timed, ...unscheduled].map((x) => x.occurrenceKey),
  );
  assert.equal(todoAgenda(rows, monday, monday, { openOnly: true }).items.length, 3);
  assert.deepEqual(rows, original);
});

test("全天、历史未标记、手工排序和未分类，重复载入不重复计数", () => {
  const data = agendaSample();
  data.cutover = monday + "T10:30";
  data.events.push({
    userId: 1,
    id: "317604a9-f41a-4748-b836-e5e82ad2afc3",
    version: 1,
    data: {
      event: {
        title: "全天外出",
        allDay: true,
        start: monday + "T00:00",
        end: "2026-12-22T00:00",
        repeat: "none",
        reminder: 0,
      },
      exceptions: {},
    },
  });
  data.todos.push({ ...data.todos[0], id: 99, content: "先处理", sort_order: 1 });
  const rows = read(data, query()).reverse();
  const day = calendarAgenda([...rows, ...rows], monday);
  assert.equal(day.allDay[0].reminder.at, monday + "T09:00");
  assert.equal(day.timed[0].status, "unmarked");
  assert.deepEqual(
    day.unscheduled.map((x) => x.title),
    ["先处理", "交周报", "归还投影仪"],
  );
  assert.deepEqual(day.counts, { total: 6, open: 4, done: 1, unmarked: 1 });
  const statuses = todoAgenda(rows, monday, monday).items.map((item) => item.status);
  assert.deepEqual(statuses, ["open", "open", "open", "open", "done", "unmarked"]);
  const recent = todoAgenda(rows, monday, "2026-12-22", { openOnly: true });
  assert.equal(recent.items.length, 4);
  assert.equal(recent.items.filter((x) => x.quadrant === null).length, 4);
  assert.equal(calendarAgenda(rows, "2026-12-22").allDay.length, 0);
});

test("跨午夜每天有一次，清单跨日只算一次，恰好午夜结束不进入第二天", () => {
  const data = agendaSample();
  const rows = read(data, query("list", monday, "2026-12-22"));
  const tomorrow = calendarAgenda(rows, "2026-12-22");
  assert.equal(tomorrow.timed.length, 1);
  assert.equal(tomorrow.timed[0].occurrenceKey, calendarAgenda(rows, monday).timed[1].occurrenceKey);
  assert.equal(todoAgenda(rows, monday, "2026-12-22").counts.total, 4);
  assert.equal(todoAgenda(rows, "2026-12-22", "2026-12-22").items[0].date, monday);
  data.events[1].data.event.end = "2026-12-22T00:00";
  assert.equal(calendarAgenda(read(data, query()), "2026-12-22").counts.total, 0);
});

test("45 天拆成 42 + 3 天，跨段事项保持完整且去重", () => {
  const data = agendaSample();
  const from = "2026-11-24",
    to = "2027-01-07";
  const windows = agendaWindows(from, to);
  assert.deepEqual(windows, [
    { from, to: "2027-01-04" },
    { from: "2027-01-05", to },
  ]);
  const overnight = data.events[1].data.event;
  Object.assign(overnight, { start: "2027-01-04T23:00", end: "2027-01-05T01:00" });
  const parts = windows.flatMap((w) => read(data, query("list", w.from, w.to)));
  const full = read(data, query("list", from, to));
  assert.equal(parts.length, full.length + 1);
  assert.deepEqual(todoAgenda(parts, from, to).items, todoAgenda(full, from, to).items);
  assert.equal(calendarAgenda(parts, windows[0].to).timed.length, 2);
  assert.equal(calendarAgenda(parts, windows[1].from).timed.length, 1);
  assert.equal(full.filter((x) => x.title === "跨天事项").length, 1);
});

test("分段之间事项或本次状态已被修改时拒绝拼接过期数据", () => {
  const item = read(agendaSample(), query())[1];
  for (const patch of [{ version: item.version + 1 }, { instanceVersion: 1, status: "done" }]) {
    assert.throws(() => todoAgenda([item, { ...item, ...patch }], monday, "2026-12-22"), { status: 409 });
  }
});

test("两位成员四个日期逐项核对，隐藏内容、多出、缺失、状态差异均为零", () => {
  const data = agendaSample();
  const checks = [
    [1, [4, 1, 0, 1]],
    [2, [2, 0, 0, 0]],
  ];
  const dates = [monday, "2026-12-22", "2026-12-28", "2026-12-29"];
  for (const [id, totals] of checks) {
    const range = read(data, query("list", monday, dates.at(-1)), id);
    dates.forEach((date, index) => {
      const day = calendarAgenda(read(data, query("calendar", date), id), date);
      const actual = [...day.allDay, ...day.timed, ...day.unscheduled];
      const expected = todoAgenda(range, date, date).items;
      const allowedKeys = new Set(
        expected.filter((x) => x.visibility === "shared" || id === 1).map((x) => x.occurrenceKey),
      );
      assert.equal(actual.length, totals[index]);
      assert.deepEqual(compareAgendaDay({ userId: id, date, actual, expected, allowedKeys }), []);
    });
  }
});
