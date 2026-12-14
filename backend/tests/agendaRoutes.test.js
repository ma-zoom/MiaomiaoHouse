import { createHash, randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import request from "supertest";
import { migrateAgenda } from "../src/agendaMigration.js";
import { legacyRows, options } from "./agendaLegacySample.js";
import { createApp } from "../src/app.js";
import { MemoryAgendaStore } from "../src/agendaStore.js";
import { generateDynamicToken } from "../src/dynamicToken.js";
import { MemoryPersonalTodoWorkspaceStore } from "../src/personalTodoWorkspaceStore.js";
import { createSessionService, MemorySessionStore } from "../src/sessionService.js";
import { hashPassword, MemoryUserStore } from "../src/userService.js";
import { MemoryRoleStore } from "../src/roleService.js";
import { MemoryLoginLogStore } from "../src/loginLogStore.js";

async function authenticated(agendaReminders = false) {
  const password = createHash("sha256").update(randomUUID()).digest("hex");
  const personalTodoStore = new MemoryPersonalTodoWorkspaceStore();
  const agendaStore = new MemoryAgendaStore();
  const app = createApp({
    sessionService: createSessionService({ store: new MemorySessionStore(), idleMinutes: 10 }),
    loginLogStore: new MemoryLoginLogStore(),
    userStore: new MemoryUserStore({ defaultSuperAdminPasswordFields: await hashPassword(password) }),
    roleStore: new MemoryRoleStore(),
    personalTodoStore,
    agendaStore,
    agendaReminders,
  });
  const api = "/api/agenda";
  await request(app).get(api).expect(401);
  const login = await request(app)
    .post("/api/auth/login")
    .send({ username: "MAMA", dynamicToken: generateDynamicToken(new Date()), password })
    .expect(200);
  expect(login.body.user.unifiedAgenda).toBe(agendaReminders || undefined);
  const auth = { Authorization: "Bearer " + login.body.token };
  const me = await request(app).get("/api/auth/me").set(auth).expect(200);
  expect(me.body.user.unifiedAgenda).toBe(agendaReminders || undefined);
  const board = (await request(app).get("/api/personal-todo-workspace").set(auth).expect(200)).body.workspace
    .id;
  return { app, auth, board, api, agendaStore, personalTodoStore };
}
it("统一查询核对工作区，两页共用同一实例，关闭清单后仅返回私人与日期摘要", async () => {
  const { app, auth, board, api } = await authenticated(true);
  const date = "2030-08-05";
  for (const [view, title] of [
    ["calendar", "我的计划"],
    ["list", "团队计划"],
  ]) {
    await request(app)
      .post(api)
      .set(auth)
      .send({
        view,
        expectedWorkspaceId: view === "list" ? board : undefined,
        requestId: randomUUID(),
        changes: { date, title },
      })
      .expect(200);
  }
  const read = async (view, calendarWorkspaceId, mode = "detail") =>
    (
      await request(app)
        .get(api)
        .set(auth)
        .query({ view, from: date, to: date, calendarWorkspaceId, mode })
        .expect(200)
    ).body;
  const both = await read("list");
  expect(both.workspaceId).toBe(String(board));
  expect(both.items).toHaveLength(2);
  expect(await read("calendar", board)).toEqual(both);
  const mine = await read("calendar");
  expect(mine.workspaceId).toBeNull();
  expect(mine.items.map((e) => e.title)).toEqual(["我的计划"]);
  const summary = await read("calendar", board, "summary");
  expect(summary.workspaceId).toBe(String(board));
  expect(summary.days[0].date).toBe(date);
  expect(summary.items).toBeUndefined();
});
it("完整会话下两页操作同一项，忽略伪造操作者，不向旧表写入", async () => {
  const { app, auth, board, api, agendaStore, personalTodoStore } = await authenticated();
  const date = "2028-02-29";
  const create = {
    view: "list",
    expectedWorkspaceId: board,
    requestId: randomUUID(),
    userId: 3030,
    changes: { title: "产品评审", date, quadrant: 2 },
  };
  const { body: created } = await request(app).post(api).set(auth).send(create).expect(200);
  const { body: replay } = await request(app).post(api).set(auth).send(create).expect(200);
  expect(replay).toEqual(created);
  const url = api + "/" + created.itemId;
  const list = async (view) =>
    (
      await request(app)
        .get(api)
        .set(auth)
        .query({ view, calendarWorkspaceId: board, from: date, to: date })
        .expect("Cache-Control", "no-store")
        .expect(200)
    ).body.items;
  const [row] = await list("calendar");
  expect(row.visibility).toBe("shared");
  expect(row.ownerUserId).not.toBe("3030");
  expect(await list("list")).toEqual([row]);
  const fields = (item) => ({
    view: "list",
    expectedWorkspaceId: board,
    requestId: randomUUID(),
    version: item.version,
    instanceVersion: item.instanceVersion,
    occurrenceKey: item.occurrenceKey,
  });
  const edit = {
    ...fields(row),
    view: "calendar",
    calendarWorkspaceId: board,
    changes: { notes: "保留分类" },
  };
  await request(app).patch(url).set(auth).send(edit).expect(200);
  await request(app)
    .patch(url)
    .set(auth)
    .send({ ...edit, requestId: randomUUID() })
    .expect(409);
  const { body: detail } = await request(app)
    .get(url)
    .set(auth)
    .query({ view: "list", occurrenceKey: row.occurrenceKey })
    .expect(200);
  expect(detail.entry).toMatchObject({ notes: "保留分类", quadrant: 2, version: 2 });
  await request(app)
    .put(url + "/completion")
    .set(auth)
    .send({ ...fields(detail.entry), view: "calendar", calendarWorkspaceId: board, status: "done" })
    .expect(200);
  const [done] = await list("calendar");
  expect(done.status).toBe("done");
  await request(app).delete(url).set(auth).send(fields(done)).expect(200);
  expect(await list("list")).toEqual([]);
  await request(app).get(url).set(auth).query({ view: "list" }).expect(404);
  expect(personalTodoStore.todos.size).toBe(0);
  expect(agendaStore.operations.size).toBe(4);
});

it("激活后从旧编号定位迁移的事项，旧日程修改、删除重试返回第一次回执", async () => {
  const { app, auth, board, agendaStore } = await authenticated(true);
  const who = (await request(app).get("/api/auth/me").set(auth).expect(200)).body.user.id;
  const rows = legacyRows();
  // 使用隔离会话的真实账号和工作区编号，仅迁入两条归属明确的样例。
  rows.workspaces = [
    { id: String(board), workspace_type: "shared", owner_user_id: String(who), status: "active" },
  ];
  rows.todos = [{ ...rows.todos[0], workspace_id: String(board), user_id: String(who) }];
  rows.events = [{ ...rows.events[1], user_id: String(who) }];
  await migrateAgenda(agendaStore, rows, options);
  const path = "/api/personal-todos/12";
  await request(app).get(path).set(auth).expect(404);
  agendaStore.batches.get(options.batchId).status = "active";
  const lookup = "/api/agenda/legacy/todo/12";
  await request(app)
    .get(lookup)
    .set(auth)
    .query({ workspaceId: board + 1 })
    .expect(409);
  await request(app).get("/api/agenda/legacy/todo/13").set(auth).query({ workspaceId: board }).expect(404);
  const found = await request(app).get(lookup).set(auth).query({ workspaceId: board }).expect(200);
  expect(found.body.entry).toMatchObject({
    title: rows.todos[0].content,
    workspaceId: String(board),
    occurrenceKey: found.body.itemId + "/once",
  });
  const old = await request(app).get(path).set(auth).query({ expectedWorkspaceId: board }).expect(200);
  expect(old.body.item).toMatchObject({
    id: 12,
    content: rows.todos[0].content,
    revision: rows.todos[0].revision,
  });
  const url = "/api/calendar/events/" + rows.events[0].event_id;
  const prior = (await request(app).get(url).set(auth).expect(200)).body;
  const edit = { version: prior.version, scope: "series", event: { ...prior.event, title: "迁入后修改" } };
  for (let i = 0; i < 2; i++)
    expect((await request(app).put(url).set(auth).send(edit).expect(200)).body.version).toBe(
      prior.version + 1,
    );
  const remove = { scope: "series", version: prior.version + 1 };
  for (let i = 0; i < 2; i++)
    expect((await request(app).delete(url).set(auth).send(remove).expect(200)).body.version).toBe(
      prior.version + 2,
    );
  await request(app).get(url).set(auth).expect(404);
});
it("统一模式的快建、清单、提醒中心与旧链接只读写同一条记录", async () => {
  const { app, auth, board, agendaStore, personalTodoStore } = await authenticated(true);
  const path = "/api/personal-todos",
    date = "2032-02-29";
  const post = {
    requestId: randomUUID(),
    expectedWorkspaceId: board,
    todo_date: date,
    content: "整理档案",
    quadrant: 2,
    remind_at: date + " 12:30:00",
  };
  const create = async () => (await request(app).post(path).set(auth).send(post).expect(201)).body.item;
  const first = await create();
  expect(await create()).toEqual(first);
  expect(first).toMatchObject({ content: post.content, revision: 1, quadrant: 2, workspace_id: board });
  expect(agendaStore.records.size).toBe(1);
  expect(personalTodoStore.todos.size).toBe(0);
  const url = path + "/" + first.id;
  const edit = { expectedWorkspaceId: board, revision: 1, content: "更新后的档案" };
  await request(app).put(url).set(auth).send(edit).expect(200);
  await request(app).put(url).set(auth).send(edit).expect(409);
  await request(app)
    .get(url)
    .set(auth)
    .query({ expectedWorkspaceId: board + 1 })
    .expect(409);
  const list = await request(app).get(path).set(auth).query({ startDate: date, endDate: date }).expect(200);
  expect(list.body.items[0]).toMatchObject({ id: first.id, revision: 2, content: edit.content });
  await app.locals.reminderScheduler.tick(date + " 12:30:00.000");
  await app.locals.calendarScheduler.tick();
  const {
    body: { items, unreadCount },
  } = await request(app).get("/api/notifications").set(auth).expect(200);
  expect(unreadCount).toBe(1);
  expect(items[0]).toMatchObject({ type: "agenda_reminder", body: edit.content, workspaceId: String(board) });
  const notice = "/api/agenda/notice/" + items[0].agendaNotice;
  await request(app).get(notice).expect(401);
  const detail = await request(app).get(notice).set(auth).expect(200);
  expect(detail.body.entry.title).toBe(edit.content);
  await request(app)
    .put("/api/notifications/" + items[0].id + "/read")
    .set(auth)
    .expect(200);
  await request(app)
    .put(url)
    .set(auth)
    .send({ revision: 2, expectedWorkspaceId: board, completed: true })
    .expect(200);
  expect((await request(app).get(notice).set(auth).expect(200)).body.entry.status).toBe("done");
  await request(app).delete(url).set(auth).query({ revision: 3, expectedWorkspaceId: board }).expect(200);
  await request(app).get(notice).set(auth).expect(404);
  await request(app).get(url).set(auth).expect(404);
});
it("旧日程按账号和原编号查询，新建重试不重复，复杂更改要求新版预览", async () => {
  const { app, auth, agendaStore } = await authenticated(true);
  const date = "2032-02-29",
    path = "/api/calendar/events",
    id = randomUUID();
  const body = {
    id,
    version: 0,
    scope: "series",
    event: {
      title: "内部复盘",
      start: date + "T10:00",
      end: date + "T11:00",
      repeat: "weekly",
      allDay: false,
      reminder: 10,
    },
  };
  for (let i = 0; i < 2; i++) await request(app).post(path).set(auth).send(body).expect(200);
  expect(agendaStore.records.size).toBe(1);
  const current = await request(app)
    .get("/api/agenda/legacy/calendar/" + id)
    .set(auth)
    .query({ originalDate: "2032-03-07" })
    .expect(200);
  expect(current.body.entry).toMatchObject({ title: "内部复盘", date: "2032-03-07", visibility: "private" });
  const url = path + "/" + id;
  const list = async (summary) =>
    (await request(app).get(path).set(auth).query({ from: date, to: date, summary }).expect(200)).body;
  expect((await list(0)).items[0].id).toBe(id);
  expect((await list(1)).days).toEqual([date]);
  await request(app).get(url).set(auth).expect(200);
  await request(app)
    .put(url)
    .set(auth)
    .send({ ...body, version: 1 })
    .expect(409);
  await request(app)
    .put(url)
    .set(auth)
    .send({
      ...body,
      version: 1,
      originalDate: date,
      scope: "single",
      event: { ...body.event, title: "单次调整", repeat: "none" },
    })
    .expect(200);
  expect((await list(0)).items[0].title).toBe("单次调整");
  await app.locals.reminderScheduler.tick(date + " 09:50:00.000");
  expect((await request(app).get("/api/notifications").set(auth).expect(200)).body.items[0]).toMatchObject({
    workspaceId: null,
    body: "单次调整",
  });
});
