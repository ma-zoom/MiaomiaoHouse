import { describe, expect, it, vi } from "vitest";
import { createWeatherAddressService } from "../src/weatherAddressService.js";

const config = { amapKey: "fixture-only" };
const geocode = () => ({ status: "1", regeocode: { formatted_address: "山东省济南市历城区示例街道示例小区", addressComponent: { province: "山东省", city: "济南市", district: "历城区", township: "示例街道", neighborhood: { name: [] }, building: { name: [] }, streetNumber: { street: "示例路" } }, aois: [{ name: "示例小区", distance: "0", type: "120300", area: "10000" }], pois: [] } });
const setup = payload => {
  const request = vi.fn(async input => new URL(input).pathname.includes("convert") ? Response.json({ status: "1", locations: "117.229012,36.671789" }) : Response.json(payload || geocode()));
  return { request, service: createWeatherAddressService({ config, request }) };
};

describe("detailed weather address", () => {
  it("uses six decimal places and a containing AOI rather than a rounded weather grid", async () => {
    const s = setup();
    const data = await s.service.getAddress(36.671234, 117.223456);
    expect(data).toMatchObject({ latitude: 36.671234, longitude: 117.223456, coordinateSystem: "gcj02", source: "amap", status: "available", address: { name: "示例小区", scope: "place", nearby: false } });
    expect(new URL(s.request.mock.calls[0][0]).searchParams.get("location")).toBe("117.223456,36.671234");
    expect(JSON.stringify(data)).not.toContain("fixture-only");
  });

  it("converts browser WGS84 coordinates before address lookup and preserves the original input", async () => {
    const s = setup();
    const result = await s.service.getAddress(36.671234, 117.223456, { coordinateSystem: "wgs84", accuracy: 30 });
    expect(new URL(s.request.mock.calls[0][0]).searchParams.get("coordsys")).toBe("gps");
    expect(new URL(s.request.mock.calls[1][0]).searchParams.get("location")).toBe("117.229012,36.671789");
    expect(result.latitude).toBe(36.671234);
    expect(result.longitude).toBe(117.223456);
  });

  it("prefers the actual community over a nearer shop and marks outside residential results as nearby", async () => {
    const payload = geocode();
    payload.regeocode.pois = [{ name: "餐厅", type: "餐饮服务", distance: "1" }];
    payload.regeocode.addressComponent.neighborhood.name = "社区实际名称";
    expect((await setup(payload).service.getAddress(36, 117)).address.name).toBe("社区实际名称");
    payload.regeocode.addressComponent.neighborhood.name = [];
    payload.regeocode.aois[0].distance = "65";
    expect((await setup(payload).service.getAddress(36, 117)).address).toMatchObject({ name: "示例小区附近", nearby: true, scope: "nearby", distanceMeters: 65 });
    payload.regeocode.aois[0].distance = [];
    expect((await setup(payload).service.getAddress(36, 117)).address.scope).toBe("street");
  });

  it("does not label a community or full street address when device accuracy is poor", async () => {
    const s = setup();
    const data = await s.service.getAddress(36, 117, { accuracy: 1200 });
    expect(data.address).toMatchObject({ name: "历城区", scope: "region", approximate: true });
    expect(data.address.fullAddress).not.toMatch(/小区|示例街道/);
    expect((await s.service.getAddress(36, 117, { accuracy: 350 })).address).toMatchObject({ name: "示例街道", scope: "township" });
  });

  it("handles municipality empty arrays and missing community fields", async () => {
    const payload = geocode();
    Object.assign(payload.regeocode.addressComponent, { province: "北京市", city: [], district: "海淀区", township: [], streetNumber: {}, building: { name: "示例大厦" } });
    payload.regeocode.aois = [];
    const data = await setup(payload).service.getAddress(39.9, 116.4);
    expect(data.address).toMatchObject({ name: "示例大厦", admin2: "北京市" });
    expect(data.address.context).toBe("北京市 · 海淀区");
  });

  it("never continues with an invalid conversion or returns upstream credentials in failures", async () => {
    const request = vi.fn(async () => Response.json({ status: "1", locations: "0,0" }));
    const s = createWeatherAddressService({ config, request });
    expect((await s.getAddress(36, 117, { coordinateSystem: "wgs84" })).reason).toBe("conversion_failed");
    expect(request).toHaveBeenCalledTimes(1);
    const denied = createWeatherAddressService({ config, request: async () => Response.json({ status: "0", info: "fixture-only", infocode: "10001" }) });
    expect(await denied.getAddress(36, 117)).toEqual({ latitude: 36, longitude: 117, coordinateSystem: "gcj02", status: "unavailable", reason: "provider_unavailable" });
  });

  it("validates coordinates, source and accuracy before making provider calls", async () => {
    const s = setup();
    for (const args of [["", 117], [91, 117], [36, "117abc"], [36, 117, { coordinateSystem: "unknown" }], [36, 117, { accuracy: -1 }]]) await expect(s.service.getAddress(...args)).rejects.toMatchObject({ status: 400 });
    expect(s.request).not.toHaveBeenCalled();
    expect((await createWeatherAddressService({ config: {}, request: s.request }).getAddress(36, 117)).reason).toBe("not_configured");
  });

  it("merges concurrent lookups only and does not reuse addresses across accuracy or source changes", async () => {
    const s = setup();
    await Promise.all([s.service.getAddress(36, 117), s.service.getAddress(36, 117)]);
    expect(s.request).toHaveBeenCalledTimes(1);
    await s.service.getAddress(36, 117);
    expect(s.request).toHaveBeenCalledTimes(2);
    await s.service.getAddress(36, 117, { accuracy: 1000 });
    expect(s.request).toHaveBeenCalledTimes(3);
  });

  it("aborts slow providers without hanging coordinate weather", async () => {
    vi.useFakeTimers();
    try {
      let signal;
      const service = createWeatherAddressService({ config, request: (url, options) => new Promise((resolve, reject) => {
        signal = options.signal;
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }) });
      const result = service.getAddress(36, 117);
      await vi.advanceTimersByTimeAsync(5501);
      expect(signal.aborted).toBe(true);
      expect((await result).status).toBe("unavailable");
    } finally { vi.useRealTimers(); }
  });
});
