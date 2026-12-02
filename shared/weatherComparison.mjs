// Comparison always uses displayed daily extrema, never the current observation.
export function weatherTemperature(value) {
  if (!["number", "string"].includes(typeof value) || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= -100 && number <= 70 ? Math.round(number) : null;
}

export function weatherDateAt(date = new Date(), timezone, utcOffsetSeconds = 0) {
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
      const get = type => parts.find(part => part.type === type)?.value;
      return `${get("year")}-${get("month")}-${get("day")}`;
    } catch { /* An offset still supports older cached responses without IANA time zones. */ }
  }
  const offset = Number.isFinite(utcOffsetSeconds) ? utcOffsetSeconds : 0;
  return new Date(date.getTime() + offset * 1000).toISOString().slice(0, 10);
}

export function shiftWeatherDate(date, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  const value = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(value.getTime()) || value.toISOString().slice(0, 10) !== date) return null;
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function normalizeWeatherDay(date, min, max) {
  const low = weatherTemperature(min), high = weatherTemperature(max);
  if (!shiftWeatherDate(date, 0) || low === null || high === null || Number(min) > Number(max)) return null;
  return { date, min: low, max: high };
}

export function forecastWeatherDay(data, date) {
  const index = data?.daily?.time?.findIndex(value => String(value).slice(0, 10) === date) ?? -1;
  return index < 0 ? null : normalizeWeatherDay(date, data.daily.temperature_2m_min?.[index], data.daily.temperature_2m_max?.[index]);
}

export function compareWeatherDays(baseline, target) {
  if (!baseline || !target || shiftWeatherDate(baseline.date, 1) !== target.date) return null;
  const from = normalizeWeatherDay(baseline.date, baseline.min, baseline.max);
  const to = normalizeWeatherDay(target.date, target.min, target.max);
  return from && to ? { min: to.min - from.min, max: to.max - from.max, baseline: from, target: to } : null;
}

export function temperatureChangeLabel(delta) {
  if (!Number.isFinite(delta)) return "—";
  return delta === 0 ? "持平" : `${delta > 0 ? "升" : "降"} ${Math.abs(delta)}°`;
}
