<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { ArrowRight, Folder, Loader2, RefreshCw, X } from "@lucide/vue";

const props = defineProps({
  date: { type: String, required: true },
  pairs: { type: Array, required: true },
  mode: { type: String, default: "block" },
  categoryName: { type: String, default: "" },
  count: { type: Number, default: 0 },
  loading: Boolean,
  moving: Boolean,
  error: { type: String, default: "" }
});
const emit = defineEmits(["close", "retry", "select"]);
const dialog = ref(null);
let previousFocus;
const groups = computed(() => {
  const result = new Map();
  for (const pair of props.pairs) {
    if (!result.has(pair.parent)) result.set(pair.parent, []);
    result.get(pair.parent).push(pair);
  }
  return [...result].map(([parent, pairs]) => ({ parent, pairs }));
});
onMounted(() => {
  previousFocus = document.activeElement;
  dialog.value.showModal();
});
onBeforeUnmount(() => {
  dialog.value?.close();
  void nextTick(() => {
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  });
});
</script>

<template>
  <dialog ref="dialog" class="daily-transfer-dialog" aria-labelledby="daily-transfer-heading"
          :aria-busy="loading || moving" @cancel.prevent="!moving && emit('close')"
          @click="event => { if (event.target === dialog && !moving) emit('close'); }">
    <header>
      <div><h3 id="daily-transfer-heading">{{ mode === 'category' ? '移到今日日报' : '移到今天的分类' }}</h3>
        <p>{{ date }} · {{ mode === 'category' ? '选择目标大分类，保留子分类名称' : '选择今日日报的大分类和子分类' }}</p>
        <p v-if="mode === 'category'">「{{ categoryName }}」· {{ count }} 条记录</p>
      </div>
      <button type="button" class="dialog-close" aria-label="关闭目标分类选择" :disabled="moving" @click="emit('close')"><X :size="18" /></button>
    </header>
    <main>
      <div v-if="loading" class="dialog-state" role="status"><Loader2 :size="22" class="animate-spin" /><span>正在读取今天的分类…</span></div>
      <template v-else>
        <div v-if="error" class="dialog-error" role="alert"><p>{{ error }}</p><button type="button" :disabled="moving" @click="emit('retry')"><RefreshCw :size="13" />刷新分类</button></div>
        <section v-for="group in groups" :key="group.parent" class="category-group">
          <button v-if="mode === 'category'" type="button" class="category-choice" :disabled="moving"
                  :aria-label="`移入 ${group.parent} / ${categoryName}`" @click="emit('select', { parent: group.parent, sub: categoryName })">
            <span class="category-target-name"><Folder :size="14" />{{ group.parent }}</span><Loader2 v-if="moving" :size="14" class="animate-spin" /><ArrowRight v-else :size="14" />
          </button>
          <template v-else>
          <h4><Folder :size="14" />{{ group.parent }}</h4>
          <button v-for="pair in group.pairs" :key="JSON.stringify([pair.parent, pair.sub])"
                  type="button" class="category-choice" :disabled="moving" :aria-label="`移入 ${pair.parent} / ${pair.sub}`"
                  @click="emit('select', pair)">
            <span>{{ pair.sub }}</span><Loader2 v-if="moving" :size="14" class="animate-spin" /><ArrowRight v-else :size="14" />
          </button>
          </template>
        </section>
      </template>
    </main>
    <footer><p>{{ mode === 'category' ? '整组移动，保留内容和完成状态；同名子分类会合并。' : '移动后使用所选分类，保留内容和完成状态。' }}</p><button type="button" :disabled="moving" @click="emit('close')">取消</button></footer>
  </dialog>
</template>

<style scoped>
.daily-transfer-dialog { --transfer-bg: #fff; --transfer-soft: #f8fafc; --transfer-text: #334155; --transfer-muted: #64748b; --transfer-border: #e2e8f0; --transfer-accent: #2563eb; --transfer-hover: #eff6ff; position: fixed; inset: 0; width: min(480px, calc(100vw - 24px)); max-height: calc(100dvh - 32px); margin: auto; padding: 0; border: 1px solid var(--transfer-border); border-radius: 20px; color: var(--transfer-text); background: var(--transfer-bg); box-shadow: 0 20px 60px #0f172a26; }
.daily-transfer-dialog[open] { display: flex; flex-direction: column; }
.daily-transfer-dialog::backdrop { background: #0f172a66; backdrop-filter: blur(2px); }
header { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; padding: 20px; border-bottom: 1px solid var(--transfer-border); }
h3 { font-size: 17px; font-weight: 750; }
header > div { min-width: 0; }
header p { margin-top: 5px; font-size: 12px; color: var(--transfer-muted); overflow-wrap: anywhere; }
button { cursor: pointer; border-radius: 8px; }
button:disabled { opacity: .5; cursor: wait; }
button:focus-visible { outline: 2px solid var(--transfer-accent); outline-offset: 2px; }
.dialog-close { display: grid; place-items: center; width: 30px; height: 30px; color: var(--transfer-muted); }
.dialog-close:hover { background: var(--transfer-soft); }
main { min-height: 0; overflow-y: auto; padding: 16px 20px; }
.dialog-state { display: flex; align-items: center; justify-content: center; gap: 9px; padding: 30px 0; font-size: 13px; color: var(--transfer-muted); }
.category-group + .category-group { margin-top: 15px; }
h4 { display: flex; align-items: center; gap: 7px; margin-bottom: 7px; color: var(--transfer-muted); font-size: 12px; font-weight: 650; overflow-wrap: anywhere; }
.category-choice { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; margin-top: 5px; padding: 11px 12px; border: 1px solid var(--transfer-border); color: var(--transfer-text); background: var(--transfer-soft); font-size: 13px; text-align: left; transition: background-color 140ms, border-color 140ms; }
.category-choice span { min-width: 0; overflow-wrap: anywhere; }
.category-target-name { display: inline-flex; align-items: center; gap: 7px; }
.category-choice svg { flex-shrink: 0; color: var(--transfer-muted); }
.category-choice:hover:not(:disabled) { color: var(--transfer-accent); border-color: var(--transfer-accent); background: var(--transfer-hover); }
.dialog-error { padding: 11px 12px; margin-bottom: 12px; border: 1px solid var(--transfer-border); border-radius: 10px; background: var(--transfer-soft); font-size: 12px; line-height: 1.6; }
.dialog-error button { display: inline-flex; align-items: center; gap: 5px; margin-top: 8px; color: var(--transfer-accent); }
footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 13px 20px; border-top: 1px solid var(--transfer-border); }
footer p { color: var(--transfer-muted); font-size: 11px; }
footer button { padding: 7px 11px; color: var(--transfer-text); background: var(--transfer-soft); font-size: 12px; }
html.dark .daily-transfer-dialog { --transfer-bg: #111827; --transfer-soft: #1e293b; --transfer-text: #e2e8f0; --transfer-muted: #a5b4c8; --transfer-border: #334155; --transfer-accent: #93c5fd; --transfer-hover: #172c4c; }
html.dark .daily-transfer-dialog::backdrop { background: #020617a6; }
@media (max-width: 600px) { header, main, footer { padding: 14px; } .category-choice { min-height: 44px; } .dialog-close, footer button { min-width: 44px; min-height: 44px; } }
</style>
