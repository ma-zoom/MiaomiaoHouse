import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  plugins: [vue()],
  test: {
    environment: "jsdom",
    include: ["frontend/tests/routerMigration.integration.test.js"],
    setupFiles: ["frontend/tests/routerTestSetup.js"],
    maxWorkers: 1
  }
});
