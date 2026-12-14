import { describe, it, expect } from "vitest";
import { MySqlLaunchPreferencesStore, MemoryLaunchPreferencesStore } from "../src/launchPreferencesStore.js";
import { normalizeLaunchPreferences } from "../../shared/launchPreferences.mjs";
describe("launch preferences storage", () => {
  it("validates supported mobile start pages including accounting", () => {
    for (const key of ["home", "weather", "personal-todo", "accounting"]) {
      expect(normalizeLaunchPreferences({ mobileStartPage: key })).toEqual({ mobileStartPage: key });
    }
    expect(() => normalizeLaunchPreferences({ mobileStartPage: "users" })).toThrow("日常记账");
  });
  it("persists independently in SQL across store instances", async () => {
    const rows = new Map();
    const pool = { async execute(sql, params) {
      if (sql.startsWith("SELECT")) return [[...(rows.has(params.userId) ? [{ mobile_start_page: rows.get(params.userId) }] : [])]];
      rows.set(params.userId, params.page); return [{ affectedRows: 1 }];
    } };
    const first = new MySqlLaunchPreferencesStore(pool);
    await first.save(1, { mobileStartPage: "home" });
    await first.save(2, { mobileStartPage: "accounting" });
    const second = new MySqlLaunchPreferencesStore(pool);
    expect(await second.get(1)).toEqual({ mobileStartPage: "home" });
    expect(await second.get(2)).toEqual({ mobileStartPage: "accounting" });
    expect(await second.get(3)).toEqual({ mobileStartPage: "personal-todo" });
  });
  it("does not share mutable settings between accounts", async () => {
    const store = new MemoryLaunchPreferencesStore();
    await store.save(1, { mobileStartPage: "accounting" });
    (await store.get(1)).mobileStartPage = "weather";
    expect(await store.get(1)).toEqual({ mobileStartPage: "accounting" });
    expect(await store.get(2)).toEqual({ mobileStartPage: "personal-todo" });
  });
});
