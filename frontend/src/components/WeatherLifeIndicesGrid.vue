<script setup>
import { computed, ref } from "vue";
import { Activity, Car, Shirt, Sun, Smile, ShieldAlert, Navigation, Umbrella, ChevronRight } from "@lucide/vue";
import { indexCategoryTone } from "../utils/weatherInsights.js";

const props = defineProps({
  indices: { type: Array, default: () => [] },
  loading: Boolean
});

const dialog = ref(null);
const activeIndex = ref(null);
const trigger = ref(null);

const iconMap = {
  "1": Activity,
  "2": Car,
  "3": Shirt,
  "5": Sun,
  "8": Smile,
  "9": ShieldAlert,
  "15": Navigation,
  "16": Umbrella
};

const shortName = (name) => String(name || "").replace(/指数$/, "");

const FEATURED_TYPES = ["1", "2", "9", "15"];

const orderedItems = computed(() => {
  const all = (props.indices || []).map((item) => ({
    ...item,
    shortName: shortName(item.name),
    tone: indexCategoryTone(item.category),
    icon: iconMap[String(item.type)] || Activity
  }));
  const primary = [];
  const rest = [];
  for (const type of FEATURED_TYPES) {
    const found = all.find((item) => String(item.type) === type);
    if (found) primary.push({ ...found, isSecondary: false });
  }
  const pickedSet = new Set(primary.map((item) => String(item.type)));
  for (const item of all) {
    if (!pickedSet.has(String(item.type))) rest.push(item);
  }
  if (!primary.length) {
    return all.map((item, idx) => ({ ...item, isSecondary: idx >= 4 }));
  }
  return [...primary, ...rest.map((item) => ({ ...item, isSecondary: true }))];
});

const items = orderedItems;

function openDialog(item = null) {
  if (!items.value.length) return;
  activeIndex.value = item;
  if (!dialog.value?.open) dialog.value?.showModal();
}

function closeDialog() {
  dialog.value?.close();
}
</script>

<template>
  <section class="weather-indices-section" aria-label="和风生活指数">
    <header class="indices-header">
      <h4>生活指数</h4>
      <button
        ref="trigger"
        type="button"
        class="indices-all-btn"
        :disabled="!items.length"
        @click="openDialog(null)"
      >
        <span>全部 {{ items.length }} 项</span>
        <ChevronRight :size="12" aria-hidden="true" />
      </button>
    </header>

    <div v-if="items.length" class="indices-grid" :class="{ 'has-few-indices': items.length <= 8 }">
      <button
        v-for="item in items"
        :key="item.type + item.name"
        type="button"
        class="index-tile"
        :class="[`is-${item.tone}`, { 'is-secondary': item.isSecondary }]"
        :title="item.text || `${item.name}：${item.category}`"
        @click="openDialog(item)"
      >
        <div class="index-tile-top">
          <component :is="item.icon" :size="13" aria-hidden="true" />
          <span>{{ item.shortName }}</span>
        </div>
        <strong>{{ item.category || `等级${item.level}` }}</strong>
      </button>
    </div>

    <p v-else class="indices-empty" :aria-busy="loading">
      {{ loading ? "正在同步和风生活指数…" : "当前位置暂无生活指数数据" }}
    </p>

    <Teleport to="body">
      <dialog
        ref="dialog"
        class="weather-insight-dialog"
        aria-labelledby="weather-indices-dialog-title"
        @click.self="closeDialog"
        @close="trigger?.focus({ preventScroll: true })"
      >
        <header class="insight-dialog-header">
          <div>
            <h2 id="weather-indices-dialog-title">今日生活指数详情</h2>
            <p>由和风天气提供当日分项建议</p>
          </div>
          <button type="button" class="insight-dialog-close" aria-label="关闭生活指数详情" @click="closeDialog">×</button>
        </header>

        <div class="indices-dialog-list">
          <article
            v-for="item in items"
            :key="item.type + item.name"
            class="indices-dialog-card"
            :class="{ 'is-highlighted': activeIndex?.type === item.type }"
          >
            <div class="indices-dialog-top">
              <div class="indices-dialog-name">
                <component :is="item.icon" :size="16" aria-hidden="true" />
                <strong>{{ item.name }}</strong>
              </div>
              <span class="indices-dialog-cat" :class="`is-${item.tone}`">{{ item.category }}</span>
            </div>
            <p>{{ item.text || "暂无详细说明" }}</p>
          </article>
        </div>
      </dialog>
    </Teleport>
  </section>
</template>

<style scoped>
.weather-indices-section {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: 6px;
  border-top: 1px solid rgba(148, 163, 184, 0.22);
  padding-top: 8px;
  min-width: 0;
}
.indices-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.indices-header h4 { margin: 0; font-size: 11.5px; font-weight: 700; color: #334155; }
.indices-all-btn {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  min-height: 24px;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: #0f766e;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.indices-all-btn:disabled { opacity: 0.45; cursor: default; }
.indices-all-btn:hover:not(:disabled) { text-decoration: underline; }
.indices-all-btn:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; border-radius: 4px; }

.indices-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}
.index-tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: space-between;
  gap: 3px;
  padding: 5px 6px;
  border-radius: 9px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(255, 255, 255, 0.36);
  text-align: left;
  cursor: pointer;
  min-width: 0;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.index-tile:hover { background: rgba(255, 255, 255, 0.62); }
.index-tile:focus-visible { outline: 2px solid #0f766e; outline-offset: 1px; }
.index-tile-top {
  display: flex;
  align-items: center;
  gap: 3px;
  width: 100%;
  font-size: 10px;
  color: #64748b;
}
.index-tile-top span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.index-tile strong {
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.index-tile.is-good strong { color: #059669; }
.index-tile.is-moderate strong { color: #d97706; }
.index-tile.is-caution strong { color: #e11d48; }
.index-tile.is-neutral strong { color: #334155; }

.indices-empty { margin: 2px 0; font-size: 11px; color: #64748b; }

:global(html.dark .indices-header h4),
:global(.weather-local-night .indices-header h4) { color: #e2e8f0; }
:global(html.dark .indices-all-btn),
:global(.weather-local-night .indices-all-btn) { color: #5eead4; }
:global(html.dark .index-tile),
:global(.weather-local-night .index-tile) {
  background: rgba(15, 23, 42, 0.34);
  border-color: rgba(148, 163, 184, 0.2);
}
:global(html.dark .index-tile-top),
:global(.weather-local-night .index-tile-top),
:global(html.dark .indices-empty),
:global(.weather-local-night .indices-empty) { color: #b4c4d8; }
:global(html.dark .index-tile.is-good strong),
:global(.weather-local-night .index-tile.is-good strong) { color: #34d399; }
:global(html.dark .index-tile.is-moderate strong),
:global(.weather-local-night .index-tile.is-moderate strong) { color: #fbbf24; }
:global(html.dark .index-tile.is-caution strong),
:global(.weather-local-night .index-tile.is-caution strong) { color: #fb7185; }
:global(html.dark .index-tile.is-neutral strong),
:global(.weather-local-night .index-tile.is-neutral strong) { color: #e2e8f0; }

.weather-insight-dialog {
  box-sizing: border-box;
  width: min(560px, calc(100% - 24px));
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
.indices-dialog-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.indices-dialog-card {
  padding: 12px;
  border-radius: 14px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(255, 255, 255, 0.72);
}
.indices-dialog-card.is-highlighted {
  border-color: #0f766e;
  box-shadow: 0 0 0 2px rgba(15, 118, 110, 0.16);
}
.indices-dialog-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.indices-dialog-name { display: flex; align-items: center; gap: 6px; font-size: 14px; }
.indices-dialog-cat { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: rgba(148, 163, 184, 0.16); }
.indices-dialog-cat.is-good { color: #059669; background: rgba(16, 185, 129, 0.14); }
.indices-dialog-cat.is-moderate { color: #d97706; background: rgba(245, 158, 11, 0.15); }
.indices-dialog-cat.is-caution { color: #e11d48; background: rgba(244, 63, 94, 0.14); }
.indices-dialog-card p { margin: 0; font-size: 12.5px; line-height: 1.55; color: #475569; }

:global(html.dark .weather-insight-dialog) { background: #172638; color: #e2e8f0; border-color: #334155; color-scheme: dark; }
:global(html.dark .insight-dialog-header p) { color: #b4c4d8; }
:global(html.dark .insight-dialog-close) { border-color: #475569; color: #e2e8f0; }
:global(html.dark .indices-dialog-card) { background: rgba(15, 23, 42, 0.45); border-color: #334155; }
:global(html.dark .indices-dialog-card p) { color: #cbd5e1; }

@container weather-life (min-width: 0px) {
  .weather-indices-section { flex: 1 1 0; min-height: 0; gap: 5px; padding-top: 7px; }
  .indices-all-btn { min-height: 20px; }
  .indices-grid { flex: 1 1 0; grid-auto-rows: minmax(0, 1fr); gap: 6px; min-height: 0; }
  .index-tile {
    justify-content: center;
    gap: 2px;
    padding: 3px 8px;
    border-color: rgb(148 163 184 / .2);
  }
  .index-tile-top { flex-shrink: 0; gap: 4px; font-size: 11px; line-height: 1.25; }
  .index-tile-top > svg { width: 13px; height: 13px; flex-shrink: 0; }
  .index-tile strong { flex-shrink: 0; font-size: 12px; font-weight: 600; line-height: 1.25; }
  .index-tile:is(.is-good, .is-moderate) strong { color: #334155; }
  .index-tile.is-caution strong { color: #9f3344; }
  :global(html.dark .index-tile:is(.is-good, .is-moderate) strong),
  :global(.weather-local-night .index-tile:is(.is-good, .is-moderate) strong) { color: #e2e8f0; }
  :global(html.dark .index-tile.is-caution strong),
  :global(.weather-local-night .index-tile.is-caution strong) { color: #f2a8af; }
}
.index-tile.is-secondary { display: none; }
@container weather-life (max-height: 304px) {
  .indices-grid { grid-auto-rows: minmax(min-content, 1fr); }
}
@container weather-life (min-height: 305px) and (max-height: 369px) {
  .weather-indices-section { gap: 4px; padding-top: 6px; }
  .indices-header h4 { font-size: 11.5px; }
  .indices-all-btn { min-height: 18px; font-size: 11px; }
  .indices-grid { gap: 5px; }
  .index-tile { gap: 1px; padding-block: 2px; }
  .index-tile.is-secondary { display: flex; }
}
@container weather-life (min-height: 370px) {
  .weather-indices-section { gap: 5px; padding-top: 7px; }
  .indices-header h4 { font-size: 12px; }
  .indices-all-btn { min-height: 20px; font-size: 11px; }
  .indices-grid { gap: 6px; }
  .index-tile { padding-inline: 9px; }
  .index-tile-top { font-size: 11.5px; }
  .index-tile strong { font-size: 12.5px; }
  .index-tile.is-secondary { display: flex; }
}
@container weather-life (min-width: 326px) and (min-height: 370px) {
  .indices-grid.has-few-indices { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .has-few-indices .index-tile { flex-direction: row; align-items: center; justify-content: space-between; gap: 8px; }
  .has-few-indices .index-tile-top { width: auto; flex: 1 1 auto; min-width: 0; }
}
@container weather-life (max-width: 325px) {
  .indices-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .index-tile, .index-tile.is-secondary { min-height: 24px; }
  .index-tile { flex-direction: row; align-items: center; justify-content: space-between; }
  .index-tile-top { width: auto; flex: 1 1 auto; justify-content: flex-start; min-width: 0; }
  .index-tile.is-secondary { display: none; }
}
@container weather-life (max-height: 260px) {
  .weather-indices-section { gap: 2px; padding-top: 4px; }
  .indices-header h4 { font-size: 11px; line-height: 15px; }
  .indices-all-btn { min-height: 15px; font-size: 10.5px; }
  .indices-grid { gap: 4px; }
  .index-tile { gap: 1px; padding: 2px 6px; }
  .index-tile-top { font-size: 11px; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .weather-indices-section { flex: 0 0 auto; min-height: auto; }
  .indices-header h4 { font-size: 13px; }
  .indices-all-btn { min-height: 44px; min-width: 44px; justify-content: flex-end; font-size: 13px; }
  .indices-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .index-tile { min-height: 52px; padding: 8px 10px; }
  .index-tile-top { font-size: 11px; }
  .index-tile strong { font-size: 13px; }
  .indices-dialog-list { grid-template-columns: minmax(0, 1fr); }
  .weather-insight-dialog {
    width: 100%;
    max-width: 720px;
    margin-bottom: 0;
    border-radius: 24px 24px 0 0;
    padding: 18px max(16px, env(safe-area-inset-right)) calc(18px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  }
}
</style>
