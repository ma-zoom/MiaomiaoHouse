import test from "node:test";
import assert from "node:assert/strict";
import { clearAppToasts, dismissAppToast, runAppToastAction, showAppToast, useAppToasts } from "../src/utils/appToast.js";

test("login feedback has a separate placement while other messages remain global", () => {
  clearAppToasts();
  try {
    showAppToast("其他页面提示", { key: "other", duration: 0 });
    showAppToast("登录失败", { key: "login-feedback", type: "error", placement: "login" });
    const { toasts } = useAppToasts();
    assert.equal(toasts.find(toast => toast.key === "other").placement, "global");
    assert.equal(toasts.find(toast => toast.key === "login-feedback").placement, "login");
    dismissAppToast("login-feedback");
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].key, "other");
  } finally {
    clearAppToasts();
  }
});

test("mobile placement stays global and resets when the same message returns to its default", () => {
  clearAppToasts();
  try {
    const { toasts } = useAppToasts();
    const id = showAppToast("正在定位", { key: "weather-location", mobilePosition: "bottom", duration: 0 });
    assert.equal(toasts[0].placement, "global");
    assert.equal(toasts[0].mobilePosition, "bottom");
    showAppToast("定位结束", { key: "weather-location", duration: 0 });
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].id, id);
    assert.equal(toasts[0].mobilePosition, undefined);
  } finally {
    clearAppToasts();
  }
});

test("updating a keyed toast updates its placement without creating a duplicate", () => {
  clearAppToasts();
  try {
    const firstId = showAppToast("旧提示", { key: "login-feedback", duration: 0 });
    const nextId = showAppToast("新提示", { key: "login-feedback", duration: 0, placement: "login" });
    const { toasts } = useAppToasts();
    assert.equal(firstId, nextId);
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].placement, "login");
    assert.equal(toasts[0].message, "新提示");
    showAppToast("恢复全局", { key: "login-feedback", duration: 0 });
    assert.equal(toasts[0].placement, "global");
  } finally {
    clearAppToasts();
  }
});

test("a retry that cannot start keeps the original error and action available", async () => {
  clearAppToasts();
  try {
    const { toasts } = useAppToasts();
    const id = showAppToast("查询失败", { type: "error", actionLabel: "重试", onAction: async () => false });
    await runAppToastAction(toasts[0]);
    assert.equal(toasts[0].id, id);
    assert.equal(toasts[0].actionLabel, "重试");
  } finally {
    clearAppToasts();
  }
});

test("an action only dismisses the toast revision that was clicked", async () => {
  clearAppToasts();
  try {
    const { toasts } = useAppToasts();
    const key = "weather-location";
    showAppToast("正在定位", {
      key, duration: 0,
      onAction: async () => {
        await Promise.resolve();
        showAppToast("已取消定位", { key, duration: 0 });
      }
    });
    await runAppToastAction(toasts[0]);
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].message, "已取消定位");

    showAppToast("查看帮助", { key, duration: 0, onAction() {} });
    await runAppToastAction(toasts[0]);
    assert.equal(toasts.length, 0);
  } finally {
    clearAppToasts();
  }
});
