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
    const result=transformQWeatherToUnified({}, {}, { hourly: [null,"",undefined,"0","100","101","-1"].map(pop=>({fxTime:"2026-11-09T12:00+08:00",temp:"10",pop})) },36,117);
    expect(result.hourly.precipitation_probability).toEqual([null,null,null,0,100,null,null]);
  });
  it("keeps missing ultraviolet values unknown for clothing guidance", () => {
    const result = transformQWeatherToUnified({}, { daily: [null, "", undefined, "0", "6", "-1"].map(uvIndex => ({ fxDate: "2026-11-09", uvIndex })) }, {}, 36, 117);
    expect(result.daily.uv_index_max).toEqual([null, null, null, 0, 6, null]);
  });
  it("releases extra QWeather now, daily, and hourly fields without extra API calls", () => {
    const result = transformQWeatherToUnified(
      { now: { temp: "22", humidity: "58", feelsLike: "21", icon: "101", text: "多云", pressure: "1015", windSpeed: "14", wind360: "135", cloud: "45", dew: "13", vis: "16", precip: "0.2", windDir: "东南风", windScale: "3", obsTime: "2026-06-12T15:00+08:00" } },
      { daily: [{ fxDate: "2026-06-12", tempMax: "28", tempMin: "17", sunrise: "05:00", sunset: "19:00", moonrise: "20:10", moonset: "06:15", moonPhase: "盈凸月", iconDay: "100", textDay: "晴", iconNight: "305", textNight: "小雨", humidity: "62", pressure: "1014", vis: "20", cloud: "30", precip: "1.2", uvIndex: "7", windDirDay: "南风", windScaleDay: "3-4", windDirNight: "东南风", windScaleNight: "2" }] },
      { hourly: [{ fxTime: "2026-06-12T16:00+08:00", temp: "24", icon: "305", text: "小雨", pop: "75", precip: "0.8", humidity: "70", windDir: "南风", windScale: "3", windSpeed: "15", cloud: "80", dew: "18" }] },
      36.67,
      117
    );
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
    expect(result.daily.pressure).toEqual([1014]);
    expect(result.daily.visibility).toEqual([20]);
    expect(result.daily.precipitation_sum).toEqual([1.2]);
    expect(result.hourly.weather_text).toEqual(["小雨"]);
    expect(result.hourly.humidity).toEqual([70]);
    expect(result.hourly.wind_dir).toEqual(["南风"]);
    expect(result.hourly.wind_scale).toEqual(["3"]);
    expect(result.hourly.wind_speed).toEqual([15]);
    expect(result.hourly.precipitation).toEqual([0.8]);
  });
  let fetchSpy;
  let originalKey;

  beforeEach(() => {
    query.mockReset().mockResolvedValue([[]]);
    fetchSpy = vi.spyOn(globalThis, "fetch");
    originalKey = CONFIG.qweatherKey;
    CONFIG.qweatherKey = "test-key"; // 启用 QWeather 选项
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    CONFIG.qweatherKey = originalKey;
  });

  const mockQWeatherNow = {
    code: "200",
    now: {
      temp: "25",
      humidity: "60",
      feelsLike: "26",
      icon: "100",
      pressure: "1013",
      windSpeed: "15",
      vis: "10",
      precip: "0.0",
      windDir: "东北风",
      windScale: "3",
      obsTime: "2026-06-12T15:00+08:00"
    }
  };

  const mockQWeatherDaily = {
    code: "200",
    daily: [
      {
        fxDate: "2026-06-12",
        tempMax: "30",
        tempMin: "20",
        sunrise: "05:00",
        sunset: "19:00",
        iconDay: "100",
        precip: "0.0",
        uvIndex: "5",
        windDirDay: "东北风",
        windScaleDay: "3"
      }
    ]
  };

  const mockQWeatherHourly = {
    code: "200",
    hourly: Array.from({ length: 24 }, (_, i) => ({
      fxTime: `2026-06-12T${String(i).padStart(2, "0")}:00+08:00`,
      temp: "25",
      icon: "100",
      pop: "10"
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
      if (url.includes("/v7/weather/now")) {
        return Promise.resolve(new Response(JSON.stringify(mockQWeatherNow), { status: 200 }));
      }
      if (url.includes("/v7/weather/7d")) {
        return Promise.resolve(new Response(JSON.stringify(mockQWeatherDaily), { status: 200 }));
      }
      if (url.includes("/v7/weather/24h")) {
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
    // 共发起了 3 个并发请求
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("should retry on transient failures and succeed if a later attempt works", async () => {
    let qweatherAttempts = 0;
    fetchSpy.mockImplementation((url) => {
      if (url.includes("/v7/weather/")) {
        qweatherAttempts += 1;
        // 前 3 个并发请求（第 1 次尝试）返回 500 状态码
        if (qweatherAttempts <= 3) {
          return Promise.resolve(new Response("Internal Server Error", { status: 500 }));
        }
        // 后续并发请求（第 2 次尝试）返回成功报文
        if (url.includes("/v7/weather/now")) {
          return Promise.resolve(new Response(JSON.stringify(mockQWeatherNow), { status: 200 }));
        }
        if (url.includes("/v7/weather/7d")) {
          return Promise.resolve(new Response(JSON.stringify(mockQWeatherDaily), { status: 200 }));
        }
        if (url.includes("/v7/weather/24h")) {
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
      if (url.includes("/v7/weather/")) {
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
      if (url.includes("/weather/now")) return Response.json(mockQWeatherNow);
      if (url.includes("/weather/7d")) return Response.json(mockQWeatherDaily);
      if (url.includes("/weather/24h")) return new Response("Unavailable", { status: 503 });
      return Response.json(mockOpenMeteo);
    });
    const result = await createWeatherService().getWeatherForecast(31.23, 121.47, true);
    expect(result.source).toBe("mixed");
    expect(result.sources).toEqual({ current: "qweather", daily: "qweather", hourly: "open-meteo" });
    expect(result.daily.temperature_2m_max).toEqual([30]);
    expect(result.daily.temperature_2m_min).toEqual([20]);
    expect(fetchSpy.mock.calls.filter(([url]) => url.includes("/weather/7d"))).toHaveLength(1);
    expect(fetchSpy.mock.calls.filter(([url]) => url.includes("/weather/24h"))).toHaveLength(3);
    expect(result.cacheVersion).toBe(2);
  });

  it("identifies daily fallback separately when QWeather current observations still work", async () => {
    fetchSpy.mockImplementation(async url => {
      if (url.includes("/weather/now")) return Response.json(mockQWeatherNow);
      if (url.includes("/weather/24h")) return Response.json(mockQWeatherHourly);
      if (url.includes("/weather/7d")) return Response.json({ code: "200", daily: [{ tempMax: "10", tempMin: "20" }] });
      return Response.json(mockOpenMeteo);
    });
    const result = await createWeatherService().getWeatherForecast(31.23, 121.47, true);
    expect(result.sources).toEqual({ current: "qweather", daily: "open-meteo", hourly: "qweather" });
    expect(result.daily.temperature_2m_max).toEqual([28]);
    expect(result.daily.temperature_2m_min).toEqual([18]);
    expect(result.hourly.time).toHaveLength(24);
  });

  function mockCache(data, updatedAt) {
    query.mockImplementation(async sql => sql.startsWith("SELECT forecast_json") ? [[{ forecast_json: JSON.stringify(data), updated_at: updatedAt }]] : [[]]);
    fetchSpy.mockImplementation(async url => Response.json(url.includes("/weather/now") ? mockQWeatherNow : url.includes("/weather/7d") ? mockQWeatherDaily : mockQWeatherHourly));
  }

  const cachedForecast = () => ({ ...structuredClone(mockOpenMeteo), source: "qweather", sources: { daily: "qweather" }, cacheVersion: 2 });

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

  it("does not reuse forecasts produced by the old all-or-nothing fallback path", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-12T12:00Z"));
    mockCache({ ...cachedForecast(), cacheVersion: undefined }, "2026-06-12T11:59Z");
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
    fetchSpy.mockImplementation(async url => Response.json(url.includes("/weather/now") ? mockQWeatherNow : url.includes("/weather/7d") ? mockQWeatherDaily : mockQWeatherHourly));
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
    fetchSpy.mockImplementation(async url => Response.json(url.includes("/weather/now") ? mockQWeatherNow : url.includes("/weather/7d") ? mockQWeatherDaily : mockQWeatherHourly));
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
    fetchSpy.mockImplementation(async url => Response.json(url.includes("/weather/now") ? mockQWeatherNow : url.includes("/weather/7d") ? mockQWeatherDaily : mockQWeatherHourly));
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
