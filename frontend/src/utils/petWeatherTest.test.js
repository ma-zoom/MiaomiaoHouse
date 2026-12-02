import {describe,it,expect} from "vitest";
import {PET_WEATHER_TEST_PRESETS,petWeatherTestSnapshot} from "./petWeatherTest.js";
import {homeWeatherCondition} from "./homeWeather.js";
describe("manual pet weather samples",()=>{
 it.each(PET_WEATHER_TEST_PRESETS)("uses the real weather behavior for $name",preset=>{const snapshot=petWeatherTestSnapshot(preset.code,{temp:0,cityName:"真实城市"},123);expect(snapshot).toMatchObject({weatherCode:preset.code,temp:0,fetchedAt:123,cityName:"测试天气",source:"manual-test"});const condition=homeWeatherCondition(snapshot.weatherCode,Number(snapshot.windSpeed));expect(condition.known).toBe(true);expect(condition.hazard).toBe(preset.code!==0);expect(condition.severe).toBe([65,95,73].includes(preset.code));});
 it("rejects unknown samples and never modifies the real source",()=>{const live={weatherCode:95,temp:19,cityName:"真实城市",city:{name:"真实城市"}},before=structuredClone(live);for(const code of [null,undefined,999,"61",NaN])expect(petWeatherTestSnapshot(code,live,123)).toBeNull();petWeatherTestSnapshot(61,live,123);expect(live).toEqual(before);expect(petWeatherTestSnapshot(0,null,123).temp).toBe(22);});
});
