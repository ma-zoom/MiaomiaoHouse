import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { TODO_DAY_ORDER_SQL } from "../src/todoDayOrder.js";
import request from "supertest";
import { createApp } from "../src/app.js";
import { MemoryUserStore } from "../src/userService.js";
import { createSessionService, MemorySessionStore } from "../src/sessionService.js";
import { MemoryRoleStore } from "../src/roleService.js";
import { MemoryPersonalTodoWorkspaceStore } from "../src/personalTodoWorkspaceStore.js";
import { MemoryWatchTodoStore } from "../src/watchTodoStore.js";
import { MemoryAgendaStore } from "../src/agendaStore.js";
import { nowInChina, stamp, addDays } from "../../shared/calendarEvents.mjs";

const base = "/api/watch";
const manage = base + "/link";
const list = base + "/todos";
const date = stamp(nowInChina()).slice(0, 10);
const rev = { revision: 1, instanceVersion: 0 };

const sortPath = "/api/personal-todo-order";

it("uses identical storage on clean installation and upgrade", () => {
  const sql = readFileSync(new URL("../../database/init.sql", import.meta.url), "utf8");
  expect(sql.replaceAll("\r\n", "\n")).toContain(TODO_DAY_ORDER_SQL.trim() + ";");
});

it("keeps a day's order across completion, reopening, edits and new tasks and rejects incomplete orders", async () => {
  const { api, auth, workspace, issue, read, complete, add, todos, alice } = await fixture();
  const [a,b,c,d] = await Promise.all([add("甲", date, { quadrant: 4 }), add("乙", date, { completed: true }),
    add("丙", date, { quadrant: 1 }), add("明天", addDays(date, 1))]);
  const key = await issue(true);
  const ids = [c,b,a].map(item => String(item.id));
  const draft = { date, ids, revision: 0, expectedWorkspaceId: workspace.id };
  const save = (patch, token = auth) => api.put(sortPath).set("Authorization", token).send({ ...draft, ...patch });
  const titles = async () => (await read(key).expect(200)).body.items.map(item => item.title);
  expect(await titles()).toEqual(["甲","乙","丙"]);
  await save({}, key).expect(401);
  await save({ date: "2026-02-30" }).expect(400);
  await save({ ids: [ids[1], ids[1]] }).expect(400);
  await save({ ids: ids.slice(1) }).expect(409);
  await save({ ids: [ids[0], ids[1], String(d.id)] }).expect(409);
  await save({ ids: [ids[0], ids[1], "long-1"] }).expect(409);
  await save({ expectedWorkspaceId: workspace.id + 1 }).expect(409);
  await save({}).expect(200);
  await save({ ids: [...ids].reverse() }).expect(409);
  expect(await titles()).toEqual(["丙","乙","甲"]);
  await complete(key, c.id).expect(204);
  expect(await titles()).toEqual(["丙","乙","甲"]);
  await todos.update(workspace.id, alice.id, c.id, { completed: false, revision: 2 });
  expect(await titles()).toEqual(["丙","乙","甲"]);
  const res = await api.get("/api/personal-todos").set("Authorization", auth)
    .query({ startDate: date, endDate: addDays(date, 1) }).expect(200);
  expect(res.body.orders).toEqual({ [date]: { revision: 1, ids } });
  expect((await todos.get(workspace.id, b.id)).revision).toBe(1);
  await save({ ids: [...ids].reverse(), revision: 1 }).expect(200);
  await add("丁");
  expect(await titles()).toEqual(["甲","乙","丙","丁"]);
});

it("shares ordering across editors and rejects a stale order after leaving the workspace", async () => {
  const { api, auth, alice, mama, todos, session, issue, read } = await fixture();
  const owner = await session(mama);
  const board = await todos.getActiveWorkspaceForUser(mama);
  const share = enabled => api.put("/api/personal-todo-sharing/" + alice.id).set("Authorization",owner).send({enabled}).expect(200);
  await share(true);
  const ids = [];
  for (const content of ["甲","乙"]) ids.unshift(String((await todos.create(board, mama.id, { content, todo_date: date })).id));
  const sort = revision => api.put(sortPath).set("Authorization",auth).send({ expectedWorkspaceId: board.id, revision, ids, date });
  await sort(0).expect(200);
  const key = await issue(false, owner);
  expect((await read(key)).body.items.map(row => row.title)).toEqual(["乙","甲"]);
  await share(false);
  await sort(1).expect(409);
  const res = await api.get("/api/personal-todos").set("Authorization",auth).query({ startDate: date, endDate: date });
  expect(res.body.orders).toEqual({});
});

it("unified tasks keep their relative order on the watch without revealing a private calendar entry", async () => {
  const { api, auth, alice, mama, session, issue, read, complete } = await fixture(true);
  const owner = await session(mama);
  const { workspaceId } = (await api.get(manage).set("Authorization", owner)).body;
  await api.put("/api/personal-todo-sharing/" + alice.id).set("Authorization",owner).send({enabled:true}).expect(200);
  for (const title of ["A","B","private","C"]) {
    await api.post("/api/agenda").set("Authorization", owner).send({
      view: title === "private" ? "calendar" : "list", requestId: "sort-item-" + title,
      expectedWorkspaceId: String(workspaceId), changes: { date, title }
    }).expect(200);
  }
  const get = token => api.get("/api/agenda").set("Authorization",token).query({ view: "list", from: date, to: date }).expect(200);
  const data = (await get(owner)).body;
  const ids = ["B","private","C","A"].map(title => data.items.find(item => item.title === title).occurrenceKey);
  const save = (token, ids, revision) => api.put(sortPath).set("Authorization",token)
    .send({ expectedWorkspaceId: workspaceId, ids, date, revision });
  await save(owner, ids, 0).expect(200);
  const key = await issue(true, owner);
  const rows = (await read(key)).body.items;
  expect(rows.map(x => x.title)).toEqual(["B","C","A"]);
  await complete(key,rows[0].id).expect(204);
  expect((await read(key)).body.items.map(x => x.title)).toEqual(["B","C","A"]);
  const editor = (await get(auth)).body;
  expect(editor.orders[date].ids).toEqual([ids[0],ids[2],ids[3]]);
  await save(auth, ids, 1).expect(409);
  await save(auth, [ids[3],ids[2],ids[0]], 1).expect(200);
  expect((await get(owner)).body.orders[date].ids).toEqual([ids[3],ids[1],ids[2],ids[0]]);
  expect((await read(key)).body.items.map(x => x.title)).toEqual(["A","C","B"]);
});

async function fixture(unified = false) {
  const users = new MemoryUserStore();
  const sessions = createSessionService({ store: new MemorySessionStore() });
  const todos = new MemoryPersonalTodoWorkspaceStore();
  const links = new MemoryWatchTodoStore();
  const app = createApp({
    sessionService: sessions, userStore: users, roleStore: new MemoryRoleStore(),
    personalTodoStore: todos, watchTodoStore: links, enableReminderScheduler: false,
    agendaReminders: unified, agendaStore: unified ? new MemoryAgendaStore() : null
  });
  const api = request(app);
  const mama = await users.findById(1);
  const alice = await users.create({ username: "alice", role: "user", status: "active" });
  const session = async user => "Bearer " + (await sessions.issueToken({ user })).token;
  const auth = await session(alice);
  const workspace = await todos.getActiveWorkspaceForUser(alice);
  const issue = async (allowComplete = false, owner = auth) => {
    const current = (await api.get(manage).set("Authorization", owner).expect(200)).body;
    const { body } = await api.post(manage).set("Authorization", owner)
      .send({ workspaceId: current.workspaceId, allowComplete, confirmShared: current.shared }).expect(201);
    expect(body.token).toMatch(/^[\w-]{43}$/);
    return "Watch " + body.token;
  };
  const read = key => api.get(list).set("Authorization", key);
  const complete = (key, id, body = rev) => api.post(list + "/" + id + "/complete").set("Authorization", key).send(body);
  const add = (content, day = date, extra = {}) => todos.create(workspace, alice.id, { todo_date: day, content, ...extra });
  return { api, auth, users, alice, mama, todos, links, workspace, session, issue, read, complete, add };
}

it.each([false,true])("shares pickups by workspace and restricts every Watch action (unified=%s)", async unified => {
  const { api, auth, workspace, session, mama, alice, read, issue } = await fixture(unified);
  const owner = await session(mama);
  const endpoint = "/api/pickup-codes";
  const get = token => api.get(endpoint).set("Authorization", token);
  const write = (token, workspaceId, body) => api.post(endpoint).set("Authorization", token)
    .send({ expectedWorkspaceId: workspaceId, ...body });
  const items = [{ code: "001234", name: "抽纸" }, { code: "A1-08", name: "" }];
  const batch = { type: "import", requestId: "f".repeat(32), items };
  await api.get(endpoint).expect(401);
  await write(auth, workspace.id, { ...batch, items: [...items, { code: "", name: "" }] }).expect(400);
  expect((await get(auth)).body.items).toEqual([]);
  const personal = (await write(auth, workspace.id, batch).expect(200)).body.items;
  expect((await write(auth, workspace.id, batch)).body.items).toEqual(personal);
  expect(personal.map(row => row.code)).toEqual(["001234", "A1-08"]);
  const share = enabled => api.put("/api/personal-todo-sharing/" + alice.id)
    .set("Authorization", owner).send({ enabled }).expect(200);
  await share(true);
  const { workspaceId } = (await get(owner)).body;
  await write(auth, workspace.id, batch).expect(409);
  expect((await get(auth)).body.items).toEqual([]);
  const shared = (await write(owner, workspaceId, batch)).body.items;
  const { id, revision } = shared[0];
  expect((await get(auth)).body.items).toEqual(shared);
  await write(auth, workspaceId, { type: "complete", id: personal[0].id, revision }).expect(404);
  const key = await issue(true);
  const completePath = list + "/pickups/" + id + "/complete";
  const complete = () => api.post(completePath).set("Authorization", key).send({ revision });
  await complete().expect(403);
  expect((await read(key)).body.pickupItems).toEqual([]);
  const { expiresAt } = (await api.get(manage).set("Authorization", auth)).body;
  const enable = token => api.post(manage + "/pickups").set("Authorization", token)
    .send({ workspaceId, expiresAt, enabled: true });
  await enable(key).expect(401);
  await enable(auth).expect(204);
  expect((await read(key)).body.pickupItems).toEqual(shared);
  await complete().expect(204);
  await complete().expect(204);
  const taken = (await get(owner)).body.items[0];
  expect(taken).toMatchObject({ done: true, revision: revision + 1 });
  await write(owner, workspaceId, { type: "edit", id, revision, ...items[1] }).expect(409);
  await write(owner, workspaceId, { type: "reopen", id, revision: taken.revision }).expect(200);
  await complete().expect(409);
  const edited = (await write(auth, workspaceId, { type: "edit", id, revision: 3, code: "0987", name: "猫粮" })).body.items[0];
  expect(edited).toMatchObject({ done: false, revision: 4, name: "猫粮" });
  await api.post(manage + "/read-only").set("Authorization", auth).expect(204);
  await api.post(completePath).set("Authorization", key).send({ revision: 4 }).expect(403);
  await write(owner, workspaceId, { type: "delete", id, revision: 4 }).expect(200);
  expect((await read(key)).body.pickupItems).toEqual([shared[1]]);
  await share(false);
  await read(key).expect(401);
  await write(auth, workspaceId, batch).expect(409);
  expect((await get(auth)).body.items).toEqual(personal);
});

it("serves a standalone, uncached watch page and keeps credentials separate", async () => {
  const { api, auth, links, issue, read, alice } = await fixture();
  for (const path of ["/", "/watch.js", "/watch.css"]) {
    await api.get(base + path).expect(200).expect("Cache-Control", /no-store/);
  }
  await api.get(manage).expect(401);
  await api.get(list).expect(401);
  await read(auth).expect(401);
  const key = await issue();
  await api.get(list + "/daylight").set("Authorization", key).expect(404);
  const token = key.slice(6);
  expect((await links.get(alice.id)).hash).not.toBe(token);
  expect(JSON.stringify((await api.get(manage).set("Authorization", auth)).body)).not.toContain(token);
  await api.get(manage).set("Authorization", key).expect(401);
  await api.get("/api/personal-todos").set("Authorization", "Bearer " + token).expect(401);
  await api.get(list + "?t=" + token).expect(400);
  await api.delete(list).set("Authorization", key).expect(404);
  await api.put(list + "/1").set("Authorization", key).send({ completed: false }).expect(404);
  await read(key).expect(200).expect("Cache-Control", /no-store/);
});

it("reveals only the signed-in owner's current link, including from another session", async () => {
  const { api, auth, alice, mama, links, issue, read, session, todos } = await fixture();
  await todos.setSharedMember(mama.id, alice.id, { enabled: true });
  const key = await issue(true);
  const token = key.slice(6);
  const row = await links.get(alice.id);
  expect(Buffer.isBuffer(row.ciphertext)).toBe(true);
  expect(row.ciphertext.includes(token)).toBe(false);
  const second = await session(alice);
  const { body } = await api.get(manage).set("Authorization", second).expect(200);
  const params = { workspaceId: row.workspaceId, expiresAt: row.expiresAt };
  expect(body).toEqual({ ...params, allowComplete: true, includePickups: false, state: "active", shared: true, canReveal: true });
  const reveal = (authorization, data = params) =>
    api.post(manage + "/reveal").set("Authorization", authorization).send(data);
  await reveal(key).expect(401);
  await reveal(await session(mama)).expect(409);
  await reveal(second, { ...params, userId: mama.id }).expect(400);
  await reveal(second, { ...params, workspaceId: 0 }).expect(409);
  await reveal(second, { ...params, expiresAt: params.expiresAt - 1 }).expect(409);
  await reveal(second).expect("Cache-Control", /no-store/).expect(200, { token });
  await api.post(manage + "/read-only").set("Authorization", second).expect(204);
  await reveal(second).expect(200, { token });
  expect((await read(key)).body.allowComplete).toBe(false);
  await todos.setSharedMember(mama.id, alice.id, { enabled: false });
  await reveal(second).expect(409);
  await read(key).expect(401);
});

it.each([true, false])("backfills a legacy bookmark only on successful access (unified = %s)", async unified => {
  const { api, auth, alice, links, issue, read } = await fixture(unified);
  const key = await issue(true);
  const row = await links.get(alice.id);
  row.ciphertext = null;
  const original = { ...row };
  const params = { workspaceId: row.workspaceId, expiresAt: row.expiresAt };
  const reveal = () => api.post(manage + "/reveal").set("Authorization", auth).send(params);
  const status = async () => (await api.get(manage).set("Authorization", auth).expect(200)).body;
  expect(await status()).toMatchObject({ ...params, state: "active", canReveal: false });
  await reveal().expect(422);
  await read("Watch " + "x".repeat(43)).expect(401);
  expect(row).toEqual(original);
  expect((await read(key).expect(200)).body.allowComplete).toBe(true);
  expect(await status()).toMatchObject({ ...params, state: "active", canReveal: true });
  const saved = row.ciphertext;
  expect(Buffer.isBuffer(saved)).toBe(true);
  expect(row).toEqual({ ...original, ciphertext: saved });
  await reveal().expect(200, { token: key.slice(6) });
  await read(key).expect(200);
  expect(row.ciphertext).toBe(saved);
  await api.delete(manage).set("Authorization", auth).expect(204);
  await reveal().expect(409);
  await read(key).expect(401);
});

it("keeps watch access working if legacy storage fails or the saved credential cannot be read", async () => {
  const { api, auth, alice, links, issue, read } = await fixture();
  const key = await issue();
  const row = await links.get(alice.id);
  row.ciphertext = null;
  vi.spyOn(links, "backfill").mockRejectedValueOnce(new Error("temporary failure"));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await read(key).expect(200);
    expect(warn).toHaveBeenCalledOnce();
    expect(row.ciphertext).toBeNull();
  } finally {
    warn.mockRestore();
  }
  await read(key).expect(200);
  row.ciphertext[20] ^= 1;
  const params = { workspaceId: row.workspaceId, expiresAt: row.expiresAt };
  const reveal = () => api.post(manage + "/reveal").set("Authorization", auth).send(params);
  await reveal().expect(503);
  await read(key).expect(200);
  row.expiresAt = Date.now() - 1;
  await reveal().expect(409);
  await read(key).expect(401);
});

it("reloads only the watch document, style and script under a fresh directory", async () => {
  const { api } = await fixture();
  const fresh = base + "/refresh/1798628800000";
  await api.get(base).expect(302).expect("Location", base + "/");
  await api.get(fresh).expect(302).expect("Location", fresh + "/");
  for (const name of ["", "watch.css", "watch.js"]) {
    const normal = await api.get(base + "/" + name).expect(200);
    const reload = await api.get(fresh + "/" + name).expect(200).expect("Cache-Control", /no-store/);
    expect(reload.text).toBe(normal.text);
    if (!name) {
      expect(reload.text).toContain('href="./watch.css"');
      expect(reload.text).toContain('src="./watch.js"');
    }
    await api.get(fresh + "/" + name + "?t=invalid").expect(400);
  }
  await api.get(base + "/refresh/invalid/watch.css").expect(404);
  await api.get(fresh + "/todos").expect(404);
  await api.get(fresh + "/link").expect(404);
});

it("serves the bounds preview on its own path without exposing the watch APIs", async () => {
  const { api } = await fixture();
  const debug = base + "/debug/";
  await api.get(base + "/debug").expect(302).expect("Location", debug);
  for (const file of ["", "watch.css", "watch.js", "bounds.css", "bounds.js"]) {
    const response = await api.get(debug + file).expect(200).expect("Cache-Control", /no-store/);
    if (!file.startsWith("bounds.")) {
      const original = await api.get(base + "/" + file).expect(200);
      expect(response.text).toBe(original.text);
    } else {
      await api.get(base + "/" + file).expect(404);
    }
  }
  await api.get(debug + "?t=invalid").expect(400);
  await api.get(debug + "todos").expect(404);
  await api.get(debug + "link").expect(404);
  await api.post(debug + "todos/1/complete").expect(404);
});

it("lists only today's tasks without carrying or exposing account fields and refuses cross-account writes", async () => {
  const { issue, read, complete, add, todos, mama, workspace } = await fixture();
  const item = await add("今天的事");
  const past = await add("昨天", addDays(date, -1));
  const other = await todos.create(await todos.getActiveWorkspaceForUser(mama), mama.id, { content: "私人", todo_date: date });
  const key = await issue();
  const { body } = await read(key).expect(200);
  expect(body.allowComplete).toBe(false);
  expect(body.items).toEqual([{ ...rev, id: String(item.id), title: "今天的事", done: false, since: null, reminder: null }]);
  await complete(key, item.id).expect(403);
  const write = await issue(true);
  await read(key).expect(401);
  await complete(write, past.id).expect(404);
  await complete(write, other.id).expect(404);
  await complete(write, item.id, { ...rev, completed: false, content: "篡改" }).expect(400);
  expect((await todos.get(workspace.id, item.id)).completed).toBe(false);
});

it("only completes once, cancels reminders, rejects stale revisions and supports instant restriction and revocation", async () => {
  const { auth, api, issue, read, complete, add, todos, workspace, alice } = await fixture();
  const item = await add("提醒我", date, { remind_at: date + " 20:00:00" });
  const key = await issue(true);
  await todos.update(workspace.id, alice.id, item.id, { revision: 1, content: "已编辑" });
  await complete(key, item.id).expect(409);
  const current = { ...rev, revision: 2 };
  await complete(key, item.id, current).expect(204);
  await complete(key, item.id, current).expect(204);
  expect(await todos.get(workspace.id, item.id)).toMatchObject({
    completed: true, content: "已编辑", revision: 3, reminder_state: "canceled"
  });
  await api.post(manage + "/read-only").set("Authorization", auth).expect(204);
  await complete(key, item.id).expect(403);
  expect((await read(key)).body.allowComplete).toBe(false);
  await api.delete(manage).set("Authorization", auth).expect(204);
  await read(key).expect(401);
});

it("rechecks account, expiry and shared membership, never follows a workspace change", async () => {
  const { api, auth, issue, read, links, users, todos, mama, alice } = await fixture();
  const key = await issue();
  await users.update(alice.id, { status: "disabled" });
  await read(key).expect(401);
  await users.update(alice.id, { status: "active" });
  links.links.get(alice.id).expiresAt = Date.now() - 1;
  await read(key).expect(401);
  const privateKey = await issue();
  await todos.setSharedMember(mama.id, alice.id, { enabled: true });
  await read(privateKey).expect(401);
  const { workspaceId } = (await api.get(manage).set("Authorization", auth)).body;
  await api.post(manage).set("Authorization", auth).send({ workspaceId, allowComplete: false, confirmShared: false }).expect(403);
  const sharedKey = await issue();
  expect((await read(sharedKey)).body.shared).toBe(true);
  await todos.setSharedMember(mama.id, alice.id, { enabled: false });
  await read(sharedKey).expect(401);
});

it("permanently invalidates old links when a membership is removed and then restored", async () => {
  const { api, alice, mama, session, issue, read } = await fixture();
  const auth = await session(mama);
  const share = enabled => api.put("/api/personal-todo-sharing/" + alice.id)
    .set("Authorization", auth).send({ enabled }).expect(200);
  const personal = await issue();
  await share(true);
  await share(false);
  await read(personal).expect(401);
  await share(true);
  const shared = await issue(true);
  await share(false);
  await share(true);
  await read(shared).expect(401);
});

it("never reactivates a disabled workspace member through a watch request", async () => {
  const { todos, issue, read, alice, workspace } = await fixture();
  const key = await issue();
  const member = todos.members.get(todos.membershipKey(workspace.id, alice.id));
  member.active = false;
  await read(key).expect(401);
  expect(member.active).toBe(false);
});

it("uses the active unified store, excluding private calendar entries", async () => {
  const { api, mama, session, issue, read, complete } = await fixture(true);
  const owner = await session(mama);
  const { workspaceId } = (await api.get(manage).set("Authorization", owner)).body;
  for (const view of ["list", "calendar"]) {
    await api.post("/api/agenda").set("Authorization", owner).send({
      view, requestId: "watch-create-" + view, expectedWorkspaceId: String(workspaceId),
      changes: { date, title: view }
    }).expect(200);
  }
  const key = await issue(true, owner);
  const { items } = (await read(key).expect(200)).body;
  expect(items.map(x => x.title)).toEqual(["list"]);
  await complete(key, items[0].id).expect(204);
  expect((await read(key)).body.items[0].done).toBe(true);
});
