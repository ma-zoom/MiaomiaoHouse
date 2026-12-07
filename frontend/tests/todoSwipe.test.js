import test from 'node:test';
import assert from 'node:assert/strict';
import { effectScope } from 'vue';
import { useTodoSwipe } from '../src/utils/useTodoSwipe.js';

const one = { id: 1 }, two = { id: 2 };
function event(x, y, extra = {}) {
  return { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, cancelable: true,
    preventDefault() { this.prevented = true; }, currentTarget: { setPointerCapture() {} }, ...extra };
}
function setup(options) {
  const scope = effectScope();
  return { swipe: scope.run(() => useTodoSwipe(options)), dispose: () => scope.stop() };
}
function left(swipe, todo = one) {
  swipe.onTodoTouchStart(event(200, 100), todo, false);
  swipe.onTodoTouchMove(event(100, 102), todo);
  swipe.onTodoTouchEnd(event(100, 102), todo);
}

test('left swipe reveals only one delete action and swiping never calls complete', () => {
  let completed = 0;
  const { swipe: s, dispose } = setup({ onComplete() { completed++; } });
  try {
    left(s);
    assert.equal(s.swipeOffsetMap.value[1], -76);
    left(s, two);
    assert.deepEqual(s.swipeOffsetMap.value, { 2: -76 });
    assert.equal(s.activeSwipeTodoId.value, 2);
    assert.equal(completed, 0);
  } finally { dispose(); }
});

test('vertical gestures stay scrollable and cannot switch to horizontal later', () => {
  const { swipe: s, dispose } = setup();
  try {
    s.onTodoTouchStart(event(200, 100), one, false);
    const vertical = event(196, 125);
    s.onTodoTouchMove(vertical, one);
    s.onTodoTouchMove(event(100, 150), one);
    s.onTodoTouchEnd(event(100, 150), one);
    assert.equal(vertical.prevented, undefined);
    assert.deepEqual(s.swipeOffsetMap.value, {});
  } finally { dispose(); }
});

test('short drag springs back; right swipe closes open action in ordinary list', () => {
  const { swipe: s, dispose } = setup();
  try {
    s.onTodoTouchStart(event(200, 100), one, false);
    s.onTodoTouchMove(event(177, 100), one);
    s.onTodoTouchEnd(event(177, 100), one);
    assert.equal(s.activeSwipeTodoId.value, null);
    left(s);
    s.onTodoTouchStart(event(100, 100), one, false);
    s.onTodoTouchMove(event(180, 100), one);
    s.onTodoTouchEnd(event(180, 100), one);
    assert.equal(s.activeSwipeTodoId.value, null);
  } finally { dispose(); }
});

test('cancel, secondary pointers and disabled rows do not perform any action', () => {
  let completed = 0;
  const released = [];
  const captureTarget = { setPointerCapture() {}, hasPointerCapture: id => id === 1, releasePointerCapture: id => released.push(id) };
  const { swipe: s, dispose } = setup({ isDisabled: id => id === 2, onComplete() { completed++; } });
  try {
    s.onTodoTouchStart(event(100, 100), one);
    s.onTodoTouchMove(event(180, 100, { currentTarget: captureTarget }), one);
    s.onTodoTouchCancel();
    assert.deepEqual(released, [1]);
    s.onTodoTouchEnd(event(180, 100), one);
    assert.equal(completed, 0);
    s.onTodoTouchStart(event(100, 100), one);
    s.onTodoTouchMove(event(180, 100), one);
    s.onTodoTouchStart(event(150, 100, { pointerId: 2, isPrimary: false }), one);
    assert.equal(s.activeSwipeTodoId.value, null);
    left(s, two);
    assert.equal(s.activeSwipeTodoId.value, null);
  } finally { dispose(); }
});

test('synthesized click after a swipe is consumed without closing or editing the revealed row', () => {
  const { swipe: s, dispose } = setup();
  try {
    left(s);
    let blocked = 0;
    const click = { detail: 1, preventDefault() { blocked++; }, stopPropagation() {} };
    s.handleSwipeClick(click, one);
    assert.equal(blocked, 1);
    assert.equal(s.swipeOffsetMap.value[1], -76);
    s.handleSwipeClick(click, one);
    assert.equal(blocked, 2);
    assert.equal(s.activeSwipeTodoId.value, null);
  } finally { dispose(); }
});

test('existing quadrant right-swipe completion remains available when enabled', () => {
  let completed = 0;
  const { swipe: s, dispose } = setup({ onComplete() { completed++; } });
  try {
    s.onTodoTouchStart(event(100, 100), one);
    s.onTodoTouchMove(event(180, 100), one);
    s.onTodoTouchEnd(event(180, 100), one);
    assert.equal(completed, 1);
    assert.equal(s.activeSwipeTodoId.value, null);
  } finally { dispose(); }
});
