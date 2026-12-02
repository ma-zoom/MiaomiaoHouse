import { computed, ref, watch } from "vue";
import { weatherGridKey, WEATHER_REFRESH_COOLDOWN_MS, WEATHER_RETRY_COOLDOWN_MS } from "../../../shared/weatherRefreshPolicy.mjs";

export function createWeatherRefreshControl({ city, scope, token, storage, now = Date.now }) {
  const clock = ref(now()), deadline = ref(0);
  const grid = computed(() => weatherGridKey(city().latitude, city().longitude));
  const storageKey = () => `ma_weather_refresh_until:v2:${grid.value}`;
  const remainingSeconds = computed(() => Math.max(0, Math.ceil((deadline.value - clock.value) / 1000)));
  const countdown = computed(() => `${Math.floor(remainingSeconds.value / 60)}:${String(remainingSeconds.value % 60).padStart(2, "0")}`);
  function tick() { clock.value = now(); }
  function reload() {
    tick();
    const value = Number(storage.get(storageKey(), scope()));
    deadline.value = Number.isFinite(value) && value > clock.value && value <= clock.value + WEATHER_REFRESH_COOLDOWN_MS + 1000 ? value : 0;
  }
  function remember(until) {
    tick(); deadline.value = Math.max(clock.value, until);
    storage.set(storageKey(), scope(), String(deadline.value));
  }
  function accept(data, { fromCache = false } = {}) {
    const remaining = Number(data?.refreshRetryAfterSeconds);
    const reported = Date.parse(data?.refreshAfter || ""), fetchedLimit = Date.parse(data?.fetchedAt || "") + WEATHER_REFRESH_COOLDOWN_MS;
    const absolute = Number.isFinite(reported) && Number.isFinite(fetchedLimit) ? Math.min(reported, fetchedLimit) : Number.isFinite(reported) ? reported : fetchedLimit;
    const milliseconds = !fromCache && Number.isFinite(remaining) && data?.refreshRetryAfterSeconds != null
      ? remaining * 1000 : absolute - now();
    if (Number.isFinite(milliseconds)) remember(now() + Math.max(0, Math.min(WEATHER_REFRESH_COOLDOWN_MS, milliseconds)));
  }
  function begin() {
    tick();
    if (remainingSeconds.value) return false;
    reload();
    if (remainingSeconds.value) return false;
    remember(now() + WEATHER_REFRESH_COOLDOWN_MS);
    return true;
  }
  function fail(error) {
    const seconds = Number(error?.data?.retryAfterSeconds);
    remember(now() + (Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, WEATHER_REFRESH_COOLDOWN_MS) : WEATHER_RETRY_COOLDOWN_MS));
  }
  const stop = watch([grid, scope, token], reload, { immediate: true, flush: "sync" });
  return { remainingSeconds, countdown, tick, reload, begin, accept, fail, dispose: stop };
}
