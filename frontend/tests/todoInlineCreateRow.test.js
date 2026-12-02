import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { parse, compileScript } from '@vue/compiler-sfc';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, { window: dom.window, document: dom.window.document,
  Element: dom.window.Element, HTMLElement: dom.window.HTMLElement, SVGElement: dom.window.SVGElement });
const { createApp, h, nextTick, ref } = await import('vue');
const { descriptor } = parse(readFileSync(new URL('../src/components/TodoInlineCreateRow.vue', import.meta.url), 'utf8'));
const compiled = compileScript(descriptor, { id: 'inline-create-row', inlineTemplate: true }).content
  .replace(/from\s+(['"])(vue|@lucide\/vue)\1/g, (_, quote, name) => `from ${JSON.stringify(import.meta.resolve(name))}`);
const { default: Row } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

test('inline row edits content, respects composition Enter, and supports confirm/cancel and focus', async () => {
  const content = ref('');
  const saving = ref(false);
  let saves = 0;
  let cancels = 0;
  let focused = 0;
  let row;
  const host = document.createElement('div');
  document.body.append(host);
  const app = createApp({ render: () => h(Row, { ref: el => { row = el; }, content: content.value,
    saving: saving.value, 'onUpdate:content': value => { content.value = value; },
    onSave: () => { saves++; }, onCancel: () => { cancels++; }, onFocus: () => { focused++; } }) });
  app.mount(host);
  try {
    const input = host.querySelector('input');
    const confirm = host.querySelector('[aria-label="保存新增待办"]');
    assert.equal(confirm.disabled, true);
    row.focus({ preventScroll: true });
    assert.equal(document.activeElement, input);
    assert.equal(focused, 1, 'focusing the input requests a fresh visible-viewport layout');
    input.value = '中文行内待办';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await nextTick();
    assert.equal(content.value, '中文行内待办');
    assert.equal(confirm.disabled, false);
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229, bubbles: true, cancelable: true }));
    assert.equal(saves, 0);
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    assert.equal(saves, 1);
    confirm.click();
    assert.equal(saves, 2);
    const down = new dom.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true });
    confirm.dispatchEvent(down);
    assert.equal(down.defaultPrevented, true, 'tapping save should retain input focus and the system keyboard');
    saving.value = true;
    await nextTick();
    assert.equal(input.disabled, false);
    assert.equal(input.readOnly, true);
    assert.equal(document.activeElement, input);
    assert.equal(confirm.disabled, true);
    assert.equal(host.querySelector('[aria-label="取消新增待办"]').disabled, true);
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    assert.equal(saves, 2, 'Enter cannot submit again while the request is pending');
    saving.value = false;
    await nextTick();
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(cancels, 1);
    host.querySelector('[aria-label="取消新增待办"]').click();
    assert.equal(cancels, 2);
    assert.equal(host.querySelector('[role="dialog"]'), null);
  } finally {
    app.unmount();
    host.remove();
    dom.window.close();
  }
});
