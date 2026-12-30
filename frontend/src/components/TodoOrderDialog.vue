<script setup>
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { ArrowDown, ArrowUp, GripVertical, X } from "@lucide/vue";

const emit = defineEmits(["refresh"]);
const dialog = ref(null), notice = ref(null), list = ref(null);
const draft = ref(null), busy = ref(false), error = ref(null);
const dragging = ref(null);
let trigger, drag, frame;
const changed = computed(() => draft.value?.rows.some((row, i) => row.id !== draft.value.original[i]));

async function open(rows, { title, date, shared, onSave }, origin) {
  if (draft.value || rows.length < 2) return;
  trigger = origin || document.activeElement;
  draft.value = {
    title, date, shared, onSave,
    rows: rows.map(row => ({ id: String(row.id), text: row.content, done: row.completed })),
    original: rows.map(row => String(row.id))
  };
  await nextTick();
  if (!draft.value) return;
  dialog.value.showModal();
  list.value.scrollTop = 0;
}

function close() {
  finishDrag();
  notice.value?.close();
  dialog.value?.close();
  draft.value = error.value = null;
  busy.value = false;
  if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  trigger = null;
}

function move(from, to) {
  const rows = draft.value.rows;
  if (from === to || to < 0 || to >= rows.length) return;
  rows.splice(to, 0, rows.splice(from, 1)[0]);
}

async function step(index, delta, event) {
  if (busy.value || drag) return;
  const control = event.currentTarget;
  const to = index + delta;
  move(index, to);
  await nextTick();
  const row = list.value?.children[to];
  if (!row) return;
  (control.disabled ? row.querySelector(".grip") : control).focus({ preventScroll: true });
  row.scrollIntoView?.({ block: "nearest" });
}

// 只在手柄上接管指针。滚动和拖动限制在弹窗内，长列表靠近边缘会自动滚动。
function startDrag(event, index) {
  if (!event.isPrimary || event.button !== 0 || busy.value || drag) return;
  const rect = list.value.children[index].getBoundingClientRect();
  list.value.setPointerCapture(event.pointerId);
  dragging.value = draft.value.rows[index].id;
  drag = { index, start: index, pointer: event.pointerId, y: event.clientY, offset: event.clientY - rect.top };
  frame = requestAnimationFrame(trackDrag);
}

function trackDrag() {
  if (!drag) return;
  const box = list.value;
  const { top, bottom } = box.getBoundingClientRect();
  const { index, y, offset } = drag;
  const edge = Math.min(36, box.clientHeight / 4);
  if (y < top + edge) box.scrollTop -= Math.min(12, (top + edge - y) / 3);
  if (y > bottom - edge) box.scrollTop += Math.min(12, (y - bottom + edge) / 3);
  const row = box.children[index];
  const draggedTop = y - offset;
  const above = row.previousElementSibling, below = row.nextElementSibling;
  let target = index;
  if (above && draggedTop < above.getBoundingClientRect().top + above.offsetHeight / 2) target--;
  else if (below && draggedTop + row.offsetHeight > below.getBoundingClientRect().top + below.offsetHeight / 2) target++;
  if (target !== index) {
    drag.index = target;
    move(index, target);
  }
  nextTick(() => {
    if (!drag) return;
    row.style.transform = "translateY(" + (y - offset - (box.getBoundingClientRect().top + row.offsetTop - box.scrollTop)) + "px)";
  });
  frame = requestAnimationFrame(trackDrag);
}

function pointerMove(event) {
  if (drag?.pointer === event.pointerId) drag.y = event.clientY;
}

function finishDrag(event) {
  if (!drag || (event && drag.pointer !== event.pointerId)) return;
  cancelAnimationFrame(frame);
  const box = list.value;
  box.querySelector(".dragging")?.style.removeProperty("transform");
  if (event?.type === "pointercancel") move(drag.index, drag.start);
  const pointer = drag.pointer;
  dragging.value = drag = null;
  if (box.hasPointerCapture(pointer)) box.releasePointerCapture(pointer);
}

async function submit() {
  if (!changed.value || busy.value || drag) return;
  const current = draft.value;
  busy.value = true;
  try {
    await current.onSave(current.rows.map(row => row.id), current.original);
    if (draft.value === current) close();
  } catch (err) {
    if (draft.value !== current) return;
    error.value = { message: err.message || "排序保存失败，请重试。", stale: err.status === 409 };
    await nextTick();
    if (draft.value === current) notice.value.showModal();
  } finally {
    if (draft.value === current) busy.value = false;
  }
}

function dismissError() {
  notice.value.close();
  if (error.value?.stale) {
    close();
    emit("refresh");
  }
}
onBeforeUnmount(() => { if (draft.value) close(); });
defineExpose({ open, close });
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="todo-order" aria-labelledby="todo-order-title" aria-describedby="todo-order-help"
      @keydown.stop @cancel.prevent="!busy && close()">
      <div v-if="draft" class="order-panel">
        <header>
          <h2 id="todo-order-title">{{ draft.title }}<span v-if="draft.date">{{ draft.date }}</span></h2>
          <button type="button" aria-label="关闭排序" :disabled="busy" @click="close"><X :size="19" /></button>
        </header>
        <p id="todo-order-help">拖动手柄或点箭头调整。{{ draft.shared ? '顺序对共同清单成员生效。' : '手表刷新后同步显示。' }}</p>
        <ol ref="list" @pointermove="pointerMove" @pointerup="finishDrag" @pointercancel="finishDrag"
          @lostpointercapture="finishDrag">
          <li v-for="(row,i) in draft.rows" :key="row.id" :class="{ dragging: dragging === row.id }">
            <button type="button" class="grip" :aria-label="'移动 ' + row.text" :disabled="busy"
              @pointerdown.prevent="startDrag($event,i)" @keydown.up.prevent="step(i,-1,$event)" @keydown.down.prevent="step(i,1,$event)">
              <GripVertical :size="18" />
            </button>
            <span class="order-text" :class="{ done: row.done }">{{ row.text }}</span>
            <button type="button" :aria-label="'上移 ' + row.text" :disabled="busy || i === 0" @click="step(i,-1,$event)">
              <ArrowUp :size="17" />
            </button>
            <button type="button" :aria-label="'下移 ' + row.text" :disabled="busy || i === draft.rows.length - 1" @click="step(i,1,$event)">
              <ArrowDown :size="17" />
            </button>
          </li>
        </ol>
        <footer>
          <button type="button" :disabled="busy" @click="close">取消</button>
          <button type="button" class="primary" :disabled="busy || !changed || !!dragging" @click="submit">
            {{ busy ? '保存中…' : '保存顺序' }}
          </button>
        </footer>
      </div>
    </dialog>
    <dialog ref="notice" aria-label="排序保存失败" class="todo-order error" @keydown.stop @cancel.prevent="dismissError">
      <p role="alert">{{ error?.message }}</p>
      <footer><button type="button" class="primary" @click="dismissError">{{ error?.stale ? '刷新清单' : '知道了' }}</button></footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.todo-order {
  --bg:#fff; --ink:#182932; --muted:#52637a; --line:#e1e8ee; --raised:#f1f5f9; --accent:#076b63; --on:white;
  position:fixed; inset:0; margin:auto; width:min(480px, calc(100vw - 24px)); max-width:none;
  max-height:calc(100dvh - 24px); border:0; padding:0; border-radius:18px; overflow:auto;
  color:var(--ink); background:var(--bg); box-shadow:0 16px 65px #0003; overscroll-behavior:contain;
}
:global(html.dark .todo-order) {
  --bg:#19232e; --ink:#edf2f7; --muted:#b4c4d8; --line:#35414c; --raised:#263544; --accent:#78e5cf; --on:#073b37;
}
.todo-order::backdrop { background:#0f172a73; }
.order-panel { display:flex; flex-direction:column; max-height:min(720px,calc(100dvh - 24px)); }
header, footer, li, button { display:flex; align-items:center; }
header { justify-content:space-between; padding:8px 6px 0 18px; }
h2 { font-size:17px; font-weight:600; }
h2 span { font-weight:400; color:var(--muted); font-size:13px; margin-left:10px; }
p { font-size:13px; line-height:1.55; color:var(--muted); margin:0 18px 12px; overflow-wrap:anywhere; }
header, footer, p { flex:none; }
ol { position:relative; margin:0; padding:0 6px; list-style:none; overflow-y:auto; overscroll-behavior:contain; overflow-anchor:none; scrollbar-width:thin; box-shadow:inset 0 1px var(--line); }
li { min-height:50px; border-bottom:1px solid var(--line); background:var(--bg); }
li.dragging { position:relative; z-index:1; color:var(--accent); background:var(--raised); border-radius:10px; box-shadow:0 4px 14px #0002; }
.order-text { flex:1; min-width:0; padding:10px 4px 10px 0; font-size:15px; line-height:1.45; overflow-wrap:anywhere; white-space:pre-wrap; }
.done { text-decoration:line-through; color:var(--muted); }
button { flex:none; min-width:44px; min-height:44px; justify-content:center; border:0; color:var(--muted); background:none; cursor:pointer; border-radius:9px; }
button:disabled { opacity:.36; cursor:default; }
button:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
.grip { touch-action:none; user-select:none; cursor:grab; }
.dragging .grip { cursor:grabbing; }
@media (hover:hover) { li button:hover:enabled, header button:hover:enabled { background:var(--raised); color:var(--accent); } }
footer { border-top:1px solid var(--line); gap:10px; justify-content:flex-end; padding:12px 16px; }
footer button { color:var(--ink); background:var(--raised); font-size:14px; padding:0 16px; font-weight:600; }
footer .primary { min-width:100px; color:var(--on); background:var(--accent); }
.error { width:min(380px,calc(100vw - 24px)); }
.error p { color:var(--ink); font-size:15px; margin:20px 18px; }
</style>
