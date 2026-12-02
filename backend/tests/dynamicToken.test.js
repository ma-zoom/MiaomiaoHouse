import { describe, expect, it } from "vitest";
import {
  generateDynamicToken,
  getAcceptedDynamicTokens,
  getChineseWeekNumber,
  isDynamicTokenValid
} from "../src/dynamicToken.js";

describe("dynamic token algorithm", () => {
  it("maps Monday to 1 and Sunday to 7", () => {
    expect(getChineseWeekNumber(new Date(2026, 5, 8, 12, 0))).toBe(1);
    expect(getChineseWeekNumber(new Date(2026, 5, 14, 12, 0))).toBe(7);
  });

  it("generates a four-digit token from two simple sums", () => {
    const date = new Date(2026, 5, 9, 10, 52);

    expect(generateDynamicToken(date)).toBe("4164");
  });

  it("keeps each token part to two digits", () => {
    const date = new Date(2099, 11, 31, 1, 2);

    expect(generateDynamicToken(date)).toBe("4207");
  });

  it("accepts tokens inside the plus/minus one minute tolerance", () => {
    const now = new Date(2026, 5, 9, 10, 52);
    const previous = generateDynamicToken(new Date(2026, 5, 9, 10, 51));
    const next = generateDynamicToken(new Date(2026, 5, 9, 10, 53));

    expect(getAcceptedDynamicTokens(now)).toContain(previous);
    expect(getAcceptedDynamicTokens(now)).toContain(next);
    expect(isDynamicTokenValid(previous, now)).toBe(true);
    expect(isDynamicTokenValid(next, now)).toBe(true);
  });

  it("rejects malformed and stale tokens", () => {
    const now = new Date(2026, 5, 9, 10, 52);
    const stale = generateDynamicToken(new Date(2026, 5, 9, 10, 48));

    expect(isDynamicTokenValid("abc1", now)).toBe(false);
    expect(isDynamicTokenValid("12345", now)).toBe(false);
    expect(isDynamicTokenValid(stale, now)).toBe(false);
  });
});
