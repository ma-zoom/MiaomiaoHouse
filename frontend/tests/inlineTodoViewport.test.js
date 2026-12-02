import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureInlineTodoVisible } from '../src/utils/inlineTodoViewport.js';

// Safari 键盘不改变 812px 布局高度；只改变实际可视区域。
function scenario(height, offsetTop = 0, initialInnerScroll = 0) {
  const headerHeight = height < 340 ? 113 : 181;
  const outerTop = offsetTop + headerHeight;
  const outerHeight = height - headerHeight - 8;
  const root = { contains: el => el === input };
  const rect = (top, h) => ({ top, bottom: top + h, height: h });
  const scrolling = (top, h, contentHeight, parent, initial = 0) => {
    let position = initial;
    return { parentElement: parent, clientTop: 0, clientHeight: h, matches: () => true,
      getBoundingClientRect: () => rect(top(), h),
      get scrollTop() { return position; },
      set scrollTop(value) { position = Math.min(Math.max(value, 0), contentHeight - h); } };
  };
  const outer = scrolling(() => outerTop, outerHeight, 274, root);
  const section = { parentElement: outer, matches: () => false };
  const inner = scrolling(() => outerTop + 94 - outer.scrollTop + 55, 124, 1000, section, initialInnerScroll);
  const form = { parentElement: inner, matches: () => false,
    getBoundingClientRect: () => rect(inner.getBoundingClientRect().top + 4 - inner.scrollTop, 61) };
  const input = { parentElement: form, closest: () => form,
    getBoundingClientRect: () => rect(form.getBoundingClientRect().top + 8, 44) };
  const viewport = { height, offsetTop, scale: 1 };
  const visible = element => {
    const r = element.getBoundingClientRect();
    for (const container of [inner, outer]) {
      const c = container.getBoundingClientRect();
      assert.ok(r.top >= Math.max(c.top, offsetTop), '编辑区顶部不能被祖先裁切');
      assert.ok(r.bottom <= Math.min(c.bottom, offsetTop + height), '编辑区底部不能落入键盘或被裁切');
    }
  };
  return { outer, inner, input, form, root, viewport, visible };
}

test('keyboard heights and Safari panning leave the complete input row visible', () => {
  for (const [height, offset] of [[360, 0], [340, 0], [300, 48], [260, 0], [205, 24]]) {
    const s = scenario(height, offset);
    ensureInlineTodoVisible(s.input, s.root, s.viewport);
    s.visible(s.form);
  }
});

test('a list previously scrolled to older tasks restores the input without scrolling the document', () => {
  const s = scenario(360, 0, 480);
  ensureInlineTodoVisible(s.input, s.root, s.viewport);
  s.visible(s.form);
  assert.ok(s.inner.scrollTop < 20);
  const positions = [s.outer.scrollTop, s.inner.scrollTop];
  ensureInlineTodoVisible(s.input, s.root, s.viewport);
  assert.deepEqual([s.outer.scrollTop, s.inner.scrollTop], positions, '连续视口事件不能反复推移滚动位置');
});

test('pinch zoom, detached input and unrelated input leave scroll positions untouched', () => {
  const s = scenario(360);
  ensureInlineTodoVisible(s.input, s.root, { ...s.viewport, scale: 2 });
  ensureInlineTodoVisible(null, s.root, s.viewport);
  ensureInlineTodoVisible(s.input, { contains: () => false }, s.viewport);
  assert.equal(s.outer.scrollTop, 0);
  assert.equal(s.inner.scrollTop, 0);
});

test('bottom composer outside the task scroller stays visible without moving the task list', () => {
  for (const [height, offsetTop, safeBottom = 0] of [[260, 0], [205, 24], [300, 48], [844, 0], [260, 0, 34], [205, 24, 34]]) {
    let outerScroll = 0;
    const root = { contains: el => el === input };
    const outerTop = offsetTop + 56;
    const available = height - 64;
    const outer = { parentElement: root, clientTop: 0, clientHeight: available, matches: () => true,
      getBoundingClientRect: () => ({ top: outerTop, bottom: outerTop + available }),
      get scrollTop() { return outerScroll; }, set scrollTop(v) { outerScroll = Math.max(0, v); } };
    const section = { parentElement: outer, matches: () => false };
    const footer = { parentElement: section, matches: () => false, getBoundingClientRect: () => {
      const top = form.getBoundingClientRect().top - 10;
      return { top, bottom: top + 76 + safeBottom, height: 76 + safeBottom };
    } };
    const form = { parentElement: footer, matches: () => false, getBoundingClientRect: () => {
      const top = outerTop + Math.max(160, available - 68) - outerScroll;
      return { top, bottom: top + 52, height: 52 };
    } };
    const input = { parentElement: form, closest: selector => selector === '.task-list-composer' ? footer : form, getBoundingClientRect: () => {
      const top = form.getBoundingClientRect().top + 4;
      return { top, bottom: top + 44, height: 44 };
    } };
    ensureInlineTodoVisible(input, root, { height, offsetTop, scale: 1 });
    const rect = form.getBoundingClientRect();
    assert.ok(rect.top >= outerTop);
    assert.ok(rect.bottom <= Math.min(offsetTop + height, outerTop + available));
    assert.ok(footer.getBoundingClientRect().bottom <= Math.min(offsetTop + height, outerTop + available));
    const settled = outerScroll;
    ensureInlineTodoVisible(input, root, { height, offsetTop, scale: 1 });
    assert.equal(outerScroll, settled, 'repeated viewport events must not move the composer again');
  }
});
