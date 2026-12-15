import { computed, ref, shallowRef, watch, onScopeDispose } from "vue";
import { getHolidayOverrides, getPersonalTodoWorkspace, getPersonalTodos } from "../../api/client.js";
import { showAppToast, dismissAppToast } from "../../utils/appToast.js";
import { listenForTodos } from "../../utils/todoBridge.js";
import { HOLIDAY_CHANGE_KEY } from "../../utils/calendarHolidays.js";
import { groupCalendarTodos } from "../../utils/calendarTodos.js";

// 每个来源只接受最新一次请求。撤权、切换日期或卸载都使先前的响应失效。
function useSource(key, request, message, onForbidden) {
  const value = shallowRef(null),
    status = ref("idle");
  const revision = ref(0);
  const retry = () => revision.value++;
  watch(
    [key, revision],
    async ([id], [previous], onCleanup) => {
      dismissAppToast(message);
      if (!id || id !== previous) value.value = null;
      status.value = id ? "pending" : "idle";
      if (!id) return;
      const controller = new AbortController();
      let current = true;
      const timer = setTimeout(() => controller.abort(), 15000);
      onCleanup(() => {
        current = false;
        clearTimeout(timer);
        controller.abort();
      });
      try {
        const result = await request(id, controller.signal);
        if (!current) return;
        value.value = result;
        status.value = "ready";
      } catch (error) {
        if (!current) return;
        if (error?.status === 403 && onForbidden) {
          value.value = null;
          onForbidden();
        }
        status.value = "error";
        if (error?.status !== 401)
          showAppToast(message, { type: "error", key: message, actionLabel: "重试", onAction: retry });
      } finally {
        clearTimeout(timer);
      }
    },
    { immediate: true, flush: "sync" },
  );
  onScopeDispose(() => dismissAppToast(message));
  return { value, status, retry };
}

export function useCalendarSources(props, range, settingsOpen, showItems) {
  // AppShell 在会话或账号变化时重新挂载页面。
  const prefix = "calendar:" + props.storageScope + ":";
  function read(name) {
    try {
      return localStorage.getItem(prefix + name) || "";
    } catch {
      return "";
    }
  }
  function save(name, value) {
    try {
      localStorage.setItem(prefix + name, value);
      return true;
    } catch {
      return false;
    }
  }
  const lunar = ref(read("lunar") !== "off");
  const homeItems = ref(read("homeItems") === "on");
  const active = computed(() => showItems ? showItems.value : homeItems.value && !!props.canOpenCalendar);
  const optedId = ref(props.canReadTodos ? read("workspace") : "");
  const overrides = useSource(
    () => props.canReadOverrides && props.sessionToken,
    async (token, signal) => {
      const { items } = await getHolidayOverrides(token, signal);
      if (!Array.isArray(items)) throw new Error("Invalid overrides");
      return new Map(
        items.filter((item) => ["holiday", "workday"].includes(item.type)).map((item) => [item.date, item]),
      );
    },
    "系统班休未能更新，当前仅显示年度安排",
  );
  function applyRule(date, item) {
    const rules = new Map(overrides.value.value);
    if (item) rules.set(date, item);
    else rules.delete(date);
    overrides.value.value = rules;
    if (overrides.status.value !== "ready") overrides.retry();
    try {
      localStorage.setItem(HOLIDAY_CHANGE_KEY, Date.now() + "-" + Math.random());
    } catch {
      // 当前页已更新，其他页面下次激活时会重新读取。
    }
  }
  function onStorage(event) {
    if (event.key === HOLIDAY_CHANGE_KEY) overrides.retry();
    if (event.key === prefix + "homeItems") homeItems.value = read("homeItems") === "on";
    if (event.key === prefix + "lunar") lunar.value = read("lunar") !== "off";
    if (event.key === prefix + "workspace" && props.canReadTodos) optedId.value = read("workspace");
  }
  window.addEventListener("storage", onStorage);
  onScopeDispose(() => window.removeEventListener("storage", onStorage));
  const workspace = useSource(
    () => props.canReadTodos && (settingsOpen.value || (active.value && !!optedId.value)) && props.sessionToken,
    async (token, signal) => {
      const result = await getPersonalTodoWorkspace(token, signal);
      if (!result?.workspace?.id) throw new Error("Invalid workspace");
      return result.workspace;
    },
    "未能读取待办工作区",
    revoke,
  );
  const source = workspace.value;
  const enabled = computed(() => props.canReadTodos && !!optedId.value);
  function revoke() {
    optedId.value = "";
    save("workspace", "");
  }
  watch(
    source,
    (ws) => {
      if (ws && optedId.value && String(ws.id) !== optedId.value) revoke();
    },
    { flush: "sync" },
  );
  watch(
    () => props.canReadTodos,
    (allowed) => {
      if (!allowed) revoke();
    },
    { flush: "sync" },
  );
  const todos = useSource(
    () => active.value && !props.unifiedAgenda && enabled.value && String(source.value?.id) === optedId.value && range.value,
    async (interval, signal) => {
      const [start, end] = interval.split("/");
      const id = optedId.value;
      const result = await getPersonalTodos(props.sessionToken, start, end, signal);
      if (signal.aborted) throw new Error("Aborted");
      if (!result?.workspaceId || !Array.isArray(result.items)) throw new Error("Invalid todos");
      if (String(result.workspaceId) !== id) {
        revoke();
        workspace.retry();
        return null;
      }
      return result.items;
    },
    "待办未能更新",
    revoke,
  );
  const grouped = (completed) =>
    computed(() => {
      if (!enabled.value || !range.value || !todos.value.value) return new Map();
      const [start, end] = range.value.split("/");
      return groupCalendarTodos(todos.value.value, optedId.value, start, end, completed);
    });
  function applyTodo(item) {
    if (!enabled.value || String(item.workspace_id) !== optedId.value || !todos.value.value) return;
    const rows = todos.value.value.filter((row) => row.id !== item.id);
    const [start, end] = range.value.split("/");
    if (item.todo_date >= start && item.todo_date <= end) rows.push(item);
    todos.value.value = rows.sort(
      (a, b) => (a.quadrant ?? 0) - (b.quadrant ?? 0) || a.sort_order - b.sort_order || a.id - b.id,
    );
    if (todos.status.value !== "ready") todos.retry();
  }
  function refreshTodos() {
    if (!enabled.value) return;
    workspace.retry();
    todos.retry();
  }
  onScopeDispose(listenForTodos(refreshTodos));
  watch([workspace.status, todos.status], ([ws, list]) => {
    if (ws === "error" || list === "error") todos.value.value = null;
  });
  const state = computed(() =>
    !enabled.value
      ? "hidden"
      : workspace.status.value === "error"
        ? "error"
        : source.value
          ? todos.status.value
          : workspace.status.value,
  );
  function update(name, checked) {
    if (name === "homeItems") {
      if (!save(name, checked ? "on" : "off")) return false;
      homeItems.value = checked;
    } else if (name === "lunar") {
      if (!save(name, checked ? "on" : "off")) return false;
      lunar.value = checked;
    } else {
      if (!props.canReadTodos || (checked && !source.value)) return false;
      const id = checked ? String(source.value.id) : "";
      if (!save("workspace", id)) return false;
      optedId.value = id;
    }
    return true;
  }
  function refresh() {
    overrides.retry();
    refreshTodos();
  }
  return {
    lunar,
    homeItems,
    active,
    source,
    enabled,
    state,
    update,
    refresh,
    rules: overrides.value,
    ruleState: overrides.status,
    retryRules: overrides.retry,
    applyRule,
    workspaceState: workspace.status,
    retryWorkspace: workspace.retry,
    tasks: grouped(false),
    completed: grouped(true),
    applyTodo,
    refreshTodos,
    revoke,
  };
}
