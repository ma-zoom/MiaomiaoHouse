import { getPixelPetSpecies } from "./pixelPetSpecies.mjs";
export const PET_RULE_VERSION = 1;
export const PET_HOUR = 3600000;
export const PET_DAY = 24 * PET_HOUR;
export const PET_INCUBATION_MS = 10 * 60000;
export const PET_DAILY_AFFINITY_LIMIT = 12;
export const PET_STAGES = Object.freeze([
  { key: "egg", label: "神秘蛋", days: 0, careDays: 0 },
  { key: "baby", label: "幼生期", days: 0, careDays: 0 },
  { key: "child", label: "幼年期", days: 1, careDays: 1 },
  { key: "teen", label: "成长期", days: 3, careDays: 2 },
  { key: "adult", label: "成年期", days: 7, careDays: 4 }
]);
export const PET_ACTIONS = Object.freeze({
  feed: { label: "喂食", stat: "satiety", gain: 55, cooldown: 60000, affinity: 3 },
  bathe: { label: "洗澡", stat: "cleanliness", gain: 45, cooldown: 120000, affinity: 3 },
  treat: { label: "治疗", stat: "health", gain: 50, cooldown: 300000, affinity: 3 },
  pet: { label: "摸头", stat: "mood", gain: 16, cooldown: 30000, affinity: 2 }
});
const clamp = (value, low = 0, high = 100) => Math.max(low, Math.min(high, value));
const precise = (value) => Math.round(value * 1e6) / 1e6;
const stamp = (ms) => new Date(ms).toISOString();
export function petError(message, status = 400, code = "invalid_input") {
  return Object.assign(new Error(message), { status, code });
}
export function petDayKey(ms) {
  return new Date(ms + 8 * PET_HOUR).toISOString().slice(0, 10);
}
export function createPixelPet(id, now, species = "star-sprout") {
  const type=getPixelPetSpecies(species);
  return {
    id, species: type.id, name: type.defaultName, stage: "egg", ruleVersion: PET_RULE_VERSION, version: 1,
    createdAt: stamp(now), hatchAt: stamp(now + PET_INCUBATION_MS), lastSettledAt: stamp(now),
    stats: { satiety: 78, cleanliness: 72, health: 100, mood: 76 },
    affinity: 0, careDays: 0, lastCareDate: null, rewardDate: null, dailyAffinity: 0,
    lastActions: {}, neglectHours: 0, sick: false, protectedUntil: null
  };
}
// Absolute timestamps and threshold crossings keep settlement independent of refresh frequency.
// At most one day of deterioration is caught up; the unused gap is discarded, never carried forward.
export function settlePixelPet(source, now) {
  const pet = structuredClone(source);
  const events = [];
  const previous = Date.parse(pet.lastSettledAt);
  now = Math.max(previous, now);
  if (pet.stage === "egg" && now >= Date.parse(pet.hatchAt)) {
    pet.stage = "baby";
    events.push({ type: "hatched", at: pet.hatchAt, message: `${pet.name}破壳啦！新的陪伴开始了。` });
  }
  if (pet.stage !== "egg") {
    const from = Math.max(previous, Date.parse(pet.hatchAt));
    const hours = Math.min(24, Math.max(0, (now - from) / PET_HOUR));
    const protectedHours = clamp((Date.parse(pet.protectedUntil || "") - from) / PET_HOUR || 0, 0, hours);
    const lowAfter = Math.max(protectedHours, Math.min(
      Math.max(0, (pet.stats.satiety - 25) / 2),
      Math.max(0, (pet.stats.cleanliness - 25) / 1.5)
    ));
    const lowHours = Math.max(0, hours - lowAfter);
    const previouslySick = pet.sick;
    let sickHours = pet.sick ? hours : 0;
    if (!pet.sick && lowHours > 0) {
      const needed = Math.max(0, 6 - pet.neglectHours);
      if (lowHours >= needed) {
        const sickAt = from + (lowAfter + needed) * PET_HOUR;
        pet.sick = true;
        sickHours = Math.max(0, hours - lowAfter - needed);
        events.push({ type: "sick", at: stamp(sickAt), message: `${pet.name}有些不舒服，需要治疗和照料。` });
      }
      pet.neglectHours = Math.min(6, precise(pet.neglectHours + lowHours));
    } else if (!pet.sick && pet.stats.satiety > 25 && pet.stats.cleanliness > 25) {
      pet.neglectHours = 0;
    }
    pet.stats.satiety = precise(clamp(pet.stats.satiety - hours * 2, 20));
    pet.stats.cleanliness = precise(clamp(pet.stats.cleanliness - hours * 1.5, 20));
    pet.stats.mood = precise(clamp(pet.stats.mood - hours, 20));
    const recoveredHealth = clamp(pet.stats.health + (previouslySick ? 0 : hours - sickHours) * 2, 30);
    pet.stats.health = precise(clamp(recoveredHealth - sickHours, 30));
    const age = Math.max(0, now - Date.parse(pet.hatchAt)) / PET_DAY;
    if (!pet.sick && pet.stats.health >= 50) {
      for (const stage of PET_STAGES.slice(2)) {
        if (PET_STAGES.findIndex((item) => item.key === pet.stage) >= PET_STAGES.indexOf(stage)) continue;
        if (age < stage.days || pet.careDays < stage.careDays) break;
        pet.stage = stage.key;
        events.push({ type: "grown", at: stamp(now), stage: stage.key, message: `${pet.name}进入${stage.label}，长出了新的模样！` });
      }
    }
  }
  pet.lastSettledAt = stamp(now);
  return { pet, events };
}
export function isPixelPetAction(action) {
  return typeof action === "string" && Object.hasOwn(PET_ACTIONS, action);
}
export function applyPixelPetAction(pet, action, now) {
  if (!isPixelPetAction(action)) throw petError("请选择有效的照料操作。");
  const rule = PET_ACTIONS[action];
  if (pet.stage === "egg") throw petError("小伙伴还在蛋里，请等它破壳。", 409, "still_egg");
  const last = Date.parse(pet.lastActions[action] || "");
  if (Number.isFinite(last) && now - last < rule.cooldown) throw petError("刚刚照料过，稍等一下再来吧。", 409, "action_cooldown");
  if (action === "treat" && !pet.sick) throw petError("小伙伴很健康，暂时不需要治疗。", 409, "already_healthy");
  if (action !== "treat" && pet.stats[rule.stat] >= 95) {
    throw petError({ feed: "已经吃饱啦，稍后再喂吧。", bathe: "已经很干净啦，稍后再洗吧。", pet: "已经很开心啦，先休息一下吧。" }[action], 409, "stat_full");
  }
  const previousStat=pet.stats[rule.stat],previousAffinity=pet.affinity;
  pet.stats[rule.stat] = clamp(pet.stats[rule.stat] + rule.gain);
  const events = [];
  if (action === "treat") {
    pet.sick = false;
    pet.neglectHours = 0;
    pet.protectedUntil = stamp(now + 6 * PET_HOUR);
    events.push({ type: "treated", at: stamp(now), message: `${pet.name}恢复精神啦！接下来也要记得喂食和洗澡。` });
  } else if (pet.stats.satiety > 25 && pet.stats.cleanliness > 25) pet.neglectHours = 0;
  const day = petDayKey(now);
  if (pet.lastCareDate !== day) { pet.careDays++; pet.lastCareDate = day; }
  if (pet.rewardDate !== day) { pet.rewardDate = day; pet.dailyAffinity = 0; }
  const affinity = Math.min(rule.affinity, Math.max(0,PET_DAILY_AFFINITY_LIMIT - pet.dailyAffinity));
  pet.affinity = clamp(pet.affinity + affinity);
  pet.dailyAffinity += affinity;
  pet.lastActions[action] = stamp(now);
  const affinityGain=pet.affinity-previousAffinity;
  const reward={affinityGain,statGain:pet.stats[rule.stat]-previousStat,dailyUsed:pet.dailyAffinity,dailyLimit:PET_DAILY_AFFINITY_LIMIT,
    reason:affinityGain>0?"gained":previousAffinity>=100?"affinity_full":"daily_limit"};
  const message={feed:"吃饱了一点，小伙伴满足地眯起眼睛。",bathe:"洗得干干净净，软乎乎的！",treat:"治疗成功，小伙伴恢复精神啦。",pet:"摸摸收到啦，小伙伴更开心了。"}[action];
  const rewardMessage=affinityGain>0?`亲密度 +${affinityGain}。`:reward.reason==="affinity_full"?"亲密度已经满啦，照料已保存。":"今天的亲密奖励额度已用完，照料已保存。";
  return {events,reward,message:`${message} ${rewardMessage}`};
}
export function pixelPetDailySummary(pet,now){
  if(!pet)return null;const date=petDayKey(now),used=pet.rewardDate===date?clamp(pet.dailyAffinity,0,PET_DAILY_AFFINITY_LIMIT):0;
  return {date,cared:pet.lastCareDate===date,affinityUsed:used,affinityLimit:PET_DAILY_AFFINITY_LIMIT,affinityRemaining:PET_DAILY_AFFINITY_LIMIT-used,affinityMaxed:pet.affinity>=100};
}
export function pixelPetNeeds(pet){
  if(pet.stage==="egg")return ["incubating"];
  return [pet.sick?"sick":null,pet.stats.satiety<35?"hungry":null,pet.stats.cleanliness<35?"dirty":null].filter(Boolean);
}
export function pixelPetSummary(pet, now) {
  if (!pet) return null;
  const index = PET_STAGES.findIndex((stage) => stage.key === pet.stage);
  const next = PET_STAGES[index + 1] || null;
  const age = Math.max(0, now - Date.parse(pet.hatchAt)) / PET_DAY;
  return {
    stageLabel: PET_STAGES[index]?.label || "小伙伴",
    ageDays: Math.floor(age),
    daily:pixelPetDailySummary(pet,now),
    growthConditions:next&&pet.stage!=="egg"?{ageReady:age>=next.days,careReady:pet.careDays>=next.careDays,healthReady:!pet.sick&&pet.stats.health>=50,
      ageRemaining:Math.max(0,Math.ceil(next.days-age)),careRemaining:Math.max(0,next.careDays-pet.careDays),healthMinimum:50}:null,
    incubationProgress: clamp((now - Date.parse(pet.createdAt)) / PET_INCUBATION_MS * 100),
    nextStage: next ? { ...next, ageProgress: clamp(age / (next.days || 1) * 100), careProgress: clamp(pet.careDays / (next.careDays || 1) * 100) } : null,
    cooldowns: Object.fromEntries(Object.entries(PET_ACTIONS).map(([key, rule]) => [key,
      Math.max(0, (Date.parse(pet.lastActions[key] || "") || 0) + rule.cooldown - now)]))
  };
}