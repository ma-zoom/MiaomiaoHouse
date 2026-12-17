import test from "node:test";
import assert from "node:assert/strict";
import { countNews, filterNewsOutline, groupNewsResults, newsAnchor } from "../src/utils/aiNewsNavigation.js";

const first = { id: "#01", title: "开源阅读工具" };
const second = { id: "#02", title: "端侧 AI 进展" };
const third = { id: "#03", title: "AI 搜索评测" };
const groups = [{ name: "产品动态", items: [first, second] }, { name: "研究前沿", items: [third] }];

test("无导读关键词时保持顺序，分类命中时保留整组", () => {
  assert.equal(filterNewsOutline(groups, "  "), groups);
  assert.deepEqual(filterNewsOutline(groups, " 产品 "), groups.slice(0, 1));
  assert.equal(countNews(groups), 3);
});

test("标题忽略大小写，编号精确到条目，过滤不修改原始分组", () => {
  const filtered = filterNewsOutline(groups, "ai");
  assert.equal(countNews(filtered), 2);
  assert.deepEqual(filtered.map((g) => g.items[0]), [second, third]);
  assert.deepEqual(filterNewsOutline(groups, "#02"), [{ name: "产品动态", items: [second] }]);
  assert.deepEqual(filterNewsOutline(groups, "无此导读"), []);
  assert.equal(countNews(groups), 3);
});

test("跨期同编号快讯可分别定位，结果按原日期和条目顺序排列", () => {
  const items = [
    { ...first, issueDate: "2026-12-17" },
    { ...second, issueDate: "2026-12-17" },
    { ...first, issueDate: "2026-12-16" }
  ];
  assert.deepEqual(groupNewsResults(items), [
    { name: "2026-12-17", items: items.slice(0, 2) },
    { name: "2026-12-16", items: [items[2]] }
  ]);
  assert.equal(newsAnchor(first), "news-01");
  assert.notEqual(newsAnchor(items[0]), newsAnchor(items[2]));
  assert.equal(countNews(groupNewsResults([])), 0);
});
