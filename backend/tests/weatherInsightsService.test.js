import { describe, expect, it, vi } from "vitest";
import {
  createWeatherInsightsService,
  normalizeAirQualityResponse,
  normalizeAlertsResponse,
  normalizeIndicesResponse,
  normalizeMinutelyResponse
} from "../src/weatherInsightsService.js";

function mockPool(now = () => new Date()) {
  const store = new Map();
  const query = vi.fn(async (sql, params = []) => {
    if (sql.startsWith("SELECT data_json")) {
      const entry = store.get(params[0]);
      return [entry ? [entry] : []];
    }
    if (sql.startsWith("INSERT INTO weather_insights_cache")) {
      store.set(params[0], { data_json: params[1], updated_at: now().toISOString() });
    }
    return [[]];
  });
  return { pool: () => ({ query }), store, query };
}

const sampleAirQuality = {
  metadata: { tag: "aq-1", attributions: ["QWeather"] },
  indexes: [
    {
      code: "cn-mee",
      name: "AQI (CN)",
      aqi: 68,
      aqiDisplay: "68",
      level: "2",
      category: "良",
      color: { red: 255, green: 255, blue: 0, alpha: 1 },
      primaryPollutant: { code: "pm2p5", name: "PM2.5", fullName: "细颗粒物" },
      health: {
        effect: "空气质量可接受",
        advice: { generalPopulation: "正常户外活动", sensitivePopulation: "减少长时间户外运动" }
      }
    }
  ],
  pollutants: [
    { code: "pm2p5", name: "PM2.5", fullName: "细颗粒物", concentration: { value: 49, unit: "μg/m³" }, subIndexes: [{ code: "cn-mee", aqi: 68, aqiDisplay: "68" }] },
    { code: "pm10", name: "PM10", fullName: "可吸入颗粒物", concentration: { value: 75, unit: "μg/m³" }, subIndexes: [{ code: "cn-mee", aqi: 63, aqiDisplay: "63" }] }
  ]
};

const sampleAlerts = {
  metadata: { tag: "al-1", zeroResult: false },
  alerts: [
    {
      id: "alert-01",
      senderName: "济南市气象台",
      issuedTime: "2026-06-12T10:00+08:00",
      effectiveTime: "2026-06-12T10:00+08:00",
      expireTime: "2026-06-12T22:00+08:00",
      eventType: { name: "大风", code: "1006" },
      severity: "minor",
      urgency: "expected",
      certainty: "likely",
      color: { code: "blue", red: 0, green: 128, blue: 255, alpha: 1 },
      headline: "济南市气象台发布大风蓝色预警",
      description: "预计今天下午至夜间偏北风4～5级阵风7级。",
      instruction: "注意防风，加固室外搭建物。"
    }
  ]
};

const sampleMinutely = {
  code: "200",
  updateTime: "2026-06-12T10:05+08:00",
  summary: "15分钟后开始下小雨，约持续45分钟",
  minutely: [
    { fxTime: "2026-06-12T10:10+08:00", precip: "0.0", type: "rain" },
    { fxTime: "2026-06-12T10:15+08:00", precip: "0.25", type: "rain" },
    { fxTime: "2026-06-12T10:20+08:00", precip: "0.60", type: "rain" }
  ]
};

const sampleIndices = {
  code: "200",
  updateTime: "2026-06-12T08:00+08:00",
  daily: [
    { date: "2026-06-12", type: "1", name: "运动指数", level: "2", category: "较适宜", text: "风力略大，建议适度运动。" },
    { date: "2026-06-12", type: "2", name: "洗车指数", level: "3", category: "较不宜", text: "有降水且风大，建议暂缓洗车。" }
  ]
};

describe("weather insights service", () => {
  it("normalizes all four QWeather insight payloads cleanly", () => {
    const aq = normalizeAirQualityResponse(sampleAirQuality);
    expect(aq.aqi).toBe(68);
    expect(aq.category).toBe("良");
    expect(aq.primaryPollutant.name).toBe("PM2.5");
    expect(aq.pollutants).toHaveLength(2);

    const al = normalizeAlertsResponse(sampleAlerts);
    expect(al.items).toHaveLength(1);
    expect(al.items[0].colorCode).toBe("blue");

    const mn = normalizeMinutelyResponse(sampleMinutely);
    expect(mn.summary).toMatch(/15分钟后/);
    expect(mn.items).toHaveLength(3);

    const idx = normalizeIndicesResponse(sampleIndices);
    expect(idx.items).toHaveLength(2);
    expect(idx.items[0].category).toBe("较适宜");
  });

  it("rejects invalid coordinates and handles unconfigured keys", async () => {
    const { pool } = mockPool();
    const service = createWeatherInsightsService({ config: { qweatherKey: "", qweatherHost: "devapi.qweather.com" }, pool });
    await expect(service.getInsights("invalid", 117)).rejects.toMatchObject({ status: 400 });
    const unconfigured = await service.getInsights(36.67, 117);
    expect(unconfigured.status).toBe("unavailable");
    expect(unconfigured.reason).toBe("not_configured");
  });

  it("fetches all 4 QWeather endpoints concurrently, caches per section, and isolates partial failures", async () => {
    let currentNow = new Date("2026-06-12T02:10:00Z");
    const { pool } = mockPool(() => currentNow);
    const request = vi.fn(async (url) => {
      if (url.includes("/airquality/v1/current/36.67/117")) return Response.json(sampleAirQuality);
      if (url.includes("/weatheralert/v1/current/36.67/117")) return Response.json(sampleAlerts);
      if (url.includes("/v7/minutely/5m")) return new Response("Not Found", { status: 404 });
      if (url.includes("/v7/indices/1d")) return Response.json(sampleIndices);
      throw new Error(`Unexpected URL: ${url}`);
    });

    const service = createWeatherInsightsService({
      config: { qweatherKey: "key", qweatherHost: "example.qweatherapi.com" },
      pool,
      request,
      now: () => currentNow
    });

    const first = await service.getInsights(36.671, 117.002);
    expect(first.status).toBe("available");
    expect(first.airQuality.aqi).toBe(68);
    expect(first.alerts.items).toHaveLength(1);
    expect(first.minutely.status).toBe("unavailable");
    expect(first.indices.items).toHaveLength(2);
    expect(request).toHaveBeenCalledTimes(4);

    // Subsequent call within 3 minutes even with force=true reuses cached available sections
    const second = await service.getInsights(36.67, 117, { force: true });
    expect(second.airQuality.cached).toBe(true);
    expect(second.alerts.cached).toBe(true);
    expect(second.indices.cached).toBe(true);
    // Minutely failed earlier within 5-min failure window, so it does not re-hit upstream
    expect(request).toHaveBeenCalledTimes(4);

    // Advance 11 minutes: alerts cache (10m) expires, while airQuality (30m) and indices (120m) stay cached
    currentNow = new Date("2026-06-12T02:21:00Z");
    const third = await service.getInsights(36.67, 117);
    expect(third.alerts.cached).toBe(false);
    expect(third.airQuality.cached).toBe(true);
    expect(third.indices.cached).toBe(true);
    // Only alerts + minutely (after 5m failure backoff expired) are retried
    expect(request).toHaveBeenCalledTimes(6);
  });

  it("coalesces concurrent requests for the same grid", async () => {
    const { pool } = mockPool();
    const request = vi.fn(async (url) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (url.includes("/airquality/")) return Response.json(sampleAirQuality);
      if (url.includes("/weatheralert/")) return Response.json({ metadata: { zeroResult: true }, alerts: [] });
      if (url.includes("/v7/minutely/")) return Response.json(sampleMinutely);
      return Response.json(sampleIndices);
    });
    const service = createWeatherInsightsService({
      config: { qweatherKey: "key", qweatherHost: "example.qweatherapi.com" },
      pool,
      request
    });
    const [a, b, c] = await Promise.all([
      service.getInsights(36.67, 117),
      service.getInsights(36.671, 117.004),
      service.getInsights(36.672, 116.999)
    ]);
    expect(a.alerts.items).toEqual([]);
    expect(b.minutely.items).toHaveLength(3);
    expect(c.indices.items).toHaveLength(2);
    expect(request).toHaveBeenCalledTimes(4);
  });
});
