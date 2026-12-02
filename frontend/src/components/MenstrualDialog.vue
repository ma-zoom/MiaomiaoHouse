<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, useId } from "vue";
import { X } from "@lucide/vue";
defineProps({ title: { type: String, required: true }, busy: Boolean, concealed: Boolean, compact: Boolean });
const emit = defineEmits(["close"]);
const dialog = ref(null);
const pageHidden = ref(document.hidden);
const titleId = useId();
let returnFocus;
let bodyOverflow;
let frame = 0;
function visibility() { pageHidden.value = document.hidden; }
function position() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    const viewport = window.visualViewport;
    if (!dialog.value || (viewport && viewport.scale > 1.05)) return;
    dialog.value.style.setProperty("--mc-visible-height", `${viewport?.height || window.innerHeight}px`);
    dialog.value.style.setProperty("--mc-visible-top", `${viewport?.offsetTop || 0}px`);
    dialog.value.toggleAttribute("data-short-viewport", (viewport?.height || window.innerHeight) < 300);
    const active = document.activeElement;
    const body = dialog.value.querySelector(".mc-dialog-body:has(input, textarea, select)");
    if (body?.contains(active) && active.matches("input, textarea, select")) {
      const field = active.getBoundingClientRect();
      const bounds = body.getBoundingClientRect();
      if (field.bottom > bounds.bottom - 8) body.scrollTop += field.bottom - bounds.bottom + 8;
      else if (field.top < bounds.top + 8) body.scrollTop += field.top - bounds.top - 8;
    }
  });
}
onMounted(async () => {
  returnFocus = document.activeElement;
  bodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  await nextTick();
  if (!dialog.value) return;
  dialog.value.showModal();
  position();
  window.visualViewport?.addEventListener("resize", position);
  window.visualViewport?.addEventListener("scroll", position);
  window.addEventListener("resize", position);
  document.addEventListener("visibilitychange", visibility);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  window.visualViewport?.removeEventListener("resize", position);
  window.visualViewport?.removeEventListener("scroll", position);
  window.removeEventListener("resize", position);
  document.removeEventListener("visibilitychange", visibility);
  if (dialog.value?.contains(document.activeElement)) document.activeElement?.blur();
  dialog.value?.close();
  document.body.style.overflow = bodyOverflow ?? "";
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
});
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="mc-dialog" :class="{ 'is-compact': compact }" :aria-labelledby="titleId" @cancel.prevent="!busy && emit('close')">
      <header class="mc-dialog-head"><h2 :id="titleId">{{ concealed || pageHidden ? '正在确认账号' : title }}</h2><button type="button" aria-label="关闭" autofocus :disabled="busy" @click="emit('close')"><X :size="20" /></button></header>
      <div v-if="concealed || pageHidden" class="mc-dialog-body" role="status"><p class="mc-help">正在重新确认账号。如无法恢复，可关闭此弹层后重新读取。</p></div>
      <div v-show="!concealed && !pageHidden" class="mc-dialog-body"><slot /></div>
      <footer v-if="$slots.footer" v-show="!concealed && !pageHidden" class="mc-dialog-foot"><slot name="footer" /></footer>
    </dialog>
  </Teleport>
</template>

<style>
.mc-dialog { --mc-bg:#fff; --mc-text:#263445; --mc-muted:#596779; --mc-border:#d8dee7; --mc-accent:#a83759; --mc-soft:#fbedf2; --mc-brand:#0f766e; --mc-brand-soft:#eaf5f2; --mc-solid-text:#fff; box-sizing:border-box; color:var(--mc-text); background:var(--mc-bg); border:1px solid var(--mc-border); box-shadow:0 24px 80px rgb(15 23 42 / .2); border-radius:18px; width:min(560px,calc(100% - 32px)); max-height:calc(var(--mc-visible-height,100vh) - 32px); max-height:calc(var(--mc-visible-height,100dvh) - 32px); margin:0 auto; position:fixed; top:calc(var(--mc-visible-top,0px) + 16px); padding:0; overflow:hidden; }
.mc-dialog[open] { display:flex; flex-direction:column; }
.mc-dialog::backdrop { background:rgba(15,23,42,.55); }
html.dark .mc-dialog { --mc-bg:#172131; --mc-text:#e5eaf3; --mc-muted:#acb9ca; --mc-border:#425067; --mc-accent:#ffb0c8; --mc-soft:#402839; --mc-brand:#5eead4; --mc-brand-soft:#173b39; --mc-solid-text:#361222; color-scheme:dark; }
.mc-dialog-head { display:flex; gap:12px; align-items:center; justify-content:space-between; padding:14px 18px; background:var(--mc-brand-soft); border-bottom:1px solid var(--mc-border); flex-shrink:0; }
.mc-dialog-head h2 { font-size:18px; font-weight:650; margin:0; }
.mc-dialog-head button { display:grid; place-items:center; width:44px; height:44px; border:0; border-radius:10px; color:inherit; background:transparent; cursor:pointer; }
.mc-dialog-body { min-height:0; overflow-y:auto; overscroll-behavior:contain; padding:18px; }
.mc-dialog-foot { display:flex; flex-wrap:wrap; gap:10px; justify-content:flex-end; padding:12px 18px max(12px,env(safe-area-inset-bottom)); border-top:1px solid var(--mc-border); flex-shrink:0; }
.mc-dialog button:focus-visible,.mc-dialog input:focus-visible,.mc-dialog select:focus-visible,.mc-dialog textarea:focus-visible { outline:2px solid var(--mc-brand); outline-offset:2px; }
.mc-dialog button:disabled { opacity:.55; cursor:wait; }
.mc-form { display:grid; gap:18px; }
.mc-form label,.mc-form fieldset { min-width:0; }
.mc-form fieldset { border:0; padding:0; margin:0; }
.mc-form label:not(.mc-check) { display:grid; gap:8px; font-size:14px; font-weight:500; }
.mc-form legend { margin-bottom:8px; }
.mc-form input:not([type=checkbox]),.mc-form select,.mc-form textarea { box-sizing:border-box; display:block; width:100%; min-width:0; max-width:100%; min-height:44px; border:1px solid var(--mc-border); border-radius:9px; padding:10px; font:inherit; font-size:16px; color:var(--mc-text); background:var(--mc-bg); }
.mc-form textarea { resize:vertical; min-height:100px; }
.mc-check { display:flex; align-items:center; gap:9px; min-height:44px; font-size:14px; }
.mc-check input { width:18px; height:18px; accent-color:var(--mc-accent); flex-shrink:0; }
.mc-form small,.mc-help { color:var(--mc-muted); font-size:13px; line-height:1.6; }
.mc-choice-list { display:flex; flex-wrap:wrap; gap:8px; }
.mc-choice-list button { min-height:44px; padding:8px 12px; border:1px solid var(--mc-border); border-radius:10px; color:var(--mc-text); background:var(--mc-bg); font:inherit; font-size:14px; cursor:pointer; }
.mc-choice-list button[aria-pressed=true] { border-color:var(--mc-brand); color:var(--mc-brand); background:var(--mc-brand-soft); }
.mc-button { display:inline-flex; justify-content:center; align-items:center; gap:7px; min-height:44px; border:1px solid var(--mc-border,#d8dee7); border-radius:10px; background:var(--mc-bg,#fff); color:var(--mc-text,#263445); padding:9px 14px; font:inherit; font-size:14px; cursor:pointer; }
.mc-button.mc-primary { border-color:var(--mc-brand,#0f766e); background:var(--mc-brand,#0f766e); color:var(--mc-bg,#fff); font-weight:600; }
.mc-button.mc-danger { color:var(--mc-accent,#a83759); border-color:currentColor; }
.mc-field-error { color:var(--mc-accent); font-size:13px; }
.mc-error-box { border:1px solid var(--mc-accent); background:var(--mc-soft); border-radius:10px; padding:12px; font-size:14px; line-height:1.6; }
@media(max-width:820px),(max-height:500px) { .mc-dialog { width:100%; border-radius:0; max-width:100%; height:var(--mc-visible-height,100vh); height:var(--mc-visible-height,100dvh); max-height:var(--mc-visible-height,100dvh); top:var(--mc-visible-top,0px); border:0; } .mc-dialog-head { padding-top:max(10px,env(safe-area-inset-top)); padding-left:max(16px,env(safe-area-inset-left)); padding-right:max(16px,env(safe-area-inset-right)); } .mc-dialog-body { padding-left:max(16px,env(safe-area-inset-left)); padding-right:max(16px,env(safe-area-inset-right)); flex:1; } .mc-dialog-foot { padding-right:max(16px,env(safe-area-inset-right)); padding-left:max(16px,env(safe-area-inset-left)); } }
@media(max-width:820px),(max-height:500px) {
  .mc-dialog.is-compact { height:auto; max-height:calc(var(--mc-visible-height,100vh) - 12px); top:calc(var(--mc-visible-top,0px) + var(--mc-visible-height,100vh)); bottom:auto; transform:translateY(-100%); border-radius:18px 18px 0 0; }
  .mc-dialog.is-compact .mc-dialog-body { flex:0 1 auto; padding-top:16px; padding-bottom:16px; }
  .mc-dialog.is-compact .mc-dialog-foot { display:grid; grid-template-columns:1fr 2fr; }
  .mc-dialog.is-compact .mc-form { gap:12px; }
}
.mc-dialog button { touch-action:manipulation; }
.mc-dialog button:active { filter:brightness(.94); }
.mc-dialog[data-short-viewport] .mc-dialog-head { padding-block:2px; }
.mc-dialog[data-short-viewport] .mc-dialog-foot { padding-block:6px; }
.mc-dialog[data-short-viewport] .mc-dialog-body { padding-block:10px; }
.mc-dialog[data-short-viewport] textarea { min-height:64px; height:64px; }
.mc-dialog .mc-help { margin:0 0 14px; }
.mc-dialog .mc-form .mc-help { margin:0; }
.mc-dialog .mc-optional { padding:12px; border:1px solid var(--mc-border); border-radius:12px; }
.mc-dialog .mc-form small { font-weight:400; }
@media(hover:hover) {
  .mc-dialog-head button:hover { background:var(--mc-bg); }
}
@media(max-width:820px),(max-height:500px) {
  .mc-dialog-foot > .mc-button { flex:1; }
}
</style>
