import test from "node:test";
import assert from "node:assert/strict";
import { calculateWorkProgressSegments } from "../src/utils/workProgress.js";
import { calculateWorkEarnings } from "../src/utils/workEarnings.js";
import { DEFAULT_WORK_SCHEDULE } from "../../shared/workPreferences.mjs";

function segments(time, schedule = DEFAULT_WORK_SCHEDULE, overtime = true, workday = true) {
  return calculateWorkProgressSegments({now: new Date(`2026-11-05T${time}`), schedule, isWorkday: workday, isOvertimeToday: overtime});
}

test("segments use actual morning, afternoon and evening hours instead of equal partitions", () => {
  const result = segments("17:57:00");
  assert.deepEqual(result.map(item => item.label), ["上午", "下午", "晚上"]);
  assert.deepEqual(result.map(item => item.durationSeconds), [3.5 * 3600, 4.5 * 3600, 1.5 * 3600]);
  assert.ok(Math.abs(result.reduce((sum, item) => sum + item.widthPercent, 0) - 100) < 0.000001);
  assert.deepEqual(result.map(item => item.displayPercent), [100, 99, 0]);
  assert.deepEqual(result.map(item => item.isCurrent), [false, true, false]);
});

test("breaks freeze the completed segments and do not activate a work segment", () => {
  assert.deepEqual(segments("12:00:00").map(item => item.workedSeconds), segments("13:29:59").map(item => item.workedSeconds));
  assert.ok(segments("12:30:00").every(item => !item.isCurrent));
  assert.deepEqual(segments("18:00:00").map(item => item.workedSeconds), segments("18:59:59").map(item => item.workedSeconds));
  assert.ok(segments("18:30:00").every(item => !item.isCurrent));
  assert.equal(segments("19:00:00")[2].isCurrent, true);
  assert.ok(Math.abs(segments("19:30:00")[2].percent - 100 / 3) < 1e-10);
});

test("skipped overtime removes the evening segment and rescales the regular segments", () => {
  const result = segments("17:57:00", {...DEFAULT_WORK_SCHEDULE, overtimeStart: "", overtimeEnd: ""}, false);
  assert.deepEqual(result.map(item => item.id), ["morning", "afternoon"]);
  assert.deepEqual(result.map(item => item.widthPercent), [43.75, 56.25]);
  assert.deepEqual(segments("18:00:00", DEFAULT_WORK_SCHEDULE, false).map(item => item.displayPercent), [100, 100]);
});

test("custom schedule widths and worked time agree with the existing income time calculation", () => {
  const schedule = {...DEFAULT_WORK_SCHEDULE, workStart: "09:00", workEnd: "17:00", lunchStart: "12:00", lunchEnd: "13:00", overtimeStart: "20:00", overtimeEnd: "21:00"};
  for (const time of ["08:59:59", "10:15:30", "12:59:59", "16:23:41", "19:00:00", "20:30:00", "23:00:00"]) {
    const result = segments(time, schedule);
    const totals = calculateWorkEarnings({now: new Date(`2026-11-05T${time}`), schedule, isWorkday: true, isOvertimeToday: true});
    assert.equal(result.reduce((sum, item) => sum + item.workedSeconds, 0), totals.workedSeconds, time);
    assert.equal(result.reduce((sum, item) => sum + item.durationSeconds, 0), totals.targetSeconds, time);
  }
});

test("zero duration periods are omitted and days off have no segments", () => {
  assert.deepEqual(segments("10:00:00", DEFAULT_WORK_SCHEDULE, true, false), []);
  assert.deepEqual(segments("10:00:00", {...DEFAULT_WORK_SCHEDULE, workStart: "12:00"}).map(item => item.id), ["afternoon", "evening"]);
  assert.deepEqual(segments("10:00:00", {...DEFAULT_WORK_SCHEDULE, lunchEnd: "18:00"}, false).map(item => item.id), ["morning"]);
});

test("a stage reaches 100 only at its endpoint and the whole plan stops at the final endpoint", () => {
  assert.equal(segments("11:59:59")[0].displayPercent, 99);
  assert.equal(segments("12:00:00")[0].displayPercent, 100);
  assert.equal(segments("17:59:59")[1].displayPercent, 99);
  assert.equal(segments("18:00:00")[1].displayPercent, 100);
  assert.equal(segments("20:29:59")[2].displayPercent, 99);
  assert.deepEqual(segments("20:30:00").map(item => item.displayPercent), [100, 100, 100]);
  assert.deepEqual(segments("23:59:59").map(item => item.workedSeconds), segments("20:30:00").map(item => item.workedSeconds));
});
