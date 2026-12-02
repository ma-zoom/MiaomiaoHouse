import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWeatherCoords, shouldAutoLocateWeather, requestWeatherLocation, weatherLocationErrorMessage, captureWeatherLocationContext, formatWeatherLocationDiagnostics } from '../src/utils/weatherLocation.js';

test('auto location covers phones, iPad desktop mode and mobile layouts while preserving desktop behavior', () => {
  for (const userAgent of ['iPhone', 'Android', 'iPad', 'iPod']) {
    assert.equal(shouldAutoLocateWeather({ navigator: { userAgent } }), true);
  }
  assert.equal(shouldAutoLocateWeather({ navigator: { platform: 'MacIntel', maxTouchPoints: 5 } }), true);
  assert.equal(shouldAutoLocateWeather({ navigator: { platform: 'MacIntel', maxTouchPoints: 0 } }), false);
  assert.equal(shouldAutoLocateWeather({ matchMedia: () => ({ matches: true }) }), true);
  assert.equal(shouldAutoLocateWeather({ matchMedia: () => ({ matches: false }) }), false);
  assert.equal(shouldAutoLocateWeather({ matchMedia() { throw new Error('unavailable'); } }), false);
  assert.equal(shouldAutoLocateWeather({}), false);
});

test('normalizes valid cached coordinates and rejects missing or out-of-range values', () => {
  assert.deepEqual(normalizeWeatherCoords('0', '117.00'), { latitude: 0, longitude: 117 });
  for (const pair of [[null, 10], ['', 10], [undefined, 10], [91, 10], [10, 181], [NaN, 1], [1, Infinity]]) {
    assert.equal(normalizeWeatherCoords(...pair), null);
  }
});

test('insecure and unsupported contexts fail before requesting device location', async () => {
  let calls = 0;
  const geolocation = { getCurrentPosition() { calls++; } };
  await assert.rejects(requestWeatherLocation({ geolocation, secure: false }).promise, { code: 'insecure' });
  await assert.rejects(requestWeatherLocation({ geolocation: null, secure: true }).promise, { code: 'unsupported' });
  assert.equal(calls, 0);
});

test('one-shot location request tolerates approximate location and returns coordinates', async () => {
  let options;
  const geolocation = { getCurrentPosition(success, failure, opts) { options = opts; success({ coords: { latitude: 31.23, longitude: 121.47 } }); } };
  assert.deepEqual(await requestWeatherLocation({ geolocation, secure: true }).promise, { latitude: 31.23, longitude: 121.47 });
  assert.equal(options.enableHighAccuracy, true);
  assert.equal(options.maximumAge, 0);
  assert.equal(options.timeout, 15000);
});

test('device location preserves reported accuracy for the location summary', async () => {
  const geolocation = { getCurrentPosition(success) { success({ coords: { latitude: 36.67, longitude: 117.22, accuracy: 80 } }); } };
  assert.deepEqual(await requestWeatherLocation({ geolocation, secure: true }).promise, { latitude: 36.67, longitude: 117.22, accuracy: 80 });
});

test('cancelled or timed out requests ignore late callbacks', async () => {
  let success;
  const geolocation = { getCurrentPosition(fn) { success = fn; } };
  const request = requestWeatherLocation({ geolocation, secure: true });
  request.cancel();
  success({ coords: { latitude: 10, longitude: 20 } });
  await assert.rejects(request.promise, { code: 'cancelled' });
  const timeout = requestWeatherLocation({ geolocation, secure: true, deadlineMs: 5 });
  await assert.rejects(timeout.promise, { code: 3 });
  success({ coords: { latitude: 10, longitude: 20 } });
});

test('handles browser permission errors, invalid coordinates and synchronous errors', async () => {
  await assert.rejects(requestWeatherLocation({ secure: true, geolocation: { getCurrentPosition(ok, fail) { fail({ code: 1 }); } } }).promise, { code: 1 });
  await assert.rejects(requestWeatherLocation({ secure: true, geolocation: { getCurrentPosition(ok) { ok({ coords: { latitude: 100, longitude: 0 } }); } } }).promise, { code: 2 });
  await assert.rejects(requestWeatherLocation({ secure: true, geolocation: { getCurrentPosition() { throw { name: 'SecurityError' }; } } }).promise, { code: 1 });
  assert.match(weatherLocationErrorMessage({ code: 1 }, true), /Safari/);
  assert.match(weatherLocationErrorMessage({ code: 3 }, true), /超时/);
  assert.match(weatherLocationErrorMessage({ code: 'insecure' }, true), /HTTPS/);
});

test('diagnostics preserve native callback and synchronous exception messages without delaying the request', async () => {
  let called = false;
  const request = requestWeatherLocation({ secure: true, geolocation: { getCurrentPosition(ok, fail) {
    called = true;
    fail({ code: 1, message: 'User denied Geolocation' });
  } } });
  assert.equal(called, true);
  await assert.rejects(request.promise, error => {
    const report = JSON.parse(formatWeatherLocationDiagnostics(error));
    assert.equal(report.errorCode, 1);
    assert.equal(report.errorMessage, 'User denied Geolocation');
    assert.equal(report.source, 'callback');
    assert.ok(report.elapsedMs >= 0);
    return true;
  });
  await assert.rejects(requestWeatherLocation({ secure: true, geolocation: { getCurrentPosition() {
    throw { name: 'SecurityError', message: 'Blocked by security policy' };
  } } }).promise, error => {
    assert.equal(error.code, 1);
    assert.equal(error.name, 'SecurityError');
    assert.equal(error.message, 'Blocked by security policy');
    assert.equal(error.diagnostics.source, 'exception');
    return true;
  });
});

test('context contains no full URL or stored data and tolerates unavailable policy APIs', () => {
  const frame = {};
  const env = {
    location: { origin: 'https://example.com', href: 'https://example.com/?token=secret#private' },
    self: frame, top: frame, isSecureContext: true,
    navigator: { standalone: true, userAgent: 'iPhone', geolocation: {}, userActivation: { isActive: true } },
    document: { visibilityState: 'visible', permissionsPolicy: { allowsFeature() { return false; } } }
  };
  const context = captureWeatherLocationContext(env);
  assert.equal(context.standalone, true);
  assert.equal(context.topLevel, true);
  assert.equal(context.geolocationPolicy, false);
  assert.equal(context.userActivation, true);
  assert.doesNotMatch(JSON.stringify(context), /token|secret|private/);
  assert.match(weatherLocationErrorMessage({ code: 1, diagnostics: context }, true), /权限策略/);
  delete env.document.permissionsPolicy;
  assert.equal(captureWeatherLocationContext(env).geolocationPolicy, 'unknown');
  env.document.permissionsPolicy = { allowsFeature() { throw new Error('unsupported'); } };
  assert.equal(captureWeatherLocationContext(env).geolocationPolicy, 'unavailable');
  assert.match(weatherLocationErrorMessage({ code: 1, diagnostics: { standalone: true } }, true), /主屏幕/);
});
