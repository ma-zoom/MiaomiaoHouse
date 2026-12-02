import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createDocScheduleCalendarRouter } from "../src/docScheduleCalendarRoutes.js";
import { MemoryDocScheduleStore, MySqlDocScheduleStore } from "../src/docScheduleStore.js";

async function fixture() {
  const store = new MemoryDocScheduleStore();
  for (const [i, date] of ['2026-12-01', '2026-11-12', '2026-11-10', '2026-11-03', '2026-10-30', '2026-10-01'].entries()) {
    await store.create(7, { id: `d${i}`, schedule_date: date, record_type: 'daily', block_type: 'text', content: '正文不应出现在索引中', sequence: i });
  }
  await store.create(7, { id: 'second-row', schedule_date: '2026-11-12', block_type: 'todo', content: '完成', completed: true });
  await store.create(8, { id: 'other-user', schedule_date: '2026-11-11', block_type: 'text', content: '其他用户' });
  await store.create(7, { id: 'private', schedule_date: '2099-12-31', record_type: 'private_todo', block_type: 'todo' });
  await store.create(7, { id: 'weekly', schedule_date: '7026-11-09', record_type: 'weekly', period_start: '2026-11-09', block_type: 'text' });
  await store.create(7, { id: 'deleted', schedule_date: '2026-11-11', block_type: 'text' });
  await store.remove(7, 'deleted');
  const app = express();
  app.use((req, res, next) => { req.auth = { session: { user: { id: 7 } } }; next(); });
  app.use('/calendar', createDocScheduleCalendarRouter(store));
  return { store, app };
}

describe('daily date range for month navigation', () => {
  it('tracks only this user\'s live daily dates, including older history and future months', async () => {
    const store = new MemoryDocScheduleStore();
    for (const [id, date] of [['old', '2024-01-09'], ['future', '2027-03-07'], ['deleted', '2020-01-01'], ['private', '2099-12-31'], ['weekly', '7026-11-23']]) {
      await store.create(7, { id, schedule_date: date, content: id, block_type: 'todo' });
    }
    await store.remove(7, 'deleted');
    await store.create(8, { id: 'other-user', schedule_date: '1999-01-01', content: 'other' });
    expect(await store.getDateRange(7)).toEqual({ firstDate: '2024-01-09', lastDate: '2027-03-07' });
    await store.remove(7, 'old');
    expect(await store.getDateRange(7)).toEqual({ firstDate: '2027-03-07', lastDate: '2027-03-07' });
    await store.remove(7, 'future');
    expect(await store.getDateRange(7)).toEqual({ firstDate: null, lastDate: null });
  });
  it('uses a single user-scoped daily date query without ranking or content aggregation', async () => {
    const query = vi.fn(async () => [[{ firstDate: '2024-01-09', lastDate: '2027-03-07' }]]);
    expect(await new MySqlDocScheduleStore({ query }).getDateRange(7)).toEqual({ firstDate: '2024-01-09', lastDate: '2027-03-07' });
    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0][1]).toEqual({ userId: 7 });
    expect(query.mock.calls[0][0]).toMatch(/is_deleted = 0 AND record_type = 'daily'/);
  });
});

describe('mini calendar index', () => {
  it('returns the full requested month with distinct-date pagination and counts but no contents', async () => {
    const { app } = await fixture();
    const response = await request(app).get('/calendar?month=2026-11&pageSize=2').expect(200);
    expect(response.body).toEqual({ month: '2026-11', pageSize: 2, days: [
      { date: '2026-11-12', count: 2, page: 1 }, { date: '2026-11-10', count: 1, page: 2 }, { date: '2026-11-03', count: 1, page: 2 }
    ] });
    expect(JSON.stringify(response.body)).not.toContain('正文');
  });
  it('matches the report page for every indexed day and different page sizes', async () => {
    const { app, store } = await fixture();
    for (const pageSize of [1, 6, 10, 15]) {
      const { body } = await request(app).get(`/calendar?month=2026-10&pageSize=${pageSize}`).expect(200);
      for (const day of body.days) expect((await store.listPage(7, day.page, pageSize)).items.some(row => row.schedule_date === day.date)).toBe(true);
    }
  });
  it('returns empty months without creating a report or exposing weekly or private dates', async () => {
    const { app, store } = await fixture();
    const before = (await store.listCalendarDates(7)).length;
    for (const month of ['2027-01', '7026-11', '2099-12']) expect((await request(app).get(`/calendar?month=${month}`).expect(200)).body.days).toEqual([]);
    expect((await store.listCalendarDates(7)).length).toBe(before);
  });
  it.each(['', '?month=2026-00', '?month=2026-13', '?month=2026-1', '?month=0999-11', '?month=2026-11&pageSize=0', '?month=2026-11&pageSize=31', '?month=2026-11&pageSize=1.5', '?month=2026-11&pageSize=nope'])('rejects invalid input %s', async query => {
    const { app } = await fixture(); await request(app).get('/calendar' + query).expect(400);
  });
  it('only queries live daily dates for the authenticated user in MySQL', async () => {
    const query = vi.fn(async () => [[{ date: '2026-11-12', count: '3' }]]);
    expect(await new MySqlDocScheduleStore({ query }).listCalendarDates(7)).toEqual([{ date: '2026-11-12', count: 3 }]);
    expect(query.mock.calls[0][1]).toEqual({ userId: 7 });
    const sql = query.mock.calls[0][0];
    expect(sql).toMatch(/user_id = :userId AND is_deleted = 0 AND record_type = 'daily'/);
    expect(sql).toMatch(/GROUP BY schedule_date ORDER BY schedule_date DESC/);
    expect(sql).not.toMatch(/\bcontent\b/);
  });
});
