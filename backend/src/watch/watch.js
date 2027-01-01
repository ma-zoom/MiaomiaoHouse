(() => {
  "use strict";
  const el = id => document.getElementById(id);
  const diagnostic = location.pathname.toLowerCase() === "/api/watch/debug/";
  const dialog = el("feedback");
  const refresh = el("refresh");
  let model = null;
  let pending = null;
  let taps = [];
  let midnight, refreshDue = false;

  const root = document.documentElement;
  let layoutWidth = 0;

  function updateViewport() {
    // 滚动时工具栏可能使宽度有一两个像素的取整误差，避免整列文字和行高随之缩放。
    const width = root.clientWidth || window.innerWidth;
    const height = Math.min(window.innerHeight, window.visualViewport?.height || window.innerHeight);
    if (width <= 0 || height <= 0) return;
    if (Math.abs(width - layoutWidth) > 2) {
      layoutWidth = width;
      root.style.setProperty("--watch-width", width + "px");
    }

    // 网址栏收放只影响弹窗的可用高度，列表起点始终不变。
    root.style.setProperty("--watch-height", height + "px");
  }
  updateViewport();
  window.addEventListener("pageshow", updateViewport);
  window.addEventListener("resize", updateViewport);
  window.visualViewport?.addEventListener("resize", updateViewport);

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

  // 点按刷新时图标顺时针转圈；请求很快也至少转满一圈，并停在起始角度。
  const spinTurn = 700;
  const reloadMotion = 500;
  const icon = refresh.querySelector("path");
  let spinning = false, spinStarted = 0, spinTimer;

  function startSpin() {
    clearTimeout(spinTimer);
    refresh.classList.remove("is-spin-held");
    icon.style.removeProperty("--spin-held");
    if (!spinning) {
      spinning = true;
      spinStarted = performance.now();
      refresh.classList.add("is-spinning");
    }
  }

  function stopSpin() {
    if (!spinning) return;
    const elapsed = performance.now() - spinStarted;
    const rest = (spinTurn - elapsed % spinTurn) % spinTurn;
    clearTimeout(spinTimer);
    spinTimer = setTimeout(() => {
      spinning = false;
      refresh.classList.remove("is-spinning");
    }, rest);
  }

  // 三连点时先让图标停在当前角度，再播放缩小弹回和外圈亮起。
  function holdSpin() {
    clearTimeout(spinTimer);
    if (!spinning) return;
    const angle = getComputedStyle(icon).transform;
    spinning = false;
    refresh.classList.remove("is-spinning");
    if (angle && angle !== "none") {
      icon.style.setProperty("--spin-held", angle);
      refresh.classList.add("is-spin-held");
    }
  }

  function summary() {
    const done = model.items.filter(item => item.done).length;
    const total = model.items.length;
    el("completed").textContent = done;
    el("total").textContent = total;
    el("count").hidden = !total;
    el("arc").setAttribute("stroke-dasharray", (total ? 106.81 * done / total : 0) + " 107");
    const pickups = model.pickupItems || [];
    const waiting = pickups.filter(row => !row.done).length;
    el("pickup-count").textContent = waiting ? "待取 " + waiting : "全部已取";
    el("mode").textContent = total || pickups.length ? (model.allowComplete ? "可勾选" : "只读") : "";
    el("summary").hidden = false;
  }

  function node(tag, className, value) {
    const element = document.createElement(tag);
    element.className = className;
    if (value) element.textContent = value;
    return element;
  }

  function mark(item, pickup = false) {
    const title = pickup ? "取件码 " + item.code : item.title;
    const editable = model.allowComplete && !item.done;
    const control = node(editable ? "button" : "span", "mark");
    if (editable) {
      control.setAttribute("aria-label", "完成 " + title);
      control.onclick = () => sync(item, control, pickup);
    } else {
      control.setAttribute("role", "img");
      control.setAttribute("aria-label", item.done ? "已完成" : "未完成");
    }
    return control;
  }

  function setHeading(shared) {
    const heading = el("heading");
    const label = shared ? "共同" : "今日";
    heading.textContent = label;
    heading.setAttribute("aria-label", label + "待办");
  }

  function render(data) {
    model = data;
    const day = new Date(data.date + "T00:00:00Z");
    el("date").dateTime = data.date;
    el("date").textContent = (day.getUTCMonth() + 1) + "/" + day.getUTCDate();
    setHeading(data.shared);
    el("today").replaceChildren();
    el("done-list").replaceChildren();
    el("ongoing").replaceChildren();
    el("packages").replaceChildren();
    el("pickup-heading").hidden = el("pickups").hidden = !data.pickupItems?.length;
    for (const item of data.pickupItems || []) {
      const row = node("li", item.done ? "done" : "");
      const task = node("div", "task");
      task.append(node("span", "code", item.code));
      if (item.name) task.append(node("span", "meta", item.name));
      row.append(mark(item, true), task);
      el("packages").append(row);
    }
    clearTimeout(midnight);
    refreshDue = false;
    if (data.pickupItems?.length && Number.isFinite(data.pickupRefreshAfter)) {
      midnight = setTimeout(() => {
        refreshDue = true;
        refreshAtMidnight();
      }, Math.max(1000, data.pickupRefreshAfter));
    }
    summary();
    // 顺延仍属于当日任务，长期项单独渲染，始终没有操作入口。
    data.items.forEach((item, index) => {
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
      row.dataset.order = String(index);
      el(item.done ? "done-list" : "today").append(row);
    });
    updateTodoSections();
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
    el("empty").hidden = !!data.items.length || !!data.pickupItems?.length;
    el("empty").textContent = "今天没有待办";
  }

  function updateTodoSections() {
    const completed = el("done-list").childElementCount;
    el("active-todos").hidden = !el("today").childElementCount;
    el("done-section").hidden = !completed;
    el("done-count").textContent = String(completed);
  }

  function refreshAtMidnight() {
    if (!refreshDue || document.hidden || dialog.open || pending) return;
    refreshDue = false;
    sync();
  }
  dialog.addEventListener("close", refreshAtMidnight);

  function clear() {
    clearTimeout(midnight);
    refreshDue = false;
    el("pickup-heading").hidden = el("pickups").hidden = true;
    el("packages").replaceChildren();
    model = null;
    setHeading(false);
    el("count").hidden = true;
    el("arc").setAttribute("stroke-dasharray", "0 107");
    el("summary").hidden = el("persistent").hidden = true;
    el("today").replaceChildren();
    el("done-list").replaceChildren();
    updateTodoSections();
    el("ongoing").replaceChildren();
    el("empty").hidden = false;
    el("empty").textContent = "尚未读取清单";
  }

  async function sync(item, control, pickup, animate = false) {
    if (pending || refresh.disabled) return;
    if (animate) startSpin();
    const token = /^#t=([\w-]{43})$/.exec(location.hash)?.[1];
    if (!token) {
      clear();
      feedback("链接不完整，请从个人待办复制完整链接，保留 # 后的内容。", false);
      stopSpin();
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
      const path = pickup ? "/pickups/" : "/";
      const response = await fetch("/api/watch/todos" + (item ? path + encodeURIComponent(item.id) + "/complete" : ""), {
        signal: controller.signal, cache: "no-store", credentials: "omit", redirect: "error",
        method: item ? "POST" : "GET",
        headers: { Authorization: "Watch " + token, "Content-Type": "application/json" },
        body: item ? JSON.stringify({ revision: item.revision, instanceVersion: item.instanceVersion }) : undefined
      });
      if (pending !== controller) return;
      if (!response.ok) {
        if (response.status === 401) clear();
        if (response.status === 403 && model) render({ ...model, pickupItems: [], allowComplete: false });
        const error = await response.json();
        if (pending === controller) feedback(error.message, response.status !== 401, control);
        return;
      }
      if (item) {
        // 取件码原位更新；待办移到已完成区域，并保持原清单顺序。
        item.done = true;
        const row = control.parentElement;
        row.classList.add("done");
        control.replaceWith(mark(item, pickup));
        if (!pickup) {
          const list = el("done-list");
          const next = [...list.children].find(other => Number(other.dataset.order) > Number(row.dataset.order));
          list.insertBefore(row, next || null);
          updateTodoSections();
        }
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
        refresh.removeAttribute("aria-busy");
        refresh.disabled = false;
        stopSpin();
        if (control) control.disabled = false;
        refreshAtMidnight();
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
    if (taps.length < 3) return sync(undefined, undefined, undefined, true);

    // 第三次点击用新路径绕过页面、CSS 和 JS 缓存，凭证仅保留在片段中。
    taps = [];
    pending?.abort();
    pending = null;
    refresh.disabled = true;
    holdSpin();
    refresh.classList.add("is-reloading");
    const target = "/api/watch/refresh/" + Date.now() + "/" + location.hash;
    setTimeout(() => location.replace(target), reloadMotion);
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
      taps = [];
      sync();
    }
  });
  document.addEventListener("visibilitychange", () => {
    taps = [];
    if (!document.hidden && !dialog.open) sync();
  });
  sync();
})();
