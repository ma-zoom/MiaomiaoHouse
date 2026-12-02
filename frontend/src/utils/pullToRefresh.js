// 移动端下拉刷新 composable：绑定到页面内部的滚动容器。
// 用法：const ptr = usePullToRefresh(scrollElRef, refreshFn)
// 模板中把 ptr.state.distance 绑到指示器位移，容器上无需手动绑事件（监听器在此挂载）。
import { onBeforeUnmount, reactive } from "vue";

const TRIGGER_DISTANCE = 64; // 触发刷新的拉动距离（px）
const MAX_DISTANCE = 96;     // 指示器最大位移（px）
const RESISTANCE = 0.45;     // 跟手阻尼

export function usePullToRefresh(containerRef, refreshFn) {
  const state = reactive({
    distance: 0,       // 当前下拉位移
    pulling: false,    // 手指按住拉动中
    refreshing: false  // 刷新请求进行中
  });

  let startY = 0;
  let startActive = false;

  function atScrollTop(el) {
    return el.scrollTop <= 0;
  }

  function handleTouchStart(event) {
    const el = containerRef.value;
    if (!el || state.refreshing) return;
    if (!atScrollTop(el)) return;
    // 仅响应单指、且目标不是表单控件（避免干扰输入滑选）。
    if (event.touches.length !== 1) return;
    startY = event.touches[0].clientY;
    startActive = true;
  }

  function handleTouchMove(event) {
    const el = containerRef.value;
    if (!el || !startActive || state.refreshing) return;
    const deltaY = event.touches[0].clientY - startY;
    if (deltaY <= 0) {
      state.pulling = false;
      state.distance = 0;
      return;
    }
    // 只有在容器已到顶且继续下拉时才拦截，避免破坏正常滚动。
    if (!atScrollTop(el)) {
      startActive = false;
      return;
    }
    if (event.cancelable) event.preventDefault();
    state.pulling = true;
    state.distance = Math.min(MAX_DISTANCE, deltaY * RESISTANCE);
  }

  async function handleTouchEnd() {
    if (!startActive) return;
    startActive = false;
    if (!state.pulling) return;
    state.pulling = false;
    if (state.distance < TRIGGER_DISTANCE) {
      state.distance = 0;
      return;
    }
    state.refreshing = true;
    state.distance = TRIGGER_DISTANCE;
    try {
      await refreshFn?.();
    } finally {
      state.refreshing = false;
      state.distance = 0;
    }
  }

  const options = { passive: false };
  const listeners = [
    ["touchstart", handleTouchStart, { passive: true }],
    ["touchmove", handleTouchMove, options],
    ["touchend", handleTouchEnd, { passive: true }],
    ["touchcancel", handleTouchEnd, { passive: true }]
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

  onBeforeUnmount(() => {
    startActive = false;
    unbind();
  });

  return { state, bind, unbind };
}
