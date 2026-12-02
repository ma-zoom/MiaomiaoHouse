export const DOC_CATEGORY_STAGES = [
  { value: "analysis", label: "分析中" },
  { value: "pending_development", label: "待开发" },
  { value: "development", label: "开发中" },
  { value: "pending_testing", label: "待提测" },
  { value: "testing", label: "测试中" },
  { value: "pending_release", label: "待上线" },
  { value: "released", label: "已上线" },
  { value: "custom", label: "自定义" }
];

export const DOC_CUSTOM_LABEL_MAX_LENGTH = 32;
export const customCategoryLabel = (value) => value?.stage === "custom" && typeof value.custom_label === "string" ? value.custom_label.trim() : null;

export const categoryMetaKey = (value) => JSON.stringify([
  value.schedule_date, value.parent_category || "默认", value.category || "常规"
]);

export const categoryStageHasProgress = (stage) => stage === "analysis" || stage === "development";

export function categoryStageText(meta) {
  if (meta?.stage === "custom") return customCategoryLabel(meta) || "";
  const label = DOC_CATEGORY_STAGES.find((stage) => stage.value === meta?.stage)?.label;
  if (!label) return "";
  return categoryStageHasProgress(meta.stage) ? `${label}：${meta.development_progress ?? 0}%` : label;
}

export function categoryMetaDateLabel(date) {
  return Number(date?.slice(0, 4)) >= 5000 ? `周报 ${Number(date.slice(0, 4)) - 5000}${date.slice(4)}` : date;
}

export function validCategoryState(value) {
  return (value.stage === null || DOC_CATEGORY_STAGES.some((stage) => stage.value === value.stage))
    && (value.development_progress === null || (Number.isInteger(value.development_progress)
      && value.development_progress >= 0 && value.development_progress <= 100))
    // Existing analysis labels and recovered drafts may not have a percentage yet.
    && (value.stage !== "development" || value.development_progress !== null)
    && (value.stage !== null || value.development_progress === null)
    && (value.stage === "custom"
      ? !!customCategoryLabel(value) && [...customCategoryLabel(value)].length <= DOC_CUSTOM_LABEL_MAX_LENGTH && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value.custom_label)
      : value.custom_label == null);
}

export function categoryTitle(category, meta) {
  const status = categoryStageText(meta);
  return status ? `${category} [${status}]` : category;
}

// Direct rows have separate visual units in the editor; export one common-category heading.
export function attachCategoryMeta(groups, metas) {
  const byKey = new Map(metas.map((meta) => [categoryMetaKey(meta), meta]));
  return groups.map((day) => ({ ...day, parentCategories: day.parentCategories.map((parent) => {
    const categories = [];
    let common;
    for (const category of parent.categories) {
      const meta = byKey.get(categoryMetaKey({ schedule_date: day.date, parent_category: parent.name, category: category.name }));
      if (category.name === "常规" && meta?.stage && common) { common.blocks.push(...category.blocks); continue; }
      const item = { ...category, meta, blocks: [...category.blocks] };
      if (category.name === "常规" && meta?.stage) common = item;
      categories.push(item);
    }
    return { ...parent, categories };
  }) }));
}
