import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ref } from 'vue';
import { parse, compileScript } from '@vue/compiler-sfc';

const source = readFileSync(new URL('../src/components/TodoQuadrantView.vue', import.meta.url), 'utf8');
const { descriptor } = parse(source);
const names = new Set([
  'RADIAL_HOLD_MS', 'RADIAL_AIM_DISTANCE', 'RADIAL_ARROWS', 'todoPageRef', 'mobileWorkbenchRef', 'radialStageRef', 'radialAnchor',
  'radialAdd', 'radialTimer', 'radialOrigin', 'suppressRadialClick', 'syncRadialAnchor', 'quadrantFromRadialDelta',
  'clearRadialGesture', 'onRadialPointerDown', 'onRadialPointerMove', 'onRadialPointerUp', 'onRadialPointerCancel', 'onRadialClick'
]);
const code = compileScript(descriptor, { id: 'todo-radial-add' }).scriptSetupAst
  .filter(node => node.type === 'VariableDeclaration'
    ? node.declarations.some(declaration => names.has(declaration.id.name))
    : node.type === 'FunctionDeclaration' && names.has(node.id.name))
  .map(node => descriptor.scriptSetup.content.slice(node.start, node.end)).join('\n');

function setup() {
  const opened = [];
  const captured = [];
  const released = [];
  let hold;
  const context = vm.createContext({
    ref, ArrowUpLeft: {}, ArrowUpRight: {}, ArrowDownLeft: {}, ArrowDownRight: {},
    window: { setTimeout(callback) { hold = callback; return 1; }, clearTimeout() { hold = null; } },
    openQuickAdd: quadrant => opened.push(quadrant)
  });
  vm.runInContext(`${code}\nglobalThis.add = { ${[...names].join(', ')} };`, context);
  const button = {
    setPointerCapture(id) { captured.push(id); this.pointerId = id; },
    hasPointerCapture(id) { return this.pointerId === id; },
    releasePointerCapture(id) { released.push(id); this.pointerId = null; },
    focus() {}
  };
  const event = (clientX = 180, clientY = 300, overrides = {}) => ({
    pointerId: 1, isPrimary: true, button: 0, detail: 1, clientX, clientY, currentTarget: button, ...overrides
  });
  return { ...context.add, event, opened, captured, released, hold: () => hold?.() };
}

test('the anchor is relative to the page and stays in place when the workbench scrolls', () => {
  const add = setup();
  const workbench = { scrollTop: 0, getBoundingClientRect: () => ({ top: 96, bottom: 550 }) };
  add.todoPageRef.value = { getBoundingClientRect: () => ({ left: 4, top: 50 }) };
  add.mobileWorkbenchRef.value = workbench;
  add.radialStageRef.value = {
    getBoundingClientRect: () => ({ top: 210 - workbench.scrollTop, left: 12, width: 336, height: 400 })
  };

  add.syncRadialAnchor();
  assert.equal(add.radialAnchor.value.top, 330);
  assert.equal(add.radialAnchor.value.left, 176);
  const position = add.radialAnchor.value;
  workbench.scrollTop = 80;
  add.syncRadialAnchor();
  assert.equal(add.radialAnchor.value, position);
});

test('holding and dragging in each direction selects its quadrant once, even if the browser sends a click', () => {
  const add = setup();
  const directions = [[106, 226, 2], [254, 226, 4], [106, 374, 1], [254, 374, 3]];
  for (const [x, y, quadrant] of directions) {
    add.onRadialPointerDown(add.event());
    add.hold();
    assert.equal(add.radialAdd.value.active, true);
    add.onRadialPointerMove(add.event(x, y));
    assert.equal(add.radialAdd.value.quadrantKey, quadrant);
    add.onRadialPointerUp(add.event(x, y));
    add.onRadialClick(add.event());
    assert.equal(add.radialAdd.value.active, false);
  }
  assert.deepEqual(add.opened, [2, 4, 1, 3]);
  assert.deepEqual(add.captured, [1, 1, 1, 1]);
});

test('returning to center and losing pointer capture cancel without swallowing a new tap or keyboard activation', () => {
  const add = setup();
  add.onRadialPointerDown(add.event());
  add.onRadialPointerMove(add.event(254, 226));
  add.onRadialPointerMove(add.event());
  add.onRadialPointerUp(add.event());
  add.onRadialClick(add.event());

  add.onRadialPointerDown(add.event());
  add.hold();
  add.onRadialPointerCancel(add.event(180, 300, { pointerId: 2 }));
  assert.equal(add.radialAdd.value.active, true);
  add.onRadialPointerCancel(add.event());
  add.onRadialClick(add.event());
  assert.deepEqual(add.released, [1, 1]);
  assert.deepEqual(add.opened, []);
  assert.equal(add.radialAdd.value.active, false);

  add.onRadialClick(add.event(180, 300, { detail: 0 }));
  add.onRadialPointerDown(add.event());
  add.onRadialPointerUp(add.event());
  add.onRadialClick(add.event());
  assert.deepEqual(add.opened, [undefined, undefined]);
});
