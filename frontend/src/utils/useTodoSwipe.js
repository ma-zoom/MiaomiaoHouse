import { ref, watch, getCurrentScope, onScopeDispose } from "vue";

export const TODO_SWIPE = Symbol("todo-swipe");
export const TODO_DELETE_WIDTH = 76;

// 普通清单与四象限共享展开状态；手势只揭示删除入口，不直接删除。
export function useTodoSwipe({ isDisabled = () => false, onComplete = () => {} } = {}) {
  const activeSwipeTodoId = ref(null);
  const swipeOffsetMap = ref({});
  const isTouchSwiping = ref(false);
  let gesture = null;
  let suppressedId = null;
  let suppressedUntil = 0;

  function closeSwipeAction(id) {
    if (id != null && activeSwipeTodoId.value !== id) return;
    swipeOffsetMap.value = {};
    activeSwipeTodoId.value = null;
  }

  function onTodoTouchStart(event, todo, completeOnRight = true) {
    if (event.isPrimary === false || (event.pointerType === "mouse" && event.button !== 0)) {
      onTodoTouchCancel();
      return;
    }
    if (isDisabled(todo.id)) return;
    if (activeSwipeTodoId.value !== todo.id) closeSwipeAction();
    gesture = { id: todo.id, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
      base: swipeOffsetMap.value[todo.id] || 0, axis: null, completeOnRight };
  }

  function onTodoTouchMove(event, todo) {
    if (!gesture || gesture.id !== todo.id || gesture.pointerId !== event.pointerId) return;
    if (isDisabled(todo.id)) return onTodoTouchCancel();
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
      gesture.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
      if (gesture.axis === "x") {
        try {
          event.currentTarget?.setPointerCapture?.(event.pointerId);
          gesture.captureTarget = event.currentTarget;
        } catch { /* 指针已被系统取消时仍允许安全复位。 */ }
      }
    }
    if (gesture.axis !== "x") return;
    if (event.cancelable) event.preventDefault();
    isTouchSwiping.value = true;
    activeSwipeTodoId.value = todo.id;
    const raw = gesture.base + dx;
    const offset = raw < -TODO_DELETE_WIDTH
      ? Math.max(-92, -TODO_DELETE_WIDTH + (raw + TODO_DELETE_WIDTH) * .2)
      : Math.min(gesture.completeOnRight ? 80 : 0, raw);
    swipeOffsetMap.value = { [todo.id]: offset };
  }

  function onTodoTouchEnd(event, todo) {
    if (!gesture || gesture.id !== todo.id || gesture.pointerId !== event.pointerId) return;
    const finished = gesture;
    const offset = swipeOffsetMap.value[todo.id] || 0;
    gesture = null;
    isTouchSwiping.value = false;
    if (finished.axis !== "x") return;
    suppressedId = todo.id;
    suppressedUntil = Date.now() + 450;
    if (isDisabled(todo.id)) return closeSwipeAction();
    if (offset >= 56 && finished.completeOnRight) {
      closeSwipeAction();
      onComplete(todo);
    } else if (offset <= -38) {
      swipeOffsetMap.value = { [todo.id]: -TODO_DELETE_WIDTH };
      activeSwipeTodoId.value = todo.id;
    } else closeSwipeAction();
  }

  function onTodoTouchCancel() {
    if (!gesture) return;
    const cancelled = gesture;
    gesture = null;
    if (cancelled.axis === "x") {
      suppressedId = cancelled.id;
      suppressedUntil = Date.now() + 450;
    }
    isTouchSwiping.value = false;
    closeSwipeAction();
    const { captureTarget, pointerId } = cancelled;
    if (captureTarget?.hasPointerCapture?.(pointerId)) captureTarget.releasePointerCapture(pointerId);
  }

  function handleSwipeClick(event, todo) {
    if (suppressedId === todo.id && Date.now() < suppressedUntil && event.detail !== 0) {
      suppressedUntil = 0;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (swipeOffsetMap.value[todo.id]) {
      event.preventDefault();
      event.stopPropagation();
      closeSwipeAction();
    }
  }

  function onOutsidePointer(event) {
    if (event.target?.closest?.("[data-todo-id]")?.dataset.todoId !== String(activeSwipeTodoId.value)) closeSwipeAction();
  }
  function onScroll() { if (!isTouchSwiping.value) closeSwipeAction(); }
  function cleanup() {
    if (typeof document === "undefined") return;
    document.removeEventListener("pointerdown", onOutsidePointer, true);
    document.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", onScroll);
  }
  const stop = watch(activeSwipeTodoId, id => {
    cleanup();
    if (id == null || typeof document === "undefined") return;
    document.addEventListener("pointerdown", onOutsidePointer, true);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
  });
  if (getCurrentScope()) onScopeDispose(() => { stop(); cleanup(); });
  return { activeSwipeTodoId, swipeOffsetMap, isTouchSwiping, closeSwipeAction,
    onTodoTouchStart, onTodoTouchMove, onTodoTouchEnd, onTodoTouchCancel, handleSwipeClick };
}
