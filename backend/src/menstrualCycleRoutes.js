import { randomBytes, createHash } from "node:crypto";
import { cycleError, MENSTRUAL_MENU_KEY } from "./menstrualCycleService.js";

export function registerMenstrualCycleRoutes(app, { requireAuth, requireMenuAccess, service, authenticate, limiter, now = () => new Date() }) {
  const prefix = "/api/menstrual-cycle";
  const clearProofs = new Map();
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  const handler = (action) => async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try { return await action(req, res, Number(req.auth.session.user.id)); }
    catch (error) {
      if (error.status && error.status < 500) return res.status(error.status).json({ message: error.message, code: error.code, field: error.field });
      // Never forward request bodies, SQL parameters or health values to the global logger.
      return res.status(500).json({ message: "经期记录暂时无法保存或读取，请稍后重试。", code: "cycle_service_unavailable" });
    }
  };
  app.use(prefix, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  const allowed = [requireAuth, requireMenuAccess(MENSTRUAL_MENU_KEY)];
  app.get(`${prefix}/settings`, ...allowed, handler(async (_req, res, uid) => res.json(await service.settings(uid))));
  app.put(`${prefix}/settings`, ...allowed, handler(async (req, res, uid) => res.json(await service.updateSettings(uid, req.body))));
  app.get(`${prefix}/summary`, ...allowed, handler(async (_req, res, uid) => res.json(await service.summary(uid))));
  app.get(`${prefix}/calendar`, ...allowed, handler(async (req, res, uid) => res.json(await service.calendar(uid, req.query.from, req.query.to))));
  app.get(`${prefix}/periods`, ...allowed, handler(async (req, res, uid) => res.json(await service.history(uid, req.query))));
  app.post(`${prefix}/periods`, ...allowed, handler(async (req, res, uid) => res.status(201).json(await service.createPeriod(uid, req.body))));
  app.get(`${prefix}/periods/:id`, ...allowed, handler(async (req, res, uid) => res.json(await service.period(uid, req.params.id))));
  app.patch(`${prefix}/periods/:id`, ...allowed, handler(async (req, res, uid) => res.json(await service.updatePeriod(uid, req.params.id, req.body))));
  app.delete(`${prefix}/periods/:id`, ...allowed, handler(async (req, res, uid) => res.json(await service.deletePeriod(uid, req.params.id, req.body))));
  app.get(`${prefix}/daily-logs/:date`, ...allowed, handler(async (req, res, uid) => res.json({ item: await service.daily(uid, req.params.date) })));
  app.put(`${prefix}/daily-logs/:date`, ...allowed, handler(async (req, res, uid) => res.json(await service.saveDaily(uid, req.params.date, req.body))));
  app.delete(`${prefix}/daily-logs/:date`, ...allowed, handler(async (req, res, uid) => res.json(await service.deleteDaily(uid, req.params.date, req.body))));

  // Always available to the owner, including after menu access is revoked.
  app.post(`${prefix}/clear-proof`, requireAuth, handler(async (req, res, uid) => {
    const key = `cycle-clear:${uid}:${req.ip}`;
    const limit = limiter.check(key);
    if (limit.limited) { res.set("Retry-After", String(limit.retryAfterSeconds)); throw cycleError("验证尝试过多，请稍后再试。", 429, "rate_limited"); }
    const result = await authenticate({ username: req.auth.session.user.username, password: String(req.body?.password || ""), dynamicToken: String(req.body?.dynamicToken || "") });
    if (!result.ok || Number(result.user?.id) !== uid) {
      limiter.recordFailure(key);
      throw cycleError("身份验证失败，请检查密码和动态令牌。", 403, "reauth_failed");
    }
    limiter.recordSuccess(key);
    const time = now().getTime();
    for (const [proofKey, proof] of clearProofs) if (proof.expires <= time || proof.userId === uid) clearProofs.delete(proofKey);
    if (clearProofs.size >= 1000) throw cycleError("验证服务繁忙，请稍后重试。", 429, "rate_limited");
    const profile = await service.settings(uid);
    const proof = randomBytes(32).toString("base64url");
    clearProofs.set(digest(proof), { userId: uid, session: req.auth.session.tokenHash || digest(req.auth.token), generation: profile.dataGeneration, expires: time + 120000 });
    res.json({ proof, dataGeneration: profile.dataGeneration, expiresInSeconds: 120 });
  }));
  app.delete(`${prefix}/data`, requireAuth, handler(async (req, res, uid) => {
    const key = digest(String(req.body?.proof || ""));
    const proof = clearProofs.get(key);
    if (!proof || proof.userId !== uid || proof.session !== (req.auth.session.tokenHash || digest(req.auth.token)) || proof.expires <= now().getTime()) throw cycleError("请重新验证本人身份后再清除。", 403, "proof_expired");
    if (req.body?.confirmation !== "清除本人经期数据") throw cycleError("请准确输入清除确认文字。", 400, "confirmation_required", "confirmation");
    clearProofs.delete(key);
    res.json(await service.clear(uid, { dataGeneration: proof.generation }));
  }));
}
