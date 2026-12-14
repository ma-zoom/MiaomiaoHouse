import { computed, shallowRef, ref, onScopeDispose, watch } from "vue";
import { getAgendaEntry, getLegacyAgendaEntry, saveAgenda } from "../../api/client.js";
import { agendaAccess, agendaTarget } from "../../utils/agendaItems.js";
import { editorDraftKey, initialForm } from "../../utils/agendaForm.js";
import { fromForm } from "../../utils/calendarEventLayout.js";
import { todoRequestId } from "../../utils/todoBridge.js";
import { isDateKey } from "../../utils/calendarDates.js";
import { showAppToast } from "../../utils/appToast.js";

// 两页只持有当前弹窗及进行中的写入。其他标签只收到数据已失效的信号。
export function useAgendaActions(props, view, workspace, refresh, navigate) {
  let sequence = 0;
  const editor = shallowRef(null),
    busy = ref(false);
  const canPrivate = computed(() => view === "calendar" || props.canOpenCalendar);
  const pointer = "agenda:open:" + JSON.stringify([props.storageScope, view]);
  const active = new AbortController();
  onScopeDispose(() => active.abort());
  const notify = (message) => showAppToast(message, { type: "error", key: "agenda-action" });
  function open(options) {
    if (!props.unifiedAgenda || busy.value) return;
    const ws = workspace.value;
    const entry = options.entry;
    const visibility =
      entry?.visibility ?? options.visibility ?? (view === "calendar" ? "private" : ws?.type);
    if (
      visibility === "private"
        ? !canPrivate.value
        : !ws || visibility !== ws.type || (entry && String(ws.id) !== entry.workspaceId)
    ) {
      notify("当前清单已变化，请刷新后重新打开。");
      return;
    }
    editor.value = {
      ...options,
      serial: ++sequence,
      view,
      workspace: ws,
      visibility,
      canPrivate: canPrivate.value,
      pointer,
      account: props.storageScope,
      date: entry?.date ?? options.date,
    };
  }
  function close() {
    editor.value = null;
    try {
      sessionStorage.removeItem(pointer);
    } catch {}
  }
  function changed({ date, action, entry }) {
    close();
    if (date && action !== "delete" && action !== "completion" && entry?.date !== date) navigate(date);
    refresh();
  }
  async function perform(entry, action, changes) {
    if (busy.value) return;
    busy.value = true;
    try {
      const cmd = { ...agendaTarget(view, entry), requestId: todoRequestId() };
      if (action === "completion") cmd.status = entry.status === "done" ? "open" : "done";
      else if (action === "update") {
        cmd.changes = changes;
        cmd.scope = "single";
      }
      await saveAgenda(props.sessionToken, action, entry.itemId, cmd, active.signal);
      if (!active.signal.aborted) await refresh();
    } catch (e) {
      if (active.signal.aborted) return;
      if ([403, 404, 409].includes(e.status)) await refresh();
      notify(e.status === 409 ? "事项已有更新，请核对后重试。" : e.message || "操作失败，请重试");
    } finally {
      busy.value = false;
    }
  }
  const toggle = (entry) => perform(entry, "completion");
  function detailParams(entry) {
    return { ...agendaAccess(view, entry.workspaceId), occurrenceKey: entry.occurrenceKey };
  }
  async function restore(targetKey) {
    if (!props.unifiedAgenda || editor.value) return;
    let saved;
    try {
      saved = JSON.parse(sessionStorage.getItem(pointer));
    } catch {}
    if (!saved || !isDateKey(saved.date) || (targetKey && saved.occurrenceKey !== targetKey)) return;
    if (saved.workspaceId && String(workspace.value?.id) !== saved.workspaceId) return;
    if (!saved.workspaceId && !canPrivate.value) return;
    try {
      if (saved.itemId) {
        const { entry } = await getAgendaEntry(
          props.sessionToken,
          saved.itemId,
          detailParams(saved),
          active.signal,
        );
        if (active.signal.aborted || entry.workspaceId !== saved.workspaceId || editor.value) return;
        saved.entry = entry;
      }
      const target = { ...saved, workspace: workspace.value };
      if (sessionStorage.getItem(editorDraftKey(props.storageScope, target))) open(target);
    } catch (error) {
      if (!active.signal.aborted) notify("草稿对应的事项暂时无法读取。");
    }
  }
  async function restoreOldEvent(key) {
    let draft;
    try {
      draft = JSON.parse(sessionStorage.getItem(key));
    } catch {}
    if (!draft?.form || !draft.clientId || editor.value) return;
    try {
      const original = draft.item;
      let entry;
      if (original) {
        const data = await getLegacyAgendaEntry(
          props.sessionToken,
          "calendar",
          original.id,
          original.originalDate ? { originalDate: original.originalDate } : {},
          active.signal,
        );
        if (data.version !== original.version || data.entry.visibility !== "private" || original.series)
          throw new Error();
        entry = data.entry;
      }
      if (active.signal.aborted || editor.value) return;
      const item = fromForm(draft.form);
      if (!isDateKey(item.start.slice(0, 10))) throw new Error();
      const form = initialForm({
        entry: {
          ...item,
          date: item.start.slice(0, 10),
          visibility: "private",
          kind: item.allDay ? "allDay" : "timed",
          reminder: item.reminder == null ? null : { type: "relative", minutesBefore: item.reminder },
        },
      });
      open({ entry, date: item.start.slice(0, 10), legacy: { key, form, requestId: draft.clientId } });
    } catch {
      if (!active.signal.aborted) notify("旧日程草稿需要核对原版本或重复范围，已保留原草稿。");
    }
  }
  function create(date, time = "", quadrant = null, visibility) {
    const options = { date, time, quadrant, visibility };
    if (!time && workspace.value && visibility !== "private") {
      const key = "calendar:todo-draft:" + props.storageScope + ":" + workspace.value.id + ":" + date;
      try {
        const data = JSON.parse(sessionStorage.getItem(key));
        if (data?.content && data.requestId) {
          const form = initialForm({ ...options, visibility: workspace.value.type });
          form.title = data.content;
          if (data.reminder) {
            form.reminder = "absolute";
            form.at = data.reminder;
          }
          options.visibility = workspace.value.type;
          options.legacy = { key, form, requestId: data.requestId };
        }
      } catch {}
    }
    open(options);
  }
  watch(
    () => workspace.value?.id,
    (id) => {
      const current = editor.value;
      if (
        current?.workspace &&
        String(id) !== String(current.workspace.id) &&
        !(current.entry?.visibility === "private")
      ) {
        close();
        notify("清单已切换，原清单的草稿已单独保留。");
      }
    },
  );
  return { editor, busy, open, create, close, changed, perform, toggle, restore, restoreOldEvent };
}
