import { computed, ref } from "vue";
import { ACTIVE_USERNAME_STORAGE_KEY, getThemeSettings } from "./api/client.js";
import {
  getScopedStorageItem,
  getScopedStorageKey,
  normalizeStorageScope,
  setScopedStorageItem
} from "./utils/userStorage.js";

export const THEME_MODES = Object.freeze(["auto", "light", "dark"]);
export const THEME_MODE_STORAGE_KEY = "ma_light_app_theme_mode";
export const THEME_SCHEDULE_STORAGE_KEY = "ma_light_app_theme_schedule";
export const THEME_CHANGE_EVENT = "ma-light-app:theme-change";

const THEME_BROWSER_COLORS = Object.freeze({
  light: "#f6f8fb",
  dark: "#020617"
});

export const DEFAULT_THEME_SCHEDULE = Object.freeze({
  enabled: false,
  darkStart: "19:00",
  darkEnd: "07:00",
  timeZone: "Asia/Shanghai"
});

const TIME_TEXT_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const SCHEDULE_REFRESH_MS = 5 * 60 * 1000;

function getLocalStorageItem(key) {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setLocalStorageItem(key, value) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Theme changes still apply for the current page when storage is unavailable.
  }
}

const initialScope = getLocalStorageItem(ACTIVE_USERNAME_STORAGE_KEY) || "anonymous";

export const themeScope = ref(normalizeStorageScope(initialScope));
export const themeMode = ref("auto");
export const resolvedTheme = ref("light");
export const themeSchedule = ref(readCachedSchedule());
export const isDark = computed(() => resolvedTheme.value === "dark");

let themeCheckTimerId = 0;
let scheduleRefreshTimerId = 0;
let controllerStarted = false;
let scheduleRequestVersion = 0;

function normalizeMode(value) {
  return THEME_MODES.includes(value) ? value : "auto";
}

export function normalizeThemeSchedule(value) {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_THEME_SCHEDULE };
  }

  const darkStart = TIME_TEXT_PATTERN.test(value.darkStart)
    ? value.darkStart
    : DEFAULT_THEME_SCHEDULE.darkStart;
  const darkEnd = TIME_TEXT_PATTERN.test(value.darkEnd)
    ? value.darkEnd
    : DEFAULT_THEME_SCHEDULE.darkEnd;

  if (darkStart === darkEnd) {
    return { ...DEFAULT_THEME_SCHEDULE };
  }

  return {
    enabled: value.enabled === true,
    darkStart,
    darkEnd,
    timeZone: DEFAULT_THEME_SCHEDULE.timeZone
  };
}

function readCachedSchedule() {
  try {
    return normalizeThemeSchedule(JSON.parse(getLocalStorageItem(THEME_SCHEDULE_STORAGE_KEY) || "null"));
  } catch {
    return { ...DEFAULT_THEME_SCHEDULE };
  }
}

function getMinutesInTimeZone(date, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(date);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    const minute = Number(parts.find((part) => part.type === "minute")?.value);
    if (Number.isInteger(hour) && Number.isInteger(minute)) {
      return hour * 60 + minute;
    }
  } catch {
    // Invalid or unsupported time zones fall back to the browser clock.
  }

  return date.getHours() * 60 + date.getMinutes();
}

function timeTextToMinutes(value) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function isDarkAt(date, schedule = themeSchedule.value) {
  const normalized = normalizeThemeSchedule(schedule);
  if (!normalized.enabled) {
    return false;
  }

  const nowMinutes = getMinutesInTimeZone(date, normalized.timeZone);
  const startMinutes = timeTextToMinutes(normalized.darkStart);
  const endMinutes = timeTextToMinutes(normalized.darkEnd);

  return startMinutes < endMinutes
    ? nowMinutes >= startMinutes && nowMinutes < endMinutes
    : nowMinutes >= startMinutes || nowMinutes < endMinutes;
}

export function resolveTheme(mode = themeMode.value, schedule = themeSchedule.value, date = new Date()) {
  if (mode === "dark") {
    return "dark";
  }
  if (mode === "light") {
    return "light";
  }
  return isDarkAt(date, schedule) ? "dark" : "light";
}

export function applyTheme(date = new Date()) {
  const nextTheme = resolveTheme(themeMode.value, themeSchedule.value, date);
  const changed = resolvedTheme.value !== nextTheme;
  resolvedTheme.value = nextTheme;

  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.toggle("dark", nextTheme === "dark");
    root.dataset.theme = nextTheme === "dark" ? "maDark" : "maLight";
    root.style.colorScheme = nextTheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_BROWSER_COLORS[nextTheme]);
  }

  if (changed && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, {
      detail: { mode: themeMode.value, resolvedTheme: nextTheme }
    }));
  }

  return nextTheme;
}

export function setThemeScope(scope) {
  themeScope.value = normalizeStorageScope(scope);
  try {
    themeMode.value = normalizeMode(getScopedStorageItem(THEME_MODE_STORAGE_KEY, themeScope.value));
  } catch {
    themeMode.value = "auto";
  }
  applyTheme();
}

export function setThemeMode(mode) {
  const normalized = normalizeMode(mode);
  themeMode.value = normalized;
  try {
    setScopedStorageItem(THEME_MODE_STORAGE_KEY, themeScope.value, normalized);
  } catch {
    // Keep the in-memory preference when storage is unavailable.
  }
  applyTheme();
}

function commitThemeSchedule(schedule) {
  const normalized = normalizeThemeSchedule(schedule);
  themeSchedule.value = normalized;
  setLocalStorageItem(THEME_SCHEDULE_STORAGE_KEY, JSON.stringify(normalized));
  applyTheme();
  return normalized;
}

export function setThemeSchedule(schedule) {
  scheduleRequestVersion += 1;
  return commitThemeSchedule(schedule);
}

export async function refreshThemeSchedule() {
  const requestVersion = ++scheduleRequestVersion;
  try {
    const schedule = await getThemeSettings();
    if (requestVersion !== scheduleRequestVersion) {
      return themeSchedule.value;
    }
    return commitThemeSchedule(schedule);
  } catch {
    if (requestVersion === scheduleRequestVersion) {
      applyTheme();
    }
    return themeSchedule.value;
  }
}

function handleVisibilityChange() {
  if (!document.hidden) {
    applyTheme();
    void refreshThemeSchedule();
  }
}

function handleStorage(event) {
  if (event.key === THEME_SCHEDULE_STORAGE_KEY) {
    scheduleRequestVersion += 1;
    themeSchedule.value = readCachedSchedule();
    applyTheme();
    return;
  }

  if (event.key === getScopedStorageKey(THEME_MODE_STORAGE_KEY, themeScope.value)) {
    themeMode.value = normalizeMode(event.newValue);
    applyTheme();
  }
}

export function initializeTheme() {
  setThemeScope(themeScope.value);
  themeSchedule.value = readCachedSchedule();
  applyTheme();
}

function scheduleNextThemeCheck() {
  const delay = 60 * 1000 - (Date.now() % (60 * 1000)) + 50;
  themeCheckTimerId = window.setTimeout(() => {
    applyTheme();
    scheduleNextThemeCheck();
  }, delay);
}

export function startThemeController() {
  if (controllerStarted || typeof window === "undefined") {
    return;
  }

  controllerStarted = true;
  applyTheme();
  void refreshThemeSchedule();
  scheduleNextThemeCheck();
  scheduleRefreshTimerId = window.setInterval(() => void refreshThemeSchedule(), SCHEDULE_REFRESH_MS);
  window.addEventListener("focus", refreshThemeSchedule);
  window.addEventListener("storage", handleStorage);
  document.addEventListener("visibilitychange", handleVisibilityChange);
}

export function stopThemeController() {
  if (!controllerStarted || typeof window === "undefined") {
    return;
  }

  controllerStarted = false;
  window.clearTimeout(themeCheckTimerId);
  window.clearInterval(scheduleRefreshTimerId);
  themeCheckTimerId = 0;
  scheduleRefreshTimerId = 0;
  window.removeEventListener("focus", refreshThemeSchedule);
  window.removeEventListener("storage", handleStorage);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
}
