import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parse, compileScript } from '@vue/compiler-sfc';

const source = readFileSync(new URL('../src/components/AiChatView.vue', import.meta.url), 'utf8');
const { descriptor } = parse(source);
const script = compileScript(descriptor, { id: 'ai-chat-scroll-regression' });
const functionNames = new Set(['setInitialModelSelection', 'loadConversations', 'loadMessages', 'initialize', 'scrollToBottom']);
const functions = script.scriptSetupAst
  .filter(node => node.type === 'FunctionDeclaration' && functionNames.has(node.id.name))
  .map(node => descriptor.scriptSetup.content.slice(node.start, node.end)).join('\n');

function createHarness({ items = [{ id: 1, updatedAt: '2026-09-01T00:00:00Z' }, { id: 8, updatedAt: '2026-09-09T00:00:00Z' }], failMessages = false } = {}) {
  const ref = value => ({ value });
  const calls = [];
  const requested = [];
  const scroller = { scrollHeight: 4000, scrollTo: options => {
    assert.equal(context.isBooting.value, false);
    assert.equal(context.isLoadingMessages.value, false);
    calls.push(options);
  } };
  const context = {
    props: { sessionToken: 'test' }, providers: ref([]), defaultProvider: ref(''),
    selectedProviderKey: ref(''), selectedModelKey: ref(''), conversations: ref([]),
    activeConversation: ref(null), messages: ref([]), webSearchEnabled: ref(false),
    isBooting: ref(true), isLoadingMessages: ref(false), isGenerating: ref(false),
    errorMessage: ref(''), messageScrollerRef: ref(null),
    getAiChatModels: async () => ({ providers: [{ key: 'test', defaultModel: 'model', models: [{ key: 'model' }] }] }),
    getAiChatConversations: async () => ({ items }),
    getAiChatMessages: async (_token, id) => {
      requested.push(id);
      if (failMessages) throw new Error('load failed');
      return { conversation: items.find(item => item.id === id), items: Array.from({ length: 40 }, (_, index) => ({ id: index + 1, content: `message ${index + 1}` })) };
    },
    // Mirror the component's v-if: no message scroller exists while booting.
    nextTick: async () => {
      context.messageScrollerRef.value = !context.isBooting.value && context.activeConversation.value ? scroller : null;
    },
    window: { matchMedia: () => ({ matches: false }) }
  };
  vm.createContext(context);
  vm.runInContext('let loadMessagesSequence = 0; let followStreamingOutput = true;\n' + functions, context);
  return { context, calls, requested };
}

test('first entry selects the latest conversation and scrolls after the message scroller mounts', async () => {
  const { context, calls, requested } = createHarness();
  await context.initialize();
  assert.deepEqual(requested, [8]);
  assert.equal(context.messages.value.at(-1).id, 40);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].top, 4000);
  assert.equal(calls[0].behavior, 'auto');
});

test('switching conversations still scrolls to their last message after loading', async () => {
  const { context, calls } = createHarness();
  await context.initialize();
  calls.length = 0;
  await context.loadMessages(context.conversations.value.find(item => item.id === 1));
  assert.equal(context.activeConversation.value.id, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].top, 4000);
});

test('no conversations finishes initialization without trying to scroll', async () => {
  const { context, calls, requested } = createHarness({ items: [] });
  await context.initialize();
  assert.equal(context.isBooting.value, false);
  assert.equal(context.activeConversation.value, null);
  assert.equal(calls.length, 0);
  assert.equal(requested.length, 0);
});

test('failed initial message load preserves the error and exits loading without scrolling', async () => {
  const { context, calls } = createHarness({ failMessages: true });
  await context.initialize();
  assert.equal(context.errorMessage.value, 'load failed');
  assert.equal(context.isBooting.value, false);
  assert.equal(context.isLoadingMessages.value, false);
  assert.equal(calls.length, 0);
});
