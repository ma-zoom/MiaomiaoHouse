import {reactive} from "vue";
import {PET_SOCIAL_ACTIVITIES} from "./petSocial.js";
import {PET_YARD_ACTIVITIES,petYardFreeSlots} from "./petYardScenery.js";
import {petHabitatRecord} from "./petHabitat.js";
export const PET_FREE_ROAM_KEY="ma-pet-free-roaming-v1";
export const PET_ROAM_PACES=Object.freeze([{id:"relaxed",name:"悠闲",min:60,max:140},{id:"playful",name:"活泼",min:25,max:65},{id:"lively",name:"热闹",min:10,max:30}]);
const safeId=id=>typeof id==="string"&&id.length>0&&id.length<=160&&!["__proto__","constructor","prototype"].includes(id);
export function readPetFreeRoaming(raw,now=Date.now()){
 try{const d=JSON.parse(raw||"null");if(d?.version!==1)return null;const modes={},holds={},sleepers={};
  if(d.modes&&typeof d.modes==="object"&&!Array.isArray(d.modes))for(const [id,mode]of Object.entries(d.modes))if(safeId(id)&&mode==="stay")modes[id]="stay";
  for(const [field,target]of [["holds",holds],["sleepers",sleepers]])if(d[field]&&typeof d[field]==="object"&&!Array.isArray(d[field]))for(const [id,value]of Object.entries(d[field]))if(safeId(id)&&Number.isFinite(value)&&value>(field==="sleepers"?0:now-86400000)&&value<=now+86400000)target[id]=value;
  return {enabled:d.enabled!==false,pace:PET_ROAM_PACES.some(p=>p.id===d.pace)?d.pace:"playful",allowSleep:d.allowSleep!==false,allowSplash:d.allowSplash!==false,allowPavilion:d.allowPavilion!==false,allowBench:d.allowBench!==false,allowSocial:d.allowSocial!==false,modes,holds,sleepers};
 }catch{return null;}
}
export function createPetFreeRoaming({habitat,storage,getRuntime,now=Date.now,random=Math.random,onError=()=>{}}){
 const state=reactive({scope:"",enabled:true,pace:"playful",allowSleep:true,allowSplash:true,allowPavilion:true,allowBench:true,allowSocial:true,modes:{},holds:{},sleepers:{},lastActivity:"",status:"清醒伙伴会按自己的节奏自由串门",nextAt:0});
 const due=new Map();let nextTurn=0;
 const range=(min,max)=>min+Math.max(0,Math.min(.999999,Number(random())||0))*(max-min);
 const pace=()=>PET_ROAM_PACES.find(p=>p.id===state.pace)||PET_ROAM_PACES[1];
 function persist(){if(!state.scope)return;const value=JSON.stringify({version:1,enabled:state.enabled,pace:state.pace,allowSleep:state.allowSleep,allowSplash:state.allowSplash,allowPavilion:state.allowPavilion,allowBench:state.allowBench,allowSocial:state.allowSocial,modes:{...state.modes},holds:{...state.holds},sleepers:{...state.sleepers}});try{storage.set(PET_FREE_ROAM_KEY,state.scope,value);if(storage.get(PET_FREE_ROAM_KEY,state.scope)!==value)throw Error();}catch{onError("自由串门已调整，但浏览器未能保存设置。");}}
 function configure(scope){if(state.scope===scope)return;habitat.cancelRoams({automaticOnly:true});due.clear();nextTurn=0;state.scope=scope;let saved;try{saved=readPetFreeRoaming(storage.get(PET_FREE_ROAM_KEY,scope),now());}catch{}Object.assign(state,saved||{enabled:true,pace:"playful",allowSleep:true,allowSplash:true,allowPavilion:true,allowBench:true,allowSocial:true,modes:{},holds:{},sleepers:{}});state.lastActivity="";state.status="清醒伙伴会按自己的节奏自由串门";state.nextAt=0;}
 function mode(id){return state.modes[id]==="stay"?"stay":"auto";}
 function manual(id,seconds=120){if(!safeId(id))return;habitat.cancelRoam(id);state.holds[id]=now()+seconds*1000;delete state.sleepers[id];due.delete(id);persist();}
 function claimSleep(id){delete state.sleepers[id];due.delete(id);persist();}
 function setMode(id,value){const rt=getRuntime();if(!rt.pets?.some(p=>p.id===id)||!["auto","stay"].includes(value))return;habitat.cancelRoam(id);delete state.holds[id];delete state.sleepers[id];if(value==="stay")state.modes[id]="stay";else delete state.modes[id];due.delete(id);persist();}
 function setEnabled(value){state.enabled=!!value;if(!state.enabled)habitat.cancelRoams({automaticOnly:true});state.status=state.enabled?"清醒伙伴会按自己的节奏自由串门":"自由串门已暂停，房间内漫步不受影响";persist();}
 function setPace(value){if(!PET_ROAM_PACES.some(p=>p.id===value))return;state.pace=value;due.clear();nextTurn=0;persist();}
 function setAllowSleep(value){state.allowSleep=!!value;persist();}
 function setYardActivity(kind,value){if(!["splash","pavilion","bench"].includes(kind))return;state[kind==="splash"?"allowSplash":kind==="bench"?"allowBench":"allowPavilion"]=!!value;if(!value)for(const move of Object.values(habitat.state.roaming))if(!move.manual&&move.action===kind)habitat.cancelRoam(move.id);persist();}
 function setAllowSocial(value){state.allowSocial=!!value;if(!value)for(const move of Object.values(habitat.state.roaming))if(move.groupId)habitat.cancelRoam(move.id);persist();}
 function trySocial(initiator,eligible,rt,{forced=false}={}){
  if(!state.allowSocial)return false;const context=rt.socialContext,visible=context?new Set(context.ids||[]):null,pool=eligible.filter(p=>petHabitatRecord(habitat.state.records,p.id).room==="yard"&&(!visible||visible.has(p.id)));if(pool.length<2)return false;
  const a=forced?pool[Math.floor(range(0,pool.length))]:pool.find(p=>p.id===initiator.id);if(!a)return false;
  const position=id=>context?.positions?.[id],distance=p=>{const x=position(a.id),y=position(p.id);return x&&y?Math.hypot(x.x-y.x,x.y-y.y):0;},near=pool.filter(p=>p.id!==a.id).sort((x,y)=>distance(x)-distance(y)).slice(0,3),b=near[Math.floor(range(0,near.length))];
  const kinds=[...(context?.canChase===false?[]:["chase"]),...(context?.canWalk===false?[]:["walk"]),...(state.allowSplash&&petYardFreeSlots(habitat.state,"splash").length>=2?["splash"]:[]),...(state.allowPavilion&&petYardFreeSlots(habitat.state,"pavilion").length>=2?["pavilion"]:[])];if(!kinds.length)return false;
  const kind=kinds[Math.floor(range(0,kinds.length))],scope=state.scope,members=[a,b],names=members.map(p=>p.name||"伙伴"),text=names.join("和");
  if(!habitat.socialize(members.map(p=>p.id),kind,{scope,names,onComplete:()=>{if(state.scope!==scope)return;state.lastActivity=text+"互动结束，各自继续活动";state.status="伙伴们散开，继续自由逛游";for(const p of members)due.set(p.id,Math.max(due.get(p.id)||0,now()+range(3000,7000)));}}))return false;
  for(const p of members)due.set(p.id,now()+range(pace().min,pace().max)*1000);nextTurn=now()+range(4000,9000);state.lastActivity=text+" · "+PET_SOCIAL_ACTIVITIES[kind].name;state.status="两位伙伴正在结伴互动";return true;
 }
 function tick({force=false,social=false}={}){
  const rt=getRuntime(),time=now();if(!state.scope||!rt.ready)return false;
  if(habitat.state.gathering){state.status="伙伴正在集合，稍后继续自由活动";return false;}
  if(habitat.state.activityDrag){state.status="正在拖动景观伙伴，松开后继续活动";return false;}
  const pets=rt.pets||[],ids=new Set(pets.map(p=>p.id)),protectedIds=new Set(rt.protectedIds||[]);let dirty=false;
  for(const map of [state.modes,state.holds,state.sleepers])for(const id of Object.keys(map))if(!ids.has(id)){delete map[id];dirty=true;}
  for(const id of due.keys())if(!ids.has(id))due.delete(id);
  for(const id of Object.keys(habitat.state.roaming)){const p=pets.find(p=>p.id===id);if(!p||!habitat.state.roaming[id]?.manual&&!habitat.state.roaming[id]?.bedtime&&(p.sick||p.stage==="egg"||protectedIds.has(id)&&!(habitat.state.roaming[id]?.activity&&habitat.state.roaming[id].phase==="acting")))habitat.cancelRoam(id);}
  for(const id of Object.keys(state.sleepers)){const r=petHabitatRecord(habitat.state.records,id);if(!habitat.state.roaming[id]&&(!r.sleeping||r.room!=="bedroom")){delete state.sleepers[id];dirty=true;}}
  for(const id of Object.keys(state.holds))if(state.holds[id]<=time){delete state.holds[id];dirty=true;}
  if(dirty)persist();
  if(rt.resting){habitat.cancelRoams({exceptBedtime:true,automaticOnly:true});state.status="作息时间，伙伴回窝休息，起床后继续自由活动";return false;}
  if(!state.enabled||!rt.active||rt.blocked||rt.wet||habitat.busy()){
   if(!state.enabled||!rt.active||rt.wet||habitat.busy()||rt.interrupt!==false)habitat.cancelRoams({automaticOnly:true});state.status=!state.enabled?"自由串门已暂停":!rt.active?"离开页面时休息，回来再继续":rt.wet?"雨雪或大风时暂停串门，自动避雨优先":rt.blockReason||"正在互动或照料，稍后继续串门";return false;
  }
  const activeMove=Object.values(habitat.state.roaming)[0];if(activeMove){state.status=activeMove.groupId?(activeMove.phase==="returning"?"互动结束，两位伙伴准备各自活动":"两位伙伴正在"+PET_SOCIAL_ACTIVITIES[activeMove.socialKind].name):activeMove.activity?(activeMove.phase==="returning"?"活动结束，正在离开活动区":activeMove.action==="splash"?"伙伴正在水池戏水，玩好后继续逛游":activeMove.action==="bench"?"伙伴正在长凳休息，歇好后继续逛游":"伙伴正在亭下小憩，歇好后继续逛游"):"伙伴正在自主串门";if(!activeMove.activity)return false;}if(!force&&time<nextTurn)return false;
  const available=p=>p.stage!=="egg"&&!p.sick&&mode(p.id)!=="stay"&&!(state.holds[p.id]>time)&&!protectedIds.has(p.id)&&!habitat.state.shelters[p.id]&&!habitat.state.roaming[p.id];
  const wake=pets.filter(p=>available(p)&&state.sleepers[p.id]<=time&&petHabitatRecord(habitat.state.records,p.id).sleeping).sort((a,b)=>state.sleepers[a.id]-state.sleepers[b.id])[0];
  if(wake){habitat.wake(wake.id);delete state.sleepers[wake.id];due.set(wake.id,time+range(10000,30000));nextTurn=time+range(4000,9000);state.lastActivity=(wake.name||"伙伴")+"睡醒了，在卧室伸伸懒腰";state.status="自动小睡会自然醒来，手动睡眠仍需叫醒";persist();return true;}
  const eligible=pets.filter(p=>{const r=petHabitatRecord(habitat.state.records,p.id);return available(p)&&!r.sleeping&&["yard","bedroom"].includes(r.room)&&(!activeMove?.activity||r.room==="yard");});
  for(const p of eligible)if(!due.has(p.id))due.set(p.id,time+range(7000,22000)*(state.pace==="relaxed"?2:state.pace==="lively"?.5:1));
  const candidates=eligible.filter(p=>force||due.get(p.id)<=time).sort((a,b)=>due.get(a.id)-due.get(b.id));
  state.nextAt=eligible.length?Math.min(...eligible.map(p=>due.get(p.id))):0;
  if(!candidates.length){state.status=eligible.length?"伙伴按自己的节奏活动，稍后会有人串门":"伙伴正在休息、避雨或暂留，先不打扰它们";return false;}
  const p=force?candidates[Math.floor(range(0,candidates.length))]:candidates[0],before=petHabitatRecord(habitat.state.records,p.id);
  if((social||!force&&state.allowSocial&&range(0,1)<.28)&&trySocial(p,eligible,rt,{forced:social}))return true;if(social){state.status="暂时没有两位合适的可见伙伴，先不打扰它们";return false;}
  let activity="";const options=[...(state.allowSplash&&petYardFreeSlots(habitat.state,"splash").length?["splash"]:[]),...(state.allowPavilion&&petYardFreeSlots(habitat.state,"pavilion").length?["pavilion"]:[]),...(state.allowBench&&petYardFreeSlots(habitat.state,"bench").length?["bench"]:[])];
  if(before.room==="yard"){const choice=range(0,1);if(activeMove?.activity)activity=options[Math.floor(choice*options.length)]||"";else if(choice<.3&&options.includes("splash"))activity="splash";else if(choice>=.3&&choice<.55&&options.includes("pavilion"))activity="pavilion";else if(choice>=.55&&choice<.75&&options.includes("bench"))activity="bench";}if(activeMove?.activity&&!activity)return false;
  const sleeping=!activity&&state.allowSleep&&range(0,1)<(before.room==="bedroom"?.25:.18),to=activity?"yard":sleeping?"bedroom":before.room==="yard"?"bedroom":"yard",scope=state.scope;
  if(!habitat.roam(p.id,to,{scope,sleeping,activity,...(activity?{onComplete:()=>{if(state.scope!==scope||!getRuntime().pets?.some(item=>item.id===p.id))return;state.lastActivity=(p.name||"伙伴")+(activity==="splash"?"玩好水啦":"歇好啦")+"，继续自由逛游";state.status="活动结束，继续按自己的节奏逛游";due.set(p.id,Math.max(due.get(p.id)||0,now()+range(3000,7000)));}}:{})}))return false;
  if(sleeping)state.sleepers[p.id]=time+range(45000,120000);
  due.set(p.id,time+range(pace().min,pace().max)*1000);nextTurn=time+range(activity?2000:4000,activity?4500:9000);
  state.lastActivity=(p.name||"伙伴")+(activity==="splash"?"去水池戏水":activity==="pavilion"?"去小亭休息":activity==="bench"?"去长凳休息":sleeping?"回自己的窝小睡":to==="bedroom"?"进卧室串门":"到院子随意走走");state.status="自主活动中，不改变你正在查看的区域";persist();return true;
 }
 function dispose(){habitat.cancelRoams({automaticOnly:true});due.clear();}
 return {state,configure,mode,manual,claimSleep,setMode,setEnabled,setPace,setAllowSleep,setYardActivity,setAllowSocial,tick,dispose};
}
