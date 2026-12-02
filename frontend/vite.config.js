import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const shouldOpenBrowser = process.env.MA_AUTO_LOGIN !== "1";

export default defineConfig({
  plugins: [vue()],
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
