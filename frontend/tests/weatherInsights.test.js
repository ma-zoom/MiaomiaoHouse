import test from "node:test";
import assert from "node:assert/strict";
import { effectScope, nextTick, ref } from "vue";
import { airQualityMeta, alertSeverityMeta, indexCategoryTone, useWeatherInsights } from "../src/utils/weatherInsights.js";
import { buildWeatherGuidance } from "../src/utils/weatherGuidance.js";

const tick = async () => { await nextTick(); await new Promise(setImmediate); };

test("airQualityMeta, alertSeverityMeta and indexCategoryTone format status safely", () => {
  assert.equal(airQualityMeta(null).label, "暂无");
  assert.equal(airQualityMeta({ aqi: 35, category: "优" }).color, "#10b981");
  assert.equal(airQualityMeta({ aqi: 135 }).label, "轻度污染");
  assert.equal(alertSeverityMeta({ colorCode: "orange" }).levelLabel, "橙色预警");
  assert.equal(alertSeverityMeta({ severity: "extreme" }).tone, "red");
  assert.equal(indexCategoryTone("较适宜"), "good");
  assert.equal(indexCategoryTone("不宜"), "caution");
});

test("buildWeatherGuidance uses airQuality AQI for mask advice when available", () => {
  const weather = {
    timezone: "Asia/Shanghai",
    utc_offset_seconds: 28800,
    current: { temperature_2m: 20, apparent_temperature: 20, weather_code: 0, wind_speed_10m: 8, precipitation: 0 },
    daily: { time: ["2026-11-09"], temperature_2m_min: [15], temperature_2m_max: [23], weather_code: [0], uv_index_max: [3] },
    hourly: { time: ["2026-11-09T12:00+08:00"], temperature_2m: [20], precipitation_probability: [0] }
  };
  const now = new Date("2026-11-09T04:00:00Z");
  const polluted = buildWeatherGuidance(weather, now, { airQuality: { status: "available", aqi: 165, category: "中度污染" } });
  const mask = polluted.items.find((x) => x.key === "mask");
  assert.equal(mask.advised, true);
  assert.equal(mask.status, "强烈建议");
  assert.match(polluted.notes.join(" "), /中度污染/);

  const clean = buildWeatherGuidance(weather, now, { airQuality: { status: "available", aqi: 28, category: "优" } });
  assert.equal(clean.items.find((x) => x.key === "mask").status, "可不带");
});

test("useWeatherInsights aborts stale city lookups and isolates account switches", async () => {
  const pending = [];
  const city = ref({ latitude: 36.67, longitude: 117 });
  const weather = ref({ fetchedAt: "2026-11-09T04:00:00Z" });
  const token = ref("user-a");
  const scope = effectScope();
  const res = scope.run(() => useWeatherInsights({
    city,
    weather,
    token: () => token.value,
    scope: () => token.value,
    request: (tok, lat, lon, opts, signal) => new Promise((resolve) => pending.push({ tok, lat, lon, signal, resolve }))
  }));
  try {
    assert.equal(pending.length, 1);
    city.value = { latitude: 39.9, longitude: 116.4 };
    await tick();
    assert.equal(pending[0].signal.aborted, true);
    pending[0].resolve({
      latitude: 36.67,
      longitude: 117,
      status: "available",
      airQuality: { status: "available", aqi: 999 }
    });
    await tick();
    assert.equal(res.state.airQuality, null);
    pending[1].resolve({
      latitude: 39.9,
      longitude: 116.4,
      status: "available",
      airQuality: { status: "available", aqi: 42, category: "优" },
      alerts: { status: "available", items: [] },
      minutely: { status: "available", summary: "未来2小时无降水", items: [{ fxTime: "2026-11-09T12:05+08:00", precip: 0, type: "rain" }] },
      indices: { status: "available", items: [{ type: "1", name: "运动指数", category: "适宜", text: "适宜户外运动" }] }
    });
    await tick();
    assert.equal(res.state.airQuality.aqi, 42);
    assert.equal(res.state.indices.length, 1);
    token.value = "user-b";
    await tick();
    assert.equal(pending[2].tok, "user-b");
    assert.equal(res.state.airQuality, null);
  } finally {
    scope.stop();
  }
});

test("the first forecast reuses pending and recent insights without suppressing a manual refresh", async () => {
  const scope = effectScope();
  const city = ref({ latitude: 36.67, longitude: 117, isLocationFallback: true });
  const weather = ref(null);
  const calls = [];
  const insights = scope.run(() => useWeatherInsights({
    city, weather, token: () => "session", scope: () => "user",
    request: (token, latitude, longitude, options, signal) => new Promise(resolve => {
      calls.push({ options, signal, resolve });
    })
  }));
  try {
    assert.equal(calls.length, 0);
    city.value = { latitude: 36.67, longitude: 117 };
    await tick();
    assert.equal(calls.length, 1);
    weather.value = { fetchedAt: "2026-12-30T08:00:00Z" };
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].signal.aborted, false);
    calls[0].resolve({ ...city.value, status: "available", airQuality: { status: "available", aqi: 38 } });
    await tick();
    weather.value = { fetchedAt: "2026-12-30T08:01:00Z" };
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(insights.state.airQuality.aqi, 38);
    const refresh = insights.refresh();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].options.refresh, true);
    calls[1].resolve({ ...city.value, status: "available", airQuality: { status: "available", aqi: 42 } });
    await refresh;
    assert.equal(insights.state.airQuality.aqi, 42);
  } finally {
    scope.stop();
  }
});
