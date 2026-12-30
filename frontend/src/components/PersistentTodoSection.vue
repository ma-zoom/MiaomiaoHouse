<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { ArrowUpDown, Pin, Plus, RefreshCw, Trash2, X } from "@lucide/vue";
import { todoRequestId } from "../utils/todoBridge.js";

const props = defineProps({
  list: { type: Object, required: true },
  save: { type: Function, required: true },
  compact: Boolean,
  toolbar: Object
});
defineEmits(["retry", "order"]);
const dialog = ref(null), notice = ref(null), field = ref(null), add = ref(null);
const draft = ref(null), busy = ref(false), error = ref("");
let trigger = null;

async function open(event, item = null) {
  if (busy.value || props.list.status !== "ready") return;
  trigger = event.currentTarget;
  draft.value = { workspaceId: props.list.workspaceId, item, content: "", requestId: todoRequestId() };
  await nextTick();
  if (!draft.value) return;
  dialog.value.showModal();
  field.value?.focus({ preventScroll: true });
}

function close() {
  notice.value?.close();
  dialog.value?.close();
  draft.value = null;
  busy.value = false;
  error.value = "";
  const target = trigger?.isConnected ? trigger : add.value;
  target?.focus({ preventScroll: true });
  trigger = null;
}

async function submit() {
  const form = draft.value;
  if (!form || busy.value || (!form.item && !form.content.trim())) return;
  busy.value = true;
  try {
    await props.save(form);
    if (form === draft.value) close();
  } catch (err) {
    if (form !== draft.value) return;
    error.value = err.message || "操作失败，请重试。";
    notice.value.showModal();
  } finally {
    if (form === draft.value) busy.value = false;
  }
}

watch(() => props.list.workspaceId, () => { if (draft.value) close(); }, { flush: "sync" });
onBeforeUnmount(() => { if (draft.value) close(); });
</script>

<template>
  <section class="persistent-section" :class="{ compact, standalone: toolbar }" aria-label="长期待办">
    <Teleport :to="toolbar || 'body'" :disabled="!toolbar">
      <header data-task-group="persistent" :class="{ 'persistent-tools': toolbar }">
        <h3 v-if="!toolbar"><Pin :size="15" aria-hidden="true" />长期待办<span>{{ list.items.length }}</span></h3>
        <button v-if="list.items.length > 1" type="button" aria-label="调整长期待办顺序" aria-haspopup="dialog"
          :disabled="list.status !== 'ready'" @click="$emit('order', $event.currentTarget)">
          <ArrowUpDown :size="15" aria-hidden="true" />排序
        </button>
        <button v-if="list.status === 'error'" type="button" aria-label="重新读取长期待办" @click="$emit('retry')">
          <RefreshCw :size="15" />重试
        </button>
        <button v-else ref="add" type="button" aria-label="新增长期待办" aria-haspopup="dialog"
          :disabled="list.status !== 'ready'" @click="open($event)"><Plus :size="17" />新增</button>
      </header>
    </Teleport>
    <ul v-if="list.items.length">
      <li v-for="item in list.items" :key="item.id">
        <span class="bullet" aria-hidden="true"></span>
        <span class="text">{{ item.content }}</span>
        <button type="button" :aria-label="'删除长期待办 ' + item.content" title="删除长期待办"
          :disabled="list.status !== 'ready'" aria-haspopup="dialog" @click="open($event, item)">
          <Trash2 :size="16" />
        </button>
      </li>
    </ul>
    <div v-else-if="toolbar && list.status === 'ready'" class="persistent-empty">
      <Pin :size="24" aria-hidden="true" />
      <strong>还没有长期待办</strong>
      <span>点击右上角的「新增」，添加需要长期保留的事项。</span>
    </div>
  </section>

  <Teleport to="body">
    <dialog ref="dialog" class="persistent-dialog" :aria-label="draft?.item ? '删除长期待办' : '新增长期待办'"
      @cancel.prevent="!busy && close()" @keydown.stop>
      <form v-if="draft" @submit.prevent="submit">
        <header>
          <h2>{{ draft.item ? '删除长期待办' : '新增长期待办' }}</h2>
          <button type="button" class="close" aria-label="关闭" :disabled="busy" @click="close"><X :size="19" /></button>
        </header>
        <template v-if="draft.item">
          <p>{{ list.shared ? '删除后，所有成员都将看不到这条长期待办。' : '删除后，这条长期待办将从所有日期的清单中移除。' }}</p>
          <div class="excerpt">{{ draft.item.content }}</div>
        </template>
        <template v-else>
          <p>{{ list.shared ? '共同清单的所有成员都可以查看和删除。' : '切换日期时仍会显示，直到手动删除。' }}</p>
          <textarea ref="field" v-model="draft.content" rows="3" maxlength="500" aria-label="长期待办内容"
            placeholder="输入需要长期保留的事项" :disabled="busy" @input="draft.requestId = todoRequestId()"
            @keydown.ctrl.enter.prevent="submit" @keydown.meta.enter.prevent="submit"></textarea>
        </template>
        <footer>
          <button type="button" :disabled="busy" @click="close">取消</button>
          <button type="submit" :class="draft.item ? 'danger' : 'primary'" :aria-busy="busy"
            :disabled="busy || (!draft.item && !draft.content.trim())">
            {{ draft.item ? (busy ? '删除中…' : '确认删除') : (busy ? '添加中…' : '添加') }}
          </button>
        </footer>
      </form>
    </dialog>
    <dialog ref="notice" class="persistent-dialog" aria-label="操作失败" @keydown.stop>
      <p role="alert">{{ error }}</p>
      <footer><button class="primary" type="button" @click="notice.close()">知道了</button></footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.persistent-section {
  min-width:0; background:var(--td-surface); color:var(--td-text); font-size:14px;
}
.persistent-section.compact {
  display:flex; flex-direction:column; flex:0 0 auto; max-height:clamp(88px, 21dvh, 200px);
  border-radius:10px; overflow:hidden;
}
.persistent-section.standalone {
  display:flex; flex-direction:column; min-height:0; margin:0 12px; border-radius:14px; overflow:hidden;
}
.persistent-tools { display:flex; align-items:center; gap:6px; color:var(--td-text-2); }
.persistent-tools button { min-height:44px; min-width:44px; border:1px solid var(--td-line-strong); border-radius:22px; }
.persistent-tools button:last-child { color:var(--td-carried); background:var(--td-carried-bg); border-color:transparent; }
.persistent-empty {
  display:flex; flex-direction:column; align-items:center; gap:7px; padding:32px 16px;
  color:var(--td-text-2); font-size:13px; text-align:center; overflow:auto;
}
.persistent-empty svg { flex:none; color:var(--td-carried); }
.persistent-empty strong { color:var(--td-text); font-size:15px; font-weight:600; }
.persistent-section header, h3, li, button, .persistent-dialog header, footer {
  display:flex; align-items:center; gap:7px;
}
.persistent-section header {
  flex:none; gap:2px; min-height:34px; padding:0 10px 0 18px;
  color:var(--td-carried); background:var(--td-carried-bg);
}
h3 { margin-right:auto; gap:5px; font-weight:600; font-size:14px; line-height:20px; }
h3 span { font-variant-numeric:tabular-nums; margin-left:2px; }
button {
  flex:none; min-width:36px; min-height:34px; justify-content:center; padding:0 8px; gap:3px;
  border:0; border-radius:8px; color:inherit; background:transparent; font:inherit; cursor:pointer;
}
header button { padding-inline:6px; font-size:13px; font-weight:600; }
button:disabled { opacity:.55; cursor:default; }
button:focus-visible, textarea:focus-visible { outline:2px solid var(--td-accent,#0f766e); outline-offset:-2px; }
ul { list-style:none; padding:0; margin:0; }
.compact ul, .standalone ul { overflow-y:auto; overflow-anchor:none; overscroll-behavior:contain; scrollbar-width:thin; }
li { padding:0 12px 0 19px; min-height:44px; gap:13px; }
li + li { border-top:1px solid var(--td-line); }
.bullet { width:6px; height:6px; border-radius:50%; background:var(--td-carried); flex:none; }
.text { flex:1; min-width:0; padding:9px 0; line-height:1.5; overflow-wrap:anywhere; white-space:pre-wrap; }
li button { color:var(--td-text-2); }
@media (hover:hover) {
  .persistent-section button:hover { background:var(--td-raised); }
  li button:hover { color:var(--td-danger,#bd3425); }
}
@media (max-width:820px), (hover:none) {
  .persistent-section { font-size:15px; }
  .persistent-section.compact { margin:0 12px 8px; }
  .persistent-section header { padding:0 6px 0 16px; }
  .persistent-section button { min-height:44px; min-width:44px; }
  li { padding-inline:20px 6px; }
}
.persistent-dialog {
  --bg:#fff; --ink:#182932; --muted:#52637a; --raised:#f1f5f9; --accent:#076b63; --on-accent:white;
  position:fixed; inset:0; margin:auto; width:min(402px, calc(100vw - 24px)); max-width:none;
  max-height:calc(100dvh - 24px); padding:18px 20px 20px; border:0; border-radius:18px;
  background:var(--bg); color:var(--ink); box-shadow:0 16px 65px #0003; overscroll-behavior:contain;
}
:global(html.dark .persistent-dialog) {
  --bg:#19232e; --ink:#edf2f7; --muted:#b4c4d8; --raised:#263544; --accent:#78e5cf; --on-accent:#073b37;
}
.persistent-dialog::backdrop { background:#0f172a73; }
.persistent-dialog header { justify-content:space-between; margin:-8px -10px 4px 0; }
h2 { font-size:17px; font-weight:600; }
p { margin:0; font-size:14px; line-height:1.6; color:var(--muted); overflow-wrap:anywhere; }
.excerpt, textarea {
  display:block; width:100%; padding:10px 12px; margin:14px 0 0; border-radius:10px; border:0;
  font-size:16px; line-height:1.55; color:var(--ink); background:var(--raised); white-space:pre-wrap; overflow-wrap:anywhere;
}
textarea { resize:none; }
.excerpt { max-height:32dvh; overflow:auto; }
footer { justify-content:flex-end; margin-top:16px; gap:10px; }
.persistent-dialog button { min-height:44px; min-width:44px; font-weight:600; }
footer button { background:var(--raised); padding:0 16px; font-size:14px; }
footer .primary { min-width:100px; background:var(--accent); color:var(--on-accent); }
footer .danger { min-width:100px; background:#b42318; color:white; }
</style>
