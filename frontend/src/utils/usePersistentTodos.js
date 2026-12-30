import { onBeforeUnmount, reactive } from "vue";
import { createPersistentTodo, deletePersistentTodo, getPersistentTodos, savePersistentTodoOrder } from "../api/client.js";
import { showAppToast } from "./appToast.js";

// 页面上两种布局共享一份清单，切换日期、筛选或视图均不改变它的归属。
export function usePersistentTodos(props, handleLostWorkspace) {
  let generation = 0;
  const list = reactive({ items: [], workspaceId: null, shared: false, status: "loading" });

  function reset() {
    generation++;
    list.workspaceId = null;
    list.items = [];
    list.shared = false;
    list.status = "loading";
  }

  async function load(workspace) {
    if (workspace.id !== list.workspaceId) reset();
    list.workspaceId = workspace.id;
    list.shared = workspace.isShared;
    const id = ++generation;
    try {
      const result = await getPersistentTodos(props.sessionToken, workspace.id);
      if (id !== generation) return true;
      if (result.workspaceId !== list.workspaceId || !Array.isArray(result.items)) {
        throw new Error("请重新读取长期待办。");
      }
      list.items = result.items;
      list.status = "ready";
      return true;
    } catch (error) {
      if (id !== generation) return true;
      if ([401, 403, 409].includes(error.status)) reset();
      list.status = "error";
      showAppToast(error.message || "长期待办加载失败。", { key: "persistent-load", type: "error" });
      return false;
    }
  }

  async function save({ workspaceId, item, content, requestId }) {
    if (!workspaceId || list.workspaceId !== workspaceId) return;
    try {
      if (item) {
        await deletePersistentTodo(props.sessionToken, item.id, workspaceId);
        if (workspaceId !== list.workspaceId) return;
        list.items = list.items.filter(row => row.id !== item.id);
      } else {
        const result = await createPersistentTodo(props.sessionToken, { expectedWorkspaceId: workspaceId, content, requestId });
        if (workspaceId !== list.workspaceId) return;
        if (!list.items.some(row => row.id === result.item.id)) list.items.push(result.item);
      }
      // 正在返回的旧快照不能覆盖已保存的变化。
      generation++;
    } catch (error) {
      if (workspaceId !== list.workspaceId || handleLostWorkspace(error)) return;
      if (item && error.status === 404) {
        generation++;
        list.items = list.items.filter(row => row.id !== item.id);
        return;
      }
      throw error;
    }
  }

  async function reorder(expectedWorkspaceId, originalIds, ids) {
    if (!expectedWorkspaceId || expectedWorkspaceId !== list.workspaceId) return;
    try {
      const result = await savePersistentTodoOrder(props.sessionToken, { expectedWorkspaceId, originalIds, ids });
      if (expectedWorkspaceId !== list.workspaceId) return;
      generation++;
      list.items = result.items;
      list.status = "ready";
    } catch (error) {
      if (expectedWorkspaceId !== list.workspaceId || handleLostWorkspace(error)) return;
      throw error;
    }
  }

  onBeforeUnmount(reset);
  return { list, load, reset, save, reorder };
}
