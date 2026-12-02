import { computed, onScopeDispose, ref, watch } from "vue";
import { compareWeatherDays, forecastWeatherDay, normalizeWeatherDay, shiftWeatherDate, weatherDateAt } from "../../../shared/weatherComparison.mjs";

const closeCoordinates = (data, city) => data && city && Number.isFinite(data.latitude) && Number.isFinite(data.longitude)
  && data.latitude.toFixed(2) === Number(city.latitude).toFixed(2) && data.longitude.toFixed(2) === Number(city.longitude).toFixed(2);

export function useWeatherComparison({ weather, city, clock, token, scope, request, onRollover }) {
  const response = ref(null);
  const loading = ref(false);
  const activeKey = ref("");
  let revision = 0, controller, timer, checkedAt = 0, destroyed = false;
  const referenceDate = computed(() => weatherDateAt(clock.value, weather.value?.timezone || (Number.isFinite(weather.value?.utc_offset_seconds) ? undefined : city.value?.timezone), weather.value?.utc_offset_seconds));
  const key = computed(() => closeCoordinates(weather.value, city.value)
    ? JSON.stringify([token(), scope(), Number(city.value.latitude).toFixed(2), Number(city.value.longitude).toFixed(2), referenceDate.value, weather.value.sources?.daily || weather.value.source]) : "");

  async function refresh(force = false) {
    const nextKey = key.value;
    if (!force && nextKey === activeKey.value && (loading.value || clock.value.getTime() - checkedAt < (response.value?.historyStatus === "available" ? 15 : 5) * 60_000)) return;
    const version = ++revision;
    controller?.abort();
    clearTimeout(timer);
    loading.value = false;
    if (nextKey !== activeKey.value) response.value = null;
    activeKey.value = nextKey;
    if (!nextKey || (weather.value.sources?.daily || weather.value.source) !== "qweather" || !token()) return;
    checkedAt = clock.value.getTime();
    loading.value = true;
    controller = new AbortController();
    timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const data = await request(token(), city.value.latitude, city.value.longitude, controller.signal);
      if (destroyed || version !== revision || nextKey !== key.value) return;
      response.value = closeCoordinates(data, city.value) && data.source === "qweather" && data.unit === "celsius" && data.referenceDate === referenceDate.value ? data : null;
    } catch {
      if (!destroyed && version === revision) response.value = null;
    } finally {
      if (!destroyed && version === revision) {
        clearTimeout(timer);
        loading.value = false;
      }
    }
  }

  watch([key, () => weather.value, clock], () => { void refresh(); }, { immediate: true });
  watch(referenceDate, (date, previous) => {
    if (previous && date !== previous && closeCoordinates(weather.value, city.value)) onRollover?.();
  });
  onScopeDispose(() => {
    destroyed = true;
    revision++;
    controller?.abort();
    clearTimeout(timer);
  });

  const model = computed(() => {
    const date = referenceDate.value;
    const valid = key.value && key.value === activeKey.value && closeCoordinates(weather.value, city.value);
    const data = valid && response.value?.referenceDate === date ? response.value : null;
    const day = (value, expected) => value?.date === expected ? normalizeWeatherDay(value.date, value.min, value.max) : null;
    const regionalToday = data?.status === "available" ? day(data.today, date) : null;
    const yesterday = regionalToday && data.historyStatus === "available" ? day(data.yesterday, shiftWeatherDate(date, -1)) : null;
    const today = valid ? forecastWeatherDay(weather.value, date) : null;
    const tomorrow = valid ? forecastWeatherDay(weather.value, shiftWeatherDate(date, 1)) : null;
    // Regional history is compared only with the same region's forecast.
    // Tomorrow remains tied to the existing coordinate forecast and seven-day chart.
    return {
      yesterday: compareWeatherDays(yesterday, regionalToday),
      tomorrow: compareWeatherDays(today, tomorrow),
      locationName: yesterday ? data.locationName : "",
      loading: loading.value && !!valid,
      referenceDate: date
    };
  });
  return { model, refresh: () => refresh(true) };
}
