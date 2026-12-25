import { describe, expect, it, vi } from "vitest";
import { createWeatherComparisonService } from "../src/weatherComparisonService.js";

function setup({ deniedHistory = false, far = false, missingHistoryDate = false, dailyError = false } = {}) {
  let time = new Date("2026-11-06T04:00:00Z");
  const rows = new Map();
  const query = vi.fn(async (sql, values) => {
    if (sql.startsWith("SELECT")) return [[...(rows.has(values[0]) ? [rows.get(values[0])] : [])]];
    if (sql.startsWith("INSERT")) rows.set(values[0], { data_json: values[1], updated_at: time.toISOString() });
    return [[]];
  });
  const request = vi.fn(async input => {
    const url = new URL(input);
    if (url.pathname.includes("lookup")) return Response.json({ code: "200", location: [{ id: "101120101", type: "city", lat: far ? "10" : "36.684", lon: "117.037", tz: "Asia/Shanghai", name: "济南" }] });
    if (url.pathname.includes("historical")) {
      if (deniedHistory) return Response.json({ code: "403" });
      const text = url.searchParams.get("date");
      const date = `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`;
      return Response.json({ code: "200", weatherDaily: { date: missingHistoryDate ? "2020-01-01" : date, tempMax: "17", tempMin: "2" } });
    }
    if (dailyError) return new Response("Unavailable", { status: 503 });
    return Response.json({ days: [[6, 0, 13.4], [7, -3, 9], [8, -4, 10]].map(([day, min, max]) => ({
      forecastStartTime: `2026-11-0${day}T00:00+08:00`, temperatureMin: { value: min }, temperatureMax: { value: max }
    })) });
  });
  const options = { config: { qweatherKey: "test-only", qweatherHost: "fixture.invalid" }, pool: () => ({ query }), request, now: () => time };
  return { service: createWeatherComparisonService(options), options, request, query, rows, setTime: value => { time = new Date(value); } };
}

describe("regional weather comparisons", () => {
  it("uses matched regional coordinates for v1 and keeps the same region ID for v7 history", async () => {
    const s = setup();
    const data = await s.service.getComparison(36.67, 117);
    expect(data).toMatchObject({ status: "available", historyStatus: "available", referenceDate: "2026-11-06", scope: "region", unit: "celsius", source: "qweather", locationName: "济南", today: { min: 0, max: 13 }, yesterday: { min: 2, max: 17 }, tomorrow: { min: -3, max: 9 } });
    const calls = s.request.mock.calls.map(([url]) => new URL(url));
    expect(calls.find(url => url.pathname.includes("lookup")).searchParams.get("location")).toBe("117,36.67");
    const forecast = calls.find(url => url.pathname.startsWith("/weather/v1/daily/"));
    expect(forecast.pathname).toBe("/weather/v1/daily/36.68/117.04");
    expect(Object.fromEntries(forecast.searchParams)).toEqual({ localTime: "true", lang: "zh", days: "7" });
    expect(calls.find(url => url.pathname === "/v7/historical/weather").searchParams.get("location")).toBe("101120101");
    expect(s.request.mock.calls.every(([, options]) => options.headers["X-QW-Api-Key"] === "test-only")).toBe(true);
    expect(calls.find(url => url.pathname.includes("historical")).searchParams.get("date")).toBe("20261105");
    expect([...s.rows.values()].every(row => !row.data_json.includes("济南") && !row.data_json.includes("Asia/Shanghai"))).toBe(true);
  });

  it("persists weather-only caches across service instances and does not re-fetch history on normal refresh", async () => {
    const s = setup();
    await s.service.getComparison(36.67, 117);
    const restarted = createWeatherComparisonService(s.options);
    await restarted.getComparison(36.67, 117);
    expect(s.request.mock.calls.filter(([url]) => url.includes("historical"))).toHaveLength(1);
    expect(s.request.mock.calls.filter(([url]) => url.includes("weather/v1/daily"))).toHaveLength(1);
    expect(s.request.mock.calls.filter(([url]) => url.includes("lookup"))).toHaveLength(2);
  });

  it("coalesces simultaneous queries without mixing locations", async () => {
    const s = setup();
    const values = await Promise.all(Array.from({ length: 8 }, () => s.service.getComparison(36.67, 117)));
    expect(values.every(value => value.yesterday.max === 17)).toBe(true);
    expect(s.request).toHaveBeenCalledTimes(3);
  });

  it("history permission errors are isolated and negatively cached", async () => {
    const s = setup({ deniedHistory: true });
    const data = await s.service.getComparison(36.67, 117);
    expect(data.status).toBe("available");
    expect(data.today.max).toBe(13);
    expect(data.yesterday).toBeNull();
    expect(data.historyReason).toBe("access_denied");
    await s.service.getComparison(36.67, 117);
    expect(s.request.mock.calls.filter(([url]) => url.includes("historical"))).toHaveLength(1);
  });

  it("does not label history with an incorrect returned date as yesterday", async () => {
    const s = setup({ missingHistoryDate: true });
    const data = await s.service.getComparison(36.67, 117);
    expect(data.status).toBe("available");
    expect(data.historyStatus).toBe("unavailable");
    expect(data.yesterday).toBeNull();
  });

  it("does not create a historical temperature difference when the matching regional forecast is unavailable", async () => {
    const s = setup({ dailyError: true });
    const data = await s.service.getComparison(36.67, 117);
    expect(data.status).toBe("unavailable");
    expect(data.today).toBeNull();
    expect(data.historyStatus).toBe("available");
  });

  it("does not substitute a distant city for manually entered coordinates", async () => {
    const s = setup({ far: true });
    expect(await s.service.getComparison(36.67, 117)).toMatchObject({ status: "unavailable", reason: "location_unmatched" });
    expect(s.request).toHaveBeenCalledTimes(1);
  });

  it("rolls history and forecast dates at the selected region's midnight", async () => {
    const s = setup();
    await s.service.getComparison(36.67, 117);
    s.setTime("2026-11-06T16:01:00Z");
    const data = await s.service.getComparison(36.67, 117);
    expect(data.referenceDate).toBe("2026-11-07");
    expect(data.yesterday.date).toBe("2026-11-06");
    expect(data.today.date).toBe("2026-11-07");
    expect(s.request.mock.calls.filter(([url]) => url.includes("historical"))).toHaveLength(2);
  });

  it("rejects invalid coordinates and handles absent configuration without upstream or database calls", async () => {
    const s = setup();
    for (const [lat, lon] of [[undefined, 117], ["", 117], [" ", 117], [[36], 117], [true, 117], ["oops", 117], [91, 117], [36, 181]]) {
      await expect(s.service.getComparison(lat, lon)).rejects.toMatchObject({ status: 400 });
    }
    const service = createWeatherComparisonService({ ...s.options, config: { qweatherKey: "" } });
    expect(await service.getComparison(0, 0)).toMatchObject({ reason: "not_configured" });
    expect(s.request).not.toHaveBeenCalled();
    expect(s.query).not.toHaveBeenCalled();
  });

  it("refreshes malformed cached values instead of displaying corrupt extrema", async () => {
    const s = setup();
    await s.service.getComparison(36.67, 117);
    s.rows.set("history:101120101:2026-11-05:m", { data_json: JSON.stringify({ day: { date: "2026-11-05", min: 40, max: 10 } }), updated_at: "2026-11-06T04:00:00Z" });
    expect((await s.service.getComparison(36.67, 117)).yesterday.max).toBe(17);
    expect(s.request.mock.calls.filter(([url]) => url.includes("historical"))).toHaveLength(2);
  });
});
