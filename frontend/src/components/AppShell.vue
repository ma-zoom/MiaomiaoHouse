<script setup>
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { RouterView, useRoute, useRouter } from "vue-router";
import AsyncPageHost from "./AsyncPageHost.vue";
import { loadTextDiffPage } from "../router/routes.js";
import { createPageBindings } from "../navigation/pageBindings.js";
import { installShellNavigation } from "../navigation/shellNavigation.js";
import { showAppToast } from "../utils/appToast.js";
import { Blocks, Bomb, Brain, CalendarDays, Coffee, Folder, Grid2x2, Grid3x3, Home, Lightbulb, ListChecks, LogOut, Maximize2, Menu, Minimize2, CloudSun, Puzzle, RefreshCw, X, Zap } from "@lucide/vue";
import * as AllLucideIcons from "@lucide/vue";
import { createDefaultMenuCatalog, mergeMenuCatalog, GAME_KEYS, GAME_PERMISSION_KEY, GAME_LEADERBOARD_PERMISSION_KEY } from "../navigation/menuCatalog.js";
import { buildRoleParentMap as resolveRoleParentMap, getParentKeyForMenu, normalizeMenuKeys, canAccessPage } from "../navigation/accessPolicy.js";
import {createHomeWeatherSession} from "../utils/homeWeather.js";
import {getWeatherForecast} from "../api/client.js";
import { forceRefreshCurrentPage } from "../utils/forceRefreshPage.js";
import PageCycleView from "./PageCycleView.vue";
import { formatPageCycleCount } from "../utils/pageCycle.js";
import { readTodoNotificationTarget } from "../utils/todoNotificationLink.js";
import { resolveLaunchPage } from "../utils/homeScreenStart.js";
import LaunchPageSettings from "./LaunchPageSettings.vue";
const MenstrualDataClear = defineAsyncComponent(() => import("./MenstrualDataClear.vue"));
import PetGlobalFeedback from "./PetGlobalFeedback.vue";
import SidebarPetHost from "./SidebarPetHost.vue";
import CodexQuotaCard from "./CodexQuotaCard.vue";
import AgendaNotificationDetail from "./AgendaNotificationDetail.vue";
import { agendaDestination, agendaNoticeId } from "../utils/agendaNotificationLink.js";
import NotificationCenter from "./NotificationCenter.vue";
import SidebarMenuTree from "./SidebarMenuTree.vue";
import ThemeSwitcher from "./ThemeSwitcher.vue";
import AmbientMeshBackground from "./AmbientMeshBackground.vue";
import FluidBackgroundToggle from "./FluidBackgroundToggle.vue";
import { getHomePreferences, listMenus, pixelPetRequest, saveHomePreferences } from "../api/client.js";
import { DEFAULT_HOME_PREFERENCES } from "../../../shared/homePreferences.mjs";
import { createPetSession } from "../utils/petSession.js";
import { SIDEBAR_PETS, HOUSE_COMPANION_ID, normalizeSidebarPetIds } from "../constants/sidebarPets.js";
import { getScopedStorageItem, setScopedStorageItem } from "../utils/userStorage.js";
import { useMobileVisualViewport } from "../utils/useMobileVisualViewport.js";

const VIEWPORT_WORKBENCH_KEYS = ["calendar", "doc-schedule", "personal-todo", "weather", "accounting", "ai-chat", "page-cycle", "menstrual-cycle", "notes", "text-diff", "pixel-pet"];
const IOS_STANDALONE_SETTLE_DELAYS = [120, 400, 800];

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  },
  currentUser: {
    type: Object,
    default: null
  },
  sessionIdleMinutes: {
    type: [Number, Object],
    default: 10
  }
});

const emit = defineEmits(["logout", "refresh-user"]);
const appShellRef = ref(null);
const router = useRouter();
const route = useRoute();
const navigationReady = ref(false);
const navigationError = ref(false);
const navigationPending = ref(false);
const initialTargetPath = route.name ? route.fullPath : `${window.location.pathname}${window.location.search}${window.location.hash}`;
let shellAlive = true;
let menuRequestSequence = 0;
let menuLoadController = null;
const MENU_LOAD_TIMEOUT_MS = 10000;
// 主屏幕 iOS 的 viewport 单位可能包含状态栏之外的高度，使用实际布局窗口尺寸。
const isIosStandalone = (window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches)
  && (/iPhone|iPad|iPod/i.test(window.navigator.userAgent)
    || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1));
const iosStandaloneHeight = ref(isIosStandalone ? window.innerHeight : 0);
const iosStandaloneViewportStyle = computed(() => iosStandaloneHeight.value > 0
  ? { "--ios-standalone-height": `${iosStandaloneHeight.value}px` }
  : null);
const routedPageRef = ref(null);
const minesweeperViewRef = computed(() => activeKey.value === "minesweeper" ? routedPageRef.value : null);
const menstrualViewRef = computed(() => activeKey.value === "menstrual-cycle" ? routedPageRef.value : null);
const notesViewRef = computed(() => activeKey.value === "notes" ? routedPageRef.value : null);
const showMenstrualClear = ref(false);
async function openMenstrualClear() {
  if (menstrualViewRef.value && !menstrualViewRef.value.canLeave()) return;
  closeMobileSidebar(false);
  showMenstrualClear.value = true;
}
async function onMenstrualCleared() {
  showMenstrualClear.value = false;
  await menstrualViewRef.value?.refresh();
}
const isHomeStandby = ref(false);
const isMobileSidebarOpen = ref(false);
const mobileMenuButtonRef = ref(null);
const mobileSidebarCloseRef = ref(null);
let previousDocumentOverflow = "";
const MOBILE_SIDEBAR_MEDIA_QUERY = [
  "(max-width: 820px)",
  "(hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)"
].join(", ");
const appMenuCatalog = ref(createDefaultMenuCatalog(getIconComponent));

const canManageUsers = computed(() => props.currentUser?.permissions?.canManageUsers === true);
const canViewAllUserData = computed(() => props.currentUser?.role === "super_admin");
const showCodexQuota = computed(() =>
  import.meta.env.DEV && props.currentUser?.permissions?.showCodexQuota === true
);
const codexQuotaRefreshMinutes = computed(() => {
  const minutes = Number(props.currentUser?.permissions?.codexQuotaRefreshMinutes);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 60 ? minutes : 3;
});
const allowedSidebarPets = computed(() => {
  if (!props.currentUser || props.currentUser.permissions?.showSidebarPet === false) {
    return [];
  }
  const allowedIds = normalizeSidebarPetIds(props.currentUser.permissions?.sidebarPetIds);
  const allowedSet = new Set(allowedIds);
  return SIDEBAR_PETS.filter((pet) => allowedSet.has(pet.id));
});
const canManageHolidays = computed(() => {
  const role = props.currentUser?.role;
  if (role === "super_admin") return true;
  const menuKeys = props.currentUser?.permissions?.menuKeys;
  return Array.isArray(menuKeys) && menuKeys.includes("holiday-override-edit");
});
const menuByKey = computed(() => new Map(appMenuCatalog.value.map((item) => [item.key, item])));
const catalogOrderMap = computed(() => new Map(appMenuCatalog.value.map((item, index) => [item.key, index])));
const allRoutes = computed(() => appMenuCatalog.value.filter((item) => Boolean(item.path)));
function buildRoleParentMap() {
  return resolveRoleParentMap(appMenuCatalog.value, props.currentUser?.permissions?.menuLayout);
}

const orderedMenuKeys = computed(() => {
  return normalizeMenuKeys(appMenuCatalog.value, props.currentUser?.permissions?.menuKeys, props.currentUser?.permissions?.menuLayout);
});
const allowedMenuKeySet = computed(() => {
  return new Set(orderedMenuKeys.value);
});
const canAccessGames = computed(() => allowedMenuKeySet.value.has(GAME_PERMISSION_KEY));
const canViewGameLeaderboards = computed(() =>
  allowedMenuKeySet.value.has(GAME_LEADERBOARD_PERMISSION_KEY)
);
const isGameActive = computed(() => GAME_KEYS.includes(activeKey.value));
const gameDockItems = computed(() => [
  { key: "minesweeper", label: "扫雷", icon: Bomb, enabled: canAccessGames.value },
  { key: "reaction-test", label: "反应力", icon: Zap, enabled: canAccessGames.value },
  { key: "game-2048", label: "2048", icon: Grid2x2, enabled: canAccessGames.value },
  { key: "sliding-puzzle", label: "华容道", icon: Puzzle, enabled: canAccessGames.value },
  { key: "memory-match", label: "记忆翻牌", icon: Brain, enabled: canAccessGames.value },
  { key: "tetris", label: "俄罗斯", icon: Blocks, enabled: canAccessGames.value },
  { key: "lights-out", label: "点灯", icon: Lightbulb, enabled: canAccessGames.value },
  { key: "sudoku", label: "数独", icon: Grid3x3, enabled: canAccessGames.value }
]);

function canAccessRoute(routeKey) {
  return canAccessPage(routeKey, props.currentUser, allowedMenuKeySet.value);
}
const routeMenuItems = computed(() => {
  return orderedMenuKeys.value
    .map((key) => menuByKey.value.get(key))
    .filter((item) => {
      if (!item?.path || item.visibleInSidebar === false) {
        return false;
      }

      if (item.key === "users") {
        return canManageUsers.value;
      }

      if (item.key === "admin-user-data") {
        return canViewAllUserData.value && allowedMenuKeySet.value.has(item.key);
      }

      return allowedMenuKeySet.value.has(item.key);
    });
});
const storageScope = computed(() => props.currentUser?.username || "anonymous");
const HOME_FLUID_BG_STORAGE_KEY = "ma_home_fluid_background";
const DOC_SCHEDULE_FLUID_BG_STORAGE_KEY = "ma_doc_schedule_fluid_background";

const docScheduleFluidBackgroundEnabled = ref(true);
watch(storageScope, (scope) => {
  docScheduleFluidBackgroundEnabled.value = getScopedStorageItem(DOC_SCHEDULE_FLUID_BG_STORAGE_KEY, scope) !== "false";
}, { immediate: true });

function toggleDocScheduleFluidBackground() {
  docScheduleFluidBackgroundEnabled.value = !docScheduleFluidBackgroundEnabled.value;
  setScopedStorageItem(DOC_SCHEDULE_FLUID_BG_STORAGE_KEY, storageScope.value, String(docScheduleFluidBackgroundEnabled.value));
}

function readCachedFluidBackground(scope) {
  const cached = getScopedStorageItem(HOME_FLUID_BG_STORAGE_KEY, scope);
  if (cached === "false") return false;
  if (cached === "true") return true;
  return DEFAULT_HOME_PREFERENCES.fluidBackgroundEnabled;
}

const fluidBackgroundEnabled = ref(readCachedFluidBackground(storageScope.value));
const fluidBackgroundSaving = ref(false);
let fluidPrefEpoch = 0;

async function syncHomePreferences() {
  const token = props.sessionToken;
  const scope = storageScope.value;
  const epoch = fluidPrefEpoch;
  if (!token) {
    return;
  }
  try {
    const result = await getHomePreferences(token);
    if (epoch !== fluidPrefEpoch || scope !== storageScope.value) {
      return;
    }
    if (typeof result?.preferences?.fluidBackgroundEnabled === "boolean") {
      fluidBackgroundEnabled.value = result.preferences.fluidBackgroundEnabled;
      setScopedStorageItem(HOME_FLUID_BG_STORAGE_KEY, scope, String(result.preferences.fluidBackgroundEnabled));
    }
  } catch {
    // 接口暂不可用时保留当前用户的本地缓存偏好
  }
}

watch(
  [() => props.sessionToken, storageScope],
  () => {
    fluidPrefEpoch += 1;
    fluidBackgroundSaving.value = false;
    fluidBackgroundEnabled.value = readCachedFluidBackground(storageScope.value);
    void syncHomePreferences();
  },
  { immediate: true }
);

async function toggleFluidBackground() {
  if (fluidBackgroundSaving.value) {
    return;
  }
  const previous = fluidBackgroundEnabled.value;
  const next = !previous;
  const epoch = ++fluidPrefEpoch;
  const scope = storageScope.value;
  const token = props.sessionToken;

  fluidBackgroundEnabled.value = next;
  setScopedStorageItem(HOME_FLUID_BG_STORAGE_KEY, scope, String(next));

  if (!token) {
    return;
  }

  fluidBackgroundSaving.value = true;
  try {
    const result = await saveHomePreferences(token, { fluidBackgroundEnabled: next });
    if (epoch !== fluidPrefEpoch) {
      return;
    }
    const confirmed = typeof result?.preferences?.fluidBackgroundEnabled === "boolean"
      ? result.preferences.fluidBackgroundEnabled
      : next;
    fluidBackgroundEnabled.value = confirmed;
    setScopedStorageItem(HOME_FLUID_BG_STORAGE_KEY, scope, String(confirmed));
  } catch (error) {
    if (epoch !== fluidPrefEpoch) {
      return;
    }
    fluidBackgroundEnabled.value = previous;
    setScopedStorageItem(HOME_FLUID_BG_STORAGE_KEY, scope, String(previous));
    showAppToast(error?.message || "流体背景设置保存失败，请重试。", "error");
  } finally {
    if (epoch === fluidPrefEpoch) {
      fluidBackgroundSaving.value = false;
    }
  }
}

const defaultMenuItem = computed(() => routeMenuItems.value[0] ?? menuByKey.value.get("home"));
const collapsedMenuKeys = ref(new Set());

// 载入当前用户的侧边栏菜单折叠状态
function loadCollapsedMenuKeys() {
  try {
    const key = `ma-collapsed-menus:${storageScope.value}`;
    const stored = localStorage.getItem(key);
    if (stored) {
      const list = JSON.parse(stored);
      if (Array.isArray(list)) {
        collapsedMenuKeys.value = new Set(list);
        return;
      }
    }
  } catch (e) {
    console.error("加载折叠菜单状态失败", e);
  }
  collapsedMenuKeys.value = new Set();
}

// 保存当前用户的侧边栏菜单折叠状态
function saveCollapsedMenuKeys() {
  try {
    const key = `ma-collapsed-menus:${storageScope.value}`;
    localStorage.setItem(key, JSON.stringify([...collapsedMenuKeys.value]));
  } catch (e) {
    console.error("保存折叠菜单状态失败", e);
  }
}

// 监听 storageScope 变化，当切换用户时重新载入折叠状态
watch(storageScope, () => {
  loadCollapsedMenuKeys();
}, { immediate: true });

// 监听 collapsedMenuKeys 的修改并持久化到本地
watch(collapsedMenuKeys, () => {
  saveCollapsedMenuKeys();
}, { deep: true });

const collapsedMenuKeyList = computed(() => [...collapsedMenuKeys.value]);

function getMenuChildren(parentKey = undefined) {
  const orderKeys = orderedMenuKeys.value;
  const orderMap = new Map(orderKeys.map((key, index) => [key, index]));
  const parentMap = buildRoleParentMap();
  return appMenuCatalog.value
    .filter((item) => getParentKeyForMenu(item, parentMap) === parentKey)
    .sort((left, right) => {
      const leftOrder = orderMap.has(left.key) ? orderMap.get(left.key) : Number.MAX_SAFE_INTEGER;
      const rightOrder = orderMap.has(right.key) ? orderMap.get(right.key) : Number.MAX_SAFE_INTEGER;
      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
      }
      return catalogOrderMap.value.get(left.key) - catalogOrderMap.value.get(right.key);
    });
}

function buildSidebarMenuTree(parentKey = undefined) {
  return getMenuChildren(parentKey)
    .map((item) => {
      const children = buildSidebarMenuTree(item.key);
      return {
        ...item,
        children
      };
    })
    .filter((item) => {
      if (item.visibleInSidebar === false || item.type === "action") {
        return false;
      }

      if (item.key === "users") {
        return canManageUsers.value && allowedMenuKeySet.value.has(item.key);
      }

      if (item.key === "admin-user-data") {
        return canViewAllUserData.value && allowedMenuKeySet.value.has(item.key);
      }

      if (item.type === "group") {
        return allowedMenuKeySet.value.has(item.key) && item.children.length > 0;
      }

      return Boolean(item.path) && allowedMenuKeySet.value.has(item.key);
    });
}

const sidebarMenuTree = computed(() => buildSidebarMenuTree());

function getMenuAncestorKeys(menuKey) {
  const ancestors = [];
  const parentMap = buildRoleParentMap();
  let current = menuByKey.value.get(menuKey);
  let parentKey = current ? getParentKeyForMenu(current, parentMap) : "";

  while (parentKey && !ancestors.includes(parentKey)) {
    ancestors.unshift(parentKey);
    current = menuByKey.value.get(parentKey);
    parentKey = current ? getParentKeyForMenu(current, parentMap) : "";
  }

  return ancestors;
}

function expandActiveMenuParents(menuKey) {
  const ancestors = new Set(getMenuAncestorKeys(menuKey));
  if (ancestors.size === 0) {
    return;
  }

  collapsedMenuKeys.value = new Set([...collapsedMenuKeys.value].filter((key) => !ancestors.has(key)));
}

function toggleMenuGroup(menuKey) {
  const next = new Set(collapsedMenuKeys.value);
  if (next.has(menuKey)) {
    next.delete(menuKey);
  } else {
    next.add(menuKey);
  }
  collapsedMenuKeys.value = next;
}

const activeKey = computed(() => route.name);
const showDocScheduleFluidBackground = computed(() => activeKey.value === "doc-schedule" && docScheduleFluidBackgroundEnabled.value);
const pageCycleOpened = ref(false);
const mobileViewport = useMobileVisualViewport(
  () => ["weather", "notes", "menstrual-cycle", "doc-schedule", "calendar"].includes(activeKey.value),
  () => !!document.querySelector("dialog[data-mobile-viewport][open]")
);
const textDiffOpened = ref(false);
watch([activeKey, storageScope, () => canAccessRoute("text-diff")], ([key, scope, allowed], previous = []) => {
  if (scope !== previous[1] || !allowed) textDiffOpened.value = false;
  if (allowed && key === "text-diff") textDiffOpened.value = true;
}, { immediate: true });
const pageCycleViewRef = ref(null);
const pageCycleStatus = ref({ running: false, cycle: 0, visit: 0 });
const pageCycleProgressTitle = computed(() => {
  const status = pageCycleStatus.value;
  if (status.mode === "preview") return "文章预览已打开，手动关闭；点击返回预览";
  const total = status.totalVisitsLimit == null ? "总次数不限" : "共 " + status.totalVisitsLimit + " 次";
  return "当前第 " + (status.attempts || 0) + " 次 / " + total + "，已完成 " + (status.completedVisits || 0) + " 次停留；点击返回页面周期访问";
});
watch([activeKey, storageScope, () => canAccessRoute("page-cycle")], ([key, scope, allowed], previous = []) => {
  if (scope !== previous[1] || !allowed) {
    pageCycleOpened.value = false;
    pageCycleStatus.value = { running: false, cycle: 0, visit: 0 };
  }
  if (allowed && key === "page-cycle") pageCycleOpened.value = true;
}, { immediate: true });
const stockShortcutReturnKey = ref("home");
const MOBILE_STOCK_SHORTCUT_DOUBLE_TAP_MS = 420;
let mobileStockShortcutLastTapAt = 0;
let mobileStockShortcutHandledAt = 0;
const activeItem = computed(() => {
  return allRoutes.value.find((item) => item.key === activeKey.value) ?? defaultMenuItem.value;
});
const mobileQuickSwitchItem = computed(() => {
  if (activeKey.value === "personal-todo" && allowedMenuKeySet.value.has("notes")) {
    return {
      key: "notes",
      label: "记事本",
      accessibleLabel: "切换到记事本",
      icon: AllLucideIcons.NotebookPen
    };
  }
  if (["home", "accounting", "weather", "notes", "calendar"].includes(activeKey.value) && canAccessRoute("personal-todo")) {
    return {
      key: "personal-todo",
      label: activeKey.value === "calendar" ? "个人待办" : "待办",
      accessibleLabel: "切换到个人待办",
      icon: ListChecks
    };
  }
  return null;
});

async function openMobileSidebar() {
  if (isMobileSidebarOpen.value) return;
  previousDocumentOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = "hidden";
  isMobileSidebarOpen.value = true;
  await nextTick();
  mobileSidebarCloseRef.value?.focus();
  const mobileSidebarMenu = document.querySelector("#main-sidebar .sidebar-menu");
  const activeMenuLink = mobileSidebarMenu?.querySelector(".sidebar-link.active:not(.sidebar-group-trigger)")
    ?? mobileSidebarMenu?.querySelector(".sidebar-link.active")
    ?? mobileSidebarMenu?.querySelector(".sidebar-link.active-parent");
  activeMenuLink?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function closeMobileSidebar(restoreFocus = true) {
  if (!isMobileSidebarOpen.value) return;
  isMobileSidebarOpen.value = false;
  document.documentElement.style.overflow = previousDocumentOverflow;
  if (restoreFocus) {
    nextTick(() => mobileMenuButtonRef.value?.focus());
  }
}

async function handleSidebarNavigate(menuKey) {
  if (await setActiveRoute(menuKey)) closeMobileSidebar();
}

function usesMobileSidebar() {
  return window.matchMedia(MOBILE_SIDEBAR_MEDIA_QUERY).matches;
}

let iosStandaloneSettleTimers = [];

function measureIosStandaloneHeight() {
  if (!isIosStandalone) return;
  const next = window.innerHeight;
  if (Number.isFinite(next) && next > 0) iosStandaloneHeight.value = next;
}

function clearIosStandaloneSettle() {
  for (const id of iosStandaloneSettleTimers) window.clearTimeout(id);
  iosStandaloneSettleTimers = [];
}

function restoreWorkbenchRootScroll() {
  if (!usesMobileSidebar()) return;
  if (!VIEWPORT_WORKBENCH_KEYS.includes(activeKey.value) || isGameActive.value) return;
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement && activeElement.matches("input, textarea, select, [contenteditable='true']")) return;
  const reset = () => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    if (document.scrollingElement) {
      document.scrollingElement.scrollTop = 0;
      document.scrollingElement.scrollLeft = 0;
    }
  };
  reset();
  requestAnimationFrame(reset);
}

function settleIosStandaloneViewport() {
  measureIosStandaloneHeight();
  restoreWorkbenchRootScroll();
}

function handleViewportResize() {
  measureIosStandaloneHeight();
  if (!usesMobileSidebar() && isMobileSidebarOpen.value) {
    closeMobileSidebar(false);
  }
  void revealActiveGameDockItem();
}

function handleShellOrientationChange() {
  if (!isIosStandalone && !usesMobileSidebar()) return;
  clearIosStandaloneSettle();
  settleIosStandaloneViewport();
  // WebKit 经常在 orientationchange 之后才把 innerHeight 和根滚动稳定下来。
  iosStandaloneSettleTimers = IOS_STANDALONE_SETTLE_DELAYS.map((delay) => window.setTimeout(settleIosStandaloneViewport, delay));
  requestAnimationFrame(settleIosStandaloneViewport);
}

async function revealActiveGameDockItem() {
  if (!isGameActive.value || !usesMobileSidebar()) {
    return;
  }

  await nextTick();
  const dock = appShellRef.value?.querySelector(".game-dock");
  const activeButton = dock?.querySelector(".game-dock-button.active");
  if (!dock || !activeButton) {
    return;
  }

  const nextLeft = Math.max(0, activeButton.offsetLeft - (dock.clientWidth - activeButton.offsetWidth) / 2);
  dock.scrollTo({
    left: nextLeft,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
  });
}

const todoNotificationTarget = computed(() => activeKey.value === "personal-todo"
  ? readTodoNotificationTarget(new URL(route.fullPath, window.location.origin).search) : null);

const activeNotice = computed(() => canAccessRoute(activeKey.value)
  ? agendaNoticeId(activeKey.value, route.query) : null);
function updateNoticeRoute(date) {
  if (!activeNotice.value || date === route.query.date) return;
  const query = { ...route.query };
  if (date) query.date = date;
  else {
    delete query.agendaNotice;
    if (activeKey.value === "personal-todo") delete query.workspaceId;
  }
  void router.replace({ name: activeKey.value, query, hash: route.hash });
}
function openCalendarReminder(date) {
  return setActiveRoute("calendar", { query: { view: "day", date, schedule: "1" } });
}
async function openTodoNotification(item) {
  const target = agendaDestination(item);
  if (target) return setActiveRoute(target.name, { query: target.query });
  const query = item?.todoId ? { todoId: String(item.todoId), date: item.todoDate,
    ...(item.workspaceId ? { workspaceId: String(item.workspaceId) } : {}) } : {};
  return setActiveRoute("personal-todo", { query });
}

async function setActiveRoute(routeKey, options = {}) {
  return navigation.navigate(routeKey, options);
}

function handleStockShortcutToggle() {
  if (!allowedMenuKeySet.value.has("stock")) {
    return;
  }

  if (activeKey.value === "stock") {
    const returnKey = stockShortcutReturnKey.value === "stock"
      ? defaultMenuItem.value.key
      : stockShortcutReturnKey.value;
    setActiveRoute(returnKey);
    return;
  }

  stockShortcutReturnKey.value = activeKey.value;
  setActiveRoute("stock");
}

function handleMobileStockShortcutPointerUp(event) {
  if (event.pointerType === "mouse" || !allowedMenuKeySet.value.has("stock")) {
    return;
  }

  const tapAt = event.timeStamp;
  const elapsed = tapAt - mobileStockShortcutLastTapAt;
  if (mobileStockShortcutLastTapAt > 0 && elapsed > 0 && elapsed <= MOBILE_STOCK_SHORTCUT_DOUBLE_TAP_MS) {
    mobileStockShortcutLastTapAt = 0;
    mobileStockShortcutHandledAt = tapAt;
    handleStockShortcutToggle();
    return;
  }

  mobileStockShortcutLastTapAt = tapAt;
}

function handleMobileStockShortcutDoubleClick(event) {
  if (
    mobileStockShortcutHandledAt > 0
    && event.timeStamp - mobileStockShortcutHandledAt <= MOBILE_STOCK_SHORTCUT_DOUBLE_TAP_MS
  ) {
    return;
  }
  handleStockShortcutToggle();
}

function resetMobileStockShortcutTap() {
  mobileStockShortcutLastTapAt = 0;
}

const pageRefreshLoading = ref(false);

async function handleForceRefreshPage() {
  if (pageRefreshLoading.value) return;
  if (notesViewRef.value && !notesViewRef.value.canLeave()) return;
  if (menstrualViewRef.value && !menstrualViewRef.value.canLeave()) return;
  pageRefreshLoading.value = true;
  try {
    await forceRefreshCurrentPage();
  } catch (error) {
    pageRefreshLoading.value = false;
    showAppToast(error?.message || "强制刷新失败，请稍后重试。", "error");
  }
}

async function handleLogout() {
  if (notesViewRef.value && !notesViewRef.value.canLeave()) return;
  if (menstrualViewRef.value && !menstrualViewRef.value.canLeave()) return;
  closeMobileSidebar(false);
  if (activeKey.value === "minesweeper") {
    await minesweeperViewRef.value?.pause?.();
  }
  emit("logout");
}

async function enterHomeStandby() {
  if (activeKey.value !== "home") {
    return;
  }

  if (!appShellRef.value?.requestFullscreen) {
    isHomeStandby.value = true;
    return;
  }

  try {
    await appShellRef.value.requestFullscreen();
    isHomeStandby.value = true;
  } catch {
    isHomeStandby.value = true;
  }
}

async function exitHomeStandby() {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }

  isHomeStandby.value = false;
}

function syncFullscreenState() {
  isHomeStandby.value = Boolean(appShellRef.value && document.fullscreenElement === appShellRef.value);
}

function handleGlobalKeydown(event) {
  if (event.key === "Escape" && isMobileSidebarOpen.value) {
    event.preventDefault();
    closeMobileSidebar();
    return;
  }

  const hasStockPermission = allowedMenuKeySet.value.has("stock");

  if (event.altKey && event.key.toLowerCase() === "z" && hasStockPermission) {
    event.preventDefault();
    if (activeKey.value === "stock") {
      setActiveRoute("home");
    } else {
      setActiveRoute("stock");
    }
  }
  
  if (event.key === "Escape" && isHomeStandby.value && !document.fullscreenElement) {
    isHomeStandby.value = false;
  }
}

function getIconComponent(iconName) {
  if (iconName && typeof iconName === "object") {
    return iconName;
  }
  return AllLucideIcons[iconName] || AllLucideIcons.Folder;
}

async function fetchMenus() {
  const sequence = ++menuRequestSequence;
  menuLoadController?.abort();
  const controller = new AbortController();
  menuLoadController = controller;
  const timeout = window.setTimeout(() => controller.abort(), MENU_LOAD_TIMEOUT_MS);
  try {
    const dbMenus = await listMenus(props.sessionToken, { signal: controller.signal });
    if (!shellAlive || sequence !== menuRequestSequence) return;
    if (Array.isArray(dbMenus)) {
      appMenuCatalog.value = mergeMenuCatalog(dbMenus, getIconComponent, (message) => console.warn(message));
      if (navigationReady.value) await navigation.revalidate();
    }
  } catch (error) {
    if (shellAlive && sequence === menuRequestSequence) console.error("加载自定义菜单失败:", error);
  } finally {
    window.clearTimeout(timeout);
    if (menuLoadController === controller) menuLoadController = null;
  }
}

const navigation = installShellNavigation(router, {
  canAccess: canAccessRoute,
  getFallbackKey: () => defaultMenuItem.value.key,
  canLeave: (fromKey) => {
    if (fromKey === "notes") return notesViewRef.value?.canLeave() !== false;
    if (fromKey === "menstrual-cycle") return menstrualViewRef.value?.canLeave() !== false;
    return true;
  },
  beforeCommit: async (fromKey) => {
    if (fromKey === "minesweeper") await minesweeperViewRef.value?.pause?.();
  },
  onCommitted: (to, from) => {
    navigationError.value = false;
    expandActiveMenuParents(to.name);
    if (to.name !== from.name) closeMobileSidebar();
    if (to.name !== "home" && isHomeStandby.value) void exitHomeStandby();
  },
  onError: (error) => {
    navigationError.value = true;
    console.error("页面导航失败:", error);
    showAppToast("页面加载失败，请检查网络后重试。", { type: "error", key: "navigation-error" });
  }
});

async function retryAccessiblePage() {
  if (navigationPending.value) return;
  navigationPending.value = true;
  navigationError.value = false;
  try {
    await navigation.revalidate();
  } finally {
    navigationPending.value = false;
  }
}

async function initializeNavigation() {
  if (navigationPending.value) return;
  navigationPending.value = true;
  navigationError.value = false;
  try {
    await fetchMenus();
    if (!shellAlive) return;
    const target = route.name ? route : router.resolve(initialTargetPath);
    const launchKey = resolveLaunchPage({
      location: new URL(target.fullPath, window.location.origin),
      navigator: window.navigator,
      mobileStartPage: props.currentUser?.launchPreferences?.mobileStartPage,
      canAccess: canAccessRoute
    });
    await setActiveRoute(launchKey ?? target.name, {
      replace: true, preserveLocation: true,
      ...(!launchKey && canAccessRoute(target.name) ? { query: target.query, hash: target.hash } : {})
    });
    if (!shellAlive) return;
    navigationReady.value = canAccessRoute(route.name);
    navigationError.value = !navigationReady.value;
    expandActiveMenuParents(activeKey.value);
    void revealActiveGameDockItem();
  } finally {
    navigationPending.value = false;
  }
}

onMounted(() => {
  document.addEventListener("fullscreenchange", syncFullscreenState);
  window.addEventListener("keydown", handleGlobalKeydown);
  window.addEventListener("resize", handleViewportResize);
  window.addEventListener("orientationchange", handleShellOrientationChange);
  window.screen?.orientation?.addEventListener?.("change", handleShellOrientationChange);
  void initializeNavigation();
});

onBeforeUnmount(() => {
  shellAlive = false;
  menuLoadController?.abort();
  navigation.dispose();
  clearIosStandaloneSettle();
  document.removeEventListener("fullscreenchange", syncFullscreenState);
  window.removeEventListener("keydown", handleGlobalKeydown);
  window.removeEventListener("resize", handleViewportResize);
  window.removeEventListener("orientationchange", handleShellOrientationChange);
  window.screen?.orientation?.removeEventListener?.("change", handleShellOrientationChange);
  if (isMobileSidebarOpen.value) document.documentElement.style.overflow = previousDocumentOverflow;
});

watch(() => [activeKey.value, orderedMenuKeys.value.join("|"), canManageUsers.value, canViewAllUserData.value], () => {
  if (navigationReady.value) void navigation.revalidate();
});

watch(activeKey, () => {
  void revealActiveGameDockItem();
}, { flush: "post" });

const weatherSession=createHomeWeatherSession({request:getWeatherForecast,storage:{get:getScopedStorageItem,set:setScopedStorageItem}});
watch(()=>[props.sessionToken,storageScope.value],()=>weatherSession.configure({scope:storageScope.value,token:props.sessionToken}),{immediate:true});
watch(()=>[activeKey.value,props.sessionToken,storageScope.value],([key])=>{if(key==="pixel-pet")void weatherSession.refresh();},{immediate:true});
let weatherRefreshTimer=0;
function refreshSharedWeather(){if(!document.hidden&&["home","pixel-pet"].includes(activeKey.value))void weatherSession.refresh();}
onMounted(()=>{weatherRefreshTimer=window.setInterval(refreshSharedWeather,60000);window.addEventListener("focus",refreshSharedWeather);window.addEventListener("online",refreshSharedWeather);});
onBeforeUnmount(()=>{window.clearInterval(weatherRefreshTimer);window.removeEventListener("focus",refreshSharedWeather);window.removeEventListener("online",refreshSharedWeather);weatherSession.dispose();});
const petSession = createPetSession({ request: pixelPetRequest });
const petFocusRequest = ref(null),petViewportWidth=ref(window.innerWidth);let petFocusSequence=0;
const hasHouseSidebar = computed(() => allowedSidebarPets.value.some(p => p.id === HOUSE_COMPANION_ID));
const hasClassicSidebar = computed(() => allowedSidebarPets.value.some(p => p.id !== HOUSE_COMPANION_ID));
function configurePetSession(){petSession.configure({token:props.sessionToken,userId:props.currentUser?.id,storageScope:storageScope.value,enabled:canAccessRoute("pixel-pet"),roomActive:activeKey.value==="pixel-pet",homeVisible:activeKey.value==="home"&&!isHomeStandby.value,sidebarVisible:hasHouseSidebar.value&&!isHomeStandby.value&&(!usesMobileSidebar()||isMobileSidebarOpen.value),sidebarForced:hasHouseSidebar.value&&!hasClassicSidebar.value,sideAllowed:hasHouseSidebar.value});}
watch(()=>[props.sessionToken,props.currentUser?.id,storageScope.value,canAccessRoute("pixel-pet"),activeKey.value,hasHouseSidebar.value,hasClassicSidebar.value,isMobileSidebarOpen.value,isHomeStandby.value,petViewportWidth.value,petSession.state.homeMode,petSession.state.sidebarMode],configurePetSession,{immediate:true});
async function openCompanionRoom(id){if(!canAccessRoute("pixel-pet"))return;const actor=props.currentUser?.id,scopeKey=petSession.state.context?.scopeKey||null;if(id&&!petSession.state.roster.some(p=>p.id===id))return;await setActiveRoute("pixel-pet");if(activeKey.value!=="pixel-pet"||props.currentUser?.id!==actor)return;petFocusRequest.value={petId:id||null,scopeKey,sequence:++petFocusSequence};closeMobileSidebar();}
watch(activeKey,key=>{if(key!=="pixel-pet")petFocusRequest.value=null;});
watch(()=>[props.sessionToken,props.currentUser?.id],()=>{petFocusRequest.value=null;},{flush:"sync"});
function petVisibilityChanged(){petSession.setVisible(!document.hidden);}
function petOnlineChanged(){petSession.setVisible(!document.hidden);}
function petOfflineChanged(){petSession.reject(Object.assign(new Error("状态待同步"),{isNetworkError:true}));}
function petViewportChanged(){petViewportWidth.value=window.innerWidth;}
onMounted(()=>{petVisibilityChanged();document.addEventListener("visibilitychange",petVisibilityChanged);window.addEventListener("resize",petViewportChanged);window.addEventListener("online",petOnlineChanged);window.addEventListener("offline",petOfflineChanged);});
onBeforeUnmount(()=>{petSession.dispose();document.removeEventListener("visibilitychange",petVisibilityChanged);window.removeEventListener("resize",petViewportChanged);window.removeEventListener("online",petOnlineChanged);window.removeEventListener("offline",petOfflineChanged);});
const routedPageBindings = computed(() => createPageBindings(activeKey.value, {
  sessionToken: props.sessionToken,
  storageScope: storageScope.value,
  currentUser: props.currentUser,
  sessionIdleMinutes: props.sessionIdleMinutes,
  canAccess: canAccessRoute,
  navigate: setActiveRoute,
  canViewGameLeaderboards: canViewGameLeaderboards.value,
  canManageHolidays: canManageHolidays.value,
  petSession,
  weatherSession,
  petActive: !isHomeStandby.value,
  petFocusRequest: petFocusRequest.value,
  todoNotificationTarget: todoNotificationTarget.value,
  agendaNoticeDate: activeNotice.value ? route.query.date : undefined,
  agendaKey: typeof route.query.agendaKey === "string" ? route.query.agendaKey : undefined,
  calendarOrigin: route.query.fromCalendar ? { view: route.query.fromCalendar, date: route.query.originDate, targetDate: route.query.date } : null,
  openPetRoom: openCompanionRoom,
  openMenstrualClear,
  refreshMenus: fetchMenus,
  docScheduleFluidBackgroundEnabled: docScheduleFluidBackgroundEnabled.value,
  toggleDocScheduleFluidBackground,
  refreshUser: () => emit("refresh-user")
}));
</script>

<template>
  <section
    v-if="navigationReady"
    ref="appShellRef"
    class="app-shell"
    :class="[{
      'is-home-standby': isHomeStandby,
      'is-home-shell': activeKey === 'home',
      'has-doc-schedule-fluid-background': showDocScheduleFluidBackground,
      'is-fluid-bg-disabled': activeKey === 'home' && !fluidBackgroundEnabled,
      'is-personal-todo-shell': activeKey === 'personal-todo',
      'is-ios-standalone': isIosStandalone,
      'is-mobile-visible-workbench': mobileViewport.active.value,
      'is-short-visible-workbench': mobileViewport.compact.value,
      'mobile-sidebar-open': isMobileSidebarOpen,
      'is-viewport-workbench-shell': VIEWPORT_WORKBENCH_KEYS.includes(activeKey) && !isGameActive
    }]"
    :style="[iosStandaloneViewportStyle, mobileViewport.style.value]"
  >
    <AmbientMeshBackground
      v-if="(activeKey === 'home' && fluidBackgroundEnabled) || showDocScheduleFluidBackground"
      :class="{ 'doc-schedule-mesh': showDocScheduleFluidBackground }"
      :paused="isMobileSidebarOpen"
    />
    <header
      class="mobile-app-bar"
      :class="{ 'has-page-shortcuts': ['home', 'personal-todo', 'weather', 'calendar'].includes(activeKey) }"
      :inert="isMobileSidebarOpen ? '' : null"
    >
      <button
        ref="mobileMenuButtonRef"
        type="button"
        class="mobile-menu-button"
        aria-label="打开主菜单"
        aria-controls="main-sidebar"
        :aria-expanded="isMobileSidebarOpen"
        @click="openMobileSidebar"
      >
        <Menu :size="21" stroke-width="2" />
      </button>
      <div class="mobile-app-brand">
        <span
          class="mobile-app-logo"
          :class="{ 'is-stock-shortcut-enabled': allowedMenuKeySet.has('stock') }"
          :title="allowedMenuKeySet.has('stock') ? '双击进入股票实时' : undefined"
          @pointerup="handleMobileStockShortcutPointerUp"
          @pointercancel="resetMobileStockShortcutTap"
          @dblclick.prevent="handleMobileStockShortcutDoubleClick"
        >Ma</span>
        <span class="mobile-app-brand-text min-w-0">
          <strong>{{ activeKey === 'personal-todo' ? '个人待办' : "Ma's妙妙屋" }}</strong>
          <small v-if="activeKey !== 'personal-todo'">{{ activeItem.label }}</small>
        </span>
      </div>
      <button
        v-if="['personal-todo', 'weather', 'calendar'].includes(activeKey) && canAccessRoute('home')"
        type="button"
        class="mobile-page-quick-switch"
        aria-label="返回主页"
        title="返回主页"
        @click="setActiveRoute('home')"
      >
        <Home :size="17" stroke-width="2" aria-hidden="true" />
        <span class="mobile-quick-switch-text">主页</span>
      </button>
      <button
        v-if="mobileQuickSwitchItem"
        type="button"
        class="mobile-page-quick-switch"
        :aria-label="mobileQuickSwitchItem.accessibleLabel"
        :title="mobileQuickSwitchItem.accessibleLabel"
        :disabled="activeKey === 'calendar' && !routedPageRef?.openTodos"
        @click="activeKey === 'calendar' ? routedPageRef.openTodos() : setActiveRoute(mobileQuickSwitchItem.key)"
      >
        <component :is="mobileQuickSwitchItem.icon" :size="17" stroke-width="2" aria-hidden="true" />
        <span class="mobile-quick-switch-text">{{ mobileQuickSwitchItem.label }}</span>
      </button>
      <button
        v-if="['home', 'personal-todo'].includes(activeKey) && allowedMenuKeySet.has('weather')"
        type="button"
        class="mobile-page-quick-switch mobile-weather-shortcut"
        aria-label="查看天气预报"
        title="天气预报"
        @click="setActiveRoute('weather')"
      >
        <CloudSun :size="17" stroke-width="2" aria-hidden="true" />
        <span class="mobile-quick-switch-text">天气</span>
      </button>
      <button
        v-if="activeKey === 'personal-todo' && canAccessRoute('calendar')"
        type="button"
        class="mobile-page-quick-switch mobile-calendar-shortcut"
        aria-label="打开日历"
        title="在日历查看所选日期"
        :disabled="!routedPageRef?.openCalendar"
        @click="routedPageRef.openCalendar()"
      >
        <CalendarDays :size="17" aria-hidden="true" />
        <span class="mobile-quick-switch-text">日历</span>
      </button>
      <NotificationCenter
        class="mobile-topbar-notification"
        :user-id="Number(currentUser?.id || 0)"
        :session-token="sessionToken"
        variant="topbar"
        @open-todo="openTodoNotification"
        @open-calendar="openCalendarReminder"
      />
    </header>

    <Transition name="mobile-sidebar-fade">
      <button
        v-if="isMobileSidebarOpen"
        type="button"
        class="mobile-sidebar-backdrop"
        aria-label="关闭主菜单"
        @click="closeMobileSidebar()"
      ></button>
    </Transition>

    <aside id="main-sidebar" class="sidebar" :class="{ 'is-mobile-open': isMobileSidebarOpen }">
      <div class="sidebar-brand">
        <div class="sidebar-logo cursor-pointer select-none" @dblclick="handleStockShortcutToggle">Ma</div>
        <div>
          <p class="sidebar-title">Ma's妙妙屋</p>
          <p class="sidebar-caption">米斯卡！穆斯卡！</p>
        </div>
        <button
          ref="mobileSidebarCloseRef"
          type="button"
          class="mobile-sidebar-close"
          aria-label="关闭主菜单"
          @click="closeMobileSidebar()"
        >
          <X :size="20" stroke-width="2" />
        </button>
      </div>

      <nav class="sidebar-menu" aria-label="主菜单">
        <SidebarMenuTree
          :nodes="sidebarMenuTree"
          :active-key="activeItem.key"
          :collapsed-keys="collapsedMenuKeyList"
          @navigate="handleSidebarNavigate"
          @toggle="toggleMenuGroup"
        />
      </nav>

      <div class="flex-grow"></div>

      <SidebarPetHost v-if="allowedSidebarPets.length > 0" :pets="allowedSidebarPets" :session="petSession" :storage-scope="storageScope" :active="!isHomeStandby" @open-room="openCompanionRoom" />

      <CodexQuotaCard
        v-if="showCodexQuota"
        :session-token="sessionToken"
        :refresh-minutes="codexQuotaRefreshMinutes"
      />

      <div v-if="pageCycleStatus.running && activeKey !== 'page-cycle'" class="page-cycle-background">
        <button class="page-cycle-return" type="button" :aria-label="pageCycleProgressTitle" :title="pageCycleProgressTitle" @click="handleSidebarNavigate('page-cycle')">
          <strong>{{ pageCycleStatus.mode === 'preview' ? '预览' : '访问' }}</strong>
          <span v-if="pageCycleStatus.mode === 'preview'" class="page-cycle-preview-label">手动关闭</span>
          <span v-else class="page-cycle-count"><b>{{ formatPageCycleCount(pageCycleStatus.attempts) }}</b><span class="page-cycle-count-divider">/</span><span>{{ pageCycleStatus.totalVisitsLimit == null ? '不限' : formatPageCycleCount(pageCycleStatus.totalVisitsLimit) }}</span><small>次</small></span>
        </button>
        <button class="page-cycle-background-stop" type="button" :aria-label="pageCycleStatus.mode === 'preview' ? '关闭后台预览' : '停止后台页面访问'" :title="pageCycleStatus.mode === 'preview' ? '关闭后台预览' : '停止后台页面访问'" @click="pageCycleViewRef?.stop()"><X :size="18" aria-hidden="true" /></button>
      </div>

      <NotificationCenter
        class="sidebar-notification-center"
        :user-id="Number(currentUser?.id || 0)"
        :session-token="sessionToken"
        variant="sidebar"
        @open-todo="openTodoNotification"
        @open-calendar="openCalendarReminder"
      />

      <div v-if="currentUser" class="sidebar-user-card">
        <div class="sidebar-user-info-wrapper">
          <button class="user-avatar menstrual-privacy-button" type="button" title="个人数据清理" aria-label="个人数据清理" @click="openMenstrualClear">
            {{ currentUser.displayName ? currentUser.displayName[0].toUpperCase() : currentUser.username[0].toUpperCase() }}
          </button>
          <div class="user-info">
            <p class="user-name" :title="currentUser.displayName || currentUser.username">
              {{ currentUser.displayName || currentUser.username }}
            </p>
            <p class="user-role" :title="currentUser.roleName || '系统用户'">
              {{ currentUser.roleName || "系统用户" }}
            </p>
          </div>
        </div>
        <div class="sidebar-user-actions">
          <button
            class="sidebar-refresh-button"
            type="button"
            :title="pageRefreshLoading ? '正在强制刷新页面…' : '强制刷新页面（清除缓存获取最新样式）'"
            aria-label="强制刷新页面，清除缓存获取最新样式"
            :aria-busy="pageRefreshLoading ? 'true' : 'false'"
            :disabled="pageRefreshLoading"
            @click="handleForceRefreshPage"
          >
            <RefreshCw :size="15" stroke-width="2" :class="{ 'is-spinning': pageRefreshLoading }" aria-hidden="true" />
          </button>
          <button class="sidebar-logout-button" type="button" title="退出登录" aria-label="退出登录" @click="handleLogout">
            <LogOut :size="16" stroke-width="2" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>

    <div
      class="workspace"
      :class="{
        'headerless-workspace': ['calendar', 'doc-schedule', 'personal-todo', 'accounting', 'stock', 'ai-chat', 'page-cycle', 'menstrual-cycle', 'notes', 'text-diff', 'pixel-pet', 'weather'].includes(activeKey) && !isGameActive,
        'is-text-diff-workspace': activeKey === 'text-diff',
        'is-personal-todo-workspace': activeKey === 'personal-todo',
        'is-calendar-workspace': activeKey === 'calendar',
        'is-doc-schedule-workspace': activeKey === 'doc-schedule',
        'is-accounting-workspace': activeKey === 'accounting',
        'is-menstrual-workspace': activeKey === 'menstrual-cycle',
        'is-pet-workspace': activeKey === 'pixel-pet',
        'is-ai-chat-workspace': activeKey === 'ai-chat',
        'is-notes-workspace': activeKey === 'notes',
        'is-page-cycle-workspace': activeKey === 'page-cycle',
        'is-home-workspace': activeKey === 'home',
        'is-weather-workspace': activeKey === 'weather'
      }"
      :inert="isMobileSidebarOpen ? '' : null"
    >
      <nav v-if="isGameActive" class="game-dock" aria-label="小游戏切换">
        <span class="game-dock-caption">休息一下</span>
        <button
          v-for="game in gameDockItems"
          :key="game.key"
          class="game-dock-button"
          :class="{ active: activeKey === game.key }"
          type="button"
          :disabled="!game.enabled"
          :aria-pressed="activeKey === game.key"
          @click="setActiveRoute(game.key)"
        >
          <component :is="game.icon" :size="14" stroke-width="2" />
          {{ game.label }}
        </button>
        <span class="game-dock-divider" aria-hidden="true"></span>
        <button
          class="game-dock-button game-dock-home"
          type="button"
          aria-label="返回主页"
          title="返回主页"
          @click="setActiveRoute('home')"
        >
          <Home :size="14" stroke-width="2" />
          主页
        </button>
      </nav>
      <header
        v-if="!['calendar', 'doc-schedule', 'personal-todo', 'accounting', 'stock', 'ai-chat', 'minesweeper', 'page-cycle', 'menstrual-cycle', 'notes', 'text-diff', 'pixel-pet', 'weather'].includes(activeKey) && !isGameActive"
        class="topbar"
      >
        <div>
          <h1>{{ activeItem.label }}</h1>
          <p>{{ activeItem.description }}</p>
        </div>
        <div class="topbar-actions">
          <ThemeSwitcher v-if="activeKey === 'home'" class="home-theme-switcher" compact icon-only />
          <LaunchPageSettings v-if="activeKey === 'home'" :session-token="sessionToken" :can-access="canAccessRoute" @saved="emit('refresh-user')" />
          <FluidBackgroundToggle
            v-if="activeKey === 'home'"
            :enabled="fluidBackgroundEnabled"
            :disabled="fluidBackgroundSaving"
            @toggle="toggleFluidBackground"
          />
          <button
            v-if="activeKey === 'home' && canAccessGames"
            class="topbar-icon-button"
            type="button"
            aria-label="休息一下"
            title="休息一下"
            @click="setActiveRoute('minesweeper')"
          >
            <Coffee :size="17" stroke-width="1.9" />
          </button>
          <button
            v-if="activeKey === 'home'"
            class="topbar-icon-button home-standby-button"
            type="button"
            aria-label="进入主页待机全屏"
            title="待机全屏"
            @click="enterHomeStandby"
          >
            <Maximize2 :size="18" stroke-width="2" />
          </button>
        </div>
      </header>

      <RouterView v-if="canAccessRoute(activeKey)" v-slot="{ Component }">
        <component
          :is="Component"
          ref="routedPageRef"
          :key="sessionToken + ':' + storageScope + ':' + activeKey"
          v-bind="routedPageBindings.props"
          v-on="routedPageBindings.events"
        />
      </RouterView>
      <div v-else class="flex flex-col items-center gap-3 p-6" role="status" aria-live="polite">
        <template v-if="navigationError">
          <p>页面加载失败，请重试。</p>
          <button type="button" class="btn btn-primary" aria-label="重新加载可访问页面" :disabled="navigationPending" @click="retryAccessiblePage">重新加载</button>
        </template>
        <span v-else class="loading loading-ring loading-lg text-primary" aria-label="正在切换页面"></span>
      </div>
      <AsyncPageHost
        v-if="textDiffOpened && canAccessRoute('text-diff')"
        v-show="activeKey === 'text-diff'"
        :key="storageScope"
        :loader="loadTextDiffPage"
        label="差异对比"
        :active="activeKey === 'text-diff'"
      />
      <PageCycleView
        v-if="pageCycleOpened && canAccessRoute('page-cycle')"
        v-show="activeKey === 'page-cycle'"
        ref="pageCycleViewRef"
        :key="storageScope"
        :storage-scope="storageScope"
        :active="activeKey === 'page-cycle'"
        @status-change="pageCycleStatus = $event"
      />
    </div>

    <AgendaNotificationDetail v-if="activeNotice" :key="[sessionToken, activeKey, activeNotice, route.query.workspaceId].join('/')"
      :session-token="sessionToken" :notice-id="activeNotice" :workspace-id="route.query.workspaceId"
      @close="updateNoticeRoute()" @located="updateNoticeRoute" />
    <MenstrualDataClear v-if="showMenstrualClear" :key="sessionToken" :session-token="sessionToken" :current-user="currentUser" @close="showMenstrualClear = false" @cleared="onMenstrualCleared" />
    <button
      v-if="isHomeStandby"
      class="standby-exit-button"
      type="button"
      aria-label="退出主页待机全屏"
      title="退出全屏"
      @click="exitHomeStandby"
    >
      <Minimize2 :size="20" stroke-width="2" />
    </button>
  <PetGlobalFeedback :session="petSession" :room-active="activeKey === 'pixel-pet'" />
  </section>
  <div v-else class="min-h-screen grid place-items-center" role="status" aria-live="polite">
    <div v-if="navigationError" class="flex flex-col items-center gap-3">
      <p>页面加载失败，请重试。</p>
      <button type="button" class="btn btn-primary" :disabled="navigationPending" @click="initializeNavigation">重新加载</button>
    </div>
    <span v-else class="loading loading-ring loading-lg text-primary" aria-label="正在加载菜单和页面"></span>
  </div>
</template>

<style scoped>
.doc-schedule-mesh {
  background:
    radial-gradient(ellipse at 15% 18%, #cbe8ff, transparent 58%),
    radial-gradient(ellipse at 82% 22%, #d6b8ff, transparent 62%),
    radial-gradient(ellipse at 35% 92%, #6de3cf, transparent 64%),
    #e4edfc;
}

html.dark .doc-schedule-mesh {
  background:
    radial-gradient(ellipse at 12% 16%, #0a4750, transparent 58%),
    radial-gradient(ellipse at 79% 23%, #2d1d54, transparent 62%),
    radial-gradient(ellipse at 55% 84%, #13356b, transparent 64%),
    #050c18;
}

@media (max-width: 480px) {
  .mobile-app-bar.has-page-shortcuts {
    gap: 6px;
  }

  .has-page-shortcuts .mobile-page-quick-switch {
    min-width: 44px;
    flex-direction: column;
    gap: 2px;
    padding: 2px 4px;
  }

  .has-page-shortcuts .mobile-quick-switch-text {
    font-size: 12px;
    line-height: 1.2;
  }
}

@media (max-width: 520px) {
  .mobile-app-bar:has(.mobile-calendar-shortcut) {
    gap: 4px;
  }
  .mobile-app-bar:has(.mobile-calendar-shortcut) .mobile-page-quick-switch {
    min-width: 44px;
    padding: 2px 4px;
    flex-direction: column;
    gap: 2px;
  }
}
@media (max-width: 425px) {
  .mobile-app-bar:has(.mobile-calendar-shortcut) .mobile-app-brand-text {
    display: none;
  }
}
@media (max-width: 345px) {
  .mobile-app-bar:has(.mobile-calendar-shortcut) .mobile-app-brand {
    display: none;
  }
  .mobile-app-bar:has(.mobile-calendar-shortcut) {
    justify-content: space-between;
  }
}

@media (max-width: 360px) {
  .has-page-shortcuts .mobile-app-brand-text {
    display: none;
  }
}

.workspace.is-text-diff-workspace { display:flex; flex-direction:column; min-height:0; padding:20px 24px; }
@media (max-width:820px) {
  .app-shell.is-viewport-workbench-shell .workspace.is-text-diff-workspace { height:100%; min-height:0; overflow:hidden; padding:0; }
}
.menstrual-privacy-button { min-width:44px; min-height:44px; border:0; cursor:pointer; }
.menstrual-privacy-button:focus-visible { outline:2px solid currentColor; outline-offset:3px; }
.page-cycle-background { display: grid; grid-template-columns: minmax(0, 1fr) 44px; flex-shrink: 0; gap: 4px; margin-bottom: 8px; border: 1px solid #b7d9d3; border-radius: 8px; background: #edf8f5; color: #0f766e; }
.page-cycle-background button { min-width: 0; min-height: 44px; border: 0; background: transparent; color: inherit; cursor: pointer; border-radius: 7px; }
.page-cycle-return { display: flex; align-items: center; gap: 6px; padding: 6px 8px; text-align: left; white-space: nowrap; }
.page-cycle-return strong { flex-shrink: 0; font-size: 11px; }
.page-cycle-count { display: inline-flex; align-items: baseline; gap: 3px; min-width: 0; font-size: 11px; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
.page-cycle-count b { font-weight: 750; }
.page-cycle-count-divider, .page-cycle-count small { opacity: .7; font-size: 10px; }
.page-cycle-preview-label { font-size: 11px; }
.page-cycle-background-stop { display: grid; place-items: center; }
.page-cycle-background button:hover { background: rgb(15 118 110 / .1); }
.page-cycle-background button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
:global(html.dark .page-cycle-background) { background: #18332f; border-color: #335b53; color: #5eead4; }

.workspace.is-pet-workspace { display:flex; flex-direction:column; min-height:0; overflow:hidden; padding:0; }
@media (max-width:768px) {
  .app-shell.is-viewport-workbench-shell .workspace.is-pet-workspace {
    flex:1; min-height:0; height:auto; max-height:none; overflow:hidden; padding:0;
  }
}
</style>
