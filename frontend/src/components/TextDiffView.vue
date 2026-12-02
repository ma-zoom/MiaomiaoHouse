<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from "vue";
import { ArrowDown, ArrowLeftRight, ArrowUp, Check, FileDiff, FileText, Pencil, Play, ShieldCheck, Square, Trash2, Upload } from "@lucide/vue";
import DiffResultPane from "./DiffResultPane.vue";
import InlineDiffEditor from "./InlineDiffEditor.vue";
import { readTextFile, validateTextInput } from "../utils/readTextFile.js";
import { createDiffRunner } from "../utils/diffRunner.js";

const props = defineProps({ active: { type: Boolean, default: true } });
const sources = reactive({ a: { text: "", name: "", encoding: "auto", error: "", reading: false }, b: { text: "", name: "", encoding: "auto", error: "", reading: false } });
const sides = ["a", "b"];
const files = { a: null, b: null }, readSequence = { a: 0, b: 0 }, fileInputs = {}, sourceAreas = {};
const composing = reactive({ a: false, b: false });
const pairInput = ref(null), resultPane = ref(null);
const mode = ref("text"), ignoreTrailingWhitespace = ref(false), onlyChanges = ref(false), forceUnified = ref(false), mobile = ref(false);
const result = shallowRef(null);
const status = ref("idle"), error = ref(""), currentIndex = ref(-1);
let media, disposed = false;
const unified = computed(() => mobile.value || forceUnified.value);
const review = computed(() => status.value === "ready" && !!result.value && (onlyChanges.value || forceUnified.value));
const inlineResult = computed(() => status.value === "ready" ? result.value : null);
const eofHints = computed(() => {
  const hints = {};
  if (inlineResult.value?.mode === "text") for (const side of sides) {
    const last = inlineResult.value.rows.findLast(row => row[side]);
    hints[side] = last?.type !== "equal" && !!last?.[side]?.noFinalNewline;
  }
  return hints;
});
const reading = computed(() => sides.some(side => sources[side].reading));
const compareBlocked = computed(() => reading.value || sides.some(side => composing[side] || sources[side].error));
const navReady = computed(() => status.value === "ready" && !!result.value?.changes.length);
const currentChange = computed(() => result.value?.changes[currentIndex.value] || null);
const statusText = computed(() => {
  if (status.value === "computing") return "正在比较，可随时取消…";
  if (reading.value) return "正在读取文件，完成后点击“立即对比”。";
  if (sides.some(side => sources[side].error)) return "文件或输入有误，请修正后再对比。";
  if (status.value === "stale") return "内容或规则已改变，请点击“立即对比”更新差异。";
  if (status.value === "canceled") return "已取消对比，点击“立即对比”可重新开始。";
  if (status.value === "error") return "对比未完成，请修正提示的问题后点击“立即对比”。";
  if (status.value === "ready") return result.value.changes.length ? `共 ${result.value.changes.length} ${result.value.mode === 'json' ? '项字段变化' : '处差异'}` : "在当前比较规则下没有差异";
  return "准备好两份内容后，点击“立即对比”。";
});
const runner = createDiffRunner({
  createWorker: () => new Worker(new URL("../workers/textDiff.worker.js", import.meta.url), { type: "module" }),
  onState: state => { status.value = state; },
  onError: message => { error.value = message; },
  onResult: value => {
    result.value = value;
    currentIndex.value = value.changes.length ? 0 : -1;
    void nextTick(() => revealCurrent());
  }
});
function invalidate() {
  runner.cancel(false);
  status.value = result.value ? "stale" : "idle";
  currentIndex.value = -1;
  error.value = "";
}
function returnToEditor() { onlyChanges.value = false; forceUnified.value = false; }
function composition(side, active) {
  composing[side] = active;
  if (active) invalidate();
}
function editSource(side, text, force = false) {
  if (!force && sources[side].text === text && !sources[side].error && !sources[side].reading) return;
  readSequence[side]++; sources[side].reading = false;
  files[side] = null; sources[side].text = text; sources[side].name = ""; sources[side].error = "";
  invalidate();
}
async function revealSourceError(side) {
  const sequence = readSequence[side], message = sources[side].error;
  await nextTick();
  if (!props.active || disposed || readSequence[side] !== sequence || sources[side].error !== message) return;
  sourceAreas[side]?.getElement()?.closest(".input-pane")?.querySelector(".error-message")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
async function loadFile(side, file) {
  if (!file) return;
  const sequence = ++readSequence[side];
  // Retain the latest attempted file so an encoding change retries that file.
  files[side] = file;
  sources[side].reading = true; sources[side].error = "";
  returnToEditor();
  invalidate();
  try {
    const loaded = await readTextFile(file, sources[side].encoding);
    if (disposed || readSequence[side] !== sequence) return;
    sources[side].text = loaded.text; sources[side].name = loaded.name;
    returnToEditor();
  } catch (failure) {
    if (!disposed && readSequence[side] === sequence) {
      sources[side].error = `${failure.message} 原内容已保留（文件：${file.name || '文件'}）。`;
      void revealSourceError(side);
    }
  } finally {
    if (!disposed && readSequence[side] === sequence) sources[side].reading = false;
  }
}
function chooseFile(side, event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  void loadFile(side, file);
}
function choosePair(event) {
  const selected = Array.from(event.target.files || []);
  event.target.value = "";
  if (selected.length !== 2) { error.value = "请选择恰好两个文件，分别作为 A 和 B。"; return; }
  void loadFile("a", selected[0]); void loadFile("b", selected[1]);
}
function allowFileDrop(event) {
  if (Array.from(event.dataTransfer?.types || []).includes("Files")) event.preventDefault();
}
function dropFiles(side, event) {
  const selected = Array.from(event.dataTransfer?.files || []);
  if (!selected.length) return; // Native textarea editing handles text drops.
  event.preventDefault();
  if (selected.length === 2) { void loadFile("a", selected[0]); void loadFile("b", selected[1]); }
  else if (selected.length === 1) void loadFile(side, selected[0]);
  else error.value = "每次最多拖入两个文件。";
}
function changeEncoding(side) { if (files[side]) void loadFile(side, files[side]); }
function clearSide(side) { editSource(side, "", true); returnToEditor(); void nextTick(() => sourceAreas[side]?.focus()); }
function swap() {
  for (const side of sides) { readSequence[side]++; sources[side].reading = false; }
  const old = { ...sources.a }; Object.assign(sources.a, sources.b); Object.assign(sources.b, old);
  [files.a, files.b] = [files.b, files.a];
  returnToEditor();
  invalidate();
}
function compare() {
  if (compareBlocked.value || !props.active) return;
  error.value = "";
  for (const side of sides) {
    try { validateTextInput(sources[side].text); sources[side].error = ""; }
    catch (failure) { sources[side].error = failure.message; status.value = "error"; returnToEditor(); void revealSourceError(side); return; }
  }
  runner.run({ a: sources.a.text, b: sources.b.text, mode: mode.value, options: { ignoreTrailingWhitespace: ignoreTrailingWhitespace.value } });
}
function cancelCompare() { runner.cancel(); }
async function revealCurrent(selectRange = false) {
  if (!navReady.value) return;
  const compared = result.value, index = currentIndex.value;
  await nextTick();
  if (!navReady.value || result.value !== compared || currentIndex.value !== index) return;
  if (review.value) { await resultPane.value?.revealChange(index); return; }
  await Promise.all(sides.map(side => sourceAreas[side]?.revealChange(index, selectRange)));
  if (!navReady.value || result.value !== compared || currentIndex.value !== index) return;
  if (mobile.value) sourceAreas[currentChange.value?.aSourceLine == null ? "b" : "a"]?.getElement()?.closest(".input-pane")?.scrollIntoView({ block: "nearest" });
}
function syncScroll(side, position) {
  if (!navReady.value || result.value.mode !== "text" || review.value) return;
  sourceAreas[side === "a" ? "b" : "a"]?.scrollToLine(position.counterpart, position.offset);
}
async function selectChange(index, reveal = true) {
  const target = Number(index);
  if (!navReady.value || !Number.isFinite(target)) return;
  currentIndex.value = Math.max(0, Math.min(result.value.changes.length - 1, Math.trunc(target)));
  if (reveal) await revealCurrent();
}
function jump(event) { if (event.target.value) selectChange(Number(event.target.value) - 1); }
function handleKeydown(event) {
  if (event.isComposing || !props.active) return;
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); compare(); return; }
  if (event.altKey && navReady.value && ["ArrowUp", "ArrowDown"].includes(event.key)) {
    event.preventDefault(); selectChange(currentIndex.value + (event.key === "ArrowDown" ? 1 : -1));
  }
}
async function showOriginal() {
  if (!navReady.value || result.value.mode !== "json") return;
  const change = currentChange.value;
  returnToEditor();
  await revealCurrent(true);
  if (navReady.value && currentChange.value === change) sourceAreas[change.aOffset != null ? "a" : "b"]?.focus();
}
function updateMobile() { mobile.value = media.matches; }
watch([mode, ignoreTrailingWhitespace], () => invalidate(), { flush: "sync" });
watch(review, () => { if (navReady.value) void nextTick(() => revealCurrent()); });
watch(() => props.active, active => {
  if (!active) {
    if (status.value === "computing") runner.cancel();
    for (const side of sides) {
      if (sources[side].reading) sources[side].error = "文件读取已中断，请调整编码或重新选择文件后重试。";
      readSequence[side]++; sources[side].reading = false; composing[side] = false;
    }
  }
});
onMounted(() => { media = window.matchMedia("(max-width: 820px)"); updateMobile(); media.addEventListener("change", updateMobile); });
onBeforeUnmount(() => { disposed = true; runner.dispose(); for (const side of sides) readSequence[side]++; media?.removeEventListener("change", updateMobile); });
</script>

<template>
  <section class="text-diff-page" :class="{ 'has-result': !!result, 'review-mode': review }" tabindex="-1" @keydown="handleKeydown">
    <header class="diff-toolbar">
      <div class="tool-title"><span class="tool-icon"><FileDiff :size="22" /></span><div><h1>差异对比</h1><p>粘贴或导入后，点击“立即对比”查看差异</p></div></div>
      <div class="toolbar-actions"><button type="button" title="同时选择两个文件，按选择顺序导入 A 和 B" @click="pairInput.click()"><Upload :size="16" /><span>导入两份文件</span></button><button type="button" title="交换原内容与对比内容" :disabled="reading" @click="swap"><ArrowLeftRight :size="16" /><span class="compact-label">交换</span></button><button v-if="status === 'computing'" type="button" @click="cancelCompare"><Square :size="15" />取消</button><button v-else type="button" class="primary-button" :disabled="compareBlocked" title="点击后才开始计算，也可按 Ctrl / ⌘ + Enter" @click="compare()"><Play :size="15" />立即对比</button></div>
      <input ref="pairInput" class="sr-only" type="file" multiple tabindex="-1" aria-label="导入两个文本或代码文件" @change="choosePair" />
    </header>
    <div class="diff-controls">
      <div class="comparison-settings"><div class="mode-tabs" role="group" aria-label="比较模式"><button type="button" :aria-pressed="mode === 'text'" :class="{ active: mode === 'text' }" @click="mode = 'text'">文本/代码</button><button type="button" :aria-pressed="mode === 'json'" :class="{ active: mode === 'json' }" @click="mode = 'json'">JSON</button></div><div class="diff-settings"><label v-if="mode === 'text'"><input v-model="ignoreTrailingWhitespace" type="checkbox" />忽略行尾空格</label><span v-else title="忽略格式与对象键顺序，保留数组顺序">忽略格式/键序</span></div></div>
      <div class="result-toolbar">
        <div class="status-message" role="status" aria-live="polite"><Check v-if="status === 'ready' && !result.changes.length" :size="16" /><span>{{ statusText }}</span></div>
        <div v-if="result && status === 'ready'" class="result-options"><div><label><input v-model="onlyChanges" type="checkbox" />仅看差异</label><label v-if="!mobile"><input v-model="forceUnified" type="checkbox" />统一视图</label><span v-if="result.mode === 'text'">新增 {{ result.stats.added }} · 删除 {{ result.stats.removed }} · 修改 {{ result.stats.modified }} 行</span><span v-else>{{ review ? '格式化展示' : '原文标色' }}</span></div><button v-if="result.mode === 'json'" type="button" :disabled="!navReady" @click="showOriginal"><FileText :size="15" />定位原文</button></div>
      </div>
      <div class="control-actions"><span class="local-hint" title="内容仅在本地浏览器处理，每侧最多 1 MB"><ShieldCheck :size="15" />本地<span class="size-limit">1 MB/侧</span></span><button v-if="review" type="button" class="input-toggle" @click="returnToEditor"><Pencil :size="16" />返回编辑</button></div>
      <div v-if="result" class="navigation-actions" role="group" aria-label="差异定位"><button type="button" :disabled="!navReady || currentIndex <= 0" title="上一处差异，Alt + ↑" @click="selectChange(currentIndex - 1)"><ArrowUp :size="16" /><span>上一处</span></button><label class="change-counter"><input type="number" :value="currentIndex < 0 ? '' : currentIndex + 1" min="1" :max="result.changes.length || 1" :disabled="!navReady" aria-label="跳转到第几处差异" @change="jump" /> / {{ result.changes.length }}</label><button type="button" :disabled="!navReady || currentIndex >= result.changes.length - 1" title="下一处差异，Alt + ↓" @click="selectChange(currentIndex + 1)"><span>下一处</span><ArrowDown :size="16" /></button></div>
    </div>
    <p v-if="error" class="error-message page-error" role="alert">{{ error }}</p>
    <div v-if="navReady && currentChange.path" class="json-path"><select v-if="result.changes.length <= 1000" :value="currentIndex" aria-label="按 JSON 字段路径定位" @change="selectChange($event.target.value)"><option v-for="change in result.changes" :key="change.id" :value="change.id">{{ change.id + 1 }} · {{ change.path }} · {{ change.type === 'add' ? '新增' : change.type === 'remove' ? '删除' : change.type === 'type' ? '类型变化' : '值变化' }}</option></select><span v-else :title="currentChange.path">{{ currentChange.path }}</span><span>A {{ currentChange.aSourceLine ?? '—' }} 行 / B {{ currentChange.bSourceLine ?? '—' }} 行</span></div>
    <div class="diff-workbench">
    <div v-show="!review" id="diff-inputs" class="inputs-grid">
      <section v-for="side in sides" :key="side" class="input-pane" @dragover="allowFileDrop" @drop="dropFiles(side, $event)">
        <header><div class="input-label"><span class="side-badge">{{ side.toUpperCase() }}</span><label :for="`diff-source-${side}`">{{ side === 'a' ? '原内容' : '对比内容' }}</label></div><div><button type="button" :disabled="sources[side].reading" @click="fileInputs[side].click()"><Upload :size="15" />{{ sources[side].reading ? '读取中…' : '选择文件' }}</button><button type="button" class="icon-button" :aria-label="`清空${side === 'a' ? '原内容 A' : '对比内容 B'}`" @click="clearSide(side)"><Trash2 :size="15" /></button></div></header>
        <input :ref="el => fileInputs[side] = el" class="sr-only" type="file" tabindex="-1" :aria-label="`选择${side.toUpperCase()}侧文本文件`" @change="chooseFile(side, $event)" />
        <InlineDiffEditor :ref="el => sourceAreas[side] = el" :side="side" :model-value="sources[side].text" :result="inlineResult" :current-index="currentIndex" :invalid="!!sources[side].error" @update:model-value="editSource(side, $event)" @composition="composition(side, $event)" @scroll-source="syncScroll(side, $event)" />
        <footer :id="`diff-source-help-${side}`"><span :title="sources[side].name">{{ sources[side].name || '粘贴文本' }} · {{ sources[side].text.length.toLocaleString() }} 字符<span v-if="eofHints[side]" class="eof-hint" title="该侧最后一行没有换行符"> · 无末尾换行</span></span><label>编码 <select v-model="sources[side].encoding" :aria-label="`${side.toUpperCase()}侧文件编码`" @change="changeEncoding(side)"><option value="auto">自动 / UTF-8</option><option value="utf-8">UTF-8</option><option value="gbk">GBK</option><option value="utf-16le">UTF-16 LE</option><option value="utf-16be">UTF-16 BE</option></select></label></footer>
        <p v-if="sources[side].error" :id="`diff-source-error-${side}`" class="error-message" role="alert">{{ sources[side].error }}</p>
      </section>
    </div>
    <DiffResultPane v-if="review" ref="resultPane" :result="result" :only-changes="onlyChanges" :unified="unified" :current-index="currentIndex" :stale="status !== 'ready'" :name-a="sources.a.name || '原内容 A'" :name-b="sources.b.name || '对比内容 B'" @select-change="selectChange" />
    </div>
    <div v-if="result?.warnings.length" class="result-warnings"><p v-for="warning in result.warnings" :key="warning">{{ warning }}</p></div>
    <div class="tool-help"><span>手动对比 · 输入、导入或修改后请点击“立即对比”；差异在原编辑区显示。</span><span class="shortcut-hint"><kbd>Ctrl / ⌘</kbd> + <kbd>Enter</kbd> 立即对比</span></div>
  </section>
</template>

<style scoped>
.text-diff-page { --diff-surface:#fff; --diff-soft:#f6f8fb; --diff-border:#dbe4ee; --diff-text:#172033; --diff-muted:#53657a; --diff-accent:#0f766e; --diff-accent-soft:#e8f5f2; --diff-added-bg:#eaf8ef; --diff-removed-bg:#fff0ef; --diff-modified-bg:#fff8e7; --diff-inline:#fbdc91; --diff-inline-text:#382500; --diff-added-mark:#b6eac7; --diff-removed-mark:#ffc7c0; display:flex; flex:1; flex-direction:column; min-width:0; min-height:0; height:100%; overflow:hidden; gap:14px; font-size:14px; line-height:1.5; color:var(--diff-text); }
html.dark .text-diff-page { --diff-surface:#111b2a; --diff-soft:#182437; --diff-border:#344457; --diff-text:#e4edf7; --diff-muted:#afbdd0; --diff-accent:#5eead4; --diff-accent-soft:#183a35; --diff-added-bg:#122e28; --diff-removed-bg:#362127; --diff-modified-bg:#332d1d; --diff-inline:#72551c; --diff-inline-text:#fff1ce; --diff-added-mark:#20583e; --diff-removed-mark:#73393d; }
button, select, input { font:inherit; }
button { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:36px; padding:6px 10px; border:1px solid var(--diff-border); border-radius:8px; background:var(--diff-surface); color:var(--diff-text); cursor:pointer; touch-action:manipulation; transition:background .15s; }
button:hover:not(:disabled) { background:var(--diff-soft); }
button:active:not(:disabled) { filter:brightness(.94); }
button:disabled { opacity:.45; cursor:default; }
button:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible { outline:2px solid var(--diff-accent); outline-offset:2px; }
.diff-toolbar { display:flex; align-items:center; flex-wrap:wrap; gap:12px; flex-shrink:0; }
.tool-title { display:flex; align-items:center; gap:12px; min-width:0; }
.tool-title > div { min-width:0; }
.tool-icon { display:grid; place-items:center; flex-shrink:0; width:44px; height:44px; border-radius:12px; background:var(--diff-accent-soft); color:var(--diff-accent); }
h1 { margin:0; font-size:22px; line-height:1.3; font-weight:750; letter-spacing:-.025em; }
.tool-title p { margin:3px 0 0; font-size:13px; color:var(--diff-muted); }
.diff-controls { display:flex; flex-shrink:0; min-width:0; align-items:center; flex-wrap:nowrap; gap:10px; padding:8px 10px; overflow-x:auto; border:1px solid var(--diff-border); border-radius:12px; background:var(--diff-surface); scrollbar-width:thin; }
.comparison-settings { display:flex; flex:0 0 auto; align-items:center; flex-wrap:nowrap; gap:10px; min-width:0; }
.mode-tabs { display:flex; padding:3px; border:1px solid var(--diff-border); background:var(--diff-soft); border-radius:9px; }
.mode-tabs button { border:none; background:transparent; min-height:30px; min-width:62px; font-size:13px; }
.mode-tabs .active { color:var(--diff-accent); background:var(--diff-surface); box-shadow:0 1px 3px #0001; }
.toolbar-actions { display:flex; flex-wrap:wrap; gap:8px; margin-left:auto; }
.toolbar-actions button { min-height:40px; padding-inline:12px; }
.primary-button { background:#0f766e; color:white; border-color:#0f766e; }
.primary-button:hover:not(:disabled) { background:#115e59; }
.diff-settings { display:flex; align-items:center; gap:4px 12px; font-size:13px; color:var(--diff-muted); white-space:nowrap; }
.local-hint { display:inline-flex; align-items:center; gap:6px; color:var(--diff-muted); font-size:12px; white-space:nowrap; }
.local-hint svg { color:var(--diff-accent); }
.size-limit { padding-left:6px; border-left:1px solid var(--diff-border); }
.control-actions { display:flex; flex:0 0 auto; align-items:center; justify-content:flex-end; gap:8px; margin-left:auto; }
.input-toggle { font-size:13px; white-space:nowrap; }
.diff-settings label, .result-options label { display:inline-flex; gap:6px; align-items:center; min-height:28px; }
input[type=checkbox] { accent-color:#0f766e; width:16px; height:16px; }
.diff-workbench { display:flex; flex:1; min-height:0; min-width:0; overflow:hidden; }
.inputs-grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); grid-template-rows:minmax(0,1fr); gap:16px; min-height:0; min-width:0; flex:1; overflow:hidden; }
.input-pane { display:flex; flex-direction:column; min-width:0; min-height:0; border:1px solid var(--diff-border); border-radius:14px; background:var(--diff-surface); overflow:hidden; }
.input-pane:focus-within { border-color:var(--diff-accent); }
.input-pane header { display:flex; flex-shrink:0; justify-content:space-between; align-items:center; gap:8px; min-height:54px; padding:9px 14px; background:var(--diff-soft); border-bottom:1px solid var(--diff-border); }
.input-label { display:flex; gap:8px; align-items:center; font-weight:650; }
.side-badge { display:grid; place-items:center; width:25px; height:25px; border:1px solid var(--diff-border); border-radius:7px; color:var(--diff-muted); background:var(--diff-surface); font-size:12px; }
.input-pane header > div { display:flex; gap:8px; }
.input-pane header button { font-size:13px; }
.icon-button { min-width:36px; padding:6px; }
.input-pane footer { display:flex; flex-shrink:0; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:4px 8px; min-height:42px; padding:8px 14px; border-top:1px solid var(--diff-border); background:var(--diff-soft); font-size:12px; color:var(--diff-muted); }
.input-pane footer > span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1; }
.input-pane footer label { flex-shrink:0; }
select { max-width:100%; border:1px solid var(--diff-border); border-radius:6px; color:var(--diff-text); background:var(--diff-surface); padding:4px; }
.error-message { margin:0; padding:8px 10px; font-size:13px; line-height:1.5; color:#b42330; background:#fff0ef; overflow-wrap:anywhere; }
.input-pane > .error-message { flex-shrink:0; max-height:60px; overflow:auto; }
html.dark .error-message { color:#ffbbc0; background:#3a2028; }
.page-error { border-radius:8px; flex-shrink:0; max-height:100px; overflow:auto; }
.result-toolbar { display:flex; flex:1 0 auto; flex-wrap:nowrap; gap:10px; align-items:center; }
.status-message { display:flex; align-items:center; gap:6px; font-size:14px; white-space:nowrap; }
.navigation-actions { display:flex; flex:0 0 auto; align-items:center; gap:8px; margin-left:auto; }
.change-counter { display:inline-flex; align-items:center; gap:4px; font-size:12px; white-space:nowrap; }
.change-counter input { width:62px; min-height:34px; padding:4px; border:1px solid var(--diff-border); background:var(--diff-surface); color:var(--diff-text); border-radius:6px; text-align:center; }
.result-options { display:flex; flex:0 0 auto; flex-wrap:nowrap; gap:10px; align-items:center; font-size:13px; color:var(--diff-muted); white-space:nowrap; }
.result-options > div { display:flex; flex-wrap:nowrap; align-items:center; gap:10px; }
.result-options button { font-size:12px; }
.json-path { display:flex; flex-shrink:0; gap:10px; align-items:center; min-width:0; font-size:12px; color:var(--diff-muted); }
.json-path select, .json-path > span:first-child { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.json-path > span:last-child { flex-shrink:0; }
.result-warnings { color:var(--diff-muted); font-size:12px; max-height:72px; overflow:auto; }
.result-warnings p { margin:0; line-height:1.5; }
.tool-help { display:flex; flex-shrink:0; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:4px 12px; margin:0; font-size:12px; line-height:1.5; color:var(--diff-muted); }
.shortcut-hint { white-space:nowrap; }
kbd { padding:2px 5px; border:1px solid var(--diff-border); border-radius:4px; background:var(--diff-surface); font:11px/1.2 ui-monospace,Consolas,monospace; }
.sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
@media (max-width:820px) {
  .text-diff-page { padding:12px max(12px,env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left)); gap:10px; }
  button { min-height:44px; }
  .diff-toolbar { gap:7px; }
  h1 { font-size:20px; }
  .tool-icon { width:40px; height:40px; }
  .tool-title { gap:10px; }
  .tool-title p { font-size:12px; }
  .diff-controls { flex-wrap:wrap; overflow:visible; padding:8px; gap:8px; }
  .comparison-settings { flex:0 1 auto; flex-wrap:wrap; gap:8px 12px; }
  .local-hint { margin-left:auto; }
  .mode-tabs button { min-height:44px; padding-inline:12px; }
  .toolbar-actions { width:100%; margin-left:0; justify-content:space-between; gap:6px; }
  .toolbar-actions button { min-height:44px; }
  .compact-label { display:none; }
  .inputs-grid { grid-template-columns:minmax(0,1fr); grid-template-rows:none; grid-auto-rows:minmax(320px,1fr); gap:12px; overflow:auto; }
  .input-pane { min-height:320px; }
  .input-pane header { padding:8px 10px; }
  .input-pane footer { padding:7px 10px; }
  .icon-button { min-width:44px; }
  .input-pane footer { font-size:12px; }
  .input-pane select { font-size:16px; max-width:142px; }
  .result-toolbar { flex-basis:100%; min-width:0; flex-wrap:wrap; gap:8px; }
  .status-message { min-width:0; white-space:normal; overflow-wrap:anywhere; }
  .result-options { flex-basis:100%; flex-wrap:wrap; }
  .navigation-actions { width:100%; justify-content:space-between; }
  .change-counter input { min-height:44px; font-size:16px; }
  .diff-settings label, .result-options label { min-height:36px; }
  .result-options > div { flex-wrap:wrap; gap:4px 10px; }
  .shortcut-hint { display:none; }
}
@media (max-width:820px) and (max-height:580px) {
  .text-diff-page { overflow:auto; }
  .diff-workbench { flex:0 0 320px; }
}
@media (min-width:821px) and (max-height:580px) {
  .text-diff-page { overflow:auto; }
  .diff-workbench { flex:0 0 280px; }
}
@media (min-width:580px) and (max-width:820px) and (max-height:580px) {
  .toolbar-actions { width:auto; margin-left:auto; justify-content:flex-end; }
  .compact-label { display:inline; }
  .inputs-grid { grid-template-columns:minmax(0,1fr) minmax(0,1fr); grid-auto-rows:minmax(320px,1fr); }
  .navigation-actions { width:auto; }
}
@media (prefers-reduced-motion:reduce) { button { transition:none; } }
</style>
