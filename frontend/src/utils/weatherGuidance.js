import { weatherDateAt } from "../../../shared/weatherComparison.mjs";
import { finiteWeatherNumber as number, normalizeHourlyTrend } from "./weatherHourlyTrend.js";

const wetCode = code => code != null && ((code >= 51 && code <= 67) || (code >= 71 && code <= 99));
const outfits = [
  { below: 0, name: "寒冷 · 加强保暖", upper: "保暖内搭、厚毛衣", lower: "加绒长裤", shoes: "保暖防滑鞋", extras: "羽绒服、围巾" },
  { below: 8, name: "偏冷 · 注意保暖", upper: "厚毛衣、卫衣", lower: "厚长裤", shoes: "保暖运动鞋", extras: "棉服、大衣" },
  { below: 16, name: "凉爽 · 适当添衣", upper: "长袖、针织衫", lower: "长裤", shoes: "运动鞋、休闲鞋", extras: "夹克、薄毛衣" },
  { below: 23, name: "舒适 · 灵活搭配", upper: "衬衫、薄长袖", lower: "轻薄长裤", shoes: "透气运动鞋", extras: "薄开衫" },
  { below: 28, name: "偏热 · 轻薄透气", upper: "短袖、薄衬衫", lower: "轻薄长裤、短裤", shoes: "透气休闲鞋", extras: "轻薄防晒外套" },
  { below: Infinity, name: "炎热 · 穿着清爽", upper: "透气短袖、速干衣", lower: "宽松薄裤、短裤", shoes: "透气鞋", extras: "遮阳帽、饮水" }
];

export function buildWeatherGuidance(weather, now = new Date(), insights = null) {
  const date = weatherDateAt(now, weather?.timezone, weather?.utc_offset_seconds);
  const current = weather?.current || {}, daily = weather?.daily || {};
  const index = daily.time?.findIndex(day => day === date) ?? -1;
  const low = number(daily.temperature_2m_min?.[index]), high = number(daily.temperature_2m_max?.[index]);
  const apparent = number(current.apparent_temperature), temperature = number(current.temperature_2m);
  const reference = apparent ?? temperature ?? (low != null && high != null ? (low + high) / 2 : null);
  const outfit = reference == null ? null : outfits.find(item => reference < item.below);
  const hourly = normalizeHourlyTrend(weather, now), probabilities = hourly.map(point => point.probability).filter(value => value != null);
  const probability = probabilities.length ? Math.max(...probabilities) : null;
  const currentCode = number(current.weather_code), dayCode = number(daily.weather_code?.[index]);
  const wet = (number(current.precipitation) || 0) > 0 || wetCode(currentCode) || wetCode(dayCode) || (probability != null && probability >= 40);
  const wind = number(current.wind_speed_10m), windy = wind != null && wind >= 29;
  const uv = number(daily.uv_index_max?.[index]);
  const swing = low != null && high != null && high >= low ? Math.round(high - low) : null;
  const aq = insights?.airQuality?.status === "available" ? insights.airQuality : null;
  const aqi = aq ? number(aq.aqi) : null;
  const aqCategory = aq?.category || (aqi != null ? (aqi <= 50 ? "优" : aqi <= 100 ? "良" : aqi <= 150 ? "轻度污染" : aqi <= 200 ? "中度污染" : "重度污染") : "");
  const maskItem = aqi == null
    ? { key: "mask", label: "口罩", status: "按需", advised: false, reason: "未接入空气质量数据，请结合个人需要选择。" }
    : aqi > 150
      ? { key: "mask", label: "口罩", status: "强烈建议", advised: true, reason: `当前空气质量${aqCategory}（AQI ${Math.round(aqi)}），外出建议佩戴防护口罩。` }
      : aqi > 100
        ? { key: "mask", label: "口罩", status: "建议", advised: true, reason: `当前空气质量${aqCategory}（AQI ${Math.round(aqi)}），敏感人群建议佩戴口罩。` }
        : { key: "mask", label: "口罩", status: "可不带", advised: false, reason: `当前空气质量${aqCategory}（AQI ${Math.round(aqi)}），空气较清新。` };
  const unknown = "暂无数据，按需选择";
  const notes = [];
  if (swing != null && swing >= 8) notes.push(`今日温差约 ${swing}℃，早晚加一层，午后按需脱减。`);
  else if (reference != null && reference < 10) notes.push("体感偏冷，外出注意保暖，分层穿着更方便。" );
  else if (reference != null && reference >= 28) notes.push("体感偏热，选择透气衣物，随身备水。" );
  if (wet) notes.push(windy ? "有降水且风较大，优先选择雨衣、防水防滑鞋。" : probability != null && probability >= 40 ? `未来24小时最高降雨概率 ${Math.round(probability)}%，建议携带雨具。` : "预报或实况有降水，建议携带雨具，注意路面湿滑。");
  else if (probability == null) notes.push("降雨概率暂缺，出门前再留意天气变化。");
  if (uv != null && uv >= 6) notes.push("紫外线较强，出门注意遮阳，尽量减少长时间曝晒。" );
  if (aqi != null && aqi > 100) notes.push(`空气质量${aqCategory}（AQI ${Math.round(aqi)}），外出注意防护，减少高强度户外运动。`);
  if (windy && !wet) notes.push("风较大，建议加一层防风外套，户外活动注意防风。");
  if (!notes.length) notes.push(reference == null ? "天气数据暂不完整，穿着请结合个人体感调整。" : "结合个人体感增减衣物，出门前查看最新预报。");
  return {
    label: outfit?.name || "穿衣参考暂缺",
    reference, position: reference == null ? 50 : Math.max(3, Math.min(97, (reference + 10) / 50 * 100)),
    basis: [apparent != null ? `体感 ${Math.round(apparent)}℃` : temperature != null ? `当前 ${Math.round(temperature)}℃` : "", low != null && high != null ? `今日 ${Math.round(low)}～${Math.round(high)}℃` : ""].filter(Boolean).join(" · ") || "天气数据暂缺",
    clothing: [
      { label: "上装", value: outfit?.upper || unknown },
      { label: "下装", value: outfit?.lower || unknown },
      { label: "鞋类", value: wet ? "防水防滑鞋" : outfit?.shoes || unknown },
      { label: "配件", value: outfit ? [outfit.extras, windy ? "防风外套" : ""].filter(Boolean).join("、") : unknown }
    ],
    items: [
      maskItem,
      { key: "umbrella", label: windy && wet ? "雨衣" : "雨伞", status: wet ? "建议" : probability == null ? "按需" : "可不带", advised: wet, reason: wet ? "有降水信号，外出备好雨具。" : probability == null ? "降雨概率暂无数据。" : "已获取时段降雨概率较低。" },
      { key: "glasses", label: "太阳镜", status: uv == null ? "按需" : uv >= 3 ? "建议" : "可不带", advised: uv != null && uv >= 3, reason: uv == null ? "紫外线数据暂缺。" : `今日紫外线指数 ${uv}。` },
      { key: "hat", label: "遮阳帽", status: uv == null ? "按需" : uv >= 3 ? "建议" : "可不带", advised: uv != null && uv >= 3, reason: "根据日照和个人需要选择。" },
      { key: "gloves", label: "手套", status: reference == null ? "按需" : reference <= 5 ? "建议" : "可不带", advised: reference != null && reference <= 5, reason: reference == null ? "温度参考暂缺。" : "根据体感温度选择手部保暖。" }
    ],
    notes, probability,
    travel: wet ? "有降水，留意路面湿滑" : windy ? "风较大，外出注意防风" : "出行前留意最新预报"
  };
}
