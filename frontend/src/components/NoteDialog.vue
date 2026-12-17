<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue";
import { X } from "@lucide/vue";

defineProps({ heading: { type: String, required: true } });
const emit = defineEmits(["close"]);
const panel = ref(null);

// 原生模态层保留记事本的主题变量，并将键盘焦点限制在当前弹窗中。
onMounted(() => panel.value.showModal());
onBeforeUnmount(() => panel.value.close());

function backdrop(event) {
  const rect = panel.value.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) emit("close");
}
</script>

<template>
  <dialog ref="panel" class="note-dialog" :aria-label="heading" data-mobile-viewport
    @cancel.prevent="emit('close')" @click.self="backdrop" @keydown.esc.stop>
    <header>
      <h2>{{ heading }}</h2>
      <button type="button" :aria-label="'关闭' + heading" @click="emit('close')"><X :size="19" /></button>
    </header>
    <slot />
  </dialog>
</template>

<style scoped>
.note-dialog {
  position: fixed;
  inset: 0;
  width: min(420px, calc(100% - 32px));
  max-width: none;
  max-height: calc(100dvh - 32px);
  margin: auto;
  padding: 10px 16px 16px;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--note-border);
  border-radius: 14px;
  color: var(--note-text);
  background: var(--note-surface);
  box-shadow: 0 16px 56px rgb(0 16 35 / .18);
}
.note-dialog::backdrop { background: rgb(7 20 37 / .42); }
header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
h2 { margin: 0; font-size: 17px; font-weight: 600; }
header button {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  color: var(--note-muted);
  cursor: pointer;
}
header button:hover { background: var(--note-soft); color: var(--note-accent); }
header button:focus-visible { outline: 2px solid var(--note-accent); outline-offset: -2px; }
@media (max-width: 640px) {
  .note-dialog {
    inset: auto 0 0;
    width: 100%;
    max-height: calc(100dvh - 16px - env(safe-area-inset-top));
    padding-bottom: max(16px, env(safe-area-inset-bottom));
    border-radius: 16px 16px 0 0;
  }
}
</style>
