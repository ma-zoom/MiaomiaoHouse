import test from "node:test";
import assert from "node:assert/strict";
import { createDiffRunner } from "./diffRunner.js";

function setup(timeoutMs = 500) {
  const workers = [], states = [], results = [], errors = [];
  const runner = createDiffRunner({
    createWorker: () => { const worker = { terminate() { this.stopped = true; }, postMessage(data) { this.data = data; } }; workers.push(worker); return worker; },
    onState: value => states.push(value), onResult: value => results.push(value), onError: value => errors.push(value), timeoutMs
  });
  return { runner, workers, states, results, errors };
}

test("new requests ignore late messages and terminate the previous worker", () => {
  const env = setup();
  env.runner.run({ a: "old" }); const first = env.workers[0];
  env.runner.run({ a: "new" }); const second = env.workers[1];
  first.onmessage({ data: { requestId: first.data.requestId, result: "old" } });
  assert.equal(first.stopped, true); assert.deepEqual(env.results, []);
  second.onmessage({ data: { requestId: second.data.requestId, result: "new" } });
  assert.deepEqual(env.results, ["new"]); assert.equal(second.stopped, true);
});

test("cancel preserves no pending computation and ignores late success", () => {
  const env = setup(); env.runner.run({}); const worker = env.workers[0];
  env.runner.cancel(); worker.onmessage({ data: { requestId: worker.data.requestId, result: "late" } });
  assert.equal(worker.stopped, true); assert.deepEqual(env.results, []); assert.equal(env.states.at(-1), "canceled");
});

test("worker failure and watchdog timeout produce an explicit error", async () => {
  const env = setup(10); env.runner.run({}); env.workers[0].onerror();
  assert.equal(env.states.at(-1), "error"); assert.equal(env.errors.length, 1);
  env.runner.run({}); await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(env.errors.length, 2); assert.match(env.errors[1], /超时/); assert.equal(env.workers[1].stopped, true);
});
