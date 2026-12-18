<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { Eye, Globe, HelpCircle, Link2, Play, Repeat2, Save, Settings2, SkipForward, Square, Timer, X } from "@lucide/vue";
import { formatPageCycleTime, createPageCycleRunner, DEFAULT_PAGE_CYCLE_CONFIG, PAGE_CYCLE_STORAGE_KEY, resolvePageCycleUrl, validatePageCycleConfig } from "../utils/pageCycle.js";
import { getScopedStorageItem, normalizeStorageScope, removeScopedStorageItem, setScopedStorageItem } from "../utils/userStorage.js";
import { showAppToast, useAppToastSource } from "../utils/appToast.js";

const props = defineProps({
  storageScope: { type: String, default: "anonymous" },
  active: { type: Boolean, default: true }
});
const emit = defineEmits(["status-change"]);
const form = reactive({ ...DEFAULT_PAGE_CYCLE_CONFIG });
const errors = ref({});
const actionError = ref("");
useAppToastSource(actionError, { type: "error", key: "page-cycle-error" });
const acquiring = ref(false);
const clock = ref(Date.now());
const entries = ref([]);
const inputRef = ref(null);
const detailsRef = ref(null);
const detailKind = ref("help");

const widthKey = `${PAGE_CYCLE_STORAGE_KEY}_panel_width`;
const minPanelWidth = 278;
const dividerWidth = 16;
const layoutRef = ref(null);
const layoutWidth = ref(0);
const preferredWidth = ref(null);
const drag = ref(null);
let layoutObserver;
const maxPanelWidth = computed(() => {
  const minPreview = Math.min(300, Math.max(224, Math.round(layoutWidth.value * 0.4)));
  return Math.max(minPanelWidth, layoutWidth.value - dividerWidth - minPreview);
});
const defaultWidth = computed(() => Math.min(340, Math.round(layoutWidth.value * 0.3)));
const panelWidth = computed(() => clampWidth(drag.value?.width ?? preferredWidth.value ?? defaultWidth.value));

function clampWidth(width) {
  return Math.min(maxPanelWidth.value, Math.max(minPanelWidth, Math.round(width)));
}

// 窗口变窄时只约束当前显示宽度，保留用户在宽屏上的选择。
watch(() => props.storageScope, scope => {
  drag.value = null;
  const saved = Number(getScopedStorageItem(widthKey, scope));
  preferredWidth.value = Number.isSafeInteger(saved) && saved >= minPanelWidth ? saved : null;
}, { immediate: true });

function savePanelWidth(width) {
  preferredWidth.value = width;
  if (width === null) removeScopedStorageItem(widthKey, props.storageScope);
  else setScopedStorageItem(widthKey, props.storageScope, String(width));
}

function startResize(event) {
  if (event.button !== 0 || !event.isPrimary || drag.value) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.value = { id: event.pointerId, x: event.clientX, start: panelWidth.value, width: panelWidth.value };
}

function moveResize(event) {
  const current = drag.value;
  if (current?.id !== event.pointerId) return;
  current.width = clampWidth(current.start + event.clientX - current.x);
}

function finishResize(event) {
  if (drag.value?.id !== event.pointerId) return;
  if (event.type === "pointerup" && panelWidth.value !== drag.value.start) savePanelWidth(panelWidth.value);
  drag.value = null;
}

function resizeByKey(event) {
  const widths = { ArrowLeft: panelWidth.value - 16, ArrowRight: panelWidth.value + 16, Home: minPanelWidth, End: maxPanelWidth.value };
  if (!Object.hasOwn(widths, event.key)) return;
  event.preventDefault();
  savePanelWidth(clampWidth(widths[event.key]));
}

const timingKeys = ["timingMode", "dwellSeconds", "intervalSeconds", "dwellMinSeconds", "dwellMaxSeconds", "intervalMinSeconds", "intervalMaxSeconds"];
const timingDraft = reactive(Object.fromEntries(timingKeys.map(key => [key, form[key]])));
const timingErrors = ref({});
const timingGroups = [
  { kind: "dwell", label: "每次停留", min: 1, max: 3600 },
  { kind: "interval", label: "周期间隔", min: 0, max: 86400 }
];
function saveTiming() {
  const result = validatePageCycleConfig({ ...form, ...timingDraft }, window.location.origin);
  timingErrors.value = Object.fromEntries(Object.entries(result.errors).filter(([key]) => timingKeys.includes(key)));
  if (Object.keys(timingErrors.value).length) {
    void nextTick(() => detailsRef.value?.querySelector('[aria-invalid="true"]')?.focus());
    return;
  }
  for (const key of timingKeys) { form[key] = result.config[key]; delete errors.value[key]; }
  actionError.value = "";
  closeDetails();
}
function openDetails(kind) {
  if (kind === "timing") {
    if (busy.value) return;
    for (const key of timingKeys) timingDraft[key] = form[key];
    timingErrors.value = {};
  }
  detailKind.value = kind;
  detailsRef.value?.showModal();
}
function closeDetails() { detailsRef.value?.close(); }
watch(() => props.active, (active) => { if (!active) closeDetails(); });
let ticker;
let releaseLock;
let requestId = 0;
let disposed = false;
let previousPhase = "idle";
let entryId = 0;
const runner = createPageCycleRunner({ onChange: updateState });
const state = ref(runner.snapshot());
const isPreview = computed(() => state.value.mode === "preview");
const busy = computed(() => acquiring.value || state.value.running);
const remaining = computed(() => Math.max(0, Math.ceil((state.value.deadline - clock.value) / 1000)));
const labels = { idle: "待开始", loading: "正在打开", dwelling: "停留中", preview: "预览中", closing: "正在关闭", interval: "周期间隔", stopped: "已停止", completed: "已完成", error: "已中断" };
const phaseLabel = computed(() => acquiring.value ? "准备启动" : labels[state.value.phase]);
const checked = computed(() => validatePageCycleConfig(form, window.location.origin));
const estimatedSeconds = computed(() => {
  if (!checked.value.valid) return null;
  const config = checked.value.config;
  if (config.timingMode === "random") return `${config.visitsPerCycle * config.dwellMinSeconds + config.intervalMinSeconds}–${config.visitsPerCycle * config.dwellMaxSeconds + config.intervalMaxSeconds}`;
  return config.visitsPerCycle * config.dwellSeconds + config.intervalSeconds;
});
const resolvedUrl = computed(() => checked.value.valid ? resolvePageCycleUrl(checked.value.config.url) : "");
const targetHost = computed(() => resolvedUrl.value ? new URL(resolvedUrl.value).hostname : "等待配置文章链接");
const progress = computed(() => {
  const total = state.value.visitsPerCycle;
  return state.value.cycle ? Math.min(100, (state.value.completedVisits - (state.value.cycle - 1) * total) / total * 100) : 0;
});
const supportsLock = Boolean(navigator.locks?.request);

function unlock() {
  releaseLock?.();
  releaseLock = undefined;
}
function updateState(value) {
  state.value = value;
  emit("status-change", { running: value.running, mode: value.mode, phase: value.phase, cycle: value.cycle, visit: value.visit, attempts: value.attempts, completedVisits: value.completedVisits, totalVisitsLimit: value.totalVisitsLimit });
  clock.value = Date.now();
  if (value.phase !== previousPhase) {
    entries.value.unshift({ id: ++entryId, time: new Date().toLocaleTimeString("zh-CN", { hour12: false }), text: value.mode === "preview" ? `文章预览 · ${value.message}` : `第 ${value.cycle} 周期 · 第 ${value.visit} 次 · ${value.message}` });
    entries.value = entries.value.slice(0, 50);
    previousPhase = value.phase;
  }
  if (!value.running || value.phase === "preview") clearInterval(ticker);
  if (!value.running) unlock();
}
function validate() {
  const result = validatePageCycleConfig(form, window.location.origin);
  errors.value = result.errors;
  actionError.value = "";
  if (!result.valid) void nextTick(() => inputRef.value?.closest("form")?.querySelector('[aria-invalid="true"]')?.focus());
  return result.valid ? result.config : null;
}
function save(config) {
  const data = JSON.stringify(config);
  setScopedStorageItem(PAGE_CYCLE_STORAGE_KEY, props.storageScope, data);
  const saved = getScopedStorageItem(PAGE_CYCLE_STORAGE_KEY, props.storageScope) === data;
  showAppToast(
    saved ? "已保存，当前账号下次自动恢复。" : "浏览器存储不可用，本次配置仅在当前页面保留。",
    { type: saved ? "success" : "warning", key: "page-cycle-save" }
  );
}
function saveConfig() {
  const config = validate();
  if (config) save(config);
}
function clearFieldError(key) {
  delete errors.value[key];
  actionError.value = "";
}
async function start(mode) {
  if (busy.value) return;
  const config = validate();
  if (!config) return;
  if (!navigator.onLine) { actionError.value = "当前网络已断开，请联网后再开始。"; return; }
  const current = ++requestId;
  acquiring.value = true;
  save(config);
  const begin = () => {
    if (disposed || current !== requestId) return;
    acquiring.value = false;
    entries.value = [];
    previousPhase = "idle";
    runner.start(config, mode);
    ticker = window.setInterval(() => { clock.value = Date.now(); }, 250);
  };
  try {
    if (supportsLock) {
      await navigator.locks.request(`ma-page-cycle:${normalizeStorageScope(props.storageScope)}`, { ifAvailable: true }, async (lock) => {
        if (disposed || current !== requestId) return;
        if (!lock) { actionError.value = "此账号已在另一个标签页运行任务，请先在那里停止。"; return; }
        await new Promise((resolve) => { releaseLock = resolve; begin(); });
      });
    } else {
      begin();
    }
  } catch {
    if (!disposed && current === requestId) {
      runner.stop("启动失败");
      actionError.value = "无法启动任务，请刷新页面后重试。";
    }
  } finally {
    if (current === requestId) acquiring.value = false;
  }
}
function stop(message = isPreview.value ? "预览已关闭" : "已手动停止，页面已关闭") {
  requestId++;
  acquiring.value = false;
  runner.stop(message);
  unlock();
}
defineExpose({ stop });
function frameLoaded(event) {
  runner.loaded(Number(event.target.dataset.visitId));
}
function handleOffline() { if (busy.value) stop("网络已断开，任务已停止"); }
function handlePageHide() { if (busy.value) stop("页面已离开，任务已停止"); }

try {
  const cached = JSON.parse(getScopedStorageItem(PAGE_CYCLE_STORAGE_KEY, props.storageScope) || "null");
  const result = validatePageCycleConfig(cached, window.location.origin);
  if (result.valid) Object.assign(form, result.config);
} catch { /* A damaged local draft must not prevent opening the tool. */ }
onMounted(() => {
  layoutObserver = new ResizeObserver(([entry]) => {
    layoutWidth.value = Math.floor(entry.contentRect.width);
  });
  layoutObserver.observe(layoutRef.value);
  window.addEventListener("offline", handleOffline);
  window.addEventListener("pagehide", handlePageHide);
});
onBeforeUnmount(() => {
  layoutObserver?.disconnect();
  disposed = true;
  requestId++;
  runner.dispose();
  clearInterval(ticker);
  unlock();
  window.removeEventListener("offline", handleOffline);
  window.removeEventListener("pagehide", handlePageHide);
});
</script>

<template>
  <div class="page-cycle">
    <header class="cycle-summary">
      <div class="cycle-title"><Repeat2 :size="20" aria-hidden="true" /><h1>页面周期访问</h1></div>
      <div class="cycle-header-actions">
        <span class="cycle-badge" :class="{ 'is-running': busy, 'is-error': state.phase === 'error' }" role="status">{{ phaseLabel }}</span>
        <button class="cycle-button cycle-help-button" type="button" aria-label="使用说明" @click="openDetails('help')"><HelpCircle :size="18" aria-hidden="true" /><span>说明</span></button>
      </div>
    </header>

    <div ref="layoutRef" class="cycle-layout" :class="{ 'is-resizing': drag }"
         :style="{ '--panel-width': panelWidth + 'px', '--divider-width': dividerWidth + 'px' }">
      <section id="cycle-config" class="cycle-panel cycle-settings" aria-labelledby="cycle-config-heading">
        <div class="cycle-panel-heading"><h2 id="cycle-config-heading"><Link2 :size="16" aria-hidden="true" />访问配置</h2><span>当前账号 · 本机保存</span></div>
        <form novalidate @submit.prevent="start('cycle')">
          <fieldset :disabled="busy">
            <div class="cycle-field cycle-url-field">
              <label for="cycle-url">文章链接</label>
              <div class="cycle-url-entry"><input id="cycle-url" ref="inputRef" v-model="form.url" type="url" spellcheck="false" placeholder="https://…" :aria-invalid="Boolean(errors.url)" :aria-describedby="errors.url ? 'cycle-url-error' : undefined" @input="clearFieldError('url')" /><button type="button" class="cycle-button cycle-timing-trigger" aria-label="时间设置" :title="form.timingMode === 'random' ? '时间设置：随机区间' : '时间设置：固定时间'" @click="openDetails('timing')"><Settings2 :size="16" aria-hidden="true" /><span>{{ form.timingMode === 'random' ? '随机' : '固定' }}</span></button></div>
              <p v-if="errors.url" id="cycle-url-error" class="cycle-error">{{ errors.url }}</p>
            </div>
            <div class="cycle-numbers">
              <div class="cycle-field"><label for="cycle-count">每周期次数</label><div class="cycle-input-unit"><input id="cycle-count" v-model="form.visitsPerCycle" type="number" min="1" max="100" step="1" inputmode="numeric" :aria-invalid="Boolean(errors.visitsPerCycle)" :aria-describedby="errors.visitsPerCycle ? 'cycle-count-error' : undefined" @input="clearFieldError('visitsPerCycle')" /><span>次</span></div><p v-if="errors.visitsPerCycle" id="cycle-count-error" class="cycle-error">{{ errors.visitsPerCycle }}</p></div>
              <div class="cycle-field"><label :for="form.timingMode === 'random' ? 'cycle-dwell-range' : 'cycle-dwell'">每次停留</label><button v-if="form.timingMode === 'random'" id="cycle-dwell-range" type="button" class="cycle-button cycle-range-trigger" aria-label="每次停留随机区间，修改时间" @click="openDetails('timing')"><span>{{ form.dwellMinSeconds }}–{{ form.dwellMaxSeconds }}</span><small>秒</small></button><div v-else class="cycle-input-unit"><input id="cycle-dwell" v-model="form.dwellSeconds" type="number" min="1" max="3600" step="1" inputmode="numeric" :aria-invalid="Boolean(errors.dwellSeconds)" :aria-describedby="errors.dwellSeconds ? 'cycle-dwell-error' : undefined" @input="clearFieldError('dwellSeconds')" /><span>秒</span></div><p v-if="errors.dwellSeconds" id="cycle-dwell-error" class="cycle-error">{{ errors.dwellSeconds }}</p></div>
              <div class="cycle-field"><label :for="form.timingMode === 'random' ? 'cycle-interval-range' : 'cycle-interval'">周期间隔</label><button v-if="form.timingMode === 'random'" id="cycle-interval-range" type="button" class="cycle-button cycle-range-trigger" aria-label="周期间隔随机区间，修改时间" @click="openDetails('timing')"><span>{{ form.intervalMinSeconds }}–{{ form.intervalMaxSeconds }}</span><small>秒</small></button><div v-else class="cycle-input-unit"><input id="cycle-interval" v-model="form.intervalSeconds" type="number" min="0" max="86400" step="1" inputmode="numeric" :aria-invalid="Boolean(errors.intervalSeconds)" :aria-describedby="errors.intervalSeconds ? 'cycle-interval-error' : undefined" @input="clearFieldError('intervalSeconds')" /><span>秒</span></div><p v-if="errors.intervalSeconds" id="cycle-interval-error" class="cycle-error">{{ errors.intervalSeconds }}</p></div>
            </div>
            <div class="cycle-limit-row">
              <label class="cycle-limit-toggle" for="cycle-limit-enabled"><input id="cycle-limit-enabled" v-model="form.limitEnabled" type="checkbox" @change="clearFieldError('totalVisits')" /><span>累计停留后停止</span></label>
              <div v-if="form.limitEnabled" class="cycle-field cycle-limit-value"><div class="cycle-input-unit"><input id="cycle-total-visits" v-model="form.totalVisits" type="number" min="1" max="9007199254740991" step="1" inputmode="numeric" aria-label="累计停留次数上限" :aria-invalid="Boolean(errors.totalVisits)" :aria-describedby="errors.totalVisits ? 'cycle-total-error' : undefined" @input="clearFieldError('totalVisits')" /><span>次</span></div></div>
              <span v-else class="cycle-unlimited">不限次数</span>
            </div>
            <p v-if="errors.totalVisits" id="cycle-total-error" class="cycle-error">{{ errors.totalVisits }}</p>
          </fieldset>
          <div class="cycle-formula" role="status"><Timer :size="15" aria-hidden="true" /><span v-if="estimatedSeconds !== null">每轮约 <b>{{ estimatedSeconds }}</b> 秒，另加加载时间</span><span v-else>请填写有效的访问参数</span></div>
          <div class="cycle-actions">
            <button type="submit" class="cycle-button cycle-primary" :disabled="busy" aria-label="开始循环"><Play :size="16" aria-hidden="true" /><span>开始</span></button>
            <button type="button" class="cycle-button cycle-stop" :disabled="!busy" :aria-label="isPreview && busy ? '关闭预览' : '停止'" @click="stop()"><Square :size="15" aria-hidden="true" /><span>{{ isPreview && busy ? '关闭' : '停止' }}</span></button>
            <button type="button" class="cycle-button" :disabled="busy" aria-label="单次预览" @click="start('preview')"><Eye :size="16" aria-hidden="true" /><span>预览</span></button>
            <button type="button" class="cycle-button" :disabled="busy" aria-label="保存配置" @click="saveConfig"><Save :size="15" aria-hidden="true" /><span>保存</span></button>
          </div>
        </form>
        <div class="cycle-settings-tip"><p>周期结束后等待间隔，再开始下一轮。</p><p>切换菜单继续；退出登录或关闭网页时停止。</p></div>
      </section>

      <div class="cycle-divider" role="separator" aria-orientation="vertical" aria-controls="cycle-config"
           aria-label="调整访问配置宽度" title="拖动或按左右方向键调整宽度，双击恢复默认"
           :tabindex="maxPanelWidth > minPanelWidth ? 0 : -1"
           :aria-valuemin="minPanelWidth" :aria-valuemax="maxPanelWidth" :aria-valuenow="panelWidth"
           :aria-valuetext="`${panelWidth} 像素`"
           @pointerdown="startResize" @pointermove="moveResize" @pointerup="finishResize"
           @pointercancel="finishResize" @lostpointercapture="finishResize"
           @keydown="resizeByKey" @dblclick="savePanelWidth(null)"></div>

      <div class="cycle-main">
        <section class="cycle-panel cycle-monitor" aria-label="当前执行进度">
          <dl class="cycle-stats"><div><dt>{{ isPreview ? '执行模式' : '当前周期' }}</dt><dd>{{ isPreview ? '预览' : state.cycle || '—' }}<small v-if="state.cycle && !isPreview">轮</small></dd></div><div><dt>{{ isPreview ? '打开页面' : '本周期进度' }}</dt><dd>{{ isPreview ? state.attempts : state.visit || 0 }}<small>{{ isPreview ? '次' : `/ ${state.cycle ? state.visitsPerCycle : form.visitsPerCycle || '—'} 次` }}</small></dd></div><div><dt>{{ state.phase === 'loading' ? '加载等待上限' : isPreview ? '关闭方式' : state.phase === 'interval' ? '距离下一周期' : '剩余停留时间' }}</dt><dd>{{ isPreview && state.phase !== 'loading' ? '手动' : state.deadline ? remaining : '—' }}<small v-if="!isPreview || state.phase === 'loading'">秒</small></dd></div></dl>
          <dl class="cycle-times" aria-label="本次任务时间">
            <div><dt>开始</dt><dd :title="state.startedAt == null ? '尚未开始' : new Date(state.startedAt).toLocaleString('zh-CN', { hour12: false })"><time :datetime="state.startedAt == null ? undefined : new Date(state.startedAt).toISOString()">{{ formatPageCycleTime(state.startedAt) }}</time></dd></div>
            <div><dt>结束</dt><dd :class="{ 'is-active': state.running }" :title="state.endedAt == null ? (state.running ? '任务结束后显示实际结束时间' : '尚未结束') : new Date(state.endedAt).toLocaleString('zh-CN', { hour12: false })"><time :datetime="state.endedAt == null ? undefined : new Date(state.endedAt).toISOString()">{{ state.running ? (isPreview ? '预览中' : '运行中') : formatPageCycleTime(state.endedAt) }}</time></dd></div>
          </dl>
          <div v-if="!isPreview" class="cycle-progress" role="progressbar" aria-label="本周期已完成停留比例" :aria-valuenow="Math.round(progress)" aria-valuemin="0" aria-valuemax="100"><span :style="{ width: `${progress}%` }" /></div>
          <div class="cycle-monitor-bottom"><p role="status" :title="state.message">{{ state.message }}</p><span v-if="isPreview">仅预览，不计入循环次数</span><span v-else>完成 {{ state.completedCycles }} 周期 · {{ state.completedVisits }}<template v-if="state.totalVisitsLimit !== null"> / {{ state.totalVisitsLimit }}</template> 次停留</span></div>
        </section>

        <section class="cycle-panel cycle-preview" aria-labelledby="cycle-preview-heading">
          <div class="cycle-panel-heading"><h2 id="cycle-preview-heading"><Globe :size="16" aria-hidden="true" />页面预览</h2><span class="cycle-address" :title="targetHost">{{ targetHost }}</span></div>
          <div class="cycle-preview-body">
            <iframe v-if="state.frameUrl" :key="state.frameId" :data-visit-id="state.frameId" :src="state.frameUrl" title="文章页面预览" sandbox="allow-scripts allow-same-origin" referrerpolicy="strict-origin-when-cross-origin" @load="frameLoaded" />
            <div v-else class="cycle-empty"><Globe v-if="state.phase !== 'interval'" :size="28" aria-hidden="true" /><h3>{{ state.phase === 'interval' ? `${remaining} 秒后开始下一周期` : state.phase === 'completed' ? '已完成全部停留' : state.cycle ? '页面已关闭' : '文章将在这里打开' }}</h3><button v-if="state.running && state.phase === 'interval'" type="button" class="cycle-button cycle-primary" @click="runner.skipInterval()"><SkipForward :size="16" aria-hidden="true" />立即进入下一周期</button><p v-else>打开 → 停留 → 关闭</p></div>
          </div>
          <p class="cycle-preview-note">执行次数不等于平台新增浏览量。</p>
        </section>
      </div>
    </div>

    <footer class="cycle-panel cycle-log" aria-label="执行记录">
      <div class="cycle-latest" :title="entries[0]?.text || '尚未开始'"><span>最新记录</span><p>{{ entries[0]?.text || '尚未开始，配置完成后可先单次预览。' }}</p></div>
      <button class="cycle-button" type="button" aria-label="查看执行记录" @click="openDetails('logs')">记录 <span>{{ entries.length }}</span></button>
    </footer>

    <dialog ref="detailsRef" class="cycle-dialog" aria-labelledby="cycle-dialog-title">
      <div class="cycle-dialog-inner">
        <header><h2 id="cycle-dialog-title">{{ detailKind === 'logs' ? '执行记录' : detailKind === 'timing' ? '时间设置' : '使用说明' }}</h2><button class="cycle-button" type="button" aria-label="关闭弹层" autofocus @click="closeDetails"><X :size="19" aria-hidden="true" /></button></header>
        <div class="cycle-dialog-content">
          <template v-if="detailKind === 'logs'"><p class="cycle-help">本次尝试打开 {{ state.attempts }} 次，最多保留 50 条记录。</p><ol v-if="entries.length" class="cycle-log-list"><li v-for="entry in entries" :key="entry.id"><time>{{ entry.time }}</time><span>{{ entry.text }}</span></li></ol><p v-else class="cycle-help">尚未开始。</p></template>
          <form v-else-if="detailKind === 'timing'" class="cycle-timing-form" novalidate @submit.prevent="saveTiming">
            <fieldset class="cycle-timing-mode"><legend>执行模式</legend><div><label v-for="mode in [{ value: 'fixed', label: '固定时间' }, { value: 'random', label: '随机区间' }]" :key="mode.value"><input v-model="timingDraft.timingMode" type="radio" name="cycle-timing-mode" :value="mode.value" @change="timingErrors = {}" />{{ mode.label }}</label></div></fieldset>
            <div v-for="group in timingGroups" :key="group.kind" class="cycle-timing-group">
              <h3>{{ group.label }}（秒）</h3>
              <div v-if="timingDraft.timingMode === 'random'" class="cycle-timing-range">
                <div v-for="bound in [{ suffix: 'MinSeconds', label: '最短' }, { suffix: 'MaxSeconds', label: '最长' }]" :key="bound.suffix" class="cycle-field"><label :for="`timing-${group.kind}-${bound.suffix}`">{{ bound.label }}</label><input :id="`timing-${group.kind}-${bound.suffix}`" v-model="timingDraft[group.kind + bound.suffix]" type="number" :min="group.min" :max="group.max" step="1" inputmode="numeric" :aria-label="`${group.label}${bound.label}秒数`" :aria-invalid="Boolean(timingErrors[group.kind + bound.suffix])" :aria-describedby="timingErrors[group.kind + bound.suffix] ? `timing-${group.kind}-${bound.suffix}-error` : undefined" @input="delete timingErrors[group.kind + bound.suffix]" /><p v-if="timingErrors[group.kind + bound.suffix]" :id="`timing-${group.kind}-${bound.suffix}-error`" class="cycle-error">{{ timingErrors[group.kind + bound.suffix] }}</p></div>
              </div>
              <div v-else class="cycle-field"><label :for="`timing-${group.kind}-fixed`">固定秒数</label><input :id="`timing-${group.kind}-fixed`" v-model="timingDraft[group.kind + 'Seconds']" type="number" :min="group.min" :max="group.max" step="1" inputmode="numeric" :aria-label="`${group.label}固定秒数`" :aria-invalid="Boolean(timingErrors[group.kind + 'Seconds'])" :aria-describedby="timingErrors[group.kind + 'Seconds'] ? `timing-${group.kind}-fixed-error` : undefined" @input="delete timingErrors[group.kind + 'Seconds']" /><p v-if="timingErrors[group.kind + 'Seconds']" :id="`timing-${group.kind}-fixed-error`" class="cycle-error">{{ timingErrors[group.kind + 'Seconds'] }}</p></div>
            </div>
            <p class="cycle-help">{{ timingDraft.timingMode === 'random' ? '每次停留、每轮间隔分别取区间内的整数秒，包含上下限；每周期次数不变。' : '每次停留和每轮间隔使用固定秒数。' }}</p>
            <div class="cycle-timing-actions"><button type="button" class="cycle-button" @click="closeDetails">取消</button><button type="submit" class="cycle-button cycle-primary">应用时间设置</button></div>
          </form>
          <div v-else class="cycle-instructions">
            <p>文章链接旁的“固定 / 随机”按钮打开时间设置。随机模式在每次加载完成后选择停留秒数，在每轮结束后选择间隔秒数；取值包含上下限，倒计时中途不重新取值。本次实际时间可在进度提示与执行记录查看。</p>
            <p>每周期依次打开指定次数，每次收到加载信号后开始停留计时。最后一次关闭后，等待周期间隔再开始下一周期。</p>
            <p>可勾选“累计停留后停止”，达到指定的完整停留次数后自动结束，即使当前周期尚未完成；不勾选则持续执行。每次开始重新计数，未完成的停留不计入累计次数。等待期间可点击“立即进入下一周期”跳过本次间隔，之后仍使用配置的间隔。</p>
            <p>预览只打开一个页面，加载后保持打开，不使用固定或随机停留时间、不进入下一周期、不计入累计停留次数。点击“关闭”结束预览；切换菜单后可返回或从侧栏关闭。开始循环才按配置计时。开始时自动保存配置，也可单独点击保存。</p>
            <p>此文章分享链接会使用已验证的社区 H5 地址打开。文章正文在预览区内部滚动，当前页面保持不变。切换菜单后预览被隐藏，平台可能不将隐藏页面计入有效浏览量。</p>
            <p>切换本应用菜单时任务继续，返回后保留运行进度；其他菜单的侧栏可查看或停止后台任务。退出登录、关闭网页、离线或撤销此菜单权限时停止。后台计时可能延后，项目闲置退出设置仍然生效；刷新只恢复配置。</p>
            <p>停留从加载信号后计时。空白或拒绝嵌入时请停止；执行次数不等于平台新增浏览量。</p>
            <p v-if="!supportsLock">当前环境不支持跨标签运行锁，请勿同时在多个标签页启动。</p>
          </div>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.page-cycle {
  --cy-surface: #fff; --cy-soft: #f5f8fa; --cy-text: #172b3a; --cy-muted: #556575;
  --cy-line: #dce4e9; --cy-accent: #0f766e; --cy-tint: #edf8f5; --cy-error: #b42318; --cy-on-accent: #fff;
  color: var(--cy-text); display: grid; grid-template-rows: 44px minmax(0, 1fr) 46px;
  gap: 10px; height: 100%; min-width: 0; min-height: 0; overflow: hidden;
}
:global(html.dark .page-cycle) { --cy-surface: #111c27; --cy-soft: #172531; --cy-text: #e9f0f6; --cy-muted: #a9b9c8; --cy-line: #334454; --cy-accent: #5eead4; --cy-tint: #18332f; --cy-error: #fda4af; --cy-on-accent: #10332d; }
:global(.workspace.is-page-cycle-workspace) { padding: 12px; min-height: 0; overflow: hidden; }
.cycle-summary, .cycle-title, .cycle-header-actions { display: flex; align-items: center; gap: 10px; min-width: 0; }
.cycle-summary { justify-content: space-between; }
.cycle-title { color: var(--cy-accent); }
.cycle-title h1 { margin: 0; font-size: 20px; font-weight: 750; color: var(--cy-text); white-space: nowrap; }
.cycle-badge { padding: 5px 10px; flex-shrink: 0; border-radius: 20px; background: var(--cy-surface); color: var(--cy-muted); border: 1px solid var(--cy-line); font-size: 12px; }
.cycle-badge.is-running { color: var(--cy-accent); border-color: var(--cy-accent); }
.cycle-badge.is-error, .cycle-error { color: var(--cy-error); }
.cycle-layout { display: grid; grid-template-columns: var(--panel-width) var(--divider-width) minmax(0, 1fr); row-gap: 12px; min-height: 0; }
.cycle-divider {
  display: grid;
  place-items: center;
  cursor: col-resize;
  touch-action: none;
  user-select: none;
  background: linear-gradient(var(--cy-line), var(--cy-line)) center / 1px 100% no-repeat;
}
.cycle-divider[tabindex="-1"] { visibility: hidden; }
.cycle-divider::after {
  content: "";
  width: 5px;
  height: 42px;
  border-radius: 4px;
  background: var(--cy-muted);
  opacity: .55;
}
.cycle-divider:is(:hover, :focus-visible)::after,
.is-resizing .cycle-divider::after { background: var(--cy-accent); opacity: 1; }
.cycle-divider:focus-visible { outline: 2px solid var(--cy-accent); outline-offset: -2px; }
.is-resizing { cursor: col-resize; user-select: none; }
.is-resizing iframe { pointer-events: none; }
.cycle-panel { min-width: 0; min-height: 0; background: var(--cy-surface); border: 1px solid var(--cy-line); border-radius: 10px; overflow: hidden; }
.cycle-panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 36px; padding: 8px 12px; border-bottom: 1px solid var(--cy-line); }
.cycle-panel-heading h2 { display: flex; flex-shrink: 0; align-items: center; gap: 6px; margin: 0; font-size: 14px; font-weight: 650; }
.cycle-panel-heading > span { font-size: 12px; color: var(--cy-muted); }
.cycle-settings { display: flex; flex-direction: column; }
.cycle-settings form { padding: 12px; overflow: auto; min-height: 0; }
.cycle-settings fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
.cycle-field { min-width: 0; }
.cycle-url-field { margin-bottom: 10px; }
.cycle-field label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 4px; line-height: 18px; }
.cycle-field input { width: 100%; min-width: 0; border: 1px solid var(--cy-line); border-radius: 7px; background: var(--cy-surface); color: var(--cy-text); font-size: 16px; padding: 8px; height: 44px; }
.cycle-field [aria-invalid="true"] { border-color: var(--cy-error); }
.cycle-field input:disabled { color: var(--cy-muted); background: var(--cy-soft); }
.cycle-input-unit { position: relative; }
.cycle-input-unit input { padding-right: 26px; appearance: textfield; -moz-appearance: textfield; }
.cycle-input-unit input::-webkit-inner-spin-button, .cycle-input-unit input::-webkit-outer-spin-button { appearance: none; margin: 0; }
.cycle-input-unit > span { position: absolute; top: 50%; right: 8px; transform: translateY(-50%); font-size: 12px; color: var(--cy-muted); pointer-events: none; }
.cycle-url-entry { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; }
.cycle-button.cycle-timing-trigger { padding-inline: 6px; }
.cycle-button.cycle-range-trigger { width: 100%; min-width: 0; height: 44px; padding: 3px; white-space: normal; font-size: 13px; line-height: 16px; }
.cycle-range-trigger span { min-width: 0; overflow-wrap: anywhere; }
.cycle-range-trigger small { font-size: 11px; font-weight: 400; color: var(--cy-muted); }
.cycle-timing-mode { padding: 0; border: 0; margin: 0; }
.cycle-timing-mode legend, .cycle-timing-group h3 { font-size: 14px; font-weight: 600; margin: 0 0 6px; }
.cycle-timing-mode > div, .cycle-timing-range { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.cycle-timing-mode label { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 8px; border: 1px solid var(--cy-line); border-radius: 7px; cursor: pointer; font-size: 14px; }
.cycle-timing-mode label:has(:checked) { color: var(--cy-accent); background: var(--cy-tint); border-color: var(--cy-accent); }
.cycle-timing-mode input { accent-color: var(--cy-accent); }
.cycle-timing-mode input:focus-visible { outline: 2px solid var(--cy-accent); outline-offset: 3px; }
.cycle-timing-group { margin-top: 16px; }
.cycle-timing-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.cycle-numbers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.cycle-limit-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; min-height: 44px; }
.cycle-limit-toggle { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; font-size: 12px; font-weight: 600; cursor: pointer; flex-shrink: 0; }
.cycle-limit-toggle input { width: 18px; height: 18px; margin: 0; accent-color: var(--cy-accent); }
.cycle-limit-toggle input:focus-visible { outline: 2px solid var(--cy-accent); outline-offset: 3px; }
.cycle-limit-value { flex: 1; }
.cycle-unlimited { margin-left: auto; font-size: 12px; color: var(--cy-muted); }
.cycle-help, .cycle-error, .cycle-notice { margin: 6px 0 0; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.cycle-help, .cycle-notice { color: var(--cy-muted); }
.cycle-formula { display: flex; align-items: center; gap: 6px; margin: 10px 0; font-size: 12px; line-height: 18px; color: var(--cy-muted); }
.cycle-formula svg { flex-shrink: 0; }
.cycle-formula b { color: var(--cy-text); }
.cycle-button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-width: 44px; min-height: 44px; border: 1px solid var(--cy-line); border-radius: 7px; padding: 6px 8px; cursor: pointer; touch-action: manipulation; color: var(--cy-text); background: var(--cy-surface); font-size: 13px; font-weight: 600; white-space: nowrap; transition: background-color 160ms, border-color 160ms; }
.cycle-button:hover:not(:disabled) { background: var(--cy-tint); border-color: var(--cy-accent); }
.cycle-button:active:not(:disabled) { filter: brightness(.94); }
.cycle-button:disabled { opacity: .45; cursor: not-allowed; }
.cycle-button:focus-visible, .cycle-field input:focus-visible { outline: 2px solid var(--cy-accent); outline-offset: 2px; }
.cycle-actions { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.cycle-actions .cycle-button { padding-inline: 3px; }
.cycle-primary, .cycle-primary:hover:not(:disabled) { color: var(--cy-on-accent); background: var(--cy-accent); border-color: var(--cy-accent); }
.cycle-stop:not(:disabled) { color: var(--cy-error); border-color: var(--cy-error); }
.cycle-settings-tip { margin-top: auto; flex-shrink: 0; padding: 12px; color: var(--cy-muted); background: var(--cy-soft); font-size: 12px; line-height: 1.6; }
.cycle-settings-tip p { margin: 0; }
.cycle-main { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 10px; min-width: 0; min-height: 0; }
.cycle-monitor { padding: 10px 12px; }
.cycle-stats { display: grid; grid-template-columns: 1fr 1fr 1.15fr; gap: 10px; margin: 0 0 8px; }
.cycle-stats > div + div { padding-left: 12px; border-left: 1px solid var(--cy-line); }
.cycle-stats dt { font-size: 12px; color: var(--cy-muted); line-height: 18px; }
.cycle-stats dd { margin: 3px 0 0; font-size: 24px; line-height: 1.2; font-weight: 650; font-variant-numeric: tabular-nums; }
.cycle-stats small { font-size: 12px; color: var(--cy-muted); margin-left: 4px; font-weight: 400; }
.cycle-times { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0 0 8px; padding-top: 7px; border-top: 1px solid var(--cy-line); }
.cycle-times > div { display: flex; align-items: center; gap: 5px; min-width: 0; white-space: nowrap; line-height: 18px; }
.cycle-times dt { flex-shrink: 0; color: var(--cy-muted); font-size: 11px; }
.cycle-times dd { margin: 0; color: var(--cy-text); font-size: 11px; font-variant-numeric: tabular-nums; }
.cycle-times .is-active { color: var(--cy-accent); }
.cycle-progress { height: 3px; border-radius: 3px; overflow: hidden; background: var(--cy-soft); }
.cycle-progress span { display: block; height: 100%; background: var(--cy-accent); }
.cycle-monitor-bottom { display: flex; justify-content: space-between; gap: 8px; margin-top: 6px; font-size: 12px; line-height: 18px; color: var(--cy-muted); min-width: 0; }
.cycle-monitor-bottom p { margin: 0; color: var(--cy-text); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cycle-monitor-bottom > span { flex-shrink: 0; }
.cycle-preview { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
.cycle-address { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cycle-preview-body { position: relative; min-height: 0; overflow: hidden; background: var(--cy-soft); }
.cycle-preview-body iframe { position: absolute; inset: 0; display: block; width: 100%; height: 100%; border: 0; background: white; }
.cycle-empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; padding: 12px; color: var(--cy-muted); }
.cycle-empty > svg { color: var(--cy-accent); flex-shrink: 0; }
.cycle-empty h3 { font-size: 16px; margin: 0; font-weight: 600; color: var(--cy-text); }
.cycle-empty p { font-size: 12px; margin: 0; }
.cycle-preview-note { padding: 5px 12px; font-size: 12px; color: var(--cy-muted); line-height: 18px; margin: 0; border-top: 1px solid var(--cy-line); }
.cycle-log { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-left: 12px; }
.cycle-latest { display: flex; align-items: center; gap: 12px; min-width: 0; font-size: 12px; }
.cycle-latest > span { flex-shrink: 0; color: var(--cy-muted); }
.cycle-latest p { margin: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cycle-log > button { flex-shrink: 0; border-block: 0; border-right: 0; border-radius: 0; padding-inline: 12px; }
.cycle-log button > span { color: var(--cy-accent); }
.cycle-dialog { width: min(640px, calc(100vw - 24px)); max-height: min(80dvh, 640px); padding: 0; border: 1px solid var(--cy-line); border-radius: 12px; color: var(--cy-text); background: var(--cy-surface); }
.cycle-dialog::backdrop { background: rgb(0 0 0 / .5); }
.cycle-dialog-inner { display: flex; flex-direction: column; max-height: inherit; min-height: 0; }
.cycle-dialog header { display: flex; flex-shrink: 0; align-items: center; justify-content: space-between; gap: 16px; padding: 10px 16px; border-bottom: 1px solid var(--cy-line); }
.cycle-dialog h2 { margin: 0; font-size: 17px; font-weight: 650; }
.cycle-dialog-content { padding: 16px; overflow: auto; min-height: 0; }
.cycle-instructions { font-size: 14px; line-height: 1.8; }
.cycle-instructions p { margin: 0 0 12px; }
.cycle-log-list { padding: 0; margin: 8px 0 0; list-style: none; }
.cycle-log-list li { display: flex; align-items: baseline; gap: 12px; padding: 10px 0; font-size: 13px; border-bottom: 1px solid var(--cy-line); }
.cycle-log-list time { color: var(--cy-muted); font-variant-numeric: tabular-nums; flex-shrink: 0; }
@media (min-width: 821px) and (min-height: 501px) {
  .cycle-layout { grid-template-rows: auto minmax(0, 1fr); }
  .cycle-main { display: contents; }
  .cycle-monitor { grid-column: 1; grid-row: 1; }
  .cycle-settings { grid-column: 1; grid-row: 2; }
  .cycle-divider { grid-column: 2; grid-row: 1 / span 2; }
  .cycle-preview { grid-column: 3; grid-row: 1 / span 2; }
  .cycle-stats { gap: 6px; }
  .cycle-stats > div + div { padding-left: 6px; }
  .cycle-stats dd { font-size: 20px; overflow-wrap: anywhere; }
  .cycle-stats small { margin-left: 3px; }
  .cycle-monitor-bottom { flex-direction: column; gap: 2px; }
  .cycle-monitor-bottom > span { overflow-wrap: anywhere; }
}
@media (max-width: 1100px) { .cycle-layout { row-gap: 8px; } .cycle-stats > div + div { padding-left: 6px; } }
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  :global(.app-shell.is-viewport-workbench-shell .workspace.is-page-cycle-workspace) { height: auto; min-height: 0; overflow: hidden; padding: 8px max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left)); }
  .page-cycle { gap: 8px; }
}
/* 手机顶栏已有页名，状态和说明与记录共用一行。 */
@media (max-width: 680px) and (orientation: portrait),
       (max-width: 820px) and (orientation: landscape) and (max-height: 500px),
       (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .page-cycle { grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: minmax(0, 1fr) 46px; }
  .cycle-layout { grid-area: 1 / 1 / 2 / 3; }
  .cycle-summary { grid-area: 2 / 2; }
  .cycle-title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .cycle-log { grid-area: 2 / 1; }
}
@media (max-width: 680px) and (orientation: portrait) {
  .cycle-help-button span { display: none; }
  .cycle-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); gap: 8px; }
  .cycle-divider { display: none; }
  .cycle-title h1 { font-size: 17px; } .cycle-title > svg { display: none; }
  .cycle-header-actions { gap: 6px; } .cycle-help-button { padding-inline: 8px; }
  .cycle-settings .cycle-panel-heading, .cycle-settings-tip { display: none; }
  .cycle-settings form { padding: 8px; }
  .cycle-url-field { margin-bottom: 6px; }
  .cycle-formula { margin: 6px 0; }
  .cycle-main { gap: 8px; }
  .cycle-monitor { padding: 6px 8px; }
  .cycle-stats { margin-bottom: 4px; gap: 6px; }
  .cycle-stats dd { font-size: 20px; margin-top: 0; }
  .cycle-monitor-bottom { margin-top: 3px; font-size: 11px; line-height: 16px; }
  .cycle-preview .cycle-panel-heading { padding: 6px 8px; min-height: 30px; }
  .cycle-preview .cycle-address { max-width: 55%; }
  .cycle-preview-note { font-size: 11px; padding: 3px 8px; }
  .cycle-empty { gap: 4px; padding: 4px; } .cycle-empty h3 { font-size: 14px; }
  .cycle-empty > svg { width: 22px; height: 22px; }
  .cycle-latest > span { display: none; }
}
@media (max-height: 600px) {
  .cycle-settings-tip, .cycle-settings .cycle-panel-heading { display: none; }
  .cycle-settings form { padding: 8px; }
  .cycle-field label { margin-bottom: 2px; }
  .cycle-url-field { margin-bottom: 6px; }
  .cycle-formula { margin: 6px 0; }
  .cycle-monitor { padding: 6px 8px; }
  .cycle-stats { margin-bottom: 4px; } .cycle-stats dd { font-size: 20px; }
  .cycle-monitor-bottom { margin-top: 3px; }
  .cycle-empty { gap: 4px; padding: 4px; }
  .cycle-empty > svg, .cycle-empty p { display: none; }
}
@media (max-height: 430px) and (orientation: landscape) {
  .page-cycle { gap: 6px; }
  .cycle-settings form { display: flex; flex-direction: column; }
  .cycle-settings .cycle-formula:not(.has-notice) { display: none; }
  .cycle-url-field label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .cycle-limit-row { margin-top: 6px; }
  .cycle-formula { margin: 4px 0; }
  .cycle-actions { margin-top: 0; }
  .cycle-monitor-bottom > span { display: none; }
}
@media (max-width: 820px) and (orientation: landscape) and (max-height: 500px),
       (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .page-cycle { gap: 6px; }
  .cycle-layout { grid-template-rows: minmax(0, 1fr); }
  /* 配置项独立滚动，预览与停止始终可用。 */
  .cycle-settings form { display: flex; flex: 1; flex-direction: column; gap: 4px; padding-block: 6px; overflow: hidden; }
  .cycle-limit-row { margin-top: 4px; }
  .cycle-settings fieldset { flex: 1; min-height: 0; overflow-y: auto; }
  .cycle-actions { flex: none; }
  .cycle-main { grid-template-rows: fit-content(36%) minmax(0, 1fr); gap: 6px; }
  .cycle-monitor { padding-block: 4px; overflow-y: auto; }
  .cycle-stats { grid-template-columns: auto auto auto; gap: 6px; }
  .cycle-stats > div { display: flex; align-items: center; flex-wrap: wrap; gap: 0 5px; }
  .cycle-stats dd { margin-top: 0; font-size: 16px; overflow-wrap: anywhere; }
  .cycle-times { margin-bottom: 3px; padding-top: 2px; }
  /* 当前消息已在底部记录中显示，保留原有读屏播报。 */
  .cycle-monitor-bottom { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .cycle-preview .cycle-panel-heading { min-height: 0; padding: 4px 8px; }
  .cycle-preview-note { padding: 2px 8px; font-size: 11px; }
  .cycle-empty { overflow-y: auto; justify-content: safe center; }
  @media (max-height: 360px) {
    /* 说明中仍可查阅同一条计数提示。 */
    .cycle-preview-note { display: none; }
  }
  @media (max-width: 539px) {
    .cycle-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: repeat(2, 100%); overflow-y: auto; }
    .cycle-divider, .cycle-latest > span, .cycle-help-button span { display: none; }
  }
}
@media (prefers-reduced-motion: reduce) { .cycle-button { transition: none; } }
</style>
