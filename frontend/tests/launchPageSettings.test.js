// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, ref } from "vue";
import LaunchPageSettings from "../src/components/LaunchPageSettings.vue";

const mocks = vi.hoisted(() => ({
  getLaunchPreferences: vi.fn(),
  saveLaunchPreferences: vi.fn(),
  showAppToast: vi.fn()
}));

vi.mock("../src/api/client.js", () => ({
  getLaunchPreferences: mocks.getLaunchPreferences,
  saveLaunchPreferences: mocks.saveLaunchPreferences
}));

vi.mock("../src/utils/appToast.js", () => ({
  showAppToast: mocks.showAppToast
}));

const mounted = [];

async function flush() {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
  }
}

function mountSettings({ canAccess = () => true, sessionToken = "tok-1" } = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const saved = vi.fn();
  const token = ref(sessionToken);
  const app = createApp(LaunchPageSettings, {
    sessionToken: token.value,
    canAccess,
    onSaved: saved
  });
  app.mount(host);
  mounted.push({ app, host });
  return { host, saved };
}

describe("LaunchPageSettings", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    mocks.getLaunchPreferences.mockReset().mockResolvedValue({
      preferences: { mobileStartPage: "personal-todo" }
    });
    mocks.saveLaunchPreferences.mockReset().mockImplementation(async (_token, preferences) => ({
      preferences
    }));
    mocks.showAppToast.mockReset();
  });

  afterEach(() => {
    while (mounted.length) {
      const { app, host } = mounted.pop();
      app.unmount();
      host.remove();
    }
    document.body.innerHTML = "";
  });

  it("renders 日常记账 option, saves selection, shows toast, and restores on reopen", async () => {
    let savedPage = "personal-todo";
    mocks.getLaunchPreferences.mockImplementation(async () => ({
      preferences: { mobileStartPage: savedPage }
    }));
    mocks.saveLaunchPreferences.mockImplementation(async (_token, preferences) => {
      savedPage = preferences.mobileStartPage;
      return { preferences };
    });

    const { host, saved } = mountSettings();
    const trigger = host.querySelector(".launch-settings-entry");
    expect(trigger).not.toBeNull();

    trigger.click();
    await flush();

    const dialog = document.body.querySelector("dialog.launch-settings-dialog");
    expect(dialog).not.toBeNull();
    expect(dialog.open).toBe(true);

    const options = [...dialog.querySelectorAll(".launch-option")];
    expect(options.map((el) => el.querySelector("strong")?.textContent)).toEqual([
      "主页",
      "天气预报",
      "个人待办",
      "日常记账"
    ]);

    const accountingRadio = dialog.querySelector('input[type="radio"][value="accounting"]');
    expect(accountingRadio).not.toBeNull();
    expect(accountingRadio.disabled).toBe(false);

    accountingRadio.checked = true;
    accountingRadio.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();

    const saveBtn = dialog.querySelector(".launch-save");
    expect(saveBtn.disabled).toBe(false);
    dialog.querySelector("form.launch-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    await flush();

    expect(mocks.saveLaunchPreferences).toHaveBeenCalledWith("tok-1", { mobileStartPage: "accounting" });
    expect(saved).toHaveBeenCalledOnce();
    expect(dialog.open).toBe(false);
    expect(mocks.showAppToast).toHaveBeenCalledWith(
      "默认页面已保存，下次从手机入口打开时生效。",
      "success"
    );

    trigger.click();
    await flush();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('input[type="radio"][value="accounting"]').checked).toBe(true);
    expect(dialog.querySelector(".launch-option.chosen strong")?.textContent).toBe("日常记账");
  });

  it("disables 日常记账 and blocks saving it when user lacks accounting permission", async () => {
    mocks.getLaunchPreferences.mockResolvedValue({
      preferences: { mobileStartPage: "accounting" }
    });

    const { host } = mountSettings({
      canAccess: (key) => key !== "accounting"
    });
    host.querySelector(".launch-settings-entry").click();
    await flush();

    const dialog = document.body.querySelector("dialog.launch-settings-dialog");
    const accountingRadio = dialog.querySelector('input[type="radio"][value="accounting"]');
    const accountingOption = accountingRadio.closest(".launch-option");
    expect(accountingRadio.disabled).toBe(true);
    expect(accountingOption.classList.contains("unavailable")).toBe(true);
    expect(accountingOption.textContent).toContain("当前账号未开通此页面");
    expect(dialog.querySelector(".launch-save").disabled).toBe(true);

    const homeRadio = dialog.querySelector('input[type="radio"][value="home"]');
    homeRadio.checked = true;
    homeRadio.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(dialog.querySelector(".launch-save").disabled).toBe(false);
  });

  it("keeps dialog open and allows reload on save failure, and closes on cancel", async () => {
    mocks.saveLaunchPreferences.mockRejectedValueOnce(new Error("保存失败，请稍后重试"));
    const { host } = mountSettings();
    host.querySelector(".launch-settings-entry").click();
    await flush();

    const dialog = document.body.querySelector("dialog.launch-settings-dialog");
    const accountingRadio = dialog.querySelector('input[type="radio"][value="accounting"]');
    accountingRadio.checked = true;
    accountingRadio.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();

    dialog.querySelector("form.launch-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    await flush();

    expect(dialog.open).toBe(true);
    expect(dialog.querySelector(".launch-error")?.textContent).toContain("保存失败，请稍后重试");
    expect(dialog.querySelector(".launch-save").disabled).toBe(true);

    dialog.querySelector(".launch-error button").click();
    await flush();
    expect(dialog.querySelector(".launch-error")).toBeNull();

    dialog.querySelector(".launch-cancel").click();
    await flush();
    expect(dialog.open).toBe(false);
  });
});
