<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { Check, Loader2, Tag, X } from "@lucide/vue";
import { DOC_CATEGORY_STAGES, DOC_CUSTOM_LABEL_MAX_LENGTH, categoryStageHasProgress, categoryStageText, validCategoryState } from "../../../shared/docScheduleCategory.mjs";

const props = defineProps({ meta: Object, editable: Boolean, saving: Boolean, error: String, conflict: Boolean, current: Object });
const emit = defineEmits(["save", "discard", "replace"]);
const trigger = ref(null);
const panel = ref(null);
const open = ref(false);
const stage = ref(null);
const progress = ref(0);
const customLabel = ref("");
const validation = ref("");
const position = ref({});
const label = computed(() => categoryStageText(props.meta));
const hasProgress = computed(() => categoryStageHasProgress(stage.value));
const progressLabel = computed(() => stage.value === "analysis" ? "分析进度" : "开发进度");
function place() {
  if (!trigger.value) return;
  const rect = trigger.value.getBoundingClientRect();
  const width = Math.min(300, window.innerWidth - 24);
  const height = panel.value?.offsetHeight || 360;
  position.value = { width: `${width}px`, left: `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`,
    top: `${Math.max(12, Math.min(rect.bottom + 7, window.innerHeight - height - 12))}px` };
}
async function toggle() {
  if (!props.editable || props.saving) return;
  open.value = !open.value;
  if (!open.value) return;
  stage.value = props.meta?.stage || null;
  progress.value = props.meta?.development_progress ?? 0;
  customLabel.value = props.meta?.custom_label || "";
  validation.value = "";
  place();
  await nextTick(); place(); panel.value?.querySelector("button")?.focus();
}
function close() { if (!props.saving) { open.value = false; trigger.value?.focus({ preventScroll: true }); } }
function submit(replace = false) {
  const value = { stage: stage.value, custom_label: stage.value === "custom" ? customLabel.value.trim() : null,
    development_progress: stage.value === null ? null : hasProgress.value ? progress.value : props.meta?.development_progress ?? null };
  if (!validCategoryState(value)) { validation.value = stage.value === "custom" ? "请输入 1–32 字的单行标签" : "请输入 0–100 的整数百分比"; return; }
  validation.value = ""; emit(replace ? "replace" : "save", value);
}
const outside = (event) => { if (!props.saving && !trigger.value?.contains(event.target) && !panel.value?.contains(event.target)) open.value = false; };
const escape = (event) => { if (open.value && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } };
watch(open, (value) => {
  if (value) { document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape, true); window.addEventListener("resize", place); window.addEventListener("scroll", place, true); }
  else cleanup();
});
watch(() => [props.saving, props.error], ([saving, error], [wasSaving]) => { if (wasSaving && !saving && !error) close(); });
watch(stage, async () => { validation.value = ""; await nextTick(); place(); });
watch(() => [validation.value, props.error, props.conflict], async () => {
  if (open.value) { await nextTick(); place(); }
});
watch(progress, (value) => { if (Number.isInteger(value) && value >= 0 && value <= 100) validation.value = ""; });
watch(customLabel, (value) => { if (value.trim() && [...value.trim()].length <= DOC_CUSTOM_LABEL_MAX_LENGTH) validation.value = ""; });
function cleanup() { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); }
onBeforeUnmount(cleanup);
</script>

<template>
  <span class="category-stage-picker" :class="{ 'has-stage': label, 'is-editing': open }" @click.stop @dblclick.stop @keydown.stop>
    <button v-if="editable" ref="trigger" type="button" class="category-stage-trigger" :class="meta?.stage || 'unset'"
            :aria-label="label ? `编辑工作阶段：${label}` : '设置子分类工作阶段'" :title="label || '设置工作阶段'"
            :aria-expanded="open" aria-haspopup="dialog" :disabled="saving" @click="toggle">
      <Loader2 v-if="saving" :size="13" class="animate-spin" /><Tag v-else-if="!label" :size="14" /><span v-if="label">{{ label }}</span>
      <span v-if="error" class="stage-unsaved" aria-label="标签未保存">•</span>
    </button>
    <span v-else-if="label" class="category-stage-trigger stage-readonly" :class="meta?.stage" :title="label">{{ label }}</span>
    <Teleport to="body">
      <form v-if="open" ref="panel" class="category-stage-panel" :style="position" role="dialog" aria-label="子分类工作阶段" :aria-busy="saving"
            @submit.prevent="submit()" @click.stop @keydown.stop>
        <header><strong>工作阶段</strong><button type="button" aria-label="关闭工作阶段" :disabled="saving" @click="close"><X :size="16" /></button></header>
        <div class="stage-options" role="group" aria-label="选择工作阶段">
          <button v-for="option in DOC_CATEGORY_STAGES" :key="option.value" type="button" :class="[option.value, { selected: stage === option.value }]"
                  :aria-pressed="stage === option.value" :disabled="saving" @click="stage = option.value">
            <span class="stage-option-label"><span class="stage-option-dot" aria-hidden="true"></span>{{ option.label }}</span><Check v-if="stage === option.value" :size="14" />
          </button>
        </div>
        <div v-if="stage === 'custom'" class="stage-custom-field">
          <label>标签文字 <span>{{ [...customLabel].length }}/{{ DOC_CUSTOM_LABEL_MAX_LENGTH }}</span></label>
          <input v-model="customLabel" type="text" :maxlength="DOC_CUSTOM_LABEL_MAX_LENGTH * 2" required
                 aria-label="自定义标签文字" placeholder="输入自定义标签，最多32字" :disabled="saving" />
        </div>
        <div v-if="hasProgress" class="stage-progress-field">
          <label>{{ progressLabel }} <span class="stage-number"><input v-model.number="progress" type="number" min="0" max="100" step="1" required :aria-label="`${progressLabel}百分比`" :disabled="saving" />%</span></label>
          <div class="stage-presets"><button v-for="value in [0, 25, 50, 75, 100]" :key="value" type="button" :disabled="saving" @click="progress = value">{{ value }}%</button></div>
        </div>
        <p v-if="validation || error" class="stage-error" role="alert">{{ validation || error }}</p>
        <div v-if="conflict" class="stage-conflict"><p>云端：{{ categoryStageText(current) || '未设置' }}</p><button type="button" :disabled="saving" @click="emit('discard'); close()">采用云端</button><button type="button" :disabled="saving" @click="submit(true)">使用本次标签</button></div>
        <footer><button type="button" :disabled="saving" @click="stage = null; validation = ''">清除标签</button><div><button type="button" :disabled="saving" @click="close">取消</button><button type="submit" class="stage-save" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button></div></footer>
      </form>
    </Teleport>
  </span>
</template>

<style scoped>
.category-stage-picker { display: inline-flex; flex: 0 0 auto; font-weight: 500; }
.category-stage-trigger { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 24px; padding: 2px 7px; border: 1px solid transparent; border-radius: 7px; white-space: nowrap; font-size: 12px; line-height: 18px; cursor: pointer; color: #64748b; background: #f1f5f9; }
.category-stage-trigger.unset { padding: 3px; background: transparent; }
.category-stage-trigger.analysis, .stage-options .analysis { color: #475569; background: #f1f5f9; border-color: #e2e8f0; }
.category-stage-trigger.pending_development, .stage-options .pending_development { color: #9a3412; background: #fff7ed; border-color: #fed7aa; }
.category-stage-trigger.development, .stage-options .development { color: #1d4ed8; background: #eff6ff; border-color: #dbeafe; }
.category-stage-trigger.pending_testing, .stage-options .pending_testing { color: #155e75; background: #ecfeff; border-color: #a5f3fc; }
.category-stage-trigger.testing, .stage-options .testing { color: #7e22ce; background: #faf5ff; border-color: #f3e8ff; }
.category-stage-trigger.pending_release, .stage-options .pending_release { color: #92400e; background: #fffbeb; border-color: #fde68a; }
.category-stage-trigger.released, .stage-options .released { color: #047857; background: #ecfdf5; border-color: #a7f3d0; }
.category-stage-trigger.custom, .stage-options .custom { color: #4338ca; background: #eef2ff; border-color: #c7d2fe; }
.category-stage-trigger.custom { max-width: 180px; }
.category-stage-trigger.custom > span:not(.stage-unsaved) { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.stage-readonly.custom { display: inline-block; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; }
.stage-readonly { cursor: default; }
.stage-unsaved { color: #b45309; }
.category-stage-trigger:focus-visible, .category-stage-panel button:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }
.category-stage-panel { position: fixed; z-index: 1200; max-height: calc(100dvh - 24px); overflow-y: auto; padding: 12px; border: 1px solid #e2e8f0; border-radius: 14px; color: #334155; background: #fff; box-shadow: 0 10px 36px #0f172a29; font-size: 13px; font-weight: 400; }
.category-stage-panel header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.category-stage-panel button { cursor: pointer; border-radius: 6px; padding: 5px 7px; }
.category-stage-panel button:disabled { opacity: .55; cursor: wait; }
.stage-options { display: grid; gap: 3px; }
.stage-options button { display: flex; align-items: center; justify-content: space-between; min-height: 32px; border: 1px solid transparent; text-align: left; }
.stage-options button:hover:not(:disabled), .stage-options button.selected { box-shadow: inset 0 0 0 1px currentColor; }
.stage-options button.selected { font-weight: 600; }
.stage-options button:focus-visible { outline-color: currentColor; }
.stage-option-label { display: inline-flex; align-items: center; gap: 8px; }
.stage-option-dot { width: 6px; height: 6px; flex-shrink: 0; border-radius: 50%; background: currentColor; }
.stage-progress-field { margin-top: 10px; padding-top: 10px; border-top: 1px solid #e2e8f0; }
.stage-progress-field label { display: flex; align-items: center; justify-content: space-between; }
.stage-number { display: inline-flex; gap: 5px; align-items: center; }
.stage-number input { width: 72px; padding: 5px 7px; border: 1px solid #cbd5e1; border-radius: 6px; background: transparent; color: inherit; font-size: 13px; }
.stage-custom-field { margin-top: 10px; padding-top: 10px; border-top: 1px solid #e2e8f0; }
.stage-custom-field label { display: flex; justify-content: space-between; align-items: center; }
.stage-custom-field label span { color: #64748b; font-size: 12px; }
.stage-custom-field input { width: 100%; margin-top: 7px; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 7px; background: transparent; color: inherit; font-size: 13px; }
.stage-custom-field input:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
.stage-presets { display: flex; justify-content: space-between; gap: 3px; margin-top: 8px; }
.stage-presets button { color: #475569; background: #f1f5f9; font-size: 12px; }
.category-stage-panel footer { display: flex; align-items: center; justify-content: space-between; gap: 5px; margin-top: 12px; padding-top: 10px; border-top: 1px solid #e2e8f0; }
.category-stage-panel footer > div { display: flex; gap: 5px; }
.category-stage-panel .stage-save { color: #fff; background: #2563eb; }
.stage-error { margin-top: 8px; color: #b45309; font-size: 12px; line-height: 1.6; }
.stage-conflict { margin-top: 8px; padding: 8px; border: 1px solid #fcd34d; border-radius: 8px; font-size: 12px; }
.stage-conflict button { color: #1d4ed8; }
html.dark .category-stage-trigger { color: #cbd5e1; background: #253248; }
html.dark .category-stage-trigger.unset { background: transparent; }
html.dark .category-stage-trigger.analysis, html.dark .stage-options .analysis { color: #cbd5e1; background: #253248; border-color: #475569; }
html.dark .category-stage-trigger.pending_development, html.dark .stage-options .pending_development { color: #fdba74; background: #3b2414; border-color: #75401f; }
html.dark .category-stage-trigger.development, html.dark .stage-options .development { color: #93c5fd; background: #172c4c; border-color: #1e4675; }
html.dark .category-stage-trigger.pending_testing, html.dark .stage-options .pending_testing { color: #67e8f9; background: #12333d; border-color: #225766; }
html.dark .category-stage-trigger.testing, html.dark .stage-options .testing { color: #d8b4fe; background: #30204d; border-color: #553378; }
html.dark .category-stage-trigger.pending_release, html.dark .stage-options .pending_release { color: #fcd34d; background: #3d2b13; border-color: #73501f; }
html.dark .category-stage-trigger.released, html.dark .stage-options .released { color: #6ee7b7; background: #113c32; border-color: #1e6451; }
html.dark .category-stage-trigger.custom, html.dark .stage-options .custom { color: #a5b4fc; background: #26254b; border-color: #514d86; }
html.dark .category-stage-panel { color: #e2e8f0; background: #111827; border-color: #334155; }
html.dark .stage-progress-field, html.dark .category-stage-panel footer, html.dark .stage-number input,
html.dark .stage-custom-field, html.dark .stage-custom-field input { border-color: #475569; }
html.dark .stage-custom-field label span { color: #94a3b8; }
html.dark .stage-presets button { color: #cbd5e1; background: #253248; }
html.dark .stage-error, html.dark .stage-unsaved { color: #fcd34d; }
html.dark .stage-conflict button { color: #93c5fd; }
@media (hover: hover) and (pointer: fine) {
  .category-stage-picker:not(.has-stage):not(.is-editing):not(:focus-within) { opacity: 0; }
  :global(.category-header:hover) .category-stage-picker, :global(.category-header:focus-within) .category-stage-picker { opacity: 1; }
}
@media (pointer: coarse) { .category-stage-trigger { min-height: 40px; min-width: 40px; } .category-stage-panel button { min-height: 44px; } }
@media (max-width: 600px) { .category-stage-trigger.custom { max-width: 140px; } .stage-custom-field input { min-height: 44px; font-size: 16px; } }
</style>
