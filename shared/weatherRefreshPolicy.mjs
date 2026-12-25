export const FORECAST_CACHE_VERSION = 3;

// Manual refresh must not bypass the minimum interval between paid forecast batches.
export const WEATHER_REFRESH_COOLDOWN_MS = 3 * 60_000;
export const WEATHER_RETRY_COOLDOWN_MS = 60_000;
export const WEATHER_QUERY_WINDOW_MS = 5 * 60_000;
export const WEATHER_QUERY_WINDOW_LIMIT = 6;

export function weatherGridKey(latitude, longitude) {
  const values = [latitude, longitude];
  if (!values.every(value => ["string", "number"].includes(typeof value) && String(value).trim())) return null;
  const [lat, lon] = values.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [lat, lon].map(value => Number(value.toFixed(2)).toFixed(2)).join(",");
}
