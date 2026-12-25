import { createWeatherLocationService } from "./weatherLocationService.js";
import { dailyTemperatures, forecastUrl } from "./qweatherForecast.js";
import { CONFIG } from "./config.js";
import { getPool } from "./db.js";
import { normalizeWeatherDay, shiftWeatherDate, weatherDateAt } from "../../shared/weatherComparison.mjs";

const MINUTE = 60_000;
const error = reason => Object.assign(new Error(reason), { reason });
const unavailable = reason => ({ status: "unavailable", reason });

export function createWeatherComparisonService({ config = CONFIG, pool = getPool, request = (...args) => fetch(...args), now = () => new Date(), locationService } = {}) {
  const locations = locationService || createWeatherLocationService({ config, request });
  let tablePromise;
  let cleanedAt = 0;
  const flights = new Map();
  const failures = new Map();

  function singleFlight(key, run) {
    if (flights.has(key)) return flights.get(key);
    const task = Promise.resolve().then(run).finally(() => flights.delete(key));
    flights.set(key, task);
    return task;
  }

  async function ensureTable() {
    if (!tablePromise) {
      tablePromise = pool().query(`CREATE TABLE IF NOT EXISTS weather_comparison_cache (
        cache_key VARCHAR(120) NOT NULL PRIMARY KEY,
        data_json MEDIUMTEXT NOT NULL,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX idx_weather_comparison_updated (updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`).catch(err => {
        tablePromise = null;
        throw err;
      });
    }
    await tablePromise;
  }

  async function upstream(url, historical = false) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await request(url.toString(), { signal: controller.signal, headers: { "X-QW-Api-Key": config.qweatherKey, Accept: "application/json" } });
      if (!response.ok) throw error([401, 402, 403].includes(response.status) ? "access_denied" : response.status === 429 ? "rate_limited" : "upstream_error");
      const data = await response.json();
      if ((historical || data.code != null) && String(data.code) !== "200") throw error(["401", "402", "403"].includes(String(data.code)) ? "access_denied" : String(data.code) === "429" ? "rate_limited" : "no_data");
      return data;
    } catch (err) {
      throw err.reason ? err : error("upstream_error");
    } finally {
      clearTimeout(timer);
    }
  }

  async function cached(key, ttl, load, validate) {
    return singleFlight(key, async () => {
      await ensureTable();
      const [rows] = await pool().query("SELECT data_json, updated_at FROM weather_comparison_cache WHERE cache_key = ?", [key]);
      const timestamp = now().getTime();
      if (rows[0]) {
        const age = timestamp - new Date(rows[0].updated_at).getTime();
        if (age >= 0 && age < ttl) {
          try {
            const data = JSON.parse(rows[0].data_json);
            if (validate(data)) return data;
          } catch { /* Refresh corrupt weather cache. */ }
        }
      }
      const failed = failures.get(key);
      if (failed && failed.until > timestamp) throw error(failed.reason);
      try {
        const data = await load();
        if (!validate(data)) throw error("no_data");
        await pool().query("INSERT INTO weather_comparison_cache (cache_key, data_json) VALUES (?, ?) ON DUPLICATE KEY UPDATE data_json = VALUES(data_json), updated_at = CURRENT_TIMESTAMP(3)", [key, JSON.stringify(data)]);
        failures.delete(key);
        if (timestamp - cleanedAt > 60 * MINUTE) {
          cleanedAt = timestamp;
          await pool().query("DELETE FROM weather_comparison_cache WHERE updated_at < DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 14 DAY)").catch(() => {});
        }
        return data;
      } catch (err) {
        if (failures.size >= 256) failures.delete(failures.keys().next().value);
        failures.set(key, { until: timestamp + 5 * MINUTE, reason: err.reason || "temporarily_unavailable" });
        throw err;
      }
    });
  }

  async function getComparison(latitude, longitude) {
    const lat = Number(latitude), lon = Number(longitude);
    if (!["string", "number"].includes(typeof latitude) || !["string", "number"].includes(typeof longitude) || String(latitude).trim() === "" || String(longitude).trim() === "" || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw Object.assign(new Error("无效的经纬度参数。"), { status: 400 });
    }
    const coordinates = { latitude: Number(lat.toFixed(2)), longitude: Number(lon.toFixed(2)) };
    if (!config.qweatherKey || !config.qweatherHost) return { ...coordinates, ...unavailable("not_configured") };
    // Only merge concurrent lookups. Do not build a persistent GeoAPI index.
    return singleFlight(`request:${coordinates.latitude},${coordinates.longitude}`, async () => {
      try {
        const resolved = await locations.getLocation(coordinates.latitude, coordinates.longitude);
        if (resolved.status !== "available") return { ...coordinates, ...unavailable(resolved.reason) };
        const location = { ...resolved.location, tz: resolved.location.timezone };
        const referenceDate = weatherDateAt(now(), location.tz);
        const yesterdayDate = shiftWeatherDate(referenceDate, -1);
        const tomorrowDate = shiftWeatherDate(referenceDate, 1);
        const base = { ...coordinates, referenceDate, timezone: location.tz, source: "qweather", unit: "celsius", locationId: location.id, locationName: location.name, scope: "region", fetchedAt: now().toISOString() };
        const [daily, history] = await Promise.allSettled([
          // 预报改用同一地区的代表坐标，历史仍按地区 ID 查询，不混入用户所在网格的极值。
          cached(`daily:v1:${location.id}:${referenceDate}:m`, 15 * MINUTE, async () => {
            const url = forecastUrl(config.qweatherHost, "daily", location.latitude, location.longitude);
            const response = await upstream(url);
            const days = (response.days || []).map(dailyTemperatures).filter(Boolean)
              .map(day => normalizeWeatherDay(day.date, day.min, day.max)).filter(Boolean);
            return { days, attribution: response.metadata?.attributions || null };
          }, data => Array.isArray(data?.days) && data.days.some(day => day.date === referenceDate && normalizeWeatherDay(day.date, day.min, day.max))),
          cached(`history:${location.id}:${yesterdayDate}:m`, 6 * 60 * MINUTE, async () => {
            const url = new URL("/v7/historical/weather", `https://${config.qweatherHost}`);
            url.search = new URLSearchParams({ location: location.id, date: yesterdayDate.replaceAll("-", ""), lang: "zh", unit: "m" }).toString();
            const response = await upstream(url, true);
            const day = response.weatherDaily;
            return { day: normalizeWeatherDay(day?.date, day?.tempMin, day?.tempMax), attribution: response.refer || null };
          }, data => data?.day?.date === yesterdayDate && !!normalizeWeatherDay(data.day.date, data.day.min, data.day.max))
        ]);
        const days = daily.status === "fulfilled" ? daily.value.days : [];
        const today = days.find(day => day.date === referenceDate) || null;
        const tomorrow = days.find(day => day.date === tomorrowDate) || null;
        const yesterday = history.status === "fulfilled" ? history.value.day : null;
        return { ...base, status: today ? "available" : "unavailable", reason: today ? null : daily.reason?.reason || "no_data", today, tomorrow, yesterday,
          historyStatus: yesterday ? "available" : "unavailable", historyReason: yesterday ? null : history.reason?.reason || "no_data",
          forecastUpdatedAt: null,
          attribution: { forecast: daily.status === "fulfilled" ? daily.value.attribution : null, history: history.status === "fulfilled" ? history.value.attribution : null } };
      } catch (err) {
        return { ...coordinates, ...unavailable(err.reason || "temporarily_unavailable") };
      }
    });
  }

  return { getComparison };
}
