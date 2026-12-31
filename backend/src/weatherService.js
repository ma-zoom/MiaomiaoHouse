import { getPool } from "./db.js";
import { CONFIG } from "./config.js";
import { weatherDateAt } from "../../shared/weatherComparison.mjs";
import { FORECAST_CACHE_VERSION, weatherGridKey, WEATHER_REFRESH_COOLDOWN_MS, WEATHER_RETRY_COOLDOWN_MS, WEATHER_QUERY_WINDOW_MS, WEATHER_QUERY_WINDOW_LIMIT } from "../../shared/weatherRefreshPolicy.mjs";
import { forecastUrl, transformQWeatherToUnified, validForecast } from "./qweatherForecast.js";

export { transformQWeatherToUnified };

const GEOCODING_TTL_MS = 24 * 60 * 60 * 1000; // 24小时
const FORECAST_TTL_MS = 15 * 60 * 1000; // 15分钟
const DEFAULT_TIMEOUT_MS = 10000; // 10秒超时

let dbInitialized = false;
let dbInitializingPromise = null;

// 确保缓存表存在 (自愈功能)
async function ensureTablesExist() {
  if (dbInitialized) return;
  if (dbInitializingPromise) return dbInitializingPromise;

  dbInitializingPromise = (async () => {
    const pool = getPool();
    
    // 创建 geocoding 缓存表
    await pool.query(`
      CREATE TABLE IF NOT EXISTS weather_geocoding_cache (
        user_id BIGINT UNSIGNED NOT NULL,
        query_name VARCHAR(100) NOT NULL,
        results_json TEXT NOT NULL,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, query_name),
        INDEX idx_weather_geocoding_cache_user (user_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    // 创建 forecast 缓存表
    await pool.query(`
      CREATE TABLE IF NOT EXISTS weather_forecast_cache (
        user_id BIGINT UNSIGNED NOT NULL,
        lat_lon_key VARCHAR(50) NOT NULL,
        forecast_json TEXT NOT NULL,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, lat_lon_key),
        INDEX idx_weather_forecast_cache_user (user_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    dbInitialized = true;
    dbInitializingPromise = null;
    console.log("Weather cache tables ensured in MySQL.");
  })();

  return dbInitializingPromise;
}

// 带有超时的 fetch
async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        Accept: "application/json",
        "User-Agent": "Ma-Light-App/0.1",
        ...(options.headers || {})
      },
      signal: controller.signal
    });

    if (!response.ok) {
      let bodyText = "";
      try {
        bodyText = await response.text();
      } catch (e) {
        bodyText = "(无法读取响应体)";
      }
      throw Object.assign(new Error(`上游天气服务返回异常状态: ${response.status} - 响应体: ${bodyText}`), { upstreamStatus: response.status });
    }

    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

// 日预报里的日出日落是天气地点的当地时间。只采用对应日期，跨天可沿用多日预报。
function daylightForToday(data) {
  const daily = data?.daily;
  if (!Array.isArray(daily?.time)) return null;
  const offset = Number.isFinite(data.utc_offset_seconds) ? data.utc_offset_seconds : 8 * 3600;
  const date = weatherDateAt(new Date(), data.timezone, offset);
  const index = daily.time.indexOf(date);
  if (index < 0) return null;

  // Open-Meteo 可提供时区名，换夏令时的那天，日出和午夜可能使用不同的偏移量。
  function instant(local) {
    const wall = Date.parse(local + "Z");
    let time = wall - offset * 1000;
    if (data.timezone) {
      try {
        const zone = new Intl.DateTimeFormat("en-GB", { timeZone: data.timezone, timeZoneName: "longOffset" });
        const name = zone.formatToParts(time).find(part => part.type === "timeZoneName").value;
        if (name === "GMT") return wall;
        if (/^GMT[+-]\d{2}:\d{2}$/.test(name)) time = Date.parse(local + name.slice(3));
      } catch { /* 沿用预报提供的 UTC 偏移。 */ }
    }
    return time;
  }

  function clock(value) {
    const match = /^(?:(\d{4}-\d{2}-\d{2})T)?([01]\d|2[0-3]):([0-5]\d)(?:[:+Z-]|$)/.exec(value);
    if (!match || (match[1] && match[1] !== date)) return null;
    return instant(date + "T" + match[2] + ":" + match[3]);
  }
  const sunrise = clock(daily.sunrise?.[index]);
  const sunset = clock(daily.sunset?.[index]);
  const expiresAt = instant(date + "T24:00");
  if (sunrise !== null && sunset !== null && sunrise < sunset) return { sunrise, sunset, expiresAt };
  // 当地缺少有效日照时间时，与天气预报页一致。
  return { sunrise: instant(date + "T06:00"), sunset: instant(date + "T19:00"), expiresAt };
}

export function createWeatherService() {
  const forecastFlights = new Map(), recentForecasts = new Map(), retryDeadlines = new Map(), queryWindows = new Map();
  const activeForecastGrids = new Map();

  function withRefreshPolicy(data, refreshedAt, cached = data.cached) {
    const refreshAfter = refreshedAt + WEATHER_REFRESH_COOLDOWN_MS;
    return { ...data, cached, refreshAfter: new Date(refreshAfter).toISOString(), refreshRetryAfterSeconds: Math.max(0, Math.ceil((refreshAfter - Date.now()) / 1000)) };
  }

  function sameForecastDate(data) {
    return data.cacheVersion === FORECAST_CACHE_VERSION && data.daily?.time?.[0] === weatherDateAt(new Date(), data.timezone, data.utc_offset_seconds);
  }

  function limitedError(retryAfterSeconds) {
    return Object.assign(new Error("天气查询较频繁，请稍后再刷新。"), { status: 429, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterSeconds)) });
  }

  function reserveQuery(userId) {
    const now = Date.now();
    for (const [key, times] of queryWindows) if (times.at(-1) <= now - WEATHER_QUERY_WINDOW_MS) queryWindows.delete(key);
    const times = (queryWindows.get(userId) || []).filter(at => at > now - WEATHER_QUERY_WINDOW_MS);
    if (times.length >= WEATHER_QUERY_WINDOW_LIMIT) throw limitedError((times[0] + WEATHER_QUERY_WINDOW_MS - now) / 1000);
    times.push(now); queryWindows.set(userId, times);
  }

  // Coalesce before the asynchronous cache read, including requests from other tabs.
  async function getWeatherForecast(userId, latitude, longitude, force = false) {
    if (longitude === undefined || typeof longitude === "boolean") {
      force = typeof longitude === "boolean" ? longitude : false;
      longitude = latitude; latitude = userId; userId = 1;
    }
    const grid = weatherGridKey(latitude, longitude);
    if (!grid) throw Object.assign(new Error("无效的经纬度参数"), { status: 400 });
    const key = `${userId}:${grid}`, now = Date.now();
    const previousGrid = activeForecastGrids.get(userId);
    const locationChanged = !!previousGrid && previousGrid !== grid;
    if (activeForecastGrids.size >= 2048 && !activeForecastGrids.has(userId)) activeForecastGrids.delete(activeForecastGrids.keys().next().value);
    activeForecastGrids.set(userId, grid);
    for (const [entryKey, entry] of recentForecasts) if (entry.until <= now) recentForecasts.delete(entryKey);
    for (const [entryKey, until] of retryDeadlines) if (until <= now) retryDeadlines.delete(entryKey);
    const recent = recentForecasts.get(key);
    if (!locationChanged && recent && sameForecastDate(recent.data)) return withRefreshPolicy(recent.data, recent.until - WEATHER_REFRESH_COOLDOWN_MS, true);
    // Allow one rollover refresh, but do not keep paying if the provider still returns yesterday.
    if (!locationChanged && recent && recent.fetchedDate === weatherDateAt(new Date(), recent.data.timezone, recent.data.utc_offset_seconds)) throw limitedError((recent.until - now) / 1000);
    if (forecastFlights.has(key)) return forecastFlights.get(key);
    if (retryDeadlines.has(key)) throw limitedError((retryDeadlines.get(key) - now) / 1000);

    const promise = (async () => {
      try {
        const data = await loadWeatherForecast(userId, latitude, longitude, force, locationChanged);
        const response = data.refreshAfter ? data : withRefreshPolicy(data, Date.now());
        const until = Date.parse(response.refreshAfter);
        if (until > Date.now()) {
          if (recentForecasts.size >= 512) recentForecasts.delete(recentForecasts.keys().next().value);
          recentForecasts.set(key, { data: response, until, fetchedDate: weatherDateAt(new Date(), response.timezone, response.utc_offset_seconds) });
        }
        return response;
      } catch (error) {
        const retryAfterSeconds = error.retryAfterSeconds || WEATHER_RETRY_COOLDOWN_MS / 1000;
        if (retryDeadlines.size >= 2048) retryDeadlines.delete(retryDeadlines.keys().next().value);
        retryDeadlines.set(key, Date.now() + retryAfterSeconds * 1000);
        throw Object.assign(error, { retryAfterSeconds });
      } finally { forecastFlights.delete(key); }
    })();
    forecastFlights.set(key, promise);
    return promise;
  }

  async function getDaylight(userId, latitude, longitude) {
    const active = activeForecastGrids.get(userId);
    if (active) {
      const times = daylightForToday(recentForecasts.get(userId + ":" + active)?.data);
      if (times) return times;
    }

    // 自动定位和搜索城市只保存在浏览器。服务重启后从该账号最近的预报恢复地点。
    await ensureTablesExist();
    const [rows] = await getPool().query(
      "SELECT lat_lon_key, forecast_json FROM weather_forecast_cache WHERE user_id = ?" +
      (active ? " AND lat_lon_key = ?" : " ORDER BY updated_at DESC") + " LIMIT 1",
      active ? [userId, active] : [userId]
    );
    const cached = rows[0];
    if (cached) {
      try {
        const times = daylightForToday(JSON.parse(cached.forecast_json));
        if (times) return times;
      } catch { /* 缓存损坏时交给原预报服务恢复。 */ }
    }

    // 无当日预报才走天气页的常规查询，沿用并发合并、限频和默认城市济南。
    const [cachedLat, cachedLon] = (cached?.lat_lon_key || "").split(",");
    const grid = active || weatherGridKey(cachedLat, cachedLon) || weatherGridKey(latitude, longitude) || "36.67,117.00";
    const [lat, lon] = grid.split(",");
    return daylightForToday(await getWeatherForecast(userId, lat, lon));
  }

  // 搜索城市
  async function searchCities(userId, name) {
    if (name === undefined) {
      name = userId;
      userId = 1;
    }

    await ensureTablesExist();
    const cleanName = String(name || "").trim().toLowerCase();
    if (!cleanName) {
      return { results: [] };
    }

    const pool = getPool();
    const now = Date.now();

    try {
      // 1. 查询数据库缓存
      const [rows] = await pool.query(
        "SELECT results_json, updated_at FROM weather_geocoding_cache WHERE user_id = ? AND query_name = ?",
        [userId, cleanName]
      );

      if (rows.length > 0) {
        const cached = rows[0];
        const age = now - new Date(cached.updated_at).getTime();
        if (age < GEOCODING_TTL_MS) {
          try {
            const data = JSON.parse(cached.results_json);
            return { ...data, cached: true };
          } catch (e) {
            console.error("解析 Geocoding 缓存失败，重新获取:", e);
          }
        }
      }

      // 2. 缓存不存在或已过期，请求 Open-Meteo Geocoding API
      console.log(`Fetching geocoding API for city: "${cleanName}"`);
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanName)}&count=10&language=zh&format=json`;
      const response = await fetchWithTimeout(url);
      const data = await response.json();

      // 3. 写入数据库缓存
      const resultsJson = JSON.stringify(data);
      await pool.query(
        `INSERT INTO weather_geocoding_cache (user_id, query_name, results_json)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE results_json = VALUES(results_json), updated_at = CURRENT_TIMESTAMP(3)`,
        [userId, cleanName, resultsJson]
      );

      return { ...data, cached: false };
    } catch (error) {
      console.error("Geocoding service error:", error);
      throw error;
    }
  }

  // 获取天气预测 (双引擎混合策略：QWeather优先，Open-Meteo兜底)
  async function loadWeatherForecast(userId, latitude, longitude, force = false, locationChanged = false) {
    if (longitude === undefined || typeof longitude === "boolean") {
      force = typeof longitude === "boolean" ? longitude : false;
      longitude = latitude;
      latitude = userId;
      userId = 1;
    }

    await ensureTablesExist();
    const lat = Number(latitude);
    const lon = Number(longitude);

    if (![latitude, longitude].every(value => ["string", "number"].includes(typeof value) && String(value).trim()) || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw Object.assign(new Error("无效的经纬度参数"), { status: 400 });
    }

    // 将经纬度四舍五入保留 2 位小数 (约 1.1km 精度)，作为缓存 Key
    const latLonKey = weatherGridKey(lat, lon);
    const [roundedLat, roundedLon] = latLonKey.split(",");

    const pool = getPool();
    const now = Date.now();

    try {
      // 1. 查询数据库缓存
      const [rows] = await pool.query(
        "SELECT forecast_json, updated_at FROM weather_forecast_cache WHERE user_id = ? AND lat_lon_key = ?",
        [userId, latLonKey]
      );

      if (!locationChanged && rows.length > 0) {
        const cached = rows[0];
        const age = now - new Date(cached.updated_at).getTime();
        if (age >= 0 && age < FORECAST_TTL_MS) {
          try {
            const data = JSON.parse(cached.forecast_json);
            const today = weatherDateAt(new Date(), data.timezone, data.utc_offset_seconds);
            const dailySource = data.sources?.daily || data.source;
            const ttl = force || (CONFIG.qweatherKey && CONFIG.qweatherHost && dailySource !== "qweather") ? WEATHER_REFRESH_COOLDOWN_MS : FORECAST_TTL_MS;
            if (data.cacheVersion === FORECAST_CACHE_VERSION && data.daily?.time?.[0] === today && age < ttl) return withRefreshPolicy(data, new Date(cached.updated_at).getTime(), true);

          } catch (e) {
            console.error("解析天气预测缓存失败，重新获取:", e);
          }
        }
      }

      reserveQuery(userId);
      // Keep successful QWeather parts when an unrelated endpoint fails.
      const qweather = {};
      if (CONFIG.qweatherKey && CONFIG.qweatherHost) {
        const pending = new Set(["current", "daily", "hourly"]);
        for (let attempt = 1; attempt <= 3; attempt++) {
          await Promise.all([...pending].map(async part => {
            try {
              const url = forecastUrl(CONFIG.qweatherHost, part, roundedLat, roundedLon);
              const response = await fetchWithTimeout(url.toString(), { headers: { "X-QW-Api-Key": CONFIG.qweatherKey } }, 4000);
              const data = await response.json();
              if (!validForecast(part, data)) return;
              qweather[part] = data;
              pending.delete(part);
            } catch (err) {
              // 认证、权限或限流错误在本批次内不重试。
              if (err.upstreamStatus >= 400 && err.upstreamStatus < 500 && err.upstreamStatus !== 408) pending.delete(part);
            }
          }));
          if (qweather.current && qweather.daily && qweather.hourly) {
            const unifiedData = transformQWeatherToUnified(qweather.current, qweather.daily, qweather.hourly, roundedLat, roundedLon);
            Object.assign(unifiedData, {
              source: "qweather", sources: { current: "qweather", daily: "qweather", hourly: "qweather" }, cacheVersion: FORECAST_CACHE_VERSION,
              fetchedAt: new Date().toISOString(), forecastUpdatedAt: null,
              observationUpdatedAt: qweather.current.validTime
            });
            await pool.query(
              `INSERT INTO weather_forecast_cache (user_id, lat_lon_key, forecast_json) VALUES (?, ?, ?)
               ON DUPLICATE KEY UPDATE forecast_json = VALUES(forecast_json), updated_at = CURRENT_TIMESTAMP(3)`,
              [userId, latLonKey, JSON.stringify(unifiedData)]
            );
            return { ...unifiedData, cached: false };
          }
          if (!pending.size) break;
          if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 300 * attempt));
        }
      }

      // 3. 回退降级：请求 Open-Meteo Forecast API
      console.log(`Fetching Open-Meteo weather forecast for coords: ${latLonKey}`);
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${roundedLat}&longitude=${roundedLon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,pressure_msl,wind_speed_10m,visibility&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max&hourly=temperature_2m,weather_code,precipitation_probability&timezone=auto`;
      
      const response = await fetchWithTimeout(url, {}, 6000);
      const data = await response.json();
      const sources = { current: "open-meteo", daily: "open-meteo", hourly: "open-meteo" };
      if (Object.keys(qweather).length) {
        const partial = transformQWeatherToUnified(qweather.current || {}, qweather.daily || {}, qweather.hourly || {}, roundedLat, roundedLon);
        data.attributions = partial.attributions;
        if (qweather.current) {
          // 缺少日出日落时沿用备用源的昼夜标记，避免首页使用固定时间判断。
          if (!qweather.daily && [0, 1].includes(data.current?.is_day)) partial.current.is_day = data.current.is_day;
          data.current = partial.current;
          sources.current = "qweather";
          data.utc_offset_seconds = partial.utc_offset_seconds;
        }
        if (qweather.daily) { data.daily = partial.daily; sources.daily = "qweather"; }
        if (qweather.hourly) { data.hourly = partial.hourly; sources.hourly = "qweather"; }
      }
      Object.assign(data, {
        source: new Set(Object.values(sources)).size === 1 ? sources.daily : "mixed", sources, cacheVersion: FORECAST_CACHE_VERSION,
        fetchedAt: new Date().toISOString(), forecastUpdatedAt: null,
        observationUpdatedAt: qweather.current?.validTime || null,
        fallbackReason: CONFIG.qweatherKey && CONFIG.qweatherHost ? "qweather_partial_unavailable" : "qweather_not_configured"
      });
      // Preserve the requested coordinates; fallback models can return a nearby grid centre.
      data.latitude = Number(roundedLat);
      data.longitude = Number(roundedLon);

      // 截取从当前小时开始的 24 小时预报
      if (sources.hourly === "open-meteo" && data.hourly && data.hourly.time) {
        let startIndex = 0;
        try {
          const utcOffsetSeconds = Number.isFinite(data.utc_offset_seconds) ? data.utc_offset_seconds : 0;
          const locationTime = new Date(Date.now() + utcOffsetSeconds * 1000);
          const year = locationTime.getUTCFullYear();
          const month = String(locationTime.getUTCMonth() + 1).padStart(2, '0');
          const day = String(locationTime.getUTCDate()).padStart(2, '0');
          const hour = String(locationTime.getUTCHours()).padStart(2, '0');
          const prefix = `${year}-${month}-${day}T${hour}`; // 例如 "2026-06-12T15"
          
          const idx = data.hourly.time.findIndex(t => t.startsWith(prefix));
          if (idx !== -1) {
            startIndex = idx;
          } else {
            startIndex = locationTime.getUTCHours(); // 兜底：如果是今天，当前小时数即为索引
          }
        } catch (e) {
          console.error("计算 Open-Meteo 逐小时起始索引失败:", e);
        }
        
        startIndex = Math.max(0, Math.min(startIndex, data.hourly.time.length - 24));

        data.hourly = {
          time: data.hourly.time.slice(startIndex, startIndex + 24),
          temperature_2m: data.hourly.temperature_2m.slice(startIndex, startIndex + 24),
          weather_code: data.hourly.weather_code.slice(startIndex, startIndex + 24),
          precipitation_probability: data.hourly.precipitation_probability 
            ? data.hourly.precipitation_probability.slice(startIndex, startIndex + 24) 
            : Array(24).fill(null)
        };
      }

      // 写入数据库缓存
      const forecastJson = JSON.stringify(data);
      await pool.query(
        `INSERT INTO weather_forecast_cache (user_id, lat_lon_key, forecast_json)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE forecast_json = VALUES(forecast_json), updated_at = CURRENT_TIMESTAMP(3)`,
        [userId, latLonKey, forecastJson]
      );

      return { ...data, cached: false };
    } catch (error) {
      console.error("Weather forecast service error:", error);
      throw error;
    }
  }

  return {
    searchCities,
    getDaylight,
    getWeatherForecast
  };
}

