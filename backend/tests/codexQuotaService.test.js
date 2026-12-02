import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createCodexQuotaService, parseQuotaEvent } from "../src/codexQuotaService.js";

const tempDirs = [];

async function createTempSessionsDir() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ma-codex-quota-"));
  tempDirs.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((directory) =>
    fs.rm(directory, { recursive: true, force: true })
  ));
});

describe("Codex quota service", () => {
  it("parses nested rate-limit windows and clamps remaining percentages", () => {
    const event = parseQuotaEvent(JSON.stringify({
      timestamp: "2026-07-30T06:00:00.000Z",
      payload: {
        type: "token_count",
        rate_limits: {
          primary: { window_minutes: 300, used_percent: 24.6 },
          secondary: { window_minutes: 10080, used_percent: 130 }
        }
      }
    }));

    expect(event).toMatchObject({
      fiveHourRemaining: 75,
      sevenDayRemaining: 0
    });
  });

  it("selects the latest valid event while ignoring broken lines and unreadable data", async () => {
    const sessionsDir = await createTempSessionsDir();
    const nestedDir = path.join(sessionsDir, "2026", "07", "30");
    await fs.mkdir(nestedDir, { recursive: true });

    await fs.writeFile(path.join(nestedDir, "older.jsonl"), [
      "{broken-json",
      JSON.stringify({
        timestamp: "2026-07-30T05:00:00.000Z",
        payload: {
          type: "token_count",
          rate_limits: [
            { window_minutes: 300, used_percent: 70 },
            { window_minutes: 10080, used_percent: 50 }
          ]
        }
      })
    ].join("\n"));

    await fs.writeFile(path.join(nestedDir, "latest.jsonl"), [
      JSON.stringify({ timestamp: "2026-07-30T06:10:00.000Z", payload: { type: "other" } }),
      JSON.stringify({
        timestamp: "2026-07-30T06:00:00.000Z",
        payload: {
          type: "token_count",
          rate_limits: {
            five_hour: { window_minutes: 300, used_percent: 25 },
            seven_day: { window_minutes: 10080, used_percent: 40 }
          }
        }
      })
    ].join("\n"));

    const service = createCodexQuotaService({
      isEnabled: true,
      sessionsDir,
      now: () => new Date("2026-07-30T06:20:00.000Z")
    });

    await expect(service.getQuota()).resolves.toEqual({
      five_hour_remaining: 75,
      seven_day_remaining: 60,
      updated_at: "2026-07-30T06:00:00.000Z",
      stale: false
    });
  });

  it("returns empty values for missing data and marks old data as stale", async () => {
    const emptyDir = await createTempSessionsDir();
    const emptyService = createCodexQuotaService({ isEnabled: true, sessionsDir: emptyDir });
    await expect(emptyService.getQuota()).resolves.toEqual({
      five_hour_remaining: null,
      seven_day_remaining: null,
      updated_at: null,
      stale: false
    });

    await fs.writeFile(path.join(emptyDir, "stale.jsonl"), JSON.stringify({
      timestamp: "2026-07-30T05:00:00.000Z",
      payload: {
        type: "token_count",
        rate_limits: [{ window_minutes: 300, used_percent: 10 }]
      }
    }));

    const staleService = createCodexQuotaService({
      isEnabled: true,
      sessionsDir: emptyDir,
      now: () => new Date("2026-07-30T05:31:00.000Z")
    });
    await expect(staleService.getQuota()).resolves.toMatchObject({
      five_hour_remaining: 90,
      seven_day_remaining: null,
      stale: true
    });
  });

  it("is unavailable outside development mode", async () => {
    const service = createCodexQuotaService({ isEnabled: false });
    await expect(service.getQuota()).rejects.toMatchObject({ status: 404 });
  });
});

