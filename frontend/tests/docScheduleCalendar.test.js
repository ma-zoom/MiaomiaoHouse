import test from 'node:test';
import assert from 'node:assert/strict';
import { effectScope, nextTick, ref } from 'vue';
import { calendarMonthDays, shiftCalendarMonth, useDocScheduleCalendar } from '../src/utils/docScheduleCalendar.js';

const tick = async () => { await nextTick(); await new Promise(setImmediate); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
function setup() {
  const token = ref('a'), account = ref('user-a'), month = ref('2026-11'), pageSize = ref(6), blocks = ref([]), enabled = ref(true), calls = [], scope = effectScope();
  const state = scope.run(() => useDocScheduleCalendar({ token: () => token.value, scope: () => account.value, month, pageSize: () => pageSize.value, blocks, enabled: () => enabled.value,
    request: (...args) => { const p = deferred(); calls.push({ ...p, args }); return p.promise; } }));
  const result = (index, days = [{ date: calls[index].args[1] + '-03', count: 2, page: 2 }]) => ({ month: calls[index].args[1], pageSize: calls[index].args[2], days });
  return { ...state, token, account, month, pageSize, blocks, enabled, calls, scope, result };
}

test('month grid starts on Monday and keeps six stable rows including leap years', () => {
  const november = calendarMonthDays('2026-11');
  assert.equal(november.length, 42); assert.equal(november[0].date, '2026-10-26'); assert.equal(november[41].date, '2026-12-06');
  assert.equal(november.filter(d => d.inMonth).length, 30);
  assert.equal(calendarMonthDays('2024-02').filter(d => d.inMonth).length, 29);
  assert.equal(calendarMonthDays('2025-02').filter(d => d.inMonth).length, 28);
  assert.equal(new Set(calendarMonthDays('2026-03').map(d => d.date)).size, 42);
});
test('month navigation handles year boundaries and rejects malformed months', () => {
  assert.equal(shiftCalendarMonth('2026-01', -1), '2025-12'); assert.equal(shiftCalendarMonth('2026-12', 1), '2027-01');
  assert.equal(shiftCalendarMonth('1000-01', -1), '1000-01'); assert.equal(shiftCalendarMonth('9999-12', 1), '9999-12');
  for (const month of ['', '2026-1', '2026-13', '2026-00', '0999-01']) { assert.equal(shiftCalendarMonth(month, 1), null); assert.deepEqual(calendarMonthDays(month), []); }
});
test('calendar uses the month index beyond the currently loaded page', async () => {
  const s = setup(); try { s.calls[0].resolve(s.result(0)); await tick(); assert.equal(s.days.value[0].date, '2026-11-03'); assert.equal(s.days.value[0].page, 2); assert.equal(s.loading.value, false); } finally { s.scope.stop(); }
});
test('quick month switches abort the old request and never display old results', async () => {
  const s = setup(); try {
    s.month.value = '2026-10'; await tick(); assert.equal(s.calls[0].args[3].aborted, true);
    s.calls[0].resolve(s.result(0)); await tick(); assert.deepEqual(s.days.value, []);
    s.calls[1].resolve(s.result(1)); await tick(); assert.equal(s.days.value[0].date, '2026-10-03');
  } finally { s.scope.stop(); }
});
test('month cache avoids repeat reads and changes in daily dates invalidate it while typing does not', async () => {
  const s = setup(); try {
    s.calls[0].resolve(s.result(0)); await tick(); s.month.value = '2026-10'; await tick(); s.calls[1].resolve(s.result(1)); await tick();
    s.month.value = '2026-11'; await tick(); assert.equal(s.calls.length, 2);
    s.blocks.value = [{ id: 'one', schedule_date: '2026-11-12', record_type: 'daily', content: 'a' }]; await tick(); assert.equal(s.calls.length, 3);
    s.calls[2].resolve(s.result(2)); await tick(); s.blocks.value[0].content = 'b'; await tick(); assert.equal(s.calls.length, 3);
  } finally { s.scope.stop(); }
});
test('page size and account changes cannot reuse another calendar index', async () => {
  const s = setup(); try {
    s.pageSize.value = 10; await tick(); s.calls[0].resolve(s.result(0)); await tick(); assert.deepEqual(s.days.value, []);
    s.calls[1].resolve(s.result(1)); await tick(); assert.equal(s.days.value[0].page, 2);
    s.token.value = 'b'; s.account.value = 'user-b'; await tick(); assert.deepEqual(s.days.value, []); assert.equal(s.calls[2].args[0], 'b');
  } finally { s.scope.stop(); }
});
test('failed or invalid month reads show retry state and a successful retry restores dates', async () => {
  const s = setup(); try {
    s.calls[0].reject(new Error('offline')); await tick(); assert.match(s.error.value, /无法加载/); assert.deepEqual(s.days.value, []);
    const pending = s.refresh(true); s.calls[1].resolve(s.result(1)); await pending; assert.equal(s.error.value, ''); assert.equal(s.days.value.length, 1);
    const invalid = s.refresh(true); s.calls[2].resolve({ ...s.result(2), month: '2025-01' }); await invalid; assert.match(s.error.value, /无法加载/);
  } finally { s.scope.stop(); }
});
test('disabled calendar and disposed page ignore late reads and cancel timers', async () => {
  const s = setup(); s.enabled.value = false; await tick(); assert.equal(s.calls[0].args[3].aborted, true);
  s.calls[0].resolve(s.result(0)); await tick(); assert.deepEqual(s.days.value, []);
  s.enabled.value = true; await tick(); assert.equal(s.calls.length, 2); s.scope.stop(); s.calls[1].resolve(s.result(1)); await tick(); assert.deepEqual(s.days.value, []);
});
