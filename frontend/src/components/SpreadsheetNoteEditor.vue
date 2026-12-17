<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Undo2, Redo2 } from "@lucide/vue";
import { THEME_CHANGE_EVENT } from "../theme.js";
import { showAppToast, useAppToastSource } from "../utils/appToast.js";
import NoteDialog from "./NoteDialog.vue";
import { stableNoteValue } from "../utils/noteDrafts.js";
import { SHEET_LIMITS } from "../../../shared/noteSpreadsheet.mjs";
import { calculationRequest, captureSpreadsheet, cellAddress, rawCellText, typedCell } from "../utils/spreadsheetEditor.js";

const props = defineProps({ content: { type: Object, required: true }, readonly: Boolean, disabled: Boolean, reportedError: { type: String, default: "" } });
const emit = defineEmits(["change", "composition"]);
const host = ref(null);
const ready = ref(false);
const loadError = ref("");
const contentError = ref("");
useAppToastSource(loadError, {
  type: "error", key: "sheet-load", actionLabel: "重新加载", onAction: () => { void initialize(); }
});
useAppToastSource(() => contentError.value && contentError.value !== props.reportedError
  ? `${contentError.value} 当前修改仍保留在草稿中，请调整后再保存。` : "",
  { type: "error", key: "sheet-content" });
const cellInput = ref("");
const address = ref("A1");
const calculation = ref(null);
const compactMedia = window.matchMedia("(max-width: 1000px)");
const compact = ref(compactMedia.matches);
const formatTools = ref(false);
const locked = computed(() => !ready.value || props.readonly || props.disabled);
let instance, api, workbook;
let alive = true;
let initializing = false;
let pendingEdit = null;
let ownEdit = false;
let selected = { row: 0, column: 0 };
let lastValue = stableNoteValue(props.content);
let scheduled = false;
const subscriptions = [];

function showError(error) { showAppToast(error.message || String(error), { type: "warning", key: "note-sheet" }); }
function sheet() { return workbook?.getActiveSheet(); }
function persist() {
  if (!workbook || props.readonly) return true;
  try {
    const captured = captureSpreadsheet(workbook.save(), (r, c) => sheet().getRange(r, c).getFormulas()[0]?.[0], pendingEdit);
    contentError.value = captured.error;
    const signature = stableNoteValue(captured.content);
    if (signature !== lastValue) { lastValue = signature; emit("change", captured.content); }
    return true;
  } catch (error) {
    contentError.value = error.message;
    return false;
  }
}
function scheduleCapture() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => { scheduled = false; if (alive) persist(); });
}
function updateSelection() {
  if (!workbook || ownEdit) return;
  const range = sheet().getActiveCell()?.getRange();
  if (!range) return;
  selected = { row: range.startRow, column: range.startColumn };
  address.value = cellAddress(selected.row, selected.column);
  const data = workbook.save().sheets.sheet1.cellData?.[selected.row]?.[selected.column];
  cellInput.value = data?.si ? sheet().getRange(selected.row, selected.column).getFormulas()[0][0] : rawCellText(data);
}
function inputChanged() {
  ownEdit = true;
  pendingEdit = { ...selected, text: cellInput.value };
  persist();
}
function commitOwnInput() {
  if (!ownEdit || !pendingEdit || !workbook || props.readonly) return;
  const { row, column, text } = pendingEdit;
  ownEdit = false;
  pendingEdit = null;
  sheet().getRange(row, column).setValue({ v: null, f: null, p: null, si: null, ...typedCell(text) });
  persist();
}
async function commit() {
  if (!workbook || props.readonly) return true;
  try {
    commitOwnInput();
    await workbook.endEditingAsync(true);
    pendingEdit = null;
    return persist();
  } catch (error) { showError(error); return false; }
}
defineExpose({ persist, commit });
function syncTheme() { api?.toggleDarkMode(document.documentElement.classList.contains("dark")); }
function syncToolbar() {
  const visible = !props.readonly && (!compact.value || formatTools.value);
  api?.setUIVisible(api.Enum.BuiltInUIPart.HEADER, visible);
  api?.setUIVisible(api.Enum.BuiltInUIPart.TOOLBAR, visible);
  // A note has one sheet; the mobile SDK otherwise keeps an unnecessary tab strip.
  api?.setUIVisible(api.Enum.BuiltInUIPart.FOOTER, false);
}
function viewportChanged() { compact.value = compactMedia.matches; syncToolbar(); }
function addEvent(name, listener) { subscriptions.push(api.addEvent(api.Event[name], listener)); }

async function initialize() {
  if (initializing || !alive) return;
  initializing = true;
  loadError.value = "";
  try {
    const [presets, core, locale] = await Promise.all([
      import("@univerjs/presets"), import("@univerjs/preset-sheets-core"),
      import("@univerjs/preset-sheets-core/locales/zh-CN"), import("@univerjs/preset-sheets-core/lib/index.css")
    ]);
    if (!alive) return;
    const mobile = compact.value || window.matchMedia("(pointer: coarse) and (max-width: 960px)").matches;
    const preset = core.UniverSheetsCorePreset({ container: host.value, disableAutoFocus: true,
      // Keep built-in parts mounted; runtime visibility controls their responsive display.
      header: true, toolbar: true, ribbonType: "simple", formulaBar: false, footer: false,
      menu: {
        [core.InsertSheetCommand.id]: { hidden: true }, [core.RemoveSheetCommand.id]: { hidden: true }
      }
    });
    // The preset contains desktop UI plugins; replace them rather than registering both variants.
    if (mobile) preset.plugins = preset.plugins.map(entry => {
      const [plugin, config] = Array.isArray(entry) ? entry : [entry, undefined];
      const replacement = plugin === core.UniverUIPlugin ? core.UniverMobileUIPlugin
        : plugin === core.UniverSheetsUIPlugin ? core.UniverSheetsMobileUIPlugin : plugin;
      return config ? [replacement, config] : replacement;
    });
    ({ univer: instance, univerAPI: api } = presets.createUniver({
      locale: presets.LocaleType.ZH_CN, locales: { [presets.LocaleType.ZH_CN]: locale.default },
      darkMode: document.documentElement.classList.contains("dark"), logCommandExecution: false, presets: [preset]
    }));
    workbook = api.createWorkbook(JSON.parse(JSON.stringify(props.content.workbook)));
    workbook.setEditable(!props.readonly);
    syncToolbar();
    // Start from the normalized loaded snapshot so mounting/selection never creates a dirty note.
    const baseline = captureSpreadsheet(workbook.save(), (r, c) => sheet().getRange(r, c).getFormulas()[0]?.[0]);
    lastValue = stableNoteValue(baseline.content);
    addEvent("BeforeSheetCreate", event => { event.cancel = true; showError(new Error("每篇笔记仅支持一个工作表，请新建表格笔记。")); });
    addEvent("BeforeSheetDelete", event => { event.cancel = true; });
    addEvent("BeforeCommandExecute", event => {
      const range = event.params?.range;
      const current = sheet();
      if (!range || !current) return;
      const overRows = event.id === core.InsertRowMutation.id && current.getMaxRows() + range.endRow - range.startRow + 1 > SHEET_LIMITS.rows;
      const overColumns = event.id === core.InsertColMutation.id && current.getMaxColumns() + range.endColumn - range.startColumn + 1 > SHEET_LIMITS.columns;
      if (overRows || overColumns) { event.cancel = true; showError(new Error("表格最多支持 300 行、30 列。")); }
      if ((event.id === core.RemoveRowMutation.id && range.endRow - range.startRow + 1 >= current.getMaxRows())
        || (event.id === core.RemoveColMutation.id && range.endColumn - range.startColumn + 1 >= current.getMaxColumns())) {
        event.cancel = true; showError(new Error("至少需要保留一行和一列。"));
      }
    });
    subscriptions.push(api.onCommandExecuted(command => {
      if (command.type === presets.CommandType.MUTATION && command.id.startsWith("sheet.")) scheduleCapture();
      if (command.id === core.SetSelectionsOperation.id) queueMicrotask(() => { if (alive) updateSelection(); });
    }));
    subscriptions.push(workbook.onSelectionChange(() => { queueMicrotask(() => { if (alive) updateSelection(); }); }));
    addEvent("SheetEditChanging", event => {
      if (props.readonly) return;
      const text = typeof event.value === "string" ? event.value : event.value?.toPlainText?.() ?? "";
      pendingEdit = { row: event.row, column: event.column, text };
      persist();
    });
    addEvent("SheetEditEnded", () => { pendingEdit = null; ownEdit = false; persist(); updateSelection(); });
    ready.value = true;
    await nextTick();
    updateSelection();
  } catch (error) {
    loadError.value = `表格编辑器加载失败：${error.message || "请重试"}`;
    cleanup();
  } finally { initializing = false; }
}
async function prepareCalculation(fn) {
  if (locked.value || !await commit()) return;
  const range = sheet().getActiveRange()?.getRange() || { startRow: selected.row, endRow: selected.row, startColumn: selected.column, endColumn: selected.column };
  calculation.value = { fn,
    source: `${cellAddress(range.startRow, range.startColumn)}:${cellAddress(range.endRow, range.endColumn)}`,
    destination: range.endRow + 1 < sheet().getMaxRows() ? cellAddress(range.endRow + 1, range.startColumn) : "", error: "" };
}
async function applyCalculation() {
  if (locked.value || !calculation.value || !await commit()) return;
  try {
    const request = calculationRequest(calculation.value.fn, calculation.value.source, calculation.value.destination, sheet().getMaxRows(), sheet().getMaxColumns());
    const target = sheet().getRange(request.row, request.column);
    const value = target.getValue();
    if ((target.getFormulas()[0]?.[0] || (value != null && value !== "")) && !window.confirm(`覆盖 ${cellAddress(request.row, request.column)} 的原有内容？`)) return;
    target.setFormula(request.formula);
    workbook.setActiveRange(target);
    calculation.value = null;
    persist();
    updateSelection();
  } catch (error) { calculation.value.error = error.message; }
}
async function rowAction(event) {
  const action = event.target.value;
  event.target.value = "";
  if (!action || locked.value || !await commit()) return;
  try {
    const current = sheet();
    if (action === "row") {
      if (current.getMaxRows() >= SHEET_LIMITS.rows) throw new Error("已达到 300 行上限。");
      current.insertRowsAfter(selected.row, 1);
    } else if (action === "column") {
      if (current.getMaxColumns() >= SHEET_LIMITS.columns) throw new Error("已达到 30 列上限。");
      current.insertColumnsAfter(selected.column, 1);
    } else {
      const row = action === "delete-row";
      if ((row ? current.getMaxRows() : current.getMaxColumns()) <= 1) throw new Error("至少需要保留一行和一列。");
      if (!window.confirm(`删除当前${row ? "行" : "列"}及其中内容？可通过撤销恢复。`)) return;
      if (row) current.deleteRows(selected.row, 1); else current.deleteColumns(selected.column, 1);
    }
    persist(); updateSelection();
  } catch (error) { showError(error); }
}
async function undo(redo = false) {
  if (locked.value || !await commit()) return;
  if (redo) workbook.redo(); else workbook.undo();
  persist(); updateSelection();
}
function cleanup() {
  ready.value = false;
  for (const subscription of subscriptions.splice(0)) subscription.dispose();
  instance?.dispose();
  instance = api = workbook = undefined;
}
watch(() => props.readonly, value => { workbook?.setEditable(!value); syncToolbar(); });
watch(formatTools, syncToolbar);
onMounted(() => { window.addEventListener(THEME_CHANGE_EVENT, syncTheme); compactMedia.addEventListener("change", viewportChanged); void initialize(); });
onBeforeUnmount(() => { persist(); alive = false; window.removeEventListener(THEME_CHANGE_EVENT, syncTheme); compactMedia.removeEventListener("change", viewportChanged); cleanup(); });
</script>

<template>
  <div class="sheet-note-editor" :class="{ 'is-compact': compact }" @compositionstart.capture="emit('composition', true)" @compositionend.capture="emit('composition', false)">
    <button v-if="loadError" type="button" @click="initialize">重新加载表格编辑器</button>
    <p v-else-if="!ready" class="sheet-note-loading" role="status">正在加载表格编辑器…</p>
    <fieldset v-if="ready && !readonly" class="sheet-note-tools" :disabled="locked" aria-label="表格操作">
      <button type="button" :aria-label="compact ? '计算' : 'Σ 求和'" @click="prepareCalculation('SUM')">Σ {{ compact ? '计算' : '求和' }}</button>
      <button v-if="!compact" type="button" @click="prepareCalculation('AVERAGE')">平均值</button>
      <select aria-label="增删行列" value="" @change="rowAction"><option value="" disabled>{{ compact ? '行列' : '行列操作' }}</option><option value="row">下方插入行</option><option value="column">右侧插入列</option><option value="delete-row">删除当前行</option><option value="delete-column">删除当前列</option></select>
      <button v-if="compact" type="button" aria-label="格式工具" :aria-expanded="formatTools" :aria-pressed="formatTools" @click="formatTools = !formatTools">格式</button>
      <button type="button" aria-label="撤销" title="撤销" @click="undo()"><Undo2 v-if="compact" :size="18" /><template v-else>撤销</template></button><button type="button" aria-label="重做" title="重做" @click="undo(true)"><Redo2 v-if="compact" :size="18" /><template v-else>重做</template></button>
    </fieldset>
    <NoteDialog v-if="calculation && !readonly" heading="插入计算公式" @close="calculation = null">
    <form class="sheet-note-calculation" @submit.prevent="applyCalculation">
      <label>计算方式<select v-model="calculation.fn" :disabled="locked"><option value="SUM">求和</option><option value="AVERAGE">平均值</option><option value="COUNT">数字计数</option><option value="MIN">最小值</option><option value="MAX">最大值</option></select></label>
      <label>计算范围<input v-model="calculation.source" :disabled="locked" placeholder="A1:A10" maxlength="24" autocapitalize="characters" /></label>
      <label>结果位置<input v-model="calculation.destination" :disabled="locked" placeholder="A11" maxlength="12" autocapitalize="characters" /></label>
      <button type="submit" :disabled="locked">插入公式</button><button type="button" @click="calculation = null">取消</button>
      <p v-if="calculation.error" role="alert">{{ calculation.error }}</p>
    </form>
    </NoteDialog>
    <label v-if="ready" class="sheet-note-input"><span>{{ address }}</span><input v-model="cellInput" :readonly="readonly" :disabled="disabled" maxlength="10000" aria-label="当前单元格内容或公式" placeholder="填写内容或 =SUM(A1:A10)" @input="inputChanged" @blur="commitOwnInput" @keydown.enter="!$event.isComposing && commitOwnInput()" /></label>
    <div ref="host" class="sheet-note-grid" :inert="disabled ? '' : null" :aria-busy="!ready" />
  </div>
</template>

<style scoped>
.sheet-note-editor { display: flex; flex: 1; flex-direction: column; min-height: 0; min-width: 0; color: var(--note-text); background: var(--note-surface); }
.sheet-note-grid { flex: 1; min-height: 160px; min-width: 0; overflow: hidden; isolation: isolate; }
.sheet-note-tools { display: flex; flex-shrink: 0; align-items: center; gap: 4px; margin: 0; padding: 5px 10px; border: 0; border-bottom: 1px solid var(--note-border); overflow-x: auto; }
.sheet-note-editor button, .sheet-note-editor select { min-height: 36px; padding: 5px 8px; border: 1px solid var(--note-border); border-radius: 7px; color: var(--note-text); background: var(--note-surface); font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer; }
.sheet-note-editor button:hover { background: var(--note-soft); color: var(--note-accent); }
.sheet-note-editor :disabled { opacity: .5; cursor: default; }
.sheet-note-editor :focus-visible { outline: 2px solid var(--note-accent); outline-offset: 1px; }
.sheet-note-input { display: flex; flex-shrink: 0; align-items: center; min-height: 42px; border-bottom: 1px solid var(--note-border); }
.sheet-note-input span { width: 56px; flex-shrink: 0; text-align: center; color: var(--note-muted); font-size: 13px; }
.sheet-note-input input { width: 100%; min-width: 0; min-height: 40px; padding: 7px 10px; border: 0; border-left: 1px solid var(--note-border); color: var(--note-text); background: var(--note-surface); font-size: 16px; }
.sheet-note-editor input::placeholder { color: var(--note-muted); opacity: 1; }
.sheet-note-calculation { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.sheet-note-calculation label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; min-width: 0; }
.sheet-note-calculation label:first-child { grid-column: 1 / -1; }
.sheet-note-calculation button[type="submit"] { color: var(--note-primary-text); background: var(--note-accent); }
.sheet-note-calculation input { width: 100%; min-width: 0; min-height: 36px; border: 1px solid var(--note-border); border-radius: 7px; padding: 5px 8px; background: var(--note-surface); color: var(--note-text); font-size: 16px; }
.sheet-note-calculation p { grid-column: 1 / -1; margin: 0; font-size: 13px; color: var(--note-warning); }
.is-compact .sheet-note-calculation :is(input, select, button) { min-height: 44px; }
.sheet-note-loading { padding: 16px; color: var(--note-muted); }
.is-compact .sheet-note-tools { gap: 4px; padding: 2px 8px; }
.is-compact .sheet-note-tools button, .is-compact .sheet-note-tools select { min-height: 44px; flex-shrink: 0; }
.is-compact .sheet-note-tools select { width: 76px; }
.is-compact .sheet-note-grid { min-height: 80px; }
.is-compact .sheet-note-input span { width: 44px; }
.sheet-note-tools button[aria-pressed="true"] { color: var(--note-accent); background: var(--note-soft); }
</style>
