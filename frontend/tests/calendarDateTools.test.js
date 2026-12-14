import assert from "node:assert/strict";
import test from "node:test";
import { calendarOffset, daysBetween, shiftPeriod } from "../src/utils/calendarDates.js";

test("推算天数和周数支持向前、向后及零偏移，跨闰日或年份", () => {
  assert.equal(calendarOffset("2028-02-28", "day", 1), "2028-02-29");
  assert.equal(calendarOffset("2028-03-01", "day", -2), "2028-02-28");
  assert.equal(calendarOffset("2026-12-30", "week", 1), "2027-01-06");
  assert.equal(calendarOffset("2027-01-06", "week", -1), "2026-12-30");
  for (const unit of ["day", "week", "month", "year"])
    assert.equal(calendarOffset("2028-02-29", unit, 0), "2028-02-29");
});

test("按月年直接定位目标月，缺少日号时使用目标月末", () => {
  assert.equal(calendarOffset("2026-01-31", "month", 1), "2026-02-28");
  assert.equal(calendarOffset("2028-03-31", "month", -1), "2028-02-29");
  assert.equal(calendarOffset("2028-01-31", "month", 2), "2028-03-31");
  assert.equal(calendarOffset("2028-02-29", "year", -1), "2027-02-28");
  assert.equal(calendarOffset("2028-02-29", "year", 4), "2032-02-29");
  assert.equal(calendarOffset("2096-02-29", "year", 4), "2100-02-28");
});

test("无效输入和越界推算不给出假结果，日历翻页仍停在边界", () => {
  for (const unit of ["day", "week", "month", "year"]) {
    assert.equal(calendarOffset("1000-01-01", unit, -1), "");
    assert.equal(calendarOffset("9999-12-31", unit, 1), "");
    assert.equal(shiftPeriod("9999-12-31", unit, 1), "9999-12-31");
    assert.equal(calendarOffset("2026-02-29", unit, 1), "");
    for (const step of [1.5, NaN, Infinity, "1", Number.MAX_SAFE_INTEGER])
      assert.equal(calendarOffset("2026-01-01", unit, step), "");
  }
  assert.equal(calendarOffset("2026-01-01", "hour", 1), "");
});

test("自然日差保留方向，同日为零，夏令时切换不影响结果", () => {
  assert.equal(daysBetween("2026-03-07", "2026-03-09"), 2);
  assert.equal(daysBetween("2028-03-01", "2028-02-28"), -2);
  assert.equal(daysBetween("2026-01-01", "2026-01-01"), 0);
  assert.equal(daysBetween("2026-04-31", "2026-05-02"), null);
  assert.equal(daysBetween("2026-04-30", ""), null);
  const full = daysBetween("1000-01-01", "9999-12-31");
  assert.equal(calendarOffset("1000-01-01", "day", full), "9999-12-31");
});
