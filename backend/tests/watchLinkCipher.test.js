import { expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashToken } from "../src/sessionService.js";
import { createWatchLinkCipher } from "../src/watchLinkCipher.js";
import { MemoryWatchTodoStore, MySqlWatchTodoStore, WATCH_TODO_TABLE_SQL } from "../src/watchTodoStore.js";

function makeLink() {
  const token = randomBytes(32).toString("base64url");
  const link = { userId: 7, workspaceId: 9, expiresAt: Date.now() + 60000, allowComplete: true, hash: hashToken(token) };
  return { token, link };
}

it("reopens links across restarts using the same file and never creates a missing key on read", () => {
  const dir = mkdtempSync(join(tmpdir(), "watch-key-"));
  const keyFile = join(dir, "test.key");
  const options = { keyFile, secret: "" };
  const { link, token } = makeLink();
  try {
    link.ciphertext = createWatchLinkCipher(options).seal(link, token);
    expect(readFileSync(keyFile)).toHaveLength(32);
    expect(createWatchLinkCipher(options).open(link)).toBe(token);
    unlinkSync(keyFile);
    expect(() => createWatchLinkCipher(options).open(link)).toThrow();
    expect(existsSync(keyFile)).toBe(false);
  } finally {
    if (existsSync(keyFile)) unlinkSync(keyFile);
    rmdirSync(dir);
  }
});

it("supports a shared key and binds ciphertext to the account, workspace, expiry and token hash", () => {
  const { link, token } = makeLink();
  const key = randomBytes(32);
  const cipher = createWatchLinkCipher({ secret: key.toString("base64") });
  link.ciphertext = cipher.seal(link, token);
  expect(cipher.seal(link, token)).not.toEqual(link.ciphertext);
  const other = createWatchLinkCipher({ secret: key.toString("base64url") });
  expect(other.open({ ...link, allowComplete: false })).toBe(token);
  for (const patch of [{ userId: 8 }, { workspaceId: 10 }, { expiresAt: link.expiresAt + 1 },
    { hash: hashToken("different") }, { ciphertext: link.ciphertext.subarray(1) }]) {
    expect(() => other.open({ ...link, ...patch })).toThrow();
  }
  expect(() => createWatchLinkCipher({ secret: randomBytes(32).toString("base64") }).open(link)).toThrow();
  expect(() => createWatchLinkCipher({ secret: "invalid" }).seal(link, token)).toThrow();
});

it("cannot backfill a newer link, overwrite a first write or revive a revoked link", async () => {
  const store = new MemoryWatchTodoStore();
  const { link } = makeLink();
  const replacement = makeLink().link;
  await store.issue(link);
  await store.issue(replacement);
  const data = randomBytes(72);
  await store.backfill(link, data);
  expect(await store.get(link.userId)).toEqual(replacement);
  await store.backfill(replacement, data);
  await store.backfill(replacement, randomBytes(72));
  expect((await store.get(link.userId)).ciphertext).toEqual(data);
  await store.revoke(link.userId);
  await store.backfill(replacement, data);
  expect(await store.get(link.userId)).toBeUndefined();
});

it("keeps the SQL schema consistent and only backfills a matching unexpired record", async () => {
  const sql = readFileSync(new URL("../../database/init.sql", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  expect(sql).toContain(WATCH_TODO_TABLE_SQL.trim() + ";");
  const { link, token } = makeLink();
  link.includePickups = true;
  link.ciphertext = createWatchLinkCipher({secret: ""}).seal(link, token);
  const execute = vi.fn();
  const store = new MySqlWatchTodoStore({ execute });
  await store.issue(link);
  expect(execute).toHaveBeenCalledWith(expect.stringContaining("token_ciphertext = :ciphertext"), link);
  execute.mockResolvedValueOnce([[{
    user_id: "7", workspace_id: "9", token_hash: link.hash, token_ciphertext: link.ciphertext,
    allow_complete: 1, include_pickups: 1, expires_at_ms: String(link.expiresAt)
  }]]);
  expect(await store.get(7)).toEqual(link);
  await store.backfill(link, link.ciphertext);
  const [query, params] = execute.mock.lastCall;
  expect(query).toMatch(/WHERE user_id = \? AND workspace_id = \? AND token_hash = \? AND expires_at_ms > \?\s+AND token_ciphertext IS NULL/);
  expect(params).toEqual([link.ciphertext, 7, 9, link.hash, expect.any(Number)]);
});
