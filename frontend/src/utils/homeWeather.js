import {reactive} from "vue";
export const HOME_WEATHER_KEY="ma_home_weather_cache";
export const HOME_WEATHER_CITY_KEY="ma_selected_city";
export const DEFAULT_HOME_CITY=Object.freeze({name:"济南",latitude:36.67,longitude:117});
export const HOME_WEATHER_REFRESH_MS=10*60*1000,HOME_WEATHER_FRESH_MS=20*60*1000;
const rainCodes=new Set([51,53,55,56,57,61,63,65,66,67,80,81,82,95,96,99]),snowCodes=new Set([71,73,75,77,85,86]);
export function homeWeatherCondition(code,wind=0){
 const labels={0:"晴朗",1:"晴间多云",2:"多云",3:"阴天",45:"雾",48:"雾凇",51:"毛毛雨",53:"毛毛雨",55:"毛毛雨",56:"冻雨",57:"冻雨",61:"小雨",63:"中雨",65:"大雨",66:"冻雨",67:"冻雨",71:"小雪",73:"中雪",75:"大雪",77:"冰粒",80:"阵雨",81:"阵雨",82:"强阵雨",85:"阵雪",86:"大阵雪",95:"雷阵雨",96:"雷雨伴雹",99:"强雷雨伴雹"};
 const rain=rainCodes.has(code),snow=snowCodes.has(code),storm=[95,96,99].includes(code),windy=Number(wind)>=40;
 return {label:labels[code]||"天气待确认",kind:storm?"storm":rain?"rain":snow?"snow":[45,48].includes(code)?"fog":[2,3].includes(code)?"cloudy":[0,1].includes(code)?"sunny":"unknown",hazard:rain||snow||windy,severe:storm||snow||windy||[55,56,57,65,66,67,82].includes(code),reason:snow?"避雪":rain?"避雨":windy?"避风":"",known:Object.hasOwn(labels,code)};
}
const finite=v=>typeof v==="number"&&Number.isFinite(v);
export function normalizeHomeCity(value){return value&&finite(value.latitude)&&finite(value.longitude)&&Math.abs(value.latitude)<=90&&Math.abs(value.longitude)<=180?{...value,name:String(value.name||"坐标位置").slice(0,80)}:null;}
const sameCity=(a,b)=>!!a&&!!b&&Math.abs(a.latitude-b.latitude)<.001&&Math.abs(a.longitude-b.longitude)<.001;
export function homeWeatherSnapshot(data,city,now){
 const cur=data?.current;if(!cur||!finite(cur.weather_code)||!finite(cur.temperature_2m))return null;const condition=homeWeatherCondition(cur.weather_code,cur.wind_speed_10m),daily=data.daily||{},round=v=>finite(v)?Math.round(v):null;
 return {weatherCode:cur.weather_code,temp:round(cur.temperature_2m),label:condition.label,cityName:city.name,city:{name:city.name,latitude:city.latitude,longitude:city.longitude,isManual:city.isManual===true},latitude:city.latitude,longitude:city.longitude,tempMax:round(daily.temperature_2m_max?.[0]),tempMin:round(daily.temperature_2m_min?.[0]),humidity:finite(cur.relative_humidity_2m)?cur.relative_humidity_2m:null,windSpeed:finite(cur.wind_speed_10m)?cur.wind_speed_10m.toFixed(1):"—",isDay:cur.is_day===0?false:cur.is_day===1?true:null,fetchedAt:now};
}
export function createHomeWeatherSession({request,storage,now=Date.now}){
 const state=reactive({weather:null,city:{...DEFAULT_HOME_CITY},loading:false,error:"",checkedAt:now(),scope:""});let token="",generation=0,revision=0,flight=null,disposed=false;
 const parse=(key,scope)=>{try{return JSON.parse(storage.get(key,scope)||"null");}catch{return null;}};
 const selectedCity=(allowMemory=true)=>{const selected=normalizeHomeCity(parse(HOME_WEATHER_CITY_KEY,state.scope)),cached=parse(HOME_WEATHER_KEY,state.scope),manual=cached?.city?.isManual===true?normalizeHomeCity(cached.city):null;return selected||manual||(allowMemory&&state.city.isManual===true?state.city:{...DEFAULT_HOME_CITY});};
 function fresh(){state.checkedAt;const at=state.weather?.fetchedAt;return finite(at)&&at<=now()+60000&&now()-at<=HOME_WEATHER_FRESH_MS&&sameCity(state.weather,state.city);}
 function configure({scope,token:nextToken}){scope=String(scope||"anonymous");if(state.scope===scope&&token===nextToken&&!disposed)return;generation++;revision++;flight=null;disposed=false;token=nextToken;state.scope=scope;state.loading=false;state.error="";state.city=selectedCity(false);state.checkedAt=now();const saved=parse(HOME_WEATHER_KEY,scope);state.weather=saved&&finite(saved.weatherCode)&&finite(saved.temp)&&(sameCity(saved,state.city)||(!finite(saved.latitude)&&saved.cityName===state.city.name))?saved:null;}
 function accept(data,city,{scope=state.scope,token:sourceToken=token}={}){city=normalizeHomeCity(city);if(disposed||scope!==state.scope||sourceToken!==token||!city)return false;const weather=homeWeatherSnapshot(data,city,now());if(!weather)return false;revision++;flight=null;state.city=city;state.weather=weather;state.loading=false;state.error="";state.checkedAt=now();try{storage.set(HOME_WEATHER_KEY,state.scope,JSON.stringify(weather));}catch{}return true;}
 function refresh({city=selectedCity(),force=false}={}){
  state.checkedAt=now();city=normalizeHomeCity(city)||{...DEFAULT_HOME_CITY};if(disposed||!token)return Promise.resolve(false);
  if(flight&&sameCity(flight.city,city))return flight.promise;
  if(!force&&sameCity(state.city,city)&&fresh()&&now()-state.weather.fetchedAt<HOME_WEATHER_REFRESH_MS)return Promise.resolve(true);
  const version=++revision,epoch=generation,sourceToken=token,scope=state.scope;if(!sameCity(state.city,city))state.weather=null;state.city=city;state.loading=true;state.error="";
  const promise=(async()=>{try{const data=await request(sourceToken,city.latitude,city.longitude,force);if(disposed||epoch!==generation||version!==revision)return false;if(!accept(data,city,{scope,token:sourceToken}))throw Error("invalid weather");return true;}catch{if(!disposed&&epoch===generation&&version===revision){state.error="天气同步失败";state.checkedAt=now();}return false;}finally{if(!disposed&&epoch===generation&&version===revision){state.loading=false;flight=null;}}})();
  flight={city,promise};return promise;
 }
 function dispose(){disposed=true;generation++;revision++;flight=null;state.loading=false;}
 return {state,configure,refresh,accept,fresh,dispose};
}
