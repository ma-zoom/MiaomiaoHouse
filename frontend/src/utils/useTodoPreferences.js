import { onBeforeUnmount, ref, watch } from "vue";
import { DEFAULT_TODO_PREFERENCES, normalizeTodoPreferences } from "../../../shared/todoPreferences.mjs";
import { getTodoPreferences, saveTodoPreferences } from "../api/client.js";
import { getScopedStorageItem, setScopedStorageItem } from "./userStorage.js";
import { dismissAppToast, showAppToast } from "./appToast.js";

const CACHE_KEY = "personal-todo-preferences";

function readCache(scope) {
  try {
    const cached = getScopedStorageItem(CACHE_KEY, scope);
    if (cached) return normalizeTodoPreferences(JSON.parse(cached));
  } catch { /* 无效缓存使用账号设置恢复。 */ }
  const legacy = getScopedStorageItem("personal-todo-view", scope);
  return ["grid", "list"].includes(legacy) ? { mode: "quadrant", quadrantLayout: legacy } : null;
}

export function useTodoPreferences(props, canApply = () => true) {
  const preferences = ref({ ...DEFAULT_TODO_PREFERENCES });
  const ready = ref(false);
  const status = ref("loading");
  let account;

  function cache(value, scope) {
    setScopedStorageItem(CACHE_KEY, scope, JSON.stringify(value));
  }

  function reportError(context, error) {
    if (account !== context) return;
    status.value = "error";
    showAppToast(error?.message || "待办偏好同步失败，当前选择已保留。", {
      type: "error", key: "todo-preferences", actionLabel: "重试",
      onAction: () => {
        if (account !== context) return;
        return context.changed ? update({}) : refresh();
      }
    });
  }

  async function flush(context) {
    if (context.writing) return;
    context.writing = true;
    while ((account === context || context.detached) && context.pending) {
      const value = context.pending;
      context.pending = null;
      if (account === context) status.value = "saving";
      try {
        await saveTodoPreferences(context.token, value);
        if (account === context && !context.pending) {
          context.changed = false;
          status.value = "saved";
          dismissAppToast("todo-preferences");
        }
      } catch (error) {
        if (!context.pending) reportError(context, error);
      }
    }
    context.writing = false;
  }

  function update(patch) {
    preferences.value = normalizeTodoPreferences({ ...preferences.value, ...patch });
    cache(preferences.value, account.scope);
    account.changed = true;
    account.generation++;
    account.pending = { ...preferences.value };
    ready.value = true;
    void flush(account);
  }

  async function refresh() {
    const context = account;
    if (!context || context.changed || context.writing) return;
    const generation = ++context.generation;
    try {
      const result = await getTodoPreferences(context.token);
      if (account !== context || context.generation !== generation || !canApply()) return;
      if (result.preferences) {
        preferences.value = normalizeTodoPreferences(result.preferences);
        cache(preferences.value, context.scope);
      } else if (context.cached) {
        update({});
        return;
      }
      status.value = "saved";
    } catch (error) {
      if (account === context && context.generation === generation) reportError(context, error);
    } finally {
      if (account === context) ready.value = true;
    }
  }

  watch(() => [props.sessionToken, props.storageScope], ([token, scope]) => {
    if (account) account.detached = true;
    dismissAppToast("todo-preferences");
    const cached = readCache(scope);
    account = { token, scope, cached, generation: 0, changed: false, writing: false, pending: null };
    preferences.value = cached || { ...DEFAULT_TODO_PREFERENCES };
    ready.value = !!cached;
    status.value = "loading";
    void refresh();
  }, { immediate: true });
  onBeforeUnmount(() => {
    if (account) account.detached = true;
    account = null;
    dismissAppToast("todo-preferences");
  });
  return { preferences, ready, status, update, refresh };
}
