import { describe, expect, it, vi } from "vitest";
import { createExchangeRateService, parseBocRates } from "../src/exchangeRateService.js";

const BOC_HTML = `
  <table>
    <tr data-currency="美元"><td>美元</td><td>676.70</td><td>676.70</td><td>679.55</td><td>679.55</td><td>681.30</td><td class="pjrq">2026/06/11 08:59:14</td><td>08:59:14</td></tr>
    <tr data-currency="欧元"><td>欧元</td><td>779.72</td><td>779.72</td><td>785.43</td><td>785.43</td><td>783.92</td><td class="pjrq">2026/06/11 08:59:14</td><td>08:59:14</td></tr>
    <tr data-currency="日元"><td>日元</td><td>4.2062</td><td>4.2062</td><td>4.2387</td><td>4.2387</td><td>4.2416</td><td class="pjrq">2026/06/11 08:59:14</td><td>08:59:14</td></tr>
    <tr data-currency="英镑"><td>英镑</td><td>903.38</td><td>903.38</td><td>910.09</td><td>910.09</td><td>908.47</td><td class="pjrq">2026/06/11 08:59:14</td><td>08:59:14</td></tr>
    <tr data-currency="港币"><td>港币</td><td>86.34</td><td>86.34</td><td>86.68</td><td>86.68</td><td>86.94</td><td class="pjrq">2026/06/11 08:59:14</td><td>08:59:14</td></tr>
    <tr data-currency="澳大利亚元"><td>澳大利亚元</td><td>472.85</td><td>472.85</td><td>476.61</td><td>476.61</td><td>476.85</td><td class="pjrq">2026/06/11 08:59:14</td><td>08:59:14</td></tr>
  </table>`;

describe("exchange rate service", () => {
  it("parses Bank of China prices into CNY-based rates", () => {
    const result = parseBocRates(BOC_HTML);

    expect(result.source.id).toBe("boc");
    expect(result.rates.CNY).toBe(1);
    expect(result.rates.USD).toBeCloseTo(100 / 681.3, 8);
    expect(result.updatedAt).toBe("2026-06-11T00:59:14.000Z");
  });

  it("caches successful data and falls back to stale cache", async () => {
    let currentTime = 1000;
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(BOC_HTML, { status: 200 }))
      .mockRejectedValue(new Error("network unavailable"));
    const service = createExchangeRateService({
      fetchImpl,
      now: () => currentTime,
      cacheTtlMs: 100,
      timeoutMs: 100
    });

    const fresh = await service.getLatestRates();
    expect(fresh.cached).toBe(false);

    const cached = await service.getLatestRates();
    expect(cached.cached).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    currentTime = 1200;
    const stale = await service.getLatestRates();
    expect(stale.stale).toBe(true);
    expect(stale.warning).toContain("最近一次");
  });
});
