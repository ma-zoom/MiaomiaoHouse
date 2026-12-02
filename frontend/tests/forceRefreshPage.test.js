import test from 'node:test';
import assert from 'node:assert/strict';
import { forceRefreshCurrentPage } from '../src/utils/forceRefreshPage.js';

async function withBrowser(options, run) {
  const calls = { fetched: [], deleted: [], navigated: [], updates: 0 };
  const saved = new Map();
  const registration = {
    active: { scriptURL: 'https://example.test/sw.js' },
    update: async () => { calls.updates++; if (options.updateFails) throw new Error('update failed'); },
    unregister: () => { throw new Error('Must preserve the push registration'); }
  };
  const replacements = {
    window: {
      location: { href: 'https://example.test/personal-todo?date=2026-09-09&todoId=8#list', replace: url => calls.navigated.push(url) },
      ...(options.noCaches ? {} : { caches: {
        keys: async () => ['ma-light-app-shell-v1', 'another-app-cache', 'ma-light-app-shell-v2'],
        delete: async name => { if (options.cacheFails) throw new Error('cache unavailable'); calls.deleted.push(name); return true; }
      } })
    },
    navigator: { onLine: !options.offline, ...(options.noWorker ? {} : { serviceWorker: { getRegistration: async () => registration } }) },
    fetch: async (url, init) => {
      calls.fetched.push({ url, init });
      if (options.fetchFails) throw new TypeError('network error');
      return new Response(options.html ?? '<html><div id="app"></div></html>', {
        status: options.status ?? 200,
        headers: { 'Content-Type': options.contentType ?? 'text/html; charset=utf-8' }
      });
    }
  };
  for (const [key, value] of Object.entries(replacements)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  try { await run(calls); }
  finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test('refresh fetches HTML without HTTP cache, removes only app-shell caches and preserves route', async () => {
  await withBrowser({}, async calls => {
    await forceRefreshCurrentPage();
    assert.equal(calls.updates, 1);
    assert.deepEqual(calls.deleted, ['ma-light-app-shell-v1', 'ma-light-app-shell-v2']);
    assert.equal(calls.fetched[0].init.cache, 'no-store');
    assert.equal(calls.fetched[0].init.redirect, 'error');
    const url = new URL(calls.navigated[0]);
    assert.equal(url.pathname, '/personal-todo');
    assert.equal(url.searchParams.get('todoId'), '8');
    assert.equal(url.searchParams.get('date'), '2026-09-09');
    assert.equal(url.hash, '#list');
    assert(url.searchParams.has('__ma_refresh'));
    assert.equal(calls.fetched[0].url, calls.navigated[0]);
  });
});

for (const [name, options] of [
  ['offline', { offline: true }],
  ['network failure', { fetchFails: true }],
  ['server failure', { status: 503 }],
  ['non-HTML response', { contentType: 'application/json' }],
  ['incomplete application HTML', { html: '<html>Maintenance</html>' }]
]) {
  test(`${name} preserves caches and current page`, async () => {
    await withBrowser(options, async calls => {
      await assert.rejects(forceRefreshCurrentPage());
      assert.deepEqual(calls.deleted, []);
      assert.deepEqual(calls.navigated, []);
      assert.equal(calls.updates, 0);
      if (options.offline) assert.deepEqual(calls.fetched, []);
    });
  });
}

test('a Service Worker update error still allows a fresh navigation', async () => {
  await withBrowser({ updateFails: true }, async calls => {
    await forceRefreshCurrentPage();
    assert.equal(calls.navigated.length, 1);
  });
});

test('browsers without Service Worker or Cache Storage still use a new navigation URL', async () => {
  await withBrowser({ noWorker: true, noCaches: true }, async calls => {
    await forceRefreshCurrentPage();
    assert.equal(calls.updates, 0);
    assert.equal(calls.navigated.length, 1);
  });
});

test('cache cleanup errors keep the current page available', async () => {
  await withBrowser({ cacheFails: true }, async calls => {
    await assert.rejects(forceRefreshCurrentPage(), /缓存清理失败/);
    assert.deepEqual(calls.navigated, []);
  });
});
