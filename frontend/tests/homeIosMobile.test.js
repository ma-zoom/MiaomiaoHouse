import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, ref } from "vue";
import IosBottomSheet from "../src/components/IosBottomSheet.vue";
import ClockHome from "../src/components/ClockHome.vue";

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

  it("ClockHome 假期设置和工时设置脱离文档流且支持保存失败保留、成功与刷新恢复", async () => {
    window.visualViewport = createMockVisualViewport(844, 0);

    const mountClockHome = async () => {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const app = createApp(ClockHome, {
        sessionToken: "test-token",
        storageScope: "alice",
        canManageHolidays: true,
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

    // 1. 打开假期安排弹窗 -> 验证脱离 .clock-home 文档流挂载在 body
    first.host.querySelector(".holiday-schedule-button").click();
    await flushUi();
    const holidayBackdrop = document.body.querySelector(".ios-sheet-backdrop");
    expect(holidayBackdrop).not.toBeNull();
    expect(first.host.querySelector(".holiday-settings-sheet-inner")).toBeNull();
    expect(document.body.style.overflow).toBe("hidden");

    // 2. 切换至“公司调休与排班”选项卡并测试保存失败时保留错误提示与表单输入
    const tabs = document.body.querySelectorAll(".holiday-tab-item");
    expect(tabs.length).toBe(2);
    tabs[1].click();
    await flushUi();

    const dateInput = document.body.querySelector('.holiday-settings-form input[type="date"]');
    const nameInput = document.body.querySelector('.holiday-settings-form input[type="text"]');
    dateInput.value = "2026-12-31";
    dateInput.dispatchEvent(new Event("input"));
    nameInput.value = "年末调休";
    nameInput.dispatchEvent(new Event("input"));
    await flushUi();

    apiMocks.failNextHolidaySave = true;
    document.body.querySelector(".holiday-settings-form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushUi();
    expect(document.body.querySelector(".holiday-settings-error")?.textContent).toContain("假期配置网络异常");
    expect(nameInput.value).toBe("年末调休");

    // 3. 再次提交成功保存
    document.body.querySelector(".holiday-settings-form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushUi();
    expect(document.body.querySelector(".holiday-settings-error")).toBeNull();
    expect(document.body.querySelector(".holiday-settings-items")?.textContent).toContain("年末调休");

    // 关闭弹窗并验证恢复 body 滚动
    document.body.querySelector('.holiday-settings-sheet-inner [aria-label="关闭假期设置"]').click();
    await flushUi();
    expect(document.body.querySelector(".ios-sheet-backdrop")).toBeNull();
    expect(document.body.style.overflow).toBe("");

    // 4. 打开工时设置弹窗，验证在 body 中且保存失败保留值、保存成功后刷新恢复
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

    // 5. 模拟页面刷新（销毁并重建 ClockHome），验证配置从接口/缓存恢复
    first.app.unmount();
    first.host.remove();
    mountedApps.pop();

    const refreshed = await mountClockHome();
    refreshed.host.querySelector(".work-config-btn").click();
    await flushUi();
    expect(document.body.querySelector('.work-schedule-backdrop input[name="workEnd"]')?.value).toBe("17:30");
    document.body.querySelector(".work-schedule-backdrop .quick-dialog-close")?.click();
    await flushUi();
    refreshed.host.querySelector(".holiday-schedule-button").click();
    await flushUi();
    document.body.querySelectorAll(".holiday-tab-item")[1].click();
    await flushUi();
    expect(document.body.querySelector(".holiday-settings-items")?.textContent).toContain("年末调休");
  });
});
