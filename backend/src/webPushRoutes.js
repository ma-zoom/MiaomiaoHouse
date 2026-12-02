import { validatePushEndpoint, validatePushSubscription } from "./webPushService.js";
import { describeWebPushError, logWebPushFailure } from "./webPushErrors.js";

export function registerWebPushRoutes(app, { requireAuth, store, service, logger = console }) {
  const handler = (action) => async (req, res, next) => {
    try { await action(req, res); }
    catch (error) {
      if (error.status && error.status < 500) return res.status(error.status).json({ message: error.message });
      return next(error);
    }
  };
  async function requireEnabled(res) {
    const status = await service.status();
    if (!status.enabled) { res.status(503).json({ message: status.message }); return false; }
    return true;
  }
  app.get("/api/notification-push", requireAuth, handler(async (_req, res) => {
    res.set("Cache-Control", "no-store").json(await service.status());
  }));
  app.post("/api/notification-push/current", requireAuth, handler(async (req, res) => {
    const status = await service.status();
    if (!status.enabled) return res.json({ subscribed: false, ...status });
    const endpoint = validatePushEndpoint(req.body?.endpoint);
    const current = await store.current(req.auth.session.user.id, endpoint);
    res.set("Cache-Control", "no-store").json({ subscribed: !!current, ...status });
  }));
  app.put("/api/notification-push/current", requireAuth, handler(async (req, res) => {
    if (!(await requireEnabled(res))) return;
    const subscription = validatePushSubscription(req.body?.subscription);
    await store.save(req.auth.session.user.id, subscription);
    res.json({ success: true });
  }));
  app.delete("/api/notification-push/current", requireAuth, handler(async (req, res) => {
    const endpoint = validatePushEndpoint(req.body?.endpoint);
    await store.disable(req.auth.session.user.id, endpoint);
    res.json({ success: true });
  }));
  app.post("/api/notification-push/test", requireAuth, handler(async (req, res) => {
    if (!(await requireEnabled(res))) return;
    const userId = req.auth.session.user.id;
    const endpoint = validatePushEndpoint(req.body?.endpoint);
    const current = await store.current(userId, endpoint);
    if (!current) return res.status(404).json({ message: "请先在本设备开启通知。" });
    if (!(await store.reserveTest(current.id, userId, current.bindingVersion))) {
      return res.status(429).json({ message: "测试通知每分钟最多发送一次。" });
    }
    try {
      await service.send(current.subscription, {
        title: "设备通知测试", body: "通知已开启，待办到期后会在这里提醒你。",
        tag: "ma-push-test", url: "/personal-todo"
      }, { ttl: 60 });
      res.json({ success: true, message: "已提交推送服务，请检查本设备通知。" });
    } catch (error) {
      const failure = describeWebPushError(error, current.subscription.endpoint);
      logWebPushFailure(logger, "test", failure);
      if (failure.subscriptionExpired) {
        await store.invalidate(current.id, current.bindingVersion);
      }
      res.status(failure.httpStatus).json({ message: failure.message, code: failure.code,
        serviceHost: failure.serviceHost, upstreamStatus: failure.upstreamStatus });
    }
  }));
}
