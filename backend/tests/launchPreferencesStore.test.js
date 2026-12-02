import { describe, it, expect } from "vitest";
import { MySqlLaunchPreferencesStore, MemoryLaunchPreferencesStore } from "../src/launchPreferencesStore.js";
describe("launch preferences storage", () => {
  it("persists independently in SQL across store instances", async () => {
    const rows = new Map();
    const pool = { async execute(sql, params) {
      if (sql.startsWith("SELECT")) return [[...(rows.has(params.userId) ? [{ mobile_start_page: rows.get(params.userId) }] : [])]];
      rows.set(params.userId, params.page); return [{ affectedRows: 1 }];
    } };
    const first = new MySqlLaunchPreferencesStore(pool);
    await first.save(1, { mobileStartPage: "home" });
    await first.save(2, { mobileStartPage: "weather" });
    const second = new MySqlLaunchPreferencesStore(pool);
    expect(await second.get(1)).toEqual({ mobileStartPage: "home" });
    expect(await second.get(2)).toEqual({ mobileStartPage: "weather" });
    expect(await second.get(3)).toEqual({ mobileStartPage: "personal-todo" });
  });
  it("does not share mutable settings between accounts", async () => {
    const store = new MemoryLaunchPreferencesStore();
    await store.save(1, { mobileStartPage: "home" });
    (await store.get(1)).mobileStartPage = "weather";
    expect(await store.get(1)).toEqual({ mobileStartPage: "home" });
    expect(await store.get(2)).toEqual({ mobileStartPage: "personal-todo" });
  });
});
