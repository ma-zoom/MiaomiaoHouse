import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../src/utils/useMobileVisualViewport.js", import.meta.url), "utf8").replace(/^import .*;\r?\n/, "").replace("export function", "function");
function setup({ fallback = false } = {}) {
  let mounted, cleanup, changed, serial = 0, enabled = true, mobile = true;
  const frames = new Map();
  const win = new EventTarget(), visible = new EventTarget();
  Object.assign(visible, { height: 844, offsetTop: 0, scale: 1 });
  Object.assign(win, { innerHeight: 844, visualViewport: fallback ? undefined : visible, matchMedia: () => ({ matches: mobile }) });
  const context = { window: win, ref: value => ({ value }), computed: fn => ({ get value() { return fn(); } }), watch: (fn, cb) => { changed = cb; }, onMounted: fn => { mounted = fn; }, onBeforeUnmount: fn => { cleanup = fn; }, requestAnimationFrame: fn => { frames.set(++serial, fn); return serial; }, cancelAnimationFrame: id => frames.delete(id) };
  vm.createContext(context); vm.runInContext(source + "\nglobalThis.create = useMobileVisualViewport;", context);
  const api = context.create(() => enabled);
  const flush = () => { const queued = [...frames.values()]; frames.clear(); queued.forEach(fn => fn()); };
  mounted(); flush();
  return { api, frames, visible, win, flush, cleanup, setEnabled: value => { enabled = value; changed(); }, setMobile: value => { mobile = value; win.dispatchEvent(new Event("resize")); }, resize: (height, offsetTop = 0, scale = 1) => { Object.assign(visible, { height, offsetTop, scale }); visible.dispatchEvent(new Event("resize")); visible.dispatchEvent(new Event("scroll")); flush(); } };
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
test("older browsers use innerHeight, resize bursts coalesce and teardown cancels work", () => {
  const s = setup({ fallback: true }); s.win.innerHeight = 390;
  for (let i = 0; i < 5; i++) s.win.dispatchEvent(new Event("resize"));
  assert.equal(s.frames.size, 1); s.flush(); assert.equal(s.api.style.value["--mobile-visible-height"], "390px");
  s.win.dispatchEvent(new Event("orientationchange")); s.cleanup(); assert.equal(s.frames.size, 0);
  s.win.dispatchEvent(new Event("resize")); assert.equal(s.frames.size, 0);
});
