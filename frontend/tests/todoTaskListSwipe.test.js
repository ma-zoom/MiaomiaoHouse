import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { parse, compileScript } from '@vue/compiler-sfc';
const dom = new JSDOM('<!doctype html><body></body>');
Object.assign(globalThis, { window: dom.window, document: dom.window.document,
  Element: dom.window.Element, HTMLElement: dom.window.HTMLElement, SVGElement: dom.window.SVGElement });
const { createApp, h, nextTick } = await import('vue');
const { descriptor } = parse(readFileSync(new URL('../src/components/TodoTaskList.vue', import.meta.url), 'utf8'));
const code = compileScript(descriptor, { id: 'task-list-swipe', inlineTemplate: true }).content
  .replace(/from\s+(['"])(vue|@lucide\/vue)\1/g, (_, quote, name) => `from ${JSON.stringify(import.meta.resolve(name))}`)
  .replace('"../utils/useTodoSwipe.js"', JSON.stringify(new URL('../src/utils/useTodoSwipe.js', import.meta.url).href));
const { default: TaskList } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
function pointer(el, type, x, y) {
  const event = new dom.window.MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' }, isPrimary: { value: true } });
  el.dispatchEvent(event);
}

test('mobile rows reveal deletion through swipe, block edit misclicks and retain an accessible edit alternative', async () => {
  const items = [{ id: 1, content: '第一条待办' }, { id: 2, content: '第二条待办' }];
  let edits = 0, deleted = null;
  const host = document.createElement('div'); document.body.append(host);
  const app = createApp({ render: () => h(TaskList, { mobile: true, items, isMutating: () => false,
    reminderLabel: () => '', attribution: () => '我创建', carryoverDays: () => 0,
    onEdit: () => { edits++; }, onDelete: todo => { deleted = todo.id; } }) });
  app.mount(host);
  try {
    assert.equal(host.querySelector('[aria-label="顺延一天"]'), null);
    const rows = host.querySelectorAll('.task-list-row');
    const front = rows[0].querySelector('.task-list-row-content');
    const remove = rows[0].querySelector('.task-swipe-delete');
    assert.equal(remove.disabled, true);
    assert.equal(remove.getAttribute('aria-hidden'), 'true');
    pointer(front, 'pointerdown', 220, 120);
    pointer(front, 'pointermove', 110, 121);
    pointer(rows[0].querySelector('.task-list-content'), 'lostpointercapture', 110, 121);
    pointer(front, 'pointerup', 110, 121);
    await nextTick();
    assert.equal(front.style.transform, 'translate3d(-76px, 0, 0)');
    assert.equal(remove.disabled, false);
    rows[0].querySelector('.task-list-content').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, detail: 1 }));
    assert.equal(edits, 0);
    await nextTick();
    assert.equal(remove.disabled, false);
    remove.click(); await nextTick();
    assert.equal(deleted, 1);
    assert.equal(front.style.transform, 'translate3d(0px, 0, 0)');
    rows[1].querySelector('[aria-label="编辑待办"]').click();
    assert.equal(edits, 1);
  } finally { app.unmount(); host.remove(); dom.window.close(); }
});
