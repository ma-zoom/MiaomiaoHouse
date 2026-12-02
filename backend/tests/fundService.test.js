import { describe, expect, it, vi } from "vitest";
import { createFundService } from "../src/fundService.js";

function jsonResponse(data) {
  return {
    ok: true,
    json: async () => data
  };
}

function textResponse(text) {
  return {
    ok: true,
    text: async () => text
  };
}

describe("fund service", () => {
  it("uses the latest published NAV when intraday valuation is unavailable", async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.includes("lsjz")) {
        return jsonResponse({
          ErrCode: 0,
          Data: {
            LSJZList: [
              { FSRQ: "2026-07-24", DWJZ: "3.8311", LJJZ: "4.0821", JZZZL: "-1.87" },
              { FSRQ: "2026-07-23", DWJZ: "3.9043", LJJZ: "4.1553", JZZZL: "0.00" }
            ]
          }
        });
      }
      return textResponse('var fS_name = "中欧明睿新常态混合A";');
    });
    const service = createFundService({ fetchImpl });

    const result = await service.getRealtime("001811");

    expect(result["001811"]).toMatchObject({
      name: "中欧明睿新常态混合A",
      price: 3.8311,
      prevClose: 3.9043,
      changePercent: -1.87,
      dwjz: 3.8311,
      jzrq: "2026-07-24",
      dataStatus: "available",
      dataSource: "latest_nav"
    });
    expect(result["001811"].change).toBeCloseTo(-0.0732, 8);
    expect(fetchImpl.mock.calls[0][0]).toMatch(/^https:\/\/api\.fund\.eastmoney\.com/);
  });

  it("returns an explicit unavailable state when latest NAV cannot be loaded", async () => {
    const service = createFundService({
      fetchImpl: vi.fn(async () => ({ ok: false, status: 503 }))
    });

    const result = await service.getRealtime("001811");

    expect(result["001811"]).toMatchObject({
      name: "基金 001811",
      dataStatus: "unavailable",
      message: "暂未获取到最新净值"
    });
    expect(result["001811"].price).toBeNull();
  });

  it("loads historical NAV with the HTTPS endpoint", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({
      ErrCode: 0,
      Data: {
        LSJZList: [
          { FSRQ: "2026-07-24", DWJZ: "3.8311", LJJZ: "4.0821", JZZZL: "-1.87" },
          { FSRQ: "2026-07-23", DWJZ: "3.9043", LJJZ: "4.1553", JZZZL: "0.00" }
        ]
      }
    }));
    const service = createFundService({ fetchImpl });

    const result = await service.getKline("001811", 2);

    expect(result.list.map((item) => item.date)).toEqual(["2026-07-23", "2026-07-24"]);
    expect(fetchImpl.mock.calls[0][0]).toMatch(/^https:\/\/api\.fund\.eastmoney\.com/);
  });
});
