import { afterEach, describe, expect, it, vi } from "vitest";
import {
  changeDocScheduleCategory,
  createDocScheduleBlock,
  getDocScheduleBlocks,
  getDocScheduleWeeklyReports,
  saveDocScheduleBlock,
  transferDailyDocScheduleCategory,
  transferWeeklyDocScheduleCategory,
  updateDocScheduleBlock,
} from "../api/client.js";
import { weeklyScheduleDate } from "./docScheduleWeekly.js";

afterEach(() => vi.unstubAllGlobals());
const iso = "2026-11-22T16:00:00.000Z";
describe("weekly API compatibility", () => {
  it.each([
    [
      "load",
      () =>
        getDocScheduleBlocks("token", null, null, {
          recordType: "weekly",
          periodStart: "2026-11-23",
        }),
    ],
    ["history", () => getDocScheduleWeeklyReports("token")],
    ["create", () => createDocScheduleBlock("token", {})],
    ["update", () => updateDocScheduleBlock("token", "row", {})],
    ["save", () => saveDocScheduleBlock("token", "row", {}, {})],
    ["category change", () => changeDocScheduleCategory("token", {})],
    [
      "weekly category transfer",
      () => transferWeeklyDocScheduleCategory("token", {}),
    ],
    [
      "daily category transfer",
      () => transferDailyDocScheduleCategory("token", {}),
    ],
  ])("normalizes old timestamp responses after %s", async (_, request) => {
    const item = {
      period_start: iso,
      schedule_date: "7026-11-23",
      content: "待回复用户",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ item, items: [item], weeklyItems: [item] }),
            { headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
    const result = await request();
    expect(result.item.period_start).toBe("2026-11-23");
    expect(result.items[0].period_start).toBe("2026-11-23");
    expect(result.weeklyItems[0].period_start).toBe("2026-11-23");
    expect(result.item.schedule_date).toBe("7026-11-23");
  });
  it("preserves API failures instead of fabricating an empty week", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: "读取失败" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    await expect(getDocScheduleBlocks("token")).rejects.toMatchObject({
      status: 503,
      message: "读取失败",
    });
  });
  it("derives the protected week storage key from China dates, including older timestamp values", () => {
    expect(weeklyScheduleDate(iso)).toBe("7026-11-23");
    expect(weeklyScheduleDate("2026-11-23")).toBe("7026-11-23");
    expect(() => weeklyScheduleDate("invalid")).toThrow("周报开始日期无效");
  });
});
