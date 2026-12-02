import { createRouter, createWebHistory } from "vue-router";
import { createPageRoutes } from "./routes.js";

// 会话由 App 恢复；未登录时不挂载 AppShell，完整目标 URL 保留到登录后鉴权。
export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: createPageRoutes()
});
