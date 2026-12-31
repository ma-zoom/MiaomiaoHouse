<script setup>
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from "vue";
import {
  CloudCheck,
  CloudLightning,
  Loader2,
  Notebook,
  Sparkles,
  Plus,
  Trash2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Text as TextIcon,
  CheckSquare,
  ArrowUp as ArrowUpIcon,
  ArrowDown as ArrowDownIcon,
  ArrowUpToLine,
  ArrowDownToLine,
  ArrowRightLeft,
  Ellipsis,
  Calendar,
  Check,
  Target,
  Tag,
  FolderPlus,
  Folder,
  FileText,
  RefreshCw,
  Trophy,
  Compass,
  Edit3,
  History,
  Lock,
  ExternalLink,
  X
} from "@lucide/vue";

import {
  getDocScheduleBlocks,
  getDocScheduleCalendar,
  getDocScheduleWeeklyReports,
  getDocScheduleCategoryMeta,
  saveDocScheduleCategoryMeta,
  changeDocScheduleCategory,
  transferWeeklyDocScheduleCategory,
  transferDailyDocScheduleCategory,
  getDocScheduleDocumentLinks,
  saveDocScheduleDocumentLinks,
  createDocScheduleBlock as requestCreateDocScheduleBlock,
  saveDocScheduleBlock,
  deleteDocScheduleBlock as requestDeleteDocScheduleBlock,
  reorderDocScheduleBlocks as requestReorderDocScheduleBlocks
} from "../api/client.js";
import { getScopedStorageItem, setScopedStorageItem } from "../utils/userStorage.js";
import WorkReportView from "./WorkReportView.vue";
import MonthlyDailyOverview from "./MonthlyDailyOverview.vue";
import DailyCompletionCelebration from "./DailyCompletionCelebration.vue";
import ScheduleRecoveryDialog from "./ScheduleRecoveryDialog.vue";
import DocScheduleTransferDialog from "./DocScheduleTransferDialog.vue";
import DocCategoryStagePicker from "./DocCategoryStagePicker.vue";
import DocCategoryRecoveryDialog from "./DocCategoryRecoveryDialog.vue";
import { createCategoryMetaController } from "../utils/docScheduleCategoryMeta.js";
import { attachCategoryMeta, categoryMetaKey, categoryTitle } from "../../../shared/docScheduleCategory.mjs";
import { escapeReportHtml, planMonthlyCategoryImport } from "../utils/monthlyDailyReport.js";
import WeeklyTodoDayPicker from "./WeeklyTodoDayPicker.vue";
import DocMiniCalendar from "./DocMiniCalendar.vue";
import FluidBackgroundToggle from "./FluidBackgroundToggle.vue";
import { useDocScheduleCalendar } from "../utils/docScheduleCalendar.js";
import { createScheduleRecovery } from "../utils/docScheduleRecovery.js";
import { useSwipeNavigation } from "../utils/useSwipeNavigation.js";
import { useMobileVisualViewport } from "../utils/useMobileVisualViewport.js";
import { getBlockEdgeOrder } from "../utils/docScheduleOrder.js";
import { encodeDocScheduleWeekdays, getDocScheduleWeekdays } from "../../../shared/docScheduleTiming.mjs";
import { isEmptyWeeklyPlaceholder, loadWeeklyWorkspace, planWeeklyTodoImport, weeklyScheduleDate } from "../utils/docScheduleWeekly.js";
import { weeklyReportTitle } from "../../../shared/docScheduleDate.mjs";

import {
  createPendingWriteTracker,
  getDocScheduleBlockPayload,
  getDocScheduleTransferTarget,
  transferDocScheduleBlock
} from "../utils/docScheduleTransfer.js";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  },
  storageScope: {
    type: String,
    default: "anonymous"
  },
  fluidBackgroundEnabled: Boolean
});
const emit = defineEmits(["toggleFluidBackground"]);

// Track all writes so an older save/reorder cannot restore a moved row's date.
const openingWorkReport = ref(false);
const docScheduleWrites = createPendingWriteTracker();
const createDocScheduleBlock = (...args) => docScheduleWrites.track(async () => {
  const result = await requestCreateDocScheduleBlock(...args);
  if (result.item && (result.item.record_type || "daily") === "daily") await refreshCategoryMeta().catch(() => {});
  if (result.item) recovery.remember([result.item]);
  if (result.item && (result.item.record_type || "daily") === "daily") void refreshCalendar(true);
  return result;
});
const updateDocScheduleBlock = (token, id, value) => docScheduleWrites.track(() => recovery.submit(id, value));
const deleteDocScheduleBlock = (token, id) => docScheduleWrites.track(async () => {
  await recovery.beforeDelete(id);
  const result = await requestDeleteDocScheduleBlock(token, id);
  await refreshCategoryMeta().catch(() => {});
  recovery.deleted(id);
  return result;
});
const reorderDocScheduleBlocks = (token, items) => docScheduleWrites.track(async () => {
  const result = await requestReorderDocScheduleBlocks(token, items);
  items.forEach(({ id, sequence, schedule_date }) => recovery.acknowledgeFields(id, { sequence, schedule_date }));
  return result;
});
const transferringBlockId = ref(null);
const movingBlockEdgeId = ref(null);

const PRIVATE_TODO_DATE = "2099-12-31";
const WEEKLY_REPORT_YEAR_OFFSET = 5000;

const blocks = ref([]);
const workspaceRef = ref(null);
let mobileFieldFrame = 0;
let mobileWorkspaceObserver;
let mobileTabsObserver;
let mobileTabRestoreTimer;
function queueSelectedMobileTab() {
  revealSelectedMobileTab();
  clearTimeout(mobileTabRestoreTimer);
  // 浏览器在旋转后还会恢复滚动位置，等该阶段结束后再对齐当前项。
  mobileTabRestoreTimer = window.setTimeout(revealSelectedMobileTab, 160);
}
function revealSelectedMobileTab() {
  const tabs = workspaceRef.value?.querySelector(".doc-view-tabs");
  const selected = tabs?.querySelector('[aria-selected="true"]');
  if (!selected || getComputedStyle(tabs).overflowX !== "auto") return;
  const button = selected.getBoundingClientRect();
  const strip = tabs.getBoundingClientRect();
  if (button.right > strip.right - 4) tabs.scrollLeft += button.right - strip.right + 4;
  else if (button.left < strip.left + 4) tabs.scrollLeft += button.left - strip.left - 4;
}
function keepMobileFieldVisible() {
  if (!window.matchMedia("(max-width: 820px), (hover: none) and (pointer: coarse) and (max-width: 960px) and (max-height: 500px)").matches) return;
  if (window.visualViewport && Math.abs(window.visualViewport.scale - 1) > .05) return;
  cancelAnimationFrame(mobileFieldFrame);
  mobileFieldFrame = requestAnimationFrame(() => {
    mobileFieldFrame = 0;
    const active = document.activeElement;
    const root = workspaceRef.value?.contains(active) ? workspaceRef.value : active?.closest(".daily-report-row-command-bar");
    if (!root || !active.matches("input:not([type=checkbox]):not([type=radio]), textarea, select")) return;
    if (active.tagName === "TEXTAREA" && active.selectionStart === active.selectionEnd && active.selectionEnd === active.value.length) {
      active.scrollTop = active.scrollHeight;
    }
    // 仅移动内部滚动区，保持正在输入的内容、选区和输入法状态。
    for (let scroller = active.parentElement; scroller; scroller = scroller.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight) {
        const field = active.getBoundingClientRect();
        const bounds = scroller.getBoundingClientRect();
        if (field.bottom > bounds.bottom - 8) scroller.scrollTop += field.bottom - bounds.bottom + 8;
        else if (field.top < bounds.top + 8) scroller.scrollTop += field.top - bounds.top - 8;
      }
      if (scroller === root) break;
    }
  });
}
const loading = ref(true);
const refreshingRecords = ref(false);
const syncStatus = ref("synced"); // 'synced' | 'saving' | 'error'
const recoveryVersion = ref(0);
const recoveryOpen = ref(false);
const recovery = createScheduleRecovery({
  scope: props.storageScope,
  save: (id, changes, expected) => docScheduleWrites.track(async () => {
    const result = await saveDocScheduleBlock(props.sessionToken, id, changes, expected);
    if (Object.keys(changes).some((key) => ["schedule_date", "record_type", "parent_category", "category"].includes(key))) await refreshCategoryMeta().catch(() => {});
    return result;
  }),
  onChange: () => { recoveryVersion.value++; },
  onSaved: (item) => {
    const local = blocks.value.find(block => String(block.id) === String(item.id));
    if (local) Object.assign(local, item);
    syncStatus.value = "synced";
    adjustVisibleTextareaHeights();
  }
});
watch(blocks, (items) => recovery.remember(items), { flush: "sync" });
const recoveryDrafts = computed(() => { recoveryVersion.value; return recovery.list(); });
const recoveryStorageError = computed(() => { recoveryVersion.value; return recovery.storageError; });
const recoverySaving = computed(() => { recoveryVersion.value; return recovery.saving; });
const recoveryNeedsAttention = computed(() => recoveryStorageError.value || recoveryDrafts.value.some(draft => ["error", "conflict", "missing", "recovered"].includes(draft.status)));
const categoryMetaVersion = ref(0);
const categoryMetaError = ref("");
let categoryMetaReadRevision = 0;
const categoryMutationBusy = ref(false);
const categoryMeta = createCategoryMetaController({ scope: props.storageScope,
  save: (value) => saveDocScheduleCategoryMeta(props.sessionToken, value), onChange: () => { categoryMetaVersion.value++; } });
const categoryDrafts = computed(() => { categoryMetaVersion.value; return categoryMeta.list(); });
const categoryStorageError = computed(() => { categoryMetaVersion.value; return categoryMeta.storageError; });
const categoryRecoveryOpen = ref(false);
const categoryNeedsAttention = computed(() => !!categoryMetaError.value || categoryStorageError.value
  || categoryDrafts.value.some((draft) => draft.status !== "saving"));
const displaySyncStatus = computed(() => recoveryNeedsAttention.value || categoryDrafts.value.some((draft) => draft.status !== "saving") || categoryMetaError.value
  ? "error" : recoveryDrafts.value.length || recoverySaving.value || categoryDrafts.value.length ? "saving" : syncStatus.value);
const categoryKey = (date, parent, category) => ({ schedule_date: date, parent_category: parent, category });
function getCategoryMeta(date, parent, category) { categoryMetaVersion.value; return categoryMeta.get(categoryKey(date, parent, category)); }
function getCategoryDraft(date, parent, category) { categoryMetaVersion.value; return categoryMeta.draft(categoryKey(date, parent, category)); }
function isCategorySaving(date, parent, category) { categoryMetaVersion.value; return categoryMeta.busy(categoryKey(date, parent, category)); }
function supportsCategoryStatus(date) { return date !== PRIVATE_TODO_DATE; }
async function refreshCategoryMeta() {
  const revision = ++categoryMetaReadRevision;
  const watermark = categoryMeta.watermark();
  try {
    const response = await getDocScheduleCategoryMeta(props.sessionToken);
    if (revision !== categoryMetaReadRevision) return;
    categoryMeta.remember(response.items || [], undefined, undefined, watermark);
    categoryMetaError.value = "";
  } catch (error) { if (revision === categoryMetaReadRevision) categoryMetaError.value = error.message || "分类标签读取失败，请重试"; throw error; }
}
async function saveCategoryStage(date, parent, category, value, replace = false) {
  if (replace && !window.confirm("确认使用本次标签替换刚刚显示的云端标签？")) return;
  try { await categoryMeta.submit({ ...categoryKey(date, parent, category), ...value }, { replace }); }
  catch (error) { showToastNotification(error.message || "标签保存失败，草稿已保留", "error"); }
}
function discardCategoryDraft(date, parent, category) {
  try { categoryMeta.discard(categoryMetaKey(categoryKey(date, parent, category))); }
  catch (error) { showToastNotification(error.message, "error"); }
}
async function inheritCategoryStages(sourceDate, newRows, existingRows = [], targetDate = todayStr.value) {
  const watermark = categoryMeta.watermark();
  const [source, target] = await Promise.all([
    getDocScheduleCategoryMeta(props.sessionToken, sourceDate, sourceDate),
    getDocScheduleCategoryMeta(props.sessionToken, targetDate, targetDate)
  ]);
  categoryMeta.remember(target.items || [], targetDate, targetDate, watermark);
  const existing = new Set(existingRows.map((row) => categoryMetaKey({ ...row, schedule_date: targetDate })));
  const visited = new Set();
  for (const row of newRows) {
    const key = categoryKey(targetDate, row.parent_category || "默认", row.category || "常规");
    const serialized = categoryMetaKey(key);
    if (existing.has(serialized) || visited.has(serialized) || categoryMeta.get(key)?.revision || categoryMeta.draft(key)) continue;
    visited.add(serialized);
    const origin = (source.items || []).find((meta) => meta.parent_category === key.parent_category && meta.category === key.category);
    if (!origin?.stage) continue;
    try { await categoryMeta.submit({ ...key, stage: origin.stage, custom_label: origin.custom_label ?? null, development_progress: origin.development_progress }); }
    catch (error) {
      if (error.status === 409) { categoryMeta.discard(serialized); continue; }
      throw error;
    }
  }
}
function showCategoryHeader(group, parent, category) {
  if (category.name !== "常规") return true;
  if (!supportsCategoryStatus(group.date) || parent.categories.find((item) => item.name === "常规") !== category) return false;
  return !!getCategoryMeta(group.date, parent.name, "常规")?.stage
    || parent.categories.some((item) => item.name === "常规" && item.blocks.some((block) => block.block_type === "todo"));
}
async function mutateReportCategory(value) {
  if (categoryMutationBusy.value) return;
  categoryMutationBusy.value = true;
  try {
    await flushPendingBlockWrites();
    const response = await changeDocScheduleCategory(props.sessionToken, value);
    const changed = recovery.remember(response.items || []);
    blocks.value = [...blocks.value.filter((block) => block.schedule_date !== value.schedule_date || !["daily", "weekly"].includes(block.record_type || "daily")), ...changed];
    categoryMeta.remember(response.metaItems || [], value.schedule_date, value.schedule_date);
    void refreshCategoryMeta().catch(() => {});
    if (!changed.length && isProtectedWorkspaceDate(value.schedule_date)) await createInitialBlock(value.schedule_date);
    syncStatus.value = "synced";
    if (response.merged) showToastNotification("分类已合并，标签沿用目标分类的设置", "info");
    await nextTick(); adjustAllHeights();
    void refreshCalendar(true);
  } catch (error) { syncStatus.value = "error"; showToastNotification(error.message || "分类操作失败，请重试", "error"); }
  finally { categoryMutationBusy.value = false; }
}

async function retryRecovery(draft, replace = false) {
  if (replace && !window.confirm("将用草稿覆盖下方已展示的云端冲突字段。若云端再次变化，会重新提示冲突。是否继续？")) return;
  try { await recovery.retry(draft, replace); showToastNotification("草稿已保存到云端", "success"); }
  catch (error) { showToastNotification(error.message || "保存失败，草稿仍保留", "error"); }
}
function discardRecovery(draft) {
  if (!window.confirm("确认丢弃这份本机草稿？云端记录不会被删除。")) return;
  try { recovery.discard(draft); }
  catch (error) { showToastNotification(error.message, "error"); }
}
function guardUnsavedExit(event) {
  if (!recovery.list().length && !categoryMeta.list().length) return;
  event.preventDefault(); event.returnValue = "";
}
function refreshRecoveryList() { recoveryVersion.value++; }
const collapsedDates = ref(new Set());
const collapsedParentCategories = ref(new Set());
const collapsedCategories = ref(new Set());
const newDateInput = ref("");
const showAddDatePopover = ref(false);

const confirmModal = ref({
  visible: false,
  title: "确认删除",
  message: "确定要执行删除操作吗？",
  confirmText: "确认删除",
  type: "danger", // 'danger' | 'info'
  resolve: null
});

function showConfirm(title, message, options = {}) {
  return new Promise((resolve) => {
    confirmModal.value = {
      visible: true,
      title: title || "确认删除",
      message: message || "确定要执行删除操作吗？",
      confirmText: options.confirmText || "确认删除",
      type: options.type || "danger",
      resolve: resolve
    };
  });
}

function handleConfirmResult(result) {
  if (confirmModal.value.resolve) {
    confirmModal.value.resolve(result);
  }
  confirmModal.value.visible = false;
}

const DEFAULT_SCHEDULE_PAGE_SIZE = 6;
const SCHEDULE_PAGE_SIZE_STORAGE_KEY = "ma_doc_schedule_page_size";
const schedulePageSizeOptions = [2, 3, 6, 7, 10, 15];

function createSchedulePagination(page = 1, pageSize = DEFAULT_SCHEDULE_PAGE_SIZE, totalDates = 0) {
  const totalPages = Math.max(1, Math.ceil(totalDates / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  return {
    page: safePage,
    pageSize,
    totalDates,
    totalPages,
    hasPrevPage: safePage > 1,
    hasNextPage: safePage < totalPages
  };
}

const schedulePage = ref(1);
const storedPageSize = Number(getScopedStorageItem(SCHEDULE_PAGE_SIZE_STORAGE_KEY, props.storageScope));
const schedulePageSize = ref(schedulePageSizeOptions.includes(storedPageSize) ? storedPageSize : DEFAULT_SCHEDULE_PAGE_SIZE);
const schedulePagination = ref(createSchedulePagination(schedulePage.value, schedulePageSize.value));
const loadingSchedulePage = ref(false);
const activeDocScheduleTab = ref("records");
const mobileTabOrder = ["records", "monthly", "reports", "private", "links"];
const tabSwipe = useSwipeNavigation({
  horizontalRatio: 1.5,
  enabled: () => !loading.value && !openingMonthlyOverview.value && !refreshingRecords.value &&
    !loadingSchedulePage.value && !loadingSelectedWeeklyReport.value && !importingPreviousWeeklyTodos.value &&
    !importingMonthlyItems.value && !savingDocumentLinks.value &&
    !transferringBlockId.value && movingBlockEdgeId.value === null &&
    !recoveryOpen.value && !categoryRecoveryOpen.value && !confirmModal.value.visible && openRowActionsId.value === null &&
    !importCategoryModalVisible.value && !importTodoModalVisible.value &&
    !showAddDatePopover.value && !showMoveCategoryPopover.value && !showChangeCategoryPopover.value &&
    !Object.values(showAddParentCategoryPopover.value).some(Boolean) && !Object.values(showAddCategoryPopover.value).some(Boolean) &&
    !document.activeElement?.matches('input, textarea, select, [contenteditable="true"]') &&
    !workspaceRef.value?.querySelector('dialog[open], [role="dialog"], .monthly-search') && !document.querySelector('.category-stage-panel'),
  canStep: step => Boolean(mobileTabOrder[mobileTabOrder.indexOf(activeDocScheduleTab.value) + step]),
  onStep: step => switchDocScheduleTab(mobileTabOrder[mobileTabOrder.indexOf(activeDocScheduleTab.value) + step])
});
const openingMonthlyOverview = ref(false);
const importingMonthlyItems = ref(false);
let refreshRecordsAfterMonthlyImport = false;
let tabSwitchRevision = 0;
const weeklyReportHistory = ref([]);
const loadingWeeklyReportHistory = ref(false);
const selectedWeeklyPeriodStart = ref("");
const loadedWeeklyPeriodStart = ref("");
const loadingSelectedWeeklyReport = ref(false);
const documentLinks = ref([]);
const documentLinkDrafts = ref([]);
const loadingDocumentLinks = ref(false);
const savingDocumentLinks = ref(false);

const copiedLogDateStr = ref(null);
const editableDates = ref(new Set());
const importCategoryModalVisible = ref(false);
const importCategoryLoading = ref(false);
const importCategorySourceDate = ref("");
const importCategorySourceOptions = ref([]);
const importCategoryGroups = ref([]);
const selectedImportParentKeys = ref([]);
const selectedImportCategoryKeys = ref([]);
const importTodoModalVisible = ref(false);
const importTodoLoading = ref(false);
const importTodoSourceDate = ref("");
const importTodoSourceOptions = ref([]);
const importTodoItems = ref([]);
const selectedImportTodoIds = ref([]);
const importingPreviousWeeklyTodos = ref(false);

function getImportParentOnlyKey(parent) {
  return `${parent || "默认"}###__parent_only__`;
}

const selectedImportCategoryCount = computed(() => {
  const selectedKeys = new Set(selectedImportCategoryKeys.value);
  const selectedParentKeys = new Set(selectedImportParentKeys.value);

  for (const group of importCategoryGroups.value) {
    if (selectedParentKeys.has(getImportParentOnlyKey(group.name))) {
      selectedKeys.add(getImportCategoryKey(group.name, "常规"));
    }
  }

  return selectedKeys.size;
});

const selectedImportTodoCount = computed(() => selectedImportTodoIds.value.length);

const todayStr = ref(formatDateKey(new Date()));

const calendarMounted = ref(false);
const calendarMonth = ref(todayStr.value.slice(0, 7));
const selectedCalendarDate = ref(todayStr.value);
const calendarJumping = ref(false);
let calendarJumpRevision = 0;
let calendarDisposed = false;
const { days: calendarDays, loading: calendarLoading, error: calendarError, refresh: refreshCalendar } = useDocScheduleCalendar({
  token: () => props.sessionToken, scope: () => props.storageScope, month: calendarMonth,
  pageSize: () => schedulePageSize.value, blocks,
  enabled: () => calendarMounted.value && activeDocScheduleTab.value === "records" && !loading.value,
  request: getDocScheduleCalendar
});

async function selectCalendarDate(date) {
  if (calendarJumping.value || loadingSchedulePage.value || refreshingRecords.value || loading.value) return;
  const token = props.sessionToken, scope = props.storageScope, revision = ++calendarJumpRevision;
  const month = calendarMonth.value;
  const ownsRequest = () => !calendarDisposed && revision === calendarJumpRevision && token === props.sessionToken && scope === props.storageScope;
  const current = () => ownsRequest() && activeDocScheduleTab.value === "records" && month === calendarMonth.value;
  calendarJumping.value = true;
  loadingSchedulePage.value = true;
  try {
    await flushPendingBlockWrites();
    if (!current()) return;
    await refreshCalendar(true);
    if (!current()) return;
    if (calendarError.value) throw new Error(calendarError.value);
    const entry = calendarDays.value.find(day => day.date === date);
    if (!entry) { showToastNotification("该日期暂无日报，日历已更新", "info"); return; }
    if (entry.page !== schedulePage.value || !blocks.value.some(b => (b.record_type || "daily") === "daily" && b.schedule_date === date)) {
      await loadBlocks(entry.page);
    }
    if (!current()) return;
    if (!blocks.value.some(b => (b.record_type || "daily") === "daily" && b.schedule_date === date)) throw new Error("未能加载所选日期");
    selectedCalendarDate.value = date;
    collapsedDates.value.delete(date);
    await nextTick();
    if (current()) { adjustAllHeights(); scrollToDate(date); }
  } catch (error) {
    if (current()) showToastNotification("日期跳转失败，当前内容已保留，请重试", "error");
  } finally {
    if (ownsRequest()) { calendarJumping.value = false; loadingSchedulePage.value = false; }
  }
}

function selectRecentDate(date) {
  if (calendarJumping.value || loadingSchedulePage.value || refreshingRecords.value) return;
  selectedCalendarDate.value = date;
  calendarMonth.value = date.slice(0, 7);
  collapsedDates.value.delete(date);
  void nextTick(() => { adjustAllHeights(); scrollToDate(date); });
}

const hasTodayBlock = computed(() => {
  return blocks.value.some((b) => b.schedule_date === todayStr.value);
});

const formatTodayFull = computed(() => {
  return formatGroupDate(todayStr.value);
});

async function createTodayDailyReport() {
  if (loading.value) return;

  const todayVal = todayStr.value;
  loading.value = true;
  try {
    const existingRes = await getDocScheduleBlocks(props.sessionToken, todayVal, todayVal);
    const existingBlocks = existingRes.items || [];

    if (existingBlocks.length > 0) {
      const existingIds = new Set(blocks.value.map((block) => block.id));
      blocks.value = [
        ...blocks.value,
        ...existingBlocks.filter((block) => !existingIds.has(block.id))
      ];
      showToastNotification("今日日报已存在，已为您打开。", "success");
    } else {
      await createInitialBlock(todayVal);
      const nextTotalDates = schedulePagination.value.totalDates + 1;
      schedulePagination.value = {
        ...schedulePagination.value,
        totalDates: nextTotalDates,
        totalPages: Math.max(1, Math.ceil(nextTotalDates / schedulePagination.value.pageSize))
      };
      showToastNotification("已成功为您创建今日工作日报模板！", "success");
    }

    collapsedDates.value.delete(todayVal);
    await nextTick();
    scrollToDate(todayVal);
  } catch (error) {
    console.error("创建今日工作日报失败", error);
    showToastNotification("创建今日日报失败，请重试", "error");
  } finally {
    loading.value = false;
  }
}

function isDateEditable(dateStr) {
  return dateStr === todayStr.value
    || dateStr === PRIVATE_TODO_DATE
    || dateStr === weeklyReportDate.value
    || isWeeklyReportDate(dateStr)
    || editableDates.value.has(dateStr);
}

function toggleDateEditable(dateStr) {
  if (editableDates.value.has(dateStr)) {
    editableDates.value.delete(dateStr);
  } else {
    editableDates.value.add(dateStr);
    collapsedDates.value.delete(dateStr);
  }
}

const toastMessage = ref("");
const toastSubMessage = ref("");
const toastVisible = ref(false);
const toastType = ref("success"); // 'success' | 'error' | 'warning' | 'info'
let toastTimer = null;
const mobileViewport = useMobileVisualViewport();

function dismissScheduleToast() {
  toastVisible.value = false;
  clearTimeout(toastTimer);
  toastTimer = null;
}

function showToastNotification(msg, type = "success", subMsg = "") {
  toastMessage.value = msg;
  toastType.value = type;
  toastSubMessage.value = subMsg;
  toastVisible.value = true;

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastVisible.value = false;
  }, 2800);
}

function resetDocumentLinkDrafts(items) {
  documentLinks.value = items;
  documentLinkDrafts.value = items.map((item) => ({
    id: item.id,
    title: item.title,
    url: item.url,
    note: item.note || ""
  }));
}

async function loadDocumentLinks() {
  loadingDocumentLinks.value = true;
  try {
    const res = await getDocScheduleDocumentLinks(props.sessionToken);
    resetDocumentLinkDrafts(res.items || []);
  } catch (error) {
    console.error("加载自定义文档链接失败", error);
    showToastNotification(error.message || "加载文档链接失败，请重试", "error");
  } finally {
    loadingDocumentLinks.value = false;
  }
}

function addDocumentLink() {
  if (documentLinkDrafts.value.length >= 8) return;
  documentLinkDrafts.value.push({ id: null, title: "", url: "", note: "" });
}

function removeDocumentLink(index) {
  documentLinkDrafts.value.splice(index, 1);
}

function moveDocumentLink(index, direction) {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= documentLinkDrafts.value.length) return;
  const [item] = documentLinkDrafts.value.splice(index, 1);
  documentLinkDrafts.value.splice(targetIndex, 0, item);
}

async function saveDocumentLinks() {
  const items = documentLinkDrafts.value.map((item) => ({
    title: String(item.title || "").trim(),
    url: String(item.url || "").trim(),
    note: String(item.note || "").trim()
  }));
  if (items.some((item) => !item.title || !item.url)) {
    showToastNotification("请填写每个文档的标题和链接。", "error");
    return;
  }

  savingDocumentLinks.value = true;
  try {
    const res = await saveDocScheduleDocumentLinks(props.sessionToken, items);
    resetDocumentLinkDrafts(res.items || []);
    showToastNotification("文档链接已保存", "success");
  } catch (error) {
    console.error("保存自定义文档链接失败", error);
    showToastNotification(error.message || "保存自定义文档链接失败，请重试", "error");
  } finally {
    savingDocumentLinks.value = false;
  }
}

const showAddParentCategoryPopover = ref({}); // dateStr -> boolean
const newParentCategoryInput = ref("");

const showAddCategoryPopover = ref({}); // dateStr_parentCategory -> boolean
const newCategoryInput = ref("");

const showChangeCategoryPopover = ref(null); // blockId -> boolean
const openRowActionsId = ref(null);
const rowActionsPosition = ref({ visibility: "hidden" });
let rowActionsResizeObserver = null;
let rowActionsFrame = 0;

function closeRowActions(event) {
  if (event?.type === "pointerdown" && event.target.closest?.(".daily-report-more, .daily-report-row-command-bar")) return;
  if (event?.type === "keydown" && event.key !== "Escape") return;
  if (event?.key === "Escape" && openRowActionsId.value !== null) {
    document.getElementById(`daily-report-more-${openRowActionsId.value}`)?.focus();
  }
  rowActionsResizeObserver?.disconnect();
  rowActionsResizeObserver = null;
  if (rowActionsFrame) cancelAnimationFrame(rowActionsFrame);
  rowActionsFrame = 0;
  openRowActionsId.value = null;
  showChangeCategoryPopover.value = null;
  showMoveCategoryPopover.value = null;
  rowActionsPosition.value = { visibility: "hidden" };
}

function positionRowActions() {
  if (openRowActionsId.value === null) return;
  const trigger = document.getElementById(`daily-report-more-${openRowActionsId.value}`);
  const menu = document.getElementById(`daily-report-actions-${openRowActionsId.value}`);
  if (!trigger || !menu) { closeRowActions(); return; }
  const anchor = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const leftEdge = (viewport?.offsetLeft || 0) + 8;
  const topEdge = (viewport?.offsetTop || 0) + 8;
  const rightEdge = leftEdge + (viewport?.width || window.innerWidth) - 16;
  const bottomEdge = topEdge + (viewport?.height || window.innerHeight) - 16;
  const editingInMenu = menu.contains(document.activeElement) && document.activeElement.matches("input, textarea, select");
  if (!editingInMenu && (anchor.bottom < topEdge || anchor.top > bottomEdge || anchor.right < leftEdge || anchor.left > rightEdge)) {
    closeRowActions();
    return;
  }
  const availableHeight = Math.max(1, bottomEdge - topEdge);
  const below = Math.min(availableHeight, Math.max(0, bottomEdge - anchor.bottom - 6));
  const above = Math.min(availableHeight, Math.max(0, anchor.top - topEdge - 6));
  const naturalHeight = menu.scrollHeight + 2;
  const openAbove = naturalHeight > below && above > below;
  const maxHeight = Math.max(1, openAbove ? above : below);
  const height = Math.min(naturalHeight, maxHeight);
  const width = menu.getBoundingClientRect().width;
  rowActionsPosition.value = {
    left: `${Math.max(leftEdge, Math.min(anchor.right - width, rightEdge - width))}px`,
    top: `${Math.max(topEdge, Math.min(bottomEdge - height, openAbove ? anchor.top - 6 - height : anchor.bottom + 6))}px`,
    maxHeight: `${maxHeight}px`,
    maxWidth: `${Math.max(1, rightEdge - leftEdge)}px`,
    visibility: "visible"
  };
  if (editingInMenu) void nextTick(keepMobileFieldVisible);
}

function queueRowActionsPosition() {
  if (openRowActionsId.value === null || rowActionsFrame) return;
  rowActionsFrame = requestAnimationFrame(() => {
    rowActionsFrame = 0;
    positionRowActions();
  });
}

async function toggleRowActions(blockId, event) {
  const wasOpen = openRowActionsId.value === blockId;
  closeRowActions();
  if (wasOpen) return;
  openRowActionsId.value = blockId;
  await nextTick();
  if (openRowActionsId.value !== blockId) return;
  positionRowActions();
  await nextTick();
  if (openRowActionsId.value !== blockId) return;
  const menu = document.getElementById(`daily-report-actions-${blockId}`);
  if (event?.detail === 0) menu?.querySelector("button")?.focus({ preventScroll: true });
  if (menu && typeof ResizeObserver !== "undefined") {
    rowActionsResizeObserver = new ResizeObserver(queueRowActionsPosition);
    rowActionsResizeObserver.observe(menu);
  }
}

watch(showChangeCategoryPopover, queueRowActionsPosition, { flush: "post" });

const customCategoryInput = ref("");
const showMoveCategoryPopover = ref(null); // date_parentCategory_subCategory -> boolean
const movingSubcategoryKey = ref(null);
watch(showMoveCategoryPopover, queueRowActionsPosition, { flush: "post" });

function getCategoryActionsId(date, parent, category) {
  return `category-${encodeURIComponent(JSON.stringify([date, parent, category]))}`;
}
const HISTORY_IMPORT_SOURCE_LIMIT = 7;

// 使用浏览器顶层对话框，避免新增入口被日期卡片和滚动区域裁切。
const vReportDialog = {
  mounted(el) { el.showModal(); },
  beforeUnmount(el) { el.close(); }
};

const changeCatInputFocused = ref(false);
function closeChangeCategoryPopover() {
  if (changeCatInputFocused.value) return;
  showChangeCategoryPopover.value = null;
}

const activeBlockId = ref(null);

const editingTodoTimeBlockId = ref(null);
const tempTodoTimeValue = ref("");

function setTodoWeekday(block, value) {
  const nextValue = encodeDocScheduleWeekdays(getDocScheduleWeekdays(value).map((day) => day.value));
  if (block.todo_time === nextValue) return;
  block.todo_time = nextValue;
  saveBlockContentDebounced(block);
}

function startEditTodoTime(block) {
  editingTodoTimeBlockId.value = block.id;
  tempTodoTimeValue.value = block.todo_time || "";
  nextTick(() => {
    const input = document.getElementById(`todo-time-input-${block.id}`);
    if (input) {
      input.focus();
    }
  });
}

async function saveTodoTime(block) {
  if (editingTodoTimeBlockId.value !== block.id) return;
  const newTime = tempTodoTimeValue.value ? tempTodoTimeValue.value.trim() : null;
  editingTodoTimeBlockId.value = null;

  if (block.todo_time === newTime) return;
  block.todo_time = newTime;
  saveBlockContentDebounced(block);
}

function clearTodoTimeDirectly(block) {
  if (block.todo_time === null) return;
  block.todo_time = null;
  saveBlockContentDebounced(block);
}

function cancelEditTodoTime() {
  editingTodoTimeBlockId.value = null;
}

function handleBlur(block) {
  if (activeBlockId.value === block.id) {
    activeBlockId.value = null;
  }
}

const textareaRefs = ref({});
let textareaResizeObserver = null;
const textareaWidths = new WeakMap();
let textareaHeightFrame = 0;
let textareaHeightsDisposed = false;

function setTextareaRef(blockId, el) {
  const previous = textareaRefs.value[blockId];
  if (previous === el) return;
  if (previous) textareaResizeObserver?.unobserve(previous);
  if (el) {
    textareaRefs.value[blockId] = el;
    textareaResizeObserver?.observe(el);
  } else {
    delete textareaRefs.value[blockId];
  }
}

function generateUUID() {
  if (typeof window !== "undefined" && window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const sortedBlocks = computed(() => {
  const list = [];
  for (const dateGroup of groupedBlocks.value) {
    for (const pCat of dateGroup.parentCategories) {
      for (const cat of pCat.categories) {
        list.push(...cat.blocks);
      }
    }
  }
  return list;
});

// 按日期 -> 大分类 -> 子分类 三级分组的计算属性
const groupedBlocks = computed(() => {
  const groups = {};
  for (const block of blocks.value) {
    const date = block.schedule_date;
    const parentCat = block.parent_category || "默认";
    const cat = block.category || "常规";

    if (!groups[date]) {
      groups[date] = {};
    }
    if (!groups[date][parentCat]) {
      groups[date][parentCat] = {};
    }
    if (!groups[date][parentCat][cat]) {
      groups[date][parentCat][cat] = [];
    }
    groups[date][parentCat][cat].push(block);
  }

  const sortedDates = Object.keys(groups).sort((a, b) => b.localeCompare(a));

  return sortedDates.map((date) => {
    const dateParentGroups = groups[date];
    const sortedParentCats = Object.keys(dateParentGroups).sort((a, b) => {
      const blocksA = [];
      Object.keys(dateParentGroups[a]).forEach((sub) => {
        blocksA.push(...dateParentGroups[a][sub]);
      });
      const blocksB = [];
      Object.keys(dateParentGroups[b]).forEach((sub) => {
        blocksB.push(...dateParentGroups[b][sub]);
      });
      const minA = blocksA.length > 0 ? Math.min(...blocksA.map((bk) => bk.sequence)) : 999999;
      const minB = blocksB.length > 0 ? Math.min(...blocksB.map((bk) => bk.sequence)) : 999999;
      return minA - minB;
    });

    return {
      date,
      parentCategories: sortedParentCats.map((parentCatName) => {
        const subCats = dateParentGroups[parentCatName];
        const categoryUnits = [];

        Object.keys(subCats).forEach((catName) => {
          const sortedCategoryBlocks = [...subCats[catName]].sort((a, b) => a.sequence - b.sequence);
          if (catName === "常规") {
            // 大分类直属行必须各自参与排序，否则跨过子分类时会把所有直属行一起移动。
            sortedCategoryBlocks.forEach((block) => {
              categoryUnits.push({
                key: `direct:${block.id}`,
                name: catName,
                blocks: [block]
              });
            });
          } else {
            categoryUnits.push({
              key: `category:${catName}`,
              name: catName,
              blocks: sortedCategoryBlocks
            });
          }
        });

        categoryUnits.sort((a, b) => {
          const minA = Math.min(...a.blocks.map((block) => block.sequence));
          const minB = Math.min(...b.blocks.map((block) => block.sequence));
          return minA - minB;
        });

        return {
          name: parentCatName,
          categories: categoryUnits
        };
      })
    };
  });
});

const reportGroupedBlocks = computed(() => {
  return groupedBlocks.value.filter(
    (group) => group.date !== PRIVATE_TODO_DATE && !isWeeklyReportDate(group.date)
  );
});

watch([loading, () => reportGroupedBlocks.value.map(group => group.date).join(",")], () => {
  if (loading.value || calendarJumping.value || !calendarMounted.value) return;
  const dates = blocks.value.filter(b => (b.record_type || "daily") === "daily").map(b => b.schedule_date).sort().reverse();
  if (dates.length && !dates.includes(selectedCalendarDate.value)) {
    selectedCalendarDate.value = dates[0];
    calendarMonth.value = dates[0].slice(0, 7);
  }
});

const privateTodoGroupedBlocks = computed(() => {
  return groupedBlocks.value.filter((group) => group.date === PRIVATE_TODO_DATE);
});

const weeklyReportGroupedBlocks = computed(() => {
  return groupedBlocks.value.filter((group) => group.date === displayedWeeklyReportDate.value);
});

const visibleGroupedBlocks = computed(() => {
  if (activeDocScheduleTab.value === "private") {
    return privateTodoGroupedBlocks.value;
  }
  if (activeDocScheduleTab.value === "records") {
    return [...weeklyReportGroupedBlocks.value, ...reportGroupedBlocks.value];
  }
  return [];
});

// ===== 近一周日报卡片统一展开/折叠：快速回顾近一周已写的日报，便于撰写周报 =====
const RECENT_WEEK_DAYS = 7;

const recentWeekRange = computed(() => {
  const end = new Date();
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setDate(end.getDate() - (RECENT_WEEK_DAYS - 1));
  return { start: formatDateKey(start), end: formatDateKey(end) };
});

// 当前列表中昨天及之前 6 天的日报日期（不含今天、周报与私人待办）
const recentWeekDates = computed(() => {
  return reportGroupedBlocks.value
    .map((group) => group.date)
    .filter((date) => date >= recentWeekRange.value.start && date <= recentWeekRange.value.end);
});

const recentWeekAllCollapsed = computed(() => {
  return (
    recentWeekDates.value.length > 0 &&
    recentWeekDates.value.every((date) => collapsedDates.value.has(date))
  );
});

function toggleRecentWeekCollapse() {
  const shouldCollapse = !recentWeekAllCollapsed.value;
  recentWeekDates.value.forEach((date) => {
    if (shouldCollapse) {
      collapsedDates.value.add(date);
    } else {
      collapsedDates.value.delete(date);
    }
  });
  nextTick(() => {
    adjustAllHeights();
  });
}

function formatDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isWeeklyReportDate(dateStr) {
  return blocks.value.some(
    (block) => block.schedule_date === dateStr && block.record_type === "weekly"
  );
}

function getRecordMetadata(dateStr) {
  if (dateStr === PRIVATE_TODO_DATE) {
    return { record_type: "private_todo" };
  }

  const weeklyBlock = blocks.value.find(
    (block) => block.schedule_date === dateStr && block.record_type === "weekly"
  );
  if (weeklyBlock) {
    return {
      record_type: "weekly",
      period_start: weeklyBlock.period_start
    };
  }

  return { record_type: "daily" };
}

function isProtectedWorkspaceDate(dateStr) {
  return dateStr === PRIVATE_TODO_DATE || Number(dateStr.slice(0, 4)) >= WEEKLY_REPORT_YEAR_OFFSET;
}

const currentWeekRange = computed(() => {
  const today = new Date(`${todayStr.value}T00:00:00`);
  today.setHours(0, 0, 0, 0);
  const daysFromMonday = (today.getDay() + 6) % 7;
  const start = new Date(today);
  start.setDate(today.getDate() - daysFromMonday);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return {
    start: formatDateKey(start),
    end: formatDateKey(end)
  };
});

const weeklyReportDate = computed(() => weeklyScheduleDate(currentWeekRange.value.start));

const displayedWeeklyReportDate = computed(() => {
  const loadedBlock = blocks.value.find(
    (block) => block.record_type === "weekly" && block.period_start === loadedWeeklyPeriodStart.value
  );
  if (loadedBlock) {
    return loadedBlock.schedule_date;
  }
  return weeklyScheduleDate(loadedWeeklyPeriodStart.value || currentWeekRange.value.start);
});

function getWeeklyReportStorageKey(name, periodStart = loadedWeeklyPeriodStart.value || currentWeekRange.value.start) {
  return `ma_weekly_report_${name}_${periodStart}`;
}

function restoreWeeklyReportCollapseState() {
  try {
    const weeklyDate = displayedWeeklyReportDate.value;
    const cardCollapsed = getScopedStorageItem(getWeeklyReportStorageKey("card_collapsed"), props.storageScope);
    if (cardCollapsed === "true") {
      collapsedDates.value.add(weeklyDate);
    } else {
      collapsedDates.value.delete(weeklyDate);
    }

    const parentCategories = JSON.parse(
      getScopedStorageItem(getWeeklyReportStorageKey("collapsed_parent_categories"), props.storageScope) || "[]"
    );
    for (const key of collapsedParentCategories.value) if (key.startsWith(`${weeklyDate}_`)) collapsedParentCategories.value.delete(key);
    if (Array.isArray(parentCategories)) parentCategories.filter(key => typeof key === "string" && key.startsWith(`${weeklyDate}_`))
      .forEach((key) => collapsedParentCategories.value.add(key));

    const categories = JSON.parse(
      getScopedStorageItem(getWeeklyReportStorageKey("collapsed_categories"), props.storageScope) || "[]"
    );
    for (const key of collapsedCategories.value) if (key.startsWith(`${weeklyDate}_`)) collapsedCategories.value.delete(key);
    if (Array.isArray(categories)) categories.filter(key => typeof key === "string" && key.startsWith(`${weeklyDate}_`))
      .forEach((key) => collapsedCategories.value.add(key));
  } catch (error) {
    console.error("恢复所选周报折叠状态失败", error);
  }
}

const visibleSchedulePages = computed(() => {
  const totalPages = schedulePagination.value.totalPages || 1;
  const currentPage = schedulePagination.value.page || schedulePage.value;
  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);

  return [...pages]
    .filter((page) => page >= 1 && page <= totalPages)
    .sort((a, b) => a - b);
});

const schedulePageSummary = computed(() => {
  const pagination = schedulePagination.value;
  if (!pagination.totalDates) {
    return "暂无普通日期记录";
  }

  const start = (pagination.page - 1) * pagination.pageSize + 1;
  const end = Math.min(pagination.page * pagination.pageSize, pagination.totalDates);
  return `第 ${start}-${end} 天 / 共 ${pagination.totalDates} 天`;
});

function countGroupBlocks(group) {
  return group.parentCategories.reduce(
    (acc, pc) => acc + pc.categories.reduce((subAcc, c) => subAcc + c.blocks.length, 0),
    0
  );
}

// 统计 TODO 完成率
function countsTowardTodoProgress(block) {
  return block.block_type === "todo"
    && ((block.record_type || "daily") !== "daily" || Boolean(block.content?.trim() || block.todo_time));
}

const todayTodos = computed(() => blocks.value.filter((block) =>
  block.schedule_date === todayStr.value && (block.record_type || "daily") === "daily" && countsTowardTodoProgress(block)
));

const todoStats = computed(() => {
  const completed = todayTodos.value.filter((block) => block.completed).length;
  const total = todayTodos.value.length;
  const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { completed, total, rate };
});

const animatedRate = ref(0);
const completionCelebrationVisible = ref(false);
const completionCelebrationCount = ref(0);
const pendingTodoSaves = new Set();
const lastCelebratedAt = new Map();
const COMPLETION_CELEBRATION_COOLDOWN_MS = 30 * 60 * 1000;
let completionCandidateDate = null;

function celebrateTodayCompletion() {
  const date = completionCandidateDate;
  completionCandidateDate = null;
  if (!date || date !== todayStr.value || loading.value || activeDocScheduleTab.value !== "records") return;
  const todos = todayTodos.value;
  if (!todos.length || todos.some((item) => !item.completed)) return;
  const todoIds = new Set(todos.map((item) => String(item.id)));
  if (recoveryDrafts.value.some((draft) => draft.status !== "recovered"
    && todoIds.has(draft.id) && draft.base.completed !== draft.value.completed)) return;
  const key = "ma_doc_schedule_celebrated_at";
  const now = Date.now();
  const storedAt = Number(getScopedStorageItem(key, props.storageScope));
  const previousAt = Math.max(lastCelebratedAt.get(props.storageScope) || 0, Number.isFinite(storedAt) ? storedAt : 0);
  if (previousAt > 0 && now - previousAt < COMPLETION_CELEBRATION_COOLDOWN_MS) return;
  lastCelebratedAt.set(props.storageScope, now);
  setScopedStorageItem(key, props.storageScope, String(now));
  completionCelebrationCount.value = todos.length;
  completionCelebrationVisible.value = true;
}

watch(activeDocScheduleTab, () => {
  completionCandidateDate = null;
  completionCelebrationVisible.value = false;
});
let animationFrameId = null;

watch(
  () => todoStats.value.rate,
  (newRate) => {
    animateTo(newRate);
  },
  { immediate: true }
);

function animateTo(target) {
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
  }
  const start = animatedRate.value;
  const duration = 800; // 800ms 缓动
  const startTime = performance.now();

  function step(now) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const ease = progress * (2 - progress); // easeOutQuad

    animatedRate.value = Math.round(start + (target - start) * ease);

    if (progress < 1) {
      animationFrameId = requestAnimationFrame(step);
    } else {
      animatedRate.value = target;
    }
  }
  animationFrameId = requestAnimationFrame(step);
}

// 格式化日期标题
function formatGroupDate(dateStr, { compact = false } = {}) {
  if (dateStr === PRIVATE_TODO_DATE) {
    return "Private Todo";
  }
  const weeklyBlock = blocks.value.find(
    (block) => block.schedule_date === dateStr && block.record_type === "weekly"
  );
  if (weeklyBlock) {
    return weeklyReportTitle(weeklyBlock.period_start, loadedWeeklyPeriodStart.value || currentWeekRange.value.start);
  }
  const date = new Date(dateStr);
  const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const weekday = weekdays[date.getDay()];

  const absoluteDate = `${year}年${month}值日 ${weekday}`; // 修正显示文字

  const today = new Date();
  const format = formatDateKey;
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);

  const dateLabel = compact ? `${year}/${month}/${day}` : `${year}年${month}月${day}日`;
  const formattedAbsolute = `${dateLabel} ${weekday}`;

  if (dateStr === format(today)) {
    return `今天 (${formattedAbsolute})`;
  }
  if (dateStr === format(yesterday)) {
    return `昨天 (${formattedAbsolute})`;
  }

  return formattedAbsolute;
}

// 获取已存分类
function getDateCategories(dateStr) {
  const dayBlocks = blocks.value.filter((b) => b.schedule_date === dateStr);
  const cats = new Set(dayBlocks.map((b) => b.category || "常规"));
  return Array.from(cats).sort((a, b) => {
    if (a === "常规") return -1;
    if (b === "常规") return 1;
    return a.localeCompare(b);
  });
}

function mergeLoadedBlocks(normalItems, privateItems, weeklyItems) {
  blocks.value = [...normalItems, ...weeklyItems, ...privateItems];
}

function applyDefaultCollapsedDates() {
  const todayStrVal = todayStr.value;
  const datesInBlocks = new Set(blocks.value.map(b => b.schedule_date));
  const cachedPrivateCardCollapsed = getScopedStorageItem("ma_private_card_collapsed", props.storageScope);

  datesInBlocks.forEach(d => {
    if (d === PRIVATE_TODO_DATE) {
      if (cachedPrivateCardCollapsed === null || cachedPrivateCardCollapsed === "true") {
        collapsedDates.value.add(d);
      }
    } else if (!isWeeklyReportDate(d) && d !== todayStrVal) {
      collapsedDates.value.add(d);
    }
  });
  restoreWeeklyReportCollapseState();
}

function fetchWeeklyWorkspace(periodStart) {
  return loadWeeklyWorkspace({ periodStart,
    list: (period) => getDocScheduleBlocks(props.sessionToken, null, null, { recordType: "weekly", periodStart: period }),
    create: (block) => createDocScheduleBlock(props.sessionToken, block), id: generateUUID });
}

// 载入数据
async function loadBlocks(page = schedulePage.value, pageSize = schedulePageSize.value) {
  loading.value = true;
  try {
    if (blocks.value.length) await flushPendingBlockWrites();
    const periodStart = loadedWeeklyPeriodStart.value || selectedWeeklyPeriodStart.value || currentWeekRange.value.start;
    const [res, privateRes, weeklyRes] = await Promise.all([
      getDocScheduleBlocks(props.sessionToken, null, null, {
        page,
        pageSize,
        recordType: "daily"
      }),
      getDocScheduleBlocks(props.sessionToken, PRIVATE_TODO_DATE, PRIVATE_TODO_DATE, {
        recordType: "private_todo"
      }),
      fetchWeeklyWorkspace(periodStart)
    ]);

    const normalItems = res.items || [];
    const privateItems = privateRes.items || [];
    const weeklyItems = weeklyRes;
    schedulePagination.value = res.pagination || createSchedulePagination(page, pageSize, normalItems.length);
    schedulePage.value = schedulePagination.value.page;
    schedulePageSize.value = schedulePagination.value.pageSize;

    // 如果私人待办为空，则为其新建一个初始的空待办块
    if (privateItems.length === 0) {
      const initialPrivate = {
        id: generateUUID(),
        schedule_date: PRIVATE_TODO_DATE,
        record_type: "private_todo",
        block_type: "todo",
        content: "",
        completed: false,
        parent_category: "默认",
        category: "常规",
        sequence: 1000
      };
      try {
        await createDocScheduleBlock(props.sessionToken, initialPrivate);
        privateItems.push(initialPrivate);
      } catch (err) {
        console.error("初始化私人待办空行失败", err);
      }
    }

    // 合并日程数据
    mergeLoadedBlocks(normalItems, privateItems, weeklyItems);
    await refreshCategoryMeta().catch(() => {});
    loadedWeeklyPeriodStart.value = periodStart;
    selectedWeeklyPeriodStart.value = periodStart;
    applyDefaultCollapsedDates();
    await loadWeeklyReportHistory();
    return true;
  } catch (error) {
    console.error("加载日程失败", error);
    syncStatus.value = "error";
    showToastNotification(error.message || "加载失败，当前编辑已保留，请重试", "error");
    return false;
  } finally {
    loading.value = false;
    nextTick(() => {
      adjustAllHeights();
    });
  }
}

async function refreshCurrentRecords() {
  const tab = activeDocScheduleTab.value;
  if (!["records", "private"].includes(tab) || loading.value || refreshingRecords.value || loadingSchedulePage.value || loadingSelectedWeeklyReport.value || importingPreviousWeeklyTodos.value || transferringBlockId.value || movingBlockEdgeId.value) return;

  refreshingRecords.value = true;
  loading.value = true;
  showAddDatePopover.value = false;
  let saved = false;
  try {
    await flushPendingBlockWrites();
    saved = true;
    if (tab === "private") {
      const res = await getDocScheduleBlocks(props.sessionToken, PRIVATE_TODO_DATE, PRIVATE_TODO_DATE, { recordType: "private_todo" });
      blocks.value = [...blocks.value.filter(block => block.record_type !== "private_todo" && block.schedule_date !== PRIVATE_TODO_DATE), ...(res.items || [])];
    } else {
      const periodStart = loadedWeeklyPeriodStart.value || selectedWeeklyPeriodStart.value || currentWeekRange.value.start;
      const [dailyRes, weeklyRes] = await Promise.all([
        getDocScheduleBlocks(props.sessionToken, null, null, { page: schedulePage.value, pageSize: schedulePageSize.value, recordType: "daily" }),
        fetchWeeklyWorkspace(periodStart)
      ]);
      const dailyItems = dailyRes.items || [];
      mergeLoadedBlocks(dailyItems, blocks.value.filter(block => block.record_type === "private_todo" || block.schedule_date === PRIVATE_TODO_DATE), weeklyRes);
      await refreshCategoryMeta();
      schedulePagination.value = dailyRes.pagination || createSchedulePagination(schedulePage.value, schedulePageSize.value, dailyItems.length);
      schedulePage.value = schedulePagination.value.page;
      schedulePageSize.value = schedulePagination.value.pageSize;
      await loadWeeklyReportHistory();
    }
    syncStatus.value = "synced";
    showToastNotification(tab === "private" ? "Private Todo 已刷新" : "日报记录与所选周报已刷新", "success");
  } catch (error) {
    syncStatus.value = "error";
    showToastNotification(saved ? "刷新失败，当前内容已保留，请重试" : "编辑尚未保存，已停止刷新，请先处理保存恢复", "error");
    if (!saved && recoveryNeedsAttention.value) recoveryOpen.value = true;
  } finally {
    refreshingRecords.value = false;
    loading.value = false;
    adjustVisibleTextareaHeights();
  }
}

async function loadWeeklyReportHistory() {
  if (loadingWeeklyReportHistory.value) return;

  loadingWeeklyReportHistory.value = true;
  try {
    const res = await getDocScheduleWeeklyReports(props.sessionToken);
    weeklyReportHistory.value = res.items || [];

    if (!selectedWeeklyPeriodStart.value) {
      selectedWeeklyPeriodStart.value = currentWeekRange.value.start;
    }
  } catch (error) {
    console.error("加载周报历史失败", error);
  } finally {
    loadingWeeklyReportHistory.value = false;
  }
}

async function selectWeeklyReport() {
  const periodStart = selectedWeeklyPeriodStart.value;
  if (!periodStart || periodStart === loadedWeeklyPeriodStart.value) return;
  if (loading.value || refreshingRecords.value || loadingSchedulePage.value || loadingSelectedWeeklyReport.value || importingPreviousWeeklyTodos.value || transferringBlockId.value || categoryMutationBusy.value) {
    selectedWeeklyPeriodStart.value = loadedWeeklyPeriodStart.value || currentWeekRange.value.start;
    return;
  }

  loadingSelectedWeeklyReport.value = true;
  closeRowActions();
  let saved = false;
  try {
    await flushPendingBlockWrites();
    saved = true;
    const weeklyItems = await fetchWeeklyWorkspace(periodStart);
    blocks.value = [
      ...blocks.value.filter((block) => block.record_type !== "weekly"),
      ...weeklyItems
    ];
    loadedWeeklyPeriodStart.value = periodStart;
    await refreshCategoryMeta().catch(() => {});
    await loadWeeklyReportHistory();
    applyDefaultCollapsedDates();
    syncStatus.value = "synced";
    adjustVisibleTextareaHeights();
  } catch (error) {
    console.error("加载指定周报失败", error);
    selectedWeeklyPeriodStart.value = loadedWeeklyPeriodStart.value || currentWeekRange.value.start;
    syncStatus.value = "error";
    showToastNotification(saved ? "加载周报失败，请重试" : "编辑尚未保存，已停止切换周报，请先处理保存恢复", "error");
    if (!saved && recoveryNeedsAttention.value) recoveryOpen.value = true;
    if (!saved && categoryNeedsAttention.value) categoryRecoveryOpen.value = true;
  } finally {
    loadingSelectedWeeklyReport.value = false;
  }
}

async function switchDocScheduleTab(tab) {
  if (importingPreviousWeeklyTodos.value || loadingSelectedWeeklyReport.value || importingMonthlyItems.value) return;
  const revision = ++tabSwitchRevision;
  if (tab === "monthly") {
    openingMonthlyOverview.value = true;
    try {
      await flushPendingBlockWrites();
    } catch (error) {
      syncStatus.value = "error";
      showToastNotification("当前编辑保存失败，请先确认日报已保存，再打开月度总览", "error");
      return;
    } finally {
      openingMonthlyOverview.value = false;
    }
    if (revision !== tabSwitchRevision) return;
  }
  if (tab === "reports") {
    openingWorkReport.value = true;
    try { await flushPendingBlockWrites(); }
    catch { showToastNotification("当前编辑保存失败，请先处理日报保存，再打开AI整理汇报", "error"); return; }
    finally { openingWorkReport.value = false; }
    if (revision !== tabSwitchRevision) return;
  }
  activeDocScheduleTab.value = tab;
  if (tab === "records" && refreshRecordsAfterMonthlyImport) {
    const loaded = await loadBlocks();
    refreshRecordsAfterMonthlyImport = !loaded;
  }
}

async function importMonthlyItems({ date, parent, category, blockId }) {
  const today = todayStr.value;
  if (date === today || importingMonthlyItems.value || (!blockId && category === "常规")) return;

  importingMonthlyItems.value = true;
  let createdCount = 0;
  try {
    await flushPendingBlockWrites();
    const [origin, destination] = await Promise.all([
      getDocScheduleBlocks(props.sessionToken, date, date, { recordType: "daily" }),
      getDocScheduleBlocks(props.sessionToken, today, today, { recordType: "daily" })
    ]);
    const source = (origin.items || []).filter((row) => row.schedule_date === date
      && (row.parent_category || "默认") === parent && (row.category || "常规") === category
      && (!blockId || (row.id === blockId && (row.content?.trim() || row.todo_time || row.completed))));
    if (!source.length) {
      showToastNotification(blockId ? "原记录已更新，请刷新月度总览后重试" : "原子分类已更新，请刷新月度总览后重试", "warning");
      return;
    }

    const rows = planMonthlyCategoryImport(source, destination.items || [], today, generateUUID);
    syncStatus.value = "saving";
    for (const row of rows) {
      // A failed response may follow a successful write, so reload the records even on failure.
      refreshRecordsAfterMonthlyImport = true;
      await createDocScheduleBlock(props.sessionToken, row);
      createdCount++;
    }
    await inheritCategoryStages(date, source, [], today);
    syncStatus.value = "synced";
    const label = blockId
      ? `这条${source[0].block_type === "todo" ? "待办" : "文本"}`
      : `「${category}」的记录`;
    const importedLabel = blockId ? label : `「${category}」的 ${createdCount} 条记录`;
    const message = createdCount ? `已将${importedLabel}引入今日日报` : `${label}已在今日日报中`;
    showToastNotification(message, createdCount ? "success" : "info");
  } catch (error) {
    syncStatus.value = "error";
    console.error("引入月度总览记录失败", error);
    showToastNotification(createdCount ? `已引入 ${createdCount} 条，其余内容未确认，重试将跳过已有记录` : "引入未完成，请重试", "error");
  } finally {
    importingMonthlyItems.value = false;
  }
}

async function changeSchedulePage(page) {
  const totalPages = schedulePagination.value.totalPages || 1;
  const nextPage = Math.min(Math.max(page, 1), totalPages);
  if (refreshingRecords.value || loadingSchedulePage.value || loadingSelectedWeeklyReport.value || importingPreviousWeeklyTodos.value || nextPage === schedulePage.value) return;
  loadingSchedulePage.value = true;
  try {
    await loadBlocks(nextPage);
  } catch (error) {
    console.error("切换日报分页失败", error);
  } finally {
    loadingSchedulePage.value = false;
  }
}

async function changeSchedulePageSize(event) {
  const nextSize = Number(event.target.value);
  if (loading.value || refreshingRecords.value || loadingSchedulePage.value || loadingSelectedWeeklyReport.value
    || importingPreviousWeeklyTodos.value || !schedulePageSizeOptions.includes(nextSize)) return;
  setScopedStorageItem(SCHEDULE_PAGE_SIZE_STORAGE_KEY, props.storageScope, String(nextSize));
  loadingSchedulePage.value = true;
  try {
    await loadBlocks(1, nextSize);
  } catch (error) {
    console.error("切换日报分页大小失败", error);
  } finally {
    loadingSchedulePage.value = false;
  }
}


async function createInitialBlock(dateStr) {
  const isPrivate = dateStr === "2099-12-31";
  const isWeekly = Number(dateStr.slice(0, 4)) >= WEEKLY_REPORT_YEAR_OFFSET;
  const newBlock = {
    id: generateUUID(),
    schedule_date: dateStr,
    record_type: isPrivate ? "private_todo" : isWeekly ? "weekly" : "daily",
    period_start: isWeekly ? `${String(Number(dateStr.slice(0, 4)) - WEEKLY_REPORT_YEAR_OFFSET).padStart(4, "0")}${dateStr.slice(4)}` : null,
    block_type: isWeekly ? "text" : "todo",
    content: "",
    completed: false,
    parent_category: isWeekly ? "本周" : "默认",
    category: isWeekly ? "本周计划" : "常规",
    sequence: 1000
  };
  try {
    const res = await createDocScheduleBlock(props.sessionToken, newBlock);
    blocks.value.push(res.item || newBlock);
  } catch (error) {
    console.error("初始化空行失败", error);
    throw error;
  }
}

// 高度自适应
function adjustHeight(el) {
  if (!el || !el.isConnected || el.offsetParent === null || el.clientWidth === 0) return;
  el.style.height = "auto";
  el.style.height = el.scrollHeight + "px";
}

function adjustAllHeights() {
  // 批量重置、测量、回写，避免窄屏旧高度干扰同一帧内的后续布局。
  const visible = Object.values(textareaRefs.value).filter(
    (el) => el && el.isConnected && el.offsetParent !== null && el.clientWidth > 0
  );
  visible.forEach((el) => { el.style.height = "auto"; });
  const heights = visible.map((el) => el.scrollHeight);
  visible.forEach((el, index) => { el.style.height = `${heights[index]}px`; });
  keepMobileFieldVisible();
}

function adjustVisibleTextareaHeights() {
  nextTick(() => {
    if (textareaHeightsDisposed || textareaHeightFrame) return;
    textareaHeightFrame = requestAnimationFrame(() => {
      textareaHeightFrame = 0;
      adjustAllHeights();
    });
  });
}

// 聚焦到指定块
function focusBlock(blockId, position = "end", focusOptions) {
  nextTick(() => {
    const el = textareaRefs.value[blockId];
    if (el) {
      el.focus(focusOptions);
      adjustHeight(el);
      if (position === "end") {
        el.setSelectionRange(el.value.length, el.value.length);
      } else {
        el.setSelectionRange(0, 0);
      }
    }
  });
}

// 自动保存防抖
const pendingTimers = recovery.timers;

function saveBlockContentDebounced(block) {
  syncStatus.value = "saving";
  recovery.schedule(block);
}

async function flushPendingBlockWrites() {
  await categoryMeta.flush();
  // Wait for edits already in flight before flushing the latest local values.
  await docScheduleWrites.drain();
  await recovery.flushAll();
  await docScheduleWrites.drain();
}

function getBlockTransferTarget(block) {
  return getDocScheduleTransferTarget(block, {
    today: todayStr.value,
    weeklyPeriodStart: loadedWeeklyPeriodStart.value || currentWeekRange.value.start
  });
}

const todayTransferDialog = ref(null);

async function loadTodayTransferCategories() {
  const state = todayTransferDialog.value;
  if (!state || transferringBlockId.value) return;
  state.loading = true;
  state.error = "";
  state.pairs = [];
  try {
    await flushPendingBlockWrites();
    if (state.kind === "category" && !state.expectedIds) {
      const source = getWeeklyCategoryRows(state.sourceDate, state.sourceParent, state.categoryName);
      if (!source.length) throw new Error("周报子分类已变化，请关闭窗口并刷新周报后重试。");
      state.expectedIds = source.map((item) => item.id);
      state.count = source.length;
    }
    const response = await getDocScheduleBlocks(props.sessionToken, state.date, state.date, { recordType: "daily" });
    if (todayTransferDialog.value !== state) return;
    state.pairs = getExistCategoryPairs(state.date, response.items || []);
    if (!state.pairs.length) state.pairs = [{ parent: "默认", sub: "常规" }];
  } catch (error) {
    if (todayTransferDialog.value === state) state.error = error.message || "读取今天的分类失败，请重试。";
  } finally {
    if (todayTransferDialog.value === state) state.loading = false;
  }
}

function requestBlockTransfer(block) {
  const target = getBlockTransferTarget(block);
  if (!target || transferringBlockId.value) return;
  if (target.record_type !== "daily") return moveBlockToReport(block);
  todayTransferDialog.value = { blockId: block.id, date: target.schedule_date, pairs: [], loading: true, error: "" };
  void loadTodayTransferCategories();
}

function getWeeklyCategoryRows(date, parent, category) {
  return blocks.value.filter((item) => item.record_type === "weekly" && item.schedule_date === date
    && (item.parent_category || "默认") === parent && (item.category || "常规") === category);
}

function requestWeeklyCategoryTransfer(group, parent, category) {
  if (!isWeeklyReportDate(group.date) || transferringBlockId.value || loading.value || loadingSelectedWeeklyReport.value || importingPreviousWeeklyTodos.value || categoryMutationBusy.value) return;
  const source = getWeeklyCategoryRows(group.date, parent, category.name);
  if (!source.length) return;
  todayTransferDialog.value = { kind: "category", sourceDate: group.date, sourceParent: parent,
    periodStart: source[0].period_start, categoryName: category.name, count: source.length, expectedIds: null,
    date: todayStr.value, pairs: [], loading: true, error: "" };
  void loadTodayTransferCategories();
}

async function moveDailyCategoryToWeekly(group, parent, category) {
  if (group.date !== todayStr.value || transferringBlockId.value || loading.value || refreshingRecords.value
    || loadingSelectedWeeklyReport.value || loadingSchedulePage.value || importingPreviousWeeklyTodos.value || categoryMutationBusy.value) return;
  transferringBlockId.value = getCategoryActionsId(group.date, parent, category.name);
  try {
    await flushPendingBlockWrites();
    const sourceDate = group.date;
    const periodStart = currentWeekRange.value.start;
    const targetDate = weeklyScheduleDate(periodStart);
    const source = blocks.value.filter((item) => (item.record_type || "daily") === "daily" && item.schedule_date === sourceDate
      && (item.parent_category || "默认") === parent && (item.category || "常规") === category.name);
    if (!source.length) throw new Error("日报子分类已变化，请刷新后重试。");
    const confirmed = await showConfirm("移到本周周报",
      `将「${parent} / ${category.name}」及其下 ${source.length} 条记录移到本周周报，保留分类、标签和完成状态。同名子分类会合并，确定继续吗？`,
      { confirmText: "确认移动", type: "info" });
    if (!confirmed) return;
    await flushPendingBlockWrites();
    if (sourceDate !== todayStr.value || periodStart !== currentWeekRange.value.start) throw new Error("日期已变化，请刷新后重新选择今日日报。");
    syncStatus.value = "saving";
    const result = await docScheduleWrites.track(() => transferDailyDocScheduleCategory(props.sessionToken, {
      source_date: sourceDate, target_date: targetDate, period_start: periodStart,
      parent_category: parent, category: category.name, target_parent: parent, expected_ids: source.map((item) => item.id)
    }));
    const refreshed = recovery.remember([...(result.weeklyItems || []), ...(result.dailyItems || [])]);
    blocks.value = [...blocks.value.filter((item) => item.record_type !== "weekly"
      && !((item.record_type || "daily") === "daily" && item.schedule_date === sourceDate)), ...refreshed];
    loadedWeeklyPeriodStart.value = periodStart;
    selectedWeeklyPeriodStart.value = periodStart;
    collapsedDates.value.delete(targetDate);
    collapsedParentCategories.value.delete(`${targetDate}_${parent}`);
    collapsedCategories.value.delete(`${targetDate}_${parent}_${category.name}`);
    await refreshCategoryMeta().catch(() => {});
    await loadWeeklyReportHistory();
    void refreshCalendar(true);
    syncStatus.value = "synced";
    showToastNotification(`已将「${category.name}」的 ${result.movedIds.length} 条记录移到本周周报`, "success");
    adjustVisibleTextareaHeights();
  } catch (error) {
    syncStatus.value = "error";
    showToastNotification(error.message || "移动未确认，当前页面内容已保留，可重试或刷新核对。", "error");
    if (recoveryNeedsAttention.value) recoveryOpen.value = true;
    if (categoryNeedsAttention.value) categoryRecoveryOpen.value = true;
  } finally { transferringBlockId.value = null; }
}

async function moveWeeklyCategoryToToday(state, pair) {
  transferringBlockId.value = getCategoryActionsId(state.sourceDate, state.sourceParent, state.categoryName);
  syncStatus.value = "saving";
  try {
    await flushPendingBlockWrites();
    const result = await docScheduleWrites.track(() => transferWeeklyDocScheduleCategory(props.sessionToken, {
      source_date: state.sourceDate, period_start: state.periodStart, parent_category: state.sourceParent,
      category: state.categoryName, target_date: state.date, target_parent: pair.parent, expected_ids: state.expectedIds
    }));
    const refreshed = recovery.remember([...(result.weeklyItems || []), ...(result.dailyItems || [])]);
    blocks.value = [...blocks.value.filter((item) => !(item.record_type === "weekly" && item.schedule_date === state.sourceDate)
      && !((item.record_type || "daily") === "daily" && item.schedule_date === state.date)), ...refreshed];
    collapsedDates.value.delete(state.date);
    collapsedParentCategories.value.delete(`${state.date}_${pair.parent}`);
    collapsedCategories.value.delete(`${state.date}_${pair.parent}_${state.categoryName}`);
    await refreshCategoryMeta().catch(() => {});
    const token = props.sessionToken, page = schedulePage.value, pageSize = schedulePageSize.value;
    void getDocScheduleBlocks(token, null, null, { page, pageSize, recordType: "daily" }).then(({ pagination }) => {
      if (!calendarDisposed && props.sessionToken === token && schedulePage.value === page && schedulePageSize.value === pageSize && pagination) schedulePagination.value = pagination;
    }).catch(() => {});
    void refreshCalendar(true);
    void loadWeeklyReportHistory();
    syncStatus.value = "synced";
    showToastNotification(`已将「${state.categoryName}」的 ${result.movedIds.length} 条记录移到今天`, "success", `目标大分类：${pair.parent}`);
    adjustVisibleTextareaHeights();
  } catch (error) { syncStatus.value = "error"; throw error; }
  finally { transferringBlockId.value = null; }
}

async function transferToTodayCategory(pair) {
  const state = todayTransferDialog.value;
  if (!state || state.loading || transferringBlockId.value) return;
  if (state.kind === "category") {
    try { await moveWeeklyCategoryToToday(state, pair); todayTransferDialog.value = null; }
    catch (error) { state.error = error.message || "整组移动失败，周报中的记录已保留，请重试。"; showToastNotification(state.error, "error"); }
    return;
  }
  const block = blocks.value.find((item) => item.id === state.blockId);
  if (!block) { state.error = "原记录已更新，请关闭后重新选择。"; return; }
  const target = { record_type: "daily", period_start: null, schedule_date: state.date, parent_category: pair.parent, category: pair.sub };
  const moved = await moveBlockToReport(block, target);
  if (moved) todayTransferDialog.value = null;
  else state.error = "移动未完成，原记录及编辑仍保留。可重试或刷新目标分类。";
}

function getBlockTransferLabel(block) {
  const target = getBlockTransferTarget(block);
  if (!target) return "";
  if (target.record_type === "daily") return "移到今天的分类…";
  return target.period_start === currentWeekRange.value.start
    ? "移到本周周报"
    : `移到周报（${target.period_start} 起）`;
}

async function moveBlockToReport(block, selectedTarget = null) {
  const target = selectedTarget || getBlockTransferTarget(block);
  if (!target || transferringBlockId.value || loading.value || loadingSelectedWeeklyReport.value || importingPreviousWeeklyTodos.value) return false;
  const label = getBlockTransferLabel(block);
  transferringBlockId.value = block.id;
  showChangeCategoryPopover.value = null;
  syncStatus.value = "saving";
  let moved = false;
  try {
    await flushPendingBlockWrites();
    if (!blocks.value.some((item) => item.id === block.id)) throw new Error("原记录已更新，请刷新后重新选择。");
    const sourceDate = block.schedule_date;
    const result = await transferDocScheduleBlock({
      token: props.sessionToken,
      block,
      target,
      localBlocks: blocks.value,
      listBlocks: getDocScheduleBlocks,
      updateBlock: updateDocScheduleBlock,
      beforeMove: async () => {
        if (blocks.value.filter((item) => item.schedule_date === sourceDate).length !== 1) return;
        // Leave an editable empty row in the source report, just as deleting its last row does.
        const placeholder = {
          ...getDocScheduleBlockPayload(block),
          id: generateUUID(),
          block_type: "text",
          content: "",
          completed: false,
          todo_time: null
        };
        const res = await createDocScheduleBlock(props.sessionToken, placeholder);
        blocks.value.push(res.item || placeholder);
      }
    });
    // Merge target rows absent from this page without replacing locally edited rows.
    const existingIds = new Set(blocks.value.map((item) => item.id));
    blocks.value.push(...result.targetItems.filter((item) => !existingIds.has(item.id)));
    Object.assign(block, result.item);
    moved = true;
    if (target.record_type === "daily" && result.targetItems.length === 0) {
      schedulePagination.value = createSchedulePagination(
        schedulePage.value, schedulePageSize.value, schedulePagination.value.totalDates + 1
      );
    }
    collapsedDates.value.delete(block.schedule_date);
    collapsedParentCategories.value.delete(`${block.schedule_date}_${block.parent_category || "默认"}`);
    collapsedCategories.value.delete(`${block.schedule_date}_${block.parent_category || "默认"}_${block.category || "常规"}`);
    syncStatus.value = "synced";
    showToastNotification(target.record_type === "daily" ? `已移入今天的「${block.parent_category} / ${block.category}」` : `已${label}`, "success", "内容和完成状态已保留");
    void refreshCalendar(true);
    void loadWeeklyReportHistory();
  } catch (error) {
    syncStatus.value = "error";
    console.error("移动日报与周报内容失败", error);
    showToastNotification(error.message || "移动失败，请重试", "error");
  } finally {
    transferringBlockId.value = null;
  }
  if (moved) {
    await nextTick();
    adjustVisibleTextareaHeights();
  }
  return moved;
}

// 勾选状态改变立即保存
async function toggleTodo(block) {
  block.completed = !block.completed;
  const saveToken = Symbol();
  const isTodayTodo = todayTodos.value.includes(block);
  if (isTodayTodo) {
    pendingTodoSaves.add(saveToken);
    completionCandidateDate = block.completed && todoStats.value.completed === todoStats.value.total ? block.schedule_date : null;
    if (!block.completed) completionCelebrationVisible.value = false;
  }
  syncStatus.value = "saving";
  try {
    await updateDocScheduleBlock(props.sessionToken, block.id, {
      schedule_date: block.schedule_date,
      block_type: block.block_type,
      content: block.content,
      completed: block.completed,
      parent_category: block.parent_category || "默认",
      category: block.category || "常规",
      todo_time: block.todo_time || null,
      sequence: block.sequence
    });
    syncStatus.value = "synced";
  } catch (error) {
    if (isTodayTodo) completionCandidateDate = null;
    syncStatus.value = "error";
    console.error("更新完成状态失败", error);
  } finally {
    if (pendingTodoSaves.delete(saveToken) && pendingTodoSaves.size === 0) celebrateTodayCompletion();
  }
}

// 切换块类型
async function toggleBlockType(block) {
  block.block_type = block.block_type === "text" ? "todo" : "text";
  if (block.block_type === "text") {
    block.completed = false;
    block.todo_time = null; // 转为文本时清空时间
  }
  syncStatus.value = "saving";
  try {
    await updateDocScheduleBlock(props.sessionToken, block.id, {
      schedule_date: block.schedule_date,
      block_type: block.block_type,
      content: block.content,
      completed: block.completed,
      parent_category: block.parent_category || "默认",
      category: block.category || "常规",
      todo_time: block.todo_time || null,
      sequence: block.sequence
    });
    syncStatus.value = "synced";
    nextTick(() => {
      focusBlock(block.id);
    });
  } catch (error) {
    syncStatus.value = "error";
    console.error("切换块类型失败", error);
  }
}

// 键盘控制逻辑
async function handleKeydown(event, block) {
  const sorted = sortedBlocks.value;
  const currentIdx = sorted.findIndex((b) => b.id === block.id);

  if (event.key === "Enter" && event.ctrlKey) {
    event.preventDefault();
    const newId = generateUUID();
    const textarea = event.target;
    const fullContent = String(textarea?.value ?? block.content ?? "");
    const cursorPosition = Number.isFinite(textarea?.selectionStart)
      ? textarea.selectionStart
      : fullContent.length;
    // 与常见编辑器保持一致：选区从起点开始，连同其后的内容移入新行。
    const originalContent = fullContent.slice(0, cursorPosition);
    const newBlockContent = fullContent.slice(cursorPosition);
    const previousContent = block.content;

    // 取消输入中的旧防抖保存，避免它把拆分前的完整内容回写到原行。
    if (pendingTimers.has(block.id)) {
      clearTimeout(pendingTimers.get(block.id));
      pendingTimers.delete(block.id);
    }

    const sameCatBlocks = blocks.value
      .filter(
        (b) =>
          b.schedule_date === block.schedule_date &&
          (b.parent_category || "默认") === (block.parent_category || "默认") &&
          (b.category || "常规") === (block.category || "常规")
      )
      .sort((a, b) => a.sequence - b.sequence);

    const blockIdxInSameCat = sameCatBlocks.findIndex((b) => b.id === block.id);
    const nextBlockInSameCat = sameCatBlocks[blockIdxInSameCat + 1];

    let newSequence;
    if (nextBlockInSameCat) {
      newSequence = Math.round((block.sequence + nextBlockInSameCat.sequence) / 2);
      if (newSequence === block.sequence || newSequence === nextBlockInSameCat.sequence) {
        let seq = 1000;
        sameCatBlocks.forEach((b) => {
          b.sequence = seq;
          seq += 1000;
        });
        const reorderedBlock = sameCatBlocks.find((b) => b.id === block.id);
        const reorderedNext = sameCatBlocks[blockIdxInSameCat + 1];
        newSequence = Math.round((reorderedBlock.sequence + reorderedNext.sequence) / 2);

        const reorderPayload = sameCatBlocks.map((b) => ({
          id: b.id,
          sequence: b.sequence,
          schedule_date: b.schedule_date
        }));
        void reorderDocScheduleBlocks(props.sessionToken, reorderPayload);
      }
    } else {
      newSequence = block.sequence + 1000;
    }

    const record = getRecordMetadata(block.schedule_date);
    const newBlock = {
      id: newId,
      schedule_date: block.schedule_date,
      ...record,
      block_type: record.record_type === "daily" ? "todo" : block.block_type,
      content: newBlockContent,
      completed: false,
      parent_category: block.parent_category || "默认",
      category: block.category || "常规",
      sequence: newSequence
    };

    // 先完成本地拆分并聚焦新行，避免网络往返阻塞快捷键的可见反馈。
    block.content = originalContent;
    blocks.value.push(newBlock);
    nextTick(() => adjustHeight(textarea));
    focusBlock(newBlock.id);
    syncStatus.value = "saving";
    let originalBlockUpdated = false;
    try {
      // 后台仍按“原行、再新行”保存，创建失败时可将原行恢复为拆分前内容。
      await updateDocScheduleBlock(props.sessionToken, block.id, {
        schedule_date: block.schedule_date,
        block_type: block.block_type,
        content: block.content,
        completed: block.completed,
        parent_category: block.parent_category || "默认",
        category: block.category || "常规",
        todo_time: block.todo_time || null,
        sequence: block.sequence
      });
      originalBlockUpdated = true;
      const result = await createDocScheduleBlock(props.sessionToken, newBlock);
      if (result.item) {
        Object.assign(newBlock, result.item);
      }
      syncStatus.value = "synced";
    } catch (e) {
      block.content = previousContent;
      blocks.value = blocks.value.filter((item) => item.id !== newId);
      nextTick(() => adjustHeight(textarea));
      focusBlock(block.id, "end");
      if (originalBlockUpdated) {
        try {
          await updateDocScheduleBlock(props.sessionToken, block.id, {
            schedule_date: block.schedule_date,
            block_type: block.block_type,
            content: previousContent,
            completed: block.completed,
            parent_category: block.parent_category || "默认",
            category: block.category || "常规",
            todo_time: block.todo_time || null,
            sequence: block.sequence
          });
        } catch (rollbackError) {
          console.error("恢复拆分前内容失败", rollbackError);
        }
      }
      syncStatus.value = "error";
      console.error("拆分并新建行失败", e);
      showToastNotification("新建行失败，已恢复原内容，请重试", "error");
    }
  } else if (event.key === "ArrowUp") {
    const el = textareaRefs.value[block.id];
    if (el) {
      const textBefore = el.value.slice(0, el.selectionStart);
      if (!textBefore.includes("\n")) {
        const prevBlock = sorted[currentIdx - 1];
        if (prevBlock) {
          event.preventDefault();
          focusBlock(prevBlock.id, "end");
        }
      }
    }
  } else if (event.key === "ArrowDown") {
    const el = textareaRefs.value[block.id];
    if (el) {
      const textAfter = el.value.slice(el.selectionEnd);
      if (!textAfter.includes("\n")) {
        const nextBlock = sorted[currentIdx + 1];
        if (nextBlock) {
          event.preventDefault();
          focusBlock(nextBlock.id, "start");
        }
      }
    }
  }
}

function isEmptyScheduleRow(block) {
  return !String(block.content || "").trim() && !block.completed && !block.todo_time;
}

function hasScheduleCategoryDetails(date, parent, category) {
  return Boolean(getCategoryMeta(date, parent, category)?.stage || getCategoryDraft(date, parent, category));
}

// 删除块
async function removeBlock(block) {
  const originalIndex = blocks.value.findIndex((item) => item.id === block.id);
  if (originalIndex === -1) return;
  const date = block.schedule_date;
  const sameDayBlocks = blocks.value.filter((item) => item.schedule_date === date);
  const parent = block.parent_category || "默认";
  const category = block.category || "常规";
  const parentRows = sameDayBlocks.filter((item) => (item.parent_category || "默认") === parent);
  const categoryRows = parentRows.filter((item) => (item.category || "常规") === category);
  const willClear = sameDayBlocks.length === 1;
  const removesCategoryDetails = !willClear && categoryRows.length === 1 && hasScheduleCategoryDetails(date, parent, category);
  const skipConfirmation = activeDocScheduleTab.value === "records" && isEmptyScheduleRow(block) && !removesCategoryDetails;

  if (!skipConfirmation) {
    let message = "确定要删除此日程行吗？";
    if (willClear) {
      message = "确定要清空这唯一的一行内容吗？";
    } else if (parentRows.length === 1 && parent !== "默认") {
      message = `确定要删除此行吗？删除此行后，大分类【${parent}】将没有任何内容，该大分类及子分类都将一同删除。`;
    } else if (categoryRows.length === 1 && category !== "常规") {
      message = `确定要删除此行吗？删除此行后，子分类【${category}】将没有任何内容，该子分类将一同删除。`;
    }
    if (!await showConfirm("删除确认", message)) return;
  }

  if (willClear) {
    block.content = "";
    block.completed = false;
    block.block_type = "text";
    saveBlockContentDebounced(block);
    return;
  }

  const sorted = sortedBlocks.value;
  const currentIdx = sorted.findIndex((item) => item.id === block.id);
  const targetFocusBlock = sorted[currentIdx + 1] || sorted[currentIdx - 1];

  blocks.value = blocks.value.filter((item) => item.id !== block.id);

  try {
    await deleteDocScheduleBlock(props.sessionToken, block.id);
    if (targetFocusBlock) focusBlock(targetFocusBlock.id, "end", { preventScroll: skipConfirmation });
    if (pendingTimers.size === 0 && syncStatus.value === "saving") {
      syncStatus.value = "synced";
    }
  } catch (error) {
    if (!blocks.value.some((item) => item.id === block.id)) {
      blocks.value.splice(originalIndex, 0, block);
    }
    console.error("删除块失败", error);
    syncStatus.value = "error";
    showToastNotification("删除失败，请重试", "error");
  }
}

// 按页面当前的“大分类 -> 子分类 -> 行”结构重新生成日期内的唯一顺序。
// sequence 同时决定三层结构的显示顺序，单纯交换两个旧值会在历史重复序号下失效。
async function persistDateVisualOrder(dateStr, targetParentName, targetCategories) {
  const dateGroup = groupedBlocks.value.find((group) => group.date === dateStr);
  if (!dateGroup) return false;

  const payload = [];
  let nextSequence = 1000;

  for (const parentCategory of dateGroup.parentCategories) {
    const categories = parentCategory.name === targetParentName
      ? targetCategories
      : parentCategory.categories;

    for (const category of categories) {
      for (const item of category.blocks) {
        item.sequence = nextSequence;
        payload.push({
          id: item.id,
          sequence: nextSequence,
          schedule_date: dateStr
        });
        nextSequence += 1000;
      }
    }
  }

  if (payload.length === 0) return false;
  await reorderDocScheduleBlocks(props.sessionToken, payload);
  return true;
}

// 移动块
async function moveBlock(block, direction) {
  const dateStr = block.schedule_date;
  const parentCatName = block.parent_category || "默认";
  const dateGroup = groupedBlocks.value.find((group) => group.date === dateStr);
  if (!dateGroup) return;

  const parentCategory = dateGroup.parentCategories.find((item) => item.name === parentCatName);
  if (!parentCategory) return;

  const orderedCategories = parentCategory.categories.map((category) => ({
    ...category,
    blocks: [...category.blocks].sort((a, b) => a.sequence - b.sequence)
  }));
  const categoryIndex = orderedCategories.findIndex((category) =>
    category.blocks.some((item) => item.id === block.id)
  );
  if (categoryIndex === -1) return;

  const categoryBlocks = orderedCategories[categoryIndex].blocks;
  const blockIndex = categoryBlocks.findIndex((item) => item.id === block.id);
  if (blockIndex === -1) return;

  let moved = false;
  if (direction === "up") {
    if (blockIndex > 0) {
      [categoryBlocks[blockIndex - 1], categoryBlocks[blockIndex]] = [categoryBlocks[blockIndex], categoryBlocks[blockIndex - 1]];
      moved = true;
    } else if (categoryIndex > 0) {
      [orderedCategories[categoryIndex - 1], orderedCategories[categoryIndex]] = [orderedCategories[categoryIndex], orderedCategories[categoryIndex - 1]];
      moved = true;
    }
  } else if (direction === "down") {
    if (blockIndex < categoryBlocks.length - 1) {
      [categoryBlocks[blockIndex], categoryBlocks[blockIndex + 1]] = [categoryBlocks[blockIndex + 1], categoryBlocks[blockIndex]];
      moved = true;
    } else if (categoryIndex < orderedCategories.length - 1) {
      [orderedCategories[categoryIndex], orderedCategories[categoryIndex + 1]] = [orderedCategories[categoryIndex + 1], orderedCategories[categoryIndex]];
      moved = true;
    }
  }

  if (!moved) return;

  syncStatus.value = "saving";
  try {
    await persistDateVisualOrder(dateStr, parentCatName, orderedCategories);
    syncStatus.value = "synced";
  } catch (error) {
    syncStatus.value = "error";
    console.error("重新排序日程失败", error);
  }
}

async function moveBlockToEdge(block, edge) {
  if (movingBlockEdgeId.value !== null || transferringBlockId.value || !isDateEditable(block.schedule_date)) return;
  movingBlockEdgeId.value = block.id;
  syncStatus.value = "saving";
  let originalSequences = [];
  try {
    await flushPendingBlockWrites();
    const dateGroup = groupedBlocks.value.find((group) => group.date === block.schedule_date);
    const parentName = block.parent_category || "默认";
    const parent = dateGroup?.parentCategories.find((category) => category.name === parentName);
    const categories = getBlockEdgeOrder(parent, block.id, edge);
    if (!categories) {
      syncStatus.value = "synced";
      return;
    }
    originalSequences = blocks.value.filter((item) => item.schedule_date === block.schedule_date)
      .map((item) => ({ item, sequence: item.sequence }));
    await persistDateVisualOrder(block.schedule_date, parentName, categories);
    syncStatus.value = "synced";
    showToastNotification(edge === "top" ? "已移到最顶端" : "已移到最底部", "success");
  } catch (error) {
    originalSequences.forEach(({ item, sequence }) => { item.sequence = sequence; });
    syncStatus.value = "error";
    console.error("置顶/置底待办失败", error);
    showToastNotification("移动失败，请重试", "error");
  } finally {
    movingBlockEdgeId.value = null;
  }
}

// 改变日程块所属的分类
async function changeBlockCategory(block, targetParent, targetSub) {
  block.parent_category = String(targetParent || "默认").trim();
  block.category = String(targetSub || "常规").trim();
  showChangeCategoryPopover.value = null;
  customCategoryInput.value = "";

  syncStatus.value = "saving";
  try {
    await updateDocScheduleBlock(props.sessionToken, block.id, {
      schedule_date: block.schedule_date,
      block_type: block.block_type,
      content: block.content,
      completed: block.completed,
      parent_category: block.parent_category,
      category: block.category,
      todo_time: block.todo_time || null,
      sequence: block.sequence
    });
    syncStatus.value = "synced";
    nextTick(() => {
      focusBlock(block.id);
    });
  } catch (error) {
    syncStatus.value = "error";
    console.error("移动分类失败", error);
  }
}

function findEmptyDefaultBlocks(dateStr, parentCatName = "默认") {
  return blocks.value.filter((block) =>
    block.schedule_date === dateStr
    && (block.parent_category || "默认") === parentCatName
    && (block.category || "常规") === "常规"
    && (block.block_type === "text" || ((block.record_type || "daily") === "daily" && block.block_type === "todo"))
    && isEmptyScheduleRow(block)
  );
}

// 快速在当天内创建新分类
async function createCategoryForDate(dateStr, parentCatName) {
  const popoverKey = `${dateStr}_${parentCatName}`;
  const catName = String(newCategoryInput.value || "").trim();
  if (!catName) return;

  showAddCategoryPopover.value[popoverKey] = false;
  newCategoryInput.value = "";

  const newId = generateUUID();

  // 记录常规占位行，等子分类创建成功后再清理。
  const emptyDefaultBlocks = findEmptyDefaultBlocks(dateStr, parentCatName);
  const sameDayBlocks = blocks.value.filter((b) => b.schedule_date === dateStr);
  const maxSeq = sameDayBlocks.reduce((max, b) => Math.max(max, b.sequence), 0);

  const record = getRecordMetadata(dateStr);
  const newBlock = {
    id: newId,
    schedule_date: dateStr,
    ...record,
    block_type: record.record_type === "daily" ? "todo" : "text",
    content: "",
    completed: false,
    parent_category: parentCatName,
    category: catName,
    sequence: maxSeq + 1000
  };

  blocks.value.push(newBlock);
  syncStatus.value = "saving";
  try {
    await createDocScheduleBlock(props.sessionToken, newBlock);
    const emptyIds = new Set(emptyDefaultBlocks.map((block) => block.id));
    await Promise.all(findEmptyDefaultBlocks(dateStr, parentCatName)
      .filter((block) => emptyIds.has(block.id))
      .map(async (block) => {
        await deleteDocScheduleBlock(props.sessionToken, block.id);
        blocks.value = blocks.value.filter((item) => item.id !== block.id);
      }));
    syncStatus.value = "synced";
  } catch (error) {
    syncStatus.value = "error";
    console.error("创建分类或清理占位行失败", error);
  }
  focusBlock(newId);
}

// 快速在大分类下直接创建新行（归属于常规分类）
async function createDirectBlockForParent(dateStr, parentCatName, blockType = "todo") {
  const newId = generateUUID();
  const sameDayBlocks = blocks.value.filter((b) => b.schedule_date === dateStr);
  const maxSeq = sameDayBlocks.reduce((max, b) => Math.max(max, b.sequence), 0);

  const newBlock = {
    id: newId,
    schedule_date: dateStr,
    ...getRecordMetadata(dateStr),
    block_type: blockType,
    content: "",
    completed: false,
    parent_category: parentCatName,
    category: "常规",
    sequence: maxSeq + 1000
  };

  blocks.value.push(newBlock);
  syncStatus.value = "saving";
  try {
    await createDocScheduleBlock(props.sessionToken, newBlock);
    syncStatus.value = "synced";
  } catch (error) {
    syncStatus.value = "error";
    console.error("创建大分类直属新行失败", error);
  }

  focusBlock(newId);
}

const editingCategoryKey = ref(null);
const editingCategoryValue = ref("");
const categoryInputRef = ref(null);

function startEditCategory(dateStr, parentCatName, catName, event) {
  event.stopPropagation();
  editingCategoryKey.value = `${dateStr}_${parentCatName}_${catName}`;
  editingCategoryValue.value = catName;
  nextTick(() => {
    const input = document.getElementById(`sub-cat-input-${dateStr}-${parentCatName}-${catName}`);
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });
}

async function saveCategoryRename(dateStr, parentCatName, oldCatName) {
  const oldKey = `${dateStr}_${parentCatName}_${oldCatName}`;
  if (editingCategoryKey.value !== oldKey) return;

  editingCategoryKey.value = null;
  const newVal = editingCategoryValue.value.trim();

  if (!newVal || newVal === oldCatName) {
    return;
  }

  if (supportsCategoryStatus(dateStr)) return mutateReportCategory({ schedule_date: dateStr, parent_category: parentCatName, category: oldCatName, action: "rename", target_category: newVal });

  const targetBlocks = blocks.value.filter(
    (b) =>
      b.schedule_date === dateStr &&
      (b.parent_category || "默认") === parentCatName &&
      (b.category || "常规") === oldCatName
  );

  targetBlocks.forEach((b) => {
    b.category = newVal;
  });

  syncStatus.value = "saving";
  try {
    const promises = targetBlocks.map((b) =>
      updateDocScheduleBlock(props.sessionToken, b.id, {
        schedule_date: b.schedule_date,
        block_type: b.block_type,
        content: b.content,
        completed: b.completed,
        parent_category: b.parent_category || "默认",
        category: newVal,
        todo_time: b.todo_time || null,
        sequence: b.sequence
      })
    );
    await Promise.all(promises);
    syncStatus.value = "synced";
  } catch (error) {
    syncStatus.value = "error";
    console.error("更新分类名称失败", error);
  }
}

// 分类折叠
function toggleCollapseCategory(dateStr, parentCatName, catName) {
  const key = `${dateStr}_${parentCatName}_${catName}`;
  if (collapsedCategories.value.has(key)) {
    collapsedCategories.value.delete(key);
  } else {
    collapsedCategories.value.add(key);
  }
  if (dateStr === "2099-12-31") {
    const privateCats = Array.from(collapsedCategories.value).filter((k) => k.startsWith("2099-12-31_"));
    setScopedStorageItem("ma_private_collapsed_categories", props.storageScope, JSON.stringify(privateCats));
  } else if (isWeeklyReportDate(dateStr)) {
    const weeklyCats = Array.from(collapsedCategories.value).filter((key) => key.startsWith(`${dateStr}_`));
    setScopedStorageItem(getWeeklyReportStorageKey("collapsed_categories"), props.storageScope, JSON.stringify(weeklyCats));
  }
  nextTick(() => {
    adjustAllHeights();
  });
}

// 自定义调整分类顺序
async function moveCategory(group, parentCatName, category, direction) {
  const pCat = group.parentCategories.find((pc) => pc.name === parentCatName);
  if (!pCat) return;
  const orderedCategories = pCat.categories.map((item) => ({
    ...item,
    blocks: [...item.blocks].sort((a, b) => a.sequence - b.sequence)
  }));
  const currentIdx = orderedCategories.findIndex((item) => item.key === category.key);
  if (currentIdx === -1) return;

  const targetIdx = direction === "up" ? currentIdx - 1 : currentIdx + 1;
  if (targetIdx < 0 || targetIdx >= orderedCategories.length) return;

  [orderedCategories[currentIdx], orderedCategories[targetIdx]] = [orderedCategories[targetIdx], orderedCategories[currentIdx]];

  syncStatus.value = "saving";
  try {
    await persistDateVisualOrder(group.date, parentCatName, orderedCategories);
    syncStatus.value = "synced";
  } catch (error) {
    syncStatus.value = "error";
    console.error("调整分类顺序失败", error);
  }
}

function getMoveCategoryPopoverKey(dateStr, parentCatName, categoryName) {
  return `${dateStr}::${parentCatName}::${categoryName}`;
}

function getMovableParentCategories(group, sourceParentName) {
  return group.parentCategories
    .map((parentCategory) => parentCategory.name)
    .filter((parentName) => parentName !== sourceParentName);
}

// 将完整子分类移动到同一日期/周期内的其他大分类，禁止跨日期移动。
async function moveSubcategoryToParent(group, sourceParentName, categoryName, targetParentName) {
  if (!group?.date || !sourceParentName || !categoryName || !targetParentName || sourceParentName === targetParentName) {
    return;
  }

  const dateStr = group.date;
  if (supportsCategoryStatus(dateStr)) {
    await mutateReportCategory({ schedule_date: dateStr, parent_category: sourceParentName, category: categoryName, action: "move", target_parent: targetParentName });
    showMoveCategoryPopover.value = null;
    return;
  }
  const moveKey = getMoveCategoryPopoverKey(dateStr, sourceParentName, categoryName);
  if (movingSubcategoryKey.value === moveKey) return;
  const targetBlocks = blocks.value.filter(
    (block) =>
      block.schedule_date === dateStr &&
      (block.parent_category || "默认") === sourceParentName &&
      (block.category || "常规") === categoryName
  );
  if (targetBlocks.length === 0) return;

  const maxSequence = blocks.value
    .filter((block) => block.schedule_date === dateStr)
    .reduce((max, block) => Math.max(max, Number(block.sequence) || 0), 0);
  const originals = targetBlocks.map((block) => ({
    block,
    parentCategory: block.parent_category,
    sequence: block.sequence
  }));

  targetBlocks.forEach((block, index) => {
    block.parent_category = targetParentName;
    block.sequence = maxSequence + (index + 1) * 1000;
  });

  movingSubcategoryKey.value = moveKey;
  syncStatus.value = "saving";
  try {
    await Promise.all(targetBlocks.map((block) => updateDocScheduleBlock(props.sessionToken, block.id, {
      schedule_date: dateStr,
      block_type: block.block_type,
      content: block.content,
      completed: block.completed,
      parent_category: targetParentName,
      category: categoryName,
      todo_time: block.todo_time || null,
      sequence: block.sequence
    })));
    showMoveCategoryPopover.value = null;
    syncStatus.value = "synced";
    showToastNotification(`已将「${categoryName}」移至「${targetParentName}」`, "success");
  } catch (error) {
    originals.forEach(({ block, parentCategory, sequence }) => {
      block.parent_category = parentCategory;
      block.sequence = sequence;
    });
    syncStatus.value = "error";
    console.error("移动子分类失败", error);
    showToastNotification("移动子分类失败，请重试", "error");
  } finally {
    movingSubcategoryKey.value = null;
  }
}

// 日期折叠
function toggleCollapseDate(dateStr) {
  if (collapsedDates.value.has(dateStr)) {
    collapsedDates.value.delete(dateStr);
  } else {
    collapsedDates.value.add(dateStr);
  }
  if (dateStr === "2099-12-31") {
    const isCollapsed = collapsedDates.value.has("2099-12-31");
    setScopedStorageItem("ma_private_card_collapsed", props.storageScope, isCollapsed ? "true" : "false");
  } else if (isWeeklyReportDate(dateStr)) {
    const isCollapsed = collapsedDates.value.has(dateStr);
    setScopedStorageItem(getWeeklyReportStorageKey("card_collapsed"), props.storageScope, isCollapsed ? "true" : "false");
  }
  nextTick(() => {
    adjustAllHeights();
  });
}

// 手机顶栏在概览和正文间往返，不改变日期顺序、折叠状态或编辑焦点。
const recordFlowRef = ref(null);
const readingRecords = ref(false);
let navigationScrollTop = 0;
const mobileRecordShortcut = computed(() => {
  if (activeDocScheduleTab.value !== "records" || !visibleGroupedBlocks.value.length) return null;
  const label = readingRecords.value ? "返回导航" : "跳到记录";
  return {
    key: "doc-schedule", label, accessibleLabel: label,
    icon: readingRecords.value ? ArrowUpToLine : ArrowDownToLine,
    pageAction: "toggleRecordJump"
  };
});

function syncRecordShortcut() {
  const workspace = workspaceRef.value;
  if (!workspace || activeDocScheduleTab.value !== "records") return;
  const flow = recordFlowRef.value;
  if (!flow) return;
  // 仅有少量记录时，滚动到底也可能无法将记录区完全置顶。
  const atEnd = workspace.scrollTop > 0 && workspace.scrollTop + workspace.clientHeight >= workspace.scrollHeight - 1;
  readingRecords.value = atEnd || flow.getBoundingClientRect().top <= workspace.getBoundingClientRect().top + 12;
  if (!readingRecords.value) navigationScrollTop = 0;
}

function jumpToRecord(container) {
  const workspace = workspaceRef.value;
  if (!workspace || !container) return;
  // 新周报会自动生成一个空白输入框。优先定位有内容的可见行，尊重手动折叠状态。
  const fields = Array.from(container.querySelectorAll(".daily-report-row-content textarea"));
  const firstRow = fields.find(field => field.value.trim() && field.getClientRects().length)
    ?? fields.find(field => field.getClientRects().length);
  const paper = firstRow?.closest(".date-paper") ?? container;
  const paperTop = paper.getBoundingClientRect().top;
  // 能放下就连日期、分类一起看，矮横屏优先让首条正文进入视口。
  const rowTop = firstRow?.getBoundingClientRect().top ?? paperTop;
  const top = Math.max(paperTop - 6, rowTop - Math.max(12, workspace.clientHeight - 100));
  if (!readingRecords.value) navigationScrollTop = workspace.scrollTop;
  workspace.scrollTop += top - workspace.getBoundingClientRect().top;
  syncRecordShortcut();
}

function toggleRecordJump() {
  const workspace = workspaceRef.value;
  if (!workspace || !mobileRecordShortcut.value) return;
  if (readingRecords.value) {
    workspace.scrollTop = navigationScrollTop;
    syncRecordShortcut();
    return;
  }
  jumpToRecord(workspace.querySelector(".report-dates"));
}

defineExpose({ mobileRecordShortcut, toggleRecordJump });

// 锚点滚动
function scrollToDate(dateStr) {
  const el = document.getElementById(`date-section-${dateStr}`);
  if (el && mobileViewport.active.value && activeDocScheduleTab.value === "records") {
    jumpToRecord(el);
  } else if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

// 快捷跳转至指定日期（并兼容分页动态追加）
async function jumpToDate(dateStr) {
  activeDocScheduleTab.value = "records";

  const el = document.getElementById(`date-section-${dateStr}`);
  if (el) {
    nextTick(() => {
      scrollToDate(dateStr);
    });
    return;
  }

  try {
    const res = await getDocScheduleBlocks(props.sessionToken, dateStr, dateStr);
    const existingBlocks = res.items || [];
    if (existingBlocks.length > 0) {
      const existingIds = new Set(blocks.value.map((b) => b.id));
      blocks.value = [
        ...blocks.value,
        ...existingBlocks.filter((b) => !existingIds.has(b.id))
      ];

      nextTick(() => {
        scrollToDate(dateStr);
        const sorted = existingBlocks.sort((a, b) => a.sequence - b.sequence);
        if (sorted[0]) {
          focusBlock(sorted[0].id);
        }
      });
    } else {
      showToastNotification("未找到该日期的日报记录", "error");
    }
  } catch (err) {
    console.error("加载跳转日期失败", err);
    showToastNotification("加载历史日报记录失败", "error");
  }
}

// 添加日期
async function handleAddDate() {
  if (!newDateInput.value) return;
  const dateStr = newDateInput.value;

  if (dateStr === "2099-12-31") {
    showToastNotification("该日期为系统预留日期，无法手动添加", "error");
    newDateInput.value = "";
    showAddDatePopover.value = false;
    return;
  }

  let existingBlocks = blocks.value.filter((b) => b.schedule_date === dateStr);
  if (existingBlocks.length === 0) {
    try {
      const existingRes = await getDocScheduleBlocks(props.sessionToken, dateStr, dateStr);
      existingBlocks = existingRes.items || [];
      if (existingBlocks.length > 0) {
        const existingIds = new Set(blocks.value.map((b) => b.id));
        blocks.value = [
          ...blocks.value,
          ...existingBlocks.filter((b) => !existingIds.has(b.id))
        ];
      }
    } catch (error) {
      console.error("检查已存在日期失败", error);
    }
  }

  if (existingBlocks.length > 0) {
    showAddDatePopover.value = false;
    scrollToDate(dateStr);
    const firstBlock = blocks.value
      .filter((b) => b.schedule_date === dateStr)
      .sort((a, b) => a.sequence - b.sequence)[0];
    if (firstBlock) {
      focusBlock(firstBlock.id);
    }
    return;
  }

  loading.value = true;
  showAddDatePopover.value = false;

  try {
    await createInitialBlock(dateStr);
    const nextTotalDates = schedulePagination.value.totalDates + 1;
    const nextTotalPages = Math.max(1, Math.ceil(nextTotalDates / schedulePagination.value.pageSize));
    schedulePagination.value = {
      ...schedulePagination.value,
      totalDates: nextTotalDates,
      totalPages: nextTotalPages,
      hasPrevPage: schedulePagination.value.page > 1,
      hasNextPage: schedulePagination.value.page < nextTotalPages
    };
    newDateInput.value = "";
  } catch (error) {
    console.error("创建新日期分区失败", error);
  } finally {
    loading.value = false;
    nextTick(() => {
      const firstBlock = blocks.value.find((b) => b.schedule_date === dateStr);
      if (firstBlock) {
        focusBlock(firstBlock.id);
      }
    });
  }
}

// 大分类折叠
function toggleCollapseParentCategory(dateStr, parentCatName) {
  const key = `${dateStr}_${parentCatName}`;
  if (collapsedParentCategories.value.has(key)) {
    collapsedParentCategories.value.delete(key);
  } else {
    collapsedParentCategories.value.add(key);
  }
  if (dateStr === "2099-12-31") {
    const privateParentCats = Array.from(collapsedParentCategories.value).filter((k) => k.startsWith("2099-12-31_"));
    setScopedStorageItem("ma_private_collapsed_parent_categories", props.storageScope, JSON.stringify(privateParentCats));
  } else if (isWeeklyReportDate(dateStr)) {
    const weeklyParentCats = Array.from(collapsedParentCategories.value).filter((key) => key.startsWith(`${dateStr}_`));
    setScopedStorageItem(getWeeklyReportStorageKey("collapsed_parent_categories"), props.storageScope, JSON.stringify(weeklyParentCats));
  }
  nextTick(() => {
    adjustAllHeights();
  });
}

// 自定义调整大分类顺序
async function moveParentCategory(group, parentCatName, direction) {
  const pCats = group.parentCategories;
  const currentIdx = pCats.findIndex((c) => c.name === parentCatName);

  if (direction === "up" && currentIdx > 0) {
    const prevPCat = pCats[currentIdx - 1];
    await swapParentCategories(group.date, parentCatName, prevPCat.name);
  } else if (direction === "down" && currentIdx < pCats.length - 1) {
    const nextPCat = pCats[currentIdx + 1];
    await swapParentCategories(group.date, parentCatName, nextPCat.name);
  }
}

async function swapParentCategories(dateStr, pCatNameA, pCatNameB) {
  const blocksA = blocks.value.filter(
    (b) => b.schedule_date === dateStr && (b.parent_category || "默认") === pCatNameA
  );
  const blocksB = blocks.value.filter(
    (b) => b.schedule_date === dateStr && (b.parent_category || "默认") === pCatNameB
  );

  if (blocksA.length === 0 || blocksB.length === 0) return;

  const allSequences = [...blocksA, ...blocksB].map((b) => b.sequence).sort((x, y) => x - y);
  const sortedA = [...blocksA].sort((x, y) => x.sequence - y.sequence);
  const sortedB = [...blocksB].sort((x, y) => x.sequence - y.sequence);

  const minA = Math.min(...blocksA.map((b) => b.sequence));
  const minB = Math.min(...blocksB.map((b) => b.sequence));
  const isAPrecedesB = minA < minB;

  const payload = [];

  if (isAPrecedesB) {
    for (let i = 0; i < sortedB.length; i++) {
      sortedB[i].sequence = allSequences[i];
      payload.push({ id: sortedB[i].id, sequence: sortedB[i].sequence, schedule_date: dateStr });
    }
    for (let i = 0; i < sortedA.length; i++) {
      sortedA[i].sequence = allSequences[sortedB.length + i];
      payload.push({ id: sortedA[i].id, sequence: sortedA[i].sequence, schedule_date: dateStr });
    }
  } else {
    for (let i = 0; i < sortedA.length; i++) {
      sortedA[i].sequence = allSequences[i];
      payload.push({ id: sortedA[i].id, sequence: sortedA[i].sequence, schedule_date: dateStr });
    }
    for (let i = 0; i < sortedB.length; i++) {
      sortedB[i].sequence = allSequences[sortedA.length + i];
      payload.push({ id: sortedB[i].id, sequence: sortedB[i].sequence, schedule_date: dateStr });
    }
  }

  syncStatus.value = "saving";
  try {
    await reorderDocScheduleBlocks(props.sessionToken, payload);
    syncStatus.value = "synced";
  } catch (error) {
    syncStatus.value = "error";
    console.error("调整大分类顺序失败", error);
  }
}

// 大分类就地重命名
const editingParentCategoryKey = ref(null);
const editingParentCategoryValue = ref("");
const parentCategoryInputRef = ref(null);

function startEditParentCategory(dateStr, parentCatName, event) {
  event.stopPropagation();
  editingParentCategoryKey.value = `${dateStr}_${parentCatName}`;
  editingParentCategoryValue.value = parentCatName;
  nextTick(() => {
    const input = document.getElementById(`parent-cat-input-${dateStr}-${parentCatName}`);
    if (input) {
      input.focus();
      input.select();
    }
  });
}

async function saveParentCategoryRename(dateStr, oldParentCatName) {
  const oldKey = `${dateStr}_${oldParentCatName}`;
  if (editingParentCategoryKey.value !== oldKey) return;

  editingParentCategoryKey.value = null;
  const newVal = editingParentCategoryValue.value.trim();

  if (!newVal || newVal === oldParentCatName) {
    return;
  }

  if (supportsCategoryStatus(dateStr)) return mutateReportCategory({ schedule_date: dateStr, parent_category: oldParentCatName, action: "rename_parent", target_parent: newVal });

  const targetBlocks = blocks.value.filter(
    (b) => b.schedule_date === dateStr && (b.parent_category || "默认") === oldParentCatName
  );

  targetBlocks.forEach((b) => {
    b.parent_category = newVal;
  });

  syncStatus.value = "saving";
  try {
    const promises = targetBlocks.map((b) =>
      updateDocScheduleBlock(props.sessionToken, b.id, {
        schedule_date: b.schedule_date,
        block_type: b.block_type,
        content: b.content,
        completed: b.completed,
        parent_category: newVal,
        category: b.category || "常规",
        todo_time: b.todo_time || null,
        sequence: b.sequence
      })
    );
    await Promise.all(promises);
    syncStatus.value = "synced";
  } catch (error) {
    syncStatus.value = "error";
    console.error("重命名大分类失败", error);
  }
}

// 快速在当天内创建新大分类
async function createParentCategoryForDate(dateStr) {
  const parentCatName = String(newParentCategoryInput.value || "").trim();
  if (!parentCatName) return;

  showAddParentCategoryPopover.value[dateStr] = false;
  newParentCategoryInput.value = "";

  const newId = generateUUID();
  const sameDayBlocks = blocks.value.filter((b) => b.schedule_date === dateStr);
  const maxSeq = sameDayBlocks.reduce((max, b) => Math.max(max, b.sequence), 0);

  const record = getRecordMetadata(dateStr);
  const newBlock = {
    id: newId,
    schedule_date: dateStr,
    ...record,
    block_type: record.record_type === "daily" ? "todo" : "text",
    content: "",
    completed: false,
    parent_category: parentCatName,
    category: "常规",
    sequence: maxSeq + 1000
  };

  blocks.value.push(newBlock);
  syncStatus.value = "saving";
  try {
    await createDocScheduleBlock(props.sessionToken, newBlock);
    syncStatus.value = "synced";
  } catch (error) {
    syncStatus.value = "error";
    console.error("创建大分类空白行失败", error);
  }
  focusBlock(newId);
}

// 获取某天已存在的大分类-子分类对
function getExistCategoryPairs(dateStr, items = blocks.value) {
  const dayBlocks = items.filter((b) => b.schedule_date === dateStr);
  const pairs = new Set();
  dayBlocks.forEach((b) => {
    const p = b.parent_category || "默认";
    const c = b.category || "常规";
    pairs.add(JSON.stringify([p, c]));
  });
  return Array.from(pairs).sort().map((pair) => {
    const [p, c] = JSON.parse(pair);
    return { parent: p, sub: c };
  });
}

// 斜杠分隔移动分类
async function handleCustomCategoryMove(block) {
  const text = customCategoryInput.value.trim();
  if (!text) return;

  let p = "默认";
  let c = text;
  if (text.includes("/")) {
    const parts = text.split("/");
    p = parts[0].trim() || "默认";
    c = parts[1].trim() || "常规";
  }
  await changeBlockCategory(block, p, c);
}

// 判断某一天日报内容是否全为空
function isDailyReportEmpty(group) {
  if (!group || !group.date) return true;
  const dayBlocks = blocks.value.filter((b) => b.schedule_date === group.date);
  if (dayBlocks.length === 0) return true;
  return dayBlocks.every((b) => !(b.content || "").trim());
}

// 删除一整天日报
async function removeDailyReport(dateStr) {
  const confirmDelete = await showConfirm(
    "删除当天日报",
    `确定要删除 ${formatGroupDate(dateStr)} 的日报记录吗？此操作无法撤销。`
  );
  if (!confirmDelete) return;

  const targetBlocks = blocks.value.filter((b) => b.schedule_date === dateStr);
  const targetIds = targetBlocks.map((b) => b.id);

  targetIds.forEach((id) => {
    if (pendingTimers.has(id)) {
      clearTimeout(pendingTimers.get(id));
      pendingTimers.delete(id);
    }
  });

  blocks.value = blocks.value.filter((b) => !targetIds.includes(b.id));

  if (editableDates.value && typeof editableDates.value.delete === "function") {
    editableDates.value.delete(dateStr);
  }

  syncStatus.value = "saving";
  try {
    const promises = targetIds.map((id) => deleteDocScheduleBlock(props.sessionToken, id));
    await Promise.all(promises);

    await loadBlocks(schedulePage.value);

    syncStatus.value = "synced";
  } catch (error) {
    console.error("删除当天日报失败", error);
    syncStatus.value = "error";
  }
}

// 删除大分类
async function removeParentCategory(dateStr, parentCatName) {
  const targetBlocks = blocks.value.filter(
    (b) => b.schedule_date === dateStr && (b.parent_category || "默认") === parentCatName
  );

  const confirmDelete = await showConfirm(
    "删除大分类",
    `确定要删除大分类 "${parentCatName}" 及其下的所有任务吗？此操作无法撤销。`
  );
  if (!confirmDelete) return;

  if (supportsCategoryStatus(dateStr)) return mutateReportCategory({ schedule_date: dateStr, parent_category: parentCatName, action: "remove_parent" });

  const targetIds = targetBlocks.map((b) => b.id);

  targetIds.forEach((id) => {
    if (pendingTimers.has(id)) {
      clearTimeout(pendingTimers.get(id));
      pendingTimers.delete(id);
    }
  });

  blocks.value = blocks.value.filter((b) => !targetIds.includes(b.id));

  const remainingDayBlocks = blocks.value.filter((b) => b.schedule_date === dateStr);
  if (remainingDayBlocks.length === 0 && isProtectedWorkspaceDate(dateStr)) {
    await createInitialBlock(dateStr);
  }

  syncStatus.value = "saving";
  try {
    const promises = targetIds.map((id) => deleteDocScheduleBlock(props.sessionToken, id));
    await Promise.all(promises);
    if (pendingTimers.size === 0 && syncStatus.value === "saving") {
      syncStatus.value = "synced";
    }
  } catch (error) {
    console.error("删除大分类失败", error);
    syncStatus.value = "error";
  }
}

// 删除子分类
async function removeCategory(dateStr, parentCatName, catName) {
  const targetBlocks = blocks.value.filter(
    (b) =>
      b.schedule_date === dateStr &&
      (b.parent_category || "默认") === parentCatName &&
      (b.category || "常规") === catName
  );

  if (!targetBlocks.length) return;
  const skipConfirmation = activeDocScheduleTab.value === "records" && targetBlocks.every(isEmptyScheduleRow)
    && !hasScheduleCategoryDetails(dateStr, parentCatName, catName);
  if (!skipConfirmation && !await showConfirm(
    "删除子分类",
    `确定要删除子分类 "${catName}" 及其下的所有任务吗？此操作无法撤销。`
  )) return;

  if (supportsCategoryStatus(dateStr)) return mutateReportCategory({ schedule_date: dateStr, parent_category: parentCatName, category: catName, action: "remove" });

  const targetIds = targetBlocks.map((b) => b.id);

  targetIds.forEach((id) => {
    if (pendingTimers.has(id)) {
      clearTimeout(pendingTimers.get(id));
      pendingTimers.delete(id);
    }
  });

  blocks.value = blocks.value.filter((b) => !targetIds.includes(b.id));

  const remainingDayBlocks = blocks.value.filter((b) => b.schedule_date === dateStr);
  if (remainingDayBlocks.length === 0 && isProtectedWorkspaceDate(dateStr)) {
    await createInitialBlock(dateStr);
  }

  syncStatus.value = "saving";
  try {
    const promises = targetIds.map((id) => deleteDocScheduleBlock(props.sessionToken, id));
    await Promise.all(promises);
    if (pendingTimers.size === 0 && syncStatus.value === "saving") {
      syncStatus.value = "synced";
    }
  } catch (error) {
    console.error("删除子分类失败", error);
    syncStatus.value = "error";
  }
}

// 在大分类下直接创建块
function toChineseNum(num) {
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
  if (num <= 10) return digits[num];
  if (num < 20) return "十" + (num % 10 === 0 ? "" : digits[num % 10]);
  if (num < 100) {
    const ten = Math.floor(num / 10);
    const unit = num % 10;
    return digits[ten] + "十" + (unit === 0 ? "" : digits[unit]);
  }
  return num.toString();
}

function generateRichCopyText(group) {
  group = attachCategoryMeta([group], categoryMeta.items())[0];
  const dateStr = group.date;
  const formattedDate = dateStr.replace(/-/g, "/");
  const dateObj = new Date(`${dateStr}T00:00:00`);
  const weekDayStr = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][dateObj.getDay()];

  // ================= 纯文本生成 =================
  let plain = `${formattedDate} ${weekDayStr}\n今日内容：\n需求名/系统\n内容\n`;

  // ================= HTML 富文本生成 =================
  let html = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; color: #1e293b; background-color: #ffffff; padding: 12px; border-radius: 8px; max-width: 750px;">`;
  html += `<h2 style="font-size: 20px; font-weight: bold; margin-bottom: 8px; color: #0f172a; font-family: inherit;">${formattedDate} ${weekDayStr}</h2>`;
  html += `<p style="font-size: 16px; font-weight: normal; margin-bottom: 12px; color: #475569; font-family: inherit;">今日内容：</p>`;

  // 钉钉粘贴会弱化百分比列宽，使用固定表格宽度和窄左列保证“需求名/系统”列不会被重新均分撑大。
  html += `<table width="750" border="1" cellspacing="0" cellpadding="0" style="border-collapse: collapse; width: 750px; border: 1px solid #cbd5e1; font-size: 15px; text-align: left; font-family: inherit; table-layout: fixed; background-color: #ffffff;">`;
  html += `<colgroup>`;
  html += `  <col width="120" style="width: 120px;" />`;
  html += `  <col width="630" style="width: 630px;" />`;
  html += `</colgroup>`;
  html += `<thead>`;
  html += `  <tr style="background-color: #f1f5f9;">`;
  html += `    <th width="120" style="border: 1px solid #cbd5e1; padding: 8px 10px; font-weight: bold; color: #334155; font-family: inherit; text-align: center; background-color: #f1f5f9; width: 120px;">需求名/系统</th>`;
  html += `    <th width="630" style="border: 1px solid #cbd5e1; padding: 8px 10px; font-weight: bold; color: #334155; font-family: inherit; text-align: center; background-color: #f1f5f9; width: 630px;">内容</th>`;
  html += `  </tr>`;
  html += `</thead>`;
  html += `<tbody>`;

  group.parentCategories.forEach((pCat) => {
    const hasBlocks = pCat.categories.some(c => c.blocks.length > 0);
    if (!hasBlocks) return;

    let plainParent = "";
    let parentDisplayName = "";

    if (pCat.name !== "默认") {
      parentDisplayName = pCat.name;
      plainParent += `${parentDisplayName}\n`;
    }

    let htmlContent = "";
    let subIndex = 1;

    pCat.categories.forEach((cat) => {
      if (cat.blocks.length === 0) return;

      // 纯文本子分类
      const meta = getCategoryMeta(group.date, pCat.name, cat.name);
      if (cat.name !== "常规" || meta?.stage) {
        const chSubNum = toChineseNum(subIndex);
        const subDisplayName = `${chSubNum}、${categoryTitle(cat.name, meta)}`;
        subIndex++;

        plainParent += `${subDisplayName}\n`;
        // HTML 子分类 (小药丸底色胶囊)
        htmlContent += `<div style="margin-top: 10px; margin-bottom: 6px;"><span style="font-size: 12px; font-weight: bold; color: #475569; background-color: #f8fafc; padding: 2px 8px; border-radius: 6px; border: 1px solid #e2e8f0; display: inline-block;">${escapeReportHtml(subDisplayName)}</span></div>`;
      }

      let todoIndex = 0;
      cat.blocks.forEach((block) => {
        let content = block.content.trim();
        if (!content) return;

        if (block.block_type === "todo") {
          todoIndex++;
        }

        let prefix = "";
        let prefixHtml = "";
        let textStyle = "color: #334155;";

        if (block.block_type === "todo") {
          prefix = block.completed ? "☑ " : "☐ ";
        }

        const hasNumberPrefix = /^[0-9a-zA-Z一二三四五六七八九十]+[、\.\s]/.test(content);
        if (block.block_type === "todo" && !hasNumberPrefix) {
          content = `${todoIndex}、${content}`;
        }

        plainParent += `${prefix}${content}\n`;

        if (block.block_type === "todo") {
          if (block.completed) {
            // 在富文本中放弃 <input type="checkbox"> 以免粘贴后失效，改用 ✅ (已完成状态带删除线)
            prefixHtml = `<span style="color: #10b981; margin-right: 6px; font-weight: bold;">✅</span>`;
            textStyle = "color: #94a3b8; text-decoration: line-through;";
          } else {
            // 未完成状态使用 ⬜
            prefixHtml = `<span style="color: #cbd5e1; margin-right: 6px; font-weight: bold;">⬜</span>`;
            textStyle = "color: #334155;";
          }
        } else {
          if (!hasNumberPrefix) {
            prefixHtml = `<span style="color: #94a3b8; margin-right: 8px; font-weight: bold;">•</span>`;
          }
        }

        // 用兼容性极强的 CSS 悬挂缩进（Hanging Indent）取代脆弱的 flex 布局，防止微信/飞书/Word 等粘贴错行
        let lineStyle = "font-size: 14px; line-height: 1.5; margin-bottom: 5px; color: #334155;";
        if (prefixHtml) {
          const indent = block.block_type === "todo" ? "20px" : "15px";
          lineStyle += ` padding-left: ${indent}; text-indent: -${indent};`;
        }

        htmlContent += `<div style="${lineStyle}">${prefixHtml}<span style="${textStyle}">${content}</span></div>`;
      });
    });

    plain += plainParent;

    // HTML 表格行渲染
    html += `<tr>`;
    html += `  <td width="120" style="border: 1px solid #cbd5e1; padding: 8px 10px; vertical-align: top; font-weight: bold; color: #1e293b; font-family: inherit; text-align: left; width: 120px; word-break: break-all; background-color: #f8fafc;">${parentDisplayName}</td>`;
    html += `  <td width="630" style="border: 1px solid #cbd5e1; padding: 8px 10px; vertical-align: top; font-family: inherit; width: 630px; background-color: #ffffff;">${htmlContent}</td>`;
    html += `</tr>`;
  });

  html += `</tbody></table></div>`;

  return {
    plain: plain.trim(),
    html: html
  };
}


function fallbackCopyHTML(htmlText) {
  const container = document.createElement("div");
  container.innerHTML = htmlText;

  container.style.position = "absolute";
  container.style.left = "-999999px";
  container.style.top = "-999999px";
  container.style.userSelect = "text";
  container.style.backgroundColor = "#ffffff";
  container.style.color = "#1e293b";
  document.body.appendChild(container);

  const range = document.createRange();
  range.selectNodeContents(container);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);

  try {
    document.execCommand("copy");
  } catch (err) {
    console.error("Fallback 复制 HTML 失败", err);
  }

  selection.removeAllRanges();
  document.body.removeChild(container);
}

async function copyToClipboard(plainText, htmlText) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      const clipboardItem = new ClipboardItem({
        "text/plain": new Blob([plainText], { type: "text/plain" }),
        "text/html": new Blob([htmlText], { type: "text/html" })
      });
      await navigator.clipboard.write([clipboardItem]);
    } catch (err) {
      console.error("ClipboardItem 写入失败，尝试 fallback", err);
      fallbackCopyHTML(htmlText);
    }
  } else {
    fallbackCopyHTML(htmlText);
  }
}


async function handleCopyLogReport(group) {
  try {
    await flushPendingBlockWrites();
    await refreshCategoryMeta();
    const { plain, html } = generateRichCopyText(group);
    await copyToClipboard(plain, html);
    copiedLogDateStr.value = group.date;
    showToastNotification(`成功复制 ${group.date.replace(/-/g, "/")} 到钉钉日报！`, "success", "已复制高兼容富文本表格格式，可直接粘贴");
    setTimeout(() => {
      if (copiedLogDateStr.value === group.date) {
        copiedLogDateStr.value = null;
      }
    }, 2000);
  } catch (err) {
    console.error("复制失败", err);
    showToastNotification("复制到钉钉日报失败，请重试", "error");
  }
}

function getImportCategoryKey(parent, category) {
  return `${parent || "默认"}###${category || "常规"}`;
}

function isImportableSourceBlock(block) {
  return (
    String(block.content || "").trim() !== "" ||
    !!block.completed ||
    !!block.todo_time
  );
}

function buildImportCategoryGroups(sourceBlocks) {
  const groupMap = new Map();
  const sortedSourceBlocks = [...sourceBlocks]
    .filter((block) => {
      const parent = block.parent_category || "默认";
      const category = block.category || "常规";
      return isImportableSourceBlock(block) || parent !== "默认" || category !== "常规";
    })
    .sort((a, b) => a.sequence - b.sequence);

  for (const block of sortedSourceBlocks) {
    const parent = block.parent_category || "默认";
    const category = block.category || "常规";
    const key = getImportCategoryKey(parent, category);

    if (!groupMap.has(parent)) {
      groupMap.set(parent, {
        name: parent,
        categories: []
      });
    }

    const group = groupMap.get(parent);
    let categoryItem = group.categories.find((item) => item.key === key);
    if (!categoryItem) {
      categoryItem = {
        key,
        parent,
        name: category,
        blocks: []
      };
      group.categories.push(categoryItem);
    }
    categoryItem.blocks.push(block);
  }

  return Array.from(groupMap.values());
}

async function findRecentReportCategorySources(limit = HISTORY_IMPORT_SOURCE_LIMIT) {
  let page = 1;
  let maxPages = schedulePagination.value.totalPages || 1;
  const sources = [];

  while (page <= maxPages && sources.length < limit) {
    const res = await getDocScheduleBlocks(props.sessionToken, null, null, {
      page,
      pageSize: schedulePageSize.value
    });
    const pageItems = res.items || [];
    const pagePastDates = [...new Set(pageItems.map((b) => b.schedule_date))]
      .filter((d) => d < todayStr.value && d !== "2099-12-31")
      .sort((a, b) => b.localeCompare(a));

    for (const date of pagePastDates) {
      const sourceBlocks = pageItems.filter((b) => b.schedule_date === date);
      const groups = buildImportCategoryGroups(sourceBlocks);
      if (groups.length > 0) {
        sources.push({
          sourceDate: date,
          groups
        });
        if (sources.length >= limit) {
          break;
        }
      }
    }

    const pagination = res.pagination;
    if (!pagination?.hasNextPage) {
      break;
    }
    maxPages = pagination.totalPages || maxPages;
    page += 1;
  }

  return sources;
}

function selectImportCategorySource(source) {
  if (!source) return;
  importCategorySourceDate.value = source.sourceDate;
  importCategoryGroups.value = source.groups;
  selectedImportParentKeys.value = [];
  selectedImportCategoryKeys.value = [];
}

function isImportCategorySelected(key) {
  return selectedImportCategoryKeys.value.includes(key);
}

function toggleImportCategorySelection(key) {
  if (isImportCategorySelected(key)) {
    selectedImportCategoryKeys.value = selectedImportCategoryKeys.value.filter((item) => item !== key);
  } else {
    selectedImportCategoryKeys.value = [...selectedImportCategoryKeys.value, key];
  }
}

function isImportParentOnlySelected(group) {
  return selectedImportParentKeys.value.includes(getImportParentOnlyKey(group.name));
}

function toggleImportParentOnlySelection(group) {
  const key = getImportParentOnlyKey(group.name);
  if (isImportParentOnlySelected(group)) {
    selectedImportParentKeys.value = selectedImportParentKeys.value.filter((item) => item !== key);
  } else {
    selectedImportParentKeys.value = [...selectedImportParentKeys.value, key];
  }
}

function isImportParentFullySelected(group) {
  return group.categories.every((category) => isImportCategorySelected(category.key));
}

function toggleImportParentSelection(group) {
  const groupKeys = group.categories.map((category) => category.key);
  const currentKeys = new Set(selectedImportCategoryKeys.value);

  if (isImportParentFullySelected(group)) {
    groupKeys.forEach((key) => currentKeys.delete(key));
  } else {
    groupKeys.forEach((key) => currentKeys.add(key));
  }

  selectedImportCategoryKeys.value = Array.from(currentKeys);
}

function closeImportCategoryModal() {
  importCategoryModalVisible.value = false;
  importCategoryLoading.value = false;
  importCategorySourceOptions.value = [];
}

async function openLastReportCategoryImporter() {
  importCategoryModalVisible.value = true;
  importCategoryLoading.value = true;
  importCategorySourceDate.value = "";
  importCategorySourceOptions.value = [];
  importCategoryGroups.value = [];
  selectedImportParentKeys.value = [];
  selectedImportCategoryKeys.value = [];

  try {
    const sources = await findRecentReportCategorySources();
    if (sources.length === 0) {
      closeImportCategoryModal();
      showToastNotification("没有找到可导入分类的历史日报", "warning");
      return;
    }

    importCategorySourceOptions.value = sources;
    selectImportCategorySource(sources[0]);
  } catch (error) {
    console.error("加载历史日报分类失败", error);
    closeImportCategoryModal();
    showToastNotification("加载历史日报分类失败，请重试", "error");
  } finally {
    importCategoryLoading.value = false;
  }
}

async function importSelectedLastReportCategories() {
  const selectedKeys = new Set(selectedImportCategoryKeys.value);
  const selectedParentKeys = new Set(selectedImportParentKeys.value);
  const selectedCategories = [];
  const selectedCategoryTargetKeys = new Set();

  for (const group of importCategoryGroups.value) {
    if (selectedParentKeys.has(getImportParentOnlyKey(group.name))) {
      const parentOnlyKey = getImportCategoryKey(group.name, "常规");
      if (!selectedCategoryTargetKeys.has(parentOnlyKey)) {
        selectedCategoryTargetKeys.add(parentOnlyKey);
        selectedCategories.push({
          key: parentOnlyKey,
          parent: group.name,
          name: "常规"
        });
      }
    }

    for (const category of group.categories) {
      if (selectedKeys.has(category.key) && !selectedCategoryTargetKeys.has(category.key)) {
        selectedCategoryTargetKeys.add(category.key);
        selectedCategories.push(category);
      }
    }
  }

  if (selectedCategories.length === 0) {
    showToastNotification("请先选择要导入的分类", "warning");
    return;
  }

  const emptyDefaultBlocks = findEmptyDefaultBlocks(todayStr.value);
  if (emptyDefaultBlocks.length > 0) {
    const emptyIds = new Set(emptyDefaultBlocks.map((b) => b.id));
    blocks.value = blocks.value.filter((b) => !emptyIds.has(b.id));
    emptyDefaultBlocks.forEach(async (b) => {
      try {
        await deleteDocScheduleBlock(props.sessionToken, b.id);
      } catch (err) {
        console.error("导入分类时自动清理今日常规空行失败", err);
      }
    });
  }

  const todayBlocks = blocks.value.filter((b) => b.schedule_date === todayStr.value);
  let maxSeq = todayBlocks.reduce((max, b) => Math.max(max, b.sequence), 0);
  const todayCategoryKeys = new Set(
    todayBlocks.map((b) => getImportCategoryKey(b.parent_category || "默认", b.category || "常规"))
  );

  const newBlocks = [];
  for (const category of selectedCategories) {
    if (todayCategoryKeys.has(category.key)) {
      continue;
    }

    maxSeq += 1000;
    newBlocks.push({
      id: generateUUID(),
      schedule_date: todayStr.value,
      block_type: "todo",
      content: "",
      completed: false,
      parent_category: category.parent || "默认",
      category: category.name || "常规",
      todo_time: null,
      sequence: maxSeq
    });
    todayCategoryKeys.add(category.key);
  }

  if (newBlocks.length === 0) {
    showToastNotification("所选分类今天都已存在，无需重复导入", "info");
    return;
  }

  blocks.value.push(...newBlocks);
  collapsedDates.value.delete(todayStr.value);
  nextTick(() => {
    adjustAllHeights();
  });

  syncStatus.value = "saving";
  try {
    await Promise.all(newBlocks.map((b) => createDocScheduleBlock(props.sessionToken, b)));
    await inheritCategoryStages(importCategorySourceDate.value, newBlocks, todayBlocks);
    syncStatus.value = "synced";
    closeImportCategoryModal();
    showToastNotification(
      `已从 ${importCategorySourceDate.value.replace(/-/g, "/")} 创建 ${newBlocks.length} 个分类`,
      "success",
      `已选择 ${selectedImportCategoryCount.value} 个分类，已存在的分类会自动跳过`
    );
  } catch (error) {
    syncStatus.value = "error";
    console.error("导入上次日报分类失败", error);
    showToastNotification("导入分类失败，请重试", "error");
  }
}

async function copyLastUnfinishedTodosToToday() {
  // 1. 只定位最近一次历史日报；如果这一天没有未完成待办，不继续往更早日期查找
  let lastReportDate = null;
  let lastReportBlocks = [];

  try {
    let page = 1;
    let maxPages = schedulePagination.value.totalPages || 1;
    while (page <= maxPages) {
      const res = await getDocScheduleBlocks(props.sessionToken, null, null, {
        page,
        pageSize: schedulePageSize.value
      });
      const pageItems = res.items || [];
      const pagePastDates = [...new Set(pageItems.map((b) => b.schedule_date))]
        .filter((d) => d < todayStr.value && d !== "2099-12-31")
        .sort((a, b) => b.localeCompare(a));

      if (pagePastDates.length > 0) {
        lastReportDate = pagePastDates[0];
        lastReportBlocks = pageItems.filter((b) => b.schedule_date === lastReportDate);
        break;
      }

      const pagination = res.pagination;
      if (!pagination?.hasNextPage) {
        break;
      }
      maxPages = pagination.totalPages || maxPages;
      page += 1;
    }
  } catch (error) {
    console.error("分页查找上一次日报失败", error);
  }

  if (!lastReportDate) {
    const pastDates = [...new Set(blocks.value.map((b) => b.schedule_date))]
      .filter((d) => d < todayStr.value && d !== "2099-12-31")
      .sort((a, b) => b.localeCompare(a));
    lastReportDate = pastDates[0] || null;
    lastReportBlocks = lastReportDate ? blocks.value.filter((b) => b.schedule_date === lastReportDate) : [];
  }

  if (!lastReportDate) {
    showToastNotification("没有找到上一次工作日报记录！", "warning");
    return;
  }

  const unfinishedTodosToCopy = lastReportBlocks.filter(
    (b) =>
      b.block_type === "todo" &&
      !b.completed &&
      String(b.content || "").trim() !== ""
  );

  if (unfinishedTodosToCopy.length === 0) {
    showToastNotification(`上一次日报（${lastReportDate.replace(/-/g, "/")}）没有未完成待办，无需导入！`, "info");
    return;
  }

  // 2. 获取今日已有 Block 用于去重和计算 sequence
  const todayBlocks = blocks.value.filter((b) => b.schedule_date === todayStr.value);
  let maxSeq = todayBlocks.reduce((max, b) => Math.max(max, b.sequence), 0);

  // 3. 去重：避免复制今天已经存在的相同分类及内容的未完成待办
  const todayUnfinishedKeys = new Set(
    todayBlocks
      .filter((b) => b.block_type === "todo" && !b.completed)
      .map((b) => `${b.parent_category || "默认"}###${b.category || "常规"}###${String(b.content || "").trim()}`)
  );

  const filteredTodos = unfinishedTodosToCopy.filter((oldBlock) => {
    const key = `${oldBlock.parent_category || "默认"}###${oldBlock.category || "常规"}###${String(oldBlock.content || "").trim()}`;
    return !todayUnfinishedKeys.has(key);
  });

  if (filteredTodos.length === 0) {
    showToastNotification("上一次未完成的待办事项在今天都已存在，无需重复导入！", "info");
    return;
  }

  // 确认操作：告知用户将导入的来源日期与条数
  const confirmed = await showConfirm(
    "导入未完成待办",
    `将从上一次日报（${lastReportDate.replace(/-/g, "/")}）导入 ${filteredTodos.length} 项未完成待办到今天，确定继续吗？`,
    { confirmText: "确认导入", type: "info" }
  );
  if (!confirmed) return;

  // 4. 静默清理今日生成的、没有内容的常规占位行
  const emptyDefaultBlocks = findEmptyDefaultBlocks(todayStr.value);
  if (emptyDefaultBlocks.length > 0) {
    const emptyIds = new Set(emptyDefaultBlocks.map((b) => b.id));
    blocks.value = blocks.value.filter((b) => !emptyIds.has(b.id));
    emptyDefaultBlocks.forEach(async (b) => {
      try {
        await deleteDocScheduleBlock(props.sessionToken, b.id);
      } catch (err) {
        console.error("导入上日待办时自动清理今日常规空行失败", err);
      }
    });
  }

  // 5. 生成新的待办 Block 并批量插入
  const newBlocks = [];
  for (const oldBlock of filteredTodos) {
    maxSeq += 1000;
    newBlocks.push({
      id: generateUUID(),
      schedule_date: todayStr.value,
      block_type: "todo",
      content: oldBlock.content,
      completed: false,
      parent_category: oldBlock.parent_category || "默认",
      category: oldBlock.category || "常规",
      todo_time: oldBlock.todo_time || null,
      sequence: maxSeq
    });
  }

  blocks.value.push(...newBlocks);
  nextTick(() => {
    adjustAllHeights();
  });
  syncStatus.value = "saving";
  try {
    const promises = newBlocks.map((b) => createDocScheduleBlock(props.sessionToken, b));
    await Promise.all(promises);
    await inheritCategoryStages(lastReportDate, newBlocks, todayBlocks);
    syncStatus.value = "synced";
    showToastNotification(`成功从 ${lastReportDate.replace(/-/g, "/")} 导入 ${newBlocks.length} 项未完成待办！`);
  } catch (error) {
    syncStatus.value = "error";
    console.error("批量复制上一次待办失败", error);
    showToastNotification("导入失败，请重试！", "error");
  }
}

async function importPreviousWeeklyUnfinishedTodos() {
  const periodStart = loadedWeeklyPeriodStart.value || currentWeekRange.value.start;
  if (periodStart !== currentWeekRange.value.start || importingPreviousWeeklyTodos.value
    || loading.value || loadingSelectedWeeklyReport.value || refreshingRecords.value || loadingSchedulePage.value
    || transferringBlockId.value || categoryMutationBusy.value) return;

  importingPreviousWeeklyTodos.value = true;
  let createdCount = 0;
  try {
    await flushPendingBlockWrites();
    await loadWeeklyReportHistory();
    const previousReport = weeklyReportHistory.value
      .filter((report) => report.period_start < periodStart)
      .sort((a, b) => b.period_start.localeCompare(a.period_start))[0];
    if (!previousReport) {
      showToastNotification("没有找到上次周报，暂时无法引入未完成内容", "info");
      return;
    }

    // Re-read the destination: a previous attempt may have succeeded before its reply was lost.
    const [source, target] = await Promise.all([
      getDocScheduleBlocks(props.sessionToken, null, null, { recordType: "weekly", periodStart: previousReport.period_start }),
      fetchWeeklyWorkspace(periodStart)
    ]);
    const currentWeeklyBlocks = target;
    blocks.value = [...blocks.value.filter((block) => block.record_type !== "weekly"), ...currentWeeklyBlocks];
    const { rows, matching } = planWeeklyTodoImport(source.items || [], currentWeeklyBlocks, periodStart, generateUUID);
    if (!matching.length) {
      showToastNotification(`上次周报（${previousReport.period_start.replace(/-/g, "/")}）没有未完成待办`, "info");
      return;
    }
    if (rows.length) {
      const confirmed = await showConfirm(
        "引入上次周报未完成内容",
        `将从周报（${previousReport.period_start.replace(/-/g, "/")}）引入 ${rows.length} 项未完成待办到本周周报，确定继续吗？`,
        { confirmText: "确认引入", type: "info" }
      );
      if (!confirmed) return;
    }

    syncStatus.value = "saving";
    // Publish each acknowledged row immediately, so a partial failure cannot hide successful writes.
    for (const block of rows) {
      const result = await createDocScheduleBlock(props.sessionToken, block);
      blocks.value = [...blocks.value, result.item || block];
      createdCount++;
    }
    await inheritCategoryStages(weeklyScheduleDate(previousReport.period_start), matching, [], weeklyScheduleDate(periodStart));
    const emptyDefaultBlocks = currentWeeklyBlocks.filter((block) => isEmptyWeeklyPlaceholder(block)
      && !getCategoryMeta(block.schedule_date, block.parent_category, block.category)?.stage);
    for (const block of emptyDefaultBlocks) {
      await deleteDocScheduleBlock(props.sessionToken, block.id);
      blocks.value = blocks.value.filter((item) => item.id !== block.id);
    }
    await loadWeeklyReportHistory();
    syncStatus.value = "synced";
    nextTick(() => adjustAllHeights());
    showToastNotification(createdCount
      ? `已从 ${previousReport.period_start.replace(/-/g, "/")} 引入 ${createdCount} 项未完成待办`
      : "未完成待办已存在于本周周报，已核对分类标签，无需重复引入", createdCount ? "success" : "info");
  } catch (error) {
    syncStatus.value = "error";
    console.error("引入上次周报未完成待办失败", error);
    showToastNotification(`引入未完成，${createdCount ? `已成功引入 ${createdCount} 项，` : ""}已保存内容和草稿已保留，可重试继续引入`, "error");
  } finally {
    importingPreviousWeeklyTodos.value = false;
  }
}

// 获取大分类名下的待办统计
async function findRecentUnfinishedTodoSources(limit = HISTORY_IMPORT_SOURCE_LIMIT) {
  let page = 1;
  let maxPages = schedulePagination.value.totalPages || 1;
  const sources = [];

  while (page <= maxPages && sources.length < limit) {
    const res = await getDocScheduleBlocks(props.sessionToken, null, null, {
      page,
      pageSize: schedulePageSize.value
    });
    const pageItems = res.items || [];
    const pastDates = [...new Set(pageItems.map((block) => block.schedule_date))]
      .filter((date) => date < todayStr.value && date !== PRIVATE_TODO_DATE)
      .sort((a, b) => b.localeCompare(a));

    for (const sourceDate of pastDates) {
      const todos = pageItems.filter((block) => (
        block.schedule_date === sourceDate
        && block.block_type === "todo"
        && !block.completed
        && String(block.content || "").trim() !== ""
      ));
      sources.push({ sourceDate, todos });
      if (sources.length >= limit) break;
    }

    if (!res.pagination?.hasNextPage) break;
    maxPages = res.pagination.totalPages || maxPages;
    page += 1;
  }

  return sources;
}

function closeImportTodoModal() {
  importTodoModalVisible.value = false;
  importTodoLoading.value = false;
  importTodoSourceOptions.value = [];
}

function selectImportTodoSource(source) {
  if (!source) return;
  importTodoSourceDate.value = source.sourceDate;
  importTodoItems.value = source.todos;
  selectedImportTodoIds.value = source.todos.map((todo) => todo.id);
}

function isImportTodoSelected(todo) {
  return selectedImportTodoIds.value.includes(todo.id);
}

function toggleImportTodoSelection(todo) {
  if (isImportTodoSelected(todo)) {
    selectedImportTodoIds.value = selectedImportTodoIds.value.filter((id) => id !== todo.id);
  } else {
    selectedImportTodoIds.value = [...selectedImportTodoIds.value, todo.id];
  }
}

async function openUnfinishedTodoImporter() {
  importTodoModalVisible.value = true;
  importTodoLoading.value = true;
  importTodoSourceDate.value = "";
  importTodoSourceOptions.value = [];
  importTodoItems.value = [];
  selectedImportTodoIds.value = [];

  try {
    const sources = await findRecentUnfinishedTodoSources();
    if (sources.length === 0) {
      closeImportTodoModal();
      showToastNotification("没有找到可选择的历史日报", "warning");
      return;
    }
    importTodoSourceOptions.value = sources;
    selectImportTodoSource(sources[0]);
  } catch (error) {
    console.error("加载历史日报未完成待办失败", error);
    closeImportTodoModal();
    showToastNotification("加载历史日报未完成待办失败，请重试", "error");
  } finally {
    importTodoLoading.value = false;
  }
}

async function importSelectedHistoricalTodos() {
  const selectedIds = new Set(selectedImportTodoIds.value);
  const selectedTodos = importTodoItems.value.filter((todo) => selectedIds.has(todo.id));
  if (selectedTodos.length === 0) {
    showToastNotification("请至少选择一项未完成待办", "warning");
    return;
  }

  const todayBlocks = blocks.value.filter((block) => block.schedule_date === todayStr.value);
  let maxSeq = todayBlocks.reduce((max, block) => Math.max(max, block.sequence), 0);
  const todayUnfinishedKeys = new Set(
    todayBlocks
      .filter((block) => block.block_type === "todo" && !block.completed)
      .map((block) => `${block.parent_category || "默认"}###${block.category || "常规"}###${String(block.content || "").trim()}`)
  );
  const todosToImport = selectedTodos.filter((todo) => {
    const key = `${todo.parent_category || "默认"}###${todo.category || "常规"}###${String(todo.content || "").trim()}`;
    return !todayUnfinishedKeys.has(key);
  });

  if (todosToImport.length === 0) {
    showToastNotification("所选未完成待办在今天都已存在，无需重复导入", "info");
    return;
  }

  const emptyDefaultBlocks = findEmptyDefaultBlocks(todayStr.value);
  if (emptyDefaultBlocks.length > 0) {
    const emptyIds = new Set(emptyDefaultBlocks.map((block) => block.id));
    blocks.value = blocks.value.filter((block) => !emptyIds.has(block.id));
    await Promise.all(emptyDefaultBlocks.map(async (block) => {
      try {
        await deleteDocScheduleBlock(props.sessionToken, block.id);
      } catch (error) {
        console.error("导入待办时清理今日空白占位行失败", error);
      }
    }));
  }

  const newBlocks = todosToImport.map((todo) => {
    maxSeq += 1000;
    return {
      id: generateUUID(),
      schedule_date: todayStr.value,
      block_type: "todo",
      content: todo.content,
      completed: false,
      parent_category: todo.parent_category || "默认",
      category: todo.category || "常规",
      todo_time: todo.todo_time || null,
      sequence: maxSeq
    };
  });

  blocks.value.push(...newBlocks);
  nextTick(() => adjustAllHeights());
  syncStatus.value = "saving";
  try {
    await Promise.all(newBlocks.map((block) => createDocScheduleBlock(props.sessionToken, block)));
    await inheritCategoryStages(importTodoSourceDate.value, newBlocks, todayBlocks);
    syncStatus.value = "synced";
    closeImportTodoModal();
    showToastNotification(`成功从 ${importTodoSourceDate.value.replace(/-/g, "/")} 导入 ${newBlocks.length} 项未完成待办`, "success");
  } catch (error) {
    syncStatus.value = "error";
    console.error("导入历史未完成待办失败", error);
    showToastNotification("导入未完成待办失败，请重试", "error");
  }
}

function getParentCatTodoStats(pCat) {
  let total = 0;
  let completed = 0;
  pCat.categories.forEach((c) => {
    c.blocks.forEach((b) => {
      if (countsTowardTodoProgress(b)) {
        total++;
        if (b.completed) {
          completed++;
        }
      }
    });
  });
  const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { completed, total, rate };
}

function handlePreventSave(e) {
  // 屏蔽 Ctrl + S 和 Cmd + S
  if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
    e.preventDefault();
  }
}

const currentTimeStr = ref("");
let todoTimeIntervalId = null;

function updateCurrentTodoTime() {
  const now = new Date();
  todayStr.value = formatDateKey(now);
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  currentTimeStr.value = `${hours}:${minutes}`;
}

function isTodoTimeOverdue(block) {
  if (block.block_type !== "todo" || block.completed) return false;
  if (!block.todo_time || !currentTimeStr.value) return false;
  if (block.schedule_date !== todayStr.value) return false;
  return block.todo_time < currentTimeStr.value;
}

function getTodoTimePeriod(block) {
  if (!block || !block.todo_time) return false;
  const [hourText, minuteText] = block.todo_time.split(":");
  const hour = Number.parseInt(hourText, 10);
  const minute = Number.parseInt(minuteText, 10);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return "morning";

  const minutesFromMidnight = hour * 60 + minute;
  if (minutesFromMidnight >= 18 * 60 + 31) return "evening";
  if (minutesFromMidnight >= 12 * 60 + 30) return "afternoon";
  return "morning";
}

function isTodoTimeAfternoon(block) {
  return getTodoTimePeriod(block) === "afternoon";
}

function isTodoTimeEvening(block) {
  return getTodoTimePeriod(block) === "evening";
}

const DEFAULT_LEFT_COL_WIDTH = 260;
const DEFAULT_RECORDS_SIDEBAR_WIDTH = 260;
const RECORDS_SIDEBAR_WIDTH_STORAGE_KEY = "ma_doc_schedule_records_sidebar_width";
const LEFT_COL_WIDTH_STORAGE_KEYS = {
  records: "ma_doc_schedule_left_col_width_records",
  private: "ma_doc_schedule_left_col_width_private"
};
const leftColWidth = ref(DEFAULT_LEFT_COL_WIDTH);
const recordsSidebarWidth = ref(DEFAULT_RECORDS_SIDEBAR_WIDTH);
let isResizing = false;
let isResizingRecordsSidebar = false;

function restoreRecordsSidebarWidth() {
  try {
    const cachedWidth = getScopedStorageItem(RECORDS_SIDEBAR_WIDTH_STORAGE_KEY, props.storageScope);
    const parsedWidth = Number.parseInt(cachedWidth, 10);
    recordsSidebarWidth.value = Number.isFinite(parsedWidth) && parsedWidth >= 220 && parsedWidth <= 480
      ? parsedWidth
      : DEFAULT_RECORDS_SIDEBAR_WIDTH;
  } catch (error) {
    console.error("恢复日报记录导航栏宽度失败", error);
    recordsSidebarWidth.value = DEFAULT_RECORDS_SIDEBAR_WIDTH;
  }
}

function startResizeRecordsSidebar(e) {
  e.preventDefault();
  isResizingRecordsSidebar = true;
  const startX = e.clientX;
  const startWidth = recordsSidebarWidth.value;

  const handleMouseMove = (moveEvent) => {
    if (!isResizingRecordsSidebar) return;
    const deltaX = moveEvent.clientX - startX;
    recordsSidebarWidth.value = Math.max(220, Math.min(480, startWidth + deltaX));
  };

  const handleMouseUp = () => {
    isResizingRecordsSidebar = false;
    document.removeEventListener("mousemove", handleMouseMove);
    document.removeEventListener("mouseup", handleMouseUp);
    setScopedStorageItem(
      RECORDS_SIDEBAR_WIDTH_STORAGE_KEY,
      props.storageScope,
      recordsSidebarWidth.value.toString()
    );
  };

  document.addEventListener("mousemove", handleMouseMove);
  document.addEventListener("mouseup", handleMouseUp);
}

function getLeftColWidthStorageKey(tab = activeDocScheduleTab.value) {
  return tab === "private"
    ? LEFT_COL_WIDTH_STORAGE_KEYS.private
    : LEFT_COL_WIDTH_STORAGE_KEYS.records;
}

function restoreLeftColWidth(tab = activeDocScheduleTab.value) {
  if (tab !== "records" && tab !== "private") return;

  try {
    let cachedWidth = getScopedStorageItem(getLeftColWidthStorageKey(tab), props.storageScope);
    if (!cachedWidth && tab === "records") {
      cachedWidth = getScopedStorageItem("ma_doc_schedule_left_col_width", props.storageScope);
    }

    const parsedWidth = Number.parseInt(cachedWidth, 10);
    leftColWidth.value = Number.isFinite(parsedWidth) && parsedWidth >= 180 && parsedWidth <= 450
      ? parsedWidth
      : DEFAULT_LEFT_COL_WIDTH;
  } catch (error) {
    console.error(`恢复${tab === "private" ? "Private Todo" : "日报记录"}分栏宽度失败`, error);
    leftColWidth.value = DEFAULT_LEFT_COL_WIDTH;
  }
}

function startResizeLeftCol(e) {
  e.preventDefault();
  isResizing = true;
  const resizeTab = activeDocScheduleTab.value === "private" ? "private" : "records";
  const startX = e.clientX;
  const startWidth = leftColWidth.value;

  const handleMouseMove = (moveEvent) => {
    if (!isResizing) return;
    const deltaX = moveEvent.clientX - startX;
    leftColWidth.value = Math.max(180, Math.min(450, startWidth + deltaX));
  };

  const handleMouseUp = () => {
    isResizing = false;
    document.removeEventListener("mousemove", handleMouseMove);
    document.removeEventListener("mouseup", handleMouseUp);
    setScopedStorageItem(
      getLeftColWidthStorageKey(resizeTab),
      props.storageScope,
      leftColWidth.value.toString()
    );
  };

  document.addEventListener("mousemove", handleMouseMove);
  document.addEventListener("mouseup", handleMouseUp);
}

watch(activeDocScheduleTab, (tab) => {
  readingRecords.value = false;
  navigationScrollTop = 0;
  tabSwipe.reset();
  restoreLeftColWidth(tab);
  adjustVisibleTextareaHeights();
  void nextTick(() => {
    queueSelectedMobileTab();
    if (window.matchMedia("(max-width: 820px), (hover: none) and (pointer: coarse) and (max-width: 960px) and (max-height: 500px)").matches) {
      // 不沿用上一页深处的滚动位置，避免短内容页切换后只露出底部。
      workspaceRef.value.scrollTop = 0;
    }
  });
});

onMounted(() => {
  window.addEventListener("beforeunload", guardUnsavedExit);
  window.addEventListener("storage", refreshRecoveryList);
  window.addEventListener("online", refreshRecoveryList);
  if (typeof ResizeObserver !== "undefined") {
    textareaResizeObserver = new ResizeObserver((entries) => {
      let widthChanged = false;
      for (const { target, contentRect } of entries) {
        const previousWidth = textareaWidths.get(target);
        textareaWidths.set(target, contentRect.width);
        if (contentRect.width > 0 && contentRect.width !== previousWidth) widthChanged = true;
      }
      // 只响应宽度变化，避免高度回写再次触发测量循环。
      if (widthChanged) adjustVisibleTextareaHeights();
    });
    Object.values(textareaRefs.value).forEach((el) => textareaResizeObserver.observe(el));
  }
  restoreLeftColWidth(activeDocScheduleTab.value);
  restoreRecordsSidebarWidth();

  // 从 localStorage 恢复私人待办的分类折叠状态
  try {
    const cachedPrivateParentCats = getScopedStorageItem("ma_private_collapsed_parent_categories", props.storageScope);
    if (cachedPrivateParentCats) {
      const arr = JSON.parse(cachedPrivateParentCats);
      if (Array.isArray(arr)) {
        arr.forEach(k => collapsedParentCategories.value.add(k));
      }
    }
  } catch (e) {
    console.error("恢复私人待办大分类折叠状态失败", e);
  }

  try {
    const cachedPrivateCats = getScopedStorageItem("ma_private_collapsed_categories", props.storageScope);
    if (cachedPrivateCats) {
      const arr = JSON.parse(cachedPrivateCats);
      if (Array.isArray(arr)) {
        arr.forEach(k => collapsedCategories.value.add(k));
      }
    }
  } catch (e) {
    console.error("恢复私人待办子分类折叠状态失败", e);
  }

  restoreWeeklyReportCollapseState();

  void loadBlocks();
  calendarMounted.value = true;
  void loadDocumentLinks();
  window.addEventListener("resize", queueRowActionsPosition);
  document.addEventListener("scroll", queueRowActionsPosition, true);
  window.visualViewport?.addEventListener("resize", queueRowActionsPosition);
  window.visualViewport?.addEventListener("scroll", queueRowActionsPosition);
  document.addEventListener("pointerdown", closeRowActions);
  document.addEventListener("keydown", closeRowActions);
  window.addEventListener("resize", adjustVisibleTextareaHeights);
  window.addEventListener("resize", keepMobileFieldVisible);
  mobileWorkspaceObserver = new ResizeObserver(keepMobileFieldVisible);
  if (workspaceRef.value) mobileWorkspaceObserver.observe(workspaceRef.value);
  mobileTabsObserver = new ResizeObserver(queueSelectedMobileTab);
  const mobileTabs = workspaceRef.value?.querySelector(".doc-view-tabs");
  if (mobileTabs) {
    mobileTabsObserver.observe(mobileTabs);
    // 断点切换时按钮的 padding/font-size 也会过渡，仅观察外框会漏掉内容宽度变化。
    mobileTabs.querySelectorAll('[role="tab"]').forEach(button => mobileTabsObserver.observe(button));
  }
  window.addEventListener("resize", queueSelectedMobileTab);
  window.visualViewport?.addEventListener("resize", queueSelectedMobileTab);
  window.visualViewport?.addEventListener("resize", keepMobileFieldVisible);
  window.visualViewport?.addEventListener("scroll", keepMobileFieldVisible);
  window.addEventListener("keydown", handlePreventSave);
  const ws = document.querySelector(".workspace");
  if (ws) {
    ws.classList.add("workspace-compact");
  }

  updateCurrentTodoTime();
  window.addEventListener("focus", updateCurrentTodoTime);
  todoTimeIntervalId = setInterval(updateCurrentTodoTime, 30000); // 每30秒更新一次
});

onBeforeUnmount(() => {
  window.removeEventListener("focus", updateCurrentTodoTime);
  dismissScheduleToast();
  calendarDisposed = true;
  calendarJumpRevision++;
  recovery.dispose();
  window.removeEventListener("beforeunload", guardUnsavedExit);
  window.removeEventListener("storage", refreshRecoveryList);
  window.removeEventListener("online", refreshRecoveryList);
  completionCandidateDate = null;
  textareaHeightsDisposed = true;
  textareaResizeObserver?.disconnect();
  textareaResizeObserver = null;
  if (textareaHeightFrame) cancelAnimationFrame(textareaHeightFrame);
  textareaHeightFrame = 0;
  closeRowActions();
  window.removeEventListener("resize", queueRowActionsPosition);
  document.removeEventListener("scroll", queueRowActionsPosition, true);
  window.visualViewport?.removeEventListener("resize", queueRowActionsPosition);
  window.visualViewport?.removeEventListener("scroll", queueRowActionsPosition);
  document.removeEventListener("pointerdown", closeRowActions);
  document.removeEventListener("keydown", closeRowActions);
  window.removeEventListener("resize", adjustVisibleTextareaHeights);
  window.removeEventListener("resize", keepMobileFieldVisible);
  window.visualViewport?.removeEventListener("resize", keepMobileFieldVisible);
  window.visualViewport?.removeEventListener("scroll", keepMobileFieldVisible);
  cancelAnimationFrame(mobileFieldFrame);
  mobileWorkspaceObserver?.disconnect();
  mobileTabsObserver?.disconnect();
  window.removeEventListener("resize", queueSelectedMobileTab);
  window.visualViewport?.removeEventListener("resize", queueSelectedMobileTab);
  clearTimeout(mobileTabRestoreTimer);
  window.removeEventListener("keydown", handlePreventSave);
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
  }
  pendingTimers.forEach((timer) => clearTimeout(timer));
  if (todoTimeIntervalId) {
    clearInterval(todoTimeIntervalId);
  }
  const ws = document.querySelector(".workspace");
  if (ws) {
    ws.classList.remove("workspace-compact");
  }
});
</script>

<template>
  <div ref="workspaceRef" class="doc-schedule-workspace doc-schedule-theme w-full max-w-none px-2 py-1 lg:h-full lg:overflow-hidden flex flex-col gap-2" :class="{ 'is-monthly-view': activeDocScheduleTab === 'monthly', 'is-work-report-view': activeDocScheduleTab === 'reports', 'has-fluid-background': fluidBackgroundEnabled }" @focusin="keepMobileFieldVisible" @scroll.passive="syncRecordShortcut">
    <DocScheduleTransferDialog v-if="todayTransferDialog" :date="todayTransferDialog.date"
                              :mode="todayTransferDialog.kind === 'category' ? 'category' : 'block'"
                              :category-name="todayTransferDialog.categoryName" :count="todayTransferDialog.count"
                              :pairs="todayTransferDialog.pairs" :loading="todayTransferDialog.loading"
                              :error="todayTransferDialog.error" :moving="Boolean(transferringBlockId)"
                              @close="!transferringBlockId && (todayTransferDialog = null)"
                              @retry="loadTodayTransferCategories" @select="transferToTodayCategory" />
    <ScheduleRecoveryDialog v-if="recoveryOpen" :drafts="recoveryDrafts" :saving="recoverySaving" :storage-error="recoveryStorageError" @close="recoveryOpen = false" @retry="retryRecovery" @replace="draft => retryRecovery(draft, true)" @discard="discardRecovery" />
    <DocCategoryRecoveryDialog v-if="categoryRecoveryOpen" :drafts="categoryDrafts" :storage-error="categoryStorageError" :load-error="categoryMetaError"
                               @close="categoryRecoveryOpen = false" @reload="refreshCategoryMeta().catch(() => {})"
                               @retry="value => saveCategoryStage(value.schedule_date, value.parent_category, value.category, value)"
                               @replace="value => saveCategoryStage(value.schedule_date, value.parent_category, value.category, value, true)"
                               @discard="value => discardCategoryDraft(value.schedule_date, value.parent_category, value.category)" />
    <Teleport to="body">
      <div v-if="categoryNeedsAttention || recoveryNeedsAttention" class="doc-recovery-launchers" aria-label="待恢复编辑">
        <button v-if="categoryNeedsAttention" type="button" class="schedule-recovery-notice category-recovery-trigger" @click="categoryRecoveryOpen = true">分类标签需要处理 · 查看</button>
        <button v-if="recoveryNeedsAttention" type="button" class="schedule-recovery-notice" @click="recoveryOpen = true">{{ recoveryStorageError ? '本机草稿写入异常' : `${recoveryDrafts.length} 条编辑待恢复` }} · 查看处理</button>
      </div>
    </Teleport>
    <DailyCompletionCelebration v-if="completionCelebrationVisible" :count="completionCelebrationCount" @finished="completionCelebrationVisible = false" />

    <!-- 顶部全局控制及 Tab 切换横条 (精致紧凑版) -->
    <div class="doc-schedule-header flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-100 rounded-2xl py-2 px-4 shadow-sm select-none flex-shrink-0">
      <div class="flex items-center gap-2.5">
        <div class="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-500 to-indigo-600 text-white flex items-center justify-center shadow-sm">
          <Notebook v-if="activeDocScheduleTab === 'records'" :size="16" />
          <Calendar v-else-if="activeDocScheduleTab === 'monthly'" :size="16" />
          <Sparkles v-else-if="activeDocScheduleTab === 'reports'" :size="16" />
          <Lock v-else-if="activeDocScheduleTab === 'private'" :size="16" />
          <ExternalLink v-else :size="16" />
        </div>
        <div>
          <h2 class="text-sm font-black text-slate-800">工作日报工作台</h2>
          <p class="text-[9px] dark:text-[11px] font-bold text-slate-400">
            {{ activeDocScheduleTab === 'records' ? '记录日常工作，并填写本周周报' : (activeDocScheduleTab === 'monthly' ? '按月查看日报内容，并选择日期归档' : (activeDocScheduleTab === 'reports' ? '汇总截至昨天的最近七天，准备早会与书面汇报' : (activeDocScheduleTab === 'private' ? '独立管理仅自己可见的待办事项' : '配置个人常用文档的快捷跳转链接'))) }}
          </p>
        </div>
      </div>

      <!-- 全局外置 Tab 切换按钮 (精致紧凑版) -->
      <div class="flex min-w-0 flex-wrap items-center justify-end gap-2">
        <div v-if="documentLinks.length > 0" class="doc-header-links hidden flex-wrap items-center gap-1 rounded-xl border border-slate-100 bg-slate-50 p-0.5 lg:flex" aria-label="自定义文档链接">
          <a v-for="link in documentLinks"
             :key="link.id"
             :href="link.url"
             target="_blank"
             rel="noopener noreferrer"
             class="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-3 text-[11px] font-black text-slate-500 transition-all hover:bg-blue-50/60 hover:text-blue-600"
             :title="link.note || `新标签页打开：${link.title}`">
            <ExternalLink :size="12" />
            <span class="whitespace-nowrap">{{ link.title }}</span>
          </a>
        </div>
      <div class="doc-header-navigation flex min-w-0 items-center gap-2">
      <div class="doc-view-tabs inline-flex items-center gap-1 p-0.5 bg-slate-50 border border-slate-100 rounded-xl" role="tablist" aria-label="工作日报视图" aria-description="左右滑动切换视图" v-bind="tabSwipe.bindings">
        <button @click="switchDocScheduleTab('records')"
                class="h-7 px-3 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all"
                role="tab"
                :aria-selected="activeDocScheduleTab === 'records'"
                :class="activeDocScheduleTab === 'records' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-blue-600 hover:bg-blue-50/60'">
          <Notebook :size="13" />
          <span>日报记录</span>
        </button>
        <button @click="switchDocScheduleTab('monthly')"
                class="h-7 px-3 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all"
                role="tab"
                :disabled="loading || openingMonthlyOverview"
                :aria-busy="openingMonthlyOverview"
                :aria-selected="activeDocScheduleTab === 'monthly'"
                :class="activeDocScheduleTab === 'monthly' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-blue-600 hover:bg-blue-50/60'">
          <Loader2 v-if="openingMonthlyOverview" :size="13" class="animate-spin" />
          <Calendar v-else :size="13" />
          <span>月度总览</span>
        </button>
        <button @click="switchDocScheduleTab('reports')"
                class="work-report-tab h-7 px-3 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all"
                role="tab"
                :disabled="loading || openingWorkReport"
                :aria-busy="openingWorkReport"
                :aria-selected="activeDocScheduleTab === 'reports'"
                :class="activeDocScheduleTab === 'reports' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-blue-600 hover:bg-blue-50/60'">
          <Loader2 v-if="openingWorkReport" :size="13" class="animate-spin" />
          <Sparkles v-else :size="13" />
          <span>AI整理汇报</span>
        </button>
        <button @click="switchDocScheduleTab('private')"
                class="h-7 px-3 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all"
                role="tab"
                :aria-selected="activeDocScheduleTab === 'private'"
                :class="activeDocScheduleTab === 'private' ? 'bg-slate-700 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/70'">
          <Lock :size="13" />
          <span>Private Todo</span>
        </button>
        <button @click="switchDocScheduleTab('links')"
                class="h-7 px-3 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all"
                role="tab"
                :aria-selected="activeDocScheduleTab === 'links'"
                :class="activeDocScheduleTab === 'links' ? 'bg-violet-600 text-white shadow-sm' : 'text-slate-500 hover:text-violet-600 hover:bg-violet-50/60'">
          <ExternalLink :size="13" />
          <span>文档链接</span>
        </button>
      </div>
      <FluidBackgroundToggle
        class="doc-fluid-background-toggle"
        :enabled="fluidBackgroundEnabled"
        @toggle="emit('toggleFluidBackground')"
      />
      </div>
      </div>
    </div>

    <MonthlyDailyOverview v-if="activeDocScheduleTab === 'monthly'" :session-token="sessionToken"
                          :today="todayStr" :importing-items="importingMonthlyItems"
                          @import-items="importMonthlyItems" />
    <WorkReportView v-if="activeDocScheduleTab === 'reports'"
                    :session-token="sessionToken" :storage-scope="storageScope" :before-read="flushPendingBlockWrites"
                    :active="activeDocScheduleTab === 'reports'" :today="todayStr" />

    <div v-show="!['monthly', 'reports'].includes(activeDocScheduleTab)" class="doc-schedule-layout flex flex-col lg:flex-row gap-4 lg:gap-0 flex-grow lg:overflow-hidden min-h-0"
         :class="{ 'records-view': activeDocScheduleTab === 'records' || activeDocScheduleTab === 'private', 'links-view': activeDocScheduleTab === 'links' }"
         :inert="Boolean(transferringBlockId) || openingMonthlyOverview || movingBlockEdgeId !== null"
         :aria-busy="Boolean(transferringBlockId) || openingMonthlyOverview || movingBlockEdgeId !== null"
         :style="activeDocScheduleTab === 'records' ? { '--records-sidebar-width': `${recordsSidebarWidth}px` } : null">

      <!-- 左栏：日报任务进度与日期导航 -->
      <div v-show="activeDocScheduleTab === 'records'"
           class="doc-records-sidebar w-full lg:w-[var(--records-sidebar-width)] lg:flex-shrink-0 select-none lg:flex lg:flex-col lg:gap-3.5 lg:min-h-0 lg:self-stretch pr-1 pb-2 lg:pb-0 self-start">

        <!-- 今日待办进度看板 (环形图) -->
        <div class="doc-progress-card relative overflow-hidden bg-white border border-slate-100 rounded-3xl p-5 shadow-sm hover:shadow-md transition-all flex-shrink-0">
          <!-- 装饰性渐变边条 -->
          <div class="absolute left-0 top-3 bottom-3 w-1 rounded-r-full bg-gradient-to-b from-blue-500 via-blue-500/80 to-emerald-500"></div>

          <h4 class="text-sm font-bold text-slate-800 flex items-center gap-1.5 mb-4">
            <Target :size="16" class="text-blue-500" />
            <span>今日任务进度</span>
          </h4>

          <div class="doc-progress-body flex flex-col items-center gap-3 py-1">
            <div class="doc-progress-ring relative w-28 h-28 flex items-center justify-center">
              <svg class="w-full h-full transform -rotate-90" viewBox="0 0 112 112" style="overflow: visible;">
                <defs>
                  <linearGradient id="progress-glow-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#3b82f6" />
                    <stop offset="100%" stop-color="#10b981" />
                  </linearGradient>
                  <filter id="progress-glow-filter" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="3" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                <!-- 背景灰圈 -->
                <circle cx="56" cy="56" r="44" stroke="#f1f5f9" stroke-width="7" fill="none" />
                <!-- 进度蓝绿渐变圈 -->
                <circle cx="56" cy="56" r="44" stroke="url(#progress-glow-gradient)" stroke-width="7.5" fill="none"
                        :stroke-dasharray="2 * Math.PI * 44"
                        :stroke-dashoffset="2 * Math.PI * 44 * (1 - animatedRate / 100)"
                        stroke-linecap="round"
                        filter="url(#progress-glow-filter)"
                        style="transition: stroke-dashoffset 0.15s ease;" />
              </svg>
              <div class="absolute flex flex-col items-center justify-center">
                <span class="text-2xl font-extrabold tracking-tighter bg-clip-text text-transparent bg-gradient-to-r from-blue-600 to-emerald-600 dark:from-blue-300 dark:to-emerald-300 font-sans">
                  {{ animatedRate }}%
                </span>
                <span class="text-[9px] font-extrabold px-1.5 py-0.5 mt-0.5 rounded-full transition-all duration-300"
                      :class="animatedRate === 100 ? 'bg-emerald-50 text-emerald-600 animate-bounce' : 'bg-slate-50 text-slate-400'">
                  {{ animatedRate === 100 ? '已达标' : '进行中' }}
                </span>
              </div>
            </div>

            <!-- 微型数据舱 -->
            <div class="doc-progress-counts grid grid-cols-2 gap-3 w-full">
              <div class="bg-slate-50/40 rounded-2xl p-2 flex flex-col items-center border border-slate-100/50">
                <span class="text-[9px] dark:text-[11px] font-bold text-slate-400 tracking-wide">已完成</span>
                <span class="text-base font-black text-emerald-600 mt-0.5">{{ todoStats.completed }}</span>
              </div>
              <div class="bg-slate-50/40 rounded-2xl p-2 flex flex-col items-center border border-slate-100/50">
                <span class="text-[9px] dark:text-[11px] font-bold text-slate-400 tracking-wide">待办数</span>
                <span class="text-base font-black text-blue-600 mt-0.5">{{ todoStats.total }}</span>
              </div>
            </div>

            <!-- 名言/格言提示底板 -->
            <div class="doc-progress-note w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-gradient-to-r from-blue-50/15 to-emerald-50/15 rounded-2xl border border-slate-100/60 select-none">
              <component :is="animatedRate === 100 ? Trophy : Compass"
                         :size="13"
                         :class="animatedRate === 100 ? 'text-amber-500 animate-pulse' : 'text-blue-500'" />
              <span class="text-[10.5px] font-bold text-slate-500">
                {{ todoStats.rate === 100 ? '今日任务全部达成！' : '记录每一天的稳步成长' }}
              </span>
            </div>
          </div>
        </div>

        <!-- 快速日期导航 (已合并日期分页) -->
        <div class="doc-date-nav-card relative overflow-hidden bg-white border border-slate-100 rounded-3xl p-4 shadow-sm h-0 flex-grow min-h-[200px] lg:min-h-0 flex flex-col select-none">
          <!-- 装饰性渐变边条 -->
          <div class="absolute left-0 top-3 bottom-3 w-1 rounded-r-full bg-gradient-to-b from-blue-500 via-blue-500/80 to-emerald-500"></div>

          <!-- 头部标题与分页大小选择 -->
          <div class="flex items-center justify-between mb-3.5 flex-shrink-0">
            <h4 class="text-sm font-bold text-slate-800 flex items-center gap-1.5">
              <Calendar :size="15" class="text-blue-500" />
              <span>快速日期导航</span>
            </h4>

            <select :value="schedulePageSize"
                    class="h-6 rounded-lg border border-slate-200 bg-white px-1.5 text-[10px] font-black text-slate-500 outline-none cursor-pointer"
                    :disabled="loading || loadingSchedulePage || refreshingRecords || loadingSelectedWeeklyReport || importingPreviousWeeklyTodos"
                    title="每页日期数量"
                    @change="changeSchedulePageSize">
              <option v-for="size in schedulePageSizeOptions" :key="size" :value="size">{{ size }}天/页</option>
            </select>
          </div>

          <!-- 中间滚动日期导航列表 -->
          <div class="doc-date-nav-list flex-grow overflow-y-auto pr-1 space-y-1.5 scrollbar-thin min-h-0">
            <button v-for="group in reportGroupedBlocks" :key="group.date"
                    @click="selectRecentDate(group.date)"
                    :aria-current="group.date === selectedCalendarDate ? 'date' : undefined"
                    :disabled="calendarJumping || loadingSchedulePage || refreshingRecords"
                    class="w-full text-left px-2.5 py-1.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-between text-slate-600 hover:bg-blue-50/40 hover:text-blue-600">
              <span class="min-w-0 break-words">{{ formatGroupDate(group.date, { compact: true }) }}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded-md flex-shrink-0 ml-2 bg-slate-100 text-slate-400">
                {{ countGroupBlocks(group) }}行
              </span>
            </button>
          </div>

          <DocMiniCalendar v-model:month="calendarMonth" :today="todayStr" :selected="selectedCalendarDate"
            :days="calendarDays" :loading="calendarLoading" :error="calendarError"
            :busy="calendarJumping || loadingSchedulePage || refreshingRecords"
            @select="selectCalendarDate" @retry="refreshCalendar(true)" />

          <!-- 底部合并的分页控制器 -->
          <div class="border-t border-slate-100/80 pt-2.5 mt-2.5 flex-shrink-0 flex items-center justify-between gap-2">
            <!-- 统计文字 -->
            <div class="text-[10px] font-black text-slate-400/80 dark:text-slate-400 tracking-wider">
              {{ schedulePagination.totalDates }}天 · 共 {{ schedulePagination.totalPages }}页
            </div>

            <!-- 精简翻页控制区 -->
            <div class="flex items-center gap-1.5">
              <!-- 上一页 -->
              <button class="w-6.5 h-6.5 rounded-lg border border-slate-150 bg-white text-slate-500 hover:text-blue-600 hover:border-blue-200 disabled:opacity-35 disabled:hover:text-slate-500 disabled:hover:border-slate-150 flex items-center justify-center transition-all active:scale-95 cursor-pointer disabled:cursor-not-allowed"
                      :disabled="loadingSchedulePage || refreshingRecords || !schedulePagination.hasPrevPage"
                      title="上一页"
                      aria-label="上一页"
                      @click="changeSchedulePage(schedulePagination.page - 1)">
                <ChevronLeft :size="13" stroke-width="2.5" />
              </button>

              <!-- 当前页指示 (精致药丸) -->
              <div class="h-6.5 px-2 bg-slate-50 rounded-lg border border-slate-100/70 flex items-center justify-center select-none">
                <span class="text-[10px] font-black text-slate-600 font-mono">
                  {{ schedulePagination.page }}/{{ schedulePagination.totalPages }}
                </span>
              </div>

              <!-- 下一页 -->
              <button class="w-6.5 h-6.5 rounded-lg border border-slate-150 bg-white text-slate-500 hover:text-blue-600 hover:border-blue-200 disabled:opacity-35 disabled:hover:text-slate-500 disabled:hover:border-slate-150 flex items-center justify-center transition-all active:scale-95 cursor-pointer disabled:cursor-not-allowed"
                      :disabled="loadingSchedulePage || refreshingRecords || !schedulePagination.hasNextPage"
                      title="下一页"
                      aria-label="下一页"
                      @click="changeSchedulePage(schedulePagination.page + 1)">
                <ChevronRight :size="13" stroke-width="2.5" />
              </button>
            </div>
          </div>
        </div>

      </div>

      <!-- 日报记录外层分栏拖拽条：独立于大分类/待办分栏宽度 -->
      <div v-if="activeDocScheduleTab === 'records'"
           class="hidden lg:flex w-5 flex-shrink-0 items-center justify-center self-stretch cursor-col-resize group/records-splitter select-none relative z-20"
           role="separator"
           aria-orientation="vertical"
           title="拖动调整今日任务进度与日报记录区域宽度"
           @mousedown="startResizeRecordsSidebar($event)">
        <div class="w-[2px] h-10 rounded-full bg-slate-200 group-hover/records-splitter:bg-blue-400 group-hover/records-splitter:h-full group-active/records-splitter:bg-blue-500 transition-all duration-300"></div>
      </div>

      <!-- 右栏：核心流式文档书写区域 (独立滚动) -->
      <div ref="recordFlowRef" class="h-full min-w-0 flex-1 doc-schedule-main-flow lg:overflow-y-auto pt-1 pr-1 pb-3 scrollbar-thin">

        <!-- 工具操作栏 -->
        <div v-if="activeDocScheduleTab !== 'links'" class="doc-schedule-toolbar flex items-center justify-between px-2 mb-4 gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span class="text-sm font-semibold text-slate-500 flex items-center gap-1.5 truncate">
              <Notebook v-if="activeDocScheduleTab === 'records'" :size="16" class="text-blue-500 flex-shrink-0" />
              <Lock v-else :size="16" class="text-slate-600 flex-shrink-0" />
              <span>{{ activeDocScheduleTab === 'records' ? '日报记录与本周周报' : 'Private Todo' }}</span>
            </span>
          </div>

          <!-- 保存同步及日期新增 -->
          <div class="doc-toolbar-actions flex items-center gap-3 flex-shrink-0">
            <button type="button" @click="recoveryOpen = true" title="查看保存状态与恢复草稿" aria-live="polite" class="sync-indicator flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold select-none border"
                 :class="{
                   'bg-emerald-50 text-emerald-600 border-emerald-100': displaySyncStatus === 'synced',
                   'bg-blue-50 text-blue-600 border-blue-100': displaySyncStatus === 'saving',
                   'bg-rose-50 text-rose-600 border-rose-100': displaySyncStatus === 'error'
                 }">
              <template v-if="displaySyncStatus === 'synced'">
                <CloudCheck :size="14" stroke-width="2.5" />
                <span>已同步到云端</span>
              </template>
              <template v-else-if="displaySyncStatus === 'saving'">
                <Loader2 :size="13" class="animate-spin text-blue-500" stroke-width="2.5" />
                <span>保存中...</span>
              </template>
              <template v-else>
                <CloudLightning :size="14" stroke-width="2.5" />
                <span v-if="activeDocScheduleTab === 'records'">{{ recoveryNeedsAttention ? '未同步，查看' : '操作失败' }}</span>
                <span v-else>{{ recoveryNeedsAttention ? '编辑未同步，点击处理' : '操作失败，请检查后重试' }}</span>
              </template>
            </button>

            <!-- 重新获取当前页签数据，先完成待保存编辑 -->
            <button type="button"
                    @click="refreshCurrentRecords"
                    :disabled="loading || refreshingRecords || loadingSchedulePage || loadingSelectedWeeklyReport || importingPreviousWeeklyTodos || Boolean(transferringBlockId) || Boolean(movingBlockEdgeId)"
                    :aria-busy="refreshingRecords"
                    :title="activeDocScheduleTab === 'private' ? '刷新 Private Todo' : '刷新日报记录与所选周报'"
                    class="h-9 shrink-0 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-500 shadow-sm transition-colors hover:border-blue-200 hover:text-blue-600 hover:bg-blue-50/40 flex items-center gap-1.5 disabled:cursor-wait disabled:opacity-50">
              <RefreshCw :size="14" :class="{ 'animate-spin': refreshingRecords }" />
              <span>{{ refreshingRecords ? '刷新中...' : '刷新' }}</span>
            </button>

            <!-- 一键展开/折叠最近一周日报卡片 -->
            <button v-if="activeDocScheduleTab === 'records'"
                    @click="toggleRecentWeekCollapse"
                    :disabled="recentWeekDates.length === 0"
                    class="h-9 shrink-0 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-500 shadow-sm transition-colors hover:border-blue-200 hover:text-blue-600 hover:bg-blue-50/40 flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50"
                    :title="recentWeekDates.length === 0
                      ? '当前页近一周（不含今天）暂无日报记录'
                      : `一键${recentWeekAllCollapsed ? '展开' : '折叠'}当前页最近${RECENT_WEEK_DAYS}天（${recentWeekRange.start} 至 ${recentWeekRange.end}，不含今天）的日报卡片，便于回顾近一周工作、撰写周报`">
              <Calendar :size="14" class="text-blue-500" />
              <span>{{ recentWeekAllCollapsed ? '展开近一周' : '折叠近一周' }}</span>
              <span class="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold leading-4 text-slate-400">{{ recentWeekDates.length }}天</span>
            </button>

            <div v-if="activeDocScheduleTab === 'records'" class="doc-weekly-history flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 py-1 shadow-sm">
              <History :size="13" class="text-violet-500" />
              <span class="text-[11px] font-bold text-slate-400">周报历史</span>
              <select v-model="selectedWeeklyPeriodStart"
                      @change="selectWeeklyReport"
                      :disabled="loading || loadingSchedulePage || loadingSelectedWeeklyReport || refreshingRecords || importingPreviousWeeklyTodos || Boolean(transferringBlockId) || categoryMutationBusy"
                      class="max-w-40 border-none bg-transparent text-xs font-bold text-slate-600 outline-none disabled:cursor-wait disabled:opacity-60">
                <option v-if="!weeklyReportHistory.some(report => report.period_start === currentWeekRange.start)" :value="currentWeekRange.start">
                  本周周报
                </option>
                <option v-for="report in weeklyReportHistory"
                        :key="report.period_start"
                        :value="report.period_start">
                  {{ report.period_start === currentWeekRange.start ? '本周周报' : `周报 ${report.period_start}` }}
                </option>
              </select>
              <Loader2 v-if="loadingWeeklyReportHistory" :size="12" class="animate-spin text-slate-400" />
              <Loader2 v-else-if="loadingSelectedWeeklyReport" :size="12" class="animate-spin text-violet-500" />
            </div>

            <!-- 快捷新增日期 -->
            <div v-if="activeDocScheduleTab === 'records'" class="doc-add-date relative">
              <button aria-haspopup="dialog" @click="showAddDatePopover = !showAddDatePopover"
                      :disabled="refreshingRecords"
                      class="bg-blue-600 hover:bg-blue-700 text-white btn-sm rounded-xl px-3 flex items-center gap-1 shadow hover:shadow-md transition-all border-none">
                <Plus :size="15" stroke-width="2.5" />
                <span>添加日期</span>
              </button>

              <dialog v-if="showAddDatePopover" v-report-dialog aria-label="添加日期"
                      class="doc-entry-dialog add-date-popover" @cancel="showAddDatePopover = false" @click.self="showAddDatePopover = false">
                <div class="p-4">
                <p class="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1">
                  <Calendar :size="13" />
                  <span>选择日期</span>
                </p>
                <input v-model="newDateInput" type="date" aria-label="选择日期" class="input input-bordered input-sm w-full rounded-xl text-slate-800 mb-3" />
                <div class="flex justify-end gap-2">
                  <button @click="showAddDatePopover = false" class="btn btn-ghost btn-xs text-slate-400">取消</button>
                  <button @click="handleAddDate" class="bg-blue-600 hover:bg-blue-700 text-white btn-xs px-3 rounded-lg border-none" :disabled="!newDateInput">添加</button>
                </div>
                </div>
              </dialog>
            </div>
          </div>


        </div>

        <template v-if="activeDocScheduleTab === 'links'">
          <div class="doc-links-panel mx-auto w-full rounded-xl border border-slate-100 bg-white">
            <div class="doc-links-heading flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="flex items-center gap-2 text-base font-black text-slate-800">
                  <ExternalLink :size="18" class="text-violet-500" />
                  <span>自定义文档链接</span>
                </h3>
                <p class="mt-1 text-xs">从工作日报顶部打开常用文档，链接会在新标签页中打开。</p>
              </div>
              <button type="button"
                      class="inline-flex h-9 items-center gap-1.5 rounded-xl border border-violet-100 bg-violet-50 px-3 text-xs font-bold text-violet-600 transition-colors hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
                      :disabled="documentLinkDrafts.length >= 8 || savingDocumentLinks"
                      @click="addDocumentLink">
                <Plus :size="14" />
                <span>添加链接</span>
              </button>
            </div>

            <div v-if="loadingDocumentLinks" class="flex items-center justify-center py-16 text-sm font-semibold text-slate-400">
              <Loader2 :size="20" class="mr-2 animate-spin text-violet-500" /> 正在加载链接配置...
            </div>
            <template v-else>
              <div v-if="documentLinkDrafts.length === 0" class="py-16 text-center">
                <ExternalLink :size="26" class="mx-auto mb-3 text-slate-300" />
                <p class="text-sm font-bold text-slate-500">还没有配置文档链接</p>
                <p class="mt-1 text-xs text-slate-400">添加常用文档后，可从工作日报顶部快速打开。</p>
              </div>
              <div v-else class="doc-link-list">
                <div class="doc-link-columns" aria-hidden="true">
                  <span>文档标题</span><span>链接地址</span><span>备注（可选）</span><span>操作</span>
                </div>
                <div v-for="(link, index) in documentLinkDrafts" :key="link.id || `new-${index}`" class="doc-link-entry">
                  <input v-model="link.title" maxlength="64" type="text" placeholder="文档标题" aria-label="文档标题" class="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition-colors focus:border-violet-400 focus:ring-2 focus:ring-violet-100" />
                  <input v-model="link.url" maxlength="2048" type="url" placeholder="https://example.com/document" aria-label="文档链接" class="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition-colors focus:border-violet-400 focus:ring-2 focus:ring-violet-100" />
                  <input v-model="link.note" maxlength="255" type="text" placeholder="备注（悬停提示，可选）" aria-label="文档链接备注" class="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition-colors focus:border-violet-400 focus:ring-2 focus:ring-violet-100" />
                  <div class="flex items-center justify-end gap-1">
                    <button type="button" class="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white hover:text-violet-600 disabled:opacity-30" title="上移" aria-label="上移" :disabled="index === 0" @click="moveDocumentLink(index, -1)"><ArrowUpIcon :size="14" /></button>
                    <button type="button" class="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white hover:text-violet-600 disabled:opacity-30" title="下移" aria-label="下移" :disabled="index === documentLinkDrafts.length - 1" @click="moveDocumentLink(index, 1)"><ArrowDownIcon :size="14" /></button>
                    <button type="button" class="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white hover:text-rose-600" title="删除" aria-label="删除" @click="removeDocumentLink(index)"><Trash2 :size="14" /></button>
                  </div>
                </div>
              </div>
              <div class="doc-links-footer flex items-center justify-between gap-2">
                <span class="text-xs font-semibold text-slate-400">{{ documentLinkDrafts.length }}/8 个链接</span>
                <button type="button" class="inline-flex h-9 items-center gap-1.5 rounded-xl bg-violet-600 px-4 text-xs font-bold text-white shadow-sm transition-colors hover:bg-violet-700 disabled:cursor-wait disabled:opacity-60" :disabled="savingDocumentLinks" @click="saveDocumentLinks">
                  <Loader2 v-if="savingDocumentLinks" :size="14" class="animate-spin" />
                  <Check v-else :size="14" />
                  <span>{{ savingDocumentLinks ? '正在保存...' : '保存链接' }}</span>
                </button>
              </div>
            </template>
          </div>
        </template>

        <template v-else>
        <!-- 空白/加载占位 -->
        <div v-if="loading" class="flex flex-col items-center justify-center py-24 bg-white/40 backdrop-blur border border-white/20 rounded-3xl">
          <span class="loading loading-spinner loading-lg text-primary mb-3"></span>
          <p class="text-sm text-slate-500 font-semibold">正在载入文稿...</p>
        </div>

        <!-- 日程主卡片流 -->
        <div v-else class="report-dates space-y-4">

          <template v-for="group in visibleGroupedBlocks" :key="group.date">
            <div :id="`date-section-${group.date}`"
                 :inert="isWeeklyReportDate(group.date) && (loadingSelectedWeeklyReport || importingPreviousWeeklyTodos) ? '' : null"
                 :aria-busy="isWeeklyReportDate(group.date) && (loadingSelectedWeeklyReport || importingPreviousWeeklyTodos)"
                 class="date-paper border rounded-3xl shadow-sm hover:shadow-md transition-all relative overflow-hidden"
                 :class="[
                   group.date === '2099-12-31'
                     ? 'bg-slate-50/10 border-slate-200/80 shadow-sm'
                     : group.date === displayedWeeklyReportDate
                       ? 'date-paper-weekly bg-violet-50/55 border-violet-200/80 shadow-violet-950/5'
                       : 'bg-white border-slate-100',
                   collapsedDates.has(group.date) ? 'py-2.5 px-5' : 'p-5'
                 ]">

              <div v-if="loadingSelectedWeeklyReport && group.date === displayedWeeklyReportDate"
                   class="absolute inset-0 z-20 flex items-center justify-center bg-white/75 backdrop-blur-[1px]"
                   aria-live="polite"
                   aria-label="正在切换周报">
                <div class="flex items-center gap-2 rounded-xl border border-violet-100 bg-white px-4 py-2 text-xs font-bold text-violet-600 shadow-sm">
                  <Loader2 :size="15" class="animate-spin" />
                  <span>正在加载周报...</span>
                </div>
              </div>

              <!-- 日期分区头部 -->
              <div class="daily-report-header flex flex-wrap items-center gap-x-3 gap-y-2 select-none md:flex-nowrap"
                   :class="collapsedDates.has(group.date) ? 'pb-0 mb-0' : 'border-b border-slate-100 pb-2 mb-3'">
                <div @click="toggleCollapseDate(group.date)"
                     @keydown.enter.prevent="toggleCollapseDate(group.date)"
                     @keydown.space.prevent="toggleCollapseDate(group.date)"
                     class="daily-report-title flex w-full flex-shrink-0 items-center gap-2 cursor-pointer text-slate-800 transition-colors hover:text-primary md:w-auto"
                     role="button"
                     tabindex="0"
                     :aria-expanded="!collapsedDates.has(group.date)">
                  <component :is="collapsedDates.has(group.date) ? ChevronRight : ChevronDown" :size="18" class="text-slate-400" />
                  <Lock v-if="group.date === '2099-12-31'" :size="18" class="text-slate-400 flex-shrink-0" />
                  <h3 class="whitespace-nowrap text-base font-extrabold leading-6 tracking-tight text-slate-800">
                    {{ formatGroupDate(group.date) }}
                  </h3>
                  <span v-if="group.date === displayedWeeklyReportDate"
                        class="weekly-report-badge flex-shrink-0 whitespace-nowrap rounded-md border border-violet-200 bg-white/70 px-2 py-0.5 text-[11px] font-extrabold leading-4 text-violet-600">
                    周报
                  </span>
                  <span class="report-count flex-shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold leading-4"
                        :class="group.date === '2099-12-31' ? 'bg-slate-100 text-slate-500' : (group.date === displayedWeeklyReportDate ? 'bg-white/70 text-violet-400' : 'bg-slate-50 text-slate-400')">
                    {{ countGroupBlocks(group) }} 行<span class="report-count-unit">记录</span>
                  </span>
                </div>

                <!-- 右侧控制区：复制日报与添加分类 -->
                <div class="daily-report-actions flex min-w-0 flex-1 items-center justify-start gap-0.5 overflow-x-auto scrollbar-none md:justify-end">
                  <!-- 复制到钉钉日报按钮 (常驻，高兼容富文本表格格式) -->
                  <button v-if="!isProtectedWorkspaceDate(group.date)"
                          @click="handleCopyLogReport(group)"
                          class="btn btn-ghost btn-xs h-7 min-h-7 shrink-0 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium flex items-center gap-1 transition-all"
                          :class="copiedLogDateStr === group.date ? 'text-emerald-600 bg-emerald-50 border border-emerald-100' : 'text-slate-500 hover:text-blue-600 hover:bg-blue-50/50'"
                          title="复制到钉钉日报（高兼容富文本表格格式）">
                    <component :is="copiedLogDateStr === group.date ? Check : FileText" :size="13" />
                    <span>{{ copiedLogDateStr === group.date ? '已复制！' : '复制到钉钉日报' }}</span>
                  </button>

                  <!-- 导入上日未完成待办按钮 (仅在当天展示) -->
                  <button v-if="group.date === todayStr"
                          @click="openUnfinishedTodoImporter"
                          class="btn btn-ghost btn-xs h-7 min-h-7 shrink-0 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium flex items-center gap-1 transition-all text-slate-500 hover:text-indigo-600 hover:bg-indigo-50/50"
                          title="导入上次未完成待办">
                    <component :is="History" :size="13" />
                    <span>导入上次未完成待办</span>
                  </button>

                  <button v-if="group.date === displayedWeeklyReportDate && selectedWeeklyPeriodStart === currentWeekRange.start"
                          @click="importPreviousWeeklyUnfinishedTodos"
                          class="btn btn-ghost btn-xs h-7 min-h-7 shrink-0 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium flex items-center gap-1 transition-all text-slate-500 hover:text-violet-600 hover:bg-violet-50/50 disabled:cursor-wait disabled:opacity-60"
                          :disabled="importingPreviousWeeklyTodos || loadingSelectedWeeklyReport || refreshingRecords || loadingSchedulePage || Boolean(transferringBlockId) || categoryMutationBusy"
                          title="一键引入上次周报未完成待办">
                    <Loader2 v-if="importingPreviousWeeklyTodos" :size="13" class="animate-spin" />
                    <History v-else :size="13" />
                    <span>{{ importingPreviousWeeklyTodos ? '正在引入...' : '引入上次未完成内容' }}</span>
                  </button>

                  <button v-if="group.date === todayStr"
                          @click="openLastReportCategoryImporter"
                          class="btn btn-ghost btn-xs h-7 min-h-7 shrink-0 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium flex items-center gap-1 transition-all text-slate-500 hover:text-blue-600 hover:bg-blue-50/50"
                          title="选择上次日报的大分类或子分类导入到今天">
                    <component :is="FolderPlus" :size="13" />
                    <span>导入上次分类</span>
                  </button>

                  <!-- 编辑以往/完成编辑按钮 (仅历史日期显示) -->
                  <button v-if="group.date !== todayStr && !isProtectedWorkspaceDate(group.date)" @click="toggleDateEditable(group.date)"
                          class="btn btn-xs h-7 min-h-7 shrink-0 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium flex items-center gap-1 transition-all shadow-sm"
                          :class="isDateEditable(group.date) ? 'bg-emerald-600 text-white hover:bg-emerald-700 border-none' : 'text-slate-500 bg-slate-100/60 hover:text-blue-600 hover:bg-blue-50/50'">
                    <component :is="Edit3" :size="13" />
                    <span>{{ isDateEditable(group.date) ? '完成编辑' : '编辑以往' }}</span>
                  </button>

                  <!-- 删除当天按钮 (仅在当前日期可编辑且内容全空时显示) -->
                  <button v-if="!isProtectedWorkspaceDate(group.date) && isDateEditable(group.date) && isDailyReportEmpty(group)"
                          @click="removeDailyReport(group.date)"
                          class="btn btn-ghost btn-xs h-7 min-h-7 shrink-0 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium flex items-center gap-1 transition-all text-rose-500 hover:text-rose-600 hover:bg-rose-50 border border-rose-100/80"
                          title="删除该日期的空日报记录">
                    <Trash2 :size="13" />
                    <span>删除当天</span>
                  </button>

                </div>

                <!-- 日期内的大分类创建 (仅展开且可编辑时显示，移出 overflow 容器避免弹层被裁剪) -->
                <div v-show="!collapsedDates.has(group.date) && isDateEditable(group.date)" class="relative flex-shrink-0 border-l border-slate-100 pl-2">
                  <button aria-haspopup="dialog" @click="showAddParentCategoryPopover[group.date] = !showAddParentCategoryPopover[group.date]"
                          class="btn btn-ghost btn-xs h-7 min-h-7 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium text-slate-500 hover:text-blue-600 hover:bg-blue-50/50 flex items-center gap-1">
                    <FolderPlus :size="13" />
                    <span>添加大分类</span>
                  </button>

                  <dialog v-if="showAddParentCategoryPopover[group.date]" v-report-dialog aria-label="添加大分类"
                          class="doc-entry-dialog doc-category-popover" @cancel="showAddParentCategoryPopover[group.date] = false"
                          @click.self="showAddParentCategoryPopover[group.date] = false">
                    <div class="p-4">
                    <p class="text-[10px] font-bold text-slate-400 mb-1.5">输入自定义大分类名称</p>
                    <input v-model="newParentCategoryInput" type="text" placeholder="例如: 工作、个人、娱乐"
                           class="input input-bordered input-xs w-full text-slate-800 rounded-lg mb-2"
                           aria-label="大分类名称"
                           @keyup.enter="createParentCategoryForDate(group.date)" />
                    <div class="flex justify-end gap-1.5">
                      <button @click="showAddParentCategoryPopover[group.date] = false" class="btn btn-ghost btn-xs text-[10px] text-slate-400">取消</button>
                      <button @click="createParentCategoryForDate(group.date)" class="bg-blue-600 hover:bg-blue-700 text-white btn-xs px-2.5 rounded-md border-none" :disabled="!newParentCategoryInput.trim()">创建</button>
                    </div>
                    </div>
                  </dialog>
                </div>
            </div>

            <!-- 大分类与子分类级联渲染 (优化间距与边界清晰度) -->
            <div v-show="!collapsedDates.has(group.date)" class="report-parents space-y-4 divide-y divide-slate-200 dark:divide-slate-700">
              <div v-for="pCat in group.parentCategories" :key="pCat.name"
                   class="parent-category-block flex flex-col md:flex-row gap-0 pt-4 first:pt-0 items-start relative"
                   :style="{ '--left-col-width': leftColWidth + 'px' }">

                <!-- 左侧：大标签控制卡片 (缩减内边距与行高以降低卡片高度) -->
                <div class="parent-category-card w-full md:w-[var(--left-col-width)] md:sticky md:top-6 self-start bg-white border border-slate-100 hover:border-blue-500/30 rounded-2xl transition-all duration-300 shadow-sm hover:shadow-md hover:-translate-y-0.5 relative group/parent-card flex-shrink-0"
                     :class="[
                       collapsedParentCategories.has(`${group.date}_${pCat.name}`)
                         ? 'py-2 pl-6 pr-3 space-y-0'
                          : 'py-3 pl-6 pr-3.5 space-y-2'
                     ]">
                  <!-- 渐变竖线 -->
                  <div class="absolute left-0 w-1 rounded-r-full bg-gradient-to-b from-blue-500 via-blue-500/80 to-emerald-500"
                       :class="collapsedParentCategories.has(`${group.date}_${pCat.name}`) ? 'top-2 bottom-2' : 'top-3 bottom-3'"></div>

                  <!-- 第一行：大标签名字 and 折叠 -->
                  <div class="report-parent-title flex justify-between w-full"
                       :class="collapsedParentCategories.has(`${group.date}_${pCat.name}`) ? 'items-center' : 'items-start'">
                    <div class="flex items-center gap-1.5 w-full"
                         :class="collapsedParentCategories.has(`${group.date}_${pCat.name}`) ? '' : 'items-start'">
                      <!-- 折叠触发区域：小箭头与文件夹图标 -->
                      <button type="button" :aria-label="pCat.name" :aria-expanded="!collapsedParentCategories.has(`${group.date}_${pCat.name}`)"
                              @click="toggleCollapseParentCategory(group.date, pCat.name)"
                           class="flex items-center gap-1 cursor-pointer text-slate-400 hover:text-blue-600 transition-colors select-none"
                           :class="collapsedParentCategories.has(`${group.date}_${pCat.name}`) ? '' : 'mt-1'">
                        <component :is="collapsedParentCategories.has(`${group.date}_${pCat.name}`) ? ChevronRight : ChevronDown" :size="16" class="flex-shrink-0" />
                        <component :is="Folder" :size="16" class="text-blue-500/70 flex-shrink-0" />
                      </button>

                      <!-- 输入重命名 -->
                      <div class="flex-grow min-w-0">
                        <input v-if="editingParentCategoryKey === `${group.date}_${pCat.name}`"
                               :id="`parent-cat-input-${group.date}-${pCat.name}`"
                               v-model="editingParentCategoryValue"
                               type="text"
                               class="input input-bordered input-xs w-full rounded-md text-[18px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 px-1.5 h-7.5"
                               @click.stop
                               @blur="saveParentCategoryRename(group.date, pCat.name)"
                               @keyup.enter="saveParentCategoryRename(group.date, pCat.name)" />

                        <!-- 静态文本展示 -->
                        <span v-else
                              class="font-black text-slate-700 transition-colors text-[18px] leading-snug tracking-wider break-all whitespace-normal block select-text"
                              :class="isDateEditable(group.date) ? 'hover:text-blue-600 cursor-pointer' : 'cursor-default'"
                              :title="isDateEditable(group.date) ? '双击重命名' : ''"
                              @dblclick.stop="isDateEditable(group.date) ? startEditParentCategory(group.date, pCat.name, $event) : null">
                          {{ pCat.name }}
                        </span>
                      </div>
                    </div>
                  </div>

                  <!-- 第二行：统计信息与微型进度条 (整合压缩在一至两行，大大降低垂直空间) -->
                  <div v-show="!collapsedParentCategories.has(`${group.date}_${pCat.name}`)" class="report-parent-summary space-y-1">
                    <div class="flex items-center justify-between text-xs text-slate-400 font-bold uppercase tracking-wide px-0.5">
                      <span>{{ pCat.categories.reduce((acc, c) => acc + c.blocks.length, 0) }}行记录</span>
                      <span v-if="getParentCatTodoStats(pCat).total > 0" class="text-emerald-600">
                        {{ getParentCatTodoStats(pCat).completed }}/{{ getParentCatTodoStats(pCat).total }}
                      </span>
                    </div>

                    <!-- 极细进度条 -->
                    <div v-if="getParentCatTodoStats(pCat).total > 0" class="h-[3px] bg-slate-100 rounded-full overflow-hidden w-full">
                      <div class="h-full bg-gradient-to-r from-blue-500 to-emerald-500 rounded-full transition-all duration-500 ease-out"
                           :style="{ width: `${getParentCatTodoStats(pCat).rate}%` }"></div>
                    </div>
                  </div>

                  <!-- 第三行：管理及快捷操作按钮栏 (仅可编辑时显示) -->
                  <div v-if="isDateEditable(group.date) && !collapsedParentCategories.has(`${group.date}_${pCat.name}`)" class="report-parent-actions flex items-center justify-between border-t border-slate-100 pt-1.5 select-none">
                    <div class="flex items-center gap-1">
                      <!-- 新建文本行 -->
                      <button @click="createDirectBlockForParent(group.date, pCat.name, 'text')"
                              class="p-1 rounded-md text-slate-400 hover:bg-blue-50/60 hover:text-blue-600 border border-transparent hover:border-blue-100/30 transition-all scale-100 active:scale-95"
                              title="新建文本行">
                        <component :is="TextIcon" :size="12" />
                      </button>

                      <!-- 新建待办行 -->
                      <button @click="createDirectBlockForParent(group.date, pCat.name)"
                              class="p-1 rounded-md text-slate-400 hover:bg-blue-50/60 hover:text-blue-600 border border-transparent hover:border-blue-100/30 transition-all scale-100 active:scale-95"
                              title="新建待办行">
                        <component :is="CheckSquare" :size="12" />
                      </button>

                      <!-- 分隔竖线 -->
                      <span class="w-[1px] h-3 bg-slate-100 mx-0.5"></span>

                      <!-- 新增子分类按钮 -->
                      <div class="relative">
                        <button aria-haspopup="dialog" @click="showAddCategoryPopover[`${group.date}_${pCat.name}`] = !showAddCategoryPopover[`${group.date}_${pCat.name}`]"
                                class="p-1 rounded-md text-slate-400 hover:bg-blue-50/60 hover:text-blue-600 border border-transparent hover:border-blue-100/30 transition-all scale-100 active:scale-95"
                                title="添加子分类">
                          <Plus :size="12" />
                        </button>

                        <dialog v-if="showAddCategoryPopover[`${group.date}_${pCat.name}`]" v-report-dialog
                                class="doc-entry-dialog doc-category-popover" aria-label="添加子分类"
                                @cancel="showAddCategoryPopover[`${group.date}_${pCat.name}`] = false"
                                @click.self="showAddCategoryPopover[`${group.date}_${pCat.name}`] = false">
                          <div class="p-4">
                          <p class="text-[10px] font-bold text-slate-400 mb-1.5">输入子分类名称</p>
                          <input v-model="newCategoryInput" type="text" placeholder="例如: 需求、Bug、其他"
                                 class="input input-bordered input-xs w-full text-slate-800 rounded-lg mb-2"
                                 aria-label="子分类名称"
                                 @keyup.enter="createCategoryForDate(group.date, pCat.name)" />
                          <div class="flex justify-end gap-1.5">
                            <button @click="showAddCategoryPopover[`${group.date}_${pCat.name}`] = false" class="btn btn-ghost btn-xs text-[10px] text-slate-400">取消</button>
                            <button @click="createCategoryForDate(group.date, pCat.name)" class="bg-blue-600 hover:bg-blue-700 text-white btn-xs px-2.5 rounded-md border-none" :disabled="!newCategoryInput.trim()">创建</button>
                          </div>
                          </div>
                        </dialog>
                      </div>

                      <!-- 上移大分类 -->
                      <button @click="moveParentCategory(group, pCat.name, 'up')"
                              class="p-1 rounded-md text-slate-400 hover:bg-blue-50/60 hover:text-blue-600 border border-transparent hover:border-blue-100/30 transition-all scale-100 active:scale-95"
                              title="上移大分类"
                              :disabled="group.parentCategories.indexOf(pCat) === 0"
                              :class="{ 'opacity-20 cursor-not-allowed': group.parentCategories.indexOf(pCat) === 0 }">
                        <ArrowUpIcon :size="12" />
                      </button>
                      <!-- 下移大分类 -->
                      <button @click="moveParentCategory(group, pCat.name, 'down')"
                              class="p-1 rounded-md text-slate-400 hover:bg-blue-50/60 hover:text-blue-600 border border-transparent hover:border-blue-100/30 transition-all scale-100 active:scale-95"
                              title="下移大分类"
                              :disabled="group.parentCategories.indexOf(pCat) === group.parentCategories.length - 1"
                              :class="{ 'opacity-20 cursor-not-allowed': group.parentCategories.indexOf(pCat) === group.parentCategories.length - 1 }">
                        <ArrowDownIcon :size="12" />
                      </button>
                    </div>

                    <!-- 删除大分类 -->
                    <button @click="removeParentCategory(group.date, pCat.name)"
                            class="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50/60 transition-all scale-100 active:scale-95"
                            title="删除大分类">
                      <Trash2 :size="12" />
                    </button>
                  </div>
                </div>

                <!-- 拖拽滑块 (Splitter) -->
                <div class="category-splitter hidden md:flex items-center justify-center w-5 self-stretch cursor-col-resize group/splitter select-none relative z-10"
                     @mousedown="startResizeLeftCol($event)">
                  <!-- 高高亮能量线 -->
                  <div class="w-[2px] h-8 rounded-full bg-slate-200 group-hover/splitter:bg-blue-400 group-hover/splitter:h-full group-active/splitter:bg-blue-500 transition-all duration-300"></div>
                </div>

                <!-- 右侧：子分类级联及日程任务流 -->
                <div v-show="!collapsedParentCategories.has(`${group.date}_${pCat.name}`)" class="report-categories flex-grow min-w-0 space-y-2">
                  <div v-for="category in pCat.categories" :key="category.key" class="category-block space-y-1">

                    <!-- 子分类折叠小头部 (常规分类隐藏) -->
                    <div v-if="showCategoryHeader(group, pCat, category)"
                         class="category-header flex items-center justify-between py-1 px-3 bg-slate-50/50 hover:bg-slate-50 border border-slate-100/50 rounded-xl cursor-pointer select-none group/cat-header"
                         :data-stage="getCategoryMeta(group.date, pCat.name, category.name)?.stage"
                         @click="toggleCollapseCategory(group.date, pCat.name, category.name)">
                      <div class="category-header-title flex items-center gap-1.5 text-sm font-bold text-slate-650">
                        <button type="button" class="report-category-toggle" :aria-label="category.name"
                                :aria-expanded="!collapsedCategories.has(`${group.date}_${pCat.name}_${category.name}`)">
                          <component :is="collapsedCategories.has(`${group.date}_${pCat.name}_${category.name}`) ? ChevronRight : ChevronDown" :size="16" class="text-slate-400 shrink-0" />
                        </button>

                        <input v-if="editingCategoryKey === `${group.date}_${pCat.name}_${category.name}`"
                               :id="`sub-cat-input-${group.date}-${pCat.name}-${category.name}`"
                               v-model="editingCategoryValue"
                               type="text"
                               class="input input-bordered input-xs min-w-[260px] md:min-w-[360px] max-w-[500px] rounded-md text-base text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 px-1.5 py-0.5 h-7.5"
                               @click.stop
                               @blur="saveCategoryRename(group.date, pCat.name, category.name)"
                               @keyup.enter="saveCategoryRename(group.date, pCat.name, category.name)" />

                        <span v-else
                              class="category-title-label bg-slate-50 text-slate-600 border border-slate-200/30 pl-3 pr-3.5 py-1 rounded-full text-[18px] font-bold inline-flex items-center gap-1 transition-all group/cat select-text"
                              :class="isDateEditable(group.date) ? 'hover:bg-blue-50/80 hover:text-blue-600 cursor-pointer' : 'cursor-default'"
                              :title="isDateEditable(group.date) ? '双击或通过更多操作重命名' : ''"
                              @dblclick.stop="isDateEditable(group.date) ? startEditCategory(group.date, pCat.name, category.name, $event) : null">
                          <!-- 轻雅小圆点 -->
                          <span class="w-2 h-2 shrink-0 rounded-full bg-blue-500/70"></span>
                          <span class="category-title-text">{{ category.name }}</span>
                        </span>

                        <DocCategoryStagePicker v-if="supportsCategoryStatus(group.date)"
                                                :meta="getCategoryMeta(group.date, pCat.name, category.name)"
                                                :editable="isDateEditable(group.date) && !categoryMutationBusy && !categoryMetaError"
                                                :saving="isCategorySaving(group.date, pCat.name, category.name)"
                                                :error="getCategoryDraft(group.date, pCat.name, category.name)?.error"
                                                :conflict="getCategoryDraft(group.date, pCat.name, category.name)?.status === 'conflict'"
                                                :current="getCategoryDraft(group.date, pCat.name, category.name)?.current"
                                                @save="value => saveCategoryStage(group.date, pCat.name, category.name, value)"
                                                @replace="value => saveCategoryStage(group.date, pCat.name, category.name, value, true)"
                                                @discard="discardCategoryDraft(group.date, pCat.name, category.name)" />
                        <span class="report-category-count shrink-0 whitespace-nowrap text-[13px] text-slate-400 font-semibold">{{ category.name === '常规' ? pCat.categories.filter(item => item.name === '常规').reduce((sum, item) => sum + item.blocks.length, 0) : category.blocks.length }} 行</span>
                      </div>

                      <!-- 子分类与待办行共用浮动操作菜单，只为入口保留宽度。 -->
                      <div v-if="isDateEditable(group.date)" class="category-header-actions daily-report-more" @click.stop>
                        <button type="button"
                                :id="`daily-report-more-${getCategoryActionsId(group.date, pCat.name, category.name)}`"
                                class="daily-report-more-trigger" title="子分类更多操作" aria-label="子分类更多操作"
                                :aria-expanded="openRowActionsId === getCategoryActionsId(group.date, pCat.name, category.name)"
                                :aria-controls="`daily-report-actions-${getCategoryActionsId(group.date, pCat.name, category.name)}`"
                                @click="toggleRowActions(getCategoryActionsId(group.date, pCat.name, category.name), $event)">
                          <Ellipsis :size="16" />
                        </button>
                        <Teleport to="body">
                        <div v-if="openRowActionsId === getCategoryActionsId(group.date, pCat.name, category.name)"
                             :id="`daily-report-actions-${getCategoryActionsId(group.date, pCat.name, category.name)}`"
                             class="daily-report-row-command-bar doc-schedule-theme" :style="rowActionsPosition"
                             :class="{ 'daily-report-row-command-bar-expanded': showMoveCategoryPopover === getMoveCategoryPopoverKey(group.date, pCat.name, category.name) }"
                             role="group" aria-label="子分类操作" @click.stop>
                        <button type="button" class="daily-report-action-transfer rounded-md"
                                @click="closeRowActions(); startEditCategory(group.date, pCat.name, category.name, $event)">
                          <Edit3 :size="13" /><span>重命名</span>
                        </button>
                        <button v-if="isWeeklyReportDate(group.date)" type="button"
                                class="daily-report-action-transfer daily-report-category-transfer rounded-md disabled:opacity-50 disabled:cursor-wait"
                                title="将整个子分类移到今日日报" aria-label="将整个子分类移到今日日报"
                                :disabled="Boolean(transferringBlockId) || loadingSelectedWeeklyReport || categoryMutationBusy"
                                @click="requestWeeklyCategoryTransfer(group, pCat.name, category); closeRowActions()">
                          <ArrowRightLeft :size="13" /><span>移到今日日报</span>
                        </button>
                          <button v-if="group.date === todayStr" type="button"
                                  class="daily-report-action-transfer daily-report-category-to-weekly rounded-md disabled:opacity-50 disabled:cursor-wait"
                                  :disabled="Boolean(transferringBlockId) || loadingSelectedWeeklyReport || categoryMutationBusy"
                                  title="将整个子分类及其下所有记录移到本周周报"
                                  @click="moveDailyCategoryToWeekly(group, pCat.name, category); closeRowActions()">
                            <ArrowRightLeft :size="13" /><span>移到本周周报</span>
                          </button>
                        <!-- 移至同一日期/周期内的其他大分类 -->
                        <div class="relative">
                          <button @click="showMoveCategoryPopover = (showMoveCategoryPopover === getMoveCategoryPopoverKey(group.date, pCat.name, category.name) ? null : getMoveCategoryPopoverKey(group.date, pCat.name, category.name))"
                                  class="daily-report-action-category rounded-md"
                                  title="移至其他大分类"
                                  aria-label="移至其他大分类">
                            <Folder :size="13" /><span>移至其他大分类</span>
                          </button>

                          <div v-if="showMoveCategoryPopover === getMoveCategoryPopoverKey(group.date, pCat.name, category.name)"
                               class="daily-report-category-options mt-1 p-2 bg-white border border-slate-100 rounded-lg text-left">
                            <p class="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">移至当前日期的其他大分类</p>
                            <div v-if="getMovableParentCategories(group, pCat.name).length > 0" class="max-h-36 space-y-1 overflow-y-auto pr-0.5 scrollbar-thin">
                              <button v-for="targetParentName in getMovableParentCategories(group, pCat.name)"
                                      :key="targetParentName"
                                      @click="moveSubcategoryToParent(group, pCat.name, category.name, targetParentName); closeRowActions()"
                                      :disabled="movingSubcategoryKey === getMoveCategoryPopoverKey(group.date, pCat.name, category.name)"
                                      class="w-full rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 transition-colors disabled:cursor-wait disabled:opacity-60">
                                <span v-if="movingSubcategoryKey === getMoveCategoryPopoverKey(group.date, pCat.name, category.name)" class="inline-flex items-center gap-1">
                                  <Loader2 :size="11" class="animate-spin" />
                                  移动中...
                                </span>
                                <span v-else>{{ targetParentName }}</span>
                              </button>
                            </div>
                            <p v-else class="py-1 text-[10px] font-medium text-slate-400">当前日期暂无其他大分类</p>
                            <button @click="showMoveCategoryPopover = null"
                                    class="mt-2 text-[10px] font-semibold text-slate-400 hover:text-slate-600">
                              关闭
                            </button>
                          </div>
                        </div>

                        <div class="daily-report-action-pair" role="group" aria-label="调整分类位置">
                        <button @click="moveCategory(group, pCat.name, category, 'up'); closeRowActions()"
                                class="daily-report-action-up rounded-md"
                                title="上移分类"
                                :disabled="pCat.categories.indexOf(category) === 0"
                                :class="{ 'opacity-30 cursor-not-allowed': pCat.categories.indexOf(category) === 0 }">
                          <ArrowUpIcon :size="13" /><span>上移</span>
                        </button>
                        <button @click="moveCategory(group, pCat.name, category, 'down'); closeRowActions()"
                                class="daily-report-action-down rounded-md"
                                title="下移分类"
                                :disabled="pCat.categories.indexOf(category) === pCat.categories.length - 1"
                                :class="{ 'opacity-30 cursor-not-allowed': pCat.categories.indexOf(category) === pCat.categories.length - 1 }">
                          <ArrowDownIcon :size="13" /><span>下移</span>
                        </button>
                        </div>
                        <!-- 删除子分类 -->
                        <div class="h-px bg-slate-100 my-1"></div>
                        <button @click="removeCategory(group.date, pCat.name, category.name); closeRowActions()"
                                class="daily-report-action-delete rounded-md"
                                title="删除子分类">
                          <Trash2 :size="13" /><span>删除子分类</span>
                        </button>
                        </div>
                        </Teleport>
                      </div>
                    </div>

                    <!-- 分类内容：行列表 (常规分类不需要头部与左边距缩进) -->
                    <div v-show="!collapsedCategories.has(`${group.date}_${pCat.name}_${category.name}`)"
                         class="report-lines space-y-0.5"
                         :class="{ 'pl-1.5': category.name !== '常规' }">
                      <div v-for="block in category.blocks" :key="block.id"
                           class="daily-report-row group/row flex items-start gap-3 py-0.5 px-2.5 rounded-xl hover:bg-slate-50/65 transition-[background-color] relative">

                        <!-- 激活高亮边框条 -->
                        <div class="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-gradient-to-b from-blue-500 to-emerald-500 transition-all duration-300 transform scale-y-75 opacity-0"
                             :class="{ 'opacity-100 scale-y-100': activeBlockId === block.id }"></div>

                        <!-- 快捷转换类型 -->
                        <div v-if="isDateEditable(group.date)" class="daily-report-type-toggle flex items-center opacity-0 group-hover/row:opacity-100 transition-opacity duration-200 mt-1 select-none pr-1">
                          <button @click="toggleBlockType(block)"
                                  class="p-1 rounded-md text-slate-400 hover:bg-blue-50/60 hover:text-blue-600 transition-colors"
                                  :title="block.block_type === 'text' ? '转为代办' : '转为普通文本'">
                            <component :is="block.block_type === 'text' ? CheckSquare : TextIcon" :size="14" />
                          </button>
                        </div>

                        <!-- 复选框 -->
                        <div v-if="block.block_type === 'todo'" class="daily-report-todo-toggle-wrap mt-1 flex-shrink-0 mr-1 select-none">
                          <button @click="isDateEditable(group.date) ? toggleTodo(block) : null"
                                  class="daily-report-todo-toggle w-5 h-5 rounded-full border flex items-center justify-center transition-all duration-300"
                                  :class="[
                                    block.completed
                                      ? 'bg-blue-600 border-blue-600 text-white shadow shadow-blue-600/20'
                                      : 'border-slate-300 bg-white',
                                    isDateEditable(group.date)
                                      ? 'hover:border-blue-500 scale-100 active:scale-90 cursor-pointer'
                                      : 'cursor-default pointer-events-none'
                                  ]">
                            <Check v-if="block.completed" :size="12" stroke-width="4" />
                          </button>
                        </div>

                        <!-- 文本框：更多菜单展开时不改变正文宽度 -->
                        <div class="daily-report-row-content flex-grow">
                          <textarea
                            :ref="el => setTextareaRef(block.id, el)"
                            v-model="block.content"
                            rows="1"
                            spellcheck="false"
                            class="w-full bg-transparent resize-none border-none p-0 text-slate-800 text-[17px] leading-relaxed placeholder-slate-350"
                            :readonly="!isDateEditable(group.date)"
                            :class="[
                              { 'line-through text-slate-400 opacity-50': block.block_type === 'todo' && block.completed },
                              isDateEditable(group.date) ? '' : 'cursor-default select-text'
                            ]"
                            :placeholder="isDateEditable(group.date) ? '输入内容，Ctrl+回车新增块，回车换行...' : ''"
                            @input="adjustHeight($event.target); saveBlockContentDebounced(block)"
                            @keydown="isDateEditable(group.date) ? handleKeydown($event, block) : null"
                            @focus="isDateEditable(group.date) ? activeBlockId = block.id : null"
                            @blur="handleBlur(block)"
                          ></textarea>
                        </div>

                        <!-- 同行仅保留更多入口和时间，完整操作在浮层中显示 -->
                        <div v-if="isDateEditable(group.date) || (block.block_type === 'todo' && block.todo_time)"
                             class="daily-report-row-tools relative flex items-center gap-1.5 select-none"
                             :class="{ 'daily-report-tools-open': openRowActionsId === block.id }">
                          <div v-if="isDateEditable(group.date)" class="daily-report-more relative">
                            <button type="button" :id="`daily-report-more-${block.id}`"
                                    class="daily-report-more-trigger"
                                    title="更多操作" aria-label="更多操作"
                                    :aria-expanded="openRowActionsId === block.id"
                                    :aria-controls="`daily-report-actions-${block.id}`"
                                    @click="toggleRowActions(block.id, $event)">
                              <Ellipsis :size="16" />
                            </button>
                            <Teleport to="body">
                            <div v-if="openRowActionsId === block.id"
                                 :id="`daily-report-actions-${block.id}`"
                                 class="daily-report-row-command-bar doc-schedule-theme"
                                 :style="rowActionsPosition"
                                 :class="{ 'daily-report-row-command-bar-expanded': showChangeCategoryPopover === block.id }"
                                 role="group" aria-label="此行操作">

                            <!-- 转移分类气泡 -->
                            <div class="relative">
                              <button @click="showChangeCategoryPopover = (showChangeCategoryPopover === block.id ? null : block.id)"
                                      class="daily-report-action-category p-1 rounded-md transition-colors"
                                      title="移动到分类...">
                                <Tag :size="13" /><span>移动分类</span>
                              </button>

                              <!-- 转移分类弹出面板 -->
                              <div v-if="showChangeCategoryPopover === block.id"
                                   class="daily-report-category-options mt-1 p-2 bg-white border border-slate-100 rounded-lg text-left">
                                <p class="text-[9px] font-bold text-slate-400 mb-1.5 uppercase tracking-wide">移动此行至分类</p>
                                <div class="space-y-1 max-h-[100px] overflow-y-auto pr-0.5 mb-2 scrollbar-thin">
                                  <button v-for="pair in getExistCategoryPairs(block.schedule_date)" :key="`${pair.parent}/${pair.sub}`"
                                          @click="changeBlockCategory(block, pair.parent, pair.sub)"
                                          class="w-full text-left px-2 py-1 text-[11px] rounded hover:bg-slate-50 text-slate-600 flex items-center justify-between">
                                    <span>{{ pair.parent }}/{{ pair.sub }}</span>
                                    <span v-if="pair.parent === (block.parent_category || '默认') && pair.sub === (block.category || '常规')" class="text-blue-600 font-bold">✓</span>
                                  </button>
                                </div>
                                <input v-model="customCategoryInput" type="text" placeholder="大分类/子分类 (斜杠分隔)..."
                                       class="input input-bordered input-xs w-full text-slate-800 rounded-md mb-2 text-xs"
                                       @focus="changeCatInputFocused = true"
                                       @blur="changeCatInputFocused = false"
                                       @keyup.enter="handleCustomCategoryMove(block)" />
                                <div class="flex justify-end gap-1">
                                  <button @click="showChangeCategoryPopover = null" class="btn btn-ghost btn-xs text-[9px] text-slate-400">关闭</button>
                                </div>
                              </div>
                            </div>

                            <button v-if="getBlockTransferTarget(block)"
                                    type="button"
                                    class="daily-report-action-transfer daily-report-transfer-button p-1 rounded-md transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-50 disabled:cursor-wait"
                                    :title="getBlockTransferLabel(block)"
                                    :aria-label="getBlockTransferLabel(block)"
                                    :disabled="Boolean(transferringBlockId) || loadingSelectedWeeklyReport"
                                    @click="requestBlockTransfer(block); closeRowActions()">
                              <Loader2 v-if="transferringBlockId === block.id" :size="13" class="animate-spin" />
                              <ArrowRightLeft v-else :size="13" /><span>{{ getBlockTransferLabel(block) }}</span>
                            </button>

                            <div class="daily-report-action-pair" role="group" aria-label="调整此行位置">
                            <button @click="moveBlock(block, 'up'); closeRowActions()"
                                    class="daily-report-action-up p-1 rounded-md transition-colors"
                                    title="上移此行">
                              <ArrowUpIcon :size="13" /><span>上移</span>
                            </button>
                            <button @click="moveBlock(block, 'down'); closeRowActions()"
                                    class="daily-report-action-down p-1 rounded-md transition-colors"
                                    title="下移此行">
                              <ArrowDownIcon :size="13" /><span>下移</span>
                            </button>
                            </div>
                            <div class="daily-report-action-pair" role="group" aria-label="调整此行顶底位置">
                            <button type="button"
                                    @click="moveBlockToEdge(block, 'top'); closeRowActions()"
                                    :disabled="movingBlockEdgeId !== null || !getBlockEdgeOrder(pCat, block.id, 'top')"
                                    class="daily-report-action-up p-1 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    :title="category.name === '常规' ? '移到当前大分类最顶端' : '移到当前子分类最顶端'">
                              <ArrowUpToLine :size="13" /><span>置顶</span>
                            </button>
                            <button type="button"
                                    @click="moveBlockToEdge(block, 'bottom'); closeRowActions()"
                                    :disabled="movingBlockEdgeId !== null || !getBlockEdgeOrder(pCat, block.id, 'bottom')"
                                    class="daily-report-action-down p-1 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    :title="category.name === '常规' ? '移到当前大分类最底部' : '移到当前子分类最底部'">
                              <ArrowDownToLine :size="13" /><span>置底</span>
                            </button>
                            </div>
                            <div class="daily-report-action-divider" role="separator"></div>
                            <button @click="removeBlock(block); closeRowActions()"
                                    class="daily-report-action-delete p-1 rounded-md transition-colors"
                                    title="删除此行">
                              <Trash2 :size="13" /><span>删除此行</span>
                            </button>
                          </div>
                            </Teleport>
                          </div>

                          <!-- 周报按星期安排，其他待办按具体时间安排。 -->
                          <div v-if="block.block_type === 'todo'" class="flex-shrink-0 flex items-center">
                            <template v-if="block.record_type === 'weekly'">
                              <WeeklyTodoDayPicker v-if="isDateEditable(group.date)"
                                                   :model-value="block.todo_time"
                                                   :completed="block.completed"
                                                   @update:model-value="setTodoWeekday(block, $event)" />
                              <span v-else-if="getDocScheduleWeekdays(block.todo_time).length"
                                    class="text-xs font-bold text-blue-600">
                                {{ getDocScheduleWeekdays(block.todo_time).map(day => day.label).join("、") }}
                              </span>
                            </template>
                            <!-- 正在编辑时间的状态 -->
                            <input v-else-if="editingTodoTimeBlockId === block.id"
                                   :id="`todo-time-input-${block.id}`"
                                   v-model="tempTodoTimeValue"
                                   type="time"
                                   class="input-time-compact"
                                   @click.stop
                                   @blur="saveTodoTime(block)"
                                   @keyup.enter="saveTodoTime(block)"
                                   @keyup.esc="cancelEditTodoTime()" />

                            <!-- 非编辑状态 -->
                            <template v-else>
                              <!-- 已经设定了时间 -->
                              <span v-if="block.todo_time"
                                    @click.stop="isDateEditable(group.date) ? startEditTodoTime(block) : null"
                                    :class="[
                                      'text-[12px] font-extrabold px-1.5 py-0.5 rounded-lg border hover:scale-105 transition-all cursor-pointer flex items-center gap-0.5 shadow-sm group/badge',
                                      block.completed
                                        ? 'bg-slate-50 text-slate-400 dark:bg-slate-900/40 dark:text-slate-500 border-slate-200/30 hover:bg-slate-100 dark:hover:bg-slate-800'
                                        : (isTodoTimeOverdue(block)
                                          ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border-rose-200/30 hover:bg-rose-100 dark:hover:bg-rose-900/60 animate-pulse-slow'
                                          : (isTodoTimeEvening(block)
                                            ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400 border-indigo-100/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/60'
                                            : (isTodoTimeAfternoon(block) ? 'bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400 border-violet-100/30 hover:bg-violet-100 dark:hover:bg-violet-900/60' : 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400 border-blue-100/30 hover:bg-blue-100 dark:hover:bg-blue-900/60')))
                                    ]"
                                    :title="isDateEditable(group.date) ? '点击修改，或点击右侧小叉清除' : ''">
                                <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-clock"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                                <span>{{ block.todo_time }}</span>
                                <!-- 清除时间小叉 -->
                                <button v-if="isDateEditable(group.date)"
                                        @click.stop="clearTodoTimeDirectly(block)"
                                        :class="[
                                          'daily-report-time-clear ml-1 p-0.5 rounded transition-colors flex items-center justify-center',
                                          block.completed
                                            ? 'text-slate-400 hover:text-rose-600 hover:bg-slate-200/80 dark:hover:bg-slate-800/80'
                                            : (isTodoTimeOverdue(block)
                                              ? 'text-rose-400 hover:text-rose-700 hover:bg-rose-200/80 dark:hover:bg-rose-900/80'
                                              : (isTodoTimeEvening(block)
                                                ? 'text-indigo-400 hover:text-rose-600 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/80'
                                                : (isTodoTimeAfternoon(block) ? 'text-violet-400 hover:text-rose-600 hover:bg-violet-100/80 dark:hover:bg-violet-900/80' : 'text-blue-400 hover:text-rose-600 hover:bg-blue-100/80 dark:hover:bg-blue-900/80')))
                                        ]"
                                        title="清除时间">
                                  <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-x"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                                </button>
                              </span>

                              <!-- 未设置时间，且是可编辑状态，鼠标悬浮时展示添加时间小图标 -->
                              <button v-else-if="isDateEditable(group.date)"
                                      @click.stop="startEditTodoTime(block)"
                                      class="daily-report-time-add opacity-0 group-hover/row:opacity-100 focus-within:opacity-100 transition-opacity duration-200 cursor-pointer p-0.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-blue-500"
                                      title="添加时间">
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-clock"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                              </button>
                            </template>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 一键创建今日工作日报引导卡片 -->
          <div v-if="activeDocScheduleTab === 'records' && group.date === weeklyReportDate && schedulePagination.page === 1 && !hasTodayBlock"
               @click="createTodayDailyReport"
               @keydown.enter.prevent="createTodayDailyReport"
               @keydown.space.prevent="createTodayDailyReport"
               class="doc-create-today group cursor-pointer bg-gradient-to-r from-blue-50/20 via-white to-white border border-dashed border-blue-200/60 hover:border-blue-500 rounded-3xl p-5 flex items-center justify-between transition-all duration-300 hover:shadow-md hover:-translate-y-0.5 relative overflow-hidden select-none"
               role="button"
               tabindex="0">
            <!-- 氛灯 -->
            <div class="absolute -right-6 -bottom-6 bg-blue-500/5 blur-xl rounded-full w-20 h-20 pointer-events-none"></div>

            <div class="flex items-center gap-4">
              <div class="w-11 h-11 rounded-2xl bg-blue-50/80 text-blue-600 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-all shadow-sm">
                <Calendar :size="20" stroke-width="2.5" />
              </div>
              <div class="flex flex-col">
                <h4 class="text-base font-extrabold text-slate-800 transition-colors group-hover:text-blue-600">一键创建今日工作日报</h4>
                <p class="text-xs text-slate-400 font-semibold mt-0.5">今天 ({{ formatTodayFull }}) 还没有数据，点击直接生成空白的今日日报模板</p>
              </div>
            </div>

            <div class="flex items-center justify-center w-7 h-7 rounded-full bg-slate-50 text-slate-400 group-hover:bg-blue-50 group-hover:text-blue-600 transition-all">
              <Plus :size="14" stroke-width="3" />
            </div>
          </div>
        </template>
      </div>
        </template>


    </div>
  </div>
</div>

  <Teleport to="body">
  <!-- 历史日报未完成待办导入弹窗 -->
  <Transition name="toast-fade">
    <div v-if="importTodoModalVisible"
         class="doc-import-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/15 dark:bg-slate-950/60 backdrop-blur-[2px]"
         @click.self="!importTodoLoading ? closeImportTodoModal() : null">
      <div class="doc-import-dialog doc-schedule-theme bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-[0_25px_60px_-15px_rgba(15,23,42,0.22)] max-w-2xl w-full overflow-hidden select-none animate-in"
           role="dialog"
           aria-modal="true"
           aria-label="导入历史未完成待办">
        <div class="doc-import-header px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-4">
          <div class="min-w-0">
            <h3 class="text-lg font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <History :size="19" class="text-indigo-500" />
              <span>导入历史未完成待办</span>
            </h3>
            <p class="text-xs font-semibold text-slate-400 mt-1">
              {{ importTodoSourceDate ? `${formatGroupDate(importTodoSourceDate)} 的未完成待办` : '正在查找最近七份日报' }}
            </p>
          </div>
          <button @click="closeImportTodoModal"
                  class="btn btn-ghost btn-sm rounded-xl text-slate-400 hover:text-slate-700"
                  :disabled="importTodoLoading">
            关闭
          </button>
        </div>

        <div v-if="importTodoLoading" class="flex flex-col items-center justify-center py-14">
          <Loader2 :size="28" class="animate-spin text-indigo-500 mb-3" />
          <p class="text-sm font-semibold text-slate-500">正在加载最近七份日报...</p>
        </div>

        <div v-else class="doc-import-body p-5 max-h-[56vh] overflow-y-auto scrollbar-thin space-y-3">
          <div v-if="importTodoSourceOptions.length > 0" class="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-3">
            <p class="mb-2 text-[11px] font-black text-slate-500">选择要导入的日报日期</p>
            <div class="flex flex-wrap gap-2" role="group" aria-label="选择未完成待办来源日期">
              <button v-for="source in importTodoSourceOptions"
                      :key="source.sourceDate"
                      type="button"
                      class="min-h-9 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors"
                      :class="importTodoSourceDate === source.sourceDate ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm' : 'border-indigo-100 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600'"
                      :aria-pressed="importTodoSourceDate === source.sourceDate"
                      @click="selectImportTodoSource(source)">
                {{ formatGroupDate(source.sourceDate) }}
                <span class="ml-1 opacity-75">{{ source.todos.length }} 项</span>
              </button>
            </div>
          </div>

          <div v-if="importTodoItems.length === 0" class="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-10 text-center">
            <p class="text-sm font-bold text-slate-500">该日报没有未完成待办</p>
            <p class="mt-1 text-xs font-semibold text-slate-400">可切换到其他日期继续选择</p>
          </div>

          <label v-for="todo in importTodoItems" :key="todo.id"
                 class="flex items-start gap-3 rounded-2xl border border-slate-100 bg-white px-4 py-3 cursor-pointer hover:border-indigo-200 hover:bg-indigo-50/25 transition-colors">
            <input type="checkbox"
                   class="checkbox checkbox-sm checkbox-primary mt-0.5"
                   :checked="isImportTodoSelected(todo)"
                   @change="toggleImportTodoSelection(todo)" />
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-bold leading-6 text-slate-700 break-words">{{ todo.content }}</span>
              <span class="mt-1 inline-flex rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                {{ todo.parent_category || '默认' }} / {{ todo.category || '常规' }}
              </span>
            </span>
          </label>
        </div>

        <div class="doc-import-footer px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div class="text-xs font-bold text-slate-400">已选 {{ selectedImportTodoCount }} 项待办</div>
          <div class="flex items-center gap-2">
            <button @click="closeImportTodoModal"
                    class="btn btn-ghost btn-sm rounded-xl text-slate-500"
                    :disabled="importTodoLoading">
              取消
            </button>
            <button @click="importSelectedHistoricalTodos"
                    class="bg-indigo-600 hover:bg-indigo-700 text-white btn-sm px-4 rounded-xl border-none font-bold shadow-sm"
                    :disabled="importTodoLoading || selectedImportTodoCount === 0">
              导入待办
            </button>
          </div>
        </div>
      </div>
    </div>
  </Transition>

  <!-- 上次日报分类导入弹窗 -->
  <Transition name="toast-fade">
    <div v-if="importCategoryModalVisible"
         class="doc-import-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/15 dark:bg-slate-950/60 backdrop-blur-[2px]"
         @click.self="!importCategoryLoading ? closeImportCategoryModal() : null">
      <div class="doc-import-dialog doc-schedule-theme bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-[0_25px_60px_-15px_rgba(15,23,42,0.22)] max-w-2xl w-full overflow-hidden select-none animate-in"
           role="dialog"
           aria-modal="true"
           aria-label="导入历史日报分类">
        <div class="doc-import-header px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-4">
          <div class="min-w-0">
            <h3 class="text-lg font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <FolderPlus :size="19" class="text-blue-500" />
              <span>导入历史日报分类</span>
            </h3>
            <p class="text-xs font-semibold text-slate-400 mt-1">
              {{ importCategorySourceDate ? `${formatGroupDate(importCategorySourceDate)}，仅导入分类结构` : '正在查找最近七份日报' }}
            </p>
          </div>
          <button @click="closeImportCategoryModal"
                  class="btn btn-ghost btn-sm rounded-xl text-slate-400 hover:text-slate-700"
                  :disabled="importCategoryLoading">
            关闭
          </button>
        </div>

        <div v-if="importCategoryLoading" class="flex flex-col items-center justify-center py-14">
          <Loader2 :size="28" class="animate-spin text-blue-500 mb-3" />
          <p class="text-sm font-semibold text-slate-500">正在加载最近七份日报分类...</p>
        </div>

        <div v-else class="doc-import-body p-5 max-h-[56vh] overflow-y-auto scrollbar-thin space-y-3">
          <div v-if="importCategorySourceOptions.length > 0" class="rounded-2xl border border-blue-100 bg-blue-50/40 p-3">
            <p class="mb-2 text-[11px] font-black text-slate-500">选择要导入的日报日期</p>
            <div class="flex flex-wrap gap-2" role="group" aria-label="选择历史日报日期">
              <button v-for="source in importCategorySourceOptions"
                      :key="source.sourceDate"
                      type="button"
                      class="min-h-9 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors"
                      :class="importCategorySourceDate === source.sourceDate ? 'border-blue-600 bg-blue-600 text-white shadow-sm' : 'border-blue-100 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-600'"
                      :aria-pressed="importCategorySourceDate === source.sourceDate"
                      @click="selectImportCategorySource(source)">
                {{ formatGroupDate(source.sourceDate) }}
              </button>
            </div>
          </div>

          <div v-for="group in importCategoryGroups" :key="group.name"
               class="border border-slate-100 rounded-2xl overflow-hidden bg-slate-50/40">
            <div class="flex items-center justify-between gap-3 px-4 py-3 bg-white hover:bg-blue-50/30 transition-colors">
              <label class="flex items-center gap-2 min-w-0 cursor-pointer">
                <input type="checkbox"
                       class="checkbox checkbox-sm checkbox-primary"
                       :checked="isImportParentFullySelected(group)"
                       @change="toggleImportParentSelection(group)" />
                <Folder :size="15" class="text-blue-500 flex-shrink-0" />
                <span class="text-sm font-black text-slate-700 truncate">{{ group.name }}</span>
              </label>
              <div class="flex items-center gap-3 flex-shrink-0">
                <label class="flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-slate-500 hover:text-blue-600">
                  <input type="checkbox"
                         class="checkbox checkbox-xs checkbox-primary"
                         :checked="isImportParentOnlySelected(group)"
                         @change="toggleImportParentOnlySelection(group)" />
                  <span>仅大分类</span>
                </label>
                <span class="text-[11px] font-bold text-slate-400">{{ group.categories.length }} 类</span>
              </div>
            </div>

            <div class="px-4 py-3 space-y-2">
              <label v-for="category in group.categories" :key="category.key"
                     class="flex items-center justify-between gap-3 rounded-xl bg-white border border-slate-100 px-3 py-2 cursor-pointer hover:border-blue-200 hover:bg-blue-50/25 transition-colors">
                <span class="flex items-center gap-2 min-w-0">
                  <input type="checkbox"
                         class="checkbox checkbox-xs checkbox-primary"
                         :checked="isImportCategorySelected(category.key)"
                         @change="toggleImportCategorySelection(category.key)" />
                  <Tag :size="13" class="text-slate-400 flex-shrink-0" />
                  <span class="text-xs font-bold text-slate-600 truncate">{{ category.name }}</span>
                </span>
                <span class="text-[10px] font-bold text-slate-400 flex-shrink-0">仅分类</span>
              </label>
            </div>
          </div>
        </div>

        <div class="doc-import-footer px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div class="text-xs font-bold text-slate-400">
            已选 {{ selectedImportCategoryCount }} 个分类
          </div>
          <div class="flex items-center gap-2">
            <button @click="closeImportCategoryModal"
                    class="btn btn-ghost btn-sm rounded-xl text-slate-500"
                    :disabled="importCategoryLoading">
              取消
            </button>
            <button @click="importSelectedLastReportCategories"
                    class="bg-blue-600 hover:bg-blue-700 text-white btn-sm px-4 rounded-xl border-none font-bold shadow-sm"
                    :disabled="importCategoryLoading || selectedImportCategoryCount === 0">
              导入分类
            </button>
          </div>
        </div>
      </div>
    </div>
  </Transition>
  </Teleport>

  <!-- 全局高颜值自定义确认模态框 -->
  <Teleport to="body">
  <Transition name="toast-fade">
    <div v-if="confirmModal.visible" class="doc-confirm-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/15 dark:bg-slate-950/60 backdrop-blur-[2px]">
      <div class="doc-confirm-dialog doc-schedule-theme bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-800 rounded-3xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.2)] max-w-md w-full p-6 relative overflow-hidden select-none animate-in"
           role="dialog"
           aria-modal="true"
           :aria-label="confirmModal.title">
        <!-- 装饰渐变边条 -->
        <div class="absolute left-0 top-0 right-0 h-1.5"
             :class="confirmModal.type === 'danger' ? 'bg-gradient-to-r from-red-500 via-amber-500 to-rose-500' : 'bg-gradient-to-r from-blue-500 via-indigo-500 to-violet-500'"></div>

        <div class="flex items-start gap-4 mt-2">
          <div class="flex-shrink-0 w-12 h-12 rounded-2xl flex items-center justify-center shadow-sm"
               :class="confirmModal.type === 'danger' ? 'bg-rose-50 dark:bg-rose-950/30 text-rose-500 border border-rose-100/30' : 'bg-blue-50 dark:bg-blue-950/30 text-blue-500 border border-blue-100/30'">
            <!-- 警告图标 -->
            <svg v-if="confirmModal.type === 'danger'" xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-alert-triangle"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            <!-- 信息图标 -->
            <svg v-else xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-info"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
          </div>
          <div class="flex-grow min-w-0">
            <h3 class="text-lg font-black text-slate-800 dark:text-slate-100 tracking-tight leading-snug">
              {{ confirmModal.title }}
            </h3>
            <p class="text-sm font-semibold text-slate-400 dark:text-slate-400 mt-2 whitespace-pre-wrap leading-relaxed">
               {{ confirmModal.message }}
            </p>
          </div>
        </div>

        <div class="doc-confirm-actions flex items-center justify-end gap-3 mt-6 border-t border-slate-50 dark:border-slate-800/60 pt-4">
          <button @click="handleConfirmResult(false)"
                  class="btn btn-ghost btn-sm rounded-xl px-4 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:text-slate-400 font-bold border-none transition-all">
            取消
          </button>
          <button @click="handleConfirmResult(true)"
                  class="text-white btn-sm px-5 rounded-xl border-none font-bold shadow-md hover:shadow-lg transition-all scale-100 active:scale-95"
                  :class="confirmModal.type === 'danger' ? 'bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 dark:from-rose-700 dark:to-rose-800 dark:hover:from-rose-800 dark:hover:to-rose-900 shadow-rose-500/10' : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-blue-500/10'">
            {{ confirmModal.confirmText }}
          </button>
        </div>
      </div>
    </div>
  </Transition>

  </Teleport>

  <!-- Toast 弹出提示飘窗 -->
  <Teleport to="body">
  <Transition name="toast-fade">
    <div v-if="toastVisible"
         class="doc-schedule-toast doc-schedule-theme fixed bottom-8 right-8 z-50 flex items-center gap-4 px-6 py-4 bg-white/90 dark:bg-slate-900/90 backdrop-blur-lg border border-slate-100/80 dark:border-slate-800/80 shadow-[0_20px_40px_rgba(15,23,42,0.08),0_4px_12px_rgba(15,23,42,0.03)] rounded-[24px] max-w-[360px] md:max-w-[400px] animate-bounce-short select-none"
         :style="mobileViewport.style.value"
         :class="{ 'is-short-toast-viewport': mobileViewport.compact.value }"
         :role="toastType === 'error' ? 'alert' : 'status'"
         :aria-live="toastType === 'error' ? 'assertive' : 'polite'" aria-atomic="true">

      <!-- 绿色的成功图标 -->
      <div v-if="toastType === 'success'" class="flex items-center justify-center w-9 h-9 rounded-full bg-emerald-50 text-emerald-500 dark:bg-emerald-950/30 dark:text-emerald-400 flex-shrink-0">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-check"><path d="M20 6 9 17l-5-5"/></svg>
      </div>
      <!-- 红色错误图标 -->
      <div v-else-if="toastType === 'error'" class="flex items-center justify-center w-9 h-9 rounded-full bg-rose-50 text-rose-500 dark:bg-rose-950/30 dark:text-rose-400 flex-shrink-0">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-x"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </div>
      <!-- 橙色警告图标 -->
      <div v-else-if="toastType === 'warning'" class="flex items-center justify-center w-9 h-9 rounded-full bg-amber-50 text-amber-500 dark:bg-amber-950/30 dark:text-amber-400 flex-shrink-0">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-alert-triangle"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" x2="12" y1="9" y2="13"/><line x1="12" x2="12.01" y1="17" y2="17"/></svg>
      </div>
      <!-- 蓝色信息图标 -->
      <div v-else class="flex items-center justify-center w-9 h-9 rounded-full bg-blue-50 text-blue-500 dark:bg-blue-950/30 dark:text-blue-400 flex-shrink-0">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-info"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
      </div>

      <div class="doc-toast-copy flex flex-col gap-0.5">
        <span class="text-[13px] font-extrabold text-slate-800 dark:text-slate-100 leading-snug break-words">{{ toastMessage }}</span>
        <span v-if="toastSubMessage" class="text-[11px] text-slate-400 dark:text-slate-500 font-medium leading-relaxed mt-0.5">{{ toastSubMessage }}</span>
      </div>
      <button type="button" class="doc-toast-close" aria-label="关闭提示" @click="dismissScheduleToast"><X :size="16" aria-hidden="true" /></button>
    </div>
  </Transition>
  </Teleport>
</template>

<style scoped>
.doc-toast-close { display: none; }
.doc-toast-copy { min-width: 0; }
.doc-recovery-launchers { position: fixed; right: 20px; bottom: max(16px, env(safe-area-inset-bottom)); z-index: 1000; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; max-width: calc(100vw - 32px); pointer-events: none; }
.schedule-recovery-notice { max-width: 100%; padding: 10px 16px; border: 1px solid #fbbf24; border-radius: 12px; background: #fffbeb; color: #92400e; font-size: 13px; box-shadow: 0 4px 16px #0001; pointer-events: auto; cursor: pointer; }
.schedule-recovery-notice:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }
@media (max-width: 600px) { .doc-recovery-launchers { right: 12px; } .schedule-recovery-notice { min-height: 44px; } }
html.dark .schedule-recovery-notice { background: #451a03; color: #fde68a; border-color: #92400e; }
.doc-schedule-workspace {
  height: 100%;
  overflow: hidden;
}

.doc-schedule-main-flow {
  height: 100%;
  overflow-y: auto;
  padding-right: 6px;
}

.doc-fluid-background-toggle {
  width: 34px;
  height: 34px;
  flex-shrink: 0;
}

.doc-schedule-workspace.has-fluid-background {
  --doc-fluid-panel: rgb(247 251 255 / 0.56);
  --doc-fluid-content: rgb(250 252 255 / 0.72);
  --doc-fluid-inset: rgb(255 255 255 / 0.24);
  --doc-fluid-inset-hover: rgb(255 255 255 / 0.48);
  --doc-fluid-edge: rgb(66 101 153 / 0.18);
  --doc-fluid-week-tint: rgb(139 92 246 / 0.13);
  --doc-fluid-muted-text: #475569;
}

html.dark .doc-schedule-workspace.has-fluid-background {
  --doc-fluid-panel: rgb(15 25 44 / 0.65);
  --doc-fluid-content: rgb(17 24 39 / 0.78);
  --doc-fluid-inset: rgb(148 180 237 / 0.11);
  --doc-fluid-inset-hover: rgb(148 180 237 / 0.21);
  --doc-fluid-edge: rgb(163 192 255 / 0.2);
  --doc-fluid-week-tint: rgb(139 92 246 / 0.22);
  --doc-fluid-muted-text: #b3c2d8;
}

.doc-schedule-workspace.has-fluid-background :is(.doc-schedule-header, .doc-progress-card, .doc-date-nav-card) {
  background-color: var(--doc-fluid-panel) !important;
  border-color: var(--doc-fluid-edge);
}

.doc-schedule-workspace.has-fluid-background :is(.date-paper, .doc-links-panel, .doc-create-today) {
  background-color: var(--doc-fluid-content) !important;
  border-color: var(--doc-fluid-edge);
}

.doc-schedule-workspace.has-fluid-background .date-paper-weekly {
  background-image: linear-gradient(120deg, var(--doc-fluid-week-tint), transparent 72%);
}

.doc-schedule-workspace.has-fluid-background .doc-create-today {
  background-image: none;
}

.doc-schedule-workspace.has-fluid-background :is(
  .doc-header-links, .doc-view-tabs, .doc-progress-counts > div, .doc-progress-note,
  .parent-category-card, .category-header, .doc-link-entry
) {
  background-color: var(--doc-fluid-inset) !important;
  border-color: var(--doc-fluid-edge);
}

.doc-schedule-workspace.has-fluid-background :is(.parent-category-card, .category-header):hover {
  background-color: var(--doc-fluid-inset-hover) !important;
}

.doc-schedule-workspace.has-fluid-background .category-title-label {
  background-color: transparent !important;
  border-color: transparent;
}

.doc-schedule-workspace.has-fluid-background :is(.doc-progress-counts .text-slate-400, .category-header-title > .text-slate-400),
.doc-schedule-workspace.has-fluid-background .daily-report-row-content textarea.line-through {
  color: var(--doc-fluid-muted-text);
  opacity: 1;
}

.date-paper-weekly {
  background:
    linear-gradient(135deg, rgb(245 243 255 / .86), rgb(255 255 255 / .96) 44%, rgb(238 242 255 / .72));
}

.date-paper-weekly::before {
  position: absolute;
  inset: 0 auto 0 0;
  width: 5px;
  background: linear-gradient(180deg, #8b5cf6, #6366f1 48%, #14b8a6);
  content: "";
}

.date-paper-weekly .daily-report-header {
  border-color: rgb(196 181 253 / .55);
}

.weekly-report-badge {
  box-shadow: 0 6px 16px rgb(109 40 217 / .08);
}

/* 同行保留紧凑入口，浮层不占正文布局空间。 */
.daily-report-row-content {
  flex: 1 1 0;
  min-width: 0;
}

/* 聚焦和失焦统一为零描边，避免透明 outline 在失焦时重新绘制。 */
.daily-report-row .daily-report-row-content textarea,
.daily-report-row .daily-report-row-content textarea:focus,
.daily-report-row .daily-report-row-content textarea:focus-visible {
  outline: 0;
  box-shadow: none;
}

.category-header { gap: 8px; }
.category-header-title { flex: 1 1 0; min-width: 0; flex-wrap: wrap; }
.category-title-label { min-width: 0; }
.category-title-text { min-width: 0; overflow-wrap: anywhere; }
.category-header-actions { flex: 0 0 auto; }
.category-header input { width: 100%; min-width: 0; max-width: 500px; }

.daily-report-row-tools {
  flex: 0 0 auto;
  margin-top: 1px;
}

.daily-report-tools-open {
  z-index: 30;
}

.daily-report-more-trigger {
  display: flex;
  width: 28px;
  height: 26px;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: #94a3b8;
}

/* 鼠标设备按行悬浮显示，保留按钮位置以免正文跳动。 */
@media (hover: hover) and (pointer: fine) {
  .daily-report-more-trigger {
    opacity: 0;
    pointer-events: none;
    transition: opacity 200ms ease;
  }

  .daily-report-row:hover .daily-report-more-trigger,
  .daily-report-row:focus-within .daily-report-more-trigger,
  .category-header:hover .daily-report-more-trigger,
  .category-header:focus-within .daily-report-more-trigger,
  .daily-report-more-trigger[aria-expanded="true"] {
    opacity: 1;
    pointer-events: auto;
  }
}

.daily-report-more-trigger:hover,
.daily-report-more-trigger[aria-expanded="true"] {
  color: #2563eb;
  background: #eff6ff;
}

.daily-report-more-trigger:focus-visible {
  outline: 2px solid #3b82f6;
  outline-offset: 2px;
}

.daily-report-row-command-bar {
  position: fixed;
  z-index: 1200;
  top: 0;
  left: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  width: max-content;
  min-width: 160px;
  max-width: calc(100vw - 32px);
  padding: 4px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 8px 24px rgb(15 23 42 / 12%);
}

.daily-report-row-command-bar-expanded {
  width: 224px;
}

.daily-report-row-command-bar > button,
.daily-report-row-command-bar > .relative > button,
.daily-report-action-pair > button {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 30px;
  padding: 4px 8px;
  font-size: 12px;
  text-align: left;
  color: var(--row-action-color, #64748b);
}

.daily-report-action-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; }
.daily-report-action-pair > button { min-width: 0; gap: 4px; padding-inline: 6px; white-space: nowrap; }

.daily-report-action-category { --row-action-color: #7c3aed; --row-action-bg: #f5f3ff; }
.daily-report-action-transfer { --row-action-color: #2563eb; --row-action-bg: #eff6ff; }
.daily-report-action-up { --row-action-color: #0f766e; --row-action-bg: #f0fdfa; }
.daily-report-action-down { --row-action-color: #a16207; --row-action-bg: #fffbeb; }
.daily-report-action-delete { --row-action-color: #e11d48; --row-action-bg: #fff1f2; }

.daily-report-row-command-bar > button:hover:not(:disabled),
.daily-report-row-command-bar > .relative > button:hover:not(:disabled),
.daily-report-action-pair > button:hover:not(:disabled) {
  color: var(--row-action-color);
  background: var(--row-action-bg);
}

.daily-report-row-command-bar > button:focus-visible,
.daily-report-row-command-bar > .relative > button:focus-visible,
.daily-report-action-pair > button:focus-visible {
  outline: 2px solid var(--row-action-color);
  outline-offset: -2px;
  background: var(--row-action-bg);
}

.daily-report-action-divider {
  height: 1px;
  margin: 4px 6px;
  background: #e2e8f0;
}

.daily-report-row-command-bar svg {
  flex-shrink: 0;
}

:global(html.dark .daily-report-row-command-bar),
:global(html.dark .daily-report-category-options) {
  color: #cbd5e1;
  background: #0f172a;
  border-color: #334155;
}

html.dark .daily-report-more-trigger:is(:hover, :focus-visible, [aria-expanded="true"]) {
  color: #bfdbfe;
  background: #1e3a5f;
}

:global(html.dark .date-paper-weekly) {
  border-color: rgb(124 58 237 / .42);
  background:
    linear-gradient(135deg, rgb(46 16 101 / .42), rgb(15 23 42 / .96) 46%, rgb(30 41 59 / .86));
  box-shadow: 0 10px 28px rgb(0 0 0 / .14);
}

:global(html.dark .date-paper-weekly .daily-report-header) {
  border-color: rgb(124 58 237 / .35);
}

:global(html.dark .weekly-report-badge) {
  border-color: rgb(167 139 250 / .35);
  color: #c4b5fd;
  background: rgb(46 16 101 / .5);
}

:global(html.dark .daily-report-action-category) { --row-action-color: #c4b5fd; --row-action-bg: #2e1065; }
:global(html.dark .daily-report-action-transfer) { --row-action-color: #93c5fd; --row-action-bg: #172554; }
:global(html.dark .daily-report-action-up) { --row-action-color: #5eead4; --row-action-bg: #042f2e; }
:global(html.dark .daily-report-action-down) { --row-action-color: #fcd34d; --row-action-bg: #422006; }
:global(html.dark .daily-report-action-delete) { --row-action-color: #fda4af; --row-action-bg: #4c0519; }
:global(html.dark .daily-report-action-divider) { background: #334155; }

textarea {
  min-height: 22px;
  overflow-y: hidden;
}

textarea:focus {
  outline: none;
  box-shadow: none;
}

/* Keep the calendar and pagination visible; only the recent-date list scrolls. */
@media (min-width: 1024px) {
  .doc-date-nav-card { min-height: 328px; }
  .doc-date-nav-list { min-height: 32px; }
  .doc-date-nav-list > button[aria-current="date"] { background: #eff6ff; color: #2563eb; }
  :global(html.dark .doc-date-nav-list > button[aria-current="date"]) { background: #1e3453; color: #93c5fd; }
}
@media (min-width: 1024px) and (max-height: 860px) {
  .doc-progress-card { padding: 14px; }
  .doc-progress-card > h4 { margin-bottom: 6px; }
  .doc-progress-body { display: grid; grid-template-columns: 80px minmax(0, 1fr); gap: 10px; padding-block: 0; }
  .doc-progress-ring { width: 80px; height: 80px; }
  .doc-progress-counts { gap: 8px; }
  .doc-progress-counts > div { padding: 6px 2px; }
  .doc-progress-note { grid-column: 1 / -1; padding: 6px; }
  .doc-date-nav-card { padding: 12px; }
}

/* 五个视图共用标题、辅助文字、分隔线和分组色。 */
.doc-schedule-workspace {
  --record-muted: #475d77;
  --record-rule: rgb(91 122 161 / 20%);
  --record-title: #204f8d;
  --record-surface: rgb(255 255 255 / 68%);
  --record-accent: #2563eb;
}
html.dark .doc-schedule-workspace {
  --record-muted: #b8c9de;
  --record-rule: rgb(168 192 224 / 22%);
  --record-title: #c9e1ff;
  --record-surface: rgb(25 43 69 / 78%);
  --record-accent: #93c5fd;
}
.links-view .doc-schedule-main-flow {
  display: flex;
  flex-direction: column;
  container: links / inline-size;
}
.doc-links-panel {
  --link-columns: minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1.2fr) 116px;
  --link-accent: #8054cc;
  max-width: 1040px;
  flex: none;
  margin-block: auto;
  padding: 12px 14px;
  border-color: var(--record-rule);
  color: var(--record-muted);
}
html.dark .doc-links-panel { --link-accent: #c4b5fd; }
.doc-links-heading { padding-bottom: 10px; }
.doc-links-heading h3 { color: var(--record-title); font-weight: 700; }
.doc-links-panel button { border-radius: 8px; box-shadow: none; }
.doc-link-columns, .doc-link-entry {
  display: grid;
  grid-template-columns: var(--link-columns);
  gap: 8px;
  align-items: center;
  padding: 7px 8px;
}
.doc-link-columns {
  border-inline-start: 3px solid var(--link-accent);
  background: linear-gradient(90deg, color-mix(in srgb, var(--link-accent) 10%, transparent), transparent);
  border-radius: 5px;
  color: var(--record-title);
  font-size: 13px;
  font-weight: 650;
}
.doc-link-columns span:last-child { text-align: center; }
.doc-link-entry + .doc-link-entry, .doc-links-footer { border-top: 1px solid var(--record-rule); }
.doc-link-entry:focus-within { background: var(--record-surface); }
.doc-link-entry input { min-width: 0; border-radius: 8px; font-size: 13px; }
.doc-link-entry button { display: grid; place-items: center; width: 36px; height: 36px; }
.doc-link-entry button:not(:hover), .doc-links-footer > span { color: var(--record-muted); }
.doc-links-footer { padding-top: 10px; font-variant-numeric: tabular-nums; }
.doc-links-footer button { min-width: 112px; justify-content: center; }
@container links (max-width: 760px) {
  .doc-links-panel { padding: 10px; }
  .doc-link-columns { display: none; }
  .doc-link-entry { grid-template-columns: minmax(0, 1fr) auto; padding: 10px 0; gap: 6px; }
  .doc-link-entry input { grid-column: 1 / -1; min-height: 44px; font-size: 16px; }
  .doc-link-entry input:first-child { grid-column: 1; }
  .doc-link-entry > div { grid-area: 1 / 2; }
  .doc-links-panel button { min-width: 44px; min-height: 44px; }
  .doc-links-footer button { min-width: 112px; }
}
@container links (max-width: 360px) {
  .doc-link-entry input:first-child { grid-column: 1 / -1; }
  .doc-link-entry > div { grid-area: auto / 1 / auto / -1; }
}
.records-view .doc-schedule-main-flow { container: report / inline-size; font-variant-numeric: tabular-nums; }
.records-view .doc-schedule-toolbar {
  padding: 0;
  margin-bottom: 10px;
  gap: 8px;
}
.records-view .doc-toolbar-actions {
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.records-view .doc-toolbar-actions > *,
.records-view .doc-add-date > button { border-radius: 8px; box-shadow: none; }
.records-view .sync-indicator {
  width: 122px;
  height: 36px;
  flex: none;
  padding-inline: 4px;
  justify-content: center;
  white-space: nowrap;
}
.records-view .doc-weekly-history { height: 36px; }
.records-view .doc-weekly-history > span { flex: none; white-space: nowrap; }
.records-view .doc-add-date > button { height: 36px; }

.records-view .date-paper {
  --section-accent: var(--record-accent);
  border-radius: 12px;
  padding: 10px 14px;
  box-shadow: none;
}
.records-view .date-paper-weekly { --section-accent: #7951cb; }
html.dark .records-view .date-paper-weekly { --section-accent: #c4b5fd; }
.records-view .date-paper-weekly::before { width: 3px; }
.report-dates > .date-paper + .date-paper { margin-top: 10px; }
.records-view .daily-report-header { gap: 6px; }
.records-view .daily-report-title { gap: 6px; }
.records-view .report-count,
.records-view .report-parent-summary > div:first-child,
.records-view .report-category-count {
  font-size: 12px;
  font-weight: 550;
  color: var(--record-muted);
}
.records-view .report-count { background: var(--record-surface); }
.records-view .report-parents > .parent-category-block + .parent-category-block {
  margin-top: 10px;
  padding-top: 10px;
}
.records-view .parent-category-card {
  padding: 9px 10px 9px 14px;
  border-radius: 8px;
  box-shadow: none;
  transform: none;
}
.records-view .report-parent-title span { font-size: 16px; letter-spacing: normal; }
.records-view .report-parent-actions { padding-top: 5px; }
.records-view .report-parent-actions button { color: var(--record-muted); }
.records-view .report-categories { flex: 1 1 0; }
.records-view .category-block .category-header {
  --stage-color: var(--section-accent);
  border: 0;
  border-inline-start: 3px solid var(--stage-color);
  background-image: linear-gradient(90deg, color-mix(in srgb, var(--stage-color) 10%, transparent), transparent);
  border-radius: 5px;
  min-height: 36px;
  padding: 2px 8px;
  gap: 5px;
}
.records-view .category-block [data-stage="testing"] { --stage-color: #9561d6; }
.records-view .category-block [data-stage^="pending_"] { --stage-color: #cf8421; }
.records-view .category-block [data-stage="released"] { --stage-color: #059669; }
.report-category-toggle { display: inline-grid; place-items: center; min-width: 22px; min-height: 28px; }
.records-view .category-title-label {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--record-title);
  font-size: 15px;
  font-weight: 650;
}
.records-view .category-title-label > span:first-child { display: none; }
.records-view .report-category-count { margin-left: auto; }
.records-view .report-lines { padding-left: 0; }
.records-view .daily-report-row {
  padding: 3px 6px;
  gap: 7px;
  border-radius: 5px;
  margin-top: 0;
}
.records-view .daily-report-row + .daily-report-row { border-top: 1px solid var(--record-rule); }
.records-view .daily-report-row:focus-within { background-color: var(--record-surface); }
.records-view .daily-report-row-content textarea { display: block; }

.doc-entry-dialog {
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(320px, calc(100vw - 24px));
  max-height: calc(var(--mobile-visible-height, 100dvh) - 24px);
  overflow: auto;
  border: 1px solid #cedbeb;
  border-radius: 14px;
  color: #172b45;
  background: #fff;
  box-shadow: 0 14px 50px rgb(10 27 52 / 18%);
}
.doc-entry-dialog::backdrop { background: rgb(15 23 42 / 34%); }
html.dark .doc-entry-dialog { background: #17263c; color: #e5eefc; border-color: #425470; }
.doc-entry-dialog p { font-size: 14px; color: inherit; }
.doc-entry-dialog input { min-height: 40px; font-size: 16px; }
.doc-entry-dialog button { min-height: 38px; min-width: 58px; font-size: 13px; }

/* 实际可用宽度也受两条可拖动分栏影响。 */
@container report (max-width: 840px) {
  .records-view .doc-schedule-toolbar > div:first-child { display: none; }
  .records-view .doc-toolbar-actions { width: 100%; }
  .records-view .sync-indicator { margin-right: auto; }
  .records-view .daily-report-header { flex-wrap: wrap; }
  .records-view .daily-report-actions { flex: 1 1 auto; flex-wrap: wrap; justify-content: flex-start; }
  .records-view .parent-category-block { flex-direction: column; gap: 8px; }
  .records-view .parent-category-card {
    position: static;
    width: 100%;
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    padding-block: 6px;
  }
  .records-view .report-parent-title { width: auto; flex: 1 1 130px; }
  .records-view .report-parent-summary { min-width: 110px; margin: 0; }
  .records-view .report-parent-actions { border: none; margin: 0; padding: 0; }
  .records-view .report-categories { width: 100%; flex: auto; }
  .records-view .category-splitter { display: none; }
}
@container report (max-width: 660px) {
  .records-view .doc-schedule-toolbar { grid-template-columns: minmax(0, 1fr); }
  .records-view .doc-toolbar-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 5px;
  }
  .records-view .sync-indicator { width: 100%; }
  .records-view .doc-toolbar-actions > button { padding-inline: 6px; }
  .records-view .doc-weekly-history { grid-column: span 2; min-width: 0; }
  .records-view .doc-weekly-history select { width: 100%; min-width: 0; max-width: none; }
  .records-view .doc-add-date { width: 100%; }
  .records-view .doc-add-date > button { width: 100%; justify-content: center; }
}
@container report (max-width: 365px) {
  .records-view .doc-toolbar-actions > button:nth-child(3) span:last-child,
  .records-view .doc-weekly-history > span { display: none; }
  .records-view .doc-weekly-history { grid-template-columns: auto minmax(0, 1fr) auto; }
  .records-view .daily-report-title h3 { font-size: 14px; }
  .records-view .category-header-title { column-gap: 3px; }
}

/* 滚动条 */
.scrollbar-thin::-webkit-scrollbar {
  width: 5px;
  height: 5px;
}
.scrollbar-thin::-webkit-scrollbar-track {
  background: transparent;
}
.scrollbar-thin::-webkit-scrollbar-thumb {
  background: rgba(148, 163, 184, 0.22);
  border-radius: 9999px;
  border: 1px solid transparent;
}
.scrollbar-thin::-webkit-scrollbar-thumb:hover {
  background: rgba(148, 163, 184, 0.42);
}
.scrollbar-thin {
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.22) transparent;
}

/* 标题操作区可横向滚动，但刷新重排时不显示短暂的横向滚动条。 */
.scrollbar-none {
  -ms-overflow-style: none;
  scrollbar-width: none;
}
.scrollbar-none::-webkit-scrollbar {
  display: none;
}

/* 弹出层动效 */
@keyframes popover-in {
  from {
    opacity: 0;
    transform: translateY(-5px) scale(0.95);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.animate-in {
  animation: popover-in 0.18s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

/* Toast 动画效果 */
.toast-fade-enter-active {
  transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}
.toast-fade-leave-active {
  transition: all 0.2s cubic-bezier(0.7, 0, 0.84, 0);
}
.toast-fade-enter-from {
  opacity: 0;
  transform: translateY(20px) scale(0.95);
}
.toast-fade-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.95);
}

@keyframes bounce-short {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}
.animate-bounce-short {
  animation: bounce-short 0.5s ease-out 1;
}

/* 微型时间输入框样式 */
.input-time-compact {
  font-size: 11px;
  font-weight: 800;
  color: #2563eb;
  background-color: #eff6ff;
  border: 1px solid #dbeafe;
  border-radius: 8px;
  padding: 1px 4px;
  width: 76px;
  height: 22px;
  outline: none;
  box-sizing: border-box;
  transition: all 0.2s ease;
}
.input-time-compact:focus {
  border-color: #3b82f6;
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15);
}
html.dark .doc-schedule-theme .input-time-compact {
  color: #bfdbfe;
  background-color: #172554;
  border-color: #3b5a90;
}
html.dark .doc-schedule-theme .input-time-compact:focus {
  border-color: #3b82f6;
}

/* 慢速呼吸动效（用于逾期提醒） */
@keyframes pulse-slow {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.88;
    transform: scale(1.02);
  }
}
.animate-pulse-slow {
  animation: pulse-slow 3s cubic-bezier(0.4, 0, 0.6, 1) infinite;
}

@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (max-width: 960px) and (max-height: 500px) {
  .doc-schedule-workspace {
    width: 100%;
    max-width: none;
    height: 100%;
    min-height: 0;
    margin-inline: auto;
    gap: 8px;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    padding: 6px max(6px, env(safe-area-inset-right)) max(6px, env(safe-area-inset-bottom)) max(6px, env(safe-area-inset-left));
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC",
      "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  }

  .doc-schedule-header {
    display: block;
    padding: 8px;
    border-radius: 16px;
  }

  .doc-schedule-header > div:first-child {
    display: none;
  }

  .doc-schedule-header > div:last-child {
    display: block;
    width: 100%;
  }

  .doc-header-navigation {
    gap: 4px;
  }

  .doc-fluid-background-toggle {
    width: 44px;
    height: 44px;
  }

  .doc-view-tabs {
    display: flex;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    gap: 4px;
    padding: 4px;
    touch-action: pan-y pinch-zoom;
    user-select: none;
  }

  .doc-view-tabs button {
    width: auto;
    flex: 0 0 auto;
    height: 44px;
    min-height: 44px;
    justify-content: center;
    padding-inline: 10px;
    font-size: 12px;
    touch-action: manipulation;
  }

  .doc-schedule-layout {
    display: flex;
    min-height: 0;
    flex-direction: column;
    gap: 12px;
    overflow: visible;
    flex: none;
  }

  .doc-records-sidebar {
    position: static;
    display: grid;
    width: 100% !important;
    height: auto !important;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    margin: 0;
    padding: 0;
  }

  .doc-progress-card,
  .doc-date-nav-card {
    border-radius: 18px;
    padding: 14px;
    transform: none;
  }

  .doc-progress-card:hover,
  .date-paper:hover,
  .parent-category-card:hover,
  .doc-create-today:hover {
    transform: none;
  }

  .doc-progress-card > h4 {
    margin-bottom: 10px;
  }

  .doc-progress-body {
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    padding-block: 0;
  }

  .doc-progress-body > :first-child {
    grid-row: 1 / span 2;
  }

  .doc-date-nav-card {
    height: auto !important;
    min-height: 0;
  }

  .doc-date-nav-list {
    display: flex;
    min-height: 0;
    flex: 0 1 auto;
    gap: 8px;
    overflow-x: auto;
    overflow-y: hidden;
    padding: 2px 1px 8px;
    overscroll-behavior-x: contain;
    scroll-snap-type: x proximity;
    -webkit-overflow-scrolling: touch;
  }

  .doc-schedule-workspace .doc-date-nav-list > button {
    width: auto;
    min-width: min(190px, 74vw);
    flex: 0 0 auto;
    min-height: 44px;
    margin-top: 0 !important;
    scroll-snap-align: start;
    touch-action: manipulation;
  }

  .doc-schedule-main-flow {
    width: 100%;
    height: auto;
    overflow: visible;
    padding: 0 0 8px;
  }

  .doc-schedule-toolbar {
    display: grid;
    align-items: stretch;
    gap: 10px;
    margin-bottom: 12px;
    padding: 0;
  }

  .doc-schedule-toolbar > div:first-child {
    min-height: 28px;
    padding-inline: 2px;
  }

  .doc-toolbar-actions {
    display: flex;
    width: 100%;
    min-width: 0;
    flex-wrap: wrap;
    gap: 8px;
  }

  .sync-indicator {
    min-height: 44px;
    flex: 1 1 150px;
    justify-content: center;
    padding-inline: 12px;
  }

  .doc-weekly-history {
    display: grid;
    width: 100%;
    min-height: 44px;
    grid-template-columns: auto auto minmax(0, 1fr) auto;
    gap: 6px;
  }

  .doc-weekly-history select {
    width: 100%;
    min-width: 0;
    max-width: none;
  }

  .doc-add-date {
    margin-left: auto;
  }


  .doc-schedule-workspace button {
    min-width: 44px;
    min-height: 44px;
    touch-action: manipulation;
  }

  .doc-schedule-workspace button:focus-visible,
  .doc-schedule-workspace input:focus-visible,
  .doc-schedule-workspace select:focus-visible,
  .doc-schedule-workspace textarea:focus-visible,
  .doc-import-dialog button:focus-visible,
  .doc-confirm-dialog button:focus-visible {
    outline: 2px solid rgba(37, 99, 235, 0.72);
    outline-offset: 2px;
  }

  .doc-schedule-workspace button:active,
  .doc-import-dialog button:active,
  .doc-confirm-dialog button:active {
    opacity: 0.82;
  }

  .doc-schedule-workspace input:not([type="checkbox"]):not([type="radio"]),
  .doc-schedule-workspace select {
    min-height: 44px;
    font-size: 16px;
  }

  .doc-schedule-workspace textarea {
    font-size: 16px !important;
    line-height: 1.55;
  }

  .date-paper {
    overflow: visible;
    border-radius: 18px !important;
    padding: 14px !important;
  }

  .daily-report-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .daily-report-title {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    flex-wrap: wrap;
    gap: 6px;
    padding-block: 4px;
  }

  .daily-report-title:focus-visible {
    border-radius: 10px;
    outline: 2px solid rgba(37, 99, 235, 0.72);
    outline-offset: 2px;
  }

  .daily-report-title h3 {
    max-width: 100%;
    font-size: 15px;
    white-space: normal;
  }

  .daily-report-actions {
    width: 100%;
    flex-wrap: wrap;
    justify-content: flex-start;
    gap: 8px;
    overflow: visible;
  }

  .daily-report-actions button {
    height: 44px;
    min-height: 44px;
    padding-inline: 10px;
    font-size: 12px;
  }

  .daily-report-header > .relative {
    width: 100%;
    border-left: 0;
    padding-left: 0;
  }

  .parent-category-block {
    flex-direction: column !important;
    gap: 12px;
  }

  .parent-category-card {
    position: static !important;
    top: auto !important;
    width: 100% !important;
    transform: none !important;
  }

  .category-splitter {
    display: none !important;
  }

  .parent-category-block > .flex-grow {
    width: 100%;
  }

  .category-header {
    min-height: 52px;
    flex-wrap: nowrap;
    gap: 8px;
    padding: 8px;
  }

  .category-header > div:first-child {
    min-width: 0;
    flex: 1 1 0;
  }

  .category-header input {
    width: 100%;
    min-width: 0 !important;
    max-width: 100%;
  }

  .category-header button,
  .category-header-actions {
    opacity: 1 !important;
  }

  .category-header-actions {
    width: auto;
  }

  .daily-report-row {
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 8px;
    padding: 8px !important;
  }

  .daily-report-type-toggle,
  .daily-report-time-add {
    margin-top: 0;
    opacity: 1 !important;
    pointer-events: auto !important;
  }

  .daily-report-todo-toggle-wrap {
    display: flex;
    width: 44px;
    height: 44px;
    flex: 0 0 44px;
    align-items: center;
    justify-content: center;
    margin: 0;
  }

  .daily-report-todo-toggle {
    position: relative;
    width: 20px;
    height: 20px;
    min-width: 20px !important;
    min-height: 20px !important;
  }

  .daily-report-todo-toggle::after {
    position: absolute;
    inset: -12px;
    content: "";
  }

  .daily-report-row > .flex-grow {
    min-width: 120px;
    flex: 1 1 160px;
    padding-top: 8px;
  }

  .daily-report-row-tools {
    position: static;
    display: flex;
    width: 100%;
    flex: 1 0 100%;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }

  .daily-report-row-command-bar > button,
  .daily-report-row-command-bar > .relative > button,
  .daily-report-action-pair > button,
  .daily-report-category-options button {
    min-height: 44px;
    touch-action: manipulation;
  }

  .daily-report-category-options input {
    min-height: 44px;
    font-size: 16px;
  }

  .daily-report-more-trigger {
    width: 44px;
    height: 44px;
    opacity: 1;
    pointer-events: auto;
  }

  .input-time-compact {
    width: 108px;
    height: 44px;
    font-size: 16px;
  }

  .doc-create-today {
    min-height: 120px;
    align-items: stretch;
    flex-direction: column;
    gap: 12px;
    border-radius: 18px;
    padding: 16px;
  }

  .doc-create-today:focus-visible {
    outline: 2px solid rgba(37, 99, 235, 0.72);
    outline-offset: 2px;
  }





  .doc-schedule-workspace .animate-bounce,
  .doc-schedule-workspace .animate-pulse,
  .doc-schedule-workspace .animate-pulse-slow {
    animation: none;
  }

  .doc-import-backdrop,
  .doc-confirm-backdrop {
    top: var(--mobile-visible-top, 0px);
    bottom: auto;
    height: var(--mobile-visible-height, 100dvh);
    align-items: flex-end;
    padding: env(safe-area-inset-top) 0 0;
    background: rgba(15, 23, 42, 0.48);
  }

  .doc-import-dialog,
  .doc-confirm-dialog {
    width: 100%;
    max-width: none;
    max-height: 100%;
    border-right: 0;
    border-bottom: 0;
    border-left: 0;
    border-radius: 24px 24px 0 0;
  }

  .doc-import-dialog {
    display: flex;
    min-height: 0;
    flex-direction: column;
  }

  .doc-import-header {
    flex-shrink: 0;
    padding: 18px 16px 14px;
  }

  .doc-import-body {
    min-height: 0;
    max-height: none;
    flex: 1 1 auto;
    padding: 14px 16px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .doc-import-footer {
    flex-shrink: 0;
    flex-wrap: wrap;
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  }

  .doc-import-footer > div:last-child {
    margin-left: auto;
  }

  .doc-confirm-dialog {
    overflow-y: auto;
    padding: 20px max(16px, env(safe-area-inset-right))
      calc(18px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  }

  .doc-confirm-actions {
    gap: 8px;
  }

  .doc-import-dialog button,
  .doc-confirm-dialog button {
    min-height: 44px;
    touch-action: manipulation;
  }

  .doc-schedule-toast {
    top: calc(var(--mobile-visible-top, 0px) + env(safe-area-inset-top) + 72px);
    right: max(12px, env(safe-area-inset-right));
    bottom: auto;
    left: max(12px, env(safe-area-inset-left));
    z-index: 120;
    width: fit-content;
    max-width: min(360px, calc(100vw - 24px));
    min-height: 52px;
    margin-inline: auto;
    gap: 8px;
    padding: 4px 4px 4px 12px;
    border-radius: 16px;
    box-shadow: 0 8px 24px rgb(15 23 42 / .12);
    transform: none;
    animation: none;
  }

  .doc-schedule-toast.is-short-toast-viewport { top: calc(var(--mobile-visible-top, 0px) + max(8px, env(safe-area-inset-top))); }
  .doc-schedule-toast > div:first-child { width: 22px; height: 22px; }
  .doc-schedule-toast .doc-toast-copy { max-height: min(60px, calc(var(--mobile-visible-height, 100dvh) * .24)); overflow-y: auto; overscroll-behavior: contain; }
  .doc-toast-copy > span:first-child { font-size: 13px; font-weight: 600; line-height: 18px; }
  .doc-toast-copy > span + span { font-size: 11.5px; line-height: 16px; }
  .doc-schedule-toast .doc-toast-close { display: grid; flex: 0 0 44px; width: 44px; height: 44px; min-height: 44px; place-items: center; border: 0; border-radius: 10px; padding: 0; background: transparent; color: #64748b; cursor: pointer; }
  .doc-toast-close:focus-visible { outline: 2px solid #6366f1; outline-offset: 1px; }
  :global(html.dark .doc-toast-close) { color: #94a3b8; }
  .doc-schedule-toast.toast-fade-enter-active, .doc-schedule-toast.toast-fade-leave-active { transition: opacity 160ms ease; }
  .doc-schedule-toast.toast-fade-enter-from, .doc-schedule-toast.toast-fade-leave-to { opacity: 0; transform: none; }
}

@media (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (max-width: 960px) and (max-height: 500px) {
  .doc-import-backdrop,
  .doc-confirm-backdrop {
    align-items: center;
    padding: max(10px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right))
      max(10px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  }

  .doc-import-dialog,
  .doc-confirm-dialog {
    width: min(680px, 100%);
    max-height: 100%;
    border: 1px solid rgba(148, 163, 184, 0.28);
    border-radius: 20px;
  }
}

@media (max-width: 359.98px) {
  .doc-view-tabs {
    grid-template-columns: minmax(0, 1fr);
  }

  .doc-progress-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .doc-progress-body > :first-child {
    grid-row: auto;
    justify-self: center;
  }

  .doc-schedule-main-flow [class~="grid-cols-2"] {
    grid-template-columns: minmax(0, 1fr);
  }

  .doc-confirm-actions,
  .doc-import-footer,
  .doc-import-footer > div:last-child {
    width: 100%;
  }

  .doc-confirm-actions button,
  .doc-import-footer > div:last-child button {
    flex: 1 1 0;
  }
}

@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .doc-schedule-workspace.is-monthly-view, .doc-schedule-workspace.is-work-report-view { overflow: hidden; }
  .doc-schedule-workspace input:not([type=checkbox]):not([type=radio]), .doc-schedule-workspace select, .daily-report-row-command-bar input { font-size: 16px; }
  .daily-report-row textarea { max-height: max(72px, calc(var(--mobile-visible-height, 100dvh) - 160px)); overflow-y: auto !important; }
  .doc-recovery-launchers {
    top: calc(var(--mobile-visible-top, 0px) + var(--mobile-visible-height, 100dvh) - 12px);
    bottom: auto; transform: translateY(-100%);
    max-height: calc(var(--mobile-visible-height, 100dvh) - 24px); overflow-y: auto;
    animation: none;
  }
  :global(.is-short-visible-workbench .doc-schedule-workspace) { gap: 4px; }
  :global(.is-short-visible-workbench .doc-schedule-header) { padding: 2px; }
  :global(.is-short-visible-workbench .doc-view-tabs) { padding: 0; }
  :global(.is-short-visible-workbench .doc-import-dialog) { display: block; overflow-y: auto; }
  :global(.is-short-visible-workbench .doc-import-header),
  :global(.is-short-visible-workbench .doc-import-footer) { padding-block: 8px; }
}

@media (min-width: 821px) and (max-width: 1023px) {
  .doc-schedule-workspace { overflow-y: auto; }
  .doc-schedule-workspace .doc-view-tabs {
    max-width: 100%;
    white-space: nowrap;
    overflow-x: auto;
  }
  .doc-view-tabs button { flex-shrink: 0; padding-inline: 8px; }
  .records-view { flex: none; gap: 10px; }
  .records-view .doc-schedule-main-flow { height: auto; overflow: visible; width: 100%; }
  .doc-records-sidebar { display: grid; align-items: start; gap: 8px; grid-template-columns: 210px minmax(0, 1fr); padding: 0; }
  .doc-date-nav-card { height: auto; min-width: 0; }
  .doc-date-nav-list { max-height: 165px; }
  .doc-date-nav-card :deep(.doc-mini-calendar) { margin-top: 4px; padding-top: 0; }
  .doc-date-nav-card :deep(.mini-calendar-mobile-toggle) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: 40px;
    font-size: 13px;
  }
  .doc-date-nav-card :deep(.doc-mini-calendar:not(.is-mobile-open) .mini-calendar-body) { display: none; }
  .doc-date-nav-card :deep(.is-mobile-open .mini-calendar-mobile-toggle svg) { transform: rotate(180deg); }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .records-view { gap: 8px; }
  .records-view .doc-toolbar-actions > * { min-height: 44px; }
  .records-view .doc-schedule-toolbar { margin-bottom: 8px; }
  .records-view .date-paper { padding: 6px 9px !important; border-radius: 10px !important; }
  .records-view .daily-report-header {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0;
    padding-bottom: 4px;
    margin-bottom: 6px;
  }
  .records-view .daily-report-title { grid-column: 1 / -1; }
  .records-view .report-count { margin-left: auto; }
  .records-view .weekly-report-badge, .records-view .report-count-unit { display: none; }
  .records-view .daily-report-header:has([aria-expanded="false"].daily-report-title) { padding-bottom: 0; margin: 0; }
  .records-view .daily-report-actions { display: contents; }
  .records-view .daily-report-header button { padding-inline: 4px; justify-content: flex-start; min-height: 44px; }
  .records-view .daily-report-header > .relative { width: auto; }
  .records-view .parent-category-card { padding: 3px 5px 3px 9px; gap: 3px; }
  .records-view .report-parent-actions { width: 100%; }
  .records-view .report-parent-actions > div { gap: 0; }
  .records-view .report-parent-actions > div > span { display: none; }
  .records-view .report-parent-actions > div:first-child { flex: 1; justify-content: space-around; }
  .records-view .report-parent-actions button { padding-inline: 3px; }
  .records-view .report-parent-title button { margin: 0; }
  .records-view .report-parent-title > div { align-items: center; }
  .records-view .category-block .category-header { min-height: 44px; padding: 2px 4px 2px 0; }
  .records-view .daily-report-row {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) auto;
    align-items: start;
    gap: 0;
    padding: 2px 0 !important;
  }
  .records-view .daily-report-row-content { min-width: 0; grid-area: 1 / 2; padding: 9px 0; }
  .records-view .daily-report-todo-toggle-wrap { grid-area: 1 / 1; }
  .records-view .daily-report-type-toggle { grid-area: 1 / 1; padding: 0; }
  .records-view .daily-report-type-toggle button { display: grid; place-items: center; }
  .records-view .daily-report-row-tools { grid-area: 1 / 3; margin: 0; }
  .records-view .daily-report-row:has(.daily-report-todo-toggle-wrap) .daily-report-type-toggle { grid-area: 2 / 1; }
  .records-view .daily-report-row:has(.daily-report-todo-toggle-wrap) .daily-report-row-tools { grid-area: 2 / 2 / 3 / -1; }
  .doc-entry-dialog { top: var(--mobile-visible-top, 0px); bottom: auto; margin-top: calc(var(--mobile-visible-height, 100dvh) / 2); transform: translateY(-50%); }
  .doc-entry-dialog button { min-height: 44px; }
}

@media (max-width: 359.98px) {
  .records-view .parent-category-card { padding-inline: 6px 2px; }
}

@media (prefers-reduced-motion: reduce) {
  .doc-schedule-workspace *,
  .doc-import-dialog,
  .doc-import-dialog *,
  .doc-confirm-dialog,
  .doc-confirm-dialog *,
  .doc-schedule-toast *,
  .doc-schedule-toast {
    scroll-behavior: auto !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
</style>
