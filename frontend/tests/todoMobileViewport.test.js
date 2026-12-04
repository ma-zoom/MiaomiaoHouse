import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderer, h } from 'vue';
import { useMobileVisualViewport } from '../src/utils/useMobileVisualViewport.js';

function setup(t) {
  const visualViewport = Object.assign(new EventTarget(), { height: 600, offsetTop: 0, scale: 1 });
  const windowMock = Object.assign(new EventTarget(), {
    innerWidth: 375, innerHeight: 600, visualViewport,
    matchMedia: () => ({ matches: true }),
    setTimeout, clearTimeout
  });
  const frames = new Map();
  let id = 0;
  globalThis.window = windowMock;
  globalThis.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  globalThis.cancelAnimationFrame = frame => { frames.delete(frame); };
  const flushFrame = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(callback => callback());
  };
  const { createApp } = createRenderer({ createElement: () => ({}), insert() {}, remove() {} });
  let viewport;
  const app = createApp({ setup() { viewport = useMobileVisualViewport(); return () => h('div'); } });
  app.mount({});
  flushFrame();
  t.after(() => {
    app.unmount();
    delete globalThis.window;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  function resize(height, offsetTop, width = windowMock.innerWidth) {
    Object.assign(visualViewport, { height, offsetTop });
    windowMock.innerWidth = width;
    visualViewport.dispatchEvent(new Event('resize'));
    flushFrame();
  }
  return { viewport, resize, flushFrame };
}

test('a todo dialog holds background height and top until the keyboard finishes closing', t => {
  const { viewport, resize, flushFrame } = setup(t);
  const close = viewport.hold();
  resize(235, 46);
  assert.deepEqual(viewport.style.value, { '--mobile-visible-height': '600px', '--mobile-visible-top': '0px' });
  assert.equal(viewport.compact.value, false);
  close();
  flushFrame();
  resize(590, 46);
  assert.equal(viewport.style.value['--mobile-visible-top'], '0px');
  resize(600, 0);
  resize(570, 1);
  assert.deepEqual(viewport.style.value, { '--mobile-visible-height': '570px', '--mobile-visible-top': '1px' });
});

test('rotation updates a held workbench and unmount can release it immediately', t => {
  const { viewport, resize, flushFrame } = setup(t);
  const release = viewport.hold();
  resize(410, 0, 720);
  resize(220, 32);
  assert.equal(viewport.style.value['--mobile-visible-height'], '410px');
  release(true);
  flushFrame();
  assert.deepEqual(viewport.style.value, { '--mobile-visible-height': '220px', '--mobile-visible-top': '32px' });
});
