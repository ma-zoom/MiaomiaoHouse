<script setup>
import { computed, ref } from "vue";
import { ChevronRight, Sparkles } from "@lucide/vue";
import { buildWeatherGuidance } from "../utils/weatherGuidance.js";
import WeatherClothingDetails from "./WeatherClothingDetails.vue";
const props = defineProps({ weather: { type: Object, required: true }, now: { type: Date, required: true }, insights: { type: Object, default: null } });
const guide = computed(() => buildWeatherGuidance(props.weather, props.now, props.insights));
const dialog = ref(null), trigger = ref(null);
</script>

<template>
  <div class="weather-life-guide">
    <div class="weather-life-header">
      <h3 class="weather-section-title text-md font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 select-none">
        <Sparkles class="text-amber-500 animate-pulse" :size="16" aria-hidden="true" />
        <span>出行与穿衣指南</span>
      </h3>
      <button ref="trigger" type="button" class="weather-guide-expand" @click="dialog.showModal()">
        <span>穿衣详情</span>
        <ChevronRight :size="12" aria-hidden="true" />
      </button>
    </div>
    <WeatherClothingDetails :guide="guide"/>
    <Teleport to="body">
      <dialog ref="dialog" class="weather-guide-dialog" aria-labelledby="weather-guide-dialog-title" @keydown.esc.stop.prevent="dialog.close()" @close="trigger?.focus({ preventScroll: true })">
        <header><div><h2 id="weather-guide-dialog-title">穿衣与出行建议</h2><p>结合体感与当日预报</p></div><button type="button" aria-label="关闭穿衣建议" @click="dialog.close()">×</button></header>
        <WeatherClothingDetails :guide="guide" full/>
      </dialog>
    </Teleport>
  </div>
</template>

<style scoped>
.weather-life-guide{min-height:0;display:flex;flex-direction:column;gap:6px;}
.weather-life-header{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;}
.weather-life-header h3{margin:0;font-size:14px;line-height:1.25;}
.weather-guide-expand{display:inline-flex;align-items:center;gap:1px;min-height:22px;font-size:11px;font-weight:600;color:#0f766e;background:none;border:0;padding:0 2px;cursor:pointer;flex-shrink:0;}
.weather-guide-expand:hover{text-decoration:underline;}
.weather-guide-expand:focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:4px;}
.weather-guide-dialog{box-sizing:border-box;width:min(560px,calc(100% - 24px));max-height:90vh;max-height:90dvh;margin:auto;padding:22px;border:1px solid #dbe4ef;border-radius:20px;overflow-y:auto;overscroll-behavior:contain;background:#f8fafc;color:#1e293b;box-shadow:0 24px 80px #0004;}.weather-guide-dialog::backdrop{background:rgb(15 23 42 / .55);}.weather-guide-dialog header{display:flex;justify-content:space-between;gap:16px;align-items:center;margin-bottom:18px;}.weather-guide-dialog h2{font-size:18px;font-weight:700;margin:0;}.weather-guide-dialog header p{font-size:12px;color:#64748b;margin:4px 0 0;}.weather-guide-dialog header button{flex-shrink:0;width:44px;height:44px;border-radius:12px;border:1px solid #cbd5e1;background:transparent;font-size:26px;cursor:pointer;}
:global(html.dark .weather-guide-dialog){background:#172638;color:#e2e8f0;border-color:#334155;color-scheme:dark;}:global(html.dark .weather-guide-dialog header p){color:#b4c4d8;}:global(html.dark .weather-guide-expand),:global(.weather-local-night .weather-guide-expand){color:#5eead4;}
@media(max-width:820px){.weather-life-header h3{font-size:15px;}.weather-guide-expand{min-height:44px;min-width:44px;justify-content:flex-end;font-size:13px;}.weather-life-guide{flex:0 0 auto;min-height:auto;gap:8px;}.weather-guide-dialog{padding:18px;}}
@container weather-life (min-width:0px){
  .weather-life-guide{flex:0 0 auto;}
  .weather-life-guide :deep(.weather-clothing-details){justify-content:flex-start;}
  .weather-guide-expand{flex-shrink:0;}
}
@media(min-width:1280px) and (max-height:875px){
  .weather-life-guide{gap:3px;}
  .weather-guide-expand{min-height:18px;font-size:10.5px;}
}
</style>
