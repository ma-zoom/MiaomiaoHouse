import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { LOGIN_EXIT_DURATION_MS } from "../src/utils/loginParticleEffects.js";

// Exercise the real App.vue handlers with isolated API/storage/timer dependencies.
const source = fs.readFileSync(new URL("../src/App.vue", import.meta.url), "utf8");
function handler(name) {
  const start = source.search(new RegExp(`(?:async )?function ${name}\\(`));
  assert.ok(start >= 0);
  return source.slice(start, source.indexOf("\n}", start) + 2);
}

function createContext({ reduced = false, hidden = false, booting = false, login } = {}) {
  const timers = new Map();
  let sequence = 0;
  const context = vm.createContext({
    LOGIN_EXIT_DURATION_MS, Date,
    document: { hidden },
    window: {
      matchMedia: () => ({ matches: reduced }),
      setTimeout(callback, duration) { const id = ++sequence; timers.set(id, { callback, duration }); return id; },
      clearTimeout(id) { timers.delete(id); }
    },
    login: login || (async () => ({ token: "test-token", expiresInSeconds: 600 })),
    persistSession() {}, resetIdleTimer() {},
    cancelDevicePushOperations() {}, clearAppToasts() {}, getStorageItem() {},
    getTokenStorageKey: () => "test", removeStorageItem() {}, setThemeScope() {}, clearIdleTimer() {},
    ACTIVE_USERNAME_STORAGE_KEY: "active", TOKEN_STORAGE_KEY: "token"
  });
  vm.runInContext(`
    const isSubmitting = { value: false }, isAuthenticated = { value: false };
    const isLoginExiting = { value: false }, isBooting = { value: ${booting} };
    const loginError = { value: '' }, sessionNotice = { value: '' };
    const idleTimeoutMs = { value: 0 }, currentUser = { value: null }, sessionToken = { value: '' };
    let loginExitTimerId = null, lastRefreshAt = 0;
    ${handler("finishLoginExit")}
    ${handler("startLoginExit")}
    ${handler("clearSession")}
    ${handler("handleLogin")}
  `, context);
  return { run: code => vm.runInContext(code, context), timers };
}

test("successful login authenticates immediately while the exit timer runs", async () => {
  const { run, timers } = createContext();
  await run("handleLogin({})");
  assert.equal(run("isAuthenticated.value"), true);
  assert.equal(run("isLoginExiting.value"), true);
  assert.equal(run("isSubmitting.value"), false);
  assert.equal(timers.size, 1);
  const timer = [...timers.values()][0];
  assert.equal(timer.duration, LOGIN_EXIT_DURATION_MS);
  timer.callback();
  assert.equal(run("isLoginExiting.value"), false);
  assert.equal(run("isAuthenticated.value"), true);
});

test("failed login never plays success feedback and can retry", async () => {
  let calls = 0;
  const { run, timers } = createContext({ login: async () => { calls++; throw new Error("bad credentials"); } });
  await run("handleLogin({})");
  assert.equal(run("loginError.value"), "bad credentials");
  assert.equal(run("isLoginExiting.value"), false);
  assert.equal(run("isAuthenticated.value"), false);
  assert.equal(run("isSubmitting.value"), false);
  assert.equal(timers.size, 0);
  await run("handleLogin({})");
  assert.equal(calls, 2);
});

test("restoration/automatic login, hidden page and reduced motion skip the overlay", async () => {
  for (const options of [{ booting: true }, { hidden: true }, { reduced: true }]) {
    const { run, timers } = createContext(options);
    await run("handleLogin({})");
    assert.equal(run("isAuthenticated.value"), true);
    assert.equal(run("isLoginExiting.value"), false);
    assert.equal(timers.size, 0);
  }
});

test("duplicate submits are ignored and clearing a session cancels its exit timer", async () => {
  let resolveLogin;
  let calls = 0;
  const { run, timers } = createContext({ login: () => { calls++; return new Promise(resolve => { resolveLogin = resolve; }); } });
  const first = run("handleLogin({})");
  await run("handleLogin({})");
  assert.equal(calls, 1);
  resolveLogin({ token: "test-token" });
  await first;
  run("clearSession('expired')");
  assert.equal(run("isAuthenticated.value"), false);
  assert.equal(run("isLoginExiting.value"), false);
  assert.equal(timers.size, 0);
  assert.equal(run("sessionNotice.value"), "expired");
});
