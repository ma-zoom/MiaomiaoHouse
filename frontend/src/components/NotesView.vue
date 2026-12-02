<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { ArrowLeft, Check, Download, Ellipsis, FileText, Loader2, NotebookPen, Pin, Plus, RefreshCw, Save, Search, Table2, Trash2, Undo2, X } from "@lucide/vue";
import NoteEditor from "./NoteEditor.vue";
import { useSwipeNavigation } from "../utils/useSwipeNavigation.js";
import SpreadsheetNoteEditor from "./SpreadsheetNoteEditor.vue";
import { emptySpreadsheet, isSpreadsheet, spreadsheetCellCount, spreadsheetTsv } from "../../../shared/noteSpreadsheet.mjs";
import { createNote, deleteNote, getNote, listNotes, purgeNote, restoreNote, updateNote } from "../api/client.js";
import { showAppToast } from "../utils/appToast.js";
import { createNoteDraftStorage, createNoteSaveSession, emptyNoteDocument, notePayload, notePlainText, resolveNoteDraft, resolveUnavailableNoteDraft } from "../utils/noteDrafts.js";
const props = defineProps({ sessionToken: { type: String, required: true }, userId: { type: Number, required: true } });
const token = props.sessionToken;
const drafts = createNoteDraftStorage(props.userId);
const items = ref([]);
const localDrafts = ref(drafts.list());
const search = ref("");
const trash = ref(false);
const page = ref(1);
const total = ref(0);
const loading = ref(false);
const listError = ref("");
const switching = ref(false);
const actionBusy = ref(false);
const active = ref(null);
const editorKey = ref(0);
const showEditor = ref(false);
const createSheetOpen = ref(false);
function handleCreateOption(type) {
  createSheetOpen.value = false;
  void newNote(false, type);
}
const titleRef = ref(null);
const sheetEditorRef = ref(null);
const actionMenuRef = ref(null);
const actionMenuOpen = ref(false);
const activeIsSheet = computed(() => isSpreadsheet(active.value?.content));
const filledCells = computed(() => spreadsheetCellCount(active.value?.content));
let session;
let listRequest = 0;
let searchTimer;
let alive = true;
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / 30)));
const listDirection = ref(1);
const canNavigateNotes = () => !loading.value && !switching.value && !actionBusy.value;
const folderSwipe = useSwipeNavigation({ enabled: canNavigateNotes,
  canStep: step => step > 0 ? !trash.value : trash.value,
  onStep: step => { listDirection.value = step; void selectFolder(step > 0); } });
function changeNotesPage(step) {
  if (!canNavigateNotes() || page.value + step < 1 || page.value + step > pageCount.value) return;
  listDirection.value = step;
  page.value += step;
  void loadList();
}
const pageSwipe = useSwipeNavigation({ enabled: canNavigateNotes,
  canStep: step => page.value + step >= 1 && page.value + step <= pageCount.value,
  onStep: changeNotesPage });
const editorSwipe = useSwipeNavigation({ enabled: () => !switching.value && !actionBusy.value && showEditor.value,
  canStep: step => step < 0, onStep: () => { void backToList(); } });
const wordCount = computed(() => notePlainText(active.value?.content).trimEnd().length);
const statusText = computed(() => {
  const item = active.value;
  if (!item) return "";
  if (item.deletedAt) return "回收站内只读";
  if (item.dirty && !item.persisted) return "草稿未能存入本机";
  if (item.conflict) return "版本冲突 · 草稿已保留";
  if (item.saving) return "正在保存…";
  if (item.error) return "未同步 · 本机草稿";
  if (item.dirty) return "等待同步 · 本机草稿";
  if (!item.revision) return "输入后自动保存";
  return "已同步";
});
function refreshDrafts() { if (alive) localDrafts.value = drafts.list(); }
function displayTitle(item) { return item?.title?.trim() || "未命名笔记"; }
function dateLabel(value) {
  if (!value) return "刚刚";
  return new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}
async function loadList() {
  const requestId = ++listRequest;
  loading.value = true;
  listError.value = "";
  try {
    const result = await listNotes(token, { page: page.value, pageSize: 30, search: search.value, trash: String(trash.value) });
    if (!alive || requestId !== listRequest) return;
    items.value = result.items;
    total.value = result.total;
    page.value = result.page;
  } catch (error) { if (alive && requestId === listRequest) listError.value = error.message; }
  finally { if (alive && requestId === listRequest) loading.value = false; }
}
function updateSavedList(record) {
  if (!alive) return;
  refreshDrafts();
  const index = items.value.findIndex(item => item.id === record.id);
  if (index < 0 || search.value.trim() || items.value[index].isPinned !== record.isPinned) { void loadList(); return; }
  const { content, plainText, ...summary } = record;
  items.value[index] = { ...summary, excerpt: plainText.slice(0, 120) };
}
function install(record, draft = null, offlineStatus) {
  actionMenuOpen.value = false;
  session?.dispose();
  const resolved = offlineStatus === undefined ? resolveNoteDraft(record, draft) : resolveUnavailableNoteDraft(draft, offlineStatus);
  if (draft && !resolved.dirty) drafts.remove(record.id, draft);
  const state = reactive({ ...resolved, saving: false, error: resolved.error || "", persisted: !!draft });
  active.value = state;
  session = createNoteSaveSession({ state, drafts, recoveredDraft: draft,
    api: { create: body => createNote(token, body), update: (id, body) => updateNote(token, id, body) },
    onSaved: updateSavedList
  });
  editorKey.value++;
  showEditor.value = true;
  if (state.dirty) {
    if (!state.conflict && offlineStatus === undefined) session.changed();
    else session.persist();
  }
  refreshDrafts();
}
function canLeave() {
  if (sheetEditorRef.value?.persist() === false) {
    showAppToast("表格草稿尚未读取完整，请先完成当前编辑再离开。", { type: "warning" });
    return false;
  }
  if (session?.canLeave() !== false) return true;
  showAppToast("草稿未能存入本机，请先重试保存或导出，避免丢失内容。", { type: "error", key: "notes-draft" });
  return false;
}
defineExpose({ canLeave });
async function settle() {
  if (await sheetEditorRef.value?.commit() === false) return false;
  await session?.flush();
  return alive && canLeave();
}
async function openNote(id, fromDraft = false, draftKey) {
  if (switching.value || actionBusy.value) return;
  if (!fromDraft && active.value?.id === id) { showEditor.value = true; return; }
  switching.value = true;
  try {
    if (!await settle()) return;
    const draft = drafts.read(id, draftKey);
    let record;
    try { record = await getNote(token, id); }
    catch (error) {
      if (!draft || (!fromDraft && error.status !== 404)) throw error;
      if (!alive) return;
      if (error.status > 0 && error.status < 500 && error.status !== 404) throw error;
      install({ ...draft, deletedAt: null }, draft, error.status || 0);
      return;
    }
    if (!alive) return;
    install(record, draft);
  } catch (error) { if (alive) showAppToast(error.message, "error"); }
  finally { switching.value = false; }
}
async function newNote(copy = false, type = "document") {
  if (switching.value || actionBusy.value) return;
  switching.value = true;
  try {
    if (!await settle()) return;
    const copied = copy && active.value ? JSON.parse(JSON.stringify(notePayload(active.value))) : null;
    const record = { id: crypto.randomUUID(), title: copied ? `${copied.title || "未命名笔记"}（副本）`.slice(0, 120) : "",
      content: copied?.content || (type === "spreadsheet" ? emptySpreadsheet() : emptyNoteDocument()), isPinned: false, revision: 0, deletedAt: null, updatedAt: null };
    if (trash.value) {
      trash.value = false;
      page.value = 1;
      items.value = [];
      total.value = 0;
      void loadList();
    }
    install(record);
    if (copy) session.changed();
    refreshDrafts();
    await nextTick();
    titleRef.value?.focus();
  } finally { switching.value = false; }
}
function changed() { session?.changed(); }
function createFromSelect(event) {
  const type = event.target.value;
  event.target.value = "";
  if (type) void newNote(false, type);
}
async function backToList() {
  if (await sheetEditorRef.value?.commit() === false || !canLeave()) return;
  showEditor.value = false;
}
function contentChanged(content) {
  if (!active.value || active.value.deletedAt) return;
  active.value.content = content;
  changed();
}
async function saveNow() {
  if (!active.value || active.value.deletedAt || switching.value || actionBusy.value) return;
  if (await sheetEditorRef.value?.commit() === false) return;
  if (!active.value.revision && !active.value.dirty) session.changed();
  if (await session?.flush() && alive) showAppToast("笔记已保存。", { type: "success", key: "notes-saved" });
  refreshDrafts();
}
function discardDraft() {
  const item = active.value;
  if (!item || item.saving || actionBusy.value || switching.value) return;
  if (!window.confirm(`丢弃「${displayTitle(item)}」当前的本机草稿？\n未同步的修改将丢失，服务器上的笔记不受影响。`)) return;
  if (!drafts.remove(item.id, item)) { showAppToast("无法清除本机草稿，请稍后重试。", "error"); return; }
  item.dirty = false;
  session?.dispose();
  session = null;
  active.value = null;
  showEditor.value = false;
  refreshDrafts();
  void loadList();
}
async function serverVersion() {
  const current = active.value;
  if (!current || switching.value) return;
  if (current.dirty && !window.confirm("加载服务器内容会放弃当前草稿。需要保留时，请先另存副本或导出。继续吗？")) return;
  switching.value = true;
  try {
    const record = await getNote(token, current.id);
    if (!alive) return;
    // Discard explicitly, without dispose re-writing the discarded draft.
    current.dirty = false;
    drafts.remove(current.id, current);
    install(record);
  } catch (error) { showAppToast(error.message, "error"); }
  finally { switching.value = false; }
}
async function changeRecord(action) {
  if (!active.value || actionBusy.value || switching.value) return;
  const item = active.value;
  if (action === "delete" && !window.confirm(`将「${displayTitle(item)}」移入回收站？\n移入后可在回收站中恢复。`)) return;
  if (action === "purge" && !window.confirm(`永久删除「${displayTitle(item)}」？删除后无法恢复。`)) return;
  actionBusy.value = true;
  try {
    if (await sheetEditorRef.value?.commit() === false) return;
    if (!await session.flush() || item.conflict) { showAppToast("请先保存当前草稿或处理版本冲突。", "warning"); return; }
    const fn = { delete: deleteNote, restore: restoreNote, purge: purgeNote }[action];
    await fn(token, item.id, item.revision);
    if (!alive) return;
    drafts.remove(item.id, item);
    item.dirty = false;
    session.dispose();
    session = null;
    active.value = null;
    showEditor.value = false;
    refreshDrafts();
    await loadList();
    showAppToast({ delete: "已移入回收站。", restore: "笔记已恢复。", purge: "笔记已永久删除。" }[action], "success");
  } catch (error) {
    if ([404, 409].includes(error.status)) { item.conflict = true; item.error = error.message; }
    showAppToast(error.message, "error");
  } finally { actionBusy.value = false; }
}
async function selectFolder(nextTrash) {
  if (nextTrash === trash.value || switching.value || actionBusy.value) return;
  switching.value = true;
  try {
    if (!await settle()) return;
    session?.dispose();
    session = null;
    active.value = null;
    trash.value = nextTrash;
    page.value = 1;
    items.value = [];
    total.value = 0;
    showEditor.value = false;
    refreshDrafts();
    await loadList();
  } finally { switching.value = false; }
}
async function exportNote() {
  if (!active.value) return;
  if (await sheetEditorRef.value?.commit() === false) return;
  const sheet = isSpreadsheet(active.value.content);
  const text = sheet ? `\uFEFF${spreadsheetTsv(active.value.content)}` : `${displayTitle(active.value)}\n\n${notePlainText(active.value.content)}`;
  const url = URL.createObjectURL(new Blob([text], { type: sheet ? "text/tab-separated-values;charset=utf-8" : "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${displayTitle(active.value).replace(/[\\/:*?"<>|]/g, "_")}.${sheet ? "tsv" : "txt"}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function beforeUnload(event) {
  const captured = sheetEditorRef.value?.persist();
  session?.persist();
  if (active.value?.dirty || captured === false) { event.preventDefault(); event.returnValue = ""; }
}
function pageHidden() { sheetEditorRef.value?.persist(); session?.persist(); if (document.visibilityState === "hidden") void session?.flush(); }
function retryOnline() { void session?.flush(); void loadList(); }
function onStorage(event) {
  if (event.key?.startsWith(`ma-note-draft:v1:${props.userId}:`)) refreshDrafts();
}
function keydown(event) {
  if (event.key === "Escape" && actionMenuOpen.value) {
    actionMenuOpen.value = false;
    actionMenuRef.value?.querySelector(".notes-more-actions")?.focus();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void saveNow(); }
}
function closeActionMenu(event) {
  if (!actionMenuRef.value?.contains(event.target)) actionMenuOpen.value = false;
}
watch(search, () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { page.value = 1; void loadList(); }, 300); });
watch(() => active.value?.error, refreshDrafts);
onMounted(() => {
  void loadList();
  window.addEventListener("beforeunload", beforeUnload);
  window.addEventListener("online", retryOnline);
  window.addEventListener("storage", onStorage);
  window.addEventListener("keydown", keydown);
  document.addEventListener("visibilitychange", pageHidden);
  document.addEventListener("pointerdown", closeActionMenu);
});
onBeforeUnmount(() => {
  sheetEditorRef.value?.persist();
  alive = false;
  listRequest++;
  clearTimeout(searchTimer);
  session?.dispose();
  window.removeEventListener("beforeunload", beforeUnload);
  window.removeEventListener("online", retryOnline);
  window.removeEventListener("storage", onStorage);
  window.removeEventListener("keydown", keydown);
  document.removeEventListener("visibilitychange", pageHidden);
  document.removeEventListener("pointerdown", closeActionMenu);
});
</script>

<template>
  <section class="notes-workspace" :class="{ 'is-editing': showEditor && active, 'is-trash': trash }" aria-label="个人记事本">
    <aside class="notes-sidebar" aria-label="笔记列表">
      <header class="notes-heading">
        <div><NotebookPen :size="21" /><h1>记事本</h1></div>
        <button type="button" class="notes-create-action-btn" :disabled="switching || actionBusy" aria-label="新建笔记" @click="createSheetOpen = true">
          <Plus :size="15" /><span>新建</span>
        </button>
      </header>
      <label class="notes-search"><Search :size="16" /><input v-model="search" maxlength="100" placeholder="搜索标题或正文" aria-label="搜索标题或正文" /></label>
      <div class="notes-list-tools">
        <div class="notes-folder-switch mobile-swipe-surface" role="group" aria-label="笔记分类" v-bind="folderSwipe.bindings" :style="folderSwipe.style.value">
          <button type="button" :aria-pressed="!trash" :disabled="switching || actionBusy" @click="selectFolder(false)">全部笔记</button>
          <button type="button" class="notes-trash-tab" :aria-pressed="trash" :disabled="switching || actionBusy" @click="selectFolder(true)">回收站</button>
        </div>
        <button type="button" aria-label="刷新列表" :disabled="loading || switching || actionBusy" @click="loadList"><RefreshCw :size="16" :class="{ spinning: loading }" /></button>
      </div>
      <div class="notes-folder-summary"><span>{{ trash ? '已删除' : '已保存' }} · {{ loading ? '…' : total }} 篇</span><span v-if="trash">可恢复或永久删除</span></div>
      <div :key="`${trash}-${page}`" class="notes-list" :class="{ 'is-slide-back': listDirection < 0 }" :aria-busy="loading || switching">
        <div v-if="!trash && localDrafts.length" class="notes-drafts"><h2>本机待同步草稿 · {{ localDrafts.length }}</h2><button v-for="draft in localDrafts" :key="draft.draftKey" type="button" :disabled="switching || actionBusy" :title="dateLabel(draft.draftAt)" @click="openNote(draft.id, true, draft.draftKey)"><component :is="isSpreadsheet(draft.content) ? Table2 : FileText" :size="15" /><span>{{ displayTitle(draft) }}</span></button></div>
        <div v-if="listError" class="notes-empty" role="alert"><p>{{ listError }}</p><button type="button" @click="loadList">重新加载</button></div>
        <p v-else-if="!items.length" class="notes-empty">{{ loading ? '正在读取笔记…' : search ? '没有找到匹配的笔记' : trash ? '回收站是空的' : '灵感、清单、随手记，都可以写在这里。' }}</p>
        <button v-for="item in items" :key="item.id" type="button" class="notes-list-item" :class="{ selected: active?.id === item.id }" :aria-current="active?.id === item.id ? 'true' : undefined" :disabled="switching || actionBusy" @click="openNote(item.id)">
          <strong><Pin v-if="item.isPinned" :size="13" /><component :is="item.noteType === 'spreadsheet' ? Table2 : FileText" :size="15" :aria-label="item.noteType === 'spreadsheet' ? '表格笔记' : '文字笔记'" /><span>{{ displayTitle(item) }}</span></strong><p>{{ item.excerpt || '还没有内容' }}</p><time>{{ dateLabel(item.updatedAt) }}</time>
        </button>
      </div>
      <footer v-if="pageCount > 1" class="notes-pagination mobile-swipe-surface" v-bind="pageSwipe.bindings" :style="pageSwipe.style.value"><button type="button" :disabled="page <= 1 || loading || switching || actionBusy" @click="changeNotesPage(-1)">上一页</button><span>{{ page }} / {{ pageCount }}</span><button type="button" :disabled="page >= pageCount || loading || switching || actionBusy" @click="changeNotesPage(1)">下一页</button></footer>
    </aside>
    <main v-if="active" class="notes-main" :aria-busy="switching || actionBusy">
      <header class="notes-document-header mobile-swipe-surface" v-bind="editorSwipe.bindings" :style="editorSwipe.style.value">
        <button type="button" class="notes-back" aria-label="返回笔记列表" @click="backToList"><ArrowLeft :size="20" /></button>
        <input ref="titleRef" v-model="active.title" maxlength="120" :readonly="!!active.deletedAt || switching || actionBusy" aria-label="笔记名称" placeholder="未命名笔记" @input="changed" @compositionstart="session?.setComposing(true)" @compositionend="session?.setComposing(false)" />
        <button v-if="!active.deletedAt" type="button" title="置顶笔记" aria-label="置顶笔记" :aria-pressed="active.isPinned" :disabled="actionBusy || switching" @click="active.isPinned = !active.isPinned; changed()"><Pin :size="17" /></button>
        <div ref="actionMenuRef" class="notes-action-menu" @focusout="!$event.currentTarget.contains($event.relatedTarget) && (actionMenuOpen = false)">
          <button class="notes-more-actions" type="button" aria-label="笔记操作" :aria-expanded="actionMenuOpen" aria-controls="notes-actions" @click="actionMenuOpen = !actionMenuOpen"><Ellipsis :size="20" /></button>
          <div id="notes-actions" class="notes-document-actions" :class="{ 'is-open': actionMenuOpen }" @click="actionMenuOpen = false">
          <button v-if="!active.deletedAt" type="button" aria-label="立即保存" title="保存（Ctrl/Cmd+S）" :disabled="active.saving || active.conflict || actionBusy || switching" @click="saveNow"><Save :size="16" /><span class="notes-action-label">保存笔记</span></button>
          <button type="button" :title="activeIsSheet ? '导出表格文本（TSV，保留公式）' : '导出纯文本'" :aria-label="activeIsSheet ? '导出表格文本' : '导出纯文本'" @click="exportNote"><Download :size="16" /><span class="notes-action-label">{{ activeIsSheet ? '导出表格文本' : '导出纯文本' }}</span></button>
          <button v-if="active.deletedAt" type="button" title="恢复笔记" aria-label="恢复笔记" :disabled="actionBusy || switching" @click="changeRecord('restore')"><Undo2 :size="16" /><span>恢复</span></button>
          <button type="button" :class="{ 'notes-danger-action': active.deletedAt }" :title="active.deletedAt ? '永久删除' : '移入回收站'" :aria-label="active.deletedAt ? '永久删除' : '移入回收站'" :disabled="actionBusy || switching || !active.revision" @click="changeRecord(active.deletedAt ? 'purge' : 'delete')"><Trash2 :size="16" /><span :class="{ 'notes-action-label': !active.deletedAt }">{{ active.deletedAt ? '永久删除' : '移入回收站' }}</span></button>
          </div>
        </div>
      </header>
      <div class="notes-document-meta mobile-swipe-surface" v-bind="editorSwipe.bindings" title="向右滑动返回笔记列表">
        <span class="notes-save-state" role="status" :title="statusText" :class="{ warning: active.error || (active.dirty && !active.persisted) }"><Loader2 v-if="active.saving" :size="13" class="spinning" /><Check v-else-if="!active.dirty && active.revision && !active.deletedAt" :size="13" />{{ statusText }}</span>
        <span class="notes-word-count" :class="{ warning: wordCount > 100000 }" :title="activeIsSheet ? '最多 300 行、30 列，文字和公式合计最多 10 万字符' : '正文最多 10 万字符'">{{ activeIsSheet ? `${filledCells.toLocaleString()} 个单元格` : `${wordCount.toLocaleString()} 字` }}</span>
      </div>
      <div v-if="active.conflict || active.error || (active.dirty && !active.persisted)" class="notes-notice" role="alert">
        <p>{{ active.dirty && !active.persisted ? '本机草稿存储失败，请保存成功后再离开，或先导出内容。' : active.error || '其他设备已修改这篇笔记，当前草稿不会覆盖服务器内容。' }}</p>
        <template v-if="active.conflict"><button type="button" :disabled="switching || actionBusy" @click="newNote(true)">另存副本</button><button type="button" :disabled="switching || actionBusy" @click="serverVersion">加载服务器版本</button></template>
        <button v-else type="button" :disabled="active.saving || switching || actionBusy" @click="saveNow">重试保存</button>
        <button v-if="active.dirty" type="button" :disabled="active.saving || switching || actionBusy" @click="discardDraft">丢弃本机草稿</button>
      </div>
      <SpreadsheetNoteEditor v-if="activeIsSheet" ref="sheetEditorRef" :key="editorKey" :content="active.content" :readonly="!!active.deletedAt" :disabled="switching || actionBusy" :reported-error="active.error" @change="contentChanged" @composition="session?.setComposing($event)" />
      <NoteEditor v-else :key="editorKey" :content="active.content" :readonly="!!active.deletedAt" :disabled="switching || actionBusy" @change="contentChanged" @composition="session?.setComposing($event)" />
    </main>
    <main v-else class="notes-welcome">
      <component :is="trash ? Trash2 : NotebookPen" :size="38" stroke-width="1.3" />
      <h2>{{ trash ? '回收站' : '记下此刻的想法' }}</h2>
      <p>{{ trash ? '已删除的笔记保存在这里，可选择恢复或永久删除。' : '打开一篇笔记，或者从空白开始。' }}</p>
      <button v-if="trash" type="button" class="notes-primary" :disabled="switching" @click="selectFolder(false)">返回全部笔记</button>
      <div v-else class="notes-welcome-actions"><button type="button" class="notes-primary" :disabled="switching" @click="newNote()"><Plus :size="17" />文字笔记</button><button type="button" class="notes-primary" :disabled="switching" @click="newNote(false, 'spreadsheet')"><Table2 :size="17" />表格笔记</button></div>
    </main>

    <!-- 新建笔记现代化 ActionSheet 弹窗 -->
    <Transition name="fade">
      <div
        v-if="createSheetOpen"
        class="notes-create-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 backdrop-blur-[2px] md:items-center md:p-4"
        role="dialog"
        aria-modal="true"
        aria-label="选择新建笔记类型"
        @click.self="createSheetOpen = false"
      >
        <div class="notes-create-dialog w-full rounded-t-3xl bg-white p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl dark:bg-slate-900 md:max-w-sm md:rounded-2xl">
          <div class="mb-4 flex items-center justify-between">
            <h3 class="text-base font-bold text-slate-900 dark:text-white">新建笔记</h3>
            <button type="button" class="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200" aria-label="关闭" @click="createSheetOpen = false">
              <X :size="18" />
            </button>
          </div>
          <div class="flex flex-col gap-2.5">
            <button
              type="button"
              class="flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition-colors active:bg-teal-50 dark:border-slate-800 dark:bg-slate-800/70 dark:active:bg-teal-950/40"
              @click="handleCreateOption('document')"
            >
              <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                <FileText :size="22" />
              </span>
              <div class="min-w-0 flex-1">
                <p class="text-sm font-bold text-slate-800 dark:text-slate-100">文字笔记</p>
                <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">支持多级标题、列表清单与富文本排版</p>
              </div>
            </button>
            <button
              type="button"
              class="flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition-colors active:bg-teal-50 dark:border-slate-800 dark:bg-slate-800/70 dark:active:bg-teal-950/40"
              @click="handleCreateOption('spreadsheet')"
            >
              <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                <Table2 :size="22" />
              </span>
              <div class="min-w-0 flex-1">
                <p class="text-sm font-bold text-slate-800 dark:text-slate-100">表格笔记</p>
                <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">支持电子表格、多列数据与公式运算</p>
              </div>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.notes-workspace { --note-surface: #fff; --note-bg: #f8fafc; --note-text: #1e293b; --note-muted: #64748b; --note-border: #e2e8f0; --note-soft: #e6f5f1; --note-accent: #0f766e; --note-warning: #a34212; display: grid; grid-template-columns: minmax(220px, 280px) minmax(0, 1fr); height: 100%; min-height: 0; overflow: hidden; border: 1px solid var(--note-border); border-radius: 16px; color: var(--note-text); background: var(--note-surface); }
.notes-workspace { --note-primary-text: #fff; --note-primary-hover: #0d665f; --note-ink-red: #dc2626; --note-ink-blue: #2563eb; --note-ink-teal: #0d9488; --note-ink-purple: #9333ea; color-scheme: light; }
.notes-workspace button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; min-width: 36px; padding: 6px 8px; border: 0; border-radius: 8px; color: inherit; background: transparent; cursor: pointer; font-size: 13px; }
.notes-workspace button { transition: background-color .18s ease, color .18s ease, border-color .18s ease, box-shadow .18s ease; }
.notes-workspace button:hover { background: var(--note-soft); color: var(--note-accent); }
.notes-workspace button:active:not(:disabled) { background: color-mix(in srgb, var(--note-soft) 78%, var(--note-accent)); }
.notes-workspace button:disabled { opacity: .45; cursor: default; }
.notes-workspace button[aria-pressed="true"] { color: var(--note-accent); background: var(--note-soft); }
.notes-workspace :focus-visible { outline: 2px solid var(--note-accent); outline-offset: 2px; }
.notes-workspace .notes-primary { background: var(--note-accent); color: var(--note-primary-text); padding: 6px 12px; box-shadow: 0 8px 18px rgb(15 118 110 / .16); }
.notes-workspace .notes-primary:hover { background: var(--note-primary-hover); color: var(--note-primary-text); }
.notes-workspace .notes-primary:active:not(:disabled) { background: var(--note-primary-hover); color: var(--note-primary-text); }
.notes-workspace input::placeholder { color: var(--note-muted); opacity: 1; }
.notes-sidebar { display: flex; flex-direction: column; min-height: 0; background: var(--note-bg); border-right: 1px solid var(--note-border); }
.notes-heading { display: flex; align-items: center; justify-content: space-between; padding: 16px 14px 12px; }
.notes-heading > div { display: flex; align-items: center; gap: 8px; color: var(--note-accent); }
.notes-heading h1 { margin: 0; font-size: 18px; font-weight: 700; color: var(--note-text); }
.notes-workspace .notes-create-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 36px;
  padding: 0 14px;
  border-radius: 9999px;
  background: var(--note-accent) !important;
  color: #ffffff !important;
  font-size: 13px;
  font-weight: 700;
  box-shadow: 0 4px 12px rgba(15, 118, 110, 0.25);
  transition: all 180ms ease;
}
.notes-workspace .notes-create-action-btn:hover {
  background: var(--note-primary-hover) !important;
  transform: translateY(-1px);
}
.notes-workspace .notes-create-action-btn:active {
  transform: scale(0.96);
}
.notes-welcome-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
.notes-search { display: flex; align-items: center; gap: 8px; margin: 0 14px; padding: 0 10px; border: 1px solid var(--note-border); border-radius: 10px; background: var(--note-surface); color: var(--note-muted); }
.notes-search input { min-width: 0; width: 100%; height: 40px; border: 0; background: transparent; outline: none; color: var(--note-text); font-size: 14px; }
.notes-search:focus-within { outline: 2px solid var(--note-accent); }
.notes-list-tools { display: flex; align-items: center; justify-content: space-between; gap: 4px; padding: 8px 10px 4px; font-size: 12px; color: var(--note-muted); }
.notes-folder-switch { display: flex; min-width: 0; padding: 2px; border: 1px solid var(--note-border); border-radius: 10px; background: var(--note-surface); }
.notes-folder-switch button { min-height: 36px; padding: 6px 8px; white-space: nowrap; border: 1px solid transparent; }
.notes-folder-switch button[aria-pressed="true"] { border-color: currentColor; font-weight: 750; }
.notes-folder-switch .notes-trash-tab[aria-pressed="true"] { color: var(--note-warning); background: var(--note-bg); }
.notes-folder-summary { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px; min-height: 28px; padding: 0 14px 8px; color: var(--note-muted); font-size: 12px; }
.is-trash .notes-folder-summary, .is-trash .notes-welcome > svg { color: var(--note-warning); }
.notes-document-actions .notes-danger-action { color: var(--note-warning); }
.notes-list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 8px; }
.notes-workspace .notes-list-item { display: block; width: 100%; padding: 12px; text-align: left; margin-bottom: 4px; border: 1px solid transparent; }
.notes-list-item:hover { border-color: color-mix(in srgb, var(--note-border) 70%, var(--note-accent)); background: var(--note-surface); }
.notes-list-item.selected { border-color: var(--note-border); background: var(--note-surface); box-shadow: inset 3px 0 0 var(--note-accent); }
.notes-list-item strong { display: flex; align-items: center; gap: 6px; font-size: 14px; }
.notes-list-item strong svg { flex-shrink: 0; }
.notes-list-item strong span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.notes-list-item p { margin: 5px 0; color: var(--note-muted); font-size: 13px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.notes-list-item time { color: var(--note-muted); font-size: 11px; }
.notes-empty { padding: 28px 16px; text-align: center; color: var(--note-muted); font-size: 14px; }
.notes-drafts { border: 1px solid var(--note-border); border-radius: 10px; padding: 8px; margin-bottom: 8px; }
.notes-drafts h2 { margin: 0 0 4px; font-size: 12px; color: var(--note-warning); }
.notes-drafts button { max-width: 100%; }
.notes-drafts button span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.notes-pagination { display: flex; align-items: center; justify-content: space-between; border-top: 1px solid var(--note-border); padding: 8px; font-size: 12px; color: var(--note-muted); }
.notes-main { display: flex; min-width: 0; min-height: 0; flex-direction: column; }
.notes-document-header { display: flex; align-items: center; gap: 8px; padding: 16px 20px 4px; }
.notes-document-header input { width: 100%; min-width: 0; padding: 4px 0; font-size: 23px; font-weight: 700; color: var(--note-text); background: transparent; border: 0; }
.notes-document-header .notes-back { display: none; }
.notes-document-meta { display: flex; align-items: center; gap: 10px; padding: 0 16px 6px 20px; min-height: 28px; border-bottom: 1px solid var(--note-border); color: var(--note-muted); font-size: 12px; }
.notes-save-state { display: flex; align-items: center; gap: 4px; min-width: 145px; flex: 1; }
.notes-save-state.warning, .notes-word-count.warning { color: var(--note-warning); }
.notes-document-actions { display: flex; }
.notes-action-menu { position: relative; flex-shrink: 0; }
.notes-workspace .notes-more-actions, .notes-action-label { display: none; }
.notes-word-count { white-space: nowrap; }
.notes-notice { flex: 0 0 auto; max-height: 150px; overflow-y: auto; padding: 10px 16px; color: var(--note-warning); background: var(--note-bg); border-bottom: 1px solid var(--note-border); font-size: 13px; }
.notes-notice p { margin: 0 0 4px; }
.notes-welcome { display: flex; align-items: center; justify-content: center; flex-direction: column; color: var(--note-muted); padding: 20px; text-align: center; }
.notes-welcome > svg { color: var(--note-accent); }
.notes-welcome h2 { margin: 16px 0 6px; font-size: 20px; color: var(--note-text); }
.notes-welcome p { margin: 0 0 24px; font-size: 14px; }
.notes-heading, .notes-search, .notes-list-tools, .notes-folder-summary, .notes-pagination, .notes-document-header, .notes-document-meta { flex-shrink: 0; }
.spinning { animation: note-spin 1s linear infinite; }
@keyframes note-spin { to { transform: rotate(360deg); } }
/* 完整选择器放进 :global，避免 scoped 编译将组件类名丢弃。 */
:global(html.dark .notes-workspace) {
  --note-surface: var(--ma-dark-surface, #111827);
  --note-bg: var(--ma-dark-surface-soft, #0f172a);
  --note-text: var(--ma-dark-text, #e2e8f0);
  --note-muted: var(--ma-dark-muted, #94a3b8);
  --note-border: var(--ma-dark-border, #334155);
  --note-soft: #183b3a;
  --note-accent: #5eead4;
  --note-warning: #fdba74;
  --note-primary-text: #042f2e;
  --note-primary-hover: #99f6e4;
  --note-ink-red: #fca5a5;
  --note-ink-blue: #93c5fd;
  --note-ink-teal: #5eead4;
  --note-ink-purple: #d8b4fe;
  color-scheme: dark;
}
@media (max-width: 1000px) { .notes-workspace { grid-template-columns: 220px minmax(0, 1fr); }.notes-document-meta { flex-wrap: wrap; gap: 4px 8px; } }
@media (max-width: 1000px) {
  .notes-workspace { display: flex; height: 100%; min-height: 0; border-radius: 0; border: 0; }
  .notes-workspace button { min-height: 44px; min-width: 44px; }
  .notes-sidebar { width: 100%; border: 0; }
  .notes-main, .notes-welcome { display: none; }
  .is-editing .notes-sidebar { display: none; }
  .is-editing .notes-main { display: flex; width: 100%; }
  .notes-document-header { padding: 8px 12px 6px; gap: 6px; }
  .notes-document-header .notes-back { display: inline-flex; width: 40px; height: 40px; flex-shrink: 0; }
  .notes-document-header input { font-size: 18px; font-weight: 700; }
  .notes-document-meta { padding: 2px 14px 6px; gap: 8px; min-height: 24px; flex-wrap: nowrap; font-size: 11px; }
  .notes-save-state { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .notes-save-state svg { flex-shrink: 0; }
  .notes-word-count { margin-left: auto; font-size: 11px; }
  .notes-workspace .notes-more-actions { display: inline-flex; width: 40px; height: 40px; }
  .notes-document-actions { display: none; position: absolute; z-index: 50; right: 0; top: calc(100% + 4px); min-width: 172px; padding: 4px; max-height: calc(100dvh - 160px); overflow-y: auto; border: 1px solid var(--note-border); border-radius: 10px; background: var(--note-surface); box-shadow: 0 8px 24px rgb(0 0 0 / .16); }
  .notes-document-actions.is-open { display: flex; flex-direction: column; }
  .notes-document-actions .notes-action-label { display: inline; }
  .notes-document-actions button { justify-content: flex-start; padding: 8px 12px; gap: 10px; white-space: nowrap; }
  .notes-search input { font-size: 16px; }
  .notes-heading { padding: 14px 16px 12px; }
  .notes-workspace .notes-create-action-btn { min-height: 38px; padding: 0 14px; font-size: 14px; }
  .notes-search { margin: 0 14px; }
  .notes-list { padding: 0 12px; }
  .notes-workspace .notes-list-item { margin-bottom: 8px; border-color: var(--note-border); border-radius: 12px; background: var(--note-surface); box-shadow: 0 8px 20px rgb(15 23 42 / .04); }
  .notes-list-item.selected { box-shadow: inset 3px 0 0 var(--note-accent), 0 8px 20px rgb(15 23 42 / .04); }
  .notes-list-item p { line-height: 1.5; }
  .notes-pagination { padding: 10px 14px calc(12px + env(safe-area-inset-bottom)); background: var(--note-bg); gap: 10px; }
  .notes-pagination button { min-height: 38px; padding: 0 14px; border: 1px solid var(--note-border); border-radius: 8px; background: var(--note-surface); font-weight: 600; }
}
@media (prefers-reduced-motion: reduce) { .spinning { animation: none; } }
/* 笔记列表采用柔和纸面；编辑区继续保留完整正文宽度。 */
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .notes-heading { background: radial-gradient(ellipse at 0 0, var(--mobile-glow-teal), transparent 75%); }
  .notes-workspace .notes-create-action-btn { min-height: 44px; color: var(--note-primary-text) !important; }
  .notes-workspace .notes-list-item { padding: 14px; border-radius: 16px; box-shadow: var(--mobile-card-shadow); }
  .notes-list-item strong { font-size: 16px; line-height: 1.5; }
  .notes-list-item p { font-size: 14px; line-height: 1.65; }
  .notes-list-item time, .notes-word-count, .notes-document-meta { font-size: 12px; }
  .notes-pagination button { min-height: 44px; }
  .notes-document-header { background: var(--note-surface); }
  .notes-notice { line-height: 1.65; }
  .notes-workspace .notes-create-action-btn:hover { transform: none; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .notes-workspace, html.dark .notes-workspace {
    --note-surface: var(--mobile-surface, #ffffff);
    --note-bg: var(--mobile-surface-soft, #f5f8fc);
    --note-text: var(--mobile-text, #243449);
    --note-muted: var(--mobile-muted, #52637a);
    --note-border: var(--mobile-border, #dce5ee);
    padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
  }
  .notes-heading { background: var(--note-bg); }
  .notes-heading { padding: 6px 12px; }
  .notes-list-tools { padding-block: 4px 2px; }
  .notes-folder-summary { min-height: 22px; padding-bottom: 4px; }
  .notes-workspace .notes-list-item { padding: 10px 12px; margin-bottom: 6px; border-radius: 12px; }
  .notes-pagination { padding: 4px 12px max(4px, env(safe-area-inset-bottom)); }
  .notes-sidebar, .notes-main { animation: notes-pane-in 200ms ease both; }
  .notes-list { --notes-enter-x: 14px; animation: notes-list-in 200ms ease both; }
  .notes-list.is-slide-back { --notes-enter-x: -14px; }
  .mobile-swipe-surface { touch-action: pan-y pinch-zoom; }
  .notes-workspace .notes-create-action-btn { border-radius: 12px; box-shadow: var(--mobile-card-shadow); }
  .notes-folder-switch { padding: 3px; border-radius: 12px; }
  .notes-folder-switch button[aria-pressed="true"] { border-color: transparent; background: var(--note-soft); }
  .notes-list { padding-top: 4px; }
  .notes-document-meta { min-height: 32px; }
  .notes-main { padding-bottom: env(safe-area-inset-bottom); }
  .notes-create-backdrop { padding: calc(12px + env(safe-area-inset-top)) 0 0; }
  .notes-create-backdrop { top: var(--mobile-visible-top, 0px); bottom: auto; height: var(--mobile-visible-height, 100dvh); }
  .notes-document-actions { max-height: calc(var(--mobile-visible-height, 100dvh) - 120px); }
  .notes-create-dialog {
    max-height: 100%;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--mobile-surface, #ffffff);
    color: var(--mobile-text, #243449);
    padding-inline: max(20px, env(safe-area-inset-left)) max(20px, env(safe-area-inset-right));
  }
  .notes-create-dialog button { min-width: 44px; min-height: 44px; }
}
@media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .notes-create-backdrop { align-items: center; padding: 12px max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)); }
  .notes-create-dialog { width: min(520px, 100%); border-radius: 20px; padding: 16px; }
}

@keyframes notes-pane-in { from { opacity: .6; transform: translate3d(10px,0,0); } to { opacity: 1; transform: none; } }
@keyframes notes-list-in { from { opacity: .6; transform: translate3d(var(--notes-enter-x,14px),0,0); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .notes-sidebar, .notes-main, .notes-list { animation: none; } .mobile-swipe-surface { transition: none !important; } }
</style>
