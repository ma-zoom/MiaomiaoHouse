// 只调整待办自身的滚动容器，避免 iOS scrollIntoView 再次平移整个页面。
export function ensureInlineTodoVisible(input, root, viewport) {
  if (!input || !root?.contains(input) || Math.abs((viewport?.scale ?? 1) - 1) > .05) return;
  const viewportTop = Math.max(0, viewport?.offsetTop || 0);
  const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
  const containers = [];
  for (let node = input.parentElement; node && node !== root; node = node.parentElement) {
    if (node.matches(".todo-mobile, .task-list-scroll")) containers.push(node);
  }
  const form = input.closest(".task-list-create-row");
  const composer = input.closest(".task-list-composer");
  // 先在内层找回编辑行，再让外层把编辑行移入真正可视区域。
  // 内层不先按屏幕裁切计算，避免它和外层反复互相补偿滚动位置。
  for (const [index, container] of containers.entries()) {
    const bounds = container.getBoundingClientRect();
    const isOuter = index === containers.length - 1;
    const top = Math.max(isOuter ? viewportTop : -Infinity, bounds.top + container.clientTop);
    const bottom = Math.min(isOuter ? viewportBottom : Infinity, bounds.top + container.clientTop + container.clientHeight);
    const available = bottom - top;
    if (available <= 0) continue;
    // 底栏包含输入行下方的安全留白；一起移入视口，避免点击保存时浏览器再次补滚。
    const region = composer || form;
    const target = region && region.getBoundingClientRect().height <= available - 16 ? region : input;
    const rect = target.getBoundingClientRect();
    const margin = Math.max(0, Math.min(8, (available - rect.height) / 2));
    if (rect.bottom > bottom - margin) container.scrollTop += rect.bottom - bottom + margin;
    else if (rect.top < top + margin) container.scrollTop += rect.top - top - margin;
  }
}
