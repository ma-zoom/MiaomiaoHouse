import { onBeforeUnmount, reactive } from "vue";
import { changePickupCodes, getPickupCodes } from "../api/client.js";
import { showAppToast } from "./appToast.js";

export function usePickupCodes(props, handleLostWorkspace) {
  const list = reactive({ items: [], status: "loading", workspaceId: null, shared: false, saving: false });
  let generation = 0, midnight;

  function reset() {
    generation++;
    clearTimeout(midnight);
    Object.assign(list, { items: [], status: "loading", workspaceId: null, shared: false, saving: false });
  }

  function apply(result) {
    if (result.workspaceId !== list.workspaceId || !Array.isArray(result.items)) throw new Error("请重新读取取件码。");
    list.items = result.items;
    list.status = "ready";
    clearTimeout(midnight);
    if (Number.isFinite(result.refreshAfter)) {
      midnight = setTimeout(() => {
        list.items = list.items.filter(row => !row.done);
        void load();
      }, Math.max(1000, result.refreshAfter));
    }
  }

  async function load(workspace) {
    if (workspace && workspace.id !== list.workspaceId) {
      reset();
      list.workspaceId = workspace.id;
      list.shared = workspace.isShared;
    }
    if (list.saving || !list.workspaceId) return true;
    const id = ++generation;
    try {
      const result = await getPickupCodes(props.sessionToken, list.workspaceId);
      if (id === generation) apply(result);
      return true;
    } catch (error) {
      if (id !== generation) return true;
      if ([401, 403, 409].includes(error.status)) reset();
      list.status = "error";
      showAppToast(error.message || "取件码加载失败。", { key: "pickup-load", type: "error" });
      return false;
    }
  }

  async function save(expectedWorkspaceId, action) {
    if (list.saving || !expectedWorkspaceId || expectedWorkspaceId !== list.workspaceId) return false;
    const id = ++generation;
    list.saving = true;
    try {
      const result = await changePickupCodes(props.sessionToken, { ...action, expectedWorkspaceId });
      if (id !== generation) return false;
      apply(result);
      return true;
    } catch (error) {
      if (id !== generation || handleLostWorkspace(error)) return false;
      if (error.status === 401) reset();
      if ([404, 409].includes(error.status)) {
        list.saving = false;
        void load();
      }
      throw error;
    } finally {
      if (id === generation) list.saving = false;
    }
  }

  async function toggle(item) {
    try {
      await save(list.workspaceId, { type: item.done ? "reopen" : "complete", id: item.id, revision: item.revision });
    } catch (error) {
      showAppToast(error.message || "无法更新取件状态，请重试。", { key: "pickup-toggle", type: "error" });
    }
  }

  onBeforeUnmount(reset);
  return { list, reset, load, save, toggle };
}
