import { describe, expect, it } from "vitest";
import { compactFan } from "./foodCardLayout.js";

describe("今日吃什么的窄屏牌阵", () => {
  it.each([
    [274, 390, 125, 190],
    [336, 535, 125, 190],
    [506, 186, 125, 190],
    [286, 360, 90, 140]
  ])("在 %d × %d 的舞台内完整展示 1 至 25 张牌", (width, height, cardWidth, cardHeight) => {
    for (let count = 1; count <= 25; count++) {
      const cards = compactFan(width, height, count, cardWidth, cardHeight);
      expect(cards).toHaveLength(count);
      for (const { x, y, angle, scale } of cards) {
        const rotation = Math.abs(angle) * Math.PI / 180;
        const halfWidth = (cardWidth * Math.cos(rotation) + cardHeight * Math.sin(rotation)) * scale / 2;
        const halfHeight = (cardHeight * Math.cos(rotation) + cardWidth * Math.sin(rotation)) * scale / 2;
        expect(Math.abs(x) + halfWidth).toBeLessThanOrEqual(width / 2);
        expect(Math.abs(y) + halfHeight).toBeLessThanOrEqual(height / 2);
      }
      expect(new Set(cards.map(({ x, y }) => [x, y].join(","))).size).toBe(count);
    }
  });

  it("尚未量到舞台或食谱为空时不计算牌阵", () => {
    expect(compactFan(0, 450, 16, 125, 190)).toBeNull();
    expect(compactFan(300, 450, 0, 125, 190)).toBeNull();
  });
});
