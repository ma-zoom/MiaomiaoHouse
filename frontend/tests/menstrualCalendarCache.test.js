import test from "node:test";
import assert from "node:assert/strict";
import { createMenstrualCalendarCache } from "../src/utils/menstrualCalendarCache.js";
import { dateParts } from "../src/utils/menstrualDate.js";

test("相邻月份复用三个月窗口，并发请求合并", async () => {
  const calls = []; let resolve;
  const cache = createMenstrualCalendarCache(range => { calls.push(range); return new Promise(done => { resolve = done; }); });
  const first = cache.get("2026-09"), next = cache.get("2026-10");
  await Promise.resolve();
  assert.deepEqual(calls, [{ from: "2026-08-01", to: "2026-10-31" }]);
  const data = { periods: [], dailyLogs: [] }; resolve(data);
  assert.equal(await first, data); assert.equal(await next, data);
  assert.equal(await cache.get("2026-08"), data); assert.equal(calls.length, 1);
});

test("清理后未完成的旧请求不能恢复缓存，新请求独立读取", async () => {
  const pending = [];
  const cache = createMenstrualCalendarCache(() => new Promise(resolve => pending.push(resolve)));
  const old = cache.get("2026-09"); await Promise.resolve(); cache.clear();
  const fresh = cache.get("2026-09"); await Promise.resolve();
  pending[1]({ account: "new" }); await fresh;
  pending[0]({ account: "old" }); await old;
  assert.equal(cache.peek("2026-09").account, "new");
  cache.clear(); assert.equal(cache.peek("2026-09"), null);
});

test("过期及容量上限触发重新读取，失败可重试", async () => {
  let time = 0; let count = 0;
  const cache = createMenstrualCalendarCache(async () => ({ count: ++count }), { now: () => time, ttl: 60, limit: 1 });
  await cache.get("2026-09"); time = 61;
  assert.equal(cache.peek("2026-09"), null);
  await cache.get("2026-09"); await cache.get("2025-01");
  assert.equal(cache.peek("2026-09"), null); assert.equal(count, 3);
  let attempt = 0;
  const retry = createMenstrualCalendarCache(async () => { if (!attempt++) throw new Error("offline"); return {}; });
  await assert.rejects(retry.get("2026-09"), /offline/); await retry.get("2026-09");
  assert.equal(attempt, 2);
});

test("日期边界及闰年三个月窗口不超过接口 93 天限制", async () => {
  for (const month of ["1900-01", "9999-12", "2024-02", "2026-01", "2026-08", "2026-12"]) {
    const cache = createMenstrualCalendarCache(async range => {
      assert.ok(dateParts(range.from)); assert.ok(dateParts(range.to));
      assert.ok(dateParts(range.to).number - dateParts(range.from).number + 1 <= 93);
      return {};
    });
    await cache.get(month);
  }
});
