import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ref, reactive, watch, effectScope, nextTick } from 'vue';
import { parse, compileScript } from '@vue/compiler-sfc';
import { normalizeWeatherCoords, weatherLocationErrorMessage, formatWeatherLocationDiagnostics } from '../src/utils/weatherLocation.js';
import { weatherDateAt } from '../../shared/weatherComparison.mjs';
import { FORECAST_CACHE_VERSION, weatherGridKey } from '../../shared/weatherRefreshPolicy.mjs';
import { createWeatherRefreshControl } from '../src/utils/weatherRefreshControl.js';

const source = readFileSync(new URL('../src/components/WeatherView.vue', import.meta.url), 'utf8');
const { descriptor } = parse(source);
const script = compileScript(descriptor, { id: 'weather-flow' });
const names = ['DEFAULT_CITY', 'locationMessage', 'locationFailed', 'locationSucceeded', 'locationDiagnostics', 'locationCopyMessage', 'locationDetailsDialog', 'locationButton', 'openLocationDetails', 'closeLocationDetails', 'presentLocationFeedback', 'locationRevision', 'weatherRevision', 'disposed', 'locationRequest', 'cancelInitialProfileWait', 'cancelLocation', 'cancelLocationByUser', 'copyLocationDiagnostics', 'detectLocation', 'fetchWeather', 'selectQuickCity', 'loadInitialWeatherUser', 'restoreInitialWeather', 'waitForInitialWeatherUser', 'initializeWeather', 'refreshFeedbackTimerId', 'refreshResultTimerId', 'refreshFeedbackRevision', 'applyingRefreshLocation', 'resetRefreshFeedback', 'finishRefreshFeedback', 'refreshWeather'];
const code = script.scriptSetupAst.filter(node =>
  node.type === 'VariableDeclaration' ? node.declarations.some(d => names.includes(d.id.name)) :
    node.type === 'FunctionDeclaration' && names.includes(node.id.name)
).map(node => descriptor.scriptSetup.content.slice(node.start, node.end)).join('\n');
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; };

function setup({ mobile = true, savedCity, cachedWeather, refreshControl = false } = {}) {
  const location = deferred();
  const profile = deferred();
  const calls = [], timers = new Map(), storage = new Map();
  const timerDue = new Map();
  let clock = Date.now();
  let timerId = 0;
  if (savedCity) storage.set('ma_selected_city', JSON.stringify(savedCity));
  if (cachedWeather) storage.set('ma_weather_data', JSON.stringify(cachedWeather));
  const requests = [];
  const writes = [];
  const toasts = new Map();
  const context = {
    ref, watch, nextTick, console: { error() {} }, props: reactive({ sessionToken: 'test', storageScope: 'test' }),
    showAppToast: (message, options) => toasts.set(options.key, { message, ...options }),
    dismissAppToast: key => toasts.delete(key),
    refreshWeatherPlace: () => { calls.push('address'); },
    weatherRefresh: { accept() {}, fail() {} },
    closeCityPicker() {},
    currentCity: ref({ name: '济南', latitude: 36.67, longitude: 117 }), isLocating: ref(false), isInitializingWeather: ref(false),
    weatherData: ref(null), weatherError: ref(''), isLoadingWeather: ref(false),
    isRefreshingWeather: ref(false), refreshSucceeded: ref(false), refreshFailed: ref(false),
    currentUser: ref(null), weatherClock: ref(new Date()), weatherDateAt,
    shouldAutoLocateWeather: () => mobile,
    manualCoordinateSystem: () => 'gcj02', updateContainerWidth() {},
    getCurrentUser: () => { calls.push('profile'); return profile.promise; },
    window: { setTimeout(fn, delay = 0) { timers.set(++timerId, fn); timerDue.set(timerId, clock + delay); return timerId; }, clearTimeout(id) { timers.delete(id); timerDue.delete(id); } },
    performance: { now: () => clock }, FORECAST_CACHE_VERSION, weatherGridKey,
    navigator: { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5 },
    DEFAULT_WEATHER_TIME_ZONE: 'Asia/Shanghai', weatherLocationErrorMessage, normalizeWeatherCoords, formatWeatherLocationDiagnostics,
    requestWeatherLocation: () => { calls.push('gps'); return { promise: location.promise, cancel: () => location.reject({ code: 'cancelled' }) }; },
    getWeatherForecast: (...args) => { calls.push('forecast'); const req = deferred(); requests.push({ ...req, args }); return req.promise; },
    getScopedStorageItem: key => storage.get(key) || null,
    setScopedStorageItem: (...args) => { writes.push(args); storage.set(args[0], args[2]); }
  };
  vm.createContext(context);
  const scope = effectScope();
  const feedbackWatches = script.scriptSetupAst.filter(node => node.type === 'ExpressionStatement' && node.expression.callee?.name === 'watch' && /presentLocationFeedback|applyingRefreshLocation|watch\(isLoadingWeather/.test(descriptor.scriptSetup.content.slice(node.start, node.end))).map(node => descriptor.scriptSetup.content.slice(node.start, node.end)).join('\n');
  scope.run(() => {
    if (refreshControl) context.weatherRefresh = createWeatherRefreshControl({ city: () => context.currentCity.value, token: () => context.props.sessionToken, scope: () => context.props.storageScope, now: () => clock, storage: { get: context.getScopedStorageItem, set: context.setScopedStorageItem } });
    vm.runInContext(code + '\n' + feedbackWatches + '\nglobalThis.api = { initializeWeather, detectLocation, refreshWeather, selectQuickCity, fetchWeather, cancelLocationByUser, copyLocationDiagnostics, locationMessage, locationFailed, locationDiagnostics, locationCopyMessage, locationDetailsDialog, dispose() { disposed = true; cancelLocation(); weatherRevision++; resetRefreshFeedback(); dismissAppToast("weather-location"); } };', context);
  });
  const advance = ms => {
    clock += ms;
    for (const [id, due] of [...timerDue]) if (due <= clock && timers.has(id)) {
      const run = timers.get(id); timers.delete(id); timerDue.delete(id); run();
    }
  };
  return { ...context, location, profile, calls, timers, requests, writes, toasts, scope, advance };
}

test('successful location starts forecast immediately and displays device location', async () => {
  const s = setup(); const pending = s.api.detectLocation();
  s.location.resolve({ latitude: 31.23, longitude: 121.47 }); await new Promise(setImmediate);
  assert.equal(s.requests.length, 1);
  assert.equal(s.currentCity.value.name, '当前位置');
  assert.equal(s.currentCity.value.isDeviceLocation, true);
  assert.equal(s.requests[0].args[1], 31.23);
  s.requests[0].resolve({ latitude:31.23, longitude:121.47, current: {} }); await pending;
  assert.equal(s.isLocating.value, false);
  assert.match(s.api.locationMessage.value, /已显示/);
  assert.equal(s.toasts.get('weather-location').duration, 2000);
  assert.equal(s.toasts.get('weather-location').type, 'success');
});

test('permission denial preserves selected city and previous forecast', async () => {
  const s = setup(); s.weatherData.value = { city: 'original' };
  const pending = s.api.detectLocation(); s.location.reject({ code:1 }); await pending;
  assert.equal(s.currentCity.value.name, '济南');
  assert.equal(s.weatherData.value.city, 'original');
  assert.equal(s.requests.length, 0);
  assert.equal(s.api.locationFailed.value, true);
});

test('switching city cancels pending location and ignores older weather responses', async () => {
  const s = setup(); const locating = s.api.detectLocation();
  const first = s.api.selectQuickCity({ name:'上海', latitude:31, longitude:121 });
  const second = s.api.selectQuickCity({ name:'北京', latitude:39, longitude:116 });
  s.requests[1].resolve({ latitude:39, longitude:116, marker:'latest' }); await second;
  s.requests[0].resolve({ latitude:31, longitude:121, marker:'stale' }); await first; await locating;
  assert.equal(s.currentCity.value.name, '北京');
  assert.equal(s.weatherData.value.marker, 'latest');
  assert.equal(s.isLoadingWeather.value, false);
});

test('navigation away prevents pending requests from writing cache or state', async () => {
  const s = setup(); const loading = s.api.fetchWeather(31,121);
  s.api.dispose(); s.requests[0].resolve({ latitude:31, longitude:121 }); await loading;
  assert.equal(s.weatherData.value, null);
  assert.equal(s.writes.length, 0);
});

test('standalone denial exposes diagnostics locally and clears them when changing city', async () => {
  const s = setup();
  const pending = s.api.detectLocation();
  s.location.reject({ code: 1, message: 'Origin denied', diagnostics: { standalone: true, source: 'callback' } });
  await pending;
  assert.match(s.api.locationMessage.value, /主屏幕/);
  assert.equal(JSON.parse(s.api.locationDiagnostics.value).errorMessage, 'Origin denied');
  assert.equal(s.writes.length, 0);
  assert.equal(s.requests.length, 0);
  await s.api.copyLocationDiagnostics();
  assert.match(s.api.locationCopyMessage.value, /长按/);
  let copied;
  s.navigator.clipboard = { async writeText(text) { copied = text; } };
  await s.api.copyLocationDiagnostics();
  assert.equal(copied, s.api.locationDiagnostics.value);
  assert.match(s.api.locationCopyMessage.value, /已复制/);
  const selected = s.api.selectQuickCity({ name: '上海', latitude: 31, longitude: 121 });
  assert.equal(s.api.locationDiagnostics.value, '');
  assert.equal(s.api.locationCopyMessage.value, '');
  s.requests[0].resolve({ latitude: 31, longitude: 121 });
  await selected;
});

test('location feedback uses a single floating toast and opens details only on request', async () => {
  const s = setup();
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  s.api.locationDetailsDialog.value = dialog;
  const pending = s.api.detectLocation();
  await nextTick();
  assert.equal(s.toasts.size, 1);
  assert.equal(s.toasts.get('weather-location').actionLabel, '取消');
  s.location.reject({ code: 1, diagnostics: { standalone: true } });
  await pending; await nextTick();
  assert.equal(s.toasts.size, 1);
  const toast = s.toasts.get('weather-location');
  assert.equal(toast.type, 'error');
  assert.equal(toast.duration, 0);
  assert.equal(toast.actionLabel, '查看详情');
  assert.equal(dialog.open, false);
  toast.onAction();
  assert.equal(dialog.open, true);
  assert.match(s.api.locationMessage.value, /App 内网页浏览/);
  s.api.dispose(); s.scope.stop();
  assert.equal(dialog.open, false);
  assert.equal(s.toasts.size, 0);
});

const tick = () => new Promise(setImmediate);
const oldCity = { name: '当前位置', latitude: 36.67, longitude: 117.22, isDeviceLocation: true, accuracy: 80 };
const newCoords = { latitude: 31.234567, longitude: 121.478901, accuracy: 12 };
const forecast = coords => ({ ...coords, current: { temperature_2m: 16 } });

test('mobile entry requests fresh GPS before profile and does not query the previous location', async () => {
  const s = setup({ savedCity: oldCity });
  const pending = s.api.initializeWeather();
  assert.deepEqual(s.calls, ['gps', 'profile']);
  assert.equal(s.currentCity.value.isLocationFallback, true);
  assert.equal(s.requests.length, 0);
  s.location.resolve(newCoords); await tick();
  assert.deepEqual(s.calls, ['gps', 'profile', 'forecast', 'address']);
  assert.equal(s.requests[0].args[1], newCoords.latitude);
  assert.equal(s.requests[0].args[2], newCoords.longitude);
  s.requests[0].resolve(forecast(newCoords)); await pending;
  assert.equal(s.currentCity.value.isLocationFallback, undefined);
  // A slow profile with a different saved coordinate cannot overwrite the new GPS.
  s.profile.resolve({ user: { weatherLat: 40, weatherLng: 116 } }); await tick();
  assert.equal(s.currentCity.value.latitude, newCoords.latitude);
  assert.equal(s.requests.length, 1);
});

test('each mobile login or page remount obtains location again even with saved GPS', async () => {
  for (const coords of [newCoords, { latitude: 39.987654, longitude: 116.345678 }]) {
    const s = setup({ savedCity: oldCity });
    const pending = s.api.initializeWeather();
    assert.equal(s.calls.filter(x => x === 'gps').length, 1);
    s.location.resolve(coords); await tick();
    s.requests[0].resolve(forecast(coords)); await pending;
    assert.equal(s.currentCity.value.latitude, coords.latitude);
    assert.equal(s.requests.length, 1);
    s.api.dispose(); s.scope.stop();
  }
});

test('mobile cached forecast is a preview while GPS is pending; denial falls back once', async () => {
  const cachedWeather = { ...forecast(oldCity), cacheVersion: FORECAST_CACHE_VERSION, fetchedAt: new Date().toISOString(), timezone: 'Asia/Shanghai', daily: { time: [weatherDateAt(new Date(), 'Asia/Shanghai')] } };
  const s = setup({ savedCity: oldCity, cachedWeather });
  const pending = s.api.initializeWeather();
  assert.equal(s.weatherData.value.current.temperature_2m, 16);
  assert.equal(s.requests.length, 0);
  s.location.reject({ code: 1 }); await tick();
  assert.equal(s.requests.length, 1);
  assert.equal(s.requests[0].args[1], oldCity.latitude);
  assert.equal(s.currentCity.value.isLocationFallback, true);
  assert.equal(s.currentCity.value.isPreviousLocation, true);
  s.requests[0].resolve(forecast(oldCity)); await pending;
  assert.equal(s.api.locationFailed.value, true);
});

test('failed mobile GPS can use profile manual coordinates without querying the default city', async () => {
  const s = setup(); const pending = s.api.initializeWeather();
  s.profile.resolve({ user: { weatherLat: 30.123456, weatherLng: 120.123456, weatherCityName: '家' } });
  s.location.reject({ code: 3 }); await tick();
  assert.equal(s.requests.length, 1);
  assert.equal(s.requests[0].args[1], 30.123456);
  assert.equal(s.currentCity.value.name, '家');
  assert.equal(s.currentCity.value.isPreviousLocation, true);
  assert.equal(s.timers.size, 0);
  s.requests[0].resolve(forecast(s.currentCity.value)); await pending;
});

test('slow profile never blocks fallback indefinitely or overwrites default weather later', async () => {
  const s = setup(); const pending = s.api.initializeWeather();
  s.location.reject({ code: 'unsupported' }); await tick();
  assert.equal(s.requests.length, 0);
  assert.equal(s.isInitializingWeather.value, true);
  assert.equal(s.timers.size, 1);
  [...s.timers.values()][0](); await tick();
  assert.equal(s.requests.length, 1);
  assert.equal(s.currentCity.value.isPreviousLocation, false);
  s.requests[0].resolve(forecast(s.currentCity.value)); await pending;
  assert.equal(s.isInitializingWeather.value, false);
  s.profile.resolve({ user: { weatherLat: 39, weatherLng: 116 } }); await tick();
  assert.equal(s.currentCity.value.name, '济南');
  assert.equal(s.requests.length, 1);
});

test('changing city while mobile GPS or profile fallback is pending wins over initialization', async () => {
  for (const waitingForProfile of [false, true]) {
    const s = setup(); const pending = s.api.initializeWeather();
    if (waitingForProfile) { s.location.reject({ code: 1 }); await tick(); }
    const selected = s.api.selectQuickCity({ name: '北京', latitude: 39.9, longitude: 116.4 });
    s.profile.resolve({ user: { weatherLat: 40, weatherLng: 120 } });
    s.location.resolve(newCoords);
    s.requests[0].resolve(forecast({ latitude: 39.9, longitude: 116.4 }));
    await selected; await pending;
    assert.equal(s.currentCity.value.name, '北京');
    assert.equal(s.requests.length, 1);
    assert.equal(s.timers.size, 0);
  }
});

test('cancelling mobile automatic GPS retains a usable fallback and fetches it once', async () => {
  const s = setup({ savedCity: oldCity }); const pending = s.api.initializeWeather();
  s.api.cancelLocationByUser(); await pending;
  assert.equal(s.requests.length, 1);
  s.requests[0].resolve(forecast(oldCity)); await tick();
  assert.equal(s.weatherData.value.latitude, oldCity.latitude);
  assert.equal(s.api.locationFailed.value, false);
  assert.match(s.api.locationMessage.value, /已取消/);
  assert.equal(s.toasts.get('weather-location').duration, 3000);
});

test('a forecast error after successful automatic GPS keeps the new coordinates for retry', async () => {
  const s = setup({ savedCity: oldCity }); const pending = s.api.initializeWeather();
  s.location.resolve(newCoords); await tick();
  s.requests[0].reject(new Error('天气查询失败')); await pending;
  assert.equal(s.currentCity.value.latitude, newCoords.latitude);
  assert.equal(s.currentCity.value.isLocationFallback, undefined);
  assert.equal(s.requests.length, 1);
  assert.match(s.weatherError.value, /查询失败/);
  assert.equal(s.toasts.has('weather-location'), false);
});

test('desktop restores saved or profile coordinates and does not automatically request GPS', async () => {
  for (const savedCity of [oldCity, undefined]) {
    const s = setup({ mobile: false, savedCity }); const pending = s.api.initializeWeather();
    assert.deepEqual(s.calls, ['profile']);
    s.profile.resolve({ user: { weatherLat: 30.12, weatherLng: 120.12 } }); await tick();
    assert.equal(s.requests[0].args[1], savedCity ? oldCity.latitude : 30.12);
    assert.equal(s.currentCity.value.isLocationFallback, false);
    s.requests[0].resolve(forecast(s.currentCity.value)); await pending;
    assert.equal(s.calls.includes('gps'), false);
  }
});

test('leaving or changing account invalidates pending mobile GPS and profile initialization', async () => {
  for (const phase of ['gps', 'profile']) for (const action of ['leave', 'account']) {
    const s = setup(); const pending = s.api.initializeWeather();
    if (phase === 'profile') { s.location.reject({ code: 1 }); await tick(); }
    if (action === 'leave') s.api.dispose();
    else { s.props.sessionToken = 'another-token'; s.props.storageScope = 'another-account'; }
    s.location.resolve(newCoords);
    s.profile.resolve({ user: { weatherLat: 40, weatherLng: 120 } }); await pending;
    assert.equal(s.requests.length, 0);
    assert.equal(s.writes.length, 0);
    assert.equal(s.currentUser.value, null);
    assert.equal(s.timers.size, 0);
  }
});

function setupRefresh(mobile = true) {
  const s = setup({ mobile, refreshControl: true });
  s.currentCity.value = { ...oldCity, coordinateSystem: 'wgs84' };
  s.weatherData.value = forecast(oldCity);
  s.weatherRefresh.accept({ refreshRetryAfterSeconds: 180 });
  s.writes.length = 0;
  return s;
}

test('mobile refresh always rechecks GPS but unchanged coordinates reuse weather during cooldown', async () => {
  const s = setupRefresh(); const pending = s.api.refreshWeather();
  assert.deepEqual(s.calls, ['gps']);
  assert.equal(s.isRefreshingWeather.value, true);
  assert.equal(s.requests.length, 0);
  s.location.resolve({ latitude: oldCity.latitude, longitude: oldCity.longitude, accuracy: oldCity.accuracy }); await pending;
  assert.equal(s.requests.length, 0);
  assert.deepEqual(s.calls, ['gps'], 'an unchanged location does not refetch its address');
  assert.equal(s.isRefreshingWeather.value, true);
  s.advance(800);
  assert.equal(s.refreshSucceeded.value, true);
  assert.equal(s.isRefreshingWeather.value, false);
  s.advance(1000); assert.equal(s.refreshSucceeded.value, false);
});

test('minor GPS drift updates precise coordinates without bypassing the same weather grid cooldown', async () => {
  const s = setupRefresh(); const pending = s.api.refreshWeather();
  s.location.resolve({ latitude: oldCity.latitude + 0.000002, longitude: oldCity.longitude + 0.000003, accuracy: 15 }); await pending;
  assert.equal(s.requests.length, 0);
  assert.equal(s.currentCity.value.latitude, oldCity.latitude + 0.000002);
  assert.equal(s.isRefreshingWeather.value, true, 'coordinate updates preserve active feedback');
  s.advance(800); assert.equal(s.refreshSucceeded.value, true);
});

test('unchanged location permits a forecast refresh only after three minutes and then starts cooldown again', async () => {
  const s = setupRefresh(); s.advance(180_000);
  const pending = s.api.refreshWeather();
  s.location.resolve({ latitude: oldCity.latitude, longitude: oldCity.longitude, accuracy: 80 }); await tick();
  assert.equal(s.requests.length, 1);
  assert.equal(s.requests[0].args[3], true);
  s.requests[0].resolve({ ...forecast(oldCity), refreshRetryAfterSeconds: 180 }); await pending;
  s.advance(800); s.advance(1000);
  await s.api.refreshWeather();
  assert.equal(s.calls.filter(x => x === 'gps').length, 2);
  assert.equal(s.requests.length, 1, 'a second GPS check does not bypass the renewed cooldown');
});

test('a new weather grid bypasses the previous grid cooldown and preserves completion feedback', async () => {
  const s = setupRefresh(); const pending = s.api.refreshWeather();
  s.location.resolve(newCoords); await tick();
  assert.equal(s.requests.length, 1);
  assert.equal(s.requests[0].args[1], newCoords.latitude);
  assert.equal(s.requests[0].args[2], newCoords.longitude);
  assert.equal(s.requests[0].args[3], false, 'a changed position uses the normal new-position query');
  assert.equal(s.isRefreshingWeather.value, true);
  s.requests[0].resolve({ ...forecast(newCoords), refreshRetryAfterSeconds: 180 }); await pending;
  s.advance(800); assert.equal(s.refreshSucceeded.value, true);
  s.advance(1000); await s.api.refreshWeather();
  assert.equal(s.requests.length, 1, 'unchanged new position now observes its own cooldown');
});

test('repeated clicks while locating or fetching weather share the in-progress refresh', async () => {
  const s = setupRefresh(); const pending = s.api.refreshWeather();
  await s.api.refreshWeather(); await s.api.refreshWeather();
  assert.equal(s.calls.filter(x => x === 'gps').length, 1);
  s.location.resolve(newCoords); await tick();
  await s.api.refreshWeather();
  assert.equal(s.calls.filter(x => x === 'gps').length, 1);
  assert.equal(s.requests.length, 1);
  s.requests[0].resolve(forecast(newCoords)); await pending;
});

test('GPS failure keeps the old location and cannot bypass its cooldown even when retried', async () => {
  const s = setupRefresh(); const pending = s.api.refreshWeather();
  s.location.reject({ code: 1 }); await pending;
  assert.equal(s.currentCity.value.latitude, oldCity.latitude);
  assert.equal(s.requests.length, 0);
  assert.equal(s.api.locationFailed.value, true);
  s.advance(800); assert.equal(s.refreshFailed.value, true);
  s.advance(1000); await s.api.refreshWeather();
  assert.equal(s.requests.length, 0);
  assert.equal(s.calls.filter(x => x === 'gps').length, 2);
});

test('GPS failure can refresh the retained location after cooldown while still reporting location failure', async () => {
  const s = setupRefresh(); s.advance(180_000);
  const pending = s.api.refreshWeather(); s.location.reject({ code: 3 }); await tick();
  assert.equal(s.requests.length, 1);
  assert.equal(s.requests[0].args[1], oldCity.latitude);
  assert.equal(s.requests[0].args[3], true);
  s.requests[0].resolve({ ...forecast(oldCity), refreshRetryAfterSeconds: 180 }); await pending;
  s.advance(800); assert.equal(s.refreshFailed.value, true);
  assert.equal(s.refreshSucceeded.value, false);
  s.advance(1000); await s.api.refreshWeather(); assert.equal(s.requests.length, 1);
});

test('weather failure after GPS changes position keeps retry feedback and enforces the new grid backoff', async () => {
  const s = setupRefresh(); const pending = s.api.refreshWeather();
  s.location.resolve(newCoords); await tick();
  s.requests[0].reject(new Error('天气查询失败')); await pending;
  assert.equal(s.currentCity.value.latitude, newCoords.latitude);
  s.advance(800); assert.equal(s.refreshFailed.value, true);
  s.advance(1000); await s.api.refreshWeather();
  assert.equal(s.requests.length, 1);
  assert.match(s.weatherError.value, /查询失败/);
});

test('manual city selection during refresh cancels GPS and ignores its delayed callback', async () => {
  for (const city of [{ name: '北京', latitude: 39.9, longitude: 116.4 }, oldCity]) {
    const s = setupRefresh(); const pending = s.api.refreshWeather();
    const selected = s.api.selectQuickCity(city);
    s.location.resolve(newCoords);
    s.requests[0].resolve(forecast(city)); await selected; await pending;
    assert.equal(s.requests.length, 1);
    assert.equal(s.currentCity.value.latitude, city.latitude);
    assert.equal(s.isRefreshingWeather.value, false);
    s.advance(800); assert.equal(s.refreshSucceeded.value, false);
  }
});

test('cancelling mobile refresh or leaving the page does not trigger a fallback forecast', async () => {
  for (const action of ['cancel', 'leave', 'account']) {
    const s = setupRefresh(); const pending = s.api.refreshWeather();
    if (action === 'cancel') s.api.cancelLocationByUser();
    else if (action === 'leave') s.api.dispose();
    else { s.props.sessionToken = 'other'; s.props.storageScope = 'other'; }
    s.location.resolve(newCoords); await pending;
    assert.equal(s.requests.length, 0);
    assert.equal(s.writes.length, 0);
    assert.equal(s.isRefreshingWeather.value, false);
    s.advance(800); assert.equal(s.refreshSucceeded.value, false);
  }
});

test('desktop refresh retains its cooldown behavior and never requests GPS', async () => {
  const s = setupRefresh(false); await s.api.refreshWeather();
  assert.deepEqual(s.calls, []); assert.equal(s.requests.length, 0);
  s.advance(800); assert.equal(s.refreshSucceeded.value, true); s.advance(1000);
  s.advance(180_000); const pending = s.api.refreshWeather();
  assert.equal(s.requests.length, 1);
  assert.equal(s.requests[0].args[3], true);
  s.requests[0].resolve(forecast(oldCity)); await pending;
  assert.equal(s.calls.includes('gps'), false);
});
