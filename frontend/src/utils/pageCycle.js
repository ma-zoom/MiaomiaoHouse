export const DEFAULT_PAGE_CYCLE_CONFIG = Object.freeze({
  url: "https://l.firefly.com.cn/5pQge5S",
  visitsPerCycle: 5,
  dwellSeconds: 10,
  intervalSeconds: 60,
  timingMode: "fixed",
  dwellMinSeconds: 10,
  dwellMaxSeconds: 20,
  intervalMinSeconds: 60,
  intervalMaxSeconds: 120,
  limitEnabled: false,
  totalVisits: 100
});
export const PAGE_CYCLE_STORAGE_KEY = "ma_page_cycle_config_v1";
export const LOAD_TIMEOUT_MS = 30_000;
const VERIFIED_ARTICLE_URL = "https://app-community.firefly.com.cn/app/community_content_h5/module_10161/share_comment/456904546235162?id=456904546235162&type=user_post&is_nav_show=false&wv=lg&share_account_id=472006588";

export function validatePageCycleConfig(input, parentOrigin = "") {
  const errors = {};
  let url;
  try {
    url = new URL(String(input?.url || "").trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error();
    if (url.origin === parentOrigin) errors.url = "请填写外部文章链接，不能嵌入本应用自身。";
    if (parentOrigin.startsWith("https:") && url.protocol === "http:") errors.url = "当前应用使用 HTTPS，请填写 HTTPS 链接。";
  } catch {
    errors.url = "请输入完整的 http:// 或 https:// 链接，不包含账号密码。";
  }
  const config = { url: url?.href || String(input?.url || "").trim() };
  config.timingMode = input?.timingMode ?? "fixed";
  if (!["fixed", "random"].includes(config.timingMode)) errors.timingMode = "请选择固定时间或随机区间。";
  const numeric = (key, min, max, label, required = true) => {
    const value = input?.[key];
    const number = Number(value);
    const valid = value != null && String(value).trim() !== "" && Number.isInteger(number) && number >= min && number <= max;
    if (required && !valid) errors[key] = `${label}需为 ${min}–${max} 的整数。`;
    config[key] = valid ? number : DEFAULT_PAGE_CYCLE_CONFIG[key];
  };
  numeric("visitsPerCycle", 1, 100, "每周期次数");
  numeric("dwellSeconds", 1, 3600, "停留秒数", config.timingMode === "fixed");
  numeric("intervalSeconds", 0, 86400, "周期间隔", config.timingMode === "fixed");
  for (const [kind, min, max, label] of [["dwell", 1, 3600, "停留"], ["interval", 0, 86400, "间隔"]]) {
    numeric(`${kind}MinSeconds`, min, max, `${label}最短时间`, config.timingMode === "random");
    numeric(`${kind}MaxSeconds`, min, max, `${label}最长时间`, config.timingMode === "random");
    if (config.timingMode === "random" && config[`${kind}MinSeconds`] > config[`${kind}MaxSeconds`]) {
      errors[`${kind}MaxSeconds`] = `${label}最长时间不能小于最短时间。`;
    }
  }
  config.limitEnabled = input?.limitEnabled === true;
  const totalVisits = Number(input?.totalVisits);
  const validTotal = Number.isSafeInteger(totalVisits) && totalVisits > 0;
  if (config.limitEnabled && !validTotal) errors.totalVisits = "累计停留次数需为大于 0 的整数，且不超过 9007199254740991。";
  config.totalVisits = validTotal ? totalVisits : DEFAULT_PAGE_CYCLE_CONFIG.totalVisits;
  return { config, errors, valid: Object.keys(errors).length === 0 };
}

export function resolvePageCycleUrl(url) {
  return url === DEFAULT_PAGE_CYCLE_CONFIG.url ? VERIFIED_ARTICLE_URL : url;
}

export function formatPageCycleCount(value) {
  const count = Number.isSafeInteger(value) && value >= 0 ? value : 0;
  return count < 10000 ? String(count) : new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: count >= 1e12 ? 0 : 1 }).format(count);
}

export function formatPageCycleTime(value) {
  if (value == null) return "—";
  const date = new Date(value);
  const pad = number => String(number).padStart(2, "0");
  return pad(date.getMonth() + 1) + "/" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
}

export function createPageCycleRunner({ onChange = () => {}, now = () => Date.now(), random = Math.random } = {}) {
  let state = {
    phase: "idle", running: false, mode: "cycle", cycle: 0, visit: 0, visitsPerCycle: 5,
    attempts: 0, completedVisits: 0, completedCycles: 0, totalVisitsLimit: null,
    timingMode: "fixed", dwellSeconds: 0, intervalSeconds: 0, startedAt: null, endedAt: null,
    frameUrl: "", frameId: 0, deadline: 0, message: "配置完成后开始"
  };
  let config;
  let timer;
  let generation = 0;
  let nextFrameId = 0;
  const publish = (patch) => { state = { ...state, ...patch }; onChange({ ...state }); };
  const clear = () => { clearTimeout(timer); timer = undefined; };
  const later = (duration, action) => {
    clear();
    const current = generation;
    timer = setTimeout(() => {
      if (current === generation && state.running) action();
    }, duration);
  };
  function stop(message = "已停止", phase = "stopped") {
    generation++;
    clear();
    publish({ running: false, phase, frameUrl: "", deadline: 0, message, endedAt: state.running ? now() : state.endedAt });
  }
  function duration(kind) {
    if (config.timingMode === "fixed") return config[`${kind}Seconds`];
    const min = config[`${kind}MinSeconds`];
    const max = config[`${kind}MaxSeconds`];
    return min === max ? min : min + Math.floor(random() * (max - min + 1));
  }
  function open() {
    publish({ phase: "loading", dwellSeconds: 0, intervalSeconds: 0, frameUrl: resolvePageCycleUrl(config.url), frameId: ++nextFrameId,
      attempts: state.attempts + 1, deadline: now() + LOAD_TIMEOUT_MS, message: "正在打开页面" });
    later(LOAD_TIMEOUT_MS, () => stop("30 秒内未收到加载信号，任务已停止。请检查链接或网络。", "error"));
  }
  function nextCycle() {
    publish({ cycle: state.cycle + 1, visit: 1 });
    open();
  }
  function finishVisit() {
    const cycleFinished = state.visit === config.visitsPerCycle;
    publish({ frameUrl: "", phase: "closing", deadline: 0,
      completedVisits: state.completedVisits + 1,
      completedCycles: state.completedCycles + (cycleFinished && state.mode === "cycle" ? 1 : 0),
      message: "本次停留已结束，页面已关闭" });
    if (state.totalVisitsLimit !== null && state.completedVisits >= state.totalVisitsLimit) {
      stop(`已完成 ${state.completedVisits} 次停留，达到上限，任务结束`, "completed");
      return;
    }
    if (cycleFinished) {
      const intervalSeconds = duration("interval");
      publish({ phase: "interval", intervalSeconds, deadline: now() + intervalSeconds * 1000,
        message: `等待下一周期 · 本次${config.timingMode === "random" ? "随机" : ""}间隔 ${intervalSeconds} 秒` });
      later(intervalSeconds * 1000, nextCycle);
    } else {
      // Leave a render turn for Vue to remove the old iframe before the next visit.
      later(100, () => { publish({ visit: state.visit + 1 }); open(); });
    }
  }
  return {
    snapshot: () => ({ ...state }),
    start(input, mode = "cycle") {
      if (state.running) return false;
      const checked = validatePageCycleConfig(input);
      if (!checked.valid) throw new Error(Object.values(checked.errors)[0]);
      config = { ...checked.config };
      generation++;
      publish({ startedAt: now(), endedAt: null, timingMode: config.timingMode, totalVisitsLimit: mode === "cycle" && config.limitEnabled ? config.totalVisits : null, running: true, phase: "idle", message: "准备打开页面", mode, visitsPerCycle: mode === "preview" ? 1 : config.visitsPerCycle, cycle: 1, visit: 1, attempts: 0, completedVisits: 0, completedCycles: 0 });
      open();
      return true;
    },
    loaded(frameId) {
      if (!state.running || state.phase !== "loading" || state.frameId !== frameId) return;
      if (state.mode === "preview") {
        clear();
        publish({ phase: "preview", deadline: 0, message: "预览保持打开，点击“关闭”结束" });
        return;
      }
      const dwellSeconds = duration("dwell");
      publish({ phase: "dwelling", dwellSeconds, deadline: now() + dwellSeconds * 1000,
        message: `停留倒计时 · 本次${config.timingMode === "random" ? "随机" : ""}停留 ${dwellSeconds} 秒` });
      later(dwellSeconds * 1000, finishVisit);
    },
    skipInterval() {
      if (!state.running || state.phase !== "interval") return false;
      generation++;
      clear();
      nextCycle();
      return true;
    },
    stop,
    dispose() { stop("页面已离开，任务停止"); }
  };
}
