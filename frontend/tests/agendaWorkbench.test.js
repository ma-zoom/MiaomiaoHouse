import test from "node:test";
import assert from "node:assert/strict";
import {
  readAgendaList,
  recentAgenda,
  agendaWindow,
  monthStats,
  monthPreviews,
  taskDays,
  asTask,
  agendaTarget,
  carryoverItems,
  agendaQuery,
  calendarRows,
} from "../src/utils/agendaItems.js";
import { initialForm, formChanges, shiftDate, editorDraftKey } from "../src/utils/agendaForm.js";
const date = "2026-12-21",
  next = "2026-12-22";
const base = {
  title: "复盘",
  date,
  kind: "date",
  visibility: "shared",
  workspaceId: "7",
  occurrenceKey: "a/once",
  itemId: "a",
  repeat: "none",
  status: "open",
  location: "",
  notes: "",
  quadrant: 2,
  sortOrder: 0,
  version: 1,
  instanceVersion: 0,
  overflowMode: "carryover",
};
const timed = {
  ...base,
  itemId: "b",
  occurrenceKey: "b/once",
  kind: "timed",
  start: date + "T23:00",
  end: next + "T01:00",
  status: "done",
};
const all = {
  ...timed,
  itemId: "c",
  occurrenceKey: "c/once",
  start: date + "T00:00",
  end: next + "T00:00",
  kind: "allDay",
  status: "open",
};
test("月格展示原待办标题并按实际剩余数量折叠，提醒时间不挤占标题", () => {
  const tasks = ["核对材料", "取快递", "报销", "还书", "预约会议室"].map((content, i) => ({
    id: i + 1,
    content,
    time: "09:15",
  }));
  assert.deepEqual(monthPreviews([], []), []);
  const previews = monthPreviews([], tasks);
  assert.deepEqual(
    previews.map((row) => row.title),
    ["核对材料", "取快递", "报销"],
  );
  assert.deepEqual(
    previews.map((row) => row.remaining),
    [4, 3, 2],
  );
  assert.equal(previews[0].time, "");
  assert.equal(monthPreviews([], tasks.slice(0, 1))[0].remaining, 0);
});

test("月格混排为待办和日程留位，两者编号相同也不冲突", () => {
  const events = [
    { key: 1, title: "开幕日", allDay: true },
    { key: 2, title: "评审", label: "09:30–10:00" },
  ];
  const tasks = [{ id: 1, content: "提交周报" }];
  const previews = monthPreviews(events, tasks);
  assert.deepEqual(
    previews.map((row) => row.title),
    ["提交周报", "开幕日", "评审"],
  );
  assert.deepEqual(
    previews.map((row) => row.time),
    ["", "全天", "09:30"],
  );
  assert.equal(new Set(previews.map((row) => row.key)).size, 3);
  assert.deepEqual(
    previews.map((row) => row.remaining),
    [2, 1, 0],
  );
  assert.deepEqual(
    monthPreviews(events, []).map((row) => row.title),
    ["开幕日", "评审"],
  );
});

test("统一事项月格保留完整标题，未完成项排在已完成项前面", () => {
  const long = "跟进团队内部评审会之后的第一轮修改";
  const data = agendaWindow([all, timed, { ...base, title: long }], date, date);
  const previews = monthPreviews(data.groups.get(date), data.tasks.get(date));
  assert.equal(previews[0].title, long);
  assert.deepEqual(
    previews.map((row) => row.done),
    [false, false, true],
  );
  assert.deepEqual(
    previews.map((row) => row.time),
    ["", "全天", "23:00"],
  );
  const done = monthPreviews(data.groups.get(date), [{ ...base, key: "a/once", status: "done" }]);
  assert.equal(done[0].time, "全天");
  assert.equal(done[1].done, true);
});

test("翻到远处的月份分段查询，跨窗口去重、工作区变化时丢弃结果", async () => {
  const calls = [];
  const fetch = async (query) => {
    calls.push(query);
    return { workspaceId: "7", items: [base] };
  };
  const month = ["2026-12-01", "2026-12-31"],
    week = [date, next],
    future = ["2028-01-01", "2028-01-31"];
  await readAgendaList(fetch, month, week);
  assert.equal(calls.length, 1);
  const merged = await readAgendaList(fetch, future, week);
  assert.equal(calls.length, 3);
  assert.deepEqual(merged.items, [base]);
  await assert.rejects(
    readAgendaList(
      async (query) => ({
        workspaceId: "7",
        items: [{ ...base, version: query.from === date ? 1 : 2 }],
      }),
      future,
      week,
    ),
    { status: 409 },
  );
  await assert.rejects(
    readAgendaList(async (query) => ({ workspaceId: query.from, items: [] }), future, week),
    { status: 409 },
  );
});
test("近期未完成包含从前一日跨入的时段，排除零点结束、历史未标记和已完成", () => {
  const active = { ...timed, status: "open" };
  const rows = [active, all, timed, { ...active, status: "unmarked" }, base].map(asTask);
  assert.deepEqual(recentAgenda(rows, [next, next]), [rows[0]]);
});
test("跨天只计一次，全天、时段和未定时各绘制一次，清单和月历逐日一致", () => {
  const rows = [base, timed, all],
    w = agendaWindow([...rows, timed], date, next),
    days = taskDays(rows.map(asTask), date, next);
  const cells = [date, next].map((d) => ({
    style: {},
    arrangements: calendarRows(w.groups.get(d), w.tasks.get(d) ?? [], [], true),
  }));
  assert.deepEqual(
    cells[0].arrangements.map((r) => r.key),
    ["c/once", "b/once", "a/once"],
  );
  assert.deepEqual(
    cells[1].arrangements.map((r) => r.key),
    ["b/once"],
  );
  assert.deepEqual([days.get(date).length, days.get(next).length], [3, 1]);
  assert.deepEqual(monthStats(cells), { total: 3, open: 2, done: 1 });
});
test("个人和共同清单写入必须核对工作区，日历隐藏清单时不传工作区", () => {
  assert.equal(agendaTarget("calendar", base).calendarWorkspaceId, "7");
  assert.equal(agendaTarget("list", base).expectedWorkspaceId, "7");
  assert.equal(agendaQuery("calendar", date, next, null).calendarWorkspaceId, undefined);
  assert.equal(agendaTarget("list", { ...base, workspaceId: null }).expectedWorkspaceId, undefined);
  assert.equal(agendaQuery("calendar", date, next, "7", true).mode, "summary");
});
test("改期只提交必要字段，毫秒提醒、备注及跨夜时长由服务端保留", () => {
  const entry = { ...timed, notes: "保留", reminder: { type: "absolute", at: date + " 18:00:02.057" } };
  const original = initialForm({ entry }),
    form = { ...original };
  shiftDate(form, next);
  assert.equal(form.endDate, "2026-12-23");
  assert.deepEqual(formChanges(form, original, entry, "single"), { date: next });
  form.title = "改名";
  assert.deepEqual(formChanges(form, original, entry, "single"), { date: next, title: "改名" });
});
test("全天结束日按包含当天显示，切到时段或仅日期能往返", () => {
  const original = initialForm({ entry: all });
  assert.equal(original.endDate, date);
  assert.deepEqual(formChanges({ ...original, kind: "date" }, original, all, "single"), {
    kind: "date",
    start: null,
    end: null,
  });
  assert.equal(
    formChanges({ ...initialForm({ date, time: "all", visibility: "private" }), title: "全天" }, {}, null)
      ?.end,
    next + "T00:00",
  );
});
test("单次修改不向服务端误传重复范围，昨日转入排除私人、已完成和系列", () => {
  const series = { ...base, repeat: "weekly" };
  const original = initialForm({ entry: series });
  assert.deepEqual(formChanges({ ...original, title: "单次" }, original, series, "single"), {
    title: "单次",
  });
  assert.deepEqual(
    carryoverItems(
      [base, series, { ...base, status: "done" }, { ...base, workspaceId: null }].map(asTask),
      next,
    ),
    [{ itemId: "a", version: 1 }],
  );
});
test("同名事项草稿按账号、范围和实例独立", () => {
  const key = (who, entry) => editorDraftKey(who, { entry });
  assert.equal(
    new Set([key(1, base), key(2, base), key(1, timed), key(1, { ...base, workspaceId: "8" })]).size,
    4,
  );
});
