<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { RefreshCw, X } from "@lucide/vue";
import { categoryMetaDateLabel, categoryMetaKey, categoryStageText } from "../../../shared/docScheduleCategory.mjs";

defineProps({ drafts: { type: Array, required: true }, storageError: Boolean, loadError: String });
const emit = defineEmits(["close", "reload", "retry", "replace", "discard"]);
const dialog = ref(null);
let previousFocus;
onMounted(() => { previousFocus = document.activeElement; dialog.value.showModal(); });
onBeforeUnmount(() => {
  dialog.value?.close();
  void nextTick(() => { if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); });
});
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="category-recovery-dialog" aria-labelledby="category-recovery-title"
            @cancel.prevent="emit('close')" @click="event => { if (event.target === dialog) emit('close'); }">
      <header><h3 id="category-recovery-title">分类标签保存与恢复</h3><button type="button" aria-label="关闭分类标签恢复" @click="emit('close')"><X :size="19" /></button></header>
      <main>
        <div v-if="loadError" class="recovery-warning" role="alert"><p>{{ loadError }}</p><button type="button" @click="emit('reload')"><RefreshCw :size="14" />重新读取标签</button></div>
        <p v-if="storageError" class="recovery-warning" role="alert">标签草稿写入本机异常，请保持此页面打开并重试保存。</p>
        <p v-if="!drafts.length && !loadError && !storageError" class="recovery-empty">分类标签已全部保存。</p>
        <article v-for="draft in drafts" :key="categoryMetaKey(draft.value)">
          <p class="recovery-category">{{ draft.value.parent_category }} / {{ draft.value.category }}</p>
          <p>{{ categoryMetaDateLabel(draft.value.schedule_date) }} · {{ categoryStageText(draft.value) || '清除标签' }}</p>
          <p v-if="draft.error && draft.status !== 'saving'" class="recovery-error" role="alert">{{ draft.error }}</p>
          <p v-if="draft.status === 'saving'" role="status">保存中…</p>
          <p v-if="draft.status === 'conflict'">云端：{{ categoryStageText(draft.current) || '未设置' }}</p>
          <footer>
            <button v-if="draft.status !== 'conflict'" type="button" class="primary" :disabled="draft.status === 'saving'" @click="emit('retry', draft.value)"><RefreshCw :size="14" />重试保存</button>
            <button v-else type="button" class="primary" @click="emit('replace', draft.value)">使用本次标签</button>
            <button type="button" :disabled="draft.status === 'saving'" @click="emit('discard', draft.value)">{{ draft.status === 'conflict' ? '采用云端' : '丢弃标签草稿' }}</button>
          </footer>
        </article>
      </main>
    </dialog>
  </Teleport>
</template>

<style scoped>
.category-recovery-dialog { --recovery-bg: #fff; --recovery-text: #334155; --recovery-muted: #64748b; --recovery-border: #e2e8f0; --recovery-soft: #f8fafc; position: fixed; inset: 0; width: min(560px, calc(100vw - 24px)); max-height: calc(100dvh - 32px); margin: auto; padding: 0; border: 1px solid var(--recovery-border); border-radius: 18px; color: var(--recovery-text); background: var(--recovery-bg); box-shadow: 0 20px 60px #0f172a33; }
.category-recovery-dialog[open] { display: flex; flex-direction: column; }
.category-recovery-dialog::backdrop { background: #0f172a66; }
header { display: flex; flex-shrink: 0; justify-content: space-between; align-items: center; gap: 12px; padding: 18px 20px; border-bottom: 1px solid var(--recovery-border); }
h3 { font-size: 16px; font-weight: 700; }
main { min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 16px 20px; }
article { padding: 12px; margin-bottom: 10px; border: 1px solid var(--recovery-border); border-radius: 10px; }
p { font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
.recovery-category { font-weight: 650; }
article > p + p { margin-top: 5px; color: var(--recovery-muted); }
article > .recovery-error { color: #b45309; }
footer { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 34px; padding: 6px 10px; border: 1px solid var(--recovery-border); border-radius: 8px; font-size: 12px; cursor: pointer; background: var(--recovery-soft); }
header button { padding: 5px; background: transparent; border-color: transparent; }
button:disabled { opacity: .5; cursor: wait; }
button:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }
.primary { color: #fff; background: #2563eb; border-color: #2563eb; }
.recovery-warning { padding: 10px; margin-bottom: 10px; border-radius: 8px; color: #92400e; background: #fffbeb; }
.recovery-warning button { margin-top: 8px; }
.recovery-empty { padding: 24px 0; color: var(--recovery-muted); text-align: center; }
html.dark .category-recovery-dialog { --recovery-bg: #111827; --recovery-text: #e2e8f0; --recovery-muted: #a5b4c8; --recovery-border: #334155; --recovery-soft: #1e293b; }
html.dark .category-recovery-dialog::backdrop { background: #020617a6; }
html.dark .recovery-warning { color: #fcd34d; background: #3d2b13; }
html.dark article > .recovery-error { color: #fcd34d; }
@media (max-width: 600px) { header, main { padding: 14px; } button { min-height: 44px; } }
</style>
