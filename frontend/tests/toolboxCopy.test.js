import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { effectScope } from "vue";
import { useAppToasts } from "../src/utils/appToast.js";
import { useToolboxCopy } from "../src/utils/useToolboxCopy.js";

function setup(t) {
  const { window } = new JSDOM("<button>复制</button>");
  const scope = effectScope();
  const clipboard = { writeText: async () => {} };
  window.isSecureContext = true;
  for (const [key, value] of Object.entries({ window, document: window.document, navigator: { clipboard } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  t.after(() => window.close());
  const api = scope.run(() => useToolboxCopy("test-copy"));
  return { ...api, ...useAppToasts(), scope, clipboard };
}

test("a failed copy clears a previous success and a retry dismisses the error", async t => {
  const { copyText, copiedKey, scope, clipboard, toasts } = setup(t);
  try {
    await copyText("one", "A");
    assert.equal(copiedKey.value, "one");
    clipboard.writeText = async () => { throw Error("denied"); };
    const button = document.querySelector("button");
    button.focus();
    document.execCommand = () => { throw Error("not supported"); };
    await copyText("two", "B");
    assert.equal(copiedKey.value, "");
    assert.equal(document.querySelector("textarea"), null);
    assert.equal(document.activeElement, button);
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].type, "error");
    document.execCommand = action => action === "copy" && document.activeElement.value === "B";
    await copyText("two", "B");
    assert.equal(document.activeElement, button);
    assert.equal(copiedKey.value, "two");
    assert.equal(toasts.length, 0);
  } finally {
    scope.stop();
  }
});

test("late clipboard errors cannot overwrite a newer success or copy stale text via fallback", async t => {
  const { copyText, copiedKey, scope, clipboard, toasts } = setup(t);
  try {
    let reject;
    clipboard.writeText = () => new Promise((_, fail) => { reject = fail; });
    let fallback = false;
    document.execCommand = () => { fallback = true; return true; };
    const pending = copyText("one", "old");
    clipboard.writeText = async () => {};
    await copyText("two", "new");
    reject(Error("late"));
    await pending;
    assert.equal(copiedKey.value, "two");
    assert.equal(fallback, false);
    assert.equal(toasts.length, 0);
  } finally {
    scope.stop();
  }
});

test("switching tools or leaving the page discards a pending copy acknowledgement", async t => {
  const { copyText, copiedKey, resetCopy, scope, clipboard, toasts } = setup(t);
  for (const reset of [resetCopy, () => scope.stop()]) {
    let resolve;
    clipboard.writeText = () => new Promise(done => { resolve = done; });
    const pending = copyText("result", "sample");
    reset();
    resolve();
    await pending;
    assert.equal(copiedKey.value, "");
    assert.equal(toasts.length, 0);
  }
});
