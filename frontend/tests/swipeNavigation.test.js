import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../src/utils/useSwipeNavigation.js", import.meta.url), "utf8").replace(/^import .*;\r?\n/, "").replace("export function", "function");
function setup({ allowed = true, reduced = false, horizontalRatio = 1, enabled = () => true } = {}) {
  const steps = [], captures = new Set(), frames = new Map(); let serial = 0, cleanup;
  const ctx = { ref: value => ({ value }), computed: fn => ({ get value() { return fn(); } }),
    onMounted: fn => fn(), onBeforeUnmount: fn => { cleanup = fn; }, performance: { now: () => 100 },
    window: { innerWidth: 390, matchMedia: query => ({ matches: query.includes("reduced-motion") ? reduced : true }), addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: fn => { frames.set(++serial, fn); return serial; }, cancelAnimationFrame: id => frames.delete(id) };
  vm.createContext(ctx); vm.runInContext(source + "\nglobalThis.createSwipe = useSwipeNavigation;", ctx);
  const api = ctx.createSwipe({ onStep: step => steps.push(step), canStep: () => allowed, horizontalRatio, enabled });
  const element = { clientWidth: 300, setPointerCapture: id => captures.add(id), hasPointerCapture: id => captures.has(id), releasePointerCapture: id => captures.delete(id) };
  const event = (x, y = 100, extra = {}) => ({ isPrimary: true, pointerId: 1, pointerType: "touch", clientX: x, clientY: y, currentTarget: element, target: { closest: () => false }, cancelable: true, preventDefault() {}, ...extra });
  const runFrames = () => { [...frames.values()].forEach(fn => fn()); frames.clear(); };
  return { api, steps, captures, frames, event, runFrames, cleanup: () => cleanup() };
}
test("horizontal navigation commits once and suppresses the drag click", () => {
  const s = setup(); s.api.bindings.onPointerdown(s.event(280)); s.api.bindings.onPointermove(s.event(100)); s.runFrames();
  assert.match(s.api.style.value.transform, /-48px/); s.api.bindings.onPointerup(s.event(100)); assert.deepEqual(s.steps, [1]);
  let stopped = false; s.api.bindings.onClickCapture({ detail: 1, preventDefault() {}, stopPropagation() { stopped = true; } }); assert.equal(stopped, true); assert.equal(s.captures.size, 0);
});
test("vertical movement and cancellation never navigate", () => {
  for (const cancel of [false, true]) { const s = setup(); s.api.bindings.onPointerdown(s.event(100)); s.api.bindings.onPointermove(s.event(cancel ? 250 : 102, cancel ? 100 : 160)); if (cancel) s.api.bindings.onPointercancel(); s.api.bindings.onPointerup(s.event(250)); assert.deepEqual(s.steps, []); assert.equal(s.frames.size, 0); }
});
test("distance threshold and unavailable boundary do not change pages", () => {
  for (const [allowed, x] of [[true, 120], [false, 280]]) { const s = setup({ allowed }); s.api.bindings.onPointerdown(s.event(100)); s.api.bindings.onPointermove(s.event(x)); s.api.bindings.onPointerup(s.event(x)); assert.deepEqual(s.steps, []); }
});
test("editable controls and OS edge gestures are ignored", () => {
  const s = setup(); for (const event of [s.event(8), s.event(100,100,{target:{closest:()=>true}})]) { s.api.bindings.onPointerdown(event); s.api.bindings.onPointermove(s.event(280)); s.api.bindings.onPointerup(s.event(280)); } assert.deepEqual(s.steps, []);
});
test("reduced motion keeps navigation without finger translation", () => {
  const s = setup({ reduced: true }); s.api.bindings.onPointerdown(s.event(100)); s.api.bindings.onPointermove(s.event(280)); s.runFrames(); assert.equal(s.api.style.value.transform, undefined); s.api.bindings.onPointerup(s.event(280)); assert.deepEqual(s.steps, [-1]);
});
test("implicit capture transfer survives, second touch and unmount cancel", () => {
  const s = setup(); s.api.bindings.onPointerdown(s.event(100)); s.api.bindings.onPointermove(s.event(250)); s.api.bindings.onLostpointercapture({target:{}}); s.api.bindings.onPointerup(s.event(250)); assert.deepEqual(s.steps, [-1]);
  s.api.bindings.onPointerdown(s.event(100)); s.api.bindings.onPointermove(s.event(250)); s.api.bindings.onPointerdown(s.event(200,100,{isPrimary:false,pointerId:2})); s.api.bindings.onPointerup(s.event(250)); assert.deepEqual(s.steps, [-1]);
  s.api.bindings.onPointerdown(s.event(100)); s.api.bindings.onPointermove(s.event(250)); s.cleanup(); assert.equal(s.frames.size, 0); assert.equal(s.captures.size, 0);
});

test("daily navigation yields to diagonal scrolling and rejects a vertical finish", () => {
  const s = setup({ horizontalRatio: 1.5 });
  s.api.bindings.onPointerdown(s.event(200));
  s.api.bindings.onPointermove(s.event(180, 118));
  s.api.bindings.onPointerup(s.event(100, 150));
  assert.deepEqual(s.steps, []);
  s.api.bindings.onPointerdown(s.event(200));
  s.api.bindings.onPointermove(s.event(180, 102));
  s.api.bindings.onPointerup(s.event(100, 220));
  assert.deepEqual(s.steps, []);
  assert.equal(s.captures.size, 0);
});

test("editing or loading beginning during a gesture cancels it permanently", () => {
  let enabled = true;
  const s = setup({ enabled: () => enabled });
  s.api.bindings.onPointerdown(s.event(250));
  s.api.bindings.onPointermove(s.event(200));
  enabled = false;
  s.api.bindings.onPointermove(s.event(150));
  enabled = true;
  s.api.bindings.onPointerup(s.event(100));
  assert.deepEqual(s.steps, []);
  assert.equal(s.captures.size, 0);
  assert.equal(s.frames.size, 0);
});
