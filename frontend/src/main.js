import { createApp } from "vue";
import App from "./App.vue";
import "./style.css";
import { initializeTheme } from "./theme.js";
import { router } from "./router/index.js";

initializeTheme();
createApp(App).use(router).mount("#app");

// PWA：仅在构建产物（build / preview）注册 Service Worker，开发模式跳过以免缓存干扰热更新。
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
  });
}
