import test from "node:test";
import assert from "node:assert/strict";
import { createMonthlyArchive, createReportCalendar, getMonthRange, groupMonthlyDailyReports, splitReportSearch, copyMonthlyArchive } from "./monthlyDailyReport.js";

const block = (id, overrides = {}) => ({ id, schedule_date: "2026-09-01", record_type: "daily", sequence: id * 1000, parent_category: "项目 A", category: "常规", block_type: "text", content: `记录 ${id}`, ...overrides });

test("archive calendar aligns weekdays and only offers dates with reports", () => {
  const cells = createReportCalendar("2026-09", ["2026-09-01", "2026-09-30", "2026-08-31"]);
  assert.equal(cells.length, 35);
  assert.equal(cells[0], null, "September 1 is Tuesday, so Monday is blank");
  assert.equal(cells[1].date, "2026-09-01");
  assert.deepEqual(cells.filter((day) => day?.hasReport).map((day) => day.date), ["2026-09-01", "2026-09-30"]);
  assert.equal(cells[5].weekend, true);
  assert.equal(cells[2].hasReport, false);
  assert.equal(createReportCalendar("2024-02", []).filter(Boolean).length, 29);
  assert.equal(createReportCalendar("2021-02", []).length, 28);
  assert.equal(createReportCalendar("2026-03", []).length, 42, "six-week months must retain the final day");
});

test("month boundaries include leap days and December, rejecting invalid months", () => {
  assert.deepEqual(getMonthRange("2024-02"), { start: "2024-02-01", end: "2024-02-29" });
  assert.equal(getMonthRange("2026-02").end, "2026-02-28");
  assert.equal(getMonthRange("2026-12").end, "2026-12-31");
  assert.throws(() => getMonthRange("2026-13"));
});

test("monthly grouping includes every day, excludes other types/months and preserves category order", () => {
  const source = [
    block(3), block(2, { category: "设计" }), block(1),
    block(4, { schedule_date: "2026-09-30", parent_category: "__proto__", category: "constructor" }),
    block(5, { schedule_date: "2026-08-31" }),
    block(6, { record_type: "private_todo" }), block(7, { record_type: "weekly" })
  ];
  const groups = groupMonthlyDailyReports(source, "2026-09");
  assert.deepEqual(groups.map((day) => day.date), ["2026-09-01", "2026-09-30"]);
  assert.deepEqual(groups[0].parentCategories[0].categories.map((cat) => cat.blocks[0].id), [1, 2, 3]);
  assert.equal(groups[1].parentCategories[0].name, "__proto__");
  assert.equal(source[0].id, 3, "input must not be reordered");
});

test("whole-month results are not limited to the editor's six-day page", () => {
  const source = Array.from({ length: 30 }, (_, i) => block(i + 1, { schedule_date: `2026-09-${String(i + 1).padStart(2, "0")}` }));
  assert.equal(groupMonthlyDailyReports(source, "2026-09").length, 30);
});

test("archive includes only selected dates in descending order and safely preserves content", () => {
  const source = [
    block(1, { content: '<script>alert("x")</script>\n第二行 & 结束', category: "<设计>", block_type: "todo", completed: true, todo_time: "09:30" }),
    block(2, { schedule_date: "2026-09-02", content: "未选择的内容" }),
    block(3, { schedule_date: "2026-09-03", content: "后一天", block_type: "todo", completed: false })
  ];
  const groups = groupMonthlyDailyReports(source, "2026-09");
  const archive = createMonthlyArchive(groups, ["2026-09-01", "2026-09-03"], "2026-09");
  assert.equal(archive.count, 2);
  assert.ok(archive.plain.indexOf("2026/09/03") < archive.plain.indexOf("2026/09/01"));
  assert.ok(archive.html.indexOf("2026/09/03") < archive.html.indexOf("2026/09/01"));
  assert.ok(archive.plain.includes("归档日期：2026-09-01 至 2026-09-03 · 共 2 天"));
  assert.deepEqual(groups.map((day) => day.date), ["2026-09-01", "2026-09-02", "2026-09-03"]);
  assert.deepEqual(createMonthlyArchive([...groups].reverse(), ["2026-09-03", "2026-09-01"], "2026-09"), archive);
  assert.ok(!archive.plain.includes("未选择的内容"));
  assert.ok(archive.plain.includes('☑ 已完成 · 09:30 <script>alert("x")</script>\n第二行 & 结束'));
  assert.ok(archive.plain.includes("☐ 未完成"));
  assert.ok(archive.html.includes("&lt;设计&gt;"));
  assert.ok(archive.html.includes("&lt;script&gt;"));
  assert.ok(archive.html.includes("<br />第二行 &amp; 结束"));
  assert.ok(!archive.html.includes("<script>"));
  assert.ok(!archive.html.includes('<input'));
  assert.equal((archive.html.match(/<table /g) || []).length, 2);
  assert.throws(() => createMonthlyArchive([], [], "2026-09"), /选择/);
});

test("archive separates selected weeks with level-two headings, keeping descending dates", () => {
  const dates = ["2026-09-01", "2026-09-06", "2026-09-07", "2026-09-13", "2026-09-28"];
  const groups = groupMonthlyDailyReports(dates.map((date, i) => block(i + 1, { schedule_date: date })), "2026-09");
  const archive = createMonthlyArchive(groups, dates, "2026-09");
  const separator = "-------------------------------";
  const expected = ["2026/09/28", separator, "2026/09/13", "2026/09/07", separator, "2026/09/06", "2026/09/01"];
  const headings = [...archive.html.matchAll(/<h2\b[^>]*>(.*?)<\/h2>/g)].map((match) => match[1].split(" ")[0]);
  assert.deepEqual(headings, expected);
  const plainHeadings = archive.plain.split("\n").filter((line) => line === separator || /^2026\//.test(line)).map((line) => line.split(" ")[0]);
  assert.deepEqual(plainHeadings, expected);
  assert.ok(archive.html.includes(`</tbody></table><h2 style="font-size:20px;margin:24px 0 12px;">${separator}</h2>`));
});

test("archive omits separators for a single selected week including a week spanning years", () => {
  for (const dates of [["2026-09-01"], ["2026-09-01", "2026-09-06"], ["2027-01-01", "2027-01-03"]]) {
    const month = dates[0].slice(0, 7);
    const groups = groupMonthlyDailyReports(dates.map((date, i) => block(i + 1, { schedule_date: date })), month);
    const archive = createMonthlyArchive(groups, dates, month);
    assert.ok(!archive.html.includes("-------------------------------"));
    assert.ok(!archive.plain.includes("-------------------------------"));
  }
});

test("search matches Chinese, case-insensitive English and whitespace without losing Unicode offsets", () => {
  let match = 0;
  const parts = splitReportSearch("İ prefix 开发\n  GUIDE，开发 guide 😀", "开发 guide", () => match++);
  assert.equal(match, 2);
  assert.equal(parts.map((part) => part.text).join(""), "İ prefix 开发\n  GUIDE，开发 guide 😀");
  assert.deepEqual(parts.filter((part) => part.match !== undefined).map((part) => part.text), ["开发\n  GUIDE", "开发 guide"]);
  const unicode = splitReportSearch("İ x", "i", () => 0);
  assert.equal(unicode[0].text, "İ");
  assert.equal(unicode.map((part) => part.text).join(""), "İ x");
  assert.deepEqual(splitReportSearch("原文", " ", () => 0), [{ text: "原文" }]);
});

test("clipboard fallback reports failure and always removes temporary selection/listeners", async () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  let removed = false;
  let listenerRemoved = false;
  let focused = false;
  globalThis.window = { isSecureContext: false, getSelection: () => ({ rangeCount: 0, removeAllRanges() {}, addRange() {} }) };
  globalThis.document = {
    querySelector: () => null,
    activeElement: { focus() { focused = true; } },
    createElement: () => ({ style: {}, remove() { removed = true; } }),
    createRange: () => ({ selectNodeContents() {} }),
    body: { append() {} }, addEventListener() {},
    removeEventListener() { listenerRemoved = true; },
    execCommand: () => false
  };
  try {
    await assert.rejects(copyMonthlyArchive({ plain: "test", html: "<p>test</p>" }), /未允许复制/);
    assert.ok(removed && listenerRemoved && focused);
  } finally {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
  }
});

test("clipboard fallback selects within an open modal and writes both clipboard formats", async () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  let usedModal = false;
  let copyListener;
  const clipboard = new Map();
  globalThis.window = { isSecureContext: false, getSelection: () => ({ rangeCount: 0, removeAllRanges() {}, addRange() {} }) };
  globalThis.document = {
    querySelector: () => ({ append() { usedModal = true; } }),
    createElement: () => ({ style: {}, remove() {} }),
    createRange: () => ({ selectNodeContents() {} }),
    body: { append() { assert.fail("background is inert while modal is open"); } },
    addEventListener(name, handler) { copyListener = handler; },
    removeEventListener() {},
    execCommand() {
      copyListener({ clipboardData: { setData(type, value) { clipboard.set(type, value); } }, preventDefault() {} });
      return true;
    }
  };
  try {
    await copyMonthlyArchive({ plain: "日报", html: "<p>日报</p>" });
    assert.ok(usedModal);
    assert.equal(clipboard.get("text/plain"), "日报");
    assert.equal(clipboard.get("text/html"), "<p>日报</p>");
  } finally {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
  }
});
