<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  CalendarDays,
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  PartyPopper,
  Pencil,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Sun,
  Cloud,
  CloudRain,
  CloudSun,
  CloudDrizzle,
  CloudSnow,
  CloudFog,
  CloudLightning,
  Quote,
  RefreshCw,
  Briefcase,
  Coffee,
  Clock,
  WalletCards,
  Plus,
  ArrowRight,
  AppWindow,
  Code2,
  FileText,
  FolderOpen,
  LoaderCircle,
  Terminal,
  Moon,
  Notebook,
  ListChecks,
  Newspaper
} from "@lucide/vue";
import {
  getChinaStatutoryHoliday,
  getStatutoryHolidayExtended,
  getYearStatutoryHolidays,
  getChineseLunarInfo
} from "../utils/chinaHolidays.js";
import { getScopedStorageItem, setScopedStorageItem } from "../utils/userStorage.js";
import { DEFAULT_WORK_SCHEDULE, WORK_SALARY_MODES, cloneWorkSchedule, validateWorkSchedule, normalizeWorkSchedule } from "../../../shared/workPreferences.mjs";
import { showAppToast } from "../utils/appToast.js";
import { useMobileVisualViewport } from "../utils/useMobileVisualViewport.js";
import { calculateWorkEarnings, formatWorkMoney, formatWorkedDuration } from "../utils/workEarnings.js";
import { calculateWorkProgressSegments } from "../utils/workProgress.js";
import { useCalendarFisheye } from "../utils/useCalendarFisheye.js";
import {
  deleteHolidayOverride,
  getHolidayOverrides,
  saveHolidayOverride,
  getWeatherForecast,
  updateCurrentUserTimeEvents,
  getCurrentUserWorkPreferences,
  updateCurrentUserWorkPreferences,
  launchDesktopApp,
  listDesktopApps,
  createDesktopApp,
  updateDesktopApp,
  deleteDesktopApp,
  createAccountingTransaction,
  getAccountingBootstrap,
  createPersonalTodo
} from "../api/client.js";

import PixelPet from "./PixelPet.vue";
import PixelPetSprite from "./PixelPetSprite.vue";
import PetCompanionWidget from "./PetCompanionWidget.vue";
import PetCompanionSettings from "./PetCompanionSettings.vue";
import IosBottomSheet from "./IosBottomSheet.vue";

const props = defineProps({
  weatherSession: { type: Object, default: null },
  petSession: { type: Object, default: null },
  petActive: { type: Boolean, default: true },
  sessionToken: {
    type: String,
    required: true
  },
  storageScope: {
    type: String,
    default: "anonymous"
  },
  sessionIdleMinutes: {
    type: [Number, Object],
    default: 10
  },
  canManageHolidays: {
    type: Boolean,
    default: false
  },
  currentUser: {
    type: Object,
    default: null
  }
});

const emit = defineEmits(["view-weather", "refresh-user", "navigate", "open-pet-room"]);

const pixelPetRef = ref(null);
const petSettingsRef = ref(null);
const petSettingsToggleRef = ref(null);
const housePetActive = computed(() => props.petSession?.state.enabled && props.petSession.state.homeMode === "house");
function openPetSettings() { if (props.petSession?.state.enabled) petSettingsRef.value?.open(petSettingsToggleRef.value); else handleCyclePet(); }
const currentPetType = ref(getScopedStorageItem("ma_selected_pet", props.storageScope) || "pony");

const currentPetLabel = computed(() => ({pony:"小马",cat:"小猫",dino:"小恐龙",dog:"小狗",transformer:"机器人"}[currentPetType.value] || "经典形象"));

const petEmojiMap = {
  pony: "🦄",
  cat: "🐱",
  dino: "🦖",
  dog: "🐶",
  transformer: "🤖"
};

const currentPetEmoji = computed(() => {
  return pixelPetRef.value?.currentPetEmoji || petEmojiMap[currentPetType.value] || "🦄";
});

function onPetUpdated(pet) {
  if (pet) {
    currentPetType.value = pet;
  }
}

function handleCyclePet() {
  if (pixelPetRef.value?.cyclePet) {
    pixelPetRef.value.cyclePet();
    if (pixelPetRef.value.petType) {
      currentPetType.value = pixelPetRef.value.petType;
    }
  }
}

watch(
  () => props.storageScope,
  (newScope) => {
    currentPetType.value = getScopedStorageItem("ma_selected_pet", newScope) || "pony";
  }
);

const currentTime = ref(new Date());
const displayedMonth = ref(startOfMonth(new Date()));
const isHolidaySettingsOpen = ref(false);
const activeHolidayTab = ref("statutory"); // "statutory" | "overrides"
const targetedCalendarDate = ref("");
let targetedTimer = 0;
const holidayOverrides = ref([]);
const holidayForm = ref(createHolidayForm());
const holidayConfigLoading = ref(true);
const holidayConfigSaving = ref(false);
const holidayConfigError = ref("");
const editingHolidayDate = ref("");
const desktopApps = ref([]);
const desktopAppsLoading = ref(true);
const desktopAppsError = ref("");
const launchingDesktopAppId = ref("");
const isDesktopAppsEnabled = import.meta.env.DEV;
const desktopAppsOpenStorageKey = "ma-light.desktop-apps-open";
const isDesktopAppsOpen = ref(getDesktopAppsOpenPreference());
const isDesktopAppsUiReady = ref(false);
const isDesktopAppsManagerOpen = ref(false);
const desktopAppSaving = ref(false);
const desktopAppReordering = ref(false);
const desktopAppFormError = ref("");
const desktopAppForm = ref(createDesktopAppForm());
const weekLabels = ["一", "二", "三", "四", "五", "六", "日"];
let timerId = 0;
let desktopAppsUiReadyFrame = 0;

const confirmModal = ref({
  visible: false,
  title: "确认删除",
  message: "确定要执行删除操作吗？",
  resolve: null
});

function showConfirm(title, message) {
  return new Promise((resolve) => {
    confirmModal.value = {
      visible: true,
      title: title || "确认删除",
      message: message || "确定要执行删除操作吗？",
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

const digitalTime = computed(() => {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(currentTime.value);
});

const dateLine = computed(() => {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long"
  }).format(currentTime.value);
});


// 💡 名人名言/金句数据（30 条经典中英文双语金句）
const FAMOUS_QUOTES = [
  { content: "每一个不曾起舞的日子，都是对生命的辜负。", author: "尼采", category: "励志" },
  { content: "Talk is cheap. Show me the code.", author: "Linus Torvalds", category: "极客" },
  { content: "Stay hungry, stay foolish.", author: "Steve Jobs", category: "智慧" },
  { content: "世界上只有一种真正的英雄主义，那就是认清生活的真相后依然热爱它。", author: "罗曼·罗兰", category: "人生" },
  { content: "First, solve the problem. Then, write the code.", author: "John Johnson", category: "极客" },
  { content: "合抱之木，生于毫末；九层之台，起于累土；千里之行，始于足下。", author: "老子", category: "成长" },
  { content: "如果你想走得快，就一个人走；如果你想走得远，就一起走。", author: "非洲谚语", category: "团队" },
  { content: "One of my most productive days was throwing away 1000 lines of code.", author: "Ken Thompson", category: "幽默" },
  { content: "Make it work, make it right, make it fast.", author: "Kent Beck", category: "极客" },
  { content: "Simplicity is the ultimate sophistication.", author: "Leonardo da Vinci", category: "艺术" },
  { content: "路漫漫其修远兮，吾将上下而求索。", author: "屈原", category: "追求" },
  { content: "The best way to predict the future is to invent it.", author: "Alan Kay", category: "智慧" },
  { content: "生命不止，奋斗不息。", author: "卡莱尔", category: "励志" },
  { content: "Complexity is the enemy of execution.", author: "Tony Robbins", category: "智慧" },
  { content: "代码如诗，岁月如歌。", author: "佚名", category: "感悟" },
  { content: "把简单的事情做好就是不简单，把平凡的事情做好就是不平凡。", author: "歌德", category: "成长" },
  { content: "Any fool can write code that a computer can understand. Good programmers write code that humans can understand.", author: "Martin Fowler", category: "极客" },
  { content: "人生就像滚雪球，最重要是发现很湿的雪和很长的坡。", author: "巴菲特", category: "人生" },
  { content: "博观而约取，厚积而薄发。", author: "苏轼", category: "成长" },
  { content: "You might not need that framework.", author: "现代前端名言", category: "幽默" },
  { content: "心之所向，素履以往，生如逆旅，一苇以航。", author: "七堇年", category: "感悟" },
  { content: "Deleted code is clean code.", author: "佚名", category: "极客" },
  { content: "天下难事，必作于易；天下大事，必作于细。", author: "韩非子", category: "智慧" },
  { content: "Before software can be reusable it first has to be usable.", author: "Ralph Johnson", category: "极客" },
  { content: "世上无难事，只要肯登攀。", author: "毛泽东", category: "励志" },
  { content: "There are only two hard things in CS: cache invalidation and naming things.", author: "Phil Karlton", category: "幽默" },
  { content: "不积跬步，无以至千里；不积小流，无以成江海。", author: "荀子", category: "成长" },
  { content: "Simplicity is the soul of efficiency.", author: "Austin Freeman", category: "极客" },
  { content: "临渊羡鱼，不如退而结网。", author: "董仲舒", category: "成长" },
  { content: "Software and cathedrals are much the same – first we build them, then we pray.", author: "佚名", category: "幽默" }
];

const quoteIndex = ref(0);

const displayQuote = computed(() => {
  return FAMOUS_QUOTES[quoteIndex.value];
});

function initQuote() {
  const day = currentTime.value.getDate();
  const month = currentTime.value.getMonth();
  const year = currentTime.value.getFullYear();
  quoteIndex.value = (day + month * 31 + year) % FAMOUS_QUOTES.length;
}

function refreshQuote() {
  if (FAMOUS_QUOTES.length <= 1) return;
  let nextIdx = quoteIndex.value;
  while (nextIdx === quoteIndex.value) {
    nextIdx = Math.floor(Math.random() * FAMOUS_QUOTES.length);
  }
  quoteIndex.value = nextIdx;
}


const monthTitle = computed(() => {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long"
  }).format(displayedMonth.value);
});

const currentYearStatutoryHolidays = computed(() => {
  return getYearStatutoryHolidays(displayedMonth.value.getFullYear());
});

const monthHolidaysSummary = computed(() => {
  const currentMonthNum = displayedMonth.value.getMonth() + 1;
  const currentYearNum = displayedMonth.value.getFullYear();
  const pad = (n) => String(n).padStart(2, "0");
  const monthPrefix = `${currentYearNum}-${pad(currentMonthNum)}`;

  const summaries = [];

  // 1. 本月的法定节假日
  for (const h of currentYearStatutoryHolidays.value) {
    if (h.month === currentMonthNum) {
      summaries.push({
        type: "statutory",
        name: h.fullName,
        label: `${h.rangeText} (休${h.daysCount}天)`,
        targetDate: h.firstDate,
        badgeText: "法定假"
      });
    }
  }

  // 2. 本月的人工配置假期或调休
  for (const item of sortedHolidayOverrides.value) {
    if (item.date.startsWith(monthPrefix)) {
      summaries.push({
        type: item.type,
        name: item.name,
        label: `${item.date.slice(5)} (${item.type === "holiday" ? "放假" : "调休"})`,
        targetDate: item.date,
        badgeText: item.type === "holiday" ? "公司假" : "调休"
      });
    }
  }

  return summaries;
});

const sortedHolidayOverrides = computed(() => {
  return [...holidayOverrides.value].sort((left, right) => left.date.localeCompare(right.date));
});

const isEditingHoliday = computed(() => Boolean(editingHolidayDate.value));

const isViewingCurrentMonth = computed(() => {
  return (
    displayedMonth.value.getFullYear() === currentTime.value.getFullYear() &&
    displayedMonth.value.getMonth() === currentTime.value.getMonth()
  );
});

function focusDate(targetDateStr) {
  if (!targetDateStr) return;
  const parts = targetDateStr.split("-").map(Number);
  if (parts.length === 3) {
    displayedMonth.value = new Date(parts[0], parts[1] - 1, 1);
  }
  targetedCalendarDate.value = targetDateStr;

  nextTick(() => {
    const el = document.querySelector(`[data-date="${targetDateStr}"]`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });

  window.clearTimeout(targetedTimer);
  targetedTimer = window.setTimeout(() => {
    targetedCalendarDate.value = "";
  }, 3500);
}

// --- 本月假期横向标签栏滚动与触控支持 ---
const monthHolidaysBarRef = ref(null);
const canScrollHolidaysLeft = ref(false);
const canScrollHolidaysRight = ref(false);

function checkHolidaysBarScroll() {
  const el = monthHolidaysBarRef.value;
  if (!el) {
    canScrollHolidaysLeft.value = false;
    canScrollHolidaysRight.value = false;
    return;
  }
  canScrollHolidaysLeft.value = el.scrollLeft > 4;
  canScrollHolidaysRight.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 6;
}

function scrollHolidaysBar(direction) {
  const el = monthHolidaysBarRef.value;
  if (!el) return;
  const distance = Math.max(120, Math.floor(el.clientWidth * 0.6));
  el.scrollBy({ left: direction * distance, behavior: "smooth" });
  window.setTimeout(checkHolidaysBarScroll, 280);
}

function onHolidaysBarWheel(e) {
  const el = monthHolidaysBarRef.value;
  if (!el) return;
  if (el.scrollWidth > el.clientWidth) {
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta !== 0) {
      el.scrollLeft += delta;
      checkHolidaysBarScroll();
      if (e.cancelable) e.preventDefault();
    }
  }
}

// 针对 PC 鼠标按住拖拽滑动支持
let isHolidaysDragging = false;
let holidaysDragStartX = 0;
let holidaysDragStartScroll = 0;
let holidaysHasDragged = false;

function onHolidaysBarMouseDown(e) {
  if (e.button !== 0) return; // 仅左键响应
  const el = monthHolidaysBarRef.value;
  if (!el) return;
  isHolidaysDragging = true;
  holidaysHasDragged = false;
  holidaysDragStartX = e.clientX;
  holidaysDragStartScroll = el.scrollLeft;
  window.addEventListener("mousemove", onHolidaysBarMouseMove);
  window.addEventListener("mouseup", onHolidaysBarMouseUp);
}

function onHolidaysBarMouseMove(e) {
  if (!isHolidaysDragging) return;
  const el = monthHolidaysBarRef.value;
  if (!el) return;
  const deltaX = e.clientX - holidaysDragStartX;
  if (Math.abs(deltaX) > 4) {
    holidaysHasDragged = true;
  }
  el.scrollLeft = holidaysDragStartScroll - deltaX;
  checkHolidaysBarScroll();
}

function onHolidaysBarMouseUp() {
  isHolidaysDragging = false;
  window.removeEventListener("mousemove", onHolidaysBarMouseMove);
  window.removeEventListener("mouseup", onHolidaysBarMouseUp);
  window.setTimeout(() => {
    holidaysHasDragged = false;
  }, 60);
}

function onChipClick(targetDate) {
  if (holidaysHasDragged) return;
  focusDate(targetDate);
}

watch(
  [() => monthHolidaysSummary.value.length, displayedMonth],
  () => {
    nextTick(() => {
      checkHolidaysBarScroll();
    });
  },
  { flush: "post" }
);

function focusDateAndClose(targetDateStr) {
  closeHolidaySettings();
  focusDate(targetDateStr);
}

function prefillHolidayOverride(dateStr, defaultName) {
  activeHolidayTab.value = "overrides";
  holidayForm.value = {
    date: dateStr,
    type: "holiday",
    name: defaultName ? `${defaultName}调休` : "公司放假"
  };
  editingHolidayDate.value = "";
}

const calendarDays = computed(() => {
  const date = displayedMonth.value;
  const today = currentTime.value;
  const year = date.getFullYear();
  const month = date.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const leadingBlanks = getChineseWeekNumber(firstDay) - 1;
  const days = [];

  for (let index = 0; index < leadingBlanks; index += 1) {
    days.push({
      key: `blank-start-${index}`,
      day: "",
      isBlank: true,
      isWeekend: false,
      isToday: false
    });
  }

  for (let day = 1; day <= lastDay.getDate(); day += 1) {
    const dayDate = new Date(year, month, day);
    const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const week = getChineseWeekNumber(dayDate);
    const lunarInfo = getChineseLunarInfo(dayDate);
    const statutoryHoliday = getStatutoryHolidayExtended(dayDate, lunarInfo);
    const override = getHolidayOverride(dayDate);
    const isWorkdayOverride = override?.type === "workday";
    const holiday = override?.type === "holiday"
      ? {
          name: override.name || "公司放假",
          source: "custom"
        }
      : isWorkdayOverride
        ? null
        : statutoryHoliday;
    const displayLabel = isWorkdayOverride
      ? override.name || "调休上班"
      : holiday?.name ?? lunarInfo.label;

    days.push({
      key: `day-${day}`,
      dateKey,
      day,
      lunarText: displayLabel,
      holidayName: holiday?.name ?? "",
      ariaLabel: isWorkdayOverride
        ? `${day}日，农历${lunarInfo.label}，人工配置为调休上班`
        : holiday
          ? `${day}日，农历${lunarInfo.label}，${holiday.name}，放假`
          : `${day}日，农历${lunarInfo.label}`,
      isBlank: false,
      isWeekend: week >= 6,
      isToday: isSameDate(dayDate, today),
      isHoliday: Boolean(holiday),
      isWorkdayOverride,
      holidaySource: override ? "custom" : statutoryHoliday ? (statutoryHoliday.isConnectedWeekend ? "statutory-connected" : "statutory") : ""
    });
  }

  const trailingBlanks = 42 - days.length;

  for (let index = 0; index < trailingBlanks; index += 1) {
    days.push({
      key: `blank-end-${index}`,
      day: "",
      isBlank: true,
      isWeekend: false,
      isToday: false
    });
  }

  return days;
});

const hourAngle = computed(() => {
  const date = currentTime.value;
  return ((date.getHours() % 12) + date.getMinutes() / 60) * 30;
});

const minuteAngle = computed(() => {
  const date = currentTime.value;
  return (date.getMinutes() + date.getSeconds() / 60) * 6;
});

const secondAngle = computed(() => currentTime.value.getSeconds() * 6);

function getChineseWeekNumber(date = new Date()) {
  const rawWeek = date.getDay();
  return rawWeek === 0 ? 7 : rawWeek;
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function isSameDate(left, right) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function shiftCalendarMonth(offset) {
  const month = displayedMonth.value;
  displayedMonth.value = new Date(month.getFullYear(), month.getMonth() + offset, 1);
}

const calendarGridRef = ref(null);
const {
  active: calendarFisheyeActive,
  focusedDate: calendarFisheyeDate,
  onPointerDown: onCalendarDayPointerDown,
  onPointerMove: onCalendarDayPointerMove,
  onFocus: onCalendarDayFocus,
  release: releaseCalendarFisheye,
  reset: resetCalendarFisheye
} = useCalendarFisheye(calendarGridRef);
watch(displayedMonth, resetCalendarFisheye);

// --- 农历日历 iOS 原生手势切月引擎 ---
const calendarSwipeOffset = ref(0);
const isCalendarSwiping = ref(false);
let calTouchStartX = 0;
let calTouchStartY = 0;
let calTouchHorizontal = null;

function onCalendarTouchStart(e) {
  if (!e.touches || e.touches.length !== 1) { cancelCalendarTouch(); return; }
  // 若触摸事件发生在横向滑动的假期标签栏中，避免切月手势拦截
  if (e.target && e.target.closest && e.target.closest('.month-holidays-wrapper, .month-holidays-bar')) {
    calTouchStartX = 0;
    calTouchStartY = 0;
    calTouchHorizontal = null;
    isCalendarSwiping.value = false;
    return;
  }
  const touch = e.touches[0];
  calTouchStartX = touch.clientX;
  calTouchStartY = touch.clientY;
  calTouchHorizontal = null;
  isCalendarSwiping.value = false;
  calendarSwipeOffset.value = 0;
}

function onCalendarTouchMove(e) {
  if (!e.touches || e.touches.length !== 1) { cancelCalendarTouch(); return; }
  if (e.target && e.target.closest && e.target.closest('.month-holidays-wrapper, .month-holidays-bar')) {
    return;
  }
  const touch = e.touches[0];
  const deltaX = touch.clientX - calTouchStartX;
  const deltaY = touch.clientY - calTouchStartY;

  // 滑动超过 6px 时判定方向锁
  if (calTouchHorizontal === null) {
    if (Math.abs(deltaX) > 6 || Math.abs(deltaY) > 6) {
      calTouchHorizontal = Math.abs(deltaX) >= Math.abs(deltaY);
    }
  }

  // 垂直滑动时不拦截，让系统原生上下滚动顺畅生效
  if (calTouchHorizontal !== true) {
    if (calTouchHorizontal === false) resetCalendarFisheye();
    return;
  }

  if (e.cancelable) e.preventDefault();
  isCalendarSwiping.value = true;
  // 阻尼位移计算
  calendarSwipeOffset.value = deltaX * 0.42;
}

function onCalendarTouchEnd(e) {
  releaseCalendarFisheye();
  if (e && e.target && e.target.closest && e.target.closest('.month-holidays-wrapper, .month-holidays-bar')) {
    return;
  }
  if (!isCalendarSwiping.value) {
    calendarSwipeOffset.value = 0;
    calTouchHorizontal = null;
    return;
  }
  const offset = calendarSwipeOffset.value;
  isCalendarSwiping.value = false;
  calTouchHorizontal = null;

  if (offset > 24) {
    // 右滑：切到上个月
    shiftCalendarMonth(-1);
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      try { navigator.vibrate(12); } catch (_) {}
    }
  } else if (offset < -24) {
    // 左滑：切到下个月
    shiftCalendarMonth(1);
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      try { navigator.vibrate(12); } catch (_) {}
    }
  }
  calendarSwipeOffset.value = 0;
}

function cancelCalendarTouch() {
  resetCalendarFisheye();
  calendarSwipeOffset.value = 0;
  isCalendarSwiping.value = false;
  calTouchHorizontal = null;
}

function goToToday() {
  currentTime.value = new Date();
  displayedMonth.value = startOfMonth(currentTime.value);
}

function formatDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function createHolidayForm() {
  return {
    date: formatDateKey(new Date()),
    type: "holiday",
    name: "公司放假"
  };
}

async function loadHolidayOverrides() {
  holidayConfigLoading.value = true;
  holidayConfigError.value = "";

  try {
    const result = await getHolidayOverrides(props.sessionToken);
    holidayOverrides.value = Array.isArray(result.items) ? result.items : [];
  } catch (error) {
    holidayConfigError.value = error.message || "假期配置加载失败。";
    showAppToast(holidayConfigError.value, {
      type: "warning",
      key: "home-holiday-overrides-error",
      actionLabel: "重新加载",
      onAction: loadHolidayOverrides,
      duration: 0
    });
  } finally {
    holidayConfigLoading.value = false;
  }
}

function getHolidayOverride(date) {
  const dateKey = formatDateKey(date);
  return holidayOverrides.value.find((item) => item.date === dateKey) ?? null;
}

function openHolidaySettings(preferredTab = "statutory") {
  activeHolidayTab.value = preferredTab;
  resetHolidayForm(formatDateKey(displayedMonth.value));
  isHolidaySettingsOpen.value = true;
}

function closeHolidaySettings() {
  isHolidaySettingsOpen.value = false;
  resetHolidayForm(formatDateKey(displayedMonth.value));
}

function resetHolidayForm(date = formatDateKey(new Date())) {
  holidayForm.value = {
    ...createHolidayForm(),
    date
  };
  editingHolidayDate.value = "";
}

function editHolidayConfiguration(item) {
  editingHolidayDate.value = item.date;
  holidayForm.value = {
    date: item.date,
    type: item.type,
    name: item.name
  };
  holidayConfigError.value = "";
}

function cancelHolidayEdit() {
  resetHolidayForm(formatDateKey(displayedMonth.value));
}

async function saveHolidayConfiguration() {
  const date = holidayForm.value.date;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return;
  }

  const nextItem = {
    date,
    type: holidayForm.value.type,
    name: holidayForm.value.name.trim() || (holidayForm.value.type === "holiday" ? "公司放假" : "调休上班")
  };
  holidayConfigSaving.value = true;
  holidayConfigError.value = "";

  try {
    const result = await saveHolidayOverride(props.sessionToken, nextItem);
    const existingIndex = holidayOverrides.value.findIndex((item) => item.date === date);

    if (existingIndex >= 0) {
      holidayOverrides.value.splice(existingIndex, 1, result.item);
    } else {
      holidayOverrides.value.push(result.item);
    }

    holidayOverrides.value = [...holidayOverrides.value];
    resetHolidayForm(date);
  } catch (error) {
    holidayConfigError.value = error.message || "假期配置保存失败。";
  } finally {
    holidayConfigSaving.value = false;
  }
}

async function removeHolidayConfiguration(date) {
  const confirmDelete = await showConfirm(
    "删除假期配置",
    `确定要删除 ${date} 的自定义假期配置吗？删除后该日期将恢复为默认状态。`
  );
  if (!confirmDelete) return;

  holidayConfigSaving.value = true;
  holidayConfigError.value = "";

  try {
    await deleteHolidayOverride(props.sessionToken, date);
    holidayOverrides.value = holidayOverrides.value.filter((item) => item.date !== date);

    if (editingHolidayDate.value === date) {
      cancelHolidayEdit();
    }
  } catch (error) {
    holidayConfigError.value = error.message || "假期配置删除失败。";
  } finally {
    holidayConfigSaving.value = false;
  }
}

function handleEscape(event) {
  if (event.key !== "Escape") {
    return;
  }

  if (isHolidaySettingsOpen.value) {
    closeHolidaySettings();
  }
  if (isWorkScheduleModalOpen.value) {
    closeWorkScheduleModal();
  }
  if (isQuickAccountingOpen.value) {
    closeQuickAccounting();
  }
  if (isQuickTodoOpen.value) {
    closeQuickTodo();
  }
}

// 主页天气展示逻辑
const DEFAULT_CITY = {
  name: "济南",
  latitude: 36.67,
  longitude: 117.00
};

const homeWeather = ref(null);
let weatherAlive=true;
watch(()=>[props.sessionToken,props.storageScope],()=>{void loadHomeWeather();});
watch(()=>props.weatherSession?.state.weather,value=>{if(value){const meta=getWeatherMeta(value.weatherCode);homeWeather.value={...value,icon:meta.icon,iconColor:meta.iconColor||meta.color};}else if(props.weatherSession)homeWeather.value=null;},{immediate:true});

function getWeatherMeta(code) {
  const mapping = {
    0: { label: "晴朗", icon: Sun, color: "text-amber-500" },
    1: { label: "晴间多云", icon: CloudSun, color: "text-amber-500" },
    2: { label: "多云", icon: CloudSun, color: "text-teal-600" },
    3: { label: "阴天", icon: Cloud, color: "text-slate-500" },
    45: { label: "雾", icon: CloudFog, color: "text-slate-400" },
    48: { label: "雾", icon: CloudFog, color: "text-slate-400" },
    51: { label: "毛毛雨", icon: CloudDrizzle, color: "text-sky-500" },
    53: { label: "毛毛雨", icon: CloudDrizzle, color: "text-sky-500" },
    55: { label: "毛毛雨", icon: CloudDrizzle, color: "text-sky-500" },
    61: { label: "小雨", icon: CloudRain, color: "text-blue-500" },
    63: { label: "中雨", icon: CloudRain, color: "text-blue-500" },
    65: { label: "大雨", icon: CloudRain, color: "text-blue-600" },
    71: { label: "雪", icon: CloudSnow, color: "text-slate-400" },
    73: { label: "雪", icon: CloudSnow, color: "text-slate-400" },
    75: { label: "雪", icon: CloudSnow, color: "text-slate-400" },
    80: { label: "阵雨", icon: CloudRain, color: "text-blue-500" },
    81: { label: "阵雨", icon: CloudRain, color: "text-blue-500" },
    82: { label: "阵雨", icon: CloudRain, color: "text-blue-600" },
    56: {label:"冻雨",icon:CloudSnow,color:"text-sky-500"},57:{label:"冻雨",icon:CloudSnow,color:"text-sky-500"},66:{label:"冻雨",icon:CloudSnow,color:"text-sky-500"},67:{label:"冻雨",icon:CloudSnow,color:"text-sky-500"},77:{label:"冰粒",icon:CloudSnow,color:"text-slate-400"},85:{label:"阵雪",icon:CloudSnow,color:"text-slate-400"},86:{label:"大阵雪",icon:CloudSnow,color:"text-slate-400"},96:{label:"雷雨伴雹",icon:CloudLightning,color:"text-purple-500"},99:{label:"强雷雨伴雹",icon:CloudLightning,color:"text-purple-500"},
    95: { label: "雷阵雨", icon: CloudLightning, color: "text-purple-500" }
  };
  return mapping[code] || { label: "多云", icon: Cloud, color: "text-teal-600" };
}

async function detectHomeLocation() {
  const weatherScope=props.storageScope,weatherToken=props.sessionToken;
  const stillCurrent=()=>weatherAlive&&weatherScope===props.storageScope&&weatherToken===props.sessionToken;
  if (!navigator.geolocation) {
    await loadHomeWeatherWithCity(DEFAULT_CITY);
    return;
  }

  homeWeather.value = {
    temp: "--",
    label: "定位中",
    icon: Cloud,
    iconColor: "text-slate-400",
    cityName: "定位中...",
    tempMax: "--",
    tempMin: "--",
    humidity: "--",
    windSpeed: "--"
  };

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      if(!stillCurrent())return;
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;

      let cityName = "定位位置";
      let admin1 = "";
      let country = "";

      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=10&addressdetails=1&accept-language=zh-CN`
        );
        if (response.ok) {
          const result = await response.json();
          if (result && result.address) {
            const addr = result.address;
            cityName = addr.city || addr.town || addr.county || addr.suburb || "定位位置";
            admin1 = addr.province || addr.state || "";
            country = addr.country || "";
          }
        }
      } catch (err) {
        console.error("主页定位城市反查失败:", err);
      }

      const city = {
        name: cityName,
        latitude: lat,
        longitude: lon,
        admin1: admin1,
        country: country
      };

      if(!stillCurrent())return;
      setScopedStorageItem("ma_selected_city", props.storageScope, JSON.stringify(city));
      await loadHomeWeatherWithCity(city);
    },
    (error) => {
      if(!stillCurrent())return;
      console.warn("主页自动定位失败:", error);
      loadHomeWeatherWithCity(DEFAULT_CITY);
    },
    { timeout: 8000 }
  );
}

async function loadHomeWeatherWithCity(city) {
  if(!weatherAlive)return;
  const weatherScope=props.storageScope,weatherToken=props.sessionToken;
  if(props.weatherSession){await props.weatherSession.refresh({city});return;}
  try {
    const data = await getWeatherForecast(props.sessionToken, city.latitude, city.longitude);
    if(!weatherAlive||weatherScope!==props.storageScope||weatherToken!==props.sessionToken)return;
    if (data && data.current) {
      const cur = data.current;
      const daily = data.daily || {};
      const meta = getWeatherMeta(cur.weather_code);
      const nextWeather = {
        weatherCode: cur.weather_code,
        temp: Math.round(cur.temperature_2m),
        label: meta.label,
        icon: meta.icon,
        iconColor: meta.iconColor || meta.color,
        cityName: city.name,
        tempMax: daily.temperature_2m_max ? Math.round(daily.temperature_2m_max[0]) : null,
        tempMin: daily.temperature_2m_min ? Math.round(daily.temperature_2m_min[0]) : null,
        humidity: cur.relative_humidity_2m,
        windSpeed: cur.wind_speed_10m.toFixed(1)
      };
      homeWeather.value = nextWeather;
      setScopedStorageItem("ma_home_weather_cache", props.storageScope, JSON.stringify(nextWeather));
    }
  } catch (err) {
    console.error("加载主页天气详情失败:", err);
  }
}

async function loadHomeWeather() {
  if(props.weatherSession){let city;try{city=JSON.parse(getScopedStorageItem("ma_selected_city",props.storageScope)||"null");}catch{}if(!city&&props.weatherSession.state.city?.isManual)city=props.weatherSession.state.city;if(city&&Number.isFinite(city.latitude)&&Number.isFinite(city.longitude))await loadHomeWeatherWithCity(city);else await detectHomeLocation();return;}
  const savedWeather = getScopedStorageItem("ma_home_weather_cache", props.storageScope);
  if (savedWeather) {
    try {
      const cached = JSON.parse(savedWeather);
      if (cached && cached.weatherCode !== undefined) {
        const meta = getWeatherMeta(cached.weatherCode);
        cached.icon = meta.icon;
        cached.iconColor = meta.iconColor || meta.color;
        homeWeather.value = cached;
      }
    } catch (e) {
      console.error("解析缓存天气失败:", e);
    }
  }

  const savedCity = getScopedStorageItem("ma_selected_city", props.storageScope);
  if (savedCity) {
    try {
      const city = JSON.parse(savedCity);
      await loadHomeWeatherWithCity(city);
    } catch (e) {
      console.error("解析缓存城市失败:", e);
      await detectHomeLocation();
    }
  } else {
    await detectHomeLocation();
  }
}

const desktopAppIcons = {
  Code2,
  FileText,
  FolderOpen,
  Terminal
};

function getDesktopAppIcon(iconName) {
  return desktopAppIcons[iconName] || AppWindow;
}

function createDesktopAppForm(app = null) {
  return {
    id: app?.id || null,
    name: app?.name || "",
    description: app?.description || "",
    executable: app?.executable || "",
    argsText: Array.isArray(app?.args) ? app.args.join("\n") : "",
    icon: app?.icon || "AppWindow",
    accent: app?.accent || "teal",
    sortOrder: app?.sortOrder ?? (desktopApps.value.length + 1) * 10
  };
}

async function loadDesktopApps() {
  desktopAppsLoading.value = true;
  desktopAppsError.value = "";
  try {
    const result = await listDesktopApps(props.sessionToken);
    desktopApps.value = Array.isArray(result?.items) ? result.items : [];
  } catch (error) {
    desktopAppsError.value = error.message || "常用应用加载失败。";
  } finally {
    desktopAppsLoading.value = false;
  }
}

function openDesktopAppManager(app = null) {
  desktopAppForm.value = createDesktopAppForm(app);
  desktopAppFormError.value = "";
  isDesktopAppsManagerOpen.value = true;
}

function closeDesktopAppManager() {
  isDesktopAppsManagerOpen.value = false;
  desktopAppFormError.value = "";
}

async function saveDesktopAppConfiguration() {
  desktopAppSaving.value = true;
  desktopAppFormError.value = "";
  const form = desktopAppForm.value;
  const payload = {
    name: form.name,
    description: form.description,
    executable: form.executable,
    args: form.argsText.split("\n").map((item) => item.trim()).filter(Boolean),
    icon: form.icon,
    accent: form.accent,
    sortOrder: form.sortOrder
  };
  try {
    let saved;
    if (form.id) {
      saved = await updateDesktopApp(props.sessionToken, form.id, payload);
    } else {
      saved = await createDesktopApp(props.sessionToken, payload);
    }
    await loadDesktopApps();
    desktopAppForm.value = createDesktopAppForm(saved?.item || desktopApps.value.find((app) => app.id === form.id));
  } catch (error) {
    desktopAppFormError.value = error.message || "应用配置保存失败。";
  } finally {
    desktopAppSaving.value = false;
  }
}

function toDesktopAppPayload(app, sortOrder = app.sortOrder) {
  return {
    name: app.name,
    description: app.description,
    executable: app.executable,
    args: Array.isArray(app.args) ? app.args : [],
    icon: app.icon,
    accent: app.accent,
    sortOrder
  };
}

async function moveDesktopApp(app, direction) {
  if (desktopAppReordering.value || desktopAppSaving.value) return;

  const sourceIndex = desktopApps.value.findIndex((item) => item.id === app.id);
  const targetIndex = sourceIndex + direction;
  if (sourceIndex < 0 || targetIndex < 0 || targetIndex >= desktopApps.value.length) return;

  const previous = desktopApps.value;
  const reordered = [...previous];
  [reordered[sourceIndex], reordered[targetIndex]] = [reordered[targetIndex], reordered[sourceIndex]];
  desktopApps.value = reordered.map((item, index) => ({ ...item, sortOrder: (index + 1) * 10 }));
  desktopAppReordering.value = true;
  desktopAppFormError.value = "";

  try {
    await Promise.all(
      desktopApps.value.map((item) => updateDesktopApp(props.sessionToken, item.id, toDesktopAppPayload(item)))
    );
    const activeApp = desktopApps.value.find((item) => item.id === desktopAppForm.value.id);
    if (activeApp) desktopAppForm.value.sortOrder = activeApp.sortOrder;
  } catch (error) {
    desktopApps.value = previous;
    desktopAppFormError.value = error.message || "应用排序保存失败。";
    await loadDesktopApps();
  } finally {
    desktopAppReordering.value = false;
  }
}

async function removeDesktopAppConfiguration(app) {
  if (!await showConfirm("删除应用", `确定删除「${app.name}」吗？`)) return;
  try {
    await deleteDesktopApp(props.sessionToken, app.id);
    await loadDesktopApps();
    if (desktopAppForm.value.id === app.id) openDesktopAppManager();
  } catch (error) {
    desktopAppFormError.value = error.message || "应用配置删除失败。";
  }
}

async function handleLaunchDesktopApp(app) {
  if (!app?.available || launchingDesktopAppId.value) {
    return;
  }

  launchingDesktopAppId.value = app.id;
  try {
    await launchDesktopApp(props.sessionToken, app.id);
    showDesktopAppNotice(`已发送「${app.name}」启动请求`, "success");
  } catch (error) {
    showDesktopAppNotice(error.message || `${app.name} 启动失败。`, "error");
  } finally {
    launchingDesktopAppId.value = "";
  }
}

function closeDesktopApps() {
  isDesktopAppsOpen.value = false;
  isDesktopAppsManagerOpen.value = false;
  persistDesktopAppsOpenPreference(false);
}

function toggleDesktopApps() {
  if (isDesktopAppsOpen.value) {
    closeDesktopApps();
    return;
  }

  isDesktopAppsOpen.value = true;
  persistDesktopAppsOpenPreference(true);
}

function showDesktopAppNotice(message, type) {
  showAppToast(message, { type, key: "desktop-app-launch" });
}

function getDesktopAppsOpenPreference() {
  if (!isDesktopAppsEnabled || typeof window === "undefined") return false;

  try {
    return window.localStorage.getItem(desktopAppsOpenStorageKey) === "true";
  } catch {
    // 浏览器隐私模式或存储策略受限时，保持默认收起状态。
    return false;
  }
}

function persistDesktopAppsOpenPreference(isOpen) {
  if (!isDesktopAppsEnabled) return;

  try {
    window.localStorage.setItem(desktopAppsOpenStorageKey, String(isOpen));
  } catch {
    // 本地存储不可用不影响面板本次会话内的正常使用。
  }
}

const nextHolidayCountdown = computed(() => {
  const now = currentTime.value;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  
  for (let index = 0; index <= 365; index += 1) {
    const futureDate = new Date(today.getTime() + index * 24 * 60 * 60 * 1000);
    const lunarInfo = getChineseLunarInfo(futureDate);
    const statutoryHoliday = getStatutoryHolidayExtended(futureDate, lunarInfo);
    const override = getHolidayOverride(futureDate);
    
    const isWorkdayOverride = override?.type === "workday";
    
    let holidayName = "";
    if (override?.type === "holiday") {
      holidayName = override.name || "公司放假";
    } else if (!isWorkdayOverride && statutoryHoliday) {
      holidayName = statutoryHoliday.name;
    }
    
    if (holidayName) {
      const dateKey = formatDateKey(futureDate);
      if (index === 0) {
        return {
          name: holidayName,
          daysLeft: 0,
          date: dateKey,
          label: `今天放假中（${holidayName}）🎉`
        };
      } else {
        return {
          name: holidayName,
          daysLeft: index,
          date: dateKey,
          label: `距离【${holidayName}】放假还有 ${index} 天`
        };
      }
    }
  }
  
  return null;
});

onMounted(() => {
  window.addEventListener("keydown", handleEscape);
  window.addEventListener("resize", checkHolidaysBarScroll);
  void loadHolidayOverrides();
  void loadWorkPreferences();
  void loadHomeWeather();
  void loadAccountingCategories();
  if (isDesktopAppsEnabled) void loadDesktopApps();
  desktopAppsUiReadyFrame = window.requestAnimationFrame(() => {
    isDesktopAppsUiReady.value = true;
  });
  initQuote();
  timerId = window.setInterval(() => {
    currentTime.value = new Date();
  }, 1000);
  nextTick(() => {
    checkHolidaysBarScroll();
  });
});


onBeforeUnmount(() => {
  restoreWorkScheduleBodyScroll();
  workPreferencesAlive = false;
  workPreferencesRequestId++;
  weatherAlive=false;
  window.removeEventListener("keydown", handleEscape);
  window.removeEventListener("resize", checkHolidaysBarScroll);
  window.clearInterval(timerId);
  window.cancelAnimationFrame(desktopAppsUiReadyFrame);
});

// ==================== 时长事件逻辑 ====================
const isEditingEvents = ref(false);
const editEvent1Date = ref("");
const editEvent1Title = ref("");
const editEvent2Date = ref("");
const editEvent2Title = ref("");
const isSavingEvents = ref(false);
const eventsError = ref("");

const todayStr = computed(() => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
});

const event1Tenure = computed(() => {
  if (!props.currentUser?.event1Date) {
    return null;
  }
  return calculateTenure(props.currentUser.event1Date, currentTime.value);
});

const event2Tenure = computed(() => {
  if (!props.currentUser?.event2Date) {
    return null;
  }
  return calculateTenure(props.currentUser.event2Date, currentTime.value);
});

function toggleEditEvents() {
  isEditingEvents.value = !isEditingEvents.value;
  if (isEditingEvents.value) {
    editEvent1Date.value = props.currentUser?.event1Date || "";
    editEvent1Title.value = props.currentUser?.event1Title || "";
    editEvent2Date.value = props.currentUser?.event2Date || "";
    editEvent2Title.value = props.currentUser?.event2Title || "";
    eventsError.value = "";
  }
}

async function saveTimeEvents() {
  isSavingEvents.value = true;
  eventsError.value = "";
  try {
    await updateCurrentUserTimeEvents(props.sessionToken, {
      event1Date: editEvent1Date.value || null,
      event1Title: editEvent1Title.value ? editEvent1Title.value.trim() : null,
      event2Date: editEvent2Date.value || null,
      event2Title: editEvent2Title.value ? editEvent2Title.value.trim() : null
    });
    emit("refresh-user");
    isEditingEvents.value = false;
  } catch (error) {
    eventsError.value = error.message || "保存时长设置失败";
  } finally {
    isSavingEvents.value = false;
  }
}

function calculateTenure(startDateStr, endDate = new Date()) {
  if (!startDateStr) return { years: 0, months: 0, days: 0 };
  const start = new Date(startDateStr);
  const end = new Date(endDate);
  
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    return { years: 0, months: 0, days: 0 };
  }
  
  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();
  
  if (days < 0) {
    months -= 1;
    const prevMonth = new Date(end.getFullYear(), end.getMonth(), 0);
    days += prevMonth.getDate();
  }
  
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  
  return { years, months, days };
}

// ==================== 工时设置与今日倒计时看板逻辑 ====================
const WORK_SCHEDULE_STORAGE_KEY = "ma-work-schedule-config";
const WEEKDAY_OPTIONS = [
  { label: "周一", day: 1 },
  { label: "周二", day: 2 },
  { label: "周三", day: 3 },
  { label: "周四", day: 4 },
  { label: "周五", day: 5 },
  { label: "周六", day: 6 },
  { label: "周日", day: 0 }
];

const workScheduleNotice = ref("");
const workScheduleError = ref("");
const workScheduleInvalidField = ref("");
const workScheduleDialogRef = ref(null);
const workPreferencesLoading = ref(false);
const workPreferencesSaving = ref(false);
const workPreferencesReady = ref(false);
const workPreferencesSyncError = ref("");
const workPreferencesRevision = ref(0);
let workPreferencesRequestId = 0;
let workPreferencesAlive = true;
let workScheduleReturnFocus = null;
const workSchedule = ref(loadWorkSchedule());
const isWorkScheduleModalOpen = ref(false);
const { style: workScheduleViewportStyle, active: workScheduleViewportActive, compact: workScheduleViewportCompact } = useMobileVisualViewport(() => isWorkScheduleModalOpen.value);
const workScheduleForm = ref(cloneWorkSchedule(workSchedule.value));
const salaryAmountUnit = computed(() => `元/${WORK_SALARY_MODES.find(mode => mode.value === workScheduleForm.value.salaryMode)?.unit || "月"}`);
let workScheduleBodyOverflow = null;

function restoreWorkScheduleBodyScroll() {
  if (typeof document === "undefined" || workScheduleBodyOverflow === null) return;
  document.body.style.overflow = workScheduleBodyOverflow;
  workScheduleBodyOverflow = null;
}

watch(isWorkScheduleModalOpen, open => {
  if (typeof document === "undefined") return;
  if (open && workScheduleBodyOverflow === null) {
    workScheduleBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  } else if (!open) restoreWorkScheduleBodyScroll();
}, { flush: "sync" });

function keepWorkScheduleFieldVisible() {
  if (typeof document === "undefined" || !workScheduleViewportActive.value) return;
  nextTick(() => {
    const body = workScheduleDialogRef.value?.querySelector(".work-schedule-scroll");
    const input = document.activeElement;
    if (!body?.contains(input) || !input.matches('input:not([type="checkbox"]), select, textarea')) return;
    const field = input.getBoundingClientRect();
    const bounds = body.getBoundingClientRect();
    if (field.bottom > bounds.bottom - 12) body.scrollTop += field.bottom - bounds.bottom + 12;
    else if (field.top < bounds.top + 12) body.scrollTop -= bounds.top + 12 - field.top;
  });
}

watch(workScheduleViewportStyle, keepWorkScheduleFieldVisible);

function loadWorkSchedule() {
  workScheduleNotice.value = "";
  try {
    const raw = getScopedStorageItem(WORK_SCHEDULE_STORAGE_KEY, props.storageScope);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("工时数据格式无效");
      return normalizeWorkSchedule(parsed);
    }
  } catch (error) {
    workScheduleNotice.value = `已暂用默认排班：${error.message}。请检查并重新保存设置。`;
  }
  return cloneWorkSchedule(DEFAULT_WORK_SCHEDULE);
}

const SKIPPED_OVERTIME_STORAGE_KEY = "ma-skipped-overtime-dates";
const skippedOvertimeDates = ref(loadSkippedOvertimeDates());

function workPreferenceRequestContext() {
  const requestId = workPreferencesRequestId;
  const token = props.sessionToken;
  const scope = props.storageScope;
  return { token, scope, isCurrent: () => workPreferencesAlive && requestId === workPreferencesRequestId && token === props.sessionToken && scope === props.storageScope };
}

function applyWorkPreferences(preferences, scope) {
  const schedule = normalizeWorkSchedule(preferences.schedule);
  workSchedule.value = schedule;
  skippedOvertimeDates.value = [...preferences.skippedOvertimeDates];
  workPreferencesRevision.value = preferences.revision;
  // 缓存失败不影响数据库保存结果，跨设备始终以服务端为准。
  setScopedStorageItem(WORK_SCHEDULE_STORAGE_KEY, scope, JSON.stringify(schedule));
  setScopedStorageItem(SKIPPED_OVERTIME_STORAGE_KEY, scope, JSON.stringify(preferences.skippedOvertimeDates));
}

async function loadWorkPreferences() {
  if (workPreferencesSaving.value) return;
  workPreferencesRequestId++;
  const request = workPreferenceRequestContext();
  workPreferencesLoading.value = true;
  workPreferencesReady.value = false;
  workPreferencesSyncError.value = "";
  try {
    let { preferences } = await getCurrentUserWorkPreferences(request.token);
    if (!request.isCurrent()) return;
    const hasLocalSettings = getScopedStorageItem(WORK_SCHEDULE_STORAGE_KEY, request.scope) || getScopedStorageItem(SKIPPED_OVERTIME_STORAGE_KEY, request.scope);
    // 旧配置只初始化空账号；revision=0 的原子写入不会覆盖另一设备的设置。
    if (!preferences && hasLocalSettings && !workScheduleNotice.value) {
      try {
        ({ preferences } = await updateCurrentUserWorkPreferences(request.token, {
          schedule: cloneWorkSchedule(workSchedule.value), skippedOvertimeDates: [...skippedOvertimeDates.value], revision: 0
        }));
      } catch (error) {
        if (!request.isCurrent()) return;
        if (error.status !== 409) throw error;
        ({ preferences } = await getCurrentUserWorkPreferences(request.token));
        if (!preferences) throw new Error("账号设置已变化，请重新同步");
      }
    }
    if (!request.isCurrent()) return;
    if (preferences) {
      applyWorkPreferences(preferences, request.scope);
      workScheduleNotice.value = "";
    } else {
      workPreferencesRevision.value = 0;
    }
    workScheduleForm.value = cloneWorkSchedule(workSchedule.value);
    workPreferencesReady.value = true;
    workScheduleError.value = "";
    workScheduleInvalidField.value = "";
  } catch (error) {
    if (request.isCurrent()) workPreferencesSyncError.value = `账号设置同步失败：${error.message || "请稍后重试"}。当前显示本机缓存，请重新同步后再修改。`;
  } finally {
    if (request.isCurrent()) workPreferencesLoading.value = false;
  }
}

async function persistWorkPreferences(schedule, dates) {
  if (!workPreferencesReady.value || workPreferencesLoading.value || workPreferencesSaving.value) return false;
  const request = workPreferenceRequestContext();
  workPreferencesSaving.value = true;
  try {
    const { preferences } = await updateCurrentUserWorkPreferences(request.token, {
      schedule: cloneWorkSchedule(schedule), skippedOvertimeDates: recentSkippedOvertimeDates(dates), revision: workPreferencesRevision.value
    });
    if (!request.isCurrent()) return false;
    applyWorkPreferences(preferences, request.scope);
    workPreferencesSyncError.value = "";
    workScheduleNotice.value = "";
    return true;
  } catch (error) {
    if (request.isCurrent()) {
      workPreferencesReady.value = false;
      workPreferencesSyncError.value = error.status === 409 ? error.message : `保存未确认：${error.message || "请稍后重试"}。请重新同步后重试。`;
      workScheduleError.value = workPreferencesSyncError.value;
      showAppToast(workPreferencesSyncError.value, "error");
    }
    return false;
  } finally {
    if (request.isCurrent()) workPreferencesSaving.value = false;
  }
}

function loadSkippedOvertimeDates() {
  try {
    const raw = getScopedStorageItem(SKIPPED_OVERTIME_STORAGE_KEY, props.storageScope);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return recentSkippedOvertimeDates(parsed);
      }
    }
  } catch (e) {
    console.warn("loadSkippedOvertimeDates error", e);
  }
  return [];
}

function recentSkippedOvertimeDates(dates) {
  const cutoff = new Date(currentTime.value);
  cutoff.setDate(cutoff.getDate() - 30);
  const cutoffKey = formatDateKey(cutoff);
  return [...new Set(dates.filter(date => {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < cutoffKey) return false;
    const parsed = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  }))].sort().slice(-366);
}

const isTodayOvertimeSkipped = computed(() => {
  const todayKey = formatDateKey(currentTime.value);
  return skippedOvertimeDates.value.includes(todayKey);
});

const isScheduledOvertimeDay = computed(() => {
  return Boolean(workDashboardInfo.value?.isScheduledOvertimeDay);
});

const todayWeekdayLabel = computed(() => {
  const d = currentTime.value.getDay();
  const map = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  return map[d] || "";
});

async function toggleSkipTodayOvertime() {
  if (!workDashboardInfo.value.isScheduledOvertimeDay) return;
  const request = workPreferenceRequestContext();
  const todayKey = formatDateKey(currentTime.value);
  const wasSkipped = skippedOvertimeDates.value.includes(todayKey);
  const nextDates = wasSkipped
    ? skippedOvertimeDates.value.filter(date => date !== todayKey)
    : [...skippedOvertimeDates.value, todayKey];
  if (!await persistWorkPreferences(workSchedule.value, nextDates)) return;
  if (!request.isCurrent()) return;
  showAppToast(wasSkipped ? "已恢复今日加班计划与倒计时" : "已跳过今日加班，按常规工时下班", "success");
}

watch(() => [props.storageScope, props.sessionToken], () => {
  workPreferencesRequestId++;
  workPreferencesReady.value = false;
  workPreferencesLoading.value = false;
  workPreferencesSaving.value = false;
  workPreferencesRevision.value = 0;
  workPreferencesSyncError.value = "";
  workSchedule.value = loadWorkSchedule();
  workScheduleForm.value = cloneWorkSchedule(workSchedule.value);
  skippedOvertimeDates.value = loadSkippedOvertimeDates();
  if (isWorkScheduleModalOpen.value) closeWorkScheduleModal();
  void loadWorkPreferences();
});

function openWorkScheduleModal() {
  workScheduleForm.value = cloneWorkSchedule(workSchedule.value);
  workScheduleError.value = "";
  workScheduleInvalidField.value = "";
  workScheduleReturnFocus = typeof document === "undefined" ? null : document.activeElement;
  isWorkScheduleModalOpen.value = true;
  nextTick(() => workScheduleDialogRef.value?.querySelector(".quick-dialog-close")?.focus({ preventScroll: true }));
}

function closeWorkScheduleModal() {
  isWorkScheduleModalOpen.value = false;
  nextTick(() => {
    if (workScheduleReturnFocus?.isConnected) workScheduleReturnFocus.focus({ preventScroll: true });
    workScheduleReturnFocus = null;
  });
}

function handleWorkScheduleKeys(event) {
  if (event.key !== "Tab") return;
  const controls = [...(workScheduleDialogRef.value?.querySelectorAll('button, input, select, textarea, [tabindex="0"]') || [])]
    .filter(element => !element.matches(":disabled") && element.getClientRects().length);
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault(); last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault(); first?.focus();
  }
}

function toggleOvertimeDay(day) {
  if (!workScheduleForm.value.overtimeDays) {
    workScheduleForm.value.overtimeDays = [];
  }
  const idx = workScheduleForm.value.overtimeDays.indexOf(day);
  if (idx > -1) {
    workScheduleForm.value.overtimeDays.splice(idx, 1);
  } else {
    workScheduleForm.value.overtimeDays.push(day);
  }
}

function resetWorkScheduleToDefault() {
  workScheduleError.value = "";
  workScheduleInvalidField.value = "";
  workScheduleForm.value = {
    ...DEFAULT_WORK_SCHEDULE,
    overtimeDays: [...DEFAULT_WORK_SCHEDULE.overtimeDays]
  };
}

async function saveWorkSchedule() {
  const request = workPreferenceRequestContext();
  const invalid = validateWorkSchedule(workScheduleForm.value);
  workScheduleError.value = invalid?.message || "";
  workScheduleInvalidField.value = invalid?.field || "";
  if (invalid) {
    nextTick(() => {
      const input = workScheduleDialogRef.value?.querySelector(`[name="${invalid.field}"]`);
      input?.focus({ preventScroll: true });
      input?.closest("label")?.scrollIntoView({ block: "center" });
    });
    return;
  }
  const nextSchedule = cloneWorkSchedule(workScheduleForm.value);
  if (!await persistWorkPreferences(nextSchedule, skippedOvertimeDates.value)) return;
  if (!request.isCurrent()) return;
  closeWorkScheduleModal();
  showAppToast("工时、收入与加班设置已保存", "success");
}

function timeStrToMinutes(str) {
  if (!str || typeof str !== "string") return 0;
  const parts = str.split(":");
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  return h * 60 + m;
}

const workDashboardInfo = computed(() => {
  const now = currentTime.value;
  const todayKey = formatDateKey(now);

  // 与主页日历使用相同的 API 字段和假日数据，人工排班优先。
  const override = holidayOverrides.value.find(item => item.date === todayKey);
  const statutory = getStatutoryHolidayExtended(now);
  const isWeekend = now.getDay() === 0 || now.getDay() === 6;
  const isWorkday = override?.type === "workday" || (override?.type !== "holiday" && !statutory && !isWeekend);
  const statusText = override?.type === "workday" ? "调休补班日"
    : override?.type === "holiday" ? "假期休假"
    : statutory ? "法定假期" : isWeekend ? "周末双休" : "常规工作日";
  const holidayName = override?.type === "holiday" ? (override.name || "特别休假") : (statutory?.name || "");

  // 判定今日是否属于设定的加班日 (如周一/周二/周四)
  const currentDayOfWeek = now.getDay();
  const schedule = workSchedule.value || DEFAULT_WORK_SCHEDULE;
  const isScheduledOvertimeDay = isWorkday && Boolean(schedule.overtimeEnabled) && (schedule.overtimeDays || []).includes(currentDayOfWeek);
  const isOvertimeToday = isScheduledOvertimeDay && !isTodayOvertimeSkipped.value;

  const scheduleWorkRangeText = isOvertimeToday
    ? `${schedule.workStart}~${schedule.overtimeEnd || "20:30"}`
    : `${schedule.workStart}~${schedule.workEnd}`;

  if (!isWorkday) {
    return {
      isWorkday: false,
      isScheduledOvertimeDay: false,
      isTodayOvertimeSkipped: false,
      isOvertimeToday: false,
      phase: "holiday",
      badgeLabel: statusText,
      title: holidayName ? `${holidayName}假期` : "周末休息日",
      countdownLead: "今日无需打卡",
      countdownHighlight: "尽情放松充电",
      countdownUnit: "",
      progressPercent: 100,
      subline: "不打卡、不焦虑，把时间留给热爱与生活 ✨",
      workRangeText: scheduleWorkRangeText
    };
  }

  const curMin = now.getHours() * 60 + now.getMinutes();
  const curSec = now.getSeconds();
  const startMin = timeStrToMinutes(schedule.workStart);
  const endMin = timeStrToMinutes(schedule.workEnd);
  const lunchStartMin = timeStrToMinutes(schedule.lunchStart);
  const lunchEndMin = timeStrToMinutes(schedule.lunchEnd);

  // 常规工时 (分钟): (lunchStart - start) + (end - lunchEnd)
  const regularWorkMin = Math.max(1, (lunchStartMin - startMin) + Math.max(0, endMin - lunchEndMin));

  // 加班工时
  const dinnerStartMin = timeStrToMinutes(schedule.dinnerStart || "18:00");
  const dinnerEndMin = timeStrToMinutes(schedule.dinnerEnd || "19:00");
  const otStartMin = timeStrToMinutes(schedule.overtimeStart || "19:00");
  const otEndMin = timeStrToMinutes(schedule.overtimeEnd || "20:30");
  const otDuration = isOvertimeToday ? Math.max(0, otEndMin - otStartMin) : 0;

  const totalTargetWorkMin = regularWorkMin + otDuration;

  // 1. 上班前 (curMin < startMin)
  if (curMin < startMin) {
    const diff = startMin - curMin;
    const diffH = Math.floor(diff / 60);
    const diffM = diff % 60;
    const countStr = diffH > 0 ? `${diffH}小时${diffM}分` : `${diffM}分钟`;
    return {
      isWorkday: true,
      isScheduledOvertimeDay,
      isTodayOvertimeSkipped: isTodayOvertimeSkipped.value,
      isOvertimeToday,
      phase: "before_work",
      badgeLabel: isOvertimeToday ? "今日加班日" : (isScheduledOvertimeDay && isTodayOvertimeSkipped.value ? "工作日(跳过加班)" : statusText),
      title: "距打卡开工还剩",
      countdownLead: "倒计时",
      countdownHighlight: countStr,
      countdownUnit: "",
      progressPercent: 0,
      subline: isOvertimeToday ? "今日晚间有加班，晨光清朗蓄满精力 ☕" : (isScheduledOvertimeDay && isTodayOvertimeSkipped.value ? "已跳过今晚加班，按常规作息准时打卡下班 ✨" : "晨光清朗，泡一杯咖啡准备就绪 ☕"),
      workRangeText: scheduleWorkRangeText
    };
  }

  // 2. 上午专注 (startMin <= curMin < lunchStartMin)
  if (curMin >= startMin && curMin < lunchStartMin) {
    const diffToLunch = lunchStartMin - curMin;
    const diffH = Math.floor(diffToLunch / 60);
    const diffM = diffToLunch % 60;
    const countStr = diffH > 0 ? `${diffH}小时${diffM}分` : `${diffM}分钟`;
    const workedMin = (curMin - startMin) + curSec / 60;
    const percent = Math.min(99, Math.max(0, Math.round((workedMin / totalTargetWorkMin) * 100)));

    return {
      isWorkday: true,
      isScheduledOvertimeDay,
      isTodayOvertimeSkipped: isTodayOvertimeSkipped.value,
      isOvertimeToday,
      phase: "morning_work",
      badgeLabel: isOvertimeToday ? "上午专注 (加班)" : "上午专注中",
      title: "距午餐休息还有",
      countdownLead: "距午休",
      countdownHighlight: countStr,
      countdownUnit: "",
      progressPercent: percent,
      subline: isOvertimeToday
        ? "保持敏锐专注，上午任务稳步拿下 💪"
        : (isScheduledOvertimeDay && isTodayOvertimeSkipped.value
          ? "今日无晚班加班，常规工时稳步达成 ✨"
          : "保持敏锐专注，上午任务稳步拿下 💪"),
      workRangeText: scheduleWorkRangeText
    };
  }

  // 3. 午休时段 (lunchStartMin <= curMin < lunchEndMin)
  if (curMin >= lunchStartMin && curMin < lunchEndMin) {
    const diffToEndLunch = lunchEndMin - curMin;
    const diffH = Math.floor(diffToEndLunch / 60);
    const diffM = diffToEndLunch % 60;
    const countStr = diffH > 0 ? `${diffH}小时${diffM}分` : `${diffM}分钟`;
    const workedMin = lunchStartMin - startMin;
    const percent = Math.min(99, Math.round((workedMin / totalTargetWorkMin) * 100));

    return {
      isWorkday: true,
      isScheduledOvertimeDay,
      isTodayOvertimeSkipped: isTodayOvertimeSkipped.value,
      isOvertimeToday,
      phase: "lunch_break",
      badgeLabel: "午间休整中 🍱",
      title: "距下午开工还剩",
      countdownLead: "午休倒计时",
      countdownHighlight: countStr,
      countdownUnit: "",
      progressPercent: percent,
      subline: "享用午餐与小憩，为下午蓄满电力 🍱",
      workRangeText: scheduleWorkRangeText
    };
  }

  // 4. 下午工作阶段 (lunchEndMin <= curMin < endMin)
  if (curMin >= lunchEndMin && curMin < endMin) {
    const diffToEnd = endMin - curMin;
    const diffH = Math.floor(diffToEnd / 60);
    const diffM = diffToEnd % 60;
    const countStr = diffH > 0 ? `${diffH}小时${diffM}分` : `${diffM}分钟`;
    const workedMin = (lunchStartMin - startMin) + (curMin - lunchEndMin) + curSec / 60;
    const percent = Math.min(99, Math.max(0, Math.round((workedMin / totalTargetWorkMin) * 100)));

    if (!isOvertimeToday) {
      const isAlmostOff = diffToEnd <= 30;
      return {
        isWorkday: true,
        isScheduledOvertimeDay,
        isTodayOvertimeSkipped: isTodayOvertimeSkipped.value,
        isOvertimeToday: false,
        phase: isAlmostOff ? "almost_off" : "afternoon_work",
        badgeLabel: isAlmostOff ? "即将下班 🎉" : (isScheduledOvertimeDay && isTodayOvertimeSkipped.value ? "下午冲刺 (已跳过加班)" : "下午冲刺中"),
        title: isAlmostOff ? "下班冲刺倒计时" : "距离下班还剩",
        countdownLead: isAlmostOff ? "仅剩" : "倒计时",
        countdownHighlight: countStr,
        countdownUnit: "",
        progressPercent: percent,
        subline: isAlmostOff ? "胜利近在眼前，收拾桌面准备打卡！🥳" : (isScheduledOvertimeDay && isTodayOvertimeSkipped.value ? "已跳过今晚加班，按自定义常规工时准时下班" : "今日工时稳健达成中，全力以赴 ✨"),
        workRangeText: scheduleWorkRangeText
      };
    } else {
      // 今日加班：下午目标指向晚餐休整
      const isNearDinner = diffToEnd <= 30;
      return {
        isWorkday: true,
        isScheduledOvertimeDay: true,
        isTodayOvertimeSkipped: false,
        isOvertimeToday: true,
        phase: "afternoon_work",
        badgeLabel: isNearDinner ? "即将晚餐休整 🍲" : "下午高效冲刺",
        title: "距晚餐晚休还有",
        countdownLead: isNearDinner ? "仅剩" : "晚休倒计时",
        countdownHighlight: countStr,
        countdownUnit: "",
        progressPercent: percent,
        subline: `攻坚常规任务，今晚加班至 ${schedule.overtimeEnd} 🚀`,
        workRangeText: scheduleWorkRangeText
      };
    }
  }

  // 若今日不加班，此时已进入下班时间 (curMin >= endMin)
  if (!isOvertimeToday) {
    return {
      isWorkday: true,
      isScheduledOvertimeDay,
      isTodayOvertimeSkipped: isTodayOvertimeSkipped.value,
      isOvertimeToday: false,
      phase: "off_work",
      badgeLabel: isScheduledOvertimeDay && isTodayOvertimeSkipped.value ? "工时达成 (已跳过加班)" : "工时达成 100%",
      title: "今日工时已达成",
      countdownLead: "下班啦",
      countdownHighlight: "自由时光开启",
      countdownUnit: "🌙",
      progressPercent: 100,
      subline: isScheduledOvertimeDay && isTodayOvertimeSkipped.value ? "今晚加班已成功跳过，享受属于你的轻松夜晚吧！🥂" : "今日份奋斗圆满收官，享受属于你的夜晚吧！🥂",
      workRangeText: scheduleWorkRangeText
    };
  }

  // 常规下班至加班开始的休息段，允许晚餐前后存在空隙。
  if (curMin < otStartMin) {
    const phase = curMin < dinnerStartMin ? "before_dinner" : curMin < dinnerEndMin ? "dinner_break" : "before_overtime";
    const targetMin = phase === "before_dinner" ? dinnerStartMin : phase === "dinner_break" ? dinnerEndMin : otStartMin;
    const diff = targetMin - curMin;
    return {
      isWorkday: true, isScheduledOvertimeDay: true,
      isTodayOvertimeSkipped: false, isOvertimeToday: true, phase,
      badgeLabel: "晚间休息", title: "距离下一阶段",
      countdownLead: "休息倒计时",
      countdownHighlight: diff >= 60 ? `${Math.floor(diff / 60)}小时${diff % 60}分` : `${diff}分钟`,
      countdownUnit: "",
      progressPercent: Math.min(99, Math.round((regularWorkMin / totalTargetWorkMin) * 100)),
      subline: `今日加班从 ${schedule.overtimeStart} 开始`,
      workRangeText: scheduleWorkRangeText
    };
  }

  // 加班日：6. 晚间加班冲刺中 (otStartMin <= curMin < otEndMin)
  if (curMin >= otStartMin && curMin < otEndMin) {
    const diffToEnd = otEndMin - curMin;
    const diffH = Math.floor(diffToEnd / 60);
    const diffM = diffToEnd % 60;
    const countStr = diffH > 0 ? `${diffH}小时${diffM}分` : `${diffM}分钟`;
    const workedOtMin = (curMin - otStartMin) + curSec / 60;
    const totalWorked = regularWorkMin + workedOtMin;
    const percent = Math.min(99, Math.max(0, Math.round((totalWorked / totalTargetWorkMin) * 100)));
    const isAlmostOff = diffToEnd <= 20;

    return {
      isWorkday: true,
      isScheduledOvertimeDay: true,
      isTodayOvertimeSkipped: false,
      isOvertimeToday: true,
      phase: isAlmostOff ? "almost_off" : "overtime_work",
      badgeLabel: isAlmostOff ? "加班即将收官 🎉" : "晚间高效加班中 🚀",
      title: isAlmostOff ? "加班冲刺倒计时" : "距晚间下班还有",
      countdownLead: isAlmostOff ? "仅剩" : "加班倒计时",
      countdownHighlight: countStr,
      countdownUnit: "",
      progressPercent: percent,
      subline: isAlmostOff ? "今晚战果满满，准备打卡回家好好休息！🌙" : "安静沉浸、高效推进关键事项，战力拉满 🔥",
      workRangeText: scheduleWorkRangeText
    };
  }

  // 加班日：7. 加班结束后 (curMin >= otEndMin)
  return {
    isWorkday: true,
    isScheduledOvertimeDay: true,
    isTodayOvertimeSkipped: false,
    isOvertimeToday: true,
    phase: "off_work",
    badgeLabel: "加班圆满达成 100%",
    title: "今日加班圆满收工",
    countdownLead: "辛苦啦",
    countdownHighlight: "自由时光开启",
    countdownUnit: "🌙",
    progressPercent: 100,
    subline: "今晚全力以赴、战功赫赫，犒劳自己安心休息！🥂",
    workRangeText: scheduleWorkRangeText
  };
});

// 倒计时卡片的展示层：沿用现有阶段、工时与排班计算。
const workDashboardDisplay = computed(() => {
  const info = workDashboardInfo.value;
  const schedule = workSchedule.value || DEFAULT_WORK_SCHEDULE;
  const offTime = info.isOvertimeToday ? schedule.overtimeEnd : schedule.workEnd;
  const stages = {
    before_work: { status: "准备开工", label: "距离上班", target: `${schedule.workStart} 上班` },
    morning_work: { status: "上午工作中", label: "距离午休", target: `${schedule.lunchStart} 午休` },
    lunch_break: { status: "午间休息", label: "距离下午开工", target: `${schedule.lunchEnd} 开工` },
    afternoon_work: {
      status: "下午工作中",
      label: info.isOvertimeToday ? "距离晚间休息" : "距离下班",
      target: `${schedule.workEnd} ${info.isOvertimeToday ? "休息" : "下班"}`
    },
    almost_off: { status: "即将下班", label: "距离下班", target: `${offTime} 下班` },
    overtime_work: { status: "晚间加班中", label: "距离下班", target: `${offTime} 下班` },
    before_dinner: { status: "白班已结束", label: "距离晚餐休息", target: `${schedule.dinnerStart} 晚休` },
    dinner_break: {
      status: "晚间休息",
      label: schedule.dinnerEnd === schedule.overtimeStart ? "距离晚间开工" : "距离晚休结束",
      target: `${schedule.dinnerEnd} ${schedule.dinnerEnd === schedule.overtimeStart ? "开工" : "晚休结束"}`
    },
    before_overtime: { status: "晚休已结束", label: "距离晚间开工", target: `${schedule.overtimeStart} 开工` },
    off_work: { status: "今日已完成", label: "今日工时已达成", target: `${offTime} 下班` },
    holiday: { status: info.badgeLabel, label: info.title, target: "今日无需打卡" }
  };
  const countdown = info.countdownHighlight || "";
  const matches = [...countdown.matchAll(/(\d+)(小时|分钟|分)/g)];
  const parts = matches.map(([, value, unit]) => ({ value, unit }));
  return {
    ...stages[info.phase],
    offTarget: `${offTime} 下班`,
    parts,
    progress: Math.min(100, Math.max(0, Number(info.progressPercent) || 0))
  };
});

const workEarnings = computed(() => calculateWorkEarnings({
  now: currentTime.value,
  schedule: workSchedule.value,
  isWorkday: workDashboardInfo.value.isWorkday,
  isOvertimeToday: workDashboardInfo.value.isOvertimeToday
}));
const workEarningsAmountParts = computed(() => formatWorkMoney(workEarnings.value.totalEarned, 4).split("."));
const workProgressSegments = computed(() => calculateWorkProgressSegments({
  now: currentTime.value,
  schedule: workSchedule.value,
  isWorkday: workDashboardInfo.value.isWorkday,
  isOvertimeToday: workDashboardInfo.value.isOvertimeToday
}));

// ==================== 极速记账浮层逻辑 ====================
const isQuickAccountingOpen = ref(false);
const quickAccountingSaving = ref(false);
const quickAccountingError = ref("");
const accountingBootstrapData = ref({ categories: [] });
const quickAccountingForm = ref({
  kind: "expense",
  amount: "",
  categoryId: null,
  note: ""
});

const DEFAULT_EXPENSE_CATS = [
  { id: "c_food", name: "餐饮美食" },
  { id: "c_traffic", name: "交通出行" },
  { id: "c_shopping", name: "日用购物" },
  { id: "c_entertainment", name: "休闲娱乐" },
  { id: "c_housing", name: "住房缴费" },
  { id: "c_other", name: "其他支出" }
];

const DEFAULT_INCOME_CATS = [
  { id: "c_salary", name: "薪资收入" },
  { id: "c_bonus", name: "奖金补贴" },
  { id: "c_investment", name: "理财收益" },
  { id: "c_other_in", name: "其他收入" }
];

const availableCategories = computed(() => {
  const cats = accountingBootstrapData.value?.categories || [];
  const filtered = cats.filter((item) => item.kind === quickAccountingForm.value.kind);
  if (filtered.length > 0) return filtered;
  return quickAccountingForm.value.kind === "expense" ? DEFAULT_EXPENSE_CATS : DEFAULT_INCOME_CATS;
});

async function loadAccountingCategories() {
  if (!props.sessionToken) return;
  try {
    const res = await getAccountingBootstrap(props.sessionToken);
    if (res?.categories?.length) {
      accountingBootstrapData.value = res;
    }
  } catch (e) {
    console.warn("预加载记账分类失败，将使用通用分类", e);
  }
}

function openQuickAccounting() {
  quickAccountingForm.value = {
    kind: "expense",
    amount: "",
    categoryId: null,
    note: ""
  };
  quickAccountingError.value = "";
  isQuickAccountingOpen.value = true;
  void loadAccountingCategories().then(() => {
    if (availableCategories.value.length > 0 && !quickAccountingForm.value.categoryId) {
      quickAccountingForm.value.categoryId = availableCategories.value[0].id;
    }
  });
}

function closeQuickAccounting() {
  isQuickAccountingOpen.value = false;
  quickAccountingError.value = "";
}

function setQuickAccountingKind(kind) {
  quickAccountingForm.value.kind = kind;
  const cats = availableCategories.value;
  if (cats.length > 0) {
    quickAccountingForm.value.categoryId = cats[0].id;
  }
}

async function handleQuickAccountingSubmit() {
  const amtStr = String(quickAccountingForm.value.amount || "").trim();
  if (!amtStr || !/^\d+(?:\.\d{1,2})?$/.test(amtStr) || Number(amtStr) <= 0) {
    quickAccountingError.value = "请输入合法的金额（大于0，最多两位小数）";
    return;
  }
  quickAccountingSaving.value = true;
  quickAccountingError.value = "";

  const now = currentTime.value;
  const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const cat = availableCategories.value.find((c) => c.id === quickAccountingForm.value.categoryId) || availableCategories.value[0];
  
  // 若 categoryId 为真实的数据库数字 ID 则传递，否则若为 fallback 字符 ID，尝试在已加载 categories 中匹配同名项
  let resolvedCategoryId = null;
  if (typeof cat?.id === "number") {
    resolvedCategoryId = cat.id;
  } else {
    const match = accountingBootstrapData.value?.categories?.find((item) => item.name === cat?.name && item.kind === quickAccountingForm.value.kind);
    if (match) resolvedCategoryId = match.id;
    else if (accountingBootstrapData.value?.categories?.length) {
      const firstSameKind = accountingBootstrapData.value.categories.find((item) => item.kind === quickAccountingForm.value.kind);
      if (firstSameKind) resolvedCategoryId = firstSameKind.id;
    }
  }

  const payload = {
    kind: quickAccountingForm.value.kind,
    amount: Number(amtStr).toFixed(2),
    transactionDate: formatDateKey(now),
    transactionTime: timeStr,
    categoryId: resolvedCategoryId,
    note: quickAccountingForm.value.note ? quickAccountingForm.value.note.trim() : (cat ? cat.name : "极速记账"),
    clientRequestId: `quick_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  };

  try {
    await createAccountingTransaction(props.sessionToken, payload);
    showAppToast(`记账成功！已存入今日${payload.kind === 'expense' ? '支出' : '收入'}`, "success");
    closeQuickAccounting();
  } catch (err) {
    quickAccountingError.value = err.message || "记账保存失败，请稍后重试";
  } finally {
    quickAccountingSaving.value = false;
  }
}

// ==================== 极速待办浮层逻辑 ====================
const isQuickTodoOpen = ref(false);
const quickTodoSaving = ref(false);
const quickTodoError = ref("");
const quickTodoForm = ref({
  content: "",
  quadrant: "important_not_urgent"
});

const TODO_QUADRANTS = [
  { key: "important_urgent", label: "重要且紧急", tag: "火急", colorClass: "quadrant-iu" },
  { key: "important_not_urgent", label: "重要不紧急", tag: "重点", colorClass: "quadrant-inu" },
  { key: "urgent_not_important", label: "紧急不重要", tag: "速办", colorClass: "quadrant-uni" },
  { key: "not_important_not_urgent", label: "不重要不紧急", tag: "备忘", colorClass: "quadrant-ninu" }
];

function openQuickTodo() {
  quickTodoForm.value = {
    content: "",
    quadrant: "important_not_urgent"
  };
  quickTodoError.value = "";
  isQuickTodoOpen.value = true;
}

function closeQuickTodo() {
  isQuickTodoOpen.value = false;
  quickTodoError.value = "";
}

async function handleQuickTodoSubmit() {
  const content = quickTodoForm.value.content.trim();
  if (!content) {
    quickTodoError.value = "请输入待办内容";
    return;
  }
  quickTodoSaving.value = true;
  quickTodoError.value = "";

  try {
    await createPersonalTodo(props.sessionToken, {
      todo_date: formatDateKey(currentTime.value),
      quadrant: quickTodoForm.value.quadrant,
      content: content
    });
    showAppToast("待办已成功加入今日事项！", "success");
    closeQuickTodo();
  } catch (err) {
    quickTodoError.value = err.message || "添加待办失败，请稍后重试";
  } finally {
    quickTodoSaving.value = false;
  }
}
</script>

<template>
  <section class="clock-home">
    <div class="clock-card">
      <div class="time-panel">
        <div class="clock-left-panel">
          <!-- 今日工时：极简时间卡 -->
          <div class="work-dashboard-card" :class="'phase-' + workDashboardInfo.phase">
            <div class="work-card-header">
              <div class="work-phase-label">
                <span class="work-phase-dot" aria-hidden="true"></span>
                <span>{{ workDashboardDisplay.status }}</span>
              </div>
              <button
                type="button"
                class="work-config-btn"
                title="自定义工时、收入与加班设置"
                aria-label="自定义工时、收入与加班设置"
                @click.stop="openWorkScheduleModal"
              >
                <Settings2 :size="14" aria-hidden="true" />
                <span>设置</span>
              </button>
            </div>
            <div class="work-time-range-hint">
              {{ workDashboardInfo.isWorkday ? workDashboardInfo.workRangeText.replace('~', '—') : '今天，留一点时间给自己' }}
            </div>
            <div v-if="workPreferencesLoading || workPreferencesSyncError" class="work-sync-state" role="status">
              <span>{{ workPreferencesLoading ? '正在同步账号设置…' : workPreferencesSyncError }}</span>
              <button v-if="workPreferencesSyncError" type="button" class="work-config-btn" :disabled="workPreferencesLoading || workPreferencesSaving" @click="loadWorkPreferences">重新同步</button>
            </div>

            <div class="work-countdown-hero">
              <div class="work-countdown-label">{{ workDashboardDisplay.label }}</div>
              <div
                v-if="workDashboardDisplay.parts.length"
                class="work-countdown-value"
                role="group"
                :aria-label="workDashboardInfo.countdownHighlight"
              >
                <span v-for="(part, index) in workDashboardDisplay.parts" :key="index" class="work-time-part" :class="{ 'is-minutes': part.unit === '分钟' || part.unit === '分' }" aria-hidden="true">
                  <span class="work-time-number">{{ part.value }}</span>
                  <span class="work-time-unit">{{ part.unit }}</span>
                </span>
              </div>
              <div v-else class="work-countdown-message">{{ workDashboardInfo.countdownHighlight }}</div>
            </div>

            <section v-if="workSchedule.showEarnings" class="work-earnings-section" :class="{ 'has-large-amount': workEarningsAmountParts[0].length > 8 }" aria-label="今日工作收入估算">
              <div class="work-earnings-heading">
                <span><WalletCards :size="14" aria-hidden="true" />今日已赚</span>
                <span class="work-earnings-estimate">估算</span>
              </div>
              <div class="work-earnings-amount"><span class="work-earnings-currency">¥</span><span class="work-earnings-whole">{{ workEarningsAmountParts[0] }}</span><span class="work-earnings-fraction">.{{ workEarningsAmountParts[1] }}</span></div>
              <div class="work-earnings-breakdown">
                <span>常规 <strong>¥{{ formatWorkMoney(workEarnings.regularEarned) }}</strong></span>
                <span>加班 <strong>¥{{ formatWorkMoney(workEarnings.overtimeEarned) }}</strong></span>
              </div>
              <div class="work-earnings-summary">
                <span>今日预计</span>
                <strong>¥{{ formatWorkMoney(workEarnings.totalExpected) }}</strong>
              </div>
              <p class="work-earnings-caption"><template v-if="workDashboardInfo.isWorkday"><span>已工作 {{ formatWorkedDuration(workEarnings.workedSeconds) }}</span><span>休息时暂停累计</span></template><span v-else>今日休息，收入不累计</span></p>
            </section>

            <div v-if="workDashboardInfo.isWorkday" class="work-progress-section">
              <div
                class="work-progress-track"
                role="progressbar"
                aria-label="今日总工时完成进度"
                :aria-valuetext="`已工作${formatWorkedDuration(workEarnings.workedSeconds)}，今日计划${formatWorkedDuration(workEarnings.targetSeconds)}，完成${workDashboardDisplay.progress}%`"
                title="按全天有效工时计算，午休和晚休不计；今日计划包含未跳过的加班"
                :aria-valuenow="workDashboardDisplay.progress"
                :aria-valuemin="0"
                :aria-valuemax="100"
              >
                <span
                  v-for="segment in workProgressSegments"
                  :key="segment.id"
                  class="work-progress-segment"
                  :class="`segment-${segment.id}`"
                  :style="{ flexGrow: segment.durationSeconds }"
                  :title="`${segment.label} ${segment.start}—${segment.end}，完成 ${segment.displayPercent}%`"
                  aria-hidden="true"
                ><span class="work-progress-fill" :style="{ transform: `scaleX(${segment.percent / 100})` }"></span></span>
              </div>
              <div class="work-progress-stages" aria-label="今日工作时段">
                <span v-for="segment in workProgressSegments" :key="segment.id" class="work-progress-stage" :class="[`segment-${segment.id}`, { 'is-current': segment.isCurrent }]" :title="`${segment.start}—${segment.end}`">
                  <span class="work-stage-dot" aria-hidden="true"></span>
                  <span>{{ segment.label }}</span>
                  <strong>{{ segment.displayPercent }}%</strong>
                </span>
              </div>
              <div class="work-progress-meta">
                <span>今日总工时 <strong>{{ workDashboardDisplay.progress }}%</strong></span>
                <span>{{ workDashboardDisplay.offTarget }}</span>
              </div>
              <p class="work-progress-caption">已工作 {{ formatWorkedDuration(workEarnings.workedSeconds) }} / 计划 {{ formatWorkedDuration(workEarnings.targetSeconds) }}（不含休息）</p>
            </div>
            <div v-else class="work-rest-caption">今日无需打卡，安心享受休息时光</div>

            <div v-if="workDashboardInfo.isScheduledOvertimeDay" class="work-ot-action-bar">
              <span class="work-ot-status">{{ workDashboardInfo.isTodayOvertimeSkipped ? '今晚加班已跳过' : `今晚加班至 ${workSchedule.overtimeEnd}` }}</span>
              <button
                type="button"
                class="skip-ot-btn"
                :disabled="!workPreferencesReady || workPreferencesLoading || workPreferencesSaving"
                :aria-label="workDashboardInfo.isTodayOvertimeSkipped ? '恢复今晚加班' : '跳过今晚加班'"
                :title="workDashboardInfo.isTodayOvertimeSkipped ? '恢复今晚加班计划与倒计时' : '跳过今晚加班，按常规时间下班'"
                @click.stop="toggleSkipTodayOvertime"
              >
                <RotateCcw v-if="workDashboardInfo.isTodayOvertimeSkipped" :size="12" aria-hidden="true" />
                <span>{{ workDashboardInfo.isTodayOvertimeSkipped ? '恢复' : '跳过加班' }}</span>
              </button>
            </div>
          </div>

          <!-- 时长精致看板 -->
          <div class="home-tenure-card" @click="!isEditingEvents && toggleEditEvents()">
            
            <!-- 显示状态 -->
            <div v-if="!isEditingEvents" class="tenure-display-area">
              <div class="tenure-display-content">
                <template v-if="currentUser?.event1Date || currentUser?.event2Date">
                  <!-- 事件 1 -->
                  <div v-if="currentUser?.event1Date" class="tenure-item-row" :title="`日期: ${currentUser.event1Date} (轻触卡片修改)`">
                    <div class="tenure-item-left">
                      <Briefcase class="tenure-icon" :size="13" />
                      <span class="tenure-item-label">{{ currentUser.event1Title || '时间一' }}:</span>
                    </div>
                    <span class="tenure-value-inline">
                      <span v-if="event1Tenure.years > 0" class="num-highlight">{{ event1Tenure.years }}<span class="unit">年</span></span>
                      <span v-if="event1Tenure.months > 0" class="num-highlight">{{ event1Tenure.months }}<span class="unit">个月</span></span>
                      <span class="num-highlight">{{ event1Tenure.days }}<span class="unit">天</span></span>
                    </span>
                  </div>
                  <!-- 事件 2 -->
                  <div v-if="currentUser?.event2Date" class="tenure-item-row" :title="`日期: ${currentUser.event2Date} (轻触卡片修改)`">
                    <div class="tenure-item-left">
                      <Briefcase class="tenure-icon" :size="13" />
                      <span class="tenure-item-label">{{ currentUser.event2Title || '时间二' }}:</span>
                    </div>
                    <span class="tenure-value-inline">
                      <span v-if="event2Tenure.years > 0" class="num-highlight">{{ event2Tenure.years }}<span class="unit">年</span></span>
                      <span v-if="event2Tenure.months > 0" class="num-highlight">{{ event2Tenure.months }}<span class="unit">个月</span></span>
                      <span class="num-highlight">{{ event2Tenure.days }}<span class="unit">天</span></span>
                    </span>
                  </div>
                </template>
                <template v-else>
                  <div class="tenure-item-row justify-center">
                    <Briefcase class="tenure-icon" :size="13" />
                    <span class="tenure-placeholder-inline">轻触设定今日时间历程目标</span>
                  </div>
                </template>
              </div>
              <button 
                class="tenure-edit-btn-inline" 
                type="button" 
                aria-label="设置时长"
                title="设置时长"
                @click.stop="toggleEditEvents"
              >
                <Pencil :size="11" />
              </button>
            </div>

            <!-- 编辑状态 -->
            <div v-else class="tenure-edit-row">
              <div class="events-edit-form">
                <!-- 事件 1 编辑 -->
                <div class="event-edit-group">
                  <label class="event-edit-field">
                    <span class="event-edit-label">时间一标题</span>
                    <input
                      type="text"
                      v-model="editEvent1Title"
                      placeholder="标题一 (如: 入职)"
                      class="tenure-title-input-mini"
                      maxlength="16"
                    />
                  </label>
                  <label class="event-edit-field">
                    <span class="event-edit-label">时间一日期</span>
                    <input
                      type="date"
                      v-model="editEvent1Date"
                      class="tenure-date-input-mini"
                      :max="todayStr"
                    />
                  </label>
                </div>
                <!-- 事件 2 编辑 -->
                <div class="event-edit-group">
                  <label class="event-edit-field">
                    <span class="event-edit-label">时间二标题</span>
                    <input
                      type="text"
                      v-model="editEvent2Title"
                      placeholder="标题二 (如: 结婚)"
                      class="tenure-title-input-mini"
                      maxlength="16"
                    />
                  </label>
                  <label class="event-edit-field">
                    <span class="event-edit-label">时间二日期</span>
                    <input
                      type="date"
                      v-model="editEvent2Date"
                      class="tenure-date-input-mini"
                      :max="todayStr"
                    />
                  </label>
                </div>
                <!-- 动作与错误 -->
                <div class="tenure-edit-actions">
                  <p v-if="eventsError" class="tenure-error-msg-mini">{{ eventsError }}</p>
                  <div class="tenure-action-btns">
                    <button 
                      class="tenure-action-btn save" 
                      type="button" 
                      :disabled="isSavingEvents" 
                      @click="saveTimeEvents"
                      aria-label="保存时间历程"
                      title="保存"
                    >
                      <span v-if="isSavingEvents" class="loading-spinner-micro-mini"></span>
                      <Check v-else :size="12" />
                    </button>
                    <button 
                      class="tenure-action-btn cancel" 
                      type="button" 
                      @click.stop="toggleEditEvents"
                      aria-label="取消编辑时间历程"
                      title="取消"
                    >
                      <X :size="12" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </div>

        <div class="clock-readout">
          <div class="clock-hero-surface">
            <p class="date-line">{{ dateLine }}</p>
            <p class="digital-time">{{ digitalTime }}</p>
          </div>
          
          <!-- 一键动作快捷芯片坞 (Quick Action Chips Dock) -->
          <div class="quick-actions-dock" aria-label="快捷导航操作坞">
            <button
              type="button"
              class="quick-action-chip is-doc-schedule"
              @click="$emit('navigate', 'doc-schedule')"
              title="跳转工作日报"
            >
              <div class="chip-icon-wrapper is-blue">
                <Notebook :size="15" stroke-width="2.2" />
              </div>
              <div class="chip-info">
                <span class="chip-label">工作日报</span>
                <span class="chip-sub">日程复盘</span>
              </div>
            </button>

            <button
              type="button"
              class="quick-action-chip is-todo"
              @click="$emit('navigate', 'personal-todo')"
              title="跳转个人待办"
            >
              <div class="chip-icon-wrapper is-indigo">
                <ListChecks :size="15" stroke-width="2.2" />
              </div>
              <div class="chip-info">
                <span class="chip-label">个人待办</span>
                <span class="chip-sub">象限清单</span>
              </div>
            </button>

            <button
              type="button"
              class="quick-action-chip is-weather"
              @click="$emit('navigate', 'weather')"
              title="跳转天气预报"
            >
              <div class="chip-icon-wrapper is-amber">
                <CloudSun :size="15" stroke-width="2.2" />
              </div>
              <div class="chip-info">
                <span class="chip-label">天气预报</span>
                <span class="chip-sub">晴雨冷暖</span>
              </div>
            </button>

            <button
              type="button"
              class="quick-action-chip is-ai-news"
              @click="$emit('navigate', 'ai-news')"
              title="跳转AI早报"
            >
              <div class="chip-icon-wrapper is-teal">
                <Newspaper :size="15" stroke-width="2.2" />
              </div>
              <div class="chip-info">
                <span class="chip-label">AI早报</span>
                <span class="chip-sub">前沿资讯</span>
              </div>
            </button>
          </div>
          
          <!-- 移动端 iOS 双列小组件行 (Weather & Quote Widgets) -->
          <div class="home-widgets-row">
            <!-- 主页天气精致看板 -->
            <button
              v-if="homeWeather" 
              class="home-weather-card" 
              type="button"
              :aria-label="`查看${homeWeather.cityName}天气详情，当前${homeWeather.temp}度，${homeWeather.label}`"
              title="查看天气详情"
              @click="$emit('view-weather')"
            >
              <span class="weather-main">
                <component :is="homeWeather.icon" class="weather-icon" :class="homeWeather.iconColor"></component>
                <span class="weather-temp">{{ homeWeather.temp }}°C</span>
                <span class="weather-label">{{ homeWeather.label }}</span>
              </span>
              
              <span class="weather-details">
                <span class="detail-item">
                  <span class="detail-label">气温范围</span>
                  <span class="detail-val">{{ homeWeather.tempMin }}° ~ {{ homeWeather.tempMax }}°</span>
                </span>
                <span class="detail-item">
                  <span class="detail-label">湿度</span>
                  <span class="detail-val">{{ homeWeather.humidity }}%</span>
                </span>
                <span class="detail-item">
                  <span class="detail-label">风速</span>
                  <span class="detail-val">{{ homeWeather.windSpeed }} km/h</span>
                </span>
              </span>

              <span class="weather-location">
                <span>{{ homeWeather.cityName }}</span>
                <ChevronRight class="arrow-icon" :size="14" stroke-width="2.5" />
              </span>
            </button>

            <!-- 💡 每日金句/名人名言 (Inspiration Card) -->
            <div class="inspiration-card" aria-label="每日名言">
              <div class="card-header">
                <div class="header-left">
                  <Quote class="quote-icon" :size="16" />
                  <span class="card-title">每日金句</span>
                </div>
                <button 
                  class="refresh-button" 
                  type="button" 
                  title="换一句" 
                  aria-label="随机换一句名言"
                  @click="refreshQuote"
                >
                  <RefreshCw class="refresh-icon" :size="13" />
                </button>
              </div>
              <div class="card-body">
                <div class="quote-text-wrapper">
                  <p class="quote-content">“{{ displayQuote.content }}”</p>
                </div>
                <div class="quote-meta">
                  <span class="quote-tag" :class="'tag-' + displayQuote.category">{{ displayQuote.category }}</span>
                  <span class="quote-author">— {{ displayQuote.author }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>

      <aside
        class="calendar-panel"
        aria-label="本月日历"
        @touchstart="onCalendarTouchStart"
        @touchmove="onCalendarTouchMove"
        @touchend="onCalendarTouchEnd"
        @touchcancel="cancelCalendarTouch"
      >
        <div class="calendar-header">
          <div>
            <p class="calendar-eyebrow">农历日历</p>
            <h2>{{ monthTitle }}</h2>
          </div>
          <div class="calendar-actions" aria-label="月份切换">
            <button
              class="calendar-nav-button holiday-schedule-button"
              type="button"
              :aria-label="canManageHolidays ? '假期安排与管理设置' : '查看国家法定节假日与休假安排'"
              :title="canManageHolidays ? '假期安排与管理设置' : '查看国家法定节假日与休假安排'"
              @click="openHolidaySettings('statutory')"
            >
              <CalendarCheck2 :size="17" stroke-width="2.1" />
            </button>
            <button
              class="calendar-nav-button"
              type="button"
              aria-label="回到今天"
              title="回到今天"
              :disabled="isViewingCurrentMonth"
              @click="goToToday"
            >
              <CalendarDays :size="17" stroke-width="2.1" />
            </button>
            <button class="calendar-nav-button" type="button" aria-label="上个月" title="上个月" @click="shiftCalendarMonth(-1)">
              <ChevronLeft :size="18" stroke-width="2.2" />
            </button>
            <button class="calendar-nav-button" type="button" aria-label="下个月" title="下个月" @click="shiftCalendarMonth(1)">
              <ChevronRight :size="18" stroke-width="2.2" />
            </button>
          </div>
        </div>

        <!-- 放假倒计时温馨提醒（全员可点击直达对应日期） -->
        <div
          v-if="nextHolidayCountdown"
          class="holiday-countdown-strip is-clickable"
          role="button"
          tabindex="0"
          :title="`轻触直达【${nextHolidayCountdown.name}】休假日期`"
          @click="focusDate(nextHolidayCountdown.date)"
        >
          <div class="countdown-strip-main">
            <CalendarDays class="countdown-icon" :size="16" stroke-width="2.1" aria-hidden="true" />
            <span class="countdown-text">{{ nextHolidayCountdown.label }}</span>
          </div>
          <span class="countdown-hint">
            <span>直达</span>
            <ChevronRight :size="13" stroke-width="2.4" />
          </span>
        </div>

        <!-- 本月假期快速一览标签 (对所有用户开放，支持横向手势、滚轮与箭头切换) -->
        <div v-if="monthHolidaysSummary.length" class="month-holidays-wrapper">
          <button
            v-if="canScrollHolidaysLeft"
            type="button"
            class="holidays-scroll-nav-btn is-prev"
            aria-label="向左滚动查看更多休假"
            title="向左滚动"
            @click.stop="scrollHolidaysBar(-1)"
          >
            <ChevronLeft :size="13" stroke-width="2.6" />
          </button>

          <div
            ref="monthHolidaysBarRef"
            class="month-holidays-bar"
            :class="{
              'has-overflow-right': canScrollHolidaysRight,
              'has-overflow-left': canScrollHolidaysLeft
            }"
            aria-label="本月休假安排"
            tabindex="0"
            @scroll.passive="checkHolidaysBarScroll"
            @wheel="onHolidaysBarWheel"
            @mousedown="onHolidaysBarMouseDown"
            @touchstart.stop
            @touchmove.stop
          >
            <div class="month-holidays-scroll">
              <button
                v-for="h in monthHolidaysSummary"
                :key="h.targetDate + h.name"
                type="button"
                class="month-holiday-chip"
                :class="`is-${h.type}`"
                :title="`在日历中高亮 ${h.name}`"
                @click="onChipClick(h.targetDate)"
              >
                <Sparkles v-if="h.type === 'statutory'" :size="11" class="chip-sparkle" />
                <span class="chip-name">{{ h.name }}</span>
                <span class="chip-range">{{ h.label }}</span>
              </button>
            </div>
          </div>

          <button
            v-if="canScrollHolidaysRight"
            type="button"
            class="holidays-scroll-nav-btn is-next"
            aria-label="向右滚动查看更多休假"
            title="向右滚动"
            @click.stop="scrollHolidaysBar(1)"
          >
            <ChevronRight :size="13" stroke-width="2.6" />
          </button>
        </div>

        <div class="calendar-weekdays">
          <span v-for="label in weekLabels" :key="label">{{ label }}</span>
        </div>

        <div
          ref="calendarGridRef"
          class="calendar-grid"
          :class="{ 'is-fisheye-active': calendarFisheyeActive }"
          @pointerdown="onCalendarDayPointerDown"
          @pointermove="onCalendarDayPointerMove"
          @pointerup="releaseCalendarFisheye"
          @pointerleave="releaseCalendarFisheye"
          @pointercancel="resetCalendarFisheye"
          @focusin="onCalendarDayFocus"
          @focusout="releaseCalendarFisheye"
          :style="{
            transform: `translate3d(${calendarSwipeOffset}px, 0, 0)`,
            transition: isCalendarSwiping ? 'none' : 'transform 260ms cubic-bezier(0.34, 1.56, 0.64, 1)'
          }"
        >
          <span
            v-for="item in calendarDays"
            :key="item.key"
            class="calendar-day-motion"
            :data-date="item.dateKey"
            :class="{ 'is-fisheye-focused': calendarFisheyeDate === item.dateKey, 'is-today': item.isToday, 'is-targeted': targetedCalendarDate === item.dateKey }"
          >
            <component
              :is="item.isBlank ? 'span' : 'button'"
              :type="item.isBlank ? undefined : 'button'"
              class="calendar-day"
              :class="{
                'is-blank': item.isBlank,
                'is-weekend': item.isWeekend,
                'is-today': item.isToday,
                'is-holiday': item.isHoliday,
                'is-workday-override': item.isWorkdayOverride,
                'is-targeted': targetedCalendarDate === item.dateKey
              }"
              :aria-label="item.ariaLabel"
              :aria-current="item.isToday ? 'date' : undefined"
              :aria-hidden="item.isBlank ? true : undefined"
              :title="item.holidayName ? `${item.holidayName}（${item.holidaySource === 'custom' ? '人工配置' : '国家法定放假日'}）` : ''"
              @click="item.dateKey && focusDate(item.dateKey)"
            >
              <span class="calendar-solar-row">
                <span class="calendar-solar">{{ item.day }}</span>
              </span>
              <span v-if="item.isHoliday" class="calendar-holiday-badge">休</span>
              <span v-else-if="item.isWorkdayOverride" class="calendar-workday-badge">班</span>
              <span
                v-if="!item.isBlank"
                class="calendar-lunar"
                :class="{
                  'is-holiday-label': item.isHoliday,
                  'is-workday-label': item.isWorkdayOverride
                }"
              >
                {{ item.lunarText }}
              </span>
            </component>
          </span>
        </div>

        <div class="calendar-holiday-legend">
          <div class="legend-badges-group">
            <span class="calendar-holiday-badge legend-badge">休</span>
            <span>放假</span>
            <span class="calendar-workday-badge legend-badge">班</span>
            <span>调休上班</span>
          </div>
          <div class="legend-actions-group">
            <button
              class="legend-schedule-btn"
              type="button"
              :title="canManageHolidays ? '法定节假日与休假安排设置' : '查看国家法定节假日与休假安排'"
              @click="openHolidaySettings('statutory')"
            >
              <CalendarCheck2 :size="12" stroke-width="2.2" />
              <span>法定假期安排</span>
            </button>
            <button
              ref="petSettingsToggleRef"
              class="legend-schedule-btn pet-selector-btn"
              type="button"
               :title="petSession?.state.enabled ? '陪伴设置' : '切换宠物'"
              @click="openPetSettings"
            >
              <span class="selector-emoji" aria-hidden="true"><PixelPetSprite v-if="housePetActive && petSession.companion" :species="petSession.companion.species" :stage="petSession.companion.stage" :affinity="petSession.companion.affinity" style="width:18px;height:18px" /><template v-else>{{ currentPetEmoji }}</template></span>
              <span class="selector-text">{{ petSession?.state.enabled ? '陪伴设置' : '切换宠物' }}</span>
            </button>
          </div>
        </div>
      </aside>
      <PetCompanionWidget v-if="housePetActive" :session="petSession" :active="petActive" surface="home" @settings="openPetSettings" @open-room="id => emit('open-pet-room',id)" /><PixelPet v-else ref="pixelPetRef" :storage-scope="storageScope" @update:pet="onPetUpdated" /><PetCompanionSettings v-if="petSession?.state.enabled" ref="petSettingsRef" :session="petSession" surface="home" :classic-label="currentPetLabel" @cycle-classic="handleCyclePet" @open-room="id => emit('open-pet-room',id)" />
    </div>

    <div class="status-strip">
      <div class="status-leading-group">
        <div
          class="status-idle-pill"
          :title="`系统检测到持续 ${sessionIdleMinutes} 分钟无操作将自动启用屏幕空闲保护`"
        >
          <ShieldCheck :size="13" stroke-width="2.2" class="status-shield-icon" />
          <span>{{ sessionIdleMinutes }} 分钟空闲保护</span>
          <span class="status-pulse-dot" title="实时安全守护中"></span>
        </div>
      </div>
      <div v-if="isDesktopAppsEnabled" class="desktop-app-dock">
      <section
        class="desktop-app-inline-panel"
        :class="{
          'is-open': isDesktopAppsOpen,
          'is-ready': isDesktopAppsUiReady
        }"
        :aria-hidden="!isDesktopAppsOpen"
        aria-label="常用应用列表"
      >
        <div v-if="desktopAppsLoading" class="desktop-app-inline-state">正在加载应用…</div>
        <div v-else-if="desktopAppsError" class="desktop-app-inline-state is-error">{{ desktopAppsError }}</div>
        <div v-else class="desktop-app-inline-scroll">
          <div class="desktop-app-inline-scroll-content">
            <button
              v-for="app in desktopApps"
              :key="app.id"
              class="desktop-app-inline-item"
              :class="`is-${app.accent}`"
              type="button"
              :disabled="!app.available || Boolean(launchingDesktopAppId)"
              :title="app.available ? `启动 ${app.name}` : `${app.name} 未安装或未配置`"
              @click="handleLaunchDesktopApp(app)"
            >
              <component :is="getDesktopAppIcon(app.icon)" :size="15" stroke-width="2.2" />
              <span>{{ launchingDesktopAppId === app.id ? '启动中…' : app.name }}</span>
            </button>
            <button class="desktop-app-inline-manage" type="button" @click="openDesktopAppManager()">管理</button>
          </div>
        </div>
      </section>
      <Transition name="desktop-app-popover">
        <div v-if="isDesktopAppsOpen && isDesktopAppsManagerOpen" class="desktop-app-manager-backdrop" @click.self="closeDesktopAppManager">
        <section id="desktop-apps-panel" class="desktop-app-popover" aria-labelledby="desktop-apps-title">
          <div class="desktop-apps-heading">
            <div>
              <p class="desktop-apps-eyebrow">QUICK LAUNCH</p>
              <h2 id="desktop-apps-title">常用应用</h2>
              <p>仅启动本机已配置的应用</p>
            </div>
            <div class="desktop-app-heading-actions">
              <button class="desktop-app-manage" type="button" @click="closeDesktopAppManager">
                返回
              </button>
              <button class="desktop-app-close" type="button" aria-label="关闭应用管理" title="关闭管理" @click="closeDesktopAppManager">
                <X :size="17" />
              </button>
            </div>
          </div>

          <form v-if="isDesktopAppsManagerOpen" class="desktop-app-manager" @submit.prevent="saveDesktopAppConfiguration">
            <div class="desktop-app-manager-title">
              <div>
                <strong>{{ desktopAppForm.id ? "编辑应用" : "新增应用" }}</strong>
                <span>填写本机程序路径与启动参数</span>
              </div>
              <button class="desktop-app-new-button" type="button" @click="openDesktopAppManager()">+ 新增应用</button>
            </div>
            <label><span>名称</span><input v-model="desktopAppForm.name" maxlength="64" required /></label>
            <label><span>说明</span><input v-model="desktopAppForm.description" maxlength="160" /></label>
            <label class="desktop-app-path-field"><span>可执行文件（绝对 .exe 路径）</span><input v-model="desktopAppForm.executable" placeholder="C:\\Program Files\\App\\App.exe" required /></label>
            <label><span>启动参数（每行一项，可留空）</span><textarea v-model="desktopAppForm.argsText" rows="2" /></label>
            <div class="desktop-app-form-row">
              <label><span>图标</span><select v-model="desktopAppForm.icon"><option>AppWindow</option><option>Code2</option><option>FileText</option><option>FolderOpen</option><option>Terminal</option></select></label>
              <label><span>颜色</span><select v-model="desktopAppForm.accent"><option value="teal">青绿</option><option value="sky">天蓝</option><option value="violet">紫色</option><option value="indigo">靛蓝</option></select></label>
            </div>
            <p v-if="desktopAppFormError" class="desktop-app-form-error">{{ desktopAppFormError }}</p>
            <div class="desktop-app-form-actions">
              <button type="submit" :disabled="desktopAppSaving || desktopAppReordering">
                <Check :size="16" stroke-width="2.5" />
                {{ desktopAppSaving ? "保存中…" : "保存配置" }}
              </button>
            </div>

            <section class="desktop-app-configurations" aria-label="已配置应用">
              <div class="desktop-app-configurations-heading">
                <div>
                  <strong>已配置应用</strong>
                  <span>使用上下按钮调整主页显示顺序</span>
                </div>
                <em>{{ desktopApps.length }} 个</em>
              </div>
              <div class="desktop-app-config-list">
                <article
                  v-for="(app, index) in desktopApps"
                  :key="app.id"
                  class="desktop-app-config-item"
                  :class="[{ 'is-active': desktopAppForm.id === app.id }, `is-${app.accent}`]"
                >
                  <button type="button" class="desktop-app-config-main" @click="openDesktopAppManager(app)">
                    <span class="desktop-app-config-order">{{ index + 1 }}</span>
                    <span class="desktop-app-config-icon"><component :is="getDesktopAppIcon(app.icon)" :size="17" stroke-width="2.2" /></span>
                    <span class="desktop-app-config-copy"><strong>{{ app.name }}</strong><small>{{ app.description || "未填写说明" }}</small></span>
                  </button>
                  <div class="desktop-app-config-actions">
                    <button type="button" title="上移" aria-label="上移" :disabled="index === 0 || desktopAppReordering" @click="moveDesktopApp(app, -1)"><ChevronUp :size="15" /></button>
                    <button type="button" title="下移" aria-label="下移" :disabled="index === desktopApps.length - 1 || desktopAppReordering" @click="moveDesktopApp(app, 1)"><ChevronDown :size="15" /></button>
                    <button type="button" class="is-delete" title="删除" aria-label="删除" @click="removeDesktopAppConfiguration(app)"><Trash2 :size="15" /></button>
                  </div>
                </article>
              </div>
            </section>
          </form>
          <div v-else-if="desktopAppsLoading" class="desktop-apps-state">
            <LoaderCircle :size="18" class="desktop-apps-spinner" /> 正在准备常用应用…
          </div>
          <div v-else-if="desktopAppsError" class="desktop-apps-state is-error">
            <span>{{ desktopAppsError }}</span>
            <button type="button" @click="loadDesktopApps">重试</button>
          </div>
          <div v-else class="desktop-apps-grid">
            <button
              v-for="app in desktopApps"
              :key="app.id"
              class="desktop-app-card"
              :class="[`is-${app.accent}`, { 'is-launching': launchingDesktopAppId === app.id }]"
              type="button"
              :disabled="!app.available || Boolean(launchingDesktopAppId)"
              :title="app.available ? `启动 ${app.name}` : `${app.name} 未安装或未配置`"
              @click="handleLaunchDesktopApp(app)"
            >
              <span class="desktop-app-icon"><component :is="getDesktopAppIcon(app.icon)" :size="20" stroke-width="2.15" /></span>
              <span class="desktop-app-copy">
                <strong>{{ app.name }}</strong>
                <small>{{ app.description }}</small>
              </span>
              <LoaderCircle v-if="launchingDesktopAppId === app.id" class="desktop-app-launching" :size="17" />
              <span v-else class="desktop-app-arrow">↗</span>
            </button>
          </div>
        </section>
        </div>
      </Transition>

      <button
        class="desktop-app-dock-trigger"
        type="button"
        :aria-expanded="isDesktopAppsOpen"
        aria-controls="desktop-apps-panel"
        @click="toggleDesktopApps"
      >
        <AppWindow :size="18" stroke-width="2.1" />
        <span>常用应用</span>
        <span class="desktop-app-dock-count">{{ desktopApps.length }}</span>
        <ChevronLeft
          class="desktop-app-dock-chevron"
          :class="{ 'is-open': isDesktopAppsOpen }"
          :size="15"
          stroke-width="2.4"
          aria-hidden="true"
        />
      </button>
    </div>
    </div>

    <IosBottomSheet
      :open="isHolidaySettingsOpen"
      title-id="holiday-settings-title"
      max-width="720px"
      dialog-class="holiday-settings-sheet-panel"
      @close="closeHolidaySettings"
    >
      <div class="holiday-settings-sheet-inner">
        <header class="holiday-settings-header">
          <div>
            <div class="holiday-header-title-row">
              <h2 id="holiday-settings-title">{{ canManageHolidays ? "假期安排与管理设置" : "节假日与休假安排" }}</h2>
              <span class="holiday-public-tag">全员开放</span>
            </div>
            <p>国家法定节假日全员共享{{ canManageHolidays ? " · 管理员可自定义调休与公司假期" : " · 实时同步国务院法定放假安排与公司排班" }}</p>
          </div>
          <button class="calendar-nav-button" type="button" aria-label="关闭假期设置" title="关闭" @click="closeHolidaySettings">
            <X :size="18" stroke-width="2.2" />
          </button>
        </header>

        <!-- 选项卡切换: 国家法定节假日 VS 公司调休与排班 -->
        <div class="holiday-tabs-bar" role="tablist">
          <button
            type="button"
            class="holiday-tab-item"
            :class="{ 'is-active': activeHolidayTab === 'statutory' }"
            role="tab"
            :aria-selected="activeHolidayTab === 'statutory'"
            @click="activeHolidayTab = 'statutory'"
          >
            <PartyPopper :size="15" />
            <span>国家法定节假日 ({{ currentYearStatutoryHolidays.length }} 组)</span>
          </button>
          <button
            type="button"
            class="holiday-tab-item"
            :class="{ 'is-active': activeHolidayTab === 'overrides' }"
            role="tab"
            :aria-selected="activeHolidayTab === 'overrides'"
            @click="activeHolidayTab = 'overrides'"
          >
            <CalendarCheck2 :size="15" />
            <span>公司调休与排班 ({{ sortedHolidayOverrides.length }} 条)</span>
          </button>
        </div>

        <!-- 选项卡 1：国家法定节假日（所有用户可见） -->
        <div v-if="activeHolidayTab === 'statutory'" class="holiday-statutory-panel">
          <div class="statutory-overview-header">
            <span>{{ displayedMonth.getFullYear() }} 年度法定节假日安排（共 {{ currentYearStatutoryHolidays.length }} 组，所有员工均可查看）：</span>
          </div>

          <div class="statutory-cards-container">
            <article
              v-for="h in currentYearStatutoryHolidays"
              :key="h.name"
              class="statutory-holiday-card"
              :class="{
                'is-current-month': h.month === (displayedMonth.getMonth() + 1),
                'is-featured': h.name === '中秋'
              }"
            >
              <div class="statutory-card-main">
                <div class="statutory-card-header">
                  <div class="statutory-name-wrap">
                    <strong class="statutory-holiday-title">{{ h.fullName }}</strong>
                    <span v-if="h.month === (displayedMonth.getMonth() + 1)" class="statutory-badge-current">本月</span>
                    <span v-if="h.name === '中秋'" class="statutory-badge-featured">即将到来 · 连休 3 天</span>
                  </div>
                  <span class="statutory-holiday-days">放假 {{ h.daysCount }} 天</span>
                </div>
                <div class="statutory-card-dates">
                  <span class="statutory-date-range">{{ h.rangeText }}</span>
                  <span class="statutory-lunar-tip">农历{{ h.lunarLabel }}</span>
                </div>
                <p class="statutory-holiday-desc">{{ h.desc }}</p>
              </div>

              <div class="statutory-card-actions">
                <button
                  type="button"
                  class="statutory-action-btn is-jump"
                  @click="focusDateAndClose(h.firstDate)"
                  title="在主页日历中定位"
                >
                  日历查看
                </button>
                <button
                  v-if="canManageHolidays"
                  type="button"
                  class="statutory-action-btn is-edit"
                  @click="prefillHolidayOverride(h.firstDate, h.fullName)"
                  title="以此法定节假日为基准进行人工调休或覆盖"
                >
                  自定义调休
                </button>
              </div>
            </article>
          </div>
        </div>

        <!-- 选项卡 2：公司调休与自定义排班 -->
        <div v-else-if="activeHolidayTab === 'overrides'" class="holiday-overrides-panel">
          <!-- 管理员可见新增/修改表单 -->
          <div v-if="canManageHolidays" class="holiday-admin-form-box">
            <div class="holiday-admin-form-title">
              <strong>{{ isEditingHoliday ? "修改公司假期/调休" : "新增公司放假 / 调休" }}</strong>
              <small>人工配置将优先于国家法定节假日显示在日历上</small>
            </div>

            <form class="holiday-settings-form" @submit.prevent="saveHolidayConfiguration">
              <label>
                <span>日期</span>
                <input
                  v-model="holidayForm.date"
                  class="input input-bordered"
                  type="date"
                  required
                  :disabled="isEditingHoliday"
                />
              </label>

              <label>
                <span>类型</span>
                <select v-model="holidayForm.type" class="select select-bordered">
                  <option value="holiday">放假</option>
                  <option value="workday">调休上班</option>
                </select>
              </label>

              <label class="holiday-name-field">
                <span>名称</span>
                <input
                  v-model="holidayForm.name"
                  class="input input-bordered"
                  maxlength="12"
                  placeholder="例如：公司年会假或中秋连休"
                  type="text"
                />
              </label>

              <div class="holiday-form-actions">
                <button class="btn btn-primary holiday-save-button" :disabled="holidayConfigSaving" type="submit">
                  <span v-if="holidayConfigSaving" class="loading loading-spinner loading-xs"></span>
                  <Check v-else :size="17" stroke-width="2.2" />
                  {{ isEditingHoliday ? "更新配置" : "保存配置" }}
                </button>
                <button
                  v-if="isEditingHoliday"
                  class="holiday-cancel-button"
                  type="button"
                  aria-label="取消编辑"
                  title="取消编辑"
                  :disabled="holidayConfigSaving"
                  @click="cancelHolidayEdit"
                >
                  <RotateCcw :size="17" stroke-width="2.1" />
                </button>
              </div>
            </form>
          </div>

          <p v-if="holidayConfigError" class="holiday-settings-error">{{ holidayConfigError }}</p>

          <div class="holiday-settings-list">
            <div class="holiday-settings-list-header">
              <h3>已生效公司排班配置</h3>
              <span>{{ sortedHolidayOverrides.length }} 条</span>
            </div>

            <p v-if="holidayConfigLoading" class="holiday-settings-empty">正在加载数据库配置...</p>
            <p v-else-if="sortedHolidayOverrides.length === 0" class="holiday-settings-empty">暂无人工调休与放假配置，遵从国家法定假日通知</p>

            <div v-else-if="!holidayConfigLoading" class="holiday-settings-items">
              <div
                v-for="item in sortedHolidayOverrides"
                :key="item.date"
                class="holiday-settings-item"
                :class="{ 'is-editing': editingHolidayDate === item.date }"
              >
                <div class="holiday-item-summary">
                  <strong>{{ item.date }}</strong>
                  <span>{{ item.name }}</span>
                </div>
                <span class="holiday-settings-type" :class="`is-${item.type}`">
                  {{ item.type === "holiday" ? "放假" : "调休上班" }}
                </span>
                <div v-if="canManageHolidays" class="holiday-item-actions">
                  <button
                    class="holiday-edit-button"
                    type="button"
                    :aria-label="`编辑 ${item.date} 配置`"
                    title="编辑"
                    :disabled="holidayConfigSaving"
                    @click="editHolidayConfiguration(item)"
                  >
                    <Pencil :size="16" stroke-width="2" />
                  </button>
                  <button
                    class="holiday-delete-button"
                    type="button"
                    :aria-label="`删除 ${item.date} 配置`"
                    title="删除"
                    :disabled="holidayConfigSaving"
                    @click="removeHolidayConfiguration(item.date)"
                  >
                    <Trash2 :size="17" stroke-width="2" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </IosBottomSheet>

    <!-- 全局高颜值自定义确认模态框 -->
    <Teleport to="body">
      <Transition name="toast-fade">
        <div v-if="confirmModal.visible" class="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-slate-950/35 backdrop-blur-[3px]" role="presentation" @click.self="handleConfirmResult(false)">
          <div class="home-confirm-card bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-800 rounded-3xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.2)] max-w-md w-full p-6 relative overflow-hidden select-none animate-in" role="dialog" aria-modal="true" aria-labelledby="home-confirm-title">
            <!-- 装饰渐变边条 -->
            <div class="absolute left-0 top-0 right-0 h-1.5 bg-gradient-to-r from-red-500 via-amber-500 to-rose-500"></div>
            
            <div class="flex items-start gap-4 mt-2">
              <div class="flex-shrink-0 w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/30 text-rose-500 flex items-center justify-center shadow-sm border border-rose-100/30">
                <!-- 警告图标 -->
                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-alert-triangle"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
              </div>
              <div class="flex-grow min-w-0">
                <h3 id="home-confirm-title" class="text-lg font-black text-slate-800 dark:text-slate-100 tracking-tight leading-snug">
                  {{ confirmModal.title }}
                </h3>
                <p class="text-sm font-semibold text-slate-400 dark:text-slate-400 mt-2 whitespace-pre-wrap leading-relaxed">
                   {{ confirmModal.message }}
                </p>
              </div>
            </div>
            
            <div class="flex items-center justify-end gap-3 mt-6 border-t border-slate-50 dark:border-slate-800/60 pt-4">
              <button type="button" @click="handleConfirmResult(false)" 
                      class="home-confirm-btn btn btn-ghost btn-sm rounded-xl px-4 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:text-slate-400 font-bold border-none transition-all">
                取消
              </button>
              <button type="button" @click="handleConfirmResult(true)" 
                      class="home-confirm-btn bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 text-white btn-sm px-5 rounded-xl border-none font-bold shadow-md shadow-rose-500/10 hover:shadow-lg transition-all scale-100 active:scale-95">
                确认删除
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 1. 工时上下班与倒计时自定义设置弹层 -->
    <Teleport to="body">
    <div
      v-if="isWorkScheduleModalOpen"
      class="home-modal-backdrop work-schedule-backdrop"
      :style="workScheduleViewportStyle"
      role="presentation"
      @click.self="closeWorkScheduleModal"
    >
      <section ref="workScheduleDialogRef" class="home-quick-dialog work-schedule-dialog" :class="{ 'is-short-viewport': workScheduleViewportCompact }" role="dialog" aria-modal="true" aria-labelledby="work-schedule-modal-title" @keydown="handleWorkScheduleKeys" @focusin="keepWorkScheduleFieldVisible">
        <div class="work-sheet-grabber-wrap" aria-hidden="true">
          <span class="work-sheet-grabber"></span>
        </div>
        <header class="quick-dialog-header">
          <div>
            <h3 id="work-schedule-modal-title">工时与工作收入设置</h3>
            <p>设置随账号保存，换浏览器或设备登录后同步</p>
          </div>
          <button class="quick-dialog-close" type="button" aria-label="关闭" @click="closeWorkScheduleModal">
            <X :size="18" />
          </button>
        </header>

        <form class="quick-dialog-body work-schedule-dialog-body" :aria-busy="workPreferencesLoading || workPreferencesSaving" @submit.prevent="saveWorkSchedule" @input="workScheduleError = ''; workScheduleInvalidField = ''">
          <div class="work-schedule-scroll">
          <div class="work-preferences-status" :class="{ 'has-error': workPreferencesSyncError && !workPreferencesLoading }" role="status">
            <span>{{ workPreferencesLoading ? '正在同步账号设置…' : workPreferencesSyncError || (workPreferencesRevision ? '已读取当前账号设置' : '保存后可在其他设备同步') }}</span>
            <button type="button" class="btn-secondary" :disabled="workPreferencesLoading || workPreferencesSaving" @click="loadWorkPreferences">重新同步</button>
          </div>
          <p v-if="workScheduleNotice" class="work-schedule-notice" role="status">{{ workScheduleNotice }}</p>
          <p v-if="workScheduleError && !workScheduleInvalidField && !workPreferencesSyncError" id="work-schedule-error" class="work-schedule-error" role="alert">{{ workScheduleError }}</p>
          <fieldset class="work-schedule-fields" :disabled="!workPreferencesReady || workPreferencesLoading || workPreferencesSaving">
          <div class="dialog-schedule-group earnings-settings-group">
            <div class="schedule-group-header schedule-group-between">
              <div class="group-header-text">
                <span id="work-earnings-setting-label" class="group-title">展示今日已赚</span>
                <span id="work-earnings-setting-hint" class="group-desc">按你的薪资与排班，看看努力的收获</span>
              </div>
              <label class="overtime-switch-label">
                <input type="checkbox" name="showEarnings" aria-labelledby="work-earnings-setting-label" aria-describedby="work-earnings-setting-hint" v-model="workScheduleForm.showEarnings" class="schedule-switch-input" />
                <span class="schedule-switch-slider" aria-hidden="true"></span>
              </label>
            </div>
            <template v-if="workScheduleForm.showEarnings">
              <div class="time-inputs-grid">
                <label class="time-input-field">
                  <span class="field-label">计费方式</span>
                  <select name="salaryMode" v-model="workScheduleForm.salaryMode" class="quick-time-picker" :aria-invalid="workScheduleInvalidField === 'salaryMode'" :aria-describedby="workScheduleInvalidField === 'salaryMode' ? 'work-schedule-error-salaryMode' : undefined">
                    <option v-for="mode in WORK_SALARY_MODES" :key="mode.value" :value="mode.value">{{ mode.label }}</option>
                  </select>
                  <span v-if="workScheduleInvalidField === 'salaryMode'" id="work-schedule-error-salaryMode" class="work-field-error" role="alert">{{ workScheduleError }}</span>
                </label>
                <label class="time-input-field">
                  <span class="field-label">薪资金额 <span class="work-field-unit">{{ salaryAmountUnit }}</span></span>
                  <input type="number" name="salaryAmount" v-model.number="workScheduleForm.salaryAmount" class="quick-time-picker" min="0" max="100000000" step="0.01" inputmode="decimal" :aria-invalid="workScheduleInvalidField === 'salaryAmount'" :aria-describedby="workScheduleInvalidField === 'salaryAmount' ? 'work-schedule-error-salaryAmount' : undefined" required />
                  <span v-if="workScheduleInvalidField === 'salaryAmount'" id="work-schedule-error-salaryAmount" class="work-field-error" role="alert">{{ workScheduleError }}</span>
                </label>
                <label v-if="workScheduleForm.salaryMode === 'monthly'" class="time-input-field">
                  <span class="field-label">月计薪天数</span>
                  <input type="number" name="monthlyWorkDays" v-model.number="workScheduleForm.monthlyWorkDays" class="quick-time-picker" min="0.01" max="31" step="0.01" inputmode="decimal" :aria-invalid="workScheduleInvalidField === 'monthlyWorkDays'" :aria-describedby="workScheduleInvalidField === 'monthlyWorkDays' ? 'work-schedule-error-monthlyWorkDays' : undefined" required />
                  <span v-if="workScheduleInvalidField === 'monthlyWorkDays'" id="work-schedule-error-monthlyWorkDays" class="work-field-error" role="alert">{{ workScheduleError }}</span>
                </label>
                <label class="time-input-field">
                  <span class="field-label">加班时薪 <span class="work-field-unit">元/小时</span></span>
                  <input type="number" name="overtimeHourlyRate" v-model.number="workScheduleForm.overtimeHourlyRate" class="quick-time-picker" min="0" max="100000000" step="0.01" inputmode="decimal" :aria-invalid="workScheduleInvalidField === 'overtimeHourlyRate'" :aria-describedby="workScheduleInvalidField === 'overtimeHourlyRate' ? 'work-schedule-error-overtimeHourlyRate' : undefined" required />
                  <span v-if="workScheduleInvalidField === 'overtimeHourlyRate'" id="work-schedule-error-overtimeHourlyRate" class="work-field-error" role="alert">{{ workScheduleError }}</span>
                </label>
              </div>
              <p class="work-schedule-hint">{{ workScheduleForm.salaryMode === 'monthly' ? '月薪 ÷ 月计薪天数，再按当日常规工时折算。' : workScheduleForm.salaryMode === 'daily' ? '日薪按当日常规工时折算。' : '时薪按实际排班工作时长累计。' }}加班按独立时薪另计，填 0 表示不计加班费。</p>
              <p class="work-schedule-hint">午休、晚休不计收入；休息日不累计，跳过今日加班后不计加班费。修改设置会重算今日金额，仅供参考。</p>
            </template>
          </div>
          <!-- 分组 1: 白班常规作息 -->
          <div class="dialog-schedule-group">
            <div class="schedule-group-header">
              <div class="group-header-text">
                <span class="group-title">白班常规作息</span>
                <span class="group-desc">仅支持同一天：上班 → 午休 → 下班</span>
              </div>
            </div>
            <div class="time-inputs-grid">
              <label class="time-input-field">
                <span id="work-label-workStart" class="field-label">上班打卡时间</span>
                <input type="time" name="workStart" aria-labelledby="work-label-workStart" v-model="workScheduleForm.workStart" class="quick-time-picker" :aria-invalid="workScheduleInvalidField === 'workStart'" :aria-describedby="workScheduleInvalidField === 'workStart' ? 'work-schedule-error-workStart' : undefined" required />
                <span v-if="workScheduleInvalidField === 'workStart'" id="work-schedule-error-workStart" class="work-field-error" role="alert">{{ workScheduleError }}</span>
              </label>
              <label class="time-input-field">
                <span id="work-label-workEnd" class="field-label">常规下班时间</span>
                <input type="time" name="workEnd" aria-labelledby="work-label-workEnd" v-model="workScheduleForm.workEnd" class="quick-time-picker" :aria-invalid="workScheduleInvalidField === 'workEnd'" :aria-describedby="workScheduleInvalidField === 'workEnd' ? 'work-schedule-error-workEnd' : undefined" required />
                <span v-if="workScheduleInvalidField === 'workEnd'" id="work-schedule-error-workEnd" class="work-field-error" role="alert">{{ workScheduleError }}</span>
              </label>
              <label class="time-input-field">
                <span id="work-label-lunchStart" class="field-label">午休开始时间</span>
                <input type="time" name="lunchStart" aria-labelledby="work-label-lunchStart" v-model="workScheduleForm.lunchStart" class="quick-time-picker" :aria-invalid="workScheduleInvalidField === 'lunchStart'" :aria-describedby="workScheduleInvalidField === 'lunchStart' ? 'work-schedule-error-lunchStart' : undefined" required />
                <span v-if="workScheduleInvalidField === 'lunchStart'" id="work-schedule-error-lunchStart" class="work-field-error" role="alert">{{ workScheduleError }}</span>
              </label>
              <label class="time-input-field">
                <span id="work-label-lunchEnd" class="field-label">午休结束时间</span>
                <input type="time" name="lunchEnd" aria-labelledby="work-label-lunchEnd" v-model="workScheduleForm.lunchEnd" class="quick-time-picker" :aria-invalid="workScheduleInvalidField === 'lunchEnd'" :aria-describedby="workScheduleInvalidField === 'lunchEnd' ? 'work-schedule-error-lunchEnd' : undefined" required />
                <span v-if="workScheduleInvalidField === 'lunchEnd'" id="work-schedule-error-lunchEnd" class="work-field-error" role="alert">{{ workScheduleError }}</span>
              </label>
            </div>
          </div>

          <!-- 分组 2: 晚间加班与晚休 -->
          <div class="dialog-schedule-group overtime-group">
            <div class="schedule-group-header schedule-group-between">
              <div class="group-header-text">
                <span class="group-title">晚间加班与晚休</span>
                <span class="group-desc">开启后自动计算晚间工时与两阶段倒计时</span>
              </div>
              <label class="overtime-switch-label" title="开启/关闭晚间加班设置">
                <input type="checkbox" name="overtimeEnabled" aria-label="开启晚间加班" v-model="workScheduleForm.overtimeEnabled" class="schedule-switch-input" />
                <span class="schedule-switch-slider"></span>
              </label>
            </div>

            <div v-if="workScheduleForm.overtimeEnabled" class="overtime-subpanel">
              <!-- 加班星期多选药丸 -->
              <div class="weekday-select-section">
                <span class="weekday-section-title">加班星期多选 (默认周一/周二/周四)：</span>
                <div class="weekday-chips-grid">
                  <button
                    v-for="opt in WEEKDAY_OPTIONS"
                    :key="opt.day"
                    type="button"
                    class="weekday-chip"
                    :class="{ 'is-selected': (workScheduleForm.overtimeDays || []).includes(opt.day) }"
                    :aria-pressed="(workScheduleForm.overtimeDays || []).includes(opt.day)"
                    @click="toggleOvertimeDay(opt.day)"
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>

              <!-- 晚餐休息与加班时间网格 -->
              <div class="time-inputs-grid">
                <label class="time-input-field">
                  <span id="work-label-dinnerStart" class="field-label">晚休开始 (晚餐)</span>
                  <input type="time" name="dinnerStart" aria-labelledby="work-label-dinnerStart" v-model="workScheduleForm.dinnerStart" class="quick-time-picker" :aria-invalid="workScheduleInvalidField === 'dinnerStart'" :aria-describedby="workScheduleInvalidField === 'dinnerStart' ? 'work-schedule-error-dinnerStart' : undefined" required />
                <span v-if="workScheduleInvalidField === 'dinnerStart'" id="work-schedule-error-dinnerStart" class="work-field-error" role="alert">{{ workScheduleError }}</span>
                </label>
                <label class="time-input-field">
                  <span id="work-label-dinnerEnd" class="field-label">晚休结束 (晚餐)</span>
                  <input type="time" name="dinnerEnd" aria-labelledby="work-label-dinnerEnd" v-model="workScheduleForm.dinnerEnd" class="quick-time-picker" :aria-invalid="workScheduleInvalidField === 'dinnerEnd'" :aria-describedby="workScheduleInvalidField === 'dinnerEnd' ? 'work-schedule-error-dinnerEnd' : undefined" required />
                <span v-if="workScheduleInvalidField === 'dinnerEnd'" id="work-schedule-error-dinnerEnd" class="work-field-error" role="alert">{{ workScheduleError }}</span>
                </label>
                <label class="time-input-field">
                  <span id="work-label-overtimeStart" class="field-label">晚班加班开始</span>
                  <input type="time" name="overtimeStart" aria-labelledby="work-label-overtimeStart" v-model="workScheduleForm.overtimeStart" class="quick-time-picker" :aria-invalid="workScheduleInvalidField === 'overtimeStart'" :aria-describedby="workScheduleInvalidField === 'overtimeStart' ? 'work-schedule-error-overtimeStart' : undefined" required />
                <span v-if="workScheduleInvalidField === 'overtimeStart'" id="work-schedule-error-overtimeStart" class="work-field-error" role="alert">{{ workScheduleError }}</span>
                </label>
                <label class="time-input-field">
                  <span id="work-label-overtimeEnd" class="field-label">晚班加班结束</span>
                  <input type="time" name="overtimeEnd" aria-labelledby="work-label-overtimeEnd" v-model="workScheduleForm.overtimeEnd" class="quick-time-picker" :aria-invalid="workScheduleInvalidField === 'overtimeEnd'" :aria-describedby="workScheduleInvalidField === 'overtimeEnd' ? 'work-schedule-error-overtimeEnd' : undefined" required />
                <span v-if="workScheduleInvalidField === 'overtimeEnd'" id="work-schedule-error-overtimeEnd" class="work-field-error" role="alert">{{ workScheduleError }}</span>
                </label>
              </div>

              <p class="work-schedule-hint">下方状态按已保存排班显示；修改星期或时间后请先保存。</p>
              <!-- 今日加班状态与临时跳过控制 -->
              <div class="today-ot-control-card">
                <div class="today-ot-status-info">
                  <div class="today-ot-title-row">
                    <span class="today-ot-dot" :class="{ 'is-ot': isScheduledOvertimeDay && !isTodayOvertimeSkipped, 'is-skipped': isTodayOvertimeSkipped }"></span>
                    <span class="today-ot-main-title">
                      {{ isScheduledOvertimeDay ? (isTodayOvertimeSkipped ? `今日 (${todayWeekdayLabel}) 加班已临时跳过` : `今日 (${todayWeekdayLabel}) 为排班加班日`) : `今日 (${todayWeekdayLabel}) 非排班加班日` }}
                    </span>
                  </div>
                  <span class="today-ot-desc-text">
                    {{ isScheduledOvertimeDay
                      ? (isTodayOvertimeSkipped ? '已临时跳过今晚加班，今日按常规工时下班打卡。此操作仅影响今日，不改动每周固定排班。' : '今日晚间将执行加班与两阶段倒计时。若临时有事或提前完成，可一键跳过今日加班。')
                      : '今日不在已保存的加班排班中。勾选今天对应的星期并保存，会调整每周固定排班。' }}
                  </span>
                </div>
                <button
                  v-if="isScheduledOvertimeDay"
                  type="button"
                  class="btn-today-ot-toggle"
                  :class="{ 'is-skipped': isTodayOvertimeSkipped }"
                  @click="toggleSkipTodayOvertime"
                >
                  <component :is="isTodayOvertimeSkipped ? RotateCcw : Coffee" :size="13" />
                  <span>{{ isTodayOvertimeSkipped ? '恢复今日加班' : '跳过今日加班' }}</span>
                </button>
              </div>
            </div>
          </div>

          </fieldset>
          </div>
          <div class="quick-dialog-actions">
            <button type="button" class="btn-secondary" :disabled="!workPreferencesReady || workPreferencesLoading || workPreferencesSaving" @click="resetWorkScheduleToDefault">
              <RotateCcw :size="14" />
              恢复全部默认
            </button>
            <button type="submit" class="btn-primary" :disabled="!workPreferencesReady || workPreferencesLoading || workPreferencesSaving">
              <Check :size="14" />
              {{ workPreferencesSaving ? '保存中…' : '保存设置' }}
            </button>
          </div>
        </form>
      </section>
    </div>

    </Teleport>

    <!-- 2. 极速记账弹层 -->
    <IosBottomSheet
      :open="isQuickAccountingOpen"
      title-id="quick-acc-modal-title"
      max-width="440px"
      @close="closeQuickAccounting"
    >
      <div class="home-quick-dialog is-embedded-sheet quick-accounting-dialog">
        <header class="quick-dialog-header">
          <div>
            <h3 id="quick-acc-modal-title">主页极速记一笔</h3>
            <p>3秒记完今日收支，随时掌控个人开销</p>
          </div>
          <button class="quick-dialog-close" type="button" aria-label="关闭" @click="closeQuickAccounting">
            <X :size="18" />
          </button>
        </header>

        <form class="quick-dialog-body" @submit.prevent="handleQuickAccountingSubmit">
          <!-- 收支类型切换 -->
          <div class="kind-segment-control">
            <button
              type="button"
              class="kind-btn"
              :class="{ 'is-active is-expense': quickAccountingForm.kind === 'expense' }"
              @click="setQuickAccountingKind('expense')"
            >
              支出
            </button>
            <button
              type="button"
              class="kind-btn"
              :class="{ 'is-active is-income': quickAccountingForm.kind === 'income' }"
              @click="setQuickAccountingKind('income')"
            >
              收入
            </button>
          </div>

          <!-- 金额输入框 -->
          <div class="amount-input-box">
            <span class="currency-symbol">¥</span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              inputmode="decimal"
              v-model="quickAccountingForm.amount"
              placeholder="0.00"
              class="quick-amount-input"
              autofocus
              required
            />
          </div>

          <!-- 快速分类胶囊 -->
          <div class="categories-pill-group">
            <span class="group-title">选择分类</span>
            <div class="pills-scroll-row">
              <button
                v-for="cat in availableCategories"
                :key="cat.id"
                type="button"
                class="category-pill-btn"
                :class="{ 'is-selected': quickAccountingForm.categoryId === cat.id }"
                @click="quickAccountingForm.categoryId = cat.id"
              >
                {{ cat.name }}
              </button>
            </div>
          </div>

          <!-- 备注输入 -->
          <div class="note-input-field">
            <input
              type="text"
              v-model="quickAccountingForm.note"
              placeholder="备注 (选填，如：午餐黄焖鸡、打车去公司)"
              maxlength="40"
              class="quick-text-input"
            />
          </div>

          <p v-if="quickAccountingError" class="dialog-error-msg">{{ quickAccountingError }}</p>

          <div class="quick-dialog-actions-split">
            <button
              type="button"
              class="btn-link"
              @click="$emit('navigate', 'accounting'); closeQuickAccounting()"
            >
              前往完整账本
              <ArrowRight :size="13" />
            </button>
            <button type="submit" class="btn-primary" :disabled="quickAccountingSaving">
              <LoaderCircle v-if="quickAccountingSaving" class="animate-spin" :size="14" />
              <Check v-else :size="14" />
              {{ quickAccountingSaving ? '正在记录...' : '确定记账' }}
            </button>
          </div>
        </form>
      </div>
    </IosBottomSheet>

    <!-- 3. 极速待办弹层 -->
    <IosBottomSheet
      :open="isQuickTodoOpen"
      title-id="quick-todo-modal-title"
      max-width="440px"
      @close="closeQuickTodo"
    >
      <div class="home-quick-dialog is-embedded-sheet quick-todo-dialog">
        <header class="quick-dialog-header">
          <div>
            <h3 id="quick-todo-modal-title">主页极速加待办</h3>
            <p>1秒将要紧事项归档进今日四象限</p>
          </div>
          <button class="quick-dialog-close" type="button" aria-label="关闭" @click="closeQuickTodo">
            <X :size="18" />
          </button>
        </header>

        <form class="quick-dialog-body" @submit.prevent="handleQuickTodoSubmit">
          <!-- 待办事项内容输入 -->
          <div class="todo-input-field">
            <textarea
              v-model="quickTodoForm.content"
              placeholder="请输入待办事项内容，如：下午 3 点前提交周报初稿..."
              maxlength="300"
              class="quick-textarea-input"
              rows="3"
              autofocus
              required
            ></textarea>
          </div>

          <!-- 四象限单选 -->
          <div class="quadrant-selector-section">
            <span class="group-title">所属象限</span>
            <div class="quadrant-grid">
              <button
                v-for="quad in TODO_QUADRANTS"
                :key="quad.key"
                type="button"
                class="quadrant-chip-btn"
                :class="[quad.colorClass, { 'is-active': quickTodoForm.quadrant === quad.key }]"
                @click="quickTodoForm.quadrant = quad.key"
              >
                <span class="quad-tag">{{ quad.tag }}</span>
                <span class="quad-label">{{ quad.label }}</span>
              </button>
            </div>
          </div>

          <p v-if="quickTodoError" class="dialog-error-msg">{{ quickTodoError }}</p>

          <div class="quick-dialog-actions-split">
            <button
              type="button"
              class="btn-link"
              @click="$emit('navigate', 'personal-todo'); closeQuickTodo()"
            >
              前往四象限清单
              <ArrowRight :size="13" />
            </button>
            <button type="submit" class="btn-primary" :disabled="quickTodoSaving">
              <LoaderCircle v-if="quickTodoSaving" class="animate-spin" :size="14" />
              <Check v-else :size="14" />
              {{ quickTodoSaving ? '正在添加...' : '确认添加' }}
            </button>
          </div>
        </form>
      </div>
    </IosBottomSheet>
  </section>
</template>

<style scoped>
.clock-home {
  --home-mobile-bg: #f3f6f8;
  --home-mobile-surface: rgba(255, 255, 255, 0.94);
  --home-mobile-raised: #f8fafc;
  --home-mobile-pressed: #ecfdf5;
  --home-mobile-text: #172033;
  --home-mobile-soft: #475569;
  --home-mobile-muted: #64748b;
  --home-mobile-border: rgba(148, 163, 184, 0.24);
  --home-mobile-shadow: 0 12px 32px -24px rgba(15, 23, 42, 0.34);
  --home-mobile-reflect: inset 0 1px 0 rgba(255, 255, 255, 0.75);
}

:global(html.dark .clock-home) {
  --home-mobile-bg: #000000;
  --home-mobile-surface: rgba(22, 27, 34, 0.82);
  --home-mobile-raised: rgba(30, 41, 59, 0.72);
  --home-mobile-pressed: rgba(19, 78, 74, 0.48);
  --home-mobile-text: #f8fafc;
  --home-mobile-soft: #cbd5e1;
  --home-mobile-muted: #94a3b8;
  --home-mobile-border: rgba(255, 255, 255, 0.12);
  --home-mobile-shadow: 0 16px 38px -24px rgba(0, 0, 0, 0.7);
  --home-mobile-reflect: inset 0 1px 0 rgba(255, 255, 255, 0.12);
}

.time-panel {
  display: grid;
  min-width: 0;
  width: 100%;
  grid-template-columns: minmax(230px, 255px) minmax(0, 1fr);
  align-items: center;
  gap: clamp(14px, 1.6vw, 22px);
}

.clock-left-panel {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

.clock-readout {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  width: 100%;
  max-width: 100%;
}

.clock-hero-surface {
  display: contents;
}

/* ==================== 今日工时与下班倒计时看板 ==================== */
.work-dashboard-card {
  --work-surface: #fcfefe;
  --work-surface-end: #f0f7f5;
  --work-sheen: rgba(255, 255, 255, 0.92);
  --work-halo: rgba(91, 190, 163, 0.14);
  --work-inlay: rgba(15, 118, 110, 0.055);
  --work-control: rgba(255, 255, 255, 0.62);
  --work-fill-end: #39aa91;
  --work-text: #172b32;
  --work-muted: #4c6468;
  --work-accent: #0b6b63;
  --work-line: #e3edeb;
  --work-track: #e9f1ef;
  --work-hover: #edf6f3;
  --work-phase: var(--work-accent);
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--work-line);
  border-radius: 16px;
  background:
    radial-gradient(ellipse at 100% 0%, var(--work-halo), transparent 62%),
    linear-gradient(145deg, var(--work-surface) 25%, var(--work-surface-end));
  color: var(--work-text);
  box-shadow:
    inset 0 1px 0 var(--work-sheen),
    0 2px 5px rgba(26, 66, 58, 0.025),
    0 10px 26px -12px rgba(26, 66, 58, 0.2);
  box-sizing: border-box;
}

/* 静态饰线位于内容后方，不占用空间或拦截点击。 */
.work-dashboard-card::before {
  content: "";
  position: absolute;
  z-index: -1;
  inset: 3px;
  border: 1px solid var(--work-sheen);
  border-radius: 12px;
  opacity: 0.6;
  pointer-events: none;
}

.work-dashboard-card::after {
  content: "";
  position: absolute;
  top: -1px;
  left: 22px;
  width: 76px;
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(90deg, transparent, var(--work-fill-end), transparent);
  opacity: 0.8;
  pointer-events: none;
}

:global(html.dark .work-dashboard-card) {
  --work-surface: #192c30;
  --work-surface-end: #132326;
  --work-sheen: rgba(199, 244, 230, 0.09);
  --work-halo: rgba(78, 182, 157, 0.12);
  --work-inlay: rgba(102, 201, 177, 0.07);
  --work-control: rgba(187, 234, 220, 0.045);
  --work-fill-end: #94e1c9;
  --work-text: #eaf3f1;
  --work-muted: #a1b7b6;
  --work-accent: #5ed4bf;
  --work-line: #304548;
  --work-track: #2b4244;
  --work-hover: #263e40;
  box-shadow:
    inset 0 1px 0 var(--work-sheen),
    0 2px 5px rgba(0, 0, 0, 0.08),
    0 10px 26px -12px rgba(0, 0, 0, 0.45);
}

.work-dashboard-card.phase-lunch_break,
.work-dashboard-card.phase-dinner_break { --work-phase: #815019; }
.work-dashboard-card.phase-overtime_work { --work-phase: #635192; }
:global(html.dark .work-dashboard-card.phase-lunch_break),
:global(html.dark .work-dashboard-card.phase-dinner_break) { --work-phase: #e8bc77; }
:global(html.dark .work-dashboard-card.phase-overtime_work) { --work-phase: #b9a6ea; }

.work-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.work-phase-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 3px 8px;
  border-radius: 7px;
  background: var(--work-inlay);
  box-shadow: inset 0 1px 0 var(--work-sheen);
  color: var(--work-phase);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.work-phase-dot {
  width: 5px;
  height: 5px;
  flex: 0 0 5px;
  border-radius: 50%;
  background: currentColor;
  box-shadow: 0 0 0 3px var(--work-inlay);
}

.work-config-btn,
.skip-ot-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  gap: 4px;
  min-height: 28px;
  padding: 4px 6px;
  border: 1px solid var(--work-line);
  border-radius: 7px;
  background: var(--work-control);
  box-shadow: inset 0 1px 0 var(--work-sheen);
  color: var(--work-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
  transition: color 160ms ease, background-color 160ms ease;
}

.work-config-btn { padding-inline: 7px; }
.work-config-btn:disabled,
.skip-ot-btn:disabled { cursor: not-allowed; opacity: 0.6; }
.work-sync-state { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; margin-bottom: 10px; color: var(--work-muted); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.skip-ot-btn {
  padding-inline: 8px;
  color: var(--work-accent);
  background: var(--work-inlay);
}

@media (hover: hover) {
  .work-config-btn:hover,
  .skip-ot-btn:hover {
    color: var(--work-accent);
    background: var(--work-hover);
  }
}

.work-config-btn:active,
.skip-ot-btn:active { background: var(--work-hover); }
.work-config-btn:focus-visible,
.skip-ot-btn:focus-visible {
  outline: 2px solid var(--work-accent);
  outline-offset: 2px;
}

.work-time-range-hint {
  padding-top: 2px;
  letter-spacing: 0.045em;
  color: var(--work-muted);
  font-size: 12px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.work-countdown-hero {
  position: relative;
  isolation: isolate;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 10px 0 12px;
}

.work-countdown-hero::before {
  content: "";
  position: absolute;
  z-index: -1;
  inset: -5px -7px;
  border-radius: 10px;
  background: linear-gradient(110deg, var(--work-control), transparent 85%);
  pointer-events: none;
}

.work-countdown-label {
  flex: 1;
  min-width: 0;
  color: var(--work-muted);
  font-size: 12px;
  line-height: 1.5;
}

.work-countdown-value {
  display: flex;
  flex-wrap: nowrap;
  flex-shrink: 0;
  justify-content: flex-end;
  align-items: baseline;
  gap: 4px 10px;
  min-width: 0;
  font-variant-numeric: tabular-nums;
}

.work-time-part {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}

.work-time-number {
  color: var(--work-text);
  font-size: 38px;
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.035em;
}

.work-time-part.is-minutes .work-time-number { color: var(--work-accent); }

.work-time-unit {
  color: var(--work-text);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.5;
}

.work-countdown-message {
  color: var(--work-text);
  max-width: 65%;
  font-size: 18px;
  font-weight: 600;
  line-height: 1.5;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
  text-align: right;
}

.work-earnings-section {
  min-width: 0;
  margin: 0 0 14px;
  padding: 12px;
  border: 1px solid var(--work-line);
  border-radius: 12px;
  background: var(--work-inlay);
}

.work-earnings-heading,
.work-earnings-heading > span:first-child,
.work-earnings-summary {
  display: flex;
  align-items: center;
  gap: 6px;
}

.work-earnings-heading,
.work-earnings-summary { justify-content: space-between; }
.work-earnings-heading { color: var(--work-muted); font-size: 12px; }
.work-earnings-estimate { font-size: 12px; }
.work-earnings-amount {
  margin: 6px 0;
  color: var(--work-accent);
  font-size: clamp(22px, 2.2vw, 32px);
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
  letter-spacing: -0.5px;
  overflow-wrap: anywhere;
}
.work-earnings-currency { margin-right: 3px; font-size: 0.65em; }
.work-earnings-whole,
.work-earnings-fraction { white-space: nowrap; }
.work-earnings-breakdown strong { font-weight: 500; }
.work-earnings-breakdown {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  color: var(--work-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.work-earnings-summary {
  flex-wrap: wrap;
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--work-line);
  color: var(--work-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.work-earnings-summary strong { color: var(--work-text); font-variant-numeric: tabular-nums; }
.work-earnings-caption { display: flex; flex-wrap: wrap; gap: 2px 12px; margin: 6px 0 0; color: var(--work-muted); font-size: 12px; line-height: 1.6; }

.work-progress-track {
  position: relative;
  display: flex;
  gap: 4px;
  height: 6px;
  overflow: hidden;
  border-radius: 5px;
  background: transparent;
}

.segment-morning { --work-segment-color: var(--work-accent); }
.segment-afternoon { --work-segment-color: #2872a8; }
.segment-evening { --work-segment-color: #7952a2; }
:global(html.dark .segment-afternoon) { --work-segment-color: #7dc9f0; }
:global(html.dark .segment-evening) { --work-segment-color: #c5a7ee; }
.work-progress-segment { flex-basis: 0; min-width: 0; height: 100%; overflow: hidden; border-radius: inherit; background: var(--work-track); }
.work-progress-stages { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px; margin-top: 6px; }
.work-progress-stage { display: inline-flex; align-items: center; gap: 4px; color: var(--work-muted); font-size: 12px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.work-progress-stage strong { font-weight: 500; }
.work-progress-stage.is-current strong { color: var(--work-text); font-weight: 700; }
.work-stage-dot { width: 5px; height: 5px; flex-shrink: 0; border-radius: 50%; background: var(--work-segment-color); }

.work-progress-fill {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: var(--work-segment-color, var(--work-accent));
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
  transform-origin: left center;
  transition: transform 240ms ease;
}

.work-progress-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 3px 8px;
  margin-top: 7px;
  color: var(--work-muted);
  font-size: 12px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.work-progress-meta strong {
  margin-left: 2px;
  color: var(--work-accent);
  font-weight: 650;
}
.work-progress-caption { margin: 6px 0 0; color: var(--work-muted); font-size: 12px; line-height: 1.6; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.work-rest-caption { color: var(--work-muted); font-size: 12px; line-height: 1.6; }

.work-ot-action-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  margin-top: 10px;
  padding-top: 7px;
  border-top: 1px solid var(--work-line);
}

.work-ot-status {
  flex: 1 1 100px;
  min-width: 0;
  color: var(--work-muted);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

@media (pointer: coarse) {
  .work-config-btn,
  .skip-ot-btn { min-width: 44px; min-height: 44px; }
}

@media (prefers-reduced-motion: reduce) {
  .work-config-btn,
  .skip-ot-btn,
  .work-progress-fill { transition: none; }
}

@media (forced-colors: active) {
  .work-time-number,
  .work-time-part.is-minutes .work-time-number {
    background: none;
    color: CanvasText;
  }
  .work-progress-track { background: Canvas; outline: 1px solid CanvasText; }
  .work-progress-fill { background: Highlight; forced-color-adjust: none; }
  .work-phase-dot { background: CanvasText; }
}

/* ==================== 一键动作快捷芯片坞 ==================== */
.quick-actions-dock {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  width: 100%;
  max-width: 100%;
  margin-top: 14px;
  margin-bottom: 4px;
  box-sizing: border-box;
}

.quick-action-chip {
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 8px;
  border-radius: 12px;
  border: 1px solid rgba(148, 163, 184, 0.18);
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  cursor: pointer;
  transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);
  text-align: left;
  user-select: none;
  touch-action: manipulation;
  box-sizing: border-box;
}

html.dark .quick-action-chip {
  background: rgba(30, 41, 59, 0.65);
  border-color: rgba(255, 255, 255, 0.1);
}

.quick-action-chip:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 20px -6px rgba(15, 23, 42, 0.12);
  border-color: rgba(13, 148, 136, 0.35);
  background: rgba(255, 255, 255, 0.95);
}

html.dark .quick-action-chip:hover {
  border-color: rgba(45, 212, 191, 0.35);
  background: rgba(30, 41, 59, 0.95);
}

.quick-action-chip:active {
  transform: scale(0.96);
}

.chip-icon-wrapper {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  flex-shrink: 0;
}

.chip-icon-wrapper.is-blue {
  background: rgba(37, 99, 235, 0.12);
  color: #2563eb;
}
.chip-icon-wrapper.is-teal {
  background: rgba(13, 148, 136, 0.12);
  color: #0d9488;
}
.chip-icon-wrapper.is-indigo {
  background: rgba(99, 102, 241, 0.12);
  color: #6366f1;
}
.chip-icon-wrapper.is-violet {
  background: rgba(139, 92, 246, 0.12);
  color: #8b5cf6;
}
.chip-icon-wrapper.is-sky {
  background: rgba(14, 165, 233, 0.12);
  color: #0284c7;
}
.chip-icon-wrapper.is-amber {
  background: rgba(245, 158, 11, 0.14);
  color: #d97706;
}

html.dark .chip-icon-wrapper.is-blue { background: rgba(37, 99, 235, 0.25); color: #60a5fa; }
html.dark .chip-icon-wrapper.is-teal { background: rgba(13, 148, 136, 0.25); color: #2dd4bf; }
html.dark .chip-icon-wrapper.is-indigo { background: rgba(99, 102, 241, 0.25); color: #a5b4fc; }
html.dark .chip-icon-wrapper.is-violet { background: rgba(139, 92, 246, 0.25); color: #c4b5fd; }
html.dark .chip-icon-wrapper.is-sky { background: rgba(14, 165, 233, 0.25); color: #38bdf8; }
html.dark .chip-icon-wrapper.is-amber { background: rgba(245, 158, 11, 0.25); color: #fcd34d; }

.chip-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.chip-label {
  font-size: 12.5px;
  font-weight: 750;
  color: #1e293b;
  line-height: 1.25;
  white-space: nowrap;
}

html.dark .chip-label {
  color: #f1f5f9;
}

.chip-sub {
  font-size: 10px;
  font-weight: 500;
  color: #64748b;
  white-space: nowrap;
  margin-top: 1px;
}

html.dark .chip-sub {
  color: #94a3b8;
}

/* ==================== 快捷对话框 (Mini Modal) ==================== */
.home-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1050;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.45);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  animation: backdrop-fade-in 0.2s ease-out;
}

@keyframes backdrop-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

.home-quick-dialog {
  position: relative;
  width: 100%;
  max-width: 440px;
  max-height: calc(100vh - 48px);
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  box-shadow: 0 24px 48px -12px rgba(15, 23, 42, 0.22), 0 0 0 1px rgba(0, 0, 0, 0.05);
  padding: 20px 22px;
  box-sizing: border-box;
  animation: dialog-pop-in 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

.home-quick-dialog.is-embedded-sheet {
  max-width: none;
  max-height: none;
  overflow: visible;
  border: 0;
  border-radius: 0;
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow: none;
  animation: none;
}

.work-sheet-grabber-wrap {
  display: none;
}

.holiday-settings-sheet-inner {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
  gap: 18px;
  padding: 22px 24px;
  min-height: 0;
}

.home-quick-dialog.work-schedule-dialog {
  --work-dialog-action-surface: #f8fafc;
  --work-dialog-text: #172b32;
  --work-dialog-muted: #52696c;
  --work-dialog-line: #dde7e5;
  color-scheme: light;
  display: flex;
  flex-direction: column;
  max-width: 480px;
  overflow: hidden;
}

.work-schedule-dialog > .quick-dialog-header { flex-shrink: 0; }
.work-schedule-dialog-body { flex: 1; min-height: 0; gap: 0; overflow: hidden; }
.work-schedule-scroll { display: flex; flex-direction: column; gap: 14px; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scroll-padding-block: 12px; padding: 4px 3px 12px; }

.work-schedule-fields { display: flex; flex-direction: column; gap: 14px; min-width: 0; margin: 0; padding: 0; border: 0; }
.work-preferences-status { display: flex; align-items: center; justify-content: space-between; gap: 10px; color: #52696c; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.work-preferences-status button { flex-shrink: 0; }
:global(html.dark .work-preferences-status) { color: #a1b7b6; }
.work-schedule-dialog button:disabled { cursor: not-allowed; opacity: 0.6; }

:global(html.dark .home-quick-dialog.work-schedule-dialog) {
  --work-dialog-action-surface: #161b22;
  --work-dialog-text: #eaf3f1;
  --work-dialog-muted: #a1b7b6;
  --work-dialog-line: #304548;
  color-scheme: dark;
}

.work-schedule-dialog .quick-dialog-actions {
  flex-shrink: 0;
  position: static;
  margin: 0;
  padding: 10px 0;
  border-top: 1px solid rgba(148, 163, 184, 0.25);
  background: var(--work-dialog-action-surface);
}

:global(html.dark .home-quick-dialog) {
  background: rgba(22, 27, 34, 0.96);
  border-color: rgba(255, 255, 255, 0.12);
  box-shadow: 0 28px 56px -14px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.08);
}

@keyframes dialog-pop-in {
  from { transform: scale(0.94) translateY(8px); opacity: 0; }
  to { transform: scale(1) translateY(0); opacity: 1; }
}

.quick-dialog-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.quick-dialog-header h3 {
  margin: 0 0 4px;
  font-size: 16px;
  font-weight: 800;
  color: #0f172a;
}

:global(html.dark .quick-dialog-header h3) {
  color: #f8fafc;
}

.quick-dialog-header p {
  margin: 0;
  font-size: 11.5px;
  color: #64748b;
}

:global(html.dark .quick-dialog-header p) {
  color: #94a3b8;
}

.quick-dialog-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  border: none;
  background: rgba(148, 163, 184, 0.12);
  color: #64748b;
  cursor: pointer;
  transition: all 0.18s ease;
  flex-shrink: 0;
}

.quick-dialog-close:hover {
  background: rgba(239, 68, 68, 0.12);
  color: #ef4444;
}

.quick-dialog-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* 时间选择网格 */
.time-inputs-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.time-input-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 11.5px;
  font-weight: 700;
  color: #475569;
}

:global(html.dark .field-label) {
  color: #cbd5e1;
}

.quick-time-picker {
  height: 38px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(255, 255, 255, 0.85);
  font-size: 13.5px;
  font-weight: 600;
  color: #0f172a;
  outline: none;
  transition: border-color 0.2s ease;
}

:global(html.dark .quick-time-picker) {
  background: rgba(30, 41, 59, 0.85);
  border-color: rgba(255, 255, 255, 0.12);
  color: #f8fafc;
}

.quick-time-picker:focus {
  border-color: #0d9488;
}

/* 工时设置的错误反馈和键盘/触屏操作 */
.work-schedule-error,
.work-schedule-notice,
.work-schedule-hint { margin: 0; font-size: 12px; line-height: 1.6; }
.work-field-error { display: block; color: #b42318; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
:global(html.dark .work-field-error) { color: #fecaca; }
.work-schedule-error { color: #b42318; padding: 8px 10px; border: 1px solid #f4b4af; background: #fff3f1; border-radius: 8px; }
.work-schedule-notice { color: #8a4b10; }
.work-schedule-hint { color: #52696c; }
:global(html.dark .work-schedule-error) { color: #fecaca; border-color: #794343; background: #3b2529; }
:global(html.dark .work-schedule-notice) { color: #fcd69b; }
:global(html.dark .work-schedule-hint) { color: #a1b7b6; }
.work-schedule-dialog :is(button, input, select):focus-visible { outline: 2px solid #0d9488; outline-offset: 3px; }
.work-schedule-dialog .schedule-switch-input:focus-visible + .schedule-switch-slider { outline: 2px solid #0d9488; outline-offset: 4px; }
.work-schedule-dialog .quick-time-picker[aria-invalid="true"] { border-color: #b42318; }
.work-schedule-dialog { overscroll-behavior: contain; }
@media (max-width: 640px), (pointer: coarse) {
  .work-schedule-dialog :is(button, .quick-time-picker, .overtime-switch-label) { min-height: 44px; }
  .work-schedule-dialog .weekday-chip { min-width: 44px; }
  .work-schedule-dialog .overtime-switch-label { display: flex; align-items: center; width: 44px; }
  .work-schedule-dialog .schedule-switch-slider { position: relative; display: block; width: 38px; height: 22px; flex-shrink: 0; }
  .work-schedule-dialog .time-inputs-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .work-schedule-dialog .quick-time-picker { min-width: 0; font-size: 16px; }
  .work-schedule-dialog .quick-dialog-actions { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) {
  .work-schedule-dialog, .work-schedule-dialog * { animation: none !important; transition: none !important; }
}

/* 工时设置分组 */
.dialog-schedule-group {
  padding: 13px 14px;
  border-radius: 13px;
  background: rgba(241, 245, 249, 0.7);
  border: 1px solid rgba(148, 163, 184, 0.18);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

:global(html.dark .dialog-schedule-group) {
  background: rgba(30, 41, 59, 0.5);
  border-color: rgba(255, 255, 255, 0.08);
}

.schedule-group-header {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.schedule-group-header.schedule-group-between {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.group-header-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.group-title {
  display: block;
  font-size: 13px;
  font-weight: 750;
  color: #1e293b;
}

:global(html.dark .group-title) {
  color: #f1f5f9;
}

.group-desc {
  display: block;
  font-size: 11px;
  color: #64748b;
}

:global(html.dark .group-desc) {
  color: #94a3b8;
}

/* 简约平滑开关 */
.overtime-switch-label {
  position: relative;
  display: inline-block;
  width: 38px;
  height: 22px;
  flex-shrink: 0;
  cursor: pointer;
}

.schedule-switch-input {
  opacity: 0;
  width: 0;
  height: 0;
  position: absolute;
}

.schedule-switch-slider {
  position: absolute;
  inset: 0;
  background-color: #cbd5e1;
  border-radius: 22px;
  transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

:global(html.dark .schedule-switch-slider) {
  background-color: #475569;
}

.schedule-switch-slider::before {
  position: absolute;
  content: "";
  height: 16px;
  width: 16px;
  left: 3px;
  bottom: 3px;
  background-color: #ffffff;
  border-radius: 50%;
  transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
}

.schedule-switch-input:checked + .schedule-switch-slider {
  background-color: #0d9488;
}

.schedule-switch-input:checked + .schedule-switch-slider::before {
  transform: translateX(16px);
}

/* 加班星期多选药丸胶囊 */
.weekday-select-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.weekday-section-title {
  font-size: 11px;
  font-weight: 600;
  color: #475569;
}

:global(html.dark .weekday-section-title) {
  color: #cbd5e1;
}

.weekday-chips-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.weekday-chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(255, 255, 255, 0.85);
  font-size: 11.5px;
  font-weight: 600;
  color: #64748b;
  cursor: pointer;
  transition: all 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}

:global(html.dark .weekday-chip) {
  background: rgba(15, 23, 42, 0.6);
  border-color: rgba(255, 255, 255, 0.12);
  color: #94a3b8;
}

.weekday-chip:hover {
  border-color: #0d9488;
  color: #0d9488;
}

.weekday-chip.is-selected {
  background: #0d9488;
  border-color: #0d9488;
  color: #ffffff;
  box-shadow: 0 2px 6px rgba(13, 148, 136, 0.3);
}

:global(html.dark .weekday-chip.is-selected) {
  background: #14b8a6;
  border-color: #14b8a6;
  color: #0f172a;
  font-weight: 750;
}

.overtime-subpanel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 4px;
  padding-top: 10px;
  border-top: 1px dashed rgba(148, 163, 184, 0.25);
}

:global(html.dark .overtime-subpanel) {
  border-top-color: rgba(255, 255, 255, 0.12);
}

/* 弹层内今日加班临时跳过卡片 */
.today-ot-control-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(245, 158, 11, 0.25);
  background: rgba(254, 243, 199, 0.38);
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}

:global(html.dark .today-ot-control-card) {
  border-color: rgba(245, 158, 11, 0.3);
  background: rgba(180, 83, 9, 0.15);
}

.today-ot-status-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
}

.today-ot-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.today-ot-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #94a3b8;
  flex-shrink: 0;
  transition: background-color 0.2s ease, box-shadow 0.2s ease;
}

.today-ot-dot.is-ot {
  background: #f59e0b;
  box-shadow: 0 0 6px rgba(245, 158, 11, 0.6);
}

.today-ot-dot.is-skipped {
  background: #0d9488;
  box-shadow: 0 0 6px rgba(13, 148, 136, 0.6);
}

.today-ot-main-title {
  font-size: 12px;
  font-weight: 700;
  color: #0f172a;
}

:global(html.dark .today-ot-main-title) {
  color: #f1f5f9;
}

.today-ot-desc-text {
  font-size: 11px;
  color: #64748b;
  line-height: 1.35;
}

:global(html.dark .today-ot-desc-text) {
  color: #94a3b8;
}

.btn-today-ot-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: 8px;
  border: 1px solid rgba(245, 158, 11, 0.4);
  background: #ffffff;
  color: #b45309;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  box-shadow: 0 1px 3px rgba(245, 158, 11, 0.08);
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  user-select: none;
}

.btn-today-ot-toggle:hover {
  background: #fef3c7;
  border-color: rgba(245, 158, 11, 0.7);
  transform: translateY(-1px);
  box-shadow: 0 2px 6px rgba(245, 158, 11, 0.15);
}

.btn-today-ot-toggle.is-skipped {
  border-color: rgba(13, 148, 136, 0.35);
  background: #ffffff;
  color: #0f766e;
  box-shadow: 0 1px 3px rgba(13, 148, 136, 0.08);
}

.btn-today-ot-toggle.is-skipped:hover {
  background: #ccfbf1;
  border-color: rgba(13, 148, 136, 0.6);
  box-shadow: 0 2px 6px rgba(13, 148, 136, 0.15);
}

:global(html.dark .btn-today-ot-toggle) {
  background: rgba(30, 41, 59, 0.85);
  color: #fbbf24;
  border-color: rgba(245, 158, 11, 0.45);
}

:global(html.dark .btn-today-ot-toggle:hover) {
  background: rgba(180, 83, 9, 0.3);
  border-color: rgba(245, 158, 11, 0.8);
}

:global(html.dark .btn-today-ot-toggle.is-skipped) {
  background: rgba(30, 41, 59, 0.85);
  color: #2dd4bf;
  border-color: rgba(45, 212, 191, 0.4);
}

:global(html.dark .btn-today-ot-toggle.is-skipped:hover) {
  background: rgba(15, 118, 110, 0.3);
  border-color: rgba(45, 212, 191, 0.7);
}

@media (max-width: 480px) {
  .today-ot-control-card {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .btn-today-ot-toggle {
    justify-content: center;
    width: 100%;
  }
}

/* 收支分段控制 */
.kind-segment-control {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 3px;
  border-radius: 11px;
  background: rgba(148, 163, 184, 0.14);
}

.kind-btn {
  height: 32px;
  border-radius: 8px;
  border: none;
  background: transparent;
  font-size: 12.5px;
  font-weight: 700;
  color: #64748b;
  cursor: pointer;
  transition: all 0.2s ease;
}

.kind-btn.is-active.is-expense {
  background: #ffffff;
  color: #ef4444;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
}

.kind-btn.is-active.is-income {
  background: #ffffff;
  color: #10b981;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
}

html.dark .kind-btn.is-active {
  background: #1e293b;
}

/* 金额输入 */
.amount-input-box {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 12px;
  border: 1.5px solid rgba(15, 118, 110, 0.2);
  background: rgba(255, 255, 255, 0.9);
  transition: border-color 0.2s ease;
}

html.dark .amount-input-box {
  background: rgba(30, 41, 59, 0.9);
  border-color: rgba(45, 212, 191, 0.25);
}

.amount-input-box:focus-within {
  border-color: #0d9488;
}

.currency-symbol {
  font-size: 22px;
  font-weight: 800;
  color: #0f766e;
}

html.dark .currency-symbol {
  color: #2dd4bf;
}

.quick-amount-input {
  width: 100%;
  border: none;
  background: transparent;
  font-size: 24px;
  font-weight: 800;
  color: #0f172a;
  outline: none;
  font-variant-numeric: tabular-nums;
}

html.dark .quick-amount-input {
  color: #f8fafc;
}

/* 分类胶囊 */
.categories-pill-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.group-title {
  font-size: 11.5px;
  font-weight: 700;
  color: #64748b;
}

html.dark .group-title {
  color: #94a3b8;
}

.pills-scroll-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.category-pill-btn {
  padding: 5px 11px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(255, 255, 255, 0.7);
  color: #334155;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.16s ease;
}

html.dark .category-pill-btn {
  background: rgba(30, 41, 59, 0.7);
  border-color: rgba(255, 255, 255, 0.1);
  color: #cbd5e1;
}

.category-pill-btn.is-selected {
  background: #0f766e;
  border-color: #0f766e;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(15, 118, 110, 0.25);
}

html.dark .category-pill-btn.is-selected {
  background: #0d9488;
  border-color: #0d9488;
  color: #ffffff;
}

/* 输入框通用 */
.quick-text-input,
.quick-textarea-input {
  width: 100%;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(255, 255, 255, 0.85);
  color: #0f172a;
  font-size: 12.5px;
  outline: none;
  box-sizing: border-box;
  transition: border-color 0.2s ease;
}

html.dark .quick-text-input,
html.dark .quick-textarea-input {
  background: rgba(30, 41, 59, 0.85);
  border-color: rgba(255, 255, 255, 0.12);
  color: #f8fafc;
}

.quick-text-input:focus,
.quick-textarea-input:focus {
  border-color: #0d9488;
}

.quick-textarea-input {
  resize: vertical;
  min-height: 64px;
}

/* 四象限网格选择器 */
.quadrant-selector-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.quadrant-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.quadrant-chip-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 9px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(255, 255, 255, 0.65);
  cursor: pointer;
  transition: all 0.18s ease;
  text-align: left;
}

html.dark .quadrant-chip-btn {
  background: rgba(30, 41, 59, 0.65);
  border-color: rgba(255, 255, 255, 0.1);
}

.quad-tag {
  font-size: 10px;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 5px;
}

.quadrant-iu .quad-tag { background: rgba(239, 68, 68, 0.15); color: #ef4444; }
.quadrant-inu .quad-tag { background: rgba(245, 158, 11, 0.15); color: #d97706; }
.quadrant-uni .quad-tag { background: rgba(59, 130, 246, 0.15); color: #2563eb; }
.quadrant-ninu .quad-tag { background: rgba(148, 163, 184, 0.18); color: #64748b; }

.quad-label {
  font-size: 11px;
  font-weight: 700;
  color: #334155;
}

html.dark .quad-label {
  color: #e2e8f0;
}

.quadrant-chip-btn.is-active {
  border-color: #0d9488;
  background: rgba(13, 148, 136, 0.08);
  box-shadow: 0 0 0 1px #0d9488;
}

html.dark .quadrant-chip-btn.is-active {
  background: rgba(13, 148, 136, 0.2);
}

.dialog-error-msg {
  margin: 0;
  font-size: 11.5px;
  font-weight: 600;
  color: #ef4444;
}

/* 底部操作按钮 */
.quick-dialog-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 6px;
}

.quick-dialog-actions-split {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 6px;
}

.btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 16px;
  border-radius: 10px;
  border: none;
  background: linear-gradient(135deg, #0d9488 0%, #0f766e 100%);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 750;
  cursor: pointer;
  transition: all 0.18s ease;
  box-shadow: 0 4px 12px rgba(13, 148, 136, 0.25);
}

.btn-primary:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(13, 148, 136, 0.35);
}

.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-secondary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(255, 255, 255, 0.8);
  color: #475569;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.18s ease;
}

html.dark .btn-secondary {
  background: rgba(30, 41, 59, 0.8);
  border-color: rgba(255, 255, 255, 0.12);
  color: #cbd5e1;
}

.btn-secondary:hover {
  background: rgba(241, 245, 249, 0.9);
}

.btn-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: #0f766e;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  padding: 4px;
  transition: opacity 0.2s ease;
}

html.dark .btn-link {
  color: #2dd4bf;
}

.btn-link:hover {
  opacity: 0.8;
  text-decoration: underline;
}

.home-weather-card {
  container-type: inline-size;
  container-name: weather-card;
  display: flex;
  align-items: center;
  gap: clamp(8px, 1.2vw, 14px);
  margin-top: 14px;
  padding: 10px 14px;
  background: rgba(15, 118, 110, 0.03); /* 柔和的青色底色 */
  border: 1px solid rgba(148, 163, 184, 0.12);
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  user-select: none;
  width: 100%;
  max-width: 560px;
  min-width: 0;
  box-sizing: border-box;
  appearance: none;
  color: inherit;
  font: inherit;
  text-align: left;
}

.app-shell.is-home-standby .home-weather-card {
  max-width: 680px;
}

.home-weather-card:hover {
  background: rgba(15, 118, 110, 0.06);
  border-color: rgba(15, 118, 110, 0.2);
  box-shadow: 0 8px 20px rgba(15, 118, 110, 0.05);
  transform: translateY(-1px);
}

.home-weather-card:focus-visible,
.refresh-button:focus-visible,
.tenure-edit-btn-inline:focus-visible,
.tenure-action-btn:focus-visible,
.desktop-app-inline-item:focus-visible,
.desktop-app-inline-manage:focus-visible,
.desktop-app-dock-trigger:focus-visible {
  outline: 2px solid rgba(13, 148, 136, 0.72);
  outline-offset: 2px;
}

.home-weather-card .weather-main {
  display: flex;
  align-items: center;
  gap: 6px;
  border-right: 1px solid rgba(148, 163, 184, 0.15);
  padding-right: clamp(8px, 1vw, 12px);
  flex-shrink: 0;
}

.home-weather-card .weather-icon {
  width: 26px;
  height: 26px;
  flex-shrink: 0;
}

.home-weather-card .weather-temp {
  font-size: 20px;
  font-weight: 800;
  color: #111827;
  white-space: nowrap;
}

.home-weather-card .weather-label {
  font-size: 13.5px;
  font-weight: 600;
  color: #4b5563;
  white-space: nowrap;
}

.home-weather-card .weather-details {
  display: flex;
  align-items: center;
  gap: clamp(8px, 1vw, 12px);
  min-width: 0;
  overflow: hidden;
  flex-shrink: 1;
}

.home-weather-card .detail-item {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
  flex-shrink: 0;
}

.home-weather-card .detail-item .detail-label {
  font-size: 10px;
  color: #94a3b8;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.2px;
  white-space: nowrap;
}

.home-weather-card .detail-item .detail-val {
  font-size: 12.5px;
  font-weight: 700;
  color: #1f2937;
  white-space: nowrap;
}

.home-weather-card .weather-location {
  display: flex;
  align-items: center;
  gap: 4px;
  background: rgba(15, 118, 110, 0.08);
  padding: 3px 8px;
  border-radius: 20px;
  color: #0f766e;
  font-size: 12px;
  font-weight: 800;
  transition: all 0.2s ease;
  margin-left: auto;
  white-space: nowrap;
  flex-shrink: 0;
}

@container weather-card (max-width: 440px) {
  .home-weather-card .weather-details .detail-item:last-child {
    display: none;
  }
}

@container weather-card (max-width: 350px) {
  .home-weather-card .weather-details {
    display: none;
  }
  .home-weather-card .weather-main {
    border-right: none;
    padding-right: 0;
  }
}

.home-weather-card:hover .weather-location {
  background: #0f766e;
  color: #ffffff;
}

.home-weather-card .weather-location .arrow-icon {
  transition: transform 0.2s ease;
}

.home-weather-card:hover .weather-location .arrow-icon {
  transform: translateX(1px);
}

.holiday-countdown-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: rgba(13, 148, 136, 0.05); /* 淡淡的青绿主题背景 */
  border: 1px solid rgba(13, 148, 136, 0.12);
  border-radius: 8px;
  color: #0d9488;
  font-size: 13px;
  font-weight: 700;
  margin: 0;
  animation: pulse-light 2.5s infinite ease-in-out;
}

@keyframes pulse-light {
  0%, 100% {
    background: rgba(13, 148, 136, 0.04);
    border-color: rgba(13, 148, 136, 0.1);
  }
  50% {
    background: rgba(13, 148, 136, 0.08);
    border-color: rgba(13, 148, 136, 0.2);
  }
}

.holiday-countdown-strip .countdown-icon {
  flex: 0 0 auto;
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

/* 时长看板样式 (单行/双行高度自适应版) */
.home-tenure-card {
  display: flex;
  flex-direction: column;
  margin-top: 0;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.4);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(15, 118, 110, 0.12);
  border-radius: 12px;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  box-shadow: 0 4px 16px rgba(15, 118, 110, 0.03);
}

.home-tenure-card:hover {
  background: rgba(255, 255, 255, 0.55);
  border-color: rgba(15, 118, 110, 0.25);
  box-shadow: 0 8px 24px rgba(15, 118, 110, 0.06);
  transform: translateY(-1px);
}

.tenure-display-area {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  cursor: default;
  gap: 8px;
}

.tenure-display-content {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
  min-width: 0;
}

.tenure-item-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  min-width: 0;
  gap: 4px;
}

.tenure-item-left {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #4b5563;
  min-width: 0;
  flex-shrink: 0;
}

.tenure-icon {
  color: #0f766e;
  flex-shrink: 0;
}

.tenure-item-label {
  font-size: 11px;
  font-weight: 700;
  color: #4b5563;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 75px;
}

.tenure-value-inline {
  display: flex;
  align-items: baseline;
  gap: 1.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tenure-placeholder-inline {
  font-size: 11px;
  color: #9ca3af;
  font-style: italic;
  font-weight: 500;
}

.num-highlight {
  font-size: 13px;
  font-weight: 800;
  color: #111827;
  background: linear-gradient(135deg, #111827 0%, #0f766e 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

.unit {
  font-size: 10px;
  font-weight: 600;
  color: #6b7280;
  margin-left: 0.5px;
  -webkit-text-fill-color: initial;
}

.tenure-edit-btn-inline {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  background: transparent;
  border: none;
  color: #9ca3af;
  cursor: pointer;
  opacity: 0.72;
  pointer-events: auto;
  transition: opacity 0.2s ease, color 0.2s ease, background 0.2s ease;
  flex-shrink: 0;
}

.tenure-display-area:hover .tenure-edit-btn-inline {
  opacity: 1;
  pointer-events: auto;
}

.tenure-edit-btn-inline:hover {
  color: #0f766e;
  background: rgba(15, 118, 110, 0.08);
}

.tenure-edit-row {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.events-edit-form {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.event-edit-group {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  margin-bottom: 6px;
}

.event-edit-field {
  display: contents;
}

.event-edit-label {
  display: none;
}

.tenure-title-input-mini {
  width: 80px;
  padding: 3px 6px;
  border-radius: 4px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(255, 255, 255, 0.9);
  font-size: 11px;
  color: #1f2937;
  outline: none;
  height: 24px;
  box-sizing: border-box;
  flex-shrink: 0;
}

.tenure-title-input-mini:focus {
  border-color: #0f766e;
}

.tenure-date-input-mini {
  flex: 1;
  padding: 3px 4px;
  border-radius: 4px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(255, 255, 255, 0.9);
  font-size: 11px;
  color: #1f2937;
  outline: none;
  height: 24px;
  box-sizing: border-box;
  min-width: 0;
}

.tenure-date-input-mini:focus {
  border-color: #0f766e;
}

.tenure-edit-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  margin-top: 2px;
}

.tenure-action-btns {
  display: flex;
  gap: 3px;
  margin-left: auto;
}

.tenure-action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 5px;
  border: none;
  cursor: pointer;
  transition: all 0.2s;
}

.tenure-action-btn.save {
  background: #0f766e;
  color: white;
}

.tenure-action-btn.save:hover:not(:disabled) {
  background: #0d9488;
}

.tenure-action-btn.cancel {
  background: rgba(148, 163, 184, 0.1);
  color: #4b5563;
}

.tenure-action-btn.cancel:hover {
  background: rgba(148, 163, 184, 0.2);
}

.tenure-error-msg-mini {
  font-size: 10px;
  color: #ef4444;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 150px;
}

.loading-spinner-micro-mini {
  width: 10px;
  height: 10px;
  border: 1.5px solid rgba(255, 255, 255, 0.3);
  border-top-color: white;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.desktop-app-dock {
  position: relative;
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  align-items: center;
  justify-content: flex-end;
  margin-left: auto;
  z-index: 30;
}

.clock-home .status-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  flex-wrap: nowrap;
  gap: 12px;
  margin-top: 4px;
}

.status-leading-group {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
}

.status-idle-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  min-height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(255, 255, 255, 0.75);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
  color: #475569;
  font-size: 12px;
  font-weight: 650;
  user-select: none;
  transition: all 0.2s ease;
}

html.dark .status-idle-pill {
  background: rgba(30, 41, 59, 0.65);
  border-color: rgba(255, 255, 255, 0.1);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3);
  color: #cbd5e1;
}

.status-shield-icon {
  color: #0d9488;
  flex-shrink: 0;
}

html.dark .status-shield-icon {
  color: #2dd4bf;
}

.status-pulse-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #10b981;
  box-shadow: 0 0 6px #10b981;
  animation: status-glow 2s infinite ease-in-out;
}

@keyframes status-glow {
  0%, 100% { opacity: 0.85; transform: scale(1); }
  50% { opacity: 0.35; transform: scale(0.85); }
}

.desktop-app-inline-panel {
  min-width: 0;
  max-width: 100%;
  flex: 1 1 auto;
  overflow: hidden;
  margin-right: 10px;
  opacity: 0;
  pointer-events: none;
  transform: translateX(12px);
  visibility: hidden;
  will-change: opacity, transform;
}

.desktop-app-inline-panel.is-open {
  opacity: 1;
  pointer-events: auto;
  transform: translateX(0);
  visibility: visible;
}

.desktop-app-inline-panel.is-ready {
  transition: opacity 160ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1), visibility 0s linear 220ms;
}

.desktop-app-inline-panel.is-ready.is-open {
  transition-delay: 0s;
}

.desktop-app-inline-scroll {
  overflow-x: auto;
  overflow-y: hidden;
  padding: 2px 1px 4px;
  scrollbar-width: thin;
}

.desktop-app-inline-scroll-content {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
  width: max-content;
  min-width: 100%;
  white-space: nowrap;
}

.desktop-app-inline-item,
.desktop-app-inline-manage {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  flex: 0 0 auto;
  padding: 0 10px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.82);
  color: #475569;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  font-weight: 750;
  transition: border-color 160ms ease, background 160ms ease, color 160ms ease;
}

.desktop-app-inline-item:hover:not(:disabled),
.desktop-app-inline-item:focus-visible,
.desktop-app-inline-manage:hover,
.desktop-app-inline-manage:focus-visible {
  border-color: rgba(15, 118, 110, 0.34);
  background: #f0fdfa;
  color: #0f766e;
  outline: none;
}

.desktop-app-inline-item:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.desktop-app-inline-item.is-teal svg { color: #0f766e; }
.desktop-app-inline-item.is-sky svg { color: #0284c7; }
.desktop-app-inline-item.is-violet svg { color: #7c3aed; }
.desktop-app-inline-item.is-indigo svg { color: #4f46e5; }

.desktop-app-inline-manage {
  border-style: dashed;
  color: #0f766e;
}

.desktop-app-inline-state {
  height: 34px;
  overflow: hidden;
  color: #64748b;
  font-size: 12px;
  font-weight: 700;
  line-height: 34px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.desktop-app-inline-state.is-error { color: #be123c; }

.desktop-app-manager-backdrop {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(15, 23, 42, 0.28);
  backdrop-filter: blur(3px);
}

.desktop-app-popover {
  position: relative;
  width: min(760px, 100%);
  max-height: min(82vh, 760px);
  overflow-y: auto;
  padding: clamp(18px, 2vw, 24px);
  border: 1px solid rgba(15, 118, 110, 0.13);
  border-radius: 20px;
  background:
    radial-gradient(circle at 4% 0%, rgba(45, 212, 191, 0.15), transparent 28%),
    linear-gradient(135deg, rgba(255, 255, 255, 0.96), rgba(248, 250, 252, 0.97));
  box-shadow: 0 22px 48px -26px rgba(15, 118, 110, 0.38);
  box-sizing: border-box;
  transform-origin: center;
}

.desktop-apps-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}

.desktop-apps-eyebrow {
  margin: 0 0 3px;
  color: #0f766e;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.16em;
}

.desktop-apps-heading h2 {
  margin: 0;
  color: #172033;
  font-size: clamp(19px, 2vw, 23px);
  letter-spacing: -0.04em;
  line-height: 1.2;
}

.desktop-apps-heading p:not(.desktop-apps-eyebrow) {
  margin: 6px 0 0;
  color: #64748b;
  font-size: 13px;
  font-weight: 600;
}

.desktop-app-close {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 1px solid rgba(15, 118, 110, 0.12);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.7);
  color: #0f766e;
  cursor: pointer;
  transition: background 160ms ease, transform 160ms ease;
}

.desktop-app-close:hover,
.desktop-app-close:focus-visible {
  background: rgba(15, 118, 110, 0.1);
  outline: none;
  transform: scale(1.04);
}

.desktop-app-heading-actions {
  display: flex;
  gap: 8px;
}

.desktop-app-manage {
  min-height: 34px;
  padding: 0 11px;
  border: 1px solid rgba(15, 118, 110, 0.12);
  border-radius: 10px;
  background: rgba(240, 253, 250, 0.72);
  color: #0f766e;
  cursor: pointer;
  font-size: 12px;
  font-weight: 800;
}

.desktop-app-manager {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 11px;
}

.desktop-app-manager-title,
.desktop-app-path-field,
.desktop-app-manager > label:nth-of-type(4),
.desktop-app-form-actions,
.desktop-app-configurations,
.desktop-app-config-list,
.desktop-app-form-error {
  grid-column: 1 / -1;
}

.desktop-app-manager-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 15px;
  border: 1px solid rgba(15, 118, 110, 0.12);
  border-radius: 14px;
  background: linear-gradient(120deg, rgba(240, 253, 250, 0.84), rgba(255, 255, 255, 0.76));
  color: #1e293b;
}

.desktop-app-manager-title > div {
  display: grid;
  gap: 3px;
}

.desktop-app-manager-title strong {
  font-size: 14px;
}

.desktop-app-manager-title span {
  color: #64748b;
  font-size: 11px;
  font-weight: 600;
}

.desktop-app-new-button {
  flex: 0 0 auto;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid rgba(15, 118, 110, 0.16);
  border-radius: 9px;
  background: #fff;
  color: #0f766e;
  cursor: pointer;
  font-size: 12px;
  font-weight: 800;
}

.desktop-app-manager label {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
  color: #475569;
  font-size: 12px;
  font-weight: 750;
}

.desktop-app-manager input,
.desktop-app-manager textarea,
.desktop-app-manager select {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid rgba(148, 163, 184, 0.32);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.9);
  color: #1e293b;
  font: inherit;
  padding: 8px 9px;
}

.desktop-app-manager textarea { min-height: 62px; resize: vertical; }
.desktop-app-form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
.desktop-app-form-error { margin: 0; color: #be123c; font-size: 12px; font-weight: 700; }
.desktop-app-form-actions { display: flex; justify-content: flex-end; padding-bottom: 3px; }
.desktop-app-form-actions button { display: inline-flex; align-items: center; gap: 7px; border: 0; border-radius: 10px; background: #0f766e; box-shadow: 0 8px 16px -12px rgba(15, 118, 110, 0.8); color: #fff; cursor: pointer; font: inherit; font-size: 13px; font-weight: 800; padding: 10px 14px; }
.desktop-app-form-actions button:disabled { cursor: wait; opacity: 0.65; }
.desktop-app-configurations { display: grid; gap: 10px; padding-top: 14px; border-top: 1px solid rgba(148, 163, 184, 0.18); }
.desktop-app-configurations-heading { display: flex; align-items: end; justify-content: space-between; gap: 12px; }
.desktop-app-configurations-heading > div { display: grid; gap: 3px; }
.desktop-app-configurations-heading strong { color: #1e293b; font-size: 14px; }
.desktop-app-configurations-heading span { color: #64748b; font-size: 11px; font-weight: 600; }
.desktop-app-configurations-heading em { flex: 0 0 auto; padding: 3px 7px; border-radius: 999px; background: rgba(15, 118, 110, 0.09); color: #0f766e; font-size: 11px; font-style: normal; font-weight: 800; }
.desktop-app-config-list { display: grid; gap: 8px; max-height: 265px; overflow-y: auto; padding: 2px 3px 4px 0; }
.desktop-app-config-item { display: flex; align-items: center; min-width: 0; border: 1px solid rgba(148, 163, 184, 0.18); border-radius: 12px; background: rgba(255,255,255,0.74); color: #334155; transition: border-color 160ms ease, box-shadow 160ms ease, background 160ms ease; }
.desktop-app-config-item:hover, .desktop-app-config-item.is-active { border-color: color-mix(in srgb, var(--app-accent, #0f766e) 34%, white); background: #fff; box-shadow: 0 10px 20px -19px color-mix(in srgb, var(--app-accent, #0f766e) 78%, transparent); }
.desktop-app-config-item.is-teal { --app-accent: #0f766e; }.desktop-app-config-item.is-sky { --app-accent: #0284c7; }.desktop-app-config-item.is-violet { --app-accent: #7c3aed; }.desktop-app-config-item.is-indigo { --app-accent: #4f46e5; }
.desktop-app-config-main { display: flex; align-items: center; min-width: 0; flex: 1; gap: 9px; padding: 9px 8px 9px 10px; border: 0; background: transparent; color: inherit; cursor: pointer; font: inherit; text-align: left; }
.desktop-app-config-order { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; flex: 0 0 auto; border-radius: 7px; background: rgba(148, 163, 184, 0.12); color: #64748b; font-size: 10px; font-weight: 800; }
.desktop-app-config-icon { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; flex: 0 0 auto; border-radius: 10px; background: color-mix(in srgb, var(--app-accent, #0f766e) 11%, white); color: var(--app-accent, #0f766e); }
.desktop-app-config-copy { display: grid; min-width: 0; gap: 2px; }.desktop-app-config-copy strong, .desktop-app-config-copy small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.desktop-app-config-copy strong { color: #334155; font-size: 12px; }.desktop-app-config-copy small { color: #94a3b8; font-size: 10px; font-weight: 600; }
.desktop-app-config-actions { display: flex; align-items: center; gap: 2px; padding: 0 7px 0 3px; }.desktop-app-config-actions button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: #64748b; cursor: pointer; }.desktop-app-config-actions button:hover:not(:disabled) { background: rgba(15, 118, 110, 0.09); color: #0f766e; }.desktop-app-config-actions button:disabled { cursor: not-allowed; opacity: 0.32; }.desktop-app-config-actions .is-delete:hover:not(:disabled) { background: rgba(225, 29, 72, 0.09); color: #be123c; }

.desktop-apps-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.desktop-app-card {
  display: flex;
  position: relative;
  align-items: center;
  min-width: 0;
  min-height: 82px;
  padding: 13px;
  overflow: hidden;
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.82);
  color: #1e293b;
  cursor: pointer;
  text-align: left;
  transition: transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease;
}

.desktop-app-card::before {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  height: 3px;
  background: var(--app-accent, #0f766e);
  content: "";
  opacity: 0;
  transition: opacity 180ms ease;
}

.desktop-app-card:hover:not(:disabled),
.desktop-app-card:focus-visible {
  transform: translateY(-3px);
  border-color: color-mix(in srgb, var(--app-accent, #0f766e) 35%, white);
  box-shadow: 0 16px 26px -20px color-mix(in srgb, var(--app-accent, #0f766e) 55%, transparent);
  outline: none;
}

.desktop-app-card:hover:not(:disabled)::before,
.desktop-app-card:focus-visible::before {
  opacity: 1;
}

.desktop-app-card:disabled {
  cursor: not-allowed;
  opacity: 0.52;
}

.desktop-app-card.is-teal { --app-accent: #0f766e; }
.desktop-app-card.is-sky { --app-accent: #0284c7; }
.desktop-app-card.is-violet { --app-accent: #7c3aed; }
.desktop-app-card.is-indigo { --app-accent: #4f46e5; }

.desktop-app-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  flex: 0 0 auto;
  margin-right: 11px;
  border-radius: 13px;
  background: color-mix(in srgb, var(--app-accent, #0f766e) 11%, white);
  color: var(--app-accent, #0f766e);
}

.desktop-app-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.desktop-app-copy strong {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: -0.015em;
  line-height: 1.35;
  white-space: normal;
}

.desktop-app-copy small {
  color: #64748b;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.35;
}

.desktop-app-arrow,
.desktop-app-launching {
  flex: 0 0 auto;
  margin-left: 8px;
  color: var(--app-accent, #0f766e);
}

.desktop-app-arrow {
  font-size: 20px;
  font-weight: 700;
  line-height: 1;
}

.desktop-app-launching,
.desktop-apps-spinner {
  animation: desktop-app-spin 800ms linear infinite;
}

.desktop-apps-state,
.desktop-app-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 58px;
  padding: 12px 14px;
  border: 1px dashed rgba(15, 118, 110, 0.22);
  border-radius: 14px;
  color: #0f766e;
  font-size: 13px;
  font-weight: 700;
}

.desktop-apps-state.is-error {
  justify-content: space-between;
  border-color: rgba(225, 29, 72, 0.25);
  color: #be123c;
}

.desktop-apps-state.is-error button {
  padding: 5px 9px;
  border: 0;
  border-radius: 8px;
  background: rgba(225, 29, 72, 0.09);
  color: inherit;
  cursor: pointer;
  font: inherit;
}

.desktop-app-notice {
  min-height: 0;
  margin: 12px 0 0;
  border-style: solid;
  background: rgba(240, 253, 250, 0.78);
}

.desktop-app-launch-toast {
  position: fixed;
  top: 86px;
  left: 50%;
  z-index: 90;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(420px, calc(100vw - 48px));
  padding: 12px 15px;
  border: 1px solid rgba(13, 148, 136, 0.24);
  border-radius: 14px;
  background: rgba(240, 253, 250, 0.96);
  box-shadow: 0 18px 40px -22px rgba(15, 118, 110, 0.52);
  color: #0f766e;
  font-size: 13px;
  font-weight: 750;
  line-height: 1.4;
  pointer-events: none;
  backdrop-filter: blur(10px);
  transform: translateX(-50%);
}

.desktop-app-launch-toast.is-error {
  border-color: rgba(225, 29, 72, 0.25);
  background: rgba(255, 241, 242, 0.96);
  box-shadow: 0 18px 40px -22px rgba(190, 24, 93, 0.38);
  color: #be123c;
}

.desktop-app-launch-toast svg {
  flex: 0 0 auto;
}

.desktop-app-toast-enter-active,
.desktop-app-toast-leave-active {
  transition: opacity 180ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.desktop-app-toast-enter-from,
.desktop-app-toast-leave-to {
  opacity: 0;
  transform: translate(-50%, -10px) scale(0.98);
}

.desktop-app-dock-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.75);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
  color: #475569;
  cursor: pointer;
  font-size: 12px;
  font-weight: 750;
  transition: all 0.2s ease;
}

html.dark .desktop-app-dock-trigger {
  background: rgba(30, 41, 59, 0.65);
  border-color: rgba(255, 255, 255, 0.1);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3);
  color: #cbd5e1;
}

.desktop-app-dock-trigger:hover,
.desktop-app-dock-trigger:focus-visible {
  background: rgba(240, 253, 250, 0.9);
  border-color: rgba(15, 118, 110, 0.34);
  color: #0f766e;
  transform: translateY(-1px);
  outline: none;
}

html.dark .desktop-app-dock-trigger:hover,
html.dark .desktop-app-dock-trigger:focus-visible {
  background: rgba(19, 78, 74, 0.5);
  border-color: rgba(45, 212, 191, 0.4);
  color: #2dd4bf;
}

.desktop-app-dock-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 19px;
  height: 19px;
  padding: 0 4px;
  border-radius: 999px;
  background: #0f766e;
  color: #fff;
  font-size: 11px;
}

.desktop-app-dock-trigger svg {
  color: #0f766e;
}

.desktop-app-dock-chevron {
  flex: 0 0 auto;
  margin-left: -2px;
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.desktop-app-dock-chevron.is-open {
  transform: rotate(180deg);
}

.desktop-app-popover-enter-active,
.desktop-app-popover-leave-active {
  transition: opacity 180ms ease;
}

.desktop-app-popover-enter-active .desktop-app-popover,
.desktop-app-popover-leave-active .desktop-app-popover {
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.desktop-app-popover-enter-from,
.desktop-app-popover-leave-to {
  opacity: 0;
}

.desktop-app-popover-enter-from .desktop-app-popover,
.desktop-app-popover-leave-to .desktop-app-popover {
  transform: translateY(12px) scale(0.98);
}

@keyframes desktop-app-spin {
  to { transform: rotate(360deg); }
}

/* ==================== 假期安排与法定节假日样式 ==================== */
.holiday-header-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.holiday-public-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: rgba(16, 185, 129, 0.12);
  color: #059669;
  border: 1px solid rgba(16, 185, 129, 0.28);
}

html.dark .holiday-public-tag {
  background: rgba(16, 185, 129, 0.2);
  color: #34d399;
  border-color: rgba(16, 185, 129, 0.35);
}

.holiday-tabs-bar {
  display: flex;
  gap: 8px;
  padding: 4px;
  background: rgba(148, 163, 184, 0.14);
  border-radius: 12px;
}

html.dark .holiday-tabs-bar {
  background: rgba(30, 41, 59, 0.6);
}

.holiday-tab-item {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 8px 12px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: #64748b;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}

.holiday-tab-item.is-active {
  background: #fff;
  color: #0f766e;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

html.dark .holiday-tab-item.is-active {
  background: rgba(15, 118, 110, 0.35);
  color: #2dd4bf;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
}

.holiday-statutory-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.statutory-overview-header {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
}

.statutory-cards-container {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 10px;
  max-height: min(420px, 48vh);
  overflow-y: auto;
  padding-right: 4px;
  overscroll-behavior: contain;
}

.statutory-holiday-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 12px 14px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.2);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.03);
  transition: all 0.2s ease;
}

.statutory-holiday-card.is-featured {
  border-color: rgba(245, 158, 11, 0.45);
  background: linear-gradient(135deg, rgba(254, 243, 199, 0.5) 0%, rgba(255, 251, 235, 0.7) 100%);
  box-shadow: 0 4px 14px rgba(245, 158, 11, 0.12);
}

html.dark .statutory-holiday-card {
  background: rgba(22, 27, 34, 0.75);
  border-color: rgba(148, 163, 184, 0.14);
}

html.dark .statutory-holiday-card.is-featured {
  background: linear-gradient(135deg, rgba(120, 53, 15, 0.25) 0%, rgba(69, 26, 3, 0.2) 100%);
  border-color: rgba(245, 158, 11, 0.35);
}

.statutory-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.statutory-name-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}

.statutory-holiday-title {
  font-size: 15px;
  font-weight: 800;
  color: #0f172a;
}

html.dark .statutory-holiday-title {
  color: #f8fafc;
}

.statutory-badge-current {
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 800;
  background: rgba(14, 165, 233, 0.12);
  color: #0284c7;
}

.statutory-badge-featured {
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 800;
  background: rgba(245, 158, 11, 0.16);
  color: #d97706;
  border: 1px solid rgba(245, 158, 11, 0.3);
}

html.dark .statutory-badge-featured {
  background: rgba(245, 158, 11, 0.25);
  color: #fbbf24;
}

.statutory-holiday-days {
  font-size: 12px;
  font-weight: 700;
  color: #0f766e;
}

html.dark .statutory-holiday-days {
  color: #2dd4bf;
}

.statutory-card-dates {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

.statutory-date-range {
  font-size: 13px;
  font-weight: 700;
  color: #334155;
}

html.dark .statutory-date-range {
  color: #cbd5e1;
}

.statutory-lunar-tip {
  font-size: 11px;
  color: #64748b;
}

.statutory-holiday-desc {
  margin: 6px 0 0;
  font-size: 12px;
  color: #64748b;
  line-height: 1.4;
}

.statutory-card-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed rgba(148, 163, 184, 0.2);
}

.statutory-action-btn {
  flex: 1;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
  border: none;
}

.statutory-action-btn.is-jump {
  background: rgba(15, 118, 110, 0.1);
  color: #0f766e;
}

.statutory-action-btn.is-jump:hover {
  background: rgba(15, 118, 110, 0.18);
}

html.dark .statutory-action-btn.is-jump {
  background: rgba(45, 212, 191, 0.14);
  color: #2dd4bf;
}

.statutory-action-btn.is-edit {
  background: rgba(245, 158, 11, 0.12);
  color: #b45309;
}

html.dark .statutory-action-btn.is-edit {
  background: rgba(245, 158, 11, 0.2);
  color: #fbbf24;
}

.holiday-admin-form-box {
  margin-bottom: 12px;
  padding: 12px 14px;
  background: rgba(15, 118, 110, 0.04);
  border: 1px dashed rgba(15, 118, 110, 0.25);
  border-radius: 14px;
}

.holiday-admin-form-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 10px;
}

.holiday-admin-form-title strong {
  font-size: 13px;
  color: #0f766e;
}

.holiday-admin-form-title small {
  font-size: 11px;
  color: #64748b;
}

html.dark .holiday-admin-form-title strong {
  color: #2dd4bf;
}

/* 本月假期标签栏与横向滚动控制 */
.month-holidays-wrapper {
  position: relative;
  margin: 0;
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
}

.holiday-countdown-strip + .month-holidays-wrapper {
  margin-top: -6px;
}

.month-holidays-bar {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-x pinch-zoom;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  -ms-overflow-style: none;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
  padding: 2px 1px;
}

.month-holidays-bar:active {
  cursor: grabbing;
}

.month-holidays-bar::-webkit-scrollbar {
  display: none;
}

/* 渐变遮罩提示更多内容 */
.month-holidays-bar.has-overflow-right {
  -webkit-mask-image: linear-gradient(to right, black calc(100% - 28px), transparent 100%);
  mask-image: linear-gradient(to right, black calc(100% - 28px), transparent 100%);
}

.month-holidays-bar.has-overflow-left.has-overflow-right {
  -webkit-mask-image: linear-gradient(to right, transparent 0, black 24px, black calc(100% - 28px), transparent 100%);
  mask-image: linear-gradient(to right, transparent 0, black 24px, black calc(100% - 28px), transparent 100%);
}

.month-holidays-bar.has-overflow-left:not(.has-overflow-right) {
  -webkit-mask-image: linear-gradient(to right, transparent 0, black 24px, black 100%);
  mask-image: linear-gradient(to right, transparent 0, black 24px, black 100%);
}

.month-holidays-scroll {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 2px;
  min-width: 100%;
}

.month-holiday-chip {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 750;
  border: 1px solid rgba(16, 185, 129, 0.3);
  background: rgba(16, 185, 129, 0.08);
  color: #065f46;
  cursor: pointer;
  white-space: nowrap;
  touch-action: manipulation;
  transition: all 0.18s ease;
}

.month-holiday-chip:hover {
  background: rgba(16, 185, 129, 0.16);
  transform: translateY(-1px);
}

.month-holiday-chip:active {
  transform: scale(0.96);
}

html.dark .month-holiday-chip {
  background: rgba(16, 185, 129, 0.15);
  border-color: rgba(16, 185, 129, 0.35);
  color: #6ee7b7;
}

.month-holiday-chip.is-statutory {
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.1);
  color: #b45309;
}

html.dark .month-holiday-chip.is-statutory {
  background: rgba(245, 158, 11, 0.18);
  border-color: rgba(245, 158, 11, 0.4);
  color: #fcd34d;
}

.chip-sparkle {
  color: #f59e0b;
}

.chip-range {
  opacity: 0.85;
  font-weight: 600;
}

/* 左右滚动翻页箭头按钮 */
.holidays-scroll-nav-btn {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 6;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid rgba(15, 23, 42, 0.12);
  background: rgba(255, 255, 255, 0.95);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  color: #334155;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.14);
  cursor: pointer;
  touch-action: manipulation;
  transition: all 0.16s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.holidays-scroll-nav-btn.is-prev {
  left: -4px;
}

.holidays-scroll-nav-btn.is-next {
  right: -4px;
}

.holidays-scroll-nav-btn:hover {
  background: #ffffff;
  color: #0d9488;
  border-color: rgba(13, 148, 136, 0.4);
  transform: translateY(-50%) scale(1.12);
}

.holidays-scroll-nav-btn:active {
  transform: translateY(-50%) scale(0.9);
}

html.dark .holidays-scroll-nav-btn {
  background: rgba(30, 41, 59, 0.94);
  border-color: rgba(255, 255, 255, 0.16);
  color: #e2e8f0;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
}

html.dark .holidays-scroll-nav-btn:hover {
  background: rgba(15, 23, 42, 0.98);
  color: #2dd4bf;
  border-color: rgba(45, 212, 191, 0.5);
}

/* 倒计时条点击直达 */
.holiday-countdown-strip.is-clickable {
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}

.holiday-countdown-strip.is-clickable:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(16, 185, 129, 0.15);
}

.holiday-countdown-strip.is-clickable:active {
  transform: scale(0.99);
}

.countdown-strip-main {
  display: flex;
  align-items: center;
  gap: 7px;
}

.countdown-hint {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  font-weight: 700;
  color: #0f766e;
  opacity: 0.85;
}

html.dark .countdown-hint {
  color: #2dd4bf;
}

/* 与个人待办周历一致的鱼眼跟随；外层运动不覆盖日期自身的标记。 */
.calendar-grid {
  --calendar-motion-accent: #0f766e;
  position: relative;
  isolation: isolate;
}
:global(html.dark .calendar-grid) { --calendar-motion-accent: #5eead4; }
.calendar-day-motion {
  position: relative;
  min-width: 0;
  z-index: 1;
  transform-origin: center;
}
.calendar-day-motion.is-today { z-index: 2; }
.calendar-day-motion.is-targeted { z-index: 10; }
.calendar-grid.is-fisheye-active .calendar-day-motion { will-change: transform; }
.calendar-grid .calendar-day { width: 100%; height: 100%; padding: 0; border: 0; font: inherit; transition: box-shadow 140ms ease, outline-color 140ms ease; }
.calendar-grid .calendar-day:not(.is-blank) { cursor: pointer; }
.calendar-day-motion.is-fisheye-focused > .calendar-day {
  box-shadow: 0 5px 14px -3px rgba(15, 118, 110, 0.18), inset 0 0 0 1px var(--calendar-motion-accent);
}
.calendar-grid .calendar-day:focus-visible {
  outline: 2px solid var(--calendar-motion-accent);
  outline-offset: 1px;
}
.calendar-grid.is-fisheye-active .calendar-day.is-targeted { animation: none; }
@media (prefers-reduced-motion: reduce) {
  .calendar-grid,
  .calendar-day-motion,
  .calendar-grid .calendar-day { transition: none !important; }
  .calendar-day.is-targeted { animation: none !important; }
}

/* 单元格脉冲聚焦动画 */
@keyframes calendar-targeted-pulse {
  0% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.55);
  }
  50% {
    transform: scale(1.1);
    box-shadow: 0 0 0 7px rgba(37, 99, 235, 0);
  }
  100% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0);
  }
}

.calendar-day.is-targeted {
  animation: calendar-targeted-pulse 1.1s cubic-bezier(0.2, 0.8, 0.2, 1) infinite;
  border-color: #2563eb !important;
  z-index: 10;
  background: rgba(219, 234, 254, 0.8) !important;
}

:global(html.dark .calendar-day.is-targeted) {
  border-color: #60a5fa !important;
  background: rgba(30, 58, 138, 0.45) !important;
}

.status-item.status-button {
  background: transparent;
  border: none;
  cursor: pointer;
  font: inherit;
  color: inherit;
  padding: 0;
  text-align: left;
  transition: opacity 0.15s ease;
}

.status-item.status-button:hover {
  opacity: 0.85;
  text-decoration: underline;
}

@media (max-width: 560px) {
  .clock-home .status-strip { flex-wrap: wrap; }
  .desktop-app-dock { width: 100%; flex: 0 0 100%; margin-left: 0; }
  .desktop-app-inline-panel { margin-left: 0; }
  .desktop-app-manager-backdrop { padding: 12px; }
  .desktop-app-popover { width: 100%; max-height: calc(100vh - 24px); padding: 16px; border-radius: 18px; }
  .desktop-app-launch-toast { top: 72px; left: 50%; max-width: calc(100vw - 32px); }
  .desktop-apps-heading { align-items: flex-start; }
  .desktop-apps-heading p:not(.desktop-apps-eyebrow) { font-size: 12px; }
  .desktop-apps-grid { grid-template-columns: 1fr; }
  .desktop-app-manager { grid-template-columns: 1fr; }
  .desktop-app-manager-title, .desktop-app-path-field, .desktop-app-manager > label:nth-of-type(4), .desktop-app-form-actions, .desktop-app-configurations, .desktop-app-config-list, .desktop-app-form-error { grid-column: auto; }
}

@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (max-width: 960px) and (max-height: 500px) {
  .clock-home {
    width: 100%;
    max-width: 720px;
    margin-inline: auto;
    gap: 12px;
    padding-bottom: calc(3.5rem + env(safe-area-inset-bottom, 24px));
    color: var(--home-mobile-text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC",
      "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  }

  .clock-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    overflow: visible;
    border: 0;
    background: transparent;
    box-shadow: none;
    padding: 0;
    text-align: left;
  }

  .time-panel {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    width: 100%;
    max-width: 100%;
    gap: 12px;
    text-align: left;
    box-sizing: border-box;
  }

  .clock-readout {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    padding: 16px 14px 14px;
    border: 1px solid var(--home-mobile-border);
    border-radius: 18px;
    background: var(--home-mobile-surface);
    -webkit-backdrop-filter: blur(20px) saturate(180%);
    backdrop-filter: blur(20px) saturate(180%);
    box-shadow: var(--home-mobile-reflect), var(--home-mobile-shadow);
    text-align: center;
  }

  .date-line {
    margin: 0 0 4px;
    color: var(--home-mobile-muted);
    font-size: 13px;
    line-height: 1.4;
  }

  .digital-time {
    color: var(--home-mobile-text);
    font-size: clamp(34px, 10vw, 46px);
    letter-spacing: -0.03em;
    font-variant-numeric: tabular-nums;
  }

  .quick-actions-dock {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    width: 100%;
    max-width: 100%;
    align-self: stretch;
    margin-top: 12px;
    margin-bottom: 2px;
    padding: 0;
    overflow: visible;
    box-sizing: border-box;
  }

  @media (max-width: 360px) {
    .quick-actions-dock {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
  }

  .quick-action-chip {
    display: inline-flex;
    align-items: center;
    justify-content: flex-start;
    width: 100%;
    min-width: 0;
    padding: 6px 5px;
    border-radius: 11px;
    box-sizing: border-box;
    gap: 5px;
  }

  .chip-icon-wrapper {
    width: 24px;
    height: 24px;
    border-radius: 7px;
    flex-shrink: 0;
  }

  .chip-label {
    font-size: 11px;
    font-weight: 700;
  }

  .chip-sub {
    font-size: 9px;
  }

  .home-modal-backdrop {
    align-items: flex-end;
    padding: 0;
  }

  .home-quick-dialog {
    max-width: 100%;
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
    padding: 18px 16px calc(18px + env(safe-area-inset-bottom, 16px));
    animation: sheet-slide-up 0.28s cubic-bezier(0.16, 1, 0.3, 1);
  }

  @keyframes sheet-slide-up {
    from { transform: translateY(100%); }
    to { transform: translateY(0); }
  }

  .home-widgets-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-top: 12px;
    width: 100%;
  }

  .home-weather-card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
    max-width: none;
    min-height: 126px;
    margin-top: 0;
    padding: 12px 10px;
    border: 1px solid var(--home-mobile-border);
    border-radius: 14px;
    background: var(--home-mobile-raised);
    -webkit-backdrop-filter: blur(16px) saturate(160%);
    backdrop-filter: blur(16px) saturate(160%);
    box-shadow: var(--home-mobile-reflect);
    touch-action: manipulation;
    transition: transform 0.16s ease, background-color 0.16s ease;
  }

  .home-weather-card:hover,
  .home-weather-card:active {
    border-color: rgba(13, 148, 136, 0.34);
    background: var(--home-mobile-pressed);
    box-shadow: var(--home-mobile-reflect);
    transform: scale(0.985);
  }

  .home-weather-card .weather-main {
    display: flex;
    align-items: center;
    gap: 6px;
    border-right: 0;
    padding-right: 0;
  }

  .home-weather-card .weather-icon {
    width: 26px;
    height: 26px;
    flex: 0 0 auto;
  }

  .home-weather-card .weather-temp {
    font-size: 19px;
    font-weight: 800;
  }

  .home-weather-card .weather-label {
    overflow: hidden;
    color: var(--home-mobile-soft);
    font-size: 12px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .home-weather-card .weather-location {
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    align-self: stretch;
    min-height: 24px;
    margin-left: 0;
    padding: 2px 7px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 700;
    background: rgba(13, 148, 136, 0.1);
    color: #0d9488;
  }

  .home-weather-card .weather-details {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;
    padding-top: 6px;
    border-top: 1px solid var(--home-mobile-border);
  }

  .home-weather-card .weather-details .detail-item:last-child {
    display: none;
  }

  .home-weather-card .detail-item {
    min-width: 0;
    text-align: left;
  }

  .home-weather-card .detail-item .detail-label {
    font-size: 10px;
    letter-spacing: 0;
    color: var(--home-mobile-muted);
  }

  .home-weather-card .detail-item .detail-val {
    overflow: hidden;
    color: var(--home-mobile-text);
    font-size: 11px;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .inspiration-card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    max-width: none;
    min-height: 126px;
    margin-top: 0;
    padding: 12px 10px;
    border: 1px solid var(--home-mobile-border);
    border-radius: 14px;
    background: var(--home-mobile-raised);
    -webkit-backdrop-filter: blur(16px) saturate(160%);
    backdrop-filter: blur(16px) saturate(160%);
    box-shadow: var(--home-mobile-reflect);
    transition: transform 0.16s ease;
  }

  .inspiration-card:hover,
  .inspiration-card:active {
    border-color: var(--home-mobile-border);
    box-shadow: var(--home-mobile-reflect);
    transform: scale(0.985);
  }

  .card-header {
    min-height: 24px;
    padding: 0 0 6px;
    border-bottom: 1px solid var(--home-mobile-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 4px;
    color: #0d9488;
  }

  .card-title {
    font-size: 11px;
    font-weight: 700;
    color: var(--home-mobile-text);
  }

  .refresh-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    flex: 0 0 28px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--home-mobile-muted);
    opacity: 1;
    pointer-events: auto;
    touch-action: manipulation;
    cursor: pointer;
    transition: all 0.16s ease;
  }

  .refresh-button:active {
    background: var(--home-mobile-pressed);
    color: #0d9488;
    transform: rotate(45deg);
  }

  .card-body {
    padding: 6px 0 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    flex: 1;
  }

  .quote-content {
    color: var(--home-mobile-soft);
    font-size: 11px;
    line-height: 1.45;
    text-shadow: none;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .quote-meta {
    margin-top: 6px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }

  .quote-tag {
    font-size: 9px;
    padding: 1px 5px;
    border-radius: 4px;
    background: rgba(13, 148, 136, 0.1);
    color: #0d9488;
    font-weight: 700;
  }

  .quote-author {
    font-size: 10px;
    color: var(--home-mobile-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 75px;
  }

  .clock-left-panel {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 14px 12px;
    border: 1px solid var(--home-mobile-border);
    border-radius: 18px;
    background: var(--home-mobile-surface);
    -webkit-backdrop-filter: blur(20px) saturate(180%);
    backdrop-filter: blur(20px) saturate(180%);
    box-shadow: var(--home-mobile-reflect), var(--home-mobile-shadow);
  }

  .work-dashboard-card {
    max-width: 100%;
    min-height: auto;
    padding: 14px 14px;
    border-radius: 14px;
  }

  .work-time-number {
    font-size: clamp(30px, 8vw, 34px);
  }

  .home-tenure-card {
    width: 100%;
    max-width: none;
    min-height: auto;
    justify-content: center;
    margin-top: 0;
    padding: 10px 12px;
    border: 1px solid var(--home-mobile-border);
    border-radius: 12px;
    background: var(--home-mobile-raised);
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
    box-shadow: var(--home-mobile-reflect);
    transform: none;
    cursor: pointer;
    touch-action: manipulation;
    transition: transform 0.16s ease, background-color 0.16s ease;
  }

  .home-tenure-card:hover,
  .home-tenure-card:active {
    border-color: rgba(13, 148, 136, 0.34);
    background: var(--home-mobile-pressed);
    box-shadow: var(--home-mobile-reflect);
    transform: scale(0.985);
  }

  .tenure-display-area {
    gap: 4px;
  }

  .tenure-display-content {
    gap: 8px;
  }

  .tenure-item-row {
    min-height: 28px;
  }

  .tenure-item-label,
  .tenure-placeholder-inline {
    font-size: 11px;
  }

  .tenure-edit-btn-inline,
  .tenure-action-btn {
    display: inline-flex;
    width: 44px;
    height: 44px;
    flex: 0 0 44px;
    border-radius: 10px;
    opacity: 1;
    touch-action: manipulation;
  }

  .events-edit-form {
    gap: 8px;
  }

  .event-edit-group {
    display: grid;
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
    gap: 8px;
    margin-bottom: 0;
  }

  .event-edit-field {
    display: grid;
    min-width: 0;
    gap: 4px;
  }

  .event-edit-label {
    display: block;
    color: var(--home-mobile-muted);
    font-size: 11px;
    font-weight: 700;
    line-height: 1.35;
    text-align: left;
  }

  .tenure-title-input-mini,
  .tenure-date-input-mini {
    width: 100%;
    height: 44px;
    min-width: 0;
    padding: 0 8px;
    border-color: var(--home-mobile-border);
    border-radius: 10px;
    color: var(--home-mobile-text);
    background: var(--home-mobile-surface);
    font-size: 16px;
  }

  .tenure-title-input-mini:focus-visible,
  .tenure-date-input-mini:focus-visible {
    border-color: #0d9488;
    outline: 2px solid rgba(13, 148, 136, 0.24);
    outline-offset: 1px;
  }

  .tenure-edit-actions {
    align-items: flex-start;
    gap: 8px;
  }

  .tenure-action-btns {
    gap: 8px;
  }

  .tenure-error-msg-mini {
    max-width: none;
    color: #dc2626;
    font-size: 12px;
    line-height: 1.4;
    white-space: normal;
  }

  .calendar-panel {
    align-content: start;
    gap: 9px;
    border: 1px solid var(--home-mobile-border);
    border-radius: 18px;
    background: var(--home-mobile-surface);
    -webkit-backdrop-filter: blur(20px) saturate(180%);
    backdrop-filter: blur(20px) saturate(180%);
    box-shadow: var(--home-mobile-reflect), var(--home-mobile-shadow);
    padding: 14px 12px;
    overflow: hidden;
    touch-action: pan-y;
  }

  .calendar-header h2 {
    color: var(--home-mobile-text);
    font-size: 20px;
  }

  .calendar-eyebrow,
  .calendar-weekdays,
  .calendar-holiday-legend {
    color: var(--home-mobile-muted);
  }

  .calendar-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .calendar-actions {
    gap: 6px;
  }

  .calendar-nav-button,
  .holiday-edit-button,
  .holiday-delete-button {
    width: 42px;
    height: 42px;
    border-radius: 12px;
    touch-action: manipulation;
    transition: transform 0.16s ease, background-color 0.16s ease;
  }

  .calendar-nav-button:focus-visible,
  .holiday-edit-button:focus-visible,
  .holiday-delete-button:focus-visible,
  .holiday-cancel-button:focus-visible {
    outline: 2px solid rgba(13, 148, 136, 0.72);
    outline-offset: 2px;
  }

  .calendar-nav-button:active,
  .holiday-edit-button:active,
  .holiday-delete-button:active,
  .tenure-edit-btn-inline:active,
  .tenure-action-btn:active,
  .desktop-app-dock-trigger:active {
    background: var(--home-mobile-pressed);
    transform: scale(0.92);
    opacity: 0.9;
  }

  .holiday-countdown-strip {
    min-height: 38px;
    margin: 0;
    padding: 6px 10px;
    animation: none;
    line-height: 1.4;
  }

  .holiday-countdown-strip + .month-holidays-wrapper {
    margin-top: -3px;
  }

  .calendar-weekdays {
    gap: 4px;
    font-size: 11px;
  }

  .calendar-grid {
    gap: 4px;
    user-select: none;
    -webkit-user-select: none;
    will-change: transform;
  }

  .calendar-day {
    min-height: 48px;
    border-radius: 10px;
    transition: transform 0.12s ease;
  }

  .calendar-solar {
    font-size: 14px;
  }

  .calendar-lunar {
    max-width: 100%;
    overflow: hidden;
    font-size: 10px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .calendar-day > .calendar-holiday-badge,
  .calendar-day > .calendar-workday-badge {
    top: 3px;
    right: 3px;
    transform: none;
  }

  .calendar-holiday-legend {
    min-height: 30px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 0 4px;
    box-sizing: border-box;
  }

  .pixel-pet-yard {
    position: relative;
    inset: auto;
    width: 100%;
    height: 96px;
    margin: 0;
    overflow: hidden;
    border: 1px solid var(--home-mobile-border);
    border-radius: 18px;
    background: var(--home-mobile-surface);
    box-shadow: var(--home-mobile-shadow);
  }

  .status-strip,
  .clock-home .status-strip {
    display: flex;
    flex-direction: column;
    width: 100%;
    gap: 8px;
  }

  .status-leading-group {
    width: 100%;
  }

  .status-idle-pill {
    width: 100%;
    height: 38px;
    justify-content: center;
    box-sizing: border-box;
    font-size: 13px;
    border-color: var(--home-mobile-border);
    background: var(--home-mobile-surface);
    color: var(--home-mobile-soft);
  }

  .desktop-app-dock {
    width: 100%;
    min-width: 0;
    margin-left: 0;
  }

  .desktop-app-dock-trigger {
    width: 100%;
    height: 38px;
    justify-content: center;
    box-sizing: border-box;
    font-size: 13px;
  }

  .desktop-app-inline-panel {
    margin-right: 8px;
  }

  .desktop-app-inline-item,
  .desktop-app-inline-manage,
  .desktop-app-dock-trigger {
    min-height: 44px;
    touch-action: manipulation;
  }

  .desktop-app-manager-backdrop {
    padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right))
      max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  }

  .desktop-app-popover {
    max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
    border-radius: 18px;
  }

  .holiday-settings-backdrop {
    align-items: end;
    padding: env(safe-area-inset-top) 0 0;
  }

  .holiday-settings-dialog {
    width: 100%;
    max-height: calc(100vh - env(safe-area-inset-top));
    max-height: calc(100dvh - env(safe-area-inset-top));
    gap: 16px;
    overflow-y: auto;
    border-right: 0;
    border-bottom: 0;
    border-left: 0;
    border-radius: 24px 24px 0 0;
    padding: 20px max(16px, env(safe-area-inset-right))
      calc(18px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  }

  .holiday-settings-header {
    align-items: center;
  }

  .holiday-settings-header h2 {
    font-size: 20px;
  }

  .holiday-settings-form {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  .holiday-name-field,
  .holiday-form-actions {
    grid-column: auto;
  }

  .holiday-settings-form .input,
  .holiday-settings-form .select,
  .holiday-save-button,
  .holiday-cancel-button {
    min-height: 44px;
    font-size: 16px;
  }

  .holiday-form-actions {
    justify-content: stretch;
    gap: 8px;
  }

  .holiday-save-button {
    flex: 1 1 auto;
  }

  .holiday-cancel-button {
    width: 44px;
    height: 44px;
    flex: 0 0 44px;
  }

  .holiday-settings-list {
    overflow: visible;
  }

  .holiday-settings-items {
    max-height: none;
    overflow: visible;
  }

  .holiday-settings-item {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    min-height: 64px;
  }

  .holiday-item-summary {
    align-items: flex-start;
    flex-direction: column;
    gap: 3px;
  }

  .holiday-settings-type {
    justify-self: end;
  }

  .holiday-item-actions {
    grid-column: 1 / -1;
    justify-content: flex-end;
    gap: 8px;
  }

  .clock-home .btn-sm {
    min-height: 44px;
  }

  .clock-home button {
    touch-action: manipulation;
  }
}

@media (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (max-width: 960px) and (max-height: 500px) {
  .holiday-settings-backdrop {
    align-items: center;
    padding: max(10px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right))
      max(10px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  }

  .holiday-settings-dialog {
    width: min(680px, 100%);
    max-height: calc(100dvh - 20px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
    border: 1px solid var(--home-mobile-border);
    border-radius: 20px;
  }
}

@media (max-width: 359.98px) {
  .clock-readout,
  .clock-left-panel,
  .calendar-panel {
    padding-right: 12px;
    padding-left: 12px;
  }

  .digital-time {
    font-size: 40px;
  }

  .clock-left-panel {
    grid-template-columns: minmax(0, 1fr);
  }

  .clock-face {
    width: 104px;
    height: 104px;
  }

  .home-widgets-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .calendar-header {
    align-items: flex-start;
    flex-direction: column;
  }

  .calendar-actions {
    width: 100%;
    justify-content: space-between;
  }

  .calendar-day {
    min-height: 44px;
  }

  .status-strip,
  .clock-home .status-strip {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .holiday-countdown-strip,
  .desktop-app-launching,
  .desktop-apps-spinner,
  .loading-spinner-micro-mini {
    animation: none !important;
  }

  .home-weather-card,
  .inspiration-card,
  .refresh-icon,
  .desktop-app-dock-chevron,
  .desktop-app-inline-panel {
    transition: none !important;
  }
}
/* 移动端：光泽留给概览，正文保持稳定的实色阅读面。 */
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .clock-home { --home-mobile-surface: var(--mobile-surface); --home-mobile-raised: var(--mobile-surface-soft); --home-mobile-muted: var(--mobile-muted); }
  .clock-left-panel, .clock-readout, .calendar-panel {
    border-color: var(--mobile-border);
    box-shadow: var(--mobile-card-shadow);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  .clock-readout {
    background: radial-gradient(ellipse at 100% 0, var(--mobile-glow-blue), transparent 65%), var(--home-mobile-surface);
  }
  .work-dashboard-card {
    background: radial-gradient(ellipse at 100% 0, var(--mobile-glow-teal), transparent 70%), var(--home-mobile-surface);
    border-color: var(--mobile-border);
  }
  .quick-action-chip { min-height: 52px; padding: 8px; gap: 8px; background: var(--home-mobile-raised); border-color: var(--mobile-border); }
  .chip-label { font-size: 14px; line-height: 1.4; }
  .chip-sub { font-size: 12px; line-height: 1.4; color: var(--home-mobile-muted); }
  .chip-icon-wrapper { width: 30px; height: 30px; border-radius: 9px; }
  .home-weather-card, .inspiration-card, .home-tenure-card { -webkit-backdrop-filter: none; backdrop-filter: none; }
  .home-weather-card .weather-location, .quote-tag { color: var(--mobile-accent); }
  .home-weather-card .detail-item .detail-label, .home-weather-card .detail-item .detail-val,
  .quote-tag, .quote-author, .card-title { font-size: 12px; }
  .quote-content { font-size: 14px; line-height: 1.65; -webkit-line-clamp: 4; }
  .quote-author { max-width: 100%; }
  .quote-meta { flex-wrap: wrap; }
  .refresh-button { width: 44px; height: 44px; flex-basis: 44px; }
  .inspiration-card:hover, .inspiration-card:active { transform: none; }
  .work-config-btn { min-height: 44px; }
  .home-quick-dialog { max-height: calc(100dvh - 20px - env(safe-area-inset-top)); overflow-y: auto; }
  .clock-home .status-strip { display: grid; grid-template-columns: minmax(0, 1fr); }
  .desktop-app-dock { width: 100%; max-width: 100%; flex-wrap: wrap; gap: 8px; }
  .desktop-app-dock-trigger { flex: 0 0 100%; }
  .desktop-app-inline-panel { margin: 0; transform: none; }
  .desktop-app-inline-panel:not(.is-open) { display: none; }
  .desktop-app-inline-panel.is-open { flex: 0 0 100%; order: 1; }
}
@media (max-width: 480px) {
  .quick-actions-dock { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
}
@media (max-width: 359.98px) {
  .home-widgets-row { grid-template-columns: minmax(0, 1fr); }
  .home-weather-card, .inspiration-card { min-height: 0; }
}

/* 常规桌面主页：按可用宽度分配工时、时钟与日历，待机模式保留原布局。 */
@media (min-width: 1181px) {
  .app-shell:not(.is-home-standby) .clock-card {
    grid-template-columns: minmax(0, 1240px) clamp(340px, 24vw, 440px);
    justify-content: center;
    align-content: safe center;
    gap: clamp(20px, 1.7vw, 32px);
    padding: clamp(20px, 1.7vw, 32px);
    overflow-y: auto;
    scrollbar-gutter: stable;
  }
  .app-shell:not(.is-home-standby) .time-panel {
    grid-template-columns: clamp(250px, 17vw, 330px) minmax(0, 1fr);
    align-items: center;
    align-content: stretch;
    gap: clamp(20px, 1.7vw, 30px);
  }
  .app-shell:not(.is-home-standby) .clock-left-panel { gap: 16px; }
  .app-shell:not(.is-home-standby) .work-dashboard-card { padding: 18px; border-radius: 16px; }
  .app-shell:not(.is-home-standby) .work-countdown-hero { margin-block: 14px 18px; }
  .app-shell:not(.is-home-standby) .work-time-number { font-size: 42px; }
  .app-shell:not(.is-home-standby) .work-earnings-amount { display: flex; flex-wrap: wrap; align-items: baseline; }
  .app-shell:not(.is-home-standby) .work-earnings-fraction { font-size: 0.65em; }
  .app-shell:not(.is-home-standby) .home-tenure-card { width: 100%; max-width: none; padding: 14px 12px; box-sizing: border-box; }
  .app-shell:not(.is-home-standby) .tenure-item-label { font-size: 12px; }
  .app-shell:not(.is-home-standby) .tenure-value-inline { font-size: 13px; }
  .app-shell:not(.is-home-standby) .clock-readout { justify-content: flex-start; }
  .app-shell:not(.is-home-standby) .date-line { margin-bottom: 12px; font-size: clamp(15px, 1vw, 18px); }
  .app-shell:not(.is-home-standby) .digital-time { font-size: clamp(48px, 4.6vw, 96px); line-height: 1.1; }
  .app-shell:not(.is-home-standby) .quick-actions-dock { grid-template-columns: repeat(2, minmax(0, 1fr)); margin: 24px 0 0; gap: 12px; }
  .app-shell:not(.is-home-standby) .quick-action-chip { min-height: 64px; gap: 10px; padding: 12px; }
  .app-shell:not(.is-home-standby) .chip-icon-wrapper { width: 32px; height: 32px; flex: 0 0 32px; border-radius: 10px; }
  .app-shell:not(.is-home-standby) .chip-label { font-size: 14px; line-height: 1.5; }
  .app-shell:not(.is-home-standby) .chip-sub { font-size: 12px; line-height: 1.5; }
  .app-shell:not(.is-home-standby) .home-widgets-row { display: grid; grid-template-columns: minmax(0, 1fr); align-items: stretch; gap: 16px; margin-top: 24px; }
  .app-shell:not(.is-home-standby) .home-weather-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-content: center;
    gap: 16px 10px;
    width: 100%;
    max-width: none;
    min-height: 140px;
    margin: 0;
    padding: 16px;
    border-radius: 14px;
  }
  .app-shell:not(.is-home-standby) .home-weather-card .weather-main { min-width: 0; flex-wrap: wrap; gap: 6px; border: 0; padding: 0; }
  .app-shell:not(.is-home-standby) .home-weather-card .weather-temp { font-size: 26px; }
  .app-shell:not(.is-home-standby) .home-weather-card .weather-icon { width: 28px; height: 28px; }
  .app-shell:not(.is-home-standby) .home-weather-card .weather-label { font-size: 13px; }
  .app-shell:not(.is-home-standby) .home-weather-card .weather-location { grid-column: 2; grid-row: 1; align-self: start; margin: 0; padding: 5px 8px; }
  .app-shell:not(.is-home-standby) .home-weather-card .weather-details { display: grid; grid-column: 1 / -1; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; width: 100%; overflow: visible; }
  .app-shell:not(.is-home-standby) .home-weather-card .weather-details .detail-item { display: flex; min-width: 0; gap: 4px; }
  .app-shell:not(.is-home-standby) .home-weather-card .detail-item .detail-label { font-size: 12px; color: var(--home-mobile-soft); }
  .app-shell:not(.is-home-standby) .home-weather-card .detail-item .detail-val { font-size: 13px; line-height: 1.5; white-space: normal; }
  .app-shell:not(.is-home-standby) .inspiration-card { display: flex; flex-direction: column; max-width: none; min-height: 140px; margin: 0; border-radius: 14px; }
  .app-shell:not(.is-home-standby) .inspiration-card .card-header { padding: 14px 16px 8px; }
  .app-shell:not(.is-home-standby) .inspiration-card .card-title { font-size: 12px; }
  .app-shell:not(.is-home-standby) .inspiration-card .card-body { flex: 1; justify-content: space-between; gap: 12px; padding: 4px 16px 16px; }
  .app-shell:not(.is-home-standby) .inspiration-card .quote-content { max-width: 65ch; font-size: 14px; line-height: 1.65; }
  .app-shell:not(.is-home-standby) .inspiration-card .quote-tag { font-size: 11px; }
  .app-shell:not(.is-home-standby) .inspiration-card .quote-author { font-size: 12px; }
  .app-shell:not(.is-home-standby) .calendar-panel { align-content: start; gap: 16px; padding-left: clamp(20px, 1.7vw, 28px); }
  .app-shell:not(.is-home-standby) .calendar-header h2 { font-size: 28px; }
  .app-shell:not(.is-home-standby) .calendar-nav-button { width: 36px; height: 36px; }
  .app-shell:not(.is-home-standby) .calendar-weekdays,
  .app-shell:not(.is-home-standby) .calendar-grid { gap: 8px; }
  .app-shell:not(.is-home-standby) .calendar-day { min-height: clamp(44px, 5.3vh, 58px); border-radius: 10px; }
  .app-shell:not(.is-home-standby) .calendar-solar { font-size: 16px; }
  .app-shell:not(.is-home-standby) .calendar-lunar { font-size: 12px; }
}

@media (min-width: 1680px) {
  .app-shell:not(.is-home-standby) .quick-actions-dock { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .app-shell:not(.is-home-standby) .home-widgets-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (min-width: 1181px) and (max-width: 1679px) and (max-height: 850px) {
  .app-shell:not(.is-home-standby) .clock-card { padding: 18px; }
  .app-shell:not(.is-home-standby) .clock-left-panel { gap: 12px; }
  .app-shell:not(.is-home-standby) .work-dashboard-card { padding: 14px; }
  .app-shell:not(.is-home-standby) .work-countdown-hero { margin-block: 10px 14px; }
  .app-shell:not(.is-home-standby) .work-time-number { font-size: 38px; }
  .app-shell:not(.is-home-standby) .work-earnings-section { padding: 10px; }
  .app-shell:not(.is-home-standby) .home-tenure-card { padding-block: 10px; }
  .app-shell:not(.is-home-standby) .date-line { margin-bottom: 8px; font-size: 15px; }
  .app-shell:not(.is-home-standby) .digital-time { font-size: clamp(48px, 4vw, 64px); }
  .app-shell:not(.is-home-standby) .quick-actions-dock { margin-top: 16px; gap: 10px; }
  .app-shell:not(.is-home-standby) .quick-action-chip { min-height: 54px; gap: 8px; padding: 10px; }
  .app-shell:not(.is-home-standby) .home-widgets-row { margin-top: 16px; gap: 12px; }
  .app-shell:not(.is-home-standby) .home-weather-card { min-height: 104px; gap: 10px; padding: 12px; }
  .app-shell:not(.is-home-standby) .inspiration-card { min-height: 104px; }
  .app-shell:not(.is-home-standby) .inspiration-card .card-header { padding: 10px 12px 6px; }
  .app-shell:not(.is-home-standby) .inspiration-card .card-body { gap: 8px; padding: 2px 12px 12px; }
  .app-shell:not(.is-home-standby) .calendar-panel { gap: 10px; }
}

@media (min-width: 961px) and (max-width: 1180px) {
  .app-shell:not(.is-home-standby) .clock-card { align-content: start; overflow-y: auto; }
}

/* 工时与收入：手机卡片和可独立滚动的设置面板。 */
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .work-dashboard-card { padding: 16px 14px; }
  .work-phase-label,
  .work-config-btn,
  .skip-ot-btn,
  .work-countdown-label,
  .work-progress-meta,
  .work-ot-status { font-size: 13px; }
  .work-config-btn,
  .skip-ot-btn { min-width: 44px; min-height: 44px; padding-inline: 10px; }
  .work-time-range-hint { padding-top: 4px; }
  .work-countdown-hero { margin-block: 12px 16px; }
  .work-countdown-value { column-gap: 8px; }
  .work-time-number { font-size: clamp(34px, 9vw, 38px); }
  .work-time-part.is-minutes .work-time-number { font-size: clamp(44px, 12vw, 50px); }
  .work-time-part:only-child .work-time-number { font-size: clamp(48px, 13vw, 56px); }
  .work-time-unit { font-size: 13px; }
  .work-earnings-section { padding: 14px 12px; }
  .work-earnings-heading { font-size: 13px; }
  .work-earnings-amount {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    margin-block: 8px 12px;
    font-size: clamp(26px, 7.5vw, 34px);
    line-height: 1.25;
    letter-spacing: -0.025em;
  }
  .work-earnings-currency { font-size: 0.55em; }
  .work-earnings-fraction { font-size: 0.58em; letter-spacing: 0; }
  .work-earnings-breakdown { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; font-size: 12px; }
  .work-earnings-breakdown > span { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .work-earnings-breakdown strong { color: var(--work-text); font-size: 14px; font-weight: 600; line-height: 1.5; }
  .work-earnings-section.has-large-amount .work-earnings-breakdown { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .work-earnings-section.has-large-amount .work-earnings-breakdown > span { flex-direction: row; align-items: baseline; justify-content: space-between; gap: 8px; }
  .work-earnings-breakdown strong { white-space: nowrap; }
  .work-earnings-summary { margin-top: 12px; padding-top: 10px; font-size: 13px; }
  .work-earnings-summary strong { font-size: 14px; }
  .work-earnings-caption { margin-top: 8px; font-size: 12px; line-height: 1.65; }
  .work-ot-action-bar { gap: 8px; margin-top: 12px; padding-top: 10px; }
  .work-sync-state { font-size: 13px; }

  .home-modal-backdrop.work-schedule-backdrop {
    top: var(--mobile-visible-top, 0px);
    bottom: auto;
    height: var(--mobile-visible-height, 100dvh);
    align-items: flex-end;
    padding: max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) 0 max(8px, env(safe-area-inset-left));
    box-sizing: border-box;
  }
  .home-quick-dialog.work-schedule-dialog {
    width: 100%;
    max-width: 560px;
    height: min(100%, 820px);
    max-height: 100%;
    padding: 0;
    overflow: hidden;
    border-radius: 20px 20px 0 0;
    background: var(--work-dialog-action-surface);
    color: var(--work-dialog-text);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  .work-schedule-dialog > .quick-dialog-header {
    align-items: center;
    gap: 12px;
    margin: 0;
    padding: 14px 16px;
    border-bottom: 1px solid var(--work-dialog-line);
  }
  .work-schedule-dialog .quick-dialog-header > div { min-width: 0; }
  .work-schedule-dialog .quick-dialog-header h3 { margin-bottom: 4px; font-size: 18px; line-height: 1.4; color: var(--work-dialog-text); }
  .work-schedule-dialog .quick-dialog-header p { font-size: 12px; line-height: 1.6; color: var(--work-dialog-muted); }
  .work-schedule-dialog .quick-dialog-close { width: 44px; height: 44px; color: var(--work-dialog-muted); }
  .work-schedule-dialog .work-schedule-scroll {
    flex: 1;
    padding: 16px;
    scroll-padding-block: 16px;
    scrollbar-gutter: stable;
    -webkit-overflow-scrolling: touch;
  }
  .work-schedule-dialog .work-preferences-status { font-size: 13px; color: var(--work-dialog-muted); }
  .work-schedule-dialog .work-preferences-status.has-error { flex-direction: column; align-items: stretch; }
  .work-schedule-dialog .work-preferences-status.has-error button { align-self: flex-end; }
  .work-schedule-dialog .dialog-schedule-group { padding: 14px 12px; gap: 12px; border-radius: 14px; }
  .work-schedule-dialog .group-header-text { min-width: 0; gap: 4px; }
  .work-schedule-dialog .group-title { font-size: 14px; line-height: 1.5; }
  .work-schedule-dialog .group-desc,
  .work-schedule-dialog .work-schedule-hint,
  .work-schedule-dialog .work-schedule-notice,
  .work-schedule-dialog .work-field-error,
  .work-schedule-dialog .work-schedule-error { font-size: 12px; line-height: 1.65; }
  .work-schedule-dialog .group-desc,
  .work-schedule-dialog .weekday-section-title,
  .work-schedule-dialog .work-schedule-hint,
  .work-schedule-dialog .today-ot-desc-text { color: var(--work-dialog-muted); }
  .work-schedule-dialog .time-inputs-grid { gap: 12px 10px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .work-schedule-dialog .time-input-field { min-width: 0; gap: 6px; }
  .work-schedule-dialog .field-label { font-size: 13px; line-height: 1.5; }
  .work-schedule-dialog .work-field-unit { font-size: 12px; font-weight: 500; white-space: nowrap; }
  .work-schedule-dialog .quick-time-picker { display: block; width: 100%; min-width: 0; height: 46px; padding-inline: 10px; font-size: 16px; box-sizing: border-box; }
  .work-schedule-dialog input[type="time"]::-webkit-date-and-time-value { min-width: 0; text-align: left; }
  .work-schedule-dialog input[type="time"]::-webkit-calendar-picker-indicator { margin: 0; padding: 2px; }
  .work-schedule-dialog .overtime-switch-label { display: flex; align-items: center; justify-content: center; width: 44px; min-width: 44px; height: 44px; }
  .work-schedule-dialog .schedule-switch-slider { position: relative; width: 38px; height: 22px; }
  .work-schedule-dialog .weekday-section-title { font-size: 12px; line-height: 1.65; }
  .work-schedule-dialog .weekday-chips-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .work-schedule-dialog .weekday-chip { min-width: 44px; min-height: 44px; padding: 8px 4px; border-radius: 10px; font-size: 13px; white-space: nowrap; }
  .work-schedule-dialog .today-ot-control-card { flex-direction: column; align-items: stretch; gap: 12px; padding: 12px; }
  .work-schedule-dialog .today-ot-main-title { font-size: 13px; line-height: 1.5; }
  .work-schedule-dialog .today-ot-desc-text { font-size: 12px; line-height: 1.65; }
  .work-schedule-dialog .btn-today-ot-toggle { justify-content: center; width: 100%; min-height: 44px; padding: 8px; font-size: 13px; }
  .work-schedule-dialog .quick-dialog-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    padding: 12px 16px max(12px, env(safe-area-inset-bottom));
    border-top-color: var(--work-dialog-line);
  }
  .work-schedule-dialog .quick-dialog-actions button { justify-content: center; min-width: 0; min-height: 46px; padding: 10px; font-size: 14px; line-height: 1.5; }
  .work-schedule-dialog .btn-secondary { min-height: 44px; color: var(--work-dialog-muted); background: var(--work-dialog-action-surface); border-color: var(--work-dialog-line); box-shadow: none; }
  .work-schedule-dialog button { touch-action: manipulation; }
  .work-schedule-dialog.is-short-viewport > .quick-dialog-header { padding: 6px 12px; }
  .work-schedule-dialog.is-short-viewport .quick-dialog-header h3 { margin: 0; font-size: 16px; }
  .work-schedule-dialog.is-short-viewport .quick-dialog-header p { display: none; }
  .work-schedule-dialog.is-short-viewport .quick-dialog-actions { padding: 8px 12px max(8px, env(safe-area-inset-bottom)); }
  .work-schedule-dialog.is-short-viewport .work-schedule-scroll { padding-block: 12px; }
}

@media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .home-quick-dialog.work-schedule-dialog { max-width: 760px; border-radius: 16px 16px 0 0; }
  .work-schedule-dialog > .quick-dialog-header { padding-block: 8px; }
  .work-schedule-dialog .quick-dialog-header h3 { margin-bottom: 2px; font-size: 16px; }
  .work-schedule-dialog .quick-dialog-actions { padding-block: 8px; }
  .work-schedule-dialog .work-schedule-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
  .work-schedule-dialog .overtime-group { grid-column: 1 / -1; }
  .work-schedule-dialog .weekday-chips-grid { grid-template-columns: repeat(7, minmax(0, 1fr)); }
  .work-schedule-dialog .overtime-subpanel .time-inputs-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}

/* ==================== 路线 A：iOS Liquid Glass（透明玻璃）主页移动端重构 ==================== */
@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .clock-home {
    --home-glass-hero-bg: rgba(255, 255, 255, 0.24);
    --home-glass-card-bg: rgba(255, 255, 255, 0.3);
    --home-glass-read-bg: rgba(255, 255, 255, 0.36);
    --home-glass-inlay-bg: rgba(255, 255, 255, 0.24);
    --home-glass-border: rgba(255, 255, 255, 0.74);
    --home-glass-border-subtle: rgba(148, 163, 184, 0.24);
    --home-glass-shadow:
      0 14px 34px -14px rgba(15, 23, 42, 0.14),
      inset 0 1.5px 0 rgba(255, 255, 255, 0.94),
      inset 0 -1px 0 rgba(15, 23, 42, 0.05);
    --home-glass-pressed: rgba(240, 253, 250, 0.72);
    gap: 14px;
  }

  :global(html.dark .app-shell .clock-home) {
    --home-glass-hero-bg: rgba(11, 20, 38, 0.38);
    --home-glass-card-bg: rgba(13, 24, 42, 0.44);
    --home-glass-read-bg: rgba(12, 22, 39, 0.5);
    --home-glass-inlay-bg: rgba(255, 255, 255, 0.06);
    --home-glass-border: rgba(255, 255, 255, 0.18);
    --home-glass-border-subtle: rgba(255, 255, 255, 0.12);
    --home-glass-shadow:
      0 18px 40px -16px rgba(0, 0, 0, 0.62),
      inset 0 1px 0 rgba(255, 255, 255, 0.22),
      inset 0 -1px 0 rgba(0, 0, 0, 0.34);
    --home-glass-pressed: rgba(19, 78, 74, 0.54);
  }

  :global(.app-shell.is-home-shell:not(.is-home-standby) .clock-home .clock-card),
  :global(html.dark .app-shell.is-home-shell:not(.is-home-standby) .clock-home .clock-card) {
    gap: 14px;
    border: 0;
    background: transparent;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    box-shadow: none;
  }

  /* 1. 移动端信息顺序重构：首屏优先展示「玻璃时钟 + 2×2 快捷磁贴 + 天气/金句」，向下即工时与日历 */
  .time-panel {
    gap: 14px;
  }

  .clock-readout {
    order: 1;
  }

  .clock-left-panel {
    order: 2;
  }

  .clock-left-panel,
  .clock-readout {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  /* 2. 顶部大时钟 Hero Liquid Glass 主卡 */
  .clock-hero-surface {
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    padding: 24px 14px 22px;
    border: 1px solid var(--home-glass-border);
    border-radius: 24px;
    background: var(--home-glass-hero-bg);
    -webkit-backdrop-filter: blur(26px) saturate(195%);
    backdrop-filter: blur(26px) saturate(195%);
    box-shadow: var(--home-glass-shadow);
    text-align: center;
    box-sizing: border-box;
  }

  .clock-hero-surface::before {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(128deg, rgba(255, 255, 255, 0.46) 0%, rgba(255, 255, 255, 0.08) 38%, transparent 62%);
    pointer-events: none;
  }

  :global(html.dark .clock-home .clock-hero-surface::before) {
    background: linear-gradient(128deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.03) 38%, transparent 62%);
  }

  .clock-hero-surface > * {
    position: relative;
    z-index: 1;
  }

  .clock-hero-surface .date-line {
    margin: 0 0 8px;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--mobile-muted);
  }

  .clock-hero-surface .digital-time {
    margin: 0;
    font-size: clamp(48px, 15.8vw, 72px);
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 1.02;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    text-shadow: 0 2px 14px rgba(15, 23, 42, 0.08);
  }

  :global(html.dark .clock-home .clock-hero-surface .digital-time) {
    text-shadow: 0 4px 18px rgba(0, 0, 0, 0.35);
  }

  /* 3. 2×2 Liquid Glass 快捷磁贴网格 */
  .quick-actions-dock {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin: 0;
  }

  .quick-action-chip {
    min-height: 60px;
    padding: 10px 12px;
    gap: 10px;
    border: 1px solid var(--home-glass-border);
    border-radius: 18px;
    background: var(--home-glass-card-bg);
    -webkit-backdrop-filter: blur(20px) saturate(180%);
    backdrop-filter: blur(20px) saturate(180%);
    box-shadow: var(--home-glass-shadow);
    touch-action: manipulation;
    transition: transform 140ms ease, background-color 140ms ease;
  }

  .quick-action-chip:active {
    transform: scale(0.965);
    background: var(--home-glass-pressed);
  }

  .chip-icon-wrapper {
    width: 36px;
    height: 36px;
    border-radius: 11px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.55);
  }

  :global(html.dark .clock-home .chip-icon-wrapper) {
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2);
  }

  .chip-label {
    font-size: 14px;
    font-weight: 700;
    line-height: 1.3;
    color: var(--mobile-text);
  }

  .chip-sub {
    font-size: 12px;
    line-height: 1.35;
    color: var(--mobile-muted);
  }

  /* 4. 天气 & 每日金句双列 Liquid Glass Small Widgets */
  .home-widgets-row {
    gap: 10px;
    margin-top: 0;
    align-items: stretch;
  }

  .home-weather-card,
  .inspiration-card {
    border: 1px solid var(--home-glass-border);
    border-radius: 20px;
    background: var(--home-glass-card-bg);
    -webkit-backdrop-filter: blur(20px) saturate(180%);
    backdrop-filter: blur(20px) saturate(180%);
    box-shadow: var(--home-glass-shadow);
    padding: 13px 12px;
  }

  .home-weather-card:active {
    transform: scale(0.975);
    background: var(--home-glass-pressed);
  }

  .home-weather-card .weather-location {
    min-height: 28px;
    padding: 4px 9px;
    border-radius: 999px;
    font-size: 12px;
    border: 1px solid rgba(15, 118, 110, 0.16);
    background: rgba(15, 118, 110, 0.1);
  }

  :global(html.dark .clock-home .home-weather-card .weather-location) {
    border-color: rgba(94, 234, 212, 0.28);
    background: rgba(15, 23, 42, 0.42);
    color: #5eead4;
  }

  .home-weather-card .weather-details,
  .inspiration-card .card-header {
    border-color: var(--home-glass-border-subtle);
  }

  .home-weather-card .weather-details {
    gap: 8px;
    padding-top: 8px;
  }

  .home-weather-card .detail-item .detail-label {
    font-size: 11px;
  }

  .home-weather-card .detail-item .detail-val {
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
  }

  .inspiration-card .refresh-button {
    width: 36px;
    height: 36px;
    flex: 0 0 36px;
    border-radius: 10px;
    border: 1px solid var(--home-glass-border-subtle);
    background: var(--home-glass-inlay-bg);
    position: relative;
  }

  .inspiration-card .refresh-button::before {
    content: "";
    position: absolute;
    inset: -4px;
  }

  .inspiration-card .quote-content {
    font-size: 14px;
    line-height: 1.55;
  }

  /* 5. 工时卡 & 时长卡：高对比柔光玻璃读数板 */
  .work-dashboard-card {
    border: 1px solid var(--home-glass-border);
    border-radius: 20px;
    background: var(--home-glass-read-bg);
    -webkit-backdrop-filter: blur(22px) saturate(185%);
    backdrop-filter: blur(22px) saturate(185%);
    box-shadow: var(--home-glass-shadow);
  }

  .work-dashboard-card::before,
  .work-dashboard-card::after,
  .work-countdown-hero::before {
    display: none;
  }

  .work-countdown-hero,
  .work-earnings-section {
    background: var(--home-glass-inlay-bg);
    border: 1px solid var(--home-glass-border-subtle);
    border-radius: 14px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45);
  }

  :global(html.dark .clock-home .work-countdown-hero),
  :global(html.dark .clock-home .work-earnings-section) {
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  }

  .work-countdown-hero {
    padding: 10px 12px;
  }

  .work-config-btn,
  .skip-ot-btn {
    border-radius: 11px;
    background: var(--home-glass-inlay-bg);
    border-color: var(--home-glass-border-subtle);
  }

  .home-tenure-card {
    border: 1px solid var(--home-glass-border);
    border-radius: 18px;
    background: var(--home-glass-card-bg);
    -webkit-backdrop-filter: blur(18px) saturate(175%);
    backdrop-filter: blur(18px) saturate(175%);
    box-shadow: var(--home-glass-shadow);
    padding: 12px 14px;
  }

  .tenure-item-label,
  .tenure-placeholder-inline {
    font-size: 12px;
  }

  .tenure-title-input-mini,
  .tenure-date-input-mini {
    color-scheme: light;
    border-color: var(--home-glass-border-subtle);
    background: var(--home-glass-inlay-bg);
  }

  :global(html.dark .clock-home .tenure-title-input-mini),
  :global(html.dark .clock-home .tenure-date-input-mini) {
    color-scheme: dark;
  }

  .work-progress-track {
    height: 10px;
    border-radius: 999px;
  }

  :global(html.dark .app-shell .clock-home .clock-hero-surface),
  :global(html.dark .app-shell .clock-home .pixel-pet-yard) {
    border-color: var(--home-glass-border);
    background: var(--home-glass-hero-bg);
    box-shadow: var(--home-glass-shadow);
    -webkit-backdrop-filter: blur(22px) saturate(135%);
    backdrop-filter: blur(22px) saturate(135%);
  }

  :global(html.dark .app-shell .clock-home .quick-action-chip),
  :global(html.dark .app-shell .clock-home .home-weather-card),
  :global(html.dark .app-shell .clock-home .inspiration-card),
  :global(html.dark .app-shell .clock-home .home-tenure-card) {
    border-color: var(--home-glass-border);
    background: var(--home-glass-card-bg);
    box-shadow: var(--home-glass-shadow);
    -webkit-backdrop-filter: blur(22px) saturate(135%);
    backdrop-filter: blur(22px) saturate(135%);
  }

  :global(html.dark .app-shell .clock-home .inspiration-card:hover),
  :global(html.dark .app-shell .clock-home .home-weather-card:hover) {
    border-color: var(--home-glass-border);
    background: var(--home-glass-card-bg);
    box-shadow: var(--home-glass-shadow);
  }

  :global(html.dark .app-shell .clock-home .inspiration-card:active),
  :global(html.dark .app-shell .clock-home .home-weather-card:active) {
    background: var(--home-glass-pressed);
  }

  :global(html.dark .app-shell .clock-home .work-dashboard-card),
  :global(html.dark .app-shell .clock-home .calendar-panel) {
    border-color: var(--home-glass-border);
    background: var(--home-glass-read-bg);
    box-shadow: var(--home-glass-shadow);
    -webkit-backdrop-filter: blur(22px) saturate(135%);
    backdrop-filter: blur(22px) saturate(135%);
  }

  /* 6. 日历面板与宠物院子（外框通透玻璃，日期格半透显影，保持锐利文字渲染） */
  .calendar-panel {
    border: 1px solid var(--home-glass-border);
    border-radius: 22px;
    background: var(--home-glass-read-bg);
    -webkit-backdrop-filter: blur(22px) saturate(180%);
    backdrop-filter: blur(22px) saturate(180%);
    box-shadow: var(--home-glass-shadow);
    padding: 16px 14px;
  }

  .pixel-pet-yard {
    border: 1px solid var(--home-glass-border);
    border-radius: 22px;
    background: var(--home-glass-hero-bg);
    -webkit-backdrop-filter: blur(20px) saturate(180%);
    backdrop-filter: blur(20px) saturate(180%);
    box-shadow: var(--home-glass-shadow);
  }

  .calendar-day:not(.is-blank):not(.is-today) {
    background: rgba(255, 255, 255, 0.34);
  }

  .calendar-day.is-weekend:not(.is-today) {
    background: rgba(219, 234, 254, 0.42);
  }

  :global(html.dark .app-shell .clock-home .calendar-day:not(.is-blank):not(.is-today)) {
    background: rgba(255, 255, 255, 0.06);
  }

  :global(html.dark .app-shell .clock-home .calendar-day.is-weekend:not(.is-today)) {
    background: rgba(59, 130, 246, 0.14);
  }

  .calendar-day > .calendar-holiday-badge,
  .calendar-day > .calendar-workday-badge {
    top: 2px;
    right: 2px;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    font-size: 9px;
    line-height: 14px;
    border-radius: 5px;
  }

  .calendar-holiday-legend {
    flex-wrap: wrap;
    gap: 8px;
    padding: 4px 2px 0;
  }

  .legend-actions-group {
    gap: 6px;
  }

  .legend-schedule-btn {
    position: relative;
    min-height: 38px;
    padding: 6px 11px;
    border-radius: 12px;
    font-size: 12px;
    border: 1px solid var(--home-glass-border-subtle);
    background: var(--home-glass-inlay-bg);
    touch-action: manipulation;
  }

  .legend-schedule-btn::before {
    content: "";
    position: absolute;
    inset: -3px -2px;
  }

  .calendar-nav-button,
  .holiday-edit-button,
  .holiday-delete-button {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 13px;
    border: 1px solid var(--home-glass-border-subtle);
    background: var(--home-glass-inlay-bg);
  }

  .holiday-countdown-strip {
    min-height: 44px;
    padding: 8px 12px;
    border-radius: 14px;
    background: rgba(13, 148, 136, 0.1);
    border-color: rgba(13, 148, 136, 0.22);
  }

  :global(html.dark .clock-home .holiday-countdown-strip) {
    background: rgba(45, 212, 191, 0.12);
    border-color: rgba(94, 234, 212, 0.24);
  }

  .month-holiday-chip {
    position: relative;
    min-height: 34px;
    padding: 5px 11px;
    font-size: 12px;
  }

  .month-holiday-chip::before {
    content: "";
    position: absolute;
    inset: -5px -2px;
  }

  /* 7. 状态条（轻量化只读状态胶囊）与桌面应用入口玻璃胶囊 */
  .status-leading-group {
    display: flex;
    justify-content: center;
  }

  .status-idle-pill {
    width: fit-content;
    max-width: 100%;
    min-height: 32px;
    height: auto;
    padding: 5px 12px;
    border-radius: 999px;
    font-size: 12px;
    background: var(--home-glass-inlay-bg);
    border: 1px solid var(--home-glass-border-subtle);
    box-shadow: none;
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
  }

  .desktop-app-dock-trigger {
    min-height: 46px;
    height: auto;
    padding: 9px 14px;
    border-radius: 16px;
    background: var(--home-glass-card-bg);
    border: 1px solid var(--home-glass-border);
    -webkit-backdrop-filter: blur(18px) saturate(175%);
    backdrop-filter: blur(18px) saturate(175%);
    box-shadow: var(--home-glass-shadow);
  }

  /* 8. 工时设置 / 假期设置 / 极速记账 / 极速待办 / 确认弹框 Liquid Glass Sheet */
  .work-sheet-grabber-wrap {
    display: flex;
    flex: 0 0 auto;
    justify-content: center;
    padding: 8px 0 2px;
  }

  .work-sheet-grabber {
    width: 36px;
    height: 4px;
    border-radius: 999px;
    background: rgba(100, 116, 139, 0.34);
  }

  :global(html.dark body .work-sheet-grabber) {
    background: rgba(148, 163, 184, 0.42);
  }

  .work-schedule-dialog.is-short-viewport .work-sheet-grabber-wrap {
    display: none;
  }

  .home-quick-dialog.work-schedule-dialog {
    --work-dialog-action-surface: rgba(255, 255, 255, 0.78);
    border-radius: 24px 24px 0 0;
    border: 1px solid rgba(255, 255, 255, 0.72);
    border-bottom: 0;
    background: var(--work-dialog-action-surface);
    -webkit-backdrop-filter: blur(28px) saturate(190%);
    backdrop-filter: blur(28px) saturate(190%);
    box-shadow:
      0 -12px 36px rgba(15, 23, 42, 0.16),
      inset 0 1.5px 0 rgba(255, 255, 255, 0.92);
  }

  :global(html.dark body .home-quick-dialog.work-schedule-dialog) {
    --work-dialog-action-surface: rgba(16, 26, 42, 0.82);
    border-color: rgba(255, 255, 255, 0.18);
    box-shadow:
      0 -14px 40px rgba(0, 0, 0, 0.56),
      inset 0 1px 0 rgba(255, 255, 255, 0.22);
  }

  .holiday-settings-sheet-inner {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 8px max(16px, env(safe-area-inset-right)) calc(18px + env(safe-area-inset-bottom))
      max(16px, env(safe-area-inset-left));
  }

  .holiday-settings-sheet-inner .statutory-cards-container,
  .holiday-settings-sheet-inner .holiday-settings-items {
    max-height: none;
    overflow: visible;
  }

  .holiday-tab-item {
    min-height: 44px;
    padding: 6px 8px;
    gap: 5px;
    font-size: 12px;
    white-space: nowrap;
    touch-action: manipulation;
  }

  .statutory-action-btn {
    min-height: 44px;
    font-size: 13px;
    border-radius: 10px;
    touch-action: manipulation;
  }

  .holiday-settings-form .input,
  .holiday-settings-form .select {
    min-height: 44px;
    height: 44px;
    font-size: 16px;
    color-scheme: light;
  }

  :global(html.dark body .holiday-settings-form .input),
  :global(html.dark body .holiday-settings-form .select) {
    color-scheme: dark;
  }

  .home-quick-dialog.is-embedded-sheet {
    padding: 8px max(16px, env(safe-area-inset-right)) calc(18px + env(safe-area-inset-bottom))
      max(16px, env(safe-area-inset-left));
  }

  .home-quick-dialog.is-embedded-sheet .quick-dialog-close {
    width: 44px;
    height: 44px;
    border-radius: 12px;
  }

  .home-quick-dialog.is-embedded-sheet .kind-btn {
    min-height: 44px;
    font-size: 14px;
    border-radius: 10px;
  }

  .home-quick-dialog.is-embedded-sheet .category-pill-btn,
  .home-quick-dialog.is-embedded-sheet .quadrant-chip-btn {
    min-height: 44px;
    padding: 8px 12px;
    font-size: 13px;
    border-radius: 11px;
  }

  .home-quick-dialog.is-embedded-sheet .quick-text-input,
  .home-quick-dialog.is-embedded-sheet .quick-textarea-input {
    min-height: 44px;
    font-size: 16px;
    border-radius: 12px;
    color-scheme: light;
  }

  :global(html.dark body .home-quick-dialog.is-embedded-sheet .quick-text-input),
  :global(html.dark body .home-quick-dialog.is-embedded-sheet .quick-textarea-input) {
    color-scheme: dark;
  }

  .home-quick-dialog.is-embedded-sheet .quick-dialog-actions-split {
    padding-top: 4px;
  }

  .home-quick-dialog.is-embedded-sheet .btn-link,
  .home-quick-dialog.is-embedded-sheet .btn-primary {
    min-height: 46px;
    font-size: 14px;
    border-radius: 12px;
  }

  :global(.home-confirm-card) {
    border-radius: 22px;
    margin-bottom: env(safe-area-inset-bottom, 0px);
  }

  :global(.home-confirm-btn) {
    min-height: 46px !important;
    font-size: 14px !important;
    border-radius: 12px !important;
  }
}

@media (max-width: 820px) and (prefers-reduced-transparency: reduce),
  (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) and (prefers-reduced-transparency: reduce) {
  .clock-hero-surface,
  .pixel-pet-yard {
    background: rgba(255, 255, 255, 0.46) !important;
    border-color: rgba(255, 255, 255, 0.72) !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
  }

  .quick-action-chip,
  .home-weather-card,
  .inspiration-card,
  .home-tenure-card,
  .desktop-app-dock-trigger {
    background: rgba(255, 255, 255, 0.52) !important;
    border-color: rgba(255, 255, 255, 0.72) !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
  }

  .work-dashboard-card,
  .calendar-panel,
  .home-quick-dialog.work-schedule-dialog {
    background: rgba(255, 255, 255, 0.58) !important;
    border-color: rgba(255, 255, 255, 0.72) !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
  }

  :global(html.dark .app-shell .clock-home .clock-hero-surface),
  :global(html.dark .app-shell .clock-home .pixel-pet-yard) {
    background: rgba(13, 23, 42, 0.48) !important;
    border-color: rgba(255, 255, 255, 0.18) !important;
  }

  :global(html.dark .app-shell .clock-home .quick-action-chip),
  :global(html.dark .app-shell .clock-home .home-weather-card),
  :global(html.dark .app-shell .clock-home .inspiration-card),
  :global(html.dark .app-shell .clock-home .home-tenure-card),
  :global(html.dark .app-shell .clock-home .desktop-app-dock-trigger) {
    background: rgba(14, 25, 45, 0.54) !important;
    border-color: rgba(255, 255, 255, 0.18) !important;
  }

  :global(html.dark .app-shell .clock-home .work-dashboard-card),
  :global(html.dark .app-shell .clock-home .calendar-panel),
  :global(html.dark body .home-quick-dialog.work-schedule-dialog) {
    background: rgba(14, 24, 42, 0.62) !important;
    border-color: rgba(255, 255, 255, 0.18) !important;
  }
}

@media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .clock-hero-surface {
    padding: 14px 16px;
  }

  .clock-hero-surface .date-line {
    margin-bottom: 4px;
  }

  .clock-home,
  .clock-card,
  .time-panel,
  .clock-readout {
    gap: 10px;
  }
}

@media (max-width: 359.98px) {
  .quick-actions-dock {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .home-widgets-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .home-weather-card .weather-details {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .home-weather-card .weather-details .detail-item:last-child {
    display: flex;
    flex-direction: column;
  }
}

@media (prefers-reduced-motion: reduce) {
  .quick-action-chip,
  .home-weather-card {
    transition: none !important;
  }
}
</style>
