<script setup>
import { computed } from "vue";
import { temperatureChangeLabel } from "../../../shared/weatherComparison.mjs";

const props = defineProps({
  model: { type: Object, required: true },
  sidebar: Boolean
});
const emit = defineEmits(["retry"]);
const groups = computed(() => [
  { key: "yesterday", title: "今天比昨天", value: props.model.yesterday, pending: props.model.loading, empty: "昨日暂不可用" },
  { key: "tomorrow", title: "明天比今天", value: props.model.tomorrow, pending: false, empty: "预报暂不可用" }
]);
const deltaNumber = value => value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : "0";
const range = day => `${day.min}～${day.max}°C`;
const detail = group => group.value
  ? `${group.title}：最低温${temperatureChangeLabel(group.value.min)}，最高温${temperatureChangeLabel(group.value.max)}。${group.key === "yesterday" ? `昨日历史 ${range(group.value.baseline)}，今日预报 ${range(group.value.target)}，${props.model.locationName}地区参考` : `今日预报 ${range(group.value.baseline)}，明日预报 ${range(group.value.target)}`}`
  : group.pending ? "正在获取昨日温度" : group.empty;
</script>

<template>
  <div class="weather-temperature-comparison" :class="{ 'is-sidebar': sidebar }" aria-label="相邻日期气温变化" aria-live="polite" aria-atomic="true">
    <div v-for="group in groups" :key="group.key" class="weather-comparison-group" :class="'weather-comparison-group--' + group.key" :title="detail(group)">
      <div class="weather-comparison-label">
        <span class="weather-comparison-period">
          <span v-if="group.key === 'yesterday'">对比<strong>昨天</strong></span>
          <span v-else><strong>明天</strong>变化</span>
        </span>
        <small v-if="group.key === 'yesterday'" :title="model.yesterday ? model.locationName + '地区：今天比昨天' : '今天比昨天'">{{ model.yesterday ? '地区参考' : '今天比昨天' }}</small>
        <small v-else>相比今天</small>
      </div>
      <div v-if="group.value" class="weather-comparison-values" :aria-label="detail(group)">
        <span v-for="(label, field) in { min: '最低', max: '最高' }" :key="field" class="weather-comparison-value">
          <span class="weather-comparison-value-label">{{ label }}温</span>
          <strong :class="group.value[field] > 0 ? 'is-warmer' : group.value[field] < 0 ? 'is-cooler' : 'is-steady'">
            {{ deltaNumber(group.value[field]) }}<span class="weather-comparison-unit">°</span>
          </strong>
        </span>
      </div>
      <div v-else class="weather-comparison-empty" :aria-busy="group.pending">
        <span>{{ group.pending ? '正在获取温度…' : group.empty }}</span>
        <button v-if="!group.pending && group.key === 'yesterday'" type="button" @click="emit('retry')" aria-label="重新获取昨日温差">重试</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.weather-temperature-comparison {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  width: 100%;
  max-width: 640px;
  height: 44px;
  justify-self: end;
  min-width: 0;
  overflow: visible;
  border: 0;
  background: transparent;
  --comparison-text: #334155;
  --comparison-muted: #475569;
  --comparison-up: #b45309;
  --comparison-down: #0369a1;
  --comparison-neutral: #475569;
  --comparison-action: #0f766e;
  --comparison-future-ink: #0f766e;
  --comparison-border: rgb(100 116 139 / .18);
  color: var(--comparison-text);
}
.weather-comparison-group {
  display: grid;
  grid-template-columns: 70px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  height: 44px;
  min-width: 0;
  padding: 3px 10px;
}
.weather-comparison-group + .weather-comparison-group { border-left: 1px solid var(--comparison-border); }
.weather-comparison-label { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; white-space: nowrap; }
.weather-comparison-period { font-size: 13px; line-height: 18px; font-weight: 500; color: var(--comparison-text); }
.weather-comparison-period strong { font-weight: 600; }
.weather-comparison-group--tomorrow .weather-comparison-period strong { color: var(--comparison-future-ink); }
.weather-comparison-label small { font-size: 10px; line-height: 12px; font-weight: 400; color: var(--comparison-muted); }
.weather-comparison-values { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; align-items: center; min-height: 36px; white-space: nowrap; }
.weather-comparison-value { display: flex; flex-direction: column-reverse; align-items: center; justify-content: center; gap: 0; min-width: 0; }
.weather-comparison-value-label { font-size: 11px; line-height: 12px; color: var(--comparison-muted); }
.weather-comparison-value strong { font-size: 24px; line-height: 26px; font-weight: 800; letter-spacing: -.5px; font-variant-numeric: tabular-nums; }
.weather-comparison-unit { font-size: 16px; line-height: 1; font-weight: 600; margin-left: 1px; letter-spacing: 0; }
.is-warmer { color: var(--comparison-up); }
.is-cooler { color: var(--comparison-down); }
.is-steady { color: var(--comparison-neutral); }
.weather-comparison-empty { display: flex; align-items: center; flex-wrap: wrap; column-gap: 6px; min-height: 36px; font-size: 11px; line-height: 16px; color: var(--comparison-muted); }
.weather-comparison-empty button { position: relative; min-width: 24px; min-height: 24px; padding: 0 2px; text-decoration: underline; text-underline-offset: 3px; color: var(--comparison-action); cursor: pointer; }
.weather-comparison-empty button::after { content: ""; position: absolute; inset: -20px -10px 0; }
.weather-comparison-empty button:hover, .weather-comparison-empty button:active { text-decoration-thickness: 2px; }
.weather-comparison-empty button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; border-radius: 2px; }
:global(html.dark .weather-temperature-comparison), :global(.weather-local-night .weather-temperature-comparison) {
  --comparison-text: #e2e8f0; --comparison-muted: #b4c4d8; --comparison-up: #fbbf24; --comparison-down: #7dd3fc; --comparison-neutral: #cbd5e1; --comparison-action: #5eead4;
  --comparison-future-ink: #5eead4;
  --comparison-border: rgb(148 163 184 / .18);
}
@media (min-width: 1280px) and (max-width: 1600px) {
  .weather-temperature-comparison { height: 40px; }
  .weather-comparison-group { grid-template-columns: 52px minmax(0, 1fr); gap: 4px; height: 40px; padding-inline: 6px; }
  .weather-comparison-period { font-size: 11px; line-height: 14px; }
  .weather-comparison-label small { font-size: 9px; }
  .weather-comparison-values { gap: 3px; min-height: 32px; }
  .weather-comparison-value strong { font-size: 17px; line-height: 19px; }
  .weather-comparison-unit { font-size: 12px; }
  .weather-comparison-value-label { font-size: 9.5px; line-height: 11px; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (max-width: 960px) and (max-height: 500px) and (orientation: landscape) {
  .weather-temperature-comparison { max-width: none; height: 70px; }
  .weather-comparison-group { grid-template-columns: minmax(0, 1fr); grid-template-rows: 18px 44px; height: 70px; gap: 8px; padding: 0 10px; }
  .weather-comparison-group:first-child { padding-left: 0; }
  .weather-comparison-group:last-child { padding-right: 0; }
  .weather-comparison-label { flex-direction: row; align-items: center; justify-content: space-between; gap: 4px; }
  .weather-comparison-period { font-size: 13px; }
  .weather-comparison-label small { font-size: 10px; }
  .weather-comparison-values { min-height: 44px; gap: 6px; }
  .weather-comparison-value strong { font-size: 28px; line-height: 30px; }
  .weather-comparison-value-label { font-size: 11px; line-height: 14px; }
  .weather-comparison-empty { min-height: 44px; font-size: 10px; column-gap: 2px; }
}
@media (max-width: 359px) {
  .weather-temperature-comparison { height: 66px; }
  .weather-comparison-group { height: 66px; grid-template-rows: 18px 42px; gap: 6px; padding-inline: 8px; }
  .weather-comparison-label small { font-size: 9px; }
  .weather-comparison-period { font-size: 12px; }
  .weather-comparison-values { min-height: 42px; }
  .weather-comparison-value strong { font-size: 24px; line-height: 28px; }
  .weather-comparison-empty { min-height: 42px; }
}
.is-sidebar {
  max-width: none;
  height: 94px;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: repeat(2, minmax(0, 1fr));
}
.is-sidebar .weather-comparison-group {
  height: auto;
  grid-template-columns: minmax(63px, .9fr) minmax(0, 1.2fr);
  gap: 4px;
  padding: 3px 10px;
}
.is-sidebar .weather-comparison-group + .weather-comparison-group {
  border-left: 0;
  border-top: 1px solid var(--comparison-border);
}
.is-sidebar .weather-comparison-period {
  font-size: 13px;
  line-height: 16px;
  font-weight: 650;
}
.is-sidebar .weather-comparison-period strong { color: inherit; font-weight: inherit; }
.is-sidebar .weather-comparison-label small { font-size: 10px; }
.is-sidebar .weather-comparison-values { min-height: 0; gap: 4px; }
.is-sidebar .weather-comparison-value strong {
  font-size: 20px;
  line-height: 22px;
  font-weight: 700;
  letter-spacing: 0;
}
.is-sidebar .weather-comparison-unit { font-size: 12px; }
.is-sidebar .weather-comparison-value-label { font-size: 10px; line-height: 12px; }
.is-sidebar .weather-comparison-empty { min-height: 0; font-size: 10px; line-height: 14px; gap: 0 4px; }
.is-sidebar .weather-comparison-empty button::after { inset: -2px; }

@container weather-conditions (min-width: 232px) {
  .is-sidebar {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: minmax(0, 1fr);
    gap: 7px;
    padding: 7px;
  }
  .is-sidebar .weather-comparison-group {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    align-items: start;
    gap: 5px;
    padding: 6px 8px;
    border: 1px solid var(--comparison-border);
    border-radius: 9px;
    background: color-mix(in srgb, var(--comparison-border) 30%, transparent);
  }
  .is-sidebar .weather-comparison-group + .weather-comparison-group { border-left: 1px solid var(--comparison-border); }
  .is-sidebar .weather-comparison-label {
    flex-direction: row;
    align-items: baseline;
    justify-content: space-between;
    gap: 3px;
  }
  .is-sidebar .weather-comparison-label small { font-size: 9px; }
  .is-sidebar .weather-comparison-value {
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
  }
  .is-sidebar :is(.weather-comparison-values, .weather-comparison-empty) { align-self: center; }
  /* 与重试按钮等高，避免查询结束后温差提示重新居中。 */
  .is-sidebar .weather-comparison-empty[aria-busy="true"] { min-height: 24px; }
}

@container weather-conditions (max-height: 250px) {
  .is-sidebar { height: 70px; }
  .is-sidebar .weather-comparison-group { padding: 1px 8px; }
  .is-sidebar .weather-comparison-label { gap: 2px; }
  .is-sidebar .weather-comparison-period { font-size: 12px; line-height: 14px; }
  .is-sidebar .weather-comparison-label small { font-size: 9px; line-height: 11px; }
  .is-sidebar .weather-comparison-value strong { font-size: 17px; line-height: 18px; }
  .is-sidebar .weather-comparison-value-label { line-height: 11px; }
  .is-sidebar .weather-comparison-unit { font-size: 11px; }
}

@container weather-conditions (min-width: 232px) and (max-height: 250px) {
  .is-sidebar { gap: 5px; padding: 5px; }
  .is-sidebar .weather-comparison-group { gap: 2px; padding: 4px 5px; }
}
</style>
