import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { orderedTodos } from "../../shared/todoOrder.mjs";
import { nowInChina, stamp } from "../../shared/calendarEvents.mjs";
import { listAgenda, mutateAgenda } from "./agendaService.js";
import { hashToken } from "./sessionService.js";
import { pickupSnapshot } from "./pickupCodeStore.js";
import { createWatchLinkCipher } from "./watchLinkCipher.js";

const linkLifetime = 180 * 86400000;
const invalidLink = "链接已失效，请在个人待办中重新生成。";
const watchDir = fileURLToPath(new URL("./watch/", import.meta.url));

function check(condition, status, message) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

function limited() {
  const clients = new Map();
  let until = 0;
  return (req, res, next) => {
    if (Date.now() >= until) {
      clients.clear();
      until = Date.now() + 60000;
    }
    const count = (clients.get(req.ip) || 0) + 1;
    if (count > 120 || (count === 1 && clients.size >= 10000)) {
      return res.status(429).json({ message: "操作频繁，请稍后刷新。" });
    }
    clients.set(req.ip, count);
    next();
  };
}

function handle(action) {
  return (req, res, next) => action(req, res, next).catch(next);
}

function validateBody(req, keys) {
  check(req.body && !Array.isArray(req.body) && keys.length === Object.keys(req.body).length &&
    keys.every(key => Object.hasOwn(req.body, key)), 400, "请求参数不正确。");
}

export function createWatchTodoRouter({ links, persistentTodoStore, pickupStore, dayOrders, todos, agenda, roleService, userService, requireAuth, requireMenuAccess }) {
  const router = Router();
  const cipher = createWatchLinkCipher();
  router.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    });
    if (Object.keys(req.query).length) return res.status(400).json({ message: "请使用完整的手表链接。" });
    next();
  });
  // 强制刷新只为这三个静态文件提供新路径，数据和授权接口仍使用原地址。
  for (const [route, name] of [["/", "index.html"], ["/watch.css", "watch.css"], ["/watch.js", "watch.js"]]) {
    router.get([route, "/refresh/:stamp(\\d{13})" + route, "/debug" + route], (req, res) => {
      // 相对资源地址需要以目录结尾，兼容没有尾斜杠的旧书签。
      if (name === "index.html" && !req.originalUrl.split("?")[0].endsWith("/")) {
        return res.redirect(req.baseUrl + (req.path === "/" ? "" : req.path) + "/");
      }
      res.sendFile(name, { root: watchDir, cacheControl: false });
    });
  }
  for (const name of ["bounds.js", "bounds.css"]) {
    router.get("/debug/" + name, (_req, res) => res.sendFile(name, { root: watchDir, cacheControl: false }));
  }

  // 只有主站会话可以配置授权。链接本身不能换取会话，也不能读取设置。
  const admin = Router();
  router.use("/link", requireAuth, requireMenuAccess("personal-todo"), admin);

  async function currentLink(user) {
    const workspace = await todos.getActiveWorkspaceForUser(user);
    const link = await links.get(user.id);
    const state = !link ? "none" : link.expiresAt <= Date.now() ? "expired"
      : link.workspaceId !== workspace.id || !["owner", "editor"].includes(workspace.memberRole) ? "changed" : "active";
    return { workspace, link, state };
  }

  admin.get("/", handle(async (req, res) => {
    const { workspace, link, state } = await currentLink(req.auth.session.user);
    res.json({
      state, workspaceId: workspace.id, shared: workspace.isShared,
      allowComplete: state === "active" && link.allowComplete,
      includePickups: state === "active" && !!link.includePickups,
      canReveal: state === "active" && !!link.ciphertext,
      expiresAt: link?.expiresAt ?? null
    });
  }));

  // 只有本人主动查看或复制时才返回原凭证。清单和到期时间用于识别其他设备上的变更。
  admin.post("/reveal", handle(async (req, res) => {
    validateBody(req, ["workspaceId", "expiresAt"]);
    const { link, state } = await currentLink(req.auth.session.user);
    check(state === "active" && req.body.workspaceId === link.workspaceId && req.body.expiresAt === link.expiresAt,
      409, "链接状态已变化，请重新打开手表访问。");
    check(link.ciphertext, 422, "请在手表上用原书签刷新一次，再查看链接。");
    try {
      res.json({ token: cipher.open(link) });
    } catch {
      res.status(503).json({ message: "链接暂时无法读取，原书签仍可使用。请联系管理员检查手表链接密钥。" });
    }
  }));

  admin.post("/", handle(async (req, res) => {
    const fields = ["workspaceId", "allowComplete", "confirmShared"];
    if (req.body?.includePickups !== undefined) fields.push("includePickups");
    validateBody(req, fields);
    const includePickups = req.body.includePickups ?? false;
    check(typeof includePickups === "boolean", 400, "请选择是否展示取件码。");
    const { workspaceId, allowComplete, confirmShared } = req.body;
    check(typeof allowComplete === "boolean" && typeof confirmShared === "boolean", 400, "请选择访问权限。");
    const user = req.auth.session.user;
    const workspace = await todos.getActiveWorkspaceForUser(user);
    check(workspace.id === workspaceId, 409, "清单已切换，请重新打开设置。");
    check(!workspace.isShared || confirmShared, 403, "请确认手表将访问共同待办。");
    const token = randomBytes(32).toString("base64url");
    const expiresAt = Date.now() + linkLifetime;
    const link = { userId: Number(user.id), workspaceId, hash: hashToken(token), allowComplete, includePickups, expiresAt };
    try {
      link.ciphertext = cipher.seal(link, token);
    } catch {
      return res.status(503).json({ message: "无法安全保存链接，请联系管理员检查手表链接密钥。原有链接未更改。" });
    }
    await links.issue(link);
    res.status(201).json({ token, expiresAt, allowComplete, includePickups });
  }));
  admin.post("/pickups", handle(async (req, res) => {
    validateBody(req, ["workspaceId", "expiresAt", "enabled"]);
    const { workspaceId, expiresAt, enabled } = req.body;
    const { link, state } = await currentLink(req.auth.session.user);
    check(typeof enabled === "boolean", 400, "请选择是否展示取件码。");
    check(state === "active" && workspaceId === link.workspaceId && expiresAt === link.expiresAt &&
      await links.setPickups(link, enabled), 409, "链接状态已变化，请重新打开手表访问。");
    res.sendStatus(204);
  }));
  admin.post("/read-only", handle(async (req, res) => {
    await links.restrict(req.auth.session.user.id);
    res.sendStatus(204);
  }));
  admin.delete("/", handle(async (req, res) => {
    await links.revoke(req.auth.session.user.id);
    res.sendStatus(204);
  }));

  const watch = Router();
  router.use("/todos", limited(), watch);
  watch.use(handle(async (req, res, next) => {
    const token = /^Watch ([\w-]{43})$/.exec(req.get("Authorization") || "")?.[1];
    const link = token && await links.find(hashToken(token));
    check(link && link.expiresAt > Date.now(), 401, invalidLink);
    const user = await userService.validateUserActive(link.userId);
    check(user && await roleService.userCanAccessMenu(user, "personal-todo"), 401, invalidLink);
    const workspace = await todos.getActiveWorkspaceForUser(user, { readOnly: true });
    check(workspace?.id === link.workspaceId && ["owner", "editor"].includes(workspace.memberRole), 401, invalidLink);
    const viewer = { userId: link.userId, canReadCalendar: false, canReadTodos: true, workspace };
    if (workspace.isShared) {
      viewer.membership = { userId: link.userId, workspaceId: workspace.id, active: true, role: workspace.memberRole };
    }
    res.locals.watch = { link, viewer, date: stamp(nowInChina()).slice(0, 10) };
    next();
  }));

  // 读取与写入共用同一数据范围。统一事项模式只取当前工作区的当日待办。
  async function today({ link, viewer, date }, sort = false) {
    const order = sort ? (await dayOrders.read(link.workspaceId, date, date))[0] : null;
    if (agenda) {
      const result = await listAgenda(agenda, viewer, { view: "list", from: date, to: date });
      check(result.workspaceId === String(link.workspaceId), 401, invalidLink);
      const items = result.items.filter(item => item.workspaceId === result.workspaceId && item.date === date &&
        item.kind === "date" && item.repeat === "none");
      return orderedTodos(items, order?.ids).map(item => ({
        id: item.itemId, revision: item.version, instanceVersion: item.instanceVersion,
        title: item.title, done: item.status === "done",
        since: item.carryoverSince, reminder: item.reminder?.at ?? null
      }));
    }
    const items = await todos.list(link.workspaceId, date, date);
    return orderedTodos(items, order?.ids).map(item => ({
      id: String(item.id), revision: item.revision, instanceVersion: 0,
      title: item.content, done: item.completed, since: item.carryover_since, reminder: item.remind_at
    }));
  }

  watch.get("/", handle(async (req, res) => {
    const ctx = res.locals.watch;
    const [items, persistent, pickups] = await Promise.all([
      today(ctx, true), persistentTodoStore.list(ctx.link.workspaceId),
      ctx.link.includePickups ? pickupSnapshot(pickupStore, ctx.link.workspaceId) : null
    ]);
    // 升级前只有摘要。仅在旧书签通过权限检查并成功读取清单后补存，不改变原有授权。
    if (!ctx.link.ciphertext) {
      try {
        const token = req.get("Authorization").slice("Watch ".length);
        await links.backfill(ctx.link, cipher.seal(ctx.link, token));
      } catch {
        console.warn("手表旧链接补存失败，保留原有访问权限，下次读取时重试。");
      }
    }
    res.json({
      date: ctx.date, shared: ctx.viewer.workspace.isShared, allowComplete: ctx.link.allowComplete,
      pickupItems: pickups?.items ?? [], pickupRefreshAfter: pickups?.refreshAfter,
      items, persistentItems: persistent.map(row => ({ title: row.content }))
    });
  }));

  watch.post("/pickups/:id/complete", handle(async (req, res) => {
    const { link } = res.locals.watch;
    check(link.includePickups && link.allowComplete, 403, "当前链接无法标记取件，请刷新。");
    validateBody(req, ["revision"]);
    const { revision } = req.body;
    check(/^pickup-[1-9]\d{0,19}$/.test(req.params.id) && Number.isSafeInteger(revision) && revision > 0,
      400, "取件操作无效。");
    await pickupStore.write(link.workspaceId, link.userId, {
      type: "complete", revision, id: req.params.id.slice(7)
    });
    res.sendStatus(204);
  }));

  watch.post("/:id/complete", handle(async (req, res) => {
    const ctx = res.locals.watch;
    const { link, viewer } = ctx;
    check(link.allowComplete, 403, "只读链接无法完成待办。");
    validateBody(req, ["revision", "instanceVersion"]);
    const item = (await today(ctx)).find(row => row.id === req.params.id);
    check(item, 404, "待办不在今天的清单中。");
    if (item.done) return res.sendStatus(204);
    check(req.body.revision === item.revision && req.body.instanceVersion === item.instanceVersion,
      409, "待办已更新，请刷新后核对。");
    if (agenda) {
      await mutateAgenda(agenda, viewer, {
        action: "completion", status: "done", view: "list", scope: "single",
        itemId: item.id, occurrenceKey: item.id + "/once", expectedWorkspaceId: String(link.workspaceId),
        version: item.revision, instanceVersion: item.instanceVersion, requestId: randomUUID()
      });
    } else {
      const updated = await todos.update(link.workspaceId, link.userId, Number(item.id), {
        revision: item.revision, completed: true
      });
      check(updated, 404, "待办已移除。");
    }
    res.sendStatus(204);
  }));

  router.use((error, _req, res, _next) => {
    const status = error.status || 500;
    res.status(status).json({ message: status >= 500 ? "暂时无法访问待办，请重试。" :
      status === 409 && res.locals.watch ? "清单已变化，请刷新后核对。" : error.message });
  });
  return router;
}
