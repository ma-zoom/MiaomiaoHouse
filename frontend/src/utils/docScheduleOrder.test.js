import test from "node:test";
import assert from "node:assert/strict";
import { getBlockEdgeOrder } from "./docScheduleOrder.js";

const row = (id, sequence = id * 1000) => ({ id, sequence, content: `任务 ${id}`, completed: id === 2 });
const category = (name, blocks) => ({ name, key: name, blocks });
const ids = (categories) => categories.map((item) => item.blocks.map((block) => block.id));

test("top and bottom reorder only the selected named category", () => {
  const parent = { categories: [category("其他", [row(9)]), category("开发", [row(1), row(2), row(3)]), category("收尾", [row(8)])] };
  const original = structuredClone(parent);
  assert.deepEqual(ids(getBlockEdgeOrder(parent, 2, "top")), [[9], [2, 1, 3], [8]]);
  assert.deepEqual(ids(getBlockEdgeOrder(parent, 2, "bottom")), [[9], [1, 3, 2], [8]]);
  assert.deepEqual(parent, original, "planning must not mutate displayed data or todo status");
});

test("direct rows move across visual units without disturbing named-category contents", () => {
  const parent = { categories: [category("常规", [row(1)]), category("开发", [row(2), row(3)]), category("常规", [row(4)])] };
  assert.deepEqual(ids(getBlockEdgeOrder(parent, 4, "top")), [[4], [1], [2, 3]]);
  assert.deepEqual(ids(getBlockEdgeOrder(parent, 1, "bottom")), [[2, 3], [4], [1]]);
  assert.deepEqual(ids(parent.categories), [[1], [2, 3], [4]]);
});

test("duplicate historical sequences preserve relative order of untouched rows", () => {
  const parent = { categories: [category("开发", [row(1, 1000), row(2, 1000), row(3, 1000)])] };
  assert.deepEqual(ids(getBlockEdgeOrder(parent, 3, "top")), [[3, 1, 2]]);
  assert.deepEqual(ids(getBlockEdgeOrder(parent, 1, "bottom")), [[2, 3, 1]]);
});

test("boundary rows, singleton categories, missing rows and invalid directions are no-ops", () => {
  const parent = { categories: [category("开发", [row(1), row(2)]), category("其他", [row(3)])] };
  assert.equal(getBlockEdgeOrder(parent, 1, "top"), null);
  assert.equal(getBlockEdgeOrder(parent, 2, "bottom"), null);
  assert.equal(getBlockEdgeOrder(parent, 3, "top"), null);
  assert.equal(getBlockEdgeOrder(parent, 3, "bottom"), null);
  assert.equal(getBlockEdgeOrder(parent, 99, "top"), null);
  assert.equal(getBlockEdgeOrder(parent, 1, "up"), null);
  assert.equal(getBlockEdgeOrder(null, 1, "top"), null);
});
