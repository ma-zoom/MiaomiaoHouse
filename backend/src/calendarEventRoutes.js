import { Router } from "express";
import { createHash } from "node:crypto";
import {
  addDays,
  cleanEvent,
  validDay,
  occursOn,
  occurrences,
  upcoming,
  minute,
  nowInChina,
  stamp,
} from "../../shared/calendarEvents.mjs";

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
const eventId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export async function saveCalendarEvent(store, userId, id, action, body, now = nowInChina()) {
  if (!eventId.test(id)) fail("日程编号无效");
  const { scope, version, originalDate } = body;
  if (!Number.isSafeInteger(version) || version < 0 || (action === "create") !== (version === 0))
    fail("日程版本无效");
  if (!["series", "single"].includes(scope) || (scope === "single" && (!validDay(originalDate) || !version)))
    fail("修改范围无效");
  const item = action === "delete" ? null : cleanEvent(body.event);
  if (scope === "single" && item && item.repeat !== "none") fail("单次修改不能设置重复");
  const hash = createHash("sha256")
    .update(JSON.stringify([action, scope, version, originalDate, item]))
    .digest("hex");
  const apply = async (current) => {
    if (current?.hash === hash) return { result: { id, version: current.version } };
    if (version && !current?.data) fail("日程已删除或不存在", 404);
    if ((current?.version ?? 0) !== version) fail("日程已在其他页面更新，请核对最新版本", 409);
    let data;
    if (scope === "single") {
      data = current.data;
      if (
        data.event.repeat === "none" ||
        !occursOn(data.event, originalDate) ||
        data.exceptions[originalDate] === null
      )
        fail("这次日程已不存在", 409);
      data.exceptions[originalDate] = item;
    } else if (item) {
      const previous = current?.data;
      const exceptions = {};
      if (
        previous &&
        previous.event.repeat === item.repeat &&
        previous.event.start.slice(0, 10) === item.start.slice(0, 10)
      ) {
        for (const [date, value] of Object.entries(previous.exceptions)) {
          if (occursOn(item, date)) exceptions[date] = value;
        }
      }
      data = { event: item, exceptions };
    } else data = null;
    const lastFired = current?.lastFired ?? null;
    const nextDue = data ? upcoming(data, Math.max(now, lastFired == null ? now : lastFired + 1)).at : null;
    return {
      record: { id, data, version: version + 1, hash, nextDue, lastFired },
      result: { id, version: version + 1 },
    };
  };
  try {
    return await store.change(userId, id, apply);
  } catch (error) {
    // 两个并发创建都读到空行时，让唯一键胜出的事务先完成，再比较请求摘要。
    if (["ER_DUP_ENTRY", "ER_LOCK_DEADLOCK"].includes(error.code)) return store.change(userId, id, apply);
    throw error;
  }
}

export async function calendarWindow(store, userId, from, to, summary) {
  if (
    !validDay(from) ||
    !validDay(to) ||
    to < from ||
    minute(to + "T00:00") - minute(from + "T00:00") > (summary ? 365 : 41) * 1440
  )
    fail("查询日期范围无效");
  const items = [],
    days = new Set();
  for (const row of await store.list(userId, from, to)) {
    const { event, exceptions } = row.data;
    for (const item of occurrences(row.data, from, to)) {
      if (summary) {
        const first = item.start.slice(0, 10);
        for (let d = first < from ? from : first; d && d <= to && d + "T00:00" < item.end; d = addDays(d, 1))
          days.add(d);
      } else {
        items.push({
          ...item,
          id: row.id,
          version: row.version,
          series: event.repeat === "none" ? null : event,
          exceptionCount: Object.keys(exceptions).length,
        });
      }
    }
  }
  return summary
    ? { days: [...days].sort() }
    : { items: items.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id)) };
}

export function createCalendarEventRouter(store) {
  const router = Router();
  router.get("/", async (req, res, next) => {
    try {
      const { from, to, summary } = req.query;
      res
        .set("Cache-Control", "no-store")
        .json(await calendarWindow(store, req.auth.session.user.id, from, to, summary === "1"));
    } catch (error) {
      next(error);
    }
  });
  router.get("/:id", async (req, res, next) => {
    try {
      if (!eventId.test(req.params.id)) fail("日程编号无效");
      const row = await store.get(req.auth.session.user.id, req.params.id);
      if (!row?.data) fail("日程已删除或不存在", 404);
      res.set("Cache-Control", "no-store").json({ version: row.version, ...row.data });
    } catch (error) {
      next(error);
    }
  });
  for (const [method, action] of [
    ["post", "create"],
    ["put", "edit"],
    ["delete", "delete"],
  ]) {
    router[method](action === "create" ? "/" : "/:id", async (req, res, next) => {
      try {
        const body = req.body ?? {};
        const id = action === "create" ? body.id : req.params.id;
        if (typeof id !== "string") fail("日程编号无效");
        res.json(await saveCalendarEvent(store, req.auth.session.user.id, id, action, body));
      } catch (error) {
        next(error);
      }
    });
  }
  return router;
}

export async function dispatchCalendarReminders({ store, notificationStore, canNotify, now = nowInChina() }) {
  await notificationStore.ensureSchema();
  for (const { userId, id } of await store.due(now)) {
    const permitted = await canNotify(userId);
    await store.change(userId, id, async (row, connection) => {
      if (!row?.data || row.nextDue == null || row.nextDue > now) return {};
      // 服务中断后跳过已经结束的旧日程，正在进行或还没开始的仍可补发。
      let cursor = row.nextDue;
      let next = upcoming(row.data, cursor);
      while (next.at != null && next.at <= now) {
        if (permitted)
          for (const item of next.items) {
            if (item.end <= stamp(now)) continue;
            const day = item.start.slice(0, 10);
            await notificationStore.create(
              {
                userId,
                type: "calendar_reminder",
                title: "日程提醒",
                body:
                  (item.allDay ? "全天" : item.start.slice(11)) +
                  " · " +
                  item.title +
                  (item.location ? " · " + item.location : ""),
                todoDate: day,
              },
              connection,
            );
          }
        row.lastFired = next.at;
        cursor = next.at + 1;
        next = upcoming(row.data, cursor);
      }
      row.nextDue = next.at;
      return { record: row };
    });
  }
}
export function startCalendarScheduler(options) {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      await dispatchCalendarReminders(options);
    } catch (error) {
      console.error("日程提醒投递失败", error.message);
    } finally {
      running = false;
    }
  }
  const timer = options.enabled ? setInterval(tick, 60000) : null;
  timer?.unref();
  return { tick, stop: () => clearInterval(timer) };
}
