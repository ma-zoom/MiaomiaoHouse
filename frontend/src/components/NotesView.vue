<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { AlertCircle, ArrowLeft, Check, Download, Ellipsis, FileText, Loader2, NotebookPen, Pin, Plus, RefreshCw, Save, Search, Table2, Trash2, Undo2 } from "@lucide/vue";
import NoteDialog from "./NoteDialog.vue";
import NoteEditor from "./NoteEditor.vue";
import { useSwipeNavigation } from "../utils/useSwipeNavigation.js";
import SpreadsheetNoteEditor from "./SpreadsheetNoteEditor.vue";
import { emptySpreadsheet, isSpreadsheet, spreadsheetCellCount, spreadsheetTsv } from "../../../shared/noteSpreadsheet.mjs";
import { createNote, deleteNote, getNote, listNotes, purgeNote, restoreNote, updateNote } from "../api/client.js";
import { showAppToast, useAppToastSource } from "../utils/appToast.js";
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
const draftSheetOpen = ref(false);
const issueOpen = ref(false);
function handleCreateOption(type) {
  createSheetOpen.value = false;
  void newNote(false, type);
}
const titleRef = ref(null);
const sheetEditorRef = ref(null);
const actionMenuOpen = ref(false);
const activeIsSheet = computed(() => isSpreadsheet(active.value?.content));
const filledCells = computed(() => spreadsheetCellCount(active.value?.content));
let session;
let listRequest = 0;
let searchTimer;
let alive = true;
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / 30)));
// 接口先排序再分页，保留页内顺序，单独显示文件夹总数。
const groups = computed(() => {
  if (trash.value) return [{ key: "trash", label: "已删除", items: items.value }];
  return [
    { key: "pinned", label: "已置顶", items: items.value.filter(item => item.isPinned) },
    { key: "regular", label: search.value.trim() ? "搜索结果" : "笔记", items: items.value.filter(item => !item.isPinned) }
  ].filter(group => group.items.length);
});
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
const saveIssue = computed(() => {
  const item = active.value;
  if (!item) return "";
  if (item.dirty && !item.persisted) return "本机草稿存储失败，请保存成功后再离开，或先导出内容。";
  return item.error || (item.conflict ? "其他设备已修改这篇笔记，当前草稿不会覆盖服务器内容。" : "");
});
useAppToastSource(listError, {
  key: "notes-list", type: "error", actionLabel: "重新加载", onAction: () => { void loadList(); }
});
useAppToastSource(saveIssue, {
  key: "notes-save", type: "error", actionLabel: "查看处理方式",
  onAction: () => { showEditor.value = true; issueOpen.value = true; }
});
watch(saveIssue, message => { if (!message) issueOpen.value = false; });
function refreshDrafts() { if (alive) localDrafts.value = drafts.list(); }
function displayTitle(item) { return item?.title?.trim() || "未命名笔记"; }
function dateLabel(value) {
  if (!value) return "刚刚";
  return new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}
function shortDate(value) {
  if (!value) return "刚刚";
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  return date.toLocaleDateString("zh-CN", {
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric", month: "2-digit", day: "2-digit"
  });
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
  issueOpen.value = false;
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
    titleRef.value?.focus({ preventScroll: true });
  } finally { switching.value = false; }
}
function changed() { session?.changed(); }
async function backToList() {
  if (await sheetEditorRef.value?.commit() === false || !canLeave()) return;
  refreshDrafts();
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
  await session?.flush();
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
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void saveNow(); }
}
watch(search, () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { page.value = 1; void loadList(); }, 300); });
watch([() => active.value?.error, () => active.value?.dirty], refreshDrafts);
onMounted(() => {
  void loadList();
  window.addEventListener("beforeunload", beforeUnload);
  window.addEventListener("online", retryOnline);
  window.addEventListener("storage", onStorage);
  window.addEventListener("keydown", keydown);
  document.addEventListener("visibilitychange", pageHidden);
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
});
</script>

<template>
  <section class="notes-workspace" :class="{ 'is-editing': showEditor && active, 'is-trash': trash }" aria-label="个人记事本">
    <aside class="notes-sidebar" aria-label="笔记列表">
      <header class="notes-heading">
        <div><NotebookPen :size="20" aria-hidden="true" /><h1>记事本</h1>
          <span class="notes-total">{{ search.trim() ? '匹配' : trash ? '已删除' : '共' }} {{ total }} 篇</span>
        </div>
        <button type="button" class="notes-create-action-btn notes-primary" :disabled="switching || actionBusy"
          aria-label="新建笔记" aria-haspopup="dialog" @click="createSheetOpen = true">
          <Plus :size="16" /><span>新建</span>
        </button>
      </header>
      <label class="notes-search">
        <Search :size="16" /><input v-model="search" type="search" maxlength="100" placeholder="搜索标题或正文" aria-label="搜索标题或正文" />
      </label>
      <div class="notes-list-tools">
        <div class="notes-folder-switch mobile-swipe-surface" role="group" aria-label="笔记分类" v-bind="folderSwipe.bindings" :style="folderSwipe.style.value">
          <button type="button" :aria-pressed="!trash" :disabled="switching || actionBusy" @click="selectFolder(false)">全部笔记</button>
          <button type="button" class="notes-trash-tab" :aria-pressed="trash" :disabled="switching || actionBusy" @click="selectFolder(true)">回收站</button>
        </div>
        <button type="button" class="notes-drafts-trigger" aria-haspopup="dialog" :aria-label="`本机草稿，${localDrafts.length} 篇`"
          :disabled="!localDrafts.length || switching || actionBusy" @click="draftSheetOpen = true">草稿 <span>{{ localDrafts.length }}</span></button>
        <button type="button" class="notes-refresh" aria-label="刷新列表" :disabled="loading || switching || actionBusy" @click="loadList">
          <RefreshCw :size="16" :class="{ spinning: loading }" />
        </button>
      </div>
      <div :key="`${trash}-${page}`" class="notes-list" :class="{ 'is-slide-back': listDirection < 0 }" :aria-busy="loading || switching">
        <p v-if="!items.length && !listError" class="notes-empty">{{ loading ? '正在读取笔记…' : search ? '没有找到匹配的笔记' : trash ? '回收站是空的' : '灵感、清单、随手记，都可以写在这里。' }}</p>
        <template v-else-if="items.length">
          <section v-for="group in groups" :key="group.key" :data-note-group="group.key">
            <h2 class="notes-group-heading" :aria-label="`${group.label}，${pageCount > 1 ? '本页' : ''}${group.items.length} 篇`">
              <Pin v-if="group.key === 'pinned'" :size="14" aria-hidden="true" />
              <Trash2 v-if="group.key === 'trash'" :size="14" aria-hidden="true" />
              {{ group.label }}<span>{{ pageCount > 1 ? '本页 ' : '' }}{{ group.items.length }}</span>
            </h2>
            <button v-for="item in group.items" :key="item.id" type="button" class="notes-list-item"
              :aria-current="active?.id === item.id ? 'true' : undefined" :disabled="switching || actionBusy" @click="openNote(item.id)">
              <strong>
                <component :is="item.noteType === 'spreadsheet' ? Table2 : FileText" :size="16"
                  :aria-label="item.noteType === 'spreadsheet' ? '表格笔记' : '文字笔记'" />
                <span :title="displayTitle(item)">{{ displayTitle(item) }}</span>
                <time :datetime="item.updatedAt" :title="dateLabel(item.updatedAt)">{{ shortDate(item.updatedAt) }}</time>
              </strong>
              <p>{{ item.excerpt || '还没有内容' }}</p>
            </button>
          </section>
        </template>
      </div>
      <footer v-if="pageCount > 1" class="notes-pagination mobile-swipe-surface" v-bind="pageSwipe.bindings" :style="pageSwipe.style.value"><button type="button" :disabled="page <= 1 || loading || switching || actionBusy" @click="changeNotesPage(-1)">上一页</button><span>{{ page }} / {{ pageCount }}</span><button type="button" :disabled="page >= pageCount || loading || switching || actionBusy" @click="changeNotesPage(1)">下一页</button></footer>
    </aside>
    <main v-if="active" class="notes-main" :aria-busy="switching || actionBusy">
      <header class="notes-document-header mobile-swipe-surface" v-bind="editorSwipe.bindings" :style="editorSwipe.style.value">
        <button type="button" class="notes-back" aria-label="返回笔记列表" @click="backToList"><ArrowLeft :size="20" /></button>
        <input ref="titleRef" v-model="active.title" maxlength="120" :readonly="!!active.deletedAt || switching || actionBusy" aria-label="笔记名称" placeholder="未命名笔记" @input="changed" @compositionstart="session?.setComposing(true)" @compositionend="session?.setComposing(false)" />
        <button v-if="!active.deletedAt" type="button" title="置顶笔记" aria-label="置顶笔记" :aria-pressed="active.isPinned" :disabled="actionBusy || switching" @click="active.isPinned = !active.isPinned; changed()"><Pin :size="17" /></button>
        <button class="notes-more-actions" type="button" aria-label="笔记操作" aria-haspopup="dialog" :aria-expanded="actionMenuOpen" @click="actionMenuOpen = true"><Ellipsis :size="20" /></button>
        <component :is="actionMenuOpen ? NoteDialog : 'div'" class="notes-document-actions" heading="笔记操作"
          @close="actionMenuOpen = false" @click="actionMenuOpen = false">
          <button v-if="!active.deletedAt" type="button" aria-label="立即保存" title="保存（Ctrl/Cmd+S）" :disabled="active.saving || active.conflict || actionBusy || switching" @click="saveNow"><Save :size="16" /><span class="notes-action-label">保存笔记</span></button>
          <button type="button" :title="activeIsSheet ? '导出表格文本（TSV，保留公式）' : '导出纯文本'" :aria-label="activeIsSheet ? '导出表格文本' : '导出纯文本'" @click="exportNote"><Download :size="16" /><span class="notes-action-label">{{ activeIsSheet ? '导出表格文本' : '导出纯文本' }}</span></button>
          <button v-if="active.deletedAt" type="button" title="恢复笔记" aria-label="恢复笔记" :disabled="actionBusy || switching" @click="changeRecord('restore')"><Undo2 :size="16" /><span>恢复</span></button>
          <button type="button" :class="{ 'notes-danger-action': active.deletedAt }" :title="active.deletedAt ? '永久删除' : '移入回收站'" :aria-label="active.deletedAt ? '永久删除' : '移入回收站'" :disabled="actionBusy || switching || !active.revision" @click="changeRecord(active.deletedAt ? 'purge' : 'delete')"><Trash2 :size="16" /><span :class="{ 'notes-action-label': !active.deletedAt }">{{ active.deletedAt ? '永久删除' : '移入回收站' }}</span></button>
        </component>
      </header>
      <div class="notes-document-meta mobile-swipe-surface" v-bind="editorSwipe.bindings" title="向右滑动返回笔记列表">
        <span class="notes-save-state" role="status" :title="statusText">
          <button v-if="saveIssue" type="button" class="warning" aria-haspopup="dialog" @click="issueOpen = true">
            <AlertCircle :size="14" />{{ statusText }} · 处理
          </button>
          <template v-else>
            <Loader2 v-if="active.saving" :size="13" class="spinning" />
            <Check v-else-if="!active.dirty && active.revision && !active.deletedAt" :size="14" />{{ statusText }}
          </template>
        </span>
        <span class="notes-word-count" :class="{ warning: wordCount > 100000 }" :title="activeIsSheet ? '最多 300 行、30 列，文字和公式合计最多 10 万字符' : '正文最多 10 万字符'">{{ activeIsSheet ? `${filledCells.toLocaleString()} 个单元格` : `${wordCount.toLocaleString()} 字` }}</span>
      </div>
      <NoteDialog v-if="issueOpen && saveIssue" class="notes-notice" heading="处理本机草稿" @close="issueOpen = false">
        <p>{{ saveIssue }}</p>
        <template v-if="active.conflict"><button type="button" :disabled="switching || actionBusy" @click="newNote(true)">另存副本</button><button type="button" :disabled="switching || actionBusy" @click="serverVersion">加载服务器版本</button></template>
        <button v-else type="button" :disabled="active.saving || switching || actionBusy" @click="saveNow">重试保存</button>
        <button v-if="active.dirty" type="button" :disabled="active.saving || switching || actionBusy" @click="discardDraft">丢弃本机草稿</button>
      </NoteDialog>
      <SpreadsheetNoteEditor v-if="activeIsSheet" ref="sheetEditorRef" :key="editorKey" :content="active.content" :readonly="!!active.deletedAt" :disabled="switching || actionBusy" :reported-error="active.error" @change="contentChanged" @composition="session?.setComposing($event)" />
      <NoteEditor v-else :key="editorKey" :content="active.content" :readonly="!!active.deletedAt" :disabled="switching || actionBusy" @change="contentChanged" @composition="session?.setComposing($event)" />
    </main>
    <main v-else class="notes-welcome">
      <component :is="trash ? Trash2 : NotebookPen" :size="38" stroke-width="1.3" />
      <h2>{{ trash ? '回收站' : '记下此刻的想法' }}</h2>
      <p>{{ trash ? '已删除的笔记保存在这里，可选择恢复或永久删除。' : '打开一篇笔记，或者从空白开始。' }}</p>
      <button v-if="trash" type="button" class="notes-primary" :disabled="switching" @click="selectFolder(false)">返回全部笔记</button>
      <div v-else class="notes-welcome-actions">
        <button type="button" class="notes-primary" :disabled="switching" @click="newNote()"><Plus :size="17" />文字笔记</button>
        <button type="button" :disabled="switching" @click="newNote(false, 'spreadsheet')"><Table2 :size="17" />表格笔记</button>
      </div>
    </main>

    <NoteDialog v-if="createSheetOpen" class="notes-choices" heading="新建笔记" @close="createSheetOpen = false">
      <button type="button" @click="handleCreateOption('document')">
        <FileText :size="20" /><span>文字笔记<small>标题、列表和富文本排版</small></span>
      </button>
      <button type="button" @click="handleCreateOption('spreadsheet')">
        <Table2 :size="20" /><span>表格笔记<small>多列数据、公式和计算</small></span>
      </button>
    </NoteDialog>
    <NoteDialog v-if="draftSheetOpen" class="notes-choices" heading="本机待同步草稿" @close="draftSheetOpen = false">
      <p v-if="!localDrafts.length">草稿已同步</p>
      <button v-for="draft in localDrafts" :key="draft.draftKey" type="button" :disabled="switching || actionBusy"
        @click="draftSheetOpen = false; openNote(draft.id, true, draft.draftKey)">
        <component :is="isSpreadsheet(draft.content) ? Table2 : FileText" :size="18" />
        <span>{{ displayTitle(draft) }}<small>{{ dateLabel(draft.draftAt) }}</small></span>
      </button>
    </NoteDialog>
  </section>
</template>

<style scoped>
.notes-workspace {
  --note-surface: #f7fbff;
  --note-bg: #edf5ff;
  --note-text: #182932;
  --note-muted: #526579;
  --note-border: #d5e2ed;
  --note-soft: #ddf3ef;
  --note-accent: #076b63;
  --note-warning: #8c511d;
  --note-warm: #fbf1e3;
  --note-primary-text: #fff;
  --note-primary-hover: #055b55;
  --note-ink-red: #c32424;
  --note-ink-blue: #205ac9;
  --note-ink-teal: #08796f;
  --note-ink-purple: #8530ce;
  color-scheme: light;
  display: grid;
  grid-template-columns: clamp(280px, 24vw, 360px) minmax(0, 1fr);
  height: 100%;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--note-border);
  border-radius: 10px;
  color: var(--note-text);
  background: var(--note-surface);
}
:global(html.dark .notes-workspace) {
  --note-surface: #19232e;
  --note-bg: #121c27;
  --note-text: #edf2f7;
  --note-muted: #a5b5c2;
  --note-border: #30404c;
  --note-soft: #183e3c;
  --note-accent: #78e5cf;
  --note-warning: #ffcf96;
  --note-warm: #473629;
  --note-primary-text: #073b37;
  --note-primary-hover: #99f6e4;
  --note-ink-red: #fca5a5;
  --note-ink-blue: #93c5fd;
  --note-ink-teal: #5eead4;
  --note-ink-purple: #d8b4fe;
  color-scheme: dark;
}
.notes-workspace button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  min-width: 36px;
  padding: 6px 8px;
  border: 0;
  border-radius: 8px;
  color: inherit;
  background: transparent;
  cursor: pointer;
  font-size: 14px;
  transition: background-color .16s, color .16s;
}
.notes-workspace button:disabled { cursor: default; opacity: .55; }
.notes-workspace button:is(:hover:enabled, [aria-pressed="true"]) { background: var(--note-soft); color: var(--note-accent); }
.notes-workspace :focus-visible { outline: 2px solid var(--note-accent); outline-offset: -2px; }
.notes-workspace .notes-primary {
  padding-inline: 14px;
  background: var(--note-accent);
  color: var(--note-primary-text);
  font-weight: 600;
}
.notes-workspace .notes-primary:hover:enabled { background: var(--note-primary-hover); color: var(--note-primary-text); }
.notes-workspace input::placeholder { color: var(--note-muted); opacity: 1; }
.notes-sidebar, .notes-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.notes-sidebar { background: var(--note-bg); border-right: 1px solid var(--note-border); }
.notes-heading, .notes-list-tools, .notes-document-header, .notes-document-meta, .notes-pagination {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}
.notes-heading { padding: 14px 14px 10px; justify-content: space-between; }
.notes-heading > div { display: flex; align-items: center; gap: 7px; color: var(--note-accent); }
.notes-heading h1 { margin: 0; font-size: 20px; font-weight: 650; color: var(--note-text); }
.notes-total, .notes-word-count, .notes-list-item time, .notes-pagination {
  color: var(--note-muted);
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.notes-search {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  margin: 0 14px;
  padding: 0 10px;
  border: 1px solid var(--note-border);
  border-radius: 8px;
  background: var(--note-surface);
  color: var(--note-muted);
}
.notes-search input { min-width: 0; width: 100%; height: 38px; border: 0; background: transparent; outline: none; color: var(--note-text); font-size: 14px; }
.notes-search:focus-within { outline: 2px solid var(--note-accent); }
.notes-list-tools { padding: 8px 10px 10px 14px; gap: 3px; color: var(--note-muted); }
.notes-folder-switch { display: flex; padding: 2px; border: 1px solid var(--note-border); border-radius: 9px; background: var(--note-surface); }
.notes-folder-switch button { min-height: 32px; padding-inline: 9px; white-space: nowrap; }
.notes-folder-switch button[aria-pressed="true"] { font-weight: 600; }
.notes-folder-switch .notes-trash-tab[aria-pressed="true"] { color: var(--note-warning); background: var(--note-warm); }
.notes-workspace .notes-drafts-trigger { gap: 4px; padding-inline: 5px; margin-left: auto; white-space: nowrap; font-size: 13px; font-variant-numeric: tabular-nums; }
.notes-drafts-trigger:disabled { opacity: 1; }
.notes-drafts-trigger:enabled { color: var(--note-warning); }
.notes-list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-gutter: stable; }
.notes-group-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 6px 16px;
  margin: 0;
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
  color: var(--note-accent);
  background: var(--note-soft);
}
.notes-group-heading span { margin-left: auto; font-variant-numeric: tabular-nums; }
[data-note-group="pinned"] .notes-group-heading { color: var(--note-warning); background: var(--note-warm); }
[data-note-group="trash"] .notes-group-heading { color: var(--note-muted); background: var(--note-border); }
.notes-workspace .notes-list-item {
  display: block;
  width: 100%;
  padding: 10px 16px;
  text-align: left;
  border-bottom: 1px solid var(--note-border);
  border-radius: 0;
}
.notes-workspace .notes-list-item:is(:hover:enabled, [aria-current]) { background: var(--note-surface); color: var(--note-text); }
.notes-workspace .notes-list-item[aria-current] { box-shadow: inset 3px 0 var(--note-accent); }
.notes-list-item strong { display: flex; align-items: center; gap: 6px; font-size: 15px; font-weight: 600; line-height: 22px; }
.notes-list-item strong svg { flex: none; color: var(--note-accent); }
.notes-list-item strong span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.notes-list-item time { margin-left: auto; }
.notes-list-item p {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  margin: 4px 0 0;
  color: var(--note-muted);
  font-size: 14px;
  line-height: 1.5;
}
.notes-empty { padding: 28px 16px; text-align: center; color: var(--note-muted); font-size: 14px; }
.notes-pagination { justify-content: space-between; border-top: 1px solid var(--note-border); padding: 6px 12px; }
.notes-document-header { gap: 4px; padding: 14px 16px 0 24px; }
.notes-document-header input {
  flex: 1;
  min-width: 0;
  padding: 4px 0;
  font-size: 22px;
  font-weight: 650;
  color: var(--note-text);
  background: transparent;
  border: 0;
}
.notes-document-header > button { flex: none; }
.notes-document-meta { height: 34px; padding: 0 20px 4px 24px; border-bottom: 1px solid var(--note-border); color: var(--note-muted); font-size: 12px; }
.notes-save-state { display: flex; align-items: center; gap: 4px; flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; }
.notes-save-state > svg { color: var(--note-accent); }
.notes-workspace .notes-save-state button { min-height: 28px; padding: 0; font: inherit; }
.notes-save-state .warning, .notes-word-count.warning, .notes-document-actions .notes-danger-action { color: var(--note-warning); }
.notes-workspace .notes-back, .notes-workspace .notes-more-actions, div.notes-document-actions .notes-action-label { display: none; }
div.notes-document-actions { display: flex; flex: none; }
dialog.notes-document-actions > button, .notes-choices > button {
  width: 100%;
  min-height: 46px;
  justify-content: flex-start;
  text-align: left;
  gap: 12px;
}
.notes-choices > button { padding: 12px; background: var(--note-bg); }
.notes-choices > button + button { margin-top: 8px; }
.notes-choices svg { flex: none; color: var(--note-accent); }
.notes-choices span { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.notes-choices small { display: block; color: var(--note-muted); font-size: 13px; font-weight: 400; }
.notes-notice p { margin: 0 0 14px; color: var(--note-warning); font-size: 14px; line-height: 1.65; overflow-wrap: anywhere; }
.notes-notice > button { background: var(--note-soft); color: var(--note-accent); margin: 3px; }
.notes-welcome { display: flex; align-items: center; justify-content: center; flex-direction: column; color: var(--note-muted); padding: 20px; text-align: center; overflow-y: auto; }
.notes-welcome > svg { color: var(--note-accent); }
.notes-welcome h2 { margin: 16px 0 6px; font-size: 22px; font-weight: 600; color: var(--note-text); }
.notes-welcome p { margin: 0 0 24px; font-size: 14px; }
.notes-welcome-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
.notes-welcome-actions > button:not(.notes-primary) { border: 1px solid var(--note-border); padding-inline: 14px; color: var(--note-accent); }
.spinning { animation: note-spin 1s linear infinite; }
@keyframes note-spin { to { transform: rotate(360deg); } }
@media (max-width: 1000px) {
  .notes-workspace { display: flex; border-radius: 0; border: 0; padding-inline: env(safe-area-inset-left) env(safe-area-inset-right); }
  .notes-workspace button { min-height: 44px; min-width: 44px; }
  .notes-sidebar { width: 100%; border: 0; padding-bottom: env(safe-area-inset-bottom); }
  .notes-main, .notes-welcome, div.notes-document-actions, .is-editing .notes-sidebar { display: none; }
  .is-editing .notes-main { display: flex; width: 100%; padding-bottom: env(safe-area-inset-bottom); }
  .notes-heading { padding: 6px 14px; }
  .notes-heading h1 { font-size: 18px; }
  .notes-search input { height: 42px; font-size: 16px; }
  .notes-list-tools { padding-block: 4px 6px; }
  .notes-list { scrollbar-gutter: auto; }
  .notes-list-item strong { font-size: 16px; line-height: 24px; }
  .notes-document-header { padding: 4px 8px 0; }
  .notes-workspace .notes-back, .notes-workspace .notes-more-actions { display: inline-flex; }
  .notes-document-header input { font-size: 18px; }
  .notes-document-meta { padding-inline: 14px; }
  .notes-sidebar, .notes-main { animation: notes-pane-in 200ms ease both; }
  .notes-list { --notes-enter-x: 14px; animation: notes-list-in 200ms ease both; }
  .notes-list.is-slide-back { --notes-enter-x: -14px; }
  .mobile-swipe-surface { touch-action: pan-y pinch-zoom; }
}
@media (max-height: 500px) and (max-width: 1000px) and (orientation: landscape) {
  .notes-sidebar { display: grid; grid-template-columns: auto 1fr; grid-template-rows: auto auto minmax(0, 1fr) auto; }
  .is-editing .notes-sidebar { display: none; }
  .notes-search { margin-block: 6px; }
  .notes-list-tools, .notes-list, .notes-pagination { grid-column: 1 / -1; }
  .notes-list-tools { padding-block: 0 4px; }
}

@keyframes notes-pane-in { from { opacity: .6; transform: translate3d(10px,0,0); } to { opacity: 1; transform: none; } }
@keyframes notes-list-in { from { opacity: .6; transform: translate3d(var(--notes-enter-x,14px),0,0); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .notes-sidebar, .notes-main, .notes-list { animation: none; } .mobile-swipe-surface { transition: none !important; } }
</style>
