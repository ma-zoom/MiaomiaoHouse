import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { parse, compileScript } from '@vue/compiler-sfc';

const dom = new JSDOM('<!doctype html><body></body>');
Object.assign(globalThis, { window: dom.window, document: dom.window.document,
  Element: dom.window.Element, HTMLElement: dom.window.HTMLElement, SVGElement: dom.window.SVGElement });
const { createApp, h, nextTick, ref } = await import('vue');
const { descriptor } = parse(readFileSync(new URL('../src/components/TodoTaskList.vue', import.meta.url), 'utf8'));
const code = compileScript(descriptor, { id: 'continuous-list', inlineTemplate: true }).content
  .replace(/from\s+(['"])(vue|@lucide\/vue)\1/g, (_, quote, name) => `from ${JSON.stringify(import.meta.resolve(name))}`)
  .replace('"../utils/useTodoSwipe.js"', JSON.stringify(new URL('../src/utils/useTodoSwipe.js', import.meta.url).href));
const { default: TaskList } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const base = { isMutating: () => false, reminderLabel: () => '', attribution: () => '', carryoverDays: todo => todo.carried || 0 };
function mount(props, slots) {
  const host = document.createElement('div'); document.body.append(host);
  const app = createApp({ render: () => h(TaskList, { ...base, ...props() }, slots) }); app.mount(host);
  return { host, dispose() { app.unmount(); host.remove(); } };
}

test('continuous groups preserve order within each group and completed items cannot remain carried', async () => {
  const items = ref([{ id: 1, content: '今天一' }, { id: 2, content: '顺延', carried: 7 },
    { id: 3, content: '今天二' }, { id: 4, content: '完成', completed: true, carried: 9 }]);
  const view = mount(() => ({ items: items.value, continuous: true, mobile: true, currentLabel: '11月17日' }));
  try {
    assert.deepEqual([...view.host.querySelectorAll('[data-todo-id]')].map(e => e.dataset.todoId), ['2', '1', '3', '4']);
    assert.deepEqual([...view.host.querySelectorAll('.task-group-heading h3')].map(e => e.textContent), ['顺延待办1', '11月17日2', '已完成1']);
    assert.deepEqual([...view.host.querySelectorAll('.task-group-heading h3')].map(e => e.getAttribute('aria-label')),
      ['顺延待办，1 项', '11月17日，2 项', '已完成，1 项']);
    items.value[1].completed = true; await nextTick();
    assert.equal(view.host.querySelector('[data-task-group=carried]'), null);
    assert.equal(view.host.querySelector('[data-task-group=completed] h3').textContent, '已完成2');
    assert.equal(view.host.querySelector('[data-task-group=completed] h3').getAttribute('aria-label'), '已完成，2 项');
    assert.equal(items.value[1].carried, 7, 'grouping must not rewrite task data');
  } finally { view.dispose(); }
});

test('mobile entry replaces the bottom trigger without disturbing the existing scroll container', async () => {
  const creating = ref(false); let created = 0;
  const view = mount(() => ({ items: [{ id: 1, content: '一条待办' }], continuous: true, mobile: true,
    creating: creating.value, onCreate: () => { created++; creating.value = true; } }),
    { 'create-row': () => h('form', { class: 'task-list-create-row' }, [h('input', { 'aria-label': '新增待办内容' })]) });
  try {
    const scroller = view.host.querySelector('[data-todo-scroll]'); scroller.scrollTop = 120;
    assert.equal(view.host.querySelectorAll('[aria-label="新建待办"]').length, 1);
    const trigger = view.host.querySelector('[aria-label="新建待办"]');
    trigger.click(); await nextTick();
    assert.equal(created, 1);
    assert.ok(view.host.querySelector('.task-list-composer form input'));
    assert.equal(trigger.isConnected, true, 'keep the return-focus target connected while editing');
    assert.equal(trigger.style.display, 'none');
    assert.equal(scroller.querySelector('input'), null);
    assert.equal(view.host.querySelector('[data-todo-scroll]'), scroller);
    assert.equal(scroller.scrollTop, 120);
    creating.value = false; await nextTick();
    assert.ok(view.host.querySelector('.task-list-composer [aria-label="新建待办"]'));
    assert.equal(view.host.querySelector('.task-composer-trigger'), trigger);
    assert.equal(trigger.style.display, '');
    assert.equal(scroller.scrollTop, 120);
  } finally { view.dispose(); }
});

test('empty ordinary lists keep a date heading and entry; unclassified lists retain their original structure', () => {
  const ordinary = mount(() => ({ items: [], continuous: true, mobile: true }));
  const unclassified = mount(() => ({ items: [], allowClassify: true, mobile: true }));
  try {
    assert.equal(ordinary.host.querySelector('[data-task-group=current] h3').textContent, '今天0');
    assert.ok(ordinary.host.querySelector('.task-list-composer'));
    assert.equal(unclassified.host.querySelector('.task-list-composer'), null);
    assert.ok(unclassified.host.querySelector('.task-list-heading'));
    assert.equal(unclassified.host.querySelector('.task-group-heading'), null);
  } finally { ordinary.dispose(); unclassified.dispose(); }
});
