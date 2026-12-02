// Named categories keep their position; direct rows are independent visual units.
export function getBlockEdgeOrder(parentCategory, blockId, edge) {
  if (!parentCategory || !["top", "bottom"].includes(edge)) return null;
  const categories = parentCategory.categories.map((category) => ({
    ...category,
    blocks: [...category.blocks].sort((a, b) => a.sequence - b.sequence)
  }));
  const categoryIndex = categories.findIndex((category) => category.blocks.some((block) => block.id === blockId));
  if (categoryIndex === -1) return null;
  const category = categories[categoryIndex];
  const direct = category.name === "常规";
  const list = direct ? categories : category.blocks;
  const index = direct ? categoryIndex : list.findIndex((block) => block.id === blockId);
  const target = edge === "top" ? 0 : list.length - 1;
  if (index === target) return null;
  const [item] = list.splice(index, 1);
  list.splice(target, 0, item);
  return categories;
}
