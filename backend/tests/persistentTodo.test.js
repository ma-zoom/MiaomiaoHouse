import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import request from "supertest";
import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createSessionService, MemorySessionStore } from "../src/sessionService.js";
import { MemoryUserStore } from "../src/userService.js";
import { MemoryRoleStore } from "../src/roleService.js";
import { MemoryPersonalTodoWorkspaceStore } from "../src/personalTodoWorkspaceStore.js";
import { MemoryAgendaStore } from "../src/agendaStore.js";
import { PERSISTENT_TODO_TABLE_SQL } from "../src/persistentTodoStore.js";

const path = "/api/persistent-todos";
const payload = (expectedWorkspaceId, content) => ({
  content, expectedWorkspaceId, requestId: randomBytes(16).toString("hex")
});
async function setup(unified = false) {
  const users = new MemoryUserStore();
  const sessions = createSessionService({ store: new MemorySessionStore() });
  const todos = new MemoryPersonalTodoWorkspaceStore();
  const api = request(createApp({
    sessionService: sessions, userStore: users, roleStore: new MemoryRoleStore(), personalTodoStore: todos,
    enableReminderScheduler: false, agendaReminders: unified, agendaStore: unified ? new MemoryAgendaStore() : null
  }));
  const alice = await users.create({ username: "alice", role: "user", status: "active" });
  const login = async user => "Bearer " + (await sessions.issueToken({ user })).token;
  const owner = await login(await users.findById(1));
  const user = await login(alice);
  const list = (auth = user) => api.get(path).set("Authorization", auth);
  const post = (body, auth = user) => api.post(path).set("Authorization", auth).send(body);
  const remove = (workspaceId, id, auth = user) => api.delete(path + "/" + id).set("Authorization", auth)
    .query({ expectedWorkspaceId: workspaceId });
  const share = enabled => api.put("/api/personal-todo-sharing/" + alice.id).set("Authorization", owner)
    .send({ enabled, migrateIncomplete: true }).expect(200);
  const { workspaceId } = (await list().expect(200)).body;
  const sort = (body, auth = user) => api.put(path + "/order").set("Authorization", auth).send(body);
  return { api, owner, user, post, list, remove, sort, share, workspaceId, users, alice };
}

it("keeps installation and startup storage in sync", () => {
  const sql = readFileSync(new URL("../../database/init.sql", import.meta.url), "utf8");
  expect(sql.replaceAll("\r\n", "\n")).toContain(PERSISTENT_TODO_TABLE_SQL.trim() + ";");
});

it("allows a plain title only, handles retries and never re-creates a removed row on replay", async () => {
  const { api, user, post, list, remove, workspaceId, users, alice } = await setup();
  await api.get(path).expect(401);
  const draft = payload(workspaceId, "  到期前检查续费  ");
  await api.post(path).send(draft).expect(401);
  for (const patch of [{ content: " " }, { content: "a".repeat(501) }, { completed: false }, { todo_date: "2027-01-01" },
    { remind_at: null }, { requestId: "" }, { expectedWorkspaceId: undefined }]) {
    await post({ ...draft, ...patch }).expect(400);
  }
  const { item } = (await post(draft).expect(201)).body;
  expect(item).toEqual({ id: expect.stringMatching(/^long-\d+$/), content: "到期前检查续费" });
  expect((await post(draft).expect(201)).body.item).toEqual(item);
  await post({ ...draft, content: "不同内容" }).expect(409);
  await api.put(path + "/" + item.id).set("Authorization", user).send({ completed: true }).expect(404);
  await api.patch(path + "/" + item.id).set("Authorization", user).send({ content: "变更" }).expect(404);
  await api.delete(path + "/" + item.id).set("Authorization", user).expect(400);
  expect((await list().expect("Cache-Control", "no-store")).body.items).toEqual([item]);
  await remove(workspaceId, item.id).expect(204);
  await post(draft).expect(409);
  expect((await list()).body.items).toEqual([]);
  await users.update(alice.id, { status: "disabled" });
  await list().expect(401);
});

for (const unified of [false, true]) {
  it("follows the active board without moving personal data, unified=" + unified, async () => {
    const { api, workspaceId, user, owner, post, list, remove, share } = await setup(unified);
    const personal = (await post(payload(workspaceId, "个人保留")).expect(201)).body.item;
    const sharedId = (await list(owner)).body.workspaceId;
    const shared = (await post(payload(sharedId, "共同维护"), owner).expect(201)).body.item;
    await remove(workspaceId, shared.id).expect(404);
    await post(payload(sharedId, "越权")).expect(409);
    await share(true);
    await post(payload(workspaceId, "过期表单")).expect(409);
    await remove(workspaceId, personal.id).expect(409);
    expect((await list()).body.items).toEqual([shared]);
    const added = (await post(payload(sharedId, "成员新增")).expect(201)).body.item;
    expect((await list(owner)).body.items).toEqual([shared, added]);
    await remove(sharedId, shared.id).expect(204);
    expect((await list(owner)).body.items).toEqual([added]);
    await share(false);
    await remove(sharedId, added.id).expect(409);
    expect((await list()).body.items).toEqual([personal]);
    expect((await list(owner)).body.items).toEqual([added]);
    const range = { startDate: "2026-12-31", endDate: "2027-01-01" };
    const dated = await api.get("/api/personal-todos").set("Authorization", user).query(range).expect(200);
    expect(dated.body.items).toEqual([]);
  });
}

it("sorts the full active list and guards retries against concurrent adds, deletes and moves", async () => {
  const { api, workspaceId, post, list, remove, sort } = await setup();
  const add = async content => (await post(payload(workspaceId, content)).expect(201)).body.item;
  const a = await add("甲"), b = await add("乙"), c = await add("丙");
  const originalIds = [a.id, b.id, c.id], ids = [c.id, a.id, b.id];
  const change = { expectedWorkspaceId: workspaceId, originalIds, ids };
  await api.put(path + "/order").send(change).expect(401);
  for (const patch of [{ originalIds: null }, { ids: [a.id, a.id, b.id] }, { ids: ["1", a.id, b.id] },
    { ids: [a.id, b.id] }, { expectedWorkspaceId: undefined }, { content: "篡改" }]) {
    await sort({ ...change, ...patch }).expect(400);
  }
  await sort({ ...change, ids: [a.id,b.id], originalIds: [b.id,a.id] }).expect(409);
  expect((await sort(change).expect(200)).body.items).toEqual([c, a, b]);
  await sort(change).expect(200);
  await sort({ ...change, ids: [a.id, c.id, b.id] }).expect(409);
  const d = await add("丁");
  expect((await list()).body.items).toEqual([c, a, b, d]);
  await sort(change).expect(409);
  await remove(workspaceId, a.id).expect(204);
  await sort(change).expect(409);
  expect((await list()).body.items).toEqual([c, b, d]);
});

for (const unified of [false, true]) {
  it("shares long-term order with the watch but accepts changes only from current members, unified=" + unified, async () => {
    const { api, workspaceId, user, owner, list, post, sort, share } = await setup(unified);
    const personal = (await post(payload(workspaceId, "个人")).expect(201)).body.item;
    const shared = (await list(owner)).body.workspaceId;
    const add = async title => (await post(payload(shared, title), owner).expect(201)).body.item;
    const a = await add("共同甲"), b = await add("共同乙");
    const change = { expectedWorkspaceId: shared, originalIds: [a.id,b.id], ids: [b.id,a.id] };
    await sort(change).expect(409);
    await share(true);
    await sort({ ...change, originalIds:[a.id,personal.id], ids:[personal.id,a.id] }).expect(409);
    await sort(change).expect(200);
    expect((await list(owner)).body.items).toEqual([b,a]);
    for (const allowComplete of [false, true]) {
      const { token } = (await api.post("/api/watch/link").set("Authorization", user)
        .send({ workspaceId:shared, allowComplete, confirmShared:true }).expect(201)).body;
      const watch = "Watch " + token;
      const { body } = await api.get("/api/watch/todos").set("Authorization", watch).expect(200);
      expect(body.persistentItems).toEqual([{ title:b.content }, { title:a.content }]);
      await sort({ ...change, originalIds:change.ids, ids:change.originalIds }, watch).expect(401);
    }
    await share(false);
    await sort(change).expect(409);
    expect((await list()).body.items).toEqual([personal]);
    expect((await list(owner)).body.items).toEqual([b,a]);
  });
}

it("both watch permission levels receive titles only and cannot write persistent items", async () => {
  const { api, workspaceId, user, post, list, remove } = await setup();
  const { item } = (await post(payload(workspaceId, "不可勾选"))).body;
  for (const allowComplete of [false, true]) {
    const { token } = (await api.post("/api/watch/link").set("Authorization", user)
      .send({ workspaceId, allowComplete, confirmShared: false }).expect(201)).body;
    const watch = "Watch " + token;
    const { body } = await api.get("/api/watch/todos").set("Authorization", watch).expect(200);
    expect(body.persistentItems).toEqual([{ title: item.content }]);
    expect(body.items).toEqual([]);
    await api.post("/api/watch/todos/" + item.id + "/complete").set("Authorization", watch)
      .send({ revision: 1, instanceVersion: 0 }).expect(allowComplete ? 404 : 403);
    await post(payload(workspaceId, "来自手表"), watch).expect(401);
    await remove(workspaceId, item.id, watch).expect(401);
    expect((await list()).body.items).toEqual([item]);
  }
});
