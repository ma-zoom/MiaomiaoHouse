<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { unifiedDiffRows, visibleDiffRows } from "../utils/diffModel.js";

const props = defineProps({
  result: { type: Object, required: true }, onlyChanges: Boolean, unified: Boolean,
  currentIndex: { type: Number, default: -1 }, stale: Boolean,
  nameA: { type: String, default: "原内容 A" }, nameB: { type: String, default: "对比内容 B" }
});
const emit = defineEmits(["select-change"]);
const left = ref(null), right = ref(null), single = ref(null), measure = ref(null);
const scrollTop = ref(0), viewportHeight = ref(400), rowHeight = ref(36);
let observer;
const items = computed(() => props.unified ? unifiedDiffRows(props.result, props.onlyChanges) : visibleDiffRows(props.result, props.onlyChanges));
const positions = computed(() => {
  const map = new Map();
  items.value.forEach((item, i) => { if (item.index != null && !map.has(item.index)) map.set(item.index, i); });
  return map;
});
const first = computed(() => Math.max(0, Math.floor(scrollTop.value / rowHeight.value) - 8));
const visible = computed(() => items.value.slice(first.value, first.value + Math.ceil(viewportHeight.value / rowHeight.value) + 17));
const totalHeight = computed(() => items.value.length * rowHeight.value);
const widths = computed(() => {
  let a = 0, b = 0;
  for (const row of props.result.rows) { a = Math.max(a, row.a?.text.length || 0); b = Math.max(b, row.b?.text.length || 0); }
  return { a: Math.max(200, a * 9 + 100), b: Math.max(200, b * 9 + 100) };
});
const sides = computed(() => props.unified ? ["single"] : ["a", "b"]);
function element(side) { return side === "a" ? left.value : side === "b" ? right.value : single.value; }
function rowFor(item) { return props.result.rows[item.index]; }
function cellFor(item, side) { return rowFor(item)?.[side === "single" ? item.side : side]; }
function rowType(item, side) {
  const row = rowFor(item);
  if (side === "single" && row.type === "modify") return item.side === "a" ? "remove" : "add";
  return row.type;
}
function selected(item) { return item.index != null && rowFor(item).changeId === props.currentIndex; }
function rowTitle(item, side) {
  const cell = cellFor(item, side);
  return cell ? `${props.result.mode === "json" ? "展示" : "原文"}第 ${cell.line} 行 · 源文件第 ${cell.sourceLine} 行` : "此侧没有对应内容";
}
function symbol(item, side) {
  const type = rowType(item, side);
  return type === "add" ? "+" : type === "remove" ? "−" : type === "modify" ? "~" : "";
}
function selectRow(item) {
  const id = rowFor(item)?.changeId;
  if (id != null && !props.stale) emit("select-change", id);
}
function onScroll(side) {
  const source = element(side);
  if (!source) return;
  scrollTop.value = source.scrollTop;
  viewportHeight.value = source.clientHeight;
  for (const other of sides.value) {
    const target = element(other);
    if (target && target !== source && Math.abs(target.scrollTop - source.scrollTop) > 0.5) target.scrollTop = source.scrollTop;
  }
  if (props.stale || !props.result.changes.length) return;
  const start = Math.floor(source.scrollTop / rowHeight.value);
  const end = Math.ceil((source.scrollTop + source.clientHeight) / rowHeight.value);
  const current = props.result.changes[props.currentIndex];
  const currentPos = current ? positions.value.get(current.firstRow) : null;
  if (currentPos != null && currentPos >= start && currentPos < end) return;
  const center = (start + end) / 2;
  let closest = 0, distance = Infinity;
  props.result.changes.forEach((change, i) => {
    const pos = positions.value.get(change.firstRow);
    if (pos != null && Math.abs(pos - center) < distance) { closest = i; distance = Math.abs(pos - center); }
  });
  emit("select-change", closest, false);
}
async function revealChange(index) {
  await nextTick();
  const change = props.result.changes[index];
  if (!change) return;
  const pos = positions.value.get(change.firstRow);
  if (pos == null) return;
  for (const side of sides.value) {
    const target = element(side);
    if (target) {
      target.scrollTop = Math.max(0, pos * rowHeight.value - (target.clientHeight - rowHeight.value) / 2);
      scrollTop.value = target.scrollTop;
      viewportHeight.value = target.clientHeight;
    }
  }
}
watch([() => props.result, () => props.unified, () => props.onlyChanges], async () => {
  scrollTop.value = 0;
  await nextTick();
  for (const side of sides.value) { const el = element(side); if (el) { el.scrollTop = 0; observer?.observe(el); } }
  await revealChange(props.currentIndex);
});
onMounted(() => {
  observer = new ResizeObserver(() => {
    const el = element(sides.value[0]);
    if (el) viewportHeight.value = el.clientHeight;
    const height = measure.value?.getBoundingClientRect().height;
    if (height) rowHeight.value = Math.ceil(height);
  });
  for (const side of sides.value) { const el = element(side); if (el) observer.observe(el); }
  if (measure.value) observer.observe(measure.value);
  void revealChange(props.currentIndex);
});
onBeforeUnmount(() => observer?.disconnect());
defineExpose({ revealChange });
</script>

<template>
  <section class="diff-result" :class="{ 'is-stale': stale }" aria-label="差异比较结果">
    <div ref="measure" class="row-measure" aria-hidden="true">文字 Ag</div>
    <div class="diff-columns" :class="{ unified }">
      <section v-for="side in sides" :key="side" class="diff-column">
        <header class="column-heading"><strong>{{ side === 'a' ? nameA : side === 'b' ? nameB : 'A 原内容 / B 对比内容' }}</strong><span>{{ side === 'single' ? '− 删除 / + 新增' : result.mode === 'json' ? '展示行号 · 悬停查看源行' : '原文行号' }}</span></header>
        <div :ref="el => { if (side === 'a') left = el; else if (side === 'b') right = el; else single = el; }" class="diff-scroll" tabindex="0" :aria-label="side === 'a' ? '原内容结果，支持滚动' : side === 'b' ? '对比内容结果，支持滚动' : '统一差异结果，支持滚动'" @scroll.passive="onScroll(side)">
          <div class="row-canvas" :style="{ height: `${totalHeight}px`, minWidth: `${side === 'a' ? widths.a : side === 'b' ? widths.b : Math.max(widths.a, widths.b) + 60}px` }">
            <div class="virtual-slice" :style="{ top: `${first * rowHeight}px` }">
              <div v-for="(item, localIndex) in visible" :key="`${first + localIndex}-${side}`" class="diff-row" :class="item.gap ? 'gap-row' : [rowType(item, side), { selected: selected(item), placeholder: !cellFor(item, side) }]" :style="{ height: `${rowHeight}px` }" :title="item.gap ? undefined : rowTitle(item, side)" @click="!item.gap && selectRow(item)">
                <span v-if="item.gap" class="gap-label">… 已省略 {{ item.gap }} 行相同内容</span>
                <template v-else>
                  <span class="line-number" :class="{ dual: side === 'single' }"><template v-if="side === 'single'"><span>{{ rowFor(item).a?.line ?? '·' }}</span><span>{{ rowFor(item).b?.line ?? '·' }}</span></template><template v-else>{{ cellFor(item, side)?.line ?? '·' }}</template></span>
                  <span class="change-symbol" aria-hidden="true">{{ symbol(item, side) }}</span>
                  <code class="line-code"><template v-if="cellFor(item, side)?.segments"><span v-for="(segment, i) in cellFor(item, side).segments" :key="i" :class="{ 'changed-text': segment.changed }">{{ segment.text }}</span></template><template v-else>{{ cellFor(item, side)?.text }}</template><span v-if="cellFor(item, side)?.noFinalNewline && rowFor(item).type !== 'equal'" class="eof-marker"> ↵ 无末尾换行</span></code>
                </template>
              </div>
            </div>
          </div>
          <p v-if="!items.length" class="empty-content">两侧内容均为空</p>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.diff-result { position: relative; display: flex; flex: 1; min-height: 0; overflow: hidden; border: 1px solid var(--diff-border); border-radius: 12px; background: var(--diff-surface); }
.diff-columns { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); width: 100%; min-height: 0; }
.diff-columns.unified { grid-template-columns: minmax(0,1fr); }
.diff-column { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.diff-column + .diff-column { border-left: 1px solid var(--diff-border); }
.column-heading { display: flex; gap: 8px; align-items: center; justify-content: space-between; min-height: 40px; padding: 6px 12px; border-bottom: 1px solid var(--diff-border); background: var(--diff-soft); font-size: 12px; }
.column-heading strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.column-heading > span { flex-shrink: 0; color: var(--diff-muted); font-size: 11px; }
.diff-scroll { position: relative; flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; scrollbar-gutter: stable; }
.diff-scroll:focus-visible { outline: 2px solid var(--diff-accent); outline-offset: -2px; }
.row-canvas { position: relative; min-width: 100%; }
.virtual-slice { position: absolute; left: 0; right: 0; }
.diff-row, .row-measure { font: 14px/1.4 ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace; }
.row-measure { visibility: hidden; position: absolute; pointer-events: none; padding: 8px 0; }
.diff-row { display: flex; align-items: center; white-space: pre; color: var(--diff-text); background: var(--diff-surface); }
.diff-row.add { background: var(--diff-added-bg); }
.diff-row.remove { background: var(--diff-removed-bg); }
.diff-row.modify { background: var(--diff-modified-bg); }
.diff-row.selected { box-shadow: inset 0 2px var(--diff-accent), inset 0 -2px var(--diff-accent); }
.line-number { position: sticky; left: 0; display: block; width: 56px; flex: 0 0 56px; padding: 0 8px; text-align: right; background: inherit; color: var(--diff-muted); font-size: 12px; user-select: none; z-index: 1; }
.line-number.dual { display: flex; gap: 8px; width: 92px; flex-basis: 92px; }
.line-number.dual > span { width: 34px; }
.change-symbol { position: sticky; left: 56px; flex: 0 0 22px; width: 22px; background: inherit; text-align: center; z-index: 1; }
.dual + .change-symbol { left: 92px; }
.line-code { font: inherit; padding-right: 20px; tab-size: 4; white-space: pre; }
.changed-text { border-radius: 2px; background: var(--diff-inline); color: var(--diff-inline-text); }
.add .changed-text { background: var(--diff-added-mark); }
.remove .changed-text { background: var(--diff-removed-mark); }
.gap-row { background: var(--diff-soft); color: var(--diff-muted); }
.gap-label { position: sticky; left: 12px; font: 12px/1.5 system-ui, sans-serif; }
.eof-marker { font: 11px/1.4 system-ui, sans-serif; color: var(--diff-muted); }
.placeholder .line-number { color: var(--diff-muted); }
.empty-content { margin: 20px; color: var(--diff-muted); font-size: 14px; }
.is-stale .diff-columns { opacity: .5; }
@media (max-width: 820px) { .column-heading { flex-wrap: wrap; gap: 2px; } .column-heading > span { font-size: 12px; } }
</style>
