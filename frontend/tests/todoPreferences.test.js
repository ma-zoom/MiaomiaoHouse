import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { ref } from "vue";
import { DEFAULT_TODO_PREFERENCES, normalizeTodoPreferences } from "../../shared/todoPreferences.mjs";

const source = readFileSync(new URL("../src/utils/useTodoPreferences.js", import.meta.url), "utf8")
  .replace(/^import .*;\r?\n/gm, "").replace("export function", "function");
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
function setup() {
  const cache = new Map(), reads = [], writes = [], notices = [];
  let switchAccount, dispose;
  const context = {
    ref, DEFAULT_TODO_PREFERENCES, normalizeTodoPreferences,
    watch: (get, callback) => { switchAccount = () => callback(get()); switchAccount(); },
    onBeforeUnmount: callback => { dispose = callback; },
    getScopedStorageItem: (key, scope) => cache.get(key + ":" + scope) ?? null,
    setScopedStorageItem: (key, scope, value) => cache.set(key + ":" + scope, value),
    getTodoPreferences: token => { const job = deferred(); reads.push({ token, ...job }); return job.promise; },
    saveTodoPreferences: (token, value) => { const job = deferred(); writes.push({ token, value, ...job }); return job.promise; },
    showAppToast: (...args) => notices.push(args), dismissAppToast() {}
  };
  vm.createContext(context);
  vm.runInContext(source + "\nglobalThis.create = useTodoPreferences;", context);
  const props = { sessionToken: "a-token", storageScope: "alice" };
  const api = context.create(props);
  return { api, props, reads, writes, cache, notices, switchAccount: () => switchAccount(), dispose: () => dispose() };
}
test("late loading cannot replace a manual switch and queued saves retain the latest choice", async () => {
  const s = setup();
  s.api.update({ mode: "simple" });
  s.api.update({ mode: "quadrant" });
  s.api.update({ mode: "simple", quadrantLayout: "list" });
  assert.equal(s.writes.length, 1);
  s.reads[0].resolve({ preferences: { mode: "quadrant", quadrantLayout: "grid" } });
  await tick();
  assert.equal(s.api.preferences.value.mode, "simple");
  s.writes[0].resolve({});
  await tick();
  assert.equal(s.writes.length, 2);
  assert.deepEqual({ ...s.writes[1].value }, { mode: "simple", quadrantLayout: "list" });
  s.writes[1].resolve({});
  await tick();
  assert.equal(s.api.status.value, "saved");
  assert.equal(JSON.parse(s.cache.get("personal-todo-preferences:alice")).mode, "simple");
});
test("account changes isolate UI updates while finishing the previous account's final selection", async () => {
  const s = setup();
  s.api.update({ mode: "simple" });
  s.api.update({ quadrantLayout: "list" });
  Object.assign(s.props, { sessionToken: "b-token", storageScope: "bob" });
  s.switchAccount();
  s.reads[1].resolve({ preferences: { mode: "quadrant", quadrantLayout: "list" } });
  s.writes[0].resolve({});
  s.reads[0].resolve({ preferences: { mode: "simple", quadrantLayout: "grid" } });
  await tick();
  assert.equal(s.api.preferences.value.mode, "quadrant");
  assert.equal(s.writes.length, 2);
  assert.equal(s.writes[1].token, "a-token");
  s.writes[1].resolve({});
  assert.equal(JSON.parse(s.cache.get("personal-todo-preferences:bob")).quadrantLayout, "list");
  s.api.refresh();
  s.dispose();
  s.reads[2].resolve({ preferences: { mode: "simple", quadrantLayout: "grid" } });
  await tick();
  assert.equal(s.api.preferences.value.mode, "quadrant");
});
test("failed save preserves the selection and a retry persists it", async () => {
  const s = setup();
  s.api.update({ mode: "simple" });
  s.writes[0].reject(Error("offline"));
  await tick();
  assert.equal(s.api.status.value, "error");
  assert.equal(s.api.preferences.value.mode, "simple");
  assert.equal(s.notices.length, 1);
  s.notices[0][1].onAction();
  s.writes[1].resolve({});
  await tick();
  assert.equal(s.api.status.value, "saved");
  s.dispose();
  assert.doesNotThrow(() => s.notices[0][1].onAction());
});
