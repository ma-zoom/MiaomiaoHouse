import { onBeforeUnmount, reactive, watch } from "vue";

const MAX_TOASTS = 3;
const DEFAULT_DURATION = {
  success: 3200,
  info: 4500,
  warning: 4500,
  error: 0
};

const toasts = reactive([]);
const dismissTimers = new Map();
let nextToastId = 1;

function clearDismissTimer(id) {
  const timer = dismissTimers.get(id);
  if (timer) window.clearTimeout(timer);
  dismissTimers.delete(id);
}

function scheduleDismiss(toast) {
  clearDismissTimer(toast.id);
  if (!toast.duration) return;
  dismissTimers.set(toast.id, window.setTimeout(() => dismissAppToast(toast.id), toast.duration));
}

function findToastIndex(target) {
  return toasts.findIndex((toast) => toast.id === target || (toast.key && toast.key === target));
}

export function dismissAppToast(target) {
  const index = findToastIndex(target);
  if (index < 0) return;
  clearDismissTimer(toasts[index].id);
  toasts.splice(index, 1);
}

export function showAppToast(message, typeOrOptions = "info") {
  const normalizedMessage = String(message || "").trim();
  if (!normalizedMessage) return null;

  const options = typeof typeOrOptions === "string" ? { type: typeOrOptions } : typeOrOptions || {};
  const type = ["success", "info", "warning", "error"].includes(options.type) ? options.type : "info";
  const duration = options.duration ?? DEFAULT_DURATION[type];
  const placement = options.placement || "global";
  const existingIndex = options.key ? findToastIndex(options.key) : -1;

  if (existingIndex >= 0) {
    const existing = toasts[existingIndex];
    Object.assign(existing, {
      revision: existing.revision + 1,
      message: normalizedMessage,
      type,
      duration,
      placement,
      mobilePosition: options.mobilePosition,
      actionLabel: options.actionLabel || "",
      onAction: typeof options.onAction === "function" ? options.onAction : null
    });
    scheduleDismiss(existing);
    return existing.id;
  }

  const toast = {
    id: nextToastId++,
    revision: 0,
    key: options.key || "",
    message: normalizedMessage,
    type,
    duration,
    placement,
    mobilePosition: options.mobilePosition,
    actionLabel: options.actionLabel || "",
    onAction: typeof options.onAction === "function" ? options.onAction : null
  };
  toasts.push(toast);
  scheduleDismiss(toast);

  while (toasts.length > MAX_TOASTS) dismissAppToast(toasts[0].id);
  return toast.id;
}

export async function runAppToastAction(toast) {
  if (!toast.onAction) return;
  const revision = toast.revision;
  const result = await toast.onAction();
  // 操作未完成时可返回 false。复用同一条提示时也要保留更新后的结果。
  if (result !== false && toast.revision === revision) dismissAppToast(toast.id);
}

export function clearAppToasts() {
  dismissTimers.forEach((timer) => window.clearTimeout(timer));
  dismissTimers.clear();
  toasts.splice(0, toasts.length);
}

export function useAppToasts() {
  return { toasts, dismissAppToast };
}

export function useAppToastSource(source, options = {}) {
  const key = options.key || `toast-source-${nextToastId++}`;
  const stop = watch(
    source,
    (message) => {
      if (!message) {
        dismissAppToast(key);
        return;
      }
      showAppToast(message, { ...options, key });
    },
    { immediate: Boolean(options.immediate) }
  );

  onBeforeUnmount(() => {
    stop();
    dismissAppToast(key);
  });
}
