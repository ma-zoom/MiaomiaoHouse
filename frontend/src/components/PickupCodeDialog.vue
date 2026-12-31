<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { Package, X } from "@lucide/vue";
import { normalizePickupCode, pickupBatchLimit, pickupNameLimit, previewPickups, validPickupCode } from "../../../shared/pickupCodes.mjs";
import { todoRequestId } from "../utils/todoBridge.js";

const props = defineProps({ list: { type: Object, required: true }, save: { type: Function, required: true } });
const emit = defineEmits(["imported"]);
const dialog = ref(null), notice = ref(null), message = ref(""), field = ref(null);
const draft = ref(null), busy = ref(false), confirmSkip = ref(false);
const selected = computed(() => draft.value?.rows.filter(row => row.selected) ?? []);
const titles = { import: "添加取件码", edit: "编辑取件码", delete: "删除取件码" };
let trigger, returnControl;

function inform(text, skip = false) {
  returnControl = document.activeElement;
  message.value = text;
  confirmSkip.value = skip;
  notice.value.showModal();
}
function dismissNotice() {
  notice.value.close();
  nextTick(() => returnControl?.focus({ preventScroll: true }));
}

async function open(control, type, item = null, paste = "") {
  if (props.list.status !== "ready" || props.list.saving || draft.value) return;
  trigger = control;
  draft.value = {
    workspaceId: props.list.workspaceId, type, item, text: paste, pasted: !!paste,
    rows: item ? [{ selected: true, code: item.code, name: item.name }] : [],
    requestId: todoRequestId()
  };
  await nextTick();
  if (!draft.value) return;
  dialog.value.showModal();
  if (paste) preview();
  else focusField();
}

function focusField() {
  const target = field.value || dialog.value.querySelector("input[type=text], footer button");
  target?.focus({ preventScroll: true });
}

function close() {
  notice.value?.close();
  dialog.value?.close();
  draft.value = null;
  busy.value = false;
  const target = trigger?.isConnected && !trigger.disabled ? trigger :
    [...document.querySelectorAll('[aria-label="添加取件码"]')].find(element => element.getClientRects().length);
  target?.focus({ preventScroll: true });
  trigger = null;
}

function pasteAsTodo() {
  const input = trigger, text = draft.value.text.replace(/[\r\n]+/g, " ");
  if (text.length > input.maxLength) return inform("待办内容超过 500 个字符，请缩短后再粘贴。");
  close();
  if (input?.isConnected) {
    input.setRangeText(text, 0, input.value.length, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

function preview() {
  const rows = previewPickups(draft.value.text, props.list.items);
  if (!rows.length) return inform("请输入取件码。");
  if (rows.length > pickupBatchLimit) return inform(`一次最多导入 ${pickupBatchLimit} 条，请分批添加。`);
  draft.value.rows = rows;
  nextTick(() => dialog.value?.querySelector(".rows input")?.focus({ preventScroll: true }));
}

async function submit(skipConfirmed = false) {
  const form = draft.value;
  if (busy.value || !form) return;
  if (!form.rows.length) return preview();
  const { type, item, rows, workspaceId, requestId } = form;
  const items = selected.value.map(row => ({ code: normalizePickupCode(row.code), name: row.name.trim() }));
  if (type !== "delete" && (!items.length || items.some(row => !validPickupCode(row.code) || row.name.length > pickupNameLimit))) {
    return inform("请选中要保存的行。取件码须含数字，可用字母和短横线，最多 40 个字符。物品名最多 120 个字符。");
  }
  if (type === "import" && !skipConfirmed && rows.length > items.length) {
    return inform(`将跳过 ${rows.length - items.length} 条未选中的内容，只导入选中的 ${items.length} 条。`, true);
  }
  const action = item
    ? { type, id: item.id, revision: item.revision, ...(type === "edit" ? items[0] : {}) }
    : { type, items, requestId };
  busy.value = true;
  try {
    const saved = await props.save(workspaceId, action);
    if (draft.value !== form || !saved) return;
    close();
    if (form.pasted) emit("imported");
  } catch (error) {
    if (draft.value === form) {
      busy.value = false;
      await nextTick();
      if (draft.value === form) {
        dialog.value.querySelector(".primary")?.focus({ preventScroll: true });
        inform(error.message || "保存失败，请重试。");
      }
    }
  } finally {
    if (draft.value === form) busy.value = false;
  }
}

function offerPaste(event) {
  const input = event.target;
  if (input.value || props.list.status !== "ready" || props.list.saving || draft.value) return;
  const text = event.clipboardData?.getData("text/plain") || "";
  if (!/[\r\n;；]/.test(text) || previewPickups(text, []).filter(row => !row.review).length < 2) return;
  event.preventDefault();
  open(input, "import", null, text);
}
watch(() => props.list.workspaceId, () => { if (draft.value) close(); });
onBeforeUnmount(() => { if (draft.value) close(); });
defineExpose({ open, offerPaste });
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="pickup-dialog" aria-labelledby="pickup-title" @cancel.prevent="!busy && close()" @keydown.stop>
      <form v-if="draft" @submit.prevent="submit()">
        <header>
          <Package :size="20" aria-hidden="true" />
          <h2 id="pickup-title">{{ draft.type === 'import' && draft.rows.length ? '核对取件码' : titles[draft.type] }}</h2>
          <button type="button" class="icon" aria-label="关闭取件码" :disabled="busy" @click="close"><X :size="19" /></button>
        </header>
        <div class="body">
          <template v-if="draft.type === 'delete'">
            <p class="excerpt">{{ draft.item.code }} {{ draft.item.name }}</p>
            <p>{{ list.shared ? '删除后，所有成员都将看不到这条取件码。' : '确定删除这条取件码？' }}</p>
          </template>
          <template v-else-if="!draft.rows.length">
            <label>取件码和物品名
              <textarea ref="field" v-model="draft.text" rows="5" autocomplete="off" spellcheck="false"
                placeholder="3-2-018 猫粮&#10;抽纸 008631&#10;A12-07"></textarea>
            </label>
            <p>每行一件，也可用分号分隔。物品名可留空。{{ list.shared ? '共同清单成员可查看和勾选。' : '' }}</p>
          </template>
          <template v-else>
            <p v-if="draft.type === 'import'">已选 {{ selected.length }} / {{ draft.rows.length }} 件{{ list.shared ? ' · 保存到共同清单' : '' }}</p>
            <div class="rows">
              <div v-for="(row, i) in draft.rows" :key="i" class="row" :class="{ single: draft.item }">
                <p v-if="row.review || row.duplicate">{{ row.duplicate ? '有相同的码' : '需核对' }} · {{ row.source }}</p>
                <label v-if="!draft.item" class="row-select">
                  <input type="checkbox" v-model="row.selected" :aria-label="'导入第 ' + (i+1) + ' 条'" :disabled="busy" />
                </label>
                <label>取件码<input type="text" v-model="row.code" maxlength="40" autocomplete="off" spellcheck="false"
                  :disabled="busy" @input="row.selected = true" /></label>
                <label>物品名<input type="text" v-model="row.name" :maxlength="pickupNameLimit" placeholder="选填" autocomplete="off"
                  :disabled="busy" /></label>
              </div>
            </div>
          </template>
        </div>
        <footer>
          <button v-if="draft.pasted" type="button" :disabled="busy" @click="pasteAsTodo">按待办粘贴</button>
          <button v-else-if="draft.type === 'import' && draft.rows.length" type="button" :disabled="busy"
            @click="draft.rows = []; nextTick(focusField)">返回原文</button>
          <button v-else type="button" :disabled="busy" @click="close">取消</button>
          <button type="submit" class="primary" :class="{ danger: draft.type === 'delete' }"
            :disabled="busy || (!draft.rows.length ? !draft.text.trim() : !selected.length)">
            {{ busy ? '保存中…' : draft.type === 'delete' ? '确认删除' : draft.type === 'edit' ? '保存'
              : draft.rows.length ? '导入 ' + selected.length + ' 条' : '识别取件码' }}
          </button>
        </footer>
      </form>
    </dialog>
    <dialog ref="notice" class="pickup-dialog notice" aria-labelledby="pickup-message" @keydown.stop @cancel.prevent="dismissNotice">
      <p id="pickup-message" role="alert">{{ message }}</p>
      <footer>
        <button type="button" @click="dismissNotice">{{ confirmSkip ? '返回核对' : '知道了' }}</button>
        <button type="button" v-if="confirmSkip" class="primary" @click="notice.close(); submit(true)">确认导入</button>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.pickup-dialog {
  --surface:#fff; --ink:#182932; --muted:#52637a; --fill:#f1f5f9; --accent:#076b63; --on-accent:#fff; --warning:#8c511d;
  position:fixed; inset:0; margin:auto; width:min(460px,calc(100vw - 24px)); max-width:none; max-height:calc(100dvh - 24px);
  padding:0; overflow:auto; overscroll-behavior:contain; background:var(--surface); color:var(--ink); border:0; border-radius:18px;
  font-size:14px; line-height:1.55; box-shadow:0 16px 60px #0003;
}
:global(html.dark .pickup-dialog) {
  --surface:#19232e; --ink:#edf2f7; --muted:#b4c4d8; --fill:#263544; --accent:#78e5cf; --on-accent:#073b37; --warning:#ffcf96;
}
.pickup-dialog::backdrop { background:#0f172a73; }
form { display:flex; flex-direction:column; max-height:calc(100dvh - 24px); }
header, footer, button { display:flex; align-items:center; gap:8px; flex:none; }
header { padding:8px 8px 6px 16px; color:var(--accent); }
h2 { color:var(--ink); font-size:17px; font-weight:600; margin-right:auto; }
.body { overflow:auto; overscroll-behavior:contain; padding:2px 16px; }
footer { justify-content:flex-end; padding:14px 16px 16px; }
button { min-height:44px; min-width:44px; border:0; padding:0 13px; border-radius:10px; justify-content:center; background:var(--fill); color:var(--ink); font-size:14px; font-weight:600; }
button.icon { padding:0; background:transparent; }
.primary { min-width:106px; background:var(--accent); color:var(--on-accent); }
.danger { background:#b42318; color:#fff; }
button:disabled { opacity:.55; }
label { display:block; font-size:13px; font-weight:500; color:var(--muted); min-width:0; }
input[type=text], textarea, .excerpt {
  display:block; width:100%; margin:5px 0 0; padding:10px; border:1px solid transparent; border-radius:10px;
  font-size:16px; line-height:1.4; background:var(--fill); color:var(--ink); font-weight:400;
}
textarea { resize:none; min-height:100px; }
button:focus-visible, input:focus-visible, textarea:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
p { margin:8px 0 0; overflow-wrap:anywhere; color:var(--muted); }
.notice { width:min(360px,calc(100vw - 24px)); }
.notice p { padding:12px 18px 0; color:var(--ink); }
.row { display:grid; grid-template-columns:44px minmax(0,1fr) minmax(0,1fr); align-items:end; gap:4px; margin:12px 0 0; }
.row.single { grid-template-columns:repeat(2,minmax(0,1fr)); }
.row p { grid-column:1/-1; margin:0; color:var(--warning); font-size:13px; }
.row-select { display:flex; align-items:center; justify-content:center; height:44px; cursor:pointer; }
.row-select input { width:20px; height:20px; accent-color:var(--accent); }
</style>
