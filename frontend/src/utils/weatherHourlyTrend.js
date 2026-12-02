import { weatherDateAt } from "../../../shared/weatherComparison.mjs";

export function finiteWeatherNumber(value) {
  if (!["string", "number"].includes(typeof value) || String(value).trim() === "") return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function localParts(timestamp, timezone, offset) {
  try {
    if (timezone) {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(timestamp);
      const value = type => parts.find(part => part.type === type)?.value;
      return { date: `${value("year")}-${value("month")}-${value("day")}`, time: `${value("hour")}:${value("minute")}` };
    }
  } catch { /* Older responses can use their numeric UTC offset. */ }
  const iso = new Date(timestamp + offset * 1000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export function normalizeHourlyTrend(weather, now = new Date()) {
  const hourly = weather?.hourly;
  if (!Array.isArray(hourly?.time)) return [];
  const offset = Number.isFinite(weather.utc_offset_seconds) ? weather.utc_offset_seconds : 0;
  const sign = offset < 0 ? "-" : "+";
  const offsetText = `${sign}${String(Math.floor(Math.abs(offset) / 3600)).padStart(2, "0")}:${String(Math.floor(Math.abs(offset) % 3600 / 60)).padStart(2, "0")}`;
  const today = weatherDateAt(now, weather.timezone, offset);
  const tomorrow = new Date(`${today}T12:00:00Z`); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const nextDate = tomorrow.toISOString().slice(0, 10);
  const seen = new Set();
  return hourly.time.map((value, i) => {
    const raw = String(value || "");
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) return null;
    const bare = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(raw);
    const timestamp = Date.parse(bare ? raw + offsetText : raw);
    if (!Number.isFinite(timestamp)) return null;
    const local = bare ? { date: raw.slice(0, 10), time: raw.slice(11, 16) } : localParts(timestamp, weather.timezone, offset);
    const probability = finiteWeatherNumber(hourly.precipitation_probability?.[i]);
    const temp = finiteWeatherNumber(hourly.temperature_2m?.[i]);
    const weatherText = typeof hourly.weather_text?.[i] === "string" ? hourly.weather_text[i].trim() : "";
    const humidity = finiteWeatherNumber(hourly.humidity?.[i]);
    const windDir = typeof hourly.wind_dir?.[i] === "string" ? hourly.wind_dir[i].trim() : "";
    const windScale = typeof hourly.wind_scale?.[i] === "string" ? hourly.wind_scale[i].trim() : "";
    const windSpeed = finiteWeatherNumber(hourly.wind_speed?.[i]);
    const precipitation = finiteWeatherNumber(hourly.precipitation?.[i]);
    return {
      timestamp,
      ...local,
      dayLabel: local.date === today ? "今日" : local.date === nextDate ? "明日" : local.date.slice(5).replace("-", "/"),
      temp,
      probability: probability != null && probability >= 0 && probability <= 100 ? probability : null,
      weatherText,
      humidity,
      windDir,
      windScale,
      windSpeed,
      precipitation
    };
  }).filter(Boolean).sort((a, b) => a.timestamp - b.timestamp).filter(point => {
    if (seen.has(point.timestamp)) return false;
    seen.add(point.timestamp); return true;
  }).slice(0, 24);
}

export function temperatureAxis(points) {
  const values = points.map(point => point.temp).filter(value => value != null);
  if (!values.length) return { min: 0, max: 10, ticks: [0, 5, 10] };
  let min = Math.floor((Math.min(...values) - 2) / 5) * 5;
  let max = Math.ceil((Math.max(...values) + 2) / 5) * 5;
  if (max - min < 10) { min -= 5; max += 5; }
  max = min + Math.ceil((max - min) / 10) * 10;
  return { min, max, ticks: [min, (min + max) / 2, max] };
}

// Cubic control points stay within each segment's endpoints: no overshoot past 0–100%.
export function curvePaths(points, field, projectY, left, right, bottom) {
  const runs = []; let run = [];
  const first = points[0]?.timestamp || 0, span = Math.max(1, (points.at(-1)?.timestamp || first) - first);
  for (const point of points) {
    const previous = run.at(-1);
    if (point[field] == null || (previous && point.timestamp - previous.timestamp > 90 * 60_000)) { if (run.length) runs.push(run); run = []; }
    if (point[field] != null) run.push({ ...point, x: left + (point.timestamp - first) / span * (right - left), y: projectY(point[field]) });
  }
  if (run.length) runs.push(run);
  return runs.map(group => {
    let line = `M ${group[0].x} ${group[0].y}`;
    for (let i = 1; i < group.length; i++) {
      const a = group[i - 1], b = group[i], dx = (b.x - a.x) / 3;
      line += ` C ${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`;
    }
    return { line, fill: `${line} L ${group.at(-1).x} ${bottom} L ${group[0].x} ${bottom} Z`, points: group };
  });
}
