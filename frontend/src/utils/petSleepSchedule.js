import {reactive} from "vue";
import {petHabitatRecord} from "./petHabitat.js";
export const PET_SLEEP_SCHEDULE_KEY="ma-pet-sleep-schedule-v1";
const validTime=value=>typeof value==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const safeId=id=>typeof id==="string"&&id.length>0&&id.length<=160&&!["__proto__","constructor","prototype"].includes(id);
const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
export function petSleepWindow(time,bedtime,wakeTime){
 if(!Number.isFinite(time)||!validTime(bedtime)||!validTime(wakeTime)||bedtime===wakeTime)return null;
 const date=new Date(time),minute=date.getHours()*60+date.getMinutes(),start=minutes(bedtime),end=minutes(wakeTime),overnight=start>end;
 if(!(overnight?minute>=start||minute<end:minute>=start&&minute<end))return null;
 const at=new Date(time);at.setHours(Math.floor(start/60),start%60,0,0);if(overnight&&minute<end)at.setDate(at.getDate()-1);
 return {start:at.getTime(),overnight};
}
export function readPetSleepSchedule(raw){
 try{const data=JSON.parse(raw||"null");if(data?.version!==1)return null;const owned={},holds={};
  for(const [field,target]of [["owned",owned],["holds",holds]])if(data[field]&&typeof data[field]==="object"&&!Array.isArray(data[field]))for(const [id,value]of Object.entries(data[field]))if(safeId(id)&&Number.isFinite(value)&&value>0)target[id]=value;
  const valid=validTime(data.bedtime)&&validTime(data.wakeTime)&&data.bedtime!==data.wakeTime;
  return {enabled:valid&&data.enabled===true,bedtime:valid?data.bedtime:"22:00",wakeTime:valid?data.wakeTime:"07:00",owned,holds};
 }catch{return null;}
}
export function createPetSleepSchedule({habitat,roaming,storage,getRuntime,now=Date.now,onError=()=>{}}){
 const state=reactive({scope:"",enabled:false,bedtime:"22:00",wakeTime:"07:00",owned:{},holds:{},resting:false,status:"设置每天的就寝与起床时间",error:""});
 function persist(){if(!state.scope)return;const value=JSON.stringify({version:1,enabled:state.enabled,bedtime:state.bedtime,wakeTime:state.wakeTime,owned:{...state.owned},holds:{...state.holds}});try{storage.set(PET_SLEEP_SCHEDULE_KEY,state.scope,value);if(storage.get(PET_SLEEP_SCHEDULE_KEY,state.scope)!==value)throw Error();}catch{onError("作息已调整，但浏览器未能保存设置。");}}
 function isRestTime(){return state.enabled&&!!petSleepWindow(now(),state.bedtime,state.wakeTime);}
 function cancelTrips(){for(const m of Object.values(habitat.state.roaming))if(m.bedtime)habitat.cancelRoam(m.id);}
 function configure(scope){if(state.scope===scope)return;cancelTrips();state.scope=scope;let saved;try{saved=readPetSleepSchedule(storage.get(PET_SLEEP_SCHEDULE_KEY,scope));}catch{}Object.assign(state,saved||{enabled:false,bedtime:"22:00",wakeTime:"07:00",owned:{},holds:{}});state.resting=isRestTime();state.error="";state.status="设置每天的就寝与起床时间";}
 function manual(id,seconds=120){if(!safeId(id))return;habitat.cancelRoam(id);if(!petHabitatRecord(habitat.state.records,id).sleeping)delete state.owned[id];state.holds[id]=now()+seconds*1000;persist();}
 function setEnabled(value){state.enabled=!!value;state.error="";if(!state.enabled)cancelTrips();persist();tick();}
 function setTimes({bedtime,wakeTime}={}){if(!validTime(bedtime)||!validTime(wakeTime)){state.error="请填写完整的就寝与起床时间";return false;}if(bedtime===wakeTime){state.error="就寝和起床时间不能相同";return false;}state.bedtime=bedtime;state.wakeTime=wakeTime;state.error="";persist();tick();return true;}
 function tick(){
  const rt=getRuntime(),time=now(),window=state.enabled?petSleepWindow(time,state.bedtime,state.wakeTime):null;state.resting=!!window;
  if(!state.scope||!rt.ready)return false;
  const pets=rt.pets||[],ids=new Set(pets.map(p=>p.id)),protectedIds=new Set(rt.protectedIds||[]);let dirty=false,changed=false;
  for(const map of [state.owned,state.holds])for(const id of Object.keys(map))if(!ids.has(id)){delete map[id];dirty=true;}
  for(const id of Object.keys(state.holds))if(state.holds[id]<=time){delete state.holds[id];dirty=true;}
  if(dirty)persist();
  if(!rt.active||rt.blocked||habitat.busy()){
   if(!rt.active||rt.interrupt!==false||habitat.busy())cancelTrips();
   state.status=!rt.active?"返回页面时按当前时间补算作息":"当前操作结束后继续安排作息";return false;
  }
  if(!window){
   cancelTrips();for(const id of Object.keys(state.owned)){if(protectedIds.has(id))continue;const record=petHabitatRecord(habitat.state.records,id);if(record.sleeping){habitat.wake(id);changed=true;}delete state.owned[id];dirty=true;}
   state.status=state.enabled?"每天 "+state.bedtime+" 就寝 · "+state.wakeTime+" 起床":"定时作息已关闭";
  }else{
   habitat.cancelRoams({exceptBedtime:true,automaticOnly:true});
   for(const p of pets){
    if(protectedIds.has(p.id)||state.holds[p.id]>time){if(habitat.state.roaming[p.id]?.bedtime)habitat.cancelRoam(p.id);continue;}
    const record=petHabitatRecord(habitat.state.records,p.id);if(habitat.state.roaming[p.id]?.bedtime)continue;
    if(record.sleeping){if(roaming.state.sleepers[p.id]){roaming.claimSleep(p.id);state.owned[p.id]=window.start;dirty=true;}continue;}
    if(p.stage==="egg"&&record.room==="bedroom")continue;
    if(habitat.roam(p.id,"bedroom",{scope:state.scope,sleeping:p.stage!=="egg",bedtime:true})){roaming.claimSleep(p.id);if(p.stage!=="egg")state.owned[p.id]=window.start;changed=true;dirty=true;}
   }
   const awake=pets.filter(p=>p.stage!=="egg"&&!petHabitatRecord(habitat.state.records,p.id).sleeping).length,travelling=Object.values(habitat.state.roaming).filter(m=>m.bedtime).length;
   state.status=travelling?"就寝时间，伙伴正在回自己的窝":awake?"已进入睡眠时段，手动操作的伙伴稍后回窝":"伙伴们已安睡，"+state.wakeTime+" 起床";
  }
  if(dirty)persist();return changed;
 }
 function dispose(){cancelTrips();}
 return {state,configure,isRestTime,manual,setEnabled,setTimes,tick,dispose};
}
