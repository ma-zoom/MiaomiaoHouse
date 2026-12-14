<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import { Bell, BellRing, CheckCheck, ChevronDown, ChevronRight, Inbox, Loader2, Send, Settings2, Trash2, X } from "@lucide/vue";
import { clearNotifications, getNotifications, markAllNotificationsRead, markNotificationRead } from "../api/client.js";
import { dismissAppToast, showAppToast, useAppToastSource } from "../utils/appToast.js";
import { devicePush, prepareDevicePush, enableDevicePush, disableDevicePush, testDevicePush,
  supportsPageNotifications, announcePageNotifications } from "../utils/deviceNotifications.js";

const props = defineProps({
  userId: { type: Number, required: true },
  sessionToken: {
    type: String,
    required: true
  },
  // 两个入口共用面板；PC 跟随按钮定位，移动端统一使用底部面板。
  variant: {
    type: String,
    default: "sidebar"
  }
});

const emit = defineEmits(["open-todo", "open-calendar"]);

const POLL_INTERVAL_MS = 30_000;
const NOTIFICATIONS_CLEARED_EVENT = "ma-light-app:notifications-cleared";
const PANEL_WIDTH = 400;
const MOBILE_QUERY = "(max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)";
const panelId = useId();
const isMobilePanel = ref(false);
let previousBodyOverflow = null;

const panelOpen = ref(false);
const panelRef = ref(null);
const triggerRef = ref(null);
const items = ref([]);
const unreadCount = ref(0);
const isLoading = ref(false);
const isMarking = ref(false);
const isClearing = ref(false);
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "notification-center-error" });
const panelStyle = ref({});
let pollTimer = null;
let pollInFlight = false;
let listVersion = 0;
let disposed = false;

const itemCount = computed(() => items.value.length);
const pagePermission = ref(typeof Notification === "undefined" ? "denied" : Notification.permission);
const pageNotificationsSupported = supportsPageNotifications();
async function enablePageNotifications() {
  try { pagePermission.value = await Notification.requestPermission(); }
  catch { errorMessage.value = "无法开启页面通知，请检查浏览器权限。"; }
}

// 已订阅设备的系统横幅统一由 Service Worker 展示；未接入推送的桌面保留页面通知。
async function poll() {
  if (!props.sessionToken || pollInFlight || isClearing.value || isMarking.value || disposed) return;
  const token = props.sessionToken;
  const version = listVersion;
  pollInFlight = true;
  try {
    const data = await getNotifications(token, 50);
    if (disposed || token !== props.sessionToken || version !== listVersion) return;
    const list = Array.isArray(data.items) ? data.items : [];
    announcePageNotifications(list, props.sessionToken, (reminders) => {
      const item = reminders[0];
      showAppToast(reminders.length > 1 ? `收到 ${reminders.length} 条日程提醒` : `日程提醒 · ${item.body}`, {
        key: "calendar-reminder", duration: 9000, actionLabel: "查看",
        onAction: () => {
          if (disposed || token !== props.sessionToken) return;
          if (!item.agendaNotice) void markRead(item);
          openTodo(item);
        }
      });
    });
    items.value = list;
    unreadCount.value = Number(data.unreadCount) || 0;
    errorMessage.value = "";
  } catch (error) {
    // 轮询失败静默，避免打断使用；面板打开时展示错误。
    if (!disposed && token === props.sessionToken && version === listVersion && panelOpen.value) {
      errorMessage.value = error?.message || "通知加载失败。";
    }
  } finally {
    pollInFlight = false;
    if (!disposed && (token !== props.sessionToken || version !== listVersion)) void poll();
  }
}

// 同一页面的侧栏/顶栏入口同步清理结果，旧轮询不能恢复已删除记录。
function handleNotificationsCleared(event) {
  const detail = event.detail;
  if (detail?.userId !== props.userId || !Number.isSafeInteger(detail.throughId) || detail.throughId <= 0) return;
  listVersion += 1;
  items.value = items.value.filter((item) => item.id > detail.throughId);
  unreadCount.value = Math.max(0, Number(detail.unreadCount) || 0);
  void poll();
}

async function clearAllNotifications() {
  if (isClearing.value || isMarking.value || !items.value.length) return;
  const throughId = Math.max(...items.value.map((item) => Number(item.id)));
  const token = props.sessionToken;
  const userId = props.userId;
  isClearing.value = true;
  listVersion += 1;
  errorMessage.value = "";
  try {
    const result = await clearNotifications(token, throughId);
    if (disposed || token !== props.sessionToken || userId !== props.userId) return;
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CLEARED_EVENT, {
      detail: { userId, throughId, unreadCount: result.unreadCount }
    }));
    showAppToast(`已清空 ${Number(result.deletedCount) || 0} 条通知，待办已保留。`, "success");
  } catch (error) {
    if (!disposed && token === props.sessionToken && userId === props.userId) {
      errorMessage.value = error?.message || "清空通知失败，请稍后重试。";
    }
  } finally {
    isClearing.value = false;
    // 成功时读取新提醒；失败时保留原列表，不用轮询抹掉错误提示。
    if (!errorMessage.value) void poll();
  }
}

watch(() => [props.sessionToken, props.userId], () => {
  dismissAppToast("calendar-reminder");
  listVersion += 1;
  items.value = [];
  unreadCount.value = 0;
  errorMessage.value = "";
  void poll();
});

function handleVisibilityChange() {
  if (!document.hidden) void poll(false);
}

// PC 浮层同时约束坐标与剩余高度；手机交由 CSS 的动态视口与 Safe Area 布局。
function updatePanelPosition() {
  isMobilePanel.value = window.matchMedia(MOBILE_QUERY).matches;
  if (isMobilePanel.value) {
    panelStyle.value = {};
    return;
  }
  const trigger = triggerRef.value;
  if (!trigger) return;
  const rect = trigger.getBoundingClientRect();
  const margin = 12;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const width = Math.min(PANEL_WIDTH, viewportWidth - margin * 2);
  const maxHeight = Math.min(640, viewportHeight - margin * 2);
  const preferredLeft = props.variant === "sidebar" && rect.right + margin + width <= viewportWidth - margin
    ? rect.right + margin : rect.left;
  const left = Math.max(margin, Math.min(preferredLeft, viewportWidth - width - margin));
  const preferredTop = props.variant === "topbar" ? rect.bottom + margin : rect.bottom - maxHeight;
  const top = Math.max(margin, Math.min(preferredTop, viewportHeight - maxHeight - margin));
  panelStyle.value = {
    width: `${width}px`,
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
    maxHeight: `${maxHeight}px`
  };
}

function restorePageScroll() {
  if (previousBodyOverflow !== null) {
    document.body.style.overflow = previousBodyOverflow;
    previousBodyOverflow = null;
  }
}

watch([panelOpen, isMobilePanel], ([open, mobile]) => {
  if (open && mobile) {
    if (previousBodyOverflow === null) previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  } else {
    restorePageScroll();
  }
}, { flush: "sync" });

async function togglePanel() {
  if (panelOpen.value) {
    closePanel();
    return;
  }
  updatePanelPosition();
  panelOpen.value = true;
  void prepareDevicePush(props.sessionToken, props.userId);
  isLoading.value = true;
  await nextTick();
  panelRef.value?.querySelector("[data-autofocus]")?.focus();
  await poll(false);
  isLoading.value = false;
}

function closePanel() {
  panelOpen.value = false;
  triggerRef.value?.focus?.();
}

function handlePageScroll(event) {
  // 列表或设置区滚动不关闭面板；手机由遮罩阻止底层页面交互。
  if (!panelOpen.value || isMobilePanel.value || panelRef.value?.contains(event.target)) return;
  panelOpen.value = false;
}

function handleResize() {
  if (panelOpen.value) updatePanelPosition();
}

async function markRead(item) {
  if (isMarking.value || isClearing.value) return;
  const token = props.sessionToken;
  const version = ++listVersion;
  isMarking.value = true;
  try {
    const result = await markNotificationRead(token, item.id);
    if (disposed || token !== props.sessionToken || version !== listVersion) return;
    const wasUnread = !item.isRead;
    item.isRead = true;
    unreadCount.value = Number.isFinite(result?.unreadCount) ? result.unreadCount : Math.max(0, unreadCount.value - (wasUnread ? 1 : 0));
  } catch (error) {
    if (!disposed && token === props.sessionToken && version === listVersion) errorMessage.value = error?.message || "标记已读失败。";
  } finally {
    isMarking.value = false;
    if (!disposed) void poll();
  }
}

async function markAllRead() {
  if (isMarking.value || isClearing.value || unreadCount.value === 0) return;
  const token = props.sessionToken;
  const version = ++listVersion;
  isMarking.value = true;
  try {
    const result = await markAllNotificationsRead(token);
    if (disposed || token !== props.sessionToken || version !== listVersion) return;
    items.value = items.value.map((item) => ({ ...item, isRead: true }));
    unreadCount.value = Number.isFinite(result?.unreadCount) ? result.unreadCount : 0;
  } catch (error) {
    if (!disposed && token === props.sessionToken && version === listVersion) errorMessage.value = error?.message || "标记已读失败。";
  } finally {
    isMarking.value = false;
    if (!disposed) void poll();
  }
}

function openTodo(item = null) {
  panelOpen.value = false;
  if (item?.type === "calendar_reminder") emit("open-calendar", item.todoDate);
  else emit("open-todo", item?.todoId || item?.agendaNotice ? item : null);
}

function handleClickOutside(event) {
  if (!panelOpen.value) return;
  const panel = panelRef.value;
  const trigger = triggerRef.value;
  const insidePanel = panel?.contains(event.target);
  const insideTrigger = trigger?.contains(event.target);
  if (!insidePanel && !insideTrigger) {
    panelOpen.value = false;
  }
}

function handlePanelKeydown(event) {
  if (event.key === "Escape" && panelOpen.value) {
    event.preventDefault();
    event.stopPropagation();
    closePanel();
    return;
  }
  if (event.key !== "Tab" || !isMobilePanel.value) return;
  const focusable = Array.from(panelRef.value?.querySelectorAll(
    'button:not(:disabled), summary, [tabindex="0"]'
  ) || []).filter((element) => element.getClientRects().length > 0);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

function formatTime(value) {
  if (!value) return "";
  const text = String(value).replace("T", " ");
  const date = new Date(text);
  if (!Number.isFinite(date.getTime())) return text.slice(5, 16);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

onMounted(() => {
  window.addEventListener("ma-light-app:agenda-notice-read", poll);
  window.addEventListener(NOTIFICATIONS_CLEARED_EVENT, handleNotificationsCleared);
  void prepareDevicePush(props.sessionToken, props.userId);
  void poll(true);
  pollTimer = window.setInterval(() => void poll(true), POLL_INTERVAL_MS);
  document.addEventListener("click", handleClickOutside);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("resize", handleResize);
  document.addEventListener("scroll", handlePageScroll, true);
});

onBeforeUnmount(() => {
  disposed = true;
  dismissAppToast("calendar-reminder");
  window.removeEventListener("ma-light-app:agenda-notice-read", poll);
  window.removeEventListener(NOTIFICATIONS_CLEARED_EVENT, handleNotificationsCleared);
  restorePageScroll();
  if (pollTimer) window.clearInterval(pollTimer);
  document.removeEventListener("click", handleClickOutside);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  window.removeEventListener("resize", handleResize);
  document.removeEventListener("scroll", handlePageScroll, true);
});
</script>

<template>
  <div class="notification-center">
    <button
      ref="triggerRef"
      type="button"
      class="notification-trigger"
      :class="{ 'is-open': panelOpen, 'has-unread': unreadCount > 0 }"
      :aria-label="unreadCount > 0 ? `通知中心，${unreadCount} 条未读` : '通知中心'"
      :aria-expanded="panelOpen"
      :aria-controls="panelOpen ? panelId : undefined"
      aria-haspopup="dialog"
      @click="togglePanel"
    >
      <component :is="unreadCount > 0 ? BellRing : Bell" :size="variant === 'topbar' ? 18 : 17" stroke-width="2" />
      <span v-if="variant === 'sidebar'" class="notification-label">通知</span>
      <span v-if="unreadCount > 0" class="notification-dot" aria-hidden="true"></span>
    </button>

    <Teleport to="body">
      <Transition name="notification-panel">
        <div v-if="panelOpen" class="notification-layer" @click.self="closePanel" @touchmove.self.prevent>
          <section
            :id="panelId"
            ref="panelRef"
            class="notification-panel"
            :style="panelStyle"
            role="dialog"
            :aria-modal="isMobilePanel ? 'true' : undefined"
            :aria-labelledby="`${panelId}-title`"
            @keydown="handlePanelKeydown"
          >
            <header class="notification-panel-header">
              <span class="notification-header-icon" aria-hidden="true"><BellRing :size="21" /></span>
              <div class="notification-heading">
                <h2 :id="`${panelId}-title`">通知中心</h2>
                <p>{{ unreadCount > 0 ? `你有 ${unreadCount} 条未读通知` : '待办动态与提醒，都在这里' }}</p>
              </div>
              <button type="button" class="notification-close" data-autofocus aria-label="关闭通知中心" @click="closePanel">
                <X :size="20" />
              </button>
            </header>

            <div class="notification-content">
              <details class="notification-device" :aria-busy="devicePush.busy">
                <summary>
                  <Settings2 :size="18" class="notification-device-icon" aria-hidden="true" />
                  <span class="notification-device-heading">
                    <strong>本设备通知</strong>
                    <span>{{ devicePush.subscribed ? '页面关闭后也能接收提醒' : '管理系统提醒与接收方式' }}</span>
                  </span>
                  <span class="notification-device-status" :class="{ 'is-enabled': devicePush.subscribed }">
                    {{ devicePush.busy ? '处理中' : devicePush.subscribed ? '已开启' : '设置' }}
                  </span>
                  <ChevronDown :size="16" class="notification-device-chevron" aria-hidden="true" />
                </summary>
                <div class="notification-permission">
                  <p role="status">{{ devicePush.message }}</p>
                  <div class="notification-permission-actions">
                    <button v-if="!devicePush.ready && !devicePush.subscribed && pageNotificationsSupported && pagePermission === 'default'"
                      type="button" class="notification-action is-primary" @click="enablePageNotifications">开启页面通知（需保持页面运行）</button>
                    <button v-if="devicePush.ready && !devicePush.subscribed" type="button" class="notification-action is-primary" :disabled="devicePush.busy"
                      @click="enableDevicePush(sessionToken, userId)"><BellRing :size="15" /> 开启本设备通知</button>
                    <template v-if="devicePush.subscribed">
                      <button type="button" class="notification-action" :disabled="devicePush.busy" @click="testDevicePush(sessionToken)"><Send :size="14" /> 发送测试通知</button>
                      <button type="button" class="notification-action is-quiet" :disabled="devicePush.busy" @click="disableDevicePush(sessionToken).catch(() => {})">关闭本设备通知</button>
                    </template>
                    <button v-if="!devicePush.ready" type="button" class="notification-action" :disabled="devicePush.busy"
                      @click="prepareDevicePush(sessionToken, userId)">重新检查</button>
                  </div>
                  <p v-if="devicePush.error" class="notification-error" role="alert">{{ devicePush.error }}</p>
                  <p class="notification-permission-note">共同待办会通知所有有效成员；系统通知需各设备分别开启。</p>
                </div>
              </details>

              <div class="notification-list-heading">
                <h3>最近通知 <span>{{ itemCount }}</span></h3>
                <div class="notification-list-actions">
                  <button v-if="unreadCount > 0" type="button" class="notification-mark-all" :disabled="isMarking || isClearing" @click="markAllRead">
                    <CheckCheck :size="16" /> {{ isMarking ? '处理中…' : '全部已读' }}
                  </button>
                  <button v-if="itemCount > 0 || isClearing" type="button" class="notification-mark-all notification-clear"
                    :disabled="isClearing || isMarking || isLoading" :aria-busy="isClearing"
                    title="清空我的历史通知，保留待办任务" aria-label="清空我的通知记录，保留待办任务" @click="clearAllNotifications">
                    <Loader2 v-if="isClearing" :size="16" class="notification-spin" aria-hidden="true" />
                    <Trash2 v-else :size="16" aria-hidden="true" /> {{ isClearing ? '清空中…' : '清空通知' }}
                  </button>
                </div>
              </div>
              <div class="notification-list" :aria-busy="isLoading">
                <div v-if="isLoading" class="notification-empty" role="status">
                  <Loader2 :size="26" class="notification-spin" />
                  <p>正在获取通知…</p>
                </div>
                <div v-else-if="itemCount === 0" class="notification-empty" role="status">
                  <span class="notification-empty-icon"><Inbox :size="30" stroke-width="1.6" /></span>
                  <strong>暂时没有新通知</strong>
                  <p>到期待办和共同待办提醒会出现在这里</p>
                </div>
                <template v-else>
                  <button
                    v-for="item in items"
                    :key="item.id"
                    type="button"
                    class="notification-item"
                    :class="{ 'is-unread': !item.isRead }"
                    @click="!item.agendaNotice && markRead(item); openTodo(item)"
                  >
                    <span class="notification-item-icon" aria-hidden="true"><Bell :size="17" /></span>
                    <span class="notification-item-main">
                      <span class="notification-item-title">
                        <strong>{{ item.title }}</strong>
                        <span v-if="!item.isRead" class="notification-unread-badge">未读</span>
                      </span>
                      <span class="notification-item-body">{{ item.body }}</span>
                      <span class="notification-item-meta">
                        <span v-if="item.todoDate">{{ item.type === "calendar_reminder" || (item.agendaNotice && !item.workspaceId) ? "日程" : "待办" }} {{ item.todoDate }}</span>
                        <span>提醒 {{ formatTime(item.createdAt) }}</span>
                      </span>
                    </span>
                    <ChevronRight :size="16" class="notification-item-arrow" aria-hidden="true" />
                  </button>
                </template>
              </div>
            </div>

            <footer class="notification-panel-footer">
              <span>{{ itemCount > 0 ? `已显示 ${itemCount} 条通知` : '及时提醒，从容安排' }}</span>
              <button type="button" class="notification-goto" @click="openTodo()">
                查看全部待办 <ChevronRight :size="16" />
              </button>
            </footer>
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.notification-trigger {
  position: relative;
  display: inline-flex;
  height: 34px;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px solid rgba(100, 116, 139, 0.22);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.78);
  color: #475569;
  padding: 0 12px;
  cursor: pointer;
  transition: border-color 160ms ease, color 160ms ease, background 160ms ease;
}

.notification-trigger:hover {
  border-color: rgba(15, 118, 110, 0.5);
  color: #0f766e;
}

.notification-trigger.is-open {
  border-color: rgba(15, 118, 110, 0.55);
  background: #eaf7f4;
  color: #0f766e;
}

.notification-label {
  font-size: 13px;
  font-weight: 700;
}

.notification-dot {
  position: absolute;
  top: 4px;
  right: 5px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #f87171;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.9);
}

/* 顶栏变体：更紧凑的方形按钮。 */
.notification-center :deep(.notification-trigger) {
  display: inline-flex;
}

:global(.mobile-topbar-notification .notification-trigger) {
  width: 34px;
  padding: 0;
}

/* Teleport 面板独立定义主题变量，避免继承侧栏的透明背景。 */
.notification-layer {
  --nc-surface: #ffffff;
  --nc-soft: #f5f8fa;
  --nc-hover: #edf3f5;
  --nc-text: #1e293b;
  --nc-body: #475569;
  --nc-muted: #64748b;
  --nc-border: #e2e8f0;
  --nc-accent: #0f766e;
  --nc-accent-soft: #eaf7f4;
  --nc-accent-border: #bee4dd;
  --nc-on-accent: #ffffff;
  position: fixed;
  inset: 0;
  z-index: 100;
  pointer-events: none;
}

.notification-panel {
  position: fixed;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  max-width: calc(100vw - 24px);
  border: 1px solid var(--nc-border);
  border-radius: 20px;
  background: var(--nc-surface);
  color: var(--nc-text);
  box-shadow: 0 24px 72px rgba(15, 23, 42, 0.18), 0 4px 16px rgba(15, 23, 42, 0.08);
  pointer-events: auto;
  isolation: isolate;
}

.notification-panel button,
.notification-panel summary {
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}

.notification-panel button {
  cursor: pointer;
  transition: background 160ms ease, color 160ms ease, border-color 160ms ease;
}

.notification-panel button:disabled {
  opacity: 0.5;
  cursor: wait;
}

.notification-panel button:focus-visible,
.notification-panel summary:focus-visible,
.notification-trigger:focus-visible {
  outline: 2px solid var(--nc-accent, #0f766e);
  outline-offset: -3px;
}

.notification-panel-header {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 12px;
  padding: 18px 20px;
  border-bottom: 1px solid var(--nc-border);
}

.notification-header-icon,
.notification-item-icon,
.notification-empty-icon {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  border-radius: 13px;
  background: var(--nc-accent-soft);
  color: var(--nc-accent);
}

.notification-header-icon { width: 44px; height: 44px; }
.notification-heading { flex: 1; min-width: 0; }
.notification-heading h2 { margin: 0; font-size: 18px; font-weight: 750; line-height: 1.4; }
.notification-heading p { margin: 3px 0 0; color: var(--nc-muted); font-size: 12px; line-height: 1.5; }

.notification-close {
  display: grid;
  flex: 0 0 40px;
  width: 40px;
  height: 40px;
  place-items: center;
  border: 0;
  border-radius: 12px;
  background: var(--nc-soft);
  color: var(--nc-muted);
}
.notification-close:hover { background: var(--nc-hover); color: var(--nc-text); }

/* 设置和通知共用一个滚动区，矮屏展开设置也不会挤掉关闭或底部按钮。 */
.notification-content {
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--nc-border) transparent;
  padding: 16px;
}

.notification-device {
  border: 1px solid var(--nc-border);
  border-radius: 14px;
  background: var(--nc-soft);
}
.notification-device summary {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 68px;
  padding: 12px;
  border-radius: 14px;
  cursor: pointer;
  list-style: none;
}
.notification-device summary::-webkit-details-marker { display: none; }
.notification-device summary:hover { background: var(--nc-hover); }
.notification-device-icon { flex-shrink: 0; color: var(--nc-muted); }
.notification-device-heading { display: grid; flex: 1; min-width: 0; gap: 3px; }
.notification-device-heading strong { font-size: 13px; line-height: 1.5; }
.notification-device-heading > span { font-size: 11px; color: var(--nc-muted); line-height: 1.5; }
.notification-device-status { flex-shrink: 0; font-size: 11px; font-weight: 650; color: var(--nc-muted); }
.notification-device-status.is-enabled { color: var(--nc-accent); }
.notification-device-chevron { flex-shrink: 0; color: var(--nc-muted); transition: transform 160ms ease; }
.notification-device[open] .notification-device-chevron { transform: rotate(180deg); }
.notification-permission { padding: 0 12px 12px; }
.notification-permission p { margin: 0; font-size: 12px; line-height: 1.65; color: var(--nc-body); overflow-wrap: anywhere; }
.notification-permission-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
.notification-action {
  display: inline-flex;
  min-height: 40px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 12px;
  border: 1px solid var(--nc-border);
  border-radius: 9px;
  background: var(--nc-surface);
  color: var(--nc-accent);
  font-size: 12px;
  font-weight: 650;
  line-height: 1.5;
}
.notification-action:hover { background: var(--nc-accent-soft); border-color: var(--nc-accent-border); }
.notification-action.is-primary { background: var(--nc-accent); color: var(--nc-on-accent); border-color: var(--nc-accent); }
.notification-action.is-quiet { background: transparent; color: var(--nc-muted); }
.notification-permission .notification-permission-note { font-size: 11px; color: var(--nc-muted); }
.notification-permission .notification-error { margin-bottom: 10px; color: #b91c1c; }

.notification-list-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 52px; padding: 8px 2px 4px; }
.notification-list-heading h3 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 13px; font-weight: 700; }
.notification-list-heading h3 span { border-radius: 6px; padding: 2px 6px; background: var(--nc-soft); color: var(--nc-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.notification-list-heading { flex-wrap: wrap; }
.notification-list-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; margin-left: auto; }
.notification-list-actions button { white-space: nowrap; }
.notification-mark-all { display: inline-flex; min-height: 40px; align-items: center; gap: 5px; padding: 6px 8px; border: 0; border-radius: 8px; background: transparent; color: var(--nc-accent); font-size: 12px; font-weight: 650; }
.notification-mark-all:hover { background: var(--nc-accent-soft); }
.notification-clear { color: var(--nc-muted); }
.notification-clear:hover:not(:disabled) { color: var(--nc-text); background: var(--nc-hover); }
.notification-list-actions button:disabled { opacity: 0.55; cursor: wait; }
.notification-list { display: grid; gap: 8px; }
.notification-item { display: flex; width: 100%; min-width: 0; align-items: flex-start; gap: 10px; border: 1px solid var(--nc-border); border-radius: 12px; padding: 13px 12px; background: var(--nc-surface); text-align: left; }
.notification-item:hover { background: var(--nc-soft); border-color: var(--nc-accent-border); }
.notification-item.is-unread { background: var(--nc-accent-soft); border-color: var(--nc-accent-border); }
.notification-item.is-unread:hover { background: var(--nc-hover); }
.notification-item-icon { width: 34px; height: 34px; border-radius: 10px; background: var(--nc-soft); color: var(--nc-muted); }
.notification-item.is-unread .notification-item-icon { background: var(--nc-surface); color: var(--nc-accent); }
.notification-item-main { display: grid; min-width: 0; flex: 1; gap: 5px; }
.notification-item-title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.notification-item-title strong { font-size: 13px; font-weight: 700; color: var(--nc-text); line-height: 1.5; overflow-wrap: anywhere; }
.notification-unread-badge { display: inline-flex; align-items: center; gap: 4px; color: var(--nc-accent); font-size: 10px; font-weight: 650; }
.notification-unread-badge::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.notification-item-body { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; color: var(--nc-body); font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.notification-item-meta { display: flex; flex-wrap: wrap; gap: 2px 10px; color: var(--nc-muted); font-size: 11px; line-height: 1.6; font-variant-numeric: tabular-nums; }
.notification-item-arrow { flex-shrink: 0; align-self: center; color: var(--nc-muted); }
.notification-empty { display: flex; min-height: 220px; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px 12px; text-align: center; }
.notification-empty-icon { width: 64px; height: 64px; border-radius: 20px; margin-bottom: 4px; }
.notification-empty strong { font-size: 14px; }
.notification-empty p { margin: 0; color: var(--nc-muted); font-size: 12px; line-height: 1.6; }
.notification-spin { animation: notification-spin 900ms linear infinite; color: var(--nc-accent); }
@keyframes notification-spin { to { transform: rotate(360deg); } }

.notification-panel-footer { display: flex; flex: 0 0 auto; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--nc-border); background: var(--nc-surface); }
.notification-panel-footer > span { font-size: 11px; color: var(--nc-muted); }
.notification-goto { display: inline-flex; min-height: 40px; align-items: center; justify-content: center; gap: 6px; padding: 8px 12px; border: 0; border-radius: 10px; background: var(--nc-accent-soft); color: var(--nc-accent); font-size: 13px; font-weight: 700; }
.notification-goto:hover { background: var(--nc-hover); }

/* 完整选择器置于 :global 内，兼容 scoped 编译和 Teleport。 */
:global(html.dark .notification-layer) {
  --nc-surface: var(--ma-dark-surface, #111827);
  --nc-soft: var(--ma-dark-surface-soft, #0f172a);
  --nc-hover: var(--ma-dark-surface-raised, #1e293b);
  --nc-text: var(--ma-dark-text-strong, #f8fafc);
  --nc-body: var(--ma-dark-text, #e2e8f0);
  --nc-muted: var(--ma-dark-muted, #94a3b8);
  --nc-border: var(--ma-dark-border, #334155);
  --nc-accent: #5eead4;
  --nc-accent-soft: #13332f;
  --nc-accent-border: #28544f;
  --nc-on-accent: #102b27;
  color-scheme: dark;
}
:global(html.dark .notification-panel) { box-shadow: 0 24px 72px rgba(0, 0, 0, 0.45); }
:global(html.dark .notification-permission .notification-error) { color: #fca5a5; }
:global(html.dark .notification-trigger) { border-color: var(--ma-dark-border); background: var(--ma-dark-surface-raised); color: var(--ma-dark-text); }
:global(html.dark .notification-trigger:hover),
:global(html.dark .notification-trigger.is-open) { border-color: #5eead4; background: var(--ma-dark-surface-raised); color: #5eead4; }
:global(html.dark .notification-dot) { box-shadow: 0 0 0 2px var(--ma-dark-surface-raised); }
:global(html.dark .notification-trigger:focus-visible) { outline-color: #5eead4; }

.notification-panel-enter-active,
.notification-panel-leave-active { transition: opacity 180ms ease; }
.notification-panel-enter-active .notification-panel,
.notification-panel-leave-active .notification-panel { transition: transform 180ms ease; }
.notification-panel-enter-from,
.notification-panel-leave-to { opacity: 0; }
.notification-panel-enter-from .notification-panel,
.notification-panel-leave-to .notification-panel { transform: translateY(8px); }

@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .notification-layer { background: rgba(15, 23, 42, 0.42); pointer-events: auto; overscroll-behavior: contain; }
  .notification-panel {
    inset: auto 0 0;
    width: 100%;
    max-width: none;
    max-height: calc(100vh - 24px - env(safe-area-inset-top));
    max-height: min(86dvh, calc(100dvh - 24px - env(safe-area-inset-top)));
    border-width: 1px 0 0;
    border-radius: 24px 24px 0 0;
    padding-left: env(safe-area-inset-left);
    padding-right: env(safe-area-inset-right);
  }
  .notification-panel::before { content: ""; flex: 0 0 4px; width: 36px; margin: 9px auto 0; border-radius: 4px; background: var(--nc-border); }
  .notification-panel-header { padding: 12px 16px 16px; gap: 10px; }
  .notification-heading h2 { font-size: 18px; }
  .notification-close { width: 44px; height: 44px; flex-basis: 44px; }
  .notification-content { padding: 12px; }
  .notification-device-heading > span { font-size: 12px; }
  .notification-action { min-height: 44px; flex: 1 1 130px; }
  .notification-mark-all, .notification-goto { min-height: 44px; }
  .notification-item { padding: 14px 12px; }
  .notification-item-title strong { font-size: 14px; }
  .notification-panel-footer { padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); }
  .notification-panel-enter-from .notification-panel,
  .notification-panel-leave-to .notification-panel { transform: translateY(24px); }
  :global(.mobile-topbar-notification .notification-trigger) { width: 44px; height: 44px; }
  :global(.sidebar-notification-center .notification-trigger) { min-height: 44px; }
}

@media (max-width: 359.98px) {
  .notification-header-icon { display: none; }
  .notification-device summary { gap: 6px; padding-inline: 10px; }
  .notification-device-icon { display: none; }
  .notification-panel-footer { flex-wrap: wrap; }
  .notification-goto { flex: 1; }
}

@media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .notification-panel { max-height: calc(100dvh - 12px - env(safe-area-inset-top)); }
  .notification-panel-header { padding-block: 8px; }
  .notification-panel-footer { padding-top: 8px; }
}

@media (prefers-reduced-motion: reduce) {
  .notification-panel-enter-active,
  .notification-panel-leave-active,
  .notification-panel-enter-active .notification-panel,
  .notification-panel-leave-active .notification-panel,
  .notification-panel button,
  .notification-device-chevron { transition: none; }
  .notification-spin { animation: none; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .notification-panel, html.dark .notification-panel {
    --nc-surface: var(--mobile-surface, #ffffff);
    --nc-text: var(--mobile-text, #243449);
    --nc-muted: var(--mobile-muted, #52637a);
    --nc-border: var(--mobile-border, #dce5ee);
    max-height: min(86dvh, calc(100% - 12px - env(safe-area-inset-top)));
  }
}

</style>
