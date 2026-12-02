import { computed, onBeforeUnmount, onMounted, ref } from "vue";

const MOBILE = "(max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)";

// Navigation surfaces only; editable content and OS back-gesture edges keep their native gestures.
export function useSwipeNavigation({ onStep, canStep = () => true, enabled = () => true, horizontalRatio = 1 }) {
  const offset = ref(0);
  const dragging = ref(false);
  let gesture = null;
  let frame = null;
  let suppressClickUntil = 0;
  function reset() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    const previous = gesture;
    gesture = null;
    dragging.value = false;
    offset.value = 0;
    if (previous?.element.hasPointerCapture(previous.id)) previous.element.releasePointerCapture(previous.id);
  }
  function start(event) {
    reset();
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0) || !enabled() || !window.matchMedia(MOBILE).matches) return;
    if (event.clientX < 20 || event.clientX > window.innerWidth - 20 || event.target.closest('input, textarea, select, [contenteditable="true"], [data-swipe-ignore]')) return;
    suppressClickUntil = 0;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, element: event.currentTarget,
      threshold: Math.max(32, Math.min(64, event.currentTarget.clientWidth * .14)),
      reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches };
  }
  function move(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (!enabled()) { reset(); return; }
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!dragging.value) {
      if (Math.abs(dy) > 8 && Math.abs(dy) * horizontalRatio >= Math.abs(dx)) { reset(); return; }
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy) * horizontalRatio) return;
      dragging.value = true;
      gesture.element.setPointerCapture(event.pointerId);
    }
    if (event.cancelable) event.preventDefault();
    if (frame !== null) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = null;
      if (gesture) offset.value = gesture.reduced ? 0 : Math.max(-48, Math.min(48, dx * (canStep(dx < 0 ? 1 : -1) ? .32 : .08)));
    });
  }
  function end(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dx = event.clientX - gesture.x, step = dx < 0 ? 1 : -1;
    const dy = event.clientY - gesture.y;
    const commit = dragging.value && Math.abs(dx) >= gesture.threshold && Math.abs(dx) > Math.abs(dy) * horizontalRatio && enabled() && canStep(step);
    if (dragging.value) suppressClickUntil = performance.now() + 400;
    reset();
    if (commit) onStep(step);
  }
  function click(event) {
    if (event.detail > 0 && performance.now() < suppressClickUntil) { event.preventDefault(); event.stopPropagation(); }
  }
  const bindings = {
    onPointerdown: start, onPointermove: move, onPointerup: end, onPointercancel: reset,
    onLostpointercapture: event => { if (event.target === gesture?.element) reset(); },
    onPointerleave: () => { if (!dragging.value) reset(); }, onClickCapture: click
  };
  const style = computed(() => ({ transform: offset.value ? `translate3d(${offset.value}px,0,0)` : undefined,
    transition: dragging.value ? "none" : "transform 200ms ease" }));
  onMounted(() => window.addEventListener("resize", reset));
  onBeforeUnmount(() => { reset(); window.removeEventListener("resize", reset); });
  return { bindings, style, reset };
}
