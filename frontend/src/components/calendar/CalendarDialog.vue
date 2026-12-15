<script setup>
import { onMounted, onBeforeUnmount, ref, computed } from "vue";
import { X, ExternalLink } from "@lucide/vue";
import { dateName } from "../../utils/calendarDates.js";
import CalendarDateTools from "./CalendarDateTools.vue";
import { policyName } from "../../utils/calendarHolidays.js";
const props = defineProps({
  kind: String,
  today: String,
  day: Object,
  lunar: Boolean,
  rules: Map,
  homeItems: Boolean,
  enabled: Boolean,
  allowed: Boolean,
  unifiedAgenda: Boolean,
  workspace: Object,
  workspaceState: String,
  update: Function,
  ruleState: String,
});
const emit = defineEmits(["close", "select", "retry", "holidays"]);
const element = ref(null),
  saveState = ref("");
const dateTools = computed(() => props.kind === "date" || props.kind === "calculate");
const title = computed(() =>
  dateTools.value ? "日期工具" : { settings: "显示设置", policy: "班休安排" }[props.kind],
);
onMounted(() => element.value.showModal());
onBeforeUnmount(() => element.value?.close());
function change(name, state) {
  saveState.value = props.update(name, !state) ? "已保存" : "保存失败，请检查浏览器存储后重试";
}
function backdrop(event) {
  if (event.target !== element.value) return;
  const box = element.value.getBoundingClientRect();
  if (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  )
    emit("close");
}
</script>
<template>
  <dialog
    ref="element"
    class="cal-modal"
    :class="{ 'date-modal': dateTools }"
    aria-labelledby="cal-title"
    @cancel.prevent="$emit('close')"
    @click="backdrop"
  >
    <div class="cal-dialog-title">
      <h2 id="cal-title">{{ title }}</h2>
      <button aria-label="关闭" @click="$emit('close')"><X :size="19" /></button>
    </div>
    <CalendarDateTools
      v-if="dateTools"
      :initial-mode="kind"
      :date="day.date"
      :today="today"
      :lunar="lunar"
      :rules="rules"
      :rule-state="ruleState"
      @select="$emit('select', $event)"
      @close="$emit('close')"
    />
    <template v-else-if="kind === 'settings'">
      <button role="switch" :aria-checked="lunar" class="cal-switch" @click="change('lunar', lunar)">
        <span>显示农历</span><i></i>
      </button>
      <button role="switch" :aria-checked="homeItems" class="cal-switch" @click="change('homeItems', homeItems)">
        <span>主页月历显示事项<small>开启后显示日期标记及悬停预览</small></span><i></i>
      </button>
      <template v-if="allowed">
        <button
          role="switch"
          class="cal-switch"
          :aria-checked="enabled"
          :disabled="!workspace && !enabled"
          @click="change('workspace', enabled)"
        >
          <span
            >{{ unifiedAgenda ? "显示清单事项" : "显示待办"
            }}<small v-if="workspace"
              >{{ workspace.name }} · {{ workspace.isShared ? "共享" : "个人" }}工作区</small
            >
            <small v-else>{{
              workspaceState === "error" ? "工作区未能更新" : "正在读取工作区…"
            }}</small></span
          ><i></i>
        </button>
        <button v-if="workspaceState === 'error'" class="cal-more" @click="$emit('retry')">重试</button>
        <p v-if="unifiedAgenda">开启后，日历会同时显示当前清单和私人事项。年视图只标记有事项的日期。</p>
        <p v-else>日期标记只统计未完成待办，已完成项可在当天查看。年视图不显示待办。</p>
      </template>
      <button class="cal-more" type="button" @click="$emit('holidays')">假期安排与排班</button>
      <p class="cal-status" aria-live="polite">{{ saveState }}</p>
    </template>
    <template v-else-if="kind === 'policy'">
      <strong>{{ dateName(day.date) }} · {{ day.longWeekday }}</strong>
      <p>{{ [day.lunar, day.festival].filter(Boolean).join(" · ") }}</p>
      <div v-if="day.custom" class="cal-detail">
        <small>系统设置 · 优先生效</small>{{ policyName(day.custom) }}
      </div>
      <div class="cal-detail">
        <small>年度安排</small
        >{{ day.notice ? policyName(day.annual) || "当天无特殊班休安排" : "暂无该年班休安排" }}
      </div>
      <p v-if="ruleState === 'error'">系统设置未能更新，仅显示年度信息。</p>
      <p v-else-if="ruleState === 'pending'">正在读取系统设置…</p>
      <button class="cal-more" type="button" @click="$emit('holidays')">查看假期安排与排班</button>
      <a v-if="day.notice" :href="day.notice.url" target="_blank" rel="noopener noreferrer"
        >查看 {{ day.date.slice(0, 4) }} 年放假通知 <ExternalLink :size="15"
      /></a>
    </template>
  </dialog>
</template>
