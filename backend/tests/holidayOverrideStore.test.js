import { describe, expect, it, vi } from "vitest";
import { MySqlHolidayOverrideStore } from "../src/holidayOverrideStore.js";

describe("MySqlHolidayOverrideStore", () => {
  it("returns the latest legacy record for each global holiday date", async () => {
    const pool = {
      execute: vi.fn().mockResolvedValue([[
        {
          user_id: 2,
          holiday_date: "2026-06-19",
          override_type: "workday",
          name: "最新配置",
          updated_at: new Date("2026-06-02T00:00:00.000Z")
        },
        {
          user_id: 1,
          holiday_date: "2026-06-19",
          override_type: "holiday",
          name: "旧配置",
          updated_at: new Date("2026-06-01T00:00:00.000Z")
        },
        {
          user_id: 0,
          holiday_date: "2026-10-01",
          override_type: "holiday",
          name: "国庆放假",
          updated_at: new Date("2026-07-01T00:00:00.000Z")
        },
        {
          user_id: 3,
          holiday_date: "2026-10-01",
          override_type: "workday",
          name: "应被全局配置覆盖的旧记录",
          updated_at: new Date("2026-08-01T00:00:00.000Z")
        }
      ]])
    };
    const store = new MySqlHolidayOverrideStore(pool);

    await expect(store.list()).resolves.toEqual([
      {
        date: "2026-06-19",
        type: "workday",
        name: "最新配置",
        updatedAt: "2026-06-02T00:00:00.000Z"
      },
      {
        date: "2026-10-01",
        type: "holiday",
        name: "国庆放假",
        updatedAt: "2026-07-01T00:00:00.000Z"
      }
    ]);
    expect(pool.execute.mock.calls[0][0]).toContain(
      "(user_id = :scopeId) DESC"
    );
    expect(pool.execute.mock.calls[0][1]).toEqual({ scopeId: 0 });
  });

  it("writes to the global scope", async () => {
    const savedAt = new Date("2026-06-02T00:00:00.000Z");
    const pool = {
      execute: vi.fn()
        .mockResolvedValueOnce([{ affectedRows: 1 }])
        .mockResolvedValueOnce([[
          {
            holiday_date: "2026-06-19",
            override_type: "holiday",
            name: "全员放假",
            updated_at: savedAt
          }
        ]])
    };
    const store = new MySqlHolidayOverrideStore(pool);

    await expect(store.upsert({
      date: "2026-06-19",
      type: "holiday",
      name: "全员放假"
    })).resolves.toEqual({
      date: "2026-06-19",
      type: "holiday",
      name: "全员放假",
      updatedAt: savedAt.toISOString()
    });

    expect(pool.execute.mock.calls[0][1]).toMatchObject({ scopeId: 0 });
    expect(pool.execute).toHaveBeenCalledTimes(2);
  });

  it("deletes a holiday date across all legacy scopes", async () => {
    const pool = {
      execute: vi.fn().mockResolvedValue([{ affectedRows: 3 }])
    };
    const store = new MySqlHolidayOverrideStore(pool);

    await expect(store.remove("2026-06-19")).resolves.toBe(true);
    expect(pool.execute).toHaveBeenCalledWith(
      expect.stringContaining("WHERE holiday_date = :date"),
      { date: "2026-06-19" }
    );
  });
});
