import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

const MOBILE_MEDIA = "(max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)";

// 跟随真正可见的窗口；不把双指缩放误认为键盘，也不修改文档滚动位置。
export function useMobileVisualViewport(enabled = () => true) {
  const viewport = ref(null);
  let frame = 0;
  let heldViewport = null;
  let releaseTimer = 0;

  function clearHold() {
    window.clearTimeout(releaseTimer);
    heldViewport = null;
  }

  function hold() {
    if (!viewport.value) return;
    clearHold();
    const lock = { width: window.innerWidth, ...viewport.value, closing: false };
    heldViewport = lock;
    return (immediate = false) => {
      if (heldViewport !== lock) return;
      if (immediate) clearHold();
      else {
        lock.closing = true;
        // 等软键盘开始收起后的可见视口恢复，避免关闭弹窗时背景闪动。
        window.clearTimeout(releaseTimer);
        releaseTimer = window.setTimeout(() => { clearHold(); update(); }, 500);
      }
      update();
    };
  }

  function update() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!enabled() || !window.matchMedia(MOBILE_MEDIA).matches) {
        viewport.value = null;
        return;
      }
      const visible = window.visualViewport;
      if (visible && Math.abs(visible.scale - 1) > 0.05) return;
      const height = visible?.height ?? window.innerHeight;
      if (!Number.isFinite(height) || height <= 0) return;
      const top = Math.max(0, visible?.offsetTop || 0);
      if (heldViewport) {
        if (window.innerWidth === heldViewport.width
          && (!heldViewport.closing || height < heldViewport.height - 64 || top > heldViewport.top + 4)) return;
        if (heldViewport.closing) clearHold();
        else Object.assign(heldViewport, { width: window.innerWidth, height, top });
      }
      viewport.value = { height, top };
    });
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
    window.addEventListener("orientationchange", update);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
  });
  onBeforeUnmount(() => {
    clearHold();
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", update);
    window.removeEventListener("orientationchange", update);
    window.visualViewport?.removeEventListener("resize", update);
    window.visualViewport?.removeEventListener("scroll", update);
  });
  return { style, active, compact, hold };
}
