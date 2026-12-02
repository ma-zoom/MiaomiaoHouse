import test from "node:test";
import assert from "node:assert/strict";
import { createCategoryMetaController } from "./docScheduleCategoryMeta.js";
import { attachCategoryMeta, categoryMetaKey, categoryStageText } from "../../../shared/docScheduleCategory.mjs";
import { createMonthlyArchive, groupMonthlyDailyReports } from "./monthlyDailyReport.js";

const key = { schedule_date: "2026-11-16", parent_category: "项目/A", category: "发布<B>" };
const value = { ...key, stage: "development", development_progress: 60 };
function memoryStorage() {
  const data = new Map();
  return { get length() { return data.size; }, key: (i) => [...data.keys()][i], getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
}
const controller = (storage, save, scope = "alice") => createCategoryMetaController({ scope, storage: () => storage, save });

test("category drafts survive failure and refresh and retire only after the exact fields are saved", async () => {
  const storage = memoryStorage();
  const first = controller(storage, async () => { throw new Error("offline"); });
  await assert.rejects(first.submit(value), /offline/);
  const second = controller(storage, async (input) => ({ item: { ...input, revision: 1 } }));
  assert.equal(second.get(key).development_progress, 60);
  assert.equal(second.list().length, 1);
  assert.equal(controller(storage, async () => {}, "bob").list().length, 0);
  await second.flush();
  assert.equal(second.list().length, 0);
  assert.equal(storage.length, 0);
  assert.equal(second.get(key).revision, 1);
});

test("conflicts preserve the local draft and require explicit replacement or adopting remote", async () => {
  const storage = memoryStorage();
  let current = { ...value, stage: "testing", revision: 2 };
  const manager = controller(storage, async (input) => {
    if (input.expected_revision !== current.revision) throw Object.assign(new Error("conflict"), { status: 409, data: { current } });
    current = { ...input, revision: current.revision + 1 }; return { item: current };
  });
  manager.remember([{ ...value, revision: 1 }]);
  await assert.rejects(manager.submit(value), /conflict/);
  await assert.rejects(manager.flush(), /conflict/);
  assert.equal(manager.get(key).stage, "development");
  await manager.submit(value, { replace: true });
  assert.equal(manager.get(key).revision, 3);
  assert.equal(manager.list().length, 0);
  // A second conflict can instead be discarded without overwriting the remote value.
  current = { ...current, stage: "released", revision: 4 };
  await assert.rejects(manager.submit(value), /conflict/);
  manager.discard(categoryMetaKey(key));
  assert.equal(manager.get(key).stage, "released");
});

test("a slow save is shared by retries instead of producing competing writes", async () => {
  let complete;
  let count = 0;
  const manager = controller(memoryStorage(), () => { count++; return new Promise((resolve) => { complete = resolve; }); });
  const first = manager.submit(value);
  const second = manager.submit(value);
  assert.equal(manager.busy(key), true);
  complete({ item: { ...value, revision: 1 } });
  await Promise.all([first, second]);
  assert.equal(count, 1);
  assert.equal(manager.list().length, 0);
});

test("a metadata refresh does not overwrite the pending local label", async () => {
  const manager = controller(memoryStorage(), async () => { throw new Error("offline"); });
  await assert.rejects(manager.submit(value));
  manager.remember([{ ...value, stage: "analysis", development_progress: null, revision: 2 }]);
  assert.equal(manager.get(key).stage, "development");
  manager.discard(categoryMetaKey(key));
  assert.equal(manager.get(key).stage, "analysis");
});

test("a response from a read started before the save cannot erase its acknowledged label", async () => {
  const manager = controller(memoryStorage(), async (input) => ({ item: { ...input, revision: 1 } }));
  const watermark = manager.watermark();
  await manager.submit(value);
  manager.remember([], undefined, undefined, watermark);
  assert.equal(manager.get(key).development_progress, 60);
  manager.remember([{ ...value, stage: "analysis", revision: 0 }], undefined, undefined, watermark);
  assert.equal(manager.get(key).stage, "development");
});

test("one page acknowledging its save does not delete a second page's newer local draft", async () => {
  const storage = memoryStorage();
  let acknowledge;
  const first = controller(storage, () => new Promise((resolve) => { acknowledge = resolve; }));
  const saving = first.submit(value);
  const second = controller(storage, async () => { throw new Error("offline"); });
  await assert.rejects(second.submit({ ...value, development_progress: 80 }));
  acknowledge({ item: { ...value, revision: 1 } });
  await saving;
  const reloaded = controller(storage, async () => {});
  assert.equal(reloaded.get(key).development_progress, 80);
});

test("an unexpected save acknowledgement keeps the draft for recovery", async () => {
  const manager = controller(memoryStorage(), async () => ({ item: { ...value, development_progress: 0, revision: 1 } }));
  await assert.rejects(manager.submit(value), /返回的标签/);
  assert.equal(manager.list()[0].value.development_progress, 60);
});

test("document export includes stage at the category heading in plain and escaped HTML using the Chinese colon", () => {
  const rows = [{ ...key, id: "todo", record_type: "daily", block_type: "todo", content: "检查发布", completed: false, sequence: 1000 }];
  const groups = attachCategoryMeta(groupMonthlyDailyReports(rows, "2026-11"), [value]);
  const archive = createMonthlyArchive(groups, [key.schedule_date], "2026-11");
  assert.match(archive.plain, /发布<B> \[开发中：60%\]/);
  assert.match(archive.html, /发布&lt;B&gt; \[开发中：60%\]/);
  assert.doesNotMatch(archive.html, /发布<B>/);
  assert.equal(archive.plain.match(/开发中：60%/g).length, 1);
  const unlabeled = createMonthlyArchive(groupMonthlyDailyReports(rows, "2026-11"), [key.schedule_date], "2026-11");
  assert.doesNotMatch(unlabeled.plain, /开发中/);
});

test("the default subcategory exports a single labeled heading for all its direct rows", () => {
  const rows = [1, 2].map((id) => ({ ...key, category: "常规", id: String(id), record_type: "daily", content: `工作${id}`, block_type: "todo", sequence: id }));
  const groups = attachCategoryMeta(groupMonthlyDailyReports(rows, "2026-11"), [{ ...value, category: "常规" }]);
  const archive = createMonthlyArchive(groups, [key.schedule_date], "2026-11");
  assert.equal(archive.plain.match(/常规 \[开发中：60%\]/g).length, 1);
  assert.match(archive.plain, /工作1/); assert.match(archive.plain, /工作2/);
});

for (const [stage, label] of [["pending_development", "待开发"], ["pending_testing", "待提测"]]) {
  test(`${stage} exports as a category label without a development percentage`, () => {
    const rows = [{ ...key, id: "todo", record_type: "daily", block_type: "todo", content: "提交测试", sequence: 1000 }];
    const groups = attachCategoryMeta(groupMonthlyDailyReports(rows, "2026-11"), [{ ...value, stage }]);
    const archive = createMonthlyArchive(groups, [key.schedule_date], "2026-11");
    assert.ok(archive.plain.includes(`发布<B> [${label}]`));
    assert.ok(archive.html.includes(`发布&lt;B&gt; [${label}]`));
    assert.doesNotMatch(archive.plain, /60%/);
    assert.equal(archive.plain.split(label).length - 1, 1);
  });
}

test("analysis progress exports in plain and HTML category headings", () => {
  const rows = [{ ...key, id: "analysis", record_type: "daily", block_type: "todo", content: "需求分析", sequence: 1000 }];
  const groups = attachCategoryMeta(groupMonthlyDailyReports(rows, "2026-11"), [{ ...value, stage: "analysis" }]);
  const archive = createMonthlyArchive(groups, [key.schedule_date], "2026-11");
  assert.match(archive.plain, /发布<B> \[分析中：60%\]/);
  assert.match(archive.html, /发布&lt;B&gt; \[分析中：60%\]/);
});

test("legacy analysis drafts without progress remain recoverable", async () => {
  const storage = memoryStorage();
  const legacy = { ...value, stage: "analysis", development_progress: null };
  const first = controller(storage, async () => { throw new Error("offline"); });
  await assert.rejects(first.submit(legacy));
  const recovered = controller(storage, async (input) => ({ item: { ...input, revision: 1 } }));
  assert.equal(recovered.list().length, 1);
  assert.equal(categoryStageText(recovered.get(key)), "分析中：0%");
  await recovered.submit({ ...legacy, development_progress: 40 });
  assert.equal(categoryStageText(recovered.get(key)), "分析中：40%");
  assert.equal(storage.length, 0);
});

test("custom label drafts survive refresh, conflicts and retries with their exact text", async () => {
  const storage = memoryStorage();
  const custom = { ...value, stage: "custom", custom_label: "客户评审中" };
  const first = controller(storage, async () => { throw Error("offline"); });
  await assert.rejects(first.submit(custom));
  let current = { ...custom, custom_label: "云端已修改", revision: 2 };
  const restored = controller(storage, async input => {
    if (input.expected_revision !== current.revision) throw Object.assign(Error("conflict"), { status: 409, data: { current } });
    return { item: current = { ...input, revision: 3 } };
  });
  assert.equal(restored.get(key).custom_label, "客户评审中");
  await assert.rejects(restored.flush(), /conflict/);
  assert.equal(restored.list()[0].current.custom_label, "云端已修改");
  await restored.submit(custom, { replace: true });
  assert.equal(restored.get(key).custom_label, "客户评审中"); assert.equal(storage.length, 0);
});

test("an acknowledgement with different custom text keeps the recoverable draft", async () => {
  const custom = { ...value, stage: "custom", custom_label: "待客户确认" };
  const manager = controller(memoryStorage(), async () => ({ item: { ...custom, custom_label: "旧内容", revision: 1 } }));
  await assert.rejects(manager.submit(custom), /返回的标签/);
  assert.equal(manager.list()[0].value.custom_label, "待客户确认");
});

test("custom headings export their actual text and escape HTML markup", () => {
  const custom = { ...value, stage: "custom", custom_label: "<b>客户 & 评审</b>" };
  const rows = [{ ...key, id: "custom", record_type: "daily", block_type: "todo", content: "跟进", sequence: 1000 }];
  const groups = attachCategoryMeta(groupMonthlyDailyReports(rows, "2026-11"), [custom]);
  const archive = createMonthlyArchive(groups, [key.schedule_date], "2026-11");
  assert.ok(archive.plain.includes("[<b>客户 & 评审</b>]"));
  assert.ok(archive.html.includes("[&lt;b&gt;客户 &amp; 评审&lt;/b&gt;]"));
  assert.doesNotMatch(archive.html, /<b>客户/);
  assert.doesNotMatch(archive.plain, /自定义|60%/);
});
