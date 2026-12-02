<script setup>
import { computed, ref } from "vue";
import { Wind, ChevronRight } from "@lucide/vue";
import { airQualityMeta } from "../utils/weatherInsights.js";

const props = defineProps({
  airQuality: { type: Object, default: null },
  loading: Boolean
});

const dialog = ref(null);
const trigger = ref(null);

const meta = computed(() => airQualityMeta(props.airQuality));
const topPollutants = computed(() => {
  const list = props.airQuality?.pollutants || [];
  const order = ["pm2p5", "pm10", "o3", "no2", "so2", "co"];
  const sorted = [...list].sort((a, b) => {
    const ia = order.indexOf(a.code);
    const ib = order.indexOf(b.code);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  return sorted.slice(0, 3);
});

function openDetails() {
  if (!props.airQuality || dialog.value?.open) return;
  dialog.value?.showModal();
}

function closeDetails() {
  dialog.value?.close();
}
</script>

<template>
  <section class="weather-aq-card weather-glass-panel weather-stage-card" aria-label="空气质量">
    <header class="aq-header">
      <div class="aq-title-group">
        <Wind :size="14" class="aq-icon" aria-hidden="true" />
        <h4>空气质量</h4>
        <span v-if="airQuality?.standardName" class="aq-std">{{ airQuality.standardName }}</span>
      </div>
      <button
        ref="trigger"
        type="button"
        class="aq-detail-btn"
        :disabled="!airQuality"
        @click="openDetails"
      >
        <span>详情</span>
        <ChevronRight :size="13" aria-hidden="true" />
      </button>
    </header>

    <div v-if="airQuality" class="aq-body">
      <div class="aq-main-row">
        <div class="aq-score-wrap">
          <strong class="aq-score">{{ airQuality.aqiDisplay }}</strong>
          <span class="aq-badge" :style="{ color: meta.color, backgroundColor: meta.badgeBg }">
            {{ meta.label }}
          </span>
        </div>
        <span v-if="airQuality.primaryPollutant?.name" class="aq-primary">
          首要: {{ airQuality.primaryPollutant.name }}
        </span>
      </div>

      <div class="aq-meter-track" role="img" :aria-label="`空气质量指数 ${airQuality.aqiDisplay}，${meta.label}`">
        <span class="aq-meter-dot" :style="{ left: `${meta.percent}%`, borderColor: meta.color }"></span>
      </div>

      <div v-if="topPollutants.length" class="aq-pollutants">
        <div v-for="item in topPollutants" :key="item.code" class="aq-pollutant-pill">
          <span>{{ item.name }}</span>
          <strong>{{ item.value }}</strong>
        </div>
      </div>
      <p v-if="airQuality.health?.generalAdvice" class="aq-advice">
        {{ airQuality.health.generalAdvice }}
      </p>
    </div>

    <div v-else class="aq-empty" :aria-busy="loading">
      <strong>{{ loading ? "正在获取…" : "—" }}</strong>
      <span>{{ loading ? "空气质量数据加载中" : "当前位置暂未获取到空气质量数据" }}</span>
    </div>

    <Teleport to="body">
      <dialog
        ref="dialog"
        class="weather-insight-dialog"
        aria-labelledby="weather-aq-dialog-title"
        @click.self="closeDetails"
        @close="trigger?.focus({ preventScroll: true })"
      >
        <header class="insight-dialog-header">
          <div>
            <h2 id="weather-aq-dialog-title">空气质量详情</h2>
            <p>{{ airQuality?.standardName || "实时空气质量监测" }}</p>
          </div>
          <button type="button" class="insight-dialog-close" aria-label="关闭空气质量详情" @click="closeDetails">×</button>
        </header>

        <div v-if="airQuality" class="insight-dialog-body">
          <div class="aq-dialog-hero">
            <div>
              <span class="aq-dialog-label">实时 AQI</span>
              <div class="aq-dialog-score-row">
                <strong>{{ airQuality.aqiDisplay }}</strong>
                <span class="aq-badge" :style="{ color: meta.color, backgroundColor: meta.badgeBg }">{{ meta.label }}</span>
              </div>
            </div>
            <div v-if="airQuality.primaryPollutant?.name" class="aq-dialog-primary">
              <span>首要污染物</span>
              <strong>{{ airQuality.primaryPollutant.fullName || airQuality.primaryPollutant.name }}</strong>
            </div>
          </div>

          <div class="aq-meter-track aq-meter-track--lg" aria-hidden="true">
            <span class="aq-meter-dot" :style="{ left: `${meta.percent}%`, borderColor: meta.color }"></span>
          </div>

          <section v-if="airQuality.pollutants?.length" class="aq-dialog-section">
            <h3>污染物浓度</h3>
            <div class="aq-dialog-grid">
              <div v-for="item in airQuality.pollutants" :key="item.code" class="aq-dialog-tile">
                <span>{{ item.name }}</span>
                <strong>{{ item.value }} <small>{{ item.unit }}</small></strong>
                <em v-if="item.aqiDisplay">分指数 {{ item.aqiDisplay }}</em>
              </div>
            </div>
          </section>

          <section v-if="airQuality.health?.effect || airQuality.health?.generalAdvice || airQuality.health?.sensitiveAdvice" class="aq-dialog-section">
            <h3>健康影响与建议</h3>
            <p v-if="airQuality.health.effect" class="aq-dialog-text">{{ airQuality.health.effect }}</p>
            <p v-if="airQuality.health.generalAdvice" class="aq-dialog-text"><strong>一般人群：</strong>{{ airQuality.health.generalAdvice }}</p>
            <p v-if="airQuality.health.sensitiveAdvice" class="aq-dialog-text"><strong>敏感人群：</strong>{{ airQuality.health.sensitiveAdvice }}</p>
          </section>
        </div>
      </dialog>
    </Teleport>
  </section>
</template>

<style scoped>
.weather-aq-card {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 1rem;
  border: 1px solid rgba(255, 255, 255, 0.58);
  min-width: 0;
  color: #1e293b;
}
.aq-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.aq-title-group {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.aq-title-group h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
}
.aq-icon { color: #0f766e; flex-shrink: 0; }
.aq-std {
  font-size: 10px;
  color: #64748b;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.aq-detail-btn {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-height: 24px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #0f766e;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}
.aq-detail-btn:disabled { opacity: 0.45; cursor: default; }
.aq-detail-btn:hover:not(:disabled) { text-decoration: underline; }
.aq-detail-btn:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; border-radius: 4px; }

.aq-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.aq-main-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.aq-score-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
}
.aq-score {
  font-size: 24px;
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.aq-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  white-space: nowrap;
}
.aq-primary {
  font-size: 11px;
  font-weight: 600;
  color: #475569;
  white-space: nowrap;
}
.aq-meter-track {
  position: relative;
  height: 5px;
  border-radius: 999px;
  background: linear-gradient(90deg, #10b981 0%, #eab308 32%, #f97316 55%, #ef4444 75%, #a855f7 90%, #be123c 100%);
}
.aq-meter-track--lg { height: 8px; }
.aq-meter-dot {
  position: absolute;
  top: 50%;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #ffffff;
  border: 2.5px solid #10b981;
  transform: translate(-50%, -50%);
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.25);
}
.aq-pollutants {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}
.aq-pollutant-pill {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.36);
  font-size: 10px;
}
.aq-pollutant-pill span { color: #64748b; }
.aq-pollutant-pill strong { font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; }
.aq-advice {
  margin: 0;
  font-size: 10.5px;
  line-height: 1.35;
  color: #475569;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.aq-empty {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  min-height: 56px;
}
.aq-empty strong { font-size: 18px; color: #64748b; }
.aq-empty span { font-size: 11px; color: #64748b; }

:global(html.dark .weather-aq-card),
:global(.weather-local-night .weather-aq-card) {
  color: #e2e8f0;
}
:global(html.dark .aq-icon),
:global(.weather-local-night .aq-icon),
:global(html.dark .aq-detail-btn),
:global(.weather-local-night .aq-detail-btn) {
  color: #5eead4;
}
:global(html.dark .aq-std),
:global(.weather-local-night .aq-std),
:global(html.dark .aq-primary),
:global(.weather-local-night .aq-primary),
:global(html.dark .aq-advice),
:global(.weather-local-night .aq-advice),
:global(html.dark .aq-empty strong),
:global(.weather-local-night .aq-empty strong),
:global(html.dark .aq-empty span),
:global(.weather-local-night .aq-empty span),
:global(html.dark .aq-pollutant-pill span),
:global(.weather-local-night .aq-pollutant-pill span) {
  color: #b4c4d8;
}
:global(html.dark .aq-pollutant-pill),
:global(.weather-local-night .aq-pollutant-pill) {
  background: rgba(15, 23, 42, 0.32);
}

.weather-insight-dialog {
  box-sizing: border-box;
  width: min(520px, calc(100% - 24px));
  max-height: 88dvh;
  margin: auto;
  padding: 20px;
  border: 1px solid #dbe4ef;
  border-radius: 20px;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: #f8fafc;
  color: #1e293b;
  box-shadow: 0 24px 80px rgba(15, 23, 42, 0.28);
}
.weather-insight-dialog::backdrop { background: rgba(15, 23, 42, 0.52); }
.insight-dialog-header { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 16px; }
.insight-dialog-header h2 { margin: 0; font-size: 18px; font-weight: 700; }
.insight-dialog-header p { margin: 3px 0 0; font-size: 12px; color: #64748b; }
.insight-dialog-close {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  border: 1px solid #cbd5e1;
  background: transparent;
  font-size: 24px;
  cursor: pointer;
}
.insight-dialog-body { display: flex; flex-direction: column; gap: 16px; }
.aq-dialog-hero { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
.aq-dialog-label { font-size: 12px; color: #64748b; }
.aq-dialog-score-row { display: flex; align-items: center; gap: 10px; margin-top: 2px; }
.aq-dialog-score-row strong { font-size: 36px; line-height: 1; font-weight: 800; font-variant-numeric: tabular-nums; }
.aq-dialog-primary { text-align: right; display: flex; flex-direction: column; gap: 2px; }
.aq-dialog-primary span { font-size: 11px; color: #64748b; }
.aq-dialog-primary strong { font-size: 14px; font-weight: 700; }
.aq-dialog-section h3 { margin: 0 0 8px; font-size: 14px; font-weight: 700; }
.aq-dialog-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.aq-dialog-tile {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px;
  border-radius: 12px;
  background: rgba(148, 163, 184, 0.12);
}
.aq-dialog-tile span { font-size: 11px; color: #64748b; font-weight: 600; }
.aq-dialog-tile strong { font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
.aq-dialog-tile small { font-size: 10px; font-weight: 500; color: #64748b; }
.aq-dialog-tile em { font-style: normal; font-size: 10px; color: #0f766e; font-weight: 600; }
.aq-dialog-text { margin: 4px 0; font-size: 13px; line-height: 1.6; }

:global(html.dark .weather-insight-dialog) {
  background: #172638;
  color: #e2e8f0;
  border-color: #334155;
  color-scheme: dark;
}
:global(html.dark .insight-dialog-header p),
:global(html.dark .aq-dialog-label),
:global(html.dark .aq-dialog-primary span),
:global(html.dark .aq-dialog-tile span),
:global(html.dark .aq-dialog-tile small) {
  color: #b4c4d8;
}
:global(html.dark .aq-dialog-tile em) { color: #5eead4; }
:global(html.dark .insight-dialog-close) { border-color: #475569; color: #e2e8f0; }

@media (min-width: 1280px) {
  .weather-aq-card { padding: 8px 12px; gap: 4px; }
  .aq-detail-btn { min-height: 20px; }
  .aq-body { flex: 1 1 0; min-height: 0; justify-content: space-between; gap: 4px; }
  .aq-score { font-size: 22px; }
  .aq-pollutant-pill { padding: 2px 7px; }
}
@media (min-width: 1280px) and (max-height: 800px) {
  .weather-aq-card { padding: 7px 10px; gap: 3px; }
  .aq-advice { display: none; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .weather-aq-card {
    padding: 12px;
    border-radius: 16px;
  }
  .aq-title-group h4 { font-size: 15px; }
  .aq-detail-btn { min-height: 44px; min-width: 44px; justify-content: flex-end; font-size: 13px; }
  .aq-advice { white-space: normal; font-size: 12px; }
  .weather-insight-dialog {
    width: 100%;
    max-width: 720px;
    margin-bottom: 0;
    border-radius: 24px 24px 0 0;
    padding: 18px max(16px, env(safe-area-inset-right)) calc(18px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  }
  .aq-dialog-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
