import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { compileScript, parse } from '@vue/compiler-sfc';

const source = readFileSync(new URL('../src/components/TodoQuadrantView.vue', import.meta.url), 'utf8');
const { descriptor } = parse(source);
const names = new Set(['syncMobileInputViewport', 'restoreTodoOrientationScroll', 'handleTodoOrientationChange']);
const code = compileScript(descriptor, { id: 'todo-mobile-viewport' }).scriptSetupAst
  .filter(node => node.type === 'FunctionDeclaration' && names.has(node.id.name))
  .map(node => descriptor.scriptSetup.content.slice(node.start, node.end)).join('\n');

function setup() {
  const frames = new Map();
  const timers = new Map();
  const cancelled = [];
  let id = 0;
  const viewport = { width: 402, height: 874, offsetTop: 0, scale: 1 };
  const scrolls = [];
  const scrollingElement = { scrollTop: 18, scrollLeft: 2 };
  const window = {
    innerWidth: 402,
    visualViewport: viewport,
    matchMedia: () => ({ matches: true }),
    setTimeout: callback => { timers.set(++id, callback); return id; },
    clearTimeout: handle => timers.delete(handle),
    scrollTo: options => { scrolls.push(options); scrollingElement.scrollTop = options.top; scrollingElement.scrollLeft = options.left; }
  };
  const quickAdd = { value: { visible: true, content: 'Draft' } };
  const mobileInputViewportStyle = { value: {} };
  const context = vm.createContext({
    window, document: { activeElement: null, scrollingElement }, HTMLElement: class {}, MOBILE_TODO_LAYOUT_MEDIA: '',
    editing: { value: { visible: false } }, quickAdd, mobileInputViewportStyle,
    mobileInputViewportFrame: null, orientationSettleTimer: null,
    radialOrigin: {}, suppressRadialClick: false,
    clearRadialGesture() { cancelled.push('radial'); },
    todoSwipe: {
      onTodoTouchCancel() { cancelled.push('swipe'); },
      closeSwipeAction() { cancelled.push('actions'); }
    },
    syncRadialAnchor() {},
    requestAnimationFrame: callback => { frames.set(++id, callback); return id; },
    cancelAnimationFrame: handle => frames.delete(handle)
  });
  vm.runInContext(code + '\nglobalThis.api = { syncMobileInputViewport, handleTodoOrientationChange };', context);
  return { ...context.api, context, window, viewport, quickAdd, timers, cancelled, scrolls, scrollingElement,
    style: () => ({ ...mobileInputViewportStyle.value }) };
}

test('the dialog follows the keyboard only when the visual and layout widths match', () => {
  const s = setup();
  Object.assign(s.viewport, { height: 386, offsetTop: 32 });
  s.syncMobileInputViewport();
  assert.deepEqual(s.style(), { top: '32px', bottom: 'auto', height: '386px' });

  s.window.innerWidth = 874;
  s.syncMobileInputViewport();
  assert.deepEqual(s.style(), {});

  Object.assign(s.viewport, { width: 874, height: 270, offsetTop: 0 });
  s.syncMobileInputViewport();
  assert.deepEqual(s.style(), { top: '0px', bottom: 'auto', height: '270px' });
});

test('rotation cancels capture gestures and retries the viewport without closing a draft', () => {
  const s = setup();
  s.window.innerWidth = 874;
  s.handleTodoOrientationChange();
  s.handleTodoOrientationChange();
  assert.equal(s.context.suppressRadialClick, true);
  assert.deepEqual(s.cancelled, ['radial', 'swipe', 'actions', 'radial', 'swipe', 'actions']);
  assert.deepEqual(s.style(), {});
  assert.equal(s.timers.size, 1);
  assert.equal(s.scrollingElement.scrollTop, 18);
  assert.equal(s.scrolls.length, 0);

  Object.assign(s.viewport, { width: 874, height: 280, offsetTop: 8 });
  [...s.timers.values()][0]();
  assert.deepEqual(s.style(), { top: '8px', bottom: 'auto', height: '280px' });
  assert.deepEqual(s.quickAdd.value, { visible: true, content: 'Draft' });
  assert.equal(s.scrollingElement.scrollTop, 18);
});

test('rotation restores root scroll when no editor is open, and leaves it while editing or typing', () => {
  const s = setup();
  s.quickAdd.value.visible = false;
  s.handleTodoOrientationChange();
  assert.equal(s.scrollingElement.scrollTop, 0);
  assert.equal(s.scrollingElement.scrollLeft, 0);
  assert.equal(s.scrolls[0].top, 0);
  assert.equal(s.scrolls[0].left, 0);
  assert.equal(s.scrolls[0].behavior, "auto");

  s.scrollingElement.scrollTop = 36;
  [...s.timers.values()][0]();
  assert.equal(s.scrollingElement.scrollTop, 0);

  s.context.editing.value.visible = true;
  s.scrollingElement.scrollTop = 36;
  s.scrolls.length = 0;
  s.handleTodoOrientationChange();
  assert.equal(s.scrollingElement.scrollTop, 36);
  assert.equal(s.scrolls.length, 0);

  s.context.editing.value.visible = false;
  const field = new s.context.HTMLElement();
  field.matches = () => true;
  s.context.document.activeElement = field;
  s.handleTodoOrientationChange();
  assert.equal(s.scrollingElement.scrollTop, 36);
  assert.equal(s.scrolls.length, 0);
});
