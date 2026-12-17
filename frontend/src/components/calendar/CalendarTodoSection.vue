<script setup>
import { computed, inject } from "vue";
import { ArrowUpRight, CalendarClock, CheckCircle2, Circle, ListChecks, Plus, ChevronRight } from "@lucide/vue";
const props = defineProps({ day: Object, summary: Boolean, full: Boolean });
const tools = inject("calendar-todos");
const groups = computed(() => {
  const { tasks, finished } = props.day;
  if (props.summary) return [{ label: "", rows: tasks.slice(0, 3) }];
  return [
    { label: "定时提醒", rows: tasks.filter((item) => item.time) },
    { label: "其他待办", rows: tasks.filter((item) => !item.time) },
    { label: "已完成", rows: props.full ? finished : [] },
  ].filter((group) => group.rows.length);
});
</script>

<template>
  <section v-if="tools.allowed" class="cal-tasks" :class="{ 'tasks-compact': summary }" aria-label="当天待办">
    <div class="ct-head">
      <strong
        >当天待办 <span v-if="tools.state === 'ready'">{{ day.tasks.length }}</span></strong
      >
      <button v-if="!tools.enabled" class="ct-link" @click="tools.begin('connect', day.date)">
        <ListChecks :size="16" /> 显示个人待办
      </button>
      <button v-else-if="tools.state === 'error'" class="ct-link" @click="tools.refreshTodos">
        重新读取
      </button>
      <button
        v-else
        class="ct-add"
        :disabled="tools.pending || tools.state !== 'ready'"
        aria-label="新建待办"
        @click="tools.begin('create', day.date)"
      >
        <Plus :size="15" />待办
      </button>
    </div>
    <template v-if="tools.enabled">
      <p v-if="!groups.some((g) => g.rows.length)" class="ct-empty">{{ day.empty }}</p>
      <template v-for="group in groups" :key="group.label">
        <div v-if="group.label" class="ct-group">
          {{ group.label }} <span>{{ group.rows.length }} 项</span>
        </div>
        <div
          v-for="item in group.rows"
          :key="item.id"
          :data-calendar-task="item.id"
          class="ct-row"
          :class="{ 'ct-finished': item.completed, 'ct-located': tools.highlight === item.id }"
        >
          <button
            class="ct-check"
            :aria-label="(item.completed ? '恢复' : '完成') + item.content"
            :aria-pressed="item.completed"
            :disabled="tools.pending"
            @click="tools.toggle(item)"
          >
            <component :is="item.completed ? CheckCircle2 : Circle" :size="19" />
          </button>
          <button
            class="ct-copy"
            :disabled="tools.pending"
            :aria-label="item.content + '，在个人待办中查看'"
            @click="tools.openTask(item)"
          >
            <b :class="{ truncate: summary }">{{ item.content }}</b>
            <small>{{ item.label }}{{ !item.completed && item.carryover_since ? " · 顺延" : "" }}</small>
          </button>
          <button
            v-if="!item.completed"
            class="ct-move"
            :disabled="tools.pending"
            :aria-label="'改期 ' + item.content"
            @click="tools.begin('move', day.date, item)"
          >
            <CalendarClock :size="15" />改期
          </button>
        </div>
      </template>
      <div class="ct-foot">
        <button
          v-if="tools.source"
          class="ct-link ct-open-day"
          :disabled="tools.pending"
          :aria-label="'在个人待办中查看当天 · ' + tools.source.name"
          title="在个人待办中查看当天"
          @click="tools.openDay(day.date)"
        >
          <span class="truncate">{{ tools.source.name }}</span><ArrowUpRight :size="14" />
        </button>
        <button
          v-if="!full && (day.finished.length || (summary && day.tasks.length > 3))"
          class="ct-link"
          :disabled="tools.pending"
          @click="tools.begin('list', day.date)"
        >
          {{ summary && day.tasks.length > 3 ? "全部待办" : "已完成 " + day.finished.length
          }}<ChevronRight :size="14" />
        </button>
      </div>
    </template>
  </section>
</template>
