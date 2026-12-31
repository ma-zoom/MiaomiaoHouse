import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { MySqlPickupCodeStore, MemoryPickupCodeStore, PICKUP_CODE_TABLE_SQL, pickupSnapshot } from "../src/pickupCodeStore.js";
import { WATCH_TODO_TABLE_SQL } from "../src/watchTodoStore.js";

afterEach(() => vi.useRealTimers());

it("uses the startup schema for new installs including Watch consent", () => {
  const sql = readFileSync(new URL("../../database/init.sql", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  for (const table of [PICKUP_CODE_TABLE_SQL, WATCH_TODO_TABLE_SQL]) expect(sql).toContain(table.trim() + ";");
});

it("checks membership before batch writes and rolls back on failure", async () => {
  const db = {
    beginTransaction: vi.fn(), execute: vi.fn(), query: vi.fn(),
    commit: vi.fn(), rollback: vi.fn(), release: vi.fn()
  };
  const store = new MySqlPickupCodeStore({ getConnection: async () => db });
  const batch = { type: "import", requestId: "f".repeat(32), items: [{ code: "0012", name: "猫粮" }, { code: "A-03", name: "" }] };
  db.execute.mockResolvedValueOnce([[]]);
  await expect(store.write(7, 9, batch)).rejects.toMatchObject({ status: 403 });
  expect(db.query).not.toHaveBeenCalled();
  db.execute.mockResolvedValueOnce([[{ user_id: 9 }]]).mockResolvedValueOnce([[]]);
  db.query.mockRejectedValueOnce(new Error("retry"));
  await expect(store.write(7, 9, batch)).rejects.toThrow("retry");
  expect(db.query.mock.lastCall[1]).toEqual([[[7, 9, batch.requestId, 0, "0012", "猫粮"], [7, 9, batch.requestId, 1, "A-03", ""]]]);
  expect(db.rollback).toHaveBeenCalledTimes(2);
  db.execute.mockResolvedValueOnce([[{ user_id: 9 }]]).mockResolvedValueOnce([[]]);
  await store.write(7, 9, batch);
  expect(db.commit).toHaveBeenCalledTimes(1);
  expect(db.release).toHaveBeenCalledTimes(3);
});

it("keeps picked codes in place until Beijing midnight, including after retries and undo", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-31T15:59:00Z"));
  const store = new MemoryPickupCodeStore();
  const read = () => pickupSnapshot(store, 1);
  const write = action => store.write(1, 2, action);
  await write({ type: "import", requestId: "a", items: ["0001", "0002", "0003"].map(code => ({ code, name: "" })) });
  const done = { type: "complete", id: "1", revision: 1 };
  await write(done);
  await write({ ...done, id: "2" });
  await write({ type: "reopen", id: "2", revision: 2 });
  expect((await read()).refreshAfter).toBe(60000);
  vi.advanceTimersByTime(59999);
  await write(done);
  expect((await read()).items.map(x => x.done)).toEqual([true, false, false]);
  vi.advanceTimersByTime(1);
  await expect(write(done)).rejects.toMatchObject({ status: 404 });
  expect((await read()).items.map(x => x.code)).toEqual(["0002", "0003"]);
  vi.advanceTimersByTime(7 * 86400000);
  expect((await read()).items).toHaveLength(2);
});
