<script setup>
import {
  computed,
  ref,
  nextTick,
  onMounted,
  onBeforeUnmount,
  watch,
} from "vue";
import {
  FileText,
  Sparkles,
  CalendarDays,
  History,
  Check,
  Copy,
  Save,
  Square,
  RotateCcw,
  ArrowLeft,
  ExternalLink,
  Edit3,
  Eye,
  Eraser,
  Trash2,
  FolderOpen,
  X,
} from "@lucide/vue";
import {
  getWorkReportOptions,
  getWorkReportSources,
  getWorkReports,
  getWorkReport,
  deleteWorkReport,
  deleteWorkReports,
  prepareWorkReport,
  generateAiWorkReport,
  saveWorkReport,
  copyWorkReport,
} from "../api/client.js";
import {
  chinaDate,
  recentReportRange,
  shiftReportDate,
  validReportDate,
  groupWorkReportSources,
} from "../../../shared/workReport.mjs";
import { workReportTextBlocks } from "../../../shared/workReportStreaming.mjs";
import { getScopedStorageKey } from "../utils/userStorage.js";
import { copyMonthlyArchive } from "../utils/monthlyDailyReport.js";
import {
  workReportClipboard,
  createWorkReportDateOptions,
  sameWorkReportRange,
} from "../utils/workReport.js";

const props = defineProps({
  sessionToken: { type: String, required: true },
  storageScope: { type: String, required: true },
  beforeRead: Function,
  active: Boolean,
  today: String,
});
const range = ref(recentReportRange());
const rangeMode = ref("recent");
let observedToday = chinaDate();
const available = ref(null);
const selectedDates = ref(new Set());
const history = ref([]);
const asideTab = ref("sources");
const mobilePane = ref("sources");
const activeTab = ref("oral");
const options = ref({ canUseAi: false, providers: [] });
const optionsUnavailable = ref(false);
const providerKey = ref("");
const modelKey = ref("");
const style = ref("standard");
const report = ref(null);
const editMode = ref(false);
const liveResult = ref(null);
const cleared = ref(false);
const reader = ref(null);
const oral = ref("");
const detail = ref("");
const busy = ref("");
const booting = ref(true);
const message = ref("正在读取最近七天的记录…");
const error = ref(false);
const localConflict = ref(false);
const historySelection = ref(new Set());
const historyError = ref("");
const pendingDelete = ref(null);
const historyDeleteDialog = ref(null);
const deleteError = ref("");
let deleteFocus = null;
const selectionChanged = ref(false);
let alive = true,
  controller,
  prepareId = null,
  generationId = null,
  generationInput = "",
  historyLoadId = 0;
let savePromise = null;
const storageKey = getScopedStorageKey(
  "ma_work_report_draft_v1",
  props.storageScope,
);
const sourceDates = computed(() =>
  available.value
    ? createWorkReportDateOptions(
        available.value.range,
        available.value.sources,
      )
    : [],
);
const selected = computed(
  () =>
    new Set(
      (available.value?.sources || [])
        .filter((source) => selectedDates.value.has(source.date))
        .map((source) => source.id),
    ),
);
const availableDateCount = computed(
  () => sourceDates.value.filter((day) => day.count > 0).length,
);
const undatedWeeklyCount = computed(
  () => available.value?.candidates?.length || 0,
);
const reportGroups = computed(() =>
  groupWorkReportSources(
    report.value?.sources ||
      (available.value?.sources || []).filter((source) =>
        selected.value.has(source.id),
      ),
  ),
);
const models = computed(
  () =>
    options.value.providers.find((item) => item.key === providerKey.value)
      ?.models || [],
);
const dirty = computed(
  () =>
    !!report.value &&
    (report.value.saved === false ||
      oral.value !== report.value.oral ||
      detail.value !== report.value.detail),
);
const confirmed = computed(() => report.value?.status === "confirmed");
const rangeChanged = computed(
  () =>
    available.value && !sameWorkReportRange(available.value.range, range.value),
);
const canPrepare = computed(
  () =>
    available.value &&
    selected.value.size > 0 &&
    !rangeChanged.value &&
    !busy.value &&
    !booting.value,
);
const canGenerate = computed(
  () =>
    options.value.canUseAi &&
    !!modelKey.value &&
    !busy.value &&
    !booting.value &&
    !localConflict.value &&
    (selectionChanged.value
      ? canPrepare.value
      : report.value || canPrepare.value),
);
const currentText = computed(() =>
  activeTab.value === "detail" ? detail.value : oral.value,
);
const documentTitles = computed(() =>
  reportGroups.value.map(
    (group) =>
      `${group.parent} / ${group.category}${group.stageText ? `【${group.stageText}】` : ""}`,
  ),
);
const displayedText = computed(() =>
  busy.value === "ai"
    ? (activeTab.value === "detail"
        ? liveResult.value?.detail
        : liveResult.value?.oral) || ""
    : currentText.value,
);
const documentBlocks = computed(() =>
  workReportTextBlocks(displayedText.value, documentTitles.value),
);
const latestConfirmed = computed(
  () =>
    history.value
      .filter((item) => item.status === "confirmed")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0],
);
const statusLabel = computed(() =>
  asideTab.value === "history" && historyError.value
    ? historyError.value
    : message.value,
);
const allHistorySelected = computed(
  () =>
    history.value.length > 0 &&
    history.value.every((item) => historySelection.value.has(item.id)),
);
function toggleHistory(id, checked) {
  const next = new Set(historySelection.value);
  checked ? next.add(id) : next.delete(id);
  historySelection.value = next;
}
function selectHistory(checked) {
  historySelection.value = new Set(
    checked ? history.value.map((item) => item.id) : [],
  );
}
async function askDelete(ids = null) {
  if (busy.value) return;
  const all = ids === null;
  const chosen = all ? history.value.map((item) => item.id) : ids;
  if (!chosen.length) return;
  deleteFocus = document.activeElement;
  pendingDelete.value = { all, ids: chosen, count: chosen.length };
  deleteError.value = "";
  await nextTick();
  if (historyDeleteDialog.value && !historyDeleteDialog.value.open)
    historyDeleteDialog.value.showModal();
}
function closeDelete() {
  if (busy.value === "delete") return;
  historyDeleteDialog.value?.close();
  pendingDelete.value = null;
  deleteError.value = "";
  nextTick(() => {
    const target = deleteFocus?.isConnected
      ? deleteFocus
      : document.querySelector(
          ".wr-history-toolbar button, .wr-aside-tabs button",
        );
    target?.focus({ preventScroll: true });
  });
}
async function confirmDelete() {
  if (!pendingDelete.value || busy.value) return;
  const target = pendingDelete.value;
  busy.value = "delete";
  deleteError.value = "";
  try {
    const result = target.all
      ? await deleteWorkReports(props.sessionToken, { all: true })
      : target.ids.length === 1
        ? await deleteWorkReport(props.sessionToken, target.ids[0])
        : await deleteWorkReports(props.sessionToken, { ids: target.ids });
    if (!alive) return;
    if (
      report.value?.saved !== false &&
      (target.all || target.ids.includes(report.value?.id))
    )
      resetResult();
    const ids = new Set(target.ids);
    history.value = history.value.filter((item) => !ids.has(item.id));
    historySelection.value = new Set(
      [...historySelection.value].filter((id) => !ids.has(id)),
    );
    busy.value = "";
    closeDelete();
    tell(`已删除 ${result.deletedCount} 份历史汇报`);
    void refreshHistory().catch(() => {});
  } catch (cause) {
    if (alive) deleteError.value = cause.message || "删除失败，请重试";
  } finally {
    if (alive) busy.value = "";
  }
}

function tell(text, isError = false) {
  message.value = text;
  error.value = isError;
}
watch(
  [() => props.active, () => props.today, busy],
  ([active, today, working]) => {
    if (
      !active ||
      working ||
      !validReportDate(today) ||
      today === observedToday
    )
      return;
    if (
      rangeMode.value === "recent" &&
      range.value.reportDate === observedToday
    ) {
      range.value = recentReportRange(today);
      selectionChanged.value = true;
      prepareId = null;
      tell("日期已变化，请读取最新七天记录；已有汇报稿已保留");
    }
    observedToday = today;
  },
);
function applyRange() {
  if (!validReportDate(range.value.reportDate)) {
    tell("请填写完整的汇报日期", true);
    return;
  }
  if (rangeMode.value === "recent")
    range.value = recentReportRange(range.value.reportDate);
  else if (rangeMode.value === "continue" && latestConfirmed.value)
    range.value = {
      reportDate: range.value.reportDate,
      startDate: shiftReportDate(latestConfirmed.value.range.endDate, 1),
      endDate: shiftReportDate(range.value.reportDate, -1),
    };
  prepareId = null;
  selectionChanged.value = true;
}
function chooseProvider() {
  const provider = options.value.providers.find(
    (item) => item.key === providerKey.value,
  );
  modelKey.value = provider?.defaultModel || provider?.models?.[0]?.key || "";
}
function toggleDate(date, checked) {
  const value = new Set(selectedDates.value);
  checked ? value.add(date) : value.delete(date);
  selectedDates.value = value;
  prepareId = null;
  selectionChanged.value = true;
}
function selectSourceDates(checked) {
  selectedDates.value = new Set(
    checked
      ? sourceDates.value.filter((day) => day.count > 0).map((day) => day.date)
      : [],
  );
  prepareId = null;
  selectionChanged.value = true;
}
function setReport(value) {
  report.value = value;
  editMode.value = false;
  liveResult.value = null;
  cleared.value = false;
  if (sameWorkReportRange(value.range, available.value?.range))
    selectedDates.value = new Set(
      value.sources.map((source) => source.date).filter(Boolean),
    );
  oral.value = value.oral;
  detail.value = value.detail;
  localConflict.value = false;
  generationId = null;
  selectionChanged.value = false;
}
async function refreshHistory() {
  const loadId = ++historyLoadId;
  try {
    const result = await getWorkReports(props.sessionToken);
    if (alive && loadId === historyLoadId) {
      historyError.value = "";
      history.value = result.items || [];
      const ids = new Set(history.value.map((item) => item.id));
      historySelection.value = new Set(
        [...historySelection.value].filter((id) => ids.has(id)),
      );
    }
  } catch (cause) {
    if (alive && loadId === historyLoadId)
      historyError.value = cause.message || "历史读取失败，请刷新重试";
    throw cause;
  }
}
async function reloadHistory() {
  if (busy.value) return;
  busy.value = "history-refresh";
  try {
    await refreshHistory();
    if (alive) tell(`已读取 ${history.value.length} 份历史汇报`);
  } catch (cause) {
    if (alive) tell(cause.message || "历史读取失败", true);
  } finally {
    if (alive) busy.value = "";
  }
}
async function loadSources() {
  if (busy.value) return;
  busy.value = "sources";
  tell("正在读取来源…");
  try {
    await props.beforeRead?.();
    const result = await getWorkReportSources(props.sessionToken, range.value);
    if (!alive) return;
    available.value = result;
    selectedDates.value = new Set(
      result.sources.map((source) => source.date).filter(Boolean),
    );
    prepareId = null;
    selectionChanged.value = true;
    tell(
      result.sources.length
        ? `已读取 ${new Set(result.sources.map((source) => source.date)).size} 天日报，共 ${result.sources.length} 条记录`
        : "该范围没有日报记录，可调整日期后重新读取",
    );
  } catch (cause) {
    if (alive) tell(cause.message || "来源读取失败，现有内容已保留", true);
  } finally {
    if (alive) busy.value = "";
  }
}
async function prepare() {
  if (!available.value || !selected.value.size || rangeChanged.value)
    throw new Error("请读取日期范围并选择来源后再生成。");
  await props.beforeRead?.();
  prepareId ||= crypto.randomUUID();
  const result = await prepareWorkReport(props.sessionToken, {
    ...available.value.range,
    sourceVersion: available.value.version,
    sourceDates: [...selectedDates.value],
    requestId: prepareId,
  });
  if (alive) {
    setReport(result.item);
    mobilePane.value = "preview";
  }
  return result.item;
}
async function save(status = "draft") {
  if (!report.value || confirmed.value || localConflict.value) return false;
  if (savePromise) return savePromise;
  const original = report.value;
  const input = {
    oral: oral.value,
    detail: detail.value,
    revision: original.revision,
    status,
  };
  savePromise = (async () => {
    try {
      const { item } = await saveWorkReport(
        props.sessionToken,
        original.id,
        input,
      );
      if (!alive) return true;
      report.value = item;
      // Textareas are read-only while saving, but do not discard edits if a caller
      // changed a value before this response arrived.
      if (oral.value === input.oral) oral.value = item.oral;
      if (detail.value === input.detail) detail.value = item.detail;
      tell(
        status === "confirmed"
          ? "已标记为已汇报，后续源记录变化不会改写本稿"
          : "草稿已保存到历史",
      );
      await refreshHistory().catch(() => {});
      return true;
    } catch (cause) {
      if (alive) {
        if (cause.status === 409) localConflict.value = true;
        tell(cause.message || "保存失败，编辑已保留，可重试", true);
      }
      return false;
    } finally {
      savePromise = null;
    }
  })();
  return savePromise;
}
async function saveClick(status) {
  if (busy.value) return;
  busy.value = "save";
  try {
    await save(status);
  } finally {
    if (alive) busy.value = "";
  }
}
function resetResult() {
  report.value = null;
  oral.value = "";
  detail.value = "";
  liveResult.value = null;
  cleared.value = true;
  editMode.value = false;
  localConflict.value = false;
  activeTab.value = "oral";
  prepareId = null;
  generationId = null;
  generationInput = "";
  selectionChanged.value = true;
}
function clearCurrentResult() {
  if (busy.value || !report.value) return;
  resetResult();
  tell("当前预览已清空，已保存的历史汇报不受影响");
}
async function generate(groupKey = null) {
  if (!canGenerate.value) return;
  busy.value = "ai";
  editMode.value = false;
  liveResult.value = null;
  if (activeTab.value === "proof") activeTab.value = "oral";
  mobilePane.value = "preview";
  tell("正在连接AI，正文将流式显示，完成后核对并保存…");
  controller = new AbortController();
  try {
    const original =
      !groupKey && selectionChanged.value
        ? await prepare()
        : report.value || (await prepare());
    if (!alive || controller.signal.aborted) return;
    const key = JSON.stringify([
      original.id,
      original.revision,
      providerKey.value,
      modelKey.value,
      style.value,
      groupKey,
    ]);
    if (generationInput !== key) {
      generationInput = key;
      generationId = crypto.randomUUID();
    }
    const { item } = await generateAiWorkReport(
      props.sessionToken,
      original.id,
      {
        providerKey: providerKey.value,
        modelKey: modelKey.value,
        revision: original.revision,
        requestId: generationId,
        style: style.value,
        groupKey,
      },
      controller.signal,
      (event) => {
        if (!alive || controller?.signal.aborted) return;
        if (event.type === "preview") {
          liveResult.value = {
            oral: event.oral || "",
            detail: event.detail || "",
          };
          tell("正在流式生成，正文待核对；停止生成可返回原稿");
        } else
          tell(
            `AI正在生成正文（${event.completed}/${event.total}），正文将逐步显示…`,
          );
      },
    );
    if (!alive || controller.signal.aborted) return;
    setReport(item);
    // Switch to the saved body in the same Vue update that clears the stream.
    // Waiting for history here would render an empty streaming preview first.
    busy.value = "";
    mobilePane.value = "preview";
    tell("AI原文已生成，尚未保存；可编辑、复制或保存草稿");
  } catch (cause) {
    if (alive)
      tell(
        controller?.signal.aborted
          ? "已停止生成，原草稿和编辑已保留"
          : cause.message || "生成失败，原草稿已保留",
        !controller?.signal.aborted,
      );
  } finally {
    if (alive) {
      busy.value = "";
      liveResult.value = null;
    }
    controller = null;
  }
}
async function openHistory(id) {
  if (!id || busy.value) return;
  busy.value = "history";
  try {
    const { item } = await getWorkReport(props.sessionToken, id);
    if (!alive) return;
    setReport(item);
    mobilePane.value = "preview";
    tell(
      item.status === "confirmed"
        ? "正在查看已汇报快照；可另存新稿后修改"
        : "历史草稿已打开",
    );
  } catch (cause) {
    if (alive) tell(cause.message, true);
  } finally {
    if (alive) busy.value = "";
  }
}
async function copyAsDraft() {
  if (!report.value || busy.value) return;
  busy.value = "copyDraft";
  try {
    const { item } = await copyWorkReport(props.sessionToken, report.value.id, {
      oral: oral.value,
      detail: detail.value,
      requestId: crypto.randomUUID(),
    });
    if (!alive) return;
    setReport(item);
    tell("已创建临时副本，点击保存草稿后加入历史");
  } catch (cause) {
    if (alive) tell(cause.message, true);
  } finally {
    if (alive) busy.value = "";
  }
}
async function copy(format) {
  if (!currentText.value || busy.value) return;
  try {
    await copyMonthlyArchive(
      workReportClipboard(currentText.value, format, documentTitles.value),
    );
    tell("已复制当前版本；复制不会标记为已汇报");
  } catch (cause) {
    tell(cause.message || "复制失败，请重试", true);
  }
}
onMounted(async () => {
  // Old automatic local drafts must never restore the previous generated body.
  try {
    localStorage.removeItem(storageKey);
  } catch {}
  const results = await Promise.allSettled([
    getWorkReportOptions(props.sessionToken),
    refreshHistory(),
  ]);
  if (!alive) return;
  if (results[0].status === "fulfilled") {
    options.value = results[0].value;
    providerKey.value =
      options.value.defaultProvider || options.value.providers[0]?.key || "";
    chooseProvider();
  } else optionsUnavailable.value = true;
  await loadSources();
  if (alive) booting.value = false;
});
onBeforeUnmount(() => {
  alive = false;
  controller?.abort();
  historyDeleteDialog.value?.close();
});
</script>

<template>
  <section
    class="work-report-view"
    aria-labelledby="work-report-title"
    :aria-busy="!!busy || booting"
  >
    <header class="wr-header">
      <div class="wr-heading">
        <span class="wr-icon"><Sparkles :size="16" /></span>
        <h2 id="work-report-title">整理工作汇报</h2>
      </div>
      <div class="wr-toolbar" role="group" aria-label="汇报操作">
        <div class="wr-generate-actions">
          <button
            v-if="busy === 'ai'"
            class="wr-primary"
            @click="controller?.abort()"
          >
            <Square :size="14" />停止生成</button
          ><button
            v-else
            class="wr-primary"
            :disabled="!canGenerate"
            @click="generate()"
          >
            <Sparkles :size="15" />{{
              report ? "AI生成新版本" : cleared ? "重新生成" : "AI生成汇报"
            }}
          </button>
        </div>
        <div class="wr-save-actions">
          <button
            aria-label="复制到钉钉"
            data-mobile-label="钉钉"
            :disabled="!!busy || !report || activeTab === 'proof'"
            @click="copy('ding')"
          >
            <Copy :size="14" />复制到钉钉</button
          ><button
            aria-label="复制到文档"
            data-mobile-label="文档"
            :disabled="!!busy || !report || activeTab === 'proof'"
            @click="copy('document')"
          >
            <Copy :size="14" />复制到文档</button
          ><button
            aria-label="保存草稿"
            data-mobile-label="保存"
            :disabled="!!busy || !report || confirmed || localConflict"
            @click="saveClick('draft')"
          >
            <Save :size="14" />保存草稿</button
          ><button
            :aria-label="confirmed ? '已汇报' : '标记已汇报'"
            :data-mobile-label="confirmed ? '已汇报' : '标记'"
            :disabled="
              !!busy ||
              !report ||
              report.saved === false ||
              confirmed ||
              localConflict
            "
            @click="saveClick('confirmed')"
          >
            <Check :size="14" />{{ confirmed ? "已汇报" : "标记已汇报" }}
          </button>
        </div>
      </div>
    </header>
    <div class="wr-body" :class="`mobile-${mobilePane}`">
      <aside class="wr-aside">
        <nav class="wr-aside-tabs" aria-label="汇报材料">
          <button
            :class="{ active: asideTab === 'sources' }"
            @click="asideTab = 'sources'"
          >
            <CalendarDays :size="15" />整理范围</button
          ><button
            :class="{ active: asideTab === 'history' }"
            @click="asideTab = 'history'"
          >
            <History :size="15" />历史汇报<span
              class="wr-history-count"
              :aria-label="`${history.length}份历史汇报`"
              >{{ history.length }}</span
            >
          </button>
          <button
            class="wr-mobile-open"
            :disabled="booting"
            @click="mobilePane = 'preview'"
          >
            预览
          </button>
        </nav>
        <div v-if="asideTab === 'sources'" class="wr-sources-pane">
          <div class="wr-range">
            <label
              >汇报日期<input
                v-model="range.reportDate"
                type="date"
                aria-label="汇报日期"
                :disabled="!!busy"
                @change="applyRange"
            /></label>
            <label
              >整理范围<select
                v-model="rangeMode"
                :disabled="!!busy"
                aria-label="整理范围"
                @change="applyRange"
              >
                <option value="recent">最近七天，截至昨天</option>
                <option value="custom">自定义日期</option>
                <option v-if="latestConfirmed" value="continue">
                  接续上次已汇报
                </option>
              </select></label
            >
            <div class="wr-date-pair">
              <label
                >开始日期<input
                  v-model="range.startDate"
                  type="date"
                  aria-label="开始日期"
                  :disabled="!!busy || rangeMode === 'recent'" /></label
              ><span>—</span
              ><label
                >结束日期<input
                  v-model="range.endDate"
                  type="date"
                  aria-label="结束日期"
                  :max="shiftReportDate(range.reportDate || chinaDate(), -1)"
                  :disabled="!!busy || rangeMode === 'recent'"
              /></label>
            </div>
            <p>包含周末，不包含今天；按所选日期读取完整记录。</p>
            <button
              class="wr-read"
              :disabled="!!busy || booting"
              @click="loadSources"
            >
              <RotateCcw :size="14" />{{
                busy === "sources" || booting ? "读取中…" : "读取记录"
              }}
            </button>
          </div>
          <div class="wr-source-heading">
            <h3>日报来源</h3>
            <span
              >{{ selectedDates.size }} 天 · {{ selected.size }} 条记录</span
            >
          </div>
          <div class="wr-date-actions">
            <span>按日期纳入当天全部内容</span>
            <div>
              <button
                type="button"
                aria-label="全选有记录的日期"
                :disabled="
                  !!busy || booting || rangeChanged || !availableDateCount
                "
                @click="selectSourceDates(true)"
              >
                全选</button
              ><button
                type="button"
                aria-label="清空已选日期"
                :disabled="
                  !!busy || booting || rangeChanged || !selectedDates.size
                "
                @click="selectSourceDates(false)"
              >
                清空
              </button>
            </div>
          </div>
          <p v-if="rangeChanged" class="wr-hint">日期已调整，请先读取记录。</p>
          <div
            class="wr-source-dates"
            role="group"
            aria-label="选择纳入汇报的日报日期"
          >
            <label
              v-for="day in sourceDates"
              :key="day.date"
              class="wr-source-date"
              :class="{
                'is-selected': selectedDates.has(day.date),
                'is-empty': !day.count,
              }"
            >
              <input
                type="checkbox"
                :value="day.date"
                :aria-label="`${day.date} ${day.weekday}，${day.count}条记录`"
                :checked="selectedDates.has(day.date)"
                :disabled="!!busy || booting || rangeChanged || !day.count"
                @change="toggleDate(day.date, $event.target.checked)"
              />
              <time :datetime="day.date" :title="day.date">{{
                day.label
              }}</time>
              <span class="wr-source-weekday">{{ day.weekday }}</span>
              <span class="wr-source-count">{{
                day.count ? `${day.count}条记录` : "无记录"
              }}</span>
            </label>
          </div>
          <p
            v-if="available && !availableDateCount"
            class="wr-hint wr-source-note"
          >
            该范围暂无日报记录。
          </p>
          <p class="wr-source-note">具体内容可在右侧“核对来源”中查看。</p>
          <p v-if="undatedWeeklyCount" class="wr-source-note">
            {{ undatedWeeklyCount }}条周报记录缺少日报日期，未纳入。
          </p>
        </div>
        <div v-else class="wr-history">
          <div class="wr-history-toolbar">
            <button
              class="wr-history-refresh"
              :disabled="!!busy"
              aria-label="刷新历史汇报"
              title="刷新历史汇报"
              @click="reloadHistory"
            >
              <RotateCcw :size="13" />
            </button>
            <label
              ><input
                type="checkbox"
                aria-label="全选历史汇报"
                :checked="allHistorySelected"
                :indeterminate="
                  historySelection.size > 0 && !allHistorySelected
                "
                :disabled="!!busy || !history.length"
                @change="selectHistory($event.target.checked)"
              />全选</label
            >
            <span>已选 {{ historySelection.size }} 份</span>
            <button
              :disabled="!!busy || !historySelection.size"
              @click="askDelete([...historySelection])"
            >
              删除选中
            </button>
            <button
              class="wr-danger-text"
              :disabled="!!busy || !history.length"
              @click="askDelete()"
            >
              全部删除
            </button>
          </div>
          <article
            v-for="item in history"
            :key="item.id"
            class="wr-history-row"
            :class="{ active: report?.id === item.id }"
          >
            <input
              type="checkbox"
              :aria-label="`选择汇报 ${item.range.startDate}至${item.range.endDate}`"
              :checked="historySelection.has(item.id)"
              :disabled="!!busy"
              @change="toggleHistory(item.id, $event.target.checked)"
            />
            <button
              class="wr-history-open"
              :disabled="!!busy"
              @click="openHistory(item.id)"
            >
              <span>{{ item.range.startDate }} — {{ item.range.endDate }}</span>
              <small
                ><span class="wr-history-state" :data-state="item.status">{{
                  item.status === "confirmed" ? "已汇报" : "草稿"
                }}</span>
                {{ item.mode === "ai" ? "AI整理" : "规则整理" }} ·
                {{
                  new Date(item.createdAt).toLocaleDateString("zh-CN")
                }}</small
              >
            </button>
            <button
              class="wr-history-delete wr-danger-text"
              :aria-label="`删除汇报 ${item.range.startDate}至${item.range.endDate}`"
              title="删除这份汇报"
              :disabled="!!busy"
              @click="askDelete([item.id])"
            >
              <Trash2 :size="15" />
            </button>
          </article>
          <div v-if="!history.length" class="wr-history-empty">
            <History :size="28" />
            <p>还没有保存的汇报</p>
            <small>生成后点击右上角“保存草稿”</small>
          </div>
        </div>
      </aside>
      <main class="wr-main">
        <div class="wr-preview-top">
          <button class="wr-mobile-back" @click="mobilePane = 'sources'">
            <ArrowLeft :size="16" />选择来源
          </button>
          <div>
            <h3>
              {{
                activeTab === "proof"
                  ? "核对来源"
                  : report
                    ? `${report.range.startDate}—${report.range.endDate}`
                    : "汇报预览"
              }}
            </h3>
            <p>
              {{
                activeTab === "proof"
                  ? "按项目查看选定日期的原始记录"
                  : report
                    ? busy === "ai"
                      ? "正在流式生成 · 内容待核对"
                      : `${report.mode === "ai" ? "AI汇总" : "规则草稿"} · ${confirmed ? "已汇报快照" : report.saved === false ? "临时预览 · 未保存" : dirty ? "有未保存修改" : "已保存 · 可编辑"}`
                    : "先选择来源，再生成可编辑的汇报稿"
              }}
            </p>
          </div>
          <div v-if="report" class="wr-preview-actions">
            <button
              type="button"
              :disabled="!!busy || confirmed"
              :aria-label="editMode ? '预览正文' : '编辑正文'"
              :title="editMode ? '预览正文' : '编辑正文'"
              @click="editMode = !editMode"
            >
              <Eye v-if="editMode" :size="14" /><Edit3
                v-else
                :size="14"
              /><span>{{ editMode ? "预览" : "编辑正文" }}</span>
            </button>
            <button
              type="button"
              :disabled="!!busy"
              class="wr-clear-result"
              aria-label="清空当前汇报结果"
              title="清空当前结果，保留日期和历史汇报"
              @click="clearCurrentResult"
            >
              <Eraser :size="14" /><span>清空结果</span>
            </button>
            <button
              v-if="confirmed || localConflict"
              :disabled="!!busy"
              @click="copyAsDraft"
            >
              <ExternalLink :size="14" /><span>复制为新稿</span>
            </button>
          </div>
        </div>
        <div class="wr-tabs" role="tablist" aria-label="汇报内容">
          <button
            v-for="tab in [
              { key: 'oral', label: '早会简版' },
              { key: 'detail', label: '书面详版' },
              { key: 'proof', label: '核对来源' },
            ]"
            :key="tab.key"
            role="tab"
            :aria-selected="activeTab === tab.key"
            :class="{ active: activeTab === tab.key }"
            @click="activeTab = tab.key"
          >
            {{ tab.label
            }}<span v-if="tab.key === 'proof' && report">{{
              report.sources.length
            }}</span>
          </button>
        </div>
        <div class="wr-editor-area">
          <template v-if="report || busy === 'ai' || activeTab === 'proof'">
            <textarea
              v-if="activeTab !== 'proof' && editMode && busy !== 'ai'"
              :key="activeTab"
              :value="activeTab === 'oral' ? oral : detail"
              :aria-label="
                activeTab === 'oral' ? '早会简版正文' : '书面详版正文'
              "
              :readonly="!!busy || confirmed"
              spellcheck="false"
              @input="
                activeTab === 'oral'
                  ? (oral = $event.target.value)
                  : (detail = $event.target.value)
              "
            />
            <div
              v-else-if="activeTab !== 'proof'"
              ref="reader"
              class="wr-document"
              :class="{ 'is-brief': activeTab === 'oral' }"
              :aria-busy="busy === 'ai'"
              aria-label="汇报阅读预览"
            >
              <template
                v-for="(block, index) in documentBlocks"
                :key="`${activeTab}-${index}`"
              >
                <h2 v-if="block.kind === 'title'" class="wr-document-title">
                  {{ block.text }}
                </h2>
                <p
                  v-else-if="block.kind === 'subtitle'"
                  class="wr-document-subtitle"
                >
                  {{ block.text }}
                </p>
                <h3
                  v-else-if="block.kind === 'heading'"
                  class="wr-document-heading"
                >
                  {{ block.text }}
                </h3>
                <p v-else-if="block.kind === 'meta'" class="wr-document-meta">
                  {{ block.text }}
                </p>
                <p
                  v-else-if="block.kind === 'status'"
                  class="wr-document-status"
                >
                  <span :data-status="block.label">{{ block.label }}</span
                  ><span>{{ block.text }}</span>
                </p>
                <p v-else-if="block.kind === 'item'" class="wr-document-item">
                  <span aria-hidden="true">•</span><span>{{ block.text }}</span>
                </p>
                <p v-else class="wr-document-paragraph">{{ block.text }}</p>
              </template>
              <div
                v-if="busy === 'ai' && !documentBlocks.length"
                class="wr-stream-wait"
              >
                <Sparkles :size="25" />
                <p>正在归纳重点，正文将逐步显示…</p>
              </div>
            </div>
            <div v-else-if="activeTab === 'proof'" class="wr-proof">
              <div class="wr-proof-summary">
                <div>
                  <h3>核对原始记录</h3>
                  <p>
                    {{ reportGroups.length }} 个项目 ·
                    {{ report?.sources.length || selected.size }} 条记录
                  </p>
                </div>
                <span
                  >来源快照
                  {{
                    report?.snapshotAt
                      ? new Date(report.snapshotAt).toLocaleString("zh-CN")
                      : "当前读取记录"
                  }}</span
                >
              </div>
              <section
                v-for="group in reportGroups"
                :key="group.key"
                class="wr-proof-project"
              >
                <header>
                  <div class="wr-proof-project-title">
                    <small><FolderOpen :size="13" />{{ group.parent }}</small>
                    <h4>{{ group.category }}</h4>
                  </div>
                  <span
                    v-if="group.stageText"
                    class="wr-stage"
                    :data-stage="group.meta?.stage"
                    >{{ group.stageText }}</span
                  ><span class="wr-proof-total"
                    >{{ group.sources.length }} 条</span
                  ><button
                    :disabled="!canGenerate"
                    title="重新整理此项目"
                    @click="generate(group.key)"
                  >
                    <RotateCcw :size="13" />重整
                  </button>
                </header>
                <div class="wr-proof-columns" aria-hidden="true">
                  <span>记录日期</span><span>记录状态</span
                  ><span>原始内容</span>
                </div>
                <article
                  v-for="source in group.sources"
                  :key="source.id"
                  class="wr-proof-row"
                >
                  <time>{{ source.date || "日期未知" }}</time
                  ><span
                    class="wr-source-state"
                    :data-state="
                      source.blockType !== 'todo'
                        ? 'note'
                        : source.completed
                          ? 'done'
                          : 'pending'
                    "
                    >{{
                      source.blockType !== "todo"
                        ? "文字记录"
                        : source.completed
                          ? "已勾选"
                          : "未勾选"
                    }}</span
                  >
                  <p>{{ source.content }}</p>
                </article>
              </section>
              <p class="wr-proof-note">
                勾选状态与项目阶段分别记录，以上保留原文，供核对AI汇报。
              </p>
            </div>
          </template>
          <div v-else class="wr-empty">
            <span><FileText :size="36" /></span>
            <h3>把七天工作，整理成一份清晰的汇报</h3>
            <p>
              按项目归纳进展，保留标签和百分比。<br />生成后可编辑，并查看每项内容的原始记录。
            </p>
          </div>
        </div>
        <div class="wr-model-row">
          <label
            >AI服务<select
              v-model="providerKey"
              aria-label="汇报AI服务"
              :disabled="!!busy || !options.canUseAi"
              @change="chooseProvider"
            >
              <option v-if="!options.providers.length" value="">
                {{
                  booting
                    ? "正在读取模型…"
                    : optionsUnavailable
                      ? "模型读取失败，请重新打开重试"
                      : options.canUseAi
                        ? "尚未配置模型"
                        : "当前账号无AI权限"
                }}
              </option>
              <option
                v-for="provider in options.providers"
                :key="provider.key"
                :value="provider.key"
              >
                {{ provider.label }}
              </option>
            </select></label
          ><label
            >模型<select
              v-model="modelKey"
              aria-label="汇报模型"
              :disabled="!!busy || !models.length"
            >
              <option
                v-for="model in models"
                :key="model.key"
                :value="model.key"
              >
                {{ model.label }}
              </option>
            </select></label
          ><label
            >表达<select
              v-model="style"
              aria-label="汇报表达"
              :disabled="!!busy"
            >
              <option value="standard">标准</option>
              <option value="brief">更精简</option>
              <option value="detailed">详细一些</option>
            </select></label
          >
          <p>仅发送所选工作内容给模型，不联网。请核对后使用。</p>
        </div>
      </main>
    </div>
    <div
      class="wr-status"
      :class="{ error: error || (asideTab === 'history' && historyError) }"
      role="status"
      aria-live="polite"
    >
      <span :title="statusLabel">{{ statusLabel }}</span>
    </div>
  </section>
  <Teleport to="body">
    <dialog
      v-if="pendingDelete"
      ref="historyDeleteDialog"
      class="wr-delete-dialog"
      aria-labelledby="wr-delete-title"
      aria-describedby="wr-delete-description"
      :aria-busy="busy === 'delete'"
      @cancel.prevent="closeDelete"
      @click="
        (event) => {
          if (event.target === historyDeleteDialog) closeDelete();
        }
      "
    >
      <header>
        <h3 id="wr-delete-title">
          {{
            pendingDelete.all
              ? "删除全部历史汇报？"
              : `删除 ${pendingDelete.count} 份汇报？`
          }}
        </h3>
        <button
          class="wr-delete-close"
          aria-label="关闭删除确认"
          :disabled="busy === 'delete'"
          @click="closeDelete"
        >
          <X :size="17" />
        </button>
      </header>
      <p id="wr-delete-description">
        将删除 {{ pendingDelete.count }} 份已保存的汇报，原始日报不受影响。
      </p>
      <p
        v-if="
          report?.saved !== false &&
          (pendingDelete.all || pendingDelete.ids.includes(report?.id))
        "
        class="wr-delete-note"
      >
        正在查看的这份汇报也将删除并清空预览。
      </p>
      <p class="wr-delete-error" role="alert">{{ deleteError }}</p>
      <footer>
        <button :disabled="busy === 'delete'" @click="closeDelete">取消</button
        ><button
          class="wr-delete-confirm"
          :disabled="busy === 'delete'"
          @click="confirmDelete"
        >
          {{ busy === "delete" ? "删除中…" : "确认删除" }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.work-report-view {
  --wr-bg: #fff;
  --wr-soft: #f7f9fc;
  --wr-text: #1e293b;
  --wr-muted: var(--record-muted, #64748b);
  --wr-line: var(--record-rule, #e2e8f0);
  --wr-blue: var(--record-accent, #2563eb);
  container: work-report / inline-size;
  --wr-blue-soft: #eff6ff;
  width: 100%;
  height: 100%;
  min-height: 0;
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  max-width: none;
  max-height: none;
  padding: 0;
  border: 1px solid var(--wr-line);
  border-radius: 12px;
  background: var(--doc-fluid-content, var(--wr-bg));
  color: var(--wr-text);
  overflow: hidden;
}

button,
input,
select,
textarea {
  font: inherit;
  color: inherit;
}
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  padding: 7px 11px;
  border: 1px solid var(--wr-line);
  border-radius: 8px;
  background: var(--wr-bg);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s;
}
button:hover:not(:disabled) {
  background: var(--wr-blue-soft);
  color: var(--wr-blue);
}
button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
:is(button, input, select, textarea):focus-visible {
  outline: 2px solid var(--wr-blue);
  outline-offset: 2px;
}
.wr-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 24px;
  border-bottom: 1px solid var(--wr-line);
  flex: none;
}
.wr-heading {
  display: flex;
  gap: 12px;
  align-items: center;
}
.wr-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  color: var(--wr-blue);
  background: var(--wr-blue-soft);
}
h2,
h3,
h4,
p {
  margin: 0;
}
h2 {
  font-size: 18px;
  font-weight: 700;
}
.wr-heading p {
  font-size: 12px;
  color: var(--wr-muted);
  margin-top: 4px;
}
.wr-icon-button {
  padding: 7px;
  width: 36px;
  border-color: transparent;
}
.wr-body {
  display: grid;
  grid-template-columns: clamp(300px, 29%, 340px) minmax(0, 1fr);
  min-height: 0;
  flex: 1;
}
.wr-aside {
  border-right: 1px solid var(--wr-line);
  min-height: 0;
  overflow-y: auto;
  background: var(--doc-fluid-inset, var(--wr-soft));
  overscroll-behavior: contain;
}
.wr-aside-tabs {
  display: flex;
  padding: 10px 12px 8px;
  gap: 6px;
  position: sticky;
  top: 0;
  background: var(--wr-soft);
  z-index: 1;
}
.wr-aside-tabs button {
  flex: 1;
  background: transparent;
  border-color: transparent;
}
.wr-aside-tabs button.active {
  background: var(--wr-bg);
  border-color: var(--wr-line);
  color: var(--wr-blue);
}
.wr-sources-pane {
  padding: 6px 12px 14px;
}
.wr-range {
  display: grid;
  gap: 8px;
}
label {
  font-size: 12px;
  font-weight: 600;
}
.wr-range label,
.wr-model-row label {
  display: grid;
  gap: 6px;
  min-width: 0;
}
input:not([type="checkbox"]),
select {
  min-height: 36px;
  min-width: 0;
  width: 100%;
  padding: 5px 8px;
  border: 1px solid var(--wr-line);
  border-radius: 8px;
  background: var(--wr-bg);
  font-size: 12px;
}
input:disabled {
  opacity: 0.8;
  color: var(--wr-muted);
}
.wr-date-pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 10px minmax(0, 1fr);
  align-items: end;
  gap: 5px;
}
.wr-date-pair > span {
  padding-bottom: 10px;
  font-size: 11px;
  color: var(--wr-muted);
}
.wr-range p,
.wr-hint {
  font-size: 12px;
  line-height: 1.7;
  color: var(--wr-muted);
}
.wr-read {
  width: 100%;
  color: var(--wr-blue);
  border-color: var(--wr-line);
}
.wr-source-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 12px 0 6px;
  min-height: 36px;
  padding: 2px 8px;
  border-inline-start: 3px solid var(--wr-blue);
  border-radius: 5px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--wr-blue) 10%, transparent), transparent);
}
.wr-source-heading h3 {
  margin: 0;
  color: var(--record-title);
  font-size: 14px;
  font-weight: 650;
}
.wr-source-heading > span {
  font-size: 12px;
  color: var(--wr-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.wr-date-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.wr-date-actions > span {
  color: var(--wr-muted);
  font-size: 12px;
}
.wr-date-actions > div {
  display: flex;
  gap: 2px;
  flex: none;
}
.wr-date-actions button {
  min-height: 30px;
  padding: 4px 6px;
  border-color: transparent;
  background: transparent;
  color: var(--wr-blue);
  font-size: 12px;
}
.wr-source-dates {
  overflow: hidden;
  border: 1px solid var(--wr-line);
  border-radius: 8px;
  background: var(--wr-bg);
}
.wr-source-date {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto auto;
  gap: 9px;
  align-items: center;
  min-height: 36px;
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.wr-source-date + .wr-source-date {
  border-top: 1px solid var(--wr-line);
}
.wr-source-date.is-selected {
  background: color-mix(in srgb, var(--wr-blue-soft) 72%, var(--wr-bg));
  box-shadow: inset 3px 0 var(--wr-blue);
}
.wr-source-date:not(.is-empty):hover {
  background: var(--wr-blue-soft);
}
.wr-source-date:focus-within {
  box-shadow: inset 0 0 0 2px var(--wr-blue);
}
.wr-source-date input {
  margin: 0;
  width: 15px;
  height: 15px;
  accent-color: var(--wr-blue);
}
.wr-source-date time {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.wr-source-weekday {
  font-weight: 400;
  color: var(--wr-muted);
}
.wr-source-count {
  min-width: 51px;
  text-align: right;
  font-size: 12px;
  font-weight: 550;
  color: var(--wr-muted);
  font-variant-numeric: tabular-nums;
}
.wr-source-date.is-selected :is(.wr-source-weekday, .wr-source-count) {
  color: var(--wr-blue);
}
.wr-source-date.is-empty {
  color: var(--wr-muted);
  background: var(--wr-soft);
  cursor: default;
}
.wr-source-date.is-empty input {
  opacity: 0.55;
}
.wr-source-note {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--wr-muted);
}
@container work-report (max-width: 760px) {
  .wr-date-actions button {
    min-height: 44px;
    min-width: 44px;
  }
}

.wr-stage {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 7px;
  border-radius: 6px;
  color: #475569;
  background: #e2e8f0;
  margin: 8px 0 2px 23px;
}
.wr-stage[data-stage="analysis"] {
  color: #0369a1;
  background: #e0f2fe;
}
.wr-stage[data-stage="development"] {
  color: #1d4ed8;
  background: #dbeafe;
}
.wr-stage[data-stage="pending_development"] {
  color: #475569;
  background: #e2e8f0;
}
.wr-stage[data-stage="pending_testing"] {
  color: #b45309;
  background: #fef3c7;
}
.wr-stage[data-stage="testing"] {
  color: #7e22ce;
  background: #f3e8ff;
}
.wr-stage[data-stage="pending_release"] {
  color: #c2410c;
  background: #ffedd5;
}
.wr-stage[data-stage="released"] {
  color: #047857;
  background: #d1fae5;
}
.wr-stage[data-stage="custom"] {
  color: #0f766e;
  background: #ccfbf1;
}
small {
  display: block;
  color: var(--wr-muted);
  font-size: 11px;
  line-height: 1.7;
  margin-top: 4px;
  font-weight: 400;
}
.wr-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.wr-preview-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 20px 24px 16px;
  flex: none;
}
.wr-preview-top h3 {
  font-size: 15px;
  font-weight: 700;
  color: var(--record-title);
}
.wr-preview-top p {
  color: var(--wr-muted);
  font-size: 12px;
  margin-top: 5px;
}
.wr-tabs {
  display: flex;
  gap: 18px;
  padding: 0 14px;
  border-bottom: 1px solid var(--wr-line);
  flex: none;
}
.wr-tabs button {
  background: transparent;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  padding: 9px 0;
  color: var(--wr-muted);
}
.wr-tabs button.active {
  color: var(--wr-blue);
  border-bottom-color: var(--wr-blue);
}
.wr-tabs span {
  background: var(--wr-soft);
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 10px;
}
.wr-editor-area {
  min-height: 0;
  flex: 1;
  position: relative;
}
.wr-editor-area textarea {
  width: 100%;
  height: 100%;
  display: block;
  resize: none;
  padding: 22px 26px;
  border: 0;
  border-radius: 0;
  background: var(--wr-bg);
  color: var(--wr-text);
  font-size: 15px;
  line-height: 1.95;
  white-space: pre-wrap;
}
.wr-editor-area textarea:focus-visible {
  outline-offset: -3px;
}
.wr-empty {
  display: flex;
  height: 100%;
  padding: 24px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  text-align: center;
}
.wr-empty > span {
  color: var(--wr-blue);
  background: var(--wr-blue-soft);
  width: 76px;
  height: 76px;
  display: grid;
  place-items: center;
  border-radius: 24px;
}
.wr-empty h3 {
  font-size: 16px;
}
.wr-empty p {
  color: var(--wr-muted);
  font-size: 13px;
  line-height: 1.9;
}
.wr-preview-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}
.wr-preview-top {
  min-height: 60px;
}
.wr-preview-top p {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-height: 18px;
}
.wr-document {
  height: 100%;
  overflow-y: auto;
  padding: 26px 30px 40px;
  overscroll-behavior: contain;
  background: var(--wr-bg);
  color: var(--wr-text);
}
.wr-document-title {
  font-size: 22px;
  line-height: 1.4;
  font-weight: 750;
  letter-spacing: 0.02em;
  margin: 0 0 8px;
}
.wr-document-subtitle {
  font-size: 12px;
  line-height: 1.6;
  color: var(--wr-muted);
  margin: 0 0 24px;
}
.wr-document-heading {
  font-size: 16px;
  font-weight: 700;
  line-height: 1.6;
  color: var(--wr-blue);
  padding-top: 20px;
  margin: 20px 0 12px;
  border-top: 1px solid var(--wr-line);
  overflow-wrap: anywhere;
}
.wr-document-status {
  display: flex;
  gap: 10px;
  align-items: baseline;
  font-size: 15px;
  line-height: 1.9;
  margin: 10px 0;
}
.wr-document-status > span:first-child {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 650;
  border: 1px solid var(--wr-line);
  border-radius: 6px;
  padding: 0 7px;
  color: var(--wr-blue);
  background: var(--wr-blue-soft);
}
.wr-document-status > span:last-child {
  overflow-wrap: anywhere;
}
.wr-document-item {
  display: flex;
  gap: 10px;
  font-size: 14px;
  line-height: 1.9;
  margin: 7px 0;
}
.wr-document-item > span:first-child {
  color: var(--wr-muted);
}
.wr-document-item > span:last-child {
  overflow-wrap: anywhere;
}
.wr-document-paragraph {
  font-size: 15px;
  line-height: 1.9;
  margin: 10px 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.wr-document-meta {
  font-size: 12px;
  line-height: 1.8;
  color: var(--wr-muted);
  margin: 10px 0 0;
  overflow-wrap: anywhere;
}
.wr-stream-wait {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 14px;
  height: 100%;
  color: var(--wr-muted);
  font-size: 13px;
}
@container work-report (max-width: 760px) {
  .wr-preview-top > div:first-of-type {
    min-width: 0;
    flex: 1;
  }
  .wr-preview-top h3 {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .wr-preview-actions {
    gap: 3px;
  }
  .wr-preview-top {
    min-height: 68px;
  }
  .wr-preview-actions button {
    padding: 6px;
    width: 44px;
    min-width: 44px;
    min-height: 44px;
    border-color: transparent;
  }
  .wr-preview-actions button > span {
    display: none;
  }
  .wr-document {
    padding: 18px 16px 28px;
  }
  .wr-document-title {
    font-size: 20px;
  }
  .wr-document-heading {
    font-size: 15px;
    margin-top: 16px;
    padding-top: 16px;
  }
  .wr-document-status {
    gap: 7px;
    font-size: 14px;
  }
}

.wr-model-row {
  flex: none;
  display: grid;
  grid-template-columns: 140px minmax(120px, 1fr) 115px;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid var(--wr-line);
  background: var(--wr-soft);
}
.wr-model-row p {
  grid-column: 1/-1;
  font-size: 11px;
  color: var(--wr-muted);
}
.wr-status {
  flex: none;
  height: 36px;
  padding: 8px 24px;
  color: var(--wr-muted);
  background: var(--wr-soft);
  border-top: 1px solid var(--wr-line);
  font-size: 12px;
  overflow: hidden;
}
.wr-status > span {
  display: block;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.wr-status.error {
  color: #b91c1c;
}
.wr-generate-actions,
.wr-save-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
button.wr-primary {
  color: #fff;
  background: #2563eb;
  border-color: #2563eb;
}
button.wr-primary:hover:not(:disabled) {
  background: #1d4ed8;
  color: #fff;
}
.wr-history {
  padding: 14px 16px;
}
.wr-history > p {
  color: var(--wr-muted);
  font-size: 12px;
  margin-bottom: 14px;
}
.wr-proof {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 20px 24px;
}
.wr-proof > p {
  color: var(--wr-muted);
  font-size: 12px;
  line-height: 1.7;
  margin-bottom: 18px;
}
.wr-proof section {
  border: 1px solid var(--wr-line);
  border-radius: 12px;
  margin-bottom: 14px;
  padding: 14px;
}
.wr-proof header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.wr-proof h4 {
  font-size: 13px;
}
.wr-proof header button {
  font-size: 11px;
  flex: none;
}
.wr-proof .wr-stage {
  margin-left: 0;
}
.wr-proof article {
  border-top: 1px solid var(--wr-line);
  margin-top: 10px;
  padding-top: 8px;
}
.wr-proof article p {
  font-size: 13px;
  line-height: 1.8;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.wr-mobile-back {
  display: none;
}
:global(html.dark .work-report-view),
:global([data-theme="maDark"] .work-report-view) {
  --wr-bg: var(--ma-dark-surface, #0f172a);
  --wr-soft: var(--ma-dark-surface-raised, #172337);
  --wr-text: var(--ma-dark-text, #e2e8f0);
  --wr-muted: var(--record-muted, #a8b7cc);
  --wr-line: var(--record-rule, var(--ma-dark-border-strong, #334155));
  --wr-blue: var(--record-accent, #93b8ff);
  --wr-blue-soft: #1e3357;
  color-scheme: dark;
}
:global(html.dark .work-report-view .wr-status.error),
:global([data-theme="maDark"] .work-report-view .wr-status.error) {
  color: #fda4af;
}
:global(html.dark .work-report-view .wr-stage),
:global([data-theme="maDark"] .work-report-view .wr-stage) {
  background: #24364d;
  color: #bfdbfe;
}
:global(html.dark .work-report-view .wr-stage[data-stage="released"]),
:global(
  [data-theme="maDark"] .work-report-view .wr-stage[data-stage="released"]
) {
  background: #133b34;
  color: #6ee7b7;
}
:global(html.dark .work-report-view .wr-stage[data-stage="testing"]),
:global(
  [data-theme="maDark"] .work-report-view .wr-stage[data-stage="testing"]
) {
  background: #3b2456;
  color: #d8b4fe;
}
:global(html.dark .work-report-view .wr-stage[data-stage="pending_testing"]),
:global(
  [data-theme="maDark"]
    .work-report-view
    .wr-stage[data-stage="pending_testing"]
) {
  background: #42351c;
  color: #fcd34d;
}
@media (max-width: 1100px) {
  .wr-body {
    grid-template-columns: 300px minmax(0, 1fr);
  }
}
@container work-report (max-width: 760px) {
  .wr-source-date {
    min-height: 44px;
  }

  .wr-header {
    padding: 12px 14px;
  }
  h2 {
    font-size: 16px;
  }
  .wr-heading p {
    font-size: 11px;
  }
  .wr-icon {
    width: 36px;
    height: 36px;
  }
  .wr-body {
    display: flex;
  }
  .wr-aside,
  .wr-main {
    width: 100%;
    border-right: 0;
  }
  .mobile-sources .wr-main,
  .mobile-preview .wr-aside {
    display: none;
  }
  button {
    min-height: 44px;
  }
  input:not([type="checkbox"]),
  select {
    min-height: 40px;
  }
  .wr-preview-top {
    padding: 8px 12px;
    flex-wrap: nowrap;
    gap: 10px;
  }
  .wr-preview-top h3 {
    font-size: 13px;
  }
  .wr-preview-top p {
    font-size: 11px;
  }
  .wr-mobile-back {
    display: inline-flex;
  }
  .wr-mobile-back {
    width: auto;
    flex-shrink: 0;
    justify-content: flex-start;
    border: 0;
    padding-left: 0;
    min-height: 30px;
    color: var(--wr-blue);
  }
  .wr-tabs {
    padding: 0 14px;
    gap: 22px;
  }
  .wr-editor-area textarea {
    padding: 14px;
    font-size: 14px;
  }
  .wr-empty {
    gap: 12px;
    padding: 16px;
  }
  .wr-empty h3 {
    font-size: 14px;
  }
  .wr-empty > span {
    width: 52px;
    height: 52px;
    border-radius: 16px;
  }
  .wr-model-row {
    padding: 10px 12px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .wr-model-row label:last-of-type {
    grid-column: auto;
  }
  .wr-model-row p {
    font-size: 10px;
  }
  .wr-generate-actions,
  .wr-save-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .wr-save-actions {
    margin-top: 6px;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .wr-save-actions button {
    font-size: 0;
    gap: 4px;
    padding-inline: 4px;
  }
  .wr-save-actions button::after {
    content: attr(data-mobile-label);
    font-size: 12px;
  }
  .wr-status {
    padding: 8px 12px;
    height: 36px;
    font-size: 11px;
  }
  .wr-proof {
    padding: 14px;
  }
  .wr-proof header {
    flex-wrap: wrap;
  }
}
@media (max-height: 650px) and (min-width: 761px) {
  .wr-header {
    padding: 10px 20px;
  }
  .wr-preview-top {
    padding: 10px 20px;
  }
  .wr-model-row {
    padding: 8px 20px;
  }
}
@media (prefers-reduced-motion: reduce) {
  button {
    transition: none;
  }
}
/* Compact report workspace and explicit history management. */
.wr-header {
  min-height: 52px;
  padding: 8px 14px;
  gap: 8px;
}
.wr-mobile-open {
  display: none;
}
.wr-heading {
  gap: 8px;
  flex: none;
}
.wr-heading h2 {
  color: var(--record-title);
  font-size: 14px;
  white-space: nowrap;
}
.wr-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
}
.wr-toolbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  flex-wrap: wrap;
  min-width: 0;
}
.wr-toolbar .wr-generate-actions,
.wr-toolbar .wr-save-actions {
  display: flex;
  gap: 6px;
  margin: 0;
}
.wr-toolbar button {
  min-height: 36px;
  padding: 6px 9px;
  white-space: nowrap;
}
.wr-toolbar .wr-primary {
  min-width: 132px;
  width: 132px;
}
.wr-status {
  height: 30px;
  padding: 6px 16px;
  font-size: 12px;
}
.wr-preview-top {
  padding: 10px 14px;
}
.wr-history-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 21px;
  height: 19px;
  padding: 0 5px;
  border-radius: 6px;
  background: var(--wr-blue-soft);
  color: var(--wr-blue);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.wr-history {
  padding: 8px 12px 16px;
}
.wr-history-toolbar {
  position: sticky;
  top: 54px;
  z-index: 1;
  background: var(--wr-soft);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-height: 62px;
  margin-bottom: 8px;
  padding: 8px 2px;
  border-bottom: 1px solid var(--wr-line);
}
.wr-history-toolbar label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.wr-history-toolbar > span {
  font-size: 11px;
  color: var(--wr-muted);
  margin-right: auto;
}
.wr-history-toolbar button {
  min-height: 28px;
  padding: 4px 7px;
  font-size: 11px;
}
.wr-history-row {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) 28px;
  align-items: center;
  gap: 8px;
  padding: 8px;
  margin-bottom: 6px;
  border: 1px solid var(--wr-line);
  border-radius: 8px;
  background: var(--wr-bg);
}
.wr-history-row.active {
  border-color: var(--wr-blue);
  background: var(--wr-blue-soft);
}
.wr-history-row input {
  accent-color: var(--wr-blue);
}
.wr-history-open {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 8px;
  padding: 0;
  min-width: 0;
  min-height: 44px;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
}
.wr-history-open > span {
  font-size: 11px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.wr-history-open small {
  font-size: 10px;
  color: var(--wr-muted);
  line-height: 1.5;
}
.wr-history-state {
  padding: 2px 5px;
  border-radius: 4px;
  margin-right: 4px;
  background: var(--wr-soft);
  color: var(--wr-muted);
}
.wr-history-state[data-state="confirmed"] {
  color: var(--wr-blue);
  background: var(--wr-blue-soft);
}
.wr-history-delete {
  padding: 0;
  width: 28px;
  min-height: 32px;
  border-color: transparent;
  background: transparent;
}
.wr-danger-text {
  color: #be123c;
}
.wr-history-empty {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 10px;
  padding: 48px 10px;
  color: var(--wr-muted);
  text-align: center;
}
.wr-history-empty p {
  font-size: 13px;
  color: var(--wr-text);
}
.wr-history-empty small {
  font-size: 11px;
}
.wr-proof {
  padding: 18px 20px;
}
.wr-proof-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 14px;
}
.wr-proof-summary h3 {
  font-size: 14px;
  line-height: 1.5;
}
.wr-proof-summary p,
.wr-proof-summary > span {
  font-size: 11px;
  color: var(--wr-muted);
  margin-top: 4px;
}
.wr-proof section.wr-proof-project {
  padding: 0;
  margin-bottom: 14px;
  border-radius: 12px;
  overflow: hidden;
}
.wr-proof-project header {
  padding: 12px 14px;
  background: var(--wr-soft);
  gap: 10px;
}
.wr-proof-project-title {
  min-width: 0;
  flex: 1;
}
.wr-proof-project-title small {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--wr-muted);
  margin-bottom: 4px;
}
.wr-proof-project-title h4 {
  font-size: 14px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.wr-proof-project header .wr-stage {
  margin: 0;
  white-space: nowrap;
}
.wr-proof-total {
  font-size: 11px;
  color: var(--wr-muted);
  flex: none;
}
.wr-proof-project header button {
  background: var(--wr-bg);
  min-height: 29px;
  padding: 4px 8px;
}
.wr-proof-columns,
.wr-proof article.wr-proof-row {
  display: grid;
  grid-template-columns: 88px 70px minmax(0, 1fr);
  align-items: start;
  gap: 12px;
}
.wr-proof-columns {
  padding: 7px 14px;
  font-size: 10px;
  color: var(--wr-muted);
  border-top: 1px solid var(--wr-line);
}
.wr-proof article.wr-proof-row {
  margin: 0;
  padding: 11px 14px;
  border-top: 1px solid var(--wr-line);
}
.wr-proof-row time {
  color: var(--wr-muted);
  font-size: 11px;
  line-height: 24px;
  font-variant-numeric: tabular-nums;
}
.wr-source-state {
  justify-self: start;
  font-size: 10px;
  line-height: 20px;
  padding: 0 7px;
  border: 1px solid var(--wr-line);
  border-radius: 5px;
  color: var(--wr-muted);
  background: var(--wr-soft);
  white-space: nowrap;
}
.wr-source-state[data-state="done"] {
  color: #047857;
  background: #ecfdf5;
  border-color: #a7f3d0;
}
.wr-source-state[data-state="pending"] {
  color: #92400e;
  background: #fffbeb;
  border-color: #fde68a;
}
.wr-proof .wr-proof-note {
  margin: 0;
  font-size: 11px;
  color: var(--wr-muted);
}
.wr-delete-dialog {
  --wr-bg: #fff;
  --wr-text: #1e293b;
  --wr-muted: #64748b;
  --wr-line: #e2e8f0;
  width: min(420px, calc(100vw - 32px));
  max-height: calc(100dvh - 40px);
  padding: 22px;
  border: 1px solid var(--wr-line);
  border-radius: 16px;
  margin: auto;
  color: var(--wr-text);
  background: var(--wr-bg);
  box-shadow: 0 22px 90px #02061755;
}
.wr-delete-dialog::backdrop {
  background: #02061766;
  backdrop-filter: blur(2px);
}
.wr-delete-dialog header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 16px;
}
.wr-delete-dialog h3 {
  font-size: 16px;
}
.wr-delete-dialog p {
  font-size: 13px;
  line-height: 1.7;
  color: var(--wr-muted);
}
.wr-delete-dialog .wr-delete-note {
  margin-top: 8px;
  font-size: 12px;
}
.wr-delete-dialog .wr-delete-error {
  height: 44px;
  padding-top: 10px;
  font-size: 12px;
  color: #be123c;
}
.wr-delete-dialog footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.wr-delete-dialog button {
  min-width: 76px;
  min-height: 36px;
  border-color: var(--wr-line);
  background: var(--wr-bg);
  color: var(--wr-text);
}
.wr-delete-dialog button.wr-delete-close {
  min-width: 30px;
  width: 30px;
  padding: 0;
  border: 0;
}
.wr-delete-dialog button.wr-delete-confirm {
  color: #fff;
  background: #e11d48;
  border-color: #e11d48;
}
:global(html.dark .wr-delete-dialog),
:global([data-theme="maDark"] .wr-delete-dialog) {
  --wr-bg: #0f172a;
  --wr-text: #e2e8f0;
  --wr-muted: #a8b7cc;
  --wr-line: #334155;
  color-scheme: dark;
}
:global(html.dark .work-report-view .wr-danger-text),
:global([data-theme="maDark"] .work-report-view .wr-danger-text),
:global(html.dark .wr-delete-dialog .wr-delete-error) {
  color: #fda4af;
}
:global(html.dark .work-report-view .wr-source-state[data-state="done"]),
:global(
  [data-theme="maDark"] .work-report-view .wr-source-state[data-state="done"]
) {
  color: #6ee7b7;
  background: #133b34;
  border-color: #236155;
}
:global(html.dark .work-report-view .wr-source-state[data-state="pending"]),
:global(
  [data-theme="maDark"] .work-report-view .wr-source-state[data-state="pending"]
) {
  color: #fcd34d;
  background: #42351c;
  border-color: #65532a;
}
@media (max-width: 1100px) {
  .wr-header {
    align-items: flex-start;
  }
  .wr-toolbar {
    gap: 6px;
  }
  .wr-toolbar button {
    padding-inline: 7px;
  }
  .wr-toolbar .wr-generate-actions,
  .wr-toolbar .wr-save-actions {
    flex-wrap: wrap;
    justify-content: flex-end;
  }
}
@container work-report (max-width: 760px) {
  .wr-history-toolbar { top: 62px; }
  .wr-aside-tabs button {
    padding-inline: 4px;
    gap: 4px;
    white-space: nowrap;
  }
  .wr-aside-tabs button.wr-mobile-open {
    display: inline-flex;
    flex: none;
    min-width: 48px;
  }
  .wr-header {
    padding: 9px 12px;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .wr-heading h2 {
    font-size: 14px;
  }
  .wr-heading .wr-icon {
    width: 24px;
    height: 24px;
    border-radius: 6px;
  }
  .wr-toolbar {
    display: grid;
    grid-template-columns: 1fr;
    gap: 5px;
  }
  .wr-toolbar .wr-generate-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .wr-toolbar .wr-save-actions {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .wr-toolbar button {
    min-height: 44px;
    padding: 5px;
  }
  .wr-toolbar .wr-primary {
    width: 100%;
    min-width: 0;
  }
  .wr-toolbar .wr-save-actions button {
    font-size: 0;
  }
  .wr-toolbar .wr-save-actions button::after {
    content: attr(data-mobile-label);
    font-size: 11px;
  }
  .wr-proof {
    padding: 12px;
  }
  .wr-proof-summary {
    align-items: flex-start;
    flex-direction: column;
    gap: 2px;
  }
  .wr-proof-project header {
    padding: 10px;
    flex-wrap: wrap;
  }
  .wr-proof-project-title {
    flex-basis: 100%;
  }
  .wr-proof-columns {
    display: none;
  }
  .wr-proof article.wr-proof-row {
    padding: 10px;
    grid-template-columns: 88px minmax(0, 1fr);
    gap: 5px 10px;
  }
  .wr-proof-row p {
    grid-column: 1/-1;
  }
  .wr-history-toolbar button,
  .wr-history-delete {
    min-height: 40px;
  }
  .wr-history-row {
    grid-template-columns: 20px minmax(0, 1fr) 34px;
  }
  .wr-history-open > span {
    font-size: 12px;
  }
}
/* 删除确认框通过 Teleport 挂在 body 下，按视口宽度适配。 */
@media (max-width: 760px) {
  .wr-delete-dialog {
    padding: 18px;
  }
  .wr-delete-dialog button {
    min-height: 44px;
  }
}
</style>
