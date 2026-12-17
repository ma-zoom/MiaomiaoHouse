<script setup>
import { computed, inject } from "vue";
import {
  CalendarClock,
  CalendarDays,
  Plus,
  ArrowUpRight,
  CheckCircle2,
  Circle,
  ChevronRight,
  Repeat2,
  Bell,
  Settings2,
} from "@lucide/vue";
import { scopeText } from "../../utils/agendaItems.js";
const props = defineProps({ day: Object, untimed: Boolean, embedded: Boolean });
const agenda = inject("calendar-agenda"),
  tools = inject("calendar-todos");
const rows = computed(() => (props.untimed ? props.day.tasks : props.day.arrangements));
function edit(row) {
  if (row.task) tools.openTask(row.task);
  else agenda.edit(row);
}
function toggle(row) {
  if (row.task) tools.toggle(row.task);
  else agenda.toggle(row.entry);
}
function caption(row) {
  const e = row.entry;
  if (!e)
    return row.task ? [row.label, tools.source?.name].filter(Boolean).join(" · ") : row.label + " · 私人日程";
  const at = e.reminder?.at;
  const remind =
    e.kind === "date" && at && e.reminder.state !== "canceled"
      ? (at.startsWith(e.date) ? "" : at.slice(5, 10) + " ") + at.slice(11, 16) + " 提醒"
      : null;
  return [
    remind ?? row.label,
    scopeText(e),
    e.status === "unmarked" ? "历史未标记" : e.status === "done" ? "已完成" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
</script>
<template>
  <section
    class="ag-rows"
    :class="{ 'ag-embedded': embedded, 'cal-tasks': untimed }"
    :aria-label="untimed ? '未定时事项' : '当天事项'"
  >
    <div class="ag-head" v-if="!embedded">
      <strong
        >{{ untimed ? "未定时" : "当天事项" }} <span>{{ rows.length }}</span></strong
      >
      <button v-if="day.eventState === 'error'" type="button" @click="agenda.refresh">重试</button>
      <button
        v-else-if="agenda.unified"
        type="button"
        aria-label="添加当天事项"
        @click="agenda.addTask(day.date)"
      >
        <Plus :size="16" />添加
      </button>
      <button
        v-else-if="tools.enabled"
        class="ct-add"
        type="button"
        :disabled="tools.state !== 'ready'"
        aria-label="新建待办"
        @click="tools.begin('create', day.date)"
      >
        <Plus :size="16" />待办
      </button>
    </div>
    <p class="ag-empty" v-if="!rows.length">
      {{
        day.eventState === "pending"
          ? "读取中…"
          : day.eventState === "error"
            ? "事项未能更新"
            : untimed
              ? "没有未定时事项"
              : "当天暂无事项"
      }}
    </p>
    <div
      v-for="row in rows"
      :key="row.key"
      class="ag-row"
      :class="{ 'is-done': row.status === 'done', 'is-focused': agenda.pinpoint === row.key }"
      :data-occurrence="row.key"
      :data-calendar-task="row.task?.id"
    >
      <span v-if="row.legacyEvent" class="ag-event"><CalendarDays :size="18" /></span>
      <button
        v-else
        type="button"
        class="ag-check"
        :disabled="agenda.busy || tools.pending"
        :aria-label="(row.status === 'done' ? '恢复' : '完成') + row.title"
        :aria-pressed="row.status === 'done'"
        @click="toggle(row)"
      >
        <component :is="row.status === 'done' ? CheckCircle2 : Circle" :size="19" />
      </button>
      <button type="button" class="ag-content" :aria-label="'查看' + row.title" @click="edit(row)">
        <b>{{ row.title }}</b>
        <small
          ><span>{{ caption(row) }}</span
          ><Repeat2
            v-if="row.entry?.repeat && row.entry.repeat !== 'none'"
            :size="12"
            aria-label="重复" /><Bell
            v-if="row.entry?.reminder && row.entry.reminder.state !== 'canceled'"
            :size="12"
            aria-label="提醒"
        /></small>
      </button>
      <button
        v-if="row.task && !row.task.completed"
        class="ct-move"
        :aria-label="'改期 ' + row.title"
        @click="tools.begin('move', day.date, row.task)"
      >
        <CalendarClock :size="16" />
      </button>
      <ChevronRight v-else-if="!embedded" :size="15" aria-hidden="true" />
    </div>
    <div class="ag-foot ct-foot" v-if="!embedded && tools.allowed">
      <button v-if="!tools.enabled" class="ct-link" @click="agenda.settings">
        <Settings2 :size="15" />显示个人待办
      </button>
      <button v-else-if="tools.source" class="ct-link" type="button" @click="tools.openDay(day.date)">
        <span class="truncate">{{ tools.source.name }}</span
        ><ArrowUpRight :size="15" />
      </button>
      <button
        v-if="!agenda.unified && tools.enabled && (day.tasks.length > 3 || day.finished.length)"
        type="button"
        class="ct-link"
        @click="tools.begin('list', day.date)"
      >
        管理待办
      </button>
    </div>
  </section>
</template>
<style scoped>
.ag-rows {
  padding: 4px 16px 12px;
  color: var(--ink);
  min-width: 0;
}
.ag-rows.ag-embedded {
  padding: 0;
}
.ag-head,
.ag-row,
.ag-foot,
.ag-head strong,
.ag-content small {
  display: flex;
  align-items: center;
}
.ag-head {
  justify-content: space-between;
  min-height: 46px;
  gap: 6px;
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--paper);
}
.ag-head strong {
  font-size: 15px;
  gap: 8px;
}
.ag-head strong span {
  border-radius: 20px;
  color: var(--chip-ink);
  background: var(--chip);
  font-size: 12px;
  min-width: 23px;
  text-align: center;
  padding: 2px 6px;
}
.ag-rows button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 42px;
  cursor: pointer;
  border: 0;
  border-radius: 10px;
  background: none;
  color: var(--blue);
  font-size: 13px;
  font-weight: 600;
}
.ag-rows button:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: -2px;
}
.ag-row {
  min-height: 48px;
  border-bottom: 1px solid var(--line);
  color: var(--secondary);
  padding-right: 4px;
  scroll-margin: 52px 0;
}
.ag-row.is-focused,
.ag-row:hover {
  border-radius: 10px;
  background: var(--selected);
}
.ag-event,
.ag-rows .ag-check {
  display: grid;
  place-items: center;
  min-width: 38px;
  width: 38px;
  height: 44px;
  padding: 0;
  color: var(--teal);
  flex: none;
}
.ag-event {
  color: var(--blue);
}
.ag-rows .ag-content {
  min-width: 0;
  flex: 1;
  align-items: stretch;
  flex-direction: column;
  text-align: left;
  min-height: 44px;
  padding: 4px 6px;
  gap: 1px;
  color: var(--ink);
}
.ag-content b {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.ag-content small {
  color: var(--secondary);
  font-size: 12px;
  font-weight: 400;
  gap: 6px;
  line-height: 1.45;
  flex-wrap: wrap;
}
.is-done .ag-content b {
  text-decoration: line-through;
  color: var(--secondary);
}
.ag-foot {
  justify-content: space-between;
  padding-top: 4px;
  gap: 8px;
}
.ag-foot button {
  min-width: 0;
}
.ag-empty {
  font-size: 13px;
  color: var(--secondary);
  padding: 12px 0;
  margin: 0;
}
@media (max-width: 820px) {
  .ag-rows {
    padding: 0 12px 8px;
  }
  .ag-rows button {
    min-height: 44px;
  }
  .ag-rows .ag-check {
    min-width: 44px;
  }
  .ag-head {
    position: static;
  }
  .ag-embedded .ag-content {
    padding-inline: 1px;
  }
  .ag-embedded .ag-content b {
    font-size: 13px;
  }
}
</style>
