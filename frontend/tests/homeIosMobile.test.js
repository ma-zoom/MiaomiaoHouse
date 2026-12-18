import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./routerTestSetup.js";
import { createApp, nextTick, ref } from "vue";
import IosBottomSheet from "../src/components/IosBottomSheet.vue";
import ClockHome from "../src/components/ClockHome.vue";
import CalendarHolidays from "../src/components/calendar/CalendarHolidays.vue";
import { dayOffset, shanghaiToday } from "../src/utils/calendarDates.js";
import { createPersonalTodo, getAgenda, getPersonalTodoWorkspace, updateCurrentUserTimeEvents } from "../src/api/client.js";
import { clearAppToasts, useAppToasts } from "../src/utils/appToast.js";
import { createPageBindings } from "../src/navigation/pageBindings.js";

const apiMocks = vi.hoisted(() => ({
  holidayItems: [],
  workPreferences: {
    schedule: {
      workStart: "08:30",
      workEnd: "18:00",
      lunchStart: "12:00",
      lunchEnd: "13:30",
      overtimeEnabled: true,
      overtimeDays: [1, 2, 4],
      dinnerStart: "18:00",
      dinnerEnd: "19:00",
      overtimeStart: "19:00",
      overtimeEnd: "20:30",
      showEarnings: false,
      salaryMode: "monthly",
      salaryAmount: 0,
      monthlyWorkDays: 21.75,
      overtimeHourlyRate: 0
    },
    skippedOvertimeDates: [],
    revision: 1
  },
  failNextHolidaySave: false,
  failNextWorkSave: false
}));

vi.mock("../src/api/client.js", () => ({
  getAgenda: vi.fn(async (_, query) => ({ workspaceId: query.calendarWorkspaceId ?? null, items: [] })),
  deleteHolidayOverride: vi.fn(async (_, date) => {
    apiMocks.holidayItems = apiMocks.holidayItems.filter((item) => item.date !== date);
    return { ok: true };
  }),
  getHolidayOverrides: vi.fn(async () => ({ items: [...apiMocks.holidayItems] })),
  saveHolidayOverride: vi.fn(async (_, item) => {
    if (apiMocks.failNextHolidaySave) {
      apiMocks.failNextHolidaySave = false;
      throw new Error("假期配置网络异常");
    }
    const index = apiMocks.holidayItems.findIndex((entry) => entry.date === item.date);
    if (index >= 0) apiMocks.holidayItems.splice(index, 1, item);
    else apiMocks.holidayItems.push(item);
    return { item };
  }),
  getWeatherForecast: vi.fn(async () => ({
    current: { weather_code: 0, temperature_2m: 22, relative_humidity_2m: 45, wind_speed_10m: 8 },
    daily: { temperature_2m_max: [25], temperature_2m_min: [15] }
  })),
  updateCurrentUserTimeEvents: vi.fn(async (_, payload) => ({ user: payload })),
  getCurrentUserWorkPreferences: vi.fn(async () => ({ preferences: structuredClone(apiMocks.workPreferences) })),
  updateCurrentUserWorkPreferences: vi.fn(async (_, payload) => {
    if (apiMocks.failNextWorkSave) {
      apiMocks.failNextWorkSave = false;
      throw new Error("工时同步失败");
    }
    apiMocks.workPreferences = {
      schedule: structuredClone(payload.schedule),
      skippedOvertimeDates: [...(payload.skippedOvertimeDates || [])],
      revision: (apiMocks.workPreferences.revision || 0) + 1
    };
    return { preferences: structuredClone(apiMocks.workPreferences) };
  }),
  launchDesktopApp: vi.fn(async () => ({ ok: true })),
  listDesktopApps: vi.fn(async () => ({ items: [] })),
  createDesktopApp: vi.fn(async () => ({ item: {} })),
  updateDesktopApp: vi.fn(async () => ({ item: {} })),
  deleteDesktopApp: vi.fn(async () => ({ ok: true })),
  createAccountingTransaction: vi.fn(async () => ({ ok: true })),
  getAccountingBootstrap: vi.fn(async () => ({ categories: [] })),
  getPersonalTodoWorkspace: vi.fn(async () => ({ workspace: { id: 6, name: "个人待办" } })),
  createPersonalTodo: vi.fn(async () => ({ ok: true }))
}));

vi.mock("../src/components/PixelPet.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/PixelPetSprite.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/PetCompanionWidget.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/PetCompanionSettings.vue", () => ({ default: { render: () => null } }));

const mountedApps = [];

function createMockVisualViewport(initialHeight = 844, offsetTop = 0) {
  const listeners = new Map();
  return {
    width: 390,
    height: initialHeight,
    offsetTop,
    scale: 1,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    resizeTo(height, nextOffsetTop = 0) {
      this.height = height;
      this.offsetTop = nextOffsetTop;
      listeners.get("resize")?.forEach((fn) => fn());
    }
  };
}

function setMobileMatchMedia(isMobile) {
  window.matchMedia = vi.fn((query) => ({
    matches: query.includes("820px") ? isMobile : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  }));
}

async function flushUi() {
  await nextTick();
  await new Promise((r) => setTimeout(r, 20));
  await nextTick();
}

describe("主页移动端 iOS 改造与浮层行为", () => {
  let savedVisualViewport;
  let savedRaf;

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    document.body.style.overflow = "";
    apiMocks.holidayItems = [];
    apiMocks.failNextHolidaySave = false;
    apiMocks.failNextWorkSave = false;
    savedVisualViewport = window.visualViewport;
    savedRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb) => {
      cb(0);
      return 1;
    };
    window.cancelAnimationFrame = () => {};
    setMobileMatchMedia(true);
  });

  afterEach(() => {
    while (mountedApps.length) {
      const { app, host } = mountedApps.pop();
      app.unmount();
      host.remove();
    }
    document.body.innerHTML = "";
    document.body.style.overflow = "";
    window.visualViewport = savedVisualViewport;
    window.requestAnimationFrame = savedRaf;
    clearAppToasts();
    setMobileMatchMedia(false);
  });

  it("IosBottomSheet 通过 Teleport 挂载到 body、锁定滚动并响应键盘可视视口收缩", async () => {
    const vv = createMockVisualViewport(844, 0);
    window.visualViewport = vv;
    const open = ref(false);
    const closed = vi.fn(() => { open.value = false; });

    const host = document.createElement("div");
    host.className = "local-container";
    document.body.appendChild(host);

    const app = createApp({
      components: { IosBottomSheet },
      setup() {
        return { open, closed };
      },
      template: `
        <IosBottomSheet :open="open" title-id="sheet-title" @close="closed">
          <h3 id="sheet-title">测试抽屉</h3>
          <input type="text" value="demo" />
        </IosBottomSheet>
      `
    });
    app.mount(host);
    mountedApps.push({ app, host });

    expect(document.body.querySelector(".ios-sheet-backdrop")).toBeNull();
    expect(document.body.style.overflow).toBe("");

    open.value = true;
    await flushUi();

    const backdrop = document.body.querySelector(".ios-sheet-backdrop");
    const panel = document.body.querySelector(".ios-sheet-panel");
    expect(backdrop).not.toBeNull();
    expect(host.querySelector(".ios-sheet-backdrop")).toBeNull();
    expect(document.body.style.overflow).toBe("hidden");
    expect(backdrop.style.getPropertyValue("--mobile-visible-height")).toBe("844px");
    expect(panel.classList.contains("is-short-viewport")).toBe(false);

    // 模拟 iOS 软键盘弹出至 260px 可视高度
    vv.resizeTo(260, 48);
    await flushUi();
    expect(backdrop.style.getPropertyValue("--mobile-visible-height")).toBe("260px");
    expect(backdrop.style.getPropertyValue("--mobile-visible-top")).toBe("48px");
    expect(panel.classList.contains("is-short-viewport")).toBe(true);

    // 点击遮罩关闭并恢复 body 滚动
    backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flushUi();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector(".ios-sheet-backdrop")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("日历假期设置使用独立弹窗，保存失败保留输入，重开可编辑、取消删除或确认删除", async () => {
    window.visualViewport = createMockVisualViewport(844);
    const mountPanel = async (canManage) => {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const rules = ref(new Map(apiMocks.holidayItems.map(item => [item.date, item])));
      const app = createApp({
        components: { CalendarHolidays },
        setup: () => ({
          canManage, rules,
          change: (date, item) => item ? rules.value.set(date, item) : rules.value.delete(date)
        }),
        template: '<CalendarHolidays date="2026-12-31" token="test-token" state="ready" :can-manage="canManage" :rules="rules" @changed="change" />'
      });
      app.mount(host);
      mountedApps.push({ app, host });
      await flushUi();
      expect(host.querySelector("dialog")).toBeNull();
      const sheet = document.body.querySelector(".ch-sheet[open]");
      expect(sheet.textContent).toContain("国庆");
      sheet.querySelector("nav button:last-child").click();
      await flushUi();
      return sheet;
    };
    function unmountPanel() {
      const {app, host} = mountedApps.pop();
      app.unmount();
      host.remove();
    }
    const sheet = await mountPanel(true);
    const input = sheet.querySelector('input[type="text"]');
    input.value = "年末调休";
    input.dispatchEvent(new Event("input"));
    apiMocks.failNextHolidaySave = true;
    sheet.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushUi();
    expect(sheet.querySelector("footer").textContent).toContain("假期配置网络异常");
    expect(input.value).toBe("年末调休");
    sheet.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushUi();
    expect(sheet.querySelector("footer").textContent).toContain("已保存");
    expect(input.value).toBe("年末调休");
    expect(sheet.querySelector("button[type=submit]").disabled).toBe(true);
    expect(sheet.querySelector("article").textContent).toContain("年末调休");
    unmountPanel();
    const viewer = await mountPanel(false);
    expect(viewer.querySelector("form")).toBeNull();
    expect(viewer.querySelector(".ch-remove")).toBeNull();
    expect(viewer.querySelector("article").textContent).toContain("年末调休");
    unmountPanel();
    const again = await mountPanel(true);
    again.querySelector('[aria-label="编辑 2026-12-31"]').click();
    await flushUi();
    expect(again.querySelector('input[type="text"]').value).toBe("年末调休");
    again.querySelector(".ch-remove").click();
    await flushUi();
    document.querySelector(".ch-confirm[open] button").click();
    expect(apiMocks.holidayItems).toHaveLength(1);
    again.querySelector(".ch-remove").click();
    await flushUi();
    document.querySelector(".ch-confirm[open] .ch-remove").click();
    await flushUi();
    expect(apiMocks.holidayItems).toHaveLength(0);
    expect(again.querySelector("article")).toBeNull();
  });

  it.each([
    [[], []],
    [["ai-news", "doc-schedule"], ["工作日报", "AI 早报"]],
    [["personal-todo", "weather"], ["个人待办", "天气预报"]]
  ])("主页快捷入口跟随菜单权限 %j", async (allowed, labels) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const { props } = createPageBindings("home", {
      sessionToken: "test-token", canAccess: key => key === "home" || allowed.includes(key)
    });
    const navigate = vi.fn();
    const app = createApp(ClockHome, { ...props, onNavigate: navigate });
    app.mount(host);
    mountedApps.push({ app, host });
    await flushUi();

    expect(!!host.querySelector(".quick-actions-dock")).toBe(!!labels.length);
    const links = Array.from(host.querySelectorAll(".shortcut-link"));
    expect(links.map(button => button.textContent.trim())).toEqual(labels);
    expect(!!host.querySelector(".todo-add")).toBe(allowed.includes("personal-todo"));
    for (const link of links) link.click();
    expect(navigate.mock.calls.map(([key]) => key).sort()).toEqual([...allowed].sort());
  });

  it("主页待办加载错误在全局提示，提交错误留在浮层内，重试复用原请求", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const app = createApp(ClockHome, { sessionToken: "test-token", canOpenTodos: true });
    app.mount(host);
    mountedApps.push({ app, host });
    await flushUi();

    const trigger = host.querySelector(".todo-add");
    const { toasts } = useAppToasts();
    getPersonalTodoWorkspace.mockRejectedValueOnce(new Error("读取清单失败"));
    trigger.click();
    await flushUi();
    expect(toasts).toContainEqual(expect.objectContaining({ placement: "global", message: "读取清单失败" }));
    trigger.click();
    await flushUi();
    const dialog = document.querySelector(".quick-todo-dialog");
    const input = dialog.querySelector("textarea");
    const submit = dialog.querySelector('[type="submit"]');
    const alert = () => dialog.querySelector('[role="alert"]');
    input.value = "   ";
    input.dispatchEvent(new Event("input"));
    submit.click();
    await flushUi();
    expect(alert().textContent).toContain("请输入待办内容");
    expect(createPersonalTodo).not.toHaveBeenCalled();
    alert().querySelector(".app-toast-close").click();
    await flushUi();
    expect(document.activeElement).toBe(submit);

    input.value = "确认场地";
    input.dispatchEvent(new Event("input"));
    createPersonalTodo.mockRejectedValueOnce(new Error("保存失败"));
    submit.click();
    await flushUi();
    expect(alert().textContent).toContain("保存失败");
    expect(input.value).toBe("确认场地");
    expect(toasts.filter(t => t.type === "error")).toHaveLength(1);
    submit.click();
    await flushUi();
    expect(createPersonalTodo).toHaveBeenCalledTimes(2);
    expect(createPersonalTodo.mock.calls[1][1]).toEqual(createPersonalTodo.mock.calls[0][1]);
    expect(toasts.some(t => t.type === "error")).toBe(false);
    expect(toasts).toContainEqual(expect.objectContaining({ placement: "global", type: "success" }));
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).toBe("");
  });

  it("纪念日编辑在独立弹层内完成，失败保留输入，重试成功后归还焦点", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const refresh = vi.fn();
    const app = createApp(ClockHome, {
      sessionToken: "test-token", onRefreshUser: refresh,
      currentUser: { event1Title: "入职", event1Date: "2020-12-01" }
    });
    app.mount(host);
    mountedApps.push({ app, host });
    await flushUi();
    const trigger = host.querySelector(".home-tenure-card");
    trigger.click();
    await flushUi();
    const form = document.body.querySelector(".time-events-dialog");
    expect(host.querySelector(".time-events-dialog")).toBeNull();
    expect(trigger.textContent).toContain("入职");
    const title = form.querySelector('input[type="text"]');
    title.value = " 入职第一天 ";
    title.dispatchEvent(new Event("input"));
    updateCurrentUserTimeEvents.mockRejectedValueOnce(new Error("保存失败"));
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    await flushUi();
    expect(refresh).not.toHaveBeenCalled();
    expect(title.value).toBe(" 入职第一天 ");
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    await flushUi();
    expect(updateCurrentUserTimeEvents).toHaveBeenLastCalledWith("test-token", {
      event1Title: "入职第一天", event1Date: "2020-12-01", event2Title: null, event2Date: null
    });
    expect(refresh).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).toBe("");
  });

  it("主页在跨年后跟随本月，保留手动浏览的其他月份", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-31T23:58:00+08:00"));
      const host = document.createElement("div");
      document.body.appendChild(host);
      const app = createApp(ClockHome, { sessionToken: "test-token", storageScope: "year-change" });
      app.mount(host);
      mountedApps.push({ app, host });
      await flushUi();
      const today = () => host.querySelector(".calendar-day-motion.is-today")?.dataset.date;
      expect(today()).toBe("2026-12-31");
      vi.setSystemTime(new Date("2027-01-01T00:01:00+08:00"));
      document.dispatchEvent(new Event("visibilitychange"));
      await flushUi();
      expect(today()).toBe("2027-01-01");

      host.querySelector('.calendar-nav-button[aria-label="上个月"]').click();
      await nextTick();
      vi.setSystemTime(new Date("2027-02-01T00:01:00+08:00"));
      document.dispatchEvent(new Event("visibilitychange"));
      await flushUi();
      expect(host.querySelector('[data-date="2026-12-01"]')).not.toBeNull();
      host.querySelector('.calendar-nav-button[aria-label="回到今天"]').click();
      await nextTick();
      expect(today()).toBe("2027-02-01");
    } finally {
      vi.useRealTimers();
    }
  });

  it("主页使用日历数据和选中日期，移除假期设置，工时设置仍支持保存和恢复", async () => {
    window.visualViewport = createMockVisualViewport(844, 0);

    const navigate = vi.fn();
    const today = shanghaiToday();
    const returnDate = dayOffset(today, 2);
    apiMocks.holidayItems = [
      { date: dayOffset(today, -1), type: "workday", name: "上班" },
      { date: today, type: "holiday", name: "公司休假" },
      { date: dayOffset(today, 1), type: "holiday", name: "公司休假" },
      { date: returnDate, type: "workday", name: "返工" }
    ];
    getAgenda.mockResolvedValueOnce({ workspaceId: null, items: [
      { title: "会议资料", occurrenceKey: "a/once", itemId: "a", date: today, kind: "date", status: "open", visibility: "private" }
    ]});
    const mountClockHome = async () => {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const app = createApp(ClockHome, {
        sessionToken: "test-token",
        storageScope: "alice",
        canOpenCalendar: true,
        canOpenReport: true,
        unifiedAgenda: true,
        onNavigate: navigate,
        currentUser: { username: "MAMA", displayName: "MAMA", role: "super_admin" }
      });
      app.mount(host);
      mountedApps.push({ app, host });
      await flushUi();
      return { app, host };
    };

    const first = await mountClockHome();
    expect(first.host.querySelector(".clock-hero-surface")).not.toBeNull();
    expect(first.host.querySelector(".quick-actions-dock")).not.toBeNull();
    expect(first.host.querySelector(".home-widgets-row")).not.toBeNull();

    expect(first.host.querySelector(".holiday-schedule-button")).toBeNull();
    const day = first.host.querySelector(`[data-date="${today}"] button`);
    expect(day.textContent).toContain("公司休假");
    expect(day.title).not.toContain("会议资料");
    expect(first.host.querySelector(".home-day-marks")).toBeNull();
    expect(first.host.querySelector(".home-break").textContent).toContain("放假中");
    expect(first.host.querySelector(".home-return").textContent).toContain("还可休 2 天");
    first.host.querySelector(".home-return").click();
    await flushUi();
    expect(first.host.querySelector(`[data-date="${returnDate}"].is-targeted`)).not.toBeNull();
    first.host.querySelector(".home-break").click();
    await flushUi();
    expect(first.host.querySelector(`[data-date="${today}"].is-targeted`)).not.toBeNull();
    expect(first.host.querySelector(".calendar-day-motion:last-child").dataset.date).toBeTruthy();
    expect(first.host.querySelector(".home-month-stats").textContent).toContain("工作");
    expect(getAgenda).not.toHaveBeenCalled();
    localStorage.setItem("calendar:alice:homeItems", "on");
    window.dispatchEvent(new StorageEvent("storage", { key: "calendar:alice:homeItems" }));
    await flushUi();
    const activeDay = first.host.querySelector(`[data-date="${today}"] button`);
    expect(activeDay.title).toContain("会议资料");
    localStorage.removeItem("calendar:alice:homeItems");
    activeDay.click();
    expect(navigate).toHaveBeenCalledWith("calendar", { query: {view:"month",date:today} });

    first.host.querySelector(".work-config-btn").click();
    await flushUi();
    const workBackdrop = document.body.querySelector(".work-schedule-backdrop");
    expect(workBackdrop).not.toBeNull();
    expect(first.host.querySelector(".work-schedule-backdrop")).toBeNull();
    expect(document.body.querySelector(".work-sheet-grabber")).not.toBeNull();

    const workEndInput = workBackdrop.querySelector('input[name="workEnd"]');
    workEndInput.value = "17:30";
    workEndInput.dispatchEvent(new Event("input"));
    await flushUi();

    apiMocks.failNextWorkSave = true;
    workBackdrop.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushUi();
    expect(workBackdrop.querySelector(".work-preferences-status.has-error")?.textContent).toContain("工时同步失败");

    // 点击重新同步后再次修改并成功保存
    workBackdrop.querySelector(".work-preferences-status button").click();
    await flushUi();
    const resyncedWorkEndInput = workBackdrop.querySelector('input[name="workEnd"]');
    resyncedWorkEndInput.value = "17:30";
    resyncedWorkEndInput.dispatchEvent(new Event("input"));
    await flushUi();

    workBackdrop.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushUi();
    expect(document.body.querySelector(".work-schedule-backdrop")).toBeNull();
    expect(document.body.style.overflow).toBe("");

    // 模拟页面刷新（销毁并重建 ClockHome），验证配置从接口/缓存恢复
    first.app.unmount();
    first.host.remove();
    mountedApps.pop();

    const refreshed = await mountClockHome();
    refreshed.host.querySelector(".work-config-btn").click();
    await flushUi();
    expect(document.body.querySelector('.work-schedule-backdrop input[name="workEnd"]')?.value).toBe("17:30");
    document.body.querySelector(".work-schedule-backdrop .quick-dialog-close")?.click();
    await flushUi();
    expect(refreshed.host.querySelector(`[data-date="${today}"] button`).textContent).toContain("公司休假");
  });
});
