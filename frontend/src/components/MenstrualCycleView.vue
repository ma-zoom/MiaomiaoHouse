<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { CalendarDays, Clock3, Heart, CalendarHeart, CircleHelp, ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Plus, RefreshCw, Settings2, Pencil, Trash2 } from "@lucide/vue";
import { menstrualRequest } from "../api/client.js";
import { showAppToast } from "../utils/appToast.js";
import { createMenstrualCalendarCache } from "../utils/menstrualCalendarCache.js";
import { visibleCalendarCells, dateParts, monthRange, shiftDay, shiftMonth, periodAt, estimatedPeriodAt, calendarDateMark, optionLabel, FLOW_OPTIONS, PAIN_OPTIONS, SYMPTOM_OPTIONS, MOOD_OPTIONS } from "../utils/menstrualDate.js";
import MenstrualRecordEditor from "./MenstrualRecordEditor.vue";
import MenstrualDialog from "./MenstrualDialog.vue";
import { useSwipeNavigation } from "../utils/useSwipeNavigation.js";

const props = defineProps({ sessionToken: String, currentUser: Object });
const emit = defineEmits(["clear-data"]);
const profile = ref(null); const summary = ref(null); const month = ref(""); const selected = ref("");
const calendar = ref({ periods: [], dailyLogs: [] }); const day = ref(null); const history = ref({ items: [], nextCursor: null, total: 0 });
const tab = ref("calendar"); const loading = ref(true); const calendarLoading = ref(false); const dayLoading = ref(false); const historyLoading = ref(false);
const monthDirection = ref(1);
const viewKeys = ["calendar", "history", "stats"];
const canSwipe = () => !loading.value && !working.value && !editor.value && !hidden.value;
const monthSwipe = useSwipeNavigation({ enabled: () => canSwipe() && !calendarLoading.value,
  canStep: step => { const target = shiftMonth(month.value, step); return target >= "1900-01" && target <= "9999-12"; },
  onStep: step => moveMonth(step) });
const viewSwipe = useSwipeNavigation({ enabled: canSwipe,
  canStep: step => viewKeys.indexOf(tab.value) + step >= 0 && viewKeys.indexOf(tab.value) + step < viewKeys.length,
  onStep: step => setTab(viewKeys[viewKeys.indexOf(tab.value) + step]) });
const failure = ref(""); const dayError = ref(""); const historyError = ref(""); const calendarError = ref("");
const helpOpen = ref(false);
const dayPanel = ref(null);
const dayReadDate = ref("");
const hidden = ref(false); const checking = ref(false); const working = ref(false);
const editor = ref(null); const editorRef = ref(null); const deletion = ref(null); const deleteError = ref("");
let alive = true; let epoch = 0; let calendarEpoch = 0; let dayEpoch = 0; let historyEpoch = 0;
const calendarCache = createMenstrualCalendarCache(range => menstrualRequest(props.sessionToken, `/calendar?${new URLSearchParams(range)}`));
const today = computed(() => summary.value?.today || "");
const cells = computed(() => {
  const dates = visibleCalendarCells(month.value).map(cell => ({ ...cell, mark: cell.day ? calendarDateMark(calendar.value.periods, cell.key, summary.value) : null }));
  return dates.map((cell, index) => ({ ...cell,
    bandStart: !dates[index - 1]?.mark || /-(start|both)$/.test(cell.mark?.kind) || /-(end|both)$/.test(dates[index - 1]?.mark?.kind),
    bandEnd: !dates[index + 1]?.mark || /-(end|both)$/.test(cell.mark?.kind) || /-(start|both)$/.test(dates[index + 1]?.mark?.kind)
  }));
});
const selectedMark = computed(() => calendarDateMark(calendar.value.periods, selected.value, summary.value));
const calendarPrediction = computed(() => ["ready", "past"].includes(summary.value?.prediction?.status) ? summary.value.prediction : null);
const future = computed(() => selected.value > today.value);
const selectedPeriod = computed(() => periodAt(calendar.value.periods, selected.value, today.value));
const relatedPeriod = computed(() => selectedPeriod.value || estimatedPeriodAt(calendar.value.periods, selected.value, summary.value));
const latestEnd = computed(() => {
  const latest = summary.value?.latest;
  if (latest?.endDate) return latest.endDate;
  if (latest?.endState !== "unknown" || ["disabled", "paused"].includes(summary.value?.prediction?.status) || !summary.value?.periodDays) return null;
  return shiftDay(latest.startDate, summary.value.periodDays - 1);
});
const dailyDates = computed(() => new Set(calendar.value.dailyLogs.map((log) => log.date)));
const selectedTags = computed(() => [...SYMPTOM_OPTIONS, ...MOOD_OPTIONS].filter(([key]) => [...(day.value?.symptoms || []), ...(day.value?.moods || [])].includes(key)).map(([, label]) => label));
const estimateBasis = computed(() => summary.value?.source === "manual" ? `按你填写的 ${summary.value.cycleDays} 天间隔估算` : summary.value?.sampleCount ? `基于 ${summary.value.sampleCount} 个开始间隔${summary.value.sampleCount < 3 ? ' · 样本较少，仅初步参考' : ''}` : "暂按默认 28 天间隔估算，可在设置中修改");
const shortCountdown = computed(() => {
  const start = dateParts(calendarPrediction.value?.startDate);
  const current = dateParts(today.value);
  if (!start || !current) return "";
  const days = start.number - current.number;
  return days > 0 ? `${days}天后` : days === 0 ? "预计今天" : `已过${-days}天`;
});
function readableDate(value) {
  const parts = dateParts(value);
  if (!parts) return "—";
  return String(parts.year) === today.value.slice(0, 4) ? `${parts.month}月${parts.day}日` : `${parts.year}/${parts.month}/${parts.day}`;
}
function historyMeta(item) { return [item.periodDays ? `经期 ${item.periodDays} 天` : "", item.nextInterval ? `距下次开始 ${item.nextInterval} 天` : "", item.excludeNextInterval ? "不参与预测" : ""].filter(Boolean).join(" · "); }
const selectedWeekday = computed(() => dateParts(selected.value) ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][new Date(`${selected.value}T00:00:00Z`).getUTCDay()] : "");
const selectedStatus = computed(() => ({ "actual-start":"已记开始", "actual-both":"已记起止", "actual-end":"已记结束", "actual-range":"已记录", "current-end":"预计结束", "forecast-start":"预计开始", "forecast-both":"预计起止", "forecast-end":"预计结束", "forecast-range":"预计区间", "current-range":"本次区间 · 估算" }[selectedMark.value?.kind] || (dailyDates.value.has(selected.value) ? "有感受记录" : "当日详情")));
const selectedDescription = computed(() => {
  if (relatedPeriod.value) {
    const item = relatedPeriod.value;
    return `${readableDate(item.startDate)}开始${item.endDate ? `，${readableDate(item.endDate)}结束。` : "，尚未记录实际结束日期。"}`;
  }
  return selectedMark.value ? `${readableDate(calendarPrediction.value.startDate)}至${readableDate(calendarPrediction.value.endDate)}为预计区间。` : "";
});
function showClearData() { helpOpen.value = false; emit("clear-data"); }
const startStats = computed(() => summary.value?.startHistory);
const statsLimit = ref(12);
const visibleIntervals = computed(() => startStats.value?.intervals.slice(0, statsLimit.value) || []);
function intervalChange(days) { return days === null ? "首个间隔" : days === 0 ? "与前次相同" : `比前次${days > 0 ? "多" : "少"} ${Math.abs(days)} 天`; }
function cellLabel(cell) {
  if (!cell.day) return "";
  return [cell.key, cell.key === today.value ? "今天" : "", cell.key === selected.value ? "已选中" : "", cell.mark?.description, dailyDates.value.has(cell.key) ? "有每日记录" : ""].filter(Boolean).join("，");
}
async function loadDay() {
  const sequence = ++dayEpoch; const date = selected.value;
  day.value = null; dayError.value = ""; dayLoading.value = false; dayReadDate.value = "";
  if (!date || !profile.value?.enabled || !dayPanel.value?.open || future.value) return;
  dayLoading.value = true; dayError.value = ""; day.value = null;
  try {
    const result = await menstrualRequest(props.sessionToken, `/daily-logs/${date}`);
    if (alive && sequence === dayEpoch) { day.value = result.item; dayReadDate.value = date; }
  } catch (e) { if (alive && sequence === dayEpoch) dayError.value = e.message; }
  finally { if (alive && sequence === dayEpoch) dayLoading.value = false; }
}
function toggleDay(event) {
  if (event.target !== event.currentTarget) return;
  if (event.currentTarget.open) void loadDay();
}
async function loadCalendar() {
  const range = monthRange(month.value);
  if (!range || !profile.value?.enabled) return;
  const sequence = ++calendarEpoch;
  const target = month.value;
  const cached = calendarCache.peek(target);
  if (cached) { calendar.value = cached; calendarLoading.value = false; calendarError.value = ""; return; }
  calendarLoading.value = true; calendarError.value = "";
  try {
    const result = await calendarCache.get(target);
    if (alive && sequence === calendarEpoch) calendar.value = result;
  } catch (e) { if (alive && sequence === calendarEpoch) calendarError.value = e.message; }
  finally { if (alive && sequence === calendarEpoch) calendarLoading.value = false; }
}
async function loadHistory(append = false) {
  if (!profile.value?.enabled || (append && !history.value.nextCursor)) return;
  const sequence = ++historyEpoch;
  historyLoading.value = true; historyError.value = "";
  const query = new URLSearchParams({ limit: "20", ...(append ? { cursor: history.value.nextCursor } : {}) });
  try {
    const result = await menstrualRequest(props.sessionToken, `/periods?${query}`);
    if (alive && sequence === historyEpoch) history.value = { ...result, items: append ? [...history.value.items, ...result.items] : result.items };
  } catch (e) { if (alive && sequence === historyEpoch) historyError.value = e.message; }
  finally { if (alive && sequence === historyEpoch) historyLoading.value = false; }
}
async function refresh({ initial = false } = {}) {
  const sequence = ++epoch;
  calendarCache.clear(); calendarEpoch++; dayEpoch++;
  if (initial) loading.value = true;
  failure.value = "";
  try {
    const [settings, state] = await Promise.all([menstrualRequest(props.sessionToken, "/settings"), menstrualRequest(props.sessionToken, "/summary")]);
    if (!alive || sequence !== epoch) return;
    if (profile.value && settings.dataGeneration !== profile.value.dataGeneration) { editor.value = null; deletion.value = null; }
    profile.value = settings; summary.value = state;
    if (!selected.value) { selected.value = state.today; month.value = state.today.slice(0, 7); }
    if (settings.enabled) await Promise.all([loadCalendar(), loadDay(), ...(tab.value === "history" ? [loadHistory()] : [])]);
    else { calendar.value = { periods: [], dailyLogs: [] }; day.value = null; history.value = { items: [], nextCursor: null, total: 0 }; }
    if (alive && sequence === epoch) checking.value = false;
  } catch (e) { if (alive && sequence === epoch) failure.value = e.message; }
  finally { if (alive && sequence === epoch) loading.value = false; }
}
async function enable() {
  if (working.value) return;
  working.value = true; failure.value = "";
  try {
    await menstrualRequest(props.sessionToken, "/settings", { method: "PUT", body: { enabled: true, predictionEnabled: true, version: profile.value.version, dataGeneration: profile.value.dataGeneration } });
    if (alive) await refresh();
  } catch (e) { if (alive) failure.value = e.status === 0 ? "启用结果待确认，请刷新核对。" : e.message; }
  finally { if (alive) working.value = false; }
}
async function enablePrediction() {
  if (working.value) return;
  working.value = true;
  try {
    await menstrualRequest(props.sessionToken, "/settings", { method: "PUT", body: { predictionEnabled: true, version: profile.value.version, dataGeneration: profile.value.dataGeneration } });
    await refresh();
  } catch (e) { failure.value = e.status === 0 ? "开启结果待确认，请刷新核对。" : e.message; }
  finally { working.value = false; }
}
async function selectDate(date, focus = false) {
  if (!dateParts(date)) return;
  selected.value = date;
  if (month.value !== date.slice(0, 7)) { month.value = date.slice(0, 7); void loadCalendar(); }
  void loadDay();
  if (focus) { await nextTick(); document.querySelector(`[data-mc-date="${date}"]`)?.focus({ preventScroll: true }); }
}
function moveMonth(amount, focus = false) {
  const target = shiftMonth(month.value, amount);
  if (target < "1900-01" || target > "9999-12") return;
  monthDirection.value = amount;
  month.value = target; selected.value = `${target}-01`; void loadCalendar(); void loadDay();
  if (focus) void nextTick(() => document.querySelector(`[data-mc-date="${selected.value}"]`)?.focus({ preventScroll: true }));
}
function keyDate(event, date) {
  const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  if (event.key in offsets) { event.preventDefault(); const target = shiftDay(date, offsets[event.key]); if (target >= "1900-01-01" && target <= "9999-12-31") void selectDate(target, true); }
  else if (event.key === "PageUp" || event.key === "PageDown") { event.preventDefault(); moveMonth(event.key === "PageUp" ? -1 : 1, true); }
}
function setTab(value) { tab.value = value; if (value === "history") void loadHistory(); }
function openEditor(kind, initial = {}) { editor.value = { kind, initial: JSON.parse(JSON.stringify(initial)), key: Date.now() }; }
function recordStart() { openEditor("period", { startDate: today.value, endState: "unknown" }); }
async function saved() {
  editor.value = null;
  showAppToast("记录已保存", { type: "success", key: "menstrual-saved" });
  await refresh();
}
function requestDelete(kind, record) { deleteError.value = ""; deletion.value = { kind, record: JSON.parse(JSON.stringify(record)), generation: profile.value.dataGeneration }; }
async function confirmDelete() {
  if (working.value || !deletion.value) return;
  working.value = true; deleteError.value = "";
  const target = deletion.value;
  try {
    await menstrualRequest(props.sessionToken, target.kind === "period" ? `/periods/${target.record.id}` : `/daily-logs/${target.record.date}`, { method: "DELETE", body: { version: target.record.version, dataGeneration: target.generation } });
    if (alive) { deletion.value = null; showAppToast("记录已删除", { type: "success", key: "menstrual-deleted" }); await refresh(); }
  } catch (e) { if (alive) deleteError.value = e.status === 0 ? "删除结果待确认，请关闭后刷新核对。" : e.message; }
  finally { if (alive) working.value = false; }
}
function canLeave() { return !working.value && (editorRef.value?.canLeave() ?? true); }
function visibility() {
  if (document.hidden) { checking.value = true; return; }
  void refresh();
}
function pageshow(event) { if (event.persisted) { checking.value = true; void refresh(); } }
watch(() => props.sessionToken, () => {
  epoch++; calendarEpoch++; dayEpoch++; historyEpoch++;
  editor.value = null; deletion.value = null; profile.value = null; summary.value = null;
  calendar.value = { periods: [], dailyLogs: [] }; day.value = null; selected.value = ""; month.value = "";
  helpOpen.value = false; statsLimit.value = 12; hidden.value = false; checking.value = true; void refresh({ initial: true });
}, { immediate: true });
onMounted(() => { document.addEventListener("visibilitychange", visibility); window.addEventListener("pageshow", pageshow); });
onBeforeUnmount(() => { alive = false; calendarCache.clear(); epoch++; calendarEpoch++; dayEpoch++; historyEpoch++; document.removeEventListener("visibilitychange", visibility); window.removeEventListener("pageshow", pageshow); });
defineExpose({ canLeave, refresh });
</script>

<template>
  <section class="mc-page" aria-label="经期记录">
    <header class="mc-page-head"><div class="mc-page-title"><span class="mc-title-icon"><CalendarHeart :size="21" aria-hidden="true" /></span><div><h1>经期记录</h1></div></div><div class="mc-head-actions"><button class="mc-icon-button" type="button" :aria-label="hidden ? '显示详情' : '隐藏详情'" :title="hidden ? '显示详情' : '隐藏详情'" @click="hidden = !hidden"><Eye v-if="hidden" :size="19" /><EyeOff v-else :size="19" /></button><button class="mc-icon-button" type="button" aria-label="刷新记录" title="刷新" :disabled="loading || working" @click="refresh()"><RefreshCw :size="18" /></button><button v-if="profile?.enabled" class="mc-icon-button" type="button" aria-label="记录设置" title="记录设置" @click="openEditor('settings',profile)"><Settings2 :size="19" /></button><button class="mc-icon-button" type="button" aria-label="查看说明" title="查看说明" @click="helpOpen = true"><CircleHelp :size="19" /></button></div></header>
    <div v-if="loading || checking" class="mc-empty" role="status"><p>{{ failure || '正在确认账号并读取记录…' }}</p><button v-if="failure" class="mc-button" type="button" @click="refresh()">重新读取</button></div>
    <div v-else-if="hidden" class="mc-empty"><EyeOff :size="30" aria-hidden="true" /><h2>详情已隐藏</h2><p>点击右上角眼睛图标恢复显示。</p></div>
    <div v-else class="mc-page-scroll">
      <div v-if="failure" class="mc-error-box" role="alert">{{ failure }} <button class="mc-button" type="button" @click="refresh()">重试</button></div>
      <div v-if="profile && !profile.enabled" class="mc-welcome"><CalendarHeart :size="40" aria-hidden="true" /><h2>记住她的日子</h2><p>记下她告诉你的经期开始日期，提前了解下次预计时间。</p><ul><li>记录保存在当前账号，可在 PC 和手机登录查看。</li><li>记录仅当前账号可见，不会加入共享待办或管理员数据查询。</li><li>启用后自动估算；首次默认参考 28 天间隔，可在设置中修改。</li></ul><button class="mc-button mc-primary" :disabled="working" type="button" @click="enable">{{ working ? '正在启用…' : '启用经期记录' }}</button><p class="mc-help">保存成功后才会同步；关闭页面可能丢失尚未保存的内容。</p></div>
      <template v-else-if="profile?.enabled && summary">
        <div class="mc-toolbar"><nav class="mc-tabs" aria-label="记录视图" v-bind="viewSwipe.bindings" :style="viewSwipe.style.value"><button v-for="item in [['calendar','日历'],['history','历史'],['stats','统计']]" :key="item[0]" type="button" :aria-current="tab === item[0] ? 'page' : undefined" @click="setTab(item[0])">{{ item[1] }}</button></nav><button class="mc-record-start" type="button" @click="recordStart"><Plus :size="16" aria-hidden="true" />记录开始</button></div>
        <div v-if="tab === 'calendar'" class="mc-calendar-layout">
          <div class="mc-overview" aria-label="周期日期概览">
              <section class="mc-overview-card">
                <button v-if="summary.latest" class="mc-overview-start" type="button" :aria-label="`本次开始 ${summary.latest.startDate}`" @click="selectDate(summary.latest.startDate)"><span><CalendarDays :size="14" aria-hidden="true" />最近开始</span><strong>{{ readableDate(summary.latest.startDate) }}</strong></button>
                <div v-else class="mc-overview-start"><span><CalendarDays :size="14" aria-hidden="true" />最近开始</span><strong>还未记录</strong></div>
                <button v-if="latestEnd" class="mc-overview-end" type="button" :aria-label="`本次${summary.latest.endDate ? '结束' : '预计结束'} ${latestEnd}`" @click="selectDate(latestEnd)">至 {{ readableDate(latestEnd) }}<small>{{ summary.latest.endDate ? '已结束' : '估算' }}</small></button>
                <div v-else class="mc-overview-end">{{ summary.latest ? (summary.latest.endState === 'ongoing' ? '尚未结束' : '仅记录开始') : '记下她的开始日期' }}</div>
              </section>
              <section class="mc-overview-card is-next">
                <button v-if="calendarPrediction?.startDate" class="mc-overview-start" type="button" :aria-label="`下次预计开始 ${calendarPrediction.startDate}`" @click="selectDate(calendarPrediction.startDate)"><span><Clock3 :size="14" aria-hidden="true" />下次预计 <small>{{ shortCountdown }}</small></span><strong>{{ readableDate(calendarPrediction.startDate) }}</strong></button>
                <div v-else class="mc-overview-start"><span><Clock3 :size="14" aria-hidden="true" />下次预计</span><strong class="mc-overview-state">{{ summary.prediction.status === 'disabled' ? '预测已关闭' : summary.prediction.status === 'paused' ? '预测已暂停' : summary.latest ? '暂无可用样本' : '等待开始记录' }}</strong></div>
                <button v-if="calendarPrediction?.endDate" class="mc-overview-end" type="button" :aria-label="`下次预计结束 ${calendarPrediction.endDate}`" @click="selectDate(calendarPrediction.endDate)">至 {{ readableDate(calendarPrediction.endDate) }}<ChevronRight :size="14" aria-hidden="true" /></button>
                <button v-else-if="summary.prediction.status === 'disabled'" class="mc-overview-end" type="button" :disabled="working" @click="enablePrediction">开启预测<ChevronRight :size="14" /></button>
                <button v-else-if="summary.prediction.status === 'paused'" class="mc-overview-end" type="button" @click="openEditor('settings',profile)">调整设置<ChevronRight :size="14" /></button>
                <button v-else-if="summary.latest" class="mc-overview-end" type="button" @click="openEditor('settings',profile)">调整样本范围<ChevronRight :size="14" /></button><div v-else class="mc-overview-end">记录后自动计算</div>
              </section>
            </div>
          <div class="mc-calendar-panel" :aria-busy="calendarLoading">
            <div class="mc-month-nav"><button type="button" class="mc-icon-button" aria-label="上一月" @click="moveMonth(-1)"><ChevronLeft :size="20" /></button><label class="mc-month-picker"><h2>{{ month.replace('-','年') }}月<ChevronDown :size="14" aria-hidden="true" /></h2><input type="date" aria-label="跳至日期" min="1900-01-01" :value="selected" @change="$event.target.value && selectDate($event.target.value)" /></label><button type="button" class="mc-icon-button" aria-label="下一月" @click="moveMonth(1)"><ChevronRight :size="20" /></button><button type="button" class="mc-button mc-today" @click="selectDate(today)">今天</button></div>
            <p v-if="calendarError" class="mc-error-box" role="alert">{{ calendarError }}<button type="button" class="mc-button" @click="loadCalendar">重试</button></p>
            <p v-if="calendarLoading" class="mc-calendar-loading" role="status">正在读取日历…</p>
            <div class="mc-weekdays" aria-hidden="true"><span v-for="weekday in ['日','一','二','三','四','五','六']" :key="weekday">{{ weekday }}</span></div>
            <div :key="month" class="mc-calendar-grid" :class="{ 'is-slide-back': monthDirection < 0 }" v-bind="monthSwipe.bindings" :style="monthSwipe.style.value">
              <template v-for="cell in cells" :key="cell.key">
                <span v-if="!cell.day" class="mc-date-blank" aria-hidden="true"></span>
                <button v-else type="button" :data-mc-date="cell.key" :tabindex="cell.key === selected ? 0 : -1" :aria-label="cellLabel(cell)" :aria-pressed="cell.key === selected" :aria-current="cell.key === today ? 'date' : undefined" :class="['mc-date', cell.mark ? 'is-' + cell.mark.kind : '', { 'is-selected': cell.key === selected, 'is-today': cell.key === today, 'is-band-start': cell.bandStart, 'is-band-end': cell.bandEnd }]" @click="selectDate(cell.key)" @keydown="keyDate($event,cell.key)">
                  <span class="mc-date-number">{{ cell.day }}</span>
                  <span class="mc-date-label" aria-hidden="true">{{ cell.mark?.kind.startsWith('actual-') && cell.mark.label ? cell.mark.label : cell.key === today ? '今天' : cell.mark?.kind.startsWith('forecast-') && cell.mark.label ? '预计' : cell.mark?.label }}</span>
                  <i v-if="dailyDates.has(cell.key)" class="mc-record-dot" aria-hidden="true"></i>
                </button>
              </template>
            </div>
          </div>
          <details ref="dayPanel" class="mc-day-panel" :aria-busy="dayLoading" @toggle="toggleDay"><summary class="mc-selected-summary"><span class="mc-day-heading"><time :datetime="selected">{{ readableDate(selected) }}<small>{{ selectedWeekday }}</small></time></span><span class="mc-day-status">{{ selectedStatus }}</span><ChevronDown :size="16" aria-hidden="true" /></summary>
            <p v-if="selectedDescription" class="mc-period-caption">{{ selectedDescription }}</p>
            <div v-if="relatedPeriod" class="mc-inline-actions"><button type="button" class="mc-text-button" @click="openEditor('period',relatedPeriod)">编辑这次经期</button><button type="button" class="mc-text-button" @click="requestDelete('period',relatedPeriod)">删除经期</button></div>
            <section class="mc-daily-section"><header><h3><Heart :size="16" aria-hidden="true" />感受与备注</h3><button v-if="!future" type="button" class="mc-text-button" :disabled="dayLoading || dayReadDate !== selected || !!dayError" aria-label="编辑当日感受" @click="openEditor('daily',day || { date:selected })">编辑</button></header>
            <p v-if="dayError" class="mc-error-box" role="alert">{{ dayError }} <button class="mc-button" type="button" @click="loadDay">重试</button></p>
            <p v-else-if="!future && (dayLoading || dayReadDate !== selected)" class="mc-help" role="status">正在读取当日记录…</p>
            <p v-else-if="future" class="mc-help">未来日期只显示估算，不能填写实际记录。</p>
            <template v-else-if="day"><dl class="mc-day-values"><div><dt>经量</dt><dd>{{ optionLabel(FLOW_OPTIONS,day.flow) }}</dd></div><div><dt>疼痛</dt><dd>{{ optionLabel(PAIN_OPTIONS,day.pain) }}</dd></div></dl><div v-if="selectedTags.length" class="mc-tags"><span v-for="label in selectedTags" :key="label">{{ label }}</span></div><p v-if="day.note" class="mc-note">{{ day.note }}</p><button type="button" class="mc-text-button" @click="requestDelete('daily',day)">删除当日记录</button></template>
            <div v-else class="mc-day-empty"><p>留意今天的小变化</p><span>还没有填写感受，点击「编辑」记一笔。</span></div></section>
            <button v-if="!future && !relatedPeriod && !calendarError && !calendarLoading" class="mc-text-button mc-history-add" type="button" @click="openEditor('period',{ startDate:selected,endState:'unknown' })">以这一天补记经期开始</button>
          </details>
        </div>
        <section v-else-if="tab === 'history'" class="mc-history">
          <header><h2>已记录 {{ history.total }} 次</h2><span>按开始日期排序</span></header>
          <p v-if="historyError" class="mc-error-box" role="alert">{{ historyError }} <button class="mc-button" type="button" @click="loadHistory()">重试</button></p>
          <p v-if="historyLoading" class="mc-help" role="status">正在读取历史…</p><p v-else-if="!history.items.length" class="mc-empty">还没有开始记录，点击右上方即可添加。</p>
          <article v-for="item in history.items" :key="item.id" class="mc-history-row">
            <div class="mc-history-date" aria-hidden="true"><span>{{ Number(item.startDate.slice(5,7)) }}月</span><strong>{{ Number(item.startDate.slice(8)) }}</strong></div><div class="mc-history-content"><strong><time :datetime="item.startDate">{{ item.startDate.replace('-', '年').replace('-', '月') }}日</time></strong><span class="mc-history-state">{{ item.endDate ? '至 ' + readableDate(item.endDate) + ' · 已结束' : item.endState === 'ongoing' ? '尚未结束' : '仅记开始' }}</span><p v-if="historyMeta(item)">{{ historyMeta(item) }}</p></div>
            <div class="mc-row-actions"><button class="mc-icon-button" type="button" :aria-label="`编辑 ${item.startDate} 的经期`" @click="openEditor('period',item)"><Pencil :size="17" /></button><button class="mc-icon-button" type="button" :aria-label="`删除 ${item.startDate} 的经期`" @click="requestDelete('period',item)"><Trash2 :size="17" /></button></div>
          </article>
          <button v-if="history.nextCursor" type="button" class="mc-button mc-load-more" :disabled="historyLoading" @click="loadHistory(true)">加载更早记录</button>
        </section>
        <section v-else class="mc-stats">
          <header class="mc-stats-head"><div><h2>开始日期统计</h2><p>从每一次记录，了解周期变化</p></div><button class="mc-text-button" type="button" @click="setTab('calendar')">查看预测日历</button></header>
          <template v-if="startStats">
            <div class="mc-start-stat-grid">
              <div data-mc-stat="count"><span>记录次数</span><strong>{{ startStats.recordCount }}<small> 次</small></strong><p>{{ startStats.intervalCount }} 个开始间隔</p></div>
              <div data-mc-stat="average"><span>平均开始间隔</span><strong>{{ startStats.averageDays ?? '—' }}<small v-if="startStats.averageDays !== null"> 天</small></strong><p>{{ startStats.medianDays !== null ? `中位数 ${startStats.medianDays} 天` : '至少需要两次开始记录' }}</p></div>
              <div data-mc-stat="range"><span>最短 / 最长间隔</span><strong>{{ startStats.minDays !== null ? `${startStats.minDays} / ${startStats.maxDays}` : '—' }}<small v-if="startStats.minDays !== null"> 天</small></strong></div>
              <div data-mc-stat="latest"><span>最近一次间隔</span><strong>{{ startStats.latestDays ?? '—' }}<small v-if="startStats.latestDays !== null"> 天</small></strong><p>{{ startStats.intervalCount ? intervalChange(startStats.intervals[0].changeDays) : '待积累下一次开始记录' }}</p></div>
            </div>
            <div v-if="startStats.recordCount" class="mc-start-dates"><span>首次开始 <b>{{ startStats.firstStartDate }}</b></span><span>最近开始 <b>{{ startStats.latestStartDate }}</b></span></div>
            <div v-if="!startStats.intervalCount" class="mc-empty"><h3>{{ startStats.recordCount ? '再记录一次开始，即可形成统计' : '还没有开始记录' }}</h3><p>{{ startStats.recordCount ? '已保留这次开始日期；下一次开始后会计算实际记录间隔。' : '先记下她的一次开始日期，之后逐次积累。' }}</p></div>
            <template v-else>
              <div class="mc-interval-heading"><h3>每次开始间隔</h3><span>最近在前 · 共 {{ startStats.intervalCount }} 次</span></div>
              <ol class="mc-interval-list" aria-label="历史开始间隔明细">
                <li v-for="item in visibleIntervals" :key="item.toDate" class="mc-interval-row">
                  <div class="mc-interval-top"><span class="mc-interval-dates"><time :datetime="item.fromDate" :aria-label="item.fromDate">{{ readableDate(item.fromDate) }}</time><span aria-label="至">→</span><time :datetime="item.toDate" :aria-label="item.toDate">{{ readableDate(item.toDate) }}</time></span><strong>{{ item.days }} <small>天</small></strong></div>
                  <div class="mc-interval-track" aria-hidden="true"><i :style="{ width: (item.days / startStats.maxDays * 100) + '%' }"></i></div>
                  <div class="mc-interval-foot"><span>{{ intervalChange(item.changeDays) }}</span><span v-if="item.excludedFromPrediction">已标记不用于预测</span></div>
                </li>
              </ol>
              <button v-if="visibleIntervals.length < startStats.intervalCount" class="mc-button mc-load-more" type="button" @click="statsLimit += 12">展开更早间隔（剩余 {{ startStats.intervalCount - visibleIntervals.length }} 次）</button>

            </template>
          </template>
          <p v-else class="mc-error-box" role="alert">暂未获取到历史统计，请刷新重试。<button class="mc-button" type="button" @click="refresh()">刷新统计</button></p>
        </section>
      </template>
    </div>
    <MenstrualDialog v-if="helpOpen" title="记录说明" :concealed="checking" @close="helpOpen = false">
      <div class="mc-legend" aria-label="日历图例">
              <span><b class="mc-legend-actual">实</b>已记录起止</span>
              <span><b class="mc-legend-current" aria-hidden="true"></b>本次预计结束</span>
              <span><b class="mc-legend-start">预计</b>下次预计开始</span>
              <span><b class="mc-legend-end" aria-hidden="true"></b>下次预计结束</span>
              <span><i class="mc-legend-range"></i>估算区间</span>
              <span v-if="dailyDates.size"><i class="mc-record-dot"></i>有备注/感受</span>
            </div>
      <p class="mc-help">实心圆为已记录开始，空心圆标注起止，浅色带连接区间；“预计”为下次预计开始。本次经期默认参考 7 天，已确认结束时以实际日期为准。</p>
      <p v-if="summary" class="mc-help">{{ estimateBasis }}。估算用于记录参考，不用于避孕或诊断。</p>
      <p class="mc-help">统计使用全部已保存的开始日期；漏记可能使间隔变长。数据仅当前账号可见。</p>
      <p v-if="summary" class="mc-help">记录时区：{{ summary.timeZone }}</p>
      <template #footer><button class="mc-button" type="button" @click="showClearData">清除本人数据</button><button class="mc-button mc-primary" type="button" @click="helpOpen = false">关闭</button></template>
    </MenstrualDialog>
    <MenstrualRecordEditor v-if="editor && profile" :key="editor.key" ref="editorRef" :kind="editor.kind" :initial="editor.initial" :settings="profile" :today="today" :session-token="sessionToken" :concealed="checking" @close="editor = null" @saved="saved" />
    <MenstrualDialog v-if="deletion" title="删除记录" :busy="working" :concealed="checking" @close="!working && (deletion = null)"><p class="mc-help">{{ deletion.kind === 'period' ? '删除这次经期？同日期的每日感受会保留。' : '删除当天的每日感受？经期起止记录会保留。' }} 此操作不可撤销。</p><p v-if="deleteError" role="alert" class="mc-error-box">{{ deleteError }}</p><template #footer><button class="mc-button" type="button" :disabled="working" @click="deletion = null">取消</button><button class="mc-button mc-danger" type="button" :disabled="working" @click="confirmDelete">{{ working ? '正在删除…' : '确认删除' }}</button></template></MenstrualDialog>
  </section>
</template>

<style scoped>
/* Local theme follows the app surfaces; rose is reserved for period dates. */
.mc-page {
  --mc-bg:var(--mobile-surface,#fff); --mc-canvas:var(--mobile-surface-soft,#f5f8fc);
  --mc-text:var(--mobile-text,#243449); --mc-muted:var(--mobile-muted,#52637a);
  --mc-border:var(--mobile-border,#dce5ee); --mc-brand:var(--mobile-accent,#0f766e);
  --mc-brand-soft:#eaf5f2; --mc-accent:#ab3b60; --mc-soft:#fcf0f4; --mc-solid-text:#fff;
  --mc-shadow:var(--mobile-card-shadow,0 4px 18px -12px rgb(15 35 60 / .18));
  display:flex; flex-direction:column; height:100%; min-height:0; min-width:0;
  color:var(--mc-text); background:var(--mc-bg); border:1px solid var(--mc-border); border-radius:12px; overflow:hidden;
}
:global(html.dark .mc-page) {
  --mc-bg:var(--mobile-surface,#111827); --mc-canvas:var(--mobile-surface-soft,#0f172a);
  --mc-text:var(--mobile-text,#edf4ff); --mc-muted:var(--mobile-muted,#b4c4d8);
  --mc-border:var(--mobile-border,#314259); --mc-brand:var(--mobile-accent,#5eead4);
  --mc-brand-soft:#173b39; --mc-accent:#ffb0c8; --mc-soft:#392737; --mc-solid-text:#361222; color-scheme:dark;
}
.mc-page h1,.mc-page h2,.mc-page h3,.mc-page p { margin:0; }
.mc-page button { touch-action:manipulation; }
.mc-page button:disabled { opacity:.5; cursor:wait; }
.mc-page button:active { filter:brightness(.94); }
.mc-page button:focus-visible,.mc-selected-summary:focus-visible { outline:2px solid var(--mc-brand); outline-offset:3px; }
.mc-page-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:2px 16px; background:var(--mc-bg); border-bottom:1px solid var(--mc-border); flex-shrink:0; }
.mc-page-title,.mc-head-actions { display:flex; align-items:center; gap:10px; }
.mc-title-icon { display:grid; place-items:center; width:24px; height:24px; color:var(--mc-brand); background:transparent; flex-shrink:0; }
.mc-page h1 { font-size:19px; font-weight:700; line-height:1.5; letter-spacing:.02em; }
.mc-page-title p { margin-top:2px; font-size:12px; color:var(--mc-muted); }
.mc-head-actions { gap:4px; color:var(--mc-muted); }
.mc-icon-button { width:44px; height:44px; flex-shrink:0; display:inline-grid; place-items:center; padding:0; border:0; border-radius:10px; color:inherit; background:transparent; cursor:pointer; transition:background .18s; }
.mc-page-scroll { min-height:0; flex:1; overflow-y:auto; overscroll-behavior:contain; padding:8px 16px 12px; }
.mc-page-scroll > * { max-width:1060px; margin-inline:auto; }
.mc-toolbar { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; border-bottom:1px solid var(--mc-border); }
.mc-tabs { display:flex; flex:0 1 240px; gap:4px; padding:0; background:transparent; }
.mc-tabs button { flex:1; min-width:0; min-height:44px; border:0; padding:8px 12px; border-radius:0; border-bottom:2px solid transparent; background:transparent; color:var(--mc-muted); font-size:14px; cursor:pointer; transition:background .18s,color .18s; }
.mc-tabs button[aria-current=page] { color:var(--mc-brand); background:transparent; border-bottom-color:var(--mc-brand); font-weight:700; }
.mc-record-start { position:relative; isolation:isolate; display:inline-flex; align-items:center; justify-content:center; gap:5px; min-height:44px; padding:8px 10px; flex-shrink:0; border:0; background:transparent; color:var(--mc-brand); font-size:14px; font-weight:500; cursor:pointer; }
.mc-record-start::before { content:""; position:absolute; z-index:-1; inset:6px 0; border:1px solid var(--mc-border); border-radius:6px; background:var(--mc-brand-soft); }
.mc-calendar-layout { display:grid; grid-template-columns:minmax(0,1fr) minmax(280px,.58fr); align-items:start; gap:10px; }
.mc-overview { grid-column:1/-1; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.mc-overview-card { min-width:0; border:1px solid var(--mc-border); border-radius:8px; background:var(--mc-bg); overflow:hidden; }
.mc-overview-card.is-next { background:var(--mc-brand-soft); }
.mc-overview button { border:0; background:transparent; color:inherit; font:inherit; cursor:pointer; }
.mc-overview-start { display:flex; flex-direction:column; gap:2px; width:100%; min-height:54px; padding:6px 12px 0; text-align:left; }
.mc-overview-start > span { display:flex; align-items:center; flex-wrap:wrap; gap:5px; color:var(--mc-muted); font-size:13px; }
.mc-overview-start small { margin-left:auto; font-size:12px; color:var(--mc-brand); font-weight:500; }
.mc-overview-start strong { font-size:22px; line-height:1.2; font-weight:700; font-variant-numeric:tabular-nums; letter-spacing:-.025em; overflow-wrap:anywhere; }
.mc-overview .is-next strong { color:var(--mc-brand); }
.mc-overview-start .mc-overview-state { font-size:20px; letter-spacing:0; }
.mc-overview-end { display:flex; align-items:center; flex-wrap:wrap; gap:6px; width:100%; min-height:44px; padding:4px 12px; font-size:13px; color:var(--mc-muted); }
.mc-overview button.mc-overview-end { color:var(--mc-muted); font-size:13px; }
.mc-overview-end small { font-size:12px; padding:2px 6px; border-radius:5px; background:var(--mc-canvas); }
.mc-overview-end svg { margin-left:auto; }
.mc-calendar-panel,.mc-day-panel,.mc-history,.mc-stats { min-width:0; border:1px solid var(--mc-border); border-radius:8px; background:var(--mc-bg); }
.mc-calendar-panel { position:relative; padding:8px; }
.mc-month-nav { display:flex; align-items:center; gap:4px; margin-bottom:2px; }
.mc-month-picker { position:relative; display:flex; align-items:center; justify-content:center; flex:1; min-width:0; min-height:44px; border-radius:8px; }
.mc-month-picker h2 { display:flex; align-items:center; gap:6px; font-size:17px; font-weight:650; }
.mc-month-picker input { position:absolute; inset:0; width:100%; height:100%; opacity:0; min-width:0; font-size:16px; cursor:pointer; }
.mc-month-picker:focus-within { outline:2px solid var(--mc-brand); outline-offset:2px; }
.mc-today { padding:8px 12px; margin-left:4px; color:var(--mc-brand); background:var(--mc-brand-soft); border-color:transparent; }
.mc-calendar-loading { position:absolute; top:2px; left:16px; font-size:12px; color:var(--mc-muted); }
.mc-weekdays,.mc-calendar-grid { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); }
.mc-weekdays { margin-bottom:2px; }
.mc-weekdays span { padding:4px 0; text-align:center; font-size:12px; color:var(--mc-muted); }
.mc-calendar-grid { gap:0; }
.mc-date,.mc-date-blank { min-height:44px; }
.mc-date { position:relative; min-width:0; padding:1px 0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:0; border:0; border-radius:6px; background:transparent; color:var(--mc-text); cursor:pointer; }
.mc-date-number { position:relative; z-index:1; display:grid; place-items:center; width:28px; height:28px; border-radius:50%; font-size:16px; line-height:28px; font-variant-numeric:tabular-nums; }
.mc-date-label { position:relative; z-index:1; min-height:14px; font-size:11px; line-height:14px; white-space:nowrap; }
.mc-date[class*="is-actual"],.mc-date[class*="is-current"],.mc-date[class*="is-forecast"] { color:var(--mc-accent); }
.mc-date[class*="is-actual"]::before,.mc-date[class*="is-current"]::before,.mc-date[class*="is-forecast"]::before { content:""; position:absolute; top:calc(50% - 21px); left:0; right:0; height:28px; background:var(--mc-soft); pointer-events:none; }
.mc-date:nth-child(7n+1)::before { border-radius:16px 0 0 16px; }
.mc-date:nth-child(7n)::before { border-radius:0 16px 16px 0; }
.mc-date.is-band-start::before { left:50%; border-top-left-radius:0; border-bottom-left-radius:0; }
.mc-date.is-band-end::before { right:50%; border-top-right-radius:0; border-bottom-right-radius:0; }
.mc-date.is-band-start.is-band-end::before { display:none; }
.mc-date.is-actual-start .mc-date-number,.mc-date.is-actual-both .mc-date-number { background:var(--mc-accent); color:var(--mc-solid-text); font-weight:650; }
.mc-date.is-actual-end .mc-date-number { background:var(--mc-soft); box-shadow:inset 0 0 0 2px var(--mc-accent); }
.mc-date.is-forecast-start .mc-date-number,.mc-date.is-forecast-both .mc-date-number { background:var(--mc-bg); box-shadow:inset 0 0 0 1px var(--mc-accent); }
.mc-date.is-current-end .mc-date-number,.mc-date.is-forecast-end .mc-date-number { background:var(--mc-soft); box-shadow:inset 0 0 0 1px var(--mc-accent); }
.mc-date.is-selected .mc-date-number { outline:1px solid var(--mc-brand); outline-offset:1px; font-weight:700; }
.mc-date.is-today .mc-date-label { color:var(--mc-brand); font-weight:650; }
.mc-record-dot { display:inline-block; width:5px; height:5px; border-radius:50%; background:var(--mc-text); }
.mc-date .mc-record-dot { position:absolute; top:5px; left:calc(50% + 18px); background:var(--mc-brand); }
.mc-day-panel { padding:0 10px; }
.mc-day-panel[open] { padding-bottom:18px; }
.mc-selected-summary { display:flex; align-items:center; gap:8px; min-height:46px; padding:4px 0; list-style:none; cursor:pointer; }
.mc-selected-summary::-webkit-details-marker { display:none; }
.mc-day-heading { display:flex; align-items:center; }
.mc-day-heading > span { font-size:12px; color:var(--mc-muted); }
.mc-day-heading time { font-size:14px; font-weight:650; }
.mc-day-heading small { font-size:12px; color:var(--mc-muted); font-weight:400; margin-left:8px; }
.mc-day-status { margin-left:auto; color:var(--mc-muted); font-size:12px; max-width:100px; line-height:1.5; text-align:right; }
.mc-selected-summary > svg { flex-shrink:0; color:var(--mc-muted); transition:transform .18s; }
.mc-day-panel[open] > .mc-selected-summary > svg { transform:rotate(180deg); }
.mc-page .mc-period-caption { margin:0 0 8px; color:var(--mc-muted); font-size:13px; line-height:1.7; }
.mc-inline-actions { display:flex; flex-wrap:wrap; gap:4px; margin-bottom:8px; }
.mc-text-button { min-width:44px; min-height:44px; border:0; border-radius:8px; padding:8px; color:var(--mc-brand); background:transparent; font:inherit; font-size:13px; cursor:pointer; }
.mc-daily-section { padding-top:8px; border-top:1px solid var(--mc-border); }
.mc-daily-section > header { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.mc-daily-section h3 { display:flex; align-items:center; gap:7px; font-size:14px; font-weight:650; }
.mc-daily-section h3 svg { color:var(--mc-accent); }
.mc-day-values { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin:8px 0 12px; }
.mc-day-values > div { padding:12px; border-radius:10px; background:var(--mc-canvas); }
.mc-day-values dt { color:var(--mc-muted); font-size:12px; }
.mc-day-values dd { margin:5px 0 0; font-size:15px; font-weight:600; }
.mc-tags { display:flex; flex-wrap:wrap; gap:6px; margin:12px 0; }
.mc-tags span { padding:5px 9px; font-size:12px; border-radius:6px; background:var(--mc-soft); color:var(--mc-accent); }
.mc-page .mc-note { margin:12px 0; white-space:pre-wrap; overflow-wrap:anywhere; color:var(--mc-muted); font-size:14px; line-height:1.8; }
.mc-day-empty { padding:20px 0; color:var(--mc-muted); font-size:13px; line-height:1.8; }
.mc-day-empty p { font-size:15px; color:var(--mc-text); margin-bottom:6px; }
.mc-history-add { margin-top:8px; }
.mc-history,.mc-stats { padding:20px; }
.mc-history > header,.mc-stats-head { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:16px; }
.mc-history h2,.mc-stats h2 { font-size:18px; font-weight:650; }
.mc-history > header > span,.mc-stats-head p { color:var(--mc-muted); font-size:12px; }
.mc-stats-head p { margin-top:6px; }
.mc-history-row { display:flex; align-items:center; gap:14px; padding:18px 0; border-top:1px solid var(--mc-border); }
.mc-history-date { display:grid; justify-items:center; gap:1px; min-width:52px; padding:8px; border-radius:10px; background:var(--mc-soft); color:var(--mc-accent); }
.mc-history-date span { font-size:11px; }
.mc-history-date strong { font-size:23px; line-height:1.2; font-variant-numeric:tabular-nums; }
.mc-history-content { min-width:0; flex:1; }
.mc-history-content strong { font-size:15px; font-weight:600; line-height:1.5; }
.mc-history-state { display:block; margin-top:4px; font-size:13px; color:var(--mc-muted); }
.mc-history-row p { margin-top:6px; font-size:12px; color:var(--mc-muted); line-height:1.6; }
.mc-row-actions { display:flex; flex-shrink:0; gap:2px; color:var(--mc-muted); }
.mc-load-more { display:flex; margin:20px auto 0; }
.mc-start-stat-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; margin:20px 0; }
.mc-start-stat-grid > div { min-width:0; padding:16px; border:1px solid var(--mc-border); border-radius:12px; background:var(--mc-canvas); }
.mc-start-stat-grid > div:nth-child(2) { background:var(--mc-brand-soft); }
.mc-start-stat-grid > div:nth-child(2) strong { color:var(--mc-brand); }
.mc-start-stat-grid span { color:var(--mc-muted); font-size:12px; }
.mc-start-stat-grid strong { display:block; margin:10px 0; font-size:28px; font-weight:650; font-variant-numeric:tabular-nums; }
.mc-start-stat-grid small { font-size:12px; font-weight:400; }
.mc-start-stat-grid p { color:var(--mc-muted); font-size:12px; line-height:1.6; }
.mc-start-dates { display:flex; flex-wrap:wrap; gap:8px 24px; padding-bottom:18px; color:var(--mc-muted); font-size:12px; }
.mc-start-dates b { margin-left:6px; color:var(--mc-text); font-weight:500; }
.mc-interval-heading { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; padding-top:18px; border-top:1px solid var(--mc-border); }
.mc-interval-heading h3 { font-size:15px; }
.mc-interval-heading > span { color:var(--mc-muted); font-size:12px; }
.mc-interval-list { list-style:none; padding:0; margin:0; }
.mc-interval-row { padding:18px 0; border-bottom:1px solid var(--mc-border); }
.mc-interval-top { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.mc-interval-dates { display:flex; align-items:center; flex-wrap:wrap; gap:8px; font-size:14px; }
.mc-interval-top > strong { flex-shrink:0; font-size:20px; }
.mc-interval-top small { font-size:12px; font-weight:400; }
.mc-interval-track { height:5px; margin:12px 0 8px; border-radius:5px; background:var(--mc-brand-soft); overflow:hidden; }
.mc-interval-track i { display:block; height:100%; border-radius:inherit; background:var(--mc-brand); }
.mc-interval-foot { display:flex; justify-content:space-between; flex-wrap:wrap; gap:4px 12px; color:var(--mc-muted); font-size:12px; }
.mc-empty { display:grid; justify-items:center; gap:12px; padding:40px 20px; text-align:center; color:var(--mc-muted); font-size:14px; line-height:1.7; }
.mc-page > .mc-empty { margin:auto; }
.mc-empty h2,.mc-empty h3 { color:var(--mc-text); }
/* 仅在启用卡片独占内容区时平分余量。空间不足时从顶部自然滚动。 */
.mc-page-scroll:has(> .mc-welcome:only-child) { display:flex; flex-direction:column; }
.mc-page-scroll > .mc-welcome:only-child { flex:none; width:100%; margin-block:auto; }
.mc-welcome { max-width:580px; margin:24px auto; padding:28px; border:1px solid var(--mc-border); border-radius:16px; background:var(--mc-bg); }
.mc-welcome > svg { color:var(--mc-brand); }
.mc-welcome h2 { margin:16px 0 12px; font-size:24px; }
.mc-welcome p,.mc-welcome li { color:var(--mc-muted); line-height:1.85; font-size:14px; }
.mc-welcome ul { padding-left:20px; margin:20px 0; }
.mc-welcome .mc-help { margin-top:14px; font-size:12px; }
.mc-page .mc-error-box { margin-bottom:12px; }
/* The help content teleports with the dialog; inherit its theme variables. */
.mc-legend { display:flex; flex-wrap:wrap; gap:12px 16px; margin-bottom:18px; color:var(--mc-muted); font-size:12px; }
.mc-legend > span { display:flex; align-items:center; gap:6px; }
.mc-legend b { display:grid; place-items:center; width:28px; height:28px; border-radius:50%; font-size:11px; font-weight:500; }
.mc-legend-actual { color:var(--mc-solid-text,#fff); background:var(--mc-accent); }
.mc-legend-start { border:1px solid var(--mc-accent); color:var(--mc-accent); background:var(--mc-bg); }
.mc-legend-end,.mc-legend-current { border:1px solid var(--mc-accent); color:var(--mc-accent); background:var(--mc-soft); }
.mc-legend-range { width:20px; height:14px; border-radius:4px; background:var(--mc-soft); }
@media(hover:hover) {
  .mc-icon-button:hover,.mc-text-button:hover,.mc-record-start:hover { background:var(--mc-brand-soft); }
  .mc-date:hover { background:var(--mc-canvas); }
  .mc-overview button:hover { background:var(--mc-canvas); }
}
@media(max-width:1100px) {
  .mc-calendar-layout { grid-template-columns:minmax(0,1fr); gap:8px; }
  .mc-start-stat-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
}
@media(max-width:820px),(hover:none) and (pointer:coarse) and (orientation:landscape) and (max-width:960px) and (max-height:500px) {
  .mc-page { border:0; border-radius:0; }
  .mc-page-head { padding:0 max(8px,env(safe-area-inset-right)) 0 max(8px,env(safe-area-inset-left)); }
  .mc-page-title { gap:6px; }
  .mc-page h1 { font-size:17px; white-space:nowrap; }
  .mc-head-actions { gap:0; }
  .mc-page-scroll { padding:4px max(10px,env(safe-area-inset-right)) max(4px,env(safe-area-inset-bottom)) max(10px,env(safe-area-inset-left)); }
  .mc-page-scroll { display:flex; flex-direction:column; }
  .mc-page-scroll > * { width:100%; flex-shrink:0; }
  .mc-calendar-layout { flex:1 0 auto; grid-template-rows:auto minmax(290px,1fr) auto; align-items:stretch; }
  .mc-calendar-panel { display:flex; flex-direction:column; }
  .mc-month-nav, .mc-weekdays { flex-shrink:0; }
  .mc-calendar-grid { flex:1; grid-auto-rows:minmax(44px,1fr); touch-action:pan-y pinch-zoom; --mc-enter-x:18px; animation:mc-month-in 200ms ease both; }
  .mc-calendar-grid.is-slide-back { --mc-enter-x:-18px; }
  .mc-tabs { touch-action:pan-y pinch-zoom; }
  .mc-day-panel { align-self:start; }
  .mc-toolbar { gap:8px; margin-bottom:4px; }
  .mc-tabs { flex:0 1 210px; gap:2px; }
  .mc-tabs button { padding:8px 10px; }
  .mc-calendar-layout { gap:6px; }
  .mc-overview { gap:8px; }
  .mc-overview-start { min-height:48px; padding:2px 10px 0; gap:2px; }
  .mc-overview-start > span { font-size:12px; line-height:18px; }
  .mc-overview-start > span > svg { display:none; }
  .mc-overview-start strong { font-size:22px; }
  .mc-overview-start .mc-overview-state { font-size:16px; }
  .mc-overview-start small { font-size:11px; }
  .mc-overview-end,.mc-overview button.mc-overview-end { padding:4px 10px; font-size:12px; }
  .mc-overview-end small { font-size:11px; }
  .mc-calendar-panel { padding:2px 0; border:0; border-radius:0; }
  .mc-month-nav { margin:0; gap:2px; }
  .mc-month-picker h2 { font-size:16px; }
  .mc-today { padding:6px 10px; }
  .mc-weekdays { margin:0; }
  .mc-weekdays span { padding:3px 0; line-height:18px; }
  .mc-day-panel { padding:0 10px; }
  .mc-selected-summary { min-height:44px; }
  .mc-day-heading time { font-size:14px; }
  .mc-history,.mc-stats { padding:12px; }
  .mc-history h2,.mc-stats h2 { font-size:16px; }
  .mc-history-row { gap:8px; padding:10px 0; }
  .mc-row-actions { gap:0; flex-direction:row; }
  .mc-start-stat-grid { gap:8px; margin:12px 0; }
  .mc-start-stat-grid > div { padding:10px; }
  .mc-start-stat-grid strong { font-size:23px; }
  .mc-start-dates { display:grid; gap:6px; }
  .mc-stats-head { align-items:flex-start; }
  .mc-stats-head > button { padding-right:0; }
  .mc-interval-dates { font-size:13px; gap:5px; }
  .mc-welcome { margin:8px auto; padding:16px; }
}
@media(max-width:360px) {
  .mc-page-head { gap:4px; }
  .mc-page-title { gap:4px; }
  .mc-title-icon { width:20px; }
  .mc-page h1 { font-size:16px; }
  .mc-page-scroll { padding-left:max(4px,env(safe-area-inset-left)); padding-right:max(4px,env(safe-area-inset-right)); }
  .mc-tabs button { padding-inline:8px; }
  .mc-record-start { font-size:13px; }
  .mc-overview-start strong { font-size:20px; }
  .mc-history-date { min-width:40px; padding:6px; }
  .mc-history-content strong { font-size:14px; }
  .mc-row-actions { flex-direction:column; }
}
@media(prefers-reduced-motion:reduce) {
  .mc-page * { scroll-behavior:auto; transition:none; animation:none; }
}
@keyframes mc-month-in { from { opacity:.65; translate:var(--mc-enter-x,18px) 0; } to { opacity:1; translate:0 0; } }
@media(prefers-reduced-motion:reduce) { .mc-calendar-grid { animation:none; } .mc-calendar-grid,.mc-tabs { transition:none !important; } }
</style>
