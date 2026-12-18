// 空间足够时沿用单排扇形。窄屏按可见牌面宽度分排，保留每张牌可点的边缘。
export function compactFan(width, height, count, cardWidth, cardHeight) {
  if (!width || !height || !count) return null;
  const maxRows = Math.max(1, Math.floor(height / 102));
  const columns = Math.max(2, Math.floor((width - 72) / 27) + 1);
  const rows = Math.min(maxRows, Math.ceil(count / columns));
  const rowHeight = Math.min(height / rows, cardHeight + 28);
  // 外侧牌会旋转，预留旋转后的边缘和扇形弧线的高度。
  const maxAngle = 9;
  const arc = 10;
  const tiltMargin = Math.sin(maxAngle * Math.PI / 180);
  const scale = Math.min(1, rowHeight / (cardHeight + cardWidth * tiltMargin + arc), width / (cardWidth * 1.8));
  const halfWidth = (width - scale * (cardWidth + cardHeight * tiltMargin)) / 2;
  const step = Math.min(cardWidth * 0.65, 2 * halfWidth / Math.max(1, Math.ceil(count / rows) - 1));

  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index * rows / count);
    const first = Math.ceil(row * count / rows);
    const last = Math.ceil((row + 1) * count / rows) - 1;
    const offset = index - (first + last) / 2;
    const tilt = offset / Math.max(1, (last - first) / 2);
    return {
      x: offset * step,
      y: (row - (rows - 1) / 2) * rowHeight + (Math.abs(tilt) - 0.5) * arc * scale,
      angle: tilt * maxAngle,
      scale
    };
  });
}
