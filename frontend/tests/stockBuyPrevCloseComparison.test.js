import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { computed, ref } from 'vue';
import { parse, compileScript } from '@vue/compiler-sfc';

const { descriptor } = parse(readFileSync(new URL('../src/components/StockView.vue', import.meta.url), 'utf8'));
const script = compileScript(descriptor, { id: 'stock-buy-prev-close-comparison' });
const code = script.scriptSetupAst.filter(node =>
  (node.type === 'VariableDeclaration' && node.declarations.some(item => item.id.name === 'simulatedBuyPrevCloseComparison')) ||
  (node.type === 'FunctionDeclaration' && node.id.name === 'formatHoldingPrice')
).map(node => descriptor.scriptSetup.content.slice(node.start, node.end)).join('\n');

function setup(prevClose = 10, price = '10.25') {
  const context = { computed, viewMode: ref('stock'), selectedStockInfo: ref({ prevClose, open: 20 }), simulatedBuyPrice: ref(price) };
  vm.createContext(context);
  vm.runInContext(code + '\nglobalThis.result = simulatedBuyPrevCloseComparison;', context);
  return context;
}

test('compares against previous close rather than open with red up, green down and neutral unchanged', () => {
  for (const [price, text, tone] of [['10.25', '较昨收 +2.50%', 'up'], ['9.8', '较昨收 -2.00%', 'down'], ['10', '较昨收 0.00%', 'flat']]) {
    const { result } = setup(10, price);
    assert.equal(result.value.text, text);
    assert.equal(result.value.tone, tone);
    assert.ok(result.value.title.includes('昨日收盘价 10.00'));
  }
});

test('updates when price or previous close changes, without needing a quantity', () => {
  const state = setup();
  assert.equal(state.result.value.text, '较昨收 +2.50%');
  state.simulatedBuyPrice.value = 12;
  assert.equal(state.result.value.text, '较昨收 +20.00%');
  state.selectedStockInfo.value = { prevClose: 12, open: 20 };
  assert.equal(state.result.value.text, '较昨收 0.00%');
  state.selectedStockInfo.value.open = 30;
  assert.equal(state.result.value.text, '较昨收 0.00%');
});

test('missing or non-positive previous close never falls back to opening price', () => {
  for (const prevClose of [null, '', 0, -1, NaN, Infinity, 'invalid']) {
    const { result } = setup(prevClose);
    assert.equal(result.value.text, '暂无昨收价');
    assert.equal(result.value.tone, 'flat');
  }
  const state = setup();
  state.selectedStockInfo.value = { open: 20 };
  assert.equal(state.result.value.text, '暂无昨收价');
});

test('cleared and invalid purchase prices show a placeholder', () => {
  for (const price of ['', ' ', null, 0, -1, Infinity, NaN, 'invalid']) {
    assert.equal(setup(10, price).result.value.text, '较昨收 --');
  }
});

test('rounding does not display negative zero', () => {
  const { result } = setup(10, 9.99999999);
  assert.equal(result.value.text, '较昨收 0.00%');
  assert.equal(result.value.tone, 'flat');
});

test('fund mode hides the stock previous-close comparison and restores it on return', () => {
  const state = setup();
  state.viewMode.value = 'fund';
  assert.equal(state.result.value, null);
  state.viewMode.value = 'stock';
  assert.equal(state.result.value.text, '较昨收 +2.50%');
});
