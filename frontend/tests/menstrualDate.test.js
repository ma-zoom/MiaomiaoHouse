import test from "node:test";
import assert from "node:assert/strict";
import { calendarCells, visibleCalendarCells, monthRange, shiftDay, shiftMonth, dateParts, periodAt, calendarDateMark, predictionText, predictionCountdown, optionLabel, FLOW_OPTIONS } from "../src/utils/menstrualDate.js";

test("calendar has 42 stable slots and only current-month dates", () => {
  const cells = calendarCells("2026-02");
  assert.equal(cells.length, 42);
  assert.equal(cells.filter((c) => c.day).length, 28);
  assert.equal(new Set(cells.map((c) => c.key)).size, 42);
  assert.ok(cells.filter((c) => c.day).every((c) => c.key.startsWith("2026-02-")));
});
test("date helpers handle leap years, year rollover and invalid dates", () => {
  assert.deepEqual(monthRange("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
  assert.equal(shiftDay("2028-02-28", 2), "2028-03-01");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(dateParts("2026-02-29"), null);
  assert.equal(dateParts("2026-13-01"), null);
});
test("unknown ending marks only its start and ongoing never marks future", () => {
  const unknown = { startDate: "2026-09-01", endState: "unknown", endDate: null };
  const ongoing = { startDate: "2026-09-10", endState: "ongoing", endDate: null };
  assert.equal(periodAt([unknown], "2026-09-02", "2026-09-14"), null);
  assert.equal(periodAt([ongoing], "2026-09-15", "2026-09-14"), null);
  assert.equal(periodAt([unknown], "2026-09-01", "2026-09-14"), unknown);
});
test("unfilled and explicitly none remain distinguishable", () => {
  assert.equal(optionLabel(FLOW_OPTIONS, null), "未填写");
  assert.equal(optionLabel(FLOW_OPTIONS, "none"), "无");
});
test("past estimates and disabled states use non-diagnostic wording", () => {
  assert.equal(predictionText({ prediction: { status: "past", startDate: "2026-09-01" } }), "上次预计开始 2026-09-01");
  assert.equal(predictionText({ prediction: { status: "disabled" } }), "周期估算未开启");
});

test("countdown uses calendar days and distinguishes future, today, past and paused", () => {
  const summary = { today: "2026-09-30", prediction: { status: "ready", startDate: "2026-10-02" } };
  assert.equal(predictionCountdown(summary), "还有 2 天 · 仅供参考");
  assert.equal(predictionText(summary), "下次预计开始 2026-10-02");
  assert.equal(predictionCountdown({ ...summary, today: "2026-10-02" }), "预计今天开始 · 以实际情况为准");
  assert.equal(predictionCountdown({ ...summary, today: "2026-10-05", prediction: { ...summary.prediction, status: "past" } }), "距预计日期已过 3 天，可补记实际开始日期");
  assert.equal(predictionCountdown({ ...summary, prediction: { ...summary.prediction, status: "paused" } }), "");
});

test("calendar marks forecast endpoints across months independently of middle days", () => {
  const summary = { today: "2026-09-14", prediction: { status: "ready", startDate: "2026-09-29", endDate: "2026-10-05" } };
  assert.equal(calendarDateMark([], "2026-09-29", summary).kind, "forecast-start");
  assert.equal(calendarDateMark([], "2026-10-01", summary).kind, "forecast-range");
  assert.equal(calendarDateMark([], "2026-10-05", summary).kind, "forecast-end");
  assert.equal(calendarDateMark([], "2026-10-06", summary), null);
  assert.equal(calendarDateMark([], "2026-09-28", summary), null);
  assert.equal(calendarDateMark([], "2026-09-29", { ...summary, prediction: { ...summary.prediction, status: "paused" } }), null);
  assert.equal(calendarDateMark([], "2026-09-29", { ...summary, prediction: { ...summary.prediction, status: "disabled" } }), null);
  assert.match(calendarDateMark([], "2026-09-29", { ...summary, prediction: { ...summary.prediction, status: "past" } }).description, /预计日期已过/);
});

test("actual dates take priority over estimates and same-day endpoints remain explicit", () => {
  const summary = { today: "2026-09-14", prediction: { status: "past", startDate: "2026-09-01", endDate: "2026-09-07" } };
  const periods = [{ startDate: "2026-09-01", endDate: "2026-09-05", endState: "confirmed" }];
  assert.equal(calendarDateMark(periods, "2026-09-01", summary).kind, "actual-start");
  assert.equal(calendarDateMark(periods, "2026-09-03", summary).kind, "actual-range");
  assert.equal(calendarDateMark(periods, "2026-09-05", summary).kind, "actual-end");
  assert.equal(calendarDateMark([{ ...periods[0], endDate: "2026-09-01" }], "2026-09-01", summary).kind, "actual-both");
  assert.equal(calendarDateMark([], "2026-09-01", { ...summary, prediction: { ...summary.prediction, endDate: "2026-09-01" } }).kind, "forecast-both");
});

test("yesterday's start shows the current period today and an estimated seventh-day ending", () => {
  const summary = { today: "2026-09-14", prediction: { status: "ready", startDate: "2026-10-11", endDate: "2026-10-17" } };
  const periods = [{ startDate: "2026-09-13", endDate: null, endState: "unknown", estimatedEndDate: "2026-09-19" }];
  assert.equal(calendarDateMark(periods, "2026-09-13", summary).kind, "actual-start");
  assert.deepEqual(calendarDateMark(periods, "2026-09-14", summary), { kind: "current-range", label: "第2天", description: "本次经期第 2 天，开始于 2026-09-13，按参考时长估算，实际结束未确认" });
  assert.equal(calendarDateMark(periods, "2026-09-15", summary).label, "");
  assert.equal(calendarDateMark(periods, "2026-09-19", summary).kind, "current-end");
  assert.equal(calendarDateMark(periods, "2026-09-20", summary), null);
  assert.equal(calendarDateMark(periods, "2026-10-11", summary).kind, "forecast-start");
  assert.equal(calendarDateMark(periods, "2026-09-14", { ...summary, prediction: { status: "paused" } }), null);
  assert.equal(calendarDateMark(periods, "2026-09-14", { ...summary, prediction: { status: "disabled" } }), null);
});

test("current period handles month boundaries and explicit actual endings supersede estimates", () => {
  const summary = { today: "2026-09-01", prediction: { status: "ready", startDate: "2026-09-27", endDate: "2026-10-03" } };
  const periods = [{ startDate: "2026-08-30", endDate: null, endState: "unknown", estimatedEndDate: "2026-09-05" }];
  assert.equal(calendarDateMark(periods, "2026-09-01", summary).label, "第3天");
  assert.equal(calendarDateMark(periods, "2026-09-05", summary).kind, "current-end");
  const confirmed = [{ ...periods[0], endState: "confirmed", endDate: "2026-09-01", estimatedEndDate: null }];
  assert.equal(calendarDateMark(confirmed, "2026-09-01", summary).kind, "actual-end");
  assert.equal(calendarDateMark(confirmed, "2026-09-02", summary), null);
});

test("compact calendar removes only empty trailing weeks and retains every date", () => {
  for (const [month, slots, days] of [["2026-02", 28, 28], ["2026-09", 35, 30], ["2026-08", 42, 31]]) {
    const cells = visibleCalendarCells(month);
    assert.equal(cells.length, slots);
    assert.equal(cells.filter((cell) => cell.day).length, days);
    assert.equal(cells.at(-7).day !== null || cells.slice(-7).some((cell) => cell.day), true);
    assert.ok(cells.filter((cell) => cell.day).every((cell) => cell.key.startsWith(month)));
  }
  assert.deepEqual(visibleCalendarCells("invalid"), []);
});
