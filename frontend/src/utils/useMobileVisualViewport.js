import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

const MOBILE_MEDIA = "(max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)";

// 跟随真正可见的窗口；不把双指缩放误认为键盘，也不修改文档滚动位置。
export function useMobileVisualViewport(enabled = () => true) {
  const viewport = ref(null);
  let frame = 0;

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
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", update);
    window.removeEventListener("orientationchange", update);
    window.visualViewport?.removeEventListener("resize", update);
    window.visualViewport?.removeEventListener("scroll", update);
  });
  return { style, active, compact };
}
