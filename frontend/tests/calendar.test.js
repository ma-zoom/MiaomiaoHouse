import assert from "node:assert/strict";
import test from "node:test";
import {
  calendarMonthDays,
  calendarWeek,
  isDateKey,
  monthTarget,
  rangeLabel,
  resolveCalendarQuery,
  shanghaiToday,
  shiftPeriod,
} from "../src/utils/calendarDates.js";
import {
  annualGroups,
  annualRule,
  lunarFor,
  festival,
  calendarDayLabels,
  monthHolidays,
} from "../src/utils/calendarHolidays.js";
import { groupCalendarTodos } from "../src/utils/calendarTodos.js";
import { createPageBindings } from "../src/navigation/pageBindings.js";

const focus = "2026-10-10",
  today = "2026-12-14";
test("日期链接逐字段校正，空地址按账号偏好定位今天", () => {
  assert.deepEqual(resolveCalendarQuery({}, "day", today), { view: "day", date: today });
  assert.deepEqual(resolveCalendarQuery({ view: "week", date: "2026-02-29" }, "year", today), {
    view: "week",
    date: today,
  });
  for (const view of ["__proto__", "constructor", ["week"], "agenda", null]) {
    assert.deepEqual(resolveCalendarQuery({ view, date: focus }, "day", today), {
      view: "month",
      date: focus,
    });
  }
  assert.ok(isDateKey("2028-02-29"));
  for (const invalid of ["2026-13-01", "2026-01-00", "2026-4-20", "2026-04-31", ["2026-06-01"], "0000-00-01"])
    assert.ok(!isDateKey(invalid));
});
test("北京时间跨日，公历自然日不受设备时区影响", () => {
  assert.equal(shanghaiToday(new Date("2026-12-31T15:59:59Z")), "2026-12-31");
  assert.equal(shanghaiToday(new Date("2026-12-31T16:00:00Z")), "2027-01-01");
  assert.equal(shiftPeriod("2026-12-31", "day", 1), "2027-01-01");
  assert.equal(shiftPeriod("2026-12-31", "week", 1), "2027-01-07");
});
test("连续翻页恢复原日号，手选后使用新日号", () => {
  const feb = shiftPeriod("2026-01-31", "month", 1);
  assert.equal(feb, "2026-02-28");
  assert.equal(shiftPeriod(feb, "month", 1, 31), "2026-03-31");
  assert.equal(shiftPeriod(feb, "month", 1), "2026-03-28");
  const normal = shiftPeriod("2028-02-29", "year", 1);
  assert.equal(normal, "2029-02-28");
  assert.equal(shiftPeriod(normal, "year", -1, 29), "2028-02-29");
  assert.equal(monthTarget("2026-10", focus, today), focus);
  assert.equal(monthTarget("2026-12", focus, today), today);
  assert.equal(monthTarget("2026-02", focus, today), "2026-02-01");
});
test("周一开头，月历固定六行，跨年标题包含两端年份", () => {
  const days = calendarMonthDays("2026-10");
  assert.equal(days[0].date, "2026-09-28");
  assert.equal(days.at(-1).date, "2026-11-08");
  assert.deepEqual(
    calendarWeek(focus),
    days.slice(7, 14).map((x) => x.date),
  );
  assert.equal(rangeLabel("2026-12-31", "week", true), "2026/12/28 – 2027/1/3");
  assert.equal(calendarWeek("2026-12-31")[6], "2027-01-03");
  assert.ok(calendarMonthDays("9999-12").every((d) => !d.date || isDateKey(d.date)));
});
test("年度通知、节名和农历各自独立，不把普通周末推作放假", () => {
  assert.equal(annualGroups(2026)[1].daysCount, 9);
  assert.equal(annualGroups(2025)[1].daysCount, 8);
  assert.equal(annualRule("2026-10-05").type, "holiday");
  assert.equal(annualRule(focus).type, "workday");
  assert.equal(annualRule("2026-10-11"), undefined);
  assert.equal(annualRule("2027-01-31").type, "workday");
  assert.equal(annualRule("2028-10-01"), undefined);
  assert.equal(festival("2028-10-01", lunarFor("2028-10-01")), "国庆节");
  assert.equal(festival("2026-10-18", lunarFor("2026-10-18")), "重阳节");
  assert.equal(lunarFor(focus).label, "九月");
  assert.equal(lunarFor(focus).dayLabel, "初一");
});
test("工作区隔离，按待办日归组，去重并排除已完成和范围外的记录", () => {
  const row = { workspace_id: 6, todo_date: focus, id: 1, content: "提交周报" };
  const rows = groupCalendarTodos(
    [
      row,
      row,
      { ...row, id: 2, completed: true },
      { ...row, id: 3, workspace_id: 7 },
      { ...row, id: 4, todo_date: "2026-10-12" },
    ],
    6,
    focus,
    focus,
  );
  assert.deepEqual(
    rows.get(focus).map((t) => t.id),
    [1],
  );
  assert.equal(rows.size, 1);
});
test("同日提醒稳定排序，跨日只出现一次，已取消提醒归未定时", () => {
  const rows = [
    "2026-10-09 18:00:00",
    null,
    focus + " 09:00:00",
    focus + " 08:30:00",
    focus + " 09:00:00",
    focus + " 07:30:00",
  ].map((remind_at, i) => ({
    id: i + 1,
    todo_date: focus,
    workspace_id: 6,
    remind_at,
    reminder_state: i === 5 ? "canceled" : "pending",
  }));
  const grouped = groupCalendarTodos(rows, 6, "2026-10-09", focus);
  assert.equal(grouped.size, 1);
  assert.deepEqual(
    grouped.get(focus).map((t) => t.id),
    [4, 3, 5, 1, 2, 6],
  );
  assert.equal(grouped.get(focus)[3].label, "10 月 9 日 18:00 提醒");
  assert.equal(grouped.get(focus)[5].label, "未定时");
});
test("主页假期摘要与月格采用相同的人工覆盖规则，补班日不会同时列为放假", () => {
  const custom = { date: "2026-01-02", name: "公司补班", type: "workday" };
  const overrides = new Map([[custom.date, custom]]);
  assert.deepEqual(
    monthHolidays("2026-01", overrides).map((h) => [h.targetDate, h.type]),
    [
      ["2026-01-01", "statutory"],
      ["2026-01-02", "workday"],
      ["2026-01-03", "statutory"],
    ],
  );
  assert.equal(calendarDayLabels(custom.date, custom, false).label, "公司补班");
  assert.equal(calendarDayLabels("2026-01-01", null, false).label, "元旦");
  assert.equal(calendarDayLabels("2026-01-08", null, false).label, "");
  assert.equal(monthHolidays("2026-01", null)[0].days, 3);
});
test("日历、人工班休、个人待办和主页入口分别授权", () => {
  const ctx = { canAccess: (key) => key === "calendar" };
  const cal = createPageBindings("calendar", ctx).props;
  assert.equal(cal.canReadTodos, false);
  assert.equal(cal.canReadOverrides, true);
  assert.equal(cal.canManageHolidays, false);
  const admin = { ...ctx, canManageHolidays: true };
  assert.equal(createPageBindings("calendar", admin).props.canManageHolidays, true);
  assert.equal(createPageBindings("home", admin).props.canManageHolidays, undefined);
  assert.equal(
    createPageBindings("home", { canAccess: (key) => key !== "calendar" }).props.canReadTodos,
    false,
  );
  const home = createPageBindings("home", { canAccess: () => true, currentUser: { unifiedAgenda: true } });
  assert.equal(home.props.unifiedAgenda, true);
  assert.equal(home.props.canReadTodos, true);
  assert.equal(createPageBindings("home", ctx).props.canOpenCalendar, true);
  for (const key of ["accounting", "home"])
    assert.ok(createPageBindings("calendar", { canAccess: (k) => k === key }).props.canReadOverrides);
});
