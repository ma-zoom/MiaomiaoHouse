import { computed, nextTick, onScopeDispose, provide, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { createPersonalTodo, getPersonalTodo, updatePersonalTodo } from "../../api/client.js";
import { dismissAppToast, showAppToast } from "../../utils/appToast.js";
import { dateName } from "../../utils/calendarDates.js";
import { todoTarget } from "../../utils/todoBridge.js";

export function useCalendarTodos(props, sources, navigation, modal, emit) {
  const { state, source, enabled, tasks, completed, applyTodo, refreshTodos, revoke } = sources;
  const { date, view, focusTodo, go, reveal } = navigation;
  const route = useRoute();
  const editor = ref(null),
    highlight = ref(0),
    pending = ref(false);
  const toast = "calendar-task";
  let disposed = false;
  let controller;
  const tell = (message, options = {}) => showAppToast(message, { key: toast, ...options });
  onScopeDispose(() => {
    disposed = true;
    dismissAppToast(toast);
  });
  function close() {
    editor.value = null;
    modal.value = "";
  }
  function begin(mode, day, item = null) {
    if (!props.canReadTodos || pending.value) return;
    if (!enabled.value) {
      modal.value = "settings";
      return;
    }
    if (!source.value || state.value !== "ready") {
      if (state.value === "error") refreshTodos();
      return;
    }
    editor.value = { mode, day, item, workspace: source.value.id };
    modal.value = "todo";
  }
  function openDay(day, item = null) {
    if (!props.canReadTodos || pending.value) return;
    close();
    emit("navigate", "personal-todo", {
      query: {
        ...(item ? todoTarget(item) : { date: day }),
        fromCalendar: view.value,
        originDate: date.value,
      },
    });
  }
  function resetScope() {
    highlight.value = 0;
    focusTodo.value = null;
    revoke();
    nextTick(() => {
      if (!disposed) tell("待办工作区已变化，请在显示设置中重新确认。");
    });
  }
  watch(enabled, (allowed) => {
    if (!allowed) {
      if (editor.value) editor.value.revoked = true;
      if (modal.value === "todo") close();
      editor.value = null;
      highlight.value = 0;
      focusTodo.value = null;
      dismissAppToast(toast);
    }
  });
  watch(date, () => {
    highlight.value = 0;
  });
  watch(modal, (kind, old) => {
    if (old === "settings" && !enabled.value) focusTodo.value = null;
    if (old === "todo" && kind !== "todo") editor.value = null;
  });

  async function locate() {
    const target = focusTodo.value;
    if (
      props.unifiedAgenda ||
      !target ||
      target.date !== date.value ||
      !props.canReadTodos ||
      route.query.todoId ||
      modal.value
    )
      return;
    if (!enabled.value) {
      modal.value = "settings";
      return;
    }
    if (state.value !== "ready") return;
    focusTodo.value = null;
    if (Number(source.value?.id) !== target.workspace) return tell("此待办不在当前工作区。");
    const matches = (rows) => rows.get(date.value)?.some((row) => row.id === target.id);
    if (!matches(tasks.value) && !matches(completed.value)) {
      try {
        const { item } = await getPersonalTodo(props.sessionToken, target.id, target.workspace);
        if (disposed || date.value !== target.date || view.value !== "day" || !enabled.value) return;
        if (item.todo_date !== date.value) {
          focusTodo.value = { ...target, date: item.todo_date };
          await go("day", item.todo_date);
          return;
        }
        applyTodo(item);
      } catch {
        if (!disposed) tell("待办已删除或暂时无法访问。");
        return;
      }
    }
    highlight.value = target.id;
    if (matches(completed.value)) begin("list", date.value);
    await nextTick();
    const selector = '[data-calendar-task="' + target.id + '"]';
    if (modal.value === "todo")
      document.querySelector(".cal-todo-dialog " + selector)?.scrollIntoView({ block: "nearest" });
    else reveal(selector);
  }
  watch([focusTodo, state, modal, () => route.fullPath], locate, { immediate: true, flush: "post" });

  // 所有修改等待服务器确认再回写。重复点击、过期响应、工作区切换都不应覆盖当前清单。
  async function save(item, patch) {
    if (pending.value || !enabled.value || !source.value) return;
    const workspaceId = item?.workspace_id ?? editor.value?.workspace;
    if (Number(workspaceId) !== Number(source.value.id)) return resetScope();
    pending.value = true;
    controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const body = { ...patch, expectedWorkspaceId: workspaceId };
      const result = item
        ? await updatePersonalTodo(
            props.sessionToken,
            item.id,
            { ...body, revision: item.revision },
            controller.signal,
          )
        : await createPersonalTodo(props.sessionToken, body, controller.signal);
      if (disposed || !enabled.value) return;
      if (Number(result.item?.workspace_id) !== Number(source.value?.id)) return resetScope();
      applyTodo(result.item);
      dismissAppToast(toast);
      return result.item;
    } catch (error) {
      if (disposed) return;
      if (error.status === 403 || error.data?.code === "TODO_WORKSPACE_CHANGED") return resetScope();
      if ([404, 409].includes(error.status)) refreshTodos();
      throw error;
    } finally {
      clearTimeout(timer);
      pending.value = false;
    }
  }
  async function toggle(item) {
    if (editor.value) editor.value.error = "";
    try {
      const result = await save(item, { completed: !item.completed });
      if (result?.completed && !modal.value) {
        tell("待办已完成", { actionLabel: "撤销", onAction: () => toggle(result) });
      }
    } catch (error) {
      const message = error.status === 409 ? "这条待办刚刚有变化，请核对后再操作。" : error.message;
      if (editor.value) editor.value.error = message;
      else tell(message, { type: "error" });
    }
  }
  async function submit(item, patch) {
    const result = await save(item, patch);
    if (!result) return;
    close();
    if (item && item.todo_date !== result.todo_date) {
      const day = result.todo_date;
      tell("已改至 " + dateName(day), {
        actionLabel: "查看当天",
        onAction: () => go("day", day),
      });
    }
    return result;
  }
  const bridge = reactive({
    allowed: computed(() => props.canReadTodos),
    state,
    source,
    enabled,
    pending,
    highlight,
    begin,
    toggle,
    openDay,
    openTask: (item) => openDay(item.todo_date, item),
    refreshTodos,
  });
  provide("calendar-todos", bridge);
  return { todoEditor: editor, submitTodo: submit, todoBusy: pending, openDay };
}
