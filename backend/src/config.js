import dotenv from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: resolve(__dirname, "../.env") });

function readInt(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) ? value : fallback;
}

const DEFAULT_FRONTEND_ORIGINS = [
  "http://localhost:8787",
  "http://10.221.42.31:8787",
  "http://127.0.0.1:8787",
  "http://[::1]:8787"
];

function readList(name, fallback) {
  const values = String(process.env[name] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  return values.length > 0 ? values : fallback;
}

function trimTrailingSlash(value) {
  return String(value || "").replace(/\/+$/, "");
}

const frontendOrigins = readList("FRONTEND_ORIGIN", DEFAULT_FRONTEND_ORIGINS);

// 只使用已配置的独立 API Host，避免缺少配置时把凭据发送到旧公共域名。
const weatherHost = trimTrailingSlash(process.env.QWEATHER_HOST?.trim()).replace(/^https:\/\//i, "");
const dedicatedWeatherHost = /^[a-z0-9.-]+\.qweatherapi\.com$/i.test(weatherHost) ? weatherHost : "";

export const CONFIG = {
  port: readInt("PORT", 8889),
  frontendOrigin: frontendOrigins[0],
  frontendOrigins,
  sessionIdleMinutes: readInt("SESSION_IDLE_MINUTES", 10),
  qweatherKey: process.env.QWEATHER_KEY || "", // 和风天气 API Key
  qweatherHost: dedicatedWeatherHost,
  amapKey: process.env.AMAP_KEY || "", // 高德 Web 服务 API Key
  aiChat: {
    maxMessageChars: readInt("AI_CHAT_MAX_MESSAGE_CHARS", 12000),
    maxContextMessages: readInt("AI_CHAT_MAX_CONTEXT_MESSAGES", 40),
    maxOutputTokens: readInt("AI_CHAT_MAX_OUTPUT_TOKENS", 4096),
    webSearchResultCount: readInt("AI_CHAT_WEB_SEARCH_RESULT_COUNT", 5),
    requestTimeoutMs: readInt("AI_CHAT_REQUEST_TIMEOUT_MS", 180000),
    defaultProvider: process.env.AI_CHAT_DEFAULT_PROVIDER || "deepseek",
    providers: {
      deepseek: {
        key: "deepseek",
        label: "DeepSeek",
        apiKey: process.env.DEEPSEEK_API_KEY || "",
        baseUrl: trimTrailingSlash(process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"),
        models: readList("DEEPSEEK_MODELS", ["deepseek-v4-flash", "deepseek-v4-pro"]),
        defaultModel: process.env.DEEPSEEK_DEFAULT_MODEL || "deepseek-v4-flash",
        webSearchModels: readList("DEEPSEEK_WEB_SEARCH_MODELS", ["deepseek-v4-flash"])
      },
      zhipu: {
        key: "zhipu",
        label: "智谱 GLM",
        apiKey: process.env.ZHIPU_API_KEY || "",
        baseUrl: trimTrailingSlash(process.env.ZHIPU_BASE_URL || "https://open.bigmodel.cn/api/paas/v4"),
        models: readList("ZHIPU_MODELS", ["glm-5.2", "glm-4.7-flash"]),
        defaultModel: process.env.ZHIPU_DEFAULT_MODEL || "glm-5.2",
        webSearchModels: readList("ZHIPU_WEB_SEARCH_MODELS", ["glm-5.3-flash", "glm-5.2", "glm-4.7-flash"]),
        webSearchEngine: process.env.ZHIPU_WEB_SEARCH_ENGINE || "search_std"
      }
    }
  },
  loginSecurity: {
    maxAttempts: readInt("LOGIN_MAX_ATTEMPTS", 5),
    windowMinutes: readInt("LOGIN_WINDOW_MINUTES", 10),
    lockMinutes: readInt("LOGIN_LOCK_MINUTES", 10)
  },
  trustProxy: process.env.TRUST_PROXY || "loopback",
  desktopAppsEnabled: String(process.env.NODE_ENV || "").toLowerCase() === "development",
  codexQuotaEnabled: String(process.env.NODE_ENV || "").toLowerCase() === "development",
  db: {
    host: process.env.DB_HOST || "localhost",
    port: readInt("DB_PORT", 3306),
    database: process.env.DB_NAME || "ma_light_app",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: true,
    timezone: "local"
  }
};
