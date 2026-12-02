import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { ref } from "vue";
import { calculateCalendarFisheye } from "../src/utils/useCalendarFisheye.js";

const cells = Array.from({ length: 42 }, (_, i) => ({
  key: String(i), x: i % 7 * 56, y: Math.floor(i / 7) * 56, width: 48, height: 48
}));
const bounds = { width: 384, height: 328 };
const center = cell => ({ x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 });

test("focused date grows like the todo week and its neighbours yield in both axes", () => {
  const { focusedDate, transforms } = calculateCalendarFisheye(cells, center(cells[17]), bounds);
  assert.equal(focusedDate, "17");
  assert.equal(transforms[17].scale, 1.18);
  assert.equal(transforms[17].translateY, -2);
  assert.ok(transforms[16].translateX < 0);
  assert.ok(transforms[18].translateX > 0);
  assert.ok(transforms[10].translateY < 0);
  assert.ok(transforms[24].translateY > 0);
  assert.equal(transforms[41].scale, 1);
});

test("enlarged dates remain inside the grid at every edge and corner", () => {
  for (const cell of cells) {
    const { transforms } = calculateCalendarFisheye(cells, center(cell), bounds);
    for (const item of cells) {
      const motion = transforms[item.key];
      const x = item.x + motion.translateX - item.width * (motion.scale - 1) / 2;
      const y = item.y + motion.translateY - item.height * (motion.scale - 1) / 2;
      assert.ok(x >= -1e-9 && x + item.width * motion.scale <= bounds.width + 1e-9);
      assert.ok(y >= -1e-9 && y + item.height * motion.scale <= bounds.height + 1e-9);
    }
  }
});

test("moving focus replaces the last pose without accumulating scale or displacement", () => {
  const first = calculateCalendarFisheye(cells, center(cells[10]), bounds);
  const next = calculateCalendarFisheye(cells, center(cells[31]), bounds);
  const returned = calculateCalendarFisheye(cells, center(cells[10]), bounds);
  assert.equal(next.focusedDate, "31");
  assert.equal(next.transforms[10].scale, 1);
  assert.deepEqual(returned, first);
});

test("only real dates participate; an empty month has no focus", () => {
  const realDates = cells.slice(6, 36);
  const result = calculateCalendarFisheye(realDates, center(cells[6]), bounds);
  assert.equal(result.focusedDate, "6");
  assert.equal(result.transforms[0], undefined);
  assert.equal(Object.keys(result.transforms).length, 30);
  assert.deepEqual(calculateCalendarFisheye([], { x: 0, y: 0 }, bounds), { focusedDate: "", transforms: {} });
});

test("small mobile dates retain the same peak scale and finite transforms", () => {
  const narrow = cells.map(cell => ({ ...cell, x: cell.x / 2, width: cell.width / 2 }));
  const result = calculateCalendarFisheye(narrow, center(narrow[17]), { width: 192, height: 328 });
  assert.equal(result.transforms[17].scale, 1.18);
  assert.ok(Object.values(result.transforms).every(item => Object.values(item).every(Number.isFinite)));
});

function interaction(reduced) {
  const mounted = [], disposed = [], frames = new Map(), listeners = new Map();
  let serial = 0, time = 0, disconnected = false;
  const elements = cells.map(cell => ({ style: {}, dataset: { date: cell.key }, offsetLeft: cell.x, offsetTop: cell.y, offsetWidth: cell.width, offsetHeight: cell.height }));
  const grid = { querySelectorAll: () => elements, getBoundingClientRect: () => ({ left: 100, top: 200, ...bounds }), clientWidth: bounds.width, clientHeight: bounds.height };
  const context = vm.createContext({
    ref, onMounted: fn => mounted.push(fn), onBeforeUnmount: fn => disposed.push(fn),
    ResizeObserver: class { observe() {} disconnect() { disconnected = true; } },
    window: {
      matchMedia: () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }),
      getComputedStyle: () => ({ columnGap: "8px", rowGap: "8px" }),
      requestAnimationFrame: fn => { frames.set(++serial, fn); return serial; },
      cancelAnimationFrame: id => frames.delete(id),
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: type => listeners.delete(type)
    }
  });
  const source = readFileSync(new URL("../src/utils/useCalendarFisheye.js", import.meta.url), "utf8").replace(/^import .*;\r?\n/, "").replaceAll("export function", "function");
  vm.runInContext(source, context);
  const api = context.useCalendarFisheye({ value: grid });
  mounted.forEach(fn => fn());
  const movePoint = point => api.onPointerMove({ pointerType: "mouse", isPrimary: true, buttons: 0, clientX: 100 + point.x, clientY: 200 + point.y, target: { closest: () => null } });
  const move = index => movePoint(center(cells[index]));
  const flush = () => { time += 1000 / 60; const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn(time)); };
  const settle = () => { for (let i = 0; i < 120 && frames.size; i++) flush(); assert.equal(frames.size, 0, "motion stops scheduling frames once settled"); };
  const pose = index => {
    const match = elements[index].style.transform?.match(/translate3d\(([-\d.]+)px, ([-\d.]+)px, 0\) scale\(([-\d.]+)\)/);
    return match ? { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) } : { x: 0, y: 0, scale: 1 };
  };
  return { api, move, movePoint, flush, settle, pose, elements, frames, listeners, dispose: () => disposed.forEach(fn => fn()), disconnected: () => disconnected };
}

for (const reduced of [false, true]) {
  test(`mouse hover magnifies without a click when reduced motion is ${reduced}`, () => {
    const home = interaction(reduced);
    try {
      home.move(17); home.flush();
      assert.equal(home.api.active.value, true);
      assert.equal(home.api.focusedDate.value, "17");
      assert.ok(home.pose(17).scale > 1 && home.pose(17).scale < 1.18);
      home.settle();
      assert.equal(home.pose(17).scale, 1.18);
      home.move(18); home.flush();
      assert.equal(home.api.focusedDate.value, "18");
      home.settle();
      assert.equal(home.pose(18).scale, 1.18);
      home.api.reset();
      assert.equal(home.api.active.value, false);
      assert.ok(home.elements.every(element => !element.style.transform));
    } finally { home.dispose(); }
  });
}

test("cancel and unmount discard pending hover frames and release listeners", () => {
  const home = interaction(true);
  home.move(17); home.api.reset(); home.flush();
  assert.equal(home.api.active.value, false);
  home.move(18); home.dispose(); home.flush();
  assert.equal(home.frames.size, 0);
  assert.equal(home.listeners.size, 0);
  assert.equal(home.disconnected(), true);
  assert.equal(home.api.active.value, false);
});

test("crossing a layout gap keeps the current animation instead of resetting on the DOM target", () => {
  const home = interaction(true);
  try {
    home.move(17); home.settle();
    home.movePoint({ x: cells[17].x + cells[17].width + 4, y: center(cells[17]).y });
    home.flush();
    assert.equal(home.api.active.value, true);
    assert.ok(home.pose(17).scale > 1.15);
    assert.ok(home.elements.every(element => !!element.style.transform));
    home.settle();
  } finally { home.dispose(); }
});

test("rapid changes share one frame and retreat and reentry continue from the current pose", () => {
  const home = interaction(false);
  try {
    for (let i = 7; i <= 20; i++) home.move(i);
    assert.equal(home.frames.size, 1);
    home.flush();
    assert.equal(home.api.focusedDate.value, "20");
    home.settle();
    home.api.release(); home.flush();
    const retreat = home.pose(20).scale;
    assert.ok(retreat > 1 && retreat < 1.18);
    home.move(20); home.flush();
    assert.ok(home.pose(20).scale > retreat && home.pose(20).scale < 1.18);
    home.settle();
    home.api.release(); home.settle();
    assert.equal(home.api.active.value, false);
    assert.ok(home.elements.every(element => !element.style.transform));
  } finally { home.dispose(); }
});
