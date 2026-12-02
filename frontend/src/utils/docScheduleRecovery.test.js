import test from "node:test";
import assert from "node:assert/strict";
import { createScheduleRecovery, scheduleSnapshot } from "./docScheduleRecovery.js";

const block = (content = "原文") => ({ id: "row-1", schedule_date: "2026-10-14", record_type: "daily", block_type: "todo", content, completed: false, parent_category: "项目", category: "需求", sequence: 1000 });
function memoryStorage() {
  const values = new Map();
  return { get length() { return values.size; }, key: i => [...values.keys()][i], getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}
function setup(options = {}) {
  const storage = options.storage || memoryStorage();
  let remote = block();
  const api = async (id, changes, expected) => {
    const current = scheduleSnapshot(remote);
    if (Object.keys(changes).some(key => current[key] !== changes[key]) && Object.keys(changes).some(key => current[key] !== expected[key])) throw Object.assign(new Error("冲突"), { status: 409, data: { current: remote } });
    remote = { ...remote, ...changes };
    return { item: { ...remote } };
  };
  const manager = createScheduleRecovery({ scope: "alice", storage: () => storage, save: api, delay: 60000, ...options });
  manager.remember([block()]);
  return { manager, storage, api, setRemote: value => { remote = value; }, getRemote: () => remote };
}

test("failed edits survive disposal and refresh, then retire only after successful recovery", async () => {
  const storage = memoryStorage();
  const first = setup({ storage: () => storage, save: async () => { throw new Error("offline"); } }).manager;
  first.schedule(block("离线新内容"));
  await assert.rejects(first.flushAll(), /offline/);
  assert.equal(first.list()[0].persisted, true);
  first.dispose();
  const next = setup({ storage: () => storage }).manager;
  assert.equal(next.list()[0].value.content, "离线新内容");
  await next.retry(next.list()[0]);
  assert.equal(next.list().length, 0);
  next.dispose();
});

test("slow acknowledgement never removes newer input; requests for a row remain serial", async () => {
  let release; let calls = 0; let running = 0; let peak = 0;
  const state = setup({ save: async (id, changes) => {
    calls++; peak = Math.max(peak, ++running);
    if (calls === 1) await new Promise(resolve => { release = resolve; });
    running--; return { item: { ...block(), ...changes } };
  } });
  state.manager.schedule(block("第一版")); const pending = state.manager.flushAll();
  await Promise.resolve(); state.manager.schedule(block("第二版"));
  assert.equal(state.manager.list()[0].value.content, "第二版");
  release(); await pending;
  assert.equal(calls, 2); assert.equal(peak, 1); assert.equal(state.manager.list().length, 0);
  state.manager.dispose();
});

test("conflicts retain both versions, explicit resolution preserves unrelated remote fields", async () => {
  const state = setup(); state.setRemote({ ...block("另一页面内容"), category: "远端分类" });
  state.manager.schedule(block("本地内容")); await assert.rejects(state.manager.flushAll(), /冲突/);
  const draft = state.manager.list()[0]; assert.equal(draft.current.content, "另一页面内容");
  await state.manager.retry(draft, true);
  assert.equal(state.getRemote().content, "本地内容"); assert.equal(state.getRemote().category, "远端分类");
  state.manager.dispose();
});

test("two pages and users have separate drafts; acknowledging one does not delete another", async () => {
  const storage = memoryStorage();
  const first = setup({ storage: () => storage }).manager;
  const second = setup({ storage: () => storage }).manager;
  const other = setup({ scope: "bob", storage: () => storage }).manager;
  first.schedule(block("甲")); second.schedule(block("乙"));
  assert.equal(first.list().length, 2); assert.equal(other.list().length, 0);
  await first.flushAll(); assert.equal(second.list().length, 1); assert.equal(second.list()[0].value.content, "乙");
  first.dispose(); second.dispose(); other.dispose();
});

test("storage failure keeps in-memory edits and previous recovered snapshot", async () => {
  const storage = memoryStorage(); const old = setup({ storage: () => storage }).manager;
  old.schedule(block("必须保留")); old.dispose();
  const next = setup({ storage: () => ({ get length() { return storage.length; }, key: storage.key, getItem: storage.getItem, removeItem: storage.removeItem, setItem: () => { throw new Error("quota"); } }), save: async () => { throw new Error("offline"); } }).manager;
  await assert.rejects(next.retry(next.list()[0]));
  assert.equal(next.storageError, true); assert.equal(storage.length, 1); assert.equal(next.list()[0].value.content, "必须保留");
  next.dispose();
});

test("missing records keep drafts, and navigation reloads do not replace unsaved local changes", async () => {
  const state = setup({ save: async () => { throw Object.assign(new Error("missing"), { status: 404 }); } });
  state.manager.schedule(block("未同步")); const loaded = block("云端刷新"); state.manager.remember([loaded]);
  assert.equal(loaded.content, "未同步"); await assert.rejects(state.manager.flushAll());
  assert.equal(state.manager.list()[0].status, "missing"); assert.equal(state.manager.list().length, 1); state.manager.dispose();
});

test("lost response can be retried idempotently without duplicate data", async () => {
  const state = setup(); state.setRemote(block("已保存")); state.manager.schedule(block("已保存"));
  await state.manager.flushAll(); assert.equal(state.manager.list().length, 0); state.manager.dispose();
});

test("repeated failed recovery refreshes retain one durable draft instead of accumulating copies", async () => {
  const storage = memoryStorage();
  const original = setup({ storage: () => storage }).manager;
  original.schedule(block("仍未保存")); original.dispose();
  for (let index = 0; index < 3; index++) {
    const manager = setup({ storage: () => storage, save: async () => { throw new Error("offline"); } }).manager;
    await assert.rejects(manager.retry(manager.list()[0])); manager.dispose();
    assert.equal(storage.length, 1);
  }
});
