import { Router } from "express";
import { visibleDayOrders } from "./todoDayOrder.js";
import { agendaSourceId } from "./agendaProjection.js";
import { check } from "./agendaDomain.js";
import { agendaDetail, listAgenda, mutateAgenda } from "./agendaService.js";

// 由登录会话构造权限上下文。任何客户端字段都不能指定操作者、授予菜单或建立成员关系。
export async function agendaViewer(user, roleService, personalTodoStore) {
  const [canReadCalendar, canReadTodos] = await Promise.all(
    ["calendar", "personal-todo"].map((menu) => roleService.userCanAccessMenu(user, menu)),
  );
  const viewer = { userId: user.id, canReadCalendar, canReadTodos };
  if (canReadTodos) {
    const workspace = await personalTodoStore.getActiveWorkspaceForUser(user);
    viewer.workspace = workspace;
    if (workspace?.type === "shared") {
      const members = await personalTodoStore.getWorkspaceMembers(workspace.id);
      const member = members.find((m) => String(m.userId) === String(user.id));
      if (member)
        viewer.membership = {
          userId: user.id,
          workspaceId: workspace.id,
          active: true,
          role: member.role,
        };
    }
  }
  return viewer;
}
export function createAgendaRouter({ store, roleService, personalTodoStore, reminders, dayOrders }) {
  const router = Router();
  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      res.locals.agendaViewer = await agendaViewer(req.auth.session.user, roleService, personalTodoStore);
      next();
    } catch (error) {
      next(error);
    }
  });
  router.get("/", async (req, res, next) => {
    try {
      const result = await listAgenda(store, res.locals.agendaViewer, req.query);
      if (dayOrders && req.query.view === "list" && result.items && result.workspaceId) {
        const orders = await visibleDayOrders(dayOrders, result.workspaceId, result.from, result.to, result.items);
        if (Object.keys(orders).length) result.orders = orders;
      }
      res.json(result);
    } catch (error) {
      next(error);
    }
  });
  if (reminders)
    router.get("/notice/:id", async (req, res, next) => {
      try {
        res.json(await reminders.detail(res.locals.agendaViewer, req.params.id));
      } catch (error) {
        next(error);
      }
    });
  router.get("/legacy/:kind/:id", async (req, res, next) => {
    try {
      const viewer = res.locals.agendaViewer;
      const { kind, id } = req.params;
      const todo = kind === "todo";
      check(
        todo ? /^[1-9]\d{0,19}$/.test(id) : kind === "calendar" && /^[\da-f-]{36}$/.test(id),
        "原编号无效",
      );
      const itemId = agendaSourceId(todo ? "todo/" + id : "calendar/" + viewer.userId + "/" + id);
      const data = await agendaDetail(store, viewer, itemId, { view: todo ? "list" : "calendar" });
      if (todo) check(data.workspaceId && data.workspaceId === req.query.workspaceId, "工作区已变化", 409);
      const day = data.fields.repeat === "none" ? "once" : (req.query.originalDate ?? data.fields.date);
      res.json(
        await agendaDetail(store, viewer, itemId, {
          view: todo ? "list" : "calendar",
          occurrenceKey: itemId + "/" + day,
        }),
      );
    } catch (error) {
      next(error);
    }
  });
  router.get("/:id", async (req, res, next) => {
    try {
      res.json(await agendaDetail(store, res.locals.agendaViewer, req.params.id, req.query));
    } catch (error) {
      next(error);
    }
  });
  for (const [method, path, action] of [
    ["post", "/", "create"],
    ["post", "/carryover", "carryover"],
    ["patch", "/:id", "update"],
    ["delete", "/:id", "delete"],
    ["put", "/:id/completion", "completion"],
  ])
    router[method](path, async (req, res, next) => {
      try {
        const cmd = { ...req.body, action, itemId: req.params.id };
        res.json(await mutateAgenda(store, res.locals.agendaViewer, cmd));
      } catch (error) {
        next(error);
      }
    });
  return router;
}
