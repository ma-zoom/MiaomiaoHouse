import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

const MOBILE_MEDIA = "(max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)";
// 软键盘会把可视高度压低一截；地址栏和旋转残差到不了这个幅度。
const KEYBOARD_GAP = 120;
const SETTLE_DELAYS = [120, 400, 800];

function editableFocused() {
  const active = globalThis.document?.activeElement;
  if (!active || typeof active.matches !== "function") return false;
  return active.matches("input, textarea, select, [contenteditable='true']");
}

// 跟随真正可见的窗口；不把双指缩放误认为键盘，也不修改文档滚动位置。
// 键盘收起时不使用 offsetTop：iOS 主屏幕旋转后这个值会残留，position:fixed 跟着偏移后，画面和点击会错位。
export function useMobileVisualViewport(enabled = () => true, keepLayout = () => false) {
  const viewport = ref(null);
  let frame = 0;
  let orientationLock = false;
  let orientationTimers = [];
  let retryTimers = [];
  let badSampleRetries = 0;
  let dismissingKeyboard = false;

  function clearTimerList(timers) {
    if (typeof window.clearTimeout !== "function") return;
    for (const id of timers) window.clearTimeout(id);
  }

  function clearOrientationTimers() {
    clearTimerList(orientationTimers);
    orientationTimers = [];
  }

  function clearRetryTimers() {
    clearTimerList(retryTimers);
    retryTimers = [];
  }

  function readSnapshot(settling) {
    const visible = window.visualViewport;
    if (visible && Math.abs(visible.scale - 1) > 0.05) return null;
    const layoutHeight = window.innerHeight;
    const measured = visible?.height ?? layoutHeight;
    if (!Number.isFinite(measured) || measured <= 0) return null;
    const rawTop = Math.max(0, visible?.offsetTop || 0);
    const layout = Number.isFinite(layoutHeight) && layoutHeight > 0 ? layoutHeight : measured;
    const keyboardOpen = layout - measured > KEYBOARD_GAP && !settling;
    // 弹窗自行跟随键盘。升起的前几帧可能未到阈值，关窗后还会收到收起动画的 resize。
    // 背景保持原高度，直到键盘收起或页面上的另一个输入框接管焦点。
    if (keepLayout() || (dismissingKeyboard && !settling && !editableFocused())) {
      dismissingKeyboard = measured < layout - 1;
      return { height: layout, top: 0 };
    }
    dismissingKeyboard = false;
    if (!keyboardOpen) {
      return {
        height: settling ? Math.max(measured, layout) : measured,
        top: 0
      };
    }
    return { height: measured, top: rawTop };
  }

  function scheduleBadSampleRetry() {
    if (badSampleRetries >= 1 || typeof window.setTimeout !== "function") return;
    badSampleRetries += 1;
    retryTimers = SETTLE_DELAYS.map((delay) => {
      let id;
      id = window.setTimeout(() => {
        retryTimers = retryTimers.filter((item) => item !== id);
        update();
      }, delay);
      return id;
    });
  }

  function update() {
    const settling = orientationLock && !editableFocused();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!enabled() || !window.matchMedia(MOBILE_MEDIA).matches) {
        viewport.value = null;
        dismissingKeyboard = false;
        if (orientationLock && orientationTimers.length === 0) orientationLock = false;
        return;
      }
      const next = readSnapshot(settling);
      if (!next) {
        // 缩放或 0 高度不能缩壳，但也不能把上一向的 offsetTop 留在 CSS 变量里。
        if (viewport.value?.top) viewport.value = { height: viewport.value.height, top: 0 };
        const releaseLock = orientationLock && orientationTimers.length === 0;
        if (releaseLock) orientationLock = false;
        if (!orientationLock) scheduleBadSampleRetry();
        return;
      }
      viewport.value = next;
      badSampleRetries = 0;
      clearRetryTimers();
      if (orientationLock && orientationTimers.length === 0) orientationLock = false;
    });
  }

  function onOrientation() {
    if (!enabled() || !window.matchMedia(MOBILE_MEDIA).matches) return;
    orientationLock = true;
    badSampleRetries = 0;
    clearRetryTimers();
    clearOrientationTimers();
    if (typeof window.setTimeout === "function") {
      orientationTimers = SETTLE_DELAYS.map((delay) => {
        let id;
        id = window.setTimeout(() => {
          orientationTimers = orientationTimers.filter((item) => item !== id);
          update();
        }, delay);
        return id;
      });
    }
    update();
  }

  const style = computed(() => viewport.value ? {
    "--mobile-visible-height": `${viewport.value.height}px`,
    "--mobile-visible-top": `${viewport.value.top}px`
  } : {});
  const active = computed(() => viewport.value !== null);
  const compact = computed(() => !!viewport.value && viewport.value.height < 340);
  watch(enabled, update);
  onMounted(() => {
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", onOrientation);
    window.screen?.orientation?.addEventListener?.("change", onOrientation);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
  });
  onBeforeUnmount(() => {
    cancelAnimationFrame(frame);
    clearOrientationTimers();
    clearRetryTimers();
    orientationLock = false;
    window.removeEventListener("resize", update);
    window.removeEventListener("orientationchange", onOrientation);
    window.screen?.orientation?.removeEventListener?.("change", onOrientation);
    window.visualViewport?.removeEventListener("resize", update);
    window.visualViewport?.removeEventListener("scroll", update);
  });
  return { style, active, compact };
}
