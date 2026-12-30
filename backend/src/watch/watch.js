(() => {
  "use strict";
  const el = id => document.getElementById(id);
  const dialog = el("feedback");
  let model = null;
  let pending = null;

  function feedback(message, retry = true, control) {
    el("message").textContent = message;
    el("retry").hidden = !retry;
    if (dialog.open) return;
    // 请求期间按钮被禁用会丢失焦点，原生弹窗关闭时无法自动回到它。
    dialog.addEventListener("close", () => {
      const target = control?.isConnected ? control : el("refresh");
      target.focus({ preventScroll: true });
    }, { once: true });
    dialog.showModal();
  }

  function summary() {
    const done = model.items.filter(item => item.done).length;
    const total = model.items.length;
    el("completed").textContent = done;
    el("total").textContent = total;
    el("count").hidden = !total;
    el("arc").setAttribute("stroke-dasharray", (total ? 106.81 * done / total : 0) + " 107");
    el("mode").textContent = total ? (model.allowComplete ? "可勾选" : "只读") : "";
    el("summary").hidden = false;
  }

  function node(tag, className, value) {
    const element = document.createElement(tag);
    element.className = className;
    if (value) element.textContent = value;
    return element;
  }

  function mark(item) {
    const editable = model.allowComplete && !item.done;
    const control = node(editable ? "button" : "span", "mark");
    if (editable) {
      control.setAttribute("aria-label", "完成 " + item.title);
      control.onclick = () => sync(item, control);
    } else {
      control.setAttribute("role", "img");
      control.setAttribute("aria-label", item.done ? "已完成" : "未完成");
    }
    return control;
  }

  function render(data) {
    model = data;
    const day = new Date(data.date + "T00:00:00Z");
    el("date").dateTime = data.date;
    el("date").textContent = (day.getUTCMonth() + 1) + "/" + day.getUTCDate() + " 周" +
      "日一二三四五六"[day.getUTCDay()];
    el("heading").textContent = data.shared ? "共同待办" : "今日待办";
    el("today").replaceChildren();
    el("ongoing").replaceChildren();
    summary();
    // 顺延仍属于当日任务，长期项单独渲染，始终没有操作入口。
    for (const item of data.items) {
      const carried = item.since && item.since < data.date;
      const row = node("li", item.done ? "done" : "");
      const task = node("div", "task");
      task.append(node("span", "label", item.title));
      const meta = [];
      if (item.reminder) {
        const prefix = item.reminder.slice(0, 10) === data.date ? "" : item.reminder.slice(5, 10) + " ";
        meta.push(prefix + item.reminder.slice(11, 16));
      }
      if (carried) meta.push("顺延 " + Math.round((day - Date.parse(item.since)) / 86400000) + " 天");
      if (meta.length) task.append(node("span", "meta", meta.join(" · ")));
      row.append(mark(item), task);
      el("today").append(row);
    }
    for (const item of data.persistentItems || []) {
      const row = node("li", "");
      const dot = node("span", "mark");
      dot.setAttribute("aria-hidden", "true");
      row.append(dot, node("span", "task", item.title));
      el("ongoing").append(row);
    }
    const amount = el("ongoing").childElementCount;
    el("persistent").hidden = !amount;
    el("amount").textContent = amount;
    el("empty").hidden = !!data.items.length;
    el("empty").textContent = "今天没有待办";
  }

  function clear() {
    model = null;
    el("heading").textContent = "今日待办";
    el("count").hidden = true;
    el("arc").setAttribute("stroke-dasharray", "0 107");
    el("summary").hidden = el("persistent").hidden = true;
    el("today").replaceChildren();
    el("ongoing").replaceChildren();
    el("empty").hidden = false;
    el("empty").textContent = "尚未读取清单";
  }

  async function sync(item, control) {
    if (pending) return;
    const token = /^#t=([\w-]{43})$/.exec(location.hash)?.[1];
    if (!token) {
      clear();
      feedback("链接不完整，请从个人待办复制完整链接，保留 # 后的内容。", false);
      return;
    }
    const controller = new AbortController();
    pending = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    el("refresh").disabled = true;
    if (control) control.disabled = true;
    try {
      const response = await fetch("/api/watch/todos" + (item ? "/" + encodeURIComponent(item.id) + "/complete" : ""), {
        signal: controller.signal, cache: "no-store", credentials: "omit", redirect: "error",
        method: item ? "POST" : "GET",
        headers: { Authorization: "Watch " + token, "Content-Type": "application/json" },
        body: item ? JSON.stringify({ revision: item.revision, instanceVersion: item.instanceVersion }) : undefined
      });
      if (pending !== controller) return;
      if (!response.ok) {
        if (response.status === 401) clear();
        if (response.status === 403 && model) render({ ...model, allowComplete: false });
        const error = await response.json();
        if (pending === controller) feedback(error.message, response.status !== 401, control);
        return;
      }
      if (item) {
        // 原位更新，保留行高与表冠滚动位置。刷新仍按清单顺序显示。
        item.done = true;
        control.parentElement.classList.add("done");
        control.replaceWith(mark(item));
        summary();
      } else {
        const result = await response.json();
        if (pending === controller) render(result);
      }
    } catch {
      if (pending === controller) feedback(item ? "无法确认是否完成，请刷新核对。" : "读取失败，请检查网络后刷新。", true, control);
    } finally {
      clearTimeout(timeout);
      if (pending === controller) {
        pending = null;
        el("refresh").disabled = false;
        if (control) control.disabled = false;
      }
    }
  }

  el("close").onclick = () => dialog.close();
  el("retry").onclick = () => { dialog.close(); sync(); };
  el("refresh").onclick = () => sync();
  window.addEventListener("hashchange", () => {
    if (pending) pending.abort();
    pending = null;
    dialog.close();
    clear();
    sync();
  });
  window.addEventListener("pageshow", event => { if (event.persisted) sync(); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !dialog.open) sync();
  });
  sync();
})();
