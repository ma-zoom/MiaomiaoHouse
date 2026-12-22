import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

function worker(options = {}) {
  const state = { cache: "v1", fetched: [], puts: [] };
  const listeners = {};
  const html = body => new Response(body, { headers: { "Content-Type": "text/html" } });
  runInNewContext(source, {
    self: {
      location: { origin: "https://site.test" },
      addEventListener(name, callback) { listeners[name] = callback; }
    },
    URL, Response, Request,
    caches: { open: async () => ({
      match: async () => html(state.cache),
      put: async (key, value) => {
        if (options.full) throw Error("quota");
        state.puts.push(key);
        state.cache = await value.text();
      }
    }) },
    fetch: async (request, init) => {
      state.fetched.push([request.url, init?.cache]);
      if (options.offline) throw Error("offline");
      return options.reply || html("v2");
    }
  });
  state.request = (path, overrides = {}) => {
    let result;
    listeners.fetch({
      request: { method: "GET", mode: "navigate", url: "https://site.test" + path, ...overrides },
      respondWith(value) { result = value; }
    });
    return result;
  };
  return state;
}

test("fresh navigation bypasses the old HTTP entry and updates the offline shell", async () => {
  const sw = worker();
  assert.equal(await (await sw.request("/calendar")).text(), "v2");
  assert.deepEqual(sw.fetched, [["https://site.test/calendar", "reload"]]);
  assert.deepEqual(sw.puts, ["/"]);
  assert.equal(sw.cache, "v2");
});

test("an offline navigation uses the last shell, quota errors never mask a fresh response", async () => {
  assert.equal(await (await worker({ offline: true }).request("/")).text(), "v1");
  assert.equal(await (await worker({ full: true }).request("/")).text(), "v2");
});

test("HTTP errors and non-HTML responses cannot replace the offline shell", async () => {
  for (const reply of [new Response("busy", { status: 503 }), Response.json({ ok: true })]) {
    const sw = worker({ reply });
    assert.equal(await sw.request("/"), reply);
    assert.deepEqual(sw.puts, []);
  }
});

test("APIs, cross-origin requests, update probes and explicit refreshes pass through", () => {
  const sw = worker();
  assert.equal(sw.request("/api"), undefined);
  assert.equal(sw.request("/api/health"), undefined);
  assert.equal(sw.request("/", { method: "POST" }), undefined);
  assert.equal(sw.request("/", { url: "https://other.test/" }), undefined);
  for (const path of ["/", "/index.html", "/sw.js"]) {
    assert.equal(sw.request(path, { mode: "same-origin" }), undefined);
  }
  assert.equal(sw.request("/calendar", { mode: "same-origin", cache: "no-store" }), undefined);
  assert.deepEqual(sw.fetched, []);
});
