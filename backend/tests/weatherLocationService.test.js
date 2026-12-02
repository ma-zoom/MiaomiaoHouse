import { describe, expect, it, vi } from "vitest";
import { createWeatherLocationService } from "../src/weatherLocationService.js";

const config = { qweatherKey: "fixture-only", qweatherHost: "fixture.invalid" };
const place = { type: "city", id: "101120113", lat: "36.67", lon: "117.22", tz: "Asia/Shanghai", name: "历城", adm1: "山东省", adm2: "济南市", country: "中国" };

describe("coordinate region lookup", () => {
  it("returns region names while preserving the requested coordinates and weather query precision", async () => {
    const request = vi.fn(async () => Response.json({ code: "200", location: [place] }));
    const data = await createWeatherLocationService({ config, request }).getLocation(36.67123, 117.22345);
    expect(data).toMatchObject({ status: "available", latitude: 36.67123, longitude: 117.22345, location: { name: "历城", admin1: "山东省", admin2: "济南市", scope: "region", timezone: "Asia/Shanghai" } });
    expect(new URL(request.mock.calls[0][0]).searchParams.get("location")).toBe("117.22,36.67");
    expect(request.mock.calls[0][1].headers["X-QW-Api-Key"]).toBe("fixture-only");
  });

  it("chooses the nearest valid region and rejects far or invalid candidates", async () => {
    let candidates = [{ ...place, name: "较远地区", lat: "36.9" }, place];
    const service = createWeatherLocationService({ config, request: async () => Response.json({ code: "200", location: candidates }) });
    expect((await service.getLocation(36.67, 117.22)).location.name).toBe("历城");
    for (const invalid of [{ ...place, lat: "0" }, { ...place, tz: "invalid/zone" }, { ...place, type: "poi" }, { ...place, lat: "" }]) {
      candidates = [invalid];
      expect((await service.getLocation(36.67, 117.22)).status).toBe("unavailable");
    }
  });

  it("merges simultaneous requests without persisting a location cache", async () => {
    let resolve;
    const request = vi.fn(() => new Promise(done => { resolve = done; }));
    const service = createWeatherLocationService({ config, request });
    const a = service.getLocation(36.67, 117.22), b = service.getLocation(36.67, 117.22);
    resolve(Response.json({ code: "200", location: [place] }));
    expect((await a).location.name).toBe("历城"); await b;
    expect(request).toHaveBeenCalledTimes(1);
    const c = service.getLocation(36.67, 117.22);
    resolve(Response.json({ code: "200", location: [place] })); await c;
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("isolates provider failures and validates coordinates before accessing the provider", async () => {
    const request = vi.fn(async () => { throw new Error("offline"); });
    const service = createWeatherLocationService({ config, request });
    for (const coords of [[null, 117], ["", 117], [36, 181], ["abc", 117]]) await expect(service.getLocation(...coords)).rejects.toMatchObject({ status: 400 });
    expect(request).not.toHaveBeenCalled();
    expect((await service.getLocation(36.67, 117.22)).status).toBe("unavailable");
    expect((await createWeatherLocationService({ config: {}, request }).getLocation(36, 117)).reason).toBe("not_configured");
  });
});
