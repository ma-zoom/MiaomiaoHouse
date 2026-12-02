<script setup>
import { computed, ref } from "vue";
import { CloudRain, ChevronRight } from "@lucide/vue";

const props = defineProps({
  minutely: { type: Object, default: null },
  loading: Boolean
});

const dialog = ref(null);
const trigger = ref(null);
const selectedIndex = ref(-1);

const bars = computed(() => {
  const items = props.minutely?.items || [];
  if (!items.length) return [];
  const maxPrecip = Math.max(0.5, ...items.map((item) => Number(item.precip) || 0));
  return items.slice(0, 24).map((item, idx) => {
    const precip = Number(item.precip) || 0;
    const match = String(item.fxTime || "").match(/T(\d{2}:\d{2})/);
    const time = match ? match[1] : `+${(idx + 1) * 5}m`;
    const heightPct = precip <= 0 ? 8 : Math.max(18, Math.round((precip / maxPrecip) * 100));
    return {
      idx,
      time,
      precip,
      type: item.type === "snow" ? "降雪" : "降雨",
      heightPct,
      hasRain: precip > 0
    };
  });
});

const hasRain = computed(() => bars.value.some((b) => b.hasRain));
const peak = computed(() => bars.value.reduce((best, cur) => (cur.precip > (best?.precip || 0) ? cur : best), null));
const focusedBar = computed(() => {
  if (selectedIndex.value >= 0 && bars.value[selectedIndex.value]) return bars.value[selectedIndex.value];
  return peak.value || bars.value[0] || null;
});

function openDetails() {
  if (!bars.value.length || dialog.value?.open) return;
  dialog.value?.showModal();
}

function closeDetails() {
  dialog.value?.close();
}
</script>

<template>
  <section class="weather-minutely-card weather-glass-panel weather-stage-card" aria-label="未来2小时分钟级降水">
    <header class="minutely-header">
      <div class="minutely-title-group">
        <CloudRain :size="14" class="minutely-icon" aria-hidden="true" />
        <h4>未来 2 小时降水</h4>
        <span class="minutely-tag">5分钟级</span>
      </div>
      <button
        ref="trigger"
        type="button"
        class="minutely-detail-btn"
        :disabled="!bars.length"
        @click="openDetails"
      >
        <span>详情</span>
        <ChevronRight :size="13" aria-hidden="true" />
      </button>
    </header>

    <div v-if="bars.length" class="minutely-body">
      <div class="minutely-summary-row">
        <p class="minutely-summary" :title="minutely?.summary">
          {{ minutely?.summary || (hasRain ? "未来两小时预计有降水" : "未来两小时无降水") }}
        </p>
        <span v-if="focusedBar" class="minutely-readout">
          {{ focusedBar.time }} · {{ focusedBar.precip.toFixed(2) }}mm
        </span>
      </div>

      <div class="minutely-bars" role="img" :aria-label="minutely?.summary || '未来2小时降水柱状图'" @mouseleave="selectedIndex = -1">
        <button
          v-for="bar in bars"
          :key="bar.idx"
          type="button"
          class="minutely-bar-col"
          :class="{ 'is-wet': bar.hasRain, 'is-active': selectedIndex === bar.idx }"
          :title="`${bar.time} ${bar.type} ${bar.precip} mm`"
          :aria-label="`${bar.time} ${bar.type} ${bar.precip} 毫米`"
          @mouseenter="selectedIndex = bar.idx"
          @focus="selectedIndex = bar.idx"
          @click="selectedIndex = bar.idx"
        >
          <span class="minutely-bar-fill" :style="{ height: `${bar.heightPct}%` }"></span>
        </button>
      </div>

      <div class="minutely-axis">
        <span>现在</span>
        <span>30分</span>
        <span>60分</span>
        <span>90分</span>
        <span>120分</span>
      </div>
    </div>

    <div v-else class="minutely-empty" :aria-busy="loading">
      <strong>{{ loading ? "正在获取…" : "暂无分钟级降水" }}</strong>
      <span>{{ loading ? "短临雷达数据加载中" : "当前区域暂未返回2小时分钟级预报" }}</span>
    </div>

    <Teleport to="body">
      <dialog
        ref="dialog"
        class="weather-insight-dialog"
        aria-labelledby="weather-minutely-dialog-title"
        @click.self="closeDetails"
        @close="trigger?.focus({ preventScroll: true })"
      >
        <header class="insight-dialog-header">
          <div>
            <h2 id="weather-minutely-dialog-title">未来 2 小时分钟级降水</h2>
            <p>{{ minutely?.summary || "逐 5 分钟降水强度预报" }}</p>
          </div>
          <button type="button" class="insight-dialog-close" aria-label="关闭分钟级降水详情" @click="closeDetails">×</button>
        </header>

        <div class="minutely-dialog-list">
          <div v-for="bar in bars" :key="bar.idx" class="minutely-dialog-row">
            <span class="minutely-dialog-time">{{ bar.time }}</span>
            <div class="minutely-dialog-track" aria-hidden="true">
              <div class="minutely-dialog-fill" :class="{ 'is-wet': bar.hasRain }" :style="{ width: `${bar.hasRain ? bar.heightPct : 0}%` }"></div>
            </div>
            <strong class="minutely-dialog-val">{{ bar.precip.toFixed(2) }} mm</strong>
          </div>
        </div>
      </dialog>
    </Teleport>
  </section>
</template>

<style scoped>
.weather-minutely-card {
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
.minutely-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.minutely-title-group { display: flex; align-items: center; gap: 6px; min-width: 0; }
.minutely-title-group h4 { margin: 0; font-size: 13px; font-weight: 700; line-height: 1.2; white-space: nowrap; }
.minutely-icon { color: #0284c7; flex-shrink: 0; }
.minutely-tag { font-size: 10px; color: #64748b; white-space: nowrap; }
.minutely-detail-btn {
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
.minutely-detail-btn:disabled { opacity: 0.45; cursor: default; }
.minutely-detail-btn:hover:not(:disabled) { text-decoration: underline; }
.minutely-detail-btn:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; border-radius: 4px; }

.minutely-body { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.minutely-summary-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
.minutely-summary {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  color: #334155;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.minutely-readout {
  font-size: 10.5px;
  font-weight: 700;
  color: #0284c7;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.minutely-bars {
  display: grid;
  grid-template-columns: repeat(24, minmax(0, 1fr));
  align-items: end;
  gap: 2px;
  height: 36px;
  padding: 4px 2px 0;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.28);
}
.minutely-bar-col {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.minutely-bar-fill {
  width: 100%;
  border-radius: 2px 2px 0 0;
  background: rgba(148, 163, 184, 0.35);
  transition: background-color 140ms ease, height 220ms ease;
}
.minutely-bar-col.is-wet .minutely-bar-fill {
  background: linear-gradient(180deg, #38bdf8, #0284c7);
}
.minutely-bar-col.is-active .minutely-bar-fill {
  background: #0f766e;
}
.minutely-axis {
  display: flex;
  justify-content: space-between;
  font-size: 9.5px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}
.minutely-empty {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  min-height: 56px;
}
.minutely-empty strong { font-size: 13px; color: #475569; }
.minutely-empty span { font-size: 11px; color: #64748b; }

:global(html.dark .weather-minutely-card),
:global(.weather-local-night .weather-minutely-card) { color: #e2e8f0; }
:global(html.dark .minutely-icon),
:global(.weather-local-night .minutely-icon),
:global(html.dark .minutely-readout),
:global(.weather-local-night .minutely-readout) { color: #60baff; }
:global(html.dark .minutely-detail-btn),
:global(.weather-local-night .minutely-detail-btn) { color: #5eead4; }
:global(html.dark .minutely-summary),
:global(.weather-local-night .minutely-summary) { color: #e2e8f0; }
:global(html.dark .minutely-tag),
:global(.weather-local-night .minutely-tag),
:global(html.dark .minutely-axis),
:global(.weather-local-night .minutely-axis),
:global(html.dark .minutely-empty strong),
:global(.weather-local-night .minutely-empty strong),
:global(html.dark .minutely-empty span),
:global(.weather-local-night .minutely-empty span) { color: #b4c4d8; }
:global(html.dark .minutely-bars),
:global(.weather-local-night .minutely-bars) { background: rgba(15, 23, 42, 0.34); }

.weather-insight-dialog {
  box-sizing: border-box;
  width: min(500px, calc(100% - 24px));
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
.insight-dialog-header { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; }
.insight-dialog-header h2 { margin: 0; font-size: 18px; font-weight: 700; }
.insight-dialog-header p { margin: 3px 0 0; font-size: 12px; color: #64748b; }
.insight-dialog-close { flex-shrink: 0; width: 44px; height: 44px; border-radius: 12px; border: 1px solid #cbd5e1; background: transparent; font-size: 24px; cursor: pointer; }
.minutely-dialog-list { display: flex; flex-direction: column; gap: 8px; }
.minutely-dialog-row { display: grid; grid-template-columns: 48px minmax(0, 1fr) 68px; align-items: center; gap: 10px; font-size: 12px; }
.minutely-dialog-time { font-variant-numeric: tabular-nums; color: #64748b; }
.minutely-dialog-track { height: 8px; border-radius: 999px; background: rgba(148, 163, 184, 0.18); overflow: hidden; }
.minutely-dialog-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #38bdf8, #0284c7); }
.minutely-dialog-val { text-align: right; font-variant-numeric: tabular-nums; }

:global(html.dark .weather-insight-dialog) { background: #172638; color: #e2e8f0; border-color: #334155; color-scheme: dark; }
:global(html.dark .insight-dialog-header p),
:global(html.dark .minutely-dialog-time) { color: #b4c4d8; }
:global(html.dark .insight-dialog-close) { border-color: #475569; color: #e2e8f0; }

@media (min-width: 1280px) {
  .weather-minutely-card { padding: 8px 12px; gap: 4px; }
  .minutely-detail-btn { min-height: 20px; }
  .minutely-body { flex: 1 1 0; min-height: 0; gap: 3px; }
  .minutely-bars { flex: 1 1 0; height: auto; min-height: 28px; }
}
@media (min-width: 1280px) and (max-height: 800px) {
  .weather-minutely-card { padding: 7px 10px; gap: 3px; }
  .minutely-bars { min-height: 22px; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .weather-minutely-card { padding: 12px; border-radius: 16px; }
  .minutely-title-group h4 { font-size: 15px; }
  .minutely-detail-btn { min-height: 44px; min-width: 44px; justify-content: flex-end; font-size: 13px; }
  .minutely-summary { white-space: normal; font-size: 13px; }
  .minutely-bars { height: 44px; }
  .weather-insight-dialog {
    width: 100%;
    max-width: 720px;
    margin-bottom: 0;
    border-radius: 24px 24px 0 0;
    padding: 18px max(16px, env(safe-area-inset-right)) calc(18px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  }
}
@media (max-width: 480px) {
  .minutely-summary-row { flex-wrap: wrap; gap: 3px 8px; }
  .minutely-summary { flex: 1 1 100%; }
}
</style>
