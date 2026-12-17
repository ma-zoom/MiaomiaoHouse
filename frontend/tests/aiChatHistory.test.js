import test from "node:test";
import assert from "node:assert/strict";
import { groupChatHistory } from "../src/utils/aiChatHistory.js";

const now = new Date(2026, 0, 2, 0, 5);
const records = [0, 1, 1, 2, 6, 7, 10].map((days, index) => ({
  id: 10 - index,
  title: index % 2 ? "CSS 布局" : "每周计划",
  updatedAt: new Date(2026, 0, 2 - days, days ? 23 : 0, 1).toISOString()
}));

test("本地午夜与跨年边界按自然日分组，保留同刻的原始顺序", () => {
  const { groups, count } = groupChatHistory(records, "", now);
  assert.equal(count, 7);
  assert.deepEqual(groups.map(({ label, items }) => [label, items.map((c) => c.id)]), [
    ["今天", [10]], ["昨天", [9, 8]], ["近 7 天", [7, 6]], ["更早", [5, 4]]
  ]);
});

test("标题查找忽略大小写与首尾空格，计数随筛选更新，不修改原列表", () => {
  const { groups, count } = groupChatHistory(records, " css ", now);
  assert.equal(count, 3);
  assert.deepEqual(groups.map((g) => g.label), ["昨天", "近 7 天", "更早"]);
  assert.deepEqual(groupChatHistory(records, "没匹配", now), { groups: [], count: 0 });
  assert.equal(groupChatHistory(records, " ", now).count, 7);
});

test("空列表不显示空分组，缺失或无效日期仍能查找", () => {
  assert.deepEqual(groupChatHistory([], "", now), { groups: [], count: 0 });
  const items = [{ title: "会话 A" }, { title: "会话 B", updatedAt: "invalid" }];
  assert.deepEqual(groupChatHistory(items, "会话", now).groups, [{ label: "更早", items }]);
});
