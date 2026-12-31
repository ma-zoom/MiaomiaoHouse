(() => {
  "use strict";
  const el = id => document.getElementById(id);
  const diagnostic = location.pathname.toLowerCase() === "/api/watch/debug/";
  const dialog = el("feedback");
  const refresh = el("refresh");
  let model = null;
  let pending = null;
  let taps = [];
  const watchToken = () => /^#t=([\w-]{43})$/.exec(location.hash)?.[1];
  let daylight = null;
  let daylightRequest = null;
  let nextCheck = 0;
  let themeTimer;

  function updateTheme() {
    clearTimeout(themeTimer);
    const now = Date.now();
    if (daylight && now >= daylight.expiresAt) {
      daylight = null;
      nextCheck = 0;
    }
    // 未读到预报前采用天气页的 06:00–19:00 规则，按待办使用的北京时间计算。
    const hour = 3600000;
    const midnight = Math.floor((now + 8 * hour) / 86400000) * 86400000 - 8 * hour;
    const { sunrise, sunset, expiresAt } = daylight || {
      sunrise: midnight + 6 * hour, sunset: midnight + 19 * hour, expiresAt: midnight + 24 * hour
    };
    document.documentElement.dataset.theme = now >= sunrise && now < sunset ? "light" : "dark";
    if (diagnostic) return;
    const next = now < sunrise ? sunrise : now < sunset ? sunset : expiresAt;
    themeTimer = setTimeout(() => {
      updateTheme();
      if (!daylight && !document.hidden) refreshDaylight();
    }, next - now);
  }

  // 主题请求不阻塞读写。只在进入、跨日和间隔较久的刷新时核对天气地点。
  async function refreshDaylight() {
    const token = watchToken();
    if (!token || !model || daylightRequest || Date.now() < nextCheck) return;
    const request = new AbortController();
    daylightRequest = request;
    const timeout = setTimeout(() => request.abort(), 15000);
    nextCheck = Date.now() + 60000;
    try {
      const response = await fetch("/api/watch/todos/daylight", {
        signal: request.signal, cache: "no-store", credentials: "omit", redirect: "error",
        headers: { Authorization: "Watch " + token }
      });
      if (!response.ok) return;
      const times = await response.json();
      if (daylightRequest !== request || !times) return;
      const { sunrise, sunset, expiresAt } = times;
      if (![sunrise, sunset, expiresAt].every(Number.isFinite) || sunrise >= sunset ||
          sunset >= expiresAt || expiresAt <= Date.now()) return;
      daylight = { sunrise, sunset, expiresAt };
      nextCheck = Date.now() + 15 * 60000;
      updateTheme();
    } catch {
      // 网络失败时保留当天有效时间，不影响清单和原有错误弹窗。
    } finally {
      clearTimeout(timeout);
      if (daylightRequest === request) daylightRequest = null;
    }
  }
  updateTheme();

  // 腕上浏览器的 100vh 包含工具栏，实际可见高度可能更小。
  function updateViewportHeight() {
    const height = Math.min(window.innerHeight, window.visualViewport?.height || window.innerHeight);
    if (height > 0) document.documentElement.style.setProperty("--watch-height", height + "px");
  }
  updateViewportHeight();
  window.addEventListener("pageshow", updateViewportHeight);
  window.addEventListener("resize", updateViewportHeight);
  window.visualViewport?.addEventListener("resize", updateViewportHeight);

  // 样式与脚本已按本次刷新目录加载，地址栏恢复为原书签。
  if (/^\/api\/watch\/refresh\/\d{13}\/$/.test(location.pathname)) {
    try {
      history.replaceState(null, "", "/api/watch/" + location.hash);
    } catch {
      // 部分手表浏览器不允许改写历史记录，保留当前地址也能继续读取。
    }
  }

  function feedback(message, retry = true, control) {
    taps = [];
    el("message").textContent = message;
    el("retry").hidden = !retry;
    if (dialog.open) return;
    // 请求期间按钮被禁用会丢失焦点，原生弹窗关闭时无法自动回到它。
    dialog.addEventListener("close", () => {
      const target = control?.isConnected ? control : refresh;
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
    daylightRequest?.abort();
    daylightRequest = daylight = null;
    nextCheck = 0;
    updateTheme();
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
    if (pending || refresh.disabled) return;
    const token = watchToken();
    if (!token) {
      clear();
      feedback("链接不完整，请从个人待办复制完整链接，保留 # 后的内容。", false);
      return;
    }
    const controller = new AbortController();
    pending = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    // 读取时保留连点入口，写入时禁止刷新打断提交。
    refresh.setAttribute("aria-busy", "true");
    if (control) {
      taps = [];
      refresh.disabled = control.disabled = true;
    }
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
        if (pending === controller) {
          render(result);
          refreshDaylight();
        }
      }
    } catch {
      if (pending === controller) feedback(item ? "无法确认是否完成，请刷新核对。" : "读取失败，请检查网络后刷新。", true, control);
    } finally {
      clearTimeout(timeout);
      if (pending === controller) {
        pending = null;
        refresh.removeAttribute("aria-busy");
        refresh.disabled = false;
        if (control) control.disabled = false;
      }
    }
  }

  // 诊断页复用清单布局，在绑定任何个人数据读写和刷新逻辑前退出。
  if (diagnostic) {
    document.title = "手表边界诊断";
    render({
      date: "2026-12-30", shared: true, allowComplete: false,
      items: [{ title: "示例待办" }],
      persistentItems: [{ title: "示例一" }, { title: "示例二" }, { title: "示例三" }]
    });
    const script = document.createElement("script");
    script.src = "./bounds.js";
    document.head.append(script);
    return;
  }

  el("close").onclick = () => dialog.close();
  el("retry").onclick = () => { dialog.close(); sync(); };
  refresh.onclick = () => {
    if (refresh.disabled) return;
    const now = performance.now();
    taps = taps.filter(time => now - time <= 2000);
    taps.push(now);
    if (taps.length < 3) return sync();

    // 第三次点击用新路径绕过页面、CSS 和 JS 缓存，凭证仅保留在片段中。
    taps = [];
    pending?.abort();
    pending = null;
    refresh.disabled = true;
    location.replace("/api/watch/refresh/" + Date.now() + "/" + location.hash);
  };
  window.addEventListener("hashchange", () => {
    taps = [];
    if (pending) pending.abort();
    pending = null;
    refresh.disabled = false;
    refresh.removeAttribute("aria-busy");
    dialog.close();
    clear();
    sync();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      updateTheme();
      taps = [];
      sync();
    }
  });
  document.addEventListener("visibilitychange", () => {
    taps = [];
    if (document.hidden) return;
    updateTheme();
    if (dialog.open) refreshDaylight();
    else sync();
  });
  sync();
})();
