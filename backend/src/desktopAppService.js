import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const MAX_APPS_PER_USER = 20;
const MAX_ARGS = 8;
const ALLOWED_ICONS = new Set(["AppWindow", "Code2", "FileText", "FolderOpen", "Terminal"]);
const ALLOWED_ACCENTS = new Set(["teal", "sky", "violet", "indigo"]);

function createInputError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function normalizeText(value, label, maxLength, required = true) {
  const text = String(value ?? "").trim();
  if (required && !text) throw createInputError(`${label}不能为空。`);
  if (text.length > maxLength) throw createInputError(`${label}不能超过 ${maxLength} 个字符。`);
  return text;
}

function normalizeArgs(value) {
  if (value === undefined || value === null || value === "") return [];
  const args = Array.isArray(value) ? value : value;
  if (!Array.isArray(args) || args.length > MAX_ARGS) {
    throw createInputError(`启动参数必须是最多 ${MAX_ARGS} 项的数组。`);
  }
  return args.map((item) => {
    const arg = String(item ?? "");
    if (!arg || arg.length > 256 || /[\u0000\r\n]/.test(arg)) {
      throw createInputError("启动参数格式不合法。" );
    }
    return arg;
  });
}

async function normalizeApp(input, { requireExecutable = true } = {}) {
  const executable = normalizeText(input?.executable, "可执行文件路径", 1024, requireExecutable);
  if (!path.win32.isAbsolute(executable) || !/\.exe$/i.test(executable)) {
    throw createInputError("可执行文件必须是存在的 Windows 绝对 .exe 路径。" );
  }
  try {
    const stat = await fs.stat(executable);
    if (!stat.isFile()) throw new Error("not file");
  } catch {
    throw createInputError("可执行文件不存在或不可访问。" );
  }

  const icon = normalizeText(input?.icon || "AppWindow", "图标", 32);
  const accent = normalizeText(input?.accent || "teal", "强调色", 16);
  if (!ALLOWED_ICONS.has(icon) || !ALLOWED_ACCENTS.has(accent)) {
    throw createInputError("图标或强调色不在允许范围内。" );
  }

  const sortOrder = Number(input?.sortOrder ?? 0);
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
    throw createInputError("排序值不合法。" );
  }

  return {
    name: normalizeText(input?.name, "应用名称", 64),
    description: normalizeText(input?.description, "应用说明", 160, false),
    executable,
    args: normalizeArgs(input?.args),
    icon,
    accent,
    sortOrder
  };
}

function toClientApp(app) {
  return {
    id: app.id,
    name: app.name,
    description: app.description,
    executable: app.executable,
    args: app.args,
    icon: app.icon,
    accent: app.accent,
    available: true,
    sortOrder: app.sortOrder
  };
}

export function getLaunchArgs(app) {
  if (path.win32.basename(app.executable).toLowerCase() !== "explorer.exe") {
    return app.args;
  }

  // Explorer 对普通目录参数在部分启动方式下会回退到默认文档目录。
  // 单个绝对目录使用 /e, 明确要求打开该目录；其他原生开关（如 /select）保持原样。
  const args = app.args.map((arg) => (path.win32.isAbsolute(arg) ? path.win32.normalize(arg) : arg));
  if (args.length === 1 && path.win32.isAbsolute(args[0])) {
    return [`/e,${args[0]}`];
  }
  return args;
}

export function createDesktopAppService({ store, isEnabled, spawnProcess = spawn } = {}) {
  if (!store) throw new Error("desktop app store is required");

  function assertEnabled() {
    if (!isEnabled) {
      const error = new Error("常用应用仅在开发环境可用。" );
      error.status = 404;
      throw error;
    }
  }

  return {
    async list(userId) {
      assertEnabled();
      return (await store.list(userId)).map(toClientApp);
    },

    async create(userId, input) {
      assertEnabled();
      if (await store.count(userId) >= MAX_APPS_PER_USER) {
        throw createInputError(`每位用户最多配置 ${MAX_APPS_PER_USER} 个应用。`);
      }
      const app = await normalizeApp(input);
      return toClientApp(await store.create(userId, app));
    },

    async update(userId, id, input) {
      assertEnabled();
      const app = await normalizeApp(input);
      const saved = await store.update(userId, id, app);
      if (!saved) {
        const error = new Error("应用配置不存在。" );
        error.status = 404;
        throw error;
      }
      return toClientApp(saved);
    },

    async remove(userId, id) {
      assertEnabled();
      return store.remove(userId, id);
    },

    async launch(userId, id) {
      assertEnabled();
      const app = await store.getById(userId, id);
      if (!app) {
        const error = new Error("未找到允许启动的应用。" );
        error.status = 404;
        throw error;
      }
      try {
        const stat = await fs.stat(app.executable);
        if (!stat.isFile()) throw new Error("not file");
      } catch {
        const error = new Error(`${app.name} 的可执行文件已不存在。`);
        error.status = 409;
        throw error;
      }

      await new Promise((resolve, reject) => {
        let child;
        try {
          child = spawnProcess(app.executable, getLaunchArgs(app), {
            detached: true,
            shell: false,
            stdio: "ignore",
            windowsHide: false
          });
        } catch (cause) {
          reject(cause);
          return;
        }
        child.once("error", reject);
        child.once("spawn", () => {
          child.unref();
          resolve();
        });
      }).catch((cause) => {
        const error = new Error(`${app.name} 启动失败。`);
        error.status = 500;
        error.cause = cause;
        throw error;
      });
      return toClientApp(app);
    }
  };
}
