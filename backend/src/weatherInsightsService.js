import { CONFIG } from "./config.js";
import { getPool } from "./db.js";
import { WEATHER_REFRESH_COOLDOWN_MS, weatherGridKey } from "../../shared/weatherRefreshPolicy.mjs";

const MINUTE = 60_000;
const TTL = {
  airQuality: 30 * MINUTE,
  alerts: 10 * MINUTE,
  minutely: 10 * MINUTE,
  indices: 120 * MINUTE
};
const FAILURE_TTL = 5 * MINUTE;
const DEFAULT_TIMEOUT_MS = 4500;

const num = (value) => {
  if (!["number", "string"].includes(typeof value) || !String(value).trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const text = (value, max = 600) => typeof value === "string" ? value.trim().slice(0, max) : "";

const makeError = (reason, status = 502) => Object.assign(new Error(reason), { reason, status });

function pickAirQualityIndex(indexes) {
  if (!Array.isArray(indexes) || !indexes.length) return null;
  const preferredCodes = ["cn-mee", "qaqi", "us-epa"];
  for (const code of preferredCodes) {
    const found = indexes.find((item) => item?.code === code && num(item.aqi) != null);
    if (found) return found;
  }
  return indexes.find((item) => num(item?.aqi) != null) || indexes[0];
}

export function normalizeAirQualityResponse(data) {
  if (!data || !Array.isArray(data.indexes) || !data.indexes.length) return null;
  const primary = pickAirQualityIndex(data.indexes);
  const aqi = num(primary?.aqi);
  if (aqi == null) return null;
  const pollutants = Array.isArray(data.pollutants)
    ? data.pollutants
        .map((item) => {
          const value = num(item?.concentration?.value);
          if (!item?.code || value == null) return null;
          const sub = Array.isArray(item.subIndexes) ? item.subIndexes.find((s) => s?.code === primary?.code) || item.subIndexes[0] : null;
          return {
            code: text(item.code, 24),
            name: text(item.name, 24) || text(item.code, 24),
            fullName: text(item.fullName, 80),
            value,
            unit: text(item.concentration?.unit, 20) || "μg/m³",
            aqi: num(sub?.aqi),
            aqiDisplay: text(sub?.aqiDisplay, 16)
          };
        })
        .filter(Boolean)
    : [];

  return {
    status: "available",
    aqi,
    aqiDisplay: text(primary.aqiDisplay, 16) || String(Math.round(aqi)),
    level: text(primary.level, 16),
    category: text(primary.category, 32),
    standardCode: text(primary.code, 24),
    standardName: text(primary.name, 48),
    color: primary.color && Number.isFinite(Number(primary.color.red))
      ? {
          red: Number(primary.color.red),
          green: Number(primary.color.green),
          blue: Number(primary.color.blue),
          alpha: num(primary.color.alpha) ?? 1
        }
      : null,
    primaryPollutant: primary.primaryPollutant?.name || primary.primaryPollutant?.code
      ? {
          code: text(primary.primaryPollutant.code, 24),
          name: text(primary.primaryPollutant.name, 32) || text(primary.primaryPollutant.code, 24),
          fullName: text(primary.primaryPollutant.fullName, 80)
        }
      : null,
    health: {
      effect: text(primary.health?.effect, 300),
      generalAdvice: text(primary.health?.advice?.generalPopulation, 300),
      sensitiveAdvice: text(primary.health?.advice?.sensitivePopulation, 300)
    },
    pollutants,
    attributions: Array.isArray(data.metadata?.attributions) ? data.metadata.attributions.map((item) => text(item, 80)).filter(Boolean) : []
  };
}

export function normalizeAlertsResponse(data) {
  if (!data || (!Array.isArray(data.alerts) && data.metadata?.zeroResult !== true)) return null;
  const list = Array.isArray(data.alerts) ? data.alerts : [];
  const items = list
    .filter((item) => item && (item.headline || item.description || item.eventType?.name))
    .map((item) => ({
      id: text(item.id, 100),
      senderName: text(item.senderName, 120),
      issuedTime: text(item.issuedTime, 40),
      effectiveTime: text(item.effectiveTime, 40),
      onsetTime: text(item.onsetTime, 40),
      expireTime: text(item.expireTime, 40),
      eventName: text(item.eventType?.name, 64),
      eventCode: text(item.eventType?.code, 32),
      severity: text(item.severity, 32).toLowerCase(),
      urgency: text(item.urgency, 32).toLowerCase(),
      certainty: text(item.certainty, 32).toLowerCase(),
      colorCode: text(item.color?.code, 24).toLowerCase(),
      color: item.color && Number.isFinite(Number(item.color.red))
        ? {
            red: Number(item.color.red),
            green: Number(item.color.green),
            blue: Number(item.color.blue),
            alpha: num(item.color.alpha) ?? 1
          }
        : null,
      headline: text(item.headline, 200),
      description: text(item.description, 1500),
      instruction: text(item.instruction, 1000)
    }));

  return {
    status: "available",
    items
  };
}

export function normalizeMinutelyResponse(data) {
  if (!data || String(data.code) !== "200" || !Array.isArray(data.minutely)) return null;
  const items = data.minutely
    .map((item) => {
      const fxTime = text(item?.fxTime, 40);
      const precip = num(item?.precip);
      if (!fxTime || precip == null) return null;
      return {
        fxTime,
        precip: Math.max(0, Math.round(precip * 100) / 100),
        type: text(item?.type, 16) || "rain"
      };
    })
    .filter(Boolean);
  if (!items.length) return null;
  return {
    status: "available",
    summary: text(data.summary, 240),
    updateTime: text(data.updateTime, 40) || null,
    items
  };
}

export function normalizeIndicesResponse(data) {
  if (!data || String(data.code) !== "200" || !Array.isArray(data.daily)) return null;
  const items = data.daily
    .map((item) => {
      const name = text(item?.name, 48);
      if (!name) return null;
      return {
        date: text(item.date, 20),
        type: text(String(item.type ?? ""), 16),
        name,
        level: text(String(item.level ?? ""), 16),
        category: text(item.category, 32),
        text: text(item.text, 400)
      };
    })
    .filter(Boolean);
  if (!items.length) return null;
  return {
    status: "available",
    updateTime: text(data.updateTime, 40) || null,
    items
  };
}

export function createWeatherInsightsService({ config = CONFIG, pool = getPool, request = (...args) => fetch(...args), now = () => new Date() } = {}) {
  let tablePromise = null;
  let cleanedAt = 0;
  const flights = new Map();
  const failures = new Map();

  async function ensureTable() {
    if (!tablePromise) {
      tablePromise = pool().query(`CREATE TABLE IF NOT EXISTS weather_insights_cache (
        cache_key VARCHAR(120) NOT NULL PRIMARY KEY,
        data_json MEDIUMTEXT NOT NULL,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX idx_weather_insights_updated (updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`).catch((err) => {
        tablePromise = null;
        throw err;
      });
    }
    await tablePromise;
  }

  function singleFlight(key, run) {
    if (flights.has(key)) return flights.get(key);
    const task = Promise.resolve().then(run).finally(() => flights.delete(key));
    flights.set(key, task);
    return task;
  }

  async function fetchJson(path, queryParams = null) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const url = new URL(path, `https://${config.qweatherHost}`);
      if (queryParams) {
        url.search = new URLSearchParams(queryParams).toString();
      }
      const response = await request(url.toString(), {
        signal: controller.signal,
        headers: {
          "X-QW-Api-Key": config.qweatherKey,
          Accept: "application/json"
        }
      });
      if (!response.ok) {
        if ([401, 402, 403].includes(response.status)) throw makeError("access_denied", response.status);
        if (response.status === 429) throw makeError("rate_limited", 429);
        if (response.status === 400 || response.status === 404) throw makeError("no_data", response.status);
        throw makeError("upstream_error", response.status);
      }
      const data = await response.json();
      if (data?.code != null && String(data.code) !== "200") {
        const code = String(data.code);
        if (["401", "402", "403"].includes(code)) throw makeError("access_denied", 403);
        if (code === "429") throw makeError("rate_limited", 429);
        throw makeError("no_data", 200);
      }
      return data;
    } catch (err) {
      throw err?.reason ? err : makeError("upstream_error");
    } finally {
      clearTimeout(timer);
    }
  }

  async function cachedSection(key, ttl, force, load) {
    return singleFlight(key, async () => {
      await ensureTable();
      const [rows] = await pool().query("SELECT data_json, updated_at FROM weather_insights_cache WHERE cache_key = ?", [key]);
      const timestamp = now().getTime();
      const effectiveTtl = force ? Math.min(ttl, WEATHER_REFRESH_COOLDOWN_MS) : ttl;
      if (rows?.[0]) {
        const age = timestamp - new Date(rows[0].updated_at).getTime();
        if (age >= 0 && age < effectiveTtl) {
          try {
            const parsed = JSON.parse(rows[0].data_json);
            if (parsed && parsed.status === "available") {
              return { ...parsed, cached: true };
            }
          } catch {
            // Corrupt cache refreshes cleanly.
          }
        }
      }

      const failed = failures.get(key);
      if (failed && failed.until > timestamp) {
        return { status: "unavailable", reason: failed.reason, items: null };
      }

      try {
        const normalized = await load();
        if (!normalized) {
          return { status: "unavailable", reason: "no_data" };
        }
        await pool().query(
          "INSERT INTO weather_insights_cache (cache_key, data_json) VALUES (?, ?) ON DUPLICATE KEY UPDATE data_json = VALUES(data_json), updated_at = CURRENT_TIMESTAMP(3)",
          [key, JSON.stringify(normalized)]
        );
        failures.delete(key);
        if (timestamp - cleanedAt > 60 * MINUTE) {
          cleanedAt = timestamp;
          await pool().query("DELETE FROM weather_insights_cache WHERE updated_at < DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 7 DAY)").catch(() => {});
        }
        return { ...normalized, cached: false };
      } catch (err) {
        const reason = err?.reason || "temporarily_unavailable";
        if (failures.size >= 512) failures.delete(failures.keys().next().value);
        failures.set(key, { until: timestamp + FAILURE_TTL, reason });
        return { status: "unavailable", reason };
      }
    });
  }

  async function getInsights(latitude, longitude, { force = false } = {}) {
    const grid = weatherGridKey(latitude, longitude);
    if (!grid) {
      throw Object.assign(new Error("无效的经纬度参数。"), { status: 400 });
    }
    const [roundedLat, roundedLon] = grid.split(",");
    const base = {
      latitude: Number(roundedLat),
      longitude: Number(roundedLon),
      fetchedAt: now().toISOString()
    };

    if (!config.qweatherKey || !config.qweatherHost) {
      return {
        ...base,
        status: "unavailable",
        reason: "not_configured",
        airQuality: { status: "unavailable", reason: "not_configured" },
        alerts: { status: "unavailable", reason: "not_configured", items: [] },
        minutely: { status: "unavailable", reason: "not_configured", items: [] },
        indices: { status: "unavailable", reason: "not_configured", items: [] }
      };
    }

    const locationParam = `${roundedLon},${roundedLat}`;
    const [airQuality, alerts, minutely, indices] = await Promise.all([
      cachedSection(`aq:${grid}`, TTL.airQuality, force, async () => {
        const data = await fetchJson(`/airquality/v1/current/${roundedLat}/${roundedLon}`, { lang: "zh" });
        return normalizeAirQualityResponse(data);
      }),
      cachedSection(`alert:${grid}`, TTL.alerts, force, async () => {
        const data = await fetchJson(`/weatheralert/v1/current/${roundedLat}/${roundedLon}`, { lang: "zh" });
        return normalizeAlertsResponse(data);
      }),
      cachedSection(`minutely:${grid}`, TTL.minutely, force, async () => {
        const data = await fetchJson("/v7/minutely/5m", { location: locationParam, lang: "zh" });
        return normalizeMinutelyResponse(data);
      }),
      cachedSection(`indices:${grid}`, TTL.indices, force, async () => {
        const data = await fetchJson("/v7/indices/1d", { type: "1,2,3,5,8,9,15,16", location: locationParam, lang: "zh" });
        return normalizeIndicesResponse(data);
      })
    ]);

    const anyAvailable = [airQuality, alerts, minutely, indices].some((item) => item?.status === "available");

    return {
      ...base,
      status: anyAvailable ? "available" : "unavailable",
      airQuality,
      alerts: alerts?.status === "available" ? alerts : { status: "unavailable", reason: alerts?.reason || "no_data", items: [] },
      minutely: minutely?.status === "available" ? minutely : { status: "unavailable", reason: minutely?.reason || "no_data", items: [] },
      indices: indices?.status === "available" ? indices : { status: "unavailable", reason: indices?.reason || "no_data", items: [] }
    };
  }

  return { getInsights };
}
