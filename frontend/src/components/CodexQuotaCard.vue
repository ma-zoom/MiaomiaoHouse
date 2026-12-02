<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Clock3, Gauge, RefreshCw, TriangleAlert } from "@lucide/vue";
import { getCodexQuota } from "../api/client.js";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  },
  refreshMinutes: {
    type: Number,
    default: 3
  }
});

const quota = ref({
  five_hour_remaining: null,
  seven_day_remaining: null,
  updated_at: null,
  stale: false
});
const isLoading = ref(false);
const isRefreshAnimating = ref(false);
const errorMessage = ref("");
const MANUAL_REFRESH_ANIMATION_MS = 1350;
let autoRefreshTimerId = 0;
let manualRefreshAnimationTimerId = 0;

const hasQuota = computed(() =>
  Number.isFinite(quota.value.five_hour_remaining) ||
  Number.isFinite(quota.value.seven_day_remaining)
);

const updatedAtLabel = computed(() => {
  if (!quota.value.updated_at) {
    return "等待本地额度记录";
  }

  const date = new Date(quota.value.updated_at);
  if (Number.isNaN(date.getTime())) {
    return "更新时间未知";
  }

  return `更新于 ${new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date)}`;
});

function displayPercent(value) {
  return Number.isFinite(value) ? `${value}%` : "暂无";
}

function progressStyle(value) {
  const percent = Number.isFinite(value) ? value : 0;
  return { width: `${Math.min(100, Math.max(0, percent))}%` };
}

function isQuotaAvailable(value) {
  return Number.isFinite(value);
}

function quotaLevel(value) {
  if (!Number.isFinite(value)) {
    return "empty";
  }
  if (value >= 75) {
    return "abundant";
  }
  if (value >= 25) {
    return "steady";
  }
  if (value >= 10) {
    return "low";
  }
  return "critical";
}

function getRefreshIntervalMs() {
  const minutes = Number(props.refreshMinutes);
  const normalizedMinutes = Number.isInteger(minutes) && minutes >= 1 && minutes <= 60
    ? minutes
    : 3;
  return normalizedMinutes * 60 * 1000;
}

function scheduleAutoRefresh() {
  if (autoRefreshTimerId) {
    window.clearInterval(autoRefreshTimerId);
  }
  autoRefreshTimerId = window.setInterval(() => {
    void refreshQuota();
  }, getRefreshIntervalMs());
}

function startManualRefreshAnimation() {
  if (manualRefreshAnimationTimerId) {
    window.clearTimeout(manualRefreshAnimationTimerId);
    manualRefreshAnimationTimerId = 0;
  }
  isRefreshAnimating.value = true;
  return Date.now();
}

function finishManualRefreshAnimation(startedAt) {
  const elapsed = Date.now() - startedAt;
  const remaining = Math.max(0, MANUAL_REFRESH_ANIMATION_MS - elapsed);
  manualRefreshAnimationTimerId = window.setTimeout(() => {
    isRefreshAnimating.value = false;
    manualRefreshAnimationTimerId = 0;
  }, remaining);
}

async function refreshQuota({ animate = false } = {}) {
  if (isLoading.value) {
    return;
  }

  const animationStartedAt = animate ? startManualRefreshAnimation() : 0;
  isLoading.value = true;
  errorMessage.value = "";
  try {
    quota.value = await getCodexQuota(props.sessionToken);
  } catch (error) {
    errorMessage.value = error.message || "额度读取失败";
  } finally {
    isLoading.value = false;
    if (animate) {
      finishManualRefreshAnimation(animationStartedAt);
    }
  }
}

onMounted(() => {
  void refreshQuota();
  scheduleAutoRefresh();
});

watch(() => props.refreshMinutes, () => {
  scheduleAutoRefresh();
});

onBeforeUnmount(() => {
  if (autoRefreshTimerId) {
    window.clearInterval(autoRefreshTimerId);
    autoRefreshTimerId = 0;
  }
  if (manualRefreshAnimationTimerId) {
    window.clearTimeout(manualRefreshAnimationTimerId);
    manualRefreshAnimationTimerId = 0;
  }
});
</script>

<template>
  <section
    class="codex-quota-card"
    :class="{ 'is-refreshing': isRefreshAnimating }"
    :aria-busy="isLoading"
    aria-label="Codex 剩余额度"
  >
    <header class="quota-header">
      <div class="quota-heading">
        <span class="quota-icon"><Gauge :size="15" stroke-width="2.3" /></span>
        <div>
          <strong>Codex 剩余额度</strong>
          <small>读取本地会话记录</small>
        </div>
      </div>
      <button
        class="quota-refresh"
        type="button"
        :disabled="isLoading || isRefreshAnimating"
        aria-label="刷新 Codex 剩余额度"
        title="手动刷新"
        @click="refreshQuota({ animate: true })"
      >
        <RefreshCw :size="14" :class="{ 'is-spinning': isLoading || isRefreshAnimating }" />
      </button>
    </header>

    <div v-if="errorMessage" class="quota-state is-error">
      <TriangleAlert :size="13" />
      <span>{{ errorMessage }}</span>
    </div>

    <div v-else-if="isLoading && !hasQuota" class="quota-loading">
      <span></span><span></span><span></span>
    </div>

    <div v-else-if="!hasQuota" class="quota-state">
      暂未发现有效额度记录
    </div>

    <div v-else class="quota-windows">
      <article
        v-if="isQuotaAvailable(quota.five_hour_remaining)"
        class="quota-window is-five-hour"
        :class="`is-${quotaLevel(quota.five_hour_remaining)}`"
      >
        <div class="quota-window-label">
          <span class="quota-window-name">5 小时额度</span>
          <span class="quota-window-value">
            <small v-if="isQuotaAvailable(quota.five_hour_remaining)">剩余</small>
            <strong>{{ displayPercent(quota.five_hour_remaining) }}</strong>
          </span>
        </div>
        <div class="quota-track">
          <span class="quota-fill" :style="progressStyle(quota.five_hour_remaining)"></span>
        </div>
      </article>

      <article
        class="quota-window is-seven-day"
        :class="`is-${quotaLevel(quota.seven_day_remaining)}`"
      >
        <div class="quota-window-label">
          <span class="quota-window-name">7 天额度</span>
          <span class="quota-window-value">
            <small v-if="isQuotaAvailable(quota.seven_day_remaining)">剩余</small>
            <strong>{{ displayPercent(quota.seven_day_remaining) }}</strong>
          </span>
        </div>
        <div class="quota-track">
          <span class="quota-fill" :style="progressStyle(quota.seven_day_remaining)"></span>
        </div>
      </article>
    </div>

    <footer class="quota-footer" :class="{ 'is-stale': quota.stale }">
      <Clock3 :size="11" />
      <span>{{ quota.stale ? `数据已过期 · ${updatedAtLabel}` : updatedAtLabel }}</span>
    </footer>
  </section>
</template>

<style scoped>
.codex-quota-card {
  --quota-surface: #ffffff;
  --quota-border: #e2e8f0;
  --quota-heading: #1e293b;
  --quota-text: #475569;
  --quota-muted: #64748b;
  --quota-accent: #0f766e;
  --quota-accent-soft: #f0fdfa;
  --quota-track: #e8eeed;
  --quota-fill: #149487;
  --quota-abundant: #2563a6;
  --quota-abundant-fill: #4a8dcc;
  --quota-warning: #a16207;
  --quota-warning-fill: #d49a27;
  --quota-danger: #be123c;
  --quota-danger-fill: #e35b74;
  position: relative;
  flex: 0 0 auto;
  width: 100%;
  margin: 0 0 3px;
  overflow: hidden;
  border: 1px solid var(--quota-border);
  border-radius: 14px;
  background: var(--quota-surface);
  padding: 12px 12px 10px;
  box-shadow: 0 2px 8px rgb(15 23 42 / 3%);
  font-family: inherit;
  isolation: isolate;
}

.quota-header,
.quota-heading,
.quota-window-label,
.quota-footer,
.quota-state {
  display: flex;
  align-items: center;
}

.quota-header {
  justify-content: space-between;
  gap: 8px;
}

.quota-heading {
  min-width: 0;
  gap: 8px;
}

.quota-icon {
  display: grid;
  width: 29px;
  height: 29px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 9px;
  background: var(--quota-accent-soft);
  color: var(--quota-accent);
  box-shadow: none;
}

.codex-quota-card.is-refreshing .quota-icon {
  animation: quota-icon-pulse 675ms ease-in-out 2;
}

.quota-heading strong {
  display: block;
  color: var(--quota-heading);
  font-size: 12.5px;
  font-weight: 750;
  line-height: 1.28;
  letter-spacing: -0.018em;
}

.quota-heading small {
  display: block;
  margin-top: 1px;
  color: var(--quota-muted);
  font-size: 9px;
  font-weight: 500;
  line-height: 1.35;
}

.quota-refresh {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid var(--quota-border);
  border-radius: 9px;
  background: var(--quota-surface);
  color: var(--quota-muted);
  cursor: pointer;
  box-shadow: none;
  transition: transform 150ms ease, background 150ms ease, color 150ms ease, border-color 150ms ease;
}

.quota-refresh:hover:not(:disabled) {
  background: var(--quota-accent-soft);
  border-color: var(--quota-accent);
  color: var(--quota-accent);
}

.quota-refresh:focus-visible {
  outline: 2px solid var(--quota-accent);
  outline-offset: 2px;
}

.quota-refresh:disabled {
  cursor: wait;
  opacity: 0.68;
}

.codex-quota-card.is-refreshing .quota-refresh {
  border-color: var(--quota-accent);
  background: var(--quota-accent-soft);
  color: var(--quota-accent);
  opacity: 1;
  animation: quota-refresh-halo 675ms ease-in-out 2;
}

.is-spinning {
  animation: quota-spin 800ms linear infinite;
}

.quota-windows {
  display: grid;
  gap: 0;
  margin-top: 11px;
}

.quota-window {
  min-width: 0;
  padding: 0 1px 8px;
}

.quota-window + .quota-window {
  border-top: 1px solid rgba(148, 163, 184, 0.16);
  padding-top: 9px;
}

.codex-quota-card.is-refreshing .quota-window {
  animation: quota-window-refresh 760ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.codex-quota-card.is-refreshing .quota-window.is-seven-day {
  animation-delay: 180ms;
}

.quota-window-label {
  justify-content: space-between;
  gap: 8px;
}

.quota-window-name {
  color: var(--quota-text);
  font-size: 10px;
  font-weight: 650;
  line-height: 1.3;
}

.quota-window-value {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  color: var(--quota-text);
}

.quota-window-value small {
  color: var(--quota-muted);
  font-size: 8px;
  font-weight: 550;
}

.quota-window-value strong {
  color: var(--quota-heading);
  font-size: 14px;
  font-weight: 750;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}

.quota-track {
  position: relative;
  height: 7px;
  margin-top: 6px;
  overflow: hidden;
  border-radius: 999px;
  border: 0;
  background: var(--quota-track);
}

.quota-track::after {
  position: absolute;
  inset: -1px auto -1px 0;
  width: 42%;
  border-radius: inherit;
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(255, 255, 255, 0.16) 24%,
    rgba(255, 255, 255, 0.9) 52%,
    rgba(255, 255, 255, 0.18) 76%,
    transparent 100%
  );
  content: "";
  opacity: 0;
  pointer-events: none;
  transform: translateX(-145%) skewX(-16deg);
}

.quota-fill {
  display: block;
  height: 100%;
  min-width: 0;
  border-radius: inherit;
  border: 0;
  transform-origin: left center;
  transition: width 420ms cubic-bezier(0.22, 1, 0.36, 1);
}

.codex-quota-card.is-refreshing .quota-track::after {
  animation: quota-track-scan 860ms cubic-bezier(0.4, 0, 0.2, 1) both;
}

.codex-quota-card.is-refreshing .quota-fill {
  animation: quota-fill-pulse 760ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.codex-quota-card.is-refreshing .quota-window.is-seven-day .quota-track::after,
.codex-quota-card.is-refreshing .quota-window.is-seven-day .quota-fill {
  animation-delay: 180ms;
}

.quota-window.is-abundant .quota-fill {
  background: var(--quota-abundant-fill);
}

.quota-window.is-abundant .quota-window-value strong {
  color: var(--quota-abundant);
}

.quota-window.is-steady .quota-fill {
  background: var(--quota-fill);
}

.quota-window.is-steady .quota-window-value strong {
  color: var(--quota-accent);
}

.quota-window.is-low .quota-fill { background: var(--quota-warning-fill); }
.quota-window.is-low .quota-window-value strong { color: var(--quota-warning); }
.quota-window.is-critical .quota-fill { background: var(--quota-danger-fill); }
.quota-window.is-critical .quota-window-value strong { color: var(--quota-danger); }

.quota-window.is-empty .quota-window-value strong {
  color: var(--quota-muted);
  font-size: 10px;
  font-weight: 650;
}

.quota-window.is-empty .quota-track {
  background: var(--quota-track);
}

.quota-footer {
  gap: 4px;
  margin-top: 1px;
  border-top: 1px solid var(--quota-border);
  padding: 8px 1px 0;
  color: var(--quota-muted);
  font-size: 8.5px;
  font-weight: 550;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

.quota-footer.is-stale {
  color: var(--quota-warning);
}

.quota-state {
  min-height: 48px;
  justify-content: center;
  gap: 5px;
  color: var(--quota-muted);
  font-size: 9.5px;
  font-weight: 550;
  text-align: center;
}

.quota-state.is-error {
  color: var(--quota-danger);
}

.quota-loading {
  display: grid;
  gap: 7px;
  margin-top: 12px;
}

.quota-loading span {
  height: 6px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--quota-track) 20%, var(--quota-surface) 50%, var(--quota-track) 80%);
  background-size: 220% 100%;
  animation: quota-shimmer 1.3s ease-in-out infinite;
}

.quota-loading span:nth-child(2) {
  width: 82%;
}

.quota-loading span:nth-child(3) {
  width: 58%;
}

:global(html.dark .codex-quota-card) {
  --quota-surface: #17232b;
  --quota-border: #30434c;
  --quota-heading: #e2e8f0;
  --quota-text: #cbd5e1;
  --quota-muted: #9eafba;
  --quota-accent: #7dd3c7;
  --quota-accent-soft: #203d3d;
  --quota-track: #30434c;
  --quota-fill: #54b5a8;
  --quota-abundant: #9cc9f0;
  --quota-abundant-fill: #78aede;
  --quota-warning: #e8c477;
  --quota-warning-fill: #c6a052;
  --quota-danger: #f4a3b1;
  --quota-danger-fill: #da7b8d;
}

@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .codex-quota-card {
    padding: 10px;
    border-radius: 12px;
  }

  .quota-refresh {
    width: 44px;
    height: 44px;
    border-radius: 10px;
    touch-action: manipulation;
  }

  .quota-windows {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-top: 8px;
  }

  .quota-window {
    padding: 0;
  }

  .quota-window:only-child {
    grid-column: 1 / -1;
  }

  .quota-window + .quota-window {
    border-top: 0;
    border-left: 1px solid rgba(148, 163, 184, 0.16);
    padding-top: 0;
    padding-left: 10px;
  }

  .quota-track {
    height: 7px;
    margin-top: 5px;
  }

  .quota-footer {
    margin-top: 7px;
    padding-top: 6px;
  }
}

@keyframes quota-spin {
  to { transform: rotate(360deg); }
}

@keyframes quota-icon-pulse {
  0%, 100% {
    transform: scale(1);
    box-shadow: 0 6px 14px -8px rgb(20 148 135 / 18%);
  }
  50% {
    transform: scale(1.08);
    box-shadow: 0 0 0 4px rgb(20 148 135 / 10%), 0 8px 18px -8px rgb(20 148 135 / 20%);
  }
}

@keyframes quota-refresh-halo {
  0%, 100% {
    box-shadow: none;
  }
  50% {
    box-shadow: 0 0 0 4px rgb(20 148 135 / 9%), 0 6px 14px -8px rgb(20 148 135 / 20%);
  }
}

@keyframes quota-window-refresh {
  0%, 100% {
    transform: translateY(0);
    filter: brightness(1);
  }
  42% {
    transform: translateY(-1px);
    filter: brightness(1.06);
  }
}

@keyframes quota-track-scan {
  0% {
    opacity: 0;
    transform: translateX(-145%) skewX(-16deg);
  }
  18% {
    opacity: 0.85;
  }
  72% {
    opacity: 0.75;
  }
  100% {
    opacity: 0;
    transform: translateX(345%) skewX(-16deg);
  }
}

@keyframes quota-fill-pulse {
  0%, 100% { transform: scaleY(1); }
  42% { transform: scaleY(0.78); }
  68% { transform: scaleY(1.08); }
}

@keyframes quota-shimmer {
  to { background-position: -220% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .is-spinning,
  .quota-loading span,
  .codex-quota-card.is-refreshing .quota-icon,
  .codex-quota-card.is-refreshing .quota-refresh,
  .codex-quota-card.is-refreshing .quota-window,
  .codex-quota-card.is-refreshing .quota-track::after,
  .codex-quota-card.is-refreshing .quota-fill {
    animation: none;
  }

  .codex-quota-card.is-refreshing .quota-track {
    box-shadow: inset 0 1px 2px rgba(100, 116, 139, 0.08), 0 0 0 2px rgb(20 148 135 / 12%);
  }

  .quota-fill,
  .quota-refresh {
    transition: none;
  }
}
</style>
