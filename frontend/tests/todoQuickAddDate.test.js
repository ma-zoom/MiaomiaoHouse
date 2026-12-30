import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { DEFAULT_TODO_QUADRANT } from '../../shared/todoPreferences.mjs';
import { ref, computed, nextTick } from 'vue';
import { parse, compileScript } from '@vue/compiler-sfc';

const { descriptor } = parse(readFileSync(new URL('../src/components/TodoQuadrantView.vue', import.meta.url), 'utf8'));
const script = compileScript(descriptor, { id: 'quick-add-date' });
const names = ['boardTodo', 'persistentTab', 'createQuickAddDraft', 'quickAdd', 'quickAddReminderTimeMin', 'openQuickAdd', 'closeQuickAdd', 'saveQuickTodo', 'saveQuickTodoOnEnter', 'timeToRemindAt', 'reminderTimeMinFor', 'selectDate'];
const code = script.scriptSetupAst.filter(node => node.type === 'VariableDeclaration'
  ? node.declarations.some(d => names.includes(d.id.name))
  : node.type === 'FunctionDeclaration' && names.includes(node.id.name)
).map(node => descriptor.scriptSetup.content.slice(node.start, node.end)).join('\n');

function setup(create) {
  const calls = [];
  const restoredFocus = [];
  const messages = [];
  const selectedDate = ref('2026-09-11');
  const context = { DEFAULT_TODO_QUADRANT, ref, computed, nextTick, selectedDate, filter: ref("day"), loadedTodosWorkspaceId: 7,
    handleLostWorkspace: () => false, pastReminder: value => !!value && value.slice(0, 16) < '2026-09-11 09:00', todoRequestId: () => "a".repeat(32), props: { sessionToken: 'test' }, todos: ref([]),
    workMode: ref('quadrant'), document: { activeElement: null }, quickAddReturnFocusElement: null,
    restoreFocus(element) { restoredFocus.push(element); },
    showCollaborationMessage(message, type) { messages.push({ message, type }); }, dismissAppToast() {},
    quickAddInputRef: ref(null), visibleMonth: ref('2026-09'), monthExpanded: ref(false),
    todayKey: () => '2026-09-11', syncMobileInputViewport() {}, restoreMobileWorkbenchViewport() {},
    setSyncStatus() {}, invalidatePendingTodoLoads() {}, selectDate: key => { selectedDate.value = key; },
    createPersonalTodo: async (token, payload) => { calls.push(payload); return create ? create(payload) : { item: { id: 1, ...payload } }; }
  };
  vm.createContext(context);
  vm.runInContext(code + '\nglobalThis.api = { quickAdd, quickAddReminderTimeMin, openQuickAdd, closeQuickAdd, saveQuickTodo, saveQuickTodoOnEnter, selectDate };', context);
  return { ...context, calls, restoredFocus, messages };
}

test('reopening a plain quick add resets both the date and the quadrant', async () => {
  const s = setup();
  const listButton = {};
  await s.api.openQuickAdd(undefined, listButton);
  assert.equal(s.api.quickAdd.value.todoDate, '2026-09-11');
  assert.equal(s.api.quickAdd.value.quadrant, 3);
  s.api.quickAdd.value.quadrant = 4;
  s.api.quickAdd.value.todoDate = '2026-10-01';
  s.api.quickAdd.value.scheduleExpanded = true;
  s.api.closeQuickAdd(); s.selectedDate.value = '2026-09-12'; await s.api.openQuickAdd();
  assert.deepEqual(s.restoredFocus, [listButton]);
  assert.equal(s.api.quickAdd.value.todoDate, '2026-09-12');
  assert.equal(s.api.quickAdd.value.quadrant, 3);
  assert.equal(s.api.quickAdd.value.scheduleExpanded, false);
});

test('a targeted add uses its own quadrant, the next plain add defaults to 3', async () => {
  const s = setup();
  await s.api.openQuickAdd(1);
  s.api.quickAdd.value.content = '直接指定';
  await s.api.saveQuickTodo();
  assert.equal(s.calls[0].quadrant, 1);
  await s.api.openQuickAdd();
  assert.equal(s.api.quickAdd.value.quadrant, 3);
});

test('ordinary list saves to the default quadrant without prompting', async () => {
  const s = setup();
  s.workMode.value = 'simple';
  await s.api.openQuickAdd();
  assert.equal(s.api.quickAdd.value.quadrant, 3);
  s.api.quickAdd.value.content = '普通清单任务';
  await s.api.saveQuickTodo();
  assert.equal(s.calls[0].quadrant, 3);
});

test('Chinese composition confirmation does not submit a new task', async () => {
  const s = setup();
  await s.api.openQuickAdd();
  s.api.quickAdd.value.content = '中文待办';
  await s.api.saveQuickTodoOnEnter({ isComposing: true, keyCode: 229 });
  assert.equal(s.calls.length, 0);
  await s.api.saveQuickTodoOnEnter({ isComposing: false, keyCode: 13, preventDefault() {} });
  assert.equal(s.calls.length, 1);
});

test('saves changed date and reminder together then displays the created day', async () => {
  const s = setup(); await s.api.openQuickAdd();
  Object.assign(s.api.quickAdd.value, { content: ' 看牙 ', todoDate: '2026-10-01', remindTime: '09:30' });
  await s.api.saveQuickTodo();
  assert.equal(s.calls[0].todo_date, '2026-10-01');
  assert.equal(s.calls[0].remind_at, '2026-10-01 09:30:00');
  assert.equal(s.calls[0].content, '看牙');
  assert.equal(s.selectedDate.value, '2026-10-01');
  assert.equal(s.api.quickAdd.value.visible, false);
  assert.equal(s.todos.value.length, 1);
});

test('cleared date blocks Enter save without losing input', async () => {
  const s = setup(); await s.api.openQuickAdd();
  Object.assign(s.api.quickAdd.value, { content:'看牙', todoDate:'' });
  await s.api.saveQuickTodo();
  assert.equal(s.calls.length, 0);
  assert.deepEqual(s.messages, [{ message: '请选择待办日期。', type: 'error' }]);
  assert.equal(s.api.quickAdd.value.content, '看牙');
});

test('过去的提醒不发起写入，清除后可以用同一新建请求保存', async () => {
  const s = setup();
  await s.api.openQuickAdd();
  Object.assign(s.api.quickAdd.value, { content: '对账', remindTime: '08:59' });
  await s.api.saveQuickTodo();
  assert.equal(s.calls.length, 0);
  assert.match(s.messages[0].message, /已过/);
  assert.equal(s.api.quickAdd.value.visible, true);
  s.api.quickAdd.value.remindTime = '';
  await s.api.saveQuickTodo();
  assert.equal(s.calls[0].expectedWorkspaceId, 7);
  assert.equal(s.calls[0].requestId, 'a'.repeat(32));
  assert.equal(s.calls[0].remind_at, null);
});

test('reminder lower bound follows draft date rather than page date', async () => {
  const s = setup(); await s.api.openQuickAdd();
  assert.match(s.api.quickAddReminderTimeMin.value, /^\d{2}:\d{2}$/);
  s.api.quickAdd.value.todoDate = '2026-09-12';
  assert.equal(s.api.quickAddReminderTimeMin.value, '');
  s.selectedDate.value = '2026-09-12';
  s.api.quickAdd.value.todoDate = '2026-09-11';
  assert.match(s.api.quickAddReminderTimeMin.value, /^\d{2}:\d{2}$/);
});

test('failed save preserves changed date and permits retry without reminder', async () => {
  let attempt = 0;
  const s = setup(payload => { if (!attempt++) throw Error('网络错误'); return { item:{ id:1, ...payload } }; });
  await s.api.openQuickAdd();
  Object.assign(s.api.quickAdd.value, { content:'看牙', todoDate:'2026-10-01' });
  await s.api.saveQuickTodo();
  assert.equal(s.api.quickAdd.value.todoDate, '2026-10-01');
  assert.equal(s.api.quickAdd.value.visible, true);
  assert.equal(s.api.quickAdd.value.saving, false);
  assert.equal(s.selectedDate.value, '2026-09-11');
  assert.deepEqual(s.messages, [{ message: '网络错误', type: 'error' }]);
  await s.api.saveQuickTodo();
  assert.equal(s.calls[1].remind_at, null);
  assert.equal(s.api.quickAdd.value.visible, false);
});

test('the ordinary list dialog preserves its draft and selected date on repeated add', async () => {
  const s = setup();
  s.workMode.value = 'simple';
  let focused = 0;
  s.quickAddInputRef.value = { focus() { focused++; } };
  await s.api.openQuickAdd();
  assert.equal(s.api.quickAdd.value.visible, true);
  s.api.quickAdd.value.content = '保留中文草稿';
  s.api.quickAdd.value.todoDate = '2026-09-12';
  await s.api.openQuickAdd();
  assert.equal(s.api.quickAdd.value.content, '保留中文草稿');
  assert.equal(s.api.quickAdd.value.todoDate, '2026-09-12');
  assert.equal(focused, 2);
  s.api.closeQuickAdd();
  assert.equal(s.api.quickAdd.value.visible, false);
});

test('the ordinary list dialog rejects empty and duplicate saves, retains failed draft, then retries', async () => {
  let fail;
  let pending = new Promise((resolve, reject) => { fail = reject; });
  const s = setup(() => pending);
  s.workMode.value = 'simple';
  await s.api.openQuickAdd();
  await s.api.saveQuickTodo();
  assert.equal(s.calls.length, 0);
  s.api.quickAdd.value.content = ' 清单任务 ';
  const saving = s.api.saveQuickTodo();
  await s.api.saveQuickTodo();
  s.api.closeQuickAdd();
  assert.equal(s.calls.length, 1);
  assert.equal(s.api.quickAdd.value.visible, true);
  fail(Error('模拟网络故障'));
  await saving;
  assert.equal(s.api.quickAdd.value.visible, true);
  assert.equal(s.api.quickAdd.value.content, ' 清单任务 ');
  assert.equal(s.api.quickAdd.value.saving, false);
  pending = Promise.resolve({ item: { id: 3, ...s.calls[0] } });
  await s.api.saveQuickTodo();
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1].content, '清单任务');
  assert.equal(s.calls[1].todo_date, '2026-09-11');
  assert.equal(s.calls[1].quadrant, 3);
  assert.equal(s.calls[1].remind_at, null);
  assert.equal(s.api.quickAdd.value.visible, false);
  assert.equal(s.todos.value.length, 1);
});

test('在往期遗留待办中新增时默认写入今天，取消不改变原筛选', async () => {
  const s = setup();
  s.filter.value = 'backlog';
  s.selectedDate.value = '2026-08-12';
  await s.api.openQuickAdd(2);
  assert.equal(s.api.quickAdd.value.todoDate, '2026-09-11');
  s.api.closeQuickAdd();
  assert.equal(s.filter.value, 'backlog');
  assert.equal(s.selectedDate.value, '2026-08-12');
  await s.api.openQuickAdd(2);
  s.api.quickAdd.value.content = '检查收件箱';
  await s.api.saveQuickTodo();
  assert.equal(s.calls[0].todo_date, '2026-09-11');
  assert.equal(s.selectedDate.value, '2026-09-11');
  assert.equal(s.filter.value, 'day');
});

test('在已完成筛选中新建后显示当天全部，避免新待办不可见', async () => {
  const s = setup();
  s.filter.value = 'done';
  await s.api.openQuickAdd(2);
  s.api.quickAdd.value.content = '预订门票';
  await s.api.saveQuickTodo();
  assert.equal(s.filter.value, 'day');
});
