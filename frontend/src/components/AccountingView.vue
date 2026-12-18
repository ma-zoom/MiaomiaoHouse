<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  CircleHelp,
  LoaderCircle,
  ListChecks,
  Plus,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Trash2,
  WalletCards,
  X
} from "@lucide/vue";
import * as LucideIcons from "@lucide/vue";
import {
  createAccountingTransaction,
  deleteAccountingTransaction,
  getAccountingBootstrap,
  getAccountingCalendar,
  getAccountingTransactions,
  getHolidayOverrides,
  updateAccountingTransaction
} from "../api/client.js";
import { getChinaStatutoryHoliday, getChineseLunarInfo } from "../utils/chinaHolidays.js";
import { getScopedStorageItem, setScopedStorageItem } from "../utils/userStorage.js";
import { usePullToRefresh } from "../utils/pullToRefresh.js";
import { useAppToastSource } from "../utils/appToast.js";

const props = defineProps({
  sessionToken: { type: String, required: true },
  storageScope: { type: String, default: "anonymous" },
  canSwitchToTodo: { type: Boolean, default: false }
});
const emit = defineEmits(["switch-to-todo"]);
const route = useRoute();
const router = useRouter();

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const WEEK_LABELS = ["一", "二", "三", "四", "五", "六", "日"];
const LAST_CATEGORY_KEY = "accounting-last-category";
const LAST_ACCOUNT_KEY = "accounting-last-account";
const QUICK_EXPENSE_CATEGORY_NAMES = new Set(["餐饮", "咖啡", "交通", "购物", "居住", "其他"]);
const MOBILE_ACCOUNTING_LAYOUT_MEDIA = [
  "(max-width: 820px)",
  "(hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)"
].join(", ");
const currencyFormatter = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

function formatDateKey(date) {
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDateKey(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function isValidDateKey(value) {
  if (!DATE_PATTERN.test(String(value || ""))) return false;
  const parsed = parseDateKey(value);
  return formatDateKey(parsed) === value;
}

function todayKey() {
  return formatDateKey(new Date());
}

function currentTimeText() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function addDays(value, amount) {
  const date = parseDateKey(value);
  date.setDate(date.getDate() + amount);
  return formatDateKey(date);
}

function monthShift(value, amount) {
  const [year, month] = value.split("-").map(Number);
  const date = new Date(year, month - 1 + amount, 1);
  return formatDateKey(date).slice(0, 7);
}

function initialDate() {
  const value = Array.isArray(route.query.date) ? route.query.date[0] : route.query.date;
  return isValidDateKey(value) ? value : todayKey();
}

function iconComponent(name) {
  return LucideIcons[name] || CircleHelp;
}

function createRequestId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `acct-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

const selectedDate = ref(initialDate());
const visibleMonth = ref(selectedDate.value.slice(0, 7));
const calendarOpen = ref(false);
const bootstrap = ref({ book: null, categories: [], accounts: [] });
const bootstrapLoading = ref(true);
const bootstrapError = ref("");
const dayLoading = ref(true);
const dayError = ref("");
const transactions = ref([]);
const emptySummary = { expense: "0.00", income: "0.00", net: "0.00", count: 0 };
const daySummary = ref(emptySummary);
const calendarLoading = ref(true);
const calendarError = ref("");
const calendarDays = ref([]);
const monthSummary = ref({ expense: "0.00", income: "0.00", net: "0.00", count: 0 });
const holidayOverrides = ref([]);
const holidayOverridesLoading = ref(true);
const holidayOverridesError = ref("");
useAppToastSource(bootstrapError, { type: "error", key: "accounting-bootstrap-error", actionLabel: "重新加载", onAction: loadBootstrap });
useAppToastSource(dayError, { type: "error", key: "accounting-day-error", actionLabel: "重新加载", onAction: loadDay, duration: 0 });
useAppToastSource(calendarError, { type: "error", key: "accounting-calendar-error", actionLabel: "重新加载", onAction: loadCalendar });
useAppToastSource(holidayOverridesError, { type: "warning", key: "accounting-holiday-error", actionLabel: "重新加载", onAction: loadHolidayOverrides, duration: 0 });
const kindFilter = ref("all");
const sheetOpen = ref(false);
const sheetMode = ref("create");
const categoryExpanded = ref(false);
const sheetRef = ref(null);
const amountInputRef = ref(null);
const triggerRef = ref(null);
const sheetViewportStyle = ref({});
const saving = ref(false);
const deleting = ref(false);
const deleteConfirming = ref(false);
const discardConfirming = ref(false);
const formError = ref("");
const toast = ref({ visible: false, message: "", type: "success" });
const draft = ref({
  id: null,
  kind: "expense",
  amount: "",
  categoryId: null,
  accountId: null,
  transactionDate: selectedDate.value,
  transactionTime: currentTimeText(),
  note: "",
  revision: null,
  clientRequestId: createRequestId()
});
let toastTimer = 0;
let latestDayRequest = 0;
let latestCalendarRequest = 0;
let previousOverflow = "";
let initialDraftSnapshot = "";
let accountingViewportFrame = null;
let accountingViewportRestoreTimer = null;

function usesMobileAccountingLayout() {
  return window.matchMedia(MOBILE_ACCOUNTING_LAYOUT_MEDIA).matches;
}

function syncAccountingInputViewport() {
  if (!usesMobileAccountingLayout() || !sheetOpen.value) {
    sheetViewportStyle.value = {};
    return;
  }

  const viewport = window.visualViewport;
  sheetViewportStyle.value = viewport
    ? {
        top: `${Math.max(0, viewport.offsetTop)}px`,
        bottom: "auto",
        height: `${viewport.height}px`
      }
    : {};

  if (accountingViewportFrame) cancelAnimationFrame(accountingViewportFrame);
  accountingViewportFrame = requestAnimationFrame(() => {
    accountingViewportFrame = null;
    const activeElement = document.activeElement;
    if (
      activeElement instanceof HTMLElement
      && sheetRef.value?.contains(activeElement)
      && activeElement.matches("input, textarea, select")
    ) {
      activeElement.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });
}

function releaseAccountingInputFocus({ resetRootScroll = true } = {}) {
  if (!usesMobileAccountingLayout()) return;
  const activeElement = document.activeElement;
  if (
    activeElement instanceof HTMLElement
    && sheetRef.value?.contains(activeElement)
    && activeElement.matches("input, textarea, select")
  ) {
    activeElement.blur();
  }
  if (!resetRootScroll) return;

  const resetScroll = () => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  };
  requestAnimationFrame(resetScroll);
  if (accountingViewportRestoreTimer) clearTimeout(accountingViewportRestoreTimer);
  accountingViewportRestoreTimer = window.setTimeout(() => {
    resetScroll();
    accountingViewportRestoreTimer = null;
  }, 420);
}

function finishAccountingInput(event) {
  if (!usesMobileAccountingLayout()) return;
  if (event.isComposing || event.keyCode === 229) {
    return;
  }
  event.preventDefault();
  event.currentTarget?.blur?.();
  syncAccountingInputViewport();
}

const expenseCategories = computed(() => bootstrap.value.categories.filter((item) => item.kind === "expense"));
const incomeCategories = computed(() => bootstrap.value.categories.filter((item) => item.kind === "income"));
const activeCategories = computed(() => draft.value.kind === "income" ? incomeCategories.value : expenseCategories.value);
const quickExpenseCategories = computed(() => expenseCategories.value.filter((item) => QUICK_EXPENSE_CATEGORY_NAMES.has(item.name)));
const visibleCategories = computed(() => {
  if (draft.value.kind !== "expense" || categoryExpanded.value) return activeCategories.value;
  const categories = [...quickExpenseCategories.value];
  const selected = expenseCategories.value.find((item) => item.id === draft.value.categoryId);
  if (selected && !categories.some((item) => item.id === selected.id)) categories.push(selected);
  return categories;
});
const hiddenCategoryCount = computed(() => Math.max(0, activeCategories.value.length - visibleCategories.value.length));
const hasAdditionalExpenseCategories = computed(() => expenseCategories.value.length > quickExpenseCategories.value.length);
const kindFilters = computed(() => {
  const total = transactions.value.length;
  const expenses = transactions.value.filter((item) => item.kind === "expense").length;
  return [
    { key: "all", label: "全部", count: total },
    { key: "expense", label: "支出", count: expenses },
    { key: "income", label: "收入", count: total - expenses }
  ];
});
const filteredTransactions = computed(() => kindFilter.value === "all"
  ? transactions.value
  : transactions.value.filter((item) => item.kind === kindFilter.value));
const transactionGroups = computed(() => {
  const items = filteredTransactions.value;
  if (!items.length) return [];
  if (items.length < 5) return [{ label: "", items }];

  // 沿用接口的时间和 ID 倒序，保留同一分钟内的先后顺序。
  const groups = [];
  for (const item of items) {
    const hour = Number(item.transaction_time.slice(0, 2));
    const label = hour >= 18 ? "晚上" : hour >= 12 ? "下午" : hour >= 6 ? "上午" : "凌晨";
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
    groups.at(-1).items.push(item);
  }
  return groups;
});
const calendarTotals = computed(() => new Map(calendarDays.value.map((item) => [item.date, item])));
const holidayOverrideByDate = computed(() => new Map(
  holidayOverrides.value.map((item) => [item.date, item])
));
const isToday = computed(() => selectedDate.value === todayKey());
const bookSubtitle = computed(() => {
  const book = bootstrap.value.book;
  if (!book) return "个人日常账本";
  return book.isShared ? `${book.name} · ${book.memberCount || 1} 人共享` : book.name;
});
const sharedMemberNames = computed(() => (bootstrap.value.book?.members || [])
  .map((member) => member.isCurrentUser ? `${member.displayName}（我）` : member.displayName)
  .join("、"));

const selectedDateLabel = computed(() => {
  const date = parseDateKey(selectedDate.value);
  const week = ["日", "一", "二", "三", "四", "五", "六"][date.getDay()];
  return {
    primary: `${date.getMonth() + 1}月${date.getDate()}日`,
    secondary: `${date.getFullYear()}年 · 星期${week}`,
    full: `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 星期${week}`
  };
});

const visibleMonthLabel = computed(() => {
  const [year, month] = visibleMonth.value.split("-").map(Number);
  return `${year}年${month}月`;
});

const calendarCells = computed(() => {
  const [year, month] = visibleMonth.value.split("-").map(Number);
  const first = new Date(year, month - 1, 1);
  const mondayIndex = (first.getDay() + 6) % 7;
  const cursor = new Date(year, month - 1, 1 - mondayIndex);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(cursor);
    date.setDate(cursor.getDate() + index);
    if (date.getMonth() !== month - 1) {
      return {
        key: `blank-${index}`,
        isBlank: true
      };
    }
    const key = formatDateKey(date);
    const week = date.getDay();
    const lunarInfo = getChineseLunarInfo(date);
    const statutoryHoliday = getChinaStatutoryHoliday(date, lunarInfo);
    const override = holidayOverrideByDate.value.get(key) || null;
    const isWorkdayOverride = override?.type === "workday";
    const holiday = override?.type === "holiday"
      ? { name: override.name || "公司放假", source: "custom" }
      : isWorkdayOverride
        ? null
        : statutoryHoliday
          ? { ...statutoryHoliday, source: "statutory" }
          : null;
    const statusText = isWorkdayOverride
      ? override.name || "调休上班"
      : holiday?.name || "";
    return {
      key,
      day: date.getDate(),
      lunarLabel: lunarInfo.label,
      lunarText: statusText || lunarInfo.label,
      statusText,
      holidaySource: holiday?.source || "",
      isHoliday: Boolean(holiday),
      isWorkdayOverride,
      isWeekend: week === 0 || week === 6,
      isBlank: false,
      isToday: key === todayKey(),
      isSelected: key === selectedDate.value,
      totals: calendarTotals.value.get(key) || null
    };
  });
});

function money(value) {
  // 接口以十进制字符串返回金额，直接交给 Intl 以保留大额账单的分位。
  return currencyFormatter.format(value || 0);
}

function signedMoney(item) {
  return `${item.kind === "income" ? "+" : "-"}${money(item.amount)}`;
}

function updateDateQuery(date) {
  void router.replace({ name: "accounting", query: { ...route.query, date }, hash: route.hash }).catch(() => {});
}

function showToast(message, type = "success") {
  window.clearTimeout(toastTimer);
  toast.value = { visible: true, message, type };
  toastTimer = window.setTimeout(() => {
    toast.value.visible = false;
  }, 3600);
}

async function loadBootstrap() {
  bootstrapLoading.value = true;
  bootstrapError.value = "";
  try {
    bootstrap.value = await getAccountingBootstrap(props.sessionToken);
  } catch (error) {
    bootstrapError.value = error.message || "无法加载记账基础数据。";
  } finally {
    bootstrapLoading.value = false;
  }
}

async function loadDay({ quiet = false } = {}) {
  const requestId = ++latestDayRequest;
  if (!quiet) dayLoading.value = true;
  dayError.value = "";
  try {
    const result = await getAccountingTransactions(props.sessionToken, selectedDate.value);
    if (requestId !== latestDayRequest) return;
    transactions.value = result.items || [];
    daySummary.value = result.summary || emptySummary;
  } catch (error) {
    if (requestId !== latestDayRequest) return;
    dayError.value = error.message || "无法加载当天账单。";
  } finally {
    if (requestId === latestDayRequest) dayLoading.value = false;
  }
}

async function loadCalendar({ quiet = false } = {}) {
  const requestId = ++latestCalendarRequest;
  if (!quiet) calendarLoading.value = true;
  calendarError.value = "";
  try {
    const result = await getAccountingCalendar(props.sessionToken, visibleMonth.value);
    if (requestId !== latestCalendarRequest) return;
    calendarDays.value = result.days || [];
    monthSummary.value = result.summary || { expense: "0.00", income: "0.00", net: "0.00", count: 0 };
  } catch (error) {
    if (requestId !== latestCalendarRequest) return;
    calendarError.value = error.message || "无法加载月份账单概览。";
  } finally {
    if (requestId === latestCalendarRequest) calendarLoading.value = false;
  }
}

async function loadHolidayOverrides({ quiet = false } = {}) {
  if (!quiet) holidayOverridesLoading.value = true;
  holidayOverridesError.value = "";
  try {
    const result = await getHolidayOverrides(props.sessionToken);
    holidayOverrides.value = Array.isArray(result.items) ? result.items : [];
  } catch (error) {
    holidayOverridesError.value = error.message || "放假与调休数据加载失败。";
  } finally {
    holidayOverridesLoading.value = false;
  }
}

async function refreshAll({ quiet = false } = {}) {
  await Promise.all([loadDay({ quiet }), loadCalendar({ quiet }), loadHolidayOverrides({ quiet })]);
}

// 移动端下拉刷新：绑定账单列表滚动容器。
const transactionListRef = ref(null);
const transactionListPtr = usePullToRefresh(transactionListRef, () => refreshAll({ quiet: true }));

function selectDate(date) {
  if (!isValidDateKey(date)) return;
  selectedDate.value = date;
  visibleMonth.value = date.slice(0, 7);
  updateDateQuery(date);
  if (window.matchMedia("(max-width: 820px)").matches) calendarOpen.value = false;
}

function shiftSelectedDate(amount) {
  selectDate(addDays(selectedDate.value, amount));
}

function goToday() {
  selectDate(todayKey());
}

function shiftVisibleMonth(amount) {
  visibleMonth.value = monthShift(visibleMonth.value, amount);
}

function preferredCategory(kind) {
  const stored = Number(getScopedStorageItem(`${LAST_CATEGORY_KEY}-${kind}`, props.storageScope));
  const items = kind === "income" ? incomeCategories.value : expenseCategories.value;
  return items.find((item) => item.id === stored)?.id || items[0]?.id || null;
}

function preferredAccount() {
  const stored = Number(getScopedStorageItem(LAST_ACCOUNT_KEY, props.storageScope));
  return bootstrap.value.accounts.find((item) => item.id === stored)?.id
    || bootstrap.value.accounts[0]?.id
    || null;
}

async function openCreateSheet(event) {
  if (bootstrapLoading.value || bootstrapError.value || !bootstrap.value.categories.length) return;
  triggerRef.value = event?.currentTarget || document.activeElement;
  sheetMode.value = "create";
  deleteConfirming.value = false;
  discardConfirming.value = false;
  formError.value = "";
  draft.value = {
    id: null,
    kind: "expense",
    amount: "",
    categoryId: preferredCategory("expense"),
    accountId: preferredAccount(),
    transactionDate: selectedDate.value,
    transactionTime: currentTimeText(),
    note: "",
    revision: null,
    clientRequestId: createRequestId()
  };
  categoryExpanded.value = false;
  initialDraftSnapshot = draftSnapshot();
  openSheet();
  await nextTick();
  amountInputRef.value?.focus();
  syncAccountingInputViewport();
}

async function openEditSheet(item, event) {
  triggerRef.value = event?.currentTarget || document.activeElement;
  sheetMode.value = "edit";
  deleteConfirming.value = false;
  discardConfirming.value = false;
  formError.value = "";
  draft.value = {
    id: item.id,
    kind: item.kind,
    amount: item.amount,
    categoryId: item.category_id,
    accountId: item.account_id,
    transactionDate: item.transaction_date,
    transactionTime: item.transaction_time,
    note: item.note,
    revision: item.revision,
    clientRequestId: createRequestId()
  };
  categoryExpanded.value = item.kind === "expense"
    && !quickExpenseCategories.value.some((category) => category.id === item.category_id);
  initialDraftSnapshot = draftSnapshot();
  openSheet();
  await nextTick();
  sheetRef.value?.focus();
  syncAccountingInputViewport();
}

function openSheet() {
  previousOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = "hidden";
  sheetOpen.value = true;
  void nextTick(syncAccountingInputViewport);
}

function draftSnapshot() {
  const value = draft.value;
  return JSON.stringify({
    kind: value.kind,
    amount: value.amount,
    categoryId: value.categoryId,
    accountId: value.accountId,
    transactionDate: value.transactionDate,
    transactionTime: value.transactionTime,
    note: value.note
  });
}

function closeSheet({ restoreFocus = true, force = false } = {}) {
  if (!force && (saving.value || deleting.value)) return;
  if (!force && draftSnapshot() !== initialDraftSnapshot) {
    releaseAccountingInputFocus({ resetRootScroll: false });
    discardConfirming.value = true;
    void nextTick(syncAccountingInputViewport);
    return;
  }
  releaseAccountingInputFocus();
  sheetOpen.value = false;
  deleteConfirming.value = false;
  discardConfirming.value = false;
  formError.value = "";
  sheetViewportStyle.value = {};
  document.documentElement.style.overflow = previousOverflow;
  if (restoreFocus) nextTick(() => triggerRef.value?.focus?.());
}

function setDraftKind(kind) {
  if (draft.value.kind === kind) return;
  draft.value.kind = kind;
  draft.value.categoryId = preferredCategory(kind);
  categoryExpanded.value = kind === "expense"
    && !quickExpenseCategories.value.some((category) => category.id === draft.value.categoryId);
}

function validateDraft() {
  if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(String(draft.value.amount || "").trim())
    || Number(draft.value.amount) <= 0) {
    return "请输入大于 0、最多两位小数的金额。";
  }
  if (!draft.value.categoryId) return "请选择账单分类。";
  if (!isValidDateKey(draft.value.transactionDate)) return "请选择正确的账单日期。";
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(draft.value.transactionTime)) return "请选择正确的账单时间。";
  if (draft.value.note.length > 500) return "备注不能超过 500 个字符。";
  return "";
}

async function saveDraft() {
  const errorMessage = validateDraft();
  if (errorMessage) {
    formError.value = errorMessage;
    return;
  }
  saving.value = true;
  formError.value = "";
  const payload = {
    kind: draft.value.kind,
    amount: draft.value.amount,
    transactionDate: draft.value.transactionDate,
    transactionTime: draft.value.transactionTime,
    categoryId: draft.value.categoryId,
    accountId: draft.value.accountId || null,
    note: draft.value.note
  };
  try {
    if (sheetMode.value === "create") {
      await createAccountingTransaction(props.sessionToken, {
        ...payload,
        clientRequestId: draft.value.clientRequestId
      });
      showToast("已记下这笔账。", "success");
    } else {
      await updateAccountingTransaction(props.sessionToken, draft.value.id, {
        ...payload,
        revision: draft.value.revision
      });
      showToast("账单已更新。", "success");
    }
    setScopedStorageItem(`${LAST_CATEGORY_KEY}-${draft.value.kind}`, props.storageScope, String(draft.value.categoryId));
    if (draft.value.accountId) {
      setScopedStorageItem(LAST_ACCOUNT_KEY, props.storageScope, String(draft.value.accountId));
    }
    const savedDate = draft.value.transactionDate;
    closeSheet({ restoreFocus: false, force: true });
    selectDate(savedDate);
    await refreshAll({ quiet: true });
  } catch (error) {
    formError.value = error.status === 409
      ? "这笔账已在其他操作中变化，请关闭窗口刷新后再试。"
      : error.message || "保存失败，请稍后重试。";
  } finally {
    saving.value = false;
  }
}

async function removeDraft() {
  deleting.value = true;
  formError.value = "";
  try {
    await deleteAccountingTransaction(props.sessionToken, draft.value.id, draft.value.revision);
    closeSheet({ restoreFocus: false, force: true });
    showToast("账单已删除。", "success");
    await refreshAll({ quiet: true });
  } catch (error) {
    formError.value = error.status === 409
      ? "这笔账已被修改，请关闭窗口刷新后再试。"
      : error.message || "删除失败，请稍后重试。";
  } finally {
    deleting.value = false;
    deleteConfirming.value = false;
  }
}

function focusableElements(container) {
  if (!container) return [];
  return [...container.querySelectorAll(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((element) => element.offsetParent !== null);
}

function handleKeydown(event) {
  if (!sheetOpen.value) return;
  if (event.key === "Escape") {
    event.preventDefault();
    if (discardConfirming.value) {
      discardConfirming.value = false;
      return;
    }
    if (deleteConfirming.value) {
      deleteConfirming.value = false;
      return;
    }
    closeSheet();
    return;
  }
  if (event.key !== "Tab") return;
  const focusable = focusableElements(sheetRef.value);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function handleVisibilityChange() {
  if (document.visibilityState === "visible" && !sheetOpen.value) void refreshAll({ quiet: true });
}

watch(() => route.query.date, () => {
  if (route.name !== "accounting") return;
  const date = initialDate();
  if (date !== selectedDate.value) {
    selectedDate.value = date;
    visibleMonth.value = date.slice(0, 7);
  }
});

watch([selectedDate, kindFilter], () => {
  if (transactionListRef.value) transactionListRef.value.scrollTop = 0;
});

watch(selectedDate, () => {
  transactions.value = [];
  daySummary.value = emptySummary;
  void loadDay();
});

watch(visibleMonth, () => {
  void loadCalendar();
});

watch(draft, () => {
  if (formError.value && !validateDraft()) formError.value = "";
}, { deep: true });

onMounted(async () => {
  document.addEventListener("keydown", handleKeydown);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.visualViewport?.addEventListener("resize", syncAccountingInputViewport);
  window.visualViewport?.addEventListener("scroll", syncAccountingInputViewport);
  transactionListPtr.bind();
  await loadBootstrap();
  await Promise.all([loadDay(), loadCalendar(), loadHolidayOverrides()]);
});

onBeforeUnmount(() => {
  document.removeEventListener("keydown", handleKeydown);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  window.visualViewport?.removeEventListener("resize", syncAccountingInputViewport);
  window.visualViewport?.removeEventListener("scroll", syncAccountingInputViewport);
  document.documentElement.style.overflow = previousOverflow;
  if (accountingViewportFrame) cancelAnimationFrame(accountingViewportFrame);
  if (accountingViewportRestoreTimer) clearTimeout(accountingViewportRestoreTimer);
  window.clearTimeout(toastTimer);
});
</script>

<template>
  <section class="accounting-page">
    <header class="accounting-toolbar">
      <div class="accounting-heading">
        <span class="accounting-heading-icon" aria-hidden="true"><ReceiptText :size="20" /></span>
        <div class="min-w-0">
          <h1>日常记账</h1>
          <p>{{ bookSubtitle }}</p>
        </div>
      </div>

      <button
        type="button"
        class="accounting-date-button"
        :aria-expanded="calendarOpen"
        aria-controls="accounting-calendar"
        :aria-label="`${selectedDateLabel.full}，${calendarOpen ? '收起月历' : '展开月历'}`"
        @click="calendarOpen = !calendarOpen"
      >
        <CalendarDays :size="18" aria-hidden="true" />
        <span><strong>{{ selectedDateLabel.primary }}</strong><small>{{ selectedDateLabel.secondary }}</small></span>
        <ChevronUp v-if="calendarOpen" :size="15" aria-hidden="true" />
        <ChevronDown v-else :size="15" aria-hidden="true" />
      </button>

      <div class="accounting-date-actions" aria-label="日期与账单操作">
        <button
          v-if="canSwitchToTodo"
          type="button"
          class="accounting-page-switch"
          aria-label="切换到个人待办"
          title="切换到个人待办"
          @click="emit('switch-to-todo')"
        >
          <ListChecks :size="17" aria-hidden="true" />
          <span>个人待办</span>
        </button>
        <button type="button" class="accounting-icon-button" aria-label="查看前一天" @click="shiftSelectedDate(-1)">
          <ChevronLeft :size="18" aria-hidden="true" />
        </button>
        <button type="button" class="accounting-today-button" :disabled="isToday" @click="goToday">今天</button>
        <button type="button" class="accounting-icon-button" aria-label="查看后一天" @click="shiftSelectedDate(1)">
          <ChevronRight :size="18" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="accounting-icon-button"
          :disabled="dayLoading || calendarLoading || holidayOverridesLoading"
          aria-label="刷新账单与日历状态"
          @click="refreshAll()"
        >
          <RefreshCw :size="17" :class="{ 'accounting-spin': dayLoading || calendarLoading || holidayOverridesLoading }" aria-hidden="true" />
        </button>
        <button type="button" class="mobile-create-button" :disabled="bootstrapLoading || bootstrapError !== ''" @click="openCreateSheet">
          <Plus :size="18" aria-hidden="true" />记一笔
        </button>
      </div>
    </header>

    <div class="accounting-layout">
      <aside id="accounting-calendar" class="accounting-calendar-panel" :class="{ 'is-mobile-open': calendarOpen }">
        <div class="calendar-heading">
          <button type="button" class="accounting-icon-button" aria-label="上个月" @click="shiftVisibleMonth(-1)">
            <ChevronLeft :size="18" aria-hidden="true" />
          </button>
          <strong>{{ visibleMonthLabel }}</strong>
          <button type="button" class="accounting-icon-button" aria-label="下个月" @click="shiftVisibleMonth(1)">
            <ChevronRight :size="18" aria-hidden="true" />
          </button>
        </div>
        <div class="calendar-week-labels" aria-hidden="true">
          <span v-for="label in WEEK_LABELS" :key="label">{{ label }}</span>
        </div>
        <div v-if="calendarLoading && !calendarDays.length" class="calendar-loading" aria-label="正在加载月历">
          <LoaderCircle class="accounting-spin" :size="22" />
        </div>
        <div v-else class="calendar-grid">
          <button
            v-for="cell in calendarCells"
            :key="cell.key"
            type="button"
            class="accounting-calendar-day"
            :disabled="cell.isBlank"
            :class="{
              'is-blank': cell.isBlank,
              'is-selected': cell.isSelected,
              'is-today': cell.isToday,
              'is-weekend': cell.isWeekend,
              'is-holiday': cell.isHoliday,
              'is-workday-override': cell.isWorkdayOverride,
              'has-records': cell.totals?.count
            }"
            :aria-current="cell.isToday ? 'date' : undefined"
            :aria-hidden="cell.isBlank ? 'true' : undefined"
            :aria-pressed="cell.isBlank ? undefined : cell.isSelected"
            :aria-label="cell.isBlank ? undefined : `${cell.key}，农历${cell.lunarLabel}${cell.isWeekend && !cell.isWorkdayOverride ? '，周末' : ''}${cell.isWorkdayOverride ? `，${cell.statusText}，调休上班` : cell.isHoliday ? `，${cell.statusText}，放假` : ''}${cell.totals?.count ? `，${cell.totals.count}笔账单` : '，无账单'}`"
            :title="!cell.isBlank && cell.statusText ? `${cell.statusText}${cell.holidaySource === 'custom' || cell.isWorkdayOverride ? '（主页人工配置）' : '（国家法定节假日）'}` : undefined"
            @click="selectDate(cell.key)"
          >
            <template v-if="!cell.isBlank">
              <span class="accounting-calendar-solar">{{ cell.day }}</span>
              <small class="accounting-calendar-lunar" :class="{
                'is-holiday-label': cell.isHoliday,
                'is-workday-label': cell.isWorkdayOverride
              }">{{ cell.lunarText }}</small>
              <span v-if="cell.isHoliday" class="accounting-calendar-status-badge is-holiday" aria-hidden="true">休</span>
              <span v-else-if="cell.isWorkdayOverride" class="accounting-calendar-status-badge is-workday" aria-hidden="true">班</span>
              <i v-if="cell.totals?.count" class="accounting-calendar-record-dot" aria-hidden="true"></i>
            </template>
          </button>
        </div>
        <div class="accounting-calendar-legend" aria-label="日历状态说明">
          <span class="accounting-calendar-status-badge is-holiday is-legend" aria-hidden="true">休</span><span>放假</span>
          <span class="accounting-calendar-status-badge is-workday is-legend" aria-hidden="true">班</span><span>调休上班</span>
        </div>
        <div class="month-mini-summary">
          <span><small>本月支出</small><strong>{{ money(monthSummary.expense) }}</strong></span>
          <span><small>本月收入</small><strong>{{ money(monthSummary.income) }}</strong></span>
        </div>
      </aside>

      <main class="accounting-ledger-panel">
        <section class="day-summary" :aria-label="`${selectedDateLabel.full}收支摘要`">
          <div class="summary-item is-expense">
            <span><ArrowUpRight :size="15" aria-hidden="true" />支出</span>
            <strong>{{ money(daySummary.expense) }}</strong>
          </div>
          <div class="summary-item is-income">
            <span><ArrowDownLeft :size="15" aria-hidden="true" />收入</span>
            <strong>{{ money(daySummary.income) }}</strong>
          </div>
          <div class="summary-item is-net">
            <span><WalletCards :size="15" aria-hidden="true" />净收支</span>
            <strong>{{ money(daySummary.net) }}</strong>
          </div>
        </section>

        <div class="ledger-heading">
          <h2>{{ selectedDateLabel.primary }}<span>账单</span></h2>
          <div class="kind-filter" role="group" aria-label="账单类型筛选">
            <button v-for="item in kindFilters" :key="item.key" type="button"
              :aria-pressed="kindFilter === item.key" :aria-label="`${item.label} ${item.count} 笔`"
              :class="{ active: kindFilter === item.key }" @click="kindFilter = item.key">
              {{ item.label }}<span>{{ item.count }}</span>
            </button>
          </div>
        </div>

        <div
          ref="transactionListRef"
          class="transaction-list"
          :style="{ '--ptr-distance': `${transactionListPtr.state.distance}px` }"
          aria-live="polite"
          :aria-busy="dayLoading"
        >
          <div class="ptr-indicator" aria-hidden="true">
            <RotateCcw :size="15" :class="{ 'is-spinning': transactionListPtr.state.refreshing }" />
            <span>{{ transactionListPtr.state.refreshing ? "正在刷新" : "下拉刷新" }}</span>
          </div>
          <div v-if="dayLoading && !transactions.length" class="transaction-skeletons" aria-label="正在加载账单">
            <div v-for="index in 4" :key="index" class="transaction-skeleton"></div>
          </div>
          <div v-else-if="!filteredTransactions.length && !dayError" class="accounting-state">
            <ReceiptText :size="32" aria-hidden="true" />
            <strong>{{ transactions.length ? "没有符合筛选的账单" : "这一天还没有账单" }}</strong>
            <p>{{ transactions.length ? "切换筛选条件查看其他记录。" : "现在记下一笔，日常开销会更清楚。" }}</p>
            <button v-if="!transactions.length" type="button" :disabled="bootstrapLoading || bootstrapError !== ''" @click="openCreateSheet">记一笔</button>
          </div>
          <template v-else>
            <section v-for="group in transactionGroups" :key="group.label" class="transaction-group">
              <h3 v-if="transactionGroups.length > 1" class="transaction-period">
                <Clock3 :size="14" aria-hidden="true" />{{ group.label }}<span>{{ group.items.length }} 笔</span>
              </h3>
              <button
                v-for="item in group.items"
                :key="item.id"
                type="button"
                class="transaction-row"
                :class="{ 'has-long-amount': item.amount.length > 10 }"
                @click="openEditSheet(item, $event)"
              >
                <span class="transaction-icon" :data-color="item.category_color_token">
                  <component :is="iconComponent(item.category_icon)" :size="17" aria-hidden="true" />
                </span>
                <span class="transaction-main">
                  <span class="transaction-category">
                    <strong>{{ item.category_name }}</strong>
                    <small v-if="bootstrap.book?.isShared">{{ item.created_by_display_name || "未知成员" }}记录</small>
                  </span>
                  <small :title="item.note || undefined">{{ item.note || "无备注" }}</small>
                </span>
                <span class="transaction-meta">
                  <span class="sr-only">{{ item.kind === "income" ? "收入" : "支出" }}</span>
                  <strong :class="item.kind === 'income' ? 'is-income' : 'is-expense'">{{ signedMoney(item) }}</strong>
                  <small>{{ item.transaction_time }}<template v-if="item.account_name"> · {{ item.account_name }}</template></small>
                </span>
              </button>
            </section>
          </template>
        </div>
      </main>

      <aside class="accounting-side-panel">
        <div class="side-hero">
          <span class="side-hero-icon"><WalletCards :size="24" aria-hidden="true" /></span>
          <h2>{{ bootstrap.book?.isShared ? "共同记，按天看" : "随手记，按天看" }}</h2>
          <p v-if="bootstrap.book?.isShared">当前成员：{{ sharedMemberNames || "正在加载" }}。共同账本中的每笔修改都会记录实际操作者。</p>
          <p v-else>金额和分类是唯一必填信息，账户仅用于标记支付来源。</p>
          <button type="button" class="desktop-create-button" :disabled="bootstrapLoading || bootstrapError !== ''" @click="openCreateSheet">
            <Plus :size="18" aria-hidden="true" />记一笔
          </button>
        </div>
        <div class="side-note">
          <strong>本月 {{ monthSummary.count }} 笔</strong>
          <p>净收支 {{ money(monthSummary.net) }}</p>
        </div>
      </aside>
    </div>

    <Teleport to="body">
      <p v-if="formError" id="accounting-form-error" class="accounting-toast is-error" role="alert">{{ formError }}</p>
      <Transition name="accounting-toast">
        <div v-if="toast.visible" class="accounting-toast" :class="`is-${toast.type}`" role="status" aria-live="polite">
          {{ toast.message }}
        </div>
      </Transition>
    </Teleport>

    <Transition name="accounting-sheet">
      <div v-if="sheetOpen" class="accounting-sheet-backdrop" :style="sheetViewportStyle" role="presentation" @click.self="closeSheet()">
        <section ref="sheetRef" class="accounting-sheet" role="dialog" aria-modal="true" aria-labelledby="accounting-sheet-title" tabindex="-1">
          <header class="sheet-heading">
            <div>
              <h2 id="accounting-sheet-title">{{ sheetMode === "create" ? "记一笔" : "编辑账单" }}</h2>
              <p>{{ draft.transactionDate }} · {{ draft.transactionTime }}</p>
            </div>
            <button type="button" class="accounting-icon-button" :disabled="saving || deleting" aria-label="关闭记账窗口" @click="closeSheet()">
              <X :size="19" aria-hidden="true" />
            </button>
          </header>

          <form class="accounting-form" @submit.prevent="saveDraft">
            <div class="accounting-form-scroll">
            <div class="kind-switch" role="group" aria-label="收支类型">
              <button type="button" :class="{ active: draft.kind === 'expense' }" :aria-pressed="draft.kind === 'expense'" @click="setDraftKind('expense')">
                <ArrowUpRight :size="17" aria-hidden="true" />支出
              </button>
              <button type="button" :class="{ active: draft.kind === 'income' }" :aria-pressed="draft.kind === 'income'" @click="setDraftKind('income')">
                <ArrowDownLeft :size="17" aria-hidden="true" />收入
              </button>
            </div>

            <label class="amount-field">
              <span>金额</span>
              <span class="amount-input-wrap"><b>¥</b><input ref="amountInputRef" v-model.trim="draft.amount" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="19" placeholder="0.00" aria-describedby="accounting-form-error" @keydown.enter="finishAccountingInput" /></span>
            </label>

            <fieldset class="category-fieldset">
              <legend>分类</legend>
              <div id="accounting-category-grid" class="category-grid" :class="{
                'is-quick-expense': draft.kind === 'expense' && !categoryExpanded,
                'is-income': draft.kind === 'income'
              }">
                <button v-for="category in visibleCategories" :key="category.id" type="button"
                  :class="{ active: draft.categoryId === category.id }" :aria-pressed="draft.categoryId === category.id"
                  @click="draft.categoryId = category.id">
                  <span :data-color="category.colorToken"><component :is="iconComponent(category.icon)" :size="18" aria-hidden="true" /></span>
                  <small>{{ category.name }}</small>
                </button>
              </div>
              <button v-if="draft.kind === 'expense' && hasAdditionalExpenseCategories" type="button"
                class="category-toggle" :aria-expanded="categoryExpanded" aria-controls="accounting-category-grid"
                @click="categoryExpanded = !categoryExpanded">
                <span>{{ categoryExpanded ? "收起分类" : `更多分类${hiddenCategoryCount ? `（${hiddenCategoryCount}）` : ""}` }}</span>
                <ChevronUp v-if="categoryExpanded" :size="15" aria-hidden="true" />
                <ChevronDown v-else :size="15" aria-hidden="true" />
              </button>
            </fieldset>

            <div class="form-grid">
              <label><span>支付账户</span><select v-model="draft.accountId"><option :value="null">不记录</option><option v-for="account in bootstrap.accounts" :key="account.id" :value="account.id">{{ account.name }}</option></select></label>
              <label><span>日期</span><input v-model="draft.transactionDate" type="date" /></label>
              <label><span>时间</span><input v-model="draft.transactionTime" type="time" /></label>
              <label class="note-field"><span>备注（可选）</span><input v-model.trim="draft.note" type="text" maxlength="500" enterkeyhint="done" autocomplete="off" autocapitalize="sentences" autocorrect="on" spellcheck="true" placeholder="例如：午餐、地铁" @keydown.enter="finishAccountingInput" /></label>
            </div>

            <div v-if="discardConfirming" class="delete-confirm" role="alertdialog" aria-label="确认放弃未保存修改">
              <p>当前内容还没有保存，确定放弃这些修改吗？</p>
              <div><button type="button" @click="discardConfirming = false">继续编辑</button><button type="button" class="danger" @click="closeSheet({ force: true })">放弃修改</button></div>
            </div>

            <div v-if="sheetMode === 'edit' && deleteConfirming" class="delete-confirm" role="alertdialog" aria-label="确认删除账单">
              <p>确定删除这笔账单吗？删除后当天和月份汇总会同步更新。</p>
              <div><button type="button" :disabled="deleting" @click="deleteConfirming = false">取消</button><button type="button" class="danger" :disabled="deleting" @click="removeDraft"><LoaderCircle v-if="deleting" class="accounting-spin" :size="16" />确认删除</button></div>
            </div>
            </div>

            <footer class="sheet-actions">
              <button v-if="sheetMode === 'edit' && !deleteConfirming" type="button" class="delete-button" :disabled="saving" @click="deleteConfirming = true"><Trash2 :size="17" aria-hidden="true" />删除</button>
              <span class="sheet-action-spacer"></span>
              <button type="button" class="cancel-button" :disabled="saving || deleting" @click="closeSheet()">取消</button>
              <button type="submit" class="save-button" :disabled="saving || deleting || bootstrapLoading"><LoaderCircle v-if="saving" class="accounting-spin" :size="17" /><span>{{ saving ? "保存中" : "保存" }}</span></button>
            </footer>
          </form>
        </section>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.accounting-page {
  --accounting-bg: #f3f6f8;
  --accounting-surface: #ffffff;
  --accounting-surface-soft: #f8fafc;
  --accounting-raised: #eef3f6;
  --accounting-text: #17212b;
  --accounting-text-soft: #475569;
  --accounting-muted: #64748b;
  --accounting-border: #dbe3e8;
  --accounting-primary: #0f766e;
  --accounting-on-primary: #ffffff;
  --accounting-primary-soft: #e6f6f2;
  --accounting-expense: #b45309;
  --accounting-expense-soft: #fff7ed;
  --accounting-income: #047857;
  --accounting-income-soft: #ecfdf5;
  --accounting-danger: #be123c;
  --accounting-holiday: #1d4ed8;
  --accounting-holiday-soft: #dbeafe;
  --accounting-workday: #b91c1c;
  --accounting-workday-soft: #fef2f2;
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 20px;
  background: var(--accounting-bg);
  color: var(--accounting-text);
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.08);
}

:global(html.dark .accounting-page) {
  --accounting-bg: #0f151b;
  --accounting-surface: #172027;
  --accounting-surface-soft: #1d2932;
  --accounting-raised: #24323c;
  --accounting-text: #f1f5f9;
  --accounting-text-soft: #cbd5e1;
  --accounting-muted: #94a3b8;
  --accounting-border: #33434f;
  --accounting-primary: #5eead4;
  --accounting-on-primary: #042f2e;
  --accounting-primary-soft: #153b39;
  --accounting-expense: #fdba74;
  --accounting-expense-soft: #3f2818;
  --accounting-income: #6ee7b7;
  --accounting-income-soft: #15372c;
  --accounting-danger: #fda4af;
  --accounting-holiday: #93c5fd;
  --accounting-holiday-soft: #172554;
  --accounting-workday: #fca5a5;
  --accounting-workday-soft: #450a0a;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.28);
}

button, input, select { font: inherit; }
button { touch-action: manipulation; }
.accounting-page button:not(:disabled) { cursor: pointer; }
.accounting-page :is(.accounting-state button, .save-button, .desktop-create-button, .accounting-calendar-day.is-selected, .accounting-calendar-day.is-selected .accounting-calendar-lunar) { color: var(--accounting-on-primary); }
.accounting-page input::placeholder { color: var(--accounting-muted); opacity: 1; }
button:focus-visible, input:focus-visible, select:focus-visible {
  outline: 2px solid var(--accounting-primary);
  outline-offset: 2px;
}

.accounting-toolbar {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) auto auto;
  align-items: center;
  gap: 14px;
  min-height: 76px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--accounting-border);
  background: color-mix(in srgb, var(--accounting-surface) 94%, transparent);
}
.accounting-heading, .accounting-date-button, .accounting-date-actions, .calendar-heading,
.summary-item span, .desktop-create-button, .mobile-create-button, .sheet-heading,
.kind-switch button, .sheet-actions, .delete-button, .delete-confirm div { display: flex; align-items: center; }
.accounting-heading { gap: 10px; min-width: 0; }
.accounting-heading-icon { display: grid; width: 42px; height: 42px; flex: 0 0 auto; place-items: center; border-radius: 13px; background: var(--accounting-primary-soft); color: var(--accounting-primary); }
.accounting-heading h1, .ledger-heading h2, .side-hero h2, .sheet-heading h2 { margin: 0; color: var(--accounting-text); font-weight: 800; }
.accounting-heading h1 { font-size: 18px; }
.accounting-heading p, .side-hero p, .side-note p, .sheet-heading p { margin: 2px 0 0; color: var(--accounting-muted); font-size: 12px; }
.accounting-date-button { min-height: 48px; gap: 9px; border: 1px solid var(--accounting-border); border-radius: 14px; background: var(--accounting-surface-soft); color: var(--accounting-text-soft); padding: 5px 11px; text-align: left; }
.accounting-date-button span { display: grid; }
.accounting-date-button strong { color: var(--accounting-text); font-size: 14px; }
.accounting-date-button small { color: var(--accounting-muted); font-size: 10px; }
.accounting-date-actions { gap: 7px; }
.accounting-icon-button, .accounting-today-button { display: grid; min-width: 44px; height: 44px; place-items: center; border: 1px solid var(--accounting-border); border-radius: 12px; background: var(--accounting-surface); color: var(--accounting-text-soft); transition: background 180ms ease, color 180ms ease, border-color 180ms ease; }
.accounting-page-switch { display: inline-flex; min-height: 44px; align-items: center; justify-content: center; gap: 6px; border: 1px solid var(--accounting-border); border-radius: 12px; background: var(--accounting-surface); color: var(--accounting-text-soft); padding: 0 12px; font-size: 12px; font-weight: 750; transition: background 180ms ease, color 180ms ease, border-color 180ms ease; }
.accounting-today-button { padding: 0 12px; font-size: 12px; font-weight: 750; }
.accounting-icon-button:hover:not(:disabled), .accounting-today-button:hover:not(:disabled), .accounting-page-switch:hover:not(:disabled) { border-color: var(--accounting-primary); background: var(--accounting-primary-soft); color: var(--accounting-primary); }
button:disabled { cursor: not-allowed; opacity: 0.52; }

.accounting-layout { display: grid; min-height: 0; flex: 1 1 0; grid-template-columns: minmax(244px, 0.78fr) minmax(0, 1.7fr) minmax(230px, 0.72fr); gap: 12px; padding: 12px; overflow: hidden; }
.bootstrap-alert { display: flex; align-items: center; justify-content: space-between; gap: 10px; border-bottom: 1px solid color-mix(in srgb, var(--accounting-danger) 30%, transparent); background: color-mix(in srgb, var(--accounting-danger) 9%, var(--accounting-surface)); color: var(--accounting-danger); padding: 8px 16px; font-size: 12px; }
.bootstrap-alert button { min-height: 36px; flex: 0 0 auto; border: 1px solid currentColor; border-radius: 9px; background: transparent; color: inherit; padding: 0 10px; font-weight: 750; }
.accounting-calendar-panel, .accounting-ledger-panel, .accounting-side-panel { min-height: 0; border: 1px solid var(--accounting-border); border-radius: 16px; background: var(--accounting-surface); }
.accounting-calendar-panel { padding: 12px; overflow-y: auto; }
.calendar-heading { justify-content: space-between; gap: 8px; }
.calendar-heading strong { font-size: 14px; }
.calendar-week-labels, .calendar-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.calendar-week-labels { margin-top: 10px; color: var(--accounting-muted); font-size: 10px; text-align: center; }
.calendar-week-labels span { padding: 5px 0; }
.calendar-grid { gap: 3px; }
.accounting-calendar-day { position: relative; display: flex; min-width: 0; min-height: 50px; flex-direction: column; align-items: center; justify-content: center; gap: 2px; border: 0; border-radius: 11px; background: transparent; color: var(--accounting-text-soft); font-weight: 700; line-height: 1.1; transition: background 160ms ease, color 160ms ease; }
.accounting-calendar-solar { font-size: 12px; font-variant-numeric: tabular-nums; }
.accounting-calendar-lunar { overflow: hidden; max-width: 100%; color: var(--accounting-muted); font-size: 10px; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
.accounting-calendar-day.is-blank { pointer-events: none; opacity: 1; }
.accounting-calendar-day.is-weekend:not(.is-selected):not(.is-today):not(.is-holiday):not(.is-workday-override) { background: var(--accounting-holiday-soft); color: var(--accounting-holiday); }
.accounting-calendar-day.is-weekend:not(.is-selected):not(.is-today):not(.is-holiday):not(.is-workday-override) .accounting-calendar-lunar { color: var(--accounting-holiday); }
.accounting-calendar-day.is-holiday:not(.is-selected):not(.is-today) { background: var(--accounting-holiday-soft); color: var(--accounting-holiday); }
.accounting-calendar-day.is-workday-override:not(.is-selected):not(.is-today) { background: var(--accounting-workday-soft); color: var(--accounting-workday); }
.accounting-calendar-lunar.is-holiday-label { color: var(--accounting-holiday); font-weight: 800; }
.accounting-calendar-lunar.is-workday-label { color: var(--accounting-workday); font-weight: 800; }
.accounting-calendar-day.is-today:not(.is-selected) { box-shadow: inset 0 0 0 1px var(--accounting-primary); color: var(--accounting-primary); }
.accounting-calendar-day.is-today.is-weekend:not(.is-selected),
.accounting-calendar-day.is-today.is-holiday:not(.is-selected) { box-shadow: inset 0 0 0 1px var(--accounting-holiday); color: var(--accounting-holiday); }
.accounting-calendar-day.is-today.is-workday-override:not(.is-selected) { box-shadow: inset 0 0 0 1px var(--accounting-workday); color: var(--accounting-workday); }
.accounting-calendar-day.is-selected { background: var(--accounting-primary); color: #fff; }
.accounting-calendar-day.is-today:not(.is-selected) .accounting-calendar-lunar,
.accounting-calendar-day.is-selected .accounting-calendar-lunar { color: currentColor; opacity: 0.82; }
:global(html.dark .accounting-calendar-day.is-selected) { color: #062925; }
.accounting-calendar-status-badge { position: absolute; top: 3px; left: 3px; display: grid; width: 14px; height: 14px; place-items: center; border-radius: 4px; color: #fff; font-size: 8px; font-weight: 850; line-height: 1; }
.accounting-calendar-status-badge.is-holiday { background: var(--accounting-holiday); }
.accounting-calendar-status-badge.is-workday { background: var(--accounting-workday); }
.accounting-calendar-record-dot { position: absolute; top: 6px; right: 5px; width: 4px; height: 4px; border-radius: 999px; background: currentColor; }
.accounting-calendar-legend { display: flex; min-height: 28px; align-items: center; justify-content: center; gap: 5px; color: var(--accounting-muted); font-size: 10px; }
.accounting-calendar-legend .accounting-calendar-status-badge.is-legend { position: static; flex: 0 0 auto; }
.accounting-calendar-legend span:nth-child(3) { margin-left: 5px; }
.calendar-loading { display: grid; height: 318px; place-items: center; color: var(--accounting-primary); }
.panel-inline-error { margin: 10px 0 0; color: var(--accounting-danger); font-size: 12px; }
.panel-inline-error.is-warning { color: var(--accounting-expense); }
.month-mini-summary { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--accounting-border); }
.month-mini-summary span { display: grid; gap: 3px; min-width: 0; }
.month-mini-summary small { color: var(--accounting-muted); font-size: 10px; }
.month-mini-summary strong { overflow: hidden; color: var(--accounting-text); font-size: 12px; text-overflow: ellipsis; }

.accounting-ledger-panel { container-type: inline-size; display: flex; min-width: 0; flex-direction: column; overflow: hidden; }
.day-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 12px 12px 0; }
.summary-item { display: grid; gap: 4px; min-width: 0; border-radius: 13px; padding: 10px 12px; background: var(--accounting-surface-soft); }
.summary-item span { gap: 5px; color: var(--accounting-muted); font-size: 11px; font-weight: 700; }
.summary-item strong { min-width: 0; font-size: 15px; overflow-wrap: anywhere; }
.summary-item.is-expense { background: var(--accounting-expense-soft); }
.summary-item.is-expense strong { color: var(--accounting-expense); }
.summary-item.is-income { background: var(--accounting-income-soft); }
.summary-item.is-income strong { color: var(--accounting-income); }
.ledger-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px; padding: 6px 12px; }
.ledger-heading h2 { font-size: 16px; white-space: nowrap; }
.kind-filter { display: flex; gap: 2px; padding: 3px; border-radius: 12px; background: var(--accounting-raised); }
.kind-filter button {
  display: inline-flex;
  min-height: 40px;
  min-width: 44px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--accounting-text-soft);
  padding: 0 10px;
  font-size: 12px;
  font-weight: 700;
}
.kind-filter span { font-variant-numeric: tabular-nums; font-weight: 600; }
.kind-filter button.active { background: var(--accounting-surface); color: var(--accounting-primary); box-shadow: 0 1px 5px rgb(15 23 42 / .1); }
.transaction-list { min-height: 0; flex: 1 1 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 12px 12px; }
.transaction-group { overflow: hidden; border: 1px solid var(--accounting-border); border-radius: 12px; background: var(--accounting-surface); }
.transaction-group + .transaction-group { margin-top: 8px; }
.transaction-period {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  margin: 0;
  padding: 0 10px;
  background: var(--accounting-primary-soft);
  color: var(--accounting-primary);
  font-size: 12px;
  font-weight: 750;
}
.transaction-period span { margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; }

/* 下拉刷新指示器：高度跟随拉动位移增长，把列表内容自然推下去。 */
.ptr-indicator {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: var(--ptr-distance, 0px);
  overflow: hidden;
  color: var(--accounting-muted);
  font-size: 11px;
  font-weight: 650;
  transition: height 140ms ease;
}

.ptr-indicator .is-spinning { animation: ptr-spin 900ms linear infinite; }

@keyframes ptr-spin { to { transform: rotate(360deg); } }
.transaction-row {
  display: grid;
  width: 100%;
  min-height: 48px;
  grid-template-columns: 32px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  border: 0;
  background: transparent;
  color: var(--accounting-text);
  padding: 5px 10px;
  text-align: left;
  transition: background 160ms ease;
}
.transaction-row + .transaction-row { border-top: 1px solid var(--accounting-border); }
.transaction-row:hover { background: var(--accounting-surface-soft); }
.transaction-row:focus-visible { outline-offset: -2px; border-radius: 8px; }
.transaction-row:active, .category-grid button:active, .accounting-icon-button:active:not(:disabled), .accounting-today-button:active:not(:disabled) { background: var(--accounting-raised); }
.transaction-icon, .category-grid button span { display: grid; place-items: center; border-radius: 12px; background: var(--accounting-raised); color: var(--accounting-text-soft); }
.transaction-icon { width: 32px; height: 32px; border-radius: 10px; }
[data-color="orange"], [data-color="amber"] { background: #fff1dc !important; color: #b45309 !important; }
[data-color="blue"], [data-color="cyan"] { background: #e8f4ff !important; color: #0369a1 !important; }
[data-color="violet"], [data-color="indigo"] { background: #f0edff !important; color: #6d28d9 !important; }
[data-color="pink"], [data-color="rose"], [data-color="red"] { background: #fff0f3 !important; color: #be123c !important; }
[data-color="emerald"], [data-color="green"], [data-color="teal"] { background: #e8faf3 !important; color: #047857 !important; }
:global(html.dark [data-color]) { filter: saturate(0.9) brightness(0.88); }
.transaction-main, .transaction-meta { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; gap: 1px; line-height: 1.3; }
.transaction-category { display: flex; align-items: baseline; gap: 6px; }
.transaction-category strong { flex-shrink: 0; font-size: 14px; }
.transaction-main small, .transaction-meta small { overflow: hidden; color: var(--accounting-text-soft); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.transaction-meta { text-align: right; font-variant-numeric: tabular-nums; }
.transaction-meta strong { font-size: 15px; white-space: nowrap; }
@container (max-width: 400px) {
  .kind-filter button { padding: 0 7px; }
  .transaction-row { gap: 7px; padding-inline: 8px; }
  .transaction-row.has-long-amount { grid-template-columns: 32px minmax(0, 1fr); }
  .has-long-amount .transaction-meta { grid-column: 1 / -1; display: flex; flex-flow: row-reverse wrap; justify-content: space-between; align-items: center; gap: 4px; }
}
@container (max-width: 350px) {
  .ledger-heading h2 { font-size: 14px; }
  .ledger-heading h2 span { display: none; }
  .kind-filter button { padding: 0 5px; gap: 3px; }
  .transaction-meta strong { font-size: 14px; }
}
@media (min-width: 821px) {
  @container (max-width: 350px) {
    .day-summary { gap: 4px; padding-inline: 6px; }
    .summary-item { padding-inline: 4px; }
    .summary-item strong { font-size: 13px; }
    .ledger-heading, .transaction-list { padding-inline: 6px; }
  }
}
.is-expense { color: var(--accounting-expense); }
.is-income { color: var(--accounting-income); }
.transaction-skeletons { display: grid; gap: 8px; padding: 8px; }
.transaction-skeleton { height: 48px; border-radius: 12px; background: linear-gradient(90deg, var(--accounting-raised), var(--accounting-surface-soft), var(--accounting-raised)); background-size: 200% 100%; animation: accounting-shimmer 1.2s linear infinite; }
.accounting-state { display: grid; min-height: 260px; place-items: center; align-content: center; gap: 8px; color: var(--accounting-muted); padding: 24px; text-align: center; }
.accounting-state strong { color: var(--accounting-text); font-size: 14px; }
.accounting-state p { max-width: 320px; margin: 0; font-size: 12px; }
.accounting-state button { min-height: 44px; margin-top: 4px; border: 0; border-radius: 12px; background: var(--accounting-primary); color: #fff; padding: 0 18px; font-weight: 750; }

.accounting-side-panel { display: flex; flex-direction: column; justify-content: space-between; padding: 16px; }
.side-hero-icon { display: grid; width: 48px; height: 48px; place-items: center; border-radius: 15px; background: var(--accounting-primary-soft); color: var(--accounting-primary); }
.side-hero h2 { margin-top: 18px; font-size: 17px; }
.side-hero p { margin-top: 8px; line-height: 1.65; }
.desktop-create-button, .mobile-create-button { justify-content: center; gap: 7px; border: 0; background: var(--accounting-primary); color: #fff; font-weight: 800; box-shadow: 0 10px 22px color-mix(in srgb, var(--accounting-primary) 24%, transparent); }
.desktop-create-button { width: 100%; min-height: 46px; margin-top: 18px; border-radius: 13px; }
.side-note { border-radius: 13px; background: var(--accounting-surface-soft); padding: 12px; }
.side-note strong { font-size: 13px; }
.mobile-create-button { display: none; }

.accounting-sheet-backdrop { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: rgba(2, 6, 23, 0.52); padding: 20px; backdrop-filter: blur(3px); }
.accounting-sheet { width: min(540px, 100%); max-height: min(760px, calc(100dvh - 40px)); overflow-y: auto; border: 1px solid var(--accounting-border); border-radius: 22px; background: var(--accounting-surface); color: var(--accounting-text); box-shadow: 0 28px 70px rgba(2, 6, 23, 0.32); }
.sheet-heading { justify-content: space-between; gap: 12px; padding: 16px 18px 10px; }
.sheet-heading h2 { font-size: 18px; }
.accounting-form { display: grid; gap: 14px; padding: 4px 18px 18px; }
.accounting-form-scroll { display: contents; }
.kind-switch { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; border-radius: 13px; background: var(--accounting-raised); }
.kind-switch button { justify-content: center; gap: 6px; min-height: 44px; border: 0; border-radius: 10px; background: transparent; color: var(--accounting-muted); font-weight: 750; }
.kind-switch button.active { background: var(--accounting-surface); color: var(--accounting-primary); box-shadow: 0 2px 10px rgba(15, 23, 42, 0.08); }
.amount-field, .form-grid label { display: grid; gap: 6px; }
.amount-field > span:first-child, .form-grid label > span, .category-fieldset legend { color: var(--accounting-text-soft); font-size: 12px; font-weight: 750; }
.amount-input-wrap { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; border-bottom: 2px solid var(--accounting-border); padding: 2px 4px 7px; }
.amount-input-wrap:focus-within { border-color: var(--accounting-primary); }
.amount-input-wrap b { color: var(--accounting-primary); font-size: 24px; }
.amount-input-wrap input { min-width: 0; border: 0; outline: 0; background: transparent; color: var(--accounting-text); padding: 0 8px; font-size: 34px; font-weight: 800; font-variant-numeric: tabular-nums; }
.amount-input-wrap input::placeholder { color: var(--accounting-border); }
.category-fieldset { min-width: 0; margin: 0; border: 0; padding: 0; }
.category-fieldset legend { margin-bottom: 7px; }
.category-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 7px; }
.category-grid.is-quick-expense { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.category-grid.is-income { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.category-grid button { display: grid; min-width: 0; min-height: 64px; place-items: center; align-content: center; gap: 4px; border: 1px solid transparent; border-radius: 12px; background: var(--accounting-surface-soft); color: var(--accounting-text-soft); }
.category-grid button span { width: 31px; height: 31px; }
.category-grid button small { overflow: hidden; width: 100%; font-size: 10px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.category-grid button.active { border-color: var(--accounting-primary); background: var(--accounting-primary-soft); color: var(--accounting-primary); }
.category-toggle { display: flex; min-height: 44px; align-items: center; justify-content: center; gap: 4px; width: 100%; margin-top: 3px; border: 0; background: transparent; color: var(--accounting-muted); font-size: 12px; font-weight: 750; }
.category-toggle:hover { color: var(--accounting-primary); }
.form-grid { display: grid; grid-template-columns: 1.2fr 1fr 0.8fr; gap: 10px; }
.form-grid select, .form-grid input { width: 100%; min-width: 0; min-height: 44px; border: 1px solid var(--accounting-border); border-radius: 11px; background: var(--accounting-surface-soft); color: var(--accounting-text); padding: 0 10px; outline: 0; }
.form-grid select:focus, .form-grid input:focus { border-color: var(--accounting-primary); }
.note-field { grid-column: 1 / -1; }
.delete-confirm { display: grid; gap: 10px; border: 1px solid color-mix(in srgb, var(--accounting-danger) 34%, transparent); border-radius: 12px; background: color-mix(in srgb, var(--accounting-danger) 8%, transparent); padding: 11px; }
.delete-confirm p { margin: 0; color: var(--accounting-text-soft); font-size: 12px; line-height: 1.5; }
.delete-confirm div { justify-content: flex-end; gap: 8px; }
.delete-confirm button, .sheet-actions button { min-height: 42px; border-radius: 11px; padding: 0 14px; font-weight: 750; }
.delete-confirm button { border: 1px solid var(--accounting-border); background: var(--accounting-surface); color: var(--accounting-text-soft); }
.delete-confirm button.danger { display: flex; align-items: center; gap: 6px; border-color: transparent; background: var(--accounting-danger); color: #fff; }
.sheet-actions { gap: 8px; padding-top: 2px; }
.sheet-action-spacer { flex: 1; }
.delete-button { gap: 6px; border: 0; background: transparent; color: var(--accounting-danger); }
.cancel-button { border: 1px solid var(--accounting-border); background: var(--accounting-surface); color: var(--accounting-text-soft); }
.save-button { display: flex; min-width: 98px; align-items: center; justify-content: center; gap: 6px; border: 0; background: var(--accounting-primary); color: #fff; }
.accounting-toast { position: fixed; z-index: 60; left: 50%; bottom: max(24px, calc(12px + env(safe-area-inset-bottom))); max-width: calc(100vw - 32px); transform: translateX(-50%); border-radius: 12px; background: #0f766e; color: #fff; padding: 11px 16px; font-size: 13px; font-weight: 750; box-shadow: 0 14px 30px rgba(2, 6, 23, 0.25); }
.accounting-toast.is-error { top: max(12px, env(safe-area-inset-top)); bottom: auto; margin: 0; width: max-content; background: #9f1239; pointer-events: none; }
.accounting-spin { animation: accounting-spin 0.8s linear infinite; }

.accounting-sheet-enter-active, .accounting-sheet-leave-active, .accounting-toast-enter-active, .accounting-toast-leave-active { transition: opacity 180ms ease; }
.accounting-sheet-enter-from, .accounting-sheet-leave-to, .accounting-toast-enter-from, .accounting-toast-leave-to { opacity: 0; }
.accounting-sheet-enter-active .accounting-sheet, .accounting-sheet-leave-active .accounting-sheet { transition: transform 200ms ease; }
.accounting-sheet-enter-from .accounting-sheet, .accounting-sheet-leave-to .accounting-sheet { transform: translateY(18px); }
@keyframes accounting-spin { to { transform: rotate(360deg); } }
@keyframes accounting-shimmer { to { background-position: -200% 0; } }

@media (max-width: 1180px) {
  .accounting-layout { grid-template-columns: minmax(230px, 0.8fr) minmax(0, 1.6fr); }
  .accounting-side-panel { display: none; }
  .accounting-page-switch { width: 44px; padding: 0; }
  .accounting-page-switch span { display: none; }
}

@media (min-width: 821px) and (max-width: 1180px) {
  .mobile-create-button { display: inline-flex; height: 44px; padding: 0 12px; border-radius: 12px; color: var(--accounting-on-primary); font-size: 13px; white-space: nowrap; }
  .accounting-toolbar { grid-template-columns: minmax(0, 1fr) auto auto; }
  .accounting-heading p { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
@media (min-width: 821px) and (max-width: 980px) {
  .accounting-toolbar { gap: 6px; padding-inline: 10px; }
  .accounting-heading-icon { display: none; }
  .accounting-heading h1 { font-size: 16px; }
  .accounting-date-actions { gap: 3px; }
  .accounting-date-button { padding-inline: 5px; gap: 4px; }
  .accounting-today-button, .mobile-create-button { padding-inline: 6px; }
}

@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .accounting-page { border: 0; border-radius: 0; box-shadow: none; }
  .accounting-toolbar { grid-template-columns: minmax(0, 1fr) auto; gap: 7px; min-height: 66px; padding: 7px max(9px, env(safe-area-inset-right)) 7px max(9px, env(safe-area-inset-left)); }
  .accounting-heading { display: none; }
  .accounting-page-switch { display: none; }
  .accounting-date-button { min-width: 0; border-color: transparent; background: transparent; padding: 3px 5px; }
  .accounting-date-button strong { font-size: 15px; }
  .accounting-date-actions { gap: 2px; }
  .accounting-icon-button, .accounting-today-button { min-width: 44px; height: 44px; border-color: transparent; background: transparent; }
  .accounting-today-button { padding: 0 7px; }
  .accounting-layout { display: flex; min-height: 0; flex: 1 1 0; flex-direction: column; gap: 0; padding: 0; }
  .accounting-calendar-panel { display: none; flex: 0 0 auto; max-height: min(58dvh, 420px); border-width: 0 0 1px; border-radius: 0; padding: 8px 10px 11px; }
  .accounting-calendar-panel.is-mobile-open { display: block; }
  .accounting-calendar-day { min-height: 52px; }
  .calendar-loading { height: 330px; }
  .month-mini-summary { display: none; }
  .accounting-ledger-panel { flex: 1 1 0; border: 0; border-radius: 0; background: var(--accounting-bg); }
  .day-summary { gap: 6px; padding: 8px 9px 0; }
  .summary-item { padding: 8px 9px; }
  .summary-item span { font-size: 10px; }
  .summary-item strong { font-size: 13px; }
  .kind-filter button { min-height: 44px; }
  .transaction-list { padding-inline: max(8px, env(safe-area-inset-left)) max(8px, env(safe-area-inset-right)); }
  .transaction-row { min-height: 51px; }
  .bootstrap-alert button { min-height: 44px; }
  .mobile-create-button { position: fixed; z-index: 24; right: max(16px, env(safe-area-inset-right)); bottom: max(16px, calc(10px + env(safe-area-inset-bottom))); display: flex; min-width: 132px; min-height: 50px; border-radius: 16px; }
  .accounting-toast { bottom: max(82px, calc(70px + env(safe-area-inset-bottom))); }
  .accounting-sheet-backdrop { align-items: flex-end; padding: 0; }
  .accounting-sheet { display: flex; width: 100%; max-height: min(86dvh, 680px, calc(100% - 8px)); flex-direction: column; overflow: hidden; border-width: 1px 0 0; border-radius: 24px 24px 0 0; }
  .accounting-sheet-enter-from .accounting-sheet, .accounting-sheet-leave-to .accounting-sheet { transform: translateY(100%); }
  .sheet-heading { flex: 0 0 auto; padding: 12px 14px 7px; }
  .accounting-form { display: flex; min-height: 0; flex: 1 1 auto; flex-direction: column; gap: 0; padding: 0; }
  .accounting-form-scroll { display: grid; min-height: 0; flex: 1 1 auto; gap: 10px; overflow-y: auto; overscroll-behavior: contain; scroll-padding-block: 12px calc(16px + env(safe-area-inset-bottom)); padding: 2px 14px 12px; -webkit-overflow-scrolling: touch; }
  .amount-input-wrap input { font-size: 28px; }
  .category-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 5px; }
  .category-grid button { min-height: 52px; }
  .form-grid { grid-template-columns: 1.1fr 1fr; }
  .form-grid select, .form-grid input { font-size: 16px; }
  .form-grid label:nth-child(3), .note-field { grid-column: auto; }
  .sheet-actions { flex: 0 0 auto; border-top: 1px solid var(--accounting-border); background: var(--accounting-surface); padding: 10px max(14px, env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left)); box-shadow: 0 -8px 20px color-mix(in srgb, var(--accounting-text) 7%, transparent); }
  .sheet-actions button { min-height: 44px; }
}

@media (max-width: 359.98px) {
  .accounting-toolbar { grid-template-columns: minmax(0, 1fr); }
  .accounting-date-actions { justify-content: space-between; }
  .accounting-toolbar { min-height: 112px; }
  .day-summary { grid-template-columns: 1fr 1fr; }
  .summary-item.is-net { display: none; }
  .category-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}

@media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .accounting-sheet { width: min(620px, calc(100vw - 32px)); max-height: calc(100% - 20px); border: 1px solid var(--accounting-border); border-radius: 20px; }
  .accounting-sheet-backdrop { align-items: center; padding: 10px; }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { scroll-behavior: auto !important; transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .accounting-toolbar { background: var(--accounting-surface); }
  .day-summary { gap: 8px; padding: 12px 12px 0; }
  .summary-item { min-width: 0; padding: 12px 10px; border: 1px solid var(--accounting-border); border-radius: 16px; box-shadow: var(--mobile-card-shadow); }
  .summary-item.is-expense { background: linear-gradient(145deg, var(--accounting-expense-soft), var(--accounting-surface)); }
  .summary-item.is-income { background: linear-gradient(145deg, var(--accounting-income-soft), var(--accounting-surface)); }
  .summary-item span, .accounting-date-button small { font-size: 12px; }
  .summary-item strong { font-size: clamp(16px, 4.5vw, 20px); line-height: 1.4; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .mobile-create-button { background: linear-gradient(135deg, #0f766e, #115e59); color: #fff; box-shadow: 0 8px 24px rgb(15 118 110 / .28); }
  html.dark .mobile-create-button { background: linear-gradient(135deg, #5eead4, #99f6e4); color: #042f2e; }
  .accounting-sheet { border-top: 1px solid var(--accounting-border); }
}
@media (max-width: 820px) and (max-height: 650px) {
  .accounting-state { min-height: 150px; padding: 16px; }
  .accounting-state button { display: none; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .accounting-page, html.dark .accounting-page {
    position: relative;
    --accounting-bg: var(--mobile-surface-soft, #f5f8fc);
    --accounting-surface: var(--mobile-surface, #ffffff);
    --accounting-text: var(--mobile-text, #243449);
    --accounting-muted: var(--mobile-muted, #52637a);
    --accounting-border: var(--mobile-border, #dce5ee);
  }
  .accounting-ledger-panel { margin-bottom: calc(76px + env(safe-area-inset-bottom)); }
  .transaction-list { padding-bottom: 12px; }
  .mobile-create-button {
    position: absolute;
    right: calc(16px + env(safe-area-inset-right));
    bottom: calc(12px + env(safe-area-inset-bottom));
    min-width: 120px;
    min-height: 48px;
    border-radius: 14px;
  }
  .accounting-sheet-backdrop { padding-top: calc(12px + env(safe-area-inset-top)); }
  .accounting-sheet { max-height: 100%; }
  .accounting-form-scroll { padding-inline: max(14px, env(safe-area-inset-left)) max(14px, env(safe-area-inset-right)); }
}
@media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .accounting-sheet-backdrop { padding: 12px max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)); }
  .accounting-sheet { max-height: 100%; width: min(620px, 100%); }
  .accounting-form-scroll { padding-inline: 14px; }
  .sheet-actions { padding-bottom: 10px; }
}
@media (max-width: 820px) and (orientation: landscape) and (max-height: 500px),
       (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  /* 横屏把新建入口放回日期栏，明细独立滚动到最后一笔。 */
  .accounting-toolbar { flex: none; min-height: 0; padding-block: 2px; }
  .accounting-date-button { min-height: 44px; padding-block: 0; }
  .mobile-create-button {
    position: static;
    min-width: 0;
    min-height: 44px;
    margin-left: 4px;
    box-shadow: 0 2px 6px rgb(15 118 110 / .16);
    padding-inline: 12px;
    border-radius: 12px;
    font-size: 14px;
    white-space: nowrap;
  }
  .accounting-layout { flex-direction: row; }
  .accounting-calendar-panel.is-mobile-open { width: min(320px, 42vw); max-height: none; border-width: 0 1px 0 0; }
  .accounting-ledger-panel {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto auto minmax(0, 1fr);
    margin-bottom: env(safe-area-inset-bottom);
  }
  .day-summary { gap: 6px; padding: 6px 8px 6px max(8px, env(safe-area-inset-left)); }
  .summary-item { gap: 0; align-content: center; padding: 4px 8px; border-radius: 12px; }
  .summary-item strong { font-size: clamp(16px, 2.3vw, 18px); }
  .ledger-heading { padding: 4px max(8px, env(safe-area-inset-right)) 4px 0; }
  .ledger-heading h2 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .transaction-list { grid-column: 1 / -1; grid-row: 3; }
  @media (max-width: 479px) {
    .accounting-date-button { gap: 3px; padding-inline: 0; white-space: nowrap; }
    .accounting-date-button small, .accounting-date-button > svg:first-child, .mobile-create-button > svg { display: none; }
    .mobile-create-button { padding-inline: 8px; }
  }
  /* 展开月历后按账单栏实际宽度换行。 */
  @container (max-width: 539px) {
    .day-summary, .ledger-heading { grid-column: 1 / -1; }
    .day-summary { padding-block: 4px 0; }
    .ledger-heading { justify-content: center; padding-block: 2px; }
    .summary-item { padding: 2px 4px; }
    .summary-item strong { font-size: 14px; }
  }
}

</style>
