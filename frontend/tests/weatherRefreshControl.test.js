import test from "node:test";
import assert from "node:assert/strict";
import { ref } from "vue";
import { createWeatherRefreshControl } from "../src/utils/weatherRefreshControl.js";
import { weatherGridKey } from "../../shared/weatherRefreshPolicy.mjs";

function fixture() {
  let clock = Date.parse("2026-11-09T04:00Z");
  const values = new Map(), city = ref({ latitude: 36.671234, longitude: 117.221234 }), scope = ref("alice"), token = ref("alice-token");
  const storage = { get: (key, scope) => values.get(`${scope}:${key}`), set: (key, scope, value) => values.set(`${scope}:${key}`, value) };
  const options = { city: () => city.value, scope: () => scope.value, token: () => token.value, storage, now: () => clock };
  const control = createWeatherRefreshControl(options);
  return { control, city, scope, token, options, advance(ms) { clock += ms; control.tick(); } };
}

test("a refresh reserves cooldown immediately, blocks double clicks, counts down and survives remounts", () => {
  const f = fixture();
  assert.equal(f.control.begin(), true);
  assert.equal(f.control.begin(), false);
  assert.equal(f.control.countdown.value, "3:00");
  f.advance(90_000);
  assert.equal(f.control.countdown.value, "1:30");
  const remount = createWeatherRefreshControl(f.options);
  assert.equal(remount.remainingSeconds.value, 90);
  f.advance(90_000);
  assert.equal(f.control.begin(), true);
  remount.dispose(); f.control.dispose();
});

test("server cooldowns are authoritative and failures have a shorter bounded backoff", () => {
  const f = fixture();
  f.control.accept({ refreshRetryAfterSeconds: 20 });
  assert.equal(f.control.remainingSeconds.value, 20);
  f.advance(20_000); assert.equal(f.control.begin(), true);
  f.control.fail(new Error("offline"));
  assert.equal(f.control.remainingSeconds.value, 60);
  f.control.fail({ data: { retryAfterSeconds: 170 } });
  assert.equal(f.control.remainingSeconds.value, 170);
  f.control.dispose();
});

test("restoring saved weather uses an absolute deadline and does not restart the old relative cooldown", () => {
  const f = fixture();
  f.control.accept({ refreshRetryAfterSeconds: 300, refreshAfter: "2026-11-09T04:01Z" }, { fromCache: true });
  assert.equal(f.control.remainingSeconds.value, 60);
  f.advance(61_000);
  f.control.accept({ refreshRetryAfterSeconds: 300, refreshAfter: "2026-11-09T04:01Z" }, { fromCache: true });
  assert.equal(f.control.remainingSeconds.value, 0);
  f.control.dispose();
});

test("cooldowns follow weather grid coordinates and stay isolated across accounts and other locations", () => {
  const f = fixture(); f.control.begin();
  f.city.value = { latitude: 36.674, longitude: 117.224 };
  assert.equal(f.control.begin(), false);
  f.city.value = { latitude: 39.9, longitude: 116.4 };
  assert.equal(f.control.remainingSeconds.value, 0);
  f.city.value = { latitude: 36.671234, longitude: 117.221234 };
  assert.equal(f.control.remainingSeconds.value, 180);
  f.scope.value = "bob"; f.token.value = "bob-token";
  assert.equal(f.control.remainingSeconds.value, 0);
  f.control.dispose();
});

test("another tab observes the shared deadline before it sends a manual refresh", () => {
  const f = fixture(), other = createWeatherRefreshControl(f.options);
  f.control.begin();
  assert.equal(other.begin(), false);
  assert.equal(other.remainingSeconds.value, 180);
  f.control.dispose(); other.dispose();
});

test("the active view still blocks repeated refreshes when browser storage is unavailable", () => {
  const f = fixture();
  const control = createWeatherRefreshControl({ ...f.options, storage: { get: () => null, set() {} } });
  assert.equal(control.begin(), true);
  assert.equal(control.begin(), false);
  assert.equal(control.remainingSeconds.value, 180);
  control.dispose(); f.control.dispose();
});

test("grid keys validate inputs and normalize tiny coordinate differences and negative zero", () => {
  assert.equal(weatherGridKey(36.671234, 117.221234), "36.67,117.22");
  assert.equal(weatherGridKey(-0.001, 0), "0.00,0.00");
  for (const pair of [["", 117], [true, 117], [91, 117], [36, "bad"]]) assert.equal(weatherGridKey(...pair), null);
});

test("old five-minute weather metadata cannot extend the new three-minute reuse window", () => {
  const f = fixture();
  f.control.accept({ fetchedAt: "2026-11-09T03:57Z", refreshAfter: "2026-11-09T04:02Z", refreshRetryAfterSeconds: 300 }, { fromCache: true });
  assert.equal(f.control.remainingSeconds.value, 0);
  assert.equal(f.control.begin(), true);
  assert.equal(f.control.remainingSeconds.value, 180);
  f.control.dispose();
});
