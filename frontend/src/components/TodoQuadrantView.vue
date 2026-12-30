<script setup>
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from "vue";
import {
  Loader2,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowUpDown,
  ArrowUpLeft,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowDownRight,
  Check,
  Clock,
  Flame,
  Funnel,
  Target,
  Feather,
  Repeat,
  Move,
  LayoutGrid,
  List as ListIcon,
  Inbox,
  CalendarCheck2,
  CalendarDays,
  SquarePen,
  RefreshCw,
  RotateCwSquare,
  Users,
  WalletCards,
  Watch,
  CloudSun,
  Paperclip,
  RotateCcw,
  Sparkles,
  X
} from "@lucide/vue";

import {
  getPersonalTodos,
  savePersonalTodoOrder,
  getPersonalTodo,
  getPersonalTodoWorkspace,
  createPersonalTodo,
  carryoverPreviousPersonalTodos,
  updatePersonalTodo,
  deletePersonalTodo,
  getHolidayOverrides
} from "../api/client.js";
import {
  getChineseLunarInfo
} from "../utils/chinaHolidays.js";
import { getScopedStorageItem, setScopedStorageItem } from "../utils/userStorage.js";
import { dismissAppToast, showAppToast } from "../utils/appToast.js";
import { forceRefreshCurrentPage } from "../utils/forceRefreshPage.js";
import { annualRule, HOLIDAY_CHANGE_KEY } from "../utils/calendarHolidays.js";
import { filterNames, planningRange, backlogTasks, needsIndividualEdit, isPendingTask, taskProgress } from "../utils/todoPlanning.js";
import TodoPlanner from "./TodoPlanner.vue";
import { calendarViews, isDateKey } from "../utils/calendarDates.js";
import { listenForTodos, pastReminder, recentTodos, shiftedReminder, todoRequestId, todoTarget } from "../utils/todoBridge.js";
import AgendaEditor from "./agenda/AgendaEditor.vue";
import { useAgendaActions } from "./agenda/useAgendaActions.js";
import { getAgenda, getLegacyAgendaEntry, saveAgenda } from "../api/client.js";
import { asTask, agendaTarget, carryoverItems, readAgendaList, recentAgenda, taskDays, taskInfo } from "../utils/agendaItems.js";
import TodoTaskList from "./TodoTaskList.vue";
import TodoOrderDialog from "./TodoOrderDialog.vue";
import { orderedTodos } from "../../../shared/todoOrder.mjs";
import PersistentTodoSection from "./PersistentTodoSection.vue";
import { usePersistentTodos } from "../utils/usePersistentTodos.js";
import TodoMobileMoreMenu from "./TodoMobileMoreMenu.vue";
import WatchTodoSettings from "./WatchTodoSettings.vue";
import { TODO_SWIPE, useTodoSwipe } from "../utils/useTodoSwipe.js";
import { useTodoPreferences } from "../utils/useTodoPreferences.js";

const watchSettings = ref(null);
const props = defineProps({
  notificationTarget: { type: Object, default: null },
  unifiedAgenda: Boolean,
  agendaKey: String,
  agendaNoticeDate: String,
  canOpenCalendar: Boolean,
  calendarOrigin: Object,
  sessionToken: {
    type: String,
    required: true
  },
  storageScope: {
    type: String,
    default: "anonymous"
  },
  canSwitchToAccounting: {
    type: Boolean,
    default: false
  },
  canSwitchToWeather: {
    type: Boolean,
    default: false
  }
});
const emit = defineEmits(["switch-to-accounting", "switch-to-weather", "navigate"]);

// 按重要性优先展示；key 是持久化分类编号，不随象限位置变化。
const QUADRANTS = [
  {
    key: 2, title: "重要且紧急", icon: Flame, color: "red",
    emptyHint: "暂无待办",
    cardBg: "bg-red-50/70 dark:bg-red-950/40",
    cardBorder: "border-red-200 dark:border-red-900/50",
    titleText: "text-red-700 dark:text-red-400",
    chipBg: "bg-red-100 dark:bg-red-900/50",
    chipText: "text-red-700 dark:text-red-300",
    dot: "bg-red-500",
    checkBg: "bg-red-500",
    hover: "hover:bg-red-100 dark:hover:bg-red-900/40",
    checkComplete: "bg-red-500 border-red-500",
    rowBg: "bg-red-100/70 dark:bg-red-900/30",
    rowHover: "hover:bg-red-100 dark:hover:bg-red-900/50",
    badgeBg: "bg-white/80 dark:bg-gray-800/70"
  },
  {
    key: 4, title: "重要不紧急", icon: Target, color: "blue",
    emptyHint: "暂无待办",
    cardBg: "bg-blue-50/70 dark:bg-blue-950/40",
    cardBorder: "border-blue-200 dark:border-blue-900/50",
    titleText: "text-blue-700 dark:text-blue-400",
    chipBg: "bg-blue-100 dark:bg-blue-900/50",
    chipText: "text-blue-700 dark:text-blue-300",
    dot: "bg-blue-500",
    checkBg: "bg-blue-500",
    hover: "hover:bg-blue-100 dark:hover:bg-blue-900/40",
    checkComplete: "bg-blue-500 border-blue-500",
    rowBg: "bg-blue-100/70 dark:bg-blue-900/30",
    rowHover: "hover:bg-blue-100 dark:hover:bg-blue-900/50",
    badgeBg: "bg-white/80 dark:bg-gray-800/70"
  },
  {
    key: 1, title: "紧急不重要", icon: Clock, color: "amber",
    emptyHint: "暂无待办",
    cardBg: "bg-amber-50/70 dark:bg-amber-950/40",
    cardBorder: "border-amber-200 dark:border-amber-900/50",
    titleText: "text-amber-700 dark:text-amber-400",
    chipBg: "bg-amber-100 dark:bg-amber-900/50",
    chipText: "text-amber-700 dark:text-amber-300",
    dot: "bg-amber-500",
    checkBg: "bg-amber-500",
    hover: "hover:bg-amber-100 dark:hover:bg-amber-900/40",
    checkComplete: "bg-amber-500 border-amber-500",
    rowBg: "bg-amber-100/70 dark:bg-amber-900/30",
    rowHover: "hover:bg-amber-100 dark:hover:bg-amber-900/50",
    badgeBg: "bg-white/80 dark:bg-gray-800/70"
  },
  {
    key: 3, title: "不重要不紧急", icon: Feather, color: "emerald",
    emptyHint: "暂无待办",
    cardBg: "bg-emerald-50/70 dark:bg-emerald-950/40",
    cardBorder: "border-emerald-200 dark:border-emerald-900/50",
    titleText: "text-emerald-700 dark:text-emerald-400",
    chipBg: "bg-emerald-100 dark:bg-emerald-900/50",
    chipText: "text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
    checkBg: "bg-emerald-500",
    hover: "hover:bg-emerald-100 dark:hover:bg-emerald-900/40",
    checkComplete: "bg-emerald-500 border-emerald-500",
    rowBg: "bg-emerald-100/70 dark:bg-emerald-900/30",
    rowHover: "hover:bg-emerald-100 dark:hover:bg-emerald-900/50",
    badgeBg: "bg-white/80 dark:bg-gray-800/70"
  }
];
const QUADRANT_MAP = new Map(QUADRANTS.map((q) => [q.key, q]));
const WEEK_LABELS = ["一", "二", "三", "四", "五", "六", "日"];
const RADIAL_HOLD_MS = 240;
const RADIAL_AIM_DISTANCE = 36;
const RADIAL_ARROWS = [
  { key: 2, dx: -1, dy: -1, icon: ArrowUpLeft, direction: "is-up-left", color: "is-red" },
  { key: 4, dx: 1, dy: -1, icon: ArrowUpRight, direction: "is-up-right", color: "is-blue" },
  { key: 1, dx: -1, dy: 1, icon: ArrowDownLeft, direction: "is-down-left", color: "is-amber" },
  { key: 3, dx: 1, dy: 1, icon: ArrowDownRight, direction: "is-down-right", color: "is-emerald" }
];

function todayKey() {
  const now = new Date();
  return formatDateKey(now);
}

function formatDateKey(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDateKey(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function weekStartOf(key) {
  const date = parseDateKey(key);
  const day = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - day);
  return date;
}

function addDays(key, days) {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + days);
  return formatDateKey(date);
}

const origin = computed(() => {
  const link = props.calendarOrigin;
  return props.canOpenCalendar && isDateKey(link?.date) && Object.hasOwn(calendarViews, link.view) ? link : null;
});
const calendarDate = computed(() => isDateKey(origin.value?.targetDate) ? origin.value.targetDate : origin.value?.date);
const selectedDate = ref(props.agendaNoticeDate || props.notificationTarget?.todoDate || calendarDate.value || todayKey());
watch(() => props.agendaNoticeDate, date => {
  if (isDateKey(date)) selectDate(date);
});
function openCalendar(todo = null) {
  if (!props.canOpenCalendar) return;
  if (todo && editing.value.visible) closeEditing(false);
  const query = todo?.entry ? { view: "day", date: todo.entry.date, agendaKey: todo.entry.occurrenceKey } : todo ? { view: "day", ...todoTarget(todo) } : { view: "month", date: selectedDate.value };
  emit("navigate", "calendar", { query });
}
defineExpose({ openCalendar });
function returnCalendar() {
  if (!origin.value) return;
  const previous = history.state?.back;
  if (previous === "/calendar?view=" + origin.value.view + "&date=" + origin.value.date) history.back();
  else emit("navigate", "calendar", { query: { view: origin.value.view, date: origin.value.date } });
}
const todos = ref([]);
const dayOrders = ref({});
const orderDialog = ref(null);
const emptyWorkspace = () => ({
  id: null, name: "个人待办", isShared: false, memberRole: "owner", memberCount: 1, members: []
});
const workspace = ref(emptyWorkspace());
const persistent = usePersistentTodos(props, handleLostWorkspace);
let latestWorkspaceRequestId = 0;
const agenda = useAgendaActions(
  props, "list", computed(() => workspace.value?.id ? workspace.value : null),
  () => fetchTodos({ showLoading: false }), selectDate
);
const { editor: agendaEditor } = agenda;
const taskInterval = ref([]);
function locateCalendarEntry(entry) {
  agenda.close();
  openCalendar({ entry });
}
function editAgenda(entry) { agenda.open({ entry }); }
async function agendaMutation(todo, action, changes) {
  if (agenda.busy.value) return;
  setTodoMutating(todo.id, true);
  try {
    await agenda.perform(todo.entry, action, changes);
  } finally {
    setTodoMutating(todo.id, false);
    closeSwipeAction(todo.id);
  }
}
const holidayOverrides = ref([]);
const rulesReady = ref(false);
const shiftRules = computed(() => new Map(holidayOverrides.value.map(item => [item.date, item])));
const loading = ref(true);
const hasLoadedTodos = ref(false);
const todosLoadError = ref("");
const workspaceLoadStatus = ref("loading");
const syncStatus = ref("synced");
const refreshAction = ref({ loading: false });
const pageRefreshLoading = ref(false);
const monthExpanded = ref(false);
const visibleMonth = ref(selectedDate.value.slice(0, 7));
const todoPreferences = useTodoPreferences(props, () => !modeSwitchDisabled.value);
const workMode = computed(() => todoPreferences.preferences.value.mode);
const viewMode = computed(() => todoPreferences.preferences.value.quadrantLayout);
// 只在手机四象限内切换，不改动账号保存的网格、列表偏好。
const persistentTab = ref(false);
const persistentToolbar = ref(null);

function navigateBoardTabs(event, showPersistent) {
  if (modeSwitchDisabled.value) return;
  persistentTab.value = showPersistent;
  event.currentTarget.querySelectorAll('[role="tab"]')[showPersistent ? 1 : 0]?.focus({ preventScroll: true });
}

watch(workMode, () => { persistentTab.value = false; });
const preferenceStatusLabel = computed(() => ({
  loading: "正在同步", saving: "保存中", saved: "已记住", error: "未同步"
})[todoPreferences.status.value]);
const mutatingTodoIds = ref(new Set());
let latestTodosRequestId = 0;
let loadedTodosWorkspaceId = null;
let todayRefreshTimer = null;
let mobileViewportRestoreTimer = null;
let mobileInputViewportFrame = null;
let orientationSettleTimer = null;
const todoPageRef = ref(null);
const mobileInputViewportStyle = ref({});

const MOBILE_TODO_LAYOUT_MEDIA = [
  "(max-width: 820px)",
  "(hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)"
].join(", ");

function syncMobileInputViewport() {
  if (!window.matchMedia(MOBILE_TODO_LAYOUT_MEDIA).matches) {
    mobileInputViewportStyle.value = {};
    return;
  }

  const viewport = window.visualViewport;
  if (viewport && Math.abs(viewport.scale - 1) > 0.05) return;
  // 旋转途中可能先收到新布局宽度，后收到新可视视口。此时让弹窗先按 CSS 布局。
  const viewportMatchesLayout = viewport?.height > 0 && Math.abs(viewport.width - window.innerWidth) <= 1;
  mobileInputViewportStyle.value = (editing.value.visible || quickAdd.value.visible) && viewportMatchesLayout
    ? {
        top: `${Math.max(0, viewport.offsetTop)}px`,
        bottom: "auto",
        height: `${viewport.height}px`
      }
    : {};

  if (mobileInputViewportFrame) cancelAnimationFrame(mobileInputViewportFrame);
  mobileInputViewportFrame = requestAnimationFrame(() => {
    // 外壳也在这一帧更新可视高度，下一帧再按调整后的滚动区域定位。
    mobileInputViewportFrame = requestAnimationFrame(() => {
      mobileInputViewportFrame = null;
      const activeElement = document.activeElement;
      if (!(activeElement instanceof HTMLElement) || !activeElement.matches("input, textarea")) return;
      const fields = quickFieldsRef.value;
      if (fields?.contains(activeElement)) {
        // 只调整弹窗内部滚动，避免 scrollIntoView 推动外层文档。
        const field = activeElement.getBoundingClientRect();
        const bounds = fields.getBoundingClientRect();
        if (field.top < bounds.top) fields.scrollTop += field.top - bounds.top;
        else if (field.bottom > bounds.bottom) fields.scrollTop += field.bottom - bounds.bottom;
      } else if (editDialogRef.value?.contains(activeElement)) {
        activeElement.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
  });
}

function restoreMobileWorkbenchViewport() {
  if (!window.matchMedia(MOBILE_TODO_LAYOUT_MEDIA).matches) return;

  const activeElement = document.activeElement;
  if (
    activeElement instanceof HTMLElement
    && activeElement.matches('input, textarea, select, [contenteditable="true"]')
  ) {
    activeElement.blur();
  }

  const resetRootScroll = () => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    if (document.scrollingElement) {
      document.scrollingElement.scrollTop = 0;
      document.scrollingElement.scrollLeft = 0;
    }
  };

  requestAnimationFrame(resetRootScroll);
  if (mobileViewportRestoreTimer) clearTimeout(mobileViewportRestoreTimer);
  mobileViewportRestoreTimer = window.setTimeout(() => {
    resetRootScroll();
    mobileViewportRestoreTimer = null;
  }, 420);
}

function showCollaborationMessage(message, type = "info") {
  showAppToast(message, { type, key: "todo-collaboration" });
}

function isTodoMutating(todoId) {
  return mutatingTodoIds.value.has(todoId);
}

function setTodoMutating(todoId, active) {
  const next = new Set(mutatingTodoIds.value);
  if (active) next.add(todoId);
  else next.delete(todoId);
  mutatingTodoIds.value = next;
}

function invalidatePendingTodoLoads() {
  latestTodosRequestId += 1;
}

function memberName(userId) {
  const member = workspace.value.members.find((item) => Number(item.userId) === Number(userId));
  if (!member) return "成员";
  return member.isCurrentUser ? "我" : member.displayName || member.username || "成员";
}

function todoAttribution(todo) {
  if (todo.entry) return taskInfo(todo.entry);
  if (!workspace.value.isShared) return "";
  const creator = todo.created_by_display_name || memberName(todo.created_by_user_id);
  const updater = todo.updated_by_display_name || memberName(todo.updated_by_user_id);
  return creator === updater ? `${creator}创建` : `${creator}创建 · ${updater}修改`;
}

const LEFT_WIDTH_STORAGE_KEY = "ma_personal_todo_left_width";
// 未拖动时由 CSS 按可用宽度选择默认值，已保存的偏好仍受清单最小宽度约束。
const leftWidth = ref(null);

function restoreLeftWidth() {
  try {
    const cached = getScopedStorageItem(LEFT_WIDTH_STORAGE_KEY, props.storageScope);
    const parsed = Number.parseInt(cached, 10);
    leftWidth.value = parsed >= 244 && parsed <= 420 ? parsed : null;
  } catch (error) {
    leftWidth.value = null;
  }
}

function startResizeLeft(e) {
  if (e.button !== 0 || !e.isPrimary) return;
  e.preventDefault();
  const splitter = e.currentTarget;
  const side = splitter.previousElementSibling;
  const board = splitter.nextElementSibling;
  const startX = e.clientX;
  const startWidth = side.offsetWidth;
  const savedWidth = leftWidth.value;
  const minWidth = parseFloat(getComputedStyle(side).minWidth);
  const boardMin = parseFloat(getComputedStyle(board).minWidth);
  const maxWidth = Math.min(420, startWidth + board.clientWidth - boardMin);

  const resize = (event) => {
    if (event.pointerId !== e.pointerId) return;
    const width = Math.round(startWidth + event.clientX - startX);
    const next = Math.max(minWidth, Math.min(maxWidth, width));
    leftWidth.value = next === startWidth ? savedWidth : next;
  };

  const finish = (event) => {
    if (event.pointerId !== e.pointerId) return;
    splitter.removeEventListener("pointermove", resize);
    splitter.removeEventListener("pointercancel", finish);
    splitter.removeEventListener("lostpointercapture", finish);
    if (event.type === "pointercancel") {
      leftWidth.value = savedWidth;
    } else if (leftWidth.value !== savedWidth) {
      setScopedStorageItem(LEFT_WIDTH_STORAGE_KEY, props.storageScope, String(leftWidth.value));
    }
  };

  splitter.setPointerCapture(e.pointerId);
  splitter.addEventListener("pointermove", resize);
  splitter.addEventListener("pointercancel", finish);
  splitter.addEventListener("lostpointercapture", finish);
}

const editing = ref({
  visible: false,
  id: null,
  todoDate: "",
  content: "",
  quadrant: 1,
  revision: null,
  remindTime: "",
  saving: false,
  error: "",
  conflict: null
});

const editDialogRef = ref(null);
const editContentRef = ref(null);
const moveDialogRef = ref(null);
const confirmDialogRef = ref(null);
const confirmCancelRef = ref(null);
let editingReturnFocusElement = null;
let movingReturnFocusElement = null;
let confirmReturnFocusElement = null;
let quickAddReturnFocusElement = null;
const quickDialogRef = ref(null);
const quickFieldsRef = ref(null);
const monthDialogRef = ref(null);
const monthPickerButtonRef = ref(null);
const unclassifiedOpen = ref(false);
const unclassifiedDialogRef = ref(null);
const unclassifiedCloseRef = ref(null);
let unclassifiedReturnFocusElement = null;

function createQuickAddDraft(quadrant) {
  return { visible: false, todoDate: "", quadrant, content: "", remindTime: "", scheduleExpanded: false, saving: false };
}
const quickAdd = ref(createQuickAddDraft(2));
const quickAddInputRef = ref(null);
const mobileWorkbenchRef = ref(null);
const radialStageRef = ref(null);
const radialAnchor = ref(null);
const radialAdd = ref({ active: false, quadrantKey: null });
let radialTimer = 0;
let radialOrigin = null;
let suppressRadialClick = false;

const carryoverAction = ref({
  loading: false
});

const movingMenu = ref({ visible: false, todo: null });

const confirmModal = ref({
  visible: false,
  title: "确认删除",
  message: "确定要删除这条待办吗？",
  resolve: null
});
const modeSwitchDisabled = computed(() => editing.value.visible || quickAdd.value.visible
  || movingMenu.value.visible || confirmModal.value.visible || monthExpanded.value || unclassifiedOpen.value
  || mutatingTodoIds.value.size > 0 || carryoverAction.value.loading);
const unclassifiedCovered = computed(() => !!agendaEditor.value || editing.value.visible || movingMenu.value.visible || confirmModal.value.visible);
const modeScrollPositions = new Map();
watch(monthExpanded, async open => {
  if (open) {
    await nextTick();
    focusableElements(monthDialogRef.value)[0]?.focus({ preventScroll: true });
  } else {
    restoreFocus(monthPickerButtonRef.value);
  }
});

function visibleTodoScrollers() {
  return [...(todoPageRef.value?.querySelectorAll("[data-todo-scroll], .todo-mobile-quadrant-body, .todo-scrollbar, .todo-mobile-list-container") || [])]
    .filter(element => element.getClientRects().length);
}

async function switchWorkMode(mode) {
  if (modeSwitchDisabled.value || mode === workMode.value) return;
  modeScrollPositions.set(workMode.value, visibleTodoScrollers().map(element => element.scrollTop));
  todoPreferences.update({ mode });
  await nextTick();
  const positions = modeScrollPositions.get(mode) || [];
  visibleTodoScrollers().forEach((element, index) => { element.scrollTop = positions[index] || 0; });
}

function restoreFocus(element, { suppressVisual = false } = {}) {
  void nextTick(() => {
    if (!element?.isConnected || typeof element.focus !== "function") return;
    if (suppressVisual) {
      const className = "todo-silent-restored-focus";
      const clearSilentFocus = () => {
        element.classList.remove(className);
        element.removeEventListener("blur", clearSilentFocus);
        element.removeEventListener("keydown", clearSilentFocus);
        element.removeEventListener("pointerdown", clearSilentFocus);
      };
      element.classList.add(className);
      element.addEventListener("blur", clearSilentFocus);
      element.addEventListener("keydown", clearSilentFocus);
      element.addEventListener("pointerdown", clearSilentFocus);
    }
    try {
      element.focus({ preventScroll: true });
    } catch {
      element.focus();
    }
  });
}

function focusableElements(container) {
  if (!container) return [];
  return [...container.querySelectorAll(
    'button:not(:disabled), textarea:not(:disabled), input:not(:disabled), select:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'
  )].filter((element) => element.offsetParent !== null);
}

async function openUnclassified(returnFocus = document.activeElement) {
  if (unclassifiedOpen.value) return;
  unclassifiedReturnFocusElement = returnFocus;
  unclassifiedOpen.value = true;
  await nextTick();
  unclassifiedCloseRef.value?.focus({ preventScroll: true });
}

function closeUnclassified() {
  unclassifiedOpen.value = false;
  restoreFocus(unclassifiedReturnFocusElement);
  unclassifiedReturnFocusElement = null;
}

function handleDialogKeydown(event) {
  if (plannerOpen.value || agendaEditor.value) return;
  const activeDialog = confirmModal.value.visible
    ? confirmDialogRef.value
    : editing.value.visible
      ? editDialogRef.value
      : movingMenu.value.visible
        ? moveDialogRef.value
        : quickAdd.value.visible ? quickDialogRef.value
          : monthExpanded.value ? monthDialogRef.value
            : unclassifiedDialogRef.value;
  if (!activeDialog) return;

  if (event.key === "Escape") {
    event.preventDefault();
    if (confirmModal.value.visible) handleConfirmResult(false);
    else if (editing.value.visible) closeEditing();
    else if (movingMenu.value.visible) closeMovingMenu();
    else if (quickAdd.value.visible) closeQuickAdd();
    else if (monthExpanded.value) monthExpanded.value = false;
    else closeUnclassified();
    return;
  }

  if (event.key !== "Tab") return;
  const focusable = focusableElements(activeDialog);
  if (!focusable.length) {
    event.preventDefault();
    activeDialog.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && (document.activeElement === first || !activeDialog.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !activeDialog.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
}

function showConfirm(todo, returnFocusOverride = null) {
  confirmReturnFocusElement = returnFocusOverride || document.activeElement;
  if (confirmReturnFocusElement?.matches?.(".task-swipe-delete, .todo-swipe-delete-button")) {
    confirmReturnFocusElement = confirmReturnFocusElement.closest("[data-todo-id]")
      ?.querySelector(".task-list-content, .todo-edit-trigger");
  }
  confirmModal.value = {
    visible: true,
    title: "确认删除",
    message: `确定要删除「${todo.content.slice(0, 30)}」吗？`,
    resolve: null
  };
  return new Promise((resolve) => {
    confirmModal.value.resolve = resolve;
    void nextTick(() => confirmCancelRef.value?.focus());
  });
}

function handleConfirmResult(result) {
  const returnFocus = confirmReturnFocusElement;
  if (confirmModal.value.resolve) {
    confirmModal.value.resolve(result);
  }
  confirmModal.value.visible = false;
  confirmModal.value.resolve = null;
  confirmReturnFocusElement = null;
  restoreFocus(returnFocus);
}

const today = ref(todayKey());
const currentWeekStart = computed(() => weekStartOf(selectedDate.value));

const weekDays = computed(() => {
  const start = currentWeekStart.value;
  return Array.from({ length: 7 }, (_, i) => {
    const key = formatDateKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    return {
      key,
      day: parseDateKey(key).getDate(),
      weekLabel: WEEK_LABELS[i],
      isToday: key === today.value,
      isSelected: key === selectedDate.value,
      pendingCount: todosByDate.value.get(key)?.filter(isPendingTask).length || 0
    };
  });
});

// --- 移动端周历「鱼眼跟随放大与相邻日期让位」高级手势交互 ---
const weekCalendarRef = ref(null);
const isTouchingWeek = ref(false);
const touchHoverIndex = ref(-1);
const weekTransforms = ref(
  Array.from({ length: 7 }, () => ({ scale: 1, translateX: 0, translateY: 0, zIndex: 1 }))
);

let weekItemCenters = [];
let touchStartX = 0;
let touchStartY = 0;
let isSwipeInteraction = false;
let fisheyeRafId = null;
let lastVibrateIndex = -1;
let isMouseDownInteraction = false;

function measureWeekCenters() {
  if (!weekCalendarRef.value) return;
  const containerRect = weekCalendarRef.value.getBoundingClientRect();
  const buttons = weekCalendarRef.value.querySelectorAll(".todo-mobile-week-day");
  if (!buttons.length) return;
  weekItemCenters = Array.from(buttons).map((btn) => {
    const rect = btn.getBoundingClientRect();
    return rect.left + rect.width / 2 - containerRect.left;
  });
}

function updateWeekFisheye(touchX) {
  if (!weekItemCenters.length) measureWeekCenters();
  if (!weekItemCenters.length || !weekCalendarRef.value) return;

  const containerRect = weekCalendarRef.value.getBoundingClientRect();
  const itemWidth = containerRect.width / 7;
  const R = itemWidth * 1.8;  // 影响半径约 85-95px
  const maxScale = 1.28;      // 焦点日期平滑放大 28%
  const maxElevate = 3.5;     // 微向上浮动 3.5px
  const maxShift = 10.5;      // 相邻卡片向两侧让位 10.5px
  const R_shift = R * 1.65;

  let closestIdx = 0;
  let minDistance = Infinity;
  const nextTransforms = [];

  for (let i = 0; i < 7; i++) {
    const center = weekItemCenters[i] ?? (i + 0.5) * itemWidth;
    const dist = Math.abs(center - touchX);

    if (dist < minDistance) {
      minDistance = dist;
      closestIdx = i;
    }

    // 1. 缩放与垂直位移（余弦钟形曲线）
    let scale = 1;
    let translateY = 0;
    let zIndex = 1;

    if (dist < R) {
      const norm = dist / R;
      const intensity = (1 + Math.cos(Math.PI * norm)) / 2;
      scale = 1 + (maxScale - 1) * intensity;
      translateY = -maxElevate * intensity;
      zIndex = Math.round(intensity * 10) + 2;
    }

    // 2. 相邻日期同步让位位移（水平双向排斥波浪）
    let translateX = 0;
    const diff = center - touchX;
    if (dist < R_shift && Math.abs(diff) > 1) {
      const pushDir = diff > 0 ? 1 : -1;
      const shiftNorm = dist / R_shift;
      const shiftIntensity = Math.sin(Math.PI * shiftNorm);
      translateX = pushDir * maxShift * shiftIntensity;
      if (i === 0 && translateX < -1) translateX = -1;
      if (i === 6 && translateX > 1) translateX = 1;
    }

    nextTransforms.push({ scale, translateX, translateY, zIndex });
  }

  weekTransforms.value = nextTransforms;
  touchHoverIndex.value = closestIdx;

  // iOS 触觉反馈（如果支持 Vibration API）
  if (closestIdx !== lastVibrateIndex) {
    lastVibrateIndex = closestIdx;
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      try {
        navigator.vibrate(10);
      } catch (_) {}
    }
  }
}

function onWeekTouchStart(e) {
  if (!e.touches || e.touches.length !== 1) return;
  const touch = e.touches[0];
  touchStartX = touch.clientX;
  touchStartY = touch.clientY;
  isSwipeInteraction = false;
  lastVibrateIndex = -1;

  measureWeekCenters();
  if (!weekCalendarRef.value) return;
  const containerRect = weekCalendarRef.value.getBoundingClientRect();
  const currentX = touch.clientX - containerRect.left;

  isTouchingWeek.value = true;
  updateWeekFisheye(currentX);
}

function onWeekTouchMove(e) {
  if (!isTouchingWeek.value || !e.touches || e.touches.length !== 1) return;
  const touch = e.touches[0];
  const deltaX = Math.abs(touch.clientX - touchStartX);
  const deltaY = Math.abs(touch.clientY - touchStartY);

  if (!isSwipeInteraction && deltaY > 6 && deltaY >= deltaX) {
    cancelWeekTouch();
    return;
  }

  if (deltaX > 6 && deltaX > deltaY) {
    isSwipeInteraction = true;
  }

  if (!isSwipeInteraction) return;

  if (e.cancelable) {
    e.preventDefault();
  }

  if (fisheyeRafId) cancelAnimationFrame(fisheyeRafId);
  fisheyeRafId = requestAnimationFrame(() => {
    if (!weekCalendarRef.value) return;
    const containerRect = weekCalendarRef.value.getBoundingClientRect();
    const currentX = touch.clientX - containerRect.left;
    updateWeekFisheye(currentX);
  });
}

function cancelWeekTouch() {
  isSwipeInteraction = false;
  onWeekTouchEnd();
}

function onWeekTouchEnd(event) {
  if (!isTouchingWeek.value) return;
  if (isSwipeInteraction && event?.changedTouches?.[0] && weekCalendarRef.value) {
    updateWeekFisheye(event.changedTouches[0].clientX - weekCalendarRef.value.getBoundingClientRect().left);
  }
  if (fisheyeRafId) {
    cancelAnimationFrame(fisheyeRafId);
    fisheyeRafId = null;
  }

  const selectedIdx = touchHoverIndex.value;
  if (isSwipeInteraction && selectedIdx >= 0 && selectedIdx < weekDays.value.length) {
    const targetDay = weekDays.value[selectedIdx];
    if (targetDay && targetDay.key !== selectedDate.value) {
      selectDate(targetDay.key);
    }
  }

  isTouchingWeek.value = false;
  touchHoverIndex.value = -1;
  weekTransforms.value = Array.from({ length: 7 }, () => ({
    scale: 1,
    translateX: 0,
    translateY: 0,
    zIndex: 1
  }));
}

function onWeekMouseDown(e) {
  if (e.button !== 0) return;
  isMouseDownInteraction = true;
  touchStartX = e.clientX;
  touchStartY = e.clientY;
  isSwipeInteraction = false;
  lastVibrateIndex = -1;
  measureWeekCenters();
  if (!weekCalendarRef.value) return;
  const containerRect = weekCalendarRef.value.getBoundingClientRect();
  const currentX = e.clientX - containerRect.left;
  isTouchingWeek.value = true;
  updateWeekFisheye(currentX);
  window.addEventListener("mousemove", onWeekMouseMove);
  window.addEventListener("mouseup", onWeekMouseUp);
}

function onWeekMouseMove(e) {
  if (!isMouseDownInteraction || !weekCalendarRef.value) return;
  const deltaX = Math.abs(e.clientX - touchStartX);
  if (deltaX > 4) isSwipeInteraction = true;
  const containerRect = weekCalendarRef.value.getBoundingClientRect();
  const currentX = e.clientX - containerRect.left;
  updateWeekFisheye(currentX);
}

function onWeekMouseUp() {
  if (!isMouseDownInteraction) return;
  isMouseDownInteraction = false;
  window.removeEventListener("mousemove", onWeekMouseMove);
  window.removeEventListener("mouseup", onWeekMouseUp);
  onWeekTouchEnd();
}

// 普通清单、待分类与四象限共享轻扫状态。
const todoSwipe = useTodoSwipe({
  isDisabled: isTodoMutating,
  onComplete(todo) {
    const willComplete = !todo.completed;
    void toggleComplete(todo);
    showIslandToast(willComplete ? "已打勾完成 ✓" : "已恢复为未完成", "success");
  }
});
provide(TODO_SWIPE, todoSwipe);
const { activeSwipeTodoId, swipeOffsetMap, isTouchSwiping, onTodoTouchStart, onTodoTouchMove,
  onTodoTouchEnd, onTodoTouchCancel, closeSwipeAction, handleSwipeClick } = todoSwipe;
watch([selectedDate, workMode, viewMode, persistentTab], () => {
  onTodoTouchCancel();
  closeSwipeAction();
});

async function postponeTodoToTomorrow(todo) {
  if (isTodoMutating(todo.id)) return;
  if (todo.entry) {
    closeSwipeAction(todo.id);
    const date = addDays(todo.todo_date,1);
    if (todo.entry.repeat !== "none" || todo.remind_at) return agenda.open({ entry:todo.entry, postpone:date });
    return agendaMutation(todo, "update", { date });
  }
  setTodoMutating(todo.id, true);
  setSyncStatus("saving");
  const d = parseDateKey(todo.todo_date || selectedDate.value);
  d.setDate(d.getDate() + 1);
  const nextDate = formatDateKey(d);
  const reminder = shiftedReminder(todo, nextDate);
  if (pastReminder(reminder) || (todo.remind_at && (!reminder || reminder.slice(0, 10) !== nextDate))) {
    setTodoMutating(todo.id, false);
    setSyncStatus("synced");
    await openEdit(todo);
    editing.value.todoDate = nextDate;
    return;
  }
  try {
    const result = await updatePersonalTodo(props.sessionToken, todo.id, {
      expectedWorkspaceId: todo.workspace_id,
      todo_date: nextDate,
      remind_at: reminder,
      revision: todo.revision
    });
    invalidatePendingTodoLoads();
    if (result.item) {
      Object.assign(todo, result.item);
    }
    setSyncStatus("synced");
    showIslandToast(`已顺延至 ${nextDate.slice(5)}`, "info");
  } catch (error) {
    await handleTodoMutationError(error);
  } finally {
    setTodoMutating(todo.id, false);
    closeSwipeAction(todo.id);
  }
}

// --- 顶部灵动岛动态展开胶囊通知（Dynamic Island Capsule） ---
const islandToast = ref({
  visible: false,
  text: "",
  type: "info"
});
let islandToastTimer = null;

function showIslandToast(text, type = "info", duration = 2400) {
  if (islandToastTimer) clearTimeout(islandToastTimer);
  islandToast.value = {
    visible: true,
    text,
    type
  };
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    try { navigator.vibrate(15); } catch (_) {}
  }
  islandToastTimer = setTimeout(() => {
    islandToast.value.visible = false;
    islandToastTimer = null;
  }, duration);
}

function getChineseWeekNumber(date) {
  const rawWeek = date.getDay();
  return rawWeek === 0 ? 7 : rawWeek;
}

function getHolidayOverride(date) {
  const dateKey = formatDateKey(date);
  return holidayOverrides.value.find((item) => item.date === dateKey) ?? null;
}

const monthGrid = computed(() => {
  const [year, month] = visibleMonth.value.split("-").map(Number);
  const firstDay = new Date(year, month - 1, 1);
  const lastDay = new Date(year, month, 0);
  const leadingBlanks = getChineseWeekNumber(firstDay) - 1;
  const cells = [];

  for (let index = 0; index < leadingBlanks; index += 1) {
    cells.push({ key: `blank-start-${index}`, day: "", isBlank: true });
  }

  for (let day = 1; day <= lastDay.getDate(); day += 1) {
    const dayDate = new Date(year, month - 1, day);
    const key = formatDateKey(dayDate);
    const week = getChineseWeekNumber(dayDate);
    const lunarInfo = getChineseLunarInfo(dayDate);
    const override = getHolidayOverride(dayDate) ?? annualRule(key);
    const isWorkdayOverride = override?.type === "workday";
    const holiday = override?.type === "holiday"
      ? { name: override.name || "公司放假" }
      : null;

    cells.push({
      key,
      day,
      isBlank: false,
      isWeekend: week >= 6,
      isToday: key === today.value,
      isSelected: key === selectedDate.value,
      isHoliday: Boolean(holiday),
      isWorkdayOverride,
      lunarText: isWorkdayOverride
        ? override.name || "调休上班"
        : holiday?.name ?? lunarInfo.label,
      pendingCount: todosByDate.value.get(key)?.filter(isPendingTask).length || 0
    });
  }

  const trailingBlanks = 42 - cells.length;
  for (let index = 0; index < trailingBlanks; index += 1) {
    cells.push({ key: `blank-end-${index}`, day: "", isBlank: true });
  }

  return cells;
});

const todosByDate = computed(() => {
  if (props.unifiedAgenda) return taskDays(todos.value,...taskInterval.value);
  const map = new Map();
  todos.value.forEach((todo) => {
    if (!map.has(todo.todo_date)) {
      map.set(todo.todo_date, []);
    }
    map.get(todo.todo_date).push(todo);
  });
  return map;
});

const plannerOpen = ref(false);
const filter = ref("day");
const recent = computed(() => filter.value === "recent" || filter.value === "backlog");
const filterTitle = computed(() => filterNames[filter.value]);
const recentRange = computed(() => planningRange(filter.value, selectedDate.value, today.value));
const recentLabel = computed(() => recentRange.value.map(d => d.slice(5).replace("-", "/")).join(" – "));
const plannerLabel = computed(() => recent.value ? recentLabel.value : selectedDate.value === today.value ? "今天" : selectedDate.value);
function applyFilter(scope, date) {
  plannerOpen.value = false;
  if (!isDateKey(date)) return;
  selectDate(date);
  filter.value = scope;
}
function togglePending() {
  if (modeSwitchDisabled.value) return;
  if (recent.value) return goToday();
  filter.value = filter.value === "open" ? "day" : "open";
}
const pendingButtonLabel = computed(() => recent.value ? "回到今天" : filter.value === "open" ? "显示全部" : "只看未完成");
function toggleRecent() {
  if (modeSwitchDisabled.value) return;
  applyFilter(recent.value ? "day" : "recent", today.value);
}
async function editPlanned(row) {
  plannerOpen.value = false;
  await nextTick();
  await openEdit(row);
}
async function movePlanned(row, target, signal) {
  if (signal.aborted || !isDateKey(target) || !isPendingTask(row) || needsIndividualEdit(row)
    || !todos.value.includes(row) || (row.workspace_id && Number(row.workspace_id) !== loadedTodosWorkspaceId)) {
    throw new Error("清单或事项已更新，请重新选择。");
  }
  if (row.entry) {
    return saveAgenda(props.sessionToken, "update", row.entry.itemId, {
      ...agendaTarget("list", row.entry), requestId: todoRequestId(), scope: "single", changes: {date:target}
    }, signal);
  }
  return updatePersonalTodo(props.sessionToken, row.id, {
    expectedWorkspaceId: row.workspace_id, todo_date: target, revision: row.revision
  }, signal);
}
const scopeTodos = computed(() => {
  if (filter.value === "backlog") return backlogTasks(todos.value, recentRange.value, today.value);
  if (filter.value === "recent") return props.unifiedAgenda
    ? recentAgenda(todos.value, recentRange.value) : recentTodos(todos.value, recentRange.value);
  return todosByDate.value.get(selectedDate.value) || [];
});
const selectedTodos = computed(() => {
  const rows = scopeTodos.value;
  if (filter.value === "open") return rows.filter(isPendingTask);
  if (filter.value === "done") return rows.filter(row => row.completed);
  return rows;
});
const sortedTodos = computed(() => {
  if (!recent.value) return orderedTodos(selectedTodos.value, dayOrders.value[selectedDate.value]?.ids);
  const days = new Map();
  for (const row of selectedTodos.value) {
    if (!days.has(row.todo_date)) days.set(row.todo_date, []);
    days.get(row.todo_date).push(row);
  }
  return [...days.keys()].sort().flatMap(date => orderedTodos(days.get(date), dayOrders.value[date]?.ids));
});
const canOrder = computed(() => filter.value === "day" && sortedTodos.value.length > 1);
const unclassifiedTodos = computed(() => sortedTodos.value.filter(todo => todo.quadrant === null));
watch(unclassifiedTodos, () => {
  if (unclassifiedOpen.value && !unclassifiedCovered.value && document.activeElement === document.body) {
    unclassifiedCloseRef.value?.focus({ preventScroll: true });
  }
}, { flush: "post" });

function quadrantTodos(quadrantKey) {
  return sortedTodos.value.filter(todo => todo.quadrant === quadrantKey);
}

function openOrder(origin) {
  if (!canOrder.value || modeSwitchDisabled.value) return;
  if (!loadedTodosWorkspaceId || loadedTodosWorkspaceId !== Number(workspace.value.id)) {
    showCollaborationMessage("清单尚未同步，请刷新后重试。", "error");
    return;
  }
  closeSwipeAction();
  const date = selectedDate.value;
  const expectedWorkspaceId = loadedTodosWorkspaceId;
  const revision = dayOrders.value[date]?.revision ?? 0;
  orderDialog.value.open(sortedTodos.value, {
    title: "待办排序", date, shared: workspace.value.isShared,
    onSave: ids => saveOrder({ date, expectedWorkspaceId, revision, ids })
  }, origin);
}

function openPersistentOrder(origin) {
  const { workspaceId, shared, items, status } = persistent.list;
  if (status !== "ready" || !workspaceId || workspaceId !== Number(workspace.value.id)) return;
  closeSwipeAction();
  orderDialog.value.open(items, {
    title: "长期待办排序", shared,
    onSave: (ids, originalIds) => persistent.reorder(workspaceId, originalIds, ids)
  }, origin);
}

watch(() => persistent.list.workspaceId, (next, previous) => {
  if (previous && previous !== next) orderDialog.value?.close();
}, { flush: "sync" });

async function saveOrder(payload) {
  try {
    const result = await savePersonalTodoOrder(props.sessionToken, payload);
    if (loadedTodosWorkspaceId !== result.workspaceId) return;
    invalidatePendingTodoLoads();
    dayOrders.value[result.date] = { ids: result.ids, revision: result.revision };
    setSyncStatus("synced");
  } catch (error) {
    if (!handleLostWorkspace(error)) throw error;
  }
}

function quadrantCount(key) {
  const stats = taskProgress(scopeTodos.value.filter(todo => todo.quadrant === key));
  return filter.value === "done" ? stats.done : stats.pending;
}
const dayStats = computed(() => taskProgress(scopeTodos.value));

const dayCompletionRate = computed(() => (
  dayStats.value.total
    ? Math.round((dayStats.value.done / dayStats.value.total) * 100)
    : 0
));

const selectedCarryoverCount = computed(() => (
  selectedTodos.value.filter((todo) => !todo.completed && carryoverDays(todo) > 0).length
));

const selectedReminders = computed(() => (
  [...selectedTodos.value]
    .filter((todo) => todo.remind_at && todo.reminder_state !== "canceled")
    .sort((a, b) => String(a.remind_at).localeCompare(String(b.remind_at)))
));

const selectedDateCompact = computed(() => {
  const date = parseDateKey(selectedDate.value);
  const weekLabel = ["日", "一", "二", "三", "四", "五", "六"][date.getDay()];
  return {
    year: date.getFullYear(),
    date: `${date.getMonth() + 1}月${date.getDate()}日`,
    weekday: `星期${weekLabel}`
  };
});

const selectedDateLabel = computed(() => {
  const date = parseDateKey(selectedDate.value);
  const weekLabel = ["日", "一", "二", "三", "四", "五", "六"][date.getDay()];
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 星期${weekLabel}`;
});

const mobileDateHeading = computed(() => {
  if (recent.value) return filterTitle.value;
  const date = parseDateKey(selectedDate.value);
  const weekLabel = ["日", "一", "二", "三", "四", "五", "六"][date.getDay()];
  return `${date.getMonth() + 1}/${date.getDate()} 周${weekLabel}`;
});

const mobileDateHint = computed(() => {
  if (recent.value) return recentLabel.value;
  const parts = filter.value === "day" || workMode.value === "quadrant" ? [] : [filterTitle.value];
  if (selectedDate.value === today.value) parts.push("今天");
  if (workspaceLoadStatus.value === "loading") parts.push("状态加载中");
  else if (workspaceLoadStatus.value === "error") parts.push("共享状态未知");
  else if (workspace.value.isShared) parts.push(`${workspace.value.memberCount}人共享`);
  return parts.join(" · ");
});

const radialStatus = computed(() => {
  if (!radialAdd.value.active) return "";
  const quadrant = QUADRANT_MAP.get(radialAdd.value.quadrantKey);
  return quadrant ? `将添加到${quadrant.title}` : "滑向一个象限以添加";
});

const previousDateLabel = computed(() => {
  const date = parseDateKey(addDays(selectedDate.value, -1));
  return `${date.getMonth() + 1}月${date.getDate()}日`;
});

// 提醒时间选择下限：编辑弹层的待办日期为今天时取当前时刻。
const editingReminderTimeMin = computed(() => reminderTimeMinFor(editing.value.todoDate));

// 快捷弹层提醒下限跟随草稿中的待办日期。
const quickAddReminderTimeMin = computed(() => reminderTimeMinFor(quickAdd.value.todoDate));

function carryoverDays(todo) {
  if (!todo.carryover_since) return 0;
  const from = parseDateKey(todo.carryover_since);
  const to = parseDateKey(todo.todo_date);
  return Math.round((to - from) / 86400000);
}

const editingCarryoverDays = computed(() => {
  const todo = todos.value.find((item) => item.id === editing.value.id);
  return todo ? carryoverDays(todo) : 0;
});

function setSyncStatus(status) {
  syncStatus.value = status;
  if (status === "saving" || status === "error") return;
  setTimeout(() => {
    if (syncStatus.value === status) syncStatus.value = "synced";
  }, 2000);
}

function clearWorkspaceTasks() {
  latestWorkspaceRequestId++;
  persistent.reset();
  orderDialog.value?.close();
  dayOrders.value = {};
  plannerOpen.value = false;
  workspace.value = emptyWorkspace();
  workspaceLoadStatus.value = "loading";
  todos.value = [];
  loadedTodosWorkspaceId = null;
  mutatingTodoIds.value = new Set();
  if (confirmModal.value.visible) handleConfirmResult(false);
  if (editing.value.visible || quickAdd.value.visible) restoreMobileWorkbenchViewport();
  editing.value = { visible: false };
  quickAdd.value = createQuickAddDraft(2);
  closeMovingMenu();
  if (unclassifiedOpen.value) closeUnclassified();
}

async function fetchTodos(options = {}) {
  const showLoading = options.showLoading !== false;
  const requestId = ++latestTodosRequestId;
  if (showLoading && !hasLoadedTodos.value) loading.value = true;
  try {
    const [year, month] = visibleMonth.value.split("-").map(Number);
    const calendarStart = formatDateKey(new Date(year, month - 1, 1 - 7));
    const calendarEnd = formatDateKey(new Date(year, month, 7));
    const selectedStart = filter.value === "backlog" ? recentRange.value[0] : addDays(selectedDate.value, -7);
    const selectedEnd = addDays(selectedDate.value, 7);
    const start = calendarStart < selectedStart ? calendarStart : selectedStart;
    const end = calendarEnd > selectedEnd ? calendarEnd : selectedEnd;
    const result = props.unifiedAgenda
      ? await readAgendaList(
          params => getAgenda(props.sessionToken, params),
          [calendarStart, calendarEnd], [selectedStart, selectedEnd]
        )
      : await getPersonalTodos(props.sessionToken, start, end);
    if (requestId !== latestTodosRequestId) return true;

    const nextWorkspaceId = Number(result.workspaceId || 0) || null;
    if (loadedTodosWorkspaceId !== null && nextWorkspaceId !== loadedTodosWorkspaceId) {
      clearWorkspaceTasks();
      showCollaborationMessage("待办工作区已切换，请核对当前清单。", "info");
      void fetchWorkspace();
    }
    loadedTodosWorkspaceId = nextWorkspaceId;
    dayOrders.value = result.orders ?? {};
    taskInterval.value = [start,end];
    todos.value = props.unifiedAgenda ? result.items.map(asTask) : result.items || [];
    hasLoadedTodos.value = true;
    todosLoadError.value = "";
    setSyncStatus("synced");
    return true;
  } catch (error) {
    if (requestId !== latestTodosRequestId) return true;
    if (props.unifiedAgenda && error?.status === 409 && !options.retried) {
      clearWorkspaceTasks();
      void fetchWorkspace();
      return fetchTodos({ ...options, retried: true });
    }
    if (error?.status === 403 || (props.unifiedAgenda && [401, 409].includes(error?.status))) {
      clearWorkspaceTasks();
      workspaceLoadStatus.value = "error";
      hasLoadedTodos.value = false;
    }
    todosLoadError.value = error?.message || "待办加载失败，请检查网络后重试。";
    setSyncStatus("error");
    if (hasLoadedTodos.value) {
      showCollaborationMessage("待办刷新失败，仍显示上一次成功加载的数据。", "error");
    }
    return false;
  } finally {
    if (requestId === latestTodosRequestId) loading.value = false;
  }
}

async function fetchWorkspace() {
  const requestId = ++latestWorkspaceRequestId;
  if (workspaceLoadStatus.value !== "ready") workspaceLoadStatus.value = "loading";
  try {
    const result = await getPersonalTodoWorkspace(props.sessionToken);
    if (requestId !== latestWorkspaceRequestId) return true;
    if (!result.workspace?.id) throw new Error("无法读取当前待办清单。");
    workspace.value = result.workspace;
    workspaceLoadStatus.value = "ready";
    return await persistent.load(result.workspace);
  } catch (error) {
    if (requestId !== latestWorkspaceRequestId) return true;
    if (error?.status === 401 || error?.status === 403) persistent.reset();
    persistent.list.status = "error";
    workspaceLoadStatus.value = "error";
    showCollaborationMessage(error?.message || "共同待办状态加载失败。请稍后重试。", "error");
    return false;
  }
}

async function refreshPageData() {
  if (refreshAction.value.loading) return;
  refreshAction.value.loading = true;
  setSyncStatus("saving");
  try {
    const [workspaceOk, todosOk, holidayOk] = await Promise.all([
      fetchWorkspace(),
      fetchTodos({ showLoading: false }),
      loadHolidayOverrides()
    ]);
    if (workspaceOk && todosOk && holidayOk) {
      setSyncStatus("synced");
      showCollaborationMessage("待办和日历数据已刷新。", "success");
    } else {
      setSyncStatus("error");
      showCollaborationMessage("部分数据刷新失败，请稍后重试。", "error");
    }
  } finally {
    refreshAction.value.loading = false;
  }
}

async function forceRefreshPage() {
  if (pageRefreshLoading.value) return;
  if (editing.value.visible || quickAdd.value.visible || mutatingTodoIds.value.size || carryoverAction.value.loading
    || refreshAction.value.loading || todoPreferences.status.value === "saving") {
    showCollaborationMessage("请先完成当前待办的编辑或保存，再强制刷新页面。", "info");
    return;
  }
  pageRefreshLoading.value = true;
  try {
    await forceRefreshCurrentPage();
  } catch (error) {
    showCollaborationMessage(error?.message || "强制刷新失败，请稍后重试。", "error");
  } finally {
    pageRefreshLoading.value = false;
  }
}

function handleLostWorkspace(error) {
  if (error?.data?.code !== "TODO_WORKSPACE_CHANGED" && error?.status !== 403) return false;
  clearWorkspaceTasks();
  showCollaborationMessage("待办工作区已变化，请核对当前清单。", "info");
  void Promise.all([fetchWorkspace(), fetchTodos({ showLoading: false })]);
  return true;
}

async function handleTodoMutationError(error) {
  setSyncStatus("error");
  if (handleLostWorkspace(error)) return;
  if (error?.status === 404) {
    showCollaborationMessage("待办已删除或无法访问，正在刷新清单。", "info");
    await fetchTodos({ showLoading: false });
    return;
  }
  if (error?.status === 409) {
    showCollaborationMessage("其他成员刚刚修改了这条待办，已为你刷新最新内容。", "info");
    await fetchTodos({ showLoading: false });
    return;
  }
  showCollaborationMessage(error?.message || "操作失败，请稍后重试。", "error");
}

function selectDate(key) {
  persistentTab.value = false;
  filter.value = "day";
  selectedDate.value = key;
  visibleMonth.value = key.slice(0, 7);
  if (monthExpanded.value) {
    monthExpanded.value = false;
  }
}

function shiftWeek(days) {
  selectDate(addDays(selectedDate.value, days));
}

function shiftSelectedDate(days) {
  shiftWeek(days);
}

function goToday() {
  selectDate(today.value);
}

function shiftMonth(delta) {
  const [year, month] = visibleMonth.value.split("-").map(Number);
  const next = new Date(year, month - 1 + delta, 1);
  visibleMonth.value = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
}

const visibleMonthLabel = computed(() => {
  const [year, month] = visibleMonth.value.split("-").map(Number);
  return `${year}年${month}月`;
});

function openCreate(quadrantKey) {
  return openQuickAdd(quadrantKey);
}

// 快捷添加弹层：默认保留上次选择的象限，保存后关闭。
async function openQuickAdd(quadrantKey, returnFocus = document.activeElement) {
  if (quickAdd.value.saving) return;
  if (!loadedTodosWorkspaceId) {
    showCollaborationMessage("待办工作区尚未载入，请刷新后再试。", "info");
    return;
  }
  // 遗留列表的选中日是分段终点，不应把新待办默认写到过去。
  const defaultDate = filter.value === "backlog" ? todayKey() : selectedDate.value;
  if (props.unifiedAgenda) {
    if (String(loadedTodosWorkspaceId) !== String(workspace.value?.id)) {
      showCollaborationMessage("待办清单已变化，请刷新后再试。", "info");
      return;
    }
    return agenda.create(defaultDate, "", workMode.value === "simple" ? null : (quadrantKey ?? 2));
  }
  if (quickAdd.value.visible) {
    quickAddInputRef.value?.focus({ preventScroll: true });
    syncMobileInputViewport();
    return;
  }
  quickAddReturnFocusElement = returnFocus;
  const quadrant = workMode.value === "simple" ? null : (quadrantKey ?? quickAdd.value.quadrant ?? 2);
  quickAdd.value = { ...createQuickAddDraft(quadrant), visible: true, todoDate: defaultDate,
    expectedWorkspaceId: loadedTodosWorkspaceId, requestId: todoRequestId() };
  await nextTick();
  quickAddInputRef.value?.focus({ preventScroll: true });
  syncMobileInputViewport();
}

function closeQuickAdd() {
  if (quickAdd.value.saving) return;
  restoreMobileWorkbenchViewport();
  quickAdd.value = createQuickAddDraft(quickAdd.value.quadrant);
  restoreFocus(quickAddReturnFocusElement);
}

function saveQuickTodoOnEnter(event) {
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  return saveQuickTodo();
}

async function saveQuickTodo() {
  const draft = quickAdd.value;
  const content = draft.content.trim();
  if (!content || draft.saving) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.todoDate)) {
    showCollaborationMessage("请选择待办日期。", "error");
    return;
  }
  const remindAt = draft.remindTime ? timeToRemindAt(draft.remindTime, draft.todoDate) : null;
  if (pastReminder(remindAt)) {
    showCollaborationMessage("提醒时间已过，请改选时间或清除提醒。", "error");
    return;
  }
  draft.saving = true;
  setSyncStatus("saving");
  try {
    const result = await createPersonalTodo(props.sessionToken, {
      expectedWorkspaceId: draft.expectedWorkspaceId,
      requestId: draft.requestId,
      todo_date: draft.todoDate,
      quadrant: draft.quadrant,
      content,
      // 提醒日期与草稿中的待办日期一致；为空则不设置。
      remind_at: remindAt
    });
    if (quickAdd.value !== draft) return;
    invalidatePendingTodoLoads();
    if (result.item && !todos.value.some(row => row.id === result.item.id)) todos.value.push(result.item);
    dismissAppToast("todo-collaboration");
    restoreMobileWorkbenchViewport();
    quickAdd.value = createQuickAddDraft(draft.quadrant);
    setSyncStatus("synced");
    restoreFocus(quickAddReturnFocusElement);
    if (result.item && (result.item.todo_date !== selectedDate.value || filter.value === "done")) {
      selectDate(result.item.todo_date);
    }
  } catch (error) {
    if (quickAdd.value !== draft) return;
    if (handleLostWorkspace(error)) return;
    showCollaborationMessage(error?.message || "保存失败，请稍后重试。", "error");
    setSyncStatus("error");
  } finally {
    draft.saving = false;
  }
}

function normalizeEditingContent(value) {
  return String(value ?? "").replace(/[\r\n\u2028\u2029]+/g, " ");
}

// 提醒时间转换：日期默认取待办日期，输入只选时间（HH:MM），后端存 "YYYY-MM-DD HH:MM:SS"。
function remindAtToTime(value) {
  if (!value) return "";
  const match = String(value).match(/^\d{4}-\d{2}-\d{2}[ T](\d{2}:\d{2})/);
  return match ? match[1] : "";
}

function timeToRemindAt(timeValue, dateKey) {
  const time = String(timeValue || "").trim();
  if (!/^\d{2}:\d{2}$/.test(time)) return null;
  return `${dateKey} ${time}:00`;
}

// 待办日期是今天时限制不早于当前时刻；其他日期不设下限。
function reminderTimeMinFor(dateKey) {
  if (dateKey !== todayKey()) return "";
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function formatScheduleDate(value, includeYear = true) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const monthDay = `${Number(match[2])}月${Number(match[3])}日`;
  return includeYear ? `${match[1]}年${monthDay}` : monthDay;
}

function remindAtShort(value, dateKey) {
  if (!value) return "";
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
  if (!match) return "";
  // 提醒日期等于待办日期时只显示时间，否则附带日期，兼容历史数据。
  return match[1] === dateKey ? match[2] : `${match[1].slice(5)} ${match[2]}`;
}

async function openEdit(todo) {
  if (isTodoMutating(todo.id)) return;
  if (todo.entry) return editAgenda(todo.entry);
  editingReturnFocusElement = document.activeElement;
  editing.value = {
    visible: true,
    id: todo.id,
    todoDate: todo.todo_date,
    original: { ...todo },
    reminderEdited: false,
    content: normalizeEditingContent(todo.content),
    quadrant: todo.quadrant,
    revision: todo.revision,
    remindTime: remindAtToTime(todo.remind_at),
    saving: false,
    error: "",
    conflict: null
  };
  await nextTick();
  editContentRef.value?.focus({ preventScroll: true });
  syncMobileInputViewport();
}

const editReminder = computed(() => {
  const draft = editing.value;
  if (!draft.original) return undefined;
  if (draft.reminderEdited) return timeToRemindAt(draft.remindTime, draft.todoDate);
  if (draft.todoDate === draft.original.todo_date) return undefined;
  return shiftedReminder(draft.original, draft.todoDate);
});
watch(() => editing.value.todoDate, () => {
  const draft = editing.value;
  if (!draft.visible || !draft.original || draft.reminderEdited) return;
  draft.remindTime = remindAtToTime(editReminder.value === undefined ? draft.original.remind_at : editReminder.value);
});
const reminderHint = computed(() => {
  if (editReminder.value) return editReminder.value.slice(0, 16) + " 提醒";
  if (editReminder.value === null) return "不再提醒，可重新设置";
  const row = editing.value.original;
  if (row?.reminder_state === "canceled") return "提醒已取消";
  if (row?.reminder_state === "sent") return "已提醒";
  return row?.remind_at?.slice(0,16) || "提醒随待办日期调整";
});
const editClean = computed(() => {
  const draft = editing.value, original = draft.original;
  return original && draft.todoDate === original.todo_date && draft.content === normalizeEditingContent(original.content)
    && draft.quadrant === original.quadrant && !draft.reminderEdited && !draft.conflict && !draft.saving;
});

function closeEditing(restore = true, suppressReturnFocusVisual = false) {
  if (!editing.value.visible || editing.value.saving) return;
  const returnFocus = editingReturnFocusElement;
  restoreMobileWorkbenchViewport();
  editing.value.visible = false;
  editing.value.error = "";
  editing.value.conflict = null;
  editingReturnFocusElement = null;
  mobileInputViewportStyle.value = {};
  if (restore) restoreFocus(returnFocus, { suppressVisual: suppressReturnFocusVisual });
}

async function handleEditingConflict(error) {
  if (error?.status !== 409 && error?.status !== 404) {
    editing.value.error = error?.message || "保存失败，请稍后重试。";
    showCollaborationMessage(editing.value.error, "error");
    setSyncStatus("error");
    return;
  }

  const todoId = editing.value.id;
  setSyncStatus("error");
  const refreshed = await fetchTodos({ showLoading: false });
  if (!refreshed) {
    editing.value.error = "无法载入共享板最新版本，请检查网络后重试。";
    return;
  }
  const latest = todos.value.find((item) => item.id === todoId);
  if (!latest) {
    const returnFocus = editingReturnFocusElement;
    editing.value.visible = false;
    editingReturnFocusElement = null;
    showCollaborationMessage("这条待办已被其他成员删除或暂时无法读取。", "error");
    restoreFocus(returnFocus);
    return;
  }

  editing.value.conflict = {
    content: latest.content,
    original: { ...latest },
    todoDate: latest.todo_date,
    remindTime: remindAtToTime(latest.remind_at),
    quadrant: latest.quadrant,
    revision: latest.revision,
    attribution: todoAttribution(latest)
  };
  showCollaborationMessage("检测到其他成员的更新，请在编辑窗口选择保留方式。", "info");
}

function resolveEditingConflict(useLatest) {
  const conflict = editing.value.conflict;
  if (!conflict) return;
  editing.value.original = conflict.original;
  if (useLatest) {
    editing.value.reminderEdited = false;
    editing.value.content = normalizeEditingContent(conflict.content);
    editing.value.quadrant = conflict.quadrant;
    editing.value.todoDate = conflict.todoDate;
    editing.value.remindTime = conflict.remindTime;
  }
  editing.value.revision = conflict.revision;
  editing.value.conflict = null;
  editing.value.error = "";
}

async function saveEditing() {
  const draft = editing.value;
  const content = normalizeEditingContent(draft.content).trim();
  if (!content || draft.saving || draft.conflict) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.todoDate)) {
    draft.error = "请选择待办日期。";
    return;
  }
  draft.content = content;
  draft.saving = true;
  draft.error = "";
  setSyncStatus("saving");
  try {
    const remindAt = editReminder.value;
    if (remindAt !== undefined && pastReminder(remindAt)) {
      draft.error = "提醒时间已过，请改选时间或清除提醒";
      setSyncStatus("error");
      return;
    }
    const payload = {
      expectedWorkspaceId: draft.original.workspace_id,
      todo_date: draft.todoDate,
      ...(workMode.value === "quadrant" ? { quadrant: draft.quadrant } : {}),
      content,
      revision: draft.revision,
      ...(remindAt === undefined ? {} : { remind_at: remindAt })
    };
    const result = await updatePersonalTodo(props.sessionToken, draft.id, payload);
    if (editing.value !== draft) return;
    invalidatePendingTodoLoads();
    const current = todos.value.find((item) => item.id === draft.id);
    if (current && result.item) Object.assign(current, result.item);
    dismissAppToast("todo-collaboration");
    setSyncStatus("synced");
    draft.saving = false;
    closeEditing(true, true);
    if (result.item && result.item.todo_date !== selectedDate.value && !recent.value) {
      selectDate(result.item.todo_date);
    }
  } catch (error) {
    if (editing.value !== draft) return;
    if (!handleLostWorkspace(error)) await handleEditingConflict(error);
  } finally {
    draft.saving = false;
  }
}

function saveEditingOnEnter(event) {
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  void saveEditing();
}

async function toggleComplete(todo) {
  if (isTodoMutating(todo.id)) return;
  if (todo.entry) return agendaMutation(todo,"completion");
  setTodoMutating(todo.id, true);
  setSyncStatus("saving");
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    try { navigator.vibrate([12, 40, 18]); } catch (_) {}
  }
  try {
    const result = await updatePersonalTodo(props.sessionToken, todo.id, {
      expectedWorkspaceId: todo.workspace_id,
      completed: !todo.completed,
      revision: todo.revision
    });
    invalidatePendingTodoLoads();
    if (result.item) Object.assign(todo, result.item);
    setSyncStatus("synced");
  } catch (error) {
    await handleTodoMutationError(error);
  } finally {
    setTodoMutating(todo.id, false);
  }
}

async function removeTodo(todo, returnFocusOverride = null) {
  if (isTodoMutating(todo.id)) return;
  if (todo.entry) return agenda.open({ entry:todo.entry, remove:true });
  const ok = await showConfirm(todo, returnFocusOverride);
  if (!ok) return;
  if (isTodoMutating(todo.id)) return;
  setTodoMutating(todo.id, true);
  setSyncStatus("saving");
  try {
    await deletePersonalTodo(props.sessionToken, todo.id, todo.revision, todo.workspace_id);
    invalidatePendingTodoLoads();
    todos.value = todos.value.filter((t) => t.id !== todo.id);
    dismissAppToast("todo-collaboration");
    setSyncStatus("synced");
  } catch (error) {
    await handleTodoMutationError(error);
  } finally {
    setTodoMutating(todo.id, false);
  }
}

async function moveTodo(todo, quadrantKey) {
  if (isTodoMutating(todo.id)) return;
  closeMovingMenu();
  if (todo.quadrant === quadrantKey) return;
  if (todo.entry) return agendaMutation(todo,"update",{quadrant:quadrantKey});
  setTodoMutating(todo.id, true);
  setSyncStatus("saving");
  try {
    const result = await updatePersonalTodo(props.sessionToken, todo.id, {
      expectedWorkspaceId: todo.workspace_id,
      quadrant: quadrantKey,
      revision: todo.revision
    });
    invalidatePendingTodoLoads();
    if (result.item) Object.assign(todo, result.item);
    dismissAppToast("todo-collaboration");
    setSyncStatus("synced");
  } catch (error) {
    await handleTodoMutationError(error);
  } finally {
    setTodoMutating(todo.id, false);
  }
}

async function openMovingMenu(todo) {
  if (isTodoMutating(todo.id)) return;
  movingReturnFocusElement = document.activeElement;
  movingMenu.value = { visible: true, todo };
  await nextTick();
  focusableElements(moveDialogRef.value)[0]?.focus();
}

function closeMovingMenu() {
  if (!movingMenu.value.visible) return;
  const returnFocus = movingReturnFocusElement;
  movingMenu.value.visible = false;
  movingReturnFocusElement = null;
  restoreFocus(returnFocus);
}

async function removeEditingTodo() {
  const todo = todos.value.find((item) => item.id === editing.value.id);
  if (!todo) return;
  const returnFocus = editingReturnFocusElement;
  editing.value.visible = false;
  editingReturnFocusElement = null;
  await nextTick();
  await removeTodo(todo, returnFocus);
}

function showCarryoverFeedback(message, type = "success") {
  showAppToast(message, { type, key: "todo-carryover" });
  showIslandToast(message, type);
}

async function carryoverPreviousTodos() {
  if (carryoverAction.value.loading || !loadedTodosWorkspaceId) return;
  const targetDate = selectedDate.value;
  const sourceLabel = previousDateLabel.value;
  carryoverAction.value.loading = true;
  setSyncStatus("saving");
  try {
    let result;
    if (props.unifiedAgenda) {
      const items=carryoverItems(todos.value,targetDate);
      if (items.length>100) throw new Error("本次可转入事项超过 100 项，请先分批处理。");
      const moved=items.length ? await saveAgenda(props.sessionToken,"carryover",null,{
        view:"list",expectedWorkspaceId:String(loadedTodosWorkspaceId),date:targetDate,items,requestId:todoRequestId()
      }) : {moved:[]};
      result={count:moved.moved.length};
    } else result=await carryoverPreviousPersonalTodos(props.sessionToken, targetDate, loadedTodosWorkspaceId);
    await fetchTodos({ showLoading: false });
    if (result.count > 0) {
      showCarryoverFeedback(`已从 ${sourceLabel} 顺延 ${result.count} 项待办。`);
    } else {
      showCarryoverFeedback(`${sourceLabel} 没有可顺延的未完成待办。`, "info");
    }
    setSyncStatus("synced");
  } catch (error) {
    if (handleLostWorkspace(error)) return;
    showCarryoverFeedback(error?.message || "顺延失败，请稍后重试。", "error");
    setSyncStatus("error");
  } finally {
    carryoverAction.value.loading = false;
  }
}

function onDrop(quadrantKey, event) {
  const id = event.dataTransfer.getData("text/plain");
  const todo = todos.value.find((t) => String(t.id) === id);
  if (todo) {
    moveTodo(todo, quadrantKey);
  }
}

function switchViewMode(mode) {
  if (modeSwitchDisabled.value) return;
  todoPreferences.update({ quadrantLayout: mode });
}

let holidayRequest;
async function loadHolidayOverrides() {
  holidayRequest?.abort();
  const request = new AbortController();
  holidayRequest = request;
  try {
    const result = await getHolidayOverrides(props.sessionToken, request.signal);
    if (request.signal.aborted) return false;
    holidayOverrides.value = Array.isArray(result.items) ? result.items : [];
    rulesReady.value = Array.isArray(result.items);
    return rulesReady.value;
  } catch {
    if (!request.signal.aborted) rulesReady.value = false;
    return false;
  }
}

function handleHolidayStorage(event) {
  if (event.key === HOLIDAY_CHANGE_KEY) void loadHolidayOverrides();
}

function refreshTodayState() {
  const nextToday = todayKey();
  if (nextToday === today.value) return false;
  const previousToday = today.value;
  today.value = nextToday;
  if (filter.value === "backlog" && selectedDate.value === addDays(previousToday, -1)) {
    selectedDate.value = addDays(nextToday, -1);
    visibleMonth.value = selectedDate.value.slice(0, 7);
  } else if (selectedDate.value === previousToday) {
    selectedDate.value = nextToday;
    const nextMonth = nextToday.slice(0, 7);
    if (visibleMonth.value === nextMonth) void fetchTodos({ showLoading: false });
    else visibleMonth.value = nextMonth;
  }
  return true;
}

function scheduleTodayRefresh() {
  if (todayRefreshTimer) clearTimeout(todayRefreshTimer);
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  todayRefreshTimer = setTimeout(() => {
    refreshTodayState();
    scheduleTodayRefresh();
  }, Math.max(1000, nextMidnight.getTime() - now.getTime()));
}

let notificationNavigation = 0;
let notificationNavigationPending = false;
watch([visibleMonth, () => filter.value === "backlog" ? selectedDate.value : ""], () => {
  if (!notificationNavigationPending) void fetchTodos({ showLoading: false });
});
async function revealNotificationTodo(target) {
  if (!target?.todoId || !target.todoDate) return;
  const navigation = ++notificationNavigation;
  notificationNavigationPending = true;
  selectDate(target.todoDate);
  // 等待日期 watch 完成，避免与本次定位的请求互相覆盖。
  await nextTick();
  const fetched = await fetchTodos({ showLoading: false });
  if (navigation === notificationNavigation) notificationNavigationPending = false;
  if (!fetched || navigation !== notificationNavigation) return;
  if (props.notificationTarget !== target) return;
  if (target.workspaceId && loadedTodosWorkspaceId !== target.workspaceId) {
    showCollaborationMessage("该待办所属的工作区当前不可访问。", "info");
    return;
  }
  if (props.unifiedAgenda) {
    try {
      const {entry}=await getLegacyAgendaEntry(props.sessionToken,"todo",target.todoId,{workspaceId:loadedTodosWorkspaceId});
      if (navigation !== notificationNavigation || props.notificationTarget !== target) return;
      selectDate(entry.date);
      await nextTick();
      await fetchTodos({showLoading:false});
      if (navigation === notificationNavigation) await revealAgenda(entry.occurrenceKey);
    } catch { showCollaborationMessage("该待办已删除或不再对你开放。","info"); }
    return;
  }
  let todo = todos.value.find((item) => item.id === target.todoId);
  if (!todo && target.workspaceId) {
    try {
      const result = await getPersonalTodo(props.sessionToken, target.todoId, target.workspaceId);
      if (props.notificationTarget !== target || navigation !== notificationNavigation) return;
      selectDate(result.item.todo_date);
      await nextTick();
      if (await fetchTodos({ showLoading: false })) todo = todos.value.find(item => item.id === target.todoId);
    } catch { /* 已删除或不再可见 */ }
  }
  if (!todo) {
    showCollaborationMessage("该待办已删除、改期或不再对你开放。", "info");
    return;
  }
  selectDate(todo.todo_date);
  if (todo.quadrant === null && workMode.value === "quadrant" && window.matchMedia(MOBILE_TODO_LAYOUT_MEDIA).matches) {
    await openUnclassified();
  } else if (unclassifiedOpen.value) {
    closeUnclassified();
  }
  await nextTick();
  const container = unclassifiedDialogRef.value || todoPageRef.value;
  const cards = container?.querySelectorAll(`[data-todo-id="${todo.id}"]`) || [];
  const card = [...cards].find((element) => element.getClientRects().length > 0);
  if (card) {
    container.querySelectorAll(".is-notification-target").forEach((element) => element.classList.remove("is-notification-target"));
    card.classList.add("is-notification-target");
    card.setAttribute("tabindex", "-1");
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: "nearest", behavior: "auto" });
  }
}
watch(() => [props.notificationTarget, todoPreferences.ready.value], ([target, ready]) => {
  if (target && ready) void revealNotificationTodo(target);
});
function handleVisibilityChange() {
  if (document.visibilityState === "visible") {
    refreshTodayState();
    void loadHolidayOverrides();
    void Promise.all([fetchWorkspace(), todoPreferences.refresh(), notificationNavigationPending ? Promise.resolve() : fetchTodos({ showLoading: false })]);
  }
}

function syncRadialAnchor() {
  const workbench = mobileWorkbenchRef.value;
  const rect = radialStageRef.value?.getBoundingClientRect();
  const page = todoPageRef.value?.getBoundingClientRect();
  if (!workbench || !page || !rect?.width || !rect.height) {
    radialAnchor.value = null;
    return;
  }

  // 以工作区的可见范围定位，避免滚动偏移带动中央按钮。
  const { top, bottom } = workbench.getBoundingClientRect();
  const stageTop = Math.min(rect.top + workbench.scrollTop, bottom);
  const stageBottom = Math.min(stageTop + rect.height, bottom);
  const next = {
    left: Math.round(rect.left + rect.width / 2 - page.left),
    top: Math.round(Math.max((stageTop + stageBottom) / 2, (top + bottom) / 2) - page.top)
  };
  if (radialAnchor.value?.left === next.left && radialAnchor.value?.top === next.top) return;
  radialAnchor.value = next;
}

// 标签切换保留两个面板的滚动位置，返回时在 DOM 更新后重测网格中心。
watch([mobileWorkbenchRef, radialStageRef, persistentTab], ([workbench, stage, hidden], _, onCleanup) => {
  clearRadialGesture();
  if (hidden) {
    radialAnchor.value = null;
    return;
  }
  syncRadialAnchor();
  if (!workbench || !stage || typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(syncRadialAnchor);
  observer.observe(workbench);
  observer.observe(stage);
  onCleanup(() => observer.disconnect());
}, { flush: "post" });

function quadrantFromRadialDelta(dx, dy) {
  if (Math.hypot(dx, dy) < RADIAL_AIM_DISTANCE) return null;
  const horizontal = dx >= 0 ? 1 : -1;
  const vertical = dy >= 0 ? 1 : -1;
  return RADIAL_ARROWS.find((item) => item.dx === horizontal && item.dy === vertical)?.key ?? null;
}

function clearRadialGesture() {
  window.clearTimeout(radialTimer);
  radialTimer = 0;
  const pointer = radialOrigin;
  radialOrigin = null;
  radialAdd.value = { active: false, quadrantKey: null };
  if (pointer?.target?.hasPointerCapture?.(pointer.pointerId)) pointer.target.releasePointerCapture(pointer.pointerId);
}

function onRadialPointerDown(event) {
  if (!event.isPrimary || event.button !== 0 || radialOrigin) return;
  suppressRadialClick = false;
  radialOrigin = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, target: event.currentTarget, moved: false };
  event.currentTarget.setPointerCapture?.(event.pointerId);
  radialTimer = window.setTimeout(() => {
    radialTimer = 0;
    radialAdd.value.active = true;
  }, RADIAL_HOLD_MS);
}

function onRadialPointerMove(event) {
  if (!radialOrigin || event.pointerId !== radialOrigin.pointerId) return;
  const dx = event.clientX - radialOrigin.x;
  const dy = event.clientY - radialOrigin.y;
  if (Math.hypot(dx, dy) > 8) radialOrigin.moved = true;
  const key = quadrantFromRadialDelta(dx, dy);
  if (!radialAdd.value.active && key == null) return;
  window.clearTimeout(radialTimer);
  radialTimer = 0;
  radialAdd.value.active = true;
  radialAdd.value.quadrantKey = key;
}

function onRadialPointerUp(event) {
  if (!radialOrigin || event.pointerId !== radialOrigin.pointerId) return;
  const dx = event.clientX - radialOrigin.x;
  const dy = event.clientY - radialOrigin.y;
  const key = quadrantFromRadialDelta(dx, dy);
  suppressRadialClick = radialAdd.value.active || radialOrigin.moved || Math.hypot(dx, dy) > 8;
  clearRadialGesture();
  if (key != null) {
    event.currentTarget.focus({ preventScroll: true });
    openQuickAdd(key);
  }
}

function onRadialPointerCancel(event) {
  if (!radialOrigin || event.pointerId !== radialOrigin.pointerId) return;
  suppressRadialClick = true;
  clearRadialGesture();
}

function onRadialClick(event) {
  if (event.detail > 0 && suppressRadialClick) return;
  event.currentTarget.focus({ preventScroll: true });
  openQuickAdd();
}

function restoreTodoOrientationScroll() {
  if (!window.matchMedia(MOBILE_TODO_LAYOUT_MEDIA).matches) return;
  if (editing.value.visible || quickAdd.value.visible) return;
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement && activeElement.matches("input, textarea, select, [contenteditable='true']")) return;
  const resetRootScroll = () => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    if (document.scrollingElement) {
      document.scrollingElement.scrollTop = 0;
      document.scrollingElement.scrollLeft = 0;
    }
  };
  resetRootScroll();
  requestAnimationFrame(resetRootScroll);
}

function handleTodoOrientationChange() {
  if (radialOrigin) suppressRadialClick = true;
  clearRadialGesture();
  todoSwipe.onTodoTouchCancel();
  todoSwipe.closeSwipeAction();
  syncMobileInputViewport();
  syncRadialAnchor();
  restoreTodoOrientationScroll();
  window.clearTimeout(orientationSettleTimer);
  // WebKit 可能在通知尺寸变化以后才更新可视视口和根滚动。
  orientationSettleTimer = window.setTimeout(() => {
    orientationSettleTimer = null;
    syncMobileInputViewport();
    syncRadialAnchor();
    restoreTodoOrientationScroll();
  }, 400);
}

async function revealAgenda(key) {
  if (!key || !props.unifiedAgenda) return;
  const task = todos.value.find(row => row.id === key);
  if (!task) return;
  persistentTab.value = false;
  if (task.quadrant === null && workMode.value === "quadrant" && window.matchMedia(MOBILE_TODO_LAYOUT_MEDIA).matches) {
    await openUnclassified();
  }
  await nextTick();
  const root = unclassifiedDialogRef.value || todoPageRef.value;
  const card = [...(root?.querySelectorAll("[data-todo-id]") || [])]
    .find(el => el.dataset.todoId === key && el.getClientRects().length);
  if (card) {
    root.querySelectorAll(".is-notification-target").forEach(el => el.classList.remove("is-notification-target"));
    card.classList.add("is-notification-target");
    card.scrollIntoView({block:"nearest"});
  }
}
watch([() => props.agendaKey, todoPreferences.ready, hasLoadedTodos], ([key, ready, loaded]) => {
  if (key && ready && loaded) void revealAgenda(key);
}, { flush: "post" });
const unlistenTodos = listenForTodos(() => {
  if (!notificationNavigationPending && !mutatingTodoIds.value.size && !editing.value.saving && !quickAdd.value.saving)
    void Promise.all([fetchWorkspace(), fetchTodos({ showLoading: false })]);
});
onMounted(() => {
  restoreLeftWidth();
  void Promise.all([
    fetchWorkspace(),
    props.notificationTarget && todoPreferences.ready.value ? revealNotificationTodo(props.notificationTarget) : fetchTodos()
  ]).then(() => {
    if (props.unifiedAgenda && !props.notificationTarget && !props.agendaNoticeDate) void agenda.restore(props.agendaKey);
  });
  void loadHolidayOverrides();
  scheduleTodayRefresh();
  window.addEventListener("storage", handleHolidayStorage);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  document.addEventListener("keydown", handleDialogKeydown);
  window.addEventListener("resize", syncMobileInputViewport);
  window.addEventListener("resize", syncRadialAnchor);
  window.addEventListener("orientationchange", handleTodoOrientationChange);
  window.screen.orientation?.addEventListener("change", handleTodoOrientationChange);
  window.visualViewport?.addEventListener("resize", syncMobileInputViewport);
  window.visualViewport?.addEventListener("scroll", syncMobileInputViewport);
  window.visualViewport?.addEventListener("resize", syncRadialAnchor);
});
onUnmounted(() => {
  latestWorkspaceRequestId++;
  unlistenTodos();
  notificationNavigation++;
  clearRadialGesture();
  window.removeEventListener("resize", syncMobileInputViewport);
  window.removeEventListener("resize", syncRadialAnchor);
  window.removeEventListener("orientationchange", handleTodoOrientationChange);
  window.screen.orientation?.removeEventListener("change", handleTodoOrientationChange);
  latestTodosRequestId += 1;
  if (todayRefreshTimer) clearTimeout(todayRefreshTimer);
  if (islandToastTimer) clearTimeout(islandToastTimer);
  if (mobileViewportRestoreTimer) clearTimeout(mobileViewportRestoreTimer);
  if (mobileInputViewportFrame) cancelAnimationFrame(mobileInputViewportFrame);
  if (orientationSettleTimer) window.clearTimeout(orientationSettleTimer);
  if (fisheyeRafId) cancelAnimationFrame(fisheyeRafId);
  window.removeEventListener("mousemove", onWeekMouseMove);
  window.removeEventListener("mouseup", onWeekMouseUp);
  holidayRequest?.abort();
  window.removeEventListener("storage", handleHolidayStorage);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  document.removeEventListener("keydown", handleDialogKeydown);
  window.visualViewport?.removeEventListener("resize", syncMobileInputViewport);
  window.visualViewport?.removeEventListener("scroll", syncMobileInputViewport);
  window.visualViewport?.removeEventListener("resize", syncRadialAnchor);
});
</script>

<template>
  <TodoOrderDialog ref="orderDialog" @refresh="refreshPageData" />
  <WatchTodoSettings ref="watchSettings" :session-token="sessionToken" />
  <TodoPlanner v-if="plannerOpen" :rows="sortedTodos" :filter="filter" :today="today" :date="selectedDate"
    :label="plannerLabel" :quadrants="QUADRANTS" :overrides="shiftRules" :ready="rulesReady"
    :move="movePlanned" :reload="() => fetchTodos({ showLoading: false })"
    @edit="editPlanned" @filter="applyFilter" @close="plannerOpen=false" />
  <AgendaEditor v-if="agendaEditor" :key="agendaEditor.serial" :context="agendaEditor" :token="sessionToken" :can-locate="canOpenCalendar"
    @choose="editAgenda" @saved="agenda.changed" @refresh="fetchTodos({showLoading:false})" @close="agenda.close" @locate="locateCalendarEntry" />
  <div ref="todoPageRef" class="todo-page todo-modern relative flex h-full min-h-0 flex-col overflow-hidden bg-slate-50/70 dark:bg-slate-950/30"
    :class="{ 'is-simple': workMode === 'simple' }"
    :inert="quickAdd.visible || unclassifiedOpen || null">
    <!-- 移动端 iOS 灵动岛动态展开胶囊提示 -->
    <Teleport to="body">
      <Transition name="island-capsule">
        <div
          v-if="islandToast.visible"
          class="todo-island-toast-wrapper fixed top-3 inset-x-0 z-[60] flex justify-center pointer-events-none md:hidden"
        >
          <div class="todo-island-toast pointer-events-auto flex items-center gap-2 px-3.5 py-1.5 rounded-full text-white text-xs font-semibold shadow-2xl">
            <span
              class="todo-island-icon flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
              :class="islandToast.type === 'success' ? 'bg-emerald-500/30 text-emerald-400' : islandToast.type === 'error' ? 'bg-rose-500/30 text-rose-400' : 'bg-indigo-500/30 text-indigo-400'"
            >
              <Check v-if="islandToast.type === 'success'" class="h-2.5 w-2.5 stroke-[3]" />
              <RotateCcw v-else-if="islandToast.type === 'info'" class="h-2.5 w-2.5 stroke-[2.5]" />
              <Sparkles v-else class="h-2.5 w-2.5 stroke-[2.5]" />
            </span>
            <span class="todo-island-text tracking-tight">{{ islandToast.text }}</span>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- PC 顶栏：概览与视图切换 -->
    <header class="todo-desktop-header todo-desktop-only hidden shrink-0 items-center justify-between gap-4 px-5 py-4 md:flex">
      <div class="todo-desktop-overview min-w-0">
        <div class="flex flex-wrap items-center gap-2.5">
          <h2 class="text-xl font-bold tracking-tight text-slate-950 dark:text-white">个人待办</h2>
          <span
            class="todo-sync-status inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold"
            :class="syncStatus === 'saving' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
              : syncStatus === 'error' ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'"
            aria-live="polite"
          >
            <Loader2 v-if="syncStatus === 'saving'" class="h-3 w-3 animate-spin" />
            <span v-else class="h-1.5 w-1.5 rounded-full bg-current"></span>
            {{ syncStatus === "saving" ? "同步中" : syncStatus === "error" ? "同步失败" : "已同步" }}
          </span>
          <span
            v-if="workspaceLoadStatus === 'ready' && workspace.isShared"
            class="todo-share-badge inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300"
          >
            <Users class="h-3 w-3" /> 共同待办 · {{ workspace.memberCount }}人
          </span>
          <span
            v-else-if="workspaceLoadStatus === 'error'"
            class="inline-flex items-center rounded-full bg-rose-100 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300"
          >共享状态未知</span>
        </div>
        <p v-if="workMode !== 'simple' || workspace.isShared || workspaceLoadStatus === 'error'"
          class="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {{ workspaceLoadStatus === "loading"
            ? "正在确认待办板状态…"
            : workspaceLoadStatus === "error"
              ? "待办板状态加载失败，当前数据可能不是最新状态"
              : workspace.isShared
                ? `${workspace.name}，所有成员的修改会作用于同一份数据`
                : "按优先级安排行动，让今天的重点一目了然" }}
        </p>
      </div>

      <div class="todo-desktop-header-actions flex items-center gap-3">
        <div class="todo-desktop-summary text-right">
          <p class="text-sm font-semibold text-slate-800 dark:text-slate-100">{{ recent ? recentLabel : selectedDateLabel }}</p>
          <p v-if="workMode !== 'simple'" class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            <template v-if="recent">未完成 {{ dayStats.total }} 项</template>
            <template v-else>已完成 {{ dayStats.done }}/{{ dayStats.total }} · {{ dayCompletionRate }}%</template>
          </p>
        </div>
        <button
          type="button"
          class="todo-force-refresh-button"
          :disabled="pageRefreshLoading"
          :aria-busy="pageRefreshLoading"
          aria-label="强制刷新当前页面，获取最新前端版本"
          title="重新获取最新页面版本"
          @click="forceRefreshPage"
        >
          <Loader2 v-if="pageRefreshLoading" class="h-4 w-4 animate-spin" aria-hidden="true" />
          <RefreshCw v-else class="h-4 w-4" aria-hidden="true" />
          <span role="status">{{ pageRefreshLoading ? "正在刷新…" : "强制刷新" }}</span>
        </button>
        <button
          v-if="canSwitchToAccounting"
          type="button"
          class="desktop-page-switch-button"
          aria-label="切换到日常记账"
          title="切换到日常记账"
          @click="emit('switch-to-accounting')"
        >
          <WalletCards class="h-4 w-4" aria-hidden="true" />
          <span>日常记账</span>
        </button>
        <button
          v-if="canSwitchToWeather"
          type="button"
          class="desktop-page-switch-button"
          aria-label="查看天气预报"
          @click="emit('switch-to-weather')"
        >
          <CloudSun class="h-4 w-4" aria-hidden="true" />
          <span>天气预报</span>
        </button>
        <button
          type="button"
          class="desktop-refresh-button"
          :disabled="refreshAction.loading"
          aria-label="刷新待办和日历数据"
          title="刷新"
          @click="refreshPageData"
        >
          <RefreshCw class="h-4 w-4" :class="refreshAction.loading ? 'animate-spin' : ''" />
        </button>
      </div>
    </header>

    <!-- 移动端顶栏：日期步进、模式切换与快捷操作。 -->
    <header class="todo-mobile-header todo-mobile-only shrink-0 md:hidden">
      <h2 class="sr-only">个人待办</h2>
      <div class="mobile-date-stepper">
        <button type="button" class="mobile-date-nav" aria-label="前一天" :disabled="!todoPreferences.ready.value" @click="shiftSelectedDate(-1)">
          <ChevronLeft class="h-5 w-5" />
        </button>
        <button
          type="button"
          class="mobile-date-label"
          :aria-expanded="monthExpanded"
          ref="monthPickerButtonRef"
          aria-controls="mobile-todo-month-picker"
          :disabled="!todoPreferences.ready.value"
          :aria-label="`${selectedDateCompact.year}年${mobileDateHeading}，${mobileDateHint || '选择日期'}，${monthExpanded ? '收起月历' : '打开月历'}`"
          @click="monthExpanded = !monthExpanded"
        >
          <span class="mobile-date-main">{{ mobileDateHeading }}</span>
          <span v-if="mobileDateHint" class="mobile-date-hint">{{ mobileDateHint }}</span>
        </button>
        <button type="button" class="mobile-date-nav" aria-label="后一天" :disabled="!todoPreferences.ready.value" @click="shiftSelectedDate(1)">
          <ChevronRight class="h-5 w-5" />
        </button>
      </div>
      <div class="mobile-header-tools">
        <nav class="todo-mobile-mode-switch todo-mode-options" aria-label="待办模式">
          <button type="button" :aria-pressed="workMode === 'quadrant'" :disabled="modeSwitchDisabled" @click="switchWorkMode('quadrant')">四象限</button>
          <button type="button" :aria-pressed="workMode === 'simple'" :disabled="modeSwitchDisabled" @click="switchWorkMode('simple')">普通清单</button>
        </nav>
        <button type="button" class="mobile-header-action" :disabled="!todoPreferences.ready.value"
          aria-label="回到今天" title="回到今天" @click="goToday">
          <span class="mobile-header-control"><CalendarCheck2 class="h-4 w-4" aria-hidden="true" /></span>
        </button>
        <button type="button" class="mobile-header-action" :disabled="refreshAction.loading" :aria-busy="refreshAction.loading"
          aria-label="刷新待办和日历数据" title="刷新待办和日历数据" @click="refreshPageData">
          <span class="mobile-header-control"><RefreshCw class="h-4 w-4" :class="refreshAction.loading ? 'animate-spin' : ''" /></span>
        </button>
        <TodoMobileMoreMenu :disabled="!todoPreferences.ready.value" :has-preference-error="todoPreferences.status.value === 'error'">
          <template #default="{ close }">
            <button v-if="workMode === 'quadrant' && !persistentTab && canOrder" type="button" role="menuitem" class="todo-more-action"
              aria-label="调整待办顺序" aria-haspopup="dialog" :disabled="modeSwitchDisabled" @click="close(); openOrder()">
              <ArrowUpDown :size="16" />待办排序
            </button>
            <button type="button" role="menuitem" class="todo-more-action tp-open" :disabled="modeSwitchDisabled"
              @click="close(); plannerOpen=true"><CalendarDays class="h-4 w-4"/>筛选与改期</button>
            <button v-if="filter !== 'backlog'" type="button" role="menuitem" class="todo-more-action" :disabled="modeSwitchDisabled"
              @click="close(); applyFilter('backlog', addDays(today,-1))"><ListIcon class="h-4 w-4"/>遗留待办</button>
            <button type="button" role="menuitem" class="todo-more-action todo-recent" :disabled="modeSwitchDisabled"
              @click="close(); toggleRecent()"><ListIcon class="h-4 w-4" />{{ recent ? '回到今天' : '近期未完成' }}</button>
            <button v-if="origin" type="button" role="menuitem" class="todo-more-action" @click="close(); returnCalendar()">
              <ChevronLeft class="h-4 w-4" />返回原日历
            </button>
            <button v-if="canOpenCalendar" type="button" role="menuitem" class="todo-more-action" @click="close(); openCalendar()">
              <CalendarDays class="h-4 w-4" />在日历查看这天
            </button>
            <div class="todo-more-week-navigation" data-menu-row role="group" aria-label="切换周">
              <button type="button" role="menuitem" class="todo-more-action" @click="close(); shiftWeek(-7)"><ChevronLeft class="h-4 w-4" aria-hidden="true" />上一周</button>
              <button type="button" role="menuitem" class="todo-more-action" @click="close(); shiftWeek(7)">下一周<ChevronRight class="h-4 w-4" aria-hidden="true" /></button>
            </div>
            <button v-if="!recent" type="button" role="menuitem" class="todo-more-action" :disabled="carryoverAction.loading"
              :aria-label="`顺延${previousDateLabel}未完成待办到当前日期`" @click="close(); carryoverPreviousTodos()">
              <Loader2 v-if="carryoverAction.loading" class="h-4 w-4 animate-spin" /><Repeat v-else class="h-4 w-4" />顺延昨日未完成
            </button>
            <div class="todo-more-separator" role="separator"></div>
            <button type="button" role="menuitem" class="todo-more-action" aria-haspopup="dialog"
              @click="close(); watchSettings.open()"><Watch :size="16" />手表访问</button>
            <button type="button" role="menuitem" class="todo-more-action" :disabled="pageRefreshLoading"
              aria-label="强制刷新当前页面，获取最新前端版本" @click="close(); forceRefreshPage()">
              <Loader2 v-if="pageRefreshLoading" class="h-4 w-4 animate-spin" /><RotateCwSquare v-else class="h-4 w-4" />{{ pageRefreshLoading ? '正在刷新…' : '强制刷新页面' }}
            </button>
            <div class="todo-more-preference">
              <span role="status">模式偏好：{{ preferenceStatusLabel }}</span>
              <button v-if="todoPreferences.status.value === 'error'" type="button" role="menuitem" class="todo-more-action"
                @click="todoPreferences.update({})">重新保存当前模式</button>
            </div>
          </template>
        </TodoMobileMoreMenu>
      </div>
    </header>

    <nav class="todo-mode-toolbar todo-desktop-only" aria-label="待办模式">
      <div class="todo-mode-options">
        <button type="button" :aria-pressed="workMode === 'quadrant'" :disabled="modeSwitchDisabled" @click="switchWorkMode('quadrant')"><LayoutGrid class="h-4 w-4" />四象限</button>
        <button type="button" :aria-pressed="workMode === 'simple'" :disabled="modeSwitchDisabled" @click="switchWorkMode('simple')"><ListIcon class="h-4 w-4" />普通清单</button>
      </div>
      <div class="todo-bridge">
        <button v-if="workMode === 'quadrant' && canOrder" type="button" :disabled="modeSwitchDisabled"
          aria-label="调整待办顺序" aria-haspopup="dialog" @click="openOrder($event.currentTarget)">
          <ArrowUpDown :size="15" />排序
        </button>
        <button v-if="!recent" type="button" class="todo-focus-open" :aria-pressed="filter === 'open'"
          :disabled="modeSwitchDisabled" @click="togglePending">
          <Funnel :size="15" />{{ pendingButtonLabel }}
        </button>
        <button type="button" class="tp-open" :disabled="modeSwitchDisabled" aria-haspopup="dialog"
          aria-label="筛选与改期" @click="plannerOpen=true">
          <ListIcon :size="15" />{{ filter === "day" ? "筛选与改期" : filterTitle + " · 改期" }}
        </button>
        <button type="button" class="todo-recent" :disabled="modeSwitchDisabled"
          @click="recent ? goToday() : applyFilter('backlog', addDays(today,-1))">
          {{ recent ? "回今天" : "遗留待办" }}
        </button>
        <button type="button" aria-haspopup="dialog" @click="watchSettings.open()"><Watch :size="15" />手表访问</button>
        <button v-if="origin" type="button" @click="returnCalendar"><ChevronLeft :size="15" />返回原日历</button>
        <button v-if="canOpenCalendar" type="button" @click="openCalendar()"><CalendarDays :size="15" />在日历查看这天</button>
      </div>
      <div class="todo-toolbar-secondary">
        <div v-if="workMode === 'quadrant'" class="todo-view-options" role="group" aria-label="四象限视图">
          <button type="button" :aria-pressed="viewMode === 'grid'" :disabled="modeSwitchDisabled" @click="switchViewMode('grid')"><LayoutGrid class="h-4 w-4" aria-hidden="true" />网格</button>
          <button type="button" :aria-pressed="viewMode === 'list'" :disabled="modeSwitchDisabled" @click="switchViewMode('list')"><ListIcon class="h-4 w-4" aria-hidden="true" />列表</button>
        </div>
        <button type="button" class="todo-preference-status" :disabled="todoPreferences.status.value !== 'error'" @click="todoPreferences.update({})" :title="todoPreferences.status.value === 'error' ? '重新保存当前模式' : '按账号记住当前模式'" role="status">{{ preferenceStatusLabel }}</button>
      </div>
    </nav>

    <div v-if="!todoPreferences.ready.value || (loading && !hasLoadedTodos)" class="flex flex-1 items-center justify-center text-slate-400">
      <Loader2 class="mr-2 h-5 w-5 animate-spin" /> 加载中…
    </div>

    <div
      v-else-if="todosLoadError && !hasLoadedTodos"
      class="todo-load-error flex flex-1 items-center justify-center px-5 py-8"
      role="alert"
    >
      <div class="w-full max-w-sm rounded-2xl border border-rose-200 bg-white p-5 text-center shadow-sm dark:border-rose-900/60 dark:bg-slate-900">
        <h3 class="text-base font-bold text-slate-900 dark:text-white">待办加载失败</h3>
        <p class="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{{ todosLoadError }}</p>
        <button
          type="button"
          class="todo-primary-button mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60"
          :disabled="refreshAction.loading"
          @click="refreshPageData"
        >
          <RefreshCw class="h-4 w-4" :class="refreshAction.loading ? 'animate-spin' : ''" />
          {{ refreshAction.loading ? "重试中…" : "重新加载" }}
        </button>
      </div>
    </div>

    <template v-else>
      <!-- 移动端：日期步进 + 四象限。周历条不再渲染。 -->
      <main
        ref="mobileWorkbenchRef"
        class="todo-mobile todo-mobile-only min-h-0 flex-1 md:hidden"
      >
        <TodoTaskList :recent="recent" v-if="workMode === 'simple'" :can-order="canOrder" @order="openOrder" :items="sortedTodos" title="待办清单" mobile continuous :current-label="recent ? recentLabel : selectedDate === today ? '今天' : selectedDateCompact.date"
          :is-mutating="isTodoMutating" :reminder-label="remindAtShort" :attribution="todoAttribution" :carryover-days="carryoverDays"
          @create="openQuickAdd()" @complete="toggleComplete" @edit="openEdit" @delete="removeTodo" @postpone="postponeTodoToTomorrow">
          <template #persistent><PersistentTodoSection :list="persistent.list" :save="persistent.save" @order="openPersistentOrder" @retry="fetchWorkspace" /></template>
        </TodoTaskList>
        <template v-else>
          <div class="todo-mobile-board-title shrink-0">
            <div class="todo-board-tabs" role="tablist" aria-label="四象限待办分类"
              @keydown.left.prevent="navigateBoardTabs($event, !persistentTab)"
              @keydown.right.prevent="navigateBoardTabs($event, !persistentTab)"
              @keydown.home.prevent="navigateBoardTabs($event, false)"
              @keydown.end.prevent="navigateBoardTabs($event, true)">
              <button id="todo-day-tab" type="button" role="tab" aria-controls="todo-day-panel"
                :aria-selected="!persistentTab" :tabindex="persistentTab ? -1 : 0"
                :disabled="modeSwitchDisabled" @click="persistentTab = false">
                <span>{{ filter !== 'day' ? filterTitle : selectedDate === today ? '今日待办' : '当日待办' }}</span>
                <small class="todo-mobile-board-progress">{{ recent ? dayStats.pending + " 项" : "已完成 " + dayStats.done + "/" + dayStats.total }}</small>
              </button>
              <button id="todo-persistent-tab" type="button" role="tab" aria-controls="todo-persistent-panel"
                :aria-selected="persistentTab" :tabindex="persistentTab ? 0 : -1"
                :disabled="modeSwitchDisabled" @click="persistentTab = true">
                <span>长期待办</span>
                <small>{{ persistent.list.status === "error" ? "读取失败" : persistent.list.status === "loading" ? "读取中" : "共 " + persistent.list.items.length + " 项" }}</small>
              </button>
            </div>
            <div v-show="persistentTab" ref="persistentToolbar" class="todo-persistent-actions"></div>
            <div v-show="!persistentTab" class="todo-mobile-board-actions flex shrink-0 items-center gap-2">
              <button type="button" class="todo-toolbar-action todo-focus-open" :disabled="modeSwitchDisabled"
                :aria-label="pendingButtonLabel" :title="pendingButtonLabel"
                :aria-pressed="recent ? undefined : filter === 'open'" @click="togglePending">
                <component :is="recent ? CalendarCheck2 : Funnel" class="h-4 w-4" aria-hidden="true" /><span>{{ pendingButtonLabel }}</span>
              </button>
              <button type="button" class="todo-toolbar-action todo-unclassified-trigger" aria-haspopup="dialog"
                :aria-label="unclassifiedTodos.length ? `待分类，${unclassifiedTodos.length} 项` : '待分类'" @click="openUnclassified($event.currentTarget)">
                <Inbox class="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>待分类</span>
                <span v-if="unclassifiedTodos.length" class="todo-toolbar-count" aria-hidden="true">{{ unclassifiedTodos.length }}</span>
              </button>
              <button type="button" class="todo-toolbar-action todo-view-mode-toggle"
                :aria-label="viewMode === 'grid' ? '切换为列表清单视图' : '切换为四象限网格视图'"
                :disabled="modeSwitchDisabled" @click="switchViewMode(viewMode === 'grid' ? 'list' : 'grid')">
                <component :is="viewMode === 'grid' ? ListIcon : LayoutGrid" class="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{{ viewMode === 'grid' ? '清单视图' : '网格视图' }}</span>
              </button>
            </div>
          </div>

        <div v-show="persistentTab" id="todo-persistent-panel" role="tabpanel" aria-labelledby="todo-persistent-tab" class="todo-board-panel">
          <PersistentTodoSection :toolbar="persistentToolbar" :list="persistent.list" :save="persistent.save"
            @order="openPersistentOrder" @retry="fetchWorkspace" />
        </div>
        <div v-show="!persistentTab" id="todo-day-panel" role="tabpanel" aria-labelledby="todo-day-tab" class="todo-board-panel">
        <template v-if="viewMode === 'grid'">
          <section
            ref="radialStageRef"
            class="todo-mobile-quadrants"
            aria-label="四象限待办"
          >
            <article
              v-for="quadrant in QUADRANTS"
              :key="quadrant.key"
              class="todo-mobile-quadrant-card flex min-h-0 flex-col"
              :class="[
                `is-${quadrant.color}`,
                { 'is-radial-target': radialAdd.active && radialAdd.quadrantKey === quadrant.key }
              ]"
            >
              <div class="todo-mobile-paperclips" aria-hidden="true">
                <Paperclip v-for="index in 3" :key="index" class="h-4 w-4" />
              </div>
              <header class="todo-mobile-quadrant-header">
                <div class="flex min-w-0 items-center gap-1.5" :class="quadrant.titleText">
                  <span class="todo-mobile-quadrant-icon" :class="quadrant.chipBg">
                    <component :is="quadrant.icon" class="h-3.5 w-3.5" />
                  </span>
                  <div class="min-w-0">
                    <h3 class="truncate text-[13px] font-bold">{{ quadrant.title }}</h3>
                    <p class="text-[10px] font-medium opacity-65">{{ quadrantCount(quadrant.key) }} 项</p>
                  </div>
                </div>
              </header>
              <div class="todo-mobile-quadrant-rule" aria-hidden="true"></div>

              <div class="todo-mobile-quadrant-body flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
                <p v-if="!quadrantTodos(quadrant.key).length" class="todo-empty-hint">
                  <span class="todo-empty-copy"><span v-for="(line, index) in quadrant.emptyHint.split(/[，,]/)" :key="index">{{ line }}</span></span>
                </p>
                <div
                  v-for="todo in quadrantTodos(quadrant.key)"
                  :key="todo.id"
                  :data-todo-id="todo.id"
                  class="todo-mobile-swipe-cell relative min-h-11 shrink-0 overflow-hidden"
                >
                  <!-- 右滑出现的完成底板 (Swipe Right Action) -->
                  <div
                    class="todo-swipe-backdrop-left absolute inset-y-0 left-0 flex items-center pl-2 pointer-events-none"
                    :style="{
                      opacity: (swipeOffsetMap[todo.id] || 0) > 0 ? Math.min(1, (swipeOffsetMap[todo.id] || 0) / 36) : 0,
                      transform: `scale(${Math.min(1, 0.75 + ((swipeOffsetMap[todo.id] || 0) / 100) * 0.25)})`
                    }"
                  >
                    <div
                      class="todo-swipe-pill flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold text-white shadow-sm"
                      :class="todo.completed ? 'bg-amber-500' : 'bg-emerald-500'"
                    >
                      <Check v-if="!todo.completed" class="h-3 w-3 stroke-[3]" />
                      <RotateCcw v-else class="h-3 w-3 stroke-[3]" />
                      <span>{{ todo.completed ? '恢复' : '完成' }}</span>
                    </div>
                  </div>

                  <!-- 左滑显示删除按钮 -->
                  <div
                    class="todo-swipe-backdrop-right absolute inset-y-0 right-0 flex items-center"
                    :inert="activeSwipeTodoId !== todo.id || isTouchSwiping ? '' : null"
                    :aria-hidden="activeSwipeTodoId !== todo.id || isTouchSwiping"
                    :style="{
                      opacity: (swipeOffsetMap[todo.id] || 0) < 0 ? Math.min(1, Math.abs(swipeOffsetMap[todo.id] || 0) / 36) : 0,
                      pointerEvents: activeSwipeTodoId === todo.id && !isTouchSwiping && (swipeOffsetMap[todo.id] || 0) <= -38 ? 'auto' : 'none'
                    }"
                  >
                    <button
                      type="button"
                      class="todo-swipe-action-btn todo-swipe-delete-button"
                      :disabled="isTodoMutating(todo.id)"
                      aria-label="删除待办"
                      @click.stop="closeSwipeAction(todo.id); removeTodo(todo)"
                    >
                      <Trash2 class="h-4 w-4" /><span>删除</span>
                    </button>
                  </div>

                  <!-- 可滑动的卡片前景层 -->
                  <div
                    class="todo-mobile-paper-row relative flex min-h-11 w-full items-center bg-[var(--todo-mobile-paper-bg)]"
                    :style="{
                      transform: `translate3d(${swipeOffsetMap[todo.id] || 0}px, 0, 0)`,
                      transition: isTouchSwiping && activeSwipeTodoId === todo.id ? 'none' : 'transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1)'
                    }"
                    @pointerdown="onTodoTouchStart($event, todo)"
                    @pointermove="onTodoTouchMove($event, todo)"
                    @pointerup="onTodoTouchEnd($event, todo)"
                    @pointercancel="onTodoTouchCancel()"
                    @lostpointercapture="onTodoTouchCancel()"
                    @click.capture="handleSwipeClick($event, todo)"
                    @keydown.esc="closeSwipeAction(todo.id)"
                  >
                    <button type="button" class="flex min-h-11 w-10 shrink-0 items-center justify-center disabled:cursor-wait disabled:opacity-50" :disabled="isTodoMutating(todo.id)" :aria-label="todo.completed ? `标记${todo.content}为未完成` : `标记${todo.content}为已完成`" @click="swipeOffsetMap[todo.id] ? closeSwipeAction(todo.id) : toggleComplete(todo)">
                      <span class="todo-mobile-paper-check" :class="{ 'is-completed': todo.completed }">
                        <Loader2 v-if="isTodoMutating(todo.id)" class="h-3 w-3 animate-spin" />
                        <Check v-else-if="todo.completed" class="h-3 w-3 text-white" />
                      </span>
                    </button>
                    <button type="button" class="todo-edit-trigger flex min-h-11 min-w-0 flex-1 flex-col justify-center py-1.5 pr-1 text-left disabled:cursor-wait disabled:opacity-50" :disabled="isTodoMutating(todo.id)" :aria-label="`编辑${todo.content}`" @click="swipeOffsetMap[todo.id] ? closeSwipeAction(todo.id) : openEdit(todo)">
                      <span class="todo-mobile-paper-content" :class="{ 'is-completed': todo.completed }"><span v-if="recent" class="todo-item-date">{{ todo.todo_date.slice(5) }}</span>{{ todo.content }}</span>
                      <span v-if="todo.entry" class="text-xs text-slate-500 dark:text-slate-300">{{todoAttribution(todo)}}</span>
                      <div v-if="todo.remind_at || carryoverDays(todo) > 0" class="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span
                          v-if="todo.remind_at"
                          class="todo-reminder-chip"
                          :class="{ 'is-sent': todo.reminder_state === 'sent', 'is-canceled': todo.reminder_state === 'canceled' }"
                        >
                          <Clock class="h-3 w-3" />{{ remindAtShort(todo.remind_at, todo.todo_date) }}<template v-if="todo.reminder_state === 'sent'"> · 已提醒</template>
                        </span>
                        <span v-if="carryoverDays(todo) > 0" class="todo-carryover-chip">
                          <Repeat class="h-2.5 w-2.5" />顺延{{ carryoverDays(todo) }}天
                        </span>
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            </article>
          </section>
        </template>

        <!-- 移动端列表模式 -->
        <template v-else>
          <div class="todo-mobile-list-container flex-1 min-h-0 overflow-y-auto space-y-3">
            <div
              v-for="quadrant in QUADRANTS"
              :key="quadrant.key"
              class="todo-q-card rounded-xl border p-3 shadow-sm transition-shadow dark:border-slate-800"
              :class="[quadrant.cardBorder, quadrant.cardBg, `is-${quadrant.color}`]"
            >
              <div class="todo-q-head flex items-center justify-between px-1 py-1">
                <div class="flex items-center gap-1.5" :class="quadrant.titleText">
                  <span class="todo-q-icon flex h-6 w-6 items-center justify-center rounded-lg" :class="quadrant.chipBg">
                    <component :is="quadrant.icon" class="h-3.5 w-3.5" />
                  </span>
                  <h3 class="text-xs font-bold">{{ quadrant.title }}</h3>
                  <span class="todo-q-count">{{ quadrantCount(quadrant.key) }}</span>
                </div>
              </div>

              <p v-if="!quadrantTodos(quadrant.key).length" class="text-xs text-slate-400 dark:text-slate-500 py-3 text-center">
                {{ quadrant.emptyHint }}
              </p>

              <div class="divide-y divide-slate-100 dark:divide-slate-800">
                <div
                  v-for="todo in quadrantTodos(quadrant.key)"
                  :key="todo.id"
                  :data-todo-id="todo.id"
                  class="todo-mobile-swipe-cell relative min-h-12 shrink-0 overflow-hidden"
                >
                  <!-- 右滑出现的完成底板 (Swipe Right Action) -->
                  <div
                    class="todo-swipe-backdrop-left absolute inset-y-0 left-0 flex items-center pl-2 pointer-events-none"
                    :style="{
                      opacity: (swipeOffsetMap[todo.id] || 0) > 0 ? Math.min(1, (swipeOffsetMap[todo.id] || 0) / 36) : 0,
                      transform: `scale(${Math.min(1, 0.75 + ((swipeOffsetMap[todo.id] || 0) / 100) * 0.25)})`
                    }"
                  >
                    <div
                      class="todo-swipe-pill flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold text-white shadow-sm"
                      :class="todo.completed ? 'bg-amber-500' : 'bg-emerald-500'"
                    >
                      <Check v-if="!todo.completed" class="h-3 w-3 stroke-[3]" />
                      <RotateCcw v-else class="h-3 w-3 stroke-[3]" />
                      <span>{{ todo.completed ? '恢复' : '完成' }}</span>
                    </div>
                  </div>

                  <!-- 左滑显示删除按钮 -->
                  <div
                    class="todo-swipe-backdrop-right absolute inset-y-0 right-0 flex items-center"
                    :inert="activeSwipeTodoId !== todo.id || isTouchSwiping ? '' : null"
                    :aria-hidden="activeSwipeTodoId !== todo.id || isTouchSwiping"
                    :style="{
                      opacity: (swipeOffsetMap[todo.id] || 0) < 0 ? Math.min(1, Math.abs(swipeOffsetMap[todo.id] || 0) / 36) : 0,
                      pointerEvents: activeSwipeTodoId === todo.id && !isTouchSwiping && (swipeOffsetMap[todo.id] || 0) <= -38 ? 'auto' : 'none'
                    }"
                  >
                    <button
                      type="button"
                      class="todo-swipe-action-btn todo-swipe-delete-button"
                      :disabled="isTodoMutating(todo.id)"
                      aria-label="删除待办"
                      @click.stop="closeSwipeAction(todo.id); removeTodo(todo)"
                    >
                      <Trash2 class="h-4 w-4" /><span>删除</span>
                    </button>
                  </div>

                  <!-- 可滑动的卡片前景层 -->
                  <div
                    class="todo-mobile-list-row relative flex min-h-12 w-full items-center gap-2.5 py-2 bg-inherit"
                    :style="{
                      transform: `translate3d(${swipeOffsetMap[todo.id] || 0}px, 0, 0)`,
                      transition: isTouchSwiping && activeSwipeTodoId === todo.id ? 'none' : 'transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1)'
                    }"
                    @pointerdown="onTodoTouchStart($event, todo)"
                    @pointermove="onTodoTouchMove($event, todo)"
                    @pointerup="onTodoTouchEnd($event, todo)"
                    @pointercancel="onTodoTouchCancel()"
                    @lostpointercapture="onTodoTouchCancel()"
                    @click.capture="handleSwipeClick($event, todo)"
                    @keydown.esc="closeSwipeAction(todo.id)"
                  >
                    <button
                      type="button"
                      class="flex h-7 w-7 shrink-0 items-center justify-center todo-check rounded-full border-2 transition-colors disabled:cursor-wait disabled:opacity-50"
                      :disabled="isTodoMutating(todo.id)"
                      :class="todo.completed ? quadrant.checkComplete : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'"
                      :aria-label="todo.completed ? `标记${todo.content}为未完成` : `标记${todo.content}为已完成`"
                      @click="swipeOffsetMap[todo.id] ? closeSwipeAction(todo.id) : toggleComplete(todo)"
                    >
                      <Loader2 v-if="isTodoMutating(todo.id)" class="h-3 w-3 animate-spin" />
                      <Check v-else-if="todo.completed" class="h-3.5 w-3.5 text-white" />
                    </button>

                    <button
                      type="button"
                      class="todo-edit-trigger min-w-0 flex-1 text-left disabled:cursor-wait disabled:opacity-50"
                      :disabled="isTodoMutating(todo.id)"
                      @click="swipeOffsetMap[todo.id] ? closeSwipeAction(todo.id) : openEdit(todo)"
                    >
                      <span
                        class="todo-mobile-paper-content block break-words text-sm font-medium leading-5"
                        :class="todo.completed ? 'is-completed text-slate-400 dark:text-slate-500' : 'text-slate-800 dark:text-slate-100'"
                      ><span v-if="recent" class="todo-item-date">{{ todo.todo_date.slice(5) }}</span>{{ todo.content }}</span>
                      <span v-if="todo.entry" class="text-xs text-slate-500 dark:text-slate-300">{{todoAttribution(todo)}}</span>
                      <div v-if="todo.remind_at || carryoverDays(todo) > 0" class="flex flex-wrap items-center gap-2 mt-1">
                        <span
                          v-if="todo.remind_at"
                          class="todo-reminder-chip"
                          :class="{ 'is-sent': todo.reminder_state === 'sent', 'is-canceled': todo.reminder_state === 'canceled' }"
                        >
                          <Clock class="h-3 w-3" />{{ remindAtShort(todo.remind_at, todo.todo_date) }}<template v-if="todo.reminder_state === 'sent'"> · 已提醒</template>
                        </span>
                        <span v-if="carryoverDays(todo) > 0" class="todo-carryover-chip">
                          <Repeat class="h-2.5 w-2.5" />顺延{{ carryoverDays(todo) }}天
                        </span>
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <footer class="task-list-composer">
            <button type="button" class="task-composer-trigger" aria-label="新建待办" aria-haspopup="dialog"
              @click="openQuickAdd(undefined, $event.currentTarget)">添加待办…</button>
          </footer>
        </template>
        </div>
        </template>
      </main>
      <div
        v-if="workMode === 'quadrant' && !persistentTab && viewMode === 'grid' && radialAnchor"
        v-show="!quickAdd.visible && !unclassifiedOpen"
        class="todo-radial-host"
        :class="{ 'is-aiming': radialAdd.active }"
        :style="{ left: `${radialAnchor.left}px`, '--todo-radial-top': `${radialAnchor.top}px` }"
      >
        <div v-if="radialAdd.active" class="todo-radial-rays" aria-hidden="true">
          <span
            v-for="arrow in RADIAL_ARROWS"
            :key="arrow.key"
            class="todo-radial-arrow"
            :class="[arrow.direction, arrow.color, { 'is-hot': radialAdd.quadrantKey === arrow.key }]"
          >
            <component :is="arrow.icon" class="h-5 w-5" />
          </span>
        </div>
        <p v-if="radialAdd.active" class="todo-radial-hint">按住 +，滑向象限即可添加</p>
        <span class="sr-only" aria-live="polite">{{ radialStatus }}</span>
        <button
          type="button"
          class="todo-radial-add"
          aria-label="添加待办。轻点打开新建，按住后滑向象限可指定象限"
          :aria-expanded="radialAdd.active"
          @pointerdown="onRadialPointerDown"
          @pointermove="onRadialPointerMove"
          @pointerup="onRadialPointerUp"
          @pointercancel="onRadialPointerCancel"
          @lostpointercapture="onRadialPointerCancel"
          @click="onRadialClick"
          @contextmenu.prevent
        >
          <Plus class="h-7 w-7" />
        </button>
      </div>

      <!-- PC 端：可调宽月历侧栏 + 工作台 -->
      <div class="todo-desktop-layout todo-desktop-only hidden min-h-0 flex-1 px-5 pb-5 md:flex" :style="{ '--todo-left-width': leftWidth ? `${leftWidth}px` : null }">
      <div class="todo-desktop-side">
      <aside class="todo-desktop-calendar shrink-0 self-start overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div class="todo-calendar-month">
        <div class="todo-calendar-month-nav">
          <span class="todo-calendar-month-title">{{ visibleMonthLabel }}</span>
          <div class="todo-calendar-month-arrows">
            <button
              type="button"
              class="desktop-icon-button"
              aria-label="上个月"
              @click="shiftMonth(-1)"
            >
              <ChevronLeft class="h-4 w-4" />
            </button>
            <button
              type="button"
              class="desktop-icon-button"
              aria-label="下个月"
              @click="shiftMonth(1)"
            >
              <ChevronRight class="h-4 w-4" />
            </button>
          </div>
        </div>
        <div class="todo-calendar-tools">
          <button v-if="recent" type="button" class="todo-calendar-action"
            :disabled="modeSwitchDisabled" @click="plannerOpen = true">
            <CalendarDays class="h-3.5 w-3.5" />改期
          </button>
          <button
            v-else
            type="button"
            class="todo-calendar-action"
            :disabled="carryoverAction.loading"
            :aria-label="`顺延${previousDateLabel}未完成待办到当前日期`"
            :title="`顺延${previousDateLabel}未完成待办`"
            @click="carryoverPreviousTodos"
          >
            <Loader2 v-if="carryoverAction.loading" class="h-3.5 w-3.5 animate-spin" />
            <Repeat v-else class="h-3.5 w-3.5" />
            顺延
          </button>
          <button
            type="button"
            class="todo-calendar-today"
            aria-label="回到今天"
            title="回到今天"
            @click="goToday"
          >
            <CalendarCheck2 class="h-4 w-4" />
            <span>回到今天</span>
          </button>
        </div>
        <div class="calendar-weekdays">
          <span v-for="label in WEEK_LABELS" :key="label">{{ label }}</span>
        </div>
        <div class="calendar-grid">
          <button
            v-for="cell in monthGrid"
            :key="cell.key"
            type="button"
            class="calendar-day"
            :class="{
              'is-blank': cell.isBlank,
              'is-weekend': cell.isWeekend,
              'is-today': cell.isToday,
              'is-holiday': cell.isHoliday,
              'is-workday-override': cell.isWorkdayOverride,
              'has-pending': !cell.isBlank && cell.pendingCount > 0,
              'is-selected': !cell.isBlank && cell.isSelected
            }"
            :disabled="cell.isBlank"
            :aria-label="cell.isBlank ? undefined : `${cell.day}日，${cell.lunarText}，${cell.pendingCount}项未完成`"
            :title="cell.isBlank ? undefined : `${cell.day}日 · ${cell.lunarText}${cell.pendingCount ? ` · ${cell.pendingCount}项未完成` : ''}`"
            @click="!cell.isBlank && selectDate(cell.key)"
          >
            <span class="calendar-solar-row">
              <span class="calendar-solar">{{ cell.day }}</span>
            </span>
            <span v-if="cell.isHoliday" class="calendar-holiday-badge">休</span>
            <span v-else-if="cell.isWorkdayOverride" class="calendar-workday-badge">班</span>
            <span
              v-if="!cell.isBlank"
              class="calendar-lunar"
              :class="{
                'is-holiday-label': cell.isHoliday,
                'is-workday-label': cell.isWorkdayOverride
              }"
            >{{ cell.lunarText }}</span>
          </button>
        </div>
        <div class="calendar-holiday-legend">
          <span class="calendar-holiday-badge legend-badge">休</span>
          <span>放假</span>
          <span class="calendar-workday-badge legend-badge">班</span>
          <span>调休上班</span>
          <span class="todo-pending-mark legend-mark" aria-hidden="true"></span>
          <span>有未完成</span>
        </div>
      </div>
      </aside>
      <section class="todo-side-insight" aria-label="当天概览">
        <article class="todo-side-card">
          <header class="todo-side-card-head">
            <h3>{{ recent ? filterTitle : "当天概览" }}</h3>
            <span>{{ recent ? recentLabel : selectedDateCompact.date }}</span>
          </header>
          <p v-if="recent" class="todo-side-stat">共 {{ dayStats.total }} 项</p>
          <p v-else class="todo-side-stat">
            <span>已完成 {{ dayStats.done }}/{{ dayStats.total }}</span>
            <strong>{{ dayCompletionRate }}%</strong>
          </p>
          <div
            v-if="!recent" class="todo-side-progress"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="dayCompletionRate"
            :aria-label="`已完成 ${dayStats.done}/${dayStats.total}`"
          >
            <span :style="{ width: `${dayCompletionRate}%` }"></span>
          </div>
          <p v-if="selectedCarryoverCount" class="todo-side-note">顺延未完成 {{ selectedCarryoverCount }}</p>
        </article>
        <article class="todo-side-card todo-side-reminders">
          <header class="todo-side-card-head">
            <h3>{{ recent ? '近期提醒' : '当天提醒' }}</h3>
            <span>{{ selectedReminders.length }}</span>
          </header>
          <ul v-if="selectedReminders.length">
            <li v-for="todo in selectedReminders" :key="todo.id">
              <span class="todo-side-remind-time" :class="{ 'is-sent': todo.reminder_state === 'sent' }">{{ remindAtShort(todo.remind_at, todo.todo_date) }}</span>
              <span class="todo-side-remind-text" :class="{ 'is-done': todo.completed }" :title="todo.content"><span v-if="recent" class="todo-item-date">{{ todo.todo_date.slice(5) }}</span>{{ todo.content }}</span>
              <span v-if="todo.reminder_state === 'sent'" class="todo-side-remind-state">已提醒</span>
            </li>
          </ul>
          <p v-else class="todo-side-empty">{{ recent ? '近期没有提醒' : '当天没有提醒' }}</p>
        </article>
      </section>
      </div>

      <!-- 左右分栏拖拽条（仅 PC 端显示） -->
      <div
        class="todo-desktop-splitter group/todo-splitter relative z-20 flex w-5 shrink-0 cursor-col-resize select-none items-center justify-center self-stretch"
        role="separator"
        aria-orientation="vertical"
        title="拖动调整日历与待办区域宽度"
        @pointerdown="startResizeLeft"
      >
        <div class="h-12 w-[3px] rounded-full bg-slate-200 transition-[height,background-color] duration-200 group-hover/todo-splitter:h-20 group-hover/todo-splitter:bg-indigo-400 group-active/todo-splitter:bg-indigo-500 dark:bg-slate-700"></div>
      </div>

      <div class="todo-desktop-board">
      <TodoTaskList :recent="recent" v-if="workMode === 'simple'" :can-order="canOrder" @order="openOrder" :items="sortedTodos" title="待办清单" continuous :current-label="recent ? recentLabel : selectedDate === today ? '今天' : selectedDateCompact.date"
          :is-mutating="isTodoMutating" :reminder-label="remindAtShort" :attribution="todoAttribution" :carryover-days="carryoverDays"
          @create="openQuickAdd()" @complete="toggleComplete" @edit="openEdit" @delete="removeTodo" @classify="openMovingMenu" @postpone="postponeTodoToTomorrow">
        <template #persistent><PersistentTodoSection :list="persistent.list" :save="persistent.save" @order="openPersistentOrder" @retry="fetchWorkspace" /></template>
      </TodoTaskList>
      <template v-else>
      <PersistentTodoSection compact :list="persistent.list" :save="persistent.save" @order="openPersistentOrder" @retry="fetchWorkspace" />
      <TodoTaskList :recent="recent"  :items="unclassifiedTodos" title="待分类" allow-classify class="todo-unclassified"
          :is-mutating="isTodoMutating" :reminder-label="remindAtShort" :attribution="todoAttribution" :carryover-days="carryoverDays"
          @create="openQuickAdd()" @complete="toggleComplete" @edit="openEdit" @delete="removeTodo" @classify="openMovingMenu" @postpone="postponeTodoToTomorrow" />
      <section v-if="viewMode === 'grid'" class="grid min-h-0 min-w-0 flex-1 grid-cols-2 grid-rows-2 gap-3" aria-label="四象限网格">
      <div
        v-for="quadrant in QUADRANTS"
        :key="quadrant.key"
        class="todo-desktop-quadrant todo-q-card flex min-h-0 flex-col overflow-hidden rounded-2xl border p-4 shadow-sm transition-[box-shadow,border-color] duration-200 hover:shadow-md"
        :class="[quadrant.cardBorder, quadrant.cardBg, `is-${quadrant.color}`]"
        @dragover.prevent
        @drop="onDrop(quadrant.key, $event)"
      >
        <div class="todo-q-head flex min-h-10 items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-2.5" :class="quadrant.titleText">
            <span class="todo-q-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" :class="quadrant.chipBg"><component :is="quadrant.icon" class="h-4 w-4" /></span>
            <h3 class="truncate text-sm font-bold">{{ quadrant.title }}</h3>
          </div>
          <div class="flex items-center gap-1">
            <span class="todo-q-count tabular-nums">
              {{ quadrantCount(quadrant.key) }}
            </span>
            <button
              type="button"
              class="todo-q-add flex h-9 w-9 items-center justify-center rounded-xl transition-colors"
              :class="[quadrant.titleText, quadrant.hover]"
              :aria-label="`在${quadrant.title}中添加待办`"
              @click="openCreate(quadrant.key)"
            >
              <Plus class="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          class="todo-q-body todo-scrollbar flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-2.5 pb-2.5 pr-1"
        >
          <p v-if="!quadrantTodos(quadrant.key).length" class="todo-empty-hint">
            <span class="todo-empty-copy"><span v-for="(line, index) in quadrant.emptyHint.split(/[，,]/)" :key="index">{{ line }}</span></span>
          </p>
          <div
            v-for="todo in quadrantTodos(quadrant.key)"
            :key="todo.id"
            :data-todo-id="todo.id"
            :draggable="!isTodoMutating(todo.id)"
            class="group flex cursor-grab items-center gap-2 rounded-xl p-2.5 transition-colors"
            :class="[quadrant.rowBg, quadrant.rowHover]"
            @dragstart="($event) => $event.dataTransfer.setData('text/plain', String(todo.id))"
            @dblclick="openEdit(todo)"
          >
            <button
              type="button"
              class="flex h-6 w-6 shrink-0 items-center justify-center todo-check rounded-full border-2 transition-colors disabled:cursor-wait disabled:opacity-50"
              :disabled="isTodoMutating(todo.id)"
              :class="todo.completed ? quadrant.checkComplete : 'border-gray-300 dark:border-gray-600'"
              :aria-label="todo.completed ? `标记${todo.content}为未完成` : `标记${todo.content}为已完成`"
              @click="toggleComplete(todo)"
            >
              <Loader2 v-if="isTodoMutating(todo.id)" class="h-3.5 w-3.5 animate-spin" />
              <Check v-else-if="todo.completed" class="h-3.5 w-3.5 text-white" />
            </button>
            <button type="button" class="todo-edit-trigger flex min-h-6 min-w-0 flex-1 flex-col justify-center text-left disabled:cursor-wait disabled:opacity-50" :disabled="isTodoMutating(todo.id)" @click="openEdit(todo)">
              <span
                class="block break-words text-sm font-medium leading-5"
                :class="todo.completed
                  ? 'text-gray-400 line-through dark:text-gray-500'
                  : 'text-gray-800 dark:text-gray-100'"
              ><span v-if="recent" class="todo-item-date">{{ todo.todo_date.slice(5) }}</span>{{ todo.content }}</span>
              <span
                v-if="todo.remind_at"
                class="todo-reminder-chip mt-0.5"
                :class="{ 'is-sent': todo.reminder_state === 'sent', 'is-canceled': todo.reminder_state === 'canceled' }"
              >
                <Clock class="h-3 w-3" />{{ remindAtShort(todo.remind_at, todo.todo_date) }}
              </span>
              <span v-if="carryoverDays(todo) > 0" class="mt-0.5 flex items-center gap-1">
                <span
                  class="todo-carryover-chip inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px]"
                  :class="[quadrant.badgeBg, quadrant.chipText]"
                >
                  <Repeat class="h-2.5 w-2.5" /> 顺延{{ carryoverDays(todo) }}天
                </span>
              </span>
              <span v-if="workspace.isShared || todo.entry" class="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-300">
                {{ todoAttribution(todo) }}
              </span>
            </button>
            <div class="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
              <button
                type="button"
                class="flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 hover:bg-white/70 hover:text-indigo-600 dark:hover:bg-slate-900/50 dark:hover:text-indigo-300"
                :disabled="isTodoMutating(todo.id)"
                :aria-label="`移动${todo.content}`"
                @click.stop="openMovingMenu(todo)"
              >
                <Move class="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                class="flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30"
                :disabled="isTodoMutating(todo.id)"
                :aria-label="`删除${todo.content}`"
                @click.stop="removeTodo(todo)"
              >
                <Trash2 class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section v-else class="flex flex-1 flex-col gap-2 md:min-h-0">
      <div
        v-for="quadrant in QUADRANTS"
        :key="quadrant.key"
        class="todo-q-card flex flex-col rounded-lg border p-3 shadow-sm transition-shadow hover:shadow dark:border-gray-700 md:flex-1"
        :class="[quadrant.cardBorder, quadrant.cardBg, `is-${quadrant.color}`]"
        @dragover.prevent
        @drop="onDrop(quadrant.key, $event)"
      >
        <div class="todo-q-head flex items-center justify-between">
          <div class="flex items-center gap-1.5" :class="quadrant.titleText">
            <span class="todo-q-icon"><component :is="quadrant.icon" class="h-3.5 w-3.5" /></span>
            <h3 class="text-xs font-medium">{{ quadrant.title }}</h3>
            <span class="todo-q-count">{{ quadrantCount(quadrant.key) }}</span>
          </div>
          <button
            type="button"
            class="todo-q-add rounded p-1 transition-colors"
            :class="[quadrant.titleText, quadrant.hover]"
            :aria-label="`在${quadrant.title}中添加待办`"
            @click="openCreate(quadrant.key)"
          >
            <Plus class="h-3.5 w-3.5" />
          </button>
        </div>
        <div
          class="todo-q-body flex flex-1 flex-col gap-1 overflow-y-auto px-2 pb-2"
        >
          <p v-if="!quadrantTodos(quadrant.key).length" class="todo-empty-hint">
            <span class="todo-empty-copy"><span v-for="(line, index) in quadrant.emptyHint.split(/[，,]/)" :key="index">{{ line }}</span></span>
          </p>
          <div
            v-for="todo in quadrantTodos(quadrant.key)"
            :key="todo.id"
            :data-todo-id="todo.id"
            :draggable="!isTodoMutating(todo.id)"
            class="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors"
            :class="[quadrant.rowBg, quadrant.rowHover]"
            @dragstart="($event) => $event.dataTransfer.setData('text/plain', String(todo.id))"
          >
            <span class="h-1.5 w-1.5 shrink-0 rounded-full" :class="quadrant.dot"></span>
            <button
              type="button"
              class="flex h-6 w-6 shrink-0 items-center justify-center todo-check rounded-full border-2 transition-colors disabled:cursor-wait disabled:opacity-50"
              :disabled="isTodoMutating(todo.id)"
              :class="todo.completed ? quadrant.checkComplete : 'border-gray-300 dark:border-gray-600'"
              :aria-label="todo.completed ? `标记${todo.content}为未完成` : `标记${todo.content}为已完成`"
              @click="toggleComplete(todo)"
            >
              <Loader2 v-if="isTodoMutating(todo.id)" class="h-2.5 w-2.5 animate-spin" />
              <Check v-else-if="todo.completed" class="h-2.5 w-2.5 text-white" />
            </button>
            <button type="button" class="todo-edit-trigger min-w-0 flex-1 text-left disabled:cursor-wait disabled:opacity-50" :disabled="isTodoMutating(todo.id)" @click="openEdit(todo)">
              <span
                class="block break-words text-xs leading-5"
                :class="todo.completed ? 'text-gray-400 line-through' : 'text-gray-800 dark:text-gray-100'"
              ><span v-if="recent" class="todo-item-date">{{ todo.todo_date.slice(5) }}</span>{{ todo.content }}</span>
              <span
                v-if="todo.remind_at"
                class="todo-reminder-chip mt-0.5"
                :class="{ 'is-sent': todo.reminder_state === 'sent', 'is-canceled': todo.reminder_state === 'canceled' }"
              >
                <Clock class="h-3 w-3" />{{ remindAtShort(todo.remind_at, todo.todo_date) }}
              </span>
              <span v-if="workspace.isShared || todo.entry" class="block text-xs font-medium leading-4 text-slate-500 dark:text-slate-300">
                {{ todoAttribution(todo) }}
              </span>
            </button>
            <span v-if="carryoverDays(todo) > 0" class="text-[10px] text-gray-400">顺延{{ carryoverDays(todo) }}天</span>
            <button type="button" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-gray-400 hover:text-indigo-600 disabled:cursor-wait disabled:opacity-50 dark:hover:text-indigo-300" :disabled="isTodoMutating(todo.id)" :aria-label="`移动${todo.content}`" @click="openMovingMenu(todo)"><Move class="h-3.5 w-3.5" /></button>
            <button type="button" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-gray-400 hover:text-red-500 disabled:cursor-wait disabled:opacity-50" :disabled="isTodoMutating(todo.id)" :aria-label="`删除${todo.content}`" @click="removeTodo(todo)">
              <Trash2 class="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </section>
    </template>
    </div>
    </div>
    </template>

    <Teleport to="body">
    <div class="todo-page todo-modern todo-overlay-host">
    <div v-if="unclassifiedOpen" ref="unclassifiedDialogRef" class="todo-centered-backdrop z-[35]"
      role="dialog" aria-modal="true" aria-labelledby="unclassified-todo-title" :inert="unclassifiedCovered || null"
      @click.self="closeUnclassified">
      <TodoTaskList :recent="recent" :items="unclassifiedTodos" title="待分类" mobile allow-classify class="todo-dialog-surface todo-unclassified-dialog"
        :is-mutating="isTodoMutating" :reminder-label="remindAtShort" :attribution="todoAttribution" :carryover-days="carryoverDays"
        @complete="toggleComplete" @edit="openEdit" @delete="removeTodo" @classify="openMovingMenu">
        <template #heading>
          <div class="flex min-w-0 items-center gap-3">
            <span class="todo-unclassified-mark" aria-hidden="true"><Inbox class="h-5 w-5" /></span>
            <div>
              <h4 id="unclassified-todo-title">待分类</h4>
              <p v-if="unclassifiedTodos.length" class="todo-unclassified-count">{{ unclassifiedTodos.length }} 项待办</p>
            </div>
          </div>
          <button ref="unclassifiedCloseRef" type="button" class="mobile-icon-button todo-toolbar-action" aria-label="关闭待分类" @click="closeUnclassified">
            <X class="h-5 w-5" aria-hidden="true" />
          </button>
        </template>
        <template #empty>
          <span class="todo-unclassified-mark" aria-hidden="true"><Check class="h-5 w-5" /></span>
          <p>暂无待分类事项</p>
        </template>
      </TodoTaskList>
    </div>
    <div v-if="monthExpanded" id="mobile-todo-month-picker" ref="monthDialogRef" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3" role="dialog" aria-modal="true" aria-labelledby="month-picker-title" @click.self="monthExpanded = false">
      <section class="todo-dialog-surface max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl dark:bg-slate-900">
        <header class="mb-2 flex items-center justify-between text-slate-900 dark:text-slate-100">
          <h4 id="month-picker-title" class="text-base font-bold">选择待办日期</h4>
          <button type="button" class="mobile-icon-button" aria-label="关闭日期选择" @click="monthExpanded = false"><X class="h-5 w-5" /></button>
        </header>
<div class="mobile-month-calendar ">
            <div class="mb-2 flex items-center justify-between">
              <button type="button" class="mobile-icon-button" aria-label="上个月" @click="shiftMonth(-1)"><ChevronLeft class="h-5 w-5" /></button>
              <span class="text-sm font-bold text-slate-800 dark:text-slate-100">{{ visibleMonthLabel }}</span>
              <button type="button" class="mobile-icon-button" aria-label="下个月" @click="shiftMonth(1)"><ChevronRight class="h-5 w-5" /></button>
            </div>
            <div class="calendar-weekdays"><span v-for="label in WEEK_LABELS" :key="label">{{ label }}</span></div>
            <div class="calendar-grid">
              <button
                v-for="cell in monthGrid"
                :key="cell.key"
                type="button"
                class="calendar-day"
                :class="{ 'is-blank': cell.isBlank, 'is-weekend': cell.isWeekend, 'is-today': cell.isToday, 'is-holiday': cell.isHoliday, 'is-workday-override': cell.isWorkdayOverride, 'has-pending': !cell.isBlank && cell.pendingCount > 0, 'is-selected': !cell.isBlank && cell.isSelected }"
                :disabled="cell.isBlank"
                :aria-label="cell.isBlank ? undefined : `${cell.day}日，${cell.lunarText}，${cell.pendingCount}项未完成`"
                @click="!cell.isBlank && selectDate(cell.key)"
              >
                <span class="calendar-solar-row"><span class="calendar-solar">{{ cell.day }}</span></span>
                <span v-if="cell.isHoliday" class="calendar-holiday-badge">休</span>
                <span v-else-if="cell.isWorkdayOverride" class="calendar-workday-badge">班</span>
                <span v-if="!cell.isBlank" class="calendar-lunar" :class="{ 'is-holiday-label': cell.isHoliday, 'is-workday-label': cell.isWorkdayOverride }">{{ cell.lunarText }}</span>
              </button>
            </div>
            <div class="todo-month-pending-legend">
              <span class="todo-pending-mark" aria-hidden="true"></span>
              <span>有未完成</span>
            </div>
          </div>
      </section>
    </div>
    <div
      v-if="movingMenu.visible && movingMenu.todo"
      ref="moveDialogRef"
      class="todo-mobile-sheet-backdrop fixed inset-0 z-40 flex items-end justify-center bg-slate-950/45 backdrop-blur-[2px] md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="move-todo-title"
      @click.self="closeMovingMenu"
    >
      <div class="todo-mobile-sheet w-full rounded-t-3xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl dark:bg-slate-900 md:max-w-sm md:rounded-2xl md:p-5">
        <div class="mb-4 flex items-start justify-between gap-3">
          <div class="min-w-0">
            <h4 id="move-todo-title" class="text-base font-bold text-slate-900 dark:text-white">移动待办</h4>
            <p class="mt-1 truncate text-sm text-slate-500 dark:text-slate-400">{{ movingMenu.todo.content }}</p>
          </div>
          <button type="button" class="mobile-icon-button -mr-1 -mt-1" aria-label="关闭移动待办窗口" @click="closeMovingMenu"><X class="h-5 w-5" /></button>
        </div>
        <div class="flex flex-col gap-2">
          <button type="button" class="min-h-12 rounded-xl border border-slate-300 px-3 text-left text-sm text-slate-700 dark:border-slate-600 dark:text-slate-200" :disabled="movingMenu.todo.quadrant === null" @click="moveTodo(movingMenu.todo, null)">未分类</button>
          <button
            v-for="quadrant in QUADRANTS"
            :key="quadrant.key"
            type="button"
            class="flex min-h-12 items-center gap-3 rounded-xl border px-3 text-sm font-semibold transition-colors"
            :class="[
              quadrant.cardBorder,
              quadrant.titleText,
              quadrant.hover,
              movingMenu.todo.quadrant === quadrant.key ? 'opacity-60' : ''
            ]"
            :disabled="quadrant.key === movingMenu.todo.quadrant || isTodoMutating(movingMenu.todo.id)"
            @click="moveTodo(movingMenu.todo, quadrant.key)"
          >
            <span class="flex h-8 w-8 items-center justify-center rounded-lg" :class="quadrant.chipBg"><component :is="quadrant.icon" class="h-4 w-4" /></span>
            {{ quadrant.title }}
            <span v-if="quadrant.key === movingMenu.todo.quadrant" class="ml-auto text-[11px] text-gray-400">当前</span>
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="editing.visible"
      ref="editDialogRef"
      class="todo-mobile-sheet-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px] md:items-center md:p-4"
      :style="mobileInputViewportStyle"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-todo-title"
      @click.self="closeEditing"
    >
      <div class="todo-mobile-sheet w-full max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl dark:bg-slate-900 md:max-w-md md:max-h-[90vh] md:rounded-2xl md:p-5">
        <div class="mb-4 flex items-start justify-between gap-3">
          <div class="min-w-0 pt-0.5">
            <h4 id="edit-todo-title" class="text-lg font-bold text-slate-950 dark:text-white">编辑待办</h4>
            <p class="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">记录清晰、可执行的一件事</p>
          </div>
          <div class="todo-edit-header-actions todo-mobile-only" role="group" aria-label="编辑待办操作">
            <button
              type="button"
              class="todo-edit-header-button is-delete"
              :disabled="editing.saving"
              aria-label="删除待办"
              title="删除待办"
              @click="removeEditingTodo"
            ><Trash2 class="h-[18px] w-[18px]" /></button>
            <button
              type="button"
              class="todo-edit-header-button is-cancel"
              :disabled="editing.saving"
              aria-label="取消编辑"
              title="取消编辑"
              @click="closeEditing"
            ><X class="h-5 w-5" /></button>
            <button
              type="button"
              class="todo-edit-header-button is-save"
              :disabled="!editing.content.trim() || !editing.todoDate || editing.saving || Boolean(editing.conflict)"
              :aria-label="editing.saving ? '正在保存待办' : '保存待办'"
              :title="editing.saving ? '正在保存待办' : '保存待办'"
              :aria-busy="editing.saving"
              @click="saveEditing"
            >
              <Loader2 v-if="editing.saving" class="h-[18px] w-[18px] animate-spin" />
              <Check v-else class="h-5 w-5" />
            </button>
          </div>
          <button type="button" class="todo-desktop-only mobile-icon-button -mr-1" :disabled="editing.saving" aria-label="关闭待办编辑窗口" @click="closeEditing"><X class="h-5 w-5" /></button>
        </div>
        <label for="todo-content" class="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-200">待办内容</label>
        <input
          id="todo-content"
          ref="editContentRef"
          v-model="editing.content"
          type="text"
          maxlength="500"
          enterkeyhint="done"
          autocapitalize="sentences"
          autocorrect="on"
          spellcheck="true"
          placeholder="输入待办内容…"
          class="h-12 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-base text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 md:text-sm"
          :aria-describedby="editing.conflict ? 'todo-edit-conflict todo-edit-shortcut' : 'todo-edit-shortcut'"
          @keydown.enter="saveEditingOnEnter"
        />
        <div class="todo-edit-links">
          <p id="todo-edit-shortcut" class="mt-1.5 text-xs text-slate-500 dark:text-slate-400">按 Enter / 完成键直接保存</p>
          <button v-if="canOpenCalendar" type="button" :disabled="!editClean" @click="openCalendar(editing.original)"
            :title="editClean ? '在日历定位' : '请先保存修改'"><CalendarDays :size="15" />在日历定位</button>
        </div>
        <p v-if="editing.error" class="mt-2 text-xs font-semibold text-rose-600 dark:text-rose-300" role="alert">{{ editing.error }}</p>
        <div
          v-if="editing.conflict"
          id="todo-edit-conflict"
          class="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
          role="alert"
        >
          <p class="text-sm font-bold">共享板中已有更新</p>
          <p class="mt-1 text-xs leading-5">{{ editing.conflict.attribution || "其他成员已修改这条待办" }}。请选择使用最新版本，或保留当前输入后再次保存。</p>
          <p class="mt-2 max-h-16 overflow-y-auto rounded-lg bg-white/70 px-2.5 py-2 text-xs leading-5 text-slate-700 dark:bg-slate-900/60 dark:text-slate-200">最新内容：{{ editing.conflict.content }}</p>
          <div class="mt-3 grid grid-cols-2 gap-2">
            <button type="button" class="min-h-11 rounded-lg bg-white px-2 text-xs font-semibold text-amber-800 shadow-sm dark:bg-slate-900 dark:text-amber-200" @click="resolveEditingConflict(true)">使用最新版本</button>
            <button type="button" class="min-h-11 rounded-lg bg-amber-600 px-2 text-xs font-semibold text-white" @click="resolveEditingConflict(false)">保留我的修改</button>
          </div>
        </div>
        <div
          v-if="editingCarryoverDays > 0"
          class="todo-mobile-only mt-3 flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-xs font-semibold text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300"
          role="note"
        >
          <Repeat class="h-4 w-4 shrink-0" />
          <span>该待办已顺延 {{ editingCarryoverDays }} 天</span>
        </div>
        <fieldset v-if="workMode === 'quadrant'" class="todo-quad-picks mt-4" :disabled="editing.saving">
          <legend class="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">所属象限</legend>
          <div class="todo-quad-pick-row">
            <button type="button" :aria-pressed="editing.quadrant === null" @click="editing.quadrant = null">未分类</button>
            <button
              v-for="quadrant in QUADRANTS"
              :key="quadrant.key"
              type="button"
              :aria-pressed="editing.quadrant === quadrant.key"
              @click="editing.quadrant = quadrant.key"
            >
              <component :is="quadrant.icon" class="h-4 w-4" />
              {{ quadrant.title }}
            </button>
          </div>
        </fieldset>
        <fieldset class="todo-edit-schedule mt-3" :disabled="editing.saving">
          <legend class="sr-only">待办日期与提醒</legend>
          <div class="todo-edit-schedule-fields">
            <label class="todo-edit-schedule-field" for="todo-edit-date">
              <span>待办日期</span>
              <input id="todo-edit-date" v-model="editing.todoDate" @input="editing.error = ''" type="date" required />
            </label>
            <label class="todo-edit-schedule-field" for="todo-edit-remind-time">
              <span>提醒时间 <small>可选</small></span>
              <input
                id="todo-edit-remind-time"
                v-model="editing.remindTime"
                @input="editing.reminderEdited = true; editing.error = ''"
                type="time"
                :min="editingReminderTimeMin"
              />
              <span v-if="!editing.remindTime" class="todo-time-placeholder" aria-hidden="true">未设置</span>
            </label>
          </div>
          <div class="todo-edit-schedule-note">
            <span>{{ reminderHint }}</span>
            <button v-if="editing.remindTime" type="button" :disabled="editing.saving" @click="editing.remindTime = ''; editing.reminderEdited = true; editing.error = ''">
              <X class="h-3.5 w-3.5" aria-hidden="true" /> 清除提醒
            </button>
          </div>
        </fieldset>
        <div class="todo-edit-actions mt-5 grid gap-2">
          <button
            type="button"
            class="min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            :disabled="editing.saving"
            @click="closeEditing"
          >取消</button>
          <button
            type="button"
            class="todo-primary-button flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="!editing.content.trim() || !editing.todoDate || editing.saving || Boolean(editing.conflict)"
            @click="saveEditing"
          ><Loader2 v-if="editing.saving" class="h-4 w-4 animate-spin" />{{ editing.saving ? "保存中…" : "保存" }}</button>
        </div>
      </div>
    </div>

    <div
      v-if="confirmModal.visible"
      ref="confirmDialogRef"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="delete-todo-title"
      aria-describedby="delete-todo-message"
      @click.self="handleConfirmResult(false)"
    >
      <div class="todo-dialog-surface todo-confirm-card w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <span class="todo-confirm-icon flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300"><Trash2 class="h-5 w-5" /></span>
        <h4 id="delete-todo-title" class="mt-4 text-lg font-bold text-slate-950 dark:text-white">{{ confirmModal.title }}</h4>
        <p id="delete-todo-message" class="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{{ confirmModal.message }}</p>
        <div class="todo-confirm-actions mt-5 grid grid-cols-2 gap-2">
          <button
            ref="confirmCancelRef"
            type="button"
            class="min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            @click="handleConfirmResult(false)"
          >取消</button>
          <button
            type="button"
            class="min-h-11 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-rose-700"
            @click="handleConfirmResult(true)"
          >确认删除</button>
        </div>
      </div>
    </div>
    <div
      v-if="quickAdd.visible"
      ref="quickDialogRef"
      class="todo-centered-backdrop todo-quick-backdrop z-50"
      :style="mobileInputViewportStyle"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-add-todo-title"
      @click.self="closeQuickAdd"
    >
      <div class="todo-quick-dialog">
        <div class="todo-quick-header mb-3 flex shrink-0 items-start justify-between gap-3">
          <div class="todo-quick-heading min-w-0 pt-0.5">
            <span class="todo-quick-heading-mark hidden" aria-hidden="true"><SquarePen class="h-4 w-4" /></span>
            <div class="min-w-0">
              <h4 id="quick-add-todo-title" class="text-lg font-bold text-slate-950 dark:text-white"><span class="todo-quick-title-mobile">新建待办</span><span class="todo-quick-title-desktop">快捷记一条</span></h4>
              <p class="todo-quick-intro mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">记录待办，可调整日期与提醒</p>
            </div>
          </div>
          <button type="button" class="mobile-icon-button -mr-1" :disabled="quickAdd.saving" aria-label="关闭快捷添加" @click="closeQuickAdd">
            <span class="todo-quick-close-icon" aria-hidden="true"><X class="h-5 w-5" /></span>
          </button>
        </div>
        <div ref="quickFieldsRef" class="todo-quick-fields">
          <label for="todo-quick-content" class="todo-quick-desktop-label mb-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">待办内容</label>
          <input
            id="todo-quick-content"
            ref="quickAddInputRef"
            v-model="quickAdd.content"
            :disabled="quickAdd.saving"
            aria-label="待办内容"
            type="text"
            maxlength="500"
            enterkeyhint="done"
            autocapitalize="sentences"
            autocorrect="on"
            spellcheck="true"
            placeholder="输入待办内容…"
            class="h-12 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-base text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            @keydown.enter="saveQuickTodoOnEnter"
          />
          <fieldset v-if="workMode === 'quadrant'" class="todo-quad-picks todo-quick-desktop-quadrants mt-4" :disabled="quickAdd.saving">
            <legend class="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">所属象限</legend>
            <div class="todo-quad-pick-row">
              <button type="button" :aria-pressed="quickAdd.quadrant === null" @click="quickAdd.quadrant = null">未分类</button>
              <button
                v-for="quadrant in QUADRANTS"
                :key="quadrant.key"
                type="button"
                :aria-pressed="quickAdd.quadrant === quadrant.key"
                @click="quickAdd.quadrant = quadrant.key"
              >
                <component :is="quadrant.icon" class="h-4 w-4" />
                {{ quadrant.title }}
              </button>
            </div>
          </fieldset>
          <div class="todo-quick-options hidden">
            <label v-if="workMode === 'quadrant'" class="todo-quick-option">
              <LayoutGrid class="todo-quick-option-icon" aria-hidden="true" />
              <span id="todo-quick-quadrant-label">所属象限</span>
              <span class="todo-quick-option-value" aria-hidden="true">{{ QUADRANT_MAP.get(quickAdd.quadrant)?.title ?? '未分类' }}</span>
              <ChevronDown class="todo-quick-chevron" aria-hidden="true" />
              <select v-model="quickAdd.quadrant" aria-labelledby="todo-quick-quadrant-label" :disabled="quickAdd.saving">
                <option :value="null">未分类</option>
                <option v-for="quadrant in QUADRANTS" :key="quadrant.key" :value="quadrant.key">{{ quadrant.title }}</option>
              </select>
            </label>
            <button
              type="button"
              class="todo-quick-option todo-quick-schedule-toggle"
              :aria-expanded="quickAdd.scheduleExpanded"
              aria-controls="todo-quick-schedule"
              :disabled="quickAdd.saving"
              @click="quickAdd.scheduleExpanded = !quickAdd.scheduleExpanded"
            >
              <CalendarDays class="todo-quick-option-icon" aria-hidden="true" />
              <span>日期与提醒</span>
              <span class="todo-quick-option-value">
                {{ formatScheduleDate(quickAdd.todoDate, quickAdd.todoDate.slice(0, 4) !== today.slice(0, 4)) || "请选择日期" }}{{ quickAdd.remindTime ? ` · ${quickAdd.remindTime}` : "" }}
              </span>
              <ChevronDown class="todo-quick-chevron" aria-hidden="true" />
            </button>
          </div>
          <fieldset
            id="todo-quick-schedule"
            class="todo-edit-schedule todo-quick-schedule mt-3"
            :class="{ 'is-expanded': quickAdd.scheduleExpanded }"
            :disabled="quickAdd.saving"
          >
            <legend class="sr-only">待办日期与提醒</legend>
            <div class="todo-edit-schedule-fields">
              <label class="todo-edit-schedule-field" for="todo-quick-date">
                <span>待办日期</span>
                <input id="todo-quick-date" v-model="quickAdd.todoDate" type="date" required />
              </label>
              <label class="todo-edit-schedule-field" for="todo-quick-remind-time">
                <span>提醒时间 <small>可选</small></span>
                <input id="todo-quick-remind-time" v-model="quickAdd.remindTime" type="time" :min="quickAddReminderTimeMin" />
                <span v-if="!quickAdd.remindTime" class="todo-time-placeholder" aria-hidden="true">未设置</span>
              </label>
            </div>
            <div class="todo-edit-schedule-note">
              <span>提醒随待办日期调整</span>
              <button v-if="quickAdd.remindTime" type="button" :disabled="quickAdd.saving" @click="quickAdd.remindTime = ''">
                <X class="h-3.5 w-3.5" aria-hidden="true" /> 清除提醒
              </button>
            </div>
          </fieldset>
        </div>
        <div class="todo-quick-actions">
          <button type="button" class="todo-quick-cancel min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700" :disabled="quickAdd.saving" @click="closeQuickAdd">取消</button>
          <button
            type="button"
            class="todo-quick-save flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="!quickAdd.content.trim() || !quickAdd.todoDate || quickAdd.saving"
            @click="saveQuickTodo"
          ><Loader2 v-if="quickAdd.saving" class="h-4 w-4 animate-spin" />{{ quickAdd.saving ? "保存中…" : "保存" }}</button>
        </div>
      </div>
    </div>
    </div>
    </Teleport>
  </div>
</template>

<style scoped>
.todo-bridge, .todo-edit-links { display:flex;align-items:center;gap:6px;flex-wrap:wrap }
.todo-edit-links {justify-content:space-between}
.todo-bridge button,.todo-edit-links button {display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:36px;border:0;border-radius:9px;background:transparent;color:var(--td-accent,#0f766e);font-size:13px;white-space:nowrap;padding:0 8px;cursor:pointer}
.todo-bridge button[aria-pressed=true],.todo-bridge button:hover,.todo-edit-links button:hover {background:var(--td-accent-soft,#e7f4f0)}
.todo-bridge button:disabled,.todo-edit-links button:disabled {opacity:.48;cursor:default}
.todo-item-date {color:var(--td-accent,#0f766e);font-size:12px;margin-right:6px;font-weight:600}
.todo-mode-toolbar { flex-wrap:wrap }

.todo-overlay-host { display: contents; }
.todo-mode-toolbar { display: flex; min-height: 56px; flex-shrink: 0; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 20px; border-block: 1px solid #e2e8f0; background: #fff; }
.todo-mode-options { display: flex; gap: 4px; padding: 2px; border-radius: 12px; background: #f1f5f9; }
.todo-mode-options button { display: flex; min-height: 44px; align-items: center; justify-content: center; gap: 6px; padding: 0 12px; border: 0; border-radius: 9px; color: #475569; background: transparent; font-size: 13px; font-weight: 600; }
.todo-mode-options button[aria-pressed="true"] { color: #0f766e; background: #fff; box-shadow: 0 1px 4px #0f172a12; }
.todo-mode-options button:disabled { opacity: .65; cursor: default; }
.todo-preference-status { flex: 0 0 68px; min-height: 44px; font-size: 12px; color: #526174; border: 0; background: transparent; }
.todo-preference-status:enabled { color: #b42318; text-decoration: underline; }
.todo-desktop-board { display: flex; min-width: 0; min-height: 0; flex: 1; flex-direction: column; gap: 12px; }
.todo-unclassified { flex: 0 0 150px; }
:global(html.dark .todo-page .todo-mode-toolbar) { background: #101c2d; border-color: #34445a; }
:global(html.dark .todo-page .todo-mode-options) { background: #1e293b; }
:global(html.dark .todo-page .todo-mode-options button) { color: #b4c4d8; }
:global(html.dark .todo-page .todo-mode-options button[aria-pressed="true"]) { color: #5eead4; background: #193b38; }
:global(html.dark .todo-page .todo-preference-status) { color: #b4c4d8; }
:global(html.dark .todo-page .todo-preference-status:enabled) { color: #fda4af; }
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .todo-mode-toolbar { padding-inline: 8px; }
  .todo-mobile > .todo-task-list { margin-top: 8px; }
  .todo-unclassified { flex-basis: 132px; margin-bottom: 8px; }
}

/* 高亮描边向内绘制，避免被待办列表滚动容器裁切，同时保持卡片尺寸不变。 */
.is-notification-target {
  outline: 2px solid #6366f1;
  outline-offset: -2px;
}
/* 移动端快捷添加 FAB：右下角悬浮，避开安全区，保存弹层打开时隐藏。 */
.todo-quick-fab {
  position: fixed;
  right: calc(1rem + env(safe-area-inset-right));
  bottom: calc(1.25rem + env(safe-area-inset-bottom));
  z-index: 40;
  display: grid;
  width: 54px;
  height: 54px;
  place-items: center;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(145deg, #6366f1, #4f46e5);
  color: #fff;
  box-shadow: 0 10px 26px rgba(79, 70, 229, 0.38);
  cursor: pointer;
  transition: transform 160ms ease, box-shadow 160ms ease;
}

.todo-quick-fab:active {
  transform: scale(0.92);
  box-shadow: 0 6px 16px rgba(79, 70, 229, 0.32);
}

.todo-page {
  --todo-mobile-page-bg: #f5f2e9;
  --todo-mobile-paper-bg: #fffefb;
  --todo-mobile-raised-bg: #fafaf9;
  --todo-mobile-pressed-bg: #f5f5f4;
  --todo-mobile-ink: #292524;
  --todo-mobile-ink-soft: #44403c;
  --todo-mobile-muted: #78716c;
  --todo-mobile-border: #d6d3d1;
  --todo-mobile-border-strong: #44403c;
  --todo-mobile-row-border: #e7e5e4;
  --todo-mobile-selected-bg: #3f3f46;
  --todo-mobile-selected-ink: #ffffff;
  --todo-mobile-shadow: rgba(68, 64, 60, 0.12);
  --todo-mobile-scroll-thumb: rgba(120, 113, 108, 0.32);
  color-scheme: light;
  -webkit-tap-highlight-color: transparent;
}

:global(html.dark .todo-page) {
  --todo-mobile-page-bg: #0c0a09;
  --todo-mobile-paper-bg: #1c1917;
  --todo-mobile-raised-bg: #292524;
  --todo-mobile-pressed-bg: #44403c;
  --todo-mobile-ink: #fafaf9;
  --todo-mobile-ink-soft: #e7e5e4;
  --todo-mobile-muted: #a8a29e;
  --todo-mobile-border: #44403c;
  --todo-mobile-border-strong: #78716c;
  --todo-mobile-row-border: #44403c;
  --todo-mobile-selected-bg: #e7e5e4;
  --todo-mobile-selected-ink: #1c1917;
  --todo-mobile-shadow: rgba(0, 0, 0, 0.34);
  --todo-mobile-scroll-thumb: rgba(168, 162, 158, 0.38);
  color-scheme: dark;
}

.todo-page button,
.todo-page textarea,
.todo-page input {
  touch-action: manipulation;
}

/* 双端容器由组件自身兜底控制，避免工具类缺失或加载顺序变化时 PC 误显示移动端布局。 */
.todo-desktop-only {
  display: none !important;
}

@media (min-width: 821px) {
  .todo-quick-fab { display: none; }
  .todo-mobile-only {
    display: none !important;
  }

  .todo-desktop-only {
    display: flex !important;
  }
}

@media (max-width: 820px) {
  .todo-desktop-only {
    display: none !important;
  }

  .todo-page {
    background: var(--todo-mobile-page-bg) !important;
  }

  .todo-mobile-header {
    display: flex !important;
    flex-wrap: nowrap;
    align-items: center;
    gap: 4px;
    padding: 2px 6px 0;
    border-bottom: 0;
    background: transparent;
  }

  .todo-mobile {
    display: flex !important;
  }

  .todo-mobile-sheet {
    max-height: calc(100% - max(12px, env(safe-area-inset-top)));
    overflow-y: auto;
    scroll-padding-bottom: calc(16px + env(safe-area-inset-bottom));
    -webkit-overflow-scrolling: touch;
  }

  .todo-mobile-sheet input,
  .todo-mobile-quadrant-body input {
    font-size: 16px !important;
  }
}

@media (max-width: 479.98px) {
  .todo-mobile-header {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px;
    padding: 5px 8px;
  }
}

/* 大屏 iPhone 横屏的 CSS 视口约为 932×430，仍应使用触控友好的移动工作台。 */
@media (min-width: 768px) and (max-width: 960px) and (max-height: 500px) and (orientation: landscape) and (hover: none) and (pointer: coarse) {
  .todo-page {
    background: var(--todo-mobile-page-bg) !important;
  }

  .todo-mobile-only {
    display: flex !important;
  }

  .todo-desktop-only {
    display: none !important;
  }

  .todo-mobile-header {
    display: flex !important;
    flex-wrap: nowrap;
    align-items: center;
    gap: 4px;
    padding-right: max(8px, env(safe-area-inset-right));
    padding-left: max(8px, env(safe-area-inset-left));
    border-bottom: 0;
    background: transparent;
  }

  .todo-mobile-quadrants {
    gap: 12px !important;
  }

  .todo-mobile-quadrants > article {
    margin-top: 0 !important;
  }

  .todo-mobile-sheet-backdrop {
    align-items: center !important;
    padding: max(10px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(10px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left)) !important;
  }

  .todo-mobile-sheet {
    max-width: 560px !important;
    max-height: calc(100% - max(20px, env(safe-area-inset-top)) - max(20px, env(safe-area-inset-bottom)));
    overflow-y: auto;
    border-radius: 16px !important;
    padding: 16px !important;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
  }

  .todo-mobile-sheet input,
  .todo-mobile-quadrant-body input {
    font-size: 16px !important;
  }
}

/* 2796×1290（约 430×932 CSS px）大屏 iPhone 的 Safari 竖屏专项留白。 */
@supports (-webkit-touch-callout: none) {
  @media (min-width: 420px) and (max-width: 440px) and (min-height: 850px) and (orientation: portrait) {
    .todo-mobile-header {
      padding-right: max(16px, env(safe-area-inset-right));
      padding-left: max(16px, env(safe-area-inset-left));
    }
  }
}

.todo-page button:not(:disabled) {
  cursor: pointer;
}

.todo-edit-schedule-fields {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
  gap: 10px;
}

.todo-edit-schedule-field {
  display: grid;
  min-width: 0;
  gap: 5px;
  color: var(--todo-mobile-ink-soft);
  font-size: 12px;
  font-weight: 600;
}

.todo-edit-schedule-field small {
  margin-left: 3px;
  color: var(--todo-mobile-muted);
  font-size: 11px;
  font-weight: 400;
}

.todo-edit-schedule-field input {
  width: 100%;
  min-width: 0;
  height: 44px;
  padding: 0 8px;
  border: 1px solid var(--todo-mobile-border);
  border-radius: 10px;
  color: var(--todo-mobile-ink);
  background: var(--todo-mobile-paper-bg);
  font-size: 16px;
  font-weight: 400;
  color-scheme: light;
}

.todo-edit-schedule-note {
  display: flex;
  min-height: 28px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--todo-mobile-muted);
  font-size: 11px;
}

.todo-edit-schedule-note button {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  gap: 4px;
  padding: 0 4px;
  border-radius: 8px;
  font-size: 12px;
}

.todo-edit-schedule-note button:active {
  background: var(--todo-mobile-pressed-bg);
}

:global(html.dark .todo-edit-schedule-field input) {
  color-scheme: dark;
}

.todo-edit-header-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
}

.todo-edit-header-button {
  display: inline-flex;
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: 12px;
  transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease, opacity 160ms ease;
}

.todo-edit-header-button.is-delete {
  margin-right: 4px;
  border-color: #fecdd3;
  background: #fff1f2;
  color: #e11d48;
}

.todo-edit-header-button.is-cancel {
  border-color: #e2e8f0;
  background: #f8fafc;
  color: #475569;
}

.todo-edit-header-button.is-save {
  border-color: #4f46e5;
  background: #4f46e5;
  color: #ffffff;
}

.todo-edit-header-button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.todo-edit-header-button:not(:disabled):active {
  transform: translateY(1px);
}

html.dark .todo-edit-header-button.is-delete {
  border-color: #881337;
  background: rgba(76, 5, 25, 0.7);
  color: #fda4af;
}

html.dark .todo-edit-header-button.is-cancel {
  border-color: #475569;
  background: #1e293b;
  color: #cbd5e1;
}

.todo-edit-actions {
  display: none !important;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

@media (min-width: 821px) {
  .todo-edit-actions {
    display: grid !important;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 768px) and (max-width: 960px) and (max-height: 500px) and (orientation: landscape) and (hover: none) and (pointer: coarse) {
  .todo-edit-actions {
    display: none !important;
  }
}

.todo-page button:focus-visible,
.todo-page input:focus-visible,
.todo-page textarea:focus-visible {
  outline: 2px solid #6366f1;
  outline-offset: 2px;
}

.todo-page .todo-edit-trigger.todo-silent-restored-focus:focus,
.todo-page .todo-edit-trigger.todo-silent-restored-focus:focus-visible {
  outline: none;
  outline-offset: 0;
  background: transparent;
  box-shadow: none;
}

.todo-mobile-header,
.todo-mobile {
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

.todo-mobile-carryover-toast {
  position: fixed;
  bottom: calc(18px + env(safe-area-inset-bottom));
  left: 50%;
  z-index: 45;
  display: flex;
  width: max-content;
  max-width: calc(100vw - 32px);
  min-height: 42px;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  color: #475569;
  background: rgba(255, 255, 255, 0.97);
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.18);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
  pointer-events: none;
  transform: translateX(-50%);
}

.todo-mobile-carryover-toast.is-success {
  border-color: #a7f3d0;
  color: #047857;
  background: rgba(236, 253, 245, 0.98);
}

.todo-mobile-carryover-toast.is-info {
  border-color: #c7d2fe;
  color: #4338ca;
  background: rgba(238, 242, 255, 0.98);
}

.todo-mobile-carryover-toast.is-error {
  border-color: #fecdd3;
  color: #be123c;
  background: rgba(255, 241, 242, 0.98);
}

.todo-collaboration-toast {
  position: fixed;
  bottom: calc(72px + env(safe-area-inset-bottom));
  left: 50%;
  z-index: 44;
  width: max-content;
  max-width: calc(100vw - 32px);
  min-height: 42px;
  padding: 10px 13px;
  border: 1px solid #c7d2fe;
  border-radius: 12px;
  color: #4338ca;
  background: rgba(238, 242, 255, 0.98);
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.18);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
  pointer-events: none;
  transform: translateX(-50%);
}

.todo-collaboration-toast.is-success {
  border-color: #a7f3d0;
  color: #047857;
  background: rgba(236, 253, 245, 0.98);
}

.todo-collaboration-toast.is-error {
  border-color: #fecdd3;
  color: #be123c;
  background: rgba(255, 241, 242, 0.98);
}

@media (min-width: 821px) {
  .todo-collaboration-toast {
    right: 20px;
    bottom: 20px;
    left: auto;
    max-width: min(420px, calc(100vw - 40px));
    transform: none;
  }
}

.mobile-icon-button {
  display: inline-flex;
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  color: var(--todo-mobile-muted);
  transition: color 180ms ease, background-color 180ms ease, opacity 180ms ease;
}

.mobile-header-tools {
  display: grid;
  grid-template-columns: repeat(6, var(--todo-header-action-width, 44px));
  align-items: center;
}

.todo-desktop-header {
  flex-wrap: wrap;
}

.todo-desktop-overview {
  flex: 1 1 260px;
}

.todo-desktop-header-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  max-width: 100%;
}

.todo-force-refresh-button {
  display: inline-flex;
  height: 36px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 11px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  color: #64748b;
  background: #ffffff;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  transition: color 160ms ease, background-color 160ms ease, border-color 160ms ease;
}

.todo-force-refresh-button:hover:not(:disabled) {
  border-color: #c7d2fe;
  color: #4338ca;
  background: #eef2ff;
}

.todo-force-refresh-button:disabled {
  opacity: 0.55;
  cursor: wait;
}

:global(html.dark .todo-force-refresh-button) {
  border-color: #334155;
  color: #94a3b8;
  background: #0f172a;
}

:global(html.dark .todo-force-refresh-button:hover:not(:disabled)) {
  border-color: #4338ca;
  color: #c7d2fe;
  background: #1e1b4b;
}

.mobile-date-toggle {
  min-height: 58px;
  border-radius: 8px;
  padding: 2px;
  color: var(--todo-mobile-ink);
  transition: background-color 180ms ease;
}

.mobile-date-toggle:active {
  background: var(--todo-mobile-pressed-bg);
}

.mobile-date-calendar-mark {
  display: inline-flex;
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--todo-mobile-border-strong);
  border-radius: 9999px;
  color: var(--todo-mobile-ink-soft);
  background: var(--todo-mobile-raised-bg);
}

.mobile-date-year,
.mobile-date-day {
  display: block;
  color: var(--todo-mobile-ink);
  font-family: inherit;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
  white-space: nowrap;
}

.mobile-date-year {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.mobile-date-day {
  margin-top: 1px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.mobile-date-summary {
  display: block;
  max-width: 100%;
  margin-top: 2px;
  overflow: hidden;
  color: var(--todo-mobile-muted);
  font-size: 10px;
  font-weight: 500;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-date-chevron {
  color: var(--todo-mobile-muted);
}

.mobile-header-action,
.mobile-header-today {
  display: inline-flex;
  width: var(--todo-header-action-width, 44px);
  height: 44px;
  flex: 0 0 var(--todo-header-action-width, 44px);
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 12px;
  color: var(--todo-mobile-ink-soft);
  transition: opacity 180ms ease;
}

.mobile-header-control {
  display: inline-flex;
  width: 32px;
  height: 32px;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--todo-mobile-border);
  border-radius: 10px;
  color: var(--todo-mobile-ink-soft);
  background: var(--todo-mobile-raised-bg);
  transition: color 180ms ease, background-color 180ms ease, border-color 180ms ease;
}

.mobile-header-control.is-page-reload {
  border-color: #bfdbfe;
  color: #1d4ed8;
  background: #eff6ff;
}

.mobile-header-control.is-today {
  width: 32px;
  color: #4338ca;
}

.mobile-date-summary-compact {
  display: none;
}

@media (max-width: 479.98px) {
  .mobile-date-toggle {
    min-height: 44px;
    padding: 2px 0;
  }

  .mobile-date-heading {
    gap: 4px;
  }

  .mobile-date-calendar-mark,
  .mobile-date-year,
  .mobile-date-summary-full {
    display: none;
  }

  .mobile-date-day {
    margin-top: 0;
    font-size: 15px;
  }

  .mobile-date-chevron {
    width: 12px;
    height: 12px;
  }

  .mobile-date-summary-compact {
    display: block;
    margin-top: 3px;
  }
}

@media (max-width: 374.98px) {
  .todo-mobile-header {
    --todo-header-action-width: 40px;
  }
}

@media (max-width: 339.98px) {
  .todo-mobile-header {
    --todo-header-action-width: 36px;
  }
}

.mobile-header-action:active .mobile-header-control,
.mobile-header-today:active .mobile-header-control {
  border-color: var(--todo-mobile-border-strong);
  background: var(--todo-mobile-pressed-bg);
}

.mobile-icon-button:disabled,
.mobile-header-action:disabled,
.desktop-refresh-button:disabled {
  cursor: wait;
  opacity: 0.55;
}

.mobile-icon-button:active {
  color: #4f46e5;
  background: #eef2ff;
}

.desktop-icon-button {
  display: inline-flex;
  width: 32px;
  height: 32px;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  color: #64748b;
  transition: color 180ms ease, background-color 180ms ease;
}

.desktop-refresh-button {
  display: inline-flex;
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  align-items: center;
  justify-content: center;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  color: #64748b;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
  transition: color 180ms ease, background-color 180ms ease, border-color 180ms ease, opacity 180ms ease;
}

.desktop-page-switch-button {
  display: inline-flex;
  height: 36px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  color: #475569;
  background: #ffffff;
  padding: 0 11px;
  font-size: 12px;
  font-weight: 700;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
  transition: color 180ms ease, background-color 180ms ease, border-color 180ms ease;
}

.desktop-page-switch-button:hover {
  border-color: #99f6e4;
  color: #0f766e;
  background: #f0fdfa;
}

:global(html.dark .desktop-page-switch-button) {
  border-color: #475569;
  color: #cbd5e1;
  background: #0f172a;
}

:global(html.dark .desktop-page-switch-button:hover) {
  border-color: #2dd4bf;
  color: #99f6e4;
  background: #134e4a;
}

@media (min-width: 821px) and (max-width: 1180px) {
  .desktop-page-switch-button {
    width: 36px;
    padding: 0;
  }

  .desktop-page-switch-button span {
    display: none;
  }
}

.desktop-refresh-button:hover:not(:disabled) {
  border-color: #c7d2fe;
  color: #4338ca;
  background: #eef2ff;
}

.desktop-icon-button:hover {
  color: #4338ca;
  background: #eef2ff;
}

.todo-mobile {
  flex-direction: column;
  overflow: hidden;
  overflow: clip;
  overscroll-behavior: none;
  color: var(--todo-mobile-ink);
}

.todo-mobile-calendar-card {
  position: relative;
  overflow: visible;
  padding: 8px 4px;
  border: 1px solid var(--todo-mobile-border);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.82);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  backdrop-filter: blur(20px) saturate(180%);
  box-shadow: 0 3px 12px color-mix(in srgb, var(--todo-mobile-shadow) 36%, transparent);
}

.todo-mobile-week {
  position: relative;
  overflow: visible;
  gap: 4px;
  padding: 4px 2px;
  touch-action: pan-y pinch-zoom;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.todo-mobile-week-day {
  position: relative;
  height: 52px;
  padding: 4px 1px 6px;
  border: 1px solid transparent;
  border-radius: 12px;
  background: var(--todo-mobile-raised-bg);
  color: var(--todo-mobile-ink-soft);
  will-change: transform;
  transform-origin: center center;
  touch-action: pan-y pinch-zoom;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.todo-mobile-week.is-touch-interacting .todo-mobile-week-day {
  transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease;
}

.todo-mobile-week:not(.is-touch-interacting) .todo-mobile-week-day {
  transition: transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1), background-color 160ms ease, border-color 160ms ease, color 160ms ease, box-shadow 220ms ease;
}

.todo-mobile-week-day.is-touch-focused {
  border-color: #0f766e !important;
  box-shadow: 0 8px 20px -2px rgba(15, 118, 110, 0.36), 0 3px 6px rgba(0, 0, 0, 0.08);
  z-index: 25 !important;
}

.todo-mobile-week-day:active { opacity: .8; }
.todo-mobile-week-day:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; }

.todo-mobile-week-label {
  color: var(--todo-mobile-muted);
  font-size: 10px;
  font-weight: 600;
  line-height: 14px;
}

.todo-mobile-week-number {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 24px;
  margin-top: 1px;
  color: inherit;
  font-size: 17px;
  font-weight: 700;
  line-height: 24px;
  font-variant-numeric: tabular-nums;
}

.todo-mobile-week-day.is-weekend { background: #faf4ec; }
.todo-mobile-week-day.is-weekend .todo-mobile-week-label { color: #9a5b28; }
.todo-mobile-week-day.is-today:not(.is-selected) { border-color: #99d5cc; background: #edf8f5; color: #0f766e; }
.todo-mobile-week-day.is-today:not(.is-selected) .todo-mobile-week-label { color: #0f766e; }
.todo-mobile-week-day.is-selected { background: #0f766e; border-color: #0f766e; color: #fff; }
.todo-mobile-week-day.is-selected .todo-mobile-week-label { color: #e0f8f2; }
.todo-mobile-week-day.has-pending::after {
  content: "";
  position: absolute;
  bottom: 4px;
  left: calc(50% - 2px);
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #0f766e;
  pointer-events: none;
}
.todo-mobile-week-day.is-selected.has-pending::after { background: #ccfbf1; }

.todo-mobile-board-title {
  display: flex;
  min-height: 34px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 2px 4px;
}

.todo-mobile-quadrants > article:nth-child(4) .todo-mobile-quadrant-body {
  padding-bottom: 42px;
}

.mobile-header-control.is-list-active {
  background: #6366f1 !important;
  color: #ffffff !important;
  border-color: #6366f1 !important;
}

.todo-mobile-quadrants {
  display: grid;
  min-height: 0;
  flex: 1 1 0;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding-top: 3px;
}

.todo-carryover-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(99, 102, 241, 0.08);
  color: #6366f1;
  font-size: 10px;
  font-weight: 600;
}
html.dark .todo-carryover-chip {
  background: rgba(99, 102, 241, 0.2);
  color: #a5b4fc;
}

.todo-mobile-quadrant-card {
  --quadrant-accent: #d6a931;
  position: relative;
  overflow: visible;
  border: 1.5px solid var(--todo-mobile-border-strong);
  border-radius: 10px;
  color: var(--todo-mobile-ink);
  background: var(--todo-mobile-paper-bg);
  box-shadow: 0 2px 0 var(--todo-mobile-shadow);
}

.todo-mobile-quadrant-card.is-amber {
  --quadrant-accent: #e5bd52;
}

.todo-mobile-quadrant-card.is-red {
  --quadrant-accent: #ef8e95;
}

.todo-mobile-quadrant-card.is-emerald {
  --quadrant-accent: #8fc9b0;
}

.todo-mobile-quadrant-card.is-blue {
  --quadrant-accent: #9aaaf0;
}

.todo-mobile-paperclips {
  position: absolute;
  top: -7px;
  left: 8px;
  z-index: 2;
  display: flex;
  gap: 2px;
  color: var(--todo-mobile-ink-soft);
  pointer-events: none;
}

.todo-mobile-paperclips :nth-child(2) {
  transform: rotate(5deg);
}

.todo-mobile-paperclips :nth-child(3) {
  transform: rotate(-4deg);
}

.todo-mobile-quadrant-header {
  display: flex;
  min-height: 45px;
  flex: 0 0 45px;
  align-items: center;
  justify-content: space-between;
  gap: 2px;
  padding: 8px 2px 2px 10px;
}

.todo-mobile-quadrant-icon {
  display: inline-flex;
  width: 25px;
  height: 25px;
  flex: 0 0 25px;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
}

.todo-mobile-quadrant-rule {
  height: 2px;
  flex: 0 0 2px;
  margin: 0 9px;
  border-radius: 9999px;
  background: var(--quadrant-accent);
}

.todo-mobile-quadrant-body {
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--todo-mobile-scroll-thumb) transparent;
  -webkit-overflow-scrolling: touch;
}

.todo-empty-hint {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 56px;
  margin: 0;
  padding: 12px 8px;
  color: #78716c;
  font-size: 12px;
  text-align: center;
  line-height: 1.8;
}
.todo-empty-copy > span { display: block; white-space: nowrap; }
.todo-empty-hint::before,
.todo-empty-hint::after {
  content: "";
  width: 16px;
  height: 1px;
  background: currentColor;
  opacity: .25;
}
:global(html.dark .todo-empty-hint) { color: #9ca3af; }

.todo-mobile-paper-row {
  border-bottom: 1px dashed var(--todo-mobile-row-border);
  background: transparent;
}

.todo-mobile-paper-check {
  display: inline-flex;
  width: 20px;
  height: 20px;
  align-items: center;
  justify-content: center;
  border: 2px solid var(--quadrant-accent);
  border-radius: 9999px;
  background: var(--todo-mobile-paper-bg);
  transition: border-color 180ms ease, background-color 180ms ease;
}

.todo-mobile-paper-check.is-completed {
  border-color: var(--quadrant-accent);
  background: var(--quadrant-accent);
}

/* 提醒时间小标签：默认靛蓝，已发送降为灰色，取消后删除线弱化。 */
.todo-reminder-chip {
  display: inline-flex;
  width: fit-content;
  align-items: center;
  gap: 3px;
  margin-top: 2px;
  border-radius: 6px;
  padding: 1px 6px;
  background: rgba(99, 102, 241, 0.1);
  color: #4f46e5;
  font-size: 10px;
  font-weight: 650;
  line-height: 16px;
}

.todo-reminder-chip.is-sent {
  background: rgba(100, 116, 139, 0.12);
  color: #64748b;
}

.todo-reminder-chip.is-canceled {
  background: rgba(100, 116, 139, 0.1);
  color: #94a3b8;
  text-decoration: line-through;
}

html.dark .todo-reminder-chip {
  background: rgba(99, 102, 241, 0.18);
  color: #a5b4fc;
}

html.dark .todo-reminder-chip.is-sent {
  background: rgba(148, 163, 184, 0.14);
  color: #94a3b8;
}

.todo-mobile-paper-content {
  position: relative;
  display: -webkit-box;
  overflow: hidden;
  color: var(--todo-mobile-ink-soft);
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  transition: color 240ms cubic-bezier(0.16, 1, 0.3, 1), opacity 240ms ease;
}

.todo-mobile-paper-content::after {
  content: "";
  position: absolute;
  left: 0;
  top: 50%;
  width: 100%;
  height: 1.5px;
  background-color: currentColor;
  border-radius: 999px;
  transform: scaleX(0);
  transform-origin: left center;
  transition: transform 280ms cubic-bezier(0.16, 1, 0.3, 1);
  pointer-events: none;
  opacity: 0.85;
}

.todo-mobile-paper-content.is-completed {
  color: var(--todo-mobile-muted);
}

.todo-mobile-paper-content.is-completed::after {
  transform: scaleX(1);
}

.todo-mobile-quadrant-card.is-creating {
  min-height: 0;
  grid-column: auto;
}

.todo-mobile-quadrant-card.is-creating .todo-mobile-quadrant-body {
  flex: 1 1 auto;
  overflow-y: auto;
}

.todo-mobile-quadrant-card.is-creating :deep(.inline-create-mobile) {
  border: 0;
  padding: 6px 0 0;
  background: transparent;
  box-shadow: none;
}

.todo-mobile-quadrant-body::-webkit-scrollbar {
  width: 3px;
}

.todo-mobile-quadrant-body::-webkit-scrollbar-thumb {
  border-radius: 9999px;
  background: var(--todo-mobile-scroll-thumb);
}

.todo-scrollbar {
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.45) transparent;
}

.todo-scrollbar::-webkit-scrollbar {
  width: 5px;
}

.todo-scrollbar::-webkit-scrollbar-thumb {
  border-radius: 9999px;
  background: rgba(148, 163, 184, 0.45);
}

/* 月历沿用全局节假日语义，尺寸和选中态在待办页独立控制。 */
button.calendar-day {
  position: relative;
  border: 0;
  padding: 0;
  font: inherit;
  cursor: pointer;
  transition: color 180ms ease, background-color 180ms ease, box-shadow 180ms ease;
}

button.calendar-day:disabled {
  cursor: default;
}

.mobile-month-calendar .calendar-grid {
  gap: 4px;
}

.mobile-month-calendar .calendar-day {
  min-height: 46px;
  border-radius: 10px;
}

.mobile-month-calendar .calendar-lunar {
  max-width: 100%;
  overflow: hidden;
  font-size: 8px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-month-calendar .calendar-weekdays {
  color: var(--todo-mobile-muted);
}

.mobile-month-calendar .calendar-day {
  color: var(--todo-mobile-ink-soft);
}

.mobile-month-calendar .calendar-day:not(.is-blank):not(.is-selected):not(.is-today):not(.is-weekend):not(.is-holiday):not(.is-workday-override) {
  background: var(--todo-mobile-raised-bg);
}

.mobile-month-calendar .calendar-day:not(.is-selected):not(.is-today) .calendar-lunar:not(.is-holiday-label):not(.is-workday-label) {
  color: var(--todo-mobile-muted);
}

.todo-desktop-calendar .calendar-grid {
  gap: 6px;
}

.todo-desktop-calendar .calendar-day {
  min-height: 48px;
  border-radius: 11px;
}

.calendar-day.is-selected:not(.is-blank) {
  background: #4f46e5;
  color: #ffffff;
  box-shadow: 0 7px 18px rgba(79, 70, 229, 0.28), inset 0 0 0 2px rgba(255, 255, 255, 0.86);
}

.calendar-day.is-selected:not(.is-blank) .calendar-lunar {
  color: rgba(255, 255, 255, 0.88);
}

:global(html.dark .mobile-icon-button:active),
:global(html.dark .desktop-icon-button:hover) {
  color: #c7d2fe;
  background: rgba(49, 46, 129, 0.5);
}

:global(html.dark .todo-mobile-header),
:global(html.dark .todo-mobile-calendar-card) {
  border-color: var(--todo-mobile-border);
  background: var(--todo-mobile-paper-bg);
}

:global(html.dark .todo-mobile-carryover-toast) {
  border-color: #475569;
  color: #cbd5e1;
  background: rgba(15, 23, 42, 0.97);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
}

:global(html.dark .todo-mobile-carryover-toast.is-success) {
  border-color: #065f46;
  color: #a7f3d0;
  background: rgba(6, 78, 59, 0.96);
}

:global(html.dark .todo-mobile-carryover-toast.is-info) {
  border-color: #4338ca;
  color: #c7d2fe;
  background: rgba(49, 46, 129, 0.96);
}

:global(html.dark .todo-mobile-carryover-toast.is-error) {
  border-color: #9f1239;
  color: #fecdd3;
  background: rgba(76, 5, 25, 0.96);
}

:global(html.dark .todo-collaboration-toast) {
  border-color: #4338ca;
  color: #c7d2fe;
  background: rgba(49, 46, 129, 0.96);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
}

:global(html.dark .todo-collaboration-toast.is-success) {
  border-color: #065f46;
  color: #a7f3d0;
  background: rgba(6, 78, 59, 0.96);
}

:global(html.dark .todo-collaboration-toast.is-error) {
  border-color: #9f1239;
  color: #fecdd3;
  background: rgba(76, 5, 25, 0.96);
}

:global(html.dark .mobile-date-calendar-mark),
:global(html.dark .mobile-header-control) {
  border-color: var(--todo-mobile-border-strong);
  color: var(--todo-mobile-ink);
  background: var(--todo-mobile-raised-bg);
}

:global(html.dark .mobile-header-control.is-today) {
  color: #a5b4fc;
}

:global(html.dark .mobile-header-control.is-page-reload) {
  border-color: #1e3a8a;
  color: #93c5fd;
  background: #172554;
}

:global(html.dark .mobile-header-action:active .mobile-header-control),
:global(html.dark .mobile-header-today:active .mobile-header-control) {
  border-color: var(--todo-mobile-border-strong);
  color: #e0e7ff;
  background: var(--todo-mobile-pressed-bg);
}

:global(html.dark .mobile-date-year),
:global(html.dark .mobile-date-day) {
  color: var(--todo-mobile-ink);
}

:global(html.dark .mobile-date-summary) {
  color: var(--todo-mobile-muted);
}

:global(html.dark .mobile-date-toggle:active) {
  background: var(--todo-mobile-raised-bg);
}

:global(html.dark .todo-mobile-week-day) { color: #e7e5e4; background: #292524; }
:global(html.dark .todo-mobile-week-label) { color: #c1bbb6; }
:global(html.dark .todo-mobile-week-day.is-weekend) { background: #322923; }
:global(html.dark .todo-mobile-week-day.is-weekend .todo-mobile-week-label) { color: #e9b98d; }
:global(html.dark .todo-mobile-week-day.is-today:not(.is-selected)) { background: #173b36; border-color: #407d70; color: #99f6e4; }
:global(html.dark .todo-mobile-week-day.is-today:not(.is-selected) .todo-mobile-week-label) { color: #99f6e4; }
:global(html.dark .todo-mobile-week-day.is-selected) { background: #99e4d4; border-color: #99e4d4; color: #123d36; }
:global(html.dark .todo-mobile-week-day.is-selected .todo-mobile-week-label) { color: #235b50; }
:global(html.dark .todo-mobile-week-day.has-pending::after) { background: #5eead4; }
:global(html.dark .todo-mobile-week-day.is-selected.has-pending::after) { background: #235b50; }
:global(html.dark .todo-mobile-week-day:focus-visible) { outline-color: #5eead4; }
:global(html.dark .todo-mobile-week-day.is-touch-focused) {
  border-color: #5eead4 !important;
  box-shadow: 0 10px 24px rgba(94, 234, 212, 0.35), 0 2px 8px rgba(0, 0, 0, 0.4);
}

:global(html.dark .todo-mobile-quadrant-card) {
  border-color: var(--todo-mobile-border-strong);
  color: var(--todo-mobile-ink);
  background: var(--todo-mobile-paper-bg);
  box-shadow: 0 2px 0 var(--todo-mobile-shadow);
}

:global(html.dark .todo-mobile-paperclips) {
  color: var(--todo-mobile-ink-soft);
}

:global(html.dark .todo-mobile-paper-row) {
  border-color: var(--todo-mobile-row-border);
}

:global(html.dark .todo-mobile-paper-check) {
  background: var(--todo-mobile-paper-bg);
}

:global(html.dark .todo-mobile-paper-check.is-completed) {
  background: var(--quadrant-accent);
}

:global(html.dark .todo-mobile-paper-content) {
  color: var(--todo-mobile-ink-soft);
}

:global(html.dark .todo-mobile-paper-content.is-completed) {
  color: var(--todo-mobile-muted);
}

:global(html.dark .todo-mobile-quadrant-card.is-amber) {
  --quadrant-accent: #f5c451;
}

:global(html.dark .todo-mobile-quadrant-card.is-red) {
  --quadrant-accent: #fb8792;
}

:global(html.dark .todo-mobile-quadrant-card.is-emerald) {
  --quadrant-accent: #6ee7b7;
}

:global(html.dark .todo-mobile-quadrant-card.is-blue) {
  --quadrant-accent: #93a7ff;
}

:global(html.dark .desktop-refresh-button) {
  border-color: #334155;
  color: #94a3b8;
  background: #0f172a;
}

:global(html.dark .desktop-refresh-button:hover:not(:disabled)) {
  border-color: #4338ca;
  color: #c7d2fe;
  background: rgba(49, 46, 129, 0.5);
}

:global(html.dark .calendar-day.is-selected:not(.is-blank)) {
  background: #6366f1;
  color: #ffffff;
  box-shadow: 0 7px 18px rgba(49, 46, 129, 0.45), inset 0 0 0 2px rgba(255, 255, 255, 0.72);
}

@media (prefers-reduced-motion: reduce) {
  .todo-page *,
  .todo-page *::before,
  .todo-page *::after {
    scroll-behavior: auto !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}

.todo-centered-backdrop {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(10px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right))
    max(10px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  overflow: hidden;
  overscroll-behavior: contain;
}
.todo-unclassified-dialog,
.todo-quick-dialog {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 420px;
  min-height: 0;
  max-height: 100%;
  padding: 14px;
  overflow: hidden;
  border-radius: 16px;
}
.todo-quick-backdrop { container-type: size; }
.todo-quick-fields { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.todo-quick-fields #todo-quick-content:focus-visible { outline: 2px solid var(--td-accent); outline-offset: -2px; }
.todo-quick-actions { display: flex; flex-shrink: 0; justify-content: flex-end; gap: 10px; margin-top: 16px; }
.todo-quick-cancel { display: none; }
.todo-quick-desktop-label { display: block; }
.todo-quick-title-mobile { display: none; }
@media (min-width: 821px) {
  .todo-quick-backdrop { padding: 24px; }
  .todo-quick-desktop-label { display: block; }
  .todo-quick-actions { padding-top: 16px; border-top: 1px solid #e2e8f0; }
  .todo-quick-cancel { display: inline-flex; align-items: center; justify-content: center; min-width: 88px; }
  .todo-quick-save { width: auto; min-width: 96px; }
  .todo-quick-dialog .todo-edit-schedule-field input { border-color: #e2e8f0; background: #fff; color: #1e293b; }
  :global(html.dark .todo-quick-dialog), :global(html.dark .todo-quick-actions) { border-color: #334155; }
  :global(html.dark .todo-quick-dialog .todo-edit-schedule-field input) { border-color: #334155; background: #020617; color: #f1f5f9; }
}
@media (min-width: 821px) and (max-width: 960px) and (max-height: 500px) and (orientation: landscape) and (hover: none) and (pointer: coarse) {
  .todo-quick-fab { display: grid; }
  .todo-quick-backdrop { padding: 10px max(12px, env(safe-area-inset-right)) 10px max(12px, env(safe-area-inset-left)); }
  .todo-quick-cancel { display: none; }
  .todo-quick-title-desktop { display: none; }
  .todo-quick-title-mobile { display: block; }
  .todo-quick-actions { padding-top: 0; border-top: 0; }
  .todo-quick-save { width: 100%; }
}
@container (max-height: 280px) {
  .todo-quick-dialog { padding-block: 8px; }
  .todo-quick-header { margin-bottom: 4px; }
  .todo-quick-intro { display: none; }
  .todo-quick-actions { margin-top: 8px; }
}

/* --- iOS Safari 专属原生质感与动效 (Swipe, Island Toast, Rings & Glassmorphism) --- */
.todo-mobile-swipe-cell {
  position: relative;
  overflow: hidden;
  border-radius: 8px;
  user-select: none;
  -webkit-user-select: none;
}

.todo-mobile-paper-row,
.todo-mobile-list-row {
  position: relative;
  z-index: 2;
  background-color: var(--todo-mobile-paper-bg, #ffffff);
  touch-action: pan-y pinch-zoom;
  will-change: transform;
  -webkit-transform-style: preserve-3d;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}

.todo-swipe-backdrop-left,
.todo-swipe-backdrop-right {
  z-index: 1;
}

:global(html.dark .todo-mobile-paper-row),
:global(html.dark .todo-mobile-list-row) {
  background-color: var(--todo-mobile-paper-bg, #1c1917) !important;
}

.todo-swipe-pill {
  transition: transform 180ms cubic-bezier(0.16, 1, 0.3, 1), opacity 180ms ease;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
}

.todo-swipe-action-btn {
  transition: transform 120ms ease, opacity 120ms ease;
  -webkit-tap-highlight-color: transparent;
}
.todo-swipe-action-btn:active {
  transform: scale(0.92);
}

.todo-swipe-delete-button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 76px;
  min-height: 44px;
  align-self: stretch;
  border: 0;
  border-radius: 8px;
  background: #e11d48;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
}
.todo-swipe-delete-button:active { background: #be123c; }
@media (prefers-reduced-motion: reduce) {
  .todo-mobile-paper-row, .todo-mobile-list-row { transition: none !important; }
}

/* 顶部灵动岛展开胶囊 (Dynamic Island Capsule Toast) */
.todo-island-toast-wrapper {
  top: max(12px, env(safe-area-inset-top, 12px));
}

.todo-island-toast {
  min-width: 140px;
  max-width: 90vw;
  background: rgba(24, 24, 27, 0.88);
  -webkit-backdrop-filter: blur(24px) saturate(190%);
  backdrop-filter: blur(24px) saturate(190%);
  border: 0.5px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 10px 30px -4px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(0, 0, 0, 0.6);
  transition: all 360ms cubic-bezier(0.34, 1.56, 0.64, 1);
}

html.dark .todo-island-toast {
  background: rgba(10, 10, 12, 0.92);
  border: 0.5px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 12px 36px -4px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.05);
}

.island-capsule-enter-active {
  transition: all 400ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.island-capsule-leave-active {
  transition: all 260ms cubic-bezier(0.16, 1, 0.3, 1);
}
.island-capsule-enter-from {
  opacity: 0;
  transform: translateY(-24px) scale(0.65);
  border-radius: 999px;
}
.island-capsule-leave-to {
  opacity: 0;
  transform: translateY(-16px) scale(0.8);
}

/* 超透毛玻璃与 1px 镜面微反光边缘 (Glassmorphism & Rim Light) */
@media (max-width: 820px), ((hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)) {
  .todo-mobile-calendar-card {
    -webkit-backdrop-filter: blur(18px) saturate(180%);
    backdrop-filter: blur(18px) saturate(180%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6), 0 3px 12px -2px rgba(15, 23, 42, 0.05);
  }

  .todo-mobile-quadrant-card {
    -webkit-backdrop-filter: blur(16px) saturate(170%);
    backdrop-filter: blur(16px) saturate(170%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.55), 0 3px 14px -2px rgba(15, 23, 42, 0.04);
    transition: transform 180ms ease, box-shadow 180ms ease;
  }

  .todo-mobile-quadrant-card:active {
    transform: scale(0.998);
  }

  html.dark .todo-mobile-calendar-card {
    background: rgba(28, 25, 23, 0.72) !important;
    -webkit-backdrop-filter: blur(20px) saturate(190%);
    backdrop-filter: blur(20px) saturate(190%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 4px 18px -2px rgba(0, 0, 0, 0.5);
    border-color: rgba(255, 255, 255, 0.08) !important;
  }

  html.dark .todo-mobile-quadrant-card {
    background: rgba(28, 25, 23, 0.72) !important;
    -webkit-backdrop-filter: blur(20px) saturate(190%);
    backdrop-filter: blur(20px) saturate(190%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 4px 18px -2px rgba(0, 0, 0, 0.45);
    border-color: rgba(255, 255, 255, 0.08) !important;
  }
}

/* 保留四象限手账结构；提高正文对比度并减轻叠层模糊。 */
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .todo-mobile-calendar-card, .todo-mobile-quadrant-card {
    background: var(--todo-mobile-paper-bg);
    border-color: var(--todo-mobile-border);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    box-shadow: var(--mobile-card-shadow);
  }
  html.dark .todo-mobile-calendar-card, html.dark .todo-mobile-quadrant-card {
    background: var(--todo-mobile-paper-bg) !important;
    border-color: var(--todo-mobile-border) !important;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    box-shadow: var(--mobile-card-shadow);
  }
  .todo-mobile-quadrant-card { border-radius: 16px; }
  .todo-mobile-quadrant-card:active { transform: none; }
  .todo-mobile-paperclips { opacity: .55; }
  .todo-mobile-quadrant-rule { opacity: .7; }
  html.dark .todo-mobile-quadrant-header > div { color: var(--quadrant-accent); }
  .todo-mobile-quadrant-header p { font-size: 12px; opacity: 1; color: var(--todo-mobile-muted); }
  .todo-mobile-paper-content { font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif; font-size: 15px; font-weight: 600; line-height: 1.65; letter-spacing: .015em; }
  .todo-mobile-week-label, .mobile-date-summary,
  .todo-carryover-chip, .todo-reminder-chip { font-size: 12px; }
  .todo-empty-hint { color: var(--todo-mobile-muted); font-size: 13px; gap: 5px; }
  .todo-empty-hint::before, .todo-empty-hint::after { width: 8px; flex-shrink: 0; }
  .todo-page :is(input:not([type="checkbox"]), textarea, select) { font-size: 16px; }

  /* 同屏筛选和一致的阅读面，卡片继续按实际剩余空间等比分配。 */
  .todo-page {
    position: relative;
    --todo-mobile-page-bg: var(--mobile-surface-soft, #f5f8fc);
    --todo-mobile-paper-bg: var(--mobile-surface, #ffffff);
    --todo-mobile-ink: var(--mobile-text, #243449);
    --todo-mobile-ink-soft: var(--mobile-text, #243449);
    --todo-mobile-muted: var(--mobile-muted, #52637a);
    --todo-mobile-border: var(--mobile-border, #dce5ee);
  }
  html.dark .todo-page {
    --todo-mobile-page-bg: var(--mobile-surface-soft, #17263a);
    --todo-mobile-paper-bg: var(--mobile-surface, #111d2e);
    --todo-mobile-ink: var(--mobile-text, #edf4ff);
    --todo-mobile-ink-soft: var(--mobile-text, #edf4ff);
    --todo-mobile-muted: var(--mobile-muted, #b4c4d8);
    --todo-mobile-border: var(--mobile-border, #314259);
  }
  .todo-mobile-board-title { min-height: 44px; padding: 4px 0; }
  .todo-mobile-quadrants { gap: 10px; padding-top: 0; }
  .todo-mobile-paperclips { display: none; }
  .todo-mobile-quadrant-card { border-width: 1px; }
  .todo-mobile-quadrant-header { min-height: 54px; flex: 0 0 auto; padding: 5px 2px 3px 10px; }
  .todo-mobile-quadrant-rule { height: 1px; }
  .todo-empty-hint { font-size: 12px; line-height: 1.7; padding: 8px 2px; }
  .todo-empty-hint::before, .todo-empty-hint::after { display: none; }
  .todo-mobile-quadrants > article:nth-child(4) .todo-mobile-quadrant-body { padding-bottom: 8px; }
  .todo-quick-fab {
    position: absolute;
    right: calc(16px + env(safe-area-inset-right));
    bottom: calc(12px + env(safe-area-inset-bottom));
    width: 48px;
    height: 48px;
    background: var(--mobile-accent, #0f766e);
    color: var(--mobile-surface, #ffffff);
    box-shadow: 0 6px 18px rgb(15 118 110 / .2);
  }
  .todo-mobile-list-container { padding-bottom: 12px; }

}
@media (max-width: 360px) {
  .todo-mobile-quadrant-icon { display: none; }
}

/* 移动端顶栏与快速新建布局。 */
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .todo-page > .todo-mobile-header {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 4px;
    min-height: 52px;
    padding: 2px 4px 0;
  }
  .todo-quick-title-desktop { display: none; }
  .todo-quick-title-mobile { display: inline; }
}

.mobile-date-stepper { display: flex; min-width: 0; flex: 0 1 auto; align-items: center; }
.mobile-date-nav, .mobile-date-label {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  color: var(--td-text, var(--todo-mobile-ink));
}
.mobile-date-nav { width: 44px; height: 44px; flex: 0 0 44px; color: var(--td-text-2, var(--todo-mobile-muted)); }
.mobile-date-label { min-width: 72px; min-height: 44px; flex-direction: column; padding: 0 2px; }
.mobile-date-main { font-size: 16px; font-weight: 700; letter-spacing: -0.03em; line-height: 1.15; white-space: nowrap; }
.mobile-date-hint { margin-top: 1px; color: var(--td-accent, #2dd4bf); font-size: 11px; font-weight: 500; line-height: 1.2; white-space: nowrap; }
.todo-radial-host {
  position: absolute;
  z-index: 30;
  top: var(--todo-radial-top);
  width: 0;
  height: 0;
  pointer-events: none;
}
/* 加号独占拖动手势，覆盖页面按钮的通用 touch-action，避免系统滚动提前取消选区。 */
.todo-page .todo-radial-add {
  pointer-events: auto;
  position: absolute;
  left: 0;
  top: 0;
  display: grid;
  width: 62px;
  height: 62px;
  place-items: center;
  transform: translate(-50%, -50%);
  border: 0;
  border-radius: 999px;
  background: radial-gradient(circle at 32% 20%, #a4ffed, #2ee6c8 52%, #18c3ae);
  color: #08332e;
  box-shadow: 0 0 0 6px rgba(46, 230, 200, 0.16), 0 10px 26px rgba(46, 230, 200, 0.42);
  touch-action: none;
  cursor: pointer;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}
.todo-radial-add::after {
  content: "";
  position: absolute;
  inset: -4px;
  border: 1px solid #2ee6c8;
  border-radius: inherit;
  opacity: 0.5;
  pointer-events: none;
}
.todo-radial-host.is-aiming .todo-radial-add::after,
.todo-radial-add:active::after { opacity: 0; }
@media (prefers-reduced-motion: no-preference) {
  .todo-radial-host:not(.is-aiming) .todo-radial-add:not(:active)::after {
    animation: todo-radial-breathe 3.6s ease-in-out infinite;
  }
}
@keyframes todo-radial-breathe {
  0%, 100% { transform: scale(1); opacity: 0.55; }
  50% { transform: scale(1.23); opacity: 0.18; }
}
.todo-radial-host.is-aiming .todo-radial-add { box-shadow: 0 0 0 8px rgba(46, 230, 200, 0.24), 0 0 32px rgba(46, 230, 200, 0.72); }
.todo-radial-arrow {
  --arrow-x: 74px;
  --arrow-y: 74px;
  position: absolute;
  left: 0;
  top: 0;
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  border-radius: 999px;
  color: #fff;
  box-shadow: 0 8px 18px rgba(0, 0, 0, 0.28);
}
.todo-radial-arrow.is-up-left { transform: translate(calc(-50% - var(--arrow-x)), calc(-50% - var(--arrow-y))); }
.todo-radial-arrow.is-up-right { transform: translate(calc(-50% + var(--arrow-x)), calc(-50% - var(--arrow-y))); }
.todo-radial-arrow.is-down-left { transform: translate(calc(-50% - var(--arrow-x)), calc(-50% + var(--arrow-y))); }
.todo-radial-arrow.is-down-right { transform: translate(calc(-50% + var(--arrow-x)), calc(-50% + var(--arrow-y))); }
.todo-radial-arrow.is-red { background: #fb7185; }
.todo-radial-arrow.is-blue { background: #60a5fa; }
.todo-radial-arrow.is-amber { background: #fbbf24; color: #3b2a08; }
.todo-radial-arrow.is-emerald { background: #34d399; color: #064e3b; }
.todo-radial-arrow.is-hot { box-shadow: 0 0 0 3px #fff, 0 8px 18px rgba(0, 0, 0, 0.28); }
.todo-radial-hint {
  position: absolute;
  left: 0;
  top: 108px;
  margin: 0;
  padding: 8px 12px;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.9);
  color: #fff;
  font-size: 13px;
  line-height: 1.3;
  white-space: nowrap;
  transform: translateX(-50%);
}
/* 矮横屏收紧箭头的纵向距离，左右让出提示空间，加号仍对齐网格交点。 */
@media (max-height: 500px) {
  .todo-radial-arrow {
    --arrow-x: 104px;
    --arrow-y: clamp(40px, 50vh - 120px, 74px);
  }
  .todo-radial-hint { top: 38px; padding: 4px 8px; font-size: 11px; }
}
.todo-mobile-quadrant-card.is-radial-target {
  outline: 2px solid var(--q, #fb7185);
  outline-offset: 1px;
}
.todo-more-action { display: flex; width: 100%; min-height: 44px; align-items: center; gap: 10px; border: 0; border-radius: 8px; padding: 8px 10px; background: transparent; color: inherit; font-size: 14px; text-align: left; cursor: pointer; }
.todo-more-action:hover, .todo-more-action:active { background: #eaf5f2; }
.todo-more-action:focus-visible { outline: 2px solid #0f766e; outline-offset: -2px; }
.todo-more-action:disabled { opacity: .5; cursor: wait; }
.todo-more-separator { margin: 4px 6px; border-top: 1px solid #e2e8f0; }
.todo-more-preference { margin-top: 4px; padding: 8px 10px 4px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #526174; }
.todo-more-preference .todo-more-action { margin-top: 4px; color: #b42318; padding-inline: 0; font-size: 13px; }
:global(html.dark .todo-mobile-more-menu .todo-more-action:hover), :global(html.dark .todo-mobile-more-menu .todo-more-action:active) { background: #193b38; }
:global(html.dark .todo-mobile-more-menu .todo-more-preference) { color: #b4c4d8; border-color: #34445a; }
:global(html.dark .todo-mobile-more-menu .todo-more-separator) { border-color: #34445a; }
:global(html.dark .todo-mobile-more-menu .todo-more-preference .todo-more-action) { color: #fda4af; }
</style>
<style>
@import "../styles/personalTodo.css";
</style>

