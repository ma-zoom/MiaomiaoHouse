<script setup>
import { computed } from "vue";
import { Circle, CircleCheck, Package, Pencil, Plus, RefreshCw, Trash2 } from "@lucide/vue";

const props = defineProps({ list: { type: Object, required: true }, toolbar: Object });
defineEmits(["open", "toggle", "retry"]);
const pending = computed(() => props.list.items.filter(row => !row.done).length);
</script>

<template>
  <section class="pickup-section" :class="{ standalone: toolbar }" aria-label="取件码">
    <Teleport :to="toolbar || 'body'" :disabled="!toolbar">
      <header data-task-group="pickup" :class="{ 'pickup-tools': toolbar }">
        <h3 v-if="!toolbar">
          <Package :size="16" aria-hidden="true" />取件码
          <span v-if="list.items.length" aria-live="polite">待取 {{ pending }} · 已取 {{ list.items.length - pending }}</span>
        </h3>
        <button v-if="list.status === 'error'" type="button" aria-label="重新读取取件码" @click="$emit('retry')">
          <RefreshCw :size="15" />重试
        </button>
        <button v-else type="button" aria-label="添加取件码" aria-haspopup="dialog" :disabled="list.status !== 'ready' || list.saving"
          @click="$emit('open', $event.currentTarget, 'import')"><Plus :size="17" />添加</button>
      </header>
    </Teleport>
    <ul v-if="list.items.length">
      <li v-for="item in list.items" :key="item.id" :class="{ taken: item.done }">
        <button type="button" class="check" :aria-label="(item.done ? '撤销取件 ' : '标记已取 ') + item.code"
          :aria-pressed="item.done" :aria-disabled="list.saving" @click="!list.saving && $emit('toggle', item)">
          <component :is="item.done ? CircleCheck : Circle" :size="21" aria-hidden="true" />
        </button>
        <div class="description"><strong>{{ item.code }}</strong><span v-if="item.name">{{ item.name }}</span></div>
        <span class="state">{{ item.done ? '已取' : '' }}</span>
        <button type="button" :aria-label="'编辑取件码 ' + item.code" aria-haspopup="dialog" :disabled="list.saving"
          @click="$emit('open', $event.currentTarget, 'edit', item)"><Pencil :size="16" /></button>
        <button type="button" :aria-label="'删除取件码 ' + item.code" aria-haspopup="dialog" :disabled="list.saving"
          @click="$emit('open', $event.currentTarget, 'delete', item)"><Trash2 :size="16" /></button>
      </li>
    </ul>
    <div v-else-if="toolbar && list.status === 'ready'" class="empty">
      <Package :size="26" /><strong>还没有取件码</strong>点击「添加」，可一次粘贴多条取件码和物品名。
    </div>
  </section>
</template>

<style scoped>
.pickup-section { min-width:0; color:var(--td-text); background:var(--td-surface); font-size:14px; }
.standalone { display:flex; flex-direction:column; min-height:0; overflow:hidden; border-radius:14px; box-shadow:var(--td-shadow); }
.standalone ul { overflow:auto; overscroll-behavior:contain; overflow-anchor:none; }
header, h3, li, button { display:flex; align-items:center; }
header { padding:0 10px 0 18px; min-height:34px; gap:4px; color:var(--td-accent); background:color-mix(in srgb,var(--td-accent) 9%,var(--td-surface)); }
h3 { margin:0 auto 0 0; gap:6px; line-height:1.4; flex-wrap:wrap; font-weight:600; font-size:14px; }
h3 span { font-size:12px; font-weight:500; font-variant-numeric:tabular-nums; }
button { justify-content:center; gap:3px; background:none; border:0; color:inherit; min-width:40px; min-height:44px; flex:none; padding:0; }
header button { padding-inline:6px; font-weight:600; font-size:13px; min-height:34px; }
.pickup-tools { border-radius:22px; min-height:44px; padding-inline:6px; }
button:focus-visible { outline:2px solid var(--td-accent); outline-offset:-2px; }
button:disabled { opacity:.6; }
ul { list-style:none; margin:0; padding:0; }
li { padding:0 6px; min-height:48px; }
li + li { border-top:1px solid var(--td-line); }
li button, .state, .taken, .empty { color:var(--td-text-2); }
.check, .empty svg { color:var(--td-accent); }
.description { display:flex; flex:1; align-items:baseline; flex-wrap:wrap; min-width:0; column-gap:14px; padding:6px 2px; overflow-wrap:anywhere; }
.description strong { font:600 17px/1.45 "Todo Sans SC",system-ui,sans-serif; letter-spacing:.035em; font-variant-numeric:tabular-nums; }
.state { width:30px; font-size:12px; text-align:center; }
.empty { display:flex; flex-direction:column; align-items:center; gap:8px; padding:32px 16px; text-align:center; overflow:auto; font-size:13px; }
.empty strong { font-weight:600; color:var(--td-text); font-size:15px; }
@media (max-width:820px), (hover:none) {
  .pickup-section { font-size:15px; }
  header:not(.pickup-tools) { padding-inline:16px 6px; }
  button, header button { min-width:44px; min-height:44px; }
}
@media (hover:hover) { li button:hover { color:var(--td-accent); background:var(--td-raised); } }
</style>
