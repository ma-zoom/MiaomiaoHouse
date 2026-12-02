import { computed, onScopeDispose, reactive, watch } from "vue";
import { weatherGridKey } from "../../../shared/weatherRefreshPolicy.mjs";

const REUSE_MS = 5 * 60_000;

export function airQualityMeta(aq) {
  const aqi = Number(aq?.aqi);
  if (!Number.isFinite(aqi)) {
    return { label: "暂无", color: "#64748b", badgeBg: "rgba(100, 116, 139, 0.14)", percent: 0 };
  }
  const percent = Math.max(4, Math.min(100, Math.round((aqi / 300) * 100)));
  if (aqi <= 50) return { label: aq?.category || "优", color: "#10b981", badgeBg: "rgba(16, 185, 129, 0.16)", percent };
  if (aqi <= 100) return { label: aq?.category || "良", color: "#eab308", badgeBg: "rgba(234, 179, 8, 0.18)", percent };
  if (aqi <= 150) return { label: aq?.category || "轻度污染", color: "#f97316", badgeBg: "rgba(249, 115, 22, 0.18)", percent };
  if (aqi <= 200) return { label: aq?.category || "中度污染", color: "#ef4444", badgeBg: "rgba(239, 68, 68, 0.18)", percent };
  if (aqi <= 300) return { label: aq?.category || "重度污染", color: "#a855f7", badgeBg: "rgba(168, 85, 247, 0.18)", percent };
  return { label: aq?.category || "严重污染", color: "#be123c", badgeBg: "rgba(190, 18, 60, 0.20)", percent };
}

export function alertSeverityMeta(alert) {
  const colorCode = String(alert?.colorCode || "").toLowerCase();
  const severity = String(alert?.severity || "").toLowerCase();
  if (colorCode === "red" || severity === "extreme") {
    return { levelLabel: "红色预警", tone: "red", accent: "#dc2626", bg: "rgba(220, 38, 38, 0.16)", border: "rgba(220, 38, 38, 0.4)" };
  }
  if (colorCode === "orange" || severity === "severe") {
    return { levelLabel: "橙色预警", tone: "orange", accent: "#ea580c", bg: "rgba(234, 88, 12, 0.16)", border: "rgba(234, 88, 12, 0.4)" };
  }
  if (colorCode === "yellow" || severity === "moderate") {
    return { levelLabel: "黄色预警", tone: "yellow", accent: "#d97706", bg: "rgba(217, 119, 6, 0.16)", border: "rgba(217, 119, 6, 0.4)" };
  }
  if (colorCode === "blue" || severity === "minor") {
    return { levelLabel: "蓝色预警", tone: "blue", accent: "#2563eb", bg: "rgba(37, 99, 235, 0.15)", border: "rgba(37, 99, 235, 0.35)" };
  }
  return { levelLabel: "气象提醒", tone: "slate", accent: "#0f766e", bg: "rgba(15, 118, 110, 0.14)", border: "rgba(15, 118, 110, 0.3)" };
}

export function indexCategoryTone(category) {
  const text = String(category || "");
  if (/极|很|不宜|较差|高|强|易发/.test(text) && !/不易|较适宜|极适宜/.test(text)) return "caution";
  if (/较不宜|少发|中等|一般|弱/.test(text)) return "moderate";
  if (/适宜|舒适|较舒适|不易|优|良/.test(text)) return "good";
  return "neutral";
}

export function useWeatherInsights({ city, weather, token, scope, request }) {
  const state = reactive({
    loading: false,
    status: "idle",
    airQuality: null,
    alerts: [],
    minutely: null,
    indices: [],
    fetchedAt: ""
  });

  let revision = 0;
  let controller = null;
  let timer = 0;
  let activeKey = "";
  let checkedAt = 0;
  let destroyed = false;

  const grid = computed(() => {
    if (!city.value || city.value.isLocationFallback) return "";
    return weatherGridKey(city.value.latitude, city.value.longitude) || "";
  });

  const key = computed(() => {
    if (!grid.value || !token()) return "";
    return JSON.stringify([token(), scope(), grid.value]);
  });

  function resetData() {
    state.status = "idle";
    state.airQuality = null;
    state.alerts = [];
    state.minutely = null;
    state.indices = [];
    state.fetchedAt = "";
  }

  async function refresh(force = false) {
    const nextKey = key.value;
    const nowMs = Date.now();
    if (!force && nextKey && nextKey === activeKey && (state.loading || nowMs - checkedAt < REUSE_MS)) {
      return;
    }
    const version = ++revision;
    controller?.abort();
    clearTimeout(timer);
    if (nextKey !== activeKey) {
      resetData();
    }
    activeKey = nextKey;
    if (!nextKey || !request) {
      state.loading = false;
      return;
    }

    const lat = Number(city.value.latitude);
    const lon = Number(city.value.longitude);
    const expectedGrid = grid.value;
    checkedAt = nowMs;
    state.loading = true;
    controller = new AbortController();
    timer = setTimeout(() => controller.abort(), 9000);

    try {
      const data = await request(token(), lat, lon, { refresh: force }, controller.signal);
      if (destroyed || version !== revision || nextKey !== key.value) return;
      const responseGrid = weatherGridKey(data?.latitude, data?.longitude);
      if (responseGrid && responseGrid !== expectedGrid) return;

      state.status = data?.status || "unavailable";
      state.airQuality = data?.airQuality?.status === "available" ? data.airQuality : null;
      state.alerts = data?.alerts?.status === "available" && Array.isArray(data.alerts.items) ? data.alerts.items : [];
      state.minutely = data?.minutely?.status === "available" ? data.minutely : null;
      state.indices = data?.indices?.status === "available" && Array.isArray(data.indices.items) ? data.indices.items : [];
      state.fetchedAt = data?.fetchedAt || "";
    } catch {
      if (!destroyed && version === revision && state.status === "idle") {
        state.status = "unavailable";
      }
    } finally {
      if (!destroyed && version === revision) {
        clearTimeout(timer);
        state.loading = false;
      }
    }
  }

  watch([key, () => weather.value?.fetchedAt], ([nextKey], [prevKey]) => {
    const force = !!nextKey && nextKey === prevKey && !!weather.value?.fetchedAt;
    void refresh(force);
  }, { immediate: true });

  onScopeDispose(() => {
    destroyed = true;
    revision++;
    controller?.abort();
    clearTimeout(timer);
  });

  return { state, refresh: () => refresh(true) };
}
