import { shiftWeatherDate } from "../../shared/weatherComparison.mjs";
import { weatherGridKey } from "../../shared/weatherRefreshPolicy.mjs";

const COMPASS = {
  n: "北", nne: "北东北", ne: "东北", ene: "东东北",
  e: "东", ese: "东东南", se: "东南", sse: "南东南",
  s: "南", ssw: "南西南", sw: "西南", wsw: "西西南",
  w: "西", wnw: "西西北", nw: "西北", nnw: "北西北"
};
const MOON_PHASE = {
  "new-moon": "新月", "waxing-crescent": "蛾眉月", "first-quarter": "上弦月", "waxing-gibbous": "盈凸月",
  "full-moon": "满月", "waning-gibbous": "亏凸月", "last-quarter": "下弦月", "waning-crescent": "残月"
};

// v1 路径按纬度、经度排列。时间使用预报地点当地时间，日期和日出日落不经服务器时区转换。
export function forecastUrl(host, type, latitude, longitude) {
  const grid = weatherGridKey(latitude, longitude);
  if (!grid) throw new Error("无效的天气预报坐标");
  const url = new URL(`https://${host}/weather/v1/${type}/${grid.replace(",", "/")}`);
  url.search = new URLSearchParams({ lang: "zh", localTime: "true" }).toString();
  if (type === "daily") url.searchParams.set("days", "7");
  if (type === "hourly") url.searchParams.set("hours", "24");
  return url;
}

function number(value, min = -Infinity, max = Infinity) {
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
}

function measure(field, unit, min) {
  if (field?.unit != null && field.unit !== unit) return null;
  return number(field?.value, min);
}

function percentage(value) {
  return number(value, 0, 1) === null ? null : Math.round(value * 100);
}

function windSpeed(wind) {
  const speed = measure(wind?.speed, "m/s", 0);
  return speed === null ? null : Math.round(speed * 3.6 * 100) / 100;
}

function windDirection(wind) {
  const key = wind?.direction?.compass;
  return Object.hasOwn(COMPASS, key) ? COMPASS[key] + "风" : "";
}

function windScale(wind) {
  return String(number(wind?.scale, 0) ?? "");
}

function weatherCode(condition) {
  const code = Number(condition?.code);
  if (code === 100) return 0;
  if (code === 104) return 3;
  if (code === 300) return 80;
  if (code === 301) return 82;
  if (code === 304) return 96;
  if (code === 309) return 51;
  if (code === 313) return 66;
  if ([305, 314, 399].includes(code)) return 61;
  if ([306, 315].includes(code)) return 63;
  if ([302, 303].includes(code)) return 95;
  if ([307, 308, 310, 311, 312, 316, 317, 318].includes(code)) return 65;
  if ([400, 404, 405, 406, 408, 499].includes(code)) return 71;
  if (code === 407) return 85;
  if ([401, 409].includes(code)) return 73;
  if ([402, 403, 410].includes(code)) return 75;
  if (code >= 500 && code <= 515) return 45;
  return 2;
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

function localClock(value) {
  return String(value || "").match(/T(\d{2}:\d{2})/)?.[1] || "";
}

export function dailyTemperatures(day) {
  const date = String(day?.forecastStartTime || "").slice(0, 10);
  const min = measure(day?.temperatureMin, "°C");
  const max = measure(day?.temperatureMax, "°C");
  if (min === null || max === null || min > max || !shiftWeatherDate(date, 0)) return null;
  return { date, min, max };
}

export function validForecast(type, data) {
  if (type === "current") return measure(data?.temperature, "°C") !== null && Number.isFinite(Date.parse(data.validTime));
  if (type === "daily") return Array.isArray(data?.days) && data.days.length > 0 && data.days.every(dailyTemperatures);
  return Array.isArray(data?.hours) && data.hours.length > 0 && data.hours.every(hour =>
    measure(hour?.temperature, "°C") !== null && Number.isFinite(Date.parse(hour.forecastTime)));
}

function dailyForecast(days) {
  const ranges = days.map(dailyTemperatures);
  const sunTime = (day, key) => {
    const time = day.astro?.[key];
    return typeof time === "string" && localClock(time) ? time.slice(0, 16) : null;
  };
  // 白天、夜间各覆盖 12 小时。缺测不能当成 0，降水概率直接取预报中的较大值。
  function combine(day, read, merge) {
    const a = read(day.daytime), b = read(day.nighttime);
    return a === null || b === null ? null : merge(a, b);
  }
  const rain = period => measure(period?.precipitation?.amount, "mm", 0);
  const probability = period => percentage(period?.precipitation?.probability);
  const meanPercent = (a, b) => percentage((a + b) / 2);
  return {
    time: ranges.map(range => range.date),
    temperature_2m_max: ranges.map(range => range.max),
    temperature_2m_min: ranges.map(range => range.min),
    weather_code: days.map(d => weatherCode(d.daytime?.condition)),
    weather_code_night: days.map(d => weatherCode(d.nighttime?.condition ?? d.daytime?.condition)),
    weather_text_day: days.map(d => d.daytime?.condition?.text || ""),
    weather_text_night: days.map(d => d.nighttime?.condition?.text || ""),
    qweather_icon_day: days.map(d => d.daytime?.condition?.code || ""),
    qweather_icon_night: days.map(d => d.nighttime?.condition?.code || ""),
    sunrise: days.map(d => sunTime(d, "sunrise")),
    sunset: days.map(d => sunTime(d, "sunset")),
    moonrise: days.map(d => localClock(d.astro?.moonrise)),
    moonset: days.map(d => localClock(d.astro?.moonset)),
    moon_phase: days.map(d => Object.hasOwn(MOON_PHASE, d.astro?.moonPhase) ? MOON_PHASE[d.astro.moonPhase] : ""),
    precipitation_sum: days.map(d => combine(d, rain, (a, b) => Math.round((a + b) * 100) / 100)),
    precipitation_probability_max: days.map(d => combine(d, probability, Math.max)),
    precipitation_probability_day: days.map(d => probability(d.daytime)),
    precipitation_probability_night: days.map(d => probability(d.nighttime)),
    uv_index_max: days.map(d => number(d.uvIndexMax, 0)),
    humidity: days.map(d => combine(d, p => number(p?.humidity, 0, 1), meanPercent)),
    cloud_cover: days.map(d => combine(d, p => number(p?.cloudCover, 0, 1), meanPercent)),
    wind_dir_day: days.map(d => windDirection(d.daytime?.wind)),
    wind_scale_day: days.map(d => windScale(d.daytime?.wind)),
    wind_dir_night: days.map(d => windDirection(d.nighttime?.wind)),
    wind_scale_night: days.map(d => windScale(d.nighttime?.wind))
  };
}

function hourlyForecast(hours) {
  return {
    time: hours.map(h => h.forecastTime),
    temperature_2m: hours.map(h => measure(h.temperature, "°C")),
    weather_code: hours.map(h => weatherCode(h.condition)),
    weather_text: hours.map(h => h.condition?.text || ""),
    qweather_icon: hours.map(h => h.condition?.code || ""),
    precipitation_probability: hours.map(h => percentage(h.precipitation?.probability)),
    precipitation: hours.map(h => measure(h.precipitation?.amount, "mm", 0)),
    humidity: hours.map(h => percentage(h.humidity)),
    wind_dir: hours.map(h => windDirection(h.wind)),
    wind_scale: hours.map(h => windScale(h.wind)),
    wind_speed: hours.map(h => windSpeed(h.wind)),
    cloud_cover: hours.map(h => percentage(h.cloudCover)),
    dew_point: hours.map(h => measure(h.dewPoint, "°C"))
  };
}

// 保留前端和 Open-Meteo 共用的预报结构，各分项可独立回退。
export function transformQWeatherToUnified(now = {}, dailyData = {}, hourlyData = {}, lat, lon) {
  const daily = dailyForecast(dailyData.days || []);
  const hourly = hourlyForecast(hourlyData.hours || []);
  const offset = parseUtcOffsetSeconds(now.validTime) ?? parseUtcOffsetSeconds(hourly.time[0])
    ?? parseUtcOffsetSeconds(dailyData.days?.[0]?.forecastStartTime) ?? 0;
  const minutes = getMinutesAtUtcOffset(new Date(), offset);
  const sunrise = timeTextToMinutes(daily.sunrise[0]) ?? 360;
  const sunset = timeTextToMinutes(daily.sunset[0]) ?? 1080;
  const visibility = measure(now.visibility, "m", 0);
  const current = {
    temperature_2m: measure(now.temperature, "°C"),
    relative_humidity_2m: percentage(now.humidity),
    apparent_temperature: measure(now.feelsLike, "°C"),
    is_day: minutes >= sunrise && minutes < sunset ? 1 : 0,
    weather_code: weatherCode(now.condition),
    weather_text: now.condition?.text || "",
    qweather_icon: now.condition?.code || "",
    pressure_msl: measure(now.pressure, "hPa", 0),
    wind_speed_10m: windSpeed(now.wind),
    wind_direction_10m: number(now.wind?.direction?.degree, 0, 360),
    visibility: visibility === null ? null : visibility / 1000,
    precipitation: measure(now.precipitation?.amount, "mm", 0),
    cloud_cover: percentage(now.cloudCover),
    dew_point: measure(now.dewPoint, "°C"),
    wind_dir: windDirection(now.wind),
    wind_scale: windScale(now.wind),
    obs_time: now.validTime || ""
  };
  const attributions = [...new Set([now, dailyData, hourlyData].flatMap(data => data.metadata?.attributions || []))];
  return { latitude: Number(lat), longitude: Number(lon), utc_offset_seconds: offset, current, daily, hourly, attributions };
}
