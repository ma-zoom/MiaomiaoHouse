import { describe, expect, it, vi } from "vitest";
import { MemoryTodoPreferencesStore, MySqlTodoPreferencesStore } from "../src/todoPreferencesStore.js";
import { ensureTodoQuadrantNullable, normalizeTodoInput } from "../src/personalTodoStore.js";
import { normalizeTodoPreferences } from "../../shared/todoPreferences.mjs";

describe("todo preferences and unclassified compatibility", () => {
  it("isolates accounts and does not expose mutable store values", async () => {
    const store = new MemoryTodoPreferencesStore();
    await store.save(1, normalizeTodoPreferences({ mode: "simple", quadrantLayout: "list" }));
    (await store.get(1)).mode = "quadrant";
    expect(await store.get(1)).toEqual({ mode: "simple", quadrantLayout: "list" });
    expect(await store.get(2)).toBeNull();
  });

  it("binds the authenticated account in SQL reads and writes", async () => {
    const execute = vi.fn(async sql => sql.startsWith("SELECT") ? [[{ mode: "simple", quadrant_layout: "list" }]] : [{}]);
    const store = new MySqlTodoPreferencesStore({ execute });
    expect(await store.get(8)).toEqual({ mode: "simple", quadrantLayout: "list" });
    await store.save(8, { mode: "quadrant", quadrantLayout: "grid" });
    expect(execute.mock.calls[0][1]).toEqual({ userId: 8 });
    expect(execute.mock.calls[1][1]).toEqual({ userId: 8, mode: "quadrant", layout: "grid" });
  });

  it("changes only a non-nullable legacy classification column", async () => {
    const query = vi.fn().mockResolvedValueOnce([[{ Null: "NO" }]]).mockResolvedValueOnce([{}]).mockResolvedValueOnce([[{ Null: "YES" }]]);
    await ensureTodoQuadrantNullable({ query });
    await ensureTodoQuadrantNullable({ query });
    expect(query.mock.calls.filter(([sql]) => sql.startsWith("ALTER TABLE"))).toHaveLength(1);
  });

  it("defaults new and cleared quadrants to 3, leaving existing assignments alone on partial updates", () => {
    const base = { todo_date: "2026-11-16", content: "普通任务" };
    expect(normalizeTodoInput(base).quadrant).toBe(3);
    expect(normalizeTodoInput({ ...base, quadrant: null }).quadrant).toBe(3);
    expect(normalizeTodoInput({ completed: true }, { ...base, quadrant: null }).quadrant).toBeNull();
    const current = normalizeTodoInput({ ...base, quadrant: 4 });
    expect(normalizeTodoInput({ content: "编辑内容" }, current).quadrant).toBe(4);
    expect(normalizeTodoInput({ quadrant: undefined }, current).quadrant).toBe(4);
    expect(normalizeTodoInput({ quadrant: null }, current).quadrant).toBe(3);
    for (const quadrant of [0, 5, "bad"]) {
      expect(() => normalizeTodoInput({ ...base, quadrant })).toThrow("Invalid quadrant");
    }
  });
});
