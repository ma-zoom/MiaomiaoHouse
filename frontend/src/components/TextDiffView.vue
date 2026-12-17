<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from "vue";
import { ArrowDown, ArrowLeftRight, ArrowUp, Check, FileDiff, FileText, Pencil, Play, ShieldCheck, Square, Trash2, Upload } from "@lucide/vue";
import DiffResultPane from "./DiffResultPane.vue";
import InlineDiffEditor from "./InlineDiffEditor.vue";
import { readTextFile, validateTextInput } from "../utils/readTextFile.js";
import { createDiffRunner } from "../utils/diffRunner.js";
import { showAppToast, useAppToastSource } from "../utils/appToast.js";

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
const problem = computed(() => [
  error.value,
  ...sides.map(side => sources[side].error && `${side.toUpperCase()} 侧 · ${sources[side].error}`)
].filter(Boolean).join("\n"));
const errorOptions = { key: "text-diff-error", type: "error" };
useAppToastSource(computed(() => props.active ? problem.value : ""), errorOptions);
useAppToastSource(computed(() => props.active ? inlineResult.value?.warnings.join("\n") : ""), {
  key: "text-diff-warning", type: "warning"
});

const statusText = computed(() => {
  if (status.value === "computing") return "正在对比…";
  if (reading.value) return "正在读取文件…";
  if (status.value === "stale") return "内容或规则已变更，请重新对比";
  if (status.value === "canceled") return "已取消对比";
  if (status.value === "ready") {
    const count = result.value.changes.length;
    if (!count) return "当前规则下没有差异";
    return result.value.mode === "json" ? `${count} 项字段变化` : `${count} 处差异`;
  }
  return "粘贴或导入两份内容后，点击「立即对比」";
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
    catch (failure) { sources[side].error = failure.message; status.value = "error"; returnToEditor(); return; }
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
  <section class="text-diff-page toolbox-page" :class="{ 'has-result': !!result, 'review-mode': review }" tabindex="-1" @keydown="handleKeydown">
    <header class="diff-toolbar">
      <div class="tool-title">
        <FileDiff :size="19" aria-hidden="true" />
        <h1>差异对比</h1>
      </div>
      <div class="comparison-settings">
        <div class="mode-tabs toolbox-tabs" role="group" aria-label="比较模式">
          <button type="button" :aria-pressed="mode === 'text'" @click="mode = 'text'">文本/代码</button>
          <button type="button" :aria-pressed="mode === 'json'" @click="mode = 'json'">JSON</button>
        </div>
        <label v-if="mode === 'text'"><input v-model="ignoreTrailingWhitespace" type="checkbox" />忽略行尾空格</label>
        <span v-else title="忽略格式与对象键顺序，保留数组顺序">忽略格式和键序</span>
      </div>
      <div class="toolbar-actions toolbox-actions">
        <button type="button" title="按选择顺序导入 A 和 B" @click="pairInput.click()">
          <Upload :size="16" />导入两份文件
        </button>
        <button type="button" title="交换原内容与对比内容" aria-label="交换原内容与对比内容" :disabled="reading" @click="swap">
          <ArrowLeftRight :size="16" /><span class="compact-label">交换</span>
        </button>
        <button v-if="status === 'computing'" type="button" class="run-button" @click="cancelCompare">
          <Square :size="15" />取消对比
        </button>
        <button v-else type="button" class="run-button primary-button toolbox-primary" :disabled="compareBlocked"
          title="立即对比，Ctrl / ⌘ + Enter" aria-keyshortcuts="Control+Enter Meta+Enter" @click="compare()">
          <Play :size="15" fill="currentColor" />立即对比
        </button>
      </div>
      <input ref="pairInput" class="sr-only" type="file" multiple tabindex="-1" aria-label="导入两个文本或代码文件" @change="choosePair" />
    </header>

    <div class="diff-controls">
      <div class="status-message" role="status" aria-live="polite">
        <button v-if="problem" type="button" class="problem-link" @click="showAppToast(problem, errorOptions)">查看错误</button>
        <template v-else>
          <Check v-if="inlineResult && !navReady" :size="16" />
          <span>{{ statusText }}</span>
          <span v-if="navReady && result.mode === 'json'" class="source-position">
            A {{ currentChange.aSourceLine ?? '—' }} 行 / B {{ currentChange.bSourceLine ?? '—' }} 行
          </span>
          <div v-if="navReady && result.mode === 'text'" class="diff-stats" aria-label="行数统计">
            <span class="added">新增 {{ result.stats.added }}</span>
            <span class="removed">删除 {{ result.stats.removed }}</span>
            <span class="modified">修改 {{ result.stats.modified }}</span>
          </div>
        </template>
      </div>
      <div v-if="inlineResult" class="result-options">
        <label v-if="!mobile || !review"><input v-model="onlyChanges" type="checkbox" />仅看差异</label>
        <label v-if="!mobile"><input v-model="forceUnified" type="checkbox" />统一视图</label>
        <button v-if="review" type="button" class="input-toggle" @click="returnToEditor">
          <Pencil :size="15" />返回编辑
        </button>
      </div>
      <div v-if="result" class="navigation-actions" role="group" aria-label="差异定位">
        <button type="button" :disabled="!navReady || currentIndex <= 0" title="上一处差异，Alt + ↑"
          aria-keyshortcuts="Alt+ArrowUp" aria-label="上一处差异" @click="selectChange(currentIndex - 1)">
          <ArrowUp :size="16" /><span>上一处</span>
        </button>
        <label class="change-counter">
          <input type="number" :value="currentIndex < 0 ? '' : currentIndex + 1" min="1" :max="result.changes.length || 1"
            :disabled="!navReady" aria-label="跳转到第几处差异" @change="jump" />
          / {{ result.changes.length }}
        </label>
        <button type="button" :disabled="!navReady || currentIndex >= result.changes.length - 1" title="下一处差异，Alt + ↓"
          aria-keyshortcuts="Alt+ArrowDown" aria-label="下一处差异" @click="selectChange(currentIndex + 1)">
          <span>下一处</span><ArrowDown :size="16" />
        </button>
      </div>
    </div>

    <div v-if="mode === 'json'" class="json-path">
      <select v-if="!navReady || result.changes.length <= 1000" :value="currentIndex" :disabled="!navReady"
        aria-label="按 JSON 字段路径定位" @change="selectChange($event.target.value)">
        <option v-if="!navReady" :value="-1">按 JSON 字段路径定位</option>
        <template v-else>
          <option v-for="change in result.changes" :key="change.id" :value="change.id">
            {{ change.id + 1 }} · {{ change.path }} · {{ change.type === 'add' ? '新增' : change.type === 'remove' ? '删除' : change.type === 'type' ? '类型变化' : '值变化' }}
          </option>
        </template>
      </select>
      <span v-else class="long-path" :title="currentChange.path">{{ currentChange.path }}</span>
      <span v-if="navReady" class="json-view">{{ review ? '格式化展示' : '原文标色' }}</span>
      <button type="button" :disabled="!navReady" @click="showOriginal"><FileText :size="15" />定位原文</button>
    </div>
    <div class="diff-workbench">
    <div v-show="!review" id="diff-inputs" class="inputs-grid">
      <section v-for="side in sides" :key="side" class="input-pane" @dragover="allowFileDrop" @drop="dropFiles(side, $event)">
          <header>
            <div class="input-label">
              <span class="side-badge">{{ side.toUpperCase() }}</span>
              <label :for="`diff-source-${side}`">{{ side === 'a' ? '原内容' : '对比内容' }}</label>
            </div>
            <div class="file-actions">
              <button type="button" :disabled="sources[side].reading" :aria-label="`选择${side.toUpperCase()}侧文件`" @click="fileInputs[side].click()">
                <Upload :size="15" />{{ sources[side].reading ? '读取中…' : '选择文件' }}
              </button>
              <button type="button" class="icon-button" :aria-label="`清空${side === 'a' ? '原内容 A' : '对比内容 B'}`" @click="clearSide(side)">
                <Trash2 :size="15" />
              </button>
            </div>
          </header>
        <input :ref="el => fileInputs[side] = el" class="sr-only" type="file" tabindex="-1" :aria-label="`选择${side.toUpperCase()}侧文本文件`" @change="chooseFile(side, $event)" />
        <InlineDiffEditor :ref="el => sourceAreas[side] = el" :side="side" :model-value="sources[side].text" :result="inlineResult" :current-index="currentIndex" :invalid="!!sources[side].error" @update:model-value="editSource(side, $event)" @composition="composition(side, $event)" @scroll-source="syncScroll(side, $event)" />
          <footer :id="`diff-source-help-${side}`">
            <span class="source-name" :title="sources[side].name">{{ sources[side].name || '粘贴文本' }}</span>
            <span>{{ sources[side].text.length.toLocaleString() }} 字符</span>
            <span v-if="eofHints[side]" class="eof-hint" title="该侧最后一行没有换行符">无末尾换行</span>
            <label><span>编码</span>
              <select v-model="sources[side].encoding" :aria-label="`${side.toUpperCase()}侧文件编码`" @change="changeEncoding(side)">
                <option value="auto">自动 / UTF-8</option>
                <option value="utf-8">UTF-8</option>
                <option value="gbk">GBK</option>
                <option value="utf-16le">UTF-16 LE</option>
                <option value="utf-16be">UTF-16 BE</option>
              </select>
            </label>
          </footer>
          <span v-if="sources[side].error" :id="`diff-source-error-${side}`" class="sr-only">{{ sources[side].error }}</span>
      </section>
    </div>
    <DiffResultPane v-if="review" ref="resultPane" :result="result" :only-changes="onlyChanges" :unified="unified" :current-index="currentIndex" :stale="status !== 'ready'" :name-a="sources.a.name || '原内容 A'" :name-b="sources.b.name || '对比内容 B'" @select-change="selectChange" />
    </div>
    <footer class="tool-help">
      <span class="local-hint"><ShieldCheck :size="14" />仅在本地处理 · 每侧最多 1 MB</span>
      <span class="shortcut-hint"><kbd>Ctrl / ⌘ + Enter</kbd> 对比　<kbd>Alt + ↑ / ↓</kbd> 定位差异</span>
    </footer>
  </section>
</template>

<style scoped>
.text-diff-page { --diff-surface:#fff; --diff-soft:#f6f8fb; --diff-border:#dbe4ee; --diff-text:#172033; --diff-muted:#53657a; --diff-accent:#0f766e; --diff-accent-soft:#e8f5f2; --diff-added-bg:#eaf8ef; --diff-removed-bg:#fff0ef; --diff-modified-bg:#fff8e7; --diff-inline:#fbdc91; --diff-inline-text:#382500; --diff-added-mark:#b6eac7; --diff-removed-mark:#ffc7c0; display:flex; flex:1; flex-direction:column; min-width:0; min-height:0; height:100%; overflow:hidden; gap:8px; container:diff / inline-size; font-size:14px; line-height:1.5; color:var(--diff-text); }
html.dark .text-diff-page { --diff-surface:#111b2a; --diff-soft:#182437; --diff-border:#344457; --diff-text:#e4edf7; --diff-muted:#afbdd0; --diff-accent:#5eead4; --diff-accent-soft:#183a35; --diff-added-bg:#122e28; --diff-removed-bg:#362127; --diff-modified-bg:#332d1d; --diff-inline:#72551c; --diff-inline-text:#fff1ce; --diff-added-mark:#20583e; --diff-removed-mark:#73393d; }
button, select, input { font: inherit; }
button, select, .change-counter input {
  min-height: var(--tool-compact);
  border: 1px solid var(--diff-border);
  border-radius: 6px;
  color: var(--diff-text);
  background: var(--diff-surface);
  font-size: 13px;
}
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 4px 9px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  touch-action: manipulation;
}
@media (hover: hover) {
  :where(.file-actions, .navigation-actions, .result-options, .json-path) button:hover:enabled { background: var(--diff-soft); color: var(--diff-accent); }
}
select:focus-visible, input:focus-visible { outline: 2px solid var(--tool-accent); outline-offset: -2px; }
select { min-width: 0; padding: 0 5px; }
input[type=checkbox] { accent-color: #0f766e; width: 16px; height: 16px; }
.diff-toolbar, .diff-controls, .json-path, .tool-help {
  display: flex;
  flex: none;
  min-width: 0;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--diff-muted);
}
.diff-toolbar {
  flex-wrap: wrap;
  padding: 6px 8px;
  border: 1px solid var(--diff-border);
  border-radius: 8px;
  background: var(--diff-surface);
}
.tool-title, .comparison-settings, .mode-tabs, .toolbar-actions,
.result-options, .navigation-actions, .change-counter, .local-hint,
.input-label, .file-actions, .input-pane footer label {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.tool-title { padding: 0 14px 0 4px; border-right: 1px solid var(--diff-border); color: var(--diff-accent); }
h1 { margin: 0; color: var(--diff-text); font-size: 16px; font-weight: 700; }
.comparison-settings, .result-options { gap: 12px; }
.comparison-settings label, .result-options label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: var(--tool-compact);
  cursor: pointer;
}
.mode-tabs { gap: 2px; }
.mode-tabs button, .toolbar-actions button, .file-actions button { border-color: transparent; }
.toolbar-actions { margin-left: auto; gap: 3px; }
.run-button { min-width: 98px; }

.diff-controls { flex-wrap: wrap; min-height: 32px; padding-inline: 3px; }
.status-message {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-weight: 600;
}
.has-result .status-message { color: var(--diff-text); }
.status-message svg, .navigation-actions svg { color: var(--diff-accent); }
.diff-stats { display: flex; align-items: center; gap: 5px; }
.diff-stats span { padding: 2px 7px; border-radius: 4px; font-size: 12px; white-space: nowrap; }
.added { color: #146240; background: var(--diff-added-bg); }
.removed, .problem-link { color: #a02f36; background: var(--diff-removed-bg); }
.modified { color: #89520a; background: var(--diff-modified-bg); }
html.dark .added { color: #86efac; }
html.dark .removed, html.dark .problem-link { color: #fda4af; }
html.dark .modified { color: #fcd58d; }
.navigation-actions { margin-left: auto; gap: 6px; }
.change-counter { font-size: 12px; font-variant-numeric: tabular-nums; }
.change-counter input { width: 58px; padding: 3px; text-align: center; appearance: textfield; font-weight: 650; }
.change-counter input::-webkit-inner-spin-button { appearance: none; }
.json-path { font-size: 12px; }
.json-path select, .long-path { flex: 1; min-width: 0; text-overflow: ellipsis; white-space: nowrap; overflow: hidden; }
.source-position { color: var(--diff-muted); font-size: 12px; font-weight: 500; }
.json-view { flex: none; }

.diff-workbench { display: flex; flex: 1; min-height: 0; min-width: 0; overflow: hidden; }
.inputs-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: minmax(0, 1fr);
  gap: 10px;
  min-height: 0;
  min-width: 0;
  flex: 1;
  overflow: hidden;
}
.input-pane {
  container: source / inline-size;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--diff-border);
  border-radius: 8px;
  background: var(--diff-surface);
  overflow: hidden;
}
.input-pane:focus-within { border-color: var(--diff-accent); }
.input-pane header, .input-pane footer {
  display: flex;
  flex: none;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding-inline: 12px;
}
.input-pane header { min-height: 44px; border-bottom: 1px solid var(--diff-border); }
.input-label { font-weight: 650; }
.side-badge {
  display: grid;
  place-items: center;
  width: 23px;
  height: 23px;
  border-radius: 5px;
  color: var(--diff-muted);
  background: var(--diff-soft);
  font-size: 12px;
}
.input-pane + .input-pane .side-badge { color: var(--diff-accent); background: var(--diff-accent-soft); }
.file-actions { gap: 2px; }
.file-actions button { color: var(--diff-muted); padding-inline: 6px; }
.file-actions .icon-button { min-width: var(--tool-compact); }
.input-pane footer {
  min-height: 36px;
  border-top: 1px solid var(--diff-border);
  color: var(--diff-muted);
  background: var(--diff-soft);
  font-size: 12px;
  white-space: nowrap;
}
.source-name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; }
.input-pane footer select { font-size: 12px; }
.tool-help { justify-content: space-between; font-size: 12px; }
.local-hint svg { color: var(--diff-accent); }
kbd { color: var(--diff-text); font: 12px ui-monospace, Consolas, monospace; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }

@container source (max-width: 370px) {
  .input-pane header, .input-pane footer { padding-inline: 8px; gap: 4px; }
  .input-pane footer label span { display: none; }
  .input-pane footer select { max-width: 116px; }
  .eof-hint { font-size: 11px; }
}
@container diff (max-width: 850px) {
  .tool-title, .navigation-actions button span { display: none; }
  .navigation-actions button { min-width: var(--tool-height); padding: 4px; }
}
@container diff (max-width: 710px) {
  .compact-label, .shortcut-hint { display: none; }
  .diff-toolbar, .diff-controls, .comparison-settings, .result-options { gap: 6px; }
  .diff-toolbar { padding: 4px; }
  .diff-toolbar button { padding-inline: 6px; }
  .diff-controls, .comparison-settings, .result-options { font-size: 12px; }
  .diff-stats span { padding: 2px 4px; font-size: 11px; }
}
@container diff (max-width: 520px) {
  .diff-toolbar { gap: 2px; }
  .comparison-settings, .toolbar-actions, .navigation-actions { width: 100%; justify-content: space-between; }
  .toolbar-actions { border-top: 1px solid var(--diff-border); padding-top: 3px; }
  .diff-controls { gap: 2px 4px; padding: 0; }
  .status-message { gap: 3px 6px; }
  .diff-stats { gap: 2px; }
  .navigation-actions button span { display: inline; }
  .navigation-actions button { padding-inline: 10px; }
  .json-path { gap: 4px; }
  .json-view { display: none; }
  .source-position { font-size: 11px; }
  .tool-help { justify-content: center; font-size: 11px; }
}
@media (max-width: 820px), (pointer: coarse) {
  .status-message { min-height: 44px; }
  .text-diff-page select, .change-counter input { font-size: 16px; }
  .input-pane header, .input-pane footer { min-height: 48px; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .text-diff-page {
    padding: 8px max(10px, env(safe-area-inset-right)) calc(6px + env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left));
    gap: 6px;
  }
}
@media (max-width: 820px) and (min-height: 581px), (max-width: 579px) {
  .inputs-grid { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-auto-rows: minmax(320px,1fr); gap: 8px; overflow: auto; }
}
@media (max-height: 580px) {
  .text-diff-page { overflow: auto; }
  .diff-workbench { flex: 0 0 320px; }
}
</style>
