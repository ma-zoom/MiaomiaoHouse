import { CONFIG } from "./config.js";

const text = value => typeof value === "string" ? value.trim().slice(0, 240) : "";
const list = value => Array.isArray(value) ? value : [];
const number = value => ["number", "string"].includes(typeof value) && String(value).trim() && Number.isFinite(Number(value)) ? Number(value) : null;
const unique = values => [...new Set(values.filter(Boolean))];
const residential = item => /^1203/.test(text(item.typecode) || text(item.type)) || /住宅区/.test(text(item.type));

export function createWeatherAddressService({ config = CONFIG, request = (...args) => fetch(...args) } = {}) {
  const flights = new Map();

  async function getAddress(latitude, longitude, { coordinateSystem = "gcj02", accuracy } = {}) {
    const lat = number(latitude), lon = number(longitude), radius = accuracy == null || accuracy === "" ? null : number(accuracy);
    if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !["gcj02", "wgs84"].includes(coordinateSystem) || (accuracy != null && accuracy !== "" && (radius == null || radius < 0 || radius > 10_000_000))) {
      throw Object.assign(new Error("无效的位置参数或坐标来源。"), { status: 400 });
    }
    const base = { latitude: lat, longitude: lon, coordinateSystem };
    const unavailable = reason => ({ ...base, status: "unavailable", reason });
    if (!config.amapKey) return unavailable("not_configured");
    const key = JSON.stringify([lat, lon, coordinateSystem, radius]);
    if (flights.has(key)) return flights.get(key);
    if (flights.size >= 128) return unavailable("busy");
    const task = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      const upstream = async (path, params) => {
        const url = new URL(path, "https://restapi.amap.com");
        url.search = new URLSearchParams({ ...params, key: config.amapKey, output: "JSON" }).toString();
        const response = await request(url.toString(), { signal: controller.signal, headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("upstream_error");
        const data = await response.json();
        if (String(data.status) !== "1") throw new Error("provider_unavailable");
        return data;
      };
      try {
        let point = [lon, lat];
        if (coordinateSystem === "wgs84") {
          const data = await upstream("/v3/assistant/coordinate/convert", { locations: point.map(value => value.toFixed(6)).join(","), coordsys: "gps" });
          const converted = text(data.locations).split(",").map(number);
          if (converted.length !== 2 || converted.some(value => value == null) || Math.abs(converted[0]) > 180 || Math.abs(converted[1]) > 90 || Math.abs(converted[0] - lon) > .05 || Math.abs(converted[1] - lat) > .05) return unavailable("conversion_failed");
          point = converted;
        }
        const data = await upstream("/v3/geocode/regeo", { location: point.map(value => value.toFixed(6)).join(","), extensions: "all", radius: "300", homeorcorp: "0" });
        const geo = data.regeocode, area = geo?.addressComponent;
        if (!area || !text(area.province) || !text(area.district)) return unavailable("no_address");
        const admin1 = text(area.province), admin2 = text(area.city) || admin1, district = text(area.district), township = text(area.township);
        const limited = radius != null && radius > 200;
        let name = "", scope = "region", nearby = false, distanceMeters = null;
        if (!limited) {
          const inside = list(geo.aois).filter(item => text(item.name) && number(item.distance) === 0)
            .sort((a, b) => Number(residential(b)) - Number(residential(a)) || (number(a.area) || Infinity) - (number(b.area) || Infinity));
          name = text(area.neighborhood?.name) || text(inside[0]?.name) || text(area.building?.name);
          if (name) scope = "place";
          if (!name) {
            const nearest = [...list(geo.aois), ...list(geo.pois)].filter(item => text(item.name) && residential(item) && number(item.distance) != null && number(item.distance) > 0 && number(item.distance) <= 150)
              .sort((a, b) => number(a.distance) - number(b.distance))[0];
            if (nearest) { name = `${text(nearest.name)}附近`; nearby = true; scope = "nearby"; distanceMeters = Math.round(number(nearest.distance)); }
          }
          if (!name && text(area.streetNumber?.street)) { name = text(area.streetNumber.street); scope = "street"; }
        }
        if (!name) { name = radius != null && radius > 1000 ? district : township || district; scope = name === district ? "region" : "township"; }
        const context = unique([admin1, admin2, district, ...(limited && radius > 1000 ? [] : [township])]).join(" · ");
        const fullAddress = limited ? context : text(geo.formatted_address) || unique([context, name]).join(" · ");
        return { ...base, status: "available", source: "amap", address: { name, admin1, admin2, district, township, context, fullAddress, scope, nearby, distanceMeters, approximate: limited, attribution: "高德地图" } };
      } catch { return unavailable("provider_unavailable"); }
      finally { clearTimeout(timer); }
    })().finally(() => flights.delete(key));
    flights.set(key, task);
    return task;
  }
  // Merge in-flight lookups only. Do not persist a user's detailed address.
  return { getAddress };
}
