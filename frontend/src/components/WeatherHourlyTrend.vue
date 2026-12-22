<script setup>
import { computed, onMounted, onUnmounted, ref, useId, watch } from "vue";
import { curvePaths, normalizeHourlyTrend, temperatureAxis } from "../utils/weatherHourlyTrend.js";

const props = defineProps({ weather: { type: Object, required: true }, now: { type: Date, required: true }, fillCard: Boolean });
const width = ref(600), selectedIndex = ref(0);
const plot = ref(null);
const plotHeight = ref(0);
const uid = `hourly-${useId().replace(/[^a-z0-9-]/gi, "")}`;
const points = computed(() => normalizeHourlyTrend(props.weather, props.now));
const selected = computed(() => points.value[Math.min(selectedIndex.value, points.value.length - 1)]);
const compact = computed(() => width.value >= 560);
const chartHeight = computed(() => {
  if (props.fillCard) return Math.max(88, plotHeight.value);
  if (width.value < 480) return 166;
  return compact.value ? 136 : 146;
});
const chart = computed(() => {
  const w = Math.max(240, width.value), h = chartHeight.value;
  const left = 38, right = w - 42, top = 12, bottom = h - 28;
  const axis = temperatureAxis(points.value);
  const yTemp = value => bottom - (value - axis.min) / (axis.max - axis.min) * (bottom - top);
  const yRain = value => bottom - value / 100 * (bottom - top);
  const first = points.value[0]?.timestamp || 0, span = Math.max(1, (points.value.at(-1)?.timestamp || first) - first);
  const x = point => left + (point.timestamp - first) / span * (right - left);
  const step = w < 400 ? 4 : 2;
  const ticks = [];
  for (const [i,point] of points.value.entries()) {
    if (i === 0 || i === points.value.length - 1 || (Number(point.time.slice(0, 2)) % step === 0 && x(point) - x(ticks.at(-1)) >= 32 && right - x(point) >= 32)) ticks.push(point);
  }
  return { w, h, left, right, top, bottom, axis, yTemp, yRain, x, ticks,
    temperature: curvePaths(points.value, "temp", yTemp, left, right, bottom),
    rain: curvePaths(points.value, "probability", yRain, left, right, bottom) };
});
const description = computed(() => {
  if (!selected.value) return "小时预报暂无数据";
  const extra = [
    selected.value.weatherText,
    selected.value.windDir ? `${selected.value.windDir}${selected.value.windScale ? selected.value.windScale + '级' : ''}` : "",
    selected.value.humidity != null ? `湿度 ${Math.round(selected.value.humidity)}%` : ""
  ].filter(Boolean).join("，");
  return `${selected.value.dayLabel}${selected.value.time}，温度 ${selected.value.temp == null ? '暂无数据' : selected.value.temp + '摄氏度'}，降雨概率 ${selected.value.probability == null ? '暂无数据' : selected.value.probability + '%'}${extra ? '，' + extra : ''}`;
});
function resetSelection() { selectedIndex.value = 0; }
watch([() => points.value[0]?.timestamp, () => points.value.length], resetSelection);
function startSelection(event) {
  if (event.pointerType !== "mouse") event.currentTarget.setPointerCapture?.(event.pointerId);
  choose(event);
}
function finishSelection(event) {
  if (event.pointerType !== "mouse") resetSelection();
}
function choose(event) {
  if (!points.value.length || (event.type === "pointermove" && event.pointerType !== "mouse" && !event.buttons)) return;
  const bounds = event.currentTarget.getBoundingClientRect(), target = (event.clientX - bounds.left) / bounds.width * chart.value.w;
  selectedIndex.value = points.value.reduce((best, point, i) => Math.abs(chart.value.x(point) - target) < Math.abs(chart.value.x(points.value[best]) - target) ? i : best, 0);
}
function keydown(event) {
  const move = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
  if (move != null || ["Home", "End"].includes(event.key)) {
    event.preventDefault(); selectedIndex.value = event.key === "Home" ? 0 : event.key === "End" ? points.value.length - 1 : Math.max(0, Math.min(points.value.length - 1, selectedIndex.value + move));
  }
}
let observer, resizeFrame;
function measurePlot() {
  const el = plot.value;
  if (!el || !el.clientWidth) return;
  width.value = el.clientWidth;
  if (props.fillCard) plotHeight.value = el.clientHeight;
}

// 工具栏换行会改变桌面图高，在同一次绘制前读回剩余空间。
watch([compact, () => props.fillCard], measurePlot, { flush: "post" });
onMounted(() => {
  measurePlot();
  observer = new ResizeObserver(([{ contentRect }]) => {
    // 手机图高由宽度决定，忽略 SVG 自身引起的高度变化。
    if (Math.round(contentRect.width) === width.value &&
        (!props.fillCard || Math.round(contentRect.height) === plotHeight.value)) return;
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(measurePlot);
  });
  observer.observe(plot.value);
});
onUnmounted(() => {
  observer?.disconnect();
  cancelAnimationFrame(resizeFrame);
});
</script>

<template>
  <div class="weather-hourly-trend" :class="{ 'fills-card': fillCard }">
    <div class="hourly-trend-toolbar" :class="{ 'is-narrow': !compact }">
      <p class="hourly-trend-readout" aria-live="polite" aria-atomic="true">
        <span>预报时段</span><strong>{{ selected?.dayLabel }} {{ selected?.time || '—' }}</strong>
        <b class="hourly-temperature">{{ selected?.temp == null ? '—' : Math.round(selected.temp) + '°' }}</b>
        <b class="hourly-probability">{{ selected?.probability == null ? '—' : Math.round(selected.probability) + '%' }}</b>
        <span v-if="selected?.weatherText" class="hourly-extra-chip">{{ selected.weatherText }}</span>
        <span v-if="selected?.windDir || selected?.humidity != null" class="hourly-extra-meta">
          {{ [selected.windDir ? `${selected.windDir}${selected.windScale ? selected.windScale + '级' : ''}` : '', selected.humidity != null ? `湿${Math.round(selected.humidity)}%` : ''].filter(Boolean).join(' · ') }}
        </span>
      </p>
      <div class="hourly-trend-legend" aria-label="曲线图例"><span><i></i>温度</span><span><i></i>降雨概率</span></div>
    </div>
    <div ref="plot" class="hourly-trend-plot">
    <div v-if="points.length" class="hourly-trend-interaction" tabindex="0" role="slider" aria-label="选择预报时段，使用左右方向键查看" :aria-valuemin="0" :aria-valuemax="points.length - 1" :aria-valuenow="selectedIndex" :aria-valuetext="description" @keydown="keydown" @pointerdown="startSelection" @pointermove="choose" @pointerup="finishSelection" @pointerleave="resetSelection" @pointercancel="resetSelection" @lostpointercapture="resetSelection" @blur="resetSelection">
      <svg class="hourly-trend-svg" :viewBox="`0 0 ${chart.w} ${chart.h}`" role="img" :aria-labelledby="`${uid}-title ${uid}-desc`">
        <title :id="`${uid}-title`">24小时温度和降雨概率变化趋势</title>
        <desc :id="`${uid}-desc`">横轴为当地时间，左轴为摄氏温度，右轴为降雨概率。橙色实线表示温度，蓝色虚线表示降雨概率。{{ description }}</desc>
        <defs>
          <linearGradient :id="`${uid}-temp`" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fb923c" stop-opacity=".24"/><stop offset="100%" stop-color="#fb923c" stop-opacity="0"/></linearGradient>
          <linearGradient :id="`${uid}-rain`" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2196f3" stop-opacity=".24"/><stop offset="100%" stop-color="#2196f3" stop-opacity="0"/></linearGradient>
        </defs>
        <g v-for="(tick, i) in chart.axis.ticks" :key="tick">
          <line :x1="chart.left" :x2="chart.right" :y1="chart.yTemp(tick)" :y2="chart.yTemp(tick)" class="hourly-grid-line"/>
          <text :x="chart.left - 8" :y="chart.yTemp(tick) + 4" text-anchor="end" class="hourly-axis-temperature">{{ tick }}°</text>
          <text :x="chart.right + 7" :y="chart.yTemp(tick) + 4" class="hourly-axis-rain">{{ i * 50 }}%</text>
        </g>
        <path v-for="(run,i) in chart.temperature" :key="`tf-${i}`" :d="run.fill" :fill="`url(#${uid}-temp)`"/>
        <path v-for="(run,i) in chart.rain" :key="`rf-${i}`" :d="run.fill" :fill="`url(#${uid}-rain)`"/>
        <path v-for="(run,i) in chart.temperature" :key="`tl-${i}`" :d="run.line" class="hourly-temperature-line"/>
        <path v-for="(run,i) in chart.rain" :key="`rl-${i}`" :d="run.line" class="hourly-rain-line"/>
        <g v-if="selected">
          <line :x1="chart.x(selected)" :x2="chart.x(selected)" :y1="chart.top" :y2="chart.bottom" class="hourly-selection-line"/>
          <circle v-if="selected.temp != null" :cx="chart.x(selected)" :cy="chart.yTemp(selected.temp)" r="4" class="hourly-selected-temperature"/>
          <circle v-if="selected.probability != null" :cx="chart.x(selected)" :cy="chart.yRain(selected.probability)" r="4" class="hourly-selected-rain"/>
        </g>
        <text v-for="(point,i) in chart.ticks" :key="point.timestamp" :x="chart.x(point)" :y="chart.bottom + 20" :text-anchor="i===0?'start':i===chart.ticks.length-1?'end':'middle'" class="hourly-axis-time">{{ point.time.slice(0,2) }}<tspan v-if="i>0 && point.date!==chart.ticks[i-1]?.date" class="hourly-axis-day"> {{ point.dayLabel }}</tspan></text>
      </svg>
    </div>
    <p v-else class="hourly-trend-empty">小时预报暂不可用</p>
    </div>
    <p class="hourly-trend-caption">未来24小时 · 当地时间<span v-if="!points.some(point=>point.probability!=null)"> · 降雨概率暂无数据</span><span v-else> · 点击或滑动查看时段</span></p>
  </div>
</template>

<style scoped>
.weather-hourly-trend { min-width:0; color:#475569; --trend-orange:#c65b0b; --trend-blue:#0878c6; }
.weather-hourly-trend.fills-card { display:grid; grid-template-rows:auto minmax(88px,1fr) auto; min-height:0; }
.fills-card .hourly-trend-interaction, .fills-card .hourly-trend-svg { height:100%; }
.fills-card .hourly-trend-empty { display:grid; place-items:center; height:100%; }
.fills-card .is-narrow .hourly-trend-readout { flex-wrap:wrap; gap:0 7px; }
.hourly-trend-toolbar { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:center; gap:8px; min-height:24px; }
.hourly-trend-readout { grid-column:2; display:flex; justify-content:center; align-items:baseline; gap:10px; margin:0; font-size:12px; line-height:20px; white-space:nowrap; flex:0 0 auto; }
.hourly-trend-readout strong { font-weight:600; }.hourly-trend-readout b { font-size:16px; font-variant-numeric:tabular-nums; }
.hourly-extra-chip { padding:1px 6px; border-radius:999px; background:rgb(148 163 184 / .16); font-size:11px; font-weight:600; }
.hourly-extra-meta { font-size:11px; opacity:.82; }
.hourly-temperature,.hourly-axis-temperature { color:var(--trend-orange);fill:var(--trend-orange); }.hourly-probability,.hourly-axis-rain { color:var(--trend-blue);fill:var(--trend-blue); }
.hourly-trend-legend { grid-column:3;justify-self:end;display:flex; gap:12px; font-size:11px; white-space:nowrap; }.hourly-trend-legend span { display:flex; align-items:center; gap:5px; }.hourly-trend-legend i { width:18px; border-top:3px solid #fb923c; border-radius:2px; }.hourly-trend-legend span+span i { border-top:3px dashed #2196f3; }
.hourly-trend-toolbar.is-narrow { display:flex; flex-direction:column; justify-content:center;gap:4px; }
.hourly-trend-toolbar.is-narrow .hourly-trend-readout { width:100%; }
.hourly-trend-toolbar.is-narrow .hourly-trend-legend { width:100%;justify-content:center; }
.hourly-trend-interaction { touch-action:pan-y; cursor:crosshair; border-radius:8px; }.hourly-trend-interaction:focus-visible { outline:2px solid #0f766e; outline-offset:3px; }
.hourly-trend-svg { display:block; width:100%; overflow:visible; font-size:11px; font-family:inherit; user-select:none; }
.hourly-grid-line { stroke:#94a3b8; stroke-opacity:.2; }.hourly-temperature-line { fill:none; stroke:#fb923c; stroke-width:3; stroke-linecap:round; }.hourly-rain-line { fill:none; stroke:#2196f3; stroke-width:2.5; stroke-dasharray:6 5; stroke-linecap:round; }
.hourly-selection-line { stroke:#94a3b8; stroke-opacity:.7; stroke-dasharray:4 4; }.hourly-selected-temperature { fill:#fb923c; stroke:#fff;stroke-width:1.5; }.hourly-selected-rain { fill:#2196f3;stroke:#fff;stroke-width:1.5; }
.hourly-axis-time { fill:currentColor; }.hourly-axis-day { font-size:9px; }.hourly-trend-caption { margin:0; font-size:10px; line-height:16px; color:#64748b; }.hourly-trend-empty { padding:30px 0; text-align:center; }
:global(html.dark .weather-hourly-trend),:global(.weather-local-night .weather-hourly-trend) { color:#cbd5e1; --trend-orange:#fdba74;--trend-blue:#60baff; }
:global(html.dark .hourly-trend-caption),:global(.weather-local-night .hourly-trend-caption) { color:#b4c4d8; }
@media(max-width:820px){ .hourly-trend-toolbar { display:flex;flex-direction:column;justify-content:center;gap:4px; }.hourly-trend-readout { width:100%;font-size:12px;gap:6px;flex-wrap:wrap; }.hourly-trend-readout b {font-size:18px;}.hourly-trend-legend{width:100%;justify-content:center;font-size:11px;}.hourly-trend-caption{font-size:10px;text-align:center;} }
@media(max-width:480px){ .hourly-extra-meta { display:none; } }
@media (prefers-reduced-motion: reduce) {
  .weather-hourly-trend * { transition-property: none; }
}
</style>
