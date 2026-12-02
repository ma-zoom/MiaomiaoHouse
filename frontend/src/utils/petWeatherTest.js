import {homeWeatherCondition} from "./homeWeather.js";
export const PET_WEATHER_TEST_PRESETS=Object.freeze([
 Object.freeze({code:0,name:"晴天",expected:"自动避雨的伙伴返回原位"}),
 Object.freeze({code:61,name:"小雨",expected:"最多2位亭下，其余回屋避雨"}),
 Object.freeze({code:65,name:"大雨",expected:"伙伴全部回屋避雨"}),
 Object.freeze({code:95,name:"雷雨",expected:"伙伴全部回屋避雨"}),
 Object.freeze({code:73,name:"下雪",expected:"伙伴全部回屋避雪"})
]);
export function petWeatherTestSnapshot(code,live=null,now=Date.now()){
 if(!PET_WEATHER_TEST_PRESETS.some(p=>p.code===code))return null;
 return {weatherCode:code,label:homeWeatherCondition(code).label,temp:Number.isFinite(live?.temp)?live.temp:22,cityName:"测试天气",windSpeed:"8.0",isDay:true,fetchedAt:now,source:"manual-test"};
}
