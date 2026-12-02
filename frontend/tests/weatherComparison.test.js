import test from "node:test";
import assert from "node:assert/strict";
import { effectScope, nextTick, ref } from "vue";
import { compareWeatherDays, forecastWeatherDay, normalizeWeatherDay, shiftWeatherDate, temperatureChangeLabel, weatherDateAt, weatherTemperature } from "../../shared/weatherComparison.mjs";
import { useWeatherComparison } from "../src/utils/weatherComparison.js";

// This file is under frontend/tests, so the shared directory is at the repository root.
const fixture = (latitude = 36.67, source = "qweather") => ({ latitude, longitude: 117, source, timezone: "Asia/Shanghai", daily: {
  time: ["2026-11-07", "2026-11-06"], temperature_2m_min: [-3, 0], temperature_2m_max: [9, 13]
} });
const historical = (latitude = 36.67) => ({ latitude, longitude: 117, source: "qweather", unit: "celsius", referenceDate: "2026-11-06", locationName: "济南", status: "available", historyStatus: "available",
  yesterday: { date: "2026-11-05", min: 2, max: 17 }, today: { date: "2026-11-06", min: 0, max: 13 }, tomorrow: { date: "2026-11-07", min: -3, max: 9 } });
const tick = async () => { await nextTick(); await new Promise(setImmediate); };
function setup(request) {
  const weather = ref(fixture()), city = ref({ latitude: 36.67, longitude: 117, timezone: "Asia/Shanghai" });
  const clock = ref(new Date("2026-11-06T04:00:00Z")), token = ref("a"), scope = effectScope();
  let rollovers = 0;
  const api = scope.run(() => useWeatherComparison({ weather, city, clock, token: () => token.value, scope: () => token.value, request, onRollover: () => { rollovers++; } }));
  return { ...api, weather, city, clock, token, scope, rollovers: () => rollovers };
}

test("daily extrema use dates, preserve zero and negatives, and round before calculating displayed differences", () => {
  assert.equal(weatherTemperature(false), null);
  assert.equal(weatherTemperature(""), null);
  assert.equal(weatherTemperature(null), null);
  assert.equal(weatherTemperature("0"), 0);
  assert.equal(weatherTemperature("Infinity"), null);
  const today = forecastWeatherDay(fixture(), "2026-11-06");
  assert.deepEqual(today, { date: "2026-11-06", min: 0, max: 13 });
  const tomorrow = forecastWeatherDay(fixture(), "2026-11-07");
  assert.deepEqual(compareWeatherDays(today, tomorrow), { min: -3, max: -4, baseline: today, target: tomorrow });
  assert.equal(compareWeatherDays(today, { ...tomorrow, date: "2026-11-08" }), null);
  assert.equal(normalizeWeatherDay("2026-11-06", 20, 10), null);
  assert.equal(normalizeWeatherDay("2026-11-06", 10.4, 10.1), null);
  assert.equal(forecastWeatherDay(fixture(), "2026-11-08"), null);
  const difference = compareWeatherDays(normalizeWeatherDay("2026-11-05", -2.2, 12.4), normalizeWeatherDay("2026-11-06", -1.6, 12.6));
  assert.equal(difference.min, 0);
  assert.equal(difference.max, 1);
  assert.equal(temperatureChangeLabel(0), "持平");
  assert.equal(temperatureChangeLabel(-3), "降 3°");
});

test("calendar dates follow location time through midnight, year and DST changes", () => {
  assert.equal(weatherDateAt(new Date("2026-12-31T16:01Z"), "Asia/Shanghai"), "2027-01-01");
  assert.equal(shiftWeatherDate("2027-01-01", -1), "2026-12-31");
  assert.equal(shiftWeatherDate("2026-02-30", -1), null);
  assert.equal(weatherDateAt(new Date("2026-11-01T05:30Z"), "America/New_York"), "2026-11-01");
  assert.equal(weatherDateAt(new Date("2026-11-01T06:30Z"), "America/New_York"), "2026-11-01");
});

test("tomorrow appears immediately while independent historical data loads", async () => {
  let resolve;
  const s = setup(() => new Promise(done => { resolve = done; }));
  try {
    assert.equal(s.model.value.tomorrow.max, -4);
    assert.equal(s.model.value.yesterday, null);
    assert.equal(s.model.value.loading, true);
    resolve(historical()); await tick();
    assert.equal(s.model.value.yesterday.max, -4);
    assert.equal(s.model.value.yesterday.min, -2);
    assert.equal(s.model.value.loading, false);
  } finally { s.scope.stop(); }
});

test("history failure and backup provider retain same-source tomorrow without mixing yesterday", async () => {
  let calls = 0;
  const s = setup(async () => { calls++; throw new Error("offline"); });
  try {
    await tick();
    assert.equal(s.model.value.tomorrow.max, -4);
    assert.equal(s.model.value.yesterday, null);
    s.weather.value = fixture(36.67, "open-meteo"); await tick();
    assert.equal(calls, 1);
    assert.equal(s.model.value.tomorrow.max, -4);
    assert.equal(s.model.value.yesterday, null);
  } finally { s.scope.stop(); }
});

test("late old-city responses and old-session responses are ignored; switching aborts requests", async () => {
  const pending = [];
  const s = setup((token, lat, lon, signal) => new Promise(resolve => pending.push({ token, lat, signal, resolve })));
  try {
    s.city.value = { ...s.city.value, latitude: 39.9 };
    s.weather.value = fixture(39.9); await tick();
    assert.equal(pending[0].signal.aborted, true);
    pending[0].resolve(historical()); await tick();
    assert.equal(s.model.value.yesterday, null);
    s.token.value = "b"; await tick();
    pending[1].resolve(historical(39.9)); await tick();
    assert.equal(s.model.value.yesterday, null);
    pending[2].resolve(historical(39.9)); await tick();
    assert.equal(s.model.value.yesterday.max, -4);
  } finally { s.scope.stop(); }
});

test("date rollover refreshes comparisons, rejects previous-date history and requests a fresh forecast", async () => {
  let calls = 0;
  const s = setup(async () => { calls++; return historical(); });
  try {
    await tick(); assert.ok(s.model.value.yesterday);
    s.clock.value = new Date("2026-11-06T16:01Z"); await tick();
    assert.equal(s.rollovers(), 1);
    assert.equal(calls, 2);
    assert.equal(s.model.value.yesterday, null);
    assert.equal(s.model.value.tomorrow, null);
  } finally { s.scope.stop(); }
});

test("old data is not shown for a newly selected city while the main forecast is still loading", async () => {
  const s = setup(async () => historical());
  try {
    await tick(); assert.ok(s.model.value.yesterday);
    s.city.value = { latitude: 40, longitude: 120 }; await tick();
    assert.equal(s.model.value.yesterday, null);
    assert.equal(s.model.value.tomorrow, null);
  } finally { s.scope.stop(); }
});

test("partial fallback keeps history available when daily forecasts still come from QWeather", async () => {
  const s = setup(async () => historical());
  try {
    await tick();
    s.weather.value = { ...fixture(), source: "mixed", sources: { current: "open-meteo", daily: "qweather", hourly: "qweather" } };
    await tick();
    assert.ok(s.model.value.yesterday);
    s.weather.value = { ...fixture(), source: "mixed", sources: { current: "qweather", daily: "open-meteo", hourly: "qweather" } };
    await tick();
    assert.equal(s.model.value.yesterday, null);
  } finally { s.scope.stop(); }
});

test("uses the provider UTC offset rather than the default selected-city timezone", async () => {
  const s = setup(async () => historical());
  try {
    s.clock.value = new Date("2026-11-06T04:00Z");
    s.weather.value = { ...fixture(), timezone: undefined, utc_offset_seconds: -18000 };
    await tick();
    assert.equal(s.model.value.referenceDate, "2026-11-05");
  } finally { s.scope.stop(); }
});
