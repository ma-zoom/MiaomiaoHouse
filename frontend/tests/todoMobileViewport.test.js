import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { compileScript, parse } from '@vue/compiler-sfc';

const source = readFileSync(new URL('../src/components/TodoQuadrantView.vue', import.meta.url), 'utf8');
const { descriptor } = parse(source);
const names = new Set(['syncMobileInputViewport', 'handleTodoOrientationChange']);
const code = compileScript(descriptor, { id: 'todo-mobile-viewport' }).scriptSetupAst
  .filter(node => node.type === 'FunctionDeclaration' && names.has(node.id.name))
  .map(node => descriptor.scriptSetup.content.slice(node.start, node.end)).join('\n');

function setup() {
  const frames = new Map();
  const timers = new Map();
  const cancelled = [];
  let id = 0;
  const viewport = { width: 402, height: 874, offsetTop: 0, scale: 1 };
  const window = {
    innerWidth: 402,
    visualViewport: viewport,
    matchMedia: () => ({ matches: true }),
    setTimeout: callback => { timers.set(++id, callback); return id; },
    clearTimeout: handle => timers.delete(handle)
  };
  const quickAdd = { value: { visible: true, content: 'Draft' } };
  const mobileInputViewportStyle = { value: {} };
  const context = vm.createContext({
    window, document: { activeElement: null }, HTMLElement: class {}, MOBILE_TODO_LAYOUT_MEDIA: '',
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
  return { ...context.api, context, window, viewport, quickAdd, timers, cancelled,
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

  Object.assign(s.viewport, { width: 874, height: 280, offsetTop: 8 });
  [...s.timers.values()][0]();
  assert.deepEqual(s.style(), { top: '8px', bottom: 'auto', height: '280px' });
  assert.deepEqual(s.quickAdd.value, { visible: true, content: 'Draft' });
});
