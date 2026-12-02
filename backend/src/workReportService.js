import { generateWorkReportContent } from "./workReportGeneration.js";
import crypto from "node:crypto";
import { categoryMetaKey } from "../../shared/docScheduleCategory.mjs";
import {
  chinaDate,
  recentReportRange,
  validReportDate,
  shiftReportDate,
  groupWorkReportSources,
  createRuleWorkReport,
  renderWorkReport,
} from "../../shared/workReport.mjs";
import {
  listArchivedReportSources,
  knownReportSourceIds,
} from "./workReportSources.js";

export const reportError = (message, status = 400, code = "invalid_report") =>
  Object.assign(new Error(message), { status, code });
const hash = (value) =>
  crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const safeMeta = (meta) =>
  meta
    ? {
        stage: meta.stage || null,
        development_progress:
          meta.development_progress == null
            ? null
            : Number(meta.development_progress),
        custom_label: meta.custom_label || null,
        revision: Number(meta.revision) || 0,
      }
    : null;

export function normalizeReportRange(input = {}, now = new Date()) {
  const reportDate = input.reportDate || chinaDate(now);
  if (!validReportDate(reportDate)) throw reportError("汇报日期不正确。");
  const range = {
    ...recentReportRange(reportDate),
    ...Object.fromEntries(
      ["startDate", "endDate"]
        .filter((key) => input[key])
        .map((key) => [key, input[key]]),
    ),
  };
  if (
    ![range.startDate, range.endDate].every(validReportDate) ||
    range.startDate > range.endDate ||
    range.endDate >= reportDate ||
    range.startDate < shiftReportDate(range.endDate, -30)
  )
    throw reportError(
      "请选择汇报日前、最多31天的完整日期范围。默认截至昨天的最近七天。",
    );
  return range;
}

export function createWorkReportService({
  blockStore,
  categoryStore,
  store,
  providerService,
  config,
  now = () => new Date(),
}) {
  const activeUsers = new Set();
  const requests = new Map();
  // Previews are temporary server-owned snapshots, never database drafts.
  const previews = new Map();
  function prunePreviews() {
    const cutoff = now().getTime() - 24 * 60 * 60 * 1000;
    for (const [key, value] of previews)
      if (value.at < cutoff) previews.delete(key);
  }
  async function find(userId, id) {
    prunePreviews();
    return (
      (await store.find(userId, id)) ||
      structuredClone(previews.get(`${userId}:${id}`)?.item || null)
    );
  }
  function preview(userId, input, id = crypto.randomUUID()) {
    prunePreviews();
    const key = `${userId}:${id}`;
    const existing = previews.get(key);
    if (existing) return structuredClone(existing.item);
    const time = now().toISOString();
    const item = {
      ...structuredClone(input),
      id,
      userId,
      status: "draft",
      saved: false,
      revision: 1,
      createdAt: time,
      updatedAt: time,
    };
    previews.set(key, { item, at: now().getTime() });
    const owned = [...previews.keys()].filter((value) =>
      value.startsWith(`${userId}:`),
    );
    for (const stale of owned.slice(0, Math.max(0, owned.length - 30)))
      previews.delete(stale);
    while (previews.size > 300) previews.delete(previews.keys().next().value);
    return structuredClone(item);
  }
  async function save(userId, id, input) {
    const original = await find(userId, id);
    if (!original) return { missing: true };
    if (original.saved !== false) return store.save(userId, id, input);
    if (original.revision !== input.revision)
      return { conflict: true, item: original };
    const item = await store.create(
      userId,
      { ...original, oral: input.oral, detail: input.detail, saved: true },
      id,
      { revision: original.revision + 1, status: input.status },
    );
    if (
      !item ||
      item.oral !== input.oral ||
      item.detail !== input.detail ||
      item.status !== input.status
    )
      return { conflict: true, item };
    previews.delete(`${userId}:${id}`);
    return { item };
  }
  async function remove(userId, options) {
    return { deletedCount: await store.remove(userId, options) };
  }
  async function sources(userId, input) {
    const range = normalizeReportRange(input, now());
    const [daily, metas, archived, weekly, weeklyMetas, knownIds] =
      await Promise.all([
        blockStore.list(userId, range.startDate, range.endDate, {
          recordType: "daily",
        }),
        categoryStore.list(userId, range.startDate, range.endDate),
        listArchivedReportSources(
          blockStore,
          userId,
          range.startDate,
          range.endDate,
        ),
        blockStore.list(userId, "2000-01-01", range.reportDate, {
          recordType: "weekly",
        }),
        categoryStore.list(userId, "5000-01-01", "9999-12-31"),
        knownReportSourceIds(blockStore, userId),
      ]);
    const values = new Map();
    const add = (block, meta, kind) => {
      if (!String(block.content || "").trim() || block.is_deleted) return;
      const date = kind === "candidate" ? null : block.schedule_date;
      const id = hash([block.id, date]).slice(0, 32);
      values.set(id, {
        id,
        blockId: block.id,
        date,
        parent: block.parent_category || "默认",
        category: block.category || "常规",
        content: String(block.content).trim(),
        blockType: block.block_type,
        completed: !!block.completed,
        meta: safeMeta(meta),
        kind,
        periodStart: kind === "candidate" ? block.period_start : null,
        stateRecordedAt: block.report_state_recorded_at || null,
        stateDate: block.report_state_recorded_at
          ? chinaDate(new Date(block.report_state_recorded_at))
          : null,
      });
    };
    for (const item of archived) add(item.block, item.meta, "archived");
    for (const block of daily)
      add(
        block,
        metas.find((meta) => categoryMetaKey(meta) === categoryMetaKey(block)),
        "daily",
      );
    const known = new Set(knownIds);
    // A weekly row with an archived daily date outside this range is not an unknown candidate.
    for (const block of weekly)
      if (!known.has(block.id))
        add(
          block,
          weeklyMetas.find(
            (meta) => categoryMetaKey(meta) === categoryMetaKey(block),
          ),
          "candidate",
        );
    const all = [...values.values()].sort(
      (a, b) =>
        (a.date || "9999").localeCompare(b.date || "9999") ||
        a.parent.localeCompare(b.parent) ||
        a.category.localeCompare(b.category) ||
        a.id.localeCompare(b.id),
    );
    if (all.length > 5000)
      throw reportError("可整理记录超过5000条，请缩小日期范围后再试。", 413);
    return {
      range,
      sources: all.filter((item) => item.kind !== "candidate"),
      candidates: all.filter((item) => item.kind === "candidate"),
      version: hash(all),
    };
  }

  async function prepare(userId, input) {
    const dateSelection = Object.hasOwn(input, "sourceDates");
    const requested = dateSelection ? input.sourceDates : input.sourceIds;
    if (!Array.isArray(requested))
      throw reportError(
        dateSelection ? "请选择日报日期。" : "请选择工作记录。",
      );
    if (dateSelection && Object.hasOwn(input, "sourceIds"))
      throw reportError("请按日期选择来源，不要同时提交明细编号。");
    const prepareKey = hash([
      input.reportDate,
      input.startDate,
      input.endDate,
      input.sourceVersion,
      dateSelection ? { dates: [...requested].sort() } : [...requested].sort(),
    ]);
    const existing = await find(userId, input.requestId);
    if (existing) {
      if (existing.prepareKey !== prepareKey)
        throw reportError("该请求编号已用于其他草稿，请重新读取。", 409);
      return existing;
    }
    const available = await sources(userId, input);
    if (input.sourceVersion !== available.version)
      throw reportError(
        "来源记录已变化，请重新读取后核对勾选。",
        409,
        "sources_changed",
      );
    if (
      !requested.length ||
      requested.length > (dateSelection ? 31 : 5000) ||
      new Set(requested).size !== requested.length
    )
      throw reportError(
        dateSelection
          ? "请至少选择一个有记录的日报日期。"
          : "请至少选择一条工作记录。",
      );
    if (
      dateSelection &&
      requested.some(
        (date) =>
          !validReportDate(date) ||
          date < available.range.startDate ||
          date > available.range.endDate,
      )
    )
      throw reportError("选定日期不在本次整理范围内，请重新选择。");
    const all = [...available.sources, ...available.candidates];
    const selected = dateSelection
      ? available.sources.filter((source) => requested.includes(source.date))
      : requested.map((id) => all.find((source) => source.id === id));
    if (
      dateSelection &&
      new Set(selected.map((source) => source.date)).size !== requested.length
    )
      throw reportError(
        "选定日期已没有日报记录，请重新读取。",
        409,
        "sources_changed",
      );
    if (selected.some((item) => !item))
      throw reportError(
        "选定的来源已不存在，请重新读取。",
        409,
        "sources_changed",
      );
    const sections = createRuleWorkReport(selected);
    const report = preview(
      userId,
      {
        range: available.range,
        sources: selected,
        ...(dateSelection ? { selectedDates: [...requested].sort() } : {}),
        sections,
        ...renderWorkReport(available.range, selected, sections),
        sourceVersion: available.version,
        snapshotAt: now().toISOString(),
        mode: "rules",
        promptVersion: "work-report-v1",
        prepareKey,
      },
      input.requestId,
    );
    if (!report || report.prepareKey !== prepareKey)
      throw reportError("请求编号已使用，请重新创建草稿。", 409);
    return report;
  }

  async function generate(userId, id, input, signal, onProgress, onPreview) {
    const original = await find(userId, id);
    if (!original) throw reportError("汇报草稿不存在。", 404);
    if (original.revision !== input.revision)
      throw reportError("草稿已在其他页面修改，请重新打开。", 409);
    providerService.assertModelAvailable(input.providerKey, input.modelKey);
    if (!["standard", "brief", "detailed"].includes(input.style || "standard"))
      throw reportError("汇报表达选项不正确。");
    const targetGroups = groupWorkReportSources(original.sources);
    if (
      input.groupKey &&
      !targetGroups.some((group) => group.key === input.groupKey)
    )
      throw reportError("选定项目不属于当前草稿。");
    const generationKey = JSON.stringify([
      "work-report-v6-preview",
      id,
      input.revision,
      input.providerKey,
      input.modelKey,
      input.style || "standard",
      input.groupKey || null,
    ]);
    const requestKey = `${userId}:${input.requestId}`;
    const cached = await find(userId, input.requestId);
    if (cached && cached.generationKey === generationKey) return cached;
    if (cached) throw reportError("该请求编号已使用，请重试。", 409);
    if (requests.has(requestKey))
      throw reportError("本次汇报正在生成，请等待完成。", 409);
    if (activeUsers.has(userId))
      throw reportError("已有汇报正在生成，请先停止或等待完成。", 409);
    activeUsers.add(userId);
    requests.set(requestKey, true);
    try {
      const content = await generateWorkReportContent({
        original,
        input,
        providerService,
        signal,
        onProgress,
        onPreview,
      });
      if (signal?.aborted)
        throw reportError(
          "已停止生成，原草稿已保留。",
          499,
          "generation_canceled",
        );
      return preview(
        userId,
        {
          ...original,
          ...content,
          mode: "ai",
          providerKey: input.providerKey,
          modelKey: input.modelKey,
          generatedAt: now().toISOString(),
          generationKey,
          promptVersion: "work-report-v6-preview",
        },
        input.requestId,
      );
    } finally {
      activeUsers.delete(userId);
      requests.delete(requestKey);
    }
  }
  return {
    sources,
    prepare,
    generate,
    find,
    preview,
    save,
    remove,
    store,
    defaultProvider: config?.defaultProvider,
    listModels: () => providerService.listModels(),
  };
}
