// 生成 PWA 图标：对角渐变圆角方块 + 白色粗体 M（与 favicon.svg 设计一致）。
// 用法：node scripts/generate-pwa-icons.mjs
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const outputDir = resolve(dirname(fileURLToPath(import.meta.url)), "../public/icons");

// 3b82f6 -> 10b981 对角渐变。
const GRADIENT_FROM = [59, 130, 246];
const GRADIENT_TO = [16, 185, 129];
const SUPERSAMPLE = 4; // 每像素 4x4 采样抗锯齿。

const targets = [
  { name: "icon-512.png", size: 512, rounded: true, glyph: { top: 0.26, bottom: 0.74, midY: 0.52, span: 0.19, stroke: 0.13 } },
  { name: "icon-192.png", size: 192, rounded: true, glyph: { top: 0.26, bottom: 0.74, midY: 0.52, span: 0.19, stroke: 0.13 } },
  // maskable：无圆角、不透明全幅，内容收缩到中心安全区。
  { name: "icon-maskable-512.png", size: 512, rounded: false, glyph: { top: 0.32, bottom: 0.68, midY: 0.52, span: 0.15, stroke: 0.11 } },
  // iOS 会自行加圆角，提供全幅不透明方形。
  { name: "apple-touch-icon.png", size: 180, rounded: false, glyph: { top: 0.26, bottom: 0.74, midY: 0.52, span: 0.19, stroke: 0.13 } }
];

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;  // bit depth
  header[9] = 6;  // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let row = 0; row < size; row += 1) {
    const rowOffset = row * (size * 4 + 1);
    raw[rowOffset] = 0; // filter: none
    pixels.copy(raw, rowOffset + 1, row * size * 4, (row + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 0
    ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared))
    : 0;
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  return Math.hypot(px - qx, py - qy);
}

function insideRoundedRect(px, py, size, radius) {
  const qx = Math.min(Math.max(px, radius), size - radius);
  const qy = Math.min(Math.max(py, radius), size - radius);
  return Math.hypot(px - qx, py - qy) <= radius;
}

function renderIcon({ size, rounded, glyph }) {
  const radius = rounded ? size * 0.22 : 0;
  const cx = size / 2;
  const strokeHalf = (glyph.stroke * size) / 2;
  const segments = [
    [cx - glyph.span * size, glyph.top * size, cx - glyph.span * size, glyph.bottom * size], // 左竖
    [cx + glyph.span * size, glyph.top * size, cx + glyph.span * size, glyph.bottom * size], // 右竖
    [cx - glyph.span * size, glyph.top * size, cx, glyph.midY * size],                        // V 左斜
    [cx, glyph.midY * size, cx + glyph.span * size, glyph.top * size]                         // V 右斜
  ];

  const pixels = Buffer.alloc(size * size * 4);
  const step = 1 / SUPERSAMPLE;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let coverage = 0;
      let glyphHits = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const px = x + (sx + 0.5) * step;
          const py = y + (sy + 0.5) * step;
          if (!insideRoundedRect(px, py, size, radius)) continue;
          coverage += 1;
          if (segments.some(([ax, ay, bx, by]) => distanceToSegment(px, py, ax, ay, bx, by) <= strokeHalf)) {
            glyphHits += 1;
          }
        }
      }
      const offset = (y * size + x) * 4;
      if (coverage === 0) {
        pixels[offset + 3] = 0;
        continue;
      }
      const coverageRatio = coverage / (SUPERSAMPLE * SUPERSAMPLE);
      const t = (x + y) / (2 * (size - 1));
      pixels[offset] = Math.round(GRADIENT_FROM[0] + (GRADIENT_TO[0] - GRADIENT_FROM[0]) * t);
      pixels[offset + 1] = Math.round(GRADIENT_FROM[1] + (GRADIENT_TO[1] - GRADIENT_FROM[1]) * t);
      pixels[offset + 2] = Math.round(GRADIENT_FROM[2] + (GRADIENT_TO[2] - GRADIENT_FROM[2]) * t);
      const glyphRatio = glyphHits / (SUPERSAMPLE * SUPERSAMPLE);
      if (glyphRatio > 0) {
        // 白色 M 与渐变按覆盖率混合。
        pixels[offset] = Math.round(255 * glyphRatio + pixels[offset] * (1 - glyphRatio));
        pixels[offset + 1] = Math.round(255 * glyphRatio + pixels[offset + 1] * (1 - glyphRatio));
        pixels[offset + 2] = Math.round(255 * glyphRatio + pixels[offset + 2] * (1 - glyphRatio));
      }
      pixels[offset + 3] = Math.round(255 * coverageRatio);
    }
  }
  return encodePng(size, pixels);
}

mkdirSync(outputDir, { recursive: true });
for (const target of targets) {
  const png = renderIcon(target);
  writeFileSync(resolve(outputDir, target.name), png);
  console.log(`generated ${target.name} (${png.length} bytes)`);
}
