import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const shouldOpenBrowser = process.env.MA_AUTO_LOGIN !== "1";

export default defineConfig({
  plugins: [vue()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // 合并各路由实际使用的 Lucide 图标，避免为每个共用图标单独发请求。
          if (id.includes("/@lucide/vue/dist/esm/icons/")) return "app-icons";
        }
      }
    }
  },
  optimizeDeps: {
    exclude: ["prettier-plugin-java"]
  },
  server: {
    port: 8787,
    strictPort: true,
    open: shouldOpenBrowser ? "http://127.0.0.1:8787/" : false,
    proxy: {
      "/api": {
        target: "http://localhost:8889",
        changeOrigin: true,
        xfwd: true
      }
    }
  },
  preview: {
    port: 8787,
    strictPort: true
  }
});
