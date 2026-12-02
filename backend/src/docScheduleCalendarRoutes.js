import { Router } from "express";

export function createDocScheduleCalendarRouter(store) {
  const router = Router();
  router.get("/", async (req, res, next) => {
    const month = String(req.query.month || "");
    const rawSize = String(req.query.pageSize ?? "6");
    const pageSize = Number(rawSize);
    if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month) || !/^\d+$/.test(rawSize) || pageSize < 1 || pageSize > 30) {
      return res.status(400).json({ message: "月份或分页数量不正确。" });
    }
    try {
      // Rank distinct dates, not rows, so calendar jumps use the same pagination as the report.
      const dates = await store.listCalendarDates(req.auth.session.user.id);
      const days = dates.flatMap((item, index) => item.date.startsWith(month + "-")
        ? [{ date: item.date, count: item.count, page: Math.floor(index / pageSize) + 1 }] : []);
      return res.json({ month, pageSize, days });
    } catch (error) { return next(error); }
  });
  return router;
}
