import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { agendaDetail, listAgenda, mutateAgenda } from "../src/agendaService.js";
import { monday, query, viewer } from "./agendaSample.js";

export const now = "2026-12-14T08:00";
export const make = (changes, more = {}) => ({
  requestId: randomUUID(),
  view: "calendar",
  action: "create",
  changes,
  ...more,
});
export const change = (entry, action, more = {}) => ({
  requestId: randomUUID(),
  view: "calendar",
  action,
  itemId: entry.itemId,
  occurrenceKey: entry.occurrenceKey,
  version: entry.version,
  instanceVersion: entry.instanceVersion,
  ...more,
});
const weekly = {
  title: "评审",
  kind: "timed",
  start: monday + "T09:30",
  end: monday + "T10:30",
  repeat: "weekly",
  reminder: { type: "relative", minutesBefore: 10 },
};
export const board = { view: "list", expectedWorkspaceId: "7", visibility: "shared" };

// 两种存储运行完全相同的场景。仅使用传入的隔离库和构造的身份。
export async function exerciseAgenda(store) {
  const write = (cmd, id = 1) => mutateAgenda(store, viewer(id), cmd, now);
  const read = async (from = monday, id = 1, view = "calendar", to = from) =>
    (await listAgenda(store, viewer(id), query(view, from, to))).items;
  const series = await write(make(weekly));
  const first = (await read())[0];
  assert.equal(first.itemId, series.itemId);
  assert.equal(first.reminder.at, monday + "T09:20");
  assert.deepEqual(await read(monday, 2), []);
  assert.deepEqual(await read(monday, 1, "list"), [first]);
  const complete = change(first, "completion", { status: "done" });
  assert.deepEqual(await write(complete), await write(complete));
  assert.equal((await read())[0].status, "done");
  assert.equal((await read())[0].reminder.state, "canceled");
  assert.equal((await read("2026-12-28"))[0].status, "open");
  await write(change((await read())[0], "completion", { status: "open" }));
  assert.equal((await read())[0].reminder.state, "canceled");
  const next = (await read("2026-12-28"))[0];
  await write(change(next, "update", { scope: "single", changes: { date: "2026-12-29" } }));
  assert.deepEqual(await read("2026-12-28"), []);
  const moved = (await read("2026-12-29"))[0];
  assert.equal(moved.occurrenceKey, next.occurrenceKey);
  assert.equal(moved.reminder.at, "2026-12-29T09:20");
  await write(change((await read("2027-01-04"))[0], "completion", { status: "done" }));
  await write(change((await read("2027-01-11"))[0], "delete", { scope: "single" }));
  const future = change((await read("2026-12-29"))[0], "update", {
    scope: "future",
    changes: {
      start: "2026-12-28T12:00",
      end: "2026-12-28T13:00",
      title: "后续评审",
    },
  });
  const preview = await write({ ...future, preview: true });
  assert.equal(preview.boundary, "2026-12-28");
  assert.equal(preview.affected.length, 3);
  assert.equal(preview.split, true);
  await assert.rejects(write(future), { status: 409 });
  const split = await write({ ...future, previewToken: preview.previewToken });
  assert.notEqual(split.itemId, series.itemId);
  assert.equal((await read())[0].title, weekly.title);
  assert.equal((await read("2026-12-29"))[0].occurrenceKey, moved.occurrenceKey);
  const oldLink = await agendaDetail(store, viewer(), series.itemId, {
    ...query(),
    occurrenceKey: moved.occurrenceKey,
  });
  assert.equal(oldLink.entry.itemId, split.itemId);
  assert.equal((await read("2027-01-04"))[0].status, "done");
  assert.deepEqual(await read("2027-01-11"), []);
  const after = (await read("2027-01-18"))[0];
  assert.equal(after.start, "2027-01-18T12:00");
  assert.equal(after.title, "后续评审");
  const remove = change(after, "delete", { scope: "future" });
  await write({ ...remove, previewToken: (await write({ ...remove, preview: true })).previewToken });
  assert.deepEqual(await read("2027-01-18"), []);
  assert.equal((await read("2027-01-04"))[0].status, "done");

  const shared = make(
    { title: "交周报", date: monday, quadrant: 1, reminder: { type: "absolute", at: monday + "T14:50" } },
    board,
  );
  const [left, right] = await Promise.all([write(shared), write(shared)]);
  assert.deepEqual(left, right);
  const task = (await read(monday, 2, "list"))[0];
  assert.equal(task.itemId, left.itemId);
  const edits = ["A", "B"].map((title, i) =>
    write(change(task, "update", { ...board, changes: { title } }), i + 1),
  );
  const race = await Promise.allSettled(edits);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(race.find((r) => r.status === "rejected").reason.status, 409);
  const sharedRow = (await read(monday, 2))[0];
  await write(change(sharedRow, "completion", { ...board, status: "done" }), 2);
  const done = (await read()).find((item) => item.itemId === left.itemId);
  assert.equal(done.status, "done");
  assert.equal(done.completedBy, "2");
  await write(change(done, "delete", board));
  assert.deepEqual(await read(monday, 2), []);

  const yesterday = "2026-12-13";
  const carry = await write(make({ title: "转入", date: yesterday, overflowMode: "carryover" }, board));
  await write(
    make(
      {
        title: "固定时间",
        kind: "timed",
        start: yesterday + "T09:30",
        end: yesterday + "T10:00",
        overflowMode: "carryover",
      },
      board,
    ),
  );
  const tasks = await read(yesterday, 2);
  const report = await write({
    ...board,
    action: "carryover",
    requestId: randomUUID(),
    date: "2026-12-14",
    items: tasks.map(({ itemId, version }) => ({ itemId, version })),
  });
  assert.equal(report.moved.length, 1);
  assert.equal(report.skipped.length, 1);
  assert.equal(report.moved[0].itemId, carry.itemId);
  assert.equal((await read("2026-12-14", 2))[0].title, "转入");

  // 单次转系列，原编号继续指向首日，后续日期以新规则独立计算。
  await write(make({ title: "每日锻炼", date: "2027-06-02" }));
  const once = (await read("2027-06-02"))[0];
  await write(change(once, "completion", { status: "done" }));
  const daily = change((await read("2027-06-02"))[0], "update", {
    scope: "series",
    changes: { repeat: "daily", until: "2027-06-03" },
  });
  await write({ ...daily, previewToken: (await write({ ...daily, preview: true })).previewToken });
  const pair = await read("2027-06-02", 1, "list", "2027-06-03");
  assert.deepEqual(
    pair.map((r) => r.status),
    ["done", "open"],
  );
  assert.equal(pair[0].occurrenceKey, once.occurrenceKey);
  return {
    scopeSplit: true,
    stableLink: true,
    concurrentEdits: race.map((r) => r.status).sort(),
    carryover: report.moved.length,
  };
}
