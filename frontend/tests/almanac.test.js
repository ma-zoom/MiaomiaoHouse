import { test } from "node:test";
import assert from "node:assert/strict";
import { dateFacts, lunarMonths, lunarYear, solarTerms } from "../src/utils/calendarAlmanac.js";
import {
  monthStats,
  nextBreak,
  nextShift,
  shiftWorkday,
  workInterval,
  yearStats,
} from "../src/utils/calendarWorkdays.js";
import { dayOffset } from "../src/utils/calendarDates.js";

test("公司安排覆盖年表，补班属于工作日，放假按连续区间计算", () => {
  const rules = new Map([
    ["2026-10-03", { type: "workday" }],
    ["2026-10-10", { type: "holiday" }],
  ]);
  const stats = monthStats("2026-10", rules);
  assert.equal(stats.work + stats.rest, 31);
  assert.deepEqual(stats.shifts, ["2026-10-03"]);
  assert.equal(nextShift("2026-09-30", rules), "2026-10-03");
  assert.equal(nextBreak("2026-09-30", rules).rest, 2);
  assert.equal(nextBreak("2026-09-30", rules).work, 1);
  assert.equal(shiftWorkday("2026-09-30", 1, rules), "2026-10-03");
  assert.equal(shiftWorkday("2026-10-03", -1, rules), "2026-09-30");
  assert.deepEqual(workInterval("2026-10-10", "2026-10-01", rules), { work: 3, rest: 7, estimated: false });
  assert.equal(shiftWorkday("2026-10-09", 1), "2026-10-10");
  assert.equal(shiftWorkday("2026-10-09", 1, rules), "2026-10-12");
});
test("按年度累计、跨年间隔、长距离反向推算与边界", () => {
  const leap = yearStats(2028);
  assert.equal(leap.work + leap.rest, 366);
  assert.equal(leap.estimated, true);
  assert.equal(leap.longestRest, 2);
  assert.equal(yearStats(2026).longestRest, 9);
  assert.equal(workInterval("2026-12-31", "2027-01-04").work, 2);
  assert.equal(workInterval("2026-01-01", "2028-01-04").estimated, true);
  assert.equal(shiftWorkday("9999-12-31", 1), "");
  assert.equal(shiftWorkday("1000-01-01", -1), "");
  assert.equal(shiftWorkday("2026-05-01", 0), "2026-05-01");
  const first = "2026-03-12",
    last = shiftWorkday(first, 3000);
  assert.equal(shiftWorkday(last, -3000), first);
});
test("农历转公历识别闰月、春节前生肖及年末周数", () => {
  const months = lunarMonths(2025);
  assert.equal(months.length, 13);
  assert.equal(months.find((m) => m.name === "闰六月").start, "2025-07-25");
  assert.equal(dayOffset(lunarMonths(2026)[0].start, 14), "2026-03-03");
  assert.equal(lunarYear("2026-02-16").animal, "蛇");
  assert.equal(lunarYear("2026-02-17").animal, "马");
  const info = dateFacts("2027-01-01", "2026-12-31");
  assert.equal(info.week, 53);
  assert.equal(info.isoYear, "2026");
  assert.equal(info.distance, "1 天后");
  assert.equal(solarTerms(2026)[23].date, "2026-12-22");
  assert.equal(solarTerms(2028).length, 24);
  assert.equal(solarTerms(1900).length, 0);
});

test("假期与返工覆盖相连的周末、前置周末、休假中的余天及被补班切断的情形", () => {
  const rules = new Map([
    ["2026-12-11", { type: "holiday", name: "年假" }],
    ["2026-12-21", { type: "holiday", name: "调休" }],
  ]);
  const current = nextBreak("2026-12-12", rules);
  assert.equal(current.name, "年假");
  assert.equal(current.remaining, 2);
  assert.equal(current.rest, 3);
  assert.equal(current.daysLeft, 0);
  assert.equal(current.returnDate, "2026-12-14");
  assert.equal(current.returnText, "12/14 周一");
  const next = nextBreak("2026-12-17", rules);
  assert.equal(next.start, "2026-12-19");
  assert.equal(next.daysLeft, 2);
  assert.equal(next.work, 2);
  assert.equal(next.date, "2026-12-21");
  assert.equal(nextBreak("2026-12-20", rules).remaining, 2);
  rules.set("2026-12-20", { type: "workday" });
  assert.equal(nextBreak("2026-12-17", rules).rest, 1);
  assert.equal(nextBreak("2026-12-19", rules).work, 1);
  rules.set("2026-10-03", { type: "workday" });
  assert.equal(nextBreak("2026-10-02", rules).returnDate, "2026-10-03");
  assert.equal(nextBreak("2026-10-03", rules).start, "2026-10-04");
});

test("跨年连休按实际首日倒数，未知排班提示估算，日期上限没有虚构的返工日", () => {
  const rules = new Map([["2026-12-31", { type: "holiday", name: "公司放假" }]]);
  const holiday = nextBreak("2026-12-30", rules);
  assert.equal(holiday.rangeText, "12/31 – 01/03");
  assert.equal(holiday.returnDate, "2027-01-04");
  assert.equal(holiday.rest, 4);
  assert.equal(holiday.estimated, false);
  assert.equal(nextBreak("2027-01-01", rules).remaining, 3);
  assert.equal(nextBreak("2027-10-11"), null);
  rules.set("2027-12-31", { type: "holiday" });
  assert.equal(nextBreak("2027-12-30", rules).estimated, true);
  rules.set("9999-12-31", { type: "holiday" });
  assert.equal(nextBreak("9999-12-30", rules).returnDate, "");
  assert.equal(nextBreak("invalid"), null);
});
