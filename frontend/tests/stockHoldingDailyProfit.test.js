import test from "node:test";
import assert from "node:assert/strict";
import { getHoldingDailyProfit, getStockQuoteDate, normalizeStockPurchaseBasis } from "../../shared/stockHolding.mjs";

const date = "2026-11-20";
const quote = { count: 4000, prevClose: 7.32, currentPrice: 7, quoteDate: date };
const allBoughtToday = { date, count: 4000, cost: 28264 };

test("same-day opening position uses its actual cost even without a previous close", () => {
  for (const prevClose of [7.32, 0]) {
    const result = getHoldingDailyProfit({ ...quote, prevClose, purchaseBasis: allBoughtToday });
    assert.equal(result.profit, -264);
    assert.equal(result.percent.toFixed(2), "-0.93");
    assert.equal(result.estimated, false);
  }
});

test("uses separate bases for carried shares and same-day purchases", () => {
  const result = getHoldingDailyProfit({ ...quote, purchaseBasis: { date, count: 1000, cost: 7000 } });
  assert.equal(result.profit, -960);
  assert.equal(result.percent.toFixed(2), "-3.31");
});

test("switches to previous close after the buy date and marks undated holdings as estimates", () => {
  const later = getHoldingDailyProfit({ ...quote, quoteDate: "2026-11-23", purchaseBasis: allBoughtToday });
  const legacy = getHoldingDailyProfit(quote);
  assert.equal(later.profit, -1280);
  assert.equal(later.estimated, false);
  assert.equal(legacy.profit, -1280);
  assert.equal(legacy.estimated, true);
});

test("rejects a quote earlier than the purchase or a missing required reference", () => {
  assert.equal(getHoldingDailyProfit({ ...quote, quoteDate: "2026-11-19", purchaseBasis: allBoughtToday }).unavailable, "行情早于买入日");
  assert.equal(getHoldingDailyProfit({ ...quote, quoteDate: "", purchaseBasis: allBoughtToday }).unavailable, "暂无行情日期");
  assert.equal(getHoldingDailyProfit({ ...quote, prevClose: 0 }).unavailable, "暂无昨收基准");
});

test("reads calendar dates from quote timestamps and validates persisted purchase data", () => {
  assert.equal(getStockQuoteDate("20261120150001"), date);
  assert.equal(getStockQuoteDate("20260230150001"), "");
  assert.deepEqual(normalizeStockPurchaseBasis(allBoughtToday, 4000, 28264), allBoughtToday);
  for (const record of [
    { ...allBoughtToday, date: "2026-02-30" },
    { ...allBoughtToday, count: 4001 },
    { ...allBoughtToday, cost: 1 },
    { ...allBoughtToday, count: 2000, cost: 28264 }
  ]) {
    assert.equal(normalizeStockPurchaseBasis(record, 4000, 28264), null);
  }
});
