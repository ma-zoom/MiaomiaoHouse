import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { parse, compileScript } from '@vue/compiler-sfc';

const dom = new JSDOM('<!doctype html><body></body>');
const visible = Object.assign(new dom.window.EventTarget(), { width: 320, height: 568, offsetTop: 0, offsetLeft: 0 });
Object.defineProperty(dom.window, 'visualViewport', { value: visible });
Object.assign(globalThis, { window: dom.window, document: dom.window.document,
  Element: dom.window.Element, HTMLElement: dom.window.HTMLElement, SVGElement: dom.window.SVGElement,
  requestAnimationFrame: callback => setTimeout(callback, 0), cancelAnimationFrame: clearTimeout });
const { createApp, h, nextTick } = await import('vue');
const { descriptor } = parse(readFileSync(new URL('../src/components/TodoMobileMoreMenu.vue', import.meta.url), 'utf8'));
const compiled = compileScript(descriptor, { id: 'mobile-more-menu', inlineTemplate: true }).content
  .replace(/from\s+(['"])(vue|@lucide\/vue)\1/g, (_, quote, name) => `from ${JSON.stringify(import.meta.resolve(name))}`);
const { default: MoreMenu } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

function setup({ horizontal = false } = {}) {
  const host = document.createElement('div'); document.body.append(host);
  let actions = 0;
  const weeks = [];
  const app = createApp({ render: () => h(MoreMenu, {}, { default: ({ close }) => [
    h('button', { role: 'menuitem', onClick() { actions++; close(); } }, '回到今天'),
    ...(horizontal ? [h('div', { 'data-menu-row': '', role: 'group', 'aria-label': '切换周' }, [
      h('button', { role: 'menuitem', onClick() { weeks.push(-7); close(); } }, '上一周'),
      h('button', { role: 'menuitem', onClick() { weeks.push(7); close(); } }, '下一周')
    ])] : [
      h('button', { role: 'menuitem', disabled: true }, '上一周'),
      h('button', { role: 'menuitem' }, '下一周')
    ])
  ] }) });
  app.mount(host);
  const trigger = host.querySelector('button');
  trigger.getClientRects = () => [{ top: 76, bottom: 120, left: 268, right: 312, width: 44, height: 44 }];
  trigger.getBoundingClientRect = () => trigger.getClientRects()[0];
  return { host, trigger, weeks, get actions() { return actions; }, panel: () => document.querySelector('[role=menu]'),
    cleanup() { app.unmount(); host.remove(); visible.height = 568; } };
}
function key(target, name) { target.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); }

test('menu teleports to body, focuses an action and returns focus after selection', async () => {
  const s = setup();
  try {
    s.trigger.click(); await nextTick();
    assert.equal(s.trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(s.panel().parentElement, document.body);
    assert.equal(s.host.querySelector('[role=menu]'), null);
    assert.equal(document.activeElement.textContent, '回到今天');
    document.activeElement.click(); await nextTick();
    assert.equal(s.actions, 1);
    assert.equal(s.panel(), null);
    assert.equal(s.trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(document.activeElement, s.trigger);
  } finally { s.cleanup(); }
});

test('arrow navigation skips disabled actions and Escape closes with focus restored', async () => {
  const s = setup();
  try {
    s.trigger.click(); await nextTick();
    key(document.activeElement, 'ArrowDown');
    assert.equal(document.activeElement.textContent, '下一周');
    key(document.activeElement, 'Home');
    assert.equal(document.activeElement.textContent, '回到今天');
    key(document.activeElement, 'End');
    assert.equal(document.activeElement.textContent, '下一周');
    key(document.activeElement, 'Escape'); await nextTick();
    assert.equal(s.panel(), null);
    assert.equal(document.activeElement, s.trigger);
  } finally { s.cleanup(); }
});

test('outside pointer closes the overlay and viewport resizing keeps its bounds visible', async () => {
  const s = setup();
  try {
    s.trigger.click(); await nextTick(); await nextTick();
    assert.equal(s.panel().style.left, '64px');
    assert.equal(s.panel().style.width, '248px');
    visible.height = 260;
    visible.dispatchEvent(new dom.window.Event('resize'));
    await new Promise(done => setTimeout(done, 10)); await nextTick();
    assert.ok(parseFloat(s.panel().style.top) + parseFloat(s.panel().style.maxHeight) <= 252);
    document.body.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true })); await nextTick();
    assert.equal(s.panel(), null);
  } finally { s.cleanup(); }
});

test('keyboard focus scrolls inside a short menu without scrolling the page', async () => {
  const s = setup();
  try {
    s.trigger.click(); await nextTick(); await nextTick();
    const panel = s.panel();
    Object.defineProperty(panel, 'clientHeight', { value: 100 });
    panel.getBoundingClientRect = () => ({ top: 126, bottom: 226 });
    const buttons = [...panel.querySelectorAll('button')];
    buttons[2].getBoundingClientRect = () => ({ top: 220 - panel.scrollTop, bottom: 264 - panel.scrollTop });
    key(document.activeElement, 'End');
    assert.equal(document.activeElement, buttons[2]);
    assert.equal(panel.scrollTop, 44);
    assert.equal(document.documentElement.scrollTop, 0);
  } finally { s.cleanup(); }
});

test('Escape also closes when focus is on the expanded trigger', async () => {
  const s = setup();
  try {
    s.trigger.click(); await nextTick();
    s.trigger.focus();
    key(s.trigger, 'Escape'); await nextTick();
    assert.equal(s.panel(), null);
    assert.equal(s.trigger.getAttribute('aria-expanded'), 'false');
  } finally { s.cleanup(); }
});

test('paired week actions support horizontal keys, close independently, and retain the ellipsis-only trigger', async () => {
  const s = setup({ horizontal: true });
  try {
    assert.equal(s.trigger.querySelectorAll('svg').length, 1);
    assert.ok(s.trigger.querySelector('.lucide-ellipsis'));
    s.trigger.click(); await nextTick();
    key(document.activeElement, 'ArrowDown');
    assert.equal(document.activeElement.textContent, '上一周');
    key(document.activeElement, 'ArrowRight');
    assert.equal(document.activeElement.textContent, '下一周');
    key(document.activeElement, 'ArrowLeft');
    assert.equal(document.activeElement.textContent, '上一周');
    const modified = new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(modified);
    assert.equal(modified.defaultPrevented, false, 'preserve browser navigation shortcuts');
    document.activeElement.click(); await nextTick();
    assert.deepEqual(s.weeks, [-7]);
    assert.equal(s.panel(), null);
    assert.equal(document.activeElement, s.trigger);
    s.trigger.click(); await nextTick();
    key(document.activeElement, 'End');
    document.activeElement.click(); await nextTick();
    assert.deepEqual(s.weeks, [-7, 7]);
    assert.equal(s.panel(), null);
  } finally { s.cleanup(); }
});
