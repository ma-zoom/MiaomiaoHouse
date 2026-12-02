import { describe, expect, it, vi } from "vitest";
import { createStockService } from "../src/stockService.js";

describe("stock service", () => {
  it("successfully parses Tencent realtime stock data format", async () => {
    const fields = Array(50).fill("0");
    fields[0] = "1";
    // fields[1] will be replaced by GBK '浦发银行'
    fields[2] = "600000";
    fields[3] = "8.85";
    fields[4] = "8.85";
    fields[5] = "9.00";
    fields[6] = "12345";
    fields[30] = "20260626093000";
    fields[31] = "0.00";
    fields[32] = "0.00";
    fields[45] = "2947.57";

    const encoder = new TextEncoder();
    const prefix = encoder.encode('v_sh600000="1~');
    const nameGbk = new Uint8Array([198, 214, 183, 162, 210, 248, 208, 208]);
    const suffix = encoder.encode("~" + fields.slice(2).join("~") + '";');

    const merged = new Uint8Array(prefix.length + nameGbk.length + suffix.length);
    merged.set(prefix, 0);
    merged.set(nameGbk, prefix.length);
    merged.set(suffix, prefix.length + nameGbk.length);

    // We mock global fetch
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => merged.buffer
    });

    try {
      const service = createStockService();
      const result = await service.getRealtime("sh600000");
      
      expect(result.sh600000).toBeDefined();
      expect(result.sh600000.name).toBe("浦发银行");
      expect(result.sh600000.price).toBe(8.85);
      expect(result.sh600000.prevClose).toBe(8.85);
      expect(result.sh600000.changePercent).toBe(0.00);
      expect(result.sh600000.marketCap).toBe(2947.57);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("successfully parses Tencent trend (minute) chart data format", async () => {
    const rawTrend = {
      code: 0,
      msg: "",
      data: {
        sh600000: {
          data: {
            date: "20260626",
            data: [
              "0930 8.85 100 8.85",
              "0931 8.86 200 8.85"
            ]
          }
        }
      }
    };

    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => rawTrend
    });

    try {
      const service = createStockService();
      const result = await service.getTrend("sh600000");
      
      expect(result.date).toBe("20260626");
      expect(result.points).toHaveLength(2);
      expect(result.points[0]).toEqual({
        time: "0930",
        price: 8.85,
        volume: 100,
        avgPrice: 8.85
      });
      expect(result.points[1].price).toBe(8.86);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("successfully parses Tencent K-line data format", async () => {
    const rawKline = {
      code: 0,
      msg: "",
      data: {
        sh600000: {
          qfqday: [
            ["2026-06-25", "8.85", "8.85", "8.93", "8.82", "658297.00"]
          ],
          prec: "8.85"
        }
      }
    };

    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => rawKline
    });

    try {
      const service = createStockService();
      const result = await service.getKline("sh600000", 1);
      
      expect(result.prec).toBe(8.85);
      expect(result.list).toHaveLength(1);
      expect(result.list[0]).toEqual({
        date: "2026-06-25",
        open: 8.85,
        close: 8.85,
        high: 8.93,
        low: 8.82,
        volume: 658297
      });
    } finally {
      global.fetch = originalFetch;
    }
  });
});
