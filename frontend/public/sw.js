// Ma's妙妙屋 Service Worker：离线应用外壳缓存。
// 策略：页面导航 network-first（离线回退到缓存首页）；静态资源 stale-while-revalidate；/api 永不拦截（游戏进度/登录态始终直连服务器）。
// 只有缓存结构不兼容时才改版本。正常升级保留旧标签页和离线外壳。
const CACHE_NAME = "ma-light-app-shell-v2";
const SHELL_URL = "/";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.add(new Request(SHELL_URL, { cache: "reload" })))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith("ma-light-app-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function safeNotificationUrl(value) {
  try {
    const url = new URL(value || "/personal-todo", self.location.origin);
    if (url.origin === self.location.origin && url.pathname === "/personal-todo") return url.href;
  } catch { /* 损坏的载荷回到待办首页。 */ }
  return new URL("/personal-todo", self.location.origin).href;
}

self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch { /* 每条 Push 均有用户可见通知。 */ }
  event.waitUntil(self.registration.showNotification(String(payload.title || "待办提醒").slice(0, 120), {
    body: String(payload.body || "你有一条新的待办提醒，请打开查看。").slice(0, 500),
    icon: "/icons/icon-192.png",
    tag: String(payload.tag || "ma-todo-reminder").slice(0, 100),
    data: { url: safeNotificationUrl(payload.url) }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = safeNotificationUrl(event.notification.data?.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      // 导航让现有登录/菜单鉴权照常执行，过期会话登录后保留通知目标。
      let navigated;
      try {
        navigated = await client.navigate(url);
      } catch { continue; }
      if (!navigated) continue;
      // 导航已完成。即使浏览器拒绝前台聚焦，也不再跳转其他标签页或重复开窗。
      try { await navigated.focus(); } catch { /* 保留已打开的目标页。 */ }
      return;
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  // 显式刷新和入口探测不参与静态文件的缓存优先策略。
  if (request.cache === "no-store" || request.cache === "reload" ||
      ["/", "/index.html", "/sw.js"].includes(url.pathname)) return;
  event.respondWith(staleWhileRevalidate(request));
});

async function networkFirstNavigation(request) {
  let response;
  try {
    // 绕过浏览器对旧 HTML 的新鲜度估算，回退版本时同样重新获取入口。
    response = await fetch(request, { cache: "reload" });
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const cached = (await cache.match(SHELL_URL)) || (await cache.match(request));
    if (cached) return cached;
    return new Response("当前离线，且尚未缓存应用页面。", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }

  if (response.ok && !response.redirected && response.headers.get("Content-Type")?.includes("text/html")) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(SHELL_URL, response.clone());
    } catch {
      // 即使离线存储写满，也应直接返回联网取得的新页面。
    }
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const networkUpdate = fetch(request)
    .then((response) => {
      if (response.ok && !response.headers.get("Content-Type")?.includes("text/html")) {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  const fresh = await networkUpdate;
  if (fresh) return fresh;
  return new Response("离线资源不可用", {
    status: 504,
    headers: { "Content-Type": "text/plain; charset=utf-8" }
  });
}
