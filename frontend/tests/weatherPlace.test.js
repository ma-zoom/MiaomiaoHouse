import test from "node:test";
import assert from "node:assert/strict";
import { effectScope, nextTick, ref } from "vue";
import { useWeatherPlace } from "../src/utils/weatherPlace.js";

const resolved = (lat = 36.67, lon = 117.22, name = "历城") => ({ status: "available", latitude: lat, longitude: lon, location: { name, admin1: "山东省", admin2: "济南市" } });
const tick = async () => { await nextTick(); await new Promise(setImmediate); };
function setup(request, selected = { name: "当前位置", latitude: 36.67, longitude: 117.22, isDeviceLocation: true, accuracy: 80 }, addressRequest) {
  const city = ref(selected), token = ref("a"), scope = effectScope();
  const state = scope.run(() => useWeatherPlace({ city, token: () => token.value, scope: () => "test", request, addressRequest }));
  return { ...state, city, token, scope };
}

test("device coordinates show the corresponding region, hierarchy and reported accuracy", async () => {
  const s = setup(async () => resolved());
  try {
    await tick();
    assert.equal(s.display.value.title, "历城");
    assert.equal(s.display.value.badge, "设备定位");
    assert.equal(s.display.value.address, "山东省 · 济南市 · 历城");
    assert.equal(s.display.value.region, "山东省 · 济南市");
    assert.equal(s.display.value.accuracy, "定位精度约 80m");
  } finally { s.scope.stop(); }
});

const detailed = (coordinateSystem = "wgs84", name = "示例花园", lat = 36.67, lon = 117.22) => ({ status: "available", latitude: lat, longitude: lon, coordinateSystem, address: { name, fullAddress: "山东省济南市历城区示例街道示例花园", scope: "place" } });

test("a detailed community result replaces the region title and forwards browser coordinates and accuracy", async () => {
  let options;
  const s = setup(async () => resolved(), undefined, async (token, lat, lon, input) => { options = input; return detailed(); });
  try {
    await tick();
    assert.equal(s.display.value.title, "示例花园");
    assert.equal(s.display.value.provider, "高德地图");
    assert.match(s.display.value.address, /示例街道示例花园/);
    assert.deepEqual(options, { coordinateSystem: "wgs84", accuracy: 80 });
  } finally { s.scope.stop(); }
});

test("the compact region keeps city, district and street without shortening the full address", async () => {
  const data = detailed();
  Object.assign(data.address, { admin1: "山东省", admin2: "济南市", context: "山东省 · 济南市 · 历城区 · 示例街道" });
  const s = setup(async () => resolved(), undefined, async () => data);
  try {
    await tick();
    assert.equal(s.display.value.region, "济南市 · 历城区 · 示例街道");
    assert.equal(s.display.value.address, data.address.fullAddress);
    assert.equal(s.display.value.provider, "高德地图");
  } finally { s.scope.stop(); }
});

test("the compact region respects approximate locations and avoids duplicating a municipality or the title", async () => {
  const data = detailed("wgs84", "朝阳区");
  Object.assign(data.address, { admin1: "北京市", admin2: "北京市", context: "北京市 · 朝阳区", township: "未确认街道", approximate: true });
  const s = setup(async () => resolved(), undefined, async () => data);
  try {
    await tick();
    assert.equal(s.display.value.region, "北京市");
    assert.match(s.display.value.note, /大致位置/);
  } finally { s.scope.stop(); }
});

test("manual aliases are preserved and a coordinate-source change reruns detailed resolution", async () => {
  const calls = [];
  const s = setup(async () => resolved(), { name: "我的住处", latitude: 36.67, longitude: 117.22, isManual: true }, async (token, lat, lon, input) => { calls.push(input.coordinateSystem); return detailed(input.coordinateSystem); });
  try {
    await tick(); assert.equal(s.display.value.title, "我的住处");
    assert.match(s.display.value.address, /^示例花园 · /);
    assert.match(s.display.value.address, /示例花园/);
    s.city.value.coordinateSystem = "wgs84"; await tick();
    assert.deepEqual(calls, ["gcj02", "wgs84"]);
  } finally { s.scope.stop(); }
});

test("a slow region lookup does not delay the detailed address and address failure retains the region", async () => {
  let region;
  const s = setup(() => new Promise(resolve => { region = resolve; }), undefined, async () => detailed());
  try {
    await tick(); assert.equal(s.display.value.title, "示例花园");
    region(resolved()); await tick(); assert.equal(s.display.value.title, "示例花园");
  } finally { s.scope.stop(); }
  const failed = setup(async () => resolved(), undefined, async () => { throw new Error("offline"); });
  try { await tick(); assert.equal(failed.display.value.title, "历城"); } finally { failed.scope.stop(); }
});

test("late detailed results are rejected after account changes or disposal and refresh can retry", async () => {
  const pending = [];
  const s = setup(async () => resolved(), undefined, (token, lat, lon, input, signal) => new Promise(resolve => pending.push({ resolve, signal })));
  try {
    s.token.value = "b"; await tick();
    assert.equal(pending[0].signal.aborted, true);
    pending[0].resolve(detailed()); await tick();
    assert.equal(s.display.value.title, "历城");
    pending[1].resolve({ status: "unavailable" }); await tick();
    const retry = s.refresh();
    pending[2].resolve(detailed()); await retry;
    assert.equal(s.display.value.title, "示例花园");
    const last = s.refresh(); s.scope.stop(); pending[3].resolve(detailed("wgs84", "过期地址")); await last;
    assert.notEqual(s.display.value.title, "过期地址");
  } finally { s.scope.stop(); }
});

test("mismatched coordinates never show a precise address; nearby and approximate results have a clear explanation", async () => {
  const wrong = setup(async () => resolved(), undefined, async () => detailed("wgs84", "错误小区", 40, 120));
  try { await tick(); assert.equal(wrong.display.value.title, "历城"); } finally { wrong.scope.stop(); }
  const s = setup(async () => resolved(), undefined, async () => ({ ...detailed(), address: { ...detailed().address, name: "示例花园附近", nearby: true } }));
  try { await tick(); assert.match(s.display.value.title, /附近/); assert.match(s.display.value.note, /未确认/); } finally { s.scope.stop(); }
});

test("manual aliases stay visible alongside the actual coordinate region", async () => {
  const s = setup(async () => resolved(), { name: "济南侨梦苑", latitude: 36.67, longitude: 117.22, isManual: true });
  try {
    await tick(); assert.equal(s.display.value.title, "济南侨梦苑");
    assert.equal(s.display.value.address, "山东省 · 济南市 · 历城");
    assert.equal(s.display.value.badge, "手动坐标");
  } finally { s.scope.stop(); }
});

test("city or account switches abort pending lookups and never display the old region", async () => {
  const pending = [];
  const s = setup((token, lat, lon, signal) => new Promise(resolve => pending.push({ resolve, signal })));
  try {
    pending[0].resolve(resolved()); await tick();
    s.city.value = { ...s.city.value, latitude: 39.9, longitude: 116.4 };
    assert.equal(s.display.value.title, "当前位置");
    await tick(); assert.equal(pending[0].signal.aborted, true);
    s.token.value = "b"; await tick();
    pending[1].resolve(resolved(39.9, 116.4, "旧账户地区")); await tick();
    assert.equal(s.display.value.title, "当前位置");
    pending[2].resolve(resolved(39.9, 116.4, "朝阳")); await tick();
    assert.equal(s.display.value.title, "朝阳");
  } finally { s.scope.stop(); }
});

test("lookup failure leaves coordinate weather usable; selected cities need no reverse lookup", async () => {
  let calls = 0;
  const s = setup(async () => { calls++; throw new Error("offline"); });
  try {
    await tick(); assert.equal(s.display.value.address, "地区名称暂未获取");
    s.city.value = { name: "济南", latitude: 36.67, longitude: 117, admin1: "山东", country: "中国" };
    await tick(); assert.equal(calls, 1);
    assert.equal(s.display.value.address, "");
    assert.equal(s.display.value.title, "济南");
  } finally { s.scope.stop(); }
});

test("previous GPS preview is labelled as an old location and makes no reverse requests until fresh GPS arrives", async () => {
  let calls = 0;
  const s = setup(async () => { calls++; return resolved(); }, { name: "当前位置", latitude: 36.67, longitude: 117.22, isDeviceLocation: true, accuracy: 80, isLocationFallback: true, isPreviousLocation: true });
  try {
    await tick();
    assert.equal(calls, 0);
    assert.equal(s.display.value.title, "上次位置");
    assert.equal(s.display.value.badge, "上次位置");
    assert.equal(s.display.value.accuracy, "");
    s.city.value = { name: "当前位置", latitude: 36.67, longitude: 117.22, isDeviceLocation: true, accuracy: 12 };
    await tick();
    assert.equal(calls, 1);
    assert.equal(s.display.value.title, "历城");
    assert.equal(s.display.value.badge, "设备定位");
    assert.equal(s.display.value.accuracy, "定位精度约 12m");
  } finally { s.scope.stop(); }
});

test("fallback city and manual aliases preserve names while clearly identifying their source", async () => {
  const s = setup(async () => { throw new Error('must not geocode old locations'); }, { name: "家", latitude: 36.67, longitude: 117.22, isManual: true, isLocationFallback: true, isPreviousLocation: true, admin1: "手动输入", country: "自定义" });
  try {
    await tick();
    assert.equal(s.display.value.title, "家"); assert.equal(s.display.value.badge, "上次位置"); assert.equal(s.display.value.address, "");
    s.city.value = { name: "济南", isLocationFallback: true, isPreviousLocation: false, admin1: "山东", country: "中国" };
    assert.equal(s.display.value.badge, "默认城市"); assert.equal(s.display.value.address, "山东 · 中国");
  } finally { s.scope.stop(); }
});
