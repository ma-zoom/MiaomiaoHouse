// 横向滑动切换 composable：绑定到元素，横滑超过阈值且位移大于纵向时触发回调。
// 用法：const swipe = useHorizontalSwipe(elRef, (dir) => { ... })  // dir: "left" | "right"
import { onBeforeUnmount } from "vue";

export function useHorizontalSwipe(containerRef, onSwipe, { threshold = 50 } = {}) {
  let startX = 0;
  let startY = 0;
  let tracking = false;

  function handleTouchStart(event) {
    if (event.touches.length !== 1) return;
    startX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
    tracking = true;
  }

  function handleTouchEnd(event) {
    if (!tracking) return;
    tracking = false;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - startX;
    const deltaY = touch.clientY - startY;
    if (Math.abs(deltaX) < threshold || Math.abs(deltaX) <= Math.abs(deltaY)) return;
    onSwipe(deltaX > 0 ? "right" : "left");
  }

  const listeners = [
    ["touchstart", handleTouchStart, { passive: true }],
    ["touchend", handleTouchEnd, { passive: true }],
    ["touchcancel", () => { tracking = false; }, { passive: true }]
  ];

  function bind() {
    const el = containerRef.value;
    if (!el) return;
    listeners.forEach(([type, handler, opts]) => el.addEventListener(type, handler, opts));
  }

  function unbind() {
    const el = containerRef.value;
    if (!el) return;
    listeners.forEach(([type, handler, opts]) => el.removeEventListener(type, handler, opts));
  }

  onBeforeUnmount(unbind);

  return { bind, unbind };
}
