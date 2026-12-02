<script setup>
import { nextTick, onBeforeUnmount, ref, useId } from "vue";
import { Ellipsis } from "@lucide/vue";

defineProps({ disabled: Boolean, hasPreferenceError: Boolean });
const menuId = useId();
const triggerRef = ref(null);
const menuRef = ref(null);
const open = ref(false);
const position = ref({ visibility: "hidden" });
let frame = 0;

function items() {
  return [...(menuRef.value?.querySelectorAll('button:not(:disabled)') || [])];
}
function focusItem(button) {
  button?.focus({ preventScroll: true });
  const menu = menuRef.value;
  if (!button || !menu?.clientHeight) return;
  const bounds = menu.getBoundingClientRect();
  const rect = button.getBoundingClientRect();
  const top = bounds.top + menu.clientTop + 6;
  const bottom = bounds.top + menu.clientTop + menu.clientHeight - 6;
  if (rect.bottom > bottom) menu.scrollTop += rect.bottom - bottom;
  else if (rect.top < top) menu.scrollTop += rect.top - top;
}
function close(restoreFocus = true) {
  if (!open.value) return;
  open.value = false;
  detach();
  if (restoreFocus && triggerRef.value?.getClientRects().length) triggerRef.value.focus({ preventScroll: true });
}
function locate() {
  if (!open.value) return;
  if (!triggerRef.value?.getClientRects().length) return close(false);
  const anchor = triggerRef.value.getBoundingClientRect();
  const viewport = window.visualViewport;
  const leftEdge = Math.max(0, viewport?.offsetLeft || 0) + 8;
  const topEdge = Math.max(0, viewport?.offsetTop || 0) + 8;
  const width = Math.min(248, (viewport?.width || window.innerWidth) - 16);
  const bottomEdge = topEdge + (viewport?.height || window.innerHeight) - 16;
  const top = Math.max(topEdge, Math.min(anchor.bottom + 6, bottomEdge - 48));
  const left = Math.max(leftEdge, Math.min(anchor.right - width, leftEdge + (viewport?.width || window.innerWidth) - 16 - width));
  position.value = { top: `${top}px`, left: `${left}px`, width: `${width}px`, maxHeight: `${Math.max(48, bottomEdge - top)}px` };
}
function schedulePosition() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(locate);
}
function outside(event) {
  if (!triggerRef.value?.contains(event.target) && !menuRef.value?.contains(event.target)) close(false);
}
function onScroll(event) {
  if (!menuRef.value?.contains(event.target)) close(false);
}
function onFocus(event) {
  if (!triggerRef.value?.contains(event.target) && !menuRef.value?.contains(event.target)) close(false);
}
function detach() {
  cancelAnimationFrame(frame);
  document.removeEventListener("pointerdown", outside, true);
  document.removeEventListener("scroll", onScroll, true);
  document.removeEventListener("focusin", onFocus);
  window.removeEventListener("resize", schedulePosition);
  window.visualViewport?.removeEventListener("resize", schedulePosition);
  window.visualViewport?.removeEventListener("scroll", schedulePosition);
}
async function toggle() {
  if (open.value) return close();
  open.value = true;
  position.value = { visibility: "hidden" };
  await nextTick();
  if (!open.value) return;
  locate();
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("scroll", onScroll, true);
  document.addEventListener("focusin", onFocus);
  window.addEventListener("resize", schedulePosition);
  window.visualViewport?.addEventListener("resize", schedulePosition);
  window.visualViewport?.addEventListener("scroll", schedulePosition);
  focusItem(items()[0]);
}
function onKeydown(event) {
  if (event.key === "Escape") {
    event.preventDefault(); event.stopPropagation(); close(); return;
  }
  if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const row = document.activeElement?.closest("[data-menu-row]");
    if (!row || !menuRef.value?.contains(row)) return;
    const buttons = [...row.querySelectorAll('button:not(:disabled)')];
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(document.activeElement);
    focusItem(buttons[(index + (event.key === "ArrowLeft" ? -1 : 1) + buttons.length) % buttons.length]);
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const buttons = items();
  if (!buttons.length) return;
  const index = buttons.indexOf(document.activeElement);
  const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
    : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
  focusItem(buttons[next]);
}
onBeforeUnmount(detach);
</script>

<template>
  <button ref="triggerRef" type="button" class="todo-more-trigger" :disabled="disabled" aria-label="更多待办操作"
    aria-haspopup="menu" :aria-expanded="open" :aria-controls="menuId" title="更多操作" @click="toggle"
    @keydown.down.prevent="open ? focusItem(items()[0]) : toggle()" @keydown.esc.prevent.stop="close()">
    <Ellipsis :size="20" aria-hidden="true" />
    <span v-if="hasPreferenceError" class="todo-more-error-dot" aria-hidden="true"></span>
  </button>
  <Teleport to="body">
    <div v-if="open" :id="menuId" ref="menuRef" class="todo-mobile-more-menu" :style="position" role="menu" aria-label="更多待办操作" @keydown="onKeydown">
      <slot :close="close" />
    </div>
  </Teleport>
</template>

<style scoped>
.todo-more-trigger { position: relative; display: inline-flex; width: 44px; height: 44px; align-items: center; justify-content: center; gap: 2px; border: 0; border-radius: 10px; background: transparent; color: var(--todo-mobile-ink-soft, #334155); cursor: pointer; }
.todo-more-trigger:active { background: var(--todo-mobile-pressed-bg, #eef4f8); }
.todo-more-trigger:disabled { opacity: .5; cursor: wait; }
.todo-more-trigger:focus-visible { outline: 2px solid #0f766e; outline-offset: -2px; }
.todo-more-error-dot { position: absolute; top: 7px; right: 5px; width: 6px; height: 6px; border-radius: 50%; background: #e11d48; }
.todo-mobile-more-menu { position: fixed; z-index: 70; overflow-y: auto; overscroll-behavior: contain; padding: 6px; border: 1px solid #dbe3eb; border-radius: 14px; background: #fff; color: #172033; box-shadow: 0 14px 40px #0f172a26; }
:global(html.dark .todo-mobile-more-menu) { border-color: #34445a; background: #101c2d; color: #edf4ff; }
</style>
