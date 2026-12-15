import { computed, ref, shallowRef, watch, onScopeDispose } from "vue";
import { agendaQuery, agendaWindow } from "../../utils/agendaItems.js";
import { listenForTodos } from "../../utils/todoBridge.js";
import { getAgenda, getCalendarEvents } from "../../api/client.js";
import { showAppToast, dismissAppToast } from "../../utils/appToast.js";
import { dailyEvents } from "../../utils/calendarEventLayout.js";

export function useCalendarEvents(props, date, range, sources) {
  const interval = computed(() => {
    if (!sources.active.value || props.canOpenCalendar === false) return "";
    return range.value || date.value.slice(0, 4) + "-01-01/" + date.value.slice(0, 4) + "-12-31";
  });
  const groups = shallowRef(new Map()),
    marked = shallowRef(new Set());
  const tasks = shallowRef(new Map());
  const visibleWorkspace = computed(() =>
    props.unifiedAgenda && sources.enabled.value && sources.workspaceState.value !== "error"
      ? sources.source.value?.id || null
      : null,
  );
  const status = ref("pending"),
    reload = ref(0);
  const refresh = () => reload.value++;
  const errorKey = "calendar-event-window";
  watch(
    [interval, reload, visibleWorkspace],
    async ([key, , workspace], [previous, , oldWorkspace], cleanup) => {
      if (key !== previous || workspace !== oldWorkspace) {
        tasks.value = new Map();
        groups.value = new Map();
        marked.value = new Set();
      }
      if (!key) {
        status.value = "hidden";
        dismissAppToast(errorKey);
        return;
      }
      const controller = new AbortController();
      let active = true;
      const timer = setTimeout(() => controller.abort(), 15000);
      cleanup(() => {
        active = false;
        clearTimeout(timer);
        controller.abort();
      });
      status.value = "pending";
      dismissAppToast(errorKey);
      const [from, to] = key.split("/");
      const summary = !range.value;
      try {
        const data = props.unifiedAgenda
          ? await getAgenda(
              props.sessionToken,
              agendaQuery("calendar", from, to, workspace, summary),
              controller.signal,
            )
          : await getCalendarEvents(props.sessionToken, from, to, summary, controller.signal);
        if (!active) return;
        if (props.unifiedAgenda && String(workspace) !== String(data.workspaceId)) {
          sources.revoke();
          sources.retryWorkspace();
          showAppToast("清单权限已变化，请在显示设置中重新确认。", { type: "info", key: errorKey });
          return;
        }
        if (summary) {
          if (!Array.isArray(data.days)) throw new Error();
          marked.value = new Set(props.unifiedAgenda ? data.days.map((day) => day.date) : data.days);
        } else {
          if (!Array.isArray(data.items)) throw new Error();
          if (props.unifiedAgenda) {
            const result = agendaWindow(data.items, from, to);
            groups.value = result.groups;
            tasks.value = result.tasks;
            marked.value = result.marked;
          } else {
            groups.value = dailyEvents(data.items, from, to);
            marked.value = new Set(groups.value.keys());
          }
        }
        status.value = "ready";
      } catch {
        if (!active) return;
        if (props.unifiedAgenda) {
          groups.value = new Map();
          tasks.value = new Map();
          marked.value = new Set();
        }
        status.value = "error";
        showAppToast(props.unifiedAgenda ? "事项未能更新，请重试" : "日程未能更新，请重试", {
          key: errorKey,
          type: "error",
          actionLabel: "重试",
          onAction: refresh,
        });
      } finally {
        clearTimeout(timer);
      }
    },
    { immediate: true },
  );
  onScopeDispose(() => dismissAppToast(errorKey));
  if (props.unifiedAgenda) onScopeDispose(listenForTodos(refresh));
  else {
    const changed = (event) => {
      if (event.key === "calendar-events:changed") refresh();
    };
    window.addEventListener("storage", changed);
    onScopeDispose(() => window.removeEventListener("storage", changed));
  }
  return { groups, tasks, marked, eventState: status, refreshEvents: refresh };
}
