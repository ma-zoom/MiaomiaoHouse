import { onBeforeUnmount, onMounted, ref } from "vue";

// 使用布局坐标，不读取已放大的单元格位置，避免跟随时逐帧漂移。
export function calculateCalendarFisheye(cells, point, bounds) {
  let focusedDate = "";
  let nearest = Infinity;
  const transforms = {};
  for (const cell of cells) {
    const dx = cell.x + cell.width / 2 - point.x;
    const dy = cell.y + cell.height / 2 - point.y;
    const distance = Math.hypot(dx, dy);
    if (distance < nearest) { nearest = distance; focusedDate = cell.key; }
    const radius = Math.min(cell.width, cell.height) * 1.8;
    const intensity = distance < radius ? (1 + Math.cos(Math.PI * distance / radius)) / 2 : 0;
    const scale = 1 + 0.18 * intensity;
    const shiftRadius = radius * 1.65;
    const shift = distance > 1 && distance < shiftRadius ? 4.5 * Math.sin(Math.PI * distance / shiftRadius) : 0;
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    // 边缘日期向内让位，放大后仍留在日历范围内。
    const translateX = clamp(distance ? dx / distance * shift : 0, cell.width * (scale - 1) / 2 - cell.x, bounds.width - cell.x - cell.width * (scale + 1) / 2);
    const translateY = clamp((distance ? dy / distance * shift : 0) - 2 * intensity, cell.height * (scale - 1) / 2 - cell.y, bounds.height - cell.y - cell.height * (scale + 1) / 2);
    transforms[cell.key] = { scale, translateX, translateY, zIndex: Math.round(intensity * 10) + 2 };
  }
  return { focusedDate, transforms };
}

export function useCalendarFisheye(gridRef) {
  const active = ref(false);
  const focusedDate = ref("");
  let cells = [];
  let frame = 0;
  let observer;
  let pendingPoint = null;
  let current = {};
  let target = {};
  let returning = false;
  let lastTime = null;
  let gapX = 0, gapY = 0;

  const rest = () => ({ scale: 1, translateX: 0, translateY: 0 });

  function clearStyles() {
    for (const cell of cells) {
      cell.element.style.transform = "";
      cell.element.style.zIndex = "";
    }
  }

  function reset() {
    window.cancelAnimationFrame(frame);
    frame = 0;
    active.value = false;
    focusedDate.value = "";
    clearStyles();
    cells = [];
    pendingPoint = null;
    current = {};
    target = {};
    returning = false;
    lastTime = null;
  }

  function measure() {
    const grid = gridRef.value;
    if (!grid) return;
    const css = window.getComputedStyle(grid);
    gapX = parseFloat(css.columnGap) || 0;
    gapY = parseFloat(css.rowGap) || 0;
    cells = Array.from(grid.querySelectorAll(".calendar-day-motion[data-date]")).map(element => ({
      element,
      key: element.dataset.date,
      x: element.offsetLeft,
      y: element.offsetTop,
      width: element.offsetWidth,
      height: element.offsetHeight
    }));
  }

  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(animate);
  }

  function release() {
    pendingPoint = null;
    if (!active.value) return;
    focusedDate.value = "";
    returning = true;
    target = Object.fromEntries(cells.map(cell => [cell.key, rest()]));
    schedule();
  }

  function animate(time) {
    frame = 0;
    if (pendingPoint) {
      const grid = gridRef.value;
      if (!grid) { reset(); return; }
      if (!cells.length) measure();
      const rect = grid.getBoundingClientRect();
      const point = { x: pendingPoint.x - rect.left, y: pendingPoint.y - rect.top };
      pendingPoint = null;
      // 依据原始布局命中，覆盖日期之间的间隙，不依赖放大后的事件目标。
      const inside = point.x >= 0 && point.y >= 0 && point.x <= rect.width && point.y <= rect.height && cells.some(cell =>
        point.x >= cell.x - gapX / 2 && point.x <= cell.x + cell.width + gapX / 2 &&
        point.y >= cell.y - gapY / 2 && point.y <= cell.y + cell.height + gapY / 2
      );
      if (inside) {
        const result = calculateCalendarFisheye(cells, point, { width: grid.clientWidth, height: grid.clientHeight });
        focusedDate.value = result.focusedDate;
        active.value = true;
        returning = false;
        target = result.transforms;
      } else {
        release();
      }
    }
    if (!active.value) return;
    const elapsed = lastTime === null ? 1000 / 60 : Math.max(1, Math.min(32, time - lastTime));
    lastTime = time;
    const alpha = 1 - Math.exp(-elapsed / 50);
    let moving = false;
    for (const cell of cells) {
      const pose = current[cell.key] ||= rest();
      const destination = target[cell.key] || rest();
      for (const key of ["scale", "translateX", "translateY"]) {
        const delta = destination[key] - pose[key];
        const threshold = key === "scale" ? 0.0005 : 0.02;
        if (Math.abs(delta) <= threshold) pose[key] = destination[key];
        else { pose[key] += delta * alpha; moving = true; }
      }
      // 每帧仅写合成层属性，不让整个主页参与响应式重绘。
      const transform = `translate3d(${pose.translateX.toFixed(3)}px, ${pose.translateY.toFixed(3)}px, 0) scale(${pose.scale.toFixed(4)})`;
      if (cell.element.style.transform !== transform) cell.element.style.transform = transform;
      cell.element.style.zIndex = String(cell.key === focusedDate.value ? 25 : Math.round((pose.scale - 1) / 0.18 * 10) + 2);
    }
    if (moving) schedule();
    else if (returning) reset();
    else lastTime = null;
  }

  function update(clientX, clientY) {
    pendingPoint = { x: clientX, y: clientY };
    schedule();
  }

  function onPointerMove(event) {
    if (event.isPrimary === false) { reset(); return; }
    // 手指／笔仅在按住时跟随，鼠标移入即可预览。
    if (event.pointerType !== "mouse" && !event.buttons) return;
    update(event.clientX, event.clientY);
  }

  function onPointerDown(event) {
    if (event.button !== 0) return;
    measure();
    onPointerMove(event);
  }

  function onFocus(event) {
    const element = event.target.closest?.(".calendar-day-motion[data-date]");
    if (!element || !event.target.matches(":focus-visible")) return;
    measure();
    const cell = cells.find(item => item.key === element.dataset.date);
    if (!cell) return;
    const rect = gridRef.value.getBoundingClientRect();
    update(rect.left + cell.x + cell.width / 2, rect.top + cell.y + cell.height / 2);
  }

  onMounted(() => {
    window.addEventListener("blur", reset);
    observer = new ResizeObserver(reset);
    if (gridRef.value) observer.observe(gridRef.value);
  });
  onBeforeUnmount(() => {
    reset();
    window.removeEventListener("blur", reset);
    observer?.disconnect();
  });
  return { active, focusedDate, onPointerDown, onPointerMove, onFocus, release, reset };
}
