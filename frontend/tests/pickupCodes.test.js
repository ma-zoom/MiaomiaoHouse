import test from "node:test";
import assert from "node:assert/strict";
import { previewPickups, validPickupCode } from "../../shared/pickupCodes.mjs";

test("multiple short pickup formats preserve names, order and zeros", () => {
  const rows = previewPickups("3-2-018 猫粮 2kg\r\n抽纸 ００８６３１；A12-07;取件码：036812 手机壳\n\n", []);
  assert.deepEqual(rows.map(row => [row.code, row.name, row.selected]), [
    ["3-2-018", "猫粮 2kg", true], ["008631", "抽纸", true], ["A12-07", "", true], ["036812", "手机壳", true]
  ]);
});
test("ambiguous entries are available for manual correction", () => {
  const lines = ["耳机 135790 246801", "13800138000 联系电话", "运单号 123456789123", "2026-12-31 提醒取件",
    "买一瓶牛奶", "尾号 1234 请取件", "登录验证码 123456"];
  const rows = previewPickups(lines.join("\n"), []);
  assert.ok(rows.every(row => row.review && !row.selected));
  assert.deepEqual(rows.map(row => row.source), lines);
  for (const code of ["-", "-123", "", "a--b", "用户名", "abc", "1".repeat(41)]) assert.equal(validPickupCode(code), false);
});
test("duplicates within the batch and the visible workspace are opt-in", () => {
  const rows = previewPickups("A12-07 猫粮\n008631\n008631 纸巾", [{ code: "a12-07" }]);
  assert.deepEqual(rows.map(row => row.selected), [false, true, false]);
  assert.deepEqual(rows.map(row => row.duplicate), [true, false, true]);
});
