<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { KeyRound, LockKeyhole, LogIn, RefreshCw, ShieldCheck, UserRound, X } from "@lucide/vue";
import { generateDynamicToken } from "../utils/dynamicToken.js";
import LoginParticleBackground from "./LoginParticleBackground.vue";
import AppToastHost from "./AppToastHost.vue";
import ThemeSwitcher from "./ThemeSwitcher.vue";
import { LOGIN_EXIT_DURATION_MS, LOGIN_ERROR_DURATION_MS } from "../utils/loginParticleEffects.js";
import { dismissAppToast, showAppToast } from "../utils/appToast.js";
import { forceRefreshCurrentPage } from "../utils/forceRefreshPage.js";

const TOKEN_REVEAL_DURATION_MS = 2000;
const TOKEN_LONG_PRESS_MS = 1200;
const TOKEN_LONG_PRESS_MOVE_PX = 12;
const LOGIN_FEEDBACK_KEY = "login-feedback";
const LOGIN_REFRESH_KEY = "login-page-refresh";
const pageRefreshLoading = ref(false);

const props = defineProps({
  error: {
    type: String,
    default: ""
  },
  notice: {
    type: String,
    default: ""
  },
  submitting: {
    type: Boolean,
    default: false
  },
  succeeded: {
    type: Boolean,
    default: false
  }
});

const emit = defineEmits(["submit"]);
const isErrorFeedbackActive = ref(false);
let errorFeedbackTimer = null;

function clearErrorFeedback() {
  if (errorFeedbackTimer !== null) window.clearTimeout(errorFeedbackTimer);
  errorFeedbackTimer = null;
  isErrorFeedbackActive.value = false;
}

watch(
  () => [props.error, props.submitting, props.succeeded],
  ([error, submitting, succeeded]) => {
    clearErrorFeedback();
    if (!error || submitting || succeeded) return;
    isErrorFeedbackActive.value = true;
    errorFeedbackTimer = window.setTimeout(clearErrorFeedback, LOGIN_ERROR_DURATION_MS);
  },
  { immediate: true }
);

watch(
  () => [props.error, props.notice, props.succeeded],
  ([error, notice, succeeded]) => {
    const message = succeeded ? "" : error || notice;
    if (!message) {
      dismissAppToast(LOGIN_FEEDBACK_KEY);
      return;
    }
    showAppToast(message, { key: LOGIN_FEEDBACK_KEY, type: error ? "error" : "info", placement: "login" });
  },
  { immediate: true }
);

const username = ref("");
const mamaToken = ref("");
const tokenToastValue = ref("");
const isTokenToastVisible = ref(false);
const mamaPassword = ref("");
const password = ref("");
const isHovered = ref(false);
const isInputHovered = ref(false);
const hoveredField = ref("");
const touchInteraction = ref(false);
const focusedField = ref("");
const loginPressed = ref(false);
const activeParticleField = computed(() => touchInteraction.value
  ? (loginPressed.value ? "login" : focusedField.value)
  : hoveredField.value);
const isInputFocused = ref(false);
const isInputActive = computed(() => isInputHovered.value || isInputFocused.value);
let tokenRevealTimer = null;
let tokenLongPressTimer = null;
let tokenLongPressPointerId = null;
let tokenLongPressStartX = 0;
let tokenLongPressStartY = 0;
let loginPressTimer = null;
let loginPressStartedAt = 0;
let loginPressPointerId = null;
let lastTouchAt = -Infinity;

function clearLoginPress() {
  if (loginPressTimer !== null) {
    window.clearTimeout(loginPressTimer);
    loginPressTimer = null;
  }
  loginPressed.value = false;
  loginPressPointerId = null;
}

function handleInteractionStart(event) {
  if (event.pointerType !== "touch" && event.pointerType !== "pen") {
    handleMouseMovement(event);
    return;
  }
  lastTouchAt = performance.now();
  touchInteraction.value = true;
  hoveredField.value = "";
  isHovered.value = false;
  isInputHovered.value = false;
  clearLoginPress();
  if (event.isPrimary !== false && event.target.closest(".login-button-hover")) {
    loginPressed.value = true;
    loginPressStartedAt = performance.now();
    loginPressPointerId = event.pointerId;
  }
}

function handleMouseMovement(event) {
  if (event.pointerType !== "mouse" || event.sourceCapabilities?.firesTouchEvents) return;
  // Ignore Safari's compatibility events after a finger interaction.
  if (touchInteraction.value && performance.now() - lastTouchAt < 800) return;
  if (touchInteraction.value) {
    touchInteraction.value = false;
    clearLoginPress();
    hoveredField.value = event.target.closest("[data-particle-field]")?.dataset.particleField || "";
    isHovered.value = Boolean(event.target.closest(".login-panel"));
    isInputHovered.value = Boolean(event.target.closest(".login-fields"));
  }
}

function handleMouseHover(event, field, entering) {
  if (event.pointerType !== "mouse" || touchInteraction.value) return;
  if (field === "panel") isHovered.value = entering;
  else if (field === "inputs") isInputHovered.value = entering;
  else hoveredField.value = entering ? field : "";
}

function handleInputFocus(event) {
  isInputFocused.value = true;
  focusedField.value = event.target.matches("input")
    ? event.target.closest("[data-particle-field]")?.dataset.particleField || ""
    : "";
}

function handleInputBlur(event) {
  isInputFocused.value = false;
  const nextInput = event.relatedTarget;
  focusedField.value = nextInput?.matches("input")
    ? nextInput.closest("[data-particle-field]")?.dataset.particleField || ""
    : "";
}

function handleInteractionEnd(event) {
  if (event.pointerId !== loginPressPointerId) return;
  loginPressPointerId = null;
  if (event.type === "pointercancel") {
    clearLoginPress();
    return;
  }
  // Keep a quick tap visible without delaying submission or preventing default.
  const remaining = Math.max(0, 180 - (performance.now() - loginPressStartedAt));
  loginPressTimer = window.setTimeout(clearLoginPress, remaining);
}

function resetTouchFeedback() {
  clearLoginPress();
  focusedField.value = "";
}

function handleVisibilityChange() {
  if (document.hidden) resetTouchFeedback();
}

const isMamaLogin = computed(() => username.value.trim().toUpperCase() === "MAMA");
const canSubmit = computed(() => {
  if (!username.value.trim()) {
    return false;
  }

  if (isMamaLogin.value) {
    return mamaToken.value.trim().length === 4 && mamaPassword.value.length > 0;
  }

  return password.value.length >= 6;
});

async function refreshPage() {
  if (pageRefreshLoading.value || props.submitting || props.succeeded) return;
  pageRefreshLoading.value = true;
  dismissAppToast(LOGIN_REFRESH_KEY);
  try {
    await forceRefreshCurrentPage();
  } catch (error) {
    pageRefreshLoading.value = false;
    showAppToast(error?.message || "强制刷新失败，请稍后重试。", {
      key: LOGIN_REFRESH_KEY,
      type: "error",
      placement: "login"
    });
  }
}

function submit() {
  if (canSubmit.value && !pageRefreshLoading.value && !props.submitting && !props.succeeded) {
    emit("submit", {
      username: username.value.trim(),
      dynamicToken: isMamaLogin.value ? mamaToken.value.trim().slice(0, 4) : "",
      password: isMamaLogin.value ? mamaPassword.value : password.value
    });
  }
}

function clearTokenRevealTimer() {
  if (tokenRevealTimer !== null) {
    window.clearTimeout(tokenRevealTimer);
    tokenRevealTimer = null;
  }
}

function hideTokenToast() {
  clearTokenRevealTimer();
  tokenToastValue.value = "";
  isTokenToastVisible.value = false;
}

function swapTokenHalves(token) {
  return `${token.slice(2, 4)}${token.slice(0, 2)}`;
}

function revealGeneratedMamaToken() {
  const token = generateDynamicToken();

  clearTokenRevealTimer();
  tokenToastValue.value = swapTokenHalves(token);
  isTokenToastVisible.value = true;

  tokenRevealTimer = window.setTimeout(() => {
    hideTokenToast();
  }, TOKEN_REVEAL_DURATION_MS);
}

function clearMamaTokenLongPress() {
  if (tokenLongPressTimer !== null) {
    window.clearTimeout(tokenLongPressTimer);
    tokenLongPressTimer = null;
  }
  tokenLongPressPointerId = null;
}

function startMamaTokenLongPress(event) {
  if (props.succeeded || !isMamaLogin.value) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (event.isPrimary === false) return;

  clearMamaTokenLongPress();
  tokenLongPressPointerId = event.pointerId;
  tokenLongPressStartX = event.clientX;
  tokenLongPressStartY = event.clientY;
  tokenLongPressTimer = window.setTimeout(() => {
    tokenLongPressTimer = null;
    tokenLongPressPointerId = null;
    if (props.succeeded || !isMamaLogin.value) return;
    revealGeneratedMamaToken();
  }, TOKEN_LONG_PRESS_MS);
}

function moveMamaTokenLongPress(event) {
  if (tokenLongPressPointerId === null || event.pointerId !== tokenLongPressPointerId) return;
  const dx = event.clientX - tokenLongPressStartX;
  const dy = event.clientY - tokenLongPressStartY;
  if (Math.hypot(dx, dy) > TOKEN_LONG_PRESS_MOVE_PX) {
    clearMamaTokenLongPress();
  }
}

function endMamaTokenLongPress(event) {
  if (tokenLongPressPointerId === null || event.pointerId !== tokenLongPressPointerId) return;
  clearMamaTokenLongPress();
}

function handleTokenShortcut(event) {
  if (props.succeeded || !isMamaLogin.value || !event.ctrlKey || !event.shiftKey || event.key.toLowerCase() !== "l") {
    return;
  }

  event.preventDefault();
  revealGeneratedMamaToken();
}

function fillMama() {
  username.value = "MAMA";
}

function clearUsername() {
  username.value = "";
  mamaToken.value = "";
  hideTokenToast();
  mamaPassword.value = "";
}

function clearPassword() {
  password.value = "";
}

function clearMamaCredentials() {
  mamaToken.value = "";
  hideTokenToast();
  mamaPassword.value = "";
}

watch(isMamaLogin, (isMama) => {
  if (!isMama) {
    mamaToken.value = "";
    hideTokenToast();
  }
});

onMounted(() => {
  touchInteraction.value = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  window.addEventListener("keydown", handleTokenShortcut);
  window.addEventListener("pointerup", handleInteractionEnd, { passive: true });
  window.addEventListener("pointercancel", handleInteractionEnd, { passive: true });
  window.addEventListener("blur", resetTouchFeedback);
  document.addEventListener("visibilitychange", handleVisibilityChange);
});

onBeforeUnmount(() => {
  dismissAppToast(LOGIN_REFRESH_KEY);
  clearErrorFeedback();
  dismissAppToast(LOGIN_FEEDBACK_KEY);
  window.removeEventListener("keydown", handleTokenShortcut);
  window.removeEventListener("pointerup", handleInteractionEnd);
  window.removeEventListener("pointercancel", handleInteractionEnd);
  window.removeEventListener("blur", resetTouchFeedback);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  clearLoginPress();
  clearTokenRevealTimer();
  clearMamaTokenLongPress();
});
</script>

<template>
  <section
    class="login-screen"
    :class="{ 'login-screen--exiting': succeeded }"
    :style="{ '--login-exit-duration': `${LOGIN_EXIT_DURATION_MS}ms` }"
    :inert="succeeded"
    :aria-hidden="succeeded ? 'true' : undefined"
    @pointerdown.capture="handleInteractionStart"
    @pointermove.capture="handleMouseMovement"
  >
    <LoginParticleBackground
      :is-panel-hovered="isHovered"
      :is-input-active="isInputActive"
      :hovered-field="activeParticleField"
      :failed="isErrorFeedbackActive"
      :submitting="submitting"
      :succeeded="succeeded"
    />
    <ThemeSwitcher class="login-theme-switcher" />

    <div class="login-panel-anchor">
      <AppToastHost placement="login" />
      <form
        class="login-panel"
        @submit.prevent="submit"
        @pointerenter="handleMouseHover($event, 'panel', true)"
        @pointerleave="handleMouseHover($event, 'panel', false)"
      >
        <div class="login-panel-header">
          <div class="brand-mark cursor-pointer" @dblclick="fillMama">
            <ShieldCheck :size="22" stroke-width="2.1" />
          </div>
          <div class="login-heading">
            <p class="login-kicker">安全登录</p>
            <h1 class="login-title">MA Light</h1>
          </div>
          <button
            class="login-refresh-button"
            type="button"
            :title="pageRefreshLoading ? '正在获取最新页面…' : '强制刷新页面'"
            aria-label="强制刷新页面"
            :aria-busy="pageRefreshLoading"
            :disabled="pageRefreshLoading || submitting || succeeded"
            @click="refreshPage"
          >
            <RefreshCw :size="17" :class="{ 'login-refresh-spinning': pageRefreshLoading }" aria-hidden="true" />
          </button>
        </div>

        <div
          class="login-fields"
          @pointerenter="handleMouseHover($event, 'inputs', true)"
          @pointerleave="handleMouseHover($event, 'inputs', false)"
          @focusin="handleInputFocus"
          @focusout="handleInputBlur"
        >
          <label class="login-field">
            <span class="login-field-label">账号</span>
            <span
              class="login-input-shell"
              data-particle-field="account"
              @pointerenter="handleMouseHover($event, 'account', true)"
              @pointerleave="handleMouseHover($event, 'account', false)"
            >
              <UserRound class="login-input-icon" :size="18" stroke-width="2" />
              <input
                v-model="username"
                class="input input-bordered token-input pr-8"
                autocomplete="username"
                placeholder="请输入用户名"
                type="text"
              />
              <button
                v-if="username"
                class="clear-btn"
                type="button"
                title="清空账号"
                @click="clearUsername"
              >
                <X :size="14" stroke-width="2.5" />
              </button>
            </span>
          </label>

          <label v-if="isMamaLogin" class="login-field">
            <span class="login-field-label">MAMA 动态令牌与密码</span>
            <span
              class="login-input-shell"
              data-particle-field="credential"
              @pointerenter="handleMouseHover($event, 'credential', true)"
              @pointerleave="handleMouseHover($event, 'credential', false)"
            >
              <span
                class="mama-token-key"
                @pointerdown="startMamaTokenLongPress"
                @pointermove="moveMamaTokenLongPress"
                @pointerup="endMamaTokenLongPress"
                @pointercancel="endMamaTokenLongPress"
                @pointerleave="endMamaTokenLongPress"
                @contextmenu.prevent
              >
                <KeyRound class="login-input-icon" :size="18" stroke-width="2" />
              </span>
              <div class="mama-split-container">
                <input
                  v-model="mamaToken"
                  class="token-input mama-token-part"
                  autocomplete="one-time-code"
                  autofocus
                  maxlength="4"
                  placeholder="4位令牌"
                  type="text"
                />
                <span class="mama-split-divider"></span>
                <input
                  v-model="mamaPassword"
                  class="token-input mama-password-part pr-8"
                  autocomplete="current-password"
                  placeholder="请输入密码"
                  type="password"
                />
              </div>
              <button
                v-if="mamaToken || mamaPassword"
                class="clear-btn"
                type="button"
                title="清空令牌与密码"
                @click="clearMamaCredentials"
              >
                <X :size="14" stroke-width="2.5" />
              </button>
            </span>
          </label>

          <label v-else class="login-field">
            <span class="login-field-label">密码</span>
            <span
              class="login-input-shell"
              data-particle-field="credential"
              @pointerenter="handleMouseHover($event, 'credential', true)"
              @pointerleave="handleMouseHover($event, 'credential', false)"
            >
              <LockKeyhole class="login-input-icon" :size="18" stroke-width="2" />
              <input
                v-model="password"
                class="input input-bordered token-input pr-8"
                autocomplete="current-password"
                placeholder="输入账号密码"
                type="password"
              />
              <button
                v-if="password"
                class="clear-btn"
                type="button"
                title="清空密码"
                @click="clearPassword"
              >
                <X :size="14" stroke-width="2.5" />
              </button>
            </span>
          </label>
        </div>

        <div
          class="login-button-hover"
          data-particle-field="login"
          @pointerenter="handleMouseHover($event, 'login', true)"
          @pointerleave="handleMouseHover($event, 'login', false)"
        >
          <button class="btn btn-primary login-button" :disabled="!canSubmit || submitting || pageRefreshLoading" :aria-busy="submitting" type="submit">
            <span v-if="submitting" class="loading loading-spinner loading-xs"></span>
            <LogIn v-else :size="17" stroke-width="2.2" />
            <span>{{ submitting ? '登录中…' : '登录' }}</span>
          </button>
        </div>
      </form>
    </div>

    <Transition name="login-token-toast">
      <aside
        v-if="isTokenToastVisible"
        class="login-token-toast"
        role="status"
        aria-live="polite"
      >
        <KeyRound :size="18" stroke-width="2.2" />
        <span class="login-token-toast-label">动态令牌</span>
        <strong class="login-token-toast-value">{{ tokenToastValue }}</strong>
      </aside>
    </Transition>
  </section>
</template>

<style scoped>
.login-refresh-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  margin-left: auto;
  align-self: flex-start;
  border: 1px solid rgba(148, 163, 184, 0.25);
  border-radius: 8px;
  color: #64748b;
  background: transparent;
  cursor: pointer;
  transition: color 160ms ease, background-color 160ms ease, border-color 160ms ease;
}

.login-refresh-button:hover:not(:disabled) {
  color: #0f766e;
  border-color: rgba(13, 148, 136, 0.35);
  background: rgba(20, 184, 166, 0.08);
}

.login-refresh-button:focus-visible {
  outline: 2px solid #0d9488;
  outline-offset: 3px;
}

.login-refresh-button:disabled {
  opacity: 0.55;
  cursor: default;
}

:global(html.dark .login-refresh-button) {
  color: #94a3b8;
  border-color: rgba(148, 163, 184, 0.25);
}

:global(html.dark .login-refresh-button:hover:not(:disabled)) {
  color: #5eead4;
  border-color: rgba(45, 212, 191, 0.4);
}

.login-refresh-spinning {
  animation: login-refresh-spin 900ms linear infinite;
}

@keyframes login-refresh-spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .login-refresh-button { transition: none; }
  .login-refresh-spinning { animation: none; }
}

.login-panel-anchor {
  position: relative;
  z-index: 1;
  width: min(420px, calc(100vw - 48px));
  margin-block: 76px;
}

@media (max-width: 560px) {
  .login-panel-anchor {
    width: min(300px, calc(100vw - 32px));
  }
}

.login-screen--exiting {
  position: fixed;
  inset: 0;
  z-index: 100;
  pointer-events: none;
  animation: login-success-exit var(--login-exit-duration) ease-out forwards;
}

.login-screen--exiting .login-panel,
.login-screen--exiting .login-theme-switcher,
.login-screen--exiting .login-token-toast {
  animation: login-success-content 260ms ease-out forwards;
}

@keyframes login-success-exit {
  from { opacity: 1; }
  to { opacity: 0; }
}

@keyframes login-success-content {
  to { opacity: 0; transform: translateY(-6px); }
}

@media (prefers-reduced-motion: reduce) {
  .login-screen--exiting {
    animation: none;
    visibility: hidden;
  }
  .login-screen--exiting .login-panel,
  .login-screen--exiting .login-theme-switcher,
  .login-screen--exiting .login-token-toast {
    animation: none;
  }
}

.login-button-hover {
  display: flex;
  margin-top: 18px;
}

.login-button-hover .login-button {
  margin-top: 0;
}

.mama-token-key {
  display: flex;
  align-items: center;
  align-self: stretch;
  width: calc(100% + 14px);
  min-height: 52px;
  margin-left: -14px;
  padding-left: 14px;
  touch-action: none;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
}

.login-token-toast {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 100;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 190px;
  padding: 13px 16px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  border-radius: 14px;
  color: #334155;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 16px 42px rgba(15, 23, 42, 0.2);
  backdrop-filter: blur(16px);
}

.login-token-toast-label {
  font-size: 13px;
  color: #64748b;
}

.login-token-toast-value {
  margin-left: auto;
  font-size: 20px;
  line-height: 1;
  letter-spacing: 0.16em;
  color: #0f172a;
}

.login-token-toast-enter-active,
.login-token-toast-leave-active {
  transition: opacity 180ms ease, transform 180ms ease;
}

.login-token-toast-enter-from,
.login-token-toast-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

:global(html.dark .login-token-toast) {
  border-color: rgba(148, 163, 184, 0.2);
  color: #cbd5e1;
  background: rgba(15, 23, 42, 0.94);
  box-shadow: 0 16px 42px rgba(0, 0, 0, 0.4);
}

:global(html.dark .login-token-toast-label) {
  color: #94a3b8;
}

:global(html.dark .login-token-toast-value) {
  color: #f8fafc;
}

@media (max-width: 640px) {
  .login-token-toast {
    right: 16px;
    bottom: 16px;
    min-width: 176px;
  }
}
</style>
