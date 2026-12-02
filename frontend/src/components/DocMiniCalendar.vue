<script setup>
import { computed, nextTick, ref } from "vue";
import { ChevronLeft, ChevronRight, ChevronDown, RotateCcw, Loader2 } from "@lucide/vue";
import { calendarMonthDays, shiftCalendarMonth } from "../utils/docScheduleCalendar.js";

const props = defineProps({
  month: { type: String, required: true }, today: { type: String, required: true },
  selected: { type: String, default: "" }, days: { type: Array, default: () => [] },
  loading: Boolean, error: { type: String, default: "" }, busy: Boolean
});
const emit = defineEmits(["update:month", "select", "retry"]);
const calendar = ref(null), focused = ref("");
const mobileExpanded = ref(false);
const entries = computed(() => new Map(props.days.map(day => [day.date, day])));
const cells = computed(() => calendarMonthDays(props.month));
const weeks = computed(() => Array.from({ length: 6 }, (_, i) => cells.value.slice(i * 7, i * 7 + 7)));
const available = day => day.inMonth && entries.value.has(day.date);
const focusDate = computed(() => [focused.value, props.selected, props.today].find(date => cells.value.some(day => day.date === date && available(day))) || props.days[0]?.date);
const monthTitle = computed(() => `${props.month.slice(0, 4)}年${Number(props.month.slice(5))}月`);
function changeMonth(offset) { emit("update:month", shiftCalendarMonth(props.month, offset)); focused.value = ""; }
function label(day) {
  const record = entries.value.get(day.date);
  return `${day.date}${day.date === props.today ? '，今天' : ''}${day.date === props.selected ? '，已选中' : ''}，${record ? `${record.count}行日报` : '暂无日报'}`;
}
async function onKey(event, day) {
  const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  const offset = offsets[event.key];
  if (!offset) return;
  event.preventDefault();
  let index = cells.value.findIndex(cell => cell.date === day.date) + offset;
  while (index >= 0 && index < 42) {
    const target = cells.value[index];
    if (available(target)) {
      focused.value = target.date;
      await nextTick();
      calendar.value?.querySelector(`[data-calendar-date="${target.date}"]`)?.focus();
      return;
    }
    index += offset;
  }
}
</script>

<template>
  <section ref="calendar" class="doc-mini-calendar" :class="{ 'is-mobile-open': mobileExpanded }" :aria-label="`${monthTitle}日报日历`" :aria-busy="loading || busy">
    <button type="button" class="mini-calendar-mobile-toggle" :aria-expanded="mobileExpanded" @click="mobileExpanded = !mobileExpanded"><span>日历 <small>{{ monthTitle }}</small></span><ChevronDown :size="15" /></button>
    <div class="mini-calendar-body">
    <div class="mini-calendar-heading">
      <div class="mini-calendar-month" aria-live="polite"><span>{{ month.slice(0, 4) }}</span><strong>{{ Number(month.slice(5)) }}月</strong></div>
      <div class="mini-calendar-controls">
        <button type="button" aria-label="上个月" title="上个月" :disabled="busy || month === '1000-01'" @click="changeMonth(-1)"><ChevronLeft :size="14" /></button>
        <button type="button" class="mini-calendar-today" aria-label="回到本月" title="回到本月" :disabled="busy" @click="emit('update:month', today.slice(0, 7))">今</button>
        <button type="button" aria-label="下个月" title="下个月" :disabled="busy || month === '9999-12'" @click="changeMonth(1)"><ChevronRight :size="14" /></button>
      </div>
    </div>
    <div class="mini-calendar-grid" role="grid" :aria-label="monthTitle">
      <div class="mini-calendar-week" role="row"><span v-for="(day, i) in ['一','二','三','四','五','六','日']" :key="day" role="columnheader" :class="{ 'is-weekend': i > 4 }">{{ day }}</span></div>
      <div v-for="(week, index) in weeks" :key="index" class="mini-calendar-week" role="row">
        <div v-for="day in week" :key="day.date" role="gridcell" :aria-selected="day.date === selected">
          <button type="button" :data-calendar-date="day.date" :aria-label="label(day)" :title="label(day)"
            :aria-current="day.date === today ? 'date' : undefined"
            :tabindex="day.date === focusDate ? 0 : -1"
            :disabled="!available(day) || loading || busy"
            :class="{ 'is-outside': !day.inMonth, 'has-report': available(day), 'is-today': day.date === today, 'is-selected': day.date === selected }"
            @keydown="onKey($event, day)" @click="emit('select', day.date)">
            <span>{{ day.day }}</span><i v-if="available(day)" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </div>
    <div class="mini-calendar-caption" aria-live="polite">
      <span v-if="loading" class="mini-calendar-status"><Loader2 :size="11" class="animate-spin" />正在读取日期</span>
      <button v-else-if="error" type="button" class="mini-calendar-retry" @click="emit('retry')"><RotateCcw :size="11" />加载失败，重试</button>
      <span v-else-if="!days.length">本月暂无日报</span>
      <template v-else><span class="mini-calendar-legend"><i></i>有日报</span><span>{{ days.length }}天记录</span></template>
    </div>
    </div>
  </section>
</template>

<style scoped>
.doc-mini-calendar { flex: 0 0 auto; margin-top: 10px; padding-top: 11px; border-top: 1px solid #edf1f7; color: #334155; }
.mini-calendar-mobile-toggle { display: none; }
.mini-calendar-heading { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 7px; }
.mini-calendar-month { display: flex; align-items: baseline; gap: 6px; white-space: nowrap; }
.mini-calendar-month > span { color: #64748b; font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; }
.mini-calendar-month > strong { color: #1e293b; font-size: 16px; font-weight: 750; }
.mini-calendar-controls { display: flex; align-items: center; gap: 2px; }
.mini-calendar-controls button { display: inline-flex; width: 25px; height: 26px; align-items: center; justify-content: center; border: 0; border-radius: 8px; background: transparent; color: #64748b; cursor: pointer; transition: color 150ms, background-color 150ms; }
.mini-calendar-controls .mini-calendar-today { color: #2563eb; font-size: 11px; font-weight: 600; background: #eff6ff; }
.mini-calendar-controls button:hover:not(:disabled) { color: #2563eb; background: #eff6ff; }
.mini-calendar-controls button:disabled { opacity: .4; cursor: default; }
.mini-calendar-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; }
.mini-calendar-week > [role=columnheader] { display: flex; height: 21px; align-items: center; justify-content: center; color: #94a3b8; font-size: 10px; }
.mini-calendar-week > .is-weekend { color: #789aab; }
.mini-calendar-week [role=gridcell] { display: flex; justify-content: center; min-width: 0; padding-block: 1px; }
.mini-calendar-week button { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 27px; max-width: 100%; height: 27px; padding: 0; border: 1px solid transparent; border-radius: 50%; background: transparent; color: #a2afbf; font-size: 12px; line-height: 1; font-weight: 500; font-variant-numeric: tabular-nums; cursor: default; transition: background-color 140ms, color 140ms, border-color 140ms; }
.mini-calendar-week button.has-report { color: #334155; cursor: pointer; }
.mini-calendar-week button.is-outside { color: #d5dde8; }
.mini-calendar-week button > span { transform: translateY(-1px); }
.mini-calendar-week button i, .mini-calendar-legend i { width: 3px; height: 3px; border-radius: 50%; background: #14b8a6; }
.mini-calendar-week button i { position: absolute; bottom: 3px; }
.mini-calendar-week button.is-today { color: #2563eb; border-color: #93c5fd; background: #f8fbff; font-weight: 700; }
.mini-calendar-week button:hover:not(:disabled) { background: #eff6ff; color: #2563eb; }
.mini-calendar-week button.is-selected { background: #3b82f6; color: #fff; border-color: #3b82f6; font-weight: 700; box-shadow: 0 2px 5px rgb(59 130 246 / .14); }
.mini-calendar-week button.is-selected:hover:not(:disabled) { background: #2563eb; color: #fff; }
.mini-calendar-week button.is-selected i { background: #bfdbfe; }
.mini-calendar-controls button:focus-visible, .mini-calendar-week button:focus-visible, .mini-calendar-retry:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.mini-calendar-caption { display: flex; align-items: center; justify-content: space-between; min-height: 20px; margin-top: 5px; font-size: 10px; color: #94a3b8; }
.mini-calendar-legend, .mini-calendar-status, .mini-calendar-retry { display: inline-flex; align-items: center; gap: 5px; }
.mini-calendar-retry { padding: 0; border: 0; color: #64748b; background: none; cursor: pointer; font-size: inherit; }
:global(html.dark .doc-mini-calendar) { border-color: #293548; color: #cbd5e1; }
:global(html.dark .mini-calendar-month > strong) , :global(html.dark .mini-calendar-week button.has-report) { color: #e2e8f0; }
:global(html.dark .mini-calendar-month > span) , :global(html.dark .mini-calendar-caption) { color: #94a3b8; }
:global(html.dark .mini-calendar-week button) { color: #64748b; }
:global(html.dark .mini-calendar-week button.is-outside) { color: #39465a; }
:global(html.dark .mini-calendar-controls .mini-calendar-today) , :global(html.dark .mini-calendar-week button.is-today) , :global(html.dark .mini-calendar-controls button:hover:not(:disabled)) , :global(html.dark .mini-calendar-week button:hover:not(:disabled)) { color: #93c5fd; background: #1e3453; }
:global(html.dark .mini-calendar-week button.is-selected) { color: #fff; background: #2563eb; border-color: #3b82f6; }
@media (max-width: 1023px) {
  .doc-mini-calendar { margin-top: 12px; padding-top: 12px; }
  .mini-calendar-heading { margin-bottom: 8px; }
  .mini-calendar-month > strong { font-size: 18px; }
  .mini-calendar-controls { gap: 4px; }
  .mini-calendar-controls button { width: 44px; height: 44px; }
  .mini-calendar-week { gap: 2px; }
  .mini-calendar-week button { width: 100%; height: 44px; font-size: 13px; border-radius: 12px; }
  .mini-calendar-week button i { bottom: 6px; }
  .mini-calendar-caption { min-height: 25px; font-size: 11px; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (max-width: 960px) and (max-height: 500px) {
  .mini-calendar-mobile-toggle { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 44px; padding: 0; color: inherit; border: 0; background: transparent; font-size: 12px; font-weight: 650; cursor: pointer; }
  .mini-calendar-mobile-toggle small { margin-left: 7px; font-size: 11px; color: #94a3b8; font-weight: 400; }
  .mini-calendar-body { display: none; }
  .is-mobile-open .mini-calendar-body { display: block; padding-top: 5px; }
  .is-mobile-open .mini-calendar-mobile-toggle > svg { transform: rotate(180deg); }
}
@media (prefers-reduced-motion: reduce) { .doc-mini-calendar button { transition: none; } }
</style>
