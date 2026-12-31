import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIG } from "../src/config.js";
import { createWeatherService, transformQWeatherToUnified } from "../src/weatherService.js";

// Mock 数据库模块以避免真实的 MySQL 连接
const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("../src/db.js", () => {
  return {
    getPool: () => ({
      query
    }),
    closePool: vi.fn()
  };
});

describe("weather service", () => {
  it("keeps missing or invalid hourly rain probabilities unknown and retains real zero and 100 percent", () => {
    const hours = [null, "", undefined, 0, 1, 1.01, -1].map(probability => ({ precipitation: { probability } }));
    const result = transformQWeatherToUnified({}, {}, { hours }, 36, 117);
    expect(result.hourly.precipitation_probability).toEqual([null, null, null, 0, 100, null, null]);
  });
  it("keeps missing ultraviolet values unknown for clothing guidance", () => {
    const days = [null, "", undefined, 0, 6, -1].map(uvIndexMax => ({ ...mockQWeatherDaily.days[0], uvIndexMax }));
    const result = transformQWeatherToUnified({}, { days }, {}, 36, 117);
    expect(result.daily.uv_index_max).toEqual([null, null, null, 0, 6, null]);
  });
  it("maps v1 units, day and night, local times and metadata without extra API calls", () => {
    const metadata = { attributions: ["https://developer.qweather.com/attribution.html"] };
    const result = transformQWeatherToUnified(
      { ...mockQWeatherNow, metadata, condition: { code: "101", text: "多云" }, cloudCover: 0.45,
        wind: { direction: { degree: 135, compass: "se" }, speed: { value: 4.74, unit: "m/s" }, scale: 3 },
        dewPoint: { value: 13 }, visibility: { value: 16020, unit: "m" } },
      { ...mockQWeatherDaily, metadata },
      { hours: [{ ...mockQWeatherHourly.hours[0], condition: { code: "305", text: "小雨" }, humidity: 0.70,
        wind: { direction: { compass: "s" }, speed: { value: 5 }, scale: 3 },
        precipitation: { amount: { value: 0.8 }, probability: 0.75 } }] },
      36.67, 117
    );
    expect(result.attributions).toEqual(metadata.attributions);
    expect(result.current).toMatchObject({ wind_speed_10m: 17.06, wind_dir: "东南风", visibility: 16.02, relative_humidity_2m: 60, pressure_msl: 1013, precipitation: 0 });
    expect(result.daily.sunrise).toEqual(["2026-06-12T05:00"]);
    expect(result.daily.sunset).toEqual(["2026-06-12T19:00"]);
    expect(result.daily.precipitation_probability_max).toEqual([72]);
    expect(result.daily.precipitation_probability_day).toEqual([4]);
    expect(result.daily.precipitation_probability_night).toEqual([72]);
    expect(result.daily.wind_dir_night).toEqual(["东南风"]);
    expect(result.daily.wind_scale_day).toEqual(["0"]);
    expect(result.hourly.precipitation_probability).toEqual([75]);
    expect(result.current.weather_text).toBe("多云");
    expect(result.current.cloud_cover).toBe(45);
    expect(result.current.dew_point).toBe(13);
    expect(result.current.wind_direction_10m).toBe(135);
    expect(result.daily.weather_text_day).toEqual(["晴"]);
    expect(result.daily.weather_text_night).toEqual(["小雨"]);
    expect(result.daily.weather_code_night).toEqual([61]);
    expect(result.daily.moon_phase).toEqual(["盈凸月"]);
    expect(result.daily.moonrise).toEqual(["20:10"]);
    expect(result.daily.moonset).toEqual(["06:15"]);
    expect(result.daily.humidity).toEqual([62]);
    expect(result.daily.cloud_cover).toEqual([30]);
    expect(result.daily.precipitation_sum).toEqual([1.2]);
    expect(result.hourly.weather_text).toEqual(["小雨"]);
    expect(result.hourly.humidity).toEqual([70]);
    expect(result.hourly.wind_dir).toEqual(["南风"]);
    expect(result.hourly.wind_scale).toEqual(["3"]);
    expect(result.hourly.wind_speed).toEqual([18]);
    expect(result.hourly.precipitation).toEqual([0.8]);
  });
  it("does not infer precipitation probability from rain volume or silently zero missing values", () => {
    const daily = structuredClone(mockQWeatherDaily);
    delete daily.days[0].nighttime.precipitation;
    delete daily.days[0].astro.sunrise;
    const result = transformQWeatherToUnified({ wind: { scale: 0, speed: { value: 0 } }, visibility: { value: 90 } }, daily, {}, 36, 117);
    expect(result.current).toMatchObject({ wind_scale: "0", wind_speed_10m: 0, visibility: 0.09, relative_humidity_2m: null, cloud_cover: null, precipitation: null, dew_point: null });
    expect(result.daily.precipitation_probability_max).toEqual([null]);
    expect(result.daily.precipitation_sum).toEqual([null]);
    expect(result.daily.sunrise).toEqual([null]);
  });
  it("keeps the forecast location's date, offset and local solar times across UTC midnight", () => {
    const day = { ...mockQWeatherDaily.days[0], forecastStartTime: "2026-06-12T00:00+05:45",
      astro: { sunrise: "2026-06-12T04:58+05:45", sunset: "2026-06-12T19:10+05:45", moonPhase: "waning-crescent" } };
    const result = transformQWeatherToUnified({ validTime: "2026-06-12T02:00+05:45" }, { days: [day] }, {}, 27.72, 85.32);
    expect(result.utc_offset_seconds).toBe(20700);
    expect(result.daily.time).toEqual(["2026-06-12"]);
    expect(result.daily.sunrise).toEqual(["2026-06-12T04:58"]);
    expect(result.daily.moon_phase).toEqual(["残月"]);
  });

  it("maps v1 shower, thunderstorm, ice, snow and fog codes to the matching front-end conditions", () => {
    const hours = ["300", "301", "302", "304", "309", "313", "407", "509"].map(code => ({ condition: { code } }));
    expect(transformQWeatherToUnified({}, {}, { hours }, 36, 117).hourly.weather_code).toEqual([80, 82, 95, 96, 51, 66, 85, 45]);
  });

  let fetchSpy;
  let originalKey, originalHost;

  beforeEach(() => {
    query.mockReset().mockResolvedValue([[]]);
    fetchSpy = vi.spyOn(globalThis, "fetch");
    originalKey = CONFIG.qweatherKey;
    originalHost = CONFIG.qweatherHost;
    CONFIG.qweatherHost = "fixture.qweatherapi.com";
    CONFIG.qweatherKey = "test-key"; // 启用 QWeather 选项
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    CONFIG.qweatherKey = originalKey;
    CONFIG.qweatherHost = originalHost;
  });

  const mockQWeatherNow = {
    validTime: "2026-06-12T15:00+08:00",
    temperature: { value: 25, unit: "°C" },
    humidity: 0.6,
    feelsLike: { value: 26 },
    condition: { code: "100", text: "晴" },
    pressure: { value: 1013, unit: "hPa" },
    wind: { speed: { value: 4.2, unit: "m/s" }, direction: { compass: "ne" }, scale: 3 },
    visibility: { value: 10000, unit: "m" },
    precipitation: { amount: { value: 0, unit: "mm" } }
  };

  const mockQWeatherDaily = {
    days: [{
      forecastStartTime: "2026-06-12T00:00+08:00",
      temperatureMax: { value: 30, unit: "°C" },
      temperatureMin: { value: 20, unit: "°C" },
      uvIndexMax: 5,
      astro: {
        sunrise: "2026-06-12T05:00+08:00", sunset: "2026-06-12T19:00+08:00",
        moonrise: "2026-06-12T20:10+08:00", moonset: "2026-06-12T06:15+08:00", moonPhase: "waxing-gibbous"
      },
      daytime: {
        condition: { code: "100", text: "晴" }, humidity: 0.54, cloudCover: 0.1,
        precipitation: { amount: { value: 0.1 }, probability: 0.04 }, wind: { direction: { compass: "ne" }, scale: 0 }
      },
      nighttime: {
        condition: { code: "305", text: "小雨" }, humidity: 0.7, cloudCover: 0.5,
        precipitation: { amount: { value: 1.1 }, probability: 0.72 }, wind: { direction: { compass: "se" }, scale: 2 }
      }
    }]
  };

  const mockQWeatherHourly = {
    hours: Array.from({ length: 24 }, (_, i) => ({
      forecastTime: `2026-06-12T${String(i).padStart(2, "0")}:00+08:00`,
      temperature: { value: 25 }, condition: { code: "100" }, precipitation: { probability: 0.1 }
    }))
  };

  const mockOpenMeteo = {
    latitude: 31.23,
    longitude: 121.47,
    utc_offset_seconds: 28800,
    timezone: "Asia/Shanghai",
    generationtime_ms: 0.1,
    current: {
      temperature_2m: 22,
      relative_humidity_2m: 55,
      apparent_temperature: 23,
      is_day: 1,
      precipitation: 0,
      weather_code: 0,
      pressure_msl: 1012,
      wind_speed_10m: 12,
      visibility: 8
    },
    daily: {
      time: ["2026-06-12"],
      weather_code: [0],
      temperature_2m_max: [28],
      temperature_2m_min: [18],
      apparent_temperature_max: [28],
      apparent_temperature_min: [18],
      sunrise: ["2026-06-12T05:00"],
      sunset: ["2026-06-12T19:00"],
      uv_index_max: [4],
      precipitation_sum: [0],
      precipitation_probability_max: [10]
    },
    hourly: {
      time: Array.from({ length: 24 }, (_, i) => `2026-06-12T${String(i).padStart(2, "0")}:00`),
      temperature_2m: Array(24).fill(22),
      weather_code: Array(24).fill(0),
      precipitation_probability: Array(24).fill(10)
    }
  };

  it("should successfully fetch weather forecast from QWeather first time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-12T11:30:00Z"));
    vi.spyOn(Date.prototype, "getHours").mockReturnValue(12);
    vi.spyOn(Date.prototype, "getMinutes").mockReturnValue(0);

    // 拦截三次并发请求，返回正确的 JSON 报文
    fetchSpy.mockImplementation((url) => {
      if (url.includes("/weather/v1/current")) {
        return Promise.resolve(new Response(JSON.stringify(mockQWeatherNow), { status: 200 }));
      }
      if (url.includes("/weather/v1/daily")) {
        return Promise.resolve(new Response(JSON.stringify(mockQWeatherDaily), { status: 200 }));
      }
      if (url.includes("/weather/v1/hourly")) {
        return Promise.resolve(new Response(JSON.stringify(mockQWeatherHourly), { status: 200 }));
      }
      return Promise.reject(new Error("unexpected url"));
    });

    const service = createWeatherService();
    const result = await service.getWeatherForecast(31.23, 121.47, true);

    expect(result.source).toBe("qweather");
    expect(result.current.temperature_2m).toBe(25);
    expect(result.utc_offset_seconds).toBe(8 * 60 * 60);
    expect(result.current.is_day).toBe(0);
    expect(result.daily.temperature_2m_max[0]).toBe(30);
    expect(result.hourly.time).toHaveLength(24);
    expect(result.observationUpdatedAt).toBe(mockQWeatherNow.validTime);
    expect(result.forecastUpdatedAt).toBeNull();
    const calls = fetchSpy.mock.calls.map(([input, options]) => {
      const url = new URL(input);
      expect(options.headers["X-QW-Api-Key"]).toBe("test-key");
      expect(url.hostname).toBe("fixture.qweatherapi.com");
      expect(url.pathname).toMatch(/^\/weather\/v1\/(current|daily|hourly)\/31\.23\/121\.47$/);
      return Object.fromEntries(url.searchParams);
    });
    expect(calls).toEqual([{ lang: "zh", localTime: "true" }, { lang: "zh", localTime: "true", days: "7" }, { lang: "zh", localTime: "true", hours: "24" }]);
    // 共发起了 3 个并发请求
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("does not send credentials when a dedicated host is missing", async () => {
    CONFIG.qweatherHost = "";
    fetchSpy.mockImplementation(async () => Response.json(mockOpenMeteo));
    const result = await createWeatherService().getWeatherForecast(31.23, 121.47, true);
    expect(result.source).toBe("open-meteo");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][1].headers["X-QW-Api-Key"]).toBeUndefined();
  });

  it("does not repeat a denied v1 request or discard the other two sections", async () => {
    fetchSpy.mockImplementation(async url => {
      if (url.includes("/v1/current")) return new Response(null, { status: 429 });
      if (url.includes("/v1/daily")) return Response.json(mockQWeatherDaily);
      if (url.includes("/v1/hourly")) return Response.json(mockQWeatherHourly);
      return Response.json(mockOpenMeteo);
    });
    const result = await createWeatherService().getWeatherForecast(31.23, 121.47, true);
    expect(result.sources).toEqual({ current: "open-meteo", daily: "qweather", hourly: "qweather" });
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("should retry on transient failures and succeed if a later attempt works", async () => {
    let qweatherAttempts = 0;
    fetchSpy.mockImplementation((url) => {
      if (url.includes("/weather/v1/")) {
        qweatherAttempts += 1;
        // 前 3 个并发请求（第 1 次尝试）返回 500 状态码
        if (qweatherAttempts <= 3) {
          return Promise.resolve(new Response("Internal Server Error", { status: 500 }));
        }
        // 后续并发请求（第 2 次尝试）返回成功报文
        if (url.includes("/weather/v1/current")) {
          return Promise.resolve(new Response(JSON.stringify(mockQWeatherNow), { status: 200 }));
        }
        if (url.includes("/weather/v1/daily")) {
          return Promise.resolve(new Response(JSON.stringify(mockQWeatherDaily), { status: 200 }));
        }
        if (url.includes("/weather/v1/hourly")) {
          return Promise.resolve(new Response(JSON.stringify(mockQWeatherHourly), { status: 200 }));
        }
      }
      return Promise.reject(new Error("unexpected url"));
    });

    const service = createWeatherService();
    // 执行 getWeatherForecast
    const result = await service.getWeatherForecast(31.23, 121.47, true);

    expect(result.source).toBe("qweather");
    expect(result.current.temperature_2m).toBe(25);
    // 应该发起了两轮请求：第一轮失败的 3 次 + 第二轮成功的 3 次 = 6 次
    expect(fetchSpy).toHaveBeenCalledTimes(6);
  });

  it("should retry up to 3 times and fall back to Open-Meteo if all fail", async () => {
    // 让 QWeather 总是失败
    fetchSpy.mockImplementation((url) => {
      if (url.includes("/weather/v1/")) {
        return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
      }
      if (url.includes("api.open-meteo.com")) {
        return Promise.resolve(new Response(JSON.stringify(mockOpenMeteo), { status: 200 }));
      }
      return Promise.reject(new Error("unexpected url"));
    });

    const service = createWeatherService();
    const result = await service.getWeatherForecast(31.23, 121.47, true);

    // 应该降级到 open-meteo
    expect(result.source).toBe("open-meteo");
    expect(result.current.temperature_2m).toBe(22);
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("timezone=auto"))).toBe(true);
    // 应该发起了 3 轮 QWeather 并发请求（总共 9 次调用）+ 1 次 Open-Meteo 调用 = 10 次 fetch
    expect(fetchSpy).toHaveBeenCalledTimes(10);
  });

  it("retains successful QWeather daily extrema when only the hourly endpoint fails", async () => {
    fetchSpy.mockImplementation(async url => {
      if (url.includes("/weather/v1/current")) return Response.json(mockQWeatherNow);
      if (url.includes("/weather/v1/daily")) return Response.json(mockQWeatherDaily);
      if (url.includes("/weather/v1/hourly")) return new Response("Unavailable", { status: 503 });
      return Response.json(mockOpenMeteo);
    });
    const result = await createWeatherService().getWeatherForecast(31.23, 121.47, true);
    expect(result.source).toBe("mixed");
    expect(result.sources).toEqual({ current: "qweather", daily: "qweather", hourly: "open-meteo" });
    expect(result.daily.temperature_2m_max).toEqual([30]);
    expect(result.daily.temperature_2m_min).toEqual([20]);
    expect(fetchSpy.mock.calls.filter(([url]) => url.includes("/weather/v1/daily"))).toHaveLength(1);
    expect(fetchSpy.mock.calls.filter(([url]) => url.includes("/weather/v1/hourly"))).toHaveLength(3);
    expect(result.cacheVersion).toBe(3);
  });

  it("identifies daily fallback separately when QWeather current observations still work", async () => {
    fetchSpy.mockImplementation(async url => {
      if (url.includes("/weather/v1/current")) return Response.json(mockQWeatherNow);
      if (url.includes("/weather/v1/hourly")) return Response.json(mockQWeatherHourly);
      if (url.includes("/weather/v1/daily")) return Response.json({ days: [{ ...mockQWeatherDaily.days[0], temperatureMax: { value: 10 }, temperatureMin: { value: 20 } }] });
      return Response.json(mockOpenMeteo);
    });
    const result = await createWeatherService().getWeatherForecast(31.23, 121.47, true);
    expect(result.sources).toEqual({ current: "qweather", daily: "open-meteo", hourly: "qweather" });
    expect(result.current.is_day).toBe(mockOpenMeteo.current.is_day);
    expect(result.daily.temperature_2m_max).toEqual([28]);
    expect(result.daily.temperature_2m_min).toEqual([18]);
    expect(result.hourly.time).toHaveLength(24);
  });

  function mockCache(data, updatedAt) {
    query.mockImplementation(async sql => sql.startsWith("SELECT forecast_json") ? [[{ forecast_json: JSON.stringify(data), updated_at: updatedAt }]] : [[]]);
    fetchSpy.mockImplementation(async url => Response.json(url.includes("/weather/v1/current") ? mockQWeatherNow : url.includes("/weather/v1/daily") ? mockQWeatherDaily : mockQWeatherHourly));
  }

  const cachedForecast = () => ({ ...structuredClone(mockOpenMeteo), source: "qweather", sources: { daily: "qweather" }, cacheVersion: 3 });

  it("uses the correct local day of a multi-day forecast for the watch without a paid refresh", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-11T19:30Z"));
    const data = { utc_offset_seconds: 20700, daily: {
      time: ["2026-06-11", "2026-06-12"], sunrise: ["05:00", "2026-06-12T05:42"],
      sunset: ["19:00", "2026-06-12T18:54"]
    } };
    query.mockImplementation(async sql => sql.includes("SELECT lat_lon_key") ?
      [[{ lat_lon_key: "27.71,85.32", forecast_json: JSON.stringify(data) }]] : [[]]);
    const service = createWeatherService();
    expect(await service.getDaylight(37)).toEqual({
      sunrise: Date.parse("2026-06-12T05:42+05:45"), sunset: Date.parse("2026-06-12T18:54+05:45"),
      expiresAt: Date.parse("2026-06-13T00:00+05:45")
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("WHERE user_id = ? ORDER BY updated_at DESC"), [37]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("handles daylight saving and ignores malformed or mismatched sunrise and sunset pairs", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-03-08T06:30Z"));
    const data = { timezone: "America/New_York", utc_offset_seconds: -18000, daily: {
      time: ["2026-03-08"], sunrise: ["07:17"], sunset: ["18:55"]
    } };
    query.mockImplementation(async () => [[{ forecast_json: JSON.stringify(data) }]]);
    const service = createWeatherService();
    expect(await service.getDaylight(1)).toEqual({
      sunrise: Date.parse("2026-03-08T07:17-04:00"), sunset: Date.parse("2026-03-08T18:55-04:00"),
      expiresAt: Date.parse("2026-03-09T00:00-04:00")
    });
    for (const bad of [null, "28:33", "2026-03-07T05:12", "20:00"]) {
      data.daily.sunrise[0] = bad;
      expect(await service.getDaylight(1)).toMatchObject({
        sunrise: Date.parse("2026-03-08T06:00-04:00"), sunset: Date.parse("2026-03-08T19:00-04:00")
      });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("loads a missing forecast once for the saved or default location and follows later city changes", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T03:00Z"));
    mockCache({}, "2026-01-01T00:00Z");
    const service = createWeatherService();
    const calls = () => fetchSpy.mock.calls.map(([url]) => new URL(url).pathname);
    await Promise.all([service.getDaylight(1, 31.23, 121.47), service.getDaylight(1, 31.23, 121.47)]);
    expect(calls()).toHaveLength(3);
    expect(calls()).toContain("/weather/v1/daily/31.23/121.47");
    expect(await service.getDaylight(1)).toMatchObject({
      sunrise: Date.parse("2026-06-12T05:00+08:00"), sunset: Date.parse("2026-06-12T19:00+08:00")
    });
    await service.getDaylight(2, null, null);
    expect(calls()).toContain("/weather/v1/daily/36.67/117.00");
    await service.getWeatherForecast(1, 38.11, 118.22);
    await service.getDaylight(1, 31.23, 121.47);
    expect(calls()).toHaveLength(9);
    expect(calls()).toContain("/weather/v1/daily/38.11/118.22");
  });

  it("uses a fresh forecast cache on the same location date", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z"));
    mockCache(cachedForecast(), "2026-06-12T11:59Z");
    const result = await createWeatherService().getWeatherForecast(1, 31.23, 121.47);
    expect(result.cached).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("invalidates an otherwise fresh cache after midnight at the weather location", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T16:01Z"));
    mockCache(cachedForecast(), "2026-06-12T15:59Z");
    const result = await createWeatherService().getWeatherForecast(1, 31.23, 121.47);
    expect(result.cached).toBe(false);
    expect(result.source).toBe("qweather");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("refreshes an older fallback quickly when the configured QWeather provider recovers", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z"));
    mockCache({ ...cachedForecast(), source: "open-meteo", sources: { daily: "open-meteo" } }, "2026-06-12T11:54Z");
    const result = await createWeatherService().getWeatherForecast(1, 31.23, 121.47);
    expect(result.source).toBe("qweather");
    expect(result.cached).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("does not reuse v7 forecasts after the v1 upgrade", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z"));
    mockCache({ ...cachedForecast(), cacheVersion: 2 }, "2026-06-12T11:59Z");
    expect((await createWeatherService().getWeatherForecast(1, 31.23, 121.47)).cached).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("rejects empty, nonnumeric and out-of-range coordinates without requesting a provider", async () => {
    for (const coordinates of [["", "117"], ["12abc", "117"], [91, 117], [36, 181]]) {
      await expect(createWeatherService().getWeatherForecast(1, ...coordinates)).rejects.toMatchObject({ status: 400 });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reuses the durable cache even for forced refresh inside three minutes", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z"));
    mockCache(cachedForecast(), "2026-06-12T11:59Z");
    const result = await createWeatherService().getWeatherForecast(1, 31.23, 121.47, true);
    expect(result.cached).toBe(true);
    expect(result.refreshRetryAfterSeconds).toBe(120);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("coalesces concurrent cache misses and prevents repeated forced or ordinary calls from refetching", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z"));
    fetchSpy.mockImplementation(async url => Response.json(url.includes("/weather/v1/current") ? mockQWeatherNow : url.includes("/weather/v1/daily") ? mockQWeatherDaily : mockQWeatherHourly));
    const service = createWeatherService();
    const results = await Promise.all(Array.from({ length: 20 }, () => service.getWeatherForecast(1, 31.231, 121.471, true)));
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(results.every(result => result.refreshRetryAfterSeconds === 180)).toBe(true);
    expect((await service.getWeatherForecast(1, 31.234, 121.474, true)).cached).toBe(true);
    await service.getWeatherForecast(1, 31.23, 121.47);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    vi.setSystemTime(new Date("2026-06-12T12:03Z"));
    await service.getWeatherForecast(1, 31.23, 121.47, true);
    expect(fetchSpy).toHaveBeenCalledTimes(6);
  });

  it("allows a forced refresh after the minimum while keeping the ordinary fifteen-minute cache", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z"));
    mockCache(cachedForecast(), "2026-06-12T11:54Z");
    expect((await createWeatherService().getWeatherForecast(1, 31.23, 121.47)).cached).toBe(true);
    expect((await createWeatherService().getWeatherForecast(1, 31.23, 121.47, true)).cached).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("backs off failed lookups, including ordinary requests that could otherwise bypass a disabled button", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z")); CONFIG.qweatherKey = "";
    fetchSpy.mockRejectedValue(new Error("offline"));
    const service = createWeatherService();
    await expect(service.getWeatherForecast(1, 31.23, 121.47, true)).rejects.toMatchObject({ retryAfterSeconds: 60 });
    await expect(service.getWeatherForecast(1, 31.23, 121.47)).rejects.toMatchObject({ status: 429, retryAfterSeconds: 60 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-06-12T12:01Z"));
    await expect(service.getWeatherForecast(1, 31.23, 121.47, true)).rejects.toThrow("offline");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("limits new-location query batches per account without charging cache hits to the budget", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z"));
    fetchSpy.mockImplementation(async url => Response.json(url.includes("/weather/v1/current") ? mockQWeatherNow : url.includes("/weather/v1/daily") ? mockQWeatherDaily : mockQWeatherHourly));
    const service = createWeatherService();
    for (let i = 0; i < 6; i++) await service.getWeatherForecast(1, 31 + i, 121, true);
    await service.getWeatherForecast(1, 36, 121, true);
    await expect(service.getWeatherForecast(1, 37, 121, true)).rejects.toMatchObject({ status: 429, retryAfterSeconds: 300 });
    expect(fetchSpy).toHaveBeenCalledTimes(18);
    await service.getWeatherForecast(2, 37, 121, true);
    expect(fetchSpy).toHaveBeenCalledTimes(21);
    vi.setSystemTime(new Date("2026-06-12T12:05Z"));
    await service.getWeatherForecast(1, 37, 121, true);
    expect(fetchSpy).toHaveBeenCalledTimes(24);
  });

  it("does not let the in-memory cooldown retain yesterday's forecast after local midnight", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T15:59Z"));
    fetchSpy.mockImplementation(async url => Response.json(url.includes("/weather/v1/current") ? mockQWeatherNow : url.includes("/weather/v1/daily") ? mockQWeatherDaily : mockQWeatherHourly));
    const service = createWeatherService();
    await service.getWeatherForecast(1, 31.23, 121.47, true);
    vi.setSystemTime(new Date("2026-06-12T16:01Z"));
    await service.getWeatherForecast(1, 31.23, 121.47);
    expect(fetchSpy).toHaveBeenCalledTimes(6);
    await expect(service.getWeatherForecast(1, 31.23, 121.47, true)).rejects.toMatchObject({ status: 429, retryAfterSeconds: 180 });
    expect(fetchSpy).toHaveBeenCalledTimes(6);
  });

  it("queries the provider again when location changes, even when returning to a recently visited grid", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z"));
    mockCache(cachedForecast(), "2026-06-12T11:59Z");
    const service = createWeatherService();
    await service.getWeatherForecast(1, 31.23, 121.47);
    await service.getWeatherForecast(1, 31.234, 121.474, true);
    expect(fetchSpy).toHaveBeenCalledTimes(0);
    await service.getWeatherForecast(1, 39.9, 116.4);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    await service.getWeatherForecast(1, 31.23, 121.47);
    expect(fetchSpy).toHaveBeenCalledTimes(6);
    await service.getWeatherForecast(1, 31.23, 121.47, true);
    expect(fetchSpy).toHaveBeenCalledTimes(6);
  });
});
