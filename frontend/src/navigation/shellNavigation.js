import { PAGE_PATHS } from "./menuCatalog.js";

export function installShellNavigation(router, {
  canAccess,
  getFallbackKey,
  canLeave = () => true,
  beforeCommit = () => {},
  onCommitted = () => {},
  onError = (error) => console.error("页面导航失败:", error)
}) {
  let active = true;
  const approvedLeaves = new WeakSet();
  const removeAccessGuard = router.beforeEach(async (to, from) => {
    if (!active) return false;
    // 先确认离页，再做权限/规范路径重定向，取消原始 pop 时 Router 能恢复地址栏。
    // 同一重定向链共享原始目标，避免一次跳转重复弹出确认。
    const originalTarget = to.redirectedFrom || to;
    if (to.name !== from.name && canAccess(from.name) && !approvedLeaves.has(originalTarget)) {
      if (!await canLeave(from.name, to.name)) return false;
      if (!active) return false;
      approvedLeaves.add(originalTarget);
    }
    const key = to.name;
    if (!Object.hasOwn(PAGE_PATHS, key) || !canAccess(key)) {
      return { name: getFallbackKey(), replace: true };
    }
    if (to.path !== PAGE_PATHS[key]) {
      return { name: key, query: to.query, hash: to.hash, replace: true };
    }
  });
  const removeLeaveGuard = router.beforeResolve(async (to, from) => {
    if (!active) return false;
    if (!canAccess(to.name)) return { name: getFallbackKey(), replace: true };
    if (to.name === from.name) return;
    await beforeCommit(from.name, to.name);
    if (!active) return false;
    if (!canAccess(to.name)) return { name: getFallbackKey(), replace: true };
  });
  const removeAfterEach = router.afterEach((to, from, failure) => {
    if (active && !failure) onCommitted(to, from);
  });
  const removeErrorHandler = router.onError(onError);

  async function navigate(key, options = {}) {
    if (!active) return false;
    const nextKey = Object.hasOwn(PAGE_PATHS, key) && canAccess(key) ? key : getFallbackKey();
    const current = router.currentRoute.value;
    const preserve = current.name === nextKey && (options.preserveLocation || nextKey === "dev-guide");
    const target = {
      name: nextKey,
      query: options.query ?? (preserve ? current.query : {}),
      hash: options.hash ?? (preserve ? current.hash : "")
    };
    try {
      const failure = await router[options.replace ? "replace" : "push"](target);
      // 相同目标的重复导航无需产生副作用，调用方仍可使用已存在的目标页面。
      return !failure || router.currentRoute.value.fullPath === router.resolve(target).fullPath;
    } catch {
      // router.onError 已报告加载失败；保留原页面，避免事件处理器的未捕获拒绝。
      return false;
    }
  }

  async function revalidate() {
    const current = router.currentRoute.value;
    if (!canAccess(current.name) || current.path !== PAGE_PATHS[current.name]) {
      return navigate(current.name, { replace: true, preserveLocation: true });
    }
    return true;
  }

  return {
    navigate,
    revalidate,
    dispose() {
      active = false;
      removeAccessGuard();
      removeLeaveGuard();
      removeAfterEach();
      removeErrorHandler();
    }
  };
}
