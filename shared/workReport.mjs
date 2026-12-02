import { categoryStageText } from "./docScheduleCategory.mjs";

export function chinaDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function shiftReportDate(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function validReportDate(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= "2000-01-01" &&
    value < "5000-01-01" &&
    value !== "2099-12-31" &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function recentReportRange(reportDate = chinaDate()) {
  return {
    reportDate,
    startDate: shiftReportDate(reportDate, -7),
    endDate: shiftReportDate(reportDate, -1),
  };
}
export const reportGroupKey = (source) =>
  JSON.stringify([source.parent, source.category]);
export const workReportSourceState = (source) =>
  source.blockType === "todo"
    ? source.completed
      ? "completed"
      : "ongoing"
    : "notes";

export function groupWorkReportSources(sources) {
  const groups = new Map();
  for (const source of sources) {
    const key = reportGroupKey(source);
    if (!groups.has(key))
      groups.set(key, {
        key,
        parent: source.parent,
        category: source.category,
        sources: [],
        meta: null,
        metaDate: "",
      });
    const group = groups.get(key);
    group.sources.push(source);
    // An explicitly cleared tag is still a value, unlike missing metadata.
    const stateDate = source.stateDate || source.date;
    if (
      source.meta &&
      ((stateDate && stateDate >= group.metaDate) ||
        (!stateDate && !group.meta))
    ) {
      group.meta = source.meta;
      group.metaDate = stateDate || "";
    }
  }
  return [...groups.values()].map((group) => ({
    ...group,
    stageText: categoryStageText(group.meta),
  }));
}

export function createRuleWorkReport(sources) {
  return groupWorkReportSources(sources).map((group) => ({
    key: group.key,
    items: group.sources.map((source) => ({
      text: source.content,
      sourceIds: [source.id],
    })),
  }));
}

export function briefWorkReportProjects(sources, sections, supplied) {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const candidates = Array.isArray(supplied)
    ? supplied
    : sections.flatMap((section) =>
        (section.briefItems || section.items || []).map((item) => ({
          ...item,
          parent: byId.get(item.sourceIds?.[0])?.parent,
          priority: 2,
        })),
      );
  const result = [],
    seen = new Set();
  let length = 0;
  for (const item of [...candidates].sort(
    (a, b) => (b.priority || 2) - (a.priority || 2),
  )) {
    if (
      !item ||
      typeof item.text !== "string" ||
      !item.text.trim() ||
      !Array.isArray(item.sourceIds)
    )
      continue;
    const refs = item.sourceIds.map((id) => byId.get(id)).filter(Boolean);
    if (
      !refs.length ||
      refs.some((source) => source.parent !== item.parent) ||
      (!item.pending && refs.length !== item.sourceIds.length)
    )
      continue;
    const sourceBucket = refs.every(
      (source) => source.blockType === "todo" && source.completed,
    )
      ? "completed"
      : refs.every((source) => source.blockType === "todo" && !source.completed)
        ? "ongoing"
        : "notes";
    const key = JSON.stringify([
      item.parent,
      item.text.trim(),
      [...new Set(item.sourceIds)].sort(),
    ]);
    const bucket = item.pending ? "notes" : sourceBucket;
    if ((!item.pending && seen.has(key)) || length + item.text.length > 500)
      continue;
    result.push({ ...item, text: item.text.trim(), bucket });
    if (!item.pending) seen.add(key);
    length += item.text.length;
    if (result.length === 5) break;
  }
  return result;
}

// Status/progress always come from trusted source data; the short briefing may
// omit routine work while the detailed report continues to cover every source.
export function renderWorkReport(range, sources, sections, briefProjects) {
  const sourceMap = new Map(sources.map((source) => [source.id, source]));
  const groups = groupWorkReportSources(sources);
  const detail = [
    "工作进展汇报",
    `范围：${range.startDate}—${range.endDate}`,
    "",
  ];
  for (const group of groups) {
    const section = sections.find((item) => item.key === group.key);
    if (!section) continue;
    const title = `${group.parent} / ${group.category}${group.stageText ? `【${group.stageText}】` : ""}`;
    detail.push(title);
    const buckets = { completed: [], ongoing: [], notes: [] };
    for (const item of section.items || []) {
      const refs = (item.sourceIds || [])
        .map((id) => sourceMap.get(id))
        .filter(Boolean);
      const bucket =
        !item.pending &&
        refs.length &&
        refs.every((source) => source.blockType === "todo" && source.completed)
          ? "completed"
          : !item.pending &&
              refs.length &&
              refs.every(
                (source) => source.blockType === "todo" && !source.completed,
              )
            ? "ongoing"
            : "notes";
      if (item.text) buckets[bucket].push(item.text);
    }
    for (const [key, label] of [
      ["completed", "已完成"],
      ["ongoing", "持续推进"],
      ["notes", "工作记录"],
    ]) {
      if (buckets[key].length)
        detail.push(
          `${label}：`,
          ...buckets[key].map((text, index) => `${index + 1}. ${text}`),
        );
    }
    detail.push("");
  }
  const highlights = briefWorkReportProjects(sources, sections, briefProjects);
  const projects = [...new Set(highlights.map((item) => item.parent))];
  const oral = [
    "早会工作汇报",
    `范围：${range.startDate}—${range.endDate}`,
    "",
  ];
  projects.forEach((parent, index) => {
    const items = highlights.filter((item) => item.parent === parent);
    oral.push(`${["一", "二", "三", "四", "五"][index]}、${parent}`);
    for (const item of items)
      oral.push(
        `${{ completed: "已完成", ongoing: "持续推进", notes: "重点进展" }[item.bucket]}：${item.text}`,
      );
    const ids = new Set(items.flatMap((item) => item.sourceIds));
    const stages = groups
      .filter(
        (group) =>
          group.parent === parent &&
          group.stageText &&
          group.sources.some((source) => ids.has(source.id)),
      )
      .slice(0, 2)
      .map((group) => `${group.category}【${group.stageText}】`);
    if (stages.length) oral.push(`进度：${stages.join("；")}`);
    oral.push("");
  });
  if (!highlights.length) oral.push("具体事项见书面详版。");
  return { oral: oral.join("\n").trim(), detail: detail.join("\n").trim() };
}
