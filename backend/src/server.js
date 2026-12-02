import { createApp } from "./app.js";
import { CONFIG } from "./config.js";
import { closePool, ensureDatabaseReady } from "./db.js";

try {
  await ensureDatabaseReady();
  const app = createApp();
  app.listen(CONFIG.port, () => {
    console.log(`API server listening on http://localhost:${CONFIG.port}`);
  });
} catch (error) {
  console.error("数据库初始化失败，服务未启动:", error);
  await closePool().catch(() => {});
  process.exitCode = 1;
}
