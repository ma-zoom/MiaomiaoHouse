export function isStockDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function normalizeStockPurchaseBasis(value, count, totalCost) {
  if (!isStockDate(value?.date)) return null;
  const boughtCount = Number(value.count);
  const boughtCost = Number(value.cost);
  if (!Number.isInteger(boughtCount) || boughtCount <= 0 || boughtCount > count ||
      !Number.isFinite(boughtCost) || boughtCost <= 0 || !Number.isFinite(totalCost)) return null;

  const tolerance = totalCost * Number.EPSILON * 4;
  if (boughtCount === count ? Math.abs(boughtCost - totalCost) > tolerance : boughtCost >= totalCost) return null;
  return { date: value.date, count: boughtCount, cost: boughtCost };
}

export function getStockQuoteDate(rawTime) {
  const stamp = String(rawTime ?? "").trim();
  if (!/^\d{14}$/.test(stamp)) return "";
  const date = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}`;
  return isStockDate(date) ? date : "";
}

export function getHoldingDailyProfit({ count, currentPrice, prevClose, purchaseBasis, quoteDate }) {
  const estimated = !purchaseBasis;
  if (purchaseBasis && (!quoteDate || quoteDate < purchaseBasis.date)) {
    return { estimated, unavailable: quoteDate ? "行情早于买入日" : "暂无行情日期" };
  }

  const sameDayPurchase = purchaseBasis?.date === quoteDate ? purchaseBasis : null;
  const carriedCount = count - (sameDayPurchase?.count ?? 0);
  if (carriedCount > 0 && (!Number.isFinite(prevClose) || prevClose <= 0)) {
    return { estimated, unavailable: "暂无昨收基准" };
  }

  const baseline = (carriedCount > 0 ? prevClose * carriedCount : 0) + (sameDayPurchase?.cost ?? 0);
  const profit = currentPrice * count - baseline;
  return { estimated, profit, percent: (profit / baseline) * 100 };
}
