<script setup>
import { computed, ref } from "vue";
import PersistentTodoSection from "./PersistentTodoSection.vue";

const props = defineProps({
  mobile: Boolean,
  disabled: Boolean,
  dayLabel: { type: String, required: true },
  progress: { type: String, required: true },
  persistent: { type: Object, required: true }
});
defineEmits(["order", "retry"]);
const showingLong = defineModel({ type: Boolean, required: true });
const toolbar = ref(null);
// 两套布局同时挂载，标签与面板的关联只指向本布局内的元素。
const prefix = props.mobile ? "todo" : "todo-desktop";
const longSummary = computed(() => {
  const { items, status } = props.persistent.list;
  if (status === "error") return "读取失败";
  if (status === "loading") return "读取中";
  return `共 ${items.length} 项`;
});

function selectTab(event, long) {
  if (props.disabled) return;
  showingLong.value = long;
  event.currentTarget.querySelectorAll('[role="tab"]')[long ? 1 : 0].focus({ preventScroll: true });
}
</script>

<template>
  <div class="todo-board-title" :class="mobile ? 'todo-mobile-board-title' : 'todo-desktop-board-title'">
    <div class="todo-board-tabs" role="tablist" aria-label="四象限待办分类"
      @keydown.left.prevent="selectTab($event, !showingLong)"
      @keydown.right.prevent="selectTab($event, !showingLong)"
      @keydown.home.prevent="selectTab($event, false)"
      @keydown.end.prevent="selectTab($event, true)">
      <button :id="prefix + '-day-tab'" type="button" role="tab" :aria-controls="prefix + '-day-panel'"
        :aria-selected="!showingLong" :tabindex="showingLong ? -1 : 0" :disabled="disabled" @click="showingLong = false">
        <span>{{ dayLabel }}</span>
        <small :class="{ 'todo-mobile-board-progress': mobile }">{{ progress }}</small>
      </button>
      <button :id="prefix + '-persistent-tab'" type="button" role="tab" :aria-controls="prefix + '-persistent-panel'"
        class="todo-persistent-tab" :aria-selected="showingLong" :tabindex="showingLong ? 0 : -1"
        :disabled="disabled" @click="showingLong = true">
        <span>长期待办</span>
        <small>{{ longSummary }}</small>
      </button>
    </div>
    <div v-show="showingLong" ref="toolbar" class="todo-persistent-actions"></div>
    <div v-show="!showingLong" :class="mobile ? 'todo-mobile-board-actions' : 'todo-desktop-board-actions'">
      <slot name="actions" />
    </div>
  </div>

  <div v-show="showingLong" :id="prefix + '-persistent-panel'" role="tabpanel"
    :aria-labelledby="prefix + '-persistent-tab'" class="todo-board-panel todo-persistent-panel">
    <PersistentTodoSection :toolbar="toolbar" :list="persistent.list" :save="persistent.save"
      @order="$emit('order', $event)" @retry="$emit('retry')" />
  </div>
  <div v-show="!showingLong" :id="prefix + '-day-panel'" role="tabpanel"
    :aria-labelledby="prefix + '-day-tab'" class="todo-board-panel">
    <slot />
  </div>
</template>
