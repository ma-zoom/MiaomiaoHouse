import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../src/utils/useMobileVisualViewport.js", import.meta.url), "utf8").replace(/^import .*;\r?\n/, "").replace("export function", "function");
function setup({ fallback = false, keepLayout } = {}) {
  let mounted, cleanup, changed, serial = 0, enabled = true, mobile = true;
  const frames = new Map();
  const win = new EventTarget(), visible = new EventTarget();
  Object.assign(visible, { height: 844, offsetTop: 0, scale: 1 });
  Object.assign(win, { innerHeight: 844, visualViewport: fallback ? undefined : visible, matchMedia: () => ({ matches: mobile }) });
  const pending = [];
  const documentStub = { activeElement: null };
  win.setTimeout = (fn) => { pending.push(fn); return pending.length; };
  win.clearTimeout = (id) => { pending[id - 1] = null; };
  const context = { Date, document: documentStub, window: win, ref: value => ({ value }), computed: fn => ({ get value() { return fn(); } }), watch: (fn, cb) => { changed = cb; }, onMounted: fn => { mounted = fn; }, onBeforeUnmount: fn => { cleanup = fn; }, requestAnimationFrame: fn => { frames.set(++serial, fn); return serial; }, cancelAnimationFrame: id => frames.delete(id) };
  vm.createContext(context); vm.runInContext(source + "\nglobalThis.create = useMobileVisualViewport;", context);
  const api = context.create(() => enabled, keepLayout);
  const flush = () => { const queued = [...frames.values()]; frames.clear(); queued.forEach(fn => fn()); };
  mounted(); flush();
  return { api, frames, visible, win, pending, document: documentStub, flush, cleanup, setEnabled: value => { enabled = value; changed(); }, setMobile: value => { mobile = value; win.dispatchEvent(new Event("resize")); }, resize: (height, offsetTop = 0, scale = 1) => { Object.assign(visible, { height, offsetTop, scale }); visible.dispatchEvent(new Event("resize")); visible.dispatchEvent(new Event("scroll")); flush(); }, flushTimers() { const queued = pending.splice(0).filter(Boolean); queued.forEach((fn) => fn()); } };
}
test("keyboard, panning and repeated rotation restore exact available height", () => {
  const s = setup();
  for (let i = 0; i < 3; i++) {
    s.resize(430, 30); assert.equal(s.api.style.value["--mobile-visible-height"], "430px"); assert.equal(s.api.style.value["--mobile-visible-top"], "30px");
    s.resize(205, 16); assert.equal(s.api.compact.value, true);
    s.resize(390); assert.equal(s.api.compact.value, false);
    s.resize(844); assert.equal(s.api.style.value["--mobile-visible-height"], "844px"); assert.equal(s.api.style.value["--mobile-visible-top"], "0px");
  }
});
test("a dialog follows the keyboard without resizing the page behind it, including rotation", () => {
  let dialogOpen = true;
  const shell = setup({ keepLayout: () => dialogOpen });
  const dialog = setup();
  for (const s of [shell, dialog]) s.resize(386, 40);
  assert.equal(shell.api.style.value["--mobile-visible-height"], "844px");
  assert.equal(shell.api.style.value["--mobile-visible-top"], "0px");
  assert.equal(dialog.api.style.value["--mobile-visible-height"], "386px");
  assert.equal(dialog.api.style.value["--mobile-visible-top"], "40px");
  for (const s of [shell, dialog]) {
    s.win.innerHeight = 390;
    s.document.activeElement = { matches: () => true };
    s.win.dispatchEvent(new Event("orientationchange"));
    s.resize(215, 32);
  }
  assert.equal(shell.api.compact.value, false);
  assert.equal(shell.api.style.value["--mobile-visible-height"], "390px");
  assert.equal(dialog.api.compact.value, true);
  assert.equal(dialog.api.style.value["--mobile-visible-top"], "32px");
  dialogOpen = false;
  shell.resize(390);
  shell.resize(240, 18);
  assert.equal(shell.api.style.value["--mobile-visible-height"], "240px");
  assert.equal(shell.api.style.value["--mobile-visible-top"], "18px");
});
test("the shell stays still through keyboard animation frames before and after a dialog closes", () => {
  let dialogOpen = true;
  const shell = setup({ keepLayout: () => dialogOpen });
  for (const height of [800, 740, 700, 386, 445, 641, 790, 844]) {
    if (height === 445) dialogOpen = false;
    shell.resize(height, 40);
    assert.equal(shell.api.style.value["--mobile-visible-height"], "844px");
    assert.equal(shell.api.style.value["--mobile-visible-top"], "0px");
  }
  shell.resize(780);
  assert.equal(shell.api.style.value["--mobile-visible-height"], "780px");
  dialogOpen = true;
  shell.resize(386, 40);
  dialogOpen = false;
  shell.document.activeElement = { matches: () => true };
  shell.resize(440, 60);
  assert.equal(shell.api.style.value["--mobile-visible-height"], "440px");
  assert.equal(shell.api.style.value["--mobile-visible-top"], "60px");
});
test("pinch zoom and transient zero heights do not shrink the workbench", () => {
  const s = setup(); s.resize(422, 100, 2); assert.equal(s.api.style.value["--mobile-visible-height"], "844px");
  s.resize(0); assert.equal(s.api.style.value["--mobile-visible-height"], "844px");
  s.resize(430, -10); assert.equal(s.api.style.value["--mobile-visible-top"], "0px");
});
test("desktop or leaving the four pages removes sizing and can reactivate", () => {
  const s = setup(); s.setMobile(false); s.flush(); assert.equal(s.api.active.value, false);
  s.setMobile(true); s.flush(); assert.equal(s.api.active.value, true);
  s.setEnabled(false); s.flush(); assert.equal(s.api.active.value, false);
  s.setEnabled(true); s.flush(); assert.equal(s.api.active.value, true);
});
test("a full-height stale offset does not pin the shell, and rotation settle prefers layout height", () => {
  const s = setup();
  s.resize(844, 72);
  assert.equal(s.api.style.value["--mobile-visible-height"], "844px");
  assert.equal(s.api.style.value["--mobile-visible-top"], "0px");

  s.win.innerHeight = 874;
  Object.assign(s.visible, { height: 402, offsetTop: 88, scale: 1 });
  s.win.dispatchEvent(new Event("orientationchange"));
  s.flush();
  assert.equal(s.api.style.value["--mobile-visible-height"], "874px");
  assert.equal(s.api.style.value["--mobile-visible-top"], "0px");
  s.flushTimers();
  s.flush();

  s.resize(430, 30);
  assert.equal(s.api.style.value["--mobile-visible-height"], "430px");
  assert.equal(s.api.style.value["--mobile-visible-top"], "30px");
});
test("rotation while a field is focused still follows the keyboard", () => {
  const s = setup();
  s.document.activeElement = { matches: () => true };
  s.win.innerHeight = 874;
  Object.assign(s.visible, { height: 430, offsetTop: 28, scale: 1 });
  s.win.dispatchEvent(new Event("orientationchange"));
  s.flush();
  assert.equal(s.api.style.value["--mobile-visible-height"], "430px");
  assert.equal(s.api.style.value["--mobile-visible-top"], "28px");
});
test("unusable scale or height clears a stale offset and a later settle can replace it", () => {
  const s = setup();
  s.resize(430, 30);
  s.resize(120, 40, 2);
  assert.equal(s.api.style.value["--mobile-visible-height"], "430px");
  assert.equal(s.api.style.value["--mobile-visible-top"], "0px");
  s.resize(0, 12);
  assert.equal(s.api.style.value["--mobile-visible-height"], "430px");
  assert.equal(s.api.style.value["--mobile-visible-top"], "0px");

  s.win.innerHeight = 874;
  Object.assign(s.visible, { height: 874, offsetTop: 56, scale: 1 });
  s.flushTimers();
  s.flush();
  assert.equal(s.api.style.value["--mobile-visible-height"], "874px");
  assert.equal(s.api.style.value["--mobile-visible-top"], "0px");
  assert.equal(s.pending.length, 0);
});
test("older browsers use innerHeight, resize bursts coalesce and teardown cancels work", () => {
  const s = setup({ fallback: true }); s.win.innerHeight = 390;
  for (let i = 0; i < 5; i++) s.win.dispatchEvent(new Event("resize"));
  assert.equal(s.frames.size, 1); s.flush(); assert.equal(s.api.style.value["--mobile-visible-height"], "390px");
  s.win.dispatchEvent(new Event("orientationchange")); s.cleanup(); assert.equal(s.frames.size, 0);
  s.win.dispatchEvent(new Event("resize")); assert.equal(s.frames.size, 0);
});
