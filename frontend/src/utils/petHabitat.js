import {reactive} from "vue";
import {PET_SOCIAL_ACTIVITIES} from "./petSocial.js";
import {PET_YARD_ACTIVITIES,petYardFreeSlots} from "./petYardScenery.js";
export const PET_HABITAT_KEY="ma-pet-habitat-v1";
export const PET_ROOMS=Object.freeze([{id:"yard",name:"院子"},{id:"bedroom",name:"卧室"},{id:"care",name:"照料室"}]);
export const PET_CARE_ZONES=Object.freeze([{id:"dining",name:"用餐区"},{id:"bathroom",name:"洗浴区"},{id:"clinic",name:"护理区"}]);
export const CARE_ROOMS=Object.freeze({feed:"care",bathe:"care",treat:"care"});
export const CARE_ZONES=Object.freeze({feed:"dining",bathe:"bathroom",treat:"clinic"});
export const petRoomKey=id=>PET_CARE_ZONES.some(z=>z.id===id)?"care":PET_ROOMS.some(r=>r.id===id)?id:"";
export const petRoomName=id=>PET_ROOMS.find(r=>r.id===petRoomKey(id))?.name||"院子";
export const petCareZoneName=id=>PET_CARE_ZONES.find(z=>z.id===id)?.name||"用餐区";
const validZone=id=>PET_CARE_ZONES.some(z=>z.id===id);
function habitatRecord(record){const room=petRoomKey(record?.room)||"yard";return {room,sleeping:room==="bedroom"&&record?.sleeping===true,...(room==="care"?{zone:validZone(record?.zone)?record.zone:validZone(record?.room)?record.room:"dining"}:{})};}
export const petHabitatRecord=(records,id)=>habitatRecord(records?.[id]);
export function petDraggableYardActivity(state,id){
 if(!state?.scope||petHabitatRecord(state.records,id).room!=="yard"||petHabitatRecord(state.records,id).sleeping)return null;
 const j=state.journey,m=state.roaming?.[id],s=state.shelters?.[id];
 if(j?.id===id&&j.activity&&j.phase==="acting"&&Object.hasOwn(PET_YARD_ACTIVITIES,j.action))return {id,scope:state.scope,source:"manual",serial:j.serial,kind:j.action};
 if(m?.activity&&m.phase==="acting"&&Object.hasOwn(PET_YARD_ACTIVITIES,m.action))return {id,scope:state.scope,source:"roam",serial:m.serial,kind:m.action,...(m.groupId?{groupId:m.groupId}:{})};
 if(s?.place==="pavilion"&&s.phase==="sheltered")return {id,scope:state.scope,source:"weather",serial:s.serial,kind:"pavilion"};
 return null;
}
export function readPetHabitat(raw){try{const data=JSON.parse(raw||"null");if(data?.version!==1||!data.records||Array.isArray(data.records)||typeof data.records!=="object")return null;const records={};for(const [id,r] of Object.entries(data.records))if(id!=="__proto__"&&id!=="constructor"&&r&&petRoomKey(r.room))records[id]=habitatRecord(r);return {records,view:petRoomKey(data.view)||"yard"};}catch{return null;}}
export function createPetHabitat({storage,setTimer=setTimeout,clearTimer=clearTimeout,now=Date.now,reduced=()=>false,onError=()=>{}}){
 const state=reactive({scope:"",view:"yard",records:{},journey:null,shelters:{},weatherManual:{},roaming:{},activityDrag:null,gathering:null}),busy=()=>!!state.journey;let epoch=0,waiting=null,serial=0,shelterSerial=0;const shelterTimers=new Map(),roamTimers=new Map(),roamCompletions=new Map(),socialTimers=new Map(),socialCompletions=new Map();let roamSerial=0,dragSerial=0,gatherSerial=0,gatherTimer=0;
 function persist(){if(!state.scope)return;const j=state.journey,activity=!!j?.activity,records=activity?{...state.records,[j.id]:j.before}:{...state.records};for(const s of Object.values(state.shelters))records[s.id]={...s.before};for(const m of Object.values(state.roaming))records[m.id]={...m.before};const value=JSON.stringify({version:1,view:activity&&j.follow?j.from:state.view,records});try{storage.set(PET_HABITAT_KEY,state.scope,value);if(storage.get(PET_HABITAT_KEY,state.scope)!==value)throw Error();}catch{onError("当前生活状态已调整，但浏览器未能保存；刷新后可能恢复默认。");}}
 function release(value){if(waiting){const w=waiting;waiting=null;clearTimer(w.timer);w.resolve(value);}}
 function wait(ms,token,{hold=false}={}){if(token!==epoch)return Promise.resolve(false);if(state.journey?.skip||(!hold&&(reduced()||state.journey?.skipTravel)))return Promise.resolve(true);return new Promise(resolve=>{const entry={resolve,deadline:now()+ms,callback:()=>{if(waiting===entry)waiting=null;resolve(token===epoch);}};entry.timer=setTimer(entry.callback,ms);waiting=entry;});}
 function arm(map,key,callback,ms){const entry={callback,deadline:now()+ms};entry.timer=setTimer(callback,ms);map.set(key,entry);}
 function pauseClock(entry){if(!entry||entry.paused)return;clearTimer(entry.timer);entry.remaining=Math.max(0,entry.deadline-now());entry.paused=true;}
 function resumeClock(entry){if(!entry?.paused)return;entry.paused=false;entry.deadline=now()+entry.remaining;entry.timer=setTimer(entry.callback,entry.remaining);}
 const sameActivity=(a,b)=>!!a&&!!b&&a.id===b.id&&a.scope===b.scope&&a.source===b.source&&a.serial===b.serial&&a.groupId===b.groupId;
 const dragMatches=b=>sameActivity(b,state.activityDrag)&&b.dragToken===state.activityDrag.dragToken&&sameActivity(b,petDraggableYardActivity(state,b.id));
 function activityClock(b){return b.source==="manual"?waiting:b.source==="roam"?(b.groupId?socialTimers.get(b.groupId):roamTimers.get(b.id)):null;}
 function holdYardActivity(binding){if(state.activityDrag||!sameActivity(binding,petDraggableYardActivity(state,binding?.id)))return null;const clock=activityClock(binding);if(binding.source!=="weather"&&!clock)return null;const held={...binding,dragToken:++dragSerial};pauseClock(clock);state.activityDrag=held;return held;}
 function resumeYardActivity(binding){if(!dragMatches(binding))return false;const clock=activityClock(binding);state.activityDrag=null;resumeClock(clock);return true;}
 function dropYardActivity(binding){if(!dragMatches(binding))return false;
  if(binding.source==="manual"){epoch++;release(false);state.journey=null;}else if(binding.source==="roam")cancelRoam(binding.id,{persistState:false});
  state.activityDrag=null;takeWeatherControl(binding.id);state.records[binding.id]={room:"yard",sleeping:false};persist();return true;
 }

 function cancelGather({persistState=true}={}){const g=state.gathering;if(!g)return false;clearTimer(gatherTimer);gatherTimer=0;for(const id of g.moving){const m=state.roaming[id];if(m?.gatherId===g.serial){state.records[id]={...m.before};delete state.roaming[id];}}state.gathering=null;if(persistState)persist();return true;}
 function gather(ids,to,{scope,onComplete}={}){
  if(!state.scope||scope!==state.scope||state.gathering||state.activityDrag||!["yard","bedroom"].includes(to)||!Array.isArray(ids))return false;
  const unique=[...new Set(ids)].filter(id=>typeof id==="string"&&id&&!["__proto__","constructor","prototype"].includes(id)&&!petHabitatRecord(state.records,id).sleeping&&(state.journey?.id!==id||state.journey.activity&&state.journey.phase==="acting")&&(!state.roaming[id]||state.roaming[id].activity&&state.roaming[id].phase==="acting")&&(!state.shelters[id]||state.shelters[id].phase==="sheltered"));if(!unique.length)return false;
  if(state.journey?.activity&&unique.includes(state.journey.id)){epoch++;release(false);state.journey=null;}
  for(const id of unique)takeWeatherControl(id);
  const g={scope,serial:++gatherSerial,room:to,ids:unique,moving:[],phase:"leaving"};state.gathering=g;
  for(const id of unique){const before=petHabitatRecord(state.records,id);if(before.room===to)continue;g.moving.push(id);state.roaming[id]={id,scope,serial:++roamSerial,gatherId:g.serial,gather:true,before,from:before.room,to,sleeping:false,phase:"leaving"};}
  const valid=()=>state.scope===scope&&state.gathering?.serial===g.serial;
  const finish=()=>{gatherTimer=0;if(!valid())return;for(const id of g.moving){const m=state.roaming[id];if(m?.gatherId===g.serial){state.records[id]={room:to,sleeping:false};delete state.roaming[id];}}state.gathering=null;persist();onComplete?.({ids:unique,room:to,scope,serial:g.serial});};
  const enter=()=>{gatherTimer=0;if(!valid())return;state.gathering.phase="entering";for(const id of g.moving){const m=state.roaming[id];if(m?.gatherId===g.serial){state.records[id]={room:to,sleeping:false};m.phase="entering";}}if(reduced())finish();else gatherTimer=setTimer(finish,550);};
  persist();if(!g.moving.length||reduced())enter();else gatherTimer=setTimer(enter,450);return true;
 }
 function cancelSocial(groupId,{persistState=true}={}){const members=Object.values(state.roaming).filter(m=>m.groupId===groupId);if(!members.length)return false;clearTimer(socialTimers.get(groupId)?.timer);if(state.activityDrag?.groupId===groupId)state.activityDrag=null;socialTimers.delete(groupId);socialCompletions.delete(groupId);for(const m of members){state.records[m.id]={...m.before};delete state.roaming[m.id];}if(persistState)persist();return true;}
 function cancelRoam(id,{persistState=true}={}){const move=state.roaming[id];if(!move)return false;if(move.gather)return cancelGather({persistState});if(move.groupId)return cancelSocial(move.groupId,{persistState});clearTimer(roamTimers.get(id)?.timer);if(state.activityDrag?.source==="roam"&&state.activityDrag.id===id)state.activityDrag=null;roamTimers.delete(id);roamCompletions.delete(id);state.records[id]={...move.before};delete state.roaming[id];if(persistState)persist();return true;}
 function cancelRoams(options){for(const id of Object.keys(state.roaming))if((!options?.exceptBedtime||!state.roaming[id]?.bedtime)&&(!options?.automaticOnly||!state.roaming[id]?.manual))cancelRoam(id,options);}
 function roam(id,to,{scope,sleeping=false,activity="",bedtime=false,manual=false,onComplete}={}){
  let before=petHabitatRecord(state.records,id);const play=activity&&Object.hasOwn(PET_YARD_ACTIVITIES,activity)?PET_YARD_ACTIVITIES[activity]:null,existing=Object.values(state.roaming),slot=play?petYardFreeSlots(state,activity)[0]:undefined;
  if(!state.scope||scope!==state.scope||state.gathering||state.activityDrag||!id||state.roaming[id]||busy()&&(!manual||state.journey?.id===id)||!["yard","bedroom"].includes(to)||!["yard","bedroom",...(bedtime||manual?["care"]:[])].includes(before.room)||before.sleeping&&!manual||!bedtime&&state.shelters[id]||activity&&(!play||to!=="yard"||!manual&&before.room!=="yard"||slot===undefined)||existing.length&&(play?existing.some(m=>!m.activity):bedtime?existing.some(m=>!m.bedtime&&!m.manual):true))return false;
  if(bedtime){takeWeatherControl(id);before=petHabitatRecord(state.records,id);}
  const move={id,scope,serial:++roamSerial,before,from:before.room,to,sleeping:!play&&to==="bedroom"&&sleeping,phase:"leaving",...(bedtime?{bedtime:true}:{}),...(play?{activity:true,action:activity,slot,seatCount:3,manual}:{})};state.roaming[id]=move;if(typeof onComplete==="function")roamCompletions.set(id,onComplete);
  const valid=()=>state.scope===scope&&state.roaming[id]?.serial===move.serial;
  const finish=()=>{roamTimers.delete(id);if(!valid())return;if(busy()&&!move.manual){cancelRoam(id);return;}const done=roamCompletions.get(id);roamCompletions.delete(id);state.records[id]=play?{...move.before}:{room:to,sleeping:move.sleeping};delete state.roaming[id];persist();done?.();};
  const returnFromPlay=()=>{roamTimers.delete(id);if(!valid())return;if(busy()&&!move.manual){cancelRoam(id);return;}state.roaming[id].phase="returning";if(reduced())finish();else arm(roamTimers,id,finish,450);};
  const arrive=()=>{roamTimers.delete(id);if(!valid())return;if(busy()&&!move.manual){cancelRoam(id);return;}if(play){state.roaming[id].phase="acting";arm(roamTimers,id,returnFromPlay,play.duration);}else finish();};
  const enter=()=>{roamTimers.delete(id);if(!valid())return;if(busy()&&!move.manual){cancelRoam(id);return;}state.records[id]={room:to,sleeping:false};state.roaming[id].phase="entering";if(reduced())arrive();else arm(roamTimers,id,arrive,550);};
  if(reduced())enter();else arm(roamTimers,id,enter,450);return true;
 }
 function play(id,kind,{scope,onComplete}={}){if(!Object.hasOwn(PET_YARD_ACTIVITIES,kind))return false;return roam(id,"yard",{scope,activity:kind,manual:true,onComplete});}
 function socialize(ids,kind,{scope,names=[],onComplete}={}){
  const play=Object.hasOwn(PET_SOCIAL_ACTIVITIES,kind)?PET_SOCIAL_ACTIVITIES[kind]:null;if(!play||!Array.isArray(ids)||ids.length!==2||new Set(ids).size!==2||ids.some(id=>typeof id!=="string"||!id)||!state.scope||scope!==state.scope||busy()||state.gathering||state.activityDrag||ids.some(id=>state.roaming[id])||Object.values(state.roaming).some(m=>!m.activity))return false;
  const before=ids.map(id=>petHabitatRecord(state.records,id));if(before.some(r=>r.room!=="yard"||r.sleeping)||ids.some(id=>state.shelters[id]))return false;
  const serial=++roamSerial,groupId="social-"+serial,activity=["splash","pavilion"].includes(kind),slots=activity?petYardFreeSlots(state,kind):[];if(activity&&slots.length<2)return false;for(let slot=0;slot<2;slot++)state.roaming[ids[slot]]={id:ids[slot],scope,serial,groupId,peerId:ids[1-slot],peerName:names[1-slot]||"伙伴",slot:activity?slots[slot]:slot,seatCount:activity?3:undefined,socialKind:kind,before:{...before[slot]},from:"yard",to:"yard",sleeping:false,activity,action:kind,phase:activity?"leaving":"acting"};if(typeof onComplete==="function")socialCompletions.set(groupId,onComplete);
  const valid=()=>state.scope===scope&&ids.every(id=>state.roaming[id]?.groupId===groupId),phase=value=>{for(const id of ids)state.roaming[id].phase=value;};
  const finish=()=>{socialTimers.delete(groupId);if(!valid())return;if(busy()){cancelSocial(groupId);return;}const done=socialCompletions.get(groupId);socialCompletions.delete(groupId);for(let i=0;i<2;i++){state.records[ids[i]]={...before[i]};delete state.roaming[ids[i]];}persist();done?.();};
  const returnTogether=()=>{socialTimers.delete(groupId);if(!valid())return;if(busy()){cancelSocial(groupId);return;}phase("returning");if(reduced())finish();else arm(socialTimers,groupId,finish,450);};
  const act=()=>{socialTimers.delete(groupId);if(!valid())return;if(busy()){cancelSocial(groupId);return;}phase("acting");arm(socialTimers,groupId,returnTogether,play.duration);};
  const enter=()=>{socialTimers.delete(groupId);if(!valid())return;phase("entering");if(reduced())act();else arm(socialTimers,groupId,act,550);};
  if(!activity)act();else if(reduced())act();else arm(socialTimers,groupId,enter,450);return true;
 }
 function clearShelterTimer(id){if(shelterTimers.has(id)){clearTimer(shelterTimers.get(id));shelterTimers.delete(id);}}
 function clearWeather(){if(state.activityDrag?.source==="weather")state.activityDrag=null;for(const id of shelterTimers.keys())clearShelterTimer(id);state.shelters={};state.weatherManual={};}
 function shelterLater(s,ms,fn){clearShelterTimer(s.id);const valid=()=>state.scope===s.scope&&state.shelters[s.id]?.serial===s.serial;if(reduced()){if(valid())fn();return;}shelterTimers.set(s.id,setTimer(()=>{shelterTimers.delete(s.id);if(valid())fn();},ms));}
 function arriveWeather(s){s.phase="leaving";shelterLater(s,450,()=>{state.records[s.id]={room:s.place==="bedroom"?"bedroom":"yard",sleeping:false};s.phase="entering";shelterLater(s,500,()=>{s.phase="sheltered";persist();});});}
 function shelter(id,place,{slot=0,reason="避雨",force=false}={}){if(busy()||!state.scope||!id||!['bedroom','pavilion'].includes(place))return false;if(state.shelters[id])return true;if(place==="pavilion"){const slots=petYardFreeSlots(state,"pavilion",[id]);if(!slots.length)return false;if(!slots.includes(slot))slot=slots[0];}cancelRoam(id,{persistState:false});const before={...petHabitatRecord(state.records,id)};if(!force&&(state.weatherManual[id]||before.room!=="yard"||before.sleeping))return false;delete state.weatherManual[id];const s={id,scope:state.scope,serial:++shelterSerial,before,place,slot,reason,phase:"leaving",releaseAfter:false};state.shelters[id]=s;arriveWeather(state.shelters[id]);return true;}
 function holdWeather(id){const s=state.shelters[id];if(!s)return;clearShelterTimer(id);s.phase="held";}
 function releaseWeather(id){const s=state.shelters[id];if(!s||s.phase==="returning")return;if(state.journey?.id===id||s.phase==="held"){s.releaseAfter=true;return;}clearShelterTimer(id);state.records[id]={...s.before};s.phase="returning";shelterLater(s,450,()=>{state.records[id]={...s.before};delete state.shelters[id];persist();});}
 function resumeWeather(id){const s=state.shelters[id];if(!s||s.phase!=="held"||state.journey?.id===id)return;s.phase="sheltered";if(s.releaseAfter){releaseWeather(id);return;}if(s.place==="bedroom"&&petHabitatRecord(state.records,id).room!=="bedroom")arriveWeather(s);}
 function takeWeatherControl(id){cancelRoam(id,{persistState:false});const s=state.shelters[id];clearShelterTimer(id);if(s)delete state.shelters[id];state.weatherManual[id]=true;persist();}
 function syncWeather({wet=null,severe=false,reason="避雨",enabled=true,pets=[],blocked=false,bedtime=false}={}){
  if(state.activityDrag||state.gathering)return;
  if(wet===true){cancelRoams({persistState:false,exceptBedtime:true,automaticOnly:true});for(const m of Object.values(state.roaming))if(m.manual&&m.activity&&(m.action!=="pavilion"||severe)){cancelRoam(m.id,{persistState:false});delete state.weatherManual[m.id];}}
  const ids=new Set(pets.map(p=>p.id));for(const id of Object.keys(state.shelters))if(!ids.has(id)){clearShelterTimer(id);delete state.shelters[id];}
  if(wet===false||!enabled){if(wet===false)state.weatherManual={};for(const id of Object.keys(state.shelters)){const s=state.shelters[id];if(s.phase==="held"&&!blocked&&!busy())resumeWeather(id);releaseWeather(id);}return;}
  if(wet!==true||blocked||busy()||bedtime)return;
  for(const s of Object.values(state.shelters)){if(s.phase==="held")resumeWeather(s.id);if(severe&&s.place==="pavilion"&&s.phase!=="returning"){clearShelterTimer(s.id);s.place="bedroom";s.reason=reason;arriveWeather(s);}}
  const occupied=new Set([0,1,2].filter(slot=>!petYardFreeSlots(state,"pavilion").includes(slot)));
  for(const p of pets){if(state.roaming[p.id]?.activity||state.roaming[p.id]?.bedtime||state.shelters[p.id]||state.weatherManual[p.id]||petHabitatRecord(state.records,p.id).room!=="yard")continue;const slot=[0,1,2].find(i=>!occupied.has(i)),place=severe||p.sick||p.stage==="egg"||slot===undefined?"bedroom":"pavilion";if(shelter(p.id,place,{slot:slot??0,reason})&&place==="pavilion")occupied.add(slot);}
 }
 function configure(scope){if(state.scope===scope)return;cancelGather({persistState:false});state.activityDrag=null;epoch++;release(false);cancelRoams({persistState:false});clearWeather();state.journey=null;state.scope=scope;let saved;try{saved=readPetHabitat(storage.get(PET_HABITAT_KEY,scope));}catch{}state.records=saved?.records||{};state.view=saved?.view||"yard";}
 function navigate(room,{follow=false}={}){room=petRoomKey(room);if(!room)return;if(state.journey&&!follow)state.journey.follow=false;state.view=room;persist();}
 // A pointer drop is immediate; travel/care receipts remain owned by the journey.
 function dragToYard(id,scope){if(!state.scope||scope!==state.scope||busy()||!Object.hasOwn(state.records,id))return false;const before=petHabitatRecord(state.records,id);if(before.room!=="bedroom"||before.sleeping)return false;takeWeatherControl(id);state.records[id]={room:"yard",sleeping:false};state.view="yard";persist();return true;}
 function dragToBedroom(id,scope,{from="yard",sleeping=false}={}){if(!state.scope||scope!==state.scope||busy()||!id||!["yard","bedroom"].includes(from))return false;const before=petHabitatRecord(state.records,id);if(before.room!==from||before.sleeping)return false;takeWeatherControl(id);state.records[id]={room:"bedroom",sleeping:sleeping===true};state.view="bedroom";persist();return true;}
 function cancel(){const j=state.journey;if(!j||!["leaving","entering","arrived"].includes(j.phase))return false;epoch++;release(false);state.records[j.id]={...j.before};if(j.follow)state.view=j.from;state.journey=null;resumeWeather(j.id);persist();return true;}
 function finishActivity(){if(state.activityDrag)return false;const j=state.journey;if(!j?.activity)return false;if(["leaving","entering","arrived"].includes(j.phase))return cancel();if(j.phase!=="acting")return false;j.finishRequested=true;release(true);return true;}
 function skip(){const j=state.journey;if(!j||["saving","pending"].includes(j.phase))return;if(j.activity&&j.phase==="acting"){finishActivity();return;}if(j.activity&&["leaving","entering"].includes(j.phase)){j.skipTravel=true;release(true);return;}j.skip=true;release(true);}
 async function travel(id,to,{sleeping=false,action="",zone="",activity=false,follow=true}={}){const originalTo=to;to=petRoomKey(to);if(busy()||state.activityDrag||!state.scope||!id||!to)return {ok:false};cancelRoams({automaticOnly:true});cancelRoam(id,{persistState:false});zone=to==="care"?(validZone(zone)?zone:CARE_ZONES[action]|| (validZone(originalTo)?originalTo:"dining")):"";holdWeather(id);const before={...petHabitatRecord(state.records,id)},token=++epoch,j={id,token,serial:++serial,from:before.room,to,before,phase:"leaving",action,zone,sleeping,follow,skip:false,requestId:"",...(activity?{activity:true}:{})};state.journey=j;state.records[id]={...before,sleeping:false};
  if(!await wait(450,token))return {ok:false};if(epoch!==token)return {ok:false};state.records[id]=habitatRecord({room:to,zone,sleeping:false});if(state.journey.follow)navigate(to,{follow:true});state.journey.phase="entering";
  if(!await wait(550,token))return {ok:false};if(epoch!==token)return {ok:false};state.journey.phase="arrived";if(activity)state.journey.skipTravel=false;return {ok:true,token};
 }
 function settle(){const j=state.journey;if(!j)return;state.records[j.id]=habitatRecord({room:j.to,zone:j.zone,sleeping:j.sleeping});state.journey=null;resumeWeather(j.id);persist();}
 function wake(id){if(busy())return;cancelRoam(id,{persistState:false});const before=petHabitatRecord(state.records,id);state.records[id]={...before,sleeping:false};persist();}
 function saving(requestId=""){if(state.journey){state.journey.phase="saving";state.journey.requestId=requestId;}}
 function pending(){if(state.journey)state.journey.phase="pending";}
 async function complete(success,{delay=0}={}){const j=state.journey;if(!j||j.phase==="returning")return;const token=j.token;state.journey.phase=success?"acting":"returning";if(success&&!await wait(delay,token,{hold:!!j.activity}))return;if(epoch!==token||!state.journey)return;state.journey.phase="returning";if(!await wait(j.activity?450:350,token))return;if(epoch!==token)return;state.records[j.id]={...j.before};if(state.journey.follow)state.view=j.from;state.journey=null;resumeWeather(j.id);persist();}
 function dispose(){cancelGather({persistState:false});state.activityDrag=null;epoch++;release(false);cancelRoams({persistState:false});clearWeather();state.journey=null;}
 return {state,busy,play,gather,cancelGather,holdYardActivity,resumeYardActivity,dropYardActivity,roam,socialize,cancelRoam,cancelRoams,shelter,holdWeather,resumeWeather,releaseWeather,takeWeatherControl,syncWeather,configure,navigate,dragToYard,dragToBedroom,travel,settle,wake,saving,pending,complete,cancel,skip,finishActivity,dispose};
}
