import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeTimed, dailyEvents, newEvent, toForm, fromForm } from "../src/utils/calendarEventLayout.js";
import { validateEvent } from "../../shared/calendarEvents.mjs";
const date = "2026-10-10";
test("新建默认一小时，23:30 到次日 00:30，完整表单回转", () => {
  const record = newEvent(date, "23:30");
  assert.equal(record.end, "2026-10-11T00:30");
  record.title = "测试";
  assert.deepEqual(fromForm(toForm(record)), record);
  assert.equal(validateEvent(record), "");
});
test("全天的末日包含在内，跨月最后一天不多占格", () => {
  const record = { ...newEvent(date, "00:00"), allDay: true, start: "2026-10-31T00:00", end: "2026-11-02T00:00" };
  const form = toForm(record);
  assert.equal(form.endDate, "2026-11-01");
  assert.deepEqual(fromForm(form), record);
  const groups = dailyEvents([record], "2026-10-30", "2026-11-02");
  assert.deepEqual([...groups.keys()], ["2026-10-31", "2026-11-01"]);
});
test("跨日分段保留同一个实例键，恰在午夜结束时只展示前半段", () => {
  const row = { ...newEvent(date, "23:30"), id: "abc", originalDate: date };
  const groups = dailyEvents([row], date, "2026-10-11");
  assert.equal(groups.get(date)[0].label, "23:30–24:00");
  assert.equal(groups.get("2026-10-11")[0].label, "00:00–00:30");
  assert.equal(groups.get(date)[0].key, groups.get("2026-10-11")[0].key);
  assert.equal(dailyEvents([{ ...row, end: "2026-10-11T00:00" }], date, "2026-10-11").size, 1);
});
test("重叠区间并排，无交集时恢复全宽，全天不占时间轴", () => {
  const blocks = arrangeTimed(
    [
      { allDay: true },
      { begin: 540, finish: 600 },
      { begin: 570, finish: 630 },
      { begin: 600, finish: 630 },
      { begin: 630, finish: 700 },
    ],
    2,
  );
  assert.deepEqual(
    blocks.map((x) => [x.column, x.columns]),
    [
      [0, 2],
      [1, 2],
      [0, 2],
      [0, 1],
    ],
  );
});
test("过密的重叠组聚合，保留全部明细", () => {
  const blocks = arrangeTimed(
    [
      { begin: 540, finish: 620 },
      { begin: 550, finish: 595 },
      { begin: 570, finish: 630 },
      { begin: 630, finish: 700 },
    ],
    2,
  );
  assert.equal(blocks[0].items.length, 3);
  assert.equal(blocks[0].finish, 630);
  assert.equal(blocks.length, 2);
});
