<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { createInlineDocument, inlineChangeColumn, inlineChangeLine } from "../utils/inlineDiff.js";

const props = defineProps({ modelValue: { type: String, default: "" }, side: { type: String, required: true }, result: Object, currentIndex: { type: Number, default: -1 }, invalid: Boolean });
const emit = defineEmits(["update:modelValue", "composition", "scroll-source"]);
const textarea = ref(null), surface = ref(null), scrollTop = ref(0), scrollLeft = ref(0), viewportHeight = ref(400);
const document = computed(() => createInlineDocument(props.modelValue, props.result, props.side));
const rowHeight = 28, padding = 16;
const first = computed(() => Math.max(0, Math.floor((scrollTop.value - padding) / rowHeight) - 8));
const visible = computed(() => document.value.rows.slice(first.value, first.value + Math.ceil(viewportHeight.value / rowHeight) + 18));
const selectedLine = computed(() => inlineChangeLine(props.result, props.side, props.currentIndex, document.value.rows.length));
let observer, metrics, skipScroll = false;
function measure() { if (textarea.value) viewportHeight.value = textarea.value.clientHeight; }
function onScroll() {
  const el = textarea.value;
  scrollTop.value = el.scrollTop; scrollLeft.value = el.scrollLeft; measure();
  if (skipScroll) { skipScroll = false; return; }
  const line = Math.max(1, Math.floor(el.scrollTop / rowHeight) + 1);
  emit("scroll-source", { line, offset: el.scrollTop % rowHeight, counterpart: document.value.counterpartLines.get(line) ?? line });
}
function scrollToLine(line, offset = 0) {
  if (line == null || !textarea.value) return;
  const el = textarea.value, top = Math.max(0, (line - 1) * rowHeight + offset);
  const actual = Math.min(top, Math.max(0, el.scrollHeight - el.clientHeight));
  if (Math.abs(el.scrollTop - actual) < 0.5) return;
  skipScroll = true; el.scrollTop = actual;
  scrollTop.value = el.scrollTop; scrollLeft.value = el.scrollLeft;
}
function revealColumn(line, column) {
  const el = textarea.value;
  metrics ||= el.ownerDocument.createElement("canvas").getContext("2d");
  if (!metrics) return;
  const style = getComputedStyle(el);
  metrics.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const prefix = document.value.rows[line - 1].text.slice(0, column);
  const parts = prefix.split("\t"), tabWidth = Math.max(1, metrics.measureText(" ").width * 4);
  let width = 0;
  for (let i = 0; i < parts.length; i++) {
    width += metrics.measureText(parts[i]).width;
    if (i < parts.length - 1) width = (Math.floor(width / tabWidth) + 1) * tabWidth;
  }
  const left = Number.parseFloat(style.paddingLeft), right = Number.parseFloat(style.paddingRight);
  const target = left + width, glyphWidth = metrics.measureText("M").width;
  if (target < el.scrollLeft + left || target + glyphWidth > el.scrollLeft + el.clientWidth - right) {
    el.scrollLeft = Math.max(0, target - el.clientWidth / 2);
    scrollLeft.value = el.scrollLeft;
  }
}
async function revealChange(index, selectRange = false) {
  await nextTick();
  const el = textarea.value, line = inlineChangeLine(props.result, props.side, index, document.value.rows.length);
  if (!el || line == null) return;
  const top = Math.max(0, padding + (line - 1) * rowHeight - (el.clientHeight - rowHeight) / 2);
  scrollToLine(1, top);
  revealColumn(line, inlineChangeColumn(props.result, props.side, index, document.value));
  if (selectRange && props.result.mode === "json") {
    const change = props.result.changes[index];
    // textarea offsets normalize CRLF; the parser offsets refer to the untouched file.
    const raw = change[`${props.side}Offset`], length = change[`${props.side}Length`];
    if (raw != null) {
      const start = props.modelValue.slice(0, raw).replace(/\r\n?/g, "\n").length;
      const end = start + props.modelValue.slice(raw, raw + length).replace(/\r\n?/g, "\n").length;
      el.setSelectionRange(start, end);
    }
  }
}
function finishComposition(event) { emit("update:modelValue", event.target.value); emit("composition", false); }
watch(() => props.modelValue, () => nextTick(() => { measure(); scrollTop.value = textarea.value?.scrollTop || 0; scrollLeft.value = textarea.value?.scrollLeft || 0; }));
onMounted(() => { observer = new ResizeObserver(measure); observer.observe(surface.value); measure(); });
onBeforeUnmount(() => observer?.disconnect());
defineExpose({ revealChange, scrollToLine, focus: () => textarea.value?.focus(), getElement: () => textarea.value });
</script>

<template>
  <div ref="surface" class="inline-editor" :class="{ 'has-diff': !!result }">
    <div class="source-highlight" aria-hidden="true">
      <div class="source-lines" :style="{ top: `${padding + first * rowHeight - scrollTop}px` }">
        <div v-for="row in visible" :key="row.line" class="source-row" :class="[row.type, { selected: !!result && (row.changeIds.includes(currentIndex) || row.line === selectedLine) }]" :data-line="row.line" :data-change-ids="row.changeIds.join(',')">
          <span class="source-line-number">{{ row.line }}</span>
          <div class="source-code-clip"><code class="source-code" :style="{ transform: `translateX(${-scrollLeft}px)` }"><template v-if="row.segments"><span v-for="(segment, index) in row.segments" :key="index" :class="{ 'changed-text': segment.changed }">{{ segment.text }}</span></template><template v-else>{{ row.text }}</template></code></div>
        </div>
      </div>
    </div>
    <textarea :id="`diff-source-${side}`" ref="textarea" :value="modelValue" :aria-invalid="invalid" :aria-describedby="`diff-source-help-${side}${invalid ? ` diff-source-error-${side}` : ''}`" :aria-label="`${side === 'a' ? '原内容 A' : '对比内容 B'}，编辑后点击立即对比`" placeholder="粘贴文本或拖入文件，再点击“立即对比”…" wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off" @input="emit('update:modelValue', $event.target.value)" @scroll.passive="onScroll" @compositionstart="emit('composition', true)" @compositionend="finishComposition"></textarea>
  </div>
</template>

<style scoped>
.inline-editor { position:relative; flex:1; min-height:120px; min-width:0; overflow:hidden; background:var(--diff-surface); }
.source-highlight { position:absolute; inset:0; overflow:hidden; pointer-events:none; }
.source-lines { position:absolute; left:0; right:0; }
.source-row { display:flex; height:28px; font:14px/28px ui-monospace,Consolas,monospace; background:var(--diff-surface); color:var(--diff-text); }
.source-row.add { background:var(--diff-added-bg); }
.source-row.remove { background:var(--diff-removed-bg); }
.source-row.modify { background:var(--diff-modified-bg); }
.source-row.selected { box-shadow:inset 3px 0 var(--diff-accent); }
.source-line-number { flex:0 0 48px; width:48px; padding-right:8px; text-align:right; font-size:12px; color:var(--diff-muted); border-right:1px solid var(--diff-border); }
.source-code-clip { flex:1; min-width:0; overflow:hidden; padding-left:12px; }
.source-code { display:block; width:max-content; font:inherit; white-space:pre; tab-size:4; }
.changed-text { border-radius:2px; background:var(--diff-inline); color:var(--diff-inline-text); }
.add .changed-text { background:var(--diff-added-mark); }
.remove .changed-text { background:var(--diff-removed-mark); }
textarea { position:absolute; inset:0 0 0 48px; display:block; width:calc(100% - 48px); height:100%; box-sizing:border-box; resize:none; margin:0; padding:16px 16px 16px 12px; border:0; border-radius:0; background:transparent; color:transparent; -webkit-text-fill-color:transparent; caret-color:var(--diff-text); font:14px/28px ui-monospace,Consolas,monospace; tab-size:4; white-space:pre; overflow:auto; }
textarea::placeholder { color:var(--diff-muted); -webkit-text-fill-color:var(--diff-muted); opacity:.7; }
textarea::selection { background:#c3e6df; color:var(--diff-text); -webkit-text-fill-color:var(--diff-text); }
textarea:focus-visible { outline:2px solid var(--diff-accent); outline-offset:-2px; }
@media (max-width:820px) { textarea, .source-row { font-size:16px; } }
@media (forced-colors: active) { .source-highlight { display:none; } textarea { color:CanvasText; -webkit-text-fill-color:CanvasText; } }
</style>
