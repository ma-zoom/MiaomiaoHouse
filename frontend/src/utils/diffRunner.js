export function createDiffRunner({ createWorker, onState, onResult, onError, timeoutMs = 9000 }) {
  let sequence = 0;
  let active = null;
  function release() {
    if (!active) return;
    clearTimeout(active.timer);
    active.worker.terminate();
    active = null;
  }
  function cancel(notify = true) {
    sequence++;
    const running = !!active;
    release();
    if (notify && running) onState("canceled");
  }
  function run(payload) {
    cancel(false);
    const requestId = ++sequence;
    let worker;
    try { worker = createWorker(); }
    catch { onState("error"); onError("无法启动比较线程，请刷新页面后重试。"); return; }
    function fail(message) {
      if (!active || active.requestId !== requestId) return;
      release();
      onState("error"); onError(message);
    }
    active = { worker, requestId, timer: setTimeout(() => fail("比较超时，已停止计算。请缩小内容后重试。"), timeoutMs) };
    worker.onmessage = ({ data }) => {
      if (!active || active.requestId !== requestId || data.requestId !== requestId) return;
      if (data.error) return fail(data.error);
      release(); onState("ready"); onResult(data.result);
    };
    worker.onerror = () => fail("比较线程发生错误，请重新比较或缩小内容。");
    worker.onmessageerror = () => fail("无法读取比较结果，请重新比较。");
    onState("computing");
    try { worker.postMessage({ ...payload, requestId }); }
    catch { fail("无法发送比较内容，请重新比较。"); }
  }
  return { run, cancel, dispose: () => cancel(false) };
}
