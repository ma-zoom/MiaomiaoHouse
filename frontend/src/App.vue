<script setup>
import { onBeforeUnmount, onMounted, ref, computed } from "vue";
import {
  ACTIVE_USERNAME_STORAGE_KEY,
  AUTH_EXPIRED_EVENT,
  checkHealth,
  getCurrentUser,
  getTokenStorageKey,
  login,
  logout,
  TOKEN_STORAGE_KEY
} from "./api/client.js";
import AppShell from "./components/AppShell.vue";
import AppToastHost from "./components/AppToastHost.vue";
import LoginView from "./components/LoginView.vue";
import DeferredLoginParticles from "./components/DeferredLoginParticles.vue";
import { LOGIN_EXIT_DURATION_MS } from "./utils/loginParticleEffects.js";
import { getDevAutoLoginCredentials } from "./utils/devAutoLogin.js";
import { clearAppToasts } from "./utils/appToast.js";
import { cancelDevicePushOperations, disableDevicePush } from "./utils/deviceNotifications.js";
import { getStorageItem, removeStorageItem, setStorageItem } from "./utils/userStorage.js";
import { setThemeScope, startThemeController, stopThemeController } from "./theme.js";

const idleTimeoutMs = ref(10 * 60 * 1000);
const REFRESH_THROTTLE_MS = 60 * 1000;
const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "touchstart", "scroll"];

function getInitialSessionToken() {
  const activeUsername = getStorageItem(ACTIVE_USERNAME_STORAGE_KEY);
  if (activeUsername) {
    return getStorageItem(getTokenStorageKey(activeUsername)) || "";
  }

  return getStorageItem(TOKEN_STORAGE_KEY) || "";
}

const sessionToken = ref(getInitialSessionToken());
const currentUser = ref(null);
const isBooting = ref(true);
const isAuthenticated = ref(false);
const isSubmitting = ref(false);
const isLoginExiting = ref(false);
const loginError = ref("");
const sessionNotice = ref("");

let idleTimerId = 0;
let lastRefreshAt = 0;
let isRefreshing = false;
let loginExitTimerId = null;

function finishLoginExit() {
  if (loginExitTimerId !== null) {
    window.clearTimeout(loginExitTimerId);
    loginExitTimerId = null;
  }
  isLoginExiting.value = false;
}

function startLoginExit() {
  finishLoginExit();
  if (isBooting.value || document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  isLoginExiting.value = true;
  loginExitTimerId = window.setTimeout(finishLoginExit, LOGIN_EXIT_DURATION_MS);
}

function clearIdleTimer() {
  if (idleTimerId) {
    window.clearTimeout(idleTimerId);
    idleTimerId = 0;
  }
}

function resetIdleTimer() {
  clearIdleTimer();

  if (!isAuthenticated.value) {
    return;
  }

  idleTimerId = window.setTimeout(() => {
    const minutes = Math.round(idleTimeoutMs.value / (60 * 1000));
    clearSession(`超过 ${minutes} 分钟未操作，请重新登录。`);
  }, idleTimeoutMs.value);
}

function clearSession(message = "") {
  finishLoginExit();
  cancelDevicePushOperations();
  clearAppToasts();
  const username = currentUser.value?.username || getStorageItem(ACTIVE_USERNAME_STORAGE_KEY);
  sessionToken.value = "";
  currentUser.value = null;
  isAuthenticated.value = false;
  lastRefreshAt = 0;
  if (username) {
    removeStorageItem(getTokenStorageKey(username));
  }
  removeStorageItem(TOKEN_STORAGE_KEY);
  removeStorageItem(ACTIVE_USERNAME_STORAGE_KEY);
  setThemeScope("anonymous");
  clearIdleTimer();
  sessionNotice.value = message;
}

function handleUnauthorized(event) {
  const { token, message } = event.detail || {};

  // 忽略旧请求的迟到响应，防止其清理后续新登录建立的会话。
  if (token && token !== sessionToken.value) {
    return;
  }

  clearSession(message || "登录已失效，请重新登录。");
}

function persistSession(result) {
  sessionToken.value = result.token;
  currentUser.value = result.user;

  if (result.user?.username) {
    setStorageItem(ACTIVE_USERNAME_STORAGE_KEY, result.user.username);
    setStorageItem(getTokenStorageKey(result.user.username), result.token);
    removeStorageItem(TOKEN_STORAGE_KEY);
    setThemeScope(result.user.username);
  }
}

async function refreshSession(force = false) {
  if (!sessionToken.value) {
    clearSession();
    return;
  }

  if (!force && Date.now() - lastRefreshAt < REFRESH_THROTTLE_MS) {
    return;
  }

  if (isRefreshing) {
    return;
  }

  const requestToken = sessionToken.value;
  isRefreshing = true;
  try {
    const user = await getCurrentUser(requestToken);
    if (sessionToken.value !== requestToken) {
      return;
    }
    if (user && typeof user.expiresInSeconds === "number") {
      idleTimeoutMs.value = user.expiresInSeconds * 1000;
    }
    currentUser.value = user.user;
    if (user.user?.username) {
      setStorageItem(ACTIVE_USERNAME_STORAGE_KEY, user.user.username);
      setStorageItem(getTokenStorageKey(user.user.username), requestToken);
      removeStorageItem(TOKEN_STORAGE_KEY);
      setThemeScope(user.user.username);
    }
    isAuthenticated.value = true;
    lastRefreshAt = Date.now();
    resetIdleTimer();
  } catch (error) {
    // 仅 401（token 真失效）才清除会话；网络错误/5xx（如后端未就绪）保留登录态，等待恢复
    if (sessionToken.value === requestToken && error.status === 401) {
      clearSession(error.message || "登录已失效，请重新登录。");
    }
  } finally {
    isRefreshing = false;
  }
}

function handleActivity() {
  if (!isAuthenticated.value) {
    return;
  }

  resetIdleTimer();
  void refreshSession(false);
}

async function handleLogin(credentials) {
  if (isSubmitting.value || isAuthenticated.value) return;
  isSubmitting.value = true;
  loginError.value = "";
  sessionNotice.value = "";

  try {
    const result = await login(credentials);
    persistSession(result);
    if (result && typeof result.expiresInSeconds === "number") {
      idleTimeoutMs.value = result.expiresInSeconds * 1000;
    }
    startLoginExit();
    isAuthenticated.value = true;
    lastRefreshAt = Date.now();
    resetIdleTimer();
  } catch (error) {
    // 区分错误类型：401 是凭证问题；网络错误/5xx 提示服务未就绪，避免误导
    if (error.isNetworkError || error.status === 0) {
      loginError.value = "无法连接到服务器，请确认后端服务已启动。";
    } else if (error.status === 503) {
      loginError.value = "服务暂未就绪（数据库初始化中），请稍后重试。";
    } else {
      loginError.value = error.message || "登录失败，请稍后重试。";
    }
  } finally {
    isSubmitting.value = false;
  }
}

const sessionIdleMinutes = computed(() => Math.round(idleTimeoutMs.value / (60 * 1000)));

async function handleLogout() {
  const token = sessionToken.value;

  try {
    if (token) {
      await disableDevicePush(token).catch(() => {});
      await logout(token);
    }
  } finally {
    clearSession("已退出登录。");
  }
}

// 等待后端就绪：每 2s 探测一次 /api/health，最多等待 60s，超时后放行走原有流程（由登录页错误提示兜底）
const HEALTH_POLL_INTERVAL_MS = 2000;
const HEALTH_WAIT_TIMEOUT_MS = 60000;

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function waitForBackendReady() {
  const deadline = Date.now() + HEALTH_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await checkHealth()) {
      return true;
    }
    await delay(HEALTH_POLL_INTERVAL_MS);
  }
  return false;
}

onMounted(async () => {
  startThemeController();
  window.addEventListener(AUTH_EXPIRED_EVENT, handleUnauthorized);
  ACTIVITY_EVENTS.forEach((eventName) => {
    window.addEventListener(eventName, handleActivity, { passive: true });
  });

  await waitForBackendReady();

  if (sessionToken.value) {
    await refreshSession(true);
  } else {
    clearSession();
  }

  if (!isAuthenticated.value) {
    const devCredentials = getDevAutoLoginCredentials();
    if (devCredentials) {
      await handleLogin(devCredentials);
    }
  }

  // 登录呈现只等待会话恢复；业务页面的加载与重试由 AppShell 负责。
  isBooting.value = false;
});

onBeforeUnmount(() => {
  finishLoginExit();
  stopThemeController();
  clearIdleTimer();
  window.removeEventListener(AUTH_EXPIRED_EVENT, handleUnauthorized);
  ACTIVITY_EVENTS.forEach((eventName) => {
    window.removeEventListener(eventName, handleActivity);
  });
});
</script>

<template>
  <main class="min-h-screen bg-app text-slate-900">
    <div v-if="isBooting" class="boot-screen login-screen">
      <DeferredLoginParticles :defer="!!sessionToken" :interactive="false" center-selector=".boot-loading-indicator" />
      <div class="boot-status" role="status" aria-live="polite" aria-atomic="true">
        <span class="boot-loading-indicator loading loading-ring loading-lg text-primary" aria-hidden="true"></span>
        <p class="text-sm">正在连接后端服务...</p>
      </div>
    </div>

    <AppShell
      v-else-if="isAuthenticated"
      :key="sessionToken + ':' + currentUser?.id"
      :session-token="sessionToken"
      :current-user="currentUser"
      :session-idle-minutes="sessionIdleMinutes"
      @logout="handleLogout"
      @refresh-user="refreshSession(true)"
    />

    <LoginView
      v-if="!isBooting && (!isAuthenticated || isLoginExiting)"
      :error="loginError"
      :notice="sessionNotice"
      :submitting="isSubmitting"
      :succeeded="isLoginExiting"
      @submit="handleLogin"
    />

    <AppToastHost />
  </main>
</template>

<style scoped>
.boot-status {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  padding: 24px;
  border-radius: 16px;
  color: #475569;
  background: rgba(255, 255, 255, 0.86);
}

html.dark .boot-status {
  color: #cbd5e1;
  background: rgba(2, 6, 23, 0.86);
}
</style>
