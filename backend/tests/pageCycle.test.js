import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatPageCycleCount, formatPageCycleTime, createPageCycleRunner, DEFAULT_PAGE_CYCLE_CONFIG, LOAD_TIMEOUT_MS, resolvePageCycleUrl, validatePageCycleConfig } from "../../frontend/src/utils/pageCycle.js";
import { createDefaultRole, getDefaultRoleMenuSortOrder, normalizeMenuKeys } from "../src/roleService.js";

const config = { ...DEFAULT_PAGE_CYCLE_CONFIG, visitsPerCycle: 2, dwellSeconds: 2, intervalSeconds: 3 };
let runner;
beforeEach(() => { vi.useFakeTimers(); runner = createPageCycleRunner(); });
afterEach(() => { runner.dispose(); vi.useRealTimers(); });
const loaded = () => runner.loaded(runner.snapshot().frameId);

describe("页面周期访问调度", () => {
  it("加载后才开始停留，最后一次关闭后才计算周期间隔", () => {
    runner.start(config);
    vi.advanceTimersByTime(5000);
    expect(runner.snapshot()).toMatchObject({ phase: "loading", attempts: 1, completedVisits: 0 });
    loaded();
    vi.advanceTimersByTime(1999);
    expect(runner.snapshot().phase).toBe("dwelling");
    vi.advanceTimersByTime(1);
    expect(runner.snapshot()).toMatchObject({ frameUrl: "", completedVisits: 1 });
    vi.advanceTimersByTime(100);
    expect(runner.snapshot()).toMatchObject({ phase: "loading", visit: 2, attempts: 2 });
    loaded();
    vi.advanceTimersByTime(2000);
    expect(runner.snapshot()).toMatchObject({ phase: "interval", frameUrl: "", completedCycles: 1 });
    vi.advanceTimersByTime(2999);
    expect(runner.snapshot().attempts).toBe(2);
    vi.advanceTimersByTime(1);
    expect(runner.snapshot()).toMatchObject({ phase: "loading", cycle: 2, visit: 1, attempts: 3 });
  });
  it.each(["loading", "dwelling", "interval"])("%s 阶段停止后没有残余访问或定时器", (phase) => {
    runner.start({ ...config, visitsPerCycle: 1 });
    if (phase !== "loading") loaded();
    if (phase === "interval") vi.advanceTimersByTime(2000);
    const attempts = runner.snapshot().attempts;
    runner.stop();
    vi.advanceTimersByTime(3600000);
    expect(runner.snapshot()).toMatchObject({ running: false, frameUrl: "", attempts });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("重复启动和重复 load 不产生重叠任务或重置停留时间", () => {
    runner.start(config);
    expect(runner.start(config)).toBe(false);
    loaded();
    vi.advanceTimersByTime(1500);
    loaded();
    vi.advanceTimersByTime(500);
    expect(runner.snapshot()).toMatchObject({ completedVisits: 1, attempts: 1 });
  });
  it("停止后重启会拒绝旧 iframe 的迟到 load", () => {
    runner.start(config);
    const oldId = runner.snapshot().frameId;
    runner.stop();
    runner.start(config);
    runner.loaded(oldId);
    expect(runner.snapshot().phase).toBe("loading");
    loaded();
    expect(runner.snapshot().phase).toBe("dwelling");
  });
  it("加载超时停止，不把加载信号当成内容或计数成功", () => {
    runner.start(config);
    vi.advanceTimersByTime(LOAD_TIMEOUT_MS);
    expect(runner.snapshot()).toMatchObject({ phase: "error", running: false, frameUrl: "", completedVisits: 0 });
    loaded();
    expect(runner.snapshot().phase).toBe("error");
  });
  it("预览加载后长期保持打开，不计数、不进入周期，手动关闭后可启动循环", () => {
    runner.start({ ...config, limitEnabled: true, totalVisits: 1 }, "preview");
    loaded();
    const frameId = runner.snapshot().frameId;
    vi.advanceTimersByTime(86400000);
    loaded();
    expect(runner.snapshot()).toMatchObject({ phase: "preview", running: true, attempts: 1, completedVisits: 0, completedCycles: 0, deadline: 0, totalVisitsLimit: null, frameId });
    expect(runner.snapshot().frameUrl).toBeTruthy();
    expect(runner.skipInterval()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    runner.stop();
    runner.loaded(frameId);
    expect(runner.snapshot()).toMatchObject({ running: false, frameUrl: "", completedVisits: 0 });
    runner.start(config);
    loaded();
    vi.advanceTimersByTime(2000);
    expect(runner.snapshot()).toMatchObject({ phase: "closing", completedVisits: 1 });
  });
  it("预览加载超时仍结束，卸载已加载的预览也会释放页面", () => {
    runner.start(config, "preview");
    vi.advanceTimersByTime(LOAD_TIMEOUT_MS);
    expect(runner.snapshot()).toMatchObject({ phase: "error", running: false, frameUrl: "" });
    runner.start(config, "preview");
    loaded();
    runner.dispose();
    expect(runner.snapshot()).toMatchObject({ running: false, frameUrl: "" });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("运行使用参数快照，零间隔仍只会串行创建下一页面", () => {
    const input = { ...config, visitsPerCycle: 1, intervalSeconds: 0 };
    runner.start(input);
    input.dwellSeconds = 100;
    loaded();
    vi.advanceTimersByTime(2001);
    expect(runner.snapshot()).toMatchObject({ cycle: 2, phase: "loading", attempts: 2 });
  });
  it("长时间挂起后不会补发所有错过的周期", () => {
    runner.start(config);
    loaded();
    vi.setSystemTime(Date.now() + 3600000);
    vi.advanceTimersToNextTimer();
    expect(runner.snapshot()).toMatchObject({ attempts: 1, phase: "closing" });
  });
});

describe("累计上限与跳过间隔", () => {
  const finish = () => { loaded(); vi.advanceTimersByTime(config.dwellSeconds * 1000); };
  it("跨周期累计，在周期中途达到上限时停止且不残留定时器", () => {
    runner.start({ ...config, limitEnabled: true, totalVisits: 3 });
    finish();
    vi.advanceTimersByTime(100);
    finish();
    vi.advanceTimersByTime(3000);
    finish();
    vi.advanceTimersByTime(60000);
    expect(runner.snapshot()).toMatchObject({ running: false, phase: "completed", completedVisits: 3, completedCycles: 1, cycle: 2, visit: 1, attempts: 3, frameUrl: "", totalVisitsLimit: 3 });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("上限恰好为整周期时直接完成，不进入周期间隔", () => {
    runner.start({ ...config, limitEnabled: true, totalVisits: 2 });
    finish();
    vi.advanceTimersByTime(100);
    finish();
    expect(runner.snapshot()).toMatchObject({ phase: "completed", completedVisits: 2, completedCycles: 1 });
    expect(runner.skipInterval()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("未勾选时忽略上限；停止前未完成停留不计数，重启后清零", () => {
    runner.start({ ...config, limitEnabled: false, totalVisits: 1 });
    finish();
    vi.advanceTimersByTime(100);
    finish();
    expect(runner.snapshot()).toMatchObject({ running: true, completedVisits: 2, totalVisitsLimit: null });
    runner.stop();
    runner.start({ ...config, limitEnabled: true, totalVisits: 1 });
    expect(runner.snapshot().completedVisits).toBe(0);
    loaded();
    vi.advanceTimersByTime(1999);
    runner.stop();
    expect(runner.snapshot().completedVisits).toBe(0);
  });
  it("跳过只在等待时生效，连点或原定时器到期不会重复打开", () => {
    expect(runner.skipInterval()).toBe(false);
    runner.start({ ...config, visitsPerCycle: 1 });
    expect(runner.skipInterval()).toBe(false);
    loaded();
    expect(runner.skipInterval()).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(runner.skipInterval()).toBe(true);
    expect(runner.skipInterval()).toBe(false);
    vi.advanceTimersByTime(3000);
    expect(runner.snapshot()).toMatchObject({ phase: "loading", cycle: 2, visit: 1, attempts: 2, completedVisits: 1 });
    loaded();
    vi.advanceTimersByTime(2000);
    expect(runner.snapshot().phase).toBe("interval");
    vi.advanceTimersByTime(2999);
    expect(runner.snapshot().attempts).toBe(2);
    vi.advanceTimersByTime(1);
    expect(runner.snapshot()).toMatchObject({ phase: "loading", cycle: 3, attempts: 3 });
  });
  it("手动跳过保留累计计数与上限，完成后不能继续", () => {
    runner.start({ ...config, visitsPerCycle: 1, limitEnabled: true, totalVisits: 2 });
    finish();
    runner.skipInterval();
    finish();
    expect(runner.snapshot()).toMatchObject({ phase: "completed", running: false, completedVisits: 2, completedCycles: 2 });
    expect(runner.skipInterval()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("旧配置默认不限次数，仅启用上限时验证正整数", () => {
    const { limitEnabled, totalVisits, ...legacy } = config;
    expect(validatePageCycleConfig(legacy).config).toMatchObject({ limitEnabled: false, totalVisits: 100 });
    for (const value of [0, -1, "", 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(validatePageCycleConfig({ ...config, limitEnabled: true, totalVisits: value }).errors.totalVisits).toBeTruthy();
      expect(validatePageCycleConfig({ ...config, limitEnabled: false, totalVisits: value }).valid).toBe(true);
    }
    expect(validatePageCycleConfig({ ...config, limitEnabled: true, totalVisits: "7" }).config.totalVisits).toBe(7);
  });
});

describe("随机时间", () => {
  const randomConfig = { ...config, timingMode: "random", dwellMinSeconds: 2, dwellMaxSeconds: 4, intervalMinSeconds: 5, intervalMaxSeconds: 7 };
  it("每次加载后取停留值，周期结束取间隔值；重复加载不会重抽", () => {
    const random = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(0.999999).mockReturnValueOnce(0.5).mockReturnValueOnce(0.999999);
    runner = createPageCycleRunner({ random });
    runner.start({ ...randomConfig, limitEnabled: true, totalVisits: 3 });
    expect(random).not.toHaveBeenCalled();
    loaded();
    const firstDeadline = runner.snapshot().deadline;
    expect(runner.snapshot()).toMatchObject({ dwellSeconds: 2, timingMode: "random" });
    vi.advanceTimersByTime(1000);
    loaded();
    expect(random).toHaveBeenCalledTimes(1);
    expect(runner.snapshot().deadline).toBe(firstDeadline);
    vi.advanceTimersByTime(1000);
    expect(runner.snapshot().completedVisits).toBe(1);
    vi.advanceTimersByTime(100);
    loaded();
    expect(runner.snapshot().dwellSeconds).toBe(4);
    vi.advanceTimersByTime(3999);
    expect(runner.snapshot().phase).toBe("dwelling");
    vi.advanceTimersByTime(1);
    expect(runner.snapshot()).toMatchObject({ phase: "interval", intervalSeconds: 6, completedVisits: 2 });
    expect(runner.snapshot().deadline - Date.now()).toBe(6000);
    expect(random).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1000);
    runner.skipInterval();
    expect(runner.skipInterval()).toBe(false);
    loaded();
    expect(runner.snapshot().dwellSeconds).toBe(4);
    vi.advanceTimersByTime(4000);
    vi.advanceTimersByTime(60000);
    expect(runner.snapshot()).toMatchObject({ phase: "completed", attempts: 3, completedVisits: 3, frameUrl: "" });
    expect(random).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("随机周期间隔按选中秒数到期，新周期重新取值", () => {
    const random = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(0.999999).mockReturnValueOnce(0.5);
    runner = createPageCycleRunner({ random });
    runner.start({ ...randomConfig, visitsPerCycle: 1 });
    loaded();
    vi.advanceTimersByTime(2000);
    expect(runner.snapshot().intervalSeconds).toBe(7);
    vi.advanceTimersByTime(6999);
    expect(runner.snapshot().attempts).toBe(1);
    vi.advanceTimersByTime(1);
    loaded();
    expect(runner.snapshot()).toMatchObject({ cycle: 2, dwellSeconds: 3, intervalSeconds: 0 });
  });
  it("上下限相等与零间隔有效，仍串行执行", () => {
    runner.start({ ...randomConfig, visitsPerCycle: 1, dwellMinSeconds: 1, dwellMaxSeconds: 1, intervalMinSeconds: 0, intervalMaxSeconds: 0, limitEnabled: true, totalVisits: 2 });
    loaded();
    vi.advanceTimersByTime(1001);
    expect(runner.snapshot()).toMatchObject({ attempts: 2, cycle: 2, phase: "loading" });
    loaded();
    vi.advanceTimersByTime(1000);
    expect(runner.snapshot()).toMatchObject({ phase: "completed", completedVisits: 2 });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("随机模式预览不取随机时长且不会自动关闭", () => {
    const random = vi.fn(() => 0.5);
    runner = createPageCycleRunner({ random });
    runner.start(randomConfig, "preview");
    loaded();
    vi.advanceTimersByTime(86400000);
    expect(runner.snapshot()).toMatchObject({ phase: "preview", running: true, attempts: 1, completedVisits: 0, deadline: 0 });
    expect(random).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["loading", "dwelling", "interval"])("随机模式在 %s 停止后不会产生后续访问", phase => {
    runner = createPageCycleRunner({ random: () => 0 });
    runner.start({ ...randomConfig, visitsPerCycle: 1 });
    if (phase !== "loading") loaded();
    if (phase === "interval") vi.advanceTimersByTime(2000);
    runner.stop();
    loaded();
    vi.advanceTimersByTime(60000);
    expect(runner.snapshot()).toMatchObject({ running: false, attempts: 1, frameUrl: "" });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("随机模式使用参数快照，固定模式不调用随机源", () => {
    const random = vi.fn(() => 0.999999);
    runner = createPageCycleRunner({ random });
    const input = { ...randomConfig };
    runner.start(input);
    input.dwellMaxSeconds = 100;
    loaded();
    expect(runner.snapshot().dwellSeconds).toBe(4);
    runner.stop();
    random.mockClear();
    runner.start(config);
    loaded();
    expect(runner.snapshot().dwellSeconds).toBe(config.dwellSeconds);
    expect(random).not.toHaveBeenCalled();
  });
  it("兼容旧固定配置，模式切换只校验当前模式，拒绝无效或反向区间", () => {
    const legacy = { url: config.url, visitsPerCycle: 2, dwellSeconds: 8, intervalSeconds: 9 };
    expect(validatePageCycleConfig(legacy).config).toMatchObject({ timingMode: "fixed", dwellSeconds: 8, intervalSeconds: 9 });
    expect(validatePageCycleConfig({ ...config, dwellMinSeconds: "" }).valid).toBe(true);
    expect(validatePageCycleConfig({ ...randomConfig, dwellSeconds: "", intervalSeconds: "" }).valid).toBe(true);
    for (const [key, value] of [["timingMode", "other"], ["dwellMinSeconds", ""], ["dwellMinSeconds", 0], ["dwellMaxSeconds", 3601], ["dwellMaxSeconds", 1], ["intervalMinSeconds", -1], ["intervalMaxSeconds", 86401], ["intervalMaxSeconds", 1], ["intervalMinSeconds", 1.5]]) {
      expect(validatePageCycleConfig({ ...randomConfig, [key]: value }).valid).toBe(false);
    }
    const { dwellMinSeconds, ...missing } = randomConfig;
    expect(validatePageCycleConfig(missing).valid).toBe(false);
  });
});

describe("配置与权限", () => {
  it("拒绝非网页协议、带凭据地址、同应用链接和混合内容", () => {
    for (const url of ["javascript:alert(1)", "file:///etc/passwd", "https://user:pass@example.com/", "https://app.test/a", "http://example.com/"]) {
      expect(validatePageCycleConfig({ ...config, url }, "https://app.test").errors.url).toBeTruthy();
    }
  });
  it("空值、小数、负数和过大值不能静默转成有效参数", () => {
    for (const [key, value] of [["visitsPerCycle", 0], ["visitsPerCycle", 101], ["dwellSeconds", 1.2], ["intervalSeconds", ""], ["intervalSeconds", -1], ["intervalSeconds", 86401]]) {
      expect(validatePageCycleConfig({ ...config, [key]: value }).valid).toBe(false);
    }
    expect(validatePageCycleConfig({ ...config, intervalSeconds: 0 }).valid).toBe(true);
  });
  it("只转换已验证的特定短链接，保留其他文章和查询参数", () => {
    expect(resolvePageCycleUrl(DEFAULT_PAGE_CYCLE_CONFIG.url)).toContain("share_comment/456904546235162?");
    const url = "https://l.firefly.com.cn/another?id=9";
    expect(resolvePageCycleUrl(url)).toBe(url);
  });
  it("页面加入工具箱权限，已有菜单默认排序不发生偏移", () => {
    expect(normalizeMenuKeys(["page-cycle"])).toEqual(["home", "tools", "page-cycle"]);
    for (const role of ["user", "super_admin"]) {
      const keys = createDefaultRole(role).menuKeys;
      expect(keys).toContain("page-cycle");
      const order = (key) => getDefaultRoleMenuSortOrder(role, key, keys.indexOf(key));
      expect(order("page-cycle")).toBe(role === "user" ? 85 : 105);
      expect(order("market")).toBe(role === "user" ? 90 : 110);
    }
  });
});


describe("任务时间与紧凑进度显示", () => {
  it("未启动不记录时间，手动停止后保留实际结束时间，重启重置", () => {
    vi.setSystemTime(0);
    runner.stop();
    expect(runner.snapshot()).toMatchObject({ startedAt: null, endedAt: null });
    runner.start(config);
    expect(runner.snapshot()).toMatchObject({ startedAt: 0, endedAt: null });
    vi.advanceTimersByTime(1000);
    expect(runner.start(config)).toBe(false);
    expect(runner.snapshot().startedAt).toBe(0);
    runner.stop();
    expect(runner.snapshot().endedAt).toBe(1000);
    vi.advanceTimersByTime(1000);
    runner.stop();
    runner.dispose();
    expect(runner.snapshot().endedAt).toBe(1000);
    runner.start(config);
    expect(runner.snapshot()).toMatchObject({ startedAt: 2000, endedAt: null });
  });
  it("自动完成记录结束时间，包含加载和完整停留时间", () => {
    vi.setSystemTime(0);
    runner.start({ ...config, limitEnabled: true, totalVisits: 1 });
    vi.advanceTimersByTime(3000);
    loaded();
    vi.advanceTimersByTime(2000);
    expect(runner.snapshot()).toMatchObject({ phase: "completed", startedAt: 0, endedAt: 5000, attempts: 1, completedVisits: 1 });
  });
  it("加载超时记录结束时间", () => {
    vi.setSystemTime(0);
    runner.start(config);
    vi.advanceTimersByTime(LOAD_TIMEOUT_MS);
    expect(runner.snapshot()).toMatchObject({ phase: "error", startedAt: 0, endedAt: LOAD_TIMEOUT_MS });
  });
  it("预览跨日保持运行，手动关闭时才记录结束时间", () => {
    vi.setSystemTime(0);
    runner.start(config, "preview");
    loaded();
    vi.advanceTimersByTime(86400000);
    expect(runner.snapshot()).toMatchObject({ running: true, endedAt: null, completedVisits: 0 });
    runner.stop();
    expect(runner.snapshot().endedAt).toBe(86400000);
  });
  it("跨周期保持累计次数，始终保留本次启动时的总数", () => {
    runner.start({ ...config, visitsPerCycle: 1, limitEnabled: true, totalVisits: 3 });
    loaded();
    vi.advanceTimersByTime(5000);
    expect(runner.snapshot()).toMatchObject({ cycle: 2, visit: 1, attempts: 2, totalVisitsLimit: 3 });
  });
  it("时间保留日期和秒，空值显示占位", () => {
    expect(formatPageCycleTime(null)).toBe("—");
    expect(formatPageCycleTime(new Date(2026, 8, 14, 9, 5, 2).getTime())).toBe("09/14 09:05:02");
    expect(formatPageCycleTime(0)).not.toBe("—");
  });
  it("普通次数完整显示，大数使用中文单位且不产生分组空格", () => {
    expect(formatPageCycleCount(1234)).toBe("1234");
    expect(formatPageCycleCount(10000)).toBe("1万");
    expect(formatPageCycleCount(12500)).toBe("1.3万");
    expect(formatPageCycleCount(Number.MAX_SAFE_INTEGER)).toBe("9007万亿");
  });
});
