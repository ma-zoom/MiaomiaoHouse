import test from "node:test";
import assert from "node:assert/strict";
import { curvePaths, normalizeHourlyTrend, temperatureAxis } from "../src/utils/weatherHourlyTrend.js";
import { buildWeatherGuidance } from "../src/utils/weatherGuidance.js";

const clock = new Date("2026-11-09T13:30:00Z");
const fixture = () => ({ timezone: "Asia/Shanghai", utc_offset_seconds: 28800, current: { temperature_2m: 10, apparent_temperature: 5, wind_speed_10m: 12, weather_code: 0, precipitation: 0 }, hourly: { time: ["2026-11-09T21:00+08:00", "2026-11-09T22:00+08:00", "2026-11-10T00:00+08:00"], temperature_2m: [10, 9, 8], precipitation_probability: [0, 85, null] }, daily: { time: ["2026-11-09", "2026-11-10"], temperature_2m_min: [0, 5], temperature_2m_max: [10, 18], weather_code: [0, 0], uv_index_max: [1, 8] } });

test("hours retain real date order across midnight and accept zero probability without inventing missing values", () => {
  const data = fixture();
  const points = normalizeHourlyTrend(data, clock);
  assert.deepEqual(points.map(p=>[p.dayLabel,p.time,p.probability]), [["今日","21:00",0],["今日","22:00",85],["明日","00:00",null]]);
  data.hourly.precipitation_probability = ["", 101, -1];
  assert.deepEqual(normalizeHourlyTrend(data, clock).map(p=>p.probability), [null,null,null]);
});

test("offset-less provider times use the weather locality, not the browser timezone; explicit instants localize correctly", () => {
  const data = fixture(); data.hourly.time = ["2026-11-09T21:00", "2026-11-09T22:00Z", "invalid"];
  const points = normalizeHourlyTrend(data, clock);
  assert.equal(points[0].timestamp, Date.parse("2026-11-09T13:00Z"));
  assert.equal(points[1].dayLabel, "明日"); assert.equal(points[1].time, "06:00");
});

test("sorting preserves each temperature/probability pair, removes duplicates and limits the forecast to 24 samples", () => {
  const data = fixture(); data.hourly = { time: Array.from({length:30},(_,i)=>new Date(Date.UTC(2026,10,9,i)).toISOString()).reverse(), temperature_2m: Array.from({length:30},(_,i)=>i), precipitation_probability: Array(30).fill(20) };
  const points=normalizeHourlyTrend(data,clock);
  assert.equal(points.length,24); assert.equal(points[0].temp,29);
  assert.ok(points.every((p,i)=>!i||p.timestamp>points[i-1].timestamp));
});

test("temperature scale supports negative and constant values, and gaps are never bridged by invented curves", () => {
  const axis=temperatureAxis([{temp:-12},{temp:-12}]);
  assert.ok(axis.min < -12 && axis.max > -12 && axis.max-axis.min>=10);
  const points=[{timestamp:0,temp:0},{timestamp:3600000,temp:null},{timestamp:7200000,temp:2},{timestamp:10800000,temp:3}];
  const runs=curvePaths(points,"temp",x=>100-x,0,300,100);
  assert.equal(runs.length,2); assert.equal(runs[0].points.length,1); assert.equal(runs[1].points.length,2);
  assert.doesNotMatch(runs.map(x=>x.line).join(""),/NaN|Infinity/);
});

test("clothing uses apparent temperature and today's date, with concrete categories and rain protection", () => {
  const data=fixture(); const guide=buildWeatherGuidance(data,clock);
  assert.match(guide.label,/偏冷/);
  assert.deepEqual(guide.clothing.map(x=>x.label),["上装","下装","鞋类","配件"]);
  assert.match(guide.clothing[2].value,/防水/);
  assert.equal(guide.items.find(x=>x.key==="umbrella").advised,true);
  assert.match(guide.notes.join(""),/10℃/); assert.match(guide.notes.join(""),/85%/);
  assert.equal(guide.items.find(x=>x.key==="mask").status,"按需");
});

test("missing rain/UV/temperature never become a zero-risk or invented comfortable recommendation", () => {
  const guide=buildWeatherGuidance({timezone:"Asia/Shanghai"},clock);
  assert.equal(guide.reference,null);
  assert.equal(guide.items.find(x=>x.key==="umbrella").status,"按需");
  assert.equal(guide.items.find(x=>x.key==="glasses").status,"按需");
  assert.ok(guide.clothing.every(x=>/暂无/.test(x.value)));
});

test("wind and rain favor a raincoat; high UV and freezing conditions have separate accessory recommendations", () => {
  const data=fixture();data.current.apparent_temperature=-3;data.current.wind_speed_10m=40;data.daily.uv_index_max[0]=7;
  const guide=buildWeatherGuidance(data,clock);
  assert.equal(guide.items.find(x=>x.key==="umbrella").label,"雨衣");
  assert.equal(guide.items.find(x=>x.key==="gloves").advised,true);
  assert.equal(guide.items.find(x=>x.key==="hat").advised,true);
  assert.match(guide.notes.join(""),/雨衣/);
});

test("tomorrow is not misused as today's UV or daily temperature range", () => {
  const data=fixture();data.daily.time=["2026-11-10"];data.daily.uv_index_max=[10];
  const guide=buildWeatherGuidance(data,clock);
  assert.doesNotMatch(guide.basis,/今日/);
  assert.equal(guide.items.find(x=>x.key==="glasses").status,"按需");
});
