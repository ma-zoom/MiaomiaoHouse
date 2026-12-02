<script setup>
import { ref } from "vue";
import { Check, Loader2, X } from "@lucide/vue";

const props = defineProps({
  content: { type: String, default: "" },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(["update:content", "save", "cancel", "focus"]);
const inputRef = ref(null);
defineExpose({ focus: options => inputRef.value?.focus(options) });

function saveOnEnter(event) {
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!props.saving) emit("save");
}
</script>

<template>
  <form class="task-list-create-row inline-create-mobile" aria-label="行内新增待办" @submit.prevent="emit('save')">
    <label>
      <span class="sr-only">新增待办内容</span>
      <input ref="inputRef" :value="content" :readonly="saving" :aria-busy="saving" type="text" maxlength="500"
        autocomplete="off" autocapitalize="sentences" enterkeyhint="done" placeholder="输入待办内容…"
        @focus="emit('focus')"
        @input="emit('update:content', $event.target.value)" @keydown.enter="saveOnEnter"
        @keydown.esc.prevent="!saving && emit('cancel')" />
    </label>
    <button type="submit" :disabled="saving || !content.trim()" aria-label="保存新增待办" title="保存" @pointerdown.prevent>
      <Loader2 v-if="saving" :size="20" class="animate-spin" /><Check v-else :size="20" />
    </button>
    <button type="button" :disabled="saving" aria-label="取消新增待办" title="取消" @pointerdown.prevent @click="emit('cancel')"><X :size="20" /></button>
  </form>
</template>

<style scoped>
.task-list-create-row { display: flex; align-items: center; gap: 4px; padding: 8px 0; border-bottom: 1px solid #e2e8f0; }
label { flex: 1; min-width: 0; }
input { width: 100%; min-width: 0; min-height: 44px; border: 1px solid #cbd5e1; border-radius: 9px; background: #fff; color: #172033; padding: 8px; font-size: 16px; line-height: 1.5; scroll-margin-block: 12px; }
input::placeholder { color: #526174; }
button { display: inline-flex; flex: 0 0 44px; min-height: 44px; align-items: center; justify-content: center; border: 0; border-radius: 9px; background: transparent; color: #0f766e; cursor: pointer; }
button:last-child { color: #526174; }
button:disabled { opacity: .5; cursor: default; }
input:focus-visible, button:focus-visible { outline: 2px solid #0f766e; outline-offset: -2px; }
button:active { background: #e9f5f1; }
:global(html.dark .todo-page .task-list-create-row) { border-color: #34445a; }
:global(html.dark .todo-page .task-list-create-row input) { background: #101c2d; border-color: #526174; color: #edf4ff; }
:global(html.dark .todo-page .task-list-create-row input::placeholder), :global(html.dark .todo-page .task-list-create-row button:last-child) { color: #b4c4d8; }
:global(html.dark .todo-page .task-list-create-row button) { color: #5eead4; }
:global(html.dark .todo-page .task-list-create-row input:focus-visible), :global(html.dark .todo-page .task-list-create-row button:focus-visible) { outline-color: #5eead4; }
:global(html.dark .todo-page .task-list-create-row button:active) { background: #193b38; }
</style>
