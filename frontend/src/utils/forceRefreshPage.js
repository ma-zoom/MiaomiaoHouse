// 只清理本应用的离线外壳；登录数据和设备推送注册不属于刷新范围。
const APP_SHELL_CACHE_PREFIX = "ma-light-app-shell-";

async function checkServiceWorkerUpdate(pageUrl) {
  if (!("serviceWorker" in navigator)) return;
  let timeout;
  try {
    await Promise.race([
      (async () => {
        const registration = await navigator.serviceWorker.getRegistration(pageUrl);
        const worker = registration?.active || registration?.waiting || registration?.installing;
        if (worker && new URL(worker.scriptURL).pathname === "/sw.js") {
          await registration.update();
        }
      })(),
      new Promise((resolve) => { timeout = setTimeout(resolve, 3000); })
    ]);
  } catch {
    // 更新检查失败不妨碍通过新的导航地址获取前端；保留现有推送注册。
  } finally {
    clearTimeout(timeout);
  }
}

export async function forceRefreshCurrentPage() {
  if (navigator.onLine === false) {
    throw new Error("当前处于离线状态，请连接网络后再强制刷新。");
  }

  const url = new URL(window.location.href);
  url.searchParams.set("__ma_refresh", String(Date.now()));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    // 唯一地址避免命中旧 SW 的 Cache Storage；no-store 绕过浏览器 HTTP 缓存。
    const response = await fetch(url.href, {
      cache: "no-store",
      mode: "same-origin",
      credentials: "same-origin",
      redirect: "error",
      headers: { Accept: "text/html" },
      signal: controller.signal
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
      throw new Error("服务器暂时无法提供页面，请稍后重试。");
    }
    const html = await response.text();
    if (!/id\s*=\s*["']app["']/.test(html)) {
      throw new Error("服务器返回的页面不完整，请稍后重试。");
    }
  } catch (error) {
    if (controller.signal.aborted) throw new Error("获取最新页面超时，请检查网络后重试。");
    if (error instanceof TypeError) throw new Error("无法获取最新页面，请检查网络后重试。");
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  await checkServiceWorkerUpdate(url.href);
  if ("caches" in window) {
    try {
      const names = await window.caches.keys();
      await Promise.all(names.filter((name) => name.startsWith(APP_SHELL_CACHE_PREFIX))
        .map((name) => window.caches.delete(name)));
    } catch {
      throw new Error("页面缓存清理失败，请稍后重试。");
    }
  }
  // 使用新的导航地址获取最新 HTML，并沿用 Vite 带内容哈希的 JS/CSS 文件。
  window.location.replace(url.href);
}
