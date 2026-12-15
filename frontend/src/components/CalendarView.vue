<script setup>
import { computed, nextTick, onMounted, onUnmounted, provide, reactive, ref, watch } from "vue";
import {
  Calculator,
  CalendarDays,
  CalendarClock,
  CalendarCheck2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  SlidersHorizontal,
} from "@lucide/vue";
import { useRoute, useRouter } from "vue-router";
import AgendaEditor from "./agenda/AgendaEditor.vue";
import { useAgendaActions } from "./agenda/useAgendaActions.js";
import { calendarRows, monthPreviews } from "../utils/agendaItems.js";
import { getLegacyAgendaEntry } from "../api/client.js";
import { showAppToast } from "../utils/appToast.js";
import CalendarTodoDialog from "./calendar/CalendarTodoDialog.vue";
import { useCalendarTodos } from "./calendar/useCalendarTodos.js";
import CalendarEventDialog from "./calendar/CalendarEventDialog.vue";
import { useCalendarData } from "./calendar/useCalendarData.js";
import CalendarYear from "./calendar/CalendarYear.vue";
import CalendarMonth from "./calendar/CalendarMonth.vue";
import CalendarWeek from "./calendar/CalendarWeek.vue";
import CalendarAlmanac from "./calendar/CalendarAlmanac.vue";
import { getScopedStorageItem, setScopedStorageItem } from "../utils/userStorage.js";
import { solarTerms } from "../utils/calendarAlmanac.js";
import { monthStats as countMonth, workday, nextBreak } from "../utils/calendarWorkdays.js";
import CalendarDay from "./calendar/CalendarDay.vue";
import CalendarDialog from "./calendar/CalendarDialog.vue";
import { useCalendarNavigation } from "./calendar/useCalendarNavigation.js";
import CalendarHolidays from "./calendar/CalendarHolidays.vue";
import { calendarViews, weekdays, weekday, rangeLabel, dateName } from "../utils/calendarDates.js";
import { annualNotices, annualRule, calendarDayLabels, policyName } from "../utils/calendarHolidays.js";

const props = defineProps({
  sessionToken: String,
  storageScope: String,
  unifiedAgenda: Boolean,
  canReadTodos: Boolean,
  canReadOverrides: Boolean,
  canManageHolidays: Boolean,
});
const emit = defineEmits(["navigate"]);
const root = ref(null),
  pane = ref(null),
  modal = ref(""),
  compact = ref(window.innerWidth <= 820);
const route = useRoute(), router = useRouter();
const showItems = ref(getScopedStorageItem("calendar:mode", props.storageScope) === "schedule");
// 通知、具体事项定位优先打开日程，但保留平时看日期的偏好。
watch(() => [route.query.agendaKey, route.query.agendaNotice, route.query.todoId, route.query.schedule === "1"], targets => {
  if (targets.some(Boolean)) showItems.value = true;
}, { immediate: true, flush: "sync" });
function toggleMode() {
  showItems.value = !showItems.value;
  setScopedStorageItem("calendar:mode", props.storageScope, showItems.value ? "schedule" : "almanac");
  if (pane.value) pane.value.scrollTop = 0;
}
const navigation = useCalendarNavigation(props.storageScope, pane, modal);
const { date, view, grid, week, range, today, step, goToday, go, tick, reveal, restoreList } = navigation;
const { sources, groups, tasks, marked, state, eventState, refreshEvents, refresh } = useCalendarData(
  props,
  date,
  range,
  computed(() => modal.value === "settings"),
  showItems,
);
const {
  lunar,
  homeItems,
  source,
  enabled,
  update,
  applyRule,
  retryRules,
  rules,
  ruleState,
  workspaceState,
  retryWorkspace,
  completed,
} = sources;
const { todoEditor, submitTodo, todoBusy, openDay } = useCalendarTodos(props, sources, navigation, modal, emit);
defineExpose({ openTodos: () => openDay(date.value) });
const monthInfo = computed(() => countMonth(date.value.slice(0, 7), rules.value));
const nextHoliday = computed(() => nextBreak(date.value, rules.value));
const almanac = computed(() => showItems.value ? null : {
  month: monthInfo.value, nextHoliday: nextHoliday.value,
  estimated: monthInfo.value.estimated || ruleState.value !== "ready", today: today.value, lunar: lunar.value,
});
const activeWorkspace = computed(() =>
  enabled.value && source.value && workspaceState.value !== "error" ? source.value : null,
);
const agenda = useAgendaActions(props, "calendar", activeWorkspace, refreshEvents, (target) =>
  go(view.value, target),
);
const { editor: agendaEditor } = agenda;
const pinpoint = ref("");
function locateInList(entry) {
  agenda.close();
  emit("navigate", "personal-todo", {
    query: {
      date: entry.date,
      agendaKey: entry.occurrenceKey,
      fromCalendar: view.value,
      originDate: date.value,
    },
  });
}
function locateRow(key) {
  if (pinpoint.value === key) return;
  pinpoint.value = key;
  nextTick(() => {
    const el = [...(pane.value?.querySelectorAll("[data-occurrence]") ?? [])].find(
      (n) => n.dataset.occurrence === key,
    );
    if (el) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    else if (!agendaEditor.value) {
      // 全天区超出两项或时段重叠折叠时，直接打开被定位的事项。
      const hidden = day.value.arrangements.find((row) => row.key === key);
      if (hidden?.entry) showEvent(hidden);
    }
  });
}
async function locateAgenda() {
  if (!props.unifiedAgenda || eventState.value !== "ready" || modal.value || route.name !== "calendar")
    return;
  const old = navigation.focusTodo.value;
  if (old && !route.query.todoId) {
    if (!enabled.value) {
      modal.value = "settings";
      return;
    }
    if (!activeWorkspace.value) return;
    navigation.focusTodo.value = null;
    if (old.workspace !== Number(activeWorkspace.value.id))
      return showAppToast("该待办不在当前清单。", "info");
    try {
      const { entry } = await getLegacyAgendaEntry(props.sessionToken, "todo", old.id, {
        workspaceId: old.workspace,
      });
      if (date.value !== old.date || !enabled.value || old.workspace !== Number(activeWorkspace.value?.id))
        return;
      if (entry.date !== date.value) {
        await router.replace({
          name: "calendar",
          query: { view: "day", date: entry.date, agendaKey: entry.occurrenceKey },
        });
      } else locateRow(entry.occurrenceKey);
    } catch {
      showAppToast("待办已删除或暂时无法访问。", "info");
    }
    return;
  }
  const key = route.query.agendaKey;
  if (typeof key !== "string") return;
  if (day.value.arrangements.some((row) => row.key === key)) locateRow(key);
  else if (props.canReadTodos && !enabled.value) modal.value = "settings";
}
watch([eventState, navigation.focusTodo, () => route.fullPath, activeWorkspace], locateAgenda, {
  flush: "post",
});
watch(date, () => {
  pinpoint.value = "";
});
provide(
  "calendar-agenda",
  reactive({
    unified: computed(() => props.unifiedAgenda),
    busy: agenda.busy,
    pinpoint,
    toggle: agenda.toggle,
    edit: showEvent,
    create: createEvent,
    addTask: (d) => agenda.create(d),
    settings: () => {
      modal.value = "settings";
    },
    refresh: refreshEvents,
    showList: (items) => eventList(items),
    locateInList,
  }),
);
const editor = ref(null);
const draftKey = "calendar:event-draft:" + props.storageScope;
function openEditor(context) {
  editor.value = context;
  modal.value = "event";
}
function createEvent(day = date.value, time = "") {
  if (props.unifiedAgenda) return agenda.create(day, time);
  openEditor({ date: day, time });
}
function showEvent(item) {
  if (props.unifiedAgenda) return agenda.open({ entry: item.entry ?? item });
  openEditor({ item });
}
function eventList(items) {
  if (props.unifiedAgenda)
    return agenda.open({
      items: items.map((row) => row.entry ?? row),
      date: date.value,
      visibility: "private",
    });
  openEditor({ items });
}
function saved({ event, method, original, scope }) {
  close();
  const target = event?.start.slice(0, 10);
  const stayOnSeries =
    original?.series && scope === "series" && original.series.start.slice(0, 10) === target;
  if (
    method !== "DELETE" &&
    target &&
    !stayOnSeries &&
    (method === "POST" || target !== original?.start.slice(0, 10))
  )
    go(view.value, target);
  refreshEvents();
}
const sourceName = computed(() => (enabled.value ? source.value?.name : ""));
// 时间轴初始定位与列表渲染完成后，再恢复返回前的各区域位置。
watch(
  [state, eventState, date, view],
  ([todos, events]) => {
    if (todos !== "pending" && events !== "pending") nextTick(restoreList);
  },
  { flush: "post" },
);
function close() {
  editor.value = null;
  modal.value = "";
}
// 手机周列表在日程和待办加载后会增高，对齐最终的目标日分组。
const pendingWeekDate = ref("");
function locateWeek() {
  if (!pendingWeekDate.value) return;
  if (compact.value && view.value === "week" && date.value === pendingWeekDate.value) {
    reveal('.daygroup[data-date="' + pendingWeekDate.value + '"]');
    if (state.value === "pending" || eventState.value === "pending") return;
  }
  pendingWeekDate.value = "";
}
watch([state, eventState, view, date], locateWeek, { flush: "post" });
async function select(nextDate) {
  close();
  await go(view.value, nextDate);
  await nextTick();
  if (date.value !== nextDate || !pane.value) return;
  if (showItems.value && view.value === "week" && compact.value) {
    pendingWeekDate.value = nextDate;
    locateWeek();
  } else if (view.value === "year") reveal(".mini.target");
  else {
    pane.value.scrollTop = 0;
    const cell = pane.value.querySelector(".dt.picked");
    if (cell && cell.getBoundingClientRect().bottom > pane.value.getBoundingClientRect().bottom)
      reveal(".dt.picked");
  }
}

function describe(key, annualOnly = false) {
  if (!key) return null;
  const custom = rules.value?.get(key),
    annual = annualRule(key),
    rule = custom || annual;
  const index = weekday(key),
    flag = rule?.type === "holiday" ? "off" : rule ? "on" : "";
  const selected = key === date.value,
    isToday = key === today.value;
  const base = {
    date: key,
    day: +key.slice(8),
    month: +key.slice(5, 7),
    flag,
    selected,
    today: isToday,
    style: {
      "has-event": showItems.value && marked.value.has(key),
      picked: selected,
      today: isToday,
      weekend: index >= 5,
      on: flag === "on",
      off: flag === "off",
    },
  };
  if (annualOnly) return base;
  const { festival: name, lunar: fullLunar, label } = calendarDayLabels(key, custom, lunar.value);
  const solar = !showItems.value && solarTerms(key.slice(0, 4)).find(t => t.date === key);
  const rows = showItems.value ? tasks.value?.get(key) || [] : [];
  const events = showItems.value ? groups.value.get(key) || [] : [];
  const arrangements = calendarRows(events, rows, completed.value.get(key) || [], props.unifiedAgenda);
  const notice = annualNotices[key.slice(0, 4)];
  const regular = workday(key, rules.value) ? "工作日" : "周末休息";
  const policy = policyName(rule) || (showItems.value
    ? (notice ? "无特殊班休安排" : "暂无该年班休安排")
    : regular + (notice ? "" : " · 暂无年度排班"));
  const shortPolicy = custom
    ? policy
    : flag === "on"
      ? "调休上班"
      : flag === "off"
        ? rule.name.replace(/节$/, "") + "假期"
        : name;
  const status = state.value === "error" ? "未能更新" : state.value === "ready" ? "" : "读取中…";
  return {
    ...base,
    annual,
    custom,
    notice,
    policy,
    shortPolicy,
    basis: custom ? "系统设置" : notice ? "年度安排" : "查看依据",
    mark: flag === "off" ? "休" : flag === "on" ? "班" : "",
    weekday: "周" + weekdays[index],
    longWeekday: "星期" + weekdays[index],
    lunar: fullLunar,
    festival: name,
    solar,
    label: solar && !custom && !name ? solar.name : label,
    unified: props.unifiedAgenda,
    arrangements,
    tasks: rows,
    finished: completed.value.get(key) || [],
    events,
    eventState: eventState.value,
    empty: status || "当天没有未完成待办",
    shortEmpty: status || "暂无待办",
    aria: [
      dateName(key),
      !showItems.value ? "" : props.unifiedAgenda ? arrangements.length + " 项安排" : events.length ? events.length + " 项日程" : "",
      "星期" + weekdays[index],
      fullLunar,
      name,
      solar?.name,
      policyName(rule),
      isToday ? "今天" : "",
      !props.unifiedAgenda && state.value === "ready" ? rows.length + " 项待办" : "",
    ]
      .filter(Boolean)
      .join("，"),
  };
}
// 跨年周用短日期保留两端的年份，给工具栏操作留出空间。
const heading = computed(() => {
  const crossYear = view.value === "week" && week.value[0].slice(0, 4) !== week.value[6].slice(0, 4);
  const label = rangeLabel(date.value, view.value, compact.value || crossYear);
  if (!compact.value) return label;
  // 窄屏只在年份后或周区间的两端之间换行，避免数字和单位拆开。
  const tight = label.replaceAll(" ", "");
  if (view.value === "week") return tight.replace("–", " –\u00a0");
  return view.value === "day" ? tight.replace("年", "年 ") : tight;
});
const day = computed(() => describe(date.value));
const days = computed(() => week.value.map((key) => describe(key)));
const cells = computed(() =>
  grid.value.map((c) => {
    const value = describe(c.date);
    if (value) {
      if (!compact.value) {
        value.previews = monthPreviews(value.events, value.tasks);
        if (value.previews.length) value.aria += "，" + value.previews.map((item) => item.title).join("，");
      }
      value.style.adj = !c.inMonth;
      value.style.festival = !!value.festival || !!value.solar;
    }
    return value;
  }),
);
let observer;
function resume(event) {
  if (event.type === "pageshow" && !event.persisted) return;
  if (document.visibilityState === "visible") {
    tick();
    refresh();
  }
}
let recovered = false;
watch([eventState, workspaceState], async () => {
  if (
    !props.unifiedAgenda ||
    recovered ||
    eventState.value !== "ready" ||
    route.query.agendaNotice ||
    route.query.todoId ||
    (enabled.value && !activeWorkspace.value)
  )
    return;
  recovered = true;
  await agenda.restore(route.query.agendaKey);
  if (!agendaEditor.value && !route.query.agendaKey) await agenda.restoreOldEvent(draftKey);
});
onMounted(() => {
  if (!props.unifiedAgenda)
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey));
      if (draft?.form && draft.clientId) openEditor({ draft });
    } catch {
      /* 浏览器可能不允许访问会话存储 */
    }
  const resize = () => {
    const width = root.value.clientWidth;
    // 笔记本扣除侧栏后仍可用分栏布局，手机横屏沿用触摸布局。
    compact.value =
      width < 760 ||
      (width < 830 && window.innerWidth < 980) ||
      window.matchMedia("(pointer: coarse) and (max-width: 960px) and (max-height: 500px)").matches;
  };
  resize();
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(resize);
    observer.observe(root.value);
  }
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", resume);
});
onUnmounted(() => {
  observer?.disconnect();
  document.removeEventListener("visibilitychange", resume);
  window.removeEventListener("pageshow", resume);
});
let start;
function swipeStart(event) {
  const touch = event.touches[0];
  start =
    event.touches.length === 1 && touch.clientX > 26 && touch.clientX < window.innerWidth - 26 ? touch : null;
}
function swipeEnd(event) {
  if (!start || event.touches.length) return;
  const touch = event.changedTouches[0],
    x = touch.clientX - start.clientX,
    y = touch.clientY - start.clientY;
  start = null;
  if (Math.abs(x) > 65 && Math.abs(x) > Math.abs(y) * 2) step(x < 0 ? 1 : -1);
}
</script>
<template>
  <section ref="root" aria-label="日历" class="calendar-page" :class="[compact ? 'phone' : 'desktop', view, { almanac: !showItems }]">
    <div class="tool">
      <div class="period">
        <button
          class="range"
          aria-haspopup="dialog"
          title="日期跳转"
          :aria-label="rangeLabel(date, view) + '，跳转日期'"
          @click="modal = 'date'"
        >
          <span>{{ heading }}</span
          ><ChevronDown :size="compact ? 14 : 16" />
        </button>
        <div class="arrows">
          <button :aria-label="'上一' + calendarViews[view]" @click="step(-1)">
            <ChevronLeft :size="19" />
          </button>
          <button :aria-label="'下一' + calendarViews[view]" @click="step(1)">
            <ChevronRight :size="19" />
          </button>
        </div>
        <button class="now" @click="goToday">今天</button>
      </div>
      <div class="segments" role="group" aria-label="日历视图">
        <button
          v-for="(label, key) in calendarViews"
          :key="key"
          :class="{ current: key === view }"
          :aria-pressed="key === view"
          @click="key !== view && go(key, date)"
        >
          {{ label }}
        </button>
      </div>
      <div class="schedule-tools">
        <button
          class="setting date-calc"
          aria-haspopup="dialog"
          aria-label="日期推算"
          title="日期推算、日期跳转与日期间隔"
          @click="modal = 'calculate'"
        >
          <Calculator :size="17" /><span>日期推算</span>
        </button>
        <button
          type="button"
          class="setting holiday-open"
          aria-haspopup="dialog"
          :aria-label="canManageHolidays ? '假期安排与管理设置' : '假期安排'"
          :title="canManageHolidays ? '假期安排与管理设置' : '假期安排'"
          @click="modal = 'holidays'"
        >
          <CalendarCheck2 :size="17" /><span>{{ compact ? "假期" : "假期安排" }}</span>
        </button>
        <div class="schedule-main">
          <button class="setting cal-mode" type="button" :aria-label="showItems ? '切换至万年历' : '切换至日程模式'"
            :title="showItems ? '切换至万年历' : '切换至日程模式'" @click="toggleMode">
            <component :is="showItems ? CalendarDays : CalendarClock" :size="17" />
            <span>{{ showItems ? '万年历' : '日程' }}</span>
          </button>
          <button
            v-if="showItems && view !== 'year'"
            class="schedule-add"
            :aria-label="unifiedAgenda ? '新建事项' : '新建日程'"
            @click="createEvent()"
          >
            <Plus :size="18" /><span v-if="!compact">{{ unifiedAgenda ? "新建事项" : "新建日程" }}</span>
          </button>
          <button class="setting" aria-label="显示设置" title="显示设置" @click="modal = 'settings'">
            <SlidersHorizontal :size="18" /><span v-if="!compact">显示设置</span>
          </button>
        </div>
      </div>
    </div>
    <div
      ref="pane"
      class="cal-pane"
      @touchstart.passive="swipeStart"
      @touchend.passive="swipeEnd"
      @touchcancel="start = null"
    >
      <CalendarYear
        v-if="view === 'year'"
        :unified="unifiedAgenda"
        :today="today"
        :date="date"
        :describe="describe"
        :almanac="!showItems"
        @go="go"
      />
      <CalendarMonth
        v-else-if="view === 'month'"
        :cells="cells"
        :almanac="almanac"
        @holidays="modal = 'holidays'"
        :day="day"
        :compact="compact"
        :status="state"
        :source="sourceName"
        @go="go"
        @policy="modal = 'policy'"
        @event="showEvent"
        @list="eventList"
      />
      <CalendarAlmanac
        v-else-if="almanac"
        :view="view" :day="day" :days="days" :info="almanac"
        @go="go" @policy="modal = 'policy'" @holidays="modal = 'holidays'"
      />
      <CalendarWeek
        v-else-if="view === 'week'"
        :days="days"
        @create="createEvent"
        :compact="compact"
        :status="state"
        :source="sourceName"
        @go="go"
        @event="showEvent"
        @list="eventList"
        @jump="select"
      />
      <CalendarDay
        v-else
        :days="days"
        @create="createEvent"
        :day="day"
        :compact="compact"
        :status="state"
        :source="sourceName"
        @go="go"
        @policy="modal = 'policy'"
        @event="showEvent"
        @list="eventList"
      />
    </div>
    <AgendaEditor
      v-if="agendaEditor"
      :key="agendaEditor.serial"
      :context="agendaEditor"
      :token="sessionToken"
      :can-locate="canReadTodos"
      @choose="showEvent"
      @saved="agenda.changed"
      @refresh="refreshEvents"
      @close="agenda.close"
      @locate="locateInList"
    />
    <CalendarEventDialog
      v-if="modal === 'event'"
      :context="editor"
      :token="sessionToken"
      :draft-key="draftKey"
      @saved="saved"
      @close="close"
      @refresh="refreshEvents"
    />
    <CalendarTodoDialog
      v-else-if="modal === 'todo' && todoEditor"
      :key="todoEditor.mode"
      :editor="todoEditor"
      :day="describe(todoEditor.day)"
      :source="source"
      :token="sessionToken"
      :busy="todoBusy"
      :storage-scope="storageScope"
      :submit-todo="submitTodo"
      @close="close"
    />
    <CalendarHolidays
      v-else-if="modal === 'holidays'"
      :date="date"
      :rules="rules"
      :state="ruleState"
      :can-manage="canManageHolidays"
      :token="sessionToken"
      @changed="applyRule"
      @retry="retryRules"
      @select="select"
      @close="close"
    />
    <CalendarDialog
      v-else-if="modal"
      :kind="modal"
      :unified-agenda="unifiedAgenda"
      :today="today"
      :day="day"
      :lunar="lunar"
      :enabled="enabled"
      :rules="rules"
      :home-items="homeItems"
      :allowed="canReadTodos"
      :workspace="source"
      :workspace-state="workspaceState"
      :rule-state="ruleState"
      :update="update"
      @close="close"
      @select="select"
      @retry="retryWorkspace"
      @holidays="modal = 'holidays'"
    />
  </section>
</template>
<style src="./calendar/calendar.css"></style>
<style src="./calendar/events.css"></style>
<style src="./calendar/todos.css"></style>
<style src="./calendar/desktop.css"></style>
<style src="./calendar/almanac.css"></style>
