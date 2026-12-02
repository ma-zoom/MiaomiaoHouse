import { getPool } from "./db.js";
import { CONFIG } from "./config.js";
import { weatherDateAt } from "../../shared/weatherComparison.mjs";
import { weatherGridKey, WEATHER_REFRESH_COOLDOWN_MS, WEATHER_RETRY_COOLDOWN_MS, WEATHER_QUERY_WINDOW_MS, WEATHER_QUERY_WINDOW_LIMIT } from "../../shared/weatherRefreshPolicy.mjs";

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
      throw new Error(`上游天气服务返回异常状态: ${response.status} - 响应体: ${bodyText}`);
    }

    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

// 和风天气 Icon 代码 -> WMO 天气代码映射
function qweatherIconToWmoCode(iconStr) {
  const icon = parseInt(iconStr, 10);
  
  // 晴
  if (icon === 100 || icon === 150) return 0;
  // 晴间多云 / 多云
  if (icon === 101 || icon === 102 || icon === 103 || icon === 151 || icon === 152 || icon === 153) return 2;
  // 阴
  if (icon === 104) return 3;
  
  // 雨
  if (icon === 300 || icon === 305 || icon === 309 || icon === 314 || icon === 350 || icon === 399) return 61; // 小雨
  if (icon === 301 || icon === 306 || icon === 315 || icon === 351) return 63; // 中雨
  if (icon === 307 || icon === 308 || icon === 310 || icon === 311 || icon === 312 || icon === 316 || icon === 317 || icon === 318 || icon === 380 || icon === 381 || icon === 382) return 65; // 大雨
  
  // 雪
  if (icon === 400 || icon === 405 || icon === 408 || icon === 412 || icon === 456 || icon === 499) return 71; // 小雪
  if (icon === 401 || icon === 407 || icon === 409 || icon === 457) return 73; // 中雪
  if (icon === 402 || icon === 403 || icon === 410) return 75; // 大雪
  
  // 雷阵雨
  if (icon === 302 || icon === 303 || icon === 304) return 95;
  // 雾/霾
  if (icon >= 500 && icon <= 515) return 45;
  
  return 2; // 默认多云
}

function parseUtcOffsetSeconds(value) {
  const text = String(value || "");
  if (/[zZ]$/.test(text)) {
    return 0;
  }

  const match = text.match(/([+-])(\d{2}):(\d{2})$/);
  if (!match) {
    return null;
  }

  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3])) * 60;
}

function getMinutesAtUtcOffset(date, offsetSeconds) {
  const shiftedDate = new Date(date.getTime() + offsetSeconds * 1000);
  return shiftedDate.getUTCHours() * 60 + shiftedDate.getUTCMinutes();
}

function timeTextToMinutes(value) {
  const match = String(value || "").match(/(?:T|^)(\d{1,2}):(\d{2})/);
  if (!match) {
    return null;
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : null;
}

function optionalNumber(value, { min = -Infinity, max = Infinity, integer = false } = {}) {
  if (!["number", "string"].includes(typeof value) || !String(value).trim()) return null;
  const num = integer ? Number.parseInt(String(value), 10) : Number(value);
  return Number.isFinite(num) && num >= min && num <= max ? num : null;
}

// 统一包装和风天气返回至前端标准的 Open-Meteo 结构
export function transformQWeatherToUnified(nowData, dailyData, hourlyData, lat, lon) {
  const now = nowData.now || {};
  const dailyList = dailyData.daily || [];
  const hourlyList = (hourlyData && hourlyData.hourly) || [];
  
  const todayDaily = dailyList[0] || {};
  const sunriseStr = todayDaily.sunrise || "06:00";
  const sunsetStr = todayDaily.sunset || "18:00";
  const utcOffsetSeconds = parseUtcOffsetSeconds(now.obsTime)
    ?? parseUtcOffsetSeconds(hourlyList[0]?.fxTime)
    ?? 0;
  const nowMinutes = getMinutesAtUtcOffset(new Date(), utcOffsetSeconds);
  const sunriseMinutes = timeTextToMinutes(sunriseStr);
  const sunsetMinutes = timeTextToMinutes(sunsetStr);
  const isDay = sunriseMinutes !== null && sunsetMinutes !== null
    && nowMinutes >= sunriseMinutes && nowMinutes < sunsetMinutes ? 1 : 0;
  
  const current = {
    temperature_2m: parseFloat(now.temp),
    relative_humidity_2m: parseInt(now.humidity),
    apparent_temperature: parseFloat(now.feelsLike),
    is_day: isDay,
    weather_code: qweatherIconToWmoCode(now.icon),
    weather_text: typeof now.text === "string" ? now.text.trim() : "",
    qweather_icon: now.icon != null ? String(now.icon).trim() : "",
    pressure_msl: parseFloat(now.pressure),
    wind_speed_10m: parseFloat(now.windSpeed),
    wind_direction_10m: optionalNumber(now.wind360, { min: 0, max: 360 }),
    visibility: parseFloat(now.vis || "0"),
    precipitation: parseFloat(now.precip || "0"),
    cloud_cover: optionalNumber(now.cloud, { min: 0, max: 100 }),
    dew_point: optionalNumber(now.dew, { min: -100, max: 70 }),
    wind_dir: now.windDir || "",
    wind_scale: now.windScale || "",
    obs_time: now.obsTime || ""
  };
  
  const daily = {
    time: [],
    weather_code: [],
    weather_code_night: [],
    weather_text_day: [],
    weather_text_night: [],
    qweather_icon_day: [],
    qweather_icon_night: [],
    temperature_2m_max: [],
    temperature_2m_min: [],
    sunrise: [],
    sunset: [],
    moonrise: [],
    moonset: [],
    moon_phase: [],
    precipitation_sum: [],
    precipitation_probability_max: [],
    uv_index_max: [],
    humidity: [],
    pressure: [],
    visibility: [],
    cloud_cover: [],
    wind_dir_day: [],
    wind_scale_day: [],
    wind_dir_night: [],
    wind_scale_night: []
  };
  
  dailyList.forEach((d) => {
    daily.time.push(d.fxDate);
    daily.weather_code.push(qweatherIconToWmoCode(d.iconDay));
    daily.weather_code_night.push(qweatherIconToWmoCode(d.iconNight || d.iconDay));
    daily.weather_text_day.push(typeof d.textDay === "string" ? d.textDay.trim() : "");
    daily.weather_text_night.push(typeof d.textNight === "string" ? d.textNight.trim() : "");
    daily.qweather_icon_day.push(d.iconDay != null ? String(d.iconDay).trim() : "");
    daily.qweather_icon_night.push(d.iconNight != null ? String(d.iconNight).trim() : "");
    daily.temperature_2m_max.push(parseFloat(d.tempMax));
    daily.temperature_2m_min.push(parseFloat(d.tempMin));
    daily.sunrise.push(`${d.fxDate}T${d.sunrise}`);
    daily.sunset.push(`${d.fxDate}T${d.sunset}`);
    daily.moonrise.push(typeof d.moonrise === "string" ? d.moonrise.trim() : "");
    daily.moonset.push(typeof d.moonset === "string" ? d.moonset.trim() : "");
    daily.moon_phase.push(typeof d.moonPhase === "string" ? d.moonPhase.trim() : "");
    const precipVal = parseFloat(d.precip || "0");
    daily.precipitation_sum.push(optionalNumber(d.precip, { min: 0 }));
    const precipProb = precipVal > 0 ? (precipVal >= 5 ? 85 : 60) : 0;
    daily.precipitation_probability_max.push(precipProb);
    const uv = typeof d.uvIndex === "number" || (typeof d.uvIndex === "string" && d.uvIndex.trim()) ? Number(d.uvIndex) : NaN;
    daily.uv_index_max.push(Number.isFinite(uv) && uv >= 0 ? uv : null);
    daily.humidity.push(optionalNumber(d.humidity, { min: 0, max: 100 }));
    daily.pressure.push(optionalNumber(d.pressure, { min: 500, max: 1200 }));
    daily.visibility.push(optionalNumber(d.vis, { min: 0 }));
    daily.cloud_cover.push(optionalNumber(d.cloud, { min: 0, max: 100 }));
    daily.wind_dir_day.push(d.windDirDay || "");
    daily.wind_scale_day.push(d.windScaleDay || "");
    daily.wind_dir_night.push(d.windDirNight || "");
    daily.wind_scale_night.push(d.windScaleNight || "");
  });

  const hourly = {
    time: [],
    temperature_2m: [],
    weather_code: [],
    weather_text: [],
    qweather_icon: [],
    precipitation_probability: [],
    precipitation: [],
    humidity: [],
    wind_dir: [],
    wind_scale: [],
    wind_speed: [],
    cloud_cover: [],
    dew_point: []
  };

  hourlyList.forEach((h) => {
    hourly.time.push(h.fxTime);
    hourly.temperature_2m.push(parseFloat(h.temp));
    hourly.weather_code.push(qweatherIconToWmoCode(h.icon));
    hourly.weather_text.push(typeof h.text === "string" ? h.text.trim() : "");
    hourly.qweather_icon.push(h.icon != null ? String(h.icon).trim() : "");
    const probability = typeof h.pop === "number" || (typeof h.pop === "string" && h.pop.trim()) ? Number(h.pop) : NaN;
    hourly.precipitation_probability.push(Number.isFinite(probability) && probability >= 0 && probability <= 100 ? probability : null);
    hourly.precipitation.push(optionalNumber(h.precip, { min: 0 }));
    hourly.humidity.push(optionalNumber(h.humidity, { min: 0, max: 100 }));
    hourly.wind_dir.push(h.windDir || "");
    hourly.wind_scale.push(h.windScale || "");
    hourly.wind_speed.push(optionalNumber(h.windSpeed, { min: 0 }));
    hourly.cloud_cover.push(optionalNumber(h.cloud, { min: 0, max: 100 }));
    hourly.dew_point.push(optionalNumber(h.dew, { min: -100, max: 70 }));
  });
  
  return {
    latitude: parseFloat(lat),
    longitude: parseFloat(lon),
    utc_offset_seconds: utcOffsetSeconds,
    current,
    daily,
    hourly
  };
}

export function createWeatherService() {
  const forecastFlights = new Map(), recentForecasts = new Map(), retryDeadlines = new Map(), queryWindows = new Map();
  const activeForecastGrids = new Map();

  function withRefreshPolicy(data, refreshedAt, cached = data.cached) {
    const refreshAfter = refreshedAt + WEATHER_REFRESH_COOLDOWN_MS;
    return { ...data, cached, refreshAfter: new Date(refreshAfter).toISOString(), refreshRetryAfterSeconds: Math.max(0, Math.ceil((refreshAfter - Date.now()) / 1000)) };
  }

  function sameForecastDate(data) {
    return data.cacheVersion === 2 && data.daily?.time?.[0] === weatherDateAt(new Date(), data.timezone, data.utc_offset_seconds);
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
            const ttl = force || (CONFIG.qweatherKey && dailySource !== "qweather") ? WEATHER_REFRESH_COOLDOWN_MS : FORECAST_TTL_MS;
            if (data.cacheVersion === 2 && data.daily?.time?.[0] === today && age < ttl) return withRefreshPolicy(data, new Date(cached.updated_at).getTime(), true);

          } catch (e) {
            console.error("解析天气预测缓存失败，重新获取:", e);
          }
        }
      }

      reserveQuery(userId);
      // Keep successful QWeather parts when an unrelated endpoint fails.
      const qweather = {};
      if (CONFIG.qweatherKey) {
        const location = `${roundedLon},${roundedLat}`;
        const paths = { now: "now", daily: "7d", hourly: "24h" };
        const valid = {
          now: data => Number.isFinite(Number.parseFloat(data.now?.temp)),
          daily: data => Array.isArray(data.daily) && data.daily.length > 0 && data.daily.every(day => Number.isFinite(Number.parseFloat(day.tempMin)) && Number.isFinite(Number.parseFloat(day.tempMax)) && Number(day.tempMin) <= Number(day.tempMax)),
          hourly: data => Array.isArray(data.hourly) && data.hourly.length > 0 && data.hourly.every(hour => Number.isFinite(Number.parseFloat(hour.temp)))
        };
        for (let attempt = 1; attempt <= 3; attempt++) {
          const missing = Object.keys(paths).filter(part => !qweather[part]);
          await Promise.allSettled(missing.map(async part => {
            const url = `https://${CONFIG.qweatherHost}/v7/weather/${paths[part]}?location=${location}&unit=m&lang=zh`;
            const response = await fetchWithTimeout(url, { headers: { "X-QW-Api-Key": CONFIG.qweatherKey } }, 4000);
            const data = await response.json();
            if (String(data.code) !== "200" || !valid[part](data)) throw new Error("和风天气数据暂不可用");
            qweather[part] = data;
          }));
          if (qweather.now && qweather.daily && qweather.hourly) {
            const unifiedData = transformQWeatherToUnified(qweather.now, qweather.daily, qweather.hourly, roundedLat, roundedLon);
            Object.assign(unifiedData, {
              source: "qweather", sources: { current: "qweather", daily: "qweather", hourly: "qweather" }, cacheVersion: 2,
              fetchedAt: new Date().toISOString(), forecastUpdatedAt: qweather.daily.updateTime || null,
              observationUpdatedAt: qweather.now.updateTime || null
            });
            await pool.query(
              `INSERT INTO weather_forecast_cache (user_id, lat_lon_key, forecast_json) VALUES (?, ?, ?)
               ON DUPLICATE KEY UPDATE forecast_json = VALUES(forecast_json), updated_at = CURRENT_TIMESTAMP(3)`,
              [userId, latLonKey, JSON.stringify(unifiedData)]
            );
            return { ...unifiedData, cached: false };
          }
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
        const partial = transformQWeatherToUnified(qweather.now || {}, qweather.daily || {}, qweather.hourly || {}, roundedLat, roundedLon);
        if (qweather.now) { data.current = partial.current; sources.current = "qweather"; data.utc_offset_seconds = partial.utc_offset_seconds; }
        if (qweather.daily) { data.daily = partial.daily; sources.daily = "qweather"; }
        if (qweather.hourly) { data.hourly = partial.hourly; sources.hourly = "qweather"; }
      }
      Object.assign(data, {
        source: new Set(Object.values(sources)).size === 1 ? sources.daily : "mixed", sources, cacheVersion: 2,
        fetchedAt: new Date().toISOString(), forecastUpdatedAt: qweather.daily?.updateTime || null,
        observationUpdatedAt: qweather.now?.updateTime || null,
        fallbackReason: CONFIG.qweatherKey ? "qweather_partial_unavailable" : "qweather_not_configured"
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
    getWeatherForecast
  };
}

