// 仅决定一次启动的默认页面；不干预应用内导航、历史返回或通知深链接。
export function resolveLaunchPage({ location, navigator, mobileStartPage, canAccess = () => false } = {}) {
  if (location?.pathname !== "/" || location.search || location.hash) return null;
  const mobile = navigator?.userAgentData?.mobile === true
    || /Android|iPhone|iPad|iPod/i.test(navigator?.userAgent || "")
    || (navigator?.platform === "MacIntel" && Number(navigator?.maxTouchPoints) > 1);
  if (!mobile) return null;
  const page = ["home", "weather", "personal-todo"].includes(mobileStartPage) ? mobileStartPage : "personal-todo";
  return canAccess(page) ? page : canAccess("home") ? "home" : null;
}
export function shouldOpenTodoOnLaunch({ location, navigator, matchMedia, canAccessTodo } = {}) {
  if (!canAccessTodo || location?.pathname !== "/" || location.search || location.hash) return false;
  const standalone = navigator?.standalone === true || matchMedia?.("(display-mode: standalone)")?.matches === true;
  if (!standalone) return false;
  const mobile = navigator?.userAgentData?.mobile === true
    || /Android|iPhone|iPad|iPod/i.test(navigator?.userAgent || "")
    // iPadOS 在桌面网站模式下使用 Mac 身份，触摸点用于区别真实 Mac。
    || (navigator?.platform === "MacIntel" && Number(navigator?.maxTouchPoints) > 1);
  return mobile;
}
