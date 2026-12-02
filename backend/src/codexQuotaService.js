import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const DEFAULT_MAX_FILES = 40;
const DEFAULT_TAIL_BYTES = 2 * 1024 * 1024;
const STALE_AFTER_MS = 30 * 60 * 1000;

function emptyQuota() {
  return {
    five_hour_remaining: null,
    seven_day_remaining: null,
    updated_at: null,
    stale: false
  };
}

function remainingPercent(usedPercent) {
  const used = Number(usedPercent);
  if (!Number.isFinite(used)) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round(100 - used)));
}

function findRateLimitWindows(rateLimits) {
  const windows = new Map();
  const pending = [rateLimits];
  const visited = new Set();

  while (pending.length > 0 && visited.size < 100) {
    const current = pending.pop();
    if (!current || typeof current !== "object" || visited.has(current)) {
      continue;
    }
    visited.add(current);

    const windowMinutes = Number(current.window_minutes);
    if (windowMinutes === 300 || windowMinutes === 10080) {
      const remaining = remainingPercent(current.used_percent);
      if (remaining !== null) {
        windows.set(windowMinutes, remaining);
      }
    }

    const children = Array.isArray(current) ? current : Object.values(current);
    for (const child of children) {
      if (child && typeof child === "object") {
        pending.push(child);
      }
    }
  }

  return windows;
}

export function parseQuotaEvent(line) {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return null;
  }

  if (event?.payload?.type !== "token_count") {
    return null;
  }

  const timestampMs = Date.parse(event.timestamp);
  if (!Number.isFinite(timestampMs)) {
    return null;
  }

  const windows = findRateLimitWindows(event.payload.rate_limits);
  if (windows.size === 0) {
    return null;
  }

  return {
    timestampMs,
    fiveHourRemaining: windows.get(300) ?? null,
    sevenDayRemaining: windows.get(10080) ?? null
  };
}

async function collectJsonlFiles(rootDir) {
  const files = [];
  const pending = [rootDir];

  while (pending.length > 0) {
    const directory = pending.pop();
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        pending.push(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".jsonl")) {
        try {
          const stat = await fs.stat(fullPath);
          files.push({ path: fullPath, size: stat.size, mtimeMs: stat.mtimeMs });
        } catch {
          // 文件可能在扫描过程中被删除或锁定，直接忽略。
        }
      }
    }
  }

  return files;
}

async function readTailLines(file, tailBytes) {
  const length = Math.min(file.size, tailBytes);
  if (length <= 0) {
    return [];
  }

  const start = Math.max(0, file.size - length);
  let handle;
  try {
    handle = await fs.open(file.path, "r");
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, start);
    let text = buffer.subarray(0, bytesRead).toString("utf8");

    if (start > 0) {
      const firstNewline = text.indexOf("\n");
      if (firstNewline < 0) {
        return [];
      }
      text = text.slice(firstNewline + 1);
    }

    return text.split(/\r?\n/).filter(Boolean);
  } catch {
    return [];
  } finally {
    await handle?.close().catch(() => {});
  }
}

export function createCodexQuotaService({
  isEnabled = false,
  sessionsDir = path.join(os.homedir(), ".codex", "sessions"),
  maxFiles = DEFAULT_MAX_FILES,
  tailBytes = DEFAULT_TAIL_BYTES,
  now = () => new Date()
} = {}) {
  function assertEnabled() {
    if (!isEnabled) {
      const error = new Error("Codex 剩余额度仅在开发环境可用。");
      error.status = 404;
      throw error;
    }
  }

  return {
    async getQuota() {
      assertEnabled();

      const files = (await collectJsonlFiles(sessionsDir))
        .sort((left, right) => right.mtimeMs - left.mtimeMs)
        .slice(0, Math.max(1, maxFiles));

      let latest = null;
      for (const file of files) {
        const lines = await readTailLines(file, Math.max(1024, tailBytes));
        for (const line of lines) {
          const event = parseQuotaEvent(line);
          if (event && (!latest || event.timestampMs > latest.timestampMs)) {
            latest = event;
          }
        }
      }

      if (!latest) {
        return emptyQuota();
      }

      const updatedAt = new Date(latest.timestampMs);
      const ageMs = now().getTime() - updatedAt.getTime();
      return {
        five_hour_remaining: latest.fiveHourRemaining,
        seven_day_remaining: latest.sevenDayRemaining,
        updated_at: updatedAt.toISOString(),
        stale: ageMs > STALE_AFTER_MS
      };
    }
  };
}

