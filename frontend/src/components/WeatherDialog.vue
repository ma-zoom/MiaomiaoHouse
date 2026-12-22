<script setup>
import { onBeforeUnmount, ref } from "vue";

const props = defineProps({ onDismiss: Function });
const emit = defineEmits(["close"]);
const panel = ref(null);
let opener = null;
let pressedOutside = false;
let closing = false;

function showModal(trigger = document.activeElement) {
  const dialog = panel.value;
  if (!dialog || dialog.open) return;
  opener = trigger;
  pressedOutside = false;
  dialog.showModal();
  dialog.scrollTop = 0;
}

async function close() {
  const dialog = panel.value;
  if (!dialog?.open || closing) return;
  closing = true;
  // 保留原生模态层和焦点限制，直到面板与遮罩一起退场。
  dialog.setAttribute("data-closing", "");
  const animations = dialog.getAnimations?.() ?? [];
  if (animations.length) await Promise.allSettled(animations.map(animation => animation.finished));
  if (!dialog.isConnected) return;
  dialog.close();
  dialog.removeAttribute("data-closing");
  closing = false;
  if (opener?.isConnected) opener.focus({ preventScroll: true });
  opener = null;
  emit("close");
}

function dismiss() {
  if (closing) return;
  if (props.onDismiss) props.onDismiss();
  else void close();
}

// 原生 dialog 的内边距和遮罩会收到相同的点击目标。拖动或选中文字后松手也不能误关。
function outside(event) {
  if (event.target !== panel.value) return false;
  const { left, right, top, bottom } = panel.value.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

function onClick(event) {
  if (pressedOutside && outside(event)) dismiss();
  pressedOutside = false;
}

onBeforeUnmount(() => panel.value?.close());
defineExpose({ showModal, close, get open() { return !!panel.value?.open; } });
</script>

<template>
  <dialog
    ref="panel"
    class="weather-dialog weather-control-surface"
    @pointerdown.capture="pressedOutside = outside($event)"
    @pointercancel="pressedOutside = false"
    @click="onClick"
    @keydown.esc.stop
    @cancel.prevent="dismiss"
  >
    <slot />
  </dialog>
</template>

<style scoped>
.weather-dialog[data-closing] { pointer-events: none; }
@media (prefers-reduced-motion: no-preference) {
  .weather-dialog[open] { animation: weather-panel-in 180ms ease-out; }
  .weather-dialog[open]::backdrop { animation: weather-shade 180ms ease-out; }
  .weather-dialog[open][data-closing] { animation: weather-panel-out 200ms ease-in both; }
  .weather-dialog[open][data-closing]::backdrop { animation: weather-shade-out 200ms ease-in both; }
}
@keyframes weather-panel-in {
  from { opacity: 0; transform: scale(.975); }
}
@keyframes weather-panel-out {
  to { opacity: 0; transform: scale(.975); }
}
@keyframes weather-shade {
  from { opacity: 0; }
}
@keyframes weather-shade-out {
  to { opacity: 0; }
}
</style>
