<script setup>
import { ref, onMounted, onBeforeUnmount } from "vue";
import { X, Download, RefreshCw } from "@lucide/vue";
defineProps({ drafts: { type: Array, required: true }, saving: Boolean, storageError: Boolean });
const emit = defineEmits(["close", "retry", "replace", "discard"]);
const dialog = ref(null);
onMounted(() => dialog.value.showModal());
onBeforeUnmount(() => dialog.value?.close());
const labels = { pending: "等待保存", saving: "保存中", error: "保存失败", conflict: "云端内容有变化", missing: "原记录不可访问", recovered: "发现本机草稿" };
function exportDraft(draft) {
  const blob = new Blob([JSON.stringify({ date: draft.value.schedule_date, local: draft.value, original: draft.base, server: draft.current || null }, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = url; link.download = `日报草稿-${draft.value.schedule_date}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function changedFields(draft) {
  const labels = { content: "正文", completed: "完成状态", schedule_date: "日期", record_type: "记录类型", period_start: "周报周期", block_type: "行类型", parent_category: "大分类", category: "子分类", todo_time: draft.value.record_type === "weekly" ? "待办星期" : "待办时间", sequence: "顺序" };
  return Object.keys(draft.value).filter(key => draft.value[key] !== draft.base[key]).map(key => labels[key] || key).join("、") || "内容已一致";
}
</script>

<template>
  <dialog ref="dialog" class="schedule-recovery-dialog" aria-labelledby="recovery-heading" @cancel.prevent="emit('close')" @click="event => { if (event.target === dialog) emit('close'); }">
    <header><div><h3 id="recovery-heading">保存与草稿恢复</h3><p>草稿仅保存在当前浏览器。恢复前会检查云端变化。</p></div><button type="button" aria-label="关闭草稿恢复" @click="emit('close')"><X :size="20" /></button></header>
    <main>
      <p v-if="storageError" class="recovery-warning" role="alert">本机存储不可用或空间不足，部分草稿仅保留在当前页面。请先下载备份，勿直接关闭页面。</p>
      <p v-if="!drafts.length" class="recovery-empty">暂无待恢复的编辑。</p>
      <article v-for="draft in drafts" :key="draft.key" class="recovery-item">
        <div class="recovery-title"><strong>{{ draft.value.record_type === 'weekly' ? `周报 ${draft.value.period_start}` : draft.value.record_type === 'private_todo' ? '私人待办' : draft.value.schedule_date }}</strong><span>{{ labels[draft.status] }}</span></div>
        <p>{{ draft.value.parent_category }} / {{ draft.value.category }} · 修改：{{ changedFields(draft) }}</p>
        <p v-if="draft.error" class="recovery-warning" role="alert">{{ draft.error }}</p>
        <label>本机草稿<textarea readonly :value="draft.value.content" rows="4" /></label>
        <details v-if="changedFields(draft) !== '正文'"><summary>查看其他修改字段</summary><pre>{{ JSON.stringify(draft.value, null, 2) }}</pre></details>
        <label v-if="draft.current">当前云端正文<textarea readonly :value="draft.current.content" rows="4" /></label>
        <details v-if="draft.current"><summary>查看当前云端完整记录</summary><pre>{{ JSON.stringify(draft.current, null, 2) }}</pre></details>
        <footer>
          <button type="button" class="primary" :disabled="saving || draft.status === 'missing'" @click="emit('retry', draft)"><RefreshCw :size="14" />{{ draft.status === 'conflict' ? '重新检查云端' : '重试保存' }}</button>
          <button v-if="draft.status === 'conflict'" type="button" :disabled="saving" @click="emit('replace', draft)">确认采用草稿修改</button>
          <button type="button" @click="exportDraft(draft)"><Download :size="14" />下载备份</button>
          <button type="button" class="danger" :disabled="saving" @click="emit('discard', draft)">丢弃草稿</button>
        </footer>
      </article>
    </main>
  </dialog>
</template>

<style scoped>
.schedule-recovery-dialog { position: fixed; inset: 0; margin: auto; width: min(720px, calc(100vw - 24px)); max-height: calc(100dvh - 32px); padding: 0; border: 1px solid #e2e8f0; border-radius: 18px; color: #334155; background: #fff; box-shadow: 0 20px 60px #0f172a33; }
.schedule-recovery-dialog[open] { display: flex; flex-direction: column; }
.schedule-recovery-dialog::backdrop { background: #0f172a66; }
header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 18px 20px; border-bottom: 1px solid #e2e8f0; flex-shrink: 0; }
h3 { font-size: 17px; font-weight: 700; } p { margin: 6px 0; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
main { overflow: auto; padding: 16px 20px; min-height: 0; }
.recovery-item { padding: 14px; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 12px; }
.recovery-title { display: flex; gap: 12px; justify-content: space-between; font-size: 14px; } .recovery-title span { color: #b45309; font-size: 12px; }
label { display: block; font-size: 12px; margin-top: 10px; }
textarea { display: block; width: 100%; margin-top: 5px; padding: 10px; min-height: 90px; resize: vertical; border-radius: 8px; border: 1px solid #cbd5e1; background: #f8fafc; color: inherit; font: inherit; line-height: 1.6; }
details { margin-top: 8px; font-size: 12px; } pre { white-space: pre-wrap; overflow-wrap: anywhere; }
footer { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 36px; padding: 6px 10px; border-radius: 8px; border: 1px solid #cbd5e1; font-size: 12px; } button:disabled { opacity: .5; cursor: wait; } button:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.primary { background: #2563eb; color: white; border-color: #2563eb; } .danger { color: #be123c; } .recovery-warning { color: #b45309; background: #fffbeb; padding: 8px; border-radius: 8px; } .recovery-empty { padding: 30px 0; text-align: center; }
html.dark .schedule-recovery-dialog { color: var(--ma-dark-text); background: var(--ma-dark-surface); border-color: var(--ma-dark-border-strong); }
html.dark .schedule-recovery-dialog::backdrop { background: #020617a6; }
html.dark .schedule-recovery-dialog :is(header, .recovery-item) { border-color: var(--ma-dark-border); }
html.dark .schedule-recovery-dialog textarea { background: var(--ma-dark-surface-raised); border-color: var(--ma-dark-border-strong); }
html.dark .schedule-recovery-dialog button:not(.primary) { border-color: var(--ma-dark-border-strong); }
html.dark .schedule-recovery-dialog button:not(.primary):hover:not(:disabled) { background: var(--ma-dark-surface-raised); }
html.dark .schedule-recovery-dialog button:focus-visible { outline-color: #93c5fd; }
html.dark .schedule-recovery-dialog .danger { color: #fda4af; }
html.dark .schedule-recovery-dialog .recovery-warning { color: #fde68a; background: #451a03; }
html.dark .schedule-recovery-dialog .recovery-title span { color: #fcd34d; }
@media(max-width:600px) { header, main { padding: 12px; } footer button { min-height: 44px; } }
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .schedule-recovery-dialog { top: calc(var(--mobile-visible-top, 0px) + 12px); bottom: auto; margin-block: 0; max-height: calc(var(--mobile-visible-height, 100dvh) - 24px); }
  header, main { padding: 10px 12px; }
  button { min-height: 44px; }
  :global(.is-short-visible-workbench .schedule-recovery-dialog[open]) { display: block; overflow-y: auto; }
  :global(.is-short-visible-workbench .schedule-recovery-dialog main) { overflow: visible; }
}
</style>
