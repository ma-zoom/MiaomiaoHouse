<script setup>
import { computed, ref } from "vue";
import PickupCodeSection from "./PickupCodeSection.vue";
import PersistentTodoSection from "./PersistentTodoSection.vue";

const props = defineProps({
  mobile: Boolean,
  disabled: Boolean,
  dayLabel: { type: String, required: true },
  progress: { type: String, required: true },
  pickups: { type: Object, required: true },
  persistent: { type: Object, required: true }
});
defineEmits(["order", "retry", "openPickup"]);
const active = defineModel({ type: String, required: true });
const tabs = ["day", "persistent", "pickup"];
const shortDay = computed(() => props.dayLabel.replace(/待办$/, "").replace("近期未完成", "近期"));
const pickupTools = ref(null);
const pickupSummary = computed(() => {
  const { items, status } = props.pickups.list;
  if (status !== "ready") return status === "error" ? "读取失败" : "读取中";
  return `待取 ${items.filter(item => !item.done).length}`;
});
const toolbar = ref(null);
// 两套布局同时挂载，标签与面板的关联只指向本布局内的元素。
const prefix = props.mobile ? "todo" : "todo-desktop";
const longSummary = computed(() => {
  const { items, status } = props.persistent.list;
  if (status === "error") return "读取失败";
  if (status === "loading") return "读取中";
  return `共 ${items.length} 项`;
});

function selectTab(event, index) {
  if (props.disabled) return;
  const position = (index + tabs.length) % tabs.length;
  active.value = tabs[position];
  event.currentTarget.querySelectorAll('[role="tab"]')[position].focus({ preventScroll: true });
}
</script>

<template>
  <div class="todo-board-title" :class="mobile ? 'todo-mobile-board-title' : 'todo-desktop-board-title'">
    <div class="todo-board-tabs" role="tablist" aria-label="四象限待办分类"
      @keydown.left.prevent="selectTab($event, tabs.indexOf(active) - 1)"
      @keydown.right.prevent="selectTab($event, tabs.indexOf(active) + 1)"
      @keydown.home.prevent="selectTab($event, 0)"
      @keydown.end.prevent="selectTab($event, -1)">
      <button v-for="tab in tabs" :key="tab" :id="prefix + '-' + tab + '-tab'" type="button" role="tab"
        :aria-controls="prefix + '-' + tab + '-panel'" :class="{ 'todo-persistent-tab': tab === 'persistent' }"
        :aria-selected="active === tab" :tabindex="active === tab ? 0 : -1" :disabled="disabled" @click="active = tab">
        <span class="tab-full">{{ tab === 'day' ? dayLabel : tab === 'persistent' ? '长期待办' : '取件码' }}</span>
        <span class="tab-short">{{ tab === 'day' ? shortDay : tab === 'persistent' ? '长期' : '取件码' }}</span>
        <small :class="{ 'todo-mobile-board-progress': mobile && tab === 'day' }">
          <template v-if="tab === 'day'">
            <span class="tab-full">{{ progress }}</span><span class="tab-short">{{ progress.replace('已完成 ', '') }}</span>
          </template>
          <template v-else>{{ tab === 'persistent' ? longSummary : pickupSummary }}</template>
        </small>
      </button>
    </div>
    <div v-show="active === 'pickup'" ref="pickupTools" class="todo-pickup-actions"></div>
    <div v-show="active === 'persistent'" ref="toolbar" class="todo-persistent-actions"></div>
    <div v-show="active === 'day'" :class="mobile ? 'todo-mobile-board-actions' : 'todo-desktop-board-actions'">
      <slot name="actions" />
    </div>
  </div>

  <div v-show="active === 'persistent'" :id="prefix + '-persistent-panel'" role="tabpanel"
    :aria-labelledby="prefix + '-persistent-tab'" class="todo-board-panel todo-persistent-panel">
    <PersistentTodoSection :toolbar="toolbar" :list="persistent.list" :save="persistent.save"
      @order="$emit('order', $event)" @retry="$emit('retry')" />
  </div>
  <div v-show="active === 'pickup'" :id="prefix + '-pickup-panel'" role="tabpanel"
    :aria-labelledby="prefix + '-pickup-tab'" class="todo-board-panel todo-persistent-panel">
    <PickupCodeSection :toolbar="pickupTools" :list="pickups.list" @toggle="pickups.toggle" @retry="$emit('retry')"
      @open="(...args) => $emit('openPickup', ...args)" />
  </div>
  <div v-show="active === 'day'" :id="prefix + '-day-panel'" role="tabpanel"
    :aria-labelledby="prefix + '-day-tab'" class="todo-board-panel">
    <slot />
  </div>
</template>
