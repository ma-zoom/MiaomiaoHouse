// 统一的触觉反馈封装：基于 navigator.vibrate，不支持的浏览器静默跳过。
const canVibrate = typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

export function vibrate(pattern) {
  if (canVibrate) navigator.vibrate(pattern);
}

// 常用语义震动：轻反馈（合并/配对/单行消除）、动作确认（插旗）、胜利、失败。
export function vibrateLight() {
  vibrate(15);
}

export function vibrateAction() {
  vibrate(30);
}

export function vibrateWin() {
  vibrate([30, 40, 30]);
}

export function vibrateLose() {
  vibrate(200);
}
