import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createLoginPointerTrail, LOGIN_EXIT_DURATION_MS, LOGIN_ERROR_DURATION_MS } from "../src/utils/loginParticleEffects.js";

const view = fs.readFileSync(new URL("../src/components/LoginView.vue", import.meta.url), "utf8");
const setup = view.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\r?$/gm, "");

function target(field = "", input = false) {
  return {
    matches: selector => selector === "input" && input,
    closest(selector) {
      if (selector === "[data-particle-field]") return field ? { dataset: { particleField: field } } : null;
      if (selector === ".login-button-hover") return field === "login" ? {} : null;
      if (selector === ".login-panel") return field ? {} : null;
      if (selector === ".login-fields") return field && field !== "login" ? {} : null;
      return null;
    }
  };
}

function createView(touchDevice = false, initialProps = {}) {
  let now = 0;
  let sequence = 0;
  const timers = new Map();
  const mounted = [], unmounted = [];
  const props = { error: "", notice: "", submitting: false, succeeded: false, ...initialProps };
  const feedbackWatchers = [];
  const toasts = new Map();
  const context = vm.createContext({
    LOGIN_EXIT_DURATION_MS, LOGIN_ERROR_DURATION_MS,
    ref: value => ({ value }), computed: getter => ({ get value() { return getter(); } }),
    watch(source, callback, options = {}) {
      if (typeof source !== "function") return;
      feedbackWatchers.push(() => callback(source()));
      if (options.immediate) callback(source());
    },
    showAppToast: (message, options) => toasts.set(options.key, { message, ...options }),
    dismissAppToast: key => toasts.delete(key),
    onMounted: fn => mounted.push(fn), onBeforeUnmount: fn => unmounted.push(fn),
    defineProps: () => props, defineEmits: () => () => {},
    performance: { now: () => now },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    window: {
      matchMedia: () => ({ matches: touchDevice }), addEventListener() {}, removeEventListener() {},
      setTimeout(fn, delay) { const id = ++sequence; timers.set(id, { fn, delay }); return id; },
      clearTimeout(id) { timers.delete(id); }
    }
  });
  vm.runInContext(setup, context);
  mounted.forEach(fn => fn());
  return {
    run: code => vm.runInContext(code, context), timers, toasts,
    setFeedback(patch) { Object.assign(props, patch); feedbackWatchers.forEach(notify => notify()); },
    event(handler, event) { context.event = event; return vm.runInContext(`${handler}(event)`, context); },
    time: value => { now = value; }, unmount: () => unmounted.forEach(fn => fn())
  };
}

test("login feedback shows an initial notice and replaces it with the higher-priority error", () => {
  const v = createView(false, { notice: "已退出登录。" });
  assert.equal(v.toasts.size, 1);
  assert.equal(v.toasts.get("login-feedback").type, "info");
  assert.equal(v.toasts.get("login-feedback").placement, "login");
  v.setFeedback({ error: "账号或密码错误" });
  assert.equal(v.toasts.size, 1);
  assert.equal(v.toasts.get("login-feedback").type, "error");
  assert.equal(v.toasts.get("login-feedback").placement, "login");
  assert.equal(v.toasts.get("login-feedback").message, "账号或密码错误");
});

test("retry clears login feedback and a repeated failure can display again", () => {
  const v = createView(false, { error: "账号或密码错误" });
  v.setFeedback({ error: "", notice: "" });
  assert.equal(v.toasts.size, 0);
  v.setFeedback({ error: "账号或密码错误" });
  assert.equal(v.toasts.size, 1);
  assert.equal(v.toasts.get("login-feedback").message, "账号或密码错误");
});

test("success and unmount clear login feedback without dismissing unrelated toasts", () => {
  const v = createView(false, { error: "连接失败" });
  v.toasts.set("unrelated", { message: "其他提示" });
  v.setFeedback({ succeeded: true });
  assert.equal(v.toasts.has("login-feedback"), false);
  assert.equal(v.toasts.has("unrelated"), true);
  const next = createView(false, { notice: "已退出登录。" });
  next.unmount();
  assert.equal(next.toasts.size, 0);
});

test("login failure briefly colors particles while retaining the textual error", () => {
  const v = createView();
  v.setFeedback({ error: "账号或密码错误" });
  assert.equal(v.run("isErrorFeedbackActive.value"), true);
  const timer = [...v.timers.values()][0];
  assert.equal(timer.delay, 1800);
  timer.fn();
  assert.equal(v.run("isErrorFeedbackActive.value"), false);
  assert.equal(v.timers.size, 0);
  assert.equal(v.toasts.get("login-feedback").message, "账号或密码错误");
});

test("retry, success and unmount clear the error effect, and repeated failures restart it", () => {
  const v = createView(true, { error: "连接失败" });
  assert.equal(v.run("isErrorFeedbackActive.value"), true);
  v.setFeedback({ submitting: true, error: "" });
  assert.equal(v.run("isErrorFeedbackActive.value"), false);
  assert.equal(v.timers.size, 0);
  v.setFeedback({ submitting: false, error: "连接失败" });
  assert.equal(v.run("isErrorFeedbackActive.value"), true);
  assert.equal(v.timers.size, 1);
  v.setFeedback({ succeeded: true });
  assert.equal(v.run("isErrorFeedbackActive.value"), false);
  assert.equal(v.timers.size, 0);
  const next = createView(true, { error: "连接失败" });
  next.unmount();
  assert.equal(next.run("isErrorFeedbackActive.value"), false);
  assert.equal(next.timers.size, 0);
});

test("ordinary login notices do not activate red particles", () => {
  const v = createView(false, { notice: "已退出登录。" });
  assert.equal(v.run("isErrorFeedbackActive.value"), false);
  assert.equal(v.timers.size, 0);
});

test("touch focus changes account/credential colors and blur restores the base field", () => {
  const v = createView(true);
  const account = target("account", true), credential = target("credential", true);
  v.event("handleInteractionStart", { pointerType: "touch", pointerId: 1, target: account });
  v.event("handleInputFocus", { target: account });
  assert.equal(v.run("activeParticleField.value"), "account");
  v.event("handleInputBlur", { relatedTarget: credential });
  v.event("handleInputFocus", { target: credential });
  assert.equal(v.run("activeParticleField.value"), "credential");
  v.event("handleInputBlur", { relatedTarget: null });
  assert.equal(v.run("activeParticleField.value"), "");
});

test("desktop focus does not override mouse hover, and pointer leave restores the base field", () => {
  const v = createView();
  v.event("handleInputFocus", { target: target("credential", true) });
  assert.equal(v.run("activeParticleField.value"), "");
  v.run("handleMouseHover({pointerType:'mouse'}, 'account', true)");
  assert.equal(v.run("activeParticleField.value"), "account");
  v.run("handleMouseHover({pointerType:'mouse'}, 'account', false)");
  assert.equal(v.run("activeParticleField.value"), "");
});

test("touch compatibility mouse events cannot latch a hover color, real mouse can take over", () => {
  const v = createView();
  v.event("handleInteractionStart", { pointerType: "touch", pointerId: 1, target: target("account", true) });
  v.event("handleInputFocus", { target: target("account", true) });
  v.run("handleMouseHover({pointerType:'mouse'}, 'login', true)");
  v.event("handleMouseMovement", { pointerType: "mouse", target: target("login") });
  assert.equal(v.run("activeParticleField.value"), "account");
  v.time(900);
  v.event("handleMouseMovement", { pointerType: "mouse", target: target("login") });
  assert.equal(v.run("activeParticleField.value"), "login");
  v.run("handleMouseHover({pointerType:'mouse'}, 'login', false)");
  assert.equal(v.run("activeParticleField.value"), "");
});

test("quick login press is visible, unrelated fingers cannot end it, cancellation and unmount clear it", () => {
  const v = createView(true);
  v.event("handleInputFocus", { target: target("credential", true) });
  v.event("handleInteractionStart", { pointerType: "touch", pointerId: 1, target: target("login") });
  assert.equal(v.run("activeParticleField.value"), "login");
  v.event("handleInteractionEnd", { type: "pointerup", pointerId: 2 });
  assert.equal(v.timers.size, 0);
  v.time(20);
  v.event("handleInteractionEnd", { type: "pointerup", pointerId: 1 });
  const timer = [...v.timers.values()][0];
  assert.equal(timer.delay, 160);
  timer.fn();
  assert.equal(v.run("activeParticleField.value"), "credential");
  v.event("handleInteractionStart", { pointerType: "touch", pointerId: 3, target: target("login") });
  v.event("handleInteractionEnd", { type: "pointercancel", pointerId: 3 });
  assert.equal(v.run("loginPressed.value"), false);
  v.event("handleInteractionStart", { pointerType: "touch", pointerId: 4, target: target("login") });
  v.event("handleInteractionEnd", { type: "pointerup", pointerId: 4 });
  v.unmount();
  assert.equal(v.timers.size, 0);
  assert.equal(v.run("loginPressed.value"), false);
});

const background = fs.readFileSync(new URL("../src/components/LoginParticleBackground.vue", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function backgroundHandler(name) {
  const start = background.indexOf(`  function ${name}(`);
  assert.ok(start >= 0);
  return background.slice(start, background.indexOf("\n  }", start) + 4);
}

function createTouchTrail() {
  let now = 0;
  const screen = {};
  const pointerTrail = createLoginPointerTrail();
  const context = vm.createContext({
    pointerTrail, performance: { now: () => now },
    field: { closest: () => screen }, props: { succeeded: false, interactive: true },
    mouseNDC: { set() {} }
  });
  vm.runInContext(`
    let trailTouchId = null, isIntersecting = false, reduceMotion = false;
    const intersectionPoint = { x: 0, y: 0 };
    function updatePointer(x,y) { isIntersecting = true; intersectionPoint.x=x; intersectionPoint.y=y; }
    ${backgroundHandler("onTouchStart")}
    ${backgroundHandler("onPointerMove")}
    ${backgroundHandler("onTouchMove")}
    ${backgroundHandler("onPointerLeave")}
  `, context);
  return {
    trail: pointerTrail,
    event(handler, touches, excluded = false) {
      context.event = { touches, target: { closest: selector => selector === ".login-screen" ? screen : excluded ? {} : null } };
      vm.runInContext(`${handler}(event)`, context);
    },
    time: value => { now = value; },
    run: code => vm.runInContext(code, context)
  };
}

test("only a background single-finger gesture leaves a trail; form gestures and pinch do not", () => {
  const t = createTouchTrail();
  const finger = (x, identifier = 1) => ({ identifier, clientX: x, clientY: 0 });
  t.event("onTouchStart", [finger(0)]);
  t.time(40);
  t.event("onTouchMove", [finger(0.5)]);
  t.trail.update(40);
  assert.equal(t.trail.strengths[0], 1);
  t.event("onPointerLeave", []);
  t.trail.update(640);
  assert.ok(t.trail.strengths.every(v => v === 0));
  t.time(700);
  t.event("onTouchStart", [finger(0)], true);
  t.time(740);
  t.event("onTouchMove", [finger(0.5)], true);
  t.trail.update(740);
  assert.ok(t.trail.strengths.every(v => v === 0));
  t.event("onTouchStart", [finger(0)]);
  t.event("onTouchMove", [finger(0.5), finger(0.8, 2)]);
  t.time(780);
  t.event("onTouchMove", [finger(1)]);
  t.trail.update(780);
  assert.ok(t.trail.strengths.every(v => v === 0));
});

test("reduced motion, requests, failure and successful exit suppress finger trails", () => {
  for (const flag of ["reduceMotion = true", "props.succeeded = true", "props.submitting = true", "props.failed = true"]) {
    const t = createTouchTrail();
    t.run(flag);
    t.event("onTouchStart", [{ identifier: 1, clientX: 0, clientY: 0 }]);
    t.time(40);
    t.event("onTouchMove", [{ identifier: 1, clientX: 0.5, clientY: 0 }]);
    t.trail.update(40);
    assert.ok(t.trail.strengths.every(v => v === 0));
  }
});

test("waiting and failure suppress mouse trails as well", () => {
  for (const flag of ["props.submitting = true", "props.failed = true"]) {
    const t = createTouchTrail();
    t.run(flag);
    t.run("onPointerMove({pointerType:'mouse',clientX:0,clientY:0})");
    t.time(40);
    t.run("onPointerMove({pointerType:'mouse',clientX:0.5,clientY:0})");
    t.trail.update(40);
    assert.ok(t.trail.strengths.every(value => value === 0));
  }
});

test("fixed-center mode ignores mouse and finger input", () => {
  const t = createTouchTrail();
  t.run("props.interactive = false");
  t.run("onPointerMove({pointerType:'mouse',clientX:1,clientY:1})");
  t.event("onTouchStart", [{ identifier: 1, clientX: 0, clientY: 0 }]);
  t.time(40);
  t.event("onTouchMove", [{ identifier: 1, clientX: 0.5, clientY: 0 }]);
  t.trail.update(40);
  assert.equal(t.run("isIntersecting"), false);
  assert.ok(t.trail.strengths.every(value => value === 0));
});
