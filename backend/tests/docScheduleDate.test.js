import { describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import {
  normalizeDocSchedulePeriodStart,
  normalizeDocScheduleResponse,
  weeklyReportRange,
  weeklyReportTitle,
} from "../../shared/docScheduleDate.mjs";
import { MySqlDocScheduleStore } from "../src/docScheduleStore.js";
import { MySqlDocScheduleCategoryStore } from "../src/docScheduleCategoryStore.js";

const iso = "2026-11-22T16:00:00.000Z";
describe("weekly business dates", () => {
  it.each([
    "2026-11-23",
    iso,
    "2026-11-23T00:00:00+08:00",
    "2026-11-22T11:00:00-05:00",
    "2026-11-23 00:00:00",
    new Date(iso),
  ])("normalizes %s to the China calendar date", (value) => {
    expect(normalizeDocSchedulePeriodStart(value)).toBe("2026-11-23");
    expect(weeklyReportTitle(value)).toBe("周报（2026-11-23 至 2026-11-29）");
  });
  it.each([
    ["2026-12-28", "2027-01-03"],
    ["2028-02-28", "2028-03-05"],
    ["2026-03-02", "2026-03-08"],
  ])("keeps a seven-day calendar week across boundaries: %s", (start, end) => {
    expect(weeklyReportRange(start)).toEqual({ start, end });
  });
  it.each([
    null,
    undefined,
    "",
    "not-a-date",
    "2026-02-30",
    "2026-02-30T16:00:00Z",
    "2026-11-23T99:00:00Z",
    new Date(NaN),
    123,
    {},
  ])("does not expose invalid dates or NaN: %s", (value) => {
    expect(normalizeDocSchedulePeriodStart(value)).toBe("");
    expect(weeklyReportTitle(value)).toBe("周报（日期待确认）");
    expect(weeklyReportTitle(value, "2026-11-23")).toBe(
      "周报（2026-11-23 至 2026-11-29）",
    );
  });
  it.each(["UTC", "America/Los_Angeles", "Pacific/Auckland"])(
    "does not depend on the host timezone %s",
    (TZ) => {
      const moduleUrl = new URL(
        "../../shared/docScheduleDate.mjs",
        import.meta.url,
      ).href;
      const code = `import {weeklyReportTitle} from ${JSON.stringify(moduleUrl)}; process.stdout.write(weeklyReportTitle(${JSON.stringify(iso)}));`;
      expect(
        execFileSync(process.execPath, ["--input-type=module", "-e", code], {
          env: { ...process.env, TZ },
          encoding: "utf8",
        }),
      ).toBe("周报（2026-11-23 至 2026-11-29）");
    },
  );
  it("normalizes response containers without changing storage keys, audit instants or source objects", () => {
    const row = {
      id: "row",
      schedule_date: "7026-11-23",
      period_start: new Date(iso),
      updated_at: iso,
      todo_time: "wd:135",
    };
    const response = {
      item: row,
      items: [row],
      weeklyItems: [row],
      dailyItems: [{ period_start: null }],
      changedItems: [row],
      metaItems: [{ schedule_date: "7026-11-23" }],
    };
    const result = normalizeDocScheduleResponse(response);
    for (const item of [
      result.item,
      ...result.items,
      ...result.weeklyItems,
      ...result.changedItems,
    ])
      expect(item).toEqual({ ...row, period_start: "2026-11-23" });
    expect(row.period_start).toBeInstanceOf(Date);
    expect(result.dailyItems[0].period_start).toBeNull();
    expect(result.metaItems).toBe(response.metaItems);
  });
});

describe("MySQL date serialization", () => {
  const row = () => ({
    id: "weekly-row",
    user_id: 7,
    schedule_date: "7026-11-23",
    record_type: "weekly",
    period_start: new Date(iso),
    block_type: "todo",
    content: "待回复用户",
    parent_category: "需求",
    category: "HR007",
    completed: 0,
    sequence: 1000,
    is_deleted: 0,
  });
  it("returns canonical period dates from lists and the history index", async () => {
    const store = new MySqlDocScheduleStore({
      query: vi.fn(async (sql) =>
        sql.includes("COUNT(*)")
          ? [[{ period_start: new Date(iso), block_count: 1 }]]
          : [[row()]],
      ),
    });
    expect(
      (
        await store.list(7, "2026-11-23", "2026-11-23", {
          recordType: "weekly",
        })
      )[0].period_start,
    ).toBe("2026-11-23");
    expect((await store.listWeeklyReports(7))[0].period_start).toBe(
      "2026-11-23",
    );
  });
  it("keeps the calendar period after category edits rather than returning a UTC Date", async () => {
    const connection = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      query: vi.fn(async (sql) => {
        if (sql.includes("FROM doc_schedule_blocks")) return [[row()]];
        if (
          sql.includes("SELECT") &&
          sql.includes("doc_schedule_category_meta")
        )
          return [[]];
        return [{ affectedRows: 1 }];
      }),
    };
    const store = new MySqlDocScheduleCategoryStore({
      getConnection: async () => connection,
    });
    const result = await store.change(7, {
      schedule_date: "7026-11-23",
      action: "rename",
      parent_category: "需求",
      category: "HR007",
      target_category: "HR007-人事管理电子流",
    });
    expect(connection.query.mock.calls[0][0]).toContain(
      "DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start",
    );
    expect(result.items[0]).toMatchObject({
      schedule_date: "7026-11-23",
      period_start: "2026-11-23",
      category: "HR007-人事管理电子流",
    });
    expect(JSON.parse(JSON.stringify(result)).items[0].period_start).toBe(
      "2026-11-23",
    );
    expect(connection.commit).toHaveBeenCalledOnce();
  });
});
