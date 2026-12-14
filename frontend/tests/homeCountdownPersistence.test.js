import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { computed, effectScope, nextTick, reactive, ref, watch } from "vue";
import { annualRule } from "../src/utils/calendarHolidays.js";
import { getScopedStorageItem, getScopedStorageKey, setScopedStorageItem } from "../src/utils/userStorage.js";
import { DEFAULT_WORK_SCHEDULE, WORK_SALARY_MODES, cloneWorkSchedule, validateWorkSchedule, normalizeWorkSchedule, normalizeWorkPreferences } from "../../shared/workPreferences.mjs";
import { calculateWorkEarnings, formatWorkMoney, formatWorkedDuration } from "../src/utils/workEarnings.js";
import { calculateWorkProgressSegments } from "../src/utils/workProgress.js";

const source = fs.readFileSync(new URL("../src/components/ClockHome.vue", import.meta.url), "utf8");
const script = source.slice(source.indexOf("const WORK_SCHEDULE_STORAGE_KEY"), source.indexOf("// ==================== 极速记账浮层逻辑"));
const skippedKey = "ma-skipped-overtime-dates";
const scheduleKey = "ma-work-schedule-config";
let savedWindow;
let entries;
let accounts;
let apiGet;
let apiSave;

beforeEach(() => {
  savedWindow = globalThis.window;
  entries = new Map();
  accounts = new Map();
  apiGet = async token => ({ preferences: structuredClone(accounts.get(token.toLowerCase()) ?? null) });
  apiSave = async (token, body) => {
    const key = token.toLowerCase();
    const input = normalizeWorkPreferences(body);
    if ((accounts.get(key)?.revision ?? 0) !== input.revision) throw Object.assign(new Error("settings conflict"), { status: 409 });
    const preferences = { ...structuredClone(input), revision: input.revision + 1 };
    accounts.set(key, preferences);
    return { preferences: structuredClone(preferences) };
  };
  globalThis.window = {
    localStorage: {
      getItem: key => entries.get(String(key)) ?? null,
      setItem: (key, value) => entries.set(String(key), String(value)),
      removeItem: key => entries.delete(String(key))
    }
  };
});

afterEach(() => {
  if (savedWindow === undefined) delete globalThis.window;
  else globalThis.window = savedWindow;
});

async function createHome(t, username = "Alice", now = "2026-09-24T15:09:45", { initialize = true } = {}) {
  class TestDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
  }
  const props = reactive({ storageScope: username, sessionToken: username });
  const holidayOverrides = ref([]);
  const context = vm.createContext({
    Date: TestDate, console, ref, computed, watch, nextTick, props,
    getScopedStorageItem, setScopedStorageItem,
    calculateWorkEarnings, formatWorkMoney, formatWorkedDuration,
    calculateWorkProgressSegments,
    useMobileVisualViewport: () => ({ style: computed(() => ({})), active: ref(false), compact: ref(false) }),
    DEFAULT_WORK_SCHEDULE, WORK_SALARY_MODES, cloneWorkSchedule, validateWorkSchedule, normalizeWorkSchedule,
    getCurrentUserWorkPreferences: (...args) => apiGet(...args),
    updateCurrentUserWorkPreferences: (...args) => apiSave(...args),
    currentTime: ref(new TestDate()), holidayOverrides, annualRule,
    rules: computed(() => new Map(holidayOverrides.value.map((item) => [item.date, item]))),
    showAppToast() {},
    formatDateKey: date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
  });
  const scope = effectScope();
  scope.run(() => vm.runInContext(script, context));
  t.after(() => scope.stop());
  const run = code => vm.runInContext(code, context);
  if (initialize) await run("loadWorkPreferences()");
  const settle = async () => { for (let i = 0; i < 20; i++) await nextTick(); };
  return { props, run, settle, stop: () => scope.stop(), info: () => run("workDashboardInfo.value") };
}

test("skip and restore survive a fresh home instance using the real storage helper", async t => {
  const home = await createHome(t);
  assert.equal(home.info().isOvertimeToday, true);
  await home.run("toggleSkipTodayOvertime()");
  assert.equal(home.info().isTodayOvertimeSkipped, true);
  assert.deepEqual(JSON.parse(getScopedStorageItem(skippedKey, "Alice")), ["2026-09-24"]);
  assert.equal(accounts.get("alice").skippedOvertimeDates[0], "2026-09-24");
  home.stop();

  const refreshed = await createHome(t);
  assert.equal(refreshed.info().isTodayOvertimeSkipped, true);
  assert.equal(refreshed.info().isOvertimeToday, false);
  assert.equal(await refreshed.run("workDashboardDisplay.value.target"), "18:00 下班");
  await refreshed.run("toggleSkipTodayOvertime()");
  assert.deepEqual(JSON.parse(getScopedStorageItem(skippedKey, "Alice")), []);
  refreshed.stop();
  assert.equal((await createHome(t)).info().isOvertimeToday, true);
});

test("skip is isolated by account and reloaded when the signed-in account changes", async t => {
  const home = await createHome(t);
  await home.run("toggleSkipTodayOvertime()");
  assert.equal((await createHome(t, "Bob")).info().isTodayOvertimeSkipped, false);
  home.props.storageScope = "Bob";
  home.props.sessionToken = "Bob";
  await nextTick();
  await home.settle();
  assert.equal(home.info().isTodayOvertimeSkipped, false);
  home.props.storageScope = "Alice";
  home.props.sessionToken = "Alice";
  await nextTick();
  await home.settle();
  assert.equal(home.info().isTodayOvertimeSkipped, true);
});

test("custom working hours and overtime schedule survive a refresh", async t => {
  const home = await createHome(t);
  await home.run('workScheduleForm.value = { ...workScheduleForm.value, workStart: "08:10", workEnd: "17:40", overtimeEnd: "21:10", overtimeDays: [2, 4] }; saveWorkSchedule()');
  const saved = JSON.parse(getScopedStorageItem(scheduleKey, "Alice"));
  assert.equal(saved.workEnd, "17:40");
  assert.deepEqual(saved.overtimeDays, [2, 4]);
  home.stop();
  const refreshed = await createHome(t);
  assert.equal(await refreshed.run("workSchedule.value.overtimeEnd"), "21:10");
  assert.equal(refreshed.info().workRangeText, "08:10~21:10");
  await refreshed.run("toggleSkipTodayOvertime()");
  assert.equal(await (await createHome(t)).run("workDashboardDisplay.value.target"), "17:40 下班");
  assert.equal(await (await createHome(t, "Bob")).run("workSchedule.value.workEnd"), "18:00");
});

test("skipping today does not skip a later scheduled overtime day", async t => {
  await (await createHome(t)).run("toggleSkipTodayOvertime()");
  const nextOvertimeDay = await createHome(t, "Alice", "2026-09-28T15:00:00");
  assert.equal(nextOvertimeDay.info().isScheduledOvertimeDay, true);
  assert.equal(nextOvertimeDay.info().isTodayOvertimeSkipped, false);
  assert.equal(nextOvertimeDay.info().isOvertimeToday, true);
});


test("actual statutory holiday metadata must produce a rest day", async t => {
  assert.equal((await createHome(t, "Alice", "2026-09-25T10:00:00")).info().isWorkday, false);
});

test("company holiday overrides use the API date/type fields", async t => {
  const home = await createHome(t);
  await home.run('holidayOverrides.value = [{date: "2026-09-24", type: "holiday", name: "公司请假"}]');
  assert.equal(home.info().isWorkday, false);
});

test("weekend workday override takes priority over the weekend", async t => {
  const home = await createHome(t, "Alice", "2026-09-20T10:00:00");
  await home.run('holidayOverrides.value = [{date: "2026-09-20", type: "workday", name: "补班"}]');
  assert.equal(home.info().isWorkday, true);
});

test("valid 09:00 legacy-looking user preferences are not silently reset", async t => {
  setScopedStorageItem(scheduleKey, "Alice", JSON.stringify({workStart:"09:00", workEnd:"18:00", lunchStart:"12:00", lunchEnd:"13:00", overtimeEnabled:false}));
  const home = await createHome(t);
  assert.equal(await home.run("workSchedule.value.workStart"), "09:00");
  assert.equal(await home.run("workSchedule.value.overtimeEnabled"), false);
});

test("invalid ordering must not replace the applied schedule", async t => {
  const home = await createHome(t);
  await home.run('workScheduleForm.value.workEnd = "07:00"; saveWorkSchedule()');
  assert.equal(await home.run("workSchedule.value.workEnd"), "18:00");
  assert.equal(getScopedStorageItem(scheduleKey, "Alice"), null);
});

test("database failure must not claim an in-memory skip was persisted", async t => {
  const home = await createHome(t);
  apiSave = async () => { throw new Error("database unavailable"); };
  await home.run("toggleSkipTodayOvertime()");
  assert.equal(home.info().isTodayOvertimeSkipped, false);
});

test("failed settings persistence retains the previous schedule", async t => {
  const home = await createHome(t);
  apiSave = async () => { throw new Error("database unavailable"); };
  await home.run('workScheduleForm.value.workEnd = "17:40"; saveWorkSchedule()');
  assert.equal(await home.run("workSchedule.value.workEnd"), "18:00");
});

test("a gap before dinner is not reported as an already finished overtime day", async t => {
  setScopedStorageItem(scheduleKey, "Alice", JSON.stringify({dinnerStart:"18:30", dinnerEnd:"19:00", overtimeStart:"19:15"}));
  const home = await createHome(t, "Alice", "2026-09-24T18:10:00");
  assert.notEqual(home.info().phase, "off_work");
  assert.equal(home.info().countdownHighlight, "20分钟");
});

test("dinner end is an effective boundary when overtime starts later", async t => {
  setScopedStorageItem(scheduleKey, "Alice", JSON.stringify({dinnerEnd:"18:30", overtimeStart:"19:00"}));
  const home = await createHome(t, "Alice", "2026-09-24T18:15:00");
  assert.equal(home.info().countdownHighlight, "15分钟");
});


for (const [field, value] of [
  ["workStart", "25:00"], ["lunchStart", "07:00"], ["lunchEnd", "11:00"],
  ["lunchEnd", "19:00"], ["dinnerStart", "17:00"], ["dinnerEnd", "17:00"],
  ["overtimeStart", "18:30"], ["overtimeEnd", "18:00"]
]) {
  test(`reject invalid ${field}=${value} without saving`, async t => {
    const home = await createHome(t);
    await home.run(`workScheduleForm.value.${field} = "${value}"; saveWorkSchedule()`);
    assert.equal(getScopedStorageItem(scheduleKey, "Alice"), null);
    assert.ok(await home.run("workScheduleError.value.length") > 0);
  });
}

test("all default phase boundaries and remaining times agree", async t => {
  const home = await createHome(t);
  for (const [time, phase, remaining] of [
    ["08:29:59", "before_work", "1分钟"], ["08:30:00", "morning_work", "3小时30分"],
    ["11:59:59", "morning_work", "1分钟"], ["12:00:00", "lunch_break", "1小时30分"],
    ["13:29:59", "lunch_break", "1分钟"], ["13:30:00", "afternoon_work", "4小时30分"],
    ["17:59:59", "afternoon_work", "1分钟"], ["18:00:00", "dinner_break", "1小时0分"],
    ["18:59:59", "dinner_break", "1分钟"], ["19:00:00", "overtime_work", "1小时30分"],
    ["20:10:00", "almost_off", "20分钟"], ["20:30:00", "off_work", "自由时光开启"]
  ]) {
    await home.run(`currentTime.value = new Date("2026-09-24T${time}")`);
    assert.equal(home.info().phase, phase, time);
    assert.equal(home.info().countdownHighlight, remaining, time);
  }
});

test("progress is monotonic, bounded, starts at zero and freezes during breaks", async t => {
  const home = await createHome(t);
  let previous = 0;
  let lunchProgress, dinnerProgress;
  for (let minute = 0; minute < 1440; minute++) {
    await home.run(`currentTime.value = new Date(2026, 8, 24, 0, ${minute}, 0)`);
    const progress = home.info().progressPercent;
    assert.ok(Number.isFinite(progress) && progress >= previous && progress <= 100, String(minute));
    if (minute === 510) assert.equal(progress, 0);
    if (minute === 720) lunchProgress = progress;
    if (minute > 720 && minute < 810) assert.equal(progress, lunchProgress);
    if (minute === 1080) dinnerProgress = progress;
    if (minute > 1080 && minute < 1140) assert.equal(progress, dinnerProgress);
    previous = progress;
  }
});

test("whole-day progress uses final off time while the countdown still points to the next break", async t => {
  const home = await createHome(t, "Alice", "2026-09-24T17:17:47");
  assert.equal(home.run("workDashboardDisplay.value.target"), "18:00 休息");
  assert.equal(home.run("workDashboardDisplay.value.offTarget"), "20:30 下班");
  assert.equal(home.run("workEarnings.value.workedSeconds"), 7 * 3600 + 17 * 60 + 47);
  assert.equal(home.run("workEarnings.value.targetSeconds"), 9.5 * 3600);
  assert.equal(home.run("workDashboardDisplay.value.progress"), 77);
  await home.run("toggleSkipTodayOvertime()");
  assert.equal(home.run("workDashboardDisplay.value.offTarget"), "18:00 下班");
  assert.equal(home.run("workEarnings.value.targetSeconds"), 8 * 3600);
  assert.equal(home.run("workDashboardDisplay.value.progress"), 91);
});

test("work stage segments follow account schedule and today's overtime skip state", async t => {
  const home = await createHome(t, "Alice", "2026-09-24T17:57:00");
  assert.deepEqual(Array.from(home.run("workProgressSegments.value"), item => item.id), ["morning", "afternoon", "evening"]);
  await home.run("toggleSkipTodayOvertime()");
  assert.deepEqual(Array.from(home.run("workProgressSegments.value"), item => item.id), ["morning", "afternoon"]);
  await home.run("toggleSkipTodayOvertime()");
  assert.equal(home.run("workProgressSegments.value[2].displayPercent"), 0);
  await home.run('holidayOverrides.value = [{date:"2026-09-24",type:"holiday"}]');
  assert.equal(home.run("workProgressSegments.value.length"), 0);
});

test("a short remaining shift cannot round lunch progress to 100 or make progress go backwards", async t => {
  const home = await createHome(t);
  await home.run('workScheduleForm.value = {...workScheduleForm.value, workStart:"00:00", workEnd:"12:00", lunchStart:"11:58", lunchEnd:"11:59", dinnerStart:"12:00", dinnerEnd:"12:01", overtimeStart:"12:01", overtimeEnd:"12:02"}; saveWorkSchedule()');
  let previous = 0;
  for (const [time, expected] of [["11:57:59",99],["11:58:00",99],["11:59:00",99],["12:00:00",99],["12:01:00",99],["12:02:00",100]]) {
    await home.run(`currentTime.value = new Date("2026-09-24T${time}")`);
    const progress = home.run("workDashboardDisplay.value.progress");
    assert.equal(progress, expected, time);
    assert.ok(progress >= previous, time);
    previous = progress;
  }
});

test("corrupt persisted settings fall back visibly without overwriting storage", async t => {
  setScopedStorageItem(scheduleKey, "Alice", '{"workEnd":"07:00"}');
  const home = await createHome(t);
  assert.equal(await home.run("workSchedule.value.workEnd"), "18:00");
  assert.ok(await home.run("workScheduleNotice.value.length") > 0);
  assert.equal(getScopedStorageItem(scheduleKey, "Alice"), '{"workEnd":"07:00"}');
});

test("company workday override also wins on a statutory holiday", async t => {
  const home = await createHome(t, "Alice", "2026-09-25T10:00:00");
  await home.run('holidayOverrides.value = [{date:"2026-09-25",type:"workday",name:"补班"}]');
  assert.equal(home.info().isWorkday, true);
});

test("dinner-end to overtime-start gap is idle and ends exactly on overtime start", async t => {
  setScopedStorageItem(scheduleKey, "Alice", JSON.stringify({dinnerEnd:"18:30",overtimeStart:"19:15"}));
  const home = await createHome(t, "Alice", "2026-09-24T18:30:00");
  const progress = home.info().progressPercent;
  assert.equal(home.info().phase, "before_overtime");
  assert.equal(home.info().countdownHighlight, "45分钟");
  await home.run('currentTime.value = new Date("2026-09-24T19:14:59")');
  assert.equal(home.info().progressPercent, progress);
  await home.run('currentTime.value = new Date("2026-09-24T19:15:00")');
  assert.equal(home.info().phase, "overtime_work");
});

test("turning overtime off persists and ignores inactive overtime time fields", async t => {
  const home = await createHome(t);
  await home.run('workScheduleForm.value.overtimeEnabled=false; workScheduleForm.value.overtimeEnd=""; saveWorkSchedule()');
  const refreshed = await createHome(t);
  assert.equal(refreshed.info().isScheduledOvertimeDay, false);
  assert.equal(refreshed.info().workRangeText, "08:30~18:00");
});

test("legacy schedules gain disabled income settings without losing working hours", async t => {
  setScopedStorageItem(scheduleKey, "Alice", JSON.stringify({workStart: "09:00", lunchEnd: "13:00", overtimeEnabled: false}));
  const home = await createHome(t);
  assert.equal(await home.run("workSchedule.value.showEarnings"), false);
  assert.equal(await home.run("workSchedule.value.workStart"), "09:00");
  assert.equal(await home.run("workSchedule.value.monthlyWorkDays"), 21.75);
});

test("income configuration survives refresh, stays account scoped and reloads on account change", async t => {
  const home = await createHome(t, "Alice", "2026-09-24T09:30:00");
  await home.run('workScheduleForm.value = { ...workScheduleForm.value, showEarnings: true, salaryMode: "hourly", salaryAmount: 60, overtimeHourlyRate: 90 }; saveWorkSchedule()');
  assert.equal(await home.run("workEarnings.value.totalEarned"), 60);
  assert.equal(await home.run("workEarnings.value.totalExpected"), 615);
  const refreshed = await createHome(t, "Alice", "2026-09-24T09:30:00");
  assert.equal(await refreshed.run("workSchedule.value.showEarnings"), true);
  assert.equal(await refreshed.run("workEarnings.value.totalEarned"), 60);
  assert.equal(await refreshed.run("workSchedule.value.overtimeHourlyRate"), 90);

  home.props.storageScope = "Bob";
  home.props.sessionToken = "Bob";
  await nextTick();
  await home.settle();
  assert.equal(await home.run("workSchedule.value.showEarnings"), false);
  assert.equal(await home.run("workEarnings.value.totalEarned"), 0);
  await home.run('workScheduleForm.value = { ...workScheduleForm.value, showEarnings: true, salaryMode: "daily", salaryAmount: 800, overtimeHourlyRate: 0 }; saveWorkSchedule()');
  assert.equal(await home.run("workEarnings.value.totalEarned"), 100);
  home.props.storageScope = "Alice";
  home.props.sessionToken = "Alice";
  await nextTick();
  await home.settle();
  assert.equal(await home.run("workEarnings.value.totalEarned"), 60);
  assert.equal(await home.run("workSchedule.value.overtimeHourlyRate"), 90);
});

test("hiding earnings preserves amounts and cancelling does not apply draft changes", async t => {
  const home = await createHome(t);
  await home.run('workScheduleForm.value.showEarnings = true; workScheduleForm.value.salaryAmount = 10000; saveWorkSchedule()');
  await home.run('openWorkScheduleModal(); workScheduleForm.value.showEarnings = false; closeWorkScheduleModal()');
  assert.equal(await home.run("workSchedule.value.showEarnings"), true);
  await home.run('openWorkScheduleModal(); workScheduleForm.value.showEarnings = false; saveWorkSchedule()');
  const refreshed = await createHome(t);
  assert.equal(await refreshed.run("workSchedule.value.showEarnings"), false);
  assert.equal(await refreshed.run("workSchedule.value.salaryAmount"), 10000);
});

test("skip and restore overtime recomputes income with the applied holiday rules", async t => {
  const home = await createHome(t, "Alice", "2026-09-24T19:30:00");
  await home.run('workScheduleForm.value = { ...workScheduleForm.value, showEarnings: true, salaryMode: "daily", salaryAmount: 800, overtimeHourlyRate: 120 }; saveWorkSchedule()');
  assert.equal(await home.run("workEarnings.value.totalEarned"), 860);
  await home.run("toggleSkipTodayOvertime()");
  assert.equal(await home.run("workEarnings.value.totalEarned"), 800);
  assert.equal(await home.run("workEarnings.value.totalExpected"), 800);
  await home.run("toggleSkipTodayOvertime()");
  assert.equal(await home.run("workEarnings.value.totalEarned"), 860);
  await home.run('holidayOverrides.value = [{date: "2026-09-24", type: "holiday"}]');
  assert.equal(await home.run("workEarnings.value.totalEarned"), 0);
  assert.equal(await home.run("workEarnings.value.totalExpected"), 0);
  await home.run('holidayOverrides.value = [{date: "2026-09-24", type: "workday"}]');
  assert.equal(await home.run("workEarnings.value.totalEarned"), 860);
});

for (const [field, value] of [
  ["salaryAmount", -1], ["salaryAmount", ""], ["salaryAmount", 100000001], ["salaryAmount", 1.234],
  ["overtimeHourlyRate", -1], ["overtimeHourlyRate", ""], ["overtimeHourlyRate", Infinity],
  ["monthlyWorkDays", 0], ["monthlyWorkDays", -1], ["monthlyWorkDays", 32], ["monthlyWorkDays", ""],
  ["salaryMode", "unknown"]
]) {
  test(`invalid income field ${field}=${value} does not replace saved preferences`, async t => {
    const home = await createHome(t);
    await home.run(`workScheduleForm.value.showEarnings = true; workScheduleForm.value.${field} = ${value === Infinity ? "Infinity" : JSON.stringify(value)}; saveWorkSchedule()`);
    assert.equal(getScopedStorageItem(scheduleKey, "Alice"), null);
    assert.equal(await home.run("workScheduleInvalidField.value"), field);
    assert.equal(await home.run("workSchedule.value.showEarnings"), false);
  });
}

test("failed income settings persistence retains previously applied amounts", async t => {
  const home = await createHome(t);
  apiSave = async () => { throw new Error("database unavailable"); };
  await home.run('workScheduleForm.value.showEarnings = true; workScheduleForm.value.salaryAmount = 10000; saveWorkSchedule()');
  assert.equal(await home.run("workSchedule.value.showEarnings"), false);
  assert.equal(await home.run("workSchedule.value.salaryAmount"), 0);
  assert.ok(await home.run("workScheduleError.value.length") > 0);
});

test("a different browser with no local storage loads saved account settings and skipped overtime", async t => {
  const home = await createHome(t);
  await home.run('workScheduleForm.value = { ...workScheduleForm.value, showEarnings: true, salaryMode: "hourly", salaryAmount: 75, overtimeHourlyRate: 150, workEnd: "17:40" }; saveWorkSchedule()');
  await home.run("toggleSkipTodayOvertime()");
  entries.clear();
  const anotherBrowser = await createHome(t, "Alice");
  assert.equal(anotherBrowser.info().isTodayOvertimeSkipped, true);
  assert.equal(anotherBrowser.run("workSchedule.value.salaryAmount"), 75);
  assert.equal(anotherBrowser.run("workSchedule.value.workEnd"), "17:40");
  assert.equal(anotherBrowser.run("workPreferencesReady.value"), true);
  assert.equal((await createHome(t, "Bob")).run("workSchedule.value.showEarnings"), false);
});

test("database settings win over stale browser data without another migration write", async t => {
  const home = await createHome(t);
  await home.run('workScheduleForm.value.salaryAmount=12000; saveWorkSchedule()');
  const revision = accounts.get("alice").revision;
  setScopedStorageItem(scheduleKey, "Alice", JSON.stringify({...DEFAULT_WORK_SCHEDULE, salaryAmount: 9999}));
  const refreshed = await createHome(t);
  assert.equal(refreshed.run("workSchedule.value.salaryAmount"), 12000);
  assert.equal(accounts.get("alice").revision, revision);
});

test("valid legacy local settings migrate once and survive clearing browser data", async t => {
  setScopedStorageItem(scheduleKey, "Alice", JSON.stringify({...DEFAULT_WORK_SCHEDULE, showEarnings: true, salaryAmount: 8888}));
  setScopedStorageItem(skippedKey, "Alice", JSON.stringify(["2026-09-24"]));
  await createHome(t);
  assert.equal(accounts.get("alice").schedule.salaryAmount, 8888);
  assert.deepEqual(accounts.get("alice").skippedOvertimeDates, ["2026-09-24"]);
  assert.equal(accounts.get("alice").revision, 1);
  entries.clear();
  const refreshed = await createHome(t);
  assert.equal(refreshed.run("workSchedule.value.salaryAmount"), 8888);
  assert.equal(refreshed.info().isTodayOvertimeSkipped, true);
  assert.equal(accounts.get("alice").revision, 1);
});

test("concurrent migration reads the winning database record instead of overwriting it", async t => {
  setScopedStorageItem(scheduleKey, "Alice", JSON.stringify({...DEFAULT_WORK_SCHEDULE, salaryAmount: 1000}));
  const originalSave = apiSave;
  apiSave = async (token, body) => {
    await originalSave(token, {...body, schedule: {...body.schedule, salaryAmount: 2000}});
    throw Object.assign(new Error("settings conflict"), { status: 409 });
  };
  const home = await createHome(t);
  assert.equal(home.run("workSchedule.value.salaryAmount"), 2000);
  assert.equal(home.run("workPreferencesReady.value"), true);
  assert.equal(accounts.get("alice").revision, 1);
});

test("a failed initial read cannot overwrite the database with defaults", async t => {
  let writes = 0;
  apiGet = async () => { throw new Error("offline"); };
  apiSave = async () => { writes++; };
  const home = await createHome(t);
  await home.run('workScheduleForm.value.salaryAmount = 999; saveWorkSchedule()');
  await home.run("toggleSkipTodayOvertime()");
  assert.equal(writes, 0);
  assert.equal(home.run("workPreferencesReady.value"), false);
  assert.match(home.run("workPreferencesSyncError.value"), /同步失败/);
});

test("database success is applied even when browser cache storage is unavailable", async t => {
  const home = await createHome(t);
  window.localStorage.setItem = () => { throw new Error("SecurityError"); };
  await home.run('workScheduleForm.value.salaryAmount = 12000; saveWorkSchedule()');
  assert.equal(accounts.get("alice").schedule.salaryAmount, 12000);
  assert.equal(home.run("workSchedule.value.salaryAmount"), 12000);
  assert.equal(home.run("workPreferencesReady.value"), true);
});

test("stale-device saves are rejected and explicit sync loads the latest server settings", async t => {
  const first = await createHome(t);
  await first.run('workScheduleForm.value.salaryAmount = 1000; saveWorkSchedule()');
  const second = await createHome(t);
  await first.run('workScheduleForm.value.salaryAmount = 2000; saveWorkSchedule()');
  await second.run('workScheduleForm.value.salaryAmount = 3000; saveWorkSchedule()');
  assert.equal(accounts.get("alice").schedule.salaryAmount, 2000);
  assert.equal(second.run("workSchedule.value.salaryAmount"), 1000);
  assert.equal(second.run("workScheduleForm.value.salaryAmount"), 3000);
  assert.equal(second.run("workPreferencesReady.value"), false);
  await second.run("loadWorkPreferences()");
  assert.equal(second.run("workScheduleForm.value.salaryAmount"), 2000);
  assert.equal(second.run("workPreferencesReady.value"), true);
});

test("late read responses from a previous account never update the current account or its cache", async t => {
  const home = await createHome(t);
  const originalGet = apiGet;
  let resolveRead;
  apiGet = token => token === "Alice" ? new Promise(resolve => { resolveRead = resolve; }) : originalGet(token);
  const pending = home.run("loadWorkPreferences()");
  home.props.storageScope = "Bob"; home.props.sessionToken = "Bob";
  await home.settle();
  resolveRead({ preferences: { schedule: {...DEFAULT_WORK_SCHEDULE, salaryAmount: 99999}, skippedOvertimeDates: ["2026-09-24"], revision: 10 } });
  await pending;
  assert.equal(home.run("workSchedule.value.salaryAmount"), 0);
  assert.equal(home.info().isTodayOvertimeSkipped, false);
  assert.equal(home.run("workPreferencesRevision.value"), 0);
  assert.equal(getScopedStorageItem(scheduleKey, "Bob"), null);
});

test("late save responses from a previous account never apply or cache that account's salary", async t => {
  const home = await createHome(t);
  const originalSave = apiSave;
  let resolveSave;
  apiSave = async (...args) => {
    const response = await originalSave(...args);
    return new Promise(resolve => { resolveSave = () => resolve(response); });
  };
  const pending = home.run('workScheduleForm.value.salaryAmount = 99999; saveWorkSchedule()');
  await home.settle();
  home.props.storageScope = "Bob"; home.props.sessionToken = "Bob";
  await home.settle();
  resolveSave(); await pending;
  assert.equal(accounts.get("alice").schedule.salaryAmount, 99999);
  assert.equal(home.run("workSchedule.value.salaryAmount"), 0);
  assert.equal(home.run("workPreferencesRevision.value"), 0);
  assert.equal(home.run("workPreferencesSaving.value"), false);
  assert.equal(getScopedStorageItem(scheduleKey, "Bob"), null);
});

test("new writes prune old skipped dates so years of use cannot exhaust the date limit", async t => {
  accounts.set("alice", {
    schedule: {...DEFAULT_WORK_SCHEDULE}, revision: 1,
    skippedOvertimeDates: Array.from({length: 40}, (_, index) => {
      const date = new Date(2026, 7, 15 + index);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    })
  });
  const home = await createHome(t);
  await home.run("toggleSkipTodayOvertime()");
  assert.equal(accounts.get("alice").skippedOvertimeDates.length, 31);
  assert.equal(accounts.get("alice").skippedOvertimeDates[0], "2026-08-25");
  assert.equal(home.info().isTodayOvertimeSkipped, true);
});
