import test from "node:test";
import assert from "node:assert/strict";
import { calculateWorkEarnings, formatWorkMoney, formatWorkedDuration } from "../src/utils/workEarnings.js";

const schedule = {
  workStart: "08:30", workEnd: "18:00", lunchStart: "12:00", lunchEnd: "13:30",
  overtimeStart: "19:00", overtimeEnd: "20:30",
  salaryMode: "monthly", salaryAmount: 17400, monthlyWorkDays: 21.75, overtimeHourlyRate: 120
};

function earnings(time, overrides = {}, flags = {}) {
  return calculateWorkEarnings({
    now: new Date(`2026-09-24T${time}`), schedule: {...schedule, ...overrides},
    isWorkday: true, isOvertimeToday: true, ...flags
  });
}

test("monthly, daily and hourly salaries all convert to the configured regular hours", () => {
  for (const overrides of [{}, {salaryMode: "daily", salaryAmount: 800}, {salaryMode: "hourly", salaryAmount: 100}]) {
    const result = earnings("09:30:00", overrides);
    assert.equal(result.regularHourlyRate, 100);
    assert.equal(result.regularEarned, 100);
    assert.equal(result.totalExpected, 980);
    assert.equal(result.targetSeconds, 9.5 * 3600);
  }
});

test("pay updates to seconds, freezes at breaks and stops at the end of each shift", () => {
  for (const [time, regularEarned, overtimeEarned] of [
    ["00:00:00", 0, 0], ["08:29:59", 0, 0], ["08:30:00", 0, 0], ["08:30:36", 1, 0],
    ["12:00:00", 350, 0], ["13:29:59", 350, 0], ["13:30:00", 350, 0],
    ["18:00:00", 800, 0], ["18:59:59", 800, 0], ["19:00:00", 800, 0],
    ["19:30:00", 800, 60], ["20:30:00", 800, 180], ["23:59:59", 800, 180]
  ]) {
    const result = earnings(time);
    assert.equal(result.regularEarned, regularEarned, time);
    assert.equal(result.overtimeEarned, overtimeEarned, time);
    assert.equal(result.totalEarned, regularEarned + overtimeEarned, time);
  }
});

test("custom breaks and gaps do not count as work, including no lunch break", () => {
  const custom = {workStart: "09:00", workEnd: "17:00", lunchStart: "12:00", lunchEnd: "13:00", overtimeStart: "20:00", overtimeEnd: "21:00"};
  assert.equal(earnings("19:30:00", custom).totalEarned, 800);
  assert.equal(earnings("20:30:00", custom).totalEarned, 860);
  assert.equal(earnings("18:00:00", {lunchStart: "12:00", lunchEnd: "12:00"}).regularEarned, 800);
});

test("days off have zero pay and zero target hours; skipped overtime accepts inactive empty times", () => {
  const off = earnings("23:59:59", {}, {isWorkday: false});
  assert.equal(off.totalEarned, 0);
  assert.equal(off.totalExpected, 0);
  assert.equal(off.targetSeconds, 0);
  const skipped = earnings("23:59:59", {overtimeStart: "", overtimeEnd: ""}, {isOvertimeToday: false});
  assert.equal(skipped.totalEarned, 800);
  assert.equal(skipped.totalExpected, 800);
  assert.equal(skipped.workedSeconds, 8 * 3600);
});

test("zero overtime rate and zero salary are supported independently", () => {
  assert.equal(earnings("23:59:59", {overtimeHourlyRate: 0}).totalEarned, 800);
  assert.equal(earnings("23:59:59", {salaryAmount: 0}).totalEarned, 180);
  assert.equal(earnings("23:59:59", {salaryAmount: 0, overtimeHourlyRate: 0}).totalEarned, 0);
});

test("income resets at midnight and uses current time without depending on timer tick count", () => {
  assert.equal(earnings("23:59:59").totalEarned, 980);
  const nextDay = calculateWorkEarnings({now: new Date("2026-09-25T00:00:00"), schedule, isWorkday: true, isOvertimeToday: false});
  assert.equal(nextDay.totalEarned, 0);
  assert.equal(earnings("15:30:00").totalEarned, 550);
});

test("formatting uses stable decimal places and readable whole-minute durations", () => {
  assert.equal(formatWorkMoney(1234.5, 4), "1,234.5000");
  assert.equal(formatWorkMoney(1234.567), "1,234.57");
  assert.equal(formatWorkedDuration(8 * 3600 + 2 * 60 + 59), "8小时2分");
  assert.equal(formatWorkedDuration(0), "0小时0分");
});
