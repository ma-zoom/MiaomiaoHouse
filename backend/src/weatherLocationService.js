import { CONFIG } from "./config.js";

function distanceKm(lat, lon, otherLat, otherLon) {
  const rad = value => value * Math.PI / 180;
  const a = Math.sin(rad(otherLat - lat) / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(otherLat)) * Math.sin(rad(otherLon - lon) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function createWeatherLocationService({ config = CONFIG, request = (...args) => fetch(...args) } = {}) {
  const flights = new Map();
  async function getLocation(latitude, longitude) {
    const lat = Number(latitude), lon = Number(longitude);
    if (![latitude, longitude].every(value => ["string", "number"].includes(typeof value) && String(value).trim()) || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw Object.assign(new Error("无效的经纬度参数。"), { status: 400 });
    const coordinates = { latitude: lat, longitude: lon };
    if (!config.qweatherKey || !config.qweatherHost) return { ...coordinates, status: "unavailable", reason: "not_configured" };
    const key = `${lat},${lon}`;
    if (flights.has(key)) return flights.get(key);
    const task = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const url = new URL("/geo/v2/city/lookup", `https://${config.qweatherHost}`);
        url.search = new URLSearchParams({ location: `${Number(lon.toFixed(2))},${Number(lat.toFixed(2))}`, number: "5", lang: "zh" }).toString();
        const response = await request(url.toString(), { signal: controller.signal, headers: { "X-QW-Api-Key": config.qweatherKey, Accept: "application/json" } });
        if (!response.ok) return { ...coordinates, status: "unavailable", reason: "upstream_error" };
        const data = await response.json();
        if (String(data.code) !== "200") return { ...coordinates, status: "unavailable", reason: ["401", "402", "403"].includes(String(data.code)) ? "access_denied" : "no_data" };
        const location = (Array.isArray(data.location) ? data.location : []).filter(item => item.type === "city" && /^[a-zA-Z0-9_-]{1,40}$/.test(item.id || "") && [item.lat, item.lon].every(value => value != null && String(value).trim() && Number.isFinite(Number(value))) && Math.abs(Number(item.lat)) <= 90 && Math.abs(Number(item.lon)) <= 180)
          .map(item => ({ ...item, distance: distanceKm(lat, lon, Number(item.lat), Number(item.lon)) })).sort((a, b) => a.distance - b.distance)[0];
        if (!location || location.distance > 50 || !location.tz) return { ...coordinates, status: "unavailable", reason: "location_unmatched" };
        try { new Intl.DateTimeFormat("en-US", { timeZone: location.tz }).format(new Date()); } catch { return { ...coordinates, status: "unavailable", reason: "location_unmatched" }; }
        return { ...coordinates, status: "available", location: { id: location.id, latitude: Number(location.lat), longitude: Number(location.lon), name: location.name || "附近地区", admin1: location.adm1 || "", admin2: location.adm2 || "", country: location.country || "", timezone: location.tz, distanceKm: Math.round(location.distance * 10) / 10, scope: "region" } };
      } catch { return { ...coordinates, status: "unavailable", reason: "upstream_error" }; }
      finally { clearTimeout(timer); }
    })().finally(() => flights.delete(key));
    flights.set(key, task);
    return task;
  }
  // Merge concurrent requests only; GeoAPI responses are not persisted or indexed.
  return { getLocation };
}
