<script setup>
import { computed,nextTick,onBeforeUnmount,onMounted,ref,toRef,watch } from "vue";
import { Egg,RefreshCw,Pencil,Heart,Sprout,Clock3,ChevronDown,ChevronUp,LoaderCircle,WifiOff,CircleHelp,Check,X,Users,Smile,Sparkles } from "@lucide/vue";
import PetFreeRoamingPanel from "./PetFreeRoamingPanel.vue";
import PetSleepSchedulePanel from "./PetSleepSchedulePanel.vue";
import {createPetSleepSchedule} from "../utils/petSleepSchedule.js";
import PetRoamingModeButton from "./PetRoamingModeButton.vue";
import {petGatherPlan} from "../utils/petGather.js";
import {createPetFreeRoaming} from "../utils/petFreeRoaming.js";
import PetProfileStatusList from "./PetProfileStatusList.vue";
import PetBatchCarePanel from "./PetBatchCarePanel.vue";
import {createPetBatchCare,petBatchSkipReason} from "../utils/petBatchCare.js";
import {createPetCommands} from "../utils/petCommands.js";
import { pixelPetRequest } from "../api/client.js";
import { isDark } from "../theme.js";
import { getScopedStorageItem,setScopedStorageItem,removeScopedStorageItem } from "../utils/userStorage.js";
import { PET_STAGES,PET_ACTIONS,pixelPetDailySummary,pixelPetSummary,isPixelPetAction } from "../../../shared/pixelPetRules.mjs";
import {getPixelPetSpecies} from "../../../shared/pixelPetSpecies.mjs";
import {createPetHabitat,petHabitatRecord,petRoomName,CARE_ROOMS,PET_ROOMS} from "../utils/petHabitat.js";
import {petWeatherTestSnapshot} from "../utils/petWeatherTest.js";
import {homeWeatherCondition} from "../utils/homeWeather.js";
import {PET_YARD_ACTIVITIES,petYardFreeSlots} from "../utils/petYardScenery.js";
import PetLifeActions from "./PetLifeActions.vue";
import PetHabitatStage from "./PetHabitatStage.vue";
import PetProfilePanel from "./PetProfilePanel.vue";
import ClassicPetSprite from "./ClassicPetSprite.vue";
import {getClassicCompanion,CLASSIC_PETS} from "../utils/petClassicCompanions.js";
import PetStatusPanel from "./PetStatusPanel.vue";
import PetCareBar from "./PetCareBar.vue";
import PetRoster from "./PetRoster.vue";
import PetFeedbackToast from "./PetFeedbackToast.vue";
import {PET_EASTER_EGGS} from "../utils/petEasterEggs.js";
import {PET_COMPANION_EASTER_EGGS} from "../utils/petCompanionMoments.js";
import {setPetDialogOpen} from "../utils/petOverlays.js";
import {petDisplayName,petNeedKinds,pendingActionDescription,nextPetNeedingCare,petRoomOverview,PET_NEED_LABELS} from "../utils/petRoomUi.js";
const props=defineProps({weatherSession:{type:Object,default:null},sessionToken:{type:String,required:true},storageScope:{type:String,required:true},userId:{type:[Number,String],required:true},petSession:{type:Object,default:null},focusRequest:{type:Object,default:null}});
const actorScope=computed(()=>`${props.storageScope}:user-${props.userId}`);
const CACHE_KEY="ma-pixel-pet-snapshot",PENDING_KEY="ma-pixel-pet-pending",EVENT_KEY="ma-pixel-pet-seen-event",INDEX_KEY="ma-pixel-pet-context";
const INFO_OPEN_KEY="ma-pet-profile-open",AUTO_WEATHER_KEY="ma-pet-auto-weather";
const autoWeather=ref(true),weatherTest=ref(null);let weatherTestManualBefore=null;
const weatherTestCode=computed(()=>weatherTest.value?.weatherCode??null);
const weatherTestActive=computed(()=>weatherTestCode.value!==null);
const effectiveAutoWeather=computed(()=>weatherTestActive.value||autoWeather.value);
const yardWeather=computed(()=>weatherTest.value||props.weatherSession?.state.weather||null);
const weatherFresh=computed(()=>!!yardWeather.value&&(weatherTestActive.value||!!props.weatherSession?.fresh())&&yardClimate.value.known);
const yardClimate=computed(()=>homeWeatherCondition(yardWeather.value?.weatherCode,Number(yardWeather.value?.windSpeed)));
const weatherWet=computed(()=>weatherFresh.value&&yardClimate.value.hazard);
const roomRoot=ref(null),infoOpen=ref(false),infoToggleRef=ref(null),roomWidth=ref(window.innerWidth),roomHeight=ref(window.innerHeight);let roomObserver=null,infoPreference=false;
const wideYard=computed(()=>roomWidth.value>=1000&&roomHeight.value>=560),shortYard=computed(()=>roomHeight.value<450);
const snapshot=ref(null),loading=ref(true),syncing=ref(false),online=ref(false),failure=ref(""),failureKind=ref(""),failureHelp=ref(""),notice=ref("");
const commands=props.petSession?.commands||createPetCommands({request:(path,options)=>pixelPetRequest(props.sessionToken,path,options),current:()=>({actorKey:actorScope.value,userId:props.userId,enabled:!!props.sessionToken,online:online.value,loading:syncing.value,context:roomContext.value,collection:collection.value,serverNow:serverNow.value}),packet:id=>snapshot.value?.pet?.id===id?snapshot.value:null,accept:data=>{applySnapshot(data);return true;},refresh:()=>refresh(),reject:error=>{online.value=false;scheduleRetry(error);},storage:{get:getScopedStorageItem,set:setScopedStorageItem,remove:removeScopedStorageItem},newId:newRequestId,setTimer:(fn,ms)=>window.setTimeout(fn,ms),clearTimer:id=>window.clearTimeout(id)});
const pending=toRef(commands.state,"pending"),working=toRef(commands.state,"working"),action=ref("idle"),celebration=ref(""),historyOpen=ref(false),helpOpen=ref(false);
const historyCategory=ref("growth"),historyItems=ref([]),historyCursor=ref(null),historyLoading=ref(false),historyError=ref(""),historyListRef=ref(null);
const retryAt=ref(0);let retryDelay=0,historyRefreshNeeded=false;
const helpDialogRef=ref(null),rosterDialogRef=ref(null),historyDialogRef=ref(null),renameDialogRef=ref(null),renameToggleRef=ref(null),helpToggleRef=ref(null),historyToggleRef=ref(null),feedbackDismissed=ref(false);
const anyDialogOpen=computed(()=>helpOpen.value||rosterOpen.value||historyOpen.value||editingName.value);
const nameInputRef=ref(null),editingName=ref(false),nameDraft=ref(""),visible=ref(!document.hidden),tick=ref(0);
let alive=true,requestEpoch=0,scopeGeneration=0,historyEpoch=0,timer=0,animationTimer=0,celebrationTimer=0,clockBase=0,clockAnchor=0,lastSync=-Infinity,noticeTimer=0;
const controllers=new Set();
const selectedPetId=ref(null),petSceneRef=ref(null),sceneDragging=ref(false),rosterOpen=ref(false),rosterToggleRef=ref(null);
const pet=computed(()=>snapshot.value?.pet||null),summary=computed(()=>snapshot.value?.summary||null),roomContext=computed(()=>snapshot.value?.context||null);
const contextKey=ctx=>ctx?`${ctx.scopeKey}:v${ctx.membershipVersion}`:"unconfirmed";
const cacheScope=computed(()=>`${actorScope.value}:${contextKey(roomContext.value)}`);
const detailScope=computed(()=>`${cacheScope.value}:pet-${pet.value?.id||"empty"}`);
// 保留宠物移动阶段，与 PetScene 的位置过渡同步；装饰动画仍由 CSS 遵循系统偏好。
const habitat=createPetHabitat({storage:{get:getScopedStorageItem,set:setScopedStorageItem},setTimer:(fn,ms)=>window.setTimeout(fn,ms),clearTimer:id=>window.clearTimeout(id),onError:message=>profileStorageError(message)});
let gatherRequest=0;
const habitatCounts=computed(()=>PET_ROOMS.map(room=>({...room,count:[...scenePets.value,...CLASSIC_PETS].filter(p=>petHabitatRecord(habitat.state.records,p.id).room===room.id).length})));
const collection=computed(()=>snapshot.value?.collection||null);
const scenePets=computed(()=>snapshot.value?.scenePets||[]);
const batch=createPetBatchCare({current:()=>({scope:cacheScope.value,pets:scenePets.value,online:online.value,canCare:!!roomContext.value?.capabilities.canCare,blocked:disabled.value,pending:pending.value,now:serverNow.value}),prepare:prepareBatchPet,perform:(id,kind)=>careFromMenu(id,kind,{fromBatch:true}),afterEach:()=>{window.clearTimeout(animationTimer);action.value="idle";},setTimer:(fn,ms)=>window.setTimeout(fn,ms),clearTimer:id=>window.clearTimeout(id)});
const currentClassic=ref(null),profileBounds=ref(null),profileSuspended=ref(false),profileDragging=ref(false),menuDetailsOpen=ref(false),menuDetailTarget=ref("");
const profileVisible=computed(()=>infoOpen.value&&!profileSuspended.value);
const overview=computed(()=>petRoomOverview(scenePets.value,CLASSIC_PETS));
function sceneMenuState(state){if(state.open&&state.targetId)markPetHandled(state.targetId);if(!state.open)profileSuspended.value=false;if(!state.open||state.targetId!==menuDetailTarget.value)menuDetailsOpen.value=false;menuDetailTarget.value=state.targetId||"";}
function profileStorageError(message){notice.value=message;window.clearTimeout(noticeTimer);noticeTimer=window.setTimeout(()=>{notice.value="";},6000);}
function selectClassic(id){if(disabled.value)return;markPetHandled(id);const companion=getClassicCompanion(id);if(companion)currentClassic.value=companion;}
watch(cacheScope,()=>{gatherRequest++;weatherTest.value=null;weatherTestManualBefore=null;batch.reset();habitat.configure(cacheScope.value);roaming.configure(cacheScope.value);sleepSchedule.configure(cacheScope.value);autoWeather.value=restore(AUTO_WEATHER_KEY,cacheScope.value)!==false;currentClassic.value=null;profileBounds.value=null;profileSuspended.value=false;restoreInfoPreference();});
watch(()=>pet.value?.id,()=>{currentClassic.value=null;});
const serverNow=computed(()=>{tick.value;return clockBase+(online.value?Math.max(0,performance.now()-clockAnchor):0);});
const secondsLeft=computed(()=>pet.value?Math.max(0,Math.ceil((Date.parse(pet.value.hatchAt)-serverNow.value)/1000)):0);
const petCooldown=computed(()=>pet.value?Math.max(0,(Date.parse(pet.value.lastActions.pet||"")||0)+PET_ACTIONS.pet.cooldown-serverNow.value):0);
const interactionHint=computed(()=>currentClassic.value?"经典伙伴可以拖动摆放、逗玩和招呼，P 逗玩、G 招呼。":!pet.value?"":pet.value.stage==="egg"?"点击神秘蛋打开互动菜单，孵化仍会继续。":"点击伙伴打开照料和互动菜单，清醒时可在院子和卧室拖动，拖到门口可回院子。");
const species=computed(()=>getPixelPetSpecies(pet.value?.species));
const countdown=computed(()=>`${String(Math.floor(secondsLeft.value/60)).padStart(2,"0")}:${String(secondsLeft.value%60).padStart(2,"0")}`);
const interactionLocked=computed(()=>!online.value||working.value||!!pending.value||action.value!=="idle");
const disabled=computed(()=>interactionLocked.value||syncing.value||sceneDragging.value||habitat.busy()||batch.state.active);
const gatherDisabled=computed(()=>interactionLocked.value||syncing.value||sceneDragging.value||batch.state.active||anyDialogOpen.value||profileDragging.value||!!habitat.state.gathering);
const roaming=createPetFreeRoaming({habitat,storage:{get:getScopedStorageItem,set:setScopedStorageItem},now:()=>serverNow.value,getRuntime:()=>({ready:!!snapshot.value&&!!roomContext.value,pets:[...scenePets.value,...CLASSIC_PETS],active:visible.value,resting:sleepSchedule.isRestTime(),wet:weatherWet.value,blocked:interactionLocked.value||syncing.value||sceneDragging.value||batch.state.active||anyDialogOpen.value||profileDragging.value,interrupt:interactionLocked.value||sceneDragging.value||batch.state.active||anyDialogOpen.value||profileDragging.value,blockReason:syncing.value?"同步中，伙伴稍后继续串门":"互动和照料优先，稍后继续串门",protectedIds:petSceneRef.value?.protectedPetIds?.()||[],socialContext:petSceneRef.value?.socialContext?.()}),onError:profileStorageError});
const sleepSchedule=createPetSleepSchedule({habitat,roaming,storage:{get:getScopedStorageItem,set:setScopedStorageItem},getRuntime:()=>({ready:!!snapshot.value&&!!roomContext.value,pets:[...scenePets.value,...CLASSIC_PETS],active:visible.value,blocked:working.value||!!pending.value||action.value!=="idle"||syncing.value||sceneDragging.value||batch.state.active||anyDialogOpen.value||profileDragging.value,interrupt:working.value||!!pending.value||action.value!=="idle"||sceneDragging.value||batch.state.active||anyDialogOpen.value||profileDragging.value,protectedIds:petSceneRef.value?.protectedPetIds?.()||[]}),onError:profileStorageError});
function tickPetLife(){if(habitat.state.gathering)return;sleepSchedule.tick();roaming.tick();}
function markPetHandled(id){if(habitat.state.gathering?.ids.includes(id))habitat.cancelGather();sleepSchedule.manual(id);roaming.manual(id);}
function gatherRoom({room,scope}){
 if(!alive||scope!==cacheScope.value||!["yard","bedroom"].includes(room)||gatherDisabled.value)return;
 const plan=petGatherPlan([...scenePets.value,...CLASSIC_PETS],habitat.state),kept=Object.entries(plan.skipped).filter(([,n])=>n>0).map(([key,n])=>n+({sleeping:"位睡眠",egg:"颗神秘蛋",busy:"位照料/移动中"}[key])).join("、"),suffix=kept?"；"+kept+"保持原状":"";
 if(!plan.ids.length){profileStorageError("暂时没有可集合的清醒伙伴"+suffix);return;}
 const generation=scopeGeneration,request=++gatherRequest;
 for(const id of plan.ids){markPetHandled(id);if(weatherTestManualBefore)weatherTestManualBefore[id]=true;}
 const accepted=habitat.gather(plan.ids,room,{scope,onComplete:async result=>{await nextTick();if(!alive||request!==gatherRequest||generation!==scopeGeneration||scope!==cacheScope.value)return;await petSceneRef.value?.arrangeGathered?.(room,result.ids,scope);if(alive&&request===gatherRequest&&generation===scopeGeneration&&scope===cacheScope.value)profileStorageError(result.ids.length+"位伙伴已在"+petRoomName(room)+"集合"+suffix);}});
 if(accepted&&habitat.state.gathering)profileStorageError("正在召集清醒伙伴到"+petRoomName(room)+suffix);
}
function changeRoamingMode(id,mode){roaming.setMode(id,mode);}
watch([visible,online,syncing,sceneDragging,working,pending,weatherWet,anyDialogOpen,profileDragging,()=>batch.state.active],()=>tickPetLife(),{flush:"post"});
const blockedReason=computed(()=>working.value?"保存中":pending.value?"待确认":syncing.value?"同步中":sceneDragging.value?"摆放中":!online.value?"等待连接":action.value!=="idle"?"互动中":"");
const pendingLabel=computed(()=>pendingActionDescription(pending.value,scenePets.value));
const reconnecting=computed(()=>!online.value&&retryAt.value>0);
const feedbackProps=computed(()=>{
  const historyFailure=historyOpen.value?historyError.value:"";
  const commandError=commands.state.dismissed ? "" : commands.state.error;const commandMessage=commands.state.dismissed||batch.state.active ? "" : commands.state.message;
  const pendingText=pending.value?(working.value?`${pendingLabel.value}，正在确认保存结果…`:`${pendingLabel.value}，结果尚未确认，请核对后继续。`):"";
  const message=pendingText?(pendingText+((failure.value||commandError)?" "+(failure.value||commandError):"")):failure.value||commandError||historyFailure||commandMessage||notice.value;
  return {active:!!message&&!feedbackDismissed.value&&!commands.hasQuickPanel,message,type:failure.value||commandError||historyFailure?"error":pending.value?"warning":"info",disabled:working.value||syncing.value,
    actionLabel:pending.value&&!working.value?(pending.value.kind==="adopt"?"核对领取结果":"核对上次操作"):historyFailure&&!failure.value?"重试记录":(failure.value||commandError)&&!working.value?"重新同步":""};
});
watch([failure,notice,pending,working,historyError],()=>{feedbackDismissed.value=false;});
watch([rosterOpen,()=>!!snapshot.value],([open,available])=>setPetDialogOpen(rosterDialogRef.value,open&&available),{flush:"post"});
watch(editingName,open=>setPetDialogOpen(renameDialogRef.value,open),{flush:"post"});
watch(helpOpen,open=>setPetDialogOpen(helpDialogRef.value,open),{flush:"post"});
watch([historyOpen,()=>!!snapshot.value],([open,available])=>setPetDialogOpen(historyDialogRef.value,open&&available),{flush:"post"});
watch(()=>!!snapshot.value,available=>{if(!available){rosterOpen.value=false;historyOpen.value=false;}});
const daily=computed(()=>pixelPetDailySummary(pet.value,serverNow.value));
const needyPets=computed(()=>scenePets.value.filter(p=>petNeedKinds(p).some(kind=>kind!=="incubating")));
watch(notice,value=>{window.clearTimeout(noticeTimer);if(value)noticeTimer=window.setTimeout(()=>{notice.value="";},5000);});
const events=computed(()=>snapshot.value?.events||[]),next=computed(()=>summary.value?.nextStage||null);
const growthProgress=computed(()=>Math.round(Math.min(next.value?.ageProgress||0,next.value?.careProgress||0)));
const milestones=[{affinity:20,label:"亲近的问候"},{affinity:40,label:"开心摇摆"},{affinity:70,label:"额头星饰"}];
const growthConditions=computed(()=>summary.value?.growthConditions||pixelPetSummary(pet.value,serverNow.value)?.growthConditions||null);
const waitingForHealth=computed(()=>growthConditions.value?.ageReady&&growthConditions.value?.careReady&&!growthConditions.value?.healthReady);
const growthChecks=computed(()=>{const g=growthConditions.value,n=next.value;if(!g||!n)return [];return [
  {key:"age",label:"年龄",ready:g.ageReady,text:g.ageReady?`已达 ${n.days} 天`:`还需约 ${g.ageRemaining} 天`},
  {key:"care",label:"照料",ready:g.careReady,text:g.careReady?`已达 ${n.careDays} 天`:`还需 ${g.careRemaining} 天`},
  {key:"health",label:"健康",ready:g.healthReady,text:g.healthReady?"可以成长":pet.value.sick?"恢复后成长":`健康需达到 ${g.healthMinimum}`}
];});
function restore(key,scope=cacheScope.value){try{return JSON.parse(getScopedStorageItem(key,scope)||"null");}catch{return null;}}
function validContext(ctx){return ctx&&Number(ctx.actorUserId)===Number(props.userId)&&typeof ctx.scopeKey==="string"&&Number.isSafeInteger(ctx.membershipVersion)&&ctx.membershipVersion>=0&&ctx.capabilities;}
function validSnapshot(data){return data&&validContext(data.context)&&Array.isArray(data.events)&&Number.isSafeInteger(data.collection?.version)&&Number.isSafeInteger(data.collection?.total)&&Array.isArray(data.pets?.items)&&Array.isArray(data.scenePets)&&Number.isFinite(Date.parse(data.serverNow))&&(!data.pet||(typeof data.pet.id==="string"&&Number.isSafeInteger(data.pet.version)&&PET_STAGES.some(s=>s.key===data.pet.stage)&&data.pet.stats&&["satiety","cleanliness","health","mood"].every(k=>Number.isFinite(data.pet.stats[k]))&&data.summary));}
onBeforeUnmount(()=>{for(const reference of [rosterDialogRef,helpDialogRef,historyDialogRef,renameDialogRef])setPetDialogOpen(reference.value,false);});
function newRequestId(){return globalThis.crypto?.randomUUID?.()||`pet-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;}
async function api(path,options={}){const controller=new AbortController();controllers.add(controller);try{if(props.petSession && !options.method && !path.startsWith("/")){const id=new URLSearchParams(path.startsWith("?")?path.slice(1):"").get("petId");return await props.petSession.read(id,{signal:controller.signal});}return await pixelPetRequest(props.sessionToken,path,{...options,signal:controller.signal});}finally{controllers.delete(controller);}}
function applySnapshot(data){
  if(!validSnapshot(data))throw new Error("小屋状态暂时无法读取，请重新同步。");
  const historyChanged=historyCategory.value==="care"?snapshot.value?.latestCare?.id!==data.latestCare?.id:snapshot.value?.events?.[0]?.id!==data.events[0]?.id;
  const previous=roomContext.value||restore(INDEX_KEY,actorScope.value);
  const changed=contextKey(previous)!==contextKey(data.context);
  if(!changed&&snapshot.value?.pet&&data.pet?.id===snapshot.value.pet.id){
    if(data.pet.version<snapshot.value.pet.version)return;
    if(data.pet.version===snapshot.value.pet.version&&Date.parse(data.asOf||data.serverNow)<Date.parse(snapshot.value.asOf||snapshot.value.serverNow))return;
  }
  if(changed){
    scopeGeneration++;historyEpoch++;historyLoading.value=false;historyRefreshNeeded=false;historyItems.value=[];historyCursor.value=null;historyError.value="";pending.value=null;editingName.value=false;
    window.clearTimeout(animationTimer);action.value="idle";
    if(previous)notice.value=data.context.isShared?"已进入共同小屋，原个人宠物仍保留。":"已返回你的个人小屋，共同宠物和照料记录仍保留。";
  }
  const petChanged=snapshot.value?.pet?.id!==data.pet?.id;
  if(petChanged){historyEpoch++;historyLoading.value=false;historyRefreshNeeded=false;historyItems.value=[];historyCursor.value=null;historyError.value="";editingName.value=false;notice.value="";celebration.value="";window.clearTimeout(animationTimer);window.clearTimeout(celebrationTimer);action.value="idle";}
  snapshot.value=data;selectedPetId.value=data.pet?.id||null;props.petSession?.accept(data);
  clockBase=Date.parse(data.serverNow);clockAnchor=performance.now();tick.value++;
  setScopedStorageItem(CACHE_KEY,detailScope.value,JSON.stringify(data));setScopedStorageItem(INDEX_KEY,actorScope.value,JSON.stringify({...data.context,selectedPetId:selectedPetId.value}));
  commands.sync();
  const milestone=data.events.find(event=>["hatched","grown"].includes(event.type));
  const eventScope=`${cacheScope.value}:${data.pet?.id||"empty"}`;
  if(milestone&&milestone.id!==getScopedStorageItem(EVENT_KEY,eventScope)){
    celebration.value=milestone.type;notice.value=milestone.message;setScopedStorageItem(EVENT_KEY,eventScope,milestone.id);
    window.clearTimeout(celebrationTimer);celebrationTimer=window.setTimeout(()=>{celebration.value="";},3600);
  }
  if(historyOpen.value){if(changed||petChanged)void loadHistory(true);else if(historyChanged||historyRefreshNeeded)void loadHistory(false,true);}
}
function clearPending(keep=false){commands.clearPending({keep});}
function classify(error){return !error.status||error.isNetworkError?"network":[401,403].includes(error.status)?"permission":"service";}
function syncSucceeded(){retryAt.value=0;retryDelay=0;lastSync=performance.now();}
function scheduleRetry(error){
  if(!error.status||error.isNetworkError||error.status>=500){retryDelay=Math.min(retryDelay?retryDelay*2:2000,30000);retryAt.value=performance.now()+retryDelay;}
  else{retryAt.value=0;retryDelay=0;}
}
async function refresh(){
  if(!alive||syncing.value||working.value)return;
  const epoch=++requestEpoch;syncing.value=true;
  try{let data;
    try{data=await api(selectedPetId.value?`?petId=${encodeURIComponent(selectedPetId.value)}`:"");}
    catch(error){if(error.data?.code!=="pet_missing"||!selectedPetId.value)throw error;if(!alive||epoch!==requestEpoch)return;selectedPetId.value=null;data=await api("");}
    if(!alive||epoch!==requestEpoch)return;online.value=true;applySnapshot(data);failure.value="";failureKind.value="";failureHelp.value="";syncSucceeded();}
  catch(error){if(!alive||epoch!==requestEpoch)return;online.value=false;failure.value=error.message;failureKind.value=classify(error);failureHelp.value=error.data?.help||"";scheduleRetry(error);props.petSession?.reject(error);
    if([401,403].includes(error.status)||roomContext.value?.isShared){removeScopedStorageItem(CACHE_KEY,detailScope.value);snapshot.value=null;scopeGeneration++;historyEpoch++;historyLoading.value=false;historyItems.value=[];if([401,403].includes(error.status))clearPending(true);}
  }finally{if(alive&&epoch===requestEpoch){syncing.value=false;loading.value=false;}}
}
watch(()=>[props.petSession?.state.online,props.petSession?.state.context,commands.state.working],([connected,context])=>{
  if(!props.petSession||connected!==false)return;
  online.value=false;
  if(snapshot.value&&(!context||roomContext.value?.isShared)){removeScopedStorageItem(CACHE_KEY,detailScope.value);snapshot.value=null;scopeGeneration++;historyEpoch++;historyLoading.value=false;historyItems.value=[];}
  if(pending.value&&!working.value&&!retryAt.value)scheduleRetry({status:503});
},{flush:"post"});
function pinCompanion(){if(currentClassic.value)return;const result=props.petSession?.pin(pet.value?.id,roomContext.value);if(!result?.ok){failure.value="小屋状态已变化，请重新同步后设置陪伴。";return;}notice.value=!result.saved?"当前页面已使用这位伙伴陪伴，浏览器未能保存偏好。":props.petSession.state.sideAllowed?"已设为陪伴，当前设备的主页和侧栏会展示这位伙伴。":"已设为主页陪伴；侧栏需要启用我的养成伙伴权限后展示。";}
let focusHandled=0;
async function applyFocusRequest(){const target=props.focusRequest;if(!target?.sequence||target.sequence===focusHandled||!snapshot.value||disabled.value)return;focusHandled=target.sequence;if(target.scopeKey&&target.scopeKey!==roomContext.value?.scopeKey){notice.value="小屋已变化，请重新选择要查看的伙伴。";return;}if(!target.petId)return;if(!scenePets.value.some(item=>item.id===target.petId)){notice.value="这位伙伴已不在当前小屋，请从名册选择。";return;}if(target.petId!==pet.value?.id)await selectPet(target.petId);else{await nextTick();await petSceneRef.value?.revealSelected();petSceneRef.value?.focusSelected();}}
watch(()=>[props.focusRequest?.sequence,contextKey(roomContext.value),disabled.value],()=>void applyFocusRequest(),{flush:"post"});
function animate(kind){if(!isPixelPetAction(kind))return;window.clearTimeout(animationTimer);action.value=kind;animationTimer=window.setTimeout(()=>{action.value="idle";},1800);}
async function sendPending(){if(syncing.value)return;const journey=habitat.state.journey,generation=scopeGeneration,body=pending.value?.body;const result=await commands.retry("room");if(!alive||generation!==scopeGeneration)return;if(!result.ok&&!commands.state.pending&&body)batch.resolvePending(body.requestId,body.petId,body.action,false);if(!journey||habitat.state.journey?.token!==journey.token)return;if(!result.ok&&!commands.state.pending)await habitat.complete(false);}
function command(kind,extra={}){
  if(disabled.value||!roomContext.value)return;
  failure.value="";failureHelp.value="";notice.value="";
  if(kind==="care")habitat.holdWeather(pet.value?.id);
  void commands.start(kind,extra,{origin:"room",petId:pet.value?.id,version:pet.value?.version,context:roomContext.value});
}
watch(()=>commands.state.resultSerial,()=>{
  const result=commands.state.result;if(!result||!alive)return;
  const data=result.packet;if(contextKey(roomContext.value)!==contextKey(data.context))return;
  if(result.kind==="care")batch.resolvePending(result.requestId,data.pet?.id,data.action,true);
  if(props.petSession){if(data.pet?.id===pet.value?.id||(result.kind==="adopt"&&result.origin==="room")){online.value=true;applySnapshot(data);syncSucceeded();}else void refresh();}
  if(result.kind==="care"&&data.action==="pet")habitat.wake(data.pet.id);
  const journey=habitat.state.journey;if(journey?.phase==="pending"&&result.kind==="care"&&journey.id===data.pet?.id&&journey.requestId===result.requestId)void habitat.complete(true,{delay:result.replayed?0:1850});
  if(result.origin==="room"){if(result.kind==="rename")void closeName();if(!result.replayed&&!habitat.state.journey?.skip)animate(data.action);}
},{flush:"post"});
function care(kind){if(currentClassic.value||!pet.value||pet.value.stage==="egg"||!roomContext.value?.capabilities.canCare)return;command("care",{action:kind});}
async function prepareBatchPet(id){
 if(!alive||interactionLocked.value||syncing.value||habitat.busy()||!scenePets.value.some(p=>p.id===id))return null;
 currentClassic.value=null;selectedPetId.value=id;await refresh();return online.value&&pet.value?.id===id?pet.value:null;
}
function startBatchCare(kind){if(disabled.value)return;petSceneRef.value?.closeActions(false);commands.clearFeedback();notice.value="";void batch.start(kind);}
async function careFromMenu(targetId,kind,{fromBatch=false}={}){
 const blocked=fromBatch?interactionLocked.value||syncing.value||sceneDragging.value||habitat.busy():disabled.value;
 if(targetId!==pet.value?.id||blocked||currentClassic.value||!roomContext.value?.capabilities.canCare)return {ok:false,code:"unavailable",message:"当前无法照料这位伙伴"};
 const skip=petBatchSkipReason(pet.value,kind,serverNow.value);if(skip)return {ok:false,code:"unavailable",message:skip};
 markPetHandled(targetId);const generation=scopeGeneration,scope=cacheScope.value;petSceneRef.value?.closeActions(false);
 if(!CARE_ROOMS[kind]){
  if(fromBatch)await petSceneRef.value?.revealSelected();
  if(!alive||generation!==scopeGeneration||scope!==cacheScope.value||targetId!==pet.value?.id)return {ok:false,code:"context_changed"};
  habitat.holdWeather(targetId);return commands.start("care",{action:kind},{origin:"room",petId:targetId,version:pet.value.version,context:roomContext.value});
 }
 const moved=await habitat.travel(targetId,CARE_ROOMS[kind],{action:kind});if(!moved.ok)return {ok:false,code:"cancelled"};
 if(!alive||generation!==scopeGeneration||scope!==cacheScope.value)return {ok:false,code:"context_changed"};
 await refresh();if(!alive||generation!==scopeGeneration||scope!==cacheScope.value)return {ok:false,code:"context_changed"};
 if(habitat.state.journey?.token!==moved.token)return {ok:false,code:"cancelled"};
 if(targetId!==pet.value?.id||interactionLocked.value||syncing.value){await habitat.complete(false);return {ok:false,code:"unavailable",message:"最新状态未能确认"};}
 const operation=commands.start("care",{action:kind},{origin:"room",petId:targetId,version:pet.value.version,context:roomContext.value});habitat.saving(commands.state.pending?.body.requestId||"");
 const result=await operation;if(!alive||generation!==scopeGeneration||scope!==cacheScope.value)return {ok:false,code:"context_changed"};
 if(result.ok)await habitat.complete(true,{delay:result.replayed?0:1850});else if(commands.state.pending?.body.petId===targetId)habitat.pending();else{if(!commands.state.error)notice.value=result.message||"当前无法完成照料，请检查状态后重试。";await habitat.complete(false);}
 return result;
}
function skipHabitat(){habitat.skip();if(action.value!=="idle"){window.clearTimeout(animationTimer);action.value="idle";}}
async function lifeAction(item,kind,close,{follow=true}={}){
 if(!item||disabled.value)return;const activity=PET_YARD_ACTIVITIES[kind];if(activity&&item.stage==="egg")return;
 close?.();
 if((kind==="splash"||kind==="bench")&&weatherWet.value){profileStorageError("雨雪或大风天气，先在屋里或亭下休息吧。");return;}
 if(kind==="shelter"&&weatherWet.value){const slot=petYardFreeSlots(habitat.state,"pavilion",[item.id])[0];takeWeatherControl(item.id);habitat.shelter(item.id,yardClimate.value.severe||slot===undefined?"bedroom":"pavilion",{slot:slot??0,reason:yardClimate.value.reason,force:true});return;}
 if(activity){if(!petYardFreeSlots(habitat.state,kind,[item.id]).length){profileStorageError(activity.name+"已满（3/3），可以先拖出一位伙伴。");return;}takeWeatherControl(item.id);if(!habitat.play(item.id,kind,{scope:cacheScope.value}))profileStorageError("伙伴正在移动，请稍后再安排。");else if(follow)habitat.navigate("yard");return;}
 takeWeatherControl(item.id);if(kind==="wake"){habitat.wake(item.id);return;}
 const generation=scopeGeneration,scope=cacheScope.value,to=activity||kind==="outside"?"yard":"bedroom";
 const result=await habitat.travel(item.id,to,{follow,sleeping:kind==="rest"&&item.stage!=="egg",...(activity?{action:kind,activity:true}:{})});
 if(!result.ok||!alive||generation!==scopeGeneration||scope!==cacheScope.value||habitat.state.journey?.token!==result.token)return;
 if(activity)await habitat.complete(true,{delay:activity.duration});else habitat.settle();
}
function yardActivity({petId,kind}){if(petId!==(currentClassic.value?.id||pet.value?.id)||!PET_YARD_ACTIVITIES[kind])return;const item=[...scenePets.value,...CLASSIC_PETS].find(p=>p.id===petId);void lifeAction(item,kind==="pavilion"&&weatherWet.value?"shelter":kind,()=>petSceneRef.value?.closeActions(false));}
function handleYardActivityDrag({phase,activity,done}){
 if(phase==="cancel"){habitat.resumeYardActivity(activity);return;}
 if(phase!=="start")return;
 if(!alive||activity?.scope!==cacheScope.value||interactionLocked.value||syncing.value||batch.state.active||anyDialogOpen.value||profileDragging.value||![...scenePets.value,...CLASSIC_PETS].some(p=>p.id===activity.id)){done?.(null);return;}
 done?.(habitat.holdYardActivity(activity));
}
async function dropActiveYardPet(drop){
 const {petId:id,scope,activityDrag,done}=drop,generation=scopeGeneration;let accepted=false;
 try{
  if(!alive||scope!==cacheScope.value||id!==activityDrag?.id||activityDrag.scope!==scope||drop.from!=="yard"||drop.to!=="yard"||drop.target!=="yard"||interactionLocked.value||syncing.value||batch.state.active||!scenePets.value.concat(CLASSIC_PETS).some(p=>p.id===id))return;
  if(!habitat.dropYardActivity(activityDrag))return;
  accepted=true;markPetHandled(id);if(weatherTestManualBefore)weatherTestManualBefore[id]=true;
  await nextTick();if(!alive||generation!==scopeGeneration||scope!==cacheScope.value)return;
  await petSceneRef.value?.placePetInYard(id,drop);
 }finally{if(!accepted)habitat.resumeYardActivity(activityDrag);done?.(accepted);}
}
async function dropYardActivity(drop){
 const {petId:id,scope,done}=drop,generation=scopeGeneration;let accepted=false,item=null;
 try{
  if(!alive||scope!==cacheScope.value||interactionLocked.value||syncing.value||batch.state.active||habitat.busy()||drop.to!=="yard"||!["yard","bedroom"].includes(drop.from)||!Object.hasOwn(PET_YARD_ACTIVITIES,drop.target))return;
  item=[...scenePets.value,...CLASSIC_PETS].find(p=>p.id===id);const record=petHabitatRecord(habitat.state.records,id);
  if(!item||item.stage==="egg"||record.sleeping||record.room!==drop.from)return;
  if(!petYardFreeSlots(habitat.state,drop.target,[id]).length){profileStorageError(PET_YARD_ACTIVITIES[drop.target].name+"已满（3/3），请先拖出一位伙伴。");return;}
  if(drop.target==="splash"&&weatherWet.value){profileStorageError("雨雪或大风天气暂不戏水，拖到小亭可以避雨。");return;}
  markPetHandled(id);if(weatherTestManualBefore)weatherTestManualBefore[id]=true;
  if(drop.from==="bedroom"){
   if(!habitat.dragToYard(id,scope))return;
   await nextTick();if(!alive||generation!==scopeGeneration||scope!==cacheScope.value)return;
   await petSceneRef.value?.placePetInYard(id,drop);
  }
  if(!alive||generation!==scopeGeneration||scope!==cacheScope.value)return;accepted=true;
 }finally{done?.(accepted);}
 if(!accepted||!alive||generation!==scopeGeneration||scope!==cacheScope.value)return;
 await nextTick();if(!alive||generation!==scopeGeneration||scope!==cacheScope.value)return;
 await lifeAction(item,drop.target==="pavilion"&&weatherWet.value?"shelter":drop.target,()=>petSceneRef.value?.closeActions(false),{follow:false});
}
async function dropHabitatPet(drop){
 if(drop.activityDrag)return dropActiveYardPet(drop);
 if(Object.hasOwn(PET_YARD_ACTIVITIES,drop.target))return dropYardActivity(drop);
 const {petId:id,scope,done}=drop,generation=scopeGeneration;let accepted=false,selected=null;
 try{
  if(!alive||scope!==cacheScope.value||interactionLocked.value||syncing.value||batch.state.active||habitat.busy()||![...scenePets.value,...CLASSIC_PETS].some(p=>p.id===id))return;
  const item=[...scenePets.value,...CLASSIC_PETS].find(p=>p.id===id),to=drop.to??"yard",from=drop.from??"bedroom";
  if(to==="bedroom"){
   if(!["yard","bedroom"].includes(from)||!["floor","nest","entry"].includes(drop.target)||drop.target==="nest"&&drop.nestId!==id)return;
   if(!habitat.dragToBedroom(id,scope,{from,sleeping:drop.target==="nest"&&item.stage!=="egg"}))return;
  }else if(to!=="yard"||from!=="bedroom"||!habitat.dragToYard(id,scope))return;
  accepted=true;markPetHandled(id);
  if(weatherTestManualBefore)weatherTestManualBefore[id]=true;
  await nextTick();if(!alive||generation!==scopeGeneration||scope!==cacheScope.value)return;
  if(to==="bedroom")await petSceneRef.value?.placePetInBedroom(id,drop);else await petSceneRef.value?.placePetInYard(id,drop);
  if(!alive||generation!==scopeGeneration||scope!==cacheScope.value)return;
  selected=item;
 }finally{done?.(accepted);}
 if(!selected||!alive||generation!==scopeGeneration||scope!==cacheScope.value)return;
 if(selected.kind==="classic")selectClassic(id);else if(pet.value?.id!==id)await selectPet(id,{reveal:false});
}
function takeWeatherControl(id){markPetHandled(id);if(weatherTestManualBefore)weatherTestManualBefore[id]=true;habitat.takeWeatherControl(id);}
function changeWeatherTest(code){
 if(code===null){if(!weatherTestActive.value)return;weatherTest.value=null;if(weatherTestManualBefore){habitat.state.weatherManual={...weatherTestManualBefore,...habitat.state.weatherManual};for(const id of Object.keys(habitat.state.weatherManual))if(habitat.state.weatherManual[id])habitat.releaseWeather(id);}weatherTestManualBefore=null;return;}
 if(disabled.value)return;const next=petWeatherTestSnapshot(code,props.weatherSession?.state.weather);if(!next)return;
 if(!weatherTestActive.value)weatherTestManualBefore={...habitat.state.weatherManual};
 habitat.state.weatherManual={};weatherTest.value=next;
}
function toggleAutoWeather(value){autoWeather.value=value;setScopedStorageItem(AUTO_WEATHER_KEY,cacheScope.value,JSON.stringify(value));}
function syncYardWeather(){
 const blocked=interactionLocked.value||syncing.value||sceneDragging.value||batch.state.active||!!menuDetailTarget.value||anyDialogOpen.value||profileDragging.value||!visible.value;
 habitat.syncWeather({wet:weatherFresh.value?yardClimate.value.hazard:null,severe:yardClimate.value.severe,reason:yardClimate.value.reason,enabled:effectiveAutoWeather.value,pets:[...scenePets.value,...CLASSIC_PETS],blocked,bedtime:sleepSchedule.isRestTime()});
}
watch(()=>[weatherFresh.value,yardWeather.value?.fetchedAt,yardClimate.value.hazard,yardClimate.value.severe,effectiveAutoWeather.value,weatherTestCode.value,cacheScope.value,interactionLocked.value,syncing.value,sceneDragging.value,batch.state.active,menuDetailTarget.value,anyDialogOpen.value,profileDragging.value,visible.value,scenePets.value.map(p=>p.id+":"+p.stage+":"+!!p.sick).join("|"),JSON.stringify(habitat.state.records),JSON.stringify(habitat.state.shelters),habitat.state.journey?.phase,habitat.state.activityDrag?.dragToken,habitat.state.gathering?.serial],syncYardWeather,{flush:"post"});
async function recallToNest(id){if(disabled.value)return;const item=[...scenePets.value,...CLASSIC_PETS].find(p=>p.id===id);if(!item)return;if(item.kind==="classic")selectClassic(id);else if(pet.value?.id!==id)await selectPet(id,{reveal:false});await lifeAction(item,"rest",()=>petSceneRef.value?.closeActions(false));}

async function renameFromMenu(targetId,close){if(currentClassic.value||targetId!==pet.value?.id||disabled.value)return;close();await nextTick();void editName();}
function historyFromMenu(targetId,close){if(currentClassic.value||targetId!==pet.value?.id)return;close();toggleHistory();}
function lightFromMenu(targetId,kind,close){if(currentClassic.value||targetId!==pet.value?.id||disabled.value)return;lightInteraction(kind);close();}
function rename(){const name=nameDraft.value.trim();if(!name||[...name].length>12){failure.value="请填写 1～12 个字符的名字。";return;}command("rename",{name});}
async function editName(){if(!roomContext.value?.capabilities.canRename)return;nameDraft.value=pet.value.name;helpOpen.value=false;rosterOpen.value=false;historyOpen.value=false;historyRefreshNeeded=false;editingName.value=true;await nextTick();nameInputRef.value?.focus();}
async function loadHistory(reset=false,prepend=false){
  if(!online.value||!roomContext.value||!pet.value)return;
  if(historyLoading.value&&!reset){if(prepend)historyRefreshNeeded=true;return;}
  const generation=scopeGeneration,epoch=++historyEpoch,ctx=roomContext.value,category=historyCategory.value,targetId=pet.value.id;
  historyRefreshNeeded=false;
  if(reset){historyItems.value=[];historyCursor.value=null;}historyLoading.value=true;historyError.value="";
  const known=new Set(historyItems.value.map(event=>event.id)),incoming=[];
  let cursor=!reset&&!prepend?historyCursor.value:null,data;
  try{
    do{
      const query=new URLSearchParams({category,petId:targetId,limit:"10",scopeKey:ctx.scopeKey,membershipVersion:String(ctx.membershipVersion)});if(cursor)query.set("before",String(cursor));
      data=await api(`/events?${query}`);
      if(!alive||generation!==scopeGeneration||epoch!==historyEpoch||targetId!==pet.value?.id||data.petId!==targetId||contextKey(data.context)!==contextKey(roomContext.value))return;
      incoming.push(...data.items);cursor=data.nextCursor;
    }while(prepend&&known.size&&cursor&&!data.items.some(event=>known.has(event.id)));
    if(prepend){
      const list=historyListRef.value,top=list?.scrollTop||0,height=list?.scrollHeight||0;
      const combined=new Map(historyItems.value.map(event=>[event.id,event]));for(const event of incoming)combined.set(event.id,event);
      historyItems.value=[...combined.values()].sort((a,b)=>b.sequenceId-a.sequenceId);
      if(!known.size)historyCursor.value=data.nextCursor;
      await nextTick();if(alive&&epoch===historyEpoch&&list===historyListRef.value&&top>0)list.scrollTop=top+list.scrollHeight-height;
    }else{
      historyItems.value.push(...incoming.filter(event=>!known.has(event.id)));historyCursor.value=data.nextCursor;
    }
  }catch(error){if(alive&&generation===scopeGeneration&&epoch===historyEpoch){historyError.value=error.message;if(error.data?.code==="context_changed")void refresh();}}
  finally{if(alive&&epoch===historyEpoch){historyLoading.value=false;if(historyRefreshNeeded&&historyOpen.value&&online.value)void loadHistory(false,true);}}
}
async function selectPet(id,{reveal=true}={}){
  if(disabled.value||!scenePets.value.some(item=>item.id===id))return;
  markPetHandled(id);currentClassic.value=null;
  if(id===pet.value?.id)return;
  selectedPetId.value=id;historyEpoch++;historyItems.value=[];historyCursor.value=null;historyLoading.value=false;historyError.value="";editingName.value=false;notice.value="";
  await refresh();if(reveal){await nextTick();await petSceneRef.value?.revealSelected();petSceneRef.value?.focusSelected();}
}
async function focusNeedyPet(){
  if(disabled.value)return;const target=nextPetNeedingCare(scenePets.value,pet.value?.id);if(!target)return;
  currentClassic.value=null;
  if(target.id!==pet.value?.id)await selectPet(target.id);else await petSceneRef.value?.revealSelected();petSceneRef.value?.openActions(target.id);
}
async function closeRoster(){rosterOpen.value=false;await nextTick();if(alive)rosterToggleRef.value?.focus({preventScroll:true});}
async function selectFromRoster(id){
  if(disabled.value||!scenePets.value.some(item=>item.id===id))return;
  currentClassic.value=null;
  const generation=scopeGeneration;rosterOpen.value=false;await nextTick();
  if(!alive||generation!==scopeGeneration)return;
  if(id!==pet.value?.id)await selectPet(id);else await petSceneRef.value?.revealSelected();
  if(alive&&generation===scopeGeneration&&pet.value?.id===id&&!disabled.value)petSceneRef.value?.openActions(id,{keyboard:true});
}
function lightInteraction(kind){if(!disabled.value)petSceneRef.value?.interact(kind);}
function toggleHistory(){const open=!historyOpen.value;if(open){editingName.value=false;helpOpen.value=false;rosterOpen.value=false;}historyOpen.value=open;if(open)void loadHistory(true);else historyRefreshNeeded=false;}
function toggleRoster(){if(rosterOpen.value){void closeRoster();return;}editingName.value=false;helpOpen.value=false;historyOpen.value=false;historyRefreshNeeded=false;rosterOpen.value=true;}
function toggleHelp(){if(helpOpen.value){void closeHelp();return;}editingName.value=false;rosterOpen.value=false;historyOpen.value=false;historyRefreshNeeded=false;helpOpen.value=true;}
async function closeHelp(){helpOpen.value=false;await nextTick();if(alive)helpToggleRef.value?.focus({preventScroll:true});}
async function closeHistory(){historyOpen.value=false;historyRefreshNeeded=false;await nextTick();if(alive){if(historyToggleRef.value)historyToggleRef.value.focus({preventScroll:true});else petSceneRef.value?.focusSelected();}}
async function closeName(){editingName.value=false;await nextTick();if(alive){if(renameToggleRef.value)renameToggleRef.value.focus({preventScroll:true});else petSceneRef.value?.focusSelected();}}
function dismissFeedback(){feedbackDismissed.value=true;commands.dismissFeedback();}
function retryFeedback(){if(pending.value)void sendPending();else if(historyOpen.value&&historyError.value&&!failure.value)void loadHistory(false,true);else{commands.clearFeedback();void refresh();}}
function backdropClick(event,kind){if(event.target!==event.currentTarget)return;const r=event.currentTarget.getBoundingClientRect();if(event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom)return;if(kind==="rename"){if(!working.value)void closeName();}else if(kind==="help")void closeHelp();else if(kind==="history")void closeHistory();else void closeRoster();}
function chooseHistory(category){historyCategory.value=category;void loadHistory(true);}
function dateLabel(value){const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(date):"";}
function measureRoom(){const node=roomRoot.value;if(!node)return;roomWidth.value=node.clientWidth;roomHeight.value=node.clientHeight;if(!infoPreference)infoOpen.value=wideYard.value;}
function restoreInfoPreference(){const stored=restore(INFO_OPEN_KEY,cacheScope.value);infoPreference=typeof stored==="boolean";infoOpen.value=infoPreference?stored:wideYard.value;}
function saveInfoPreference(){if(!roomContext.value)return;const value=JSON.stringify(infoOpen.value);setScopedStorageItem(INFO_OPEN_KEY,cacheScope.value,value);if(getScopedStorageItem(INFO_OPEN_KEY,cacheScope.value)!==value)profileStorageError("资料展开状态已调整，但浏览器未能保存。");}
function toggleInfo(){petSceneRef.value?.closeActions?.(false);profileSuspended.value=false;infoPreference=true;infoOpen.value=!infoOpen.value;saveInfoPreference();}
async function closeInfo(){infoPreference=true;infoOpen.value=false;saveInfoPreference();await nextTick();infoToggleRef.value?.focusToggle?.();}
function infoEscape(event){if(event.key==="Escape"&&infoOpen.value&&!anyDialogOpen.value){event.preventDefault();void closeInfo();}}

function visibilityChanged(){visible.value=!document.hidden;if(!visible.value)habitat.cancelRoams();if(visible.value)void refresh();}
function networkChanged(){if(navigator.onLine&&visible.value)void refresh();else{online.value=false;failureKind.value="network";}}
onMounted(()=>{
  measureRoom();if(typeof ResizeObserver!=="undefined"){roomObserver=new ResizeObserver(measureRoom);roomObserver.observe(roomRoot.value);}window.addEventListener("resize",measureRoom);
  const index=restore(INDEX_KEY,actorScope.value);
  if(validContext(index))selectedPetId.value=index.selectedPetId||null;
  if(validContext(index)&&!index.isShared){const cached=restore(CACHE_KEY,`${actorScope.value}:${contextKey(index)}:pet-${selectedPetId.value||"empty"}`);if(validSnapshot(cached)){snapshot.value=cached;clockBase=Date.parse(cached.serverNow);clockAnchor=performance.now();}}
  void refresh();timer=window.setInterval(()=>{if(!visible.value)return;tick.value++;tickPetLife();if(navigator.onLine===false||working.value||syncing.value||batch.state.active)return;const now=performance.now();if(online.value?(now-lastSync>=8000||(pet.value?.stage==="egg"&&!secondsLeft.value&&now-lastSync>=2000)):retryAt.value>0&&now>=retryAt.value)void refresh();},1000);
  document.addEventListener("visibilitychange",visibilityChanged);window.addEventListener("online",networkChanged);window.addEventListener("offline",networkChanged);
});
onBeforeUnmount(()=>{batch.dispose();sleepSchedule.dispose();roaming.dispose();habitat.dispose();roomObserver?.disconnect();window.removeEventListener("resize",measureRoom);if(!props.petSession)commands.dispose();alive=false;requestEpoch++;historyEpoch++;window.clearInterval(timer);window.clearTimeout(animationTimer);window.clearTimeout(celebrationTimer);window.clearTimeout(noticeTimer);for(const controller of controllers)controller.abort();document.removeEventListener("visibilitychange",visibilityChanged);window.removeEventListener("online",networkChanged);window.removeEventListener("offline",networkChanged);});
</script>

<template>
  <section ref="roomRoot" class="pet-room" :class="{ 'is-dark': isDark, 'is-short': shortYard }" @keydown="infoEscape" aria-label="宠物小屋">
    <header class="pet-room-header">
      <div class="room-heading"><Egg :size="22" aria-hidden="true" /><div><h1>宠物小屋</h1><p class="room-selected" :title="currentClassic?.name || (pet ? petDisplayName(pet) : undefined)">{{ currentClassic ? '正在陪伴：' + currentClassic.name : pet ? '正在照料：' + petDisplayName(pet) : '五位经典伙伴在等你，也可以领养新的小伙伴。' }}</p></div></div>
      <div class="room-header-actions"><span class="sync-label" :class="{ offline: !online, 'has-pending': pending && !working }"><WifiOff v-if="failureKind === 'network' && !loading" :size="13" aria-hidden="true" />{{ loading || syncing ? '同步中' : working ? '保存中' : pending ? '待确认' : online ? '已同步' : reconnecting ? '等待重连' : '等待同步' }}</span><button class="pet-icon-button" type="button" :disabled="working || syncing" :aria-label="working ? '正在保存操作' : pending ? '重试确认' : '刷新宠物状态'" :title="pending && !working ? '核对并重试上次操作' : '刷新宠物状态'" :aria-describedby="pending && !working ? 'pet-operation-status' : undefined" @click="pending ? sendPending() : refresh()"><RefreshCw :size="18" :class="{ spin: syncing }" aria-hidden="true" /></button><button ref="rosterToggleRef" class="pet-icon-button" type="button" :disabled="!snapshot" :aria-expanded="rosterOpen" aria-controls="pet-roster" aria-label="查看伙伴名册" title="伙伴名册" @click="toggleRoster"><Users :size="18" aria-hidden="true" /></button><button ref="helpToggleRef" class="pet-icon-button" type="button" :aria-expanded="helpOpen" aria-label="查看养成说明" @click="toggleHelp"><CircleHelp :size="18" aria-hidden="true" /></button></div>
    </header>
    <PetFeedbackToast v-if="!anyDialogOpen" v-bind="feedbackProps" @retry="retryFeedback" @dismiss="dismissFeedback" />



    <div v-if="loading && !snapshot" class="pet-loading" role="status"><LoaderCircle :size="22" class="spin" aria-hidden="true" />正在打开小伙伴的家…</div>
    <div v-else-if="snapshot" class="pet-room-grid">
      <div class="pet-main">
        <!-- 资料作为覆盖浮层显示，开关不参与院子坐标、尺寸和分页计算。 -->
        <PetHabitatStage ref="petSceneRef" :habitat="habitat.state" :habitat-busy="habitat.busy()" :gather-disabled="gatherDisabled" @habitat-gather="gatherRoom" :weather="yardWeather" :weather-fresh="weatherFresh" :weather-loading="!!weatherSession?.state.loading" :auto-weather="effectiveAutoWeather" :weather-test-code="weatherTestCode" :weather-test-disabled="disabled" @weather-test="changeWeatherTest" @weather-auto="toggleAutoWeather" @weather-refresh="weatherSession?.refresh({force:true})" @weather-control="takeWeatherControl" @habitat-view="habitat.navigate($event)" @habitat-drop="dropHabitatPet" @pet-handled="markPetHandled" @yard-activity-drag="handleYardActivityDrag" @habitat-recall="recallToNest" @habitat-cancel="habitat.cancel()" @habitat-skip="skipHabitat" @habitat-activity="yardActivity" @habitat-finish="habitat.finishActivity()" :pet="pet" :pets="scenePets" :action="action" :celebration="celebration" :fit-to-frame="true" :reserved-right="0" :classic-companions="true" :selected-classic-id="currentClassic?.id || ''" :active="visible && !anyDialogOpen && !profileDragging && !batch.state.active && (wideYard || !infoOpen)" :profile-bounds="profileBounds" :disabled="interactionLocked || batch.state.active" :care-disabled="disabled" :selection-disabled="disabled" :selection-loading="syncing" :dark="isDark" :needy-count="needyPets.length" :petting-disabled="pet?.stats.mood >= 95 || petCooldown > 0" :pet-cooldown="petCooldown" :interaction-scope="cacheScope" @menu-state="sceneMenuState" @menu-space-needed="profileSuspended = true" @dragging="sceneDragging = $event" @find-needy="focusNeedyPet" @classic-select="selectClassic" @select="selectPet" @pet="care('pet')">
          <template #habitat-actions="{ item, close }"><PetLifeActions :pet="item" :record="petHabitatRecord(habitat.state.records,item.id)" :weather-wet="weatherWet" :weather-severe="yardClimate.severe" :disabled="disabled" @life="kind => lifeAction(item,kind,close)" /><PetRoamingModeButton :pet="item" :mode="roaming.mode(item.id)" :disabled="disabled" @change="changeRoamingMode(item.id,$event)" /></template>
          <template #empty>
        <div v-if="!pet && collection?.canAdopt" class="adopt-panel"><h2>你的第一位小伙伴</h2><p>从星芽兽开始陪伴，之后还能遇见苔团龟、云绒灵和焰尾狐。</p><button type="button" class="pet-primary" :disabled="disabled" @click="command('adopt')"><LoaderCircle v-if="working" :size="18" class="spin" aria-hidden="true" /><Egg v-else :size="18" aria-hidden="true" />{{ pending?.kind === 'adopt' ? (working ? '正在确认领取…' : '领取结果待确认') : '领取神秘蛋并孵化' }}</button></div>
        <div v-else-if="!pet" class="adopt-panel"><h2>等待 MAMA 领取神秘蛋</h2><p>领取后，大家就能一起陪伴它成长。</p></div>
          </template>
          <template #actions="{ target: targetId, close }">
            <div v-if="pet && pet.id === targetId" class="pet-menu-actions">
              <PetStatusPanel v-if="pet.stage !== 'egg'" class="pet-menu-stats" :pet="pet" compact />
              <div v-if="pet.stage !== 'egg'" class="pet-menu-affinity"><Heart :size="14" aria-hidden="true" /><strong>亲密 {{ pet.affinity }}/100</strong><span>{{ online ? `今日奖励 ${daily.affinityUsed}/${daily.affinityLimit}` : '待同步' }}</span></div>
              <PetCareBar v-if="pet.stage !== 'egg'" compact dense :pet="pet" :now="serverNow" :disabled="disabled" :working-action="working ? pending?.body.action : ''" :blocked-reason="blockedReason" @care="kind => careFromMenu(targetId,kind)" />
              <p v-else class="pet-menu-egg">{{ online ? (secondsLeft ? '距离破壳 ' + countdown : '正在准备破壳…') : '孵化状态等待同步' }}</p>
              <div class="pet-menu-light"><button type="button" :disabled="interactionLocked || sceneDragging" :aria-label="pet.stage === 'egg' ? `轻敲${petDisplayName(pet)}` : `逗${petDisplayName(pet)}玩`" @click="lightFromMenu(targetId,'play',close)"><Smile v-if="pet.stage !== 'egg'" :size="16" aria-hidden="true" /><Egg v-else :size="16" aria-hidden="true" />{{ pet.stage === 'egg' ? '敲敲蛋' : '逗逗' }}</button><button v-if="pet.stage !== 'egg'" type="button" :disabled="interactionLocked || sceneDragging" :aria-label="`向${petDisplayName(pet)}打招呼`" @click="lightFromMenu(targetId,'greet',close)"><Sparkles :size="16" aria-hidden="true" />招呼</button><PetLifeActions :pet="pet" :record="petHabitatRecord(habitat.state.records,pet.id)" :weather-wet="weatherWet" :weather-severe="yardClimate.severe" :disabled="disabled" @life="kind => lifeAction(pet,kind,close)" /></div>

              <div class="pet-menu-tools"><PetRoamingModeButton compact :pet="pet" :mode="roaming.mode(pet.id)" :disabled="disabled" @change="changeRoamingMode(pet.id,$event)" /><button ref="historyToggleRef" type="button" aria-label="成长纪念与照料" @click="historyFromMenu(targetId,close)"><Clock3 :size="14" aria-hidden="true" />记录</button><button v-if="roomContext?.capabilities.canRename" ref="renameToggleRef" type="button" :disabled="disabled" aria-label="修改宠物名字" @click="renameFromMenu(targetId,close)"><Pencil :size="14" aria-hidden="true" />改名</button><button v-if="petSession?.state.enabled" type="button" :disabled="disabled" :aria-label="petSession.state.companionId === pet.id ? '当前陪伴：' + petDisplayName(pet) : '设' + petDisplayName(pet) + '为陪伴'" @click="pinCompanion"><Heart :size="14" aria-hidden="true" />{{ petSession.state.companionId === pet.id ? '陪伴中' : '陪伴' }}</button><button type="button" aria-label="成长与亲密详情" title="成长与亲密详情" aria-controls="pet-menu-details" :aria-expanded="menuDetailsOpen" @click="menuDetailsOpen = !menuDetailsOpen"><ChevronUp v-if="menuDetailsOpen" :size="14" aria-hidden="true" /><ChevronDown v-else :size="14" aria-hidden="true" />详情</button></div>
              <div v-if="menuDetailsOpen" id="pet-menu-details" class="pet-menu-details"><div class="pet-detail-panels"><div class="pet-panel growth-panel"><h3><Sprout :size="17" aria-hidden="true" />成长旅程</h3><ol class="growth-steps" aria-label="成长阶段"><li v-for="(stage, index) in PET_STAGES" :key="stage.key" :class="{ current: pet.stage === stage.key, reached: PET_STAGES.findIndex(s => s.key === pet.stage) >= index }" :aria-current="pet.stage === stage.key ? 'step' : undefined"><i aria-hidden="true"></i><span>{{ stage.label }}</span></li></ol><template v-if="pet.stage !== 'egg' && next"><div class="next-growth"><strong>下一站：{{ next.label }}</strong><span>{{ waitingForHealth ? '恢复后成长' : growthProgress + '%' }}</span></div><progress v-if="!waitingForHealth" :value="growthProgress" max="100" aria-label="时间与照料进度"></progress><p v-else class="growth-recovery">时间和照料条件已达标，恢复健康后继续成长。</p><ul class="growth-conditions"><li v-for="condition in growthChecks" :key="condition.key" :class="{ ready: condition.ready }"><Check v-if="condition.ready" :size="13" aria-hidden="true" /><Clock3 v-else :size="13" aria-hidden="true" /><span>{{ condition.label }} · {{ condition.text }}</span></li></ul><p>累计照料 {{ pet.careDays }} 天</p></template><p v-else-if="pet.stage === 'adult'">已经长大啦，未来也一起陪伴吧。</p><p v-else>一段新的陪伴，正在悄悄开始。</p></div>
        <div class="pet-panel affinity-panel"><h3><Heart :size="17" aria-hidden="true" />我们有多亲近<span>{{ pet.affinity }}<small>/100</small></span></h3><progress :value="pet.affinity" max="100" aria-label="亲密度"></progress><div v-if="pet.stage !== 'egg' && daily" class="daily-care" :class="{ cared: daily.cared && online }"><span>{{ !online ? '照料状态待同步' : daily.cared ? '今日已照料' : '今日还未照料' }}</span><span>{{ daily.affinityMaxed ? '亲密度已满，继续陪伴就很好' : `今日奖励额度 ${daily.affinityUsed}/${daily.affinityLimit}` }}</span></div><div class="affinity-rewards"><span v-for="reward in milestones" :key="reward.affinity" :class="{ unlocked: pet.affinity >= reward.affinity }">{{ pet.affinity >= reward.affinity ? '已解锁' : reward.affinity + '点' }} · {{ reward.label }}</span></div><p class="affinity-tip">{{ species.adultTrait }}，亲密度 70 可获得额头星饰。</p></div></div></div>
              <p v-if="notice && !pending" class="pet-menu-feedback" role="status">{{ notice }}</p><p v-if="pending?.body.petId === targetId" class="pet-menu-pending" role="status">{{ working ? '正在保存这次照料…' : pendingLabel + '，结果待确认。' }}</p><button v-if="pending?.body.petId === targetId && !working" class="pet-menu-retry" type="button" :disabled="syncing" @click="sendPending">核对上次操作</button>
            </div>
          </template>
        </PetHabitatStage>
        <span id="pet-operation-status" class="sr-only">{{ feedbackProps.message || interactionHint }}</span>



      </div>
      <PetProfilePanel ref="infoToggleRef" :open="profileVisible" :storage-scope="cacheScope" label="全体伙伴资料" @toggle="toggleInfo" @close="closeInfo" @bounds="profileBounds = $event" @dragging="profileDragging = $event" @storage-error="profileStorageError">
        <template #title><h2>伙伴资料</h2><small>全体 {{ overview.total }} 位伙伴</small></template>
        <div class="room-overview" :class="{ 'is-stale': !online }">
          <p v-if="!online" class="overview-note" role="status">当前为缓存汇总，最新状态等待同步。</p>
          <div class="overview-totals"><div><strong>{{ overview.total }}</strong><span>院子里的伙伴</span></div><p><span>养成伙伴 <b>{{ overview.native }}</b></span><span>经典常驻 <b>{{ overview.classic }}</b></span></p></div>
          <PetSleepSchedulePanel :key="'sleep-'+cacheScope" :state="sleepSchedule.state" @enabled="sleepSchedule.setEnabled" @times="sleepSchedule.setTimes" />
          <PetFreeRoamingPanel :key="cacheScope" :state="roaming.state" :moving="Object.keys(habitat.state.roaming).length>0" :disabled="disabled || weatherWet || anyDialogOpen || profileDragging" @enabled="roaming.setEnabled" @pace="roaming.setPace" @sleep="roaming.setAllowSleep" @yard-activity="roaming.setYardActivity" @social="roaming.setAllowSocial" @pair="roaming.tick({force:true,social:true})" @visit="roaming.tick({force:true})" />
          <PetProfileStatusList :pets="scenePets" :classics="CLASSIC_PETS" :records="habitat.state.records" :detail="pet" :activity="habitat.state.journey" :shelters="habitat.state.shelters" :roaming="habitat.state.roaming" :now="serverNow" :online="online" />
          <PetBatchCarePanel :key="cacheScope" :state="batch.state" :overview="overview" :total="scenePets.length" :disabled="disabled || !roomContext?.capabilities.canCare" @start="startBatchCare" @stop="batch.stop()" />

          <details class="overview-summary"><summary>小屋汇总</summary><div class="overview-summary-content">
          <div class="overview-affinity"><Heart :size="16" aria-hidden="true" /><span>养成伙伴平均亲密度</span><strong>{{ overview.averageAffinity ?? '—' }}<small>/100</small></strong></div>
          <section class="overview-section"><h3>伙伴在哪里</h3><div class="overview-stages"><span v-for="room in habitatCounts" :key="room.id">{{ room.name }} <b>{{ room.count }}</b></span></div><p class="overview-note">生活位置保存在当前浏览器。</p></section><section class="overview-section"><h3>成长分布</h3><div class="overview-stages"><span v-for="stage in overview.stages" :key="stage.key">{{ stage.label }} <b>{{ stage.count }}</b></span></div></section>
          <section class="overview-section"><h3>经典常驻伙伴 <small>{{ overview.classic }} 位</small></h3><div class="overview-classics"><div v-for="classic in CLASSIC_PETS" :key="classic.id"><ClassicPetSprite :character="classic.classicType" :size="34" square /><span>{{ classic.name }}</span></div></div></section>
          </div></details>
          <div class="overview-care"><span>{{ overview.needy ? overview.needy + ' 位伙伴需要照料' : overview.native ? '大家都被好好照顾着' : '五位老朋友在这里等你' }}</span><button v-if="overview.needy" type="button" :disabled="disabled" @click="focusNeedyPet">去看看</button></div>
          <div class="overview-footer"><button type="button" @click="toggleRoster"><Users :size="15" aria-hidden="true" />养成伙伴名册</button><button v-if="collection.canAdopt" type="button" :disabled="disabled" @click="command('adopt')"><Egg :size="15" aria-hidden="true" />{{ overview.native ? '领取下一颗蛋' : '领取神秘蛋' }}</button></div>
          <p class="overview-note">点击院子里的宠物，查看它的成长与亲密详情，或进行喂食、摸头等互动。</p>
        </div>
      </PetProfilePanel>
    </div>
    <div v-else-if="!loading" class="pet-unavailable"><Egg :size="32" aria-hidden="true" /><p>{{ failureHelp || (failureKind === 'network' ? '小屋暂时无法连接，恢复网络后可重新加载。' : '小屋暂时无法打开，请根据上方提示处理后重新加载。') }}</p></div>
    <dialog ref="renameDialogRef" class="pet-dialog rename-dialog" aria-labelledby="pet-rename-title" @cancel.prevent="!working && closeName()" @click="event => backdropClick(event,'rename')"><header class="pet-dialog-header"><h2 id="pet-rename-title">修改宠物名字</h2><button class="pet-icon-button" type="button" :disabled="working" aria-label="取消修改名字" @click="closeName"><X :size="18" aria-hidden="true" /></button></header><form v-if="editingName" class="pet-name-form" @submit.prevent="rename"><label for="pixel-pet-name" class="sr-only">宠物名字</label><input ref="nameInputRef" id="pixel-pet-name" v-model="nameDraft" maxlength="24" :disabled="working" aria-label="宠物名字，最多12个字符" /><button class="pet-icon-button" type="submit" :disabled="disabled" aria-label="保存宠物名字"><Check :size="18" aria-hidden="true" /></button></form><PetFeedbackToast v-if="editingName" v-bind="feedbackProps" @retry="retryFeedback" @dismiss="dismissFeedback" /></dialog>
    <dialog ref="rosterDialogRef" id="pet-roster" class="pet-dialog roster-dialog" aria-labelledby="pet-roster-title" @cancel.prevent="closeRoster" @click="event => backdropClick(event,'roster')"><PetRoster v-if="snapshot" :key="cacheScope" :pets="scenePets" :selected-id="pet?.id" :active="rosterOpen" :disabled="disabled" :blocked-reason="blockedReason" :online="online" @select="selectFromRoster" @close="closeRoster" /><PetFeedbackToast v-if="rosterOpen" v-bind="feedbackProps" @retry="retryFeedback" @dismiss="dismissFeedback" /></dialog>
    <dialog ref="helpDialogRef" class="pet-dialog help-dialog" aria-labelledby="pet-help-title" @cancel.prevent="closeHelp" @click="event => backdropClick(event,'help')"><header class="pet-dialog-header"><h2 id="pet-help-title">养成说明与彩蛋</h2><button class="pet-icon-button" type="button" aria-label="关闭养成说明" @click="closeHelp"><X :size="18" aria-hidden="true" /></button></header><div class="pet-help">      <strong>每天来看望一下就很好。</strong><p>约 10 分钟破壳；成长需要经过一定时间和实际照料。重复点击不会加速长大，亲密度每天最多增加 12 点。</p><p>久未登录不会死亡或退化，离线消耗有保护。治疗后有 6 小时恢复保护期。基础食物和药物免费，手机与电脑共用存档。</p><p>当前小伙伴成年后可领取下一颗蛋，小屋最多有一只未成年宠物。首次领取是星芽兽，之后优先孵出尚未拥有的物种；四种齐全后优先补充数量少的物种。所有伙伴会一起在院子里生活。按住伙伴可拖动摆放，松开不会触发照料；位置只在当前设备记住，之后继续漫步。点击伙伴即可打开对应操作菜单。成年宠物仍可照料；共同小屋由 MAMA 领取和改名。</p><p>点击伙伴后，四项柱状条显示饱食、清洁、健康和心情，低于35时以提醒色标出。照料按钮显示冷却或当前不可用的原因，底部“详情”可展开成长与亲密资料。可在它旁边喂食、洗澡、治疗、摸头、逗玩或打招呼；神秘蛋可敲敲听回应。键盘 Enter/空格打开菜单，选中后 P 逗玩、G 招呼；Esc 关闭菜单。逗玩与敲蛋不会加速成长，摸头照料仍按原规则保存。</p><h3>出门陪伴</h3><p>将一位伙伴设为陪伴，当前设备的主页和已获准的侧栏会展示它。小屋查看其他宠物不会改变陪伴选择。要恢复经典小马，可在主页点击伙伴，选择“切回经典陪伴”，再选择“经典陪伴”；日历底部的“陪伴设置”也可进入。设置中会显示保留的经典形象，选中经典模式后可用“切换经典形象”切到小马。主页与侧栏展示模式可分别切换。主页和侧栏点击伙伴后也可喂食、洗澡、治疗和摸头，三处共用状态、冷却与奖励额度。逗玩等轻互动只做动画。保存结果未确认时，请点击核对上次操作；刷新状态不会替你重复提交。切换设备后显示偏好独立保存，真实养成存档仍然共用。</p><h3>进屋与房间照料</h3><p>点击院子里的房子或场景左上角切换院子、卧室和照料室。卧室墙面的“去照料室”和照料室墙面的“去卧室”可以互相串门，右下角“回院子”可从门口退出；这些门只切换查看区域，不搬动伙伴。每位原生与经典伙伴都有自己的窝，宠物菜单可回窝、叫醒、进屋或外出。照料室内有用餐、洗浴、护理三个区域；喂食、洗澡、治疗会前往对应工位，到位后仍由服务器确认一次照料。途中可取消或跳过表现；已经提交的结果待确认时请核对原操作。生活位置和睡眠暂只在当前浏览器记住，跨设备尚不同步。</p><h3>一键照料</h3><p>打开“伙伴资料”，在伙伴总数下方的“状态与一键照料”卡片中，可查看需要喂食、清洁、治疗的数量，并一键喂食、清洁、健康或摸头。摸头卡片显示状态良好数量。状态提醒数不等于实际可照料人数，操作时仍会逐只核对。覆盖当前小屋全部养成伙伴，包括其他房间和分页；经典伙伴与神秘蛋不参与。系统逐只同步最新状态，冷却中、已经吃饱、干净、健康或心情很好的伙伴会自动跳过；“一键健康”只治疗生病的伙伴。喂食、清洁和治疗仍会前往照料室对应区域，完成后返回原处。可以停止后续照料，当前伙伴会先完成；出现未确认结果会停止队列，请核对原操作，不会自动重发。伙伴资料内展示进度和本轮明细，收起资料不会停止队列，重新打开可继续查看；离开页面后不继续安排新的照料。</p><h3>与主页同步的天气</h3><p>院子复用主页所选城市的天气，左上角天气浮层可查看来源、缓存状态和开关“自动避雨”。小中雨最多两位伙伴亭下避雨，其他伙伴回屋；大雨、雷雨、冻雨、雪天或大风时回屋。转晴后自动避雨的伙伴回到原位。天气过期或获取失败时不会依据旧数据搬动伙伴；已有避雨伙伴会等天气确认后再决定返回。手动进屋、外出、拖动和照料优先，不消耗照料次数、不改变亲密度。雨雪天暂不戏水，可在宠物菜单点击“避雨”。天气设置的“手动测试”页可选晴天、小雨、大雨、雷雨、下雪；测试临时开启自动避雨，只影响当前小屋，点击“恢复主页天气”或刷新/离开即可退出。建议按“晴天→小雨→下雪→晴天”验证完整返回流程。</p><h3>水池与立体小亭</h3><p>点击伙伴，在菜单选择“戏水”或“小憩”；也可以先选中伙伴，再点击水池或小亭。伙伴会走到活动区：水池里半身入水、拍水玩耍约8秒，斜视角小亭里安静打盹约12秒，结束后回到原来的位置或小窝。活动中可点“结束活动”提前返回，路上可取消。五位经典伙伴也能参加，神秘蛋暂时不能参加。活动属于轻互动，不消耗照料次数，不改变饱食、清洁、健康或亲密度。深色主题会点亮亭下暖灯；系统减少动态时停止晃动与水花，仍可停留和结束活动。</p><p>清醒的伙伴也可直接拖到水池或小亭，落点会高亮并显示松开提示；松开后绑定拖动的那一位开始戏水或休息，不依赖当前选中伙伴。卧室伙伴可直接拖到院子景观。雨雪或大风时水池不可用，小亭按天气提供避雨；神秘蛋暂不能参加。拖到普通草地仍是摆放，Esc可取消。戏水或小亭休息中的伙伴也可直接拖到院子空地，松开立即结束本轮活动，在新位置继续漫步；双宠活动会一起结束，另一位各自活动。拖动时暂缓计时，Esc、失焦或无效落点会回到原活动继续。</p><h3>自由串门与随机生活</h3><p>清醒健康的伙伴默认会按各自节奏随机选择串门、去水池戏水、去小亭休息或回窝小睡；玩好或歇好后离开活动区继续自由逛游，不会自动切换你查看的房间或选中伙伴。伙伴资料的“自由串门”中可暂停、调整活跃程度、关闭自动小睡也可控制是否允许自行戏水、亭下小憩，或招呼一位伙伴随机活动。宠物菜单的“暂留这里”可单独固定它所在的区域，“自由串门”可恢复。拖动、照料和手动进出后会暂留约两分钟；伙伴还会与同页可见的清醒伙伴互相追逐、结伴逛游、一起戏水或亭下小憩，结束后各自继续活动。可开关“结伴互动”，或点“招呼两位伙伴”立即邀请；操作其中一位会结束这轮互动。手动睡眠必须叫醒，自动小睡才会自然醒来。戏水约8秒、亭下小憩约12秒，不增加照料或亲密度，点击活动区可提前结束；普通状态刷新不会打断活动。雨雪、大风、照料、拖动和弹窗优先；离开页面后不继续活动。偏好只在当前浏览器记住。</p><h3>三处景观共同活动</h3><p>水池、小亭和左侧长凳各有3个位置，伙伴可以独立加入、计时和离开。拖到景观或在宠物菜单选择戏水、小憩、长凳；景观显示人数，满员时先拖出一位再加入。小亭休息与避雨共用3个位置，雨雪时水池和露天长凳暂停使用。拖到院子即可结束该伙伴的活动，取消拖动会续上剩余时间；其他独立活动伙伴继续玩耍。双宠活动仍保持共同结束规则。</p><h3>院子与卧室集合</h3><p>院子和卧室工具栏均可点击“集合”，召集当前小屋全部分页中清醒的养成与经典伙伴到该区域，不需要逐只选中。睡眠、孵化、正在照料或移动途中的伙伴保持原状；戏水和小亭休息中的清醒伙伴结束活动后参与。卧室集合保持清醒，不自动睡觉。集合后短暂停留，再按原漫步设置继续；位置在当前浏览器记住。雨天和就寝时手动集合优先，之后仍沿用手动安排约两分钟的暂留规则。</p><h3>自定义作息</h3><p>在伙伴资料的“作息时间”开启每天定时回窝，设置就寝和起床时间并保存，按当前设备本地时间执行，可跨午夜。原生与五位经典伙伴到点回各自的窝，神秘蛋回窝继续孵化。睡眠时段暂停自由串门与结伴活动，即使暂停自由串门也能按时就寝；不切换正在查看的区域。正在照料、拖动或打开菜单的伙伴稍后安排，手动操作后暂缓约两分钟。到起床时间或关闭作息时，只叫醒由作息安排睡下的伙伴，原先手动睡眠仍需手动叫醒。设置和睡眠归属只在当前账号与小屋的浏览器缓存保存；关闭网页期间不播放动画，重新进入会按当前时间补算。</p><h3>院子拖入卧室与回窝</h3><p>院子伙伴可直接拖进打开的卧室；卧室收起时，拖到小屋、卧室标签或院子左边缘稍停即可展开。拖到地面保持清醒，拖到紫色标记的自己的小窝会自动睡觉；别人的窝不能放置。卧室内清醒伙伴拖到自己的窝也会入睡，神秘蛋仅回窝安置孵化。拖到小屋直接松开也可进屋。</p><h3>卧室拖动与外出</h3><p>清醒的伙伴可在卧室按住拖动，松开放到地面；睡着的伙伴不可拖动，仍可点击菜单叫醒。电脑半屏时可直接拖到右侧院子草地；也可拖到“回院子”门口松开。全屏或手机可在房间右边缘稍停，院子会临时展开，移到草地松开即可外出。拖到无效区域、按 Esc 或窗口失焦会取消，原位置保留。位置只在当前浏览器记住，不消耗照料次数。</p><h3>卧室也能闲逛</h3><p>点击宠物“进屋”，清醒健康的伙伴会在卧室地面闲逛；叫醒后也会继续活动。点击“回窝”会回自己的床位睡觉，孵化和生病的伙伴默认留在床边，也可在清醒时手动安置。卧室右上角可单独开始或暂停漫步，开关与院子分别记录；系统减少动态时默认暂停。打开宠物菜单、照料和房间移动时会暂停对应伙伴，结束后恢复原位置或睡眠状态。</p><h3>房间展开方式</h3><p>点击小房子“进屋”或选择卧室或照料室，房间会从左侧滑出。电脑默认半屏，右上角可展开全部、恢复半屏或收起，院子和宠物位置不会被挤动；手机上会适配为较宽的侧边房间。切换观察房间不会搬动宠物。</p><h3>伙伴资料与互动菜单</h3><p>按住“伙伴资料”按钮可拖动位置，单击按钮展开或收起。按钮位置与资料展开状态保存在当前账号和小屋的浏览器缓存中；资料框跟随按钮显示，不能单独拖动。聚焦按钮后可用方向键移动、Shift 加速，Home 或资料框顶部恢复按钮回到默认位置，Esc 可取消拖动。资料首先展示全部宠物状态，养成伙伴按最近领养在前排列，经典伙伴随后展示。养成伙伴以紧凑柱条显示饱食、清洁、健康、心情，同时显示阶段、房间、睡眠或生病、亲密；神秘蛋显示孵化倒计时，经典伙伴只显示位置和清醒/睡眠，不伪造养成数值。缺少数值时显示“—”，缓存状态会明确标注。平均亲密、房间分布和成长分布可展开“小屋汇总”查看；查看列表不会切换正在照料或主页陪伴的宠物。点击院子里的宠物，可进行单宠照料或查看成长详情。菜单会避开资料，空间不足时临时收起资料，关闭菜单后恢复，不覆盖你保存的展开偏好。</p><h3>五位经典常驻伙伴</h3><p>桌面上的小马、小猫、小恐龙、小狗和变形金刚一起住进了院子，形象与桌面共用，大小也保持接近。可按住拖动、用方向键摆放，点击后选择逗逗或招呼，P 逗玩、G 招呼。位置保存在当前账号和小屋的本机浏览器中。点击经典伙伴可逗玩和招呼，经典形象也会展示在全体资料汇总中。五位经典伙伴不占领养名额，也不加入养成名册、成长和照料奖励；常规画布每页都会带上五位经典伙伴，特别小的画布则统一分页。右下角花朵包含经典伙伴。</p><h3>共 {{ PET_EASTER_EGGS.length + PET_COMPANION_EASTER_EGGS.length }} 个小彩蛋</h3><p>院子里有 {{ PET_EASTER_EGGS.length }} 个，主页与侧栏的伙伴操作里还有 {{ PET_COMPANION_EASTER_EGGS.length }} 个。</p><h3>院子里的彩蛋</h3><ol class="pet-easter-list"><li v-for="egg in PET_EASTER_EGGS" :key="egg.id"><strong>{{ egg.title }}</strong><p>{{ egg.description }}</p></li></ol><h3>陪伴时的小彩蛋</h3><ol class="pet-easter-list"><li v-for="egg in PET_COMPANION_EASTER_EGGS" :key="egg.id"><strong>{{ egg.title }}</strong><p>{{ egg.description }}</p></li></ol><p>彩蛋只改变台词与视觉装饰，不改变成长、亲密度、照料冷却或存档。系统减少动态时，院子装饰静态展示，照料回响不播放。</p></div><PetFeedbackToast v-if="helpOpen" v-bind="feedbackProps" @retry="retryFeedback" @dismiss="dismissFeedback" /></dialog>
    <dialog ref="historyDialogRef" id="pet-history-dialog" class="pet-dialog history-dialog" aria-labelledby="pet-history-title" @cancel.prevent="closeHistory" @click="event => backdropClick(event,'history')"><header class="pet-dialog-header"><h2 id="pet-history-title">成长纪念与照料</h2><button class="pet-icon-button" type="button" aria-label="关闭成长记录" @click="closeHistory"><X :size="18" aria-hidden="true" /></button></header><div v-if="historyOpen" class="pet-history-body"><p v-if="snapshot?.latestCare" class="recent-care">{{ snapshot.latestCare.message }} <time :datetime="snapshot.latestCare.at">{{ dateLabel(snapshot.latestCare.at) }}</time></p><div class="pet-history-tabs" role="group" aria-label="记录分类"><button type="button" :aria-pressed="historyCategory === 'growth'" @click="chooseHistory('growth')">成长纪念</button><button type="button" :aria-pressed="historyCategory === 'care'" @click="chooseHistory('care')">照料记录</button></div><ol ref="historyListRef" class="pet-history"><li v-for="event in historyItems" :key="event.id"><time :datetime="event.at">{{ dateLabel(event.at) }}</time><p>{{ event.message }}</p></li></ol><p v-if="historyLoading" role="status">正在读取记录…</p><p v-else-if="!historyItems.length && !historyError">暂无记录</p><button v-if="historyCursor" type="button" class="pet-history-more" :disabled="historyLoading" @click="loadHistory(false)">查看更多</button></div><PetFeedbackToast v-if="historyOpen" v-bind="feedbackProps" @retry="retryFeedback" @dismiss="dismissFeedback" /></dialog>

  </section>
</template>

<style scoped>
.pet-room{position:relative;--pet-bg:#f8f5f0;--pet-panel:#fffdf9;--pet-soft:#f0eaf6;--pet-ink:#44384f;--pet-muted:#736978;--pet-line:#e3dbd5;--pet-accent:#8b68a8;--pet-green:#58785f;--pet-warn:#965c30;--pet-track:#eae4dd;--pet-wall:#eee7dc;--pet-floor:#d9c5aa;--pet-floor-line:#cbb696;--pet-room-outline:#af9682;--pet-room-shadow:#9b7d6125;--pet-rug:#d8bfd2;--pet-rug-edge:#b399b2;min-height:0;flex:1;width:100%;height:100%;overflow:auto;overscroll-behavior:contain;background:var(--pet-bg);color:var(--pet-ink);padding:20px 24px calc(20px + env(safe-area-inset-bottom));}
.pet-room.is-dark{--pet-bg:#181c26;--pet-panel:#222735;--pet-soft:#343047;--pet-ink:#ece5ef;--pet-muted:#beb5c5;--pet-line:#3b3d4b;--pet-accent:#b79acd;--pet-green:#95b29b;--pet-warn:#e4b079;--pet-track:#34394a;--pet-wall:#333644;--pet-floor:#574d4c;--pet-floor-line:#4c4446;--pet-room-outline:#7e6f78;--pet-room-shadow:#0003;--pet-rug:#66546a;--pet-rug-edge:#87718b;}
.pet-room-header{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:1520px;margin:0 auto 16px}.room-heading{display:flex;gap:10px;align-items:center;min-width:0}.room-heading>svg{flex-shrink:0;color:var(--pet-accent)}.room-heading h1{font-size:21px;line-height:1.4;font-weight:700;margin:0}.room-heading p{margin:3px 0 0;font-size:12px;color:var(--pet-muted)}.room-header-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}.sync-label{display:flex;align-items:center;gap:4px;color:var(--pet-green);font-size:11px;margin-right:5px}.sync-label.offline{color:var(--pet-muted)}.sync-label.has-pending,.pet-notice.needs-retry{color:var(--pet-warn)}
.pet-icon-button{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;flex-shrink:0;border:0;background:transparent;border-radius:9px;cursor:pointer;color:var(--pet-muted);touch-action:manipulation}.pet-icon-button:hover:not(:disabled){background:var(--pet-soft);color:var(--pet-ink)}button:disabled{cursor:default;opacity:.5}button:focus-visible,input:focus-visible{outline:2px solid var(--pet-accent);outline-offset:3px}
.pet-room-grid{max-width:1520px;margin:0 auto;display:flex;flex-direction:column;gap:18px;align-items:stretch}.pet-main,.pet-side{min-width:0}.pet-main{width:100%}.pet-side{display:flex;flex-wrap:wrap;gap:12px}.pet-side>.pet-panel{flex:1 1 280px;min-width:0}.pet-side>.history-panel{flex-basis:100%}.pet-identity{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;min-height:44px}.pet-name{display:flex;align-items:center;gap:3px;min-width:0}.pet-name h2{margin:0;font-size:20px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pet-meta{display:flex;align-items:center;gap:8px;min-width:0;max-width:100%;margin-left:auto}.pet-meta .pet-tags{flex:1 1 auto;min-width:0}.pet-tags{display:flex;flex-shrink:0;max-width:100%;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;font-size:11px;color:var(--pet-muted)}.pet-tags span{padding:4px 8px;border:1px solid var(--pet-line);border-radius:6px;background:var(--pet-panel)}.pet-tags .sick-tag{color:var(--pet-warn);border-color:var(--pet-warn)}.pet-name-form{display:flex;min-width:0;align-items:center}.pet-name-form input{width:130px;min-width:0;background:var(--pet-panel);border:1px solid var(--pet-line);border-radius:8px;padding:10px 8px;color:var(--pet-ink);font-size:16px}.pet-name-form .pet-icon-button{width:44px;min-width:44px}
.pet-inline-retry{display:inline-flex;align-items:center;min-height:44px;margin-left:8px;padding:4px 8px;border:1px solid var(--pet-line);border-radius:7px;background:var(--pet-soft);color:var(--pet-ink);font-size:12px;cursor:pointer;touch-action:manipulation}.pet-notice{font-size:12px;line-height:1.65;color:var(--pet-muted);margin:10px 0 14px;min-height:20px}.pet-panel{padding:16px;border:1px solid var(--pet-line);border-radius:12px;background:var(--pet-panel)}.pet-panel h3{display:flex;align-items:center;gap:6px;margin:0 0 14px;font-size:14px;font-weight:600}.pet-panel h3>span{margin-left:auto;font-size:14px;font-variant-numeric:tabular-nums}.pet-panel h3 small{font-size:10px;color:var(--pet-muted);font-weight:400}.pet-panel p{font-size:12px;line-height:1.7;color:var(--pet-muted);margin:10px 0 0}.pet-mobile-stats{display:none}
.growth-steps{display:flex;justify-content:space-between;list-style:none;padding:0;margin:0 0 17px}.growth-steps li{position:relative;flex:1;display:flex;align-items:center;flex-direction:column;gap:7px;font-size:10px;color:var(--pet-muted)}.growth-steps li::after{content:'';position:absolute;height:2px;background:var(--pet-track);width:calc(100% - 10px);top:4px;left:calc(50% + 5px)}.growth-steps li:last-child::after{display:none}.growth-steps i{width:10px;height:10px;border:2px solid var(--pet-line);background:var(--pet-panel);border-radius:50%;z-index:1}.growth-steps .reached i{border-color:var(--pet-accent);background:var(--pet-accent)}.growth-steps .current{color:var(--pet-ink);font-weight:600}.growth-steps .current i{box-shadow:0 0 0 3px var(--pet-soft)}.next-growth{display:flex;justify-content:space-between;font-size:12px;margin-bottom:7px}.next-growth strong{font-weight:500}.next-growth>span{color:var(--pet-muted)}
.pet-room progress,.pet-menu-actions progress{display:block;width:100%;height:7px;appearance:none;border:0;border-radius:4px;overflow:hidden;background:var(--pet-track);color:var(--pet-accent)}.pet-room progress::-webkit-progress-bar,.pet-menu-actions progress::-webkit-progress-bar{background:var(--pet-track)}.pet-room progress::-webkit-progress-value,.pet-menu-actions progress::-webkit-progress-value{background:var(--pet-accent);border-radius:4px}.pet-room progress::-moz-progress-bar,.pet-menu-actions progress::-moz-progress-bar{background:var(--pet-accent);border-radius:4px}.affinity-rewards{display:flex;flex-direction:row;flex-wrap:wrap;gap:7px 14px;margin-top:12px;font-size:11px;color:var(--pet-muted)}.affinity-rewards .unlocked{color:var(--pet-green)}.history-toggle{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:44px;padding:0;border:0;background:transparent;color:var(--pet-ink);cursor:pointer;font-size:14px;font-weight:600}.history-toggle>span{display:flex;align-items:center;gap:6px}.history-panel{padding-top:6px;padding-bottom:12px}.pet-history{list-style:none;padding:0;margin:4px 0 0;max-height:240px;overflow:auto}.pet-history li{border-top:1px solid var(--pet-line);padding:10px 0}.pet-history time{font-size:10px;color:var(--pet-muted)}.pet-history p{margin-top:3px}.pet-panel .last-event{margin-top:0}
.pet-message,.pet-help{max-width:1520px;margin:0 auto 12px;padding:12px;border:1px solid var(--pet-line);border-radius:9px;font-size:13px;line-height:1.7;background:var(--pet-panel)}.pet-message{display:flex;align-items:center;justify-content:space-between;gap:10px;overflow-wrap:anywhere}.pet-message.error{color:var(--pet-warn)}.pet-message button{min-height:44px;flex-shrink:0;padding:4px 10px;border:1px solid var(--pet-line);border-radius:7px;background:var(--pet-soft);color:var(--pet-ink);cursor:pointer}.pet-help p{margin:5px 0 0;font-size:12px;color:var(--pet-muted)}.pet-help strong{font-weight:600}
.pet-invite-row .adopt-panel {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  column-gap: 10px;
  padding: 0;
  text-align: left;
}
.pet-invite-row .adopt-panel h2 { font-size: 15px; margin: 0; }
.pet-invite-row .adopt-panel p { grid-column: 1; font-size: 12px; margin: 2px 0 0; }
.pet-invite-row .adopt-panel .pet-primary { grid-area: 1 / 2 / 3; padding: 6px 10px; font-size: 12px; }
@container pet-yard (max-width: 420px) {
  .pet-invite-row .adopt-panel { grid-template-columns: minmax(0, 1fr) auto; gap: 4px; }
  .pet-invite-row .adopt-panel .pet-primary { grid-area: 1 / 2; }
  .pet-invite-row .adopt-panel p { grid-column: 1 / -1; }
}
@media (max-height: 500px) and (min-width: 540px) {
  .pet-invite-row .adopt-panel { display: flex; flex-direction: column; gap: 6px; text-align: center; }
  .pet-invite-row .adopt-panel .pet-primary { padding: 4px 8px; }
}
.adopt-panel{padding:10px 0;text-align:center}.adopt-panel h2{font-size:18px;margin:0 0 8px}.adopt-panel p{font-size:13px;color:var(--pet-muted);margin:0 0 18px}.pet-primary{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;border:1px solid var(--pet-accent);border-radius:9px;background:var(--pet-accent);color:#fff;padding:10px 18px;cursor:pointer;font-size:14px;font-weight:600}.is-dark .pet-primary{color:#241d2d}.incubation-panel{padding:16px;border:1px solid var(--pet-line);background:var(--pet-panel);border-radius:12px}.incubation-panel>div{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;font-size:14px}.incubation-panel>div>span{color:var(--pet-accent);font-variant-numeric:tabular-nums}.incubation-panel small{display:block;font-size:12px;color:var(--pet-muted);margin-top:10px}.pet-loading,.pet-unavailable{display:flex;align-items:center;justify-content:center;gap:10px;min-height:300px;font-size:14px;color:var(--pet-muted)}.pet-unavailable{flex-direction:column;text-align:center}.spin{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-width:980px){.pet-room-grid{gap:14px}.pet-room{padding:16px}.pet-panel{padding:14px}}
@media(max-width:700px){.pet-room{padding:14px 12px calc(18px + env(safe-area-inset-bottom))}.pet-room-header{margin-bottom:10px;gap:6px}.room-heading h1{font-size:18px}.room-heading p{display:none}.room-header-actions{gap:0}.sync-label{margin-right:0;font-size:10px}.pet-room-grid{gap:14px}.pet-side{grid-template-columns:minmax(0,1fr);gap:10px}.pet-desktop-stats{display:none}.pet-mobile-stats{display:block;margin-bottom:16px}.history-panel{grid-column:1/-1}.pet-panel{padding:12px}.pet-panel h3{font-size:13px;gap:6px}.growth-steps li{font-size:11px}.pet-panel p{font-size:12px}.growth-steps{margin-bottom:12px}.affinity-rewards{font-size:11px;gap:8px 16px;flex-direction:row;flex-wrap:wrap}.pet-message{font-size:12px}.pet-notice{margin-bottom:12px}.pet-name h2{font-size:18px}.pet-name-form input{width:105px}}
@media(max-width:380px){.pet-side{grid-template-columns:1fr}.history-panel{grid-column:auto}.pet-room-header>.room-heading>svg{display:none}.pet-identity{flex-wrap:wrap}.pet-tags{justify-content:flex-start}.pet-name-form input{width:130px}.pet-name-form .pet-icon-button{width:44px;min-width:44px}}
@media(prefers-reduced-motion:reduce){
  .spin{animation:none}
  /* 全局极短过渡仍会画出测量前的尺寸和坐标，让院子和资料浮层直接就位。 */
  .pet-room, .pet-room :deep(*) { transition-property: none; }
}

.shared-tag{display:inline-flex;align-items:center;gap:4px;color:var(--pet-accent)}.recent-care{font-size:12px;color:var(--pet-muted);margin:0 0 12px;line-height:1.6}.recent-care time{font-size:10px;margin-left:4px}.pet-history-tabs{display:flex;gap:6px;margin:4px 0}.pet-history-tabs button,.pet-history-more{min-height:44px;min-width:44px;padding:6px 10px;border:1px solid var(--pet-line);border-radius:7px;background:var(--pet-panel);color:var(--pet-muted);font-size:12px;cursor:pointer}.pet-history-tabs button[aria-pressed=true]{background:var(--pet-soft);color:var(--pet-ink);border-color:var(--pet-accent)}
.pet-name{flex:1 1 auto;min-width:min(100%,300px);flex-wrap:nowrap;gap:4px}.pet-care-target{font-size:12px;color:var(--pet-muted);margin-right:4px}.pet-next-egg{flex-shrink:0;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:44px;padding:6px 10px;border:0;border-radius:8px;background:var(--pet-soft);color:var(--pet-accent);font-size:12px;cursor:pointer;touch-action:manipulation}.pet-collection-hint{font-size:12px;color:var(--pet-muted);margin:0 0 8px;line-height:1.6}
@media(max-width:700px){.pet-meta{width:100%;margin-left:0}.pet-side>.pet-panel{flex-basis:100%}.pet-care-target{display:none}.pet-name{gap:2px}.pet-identity{flex-wrap:wrap}.pet-tags{justify-content:flex-start}.pet-next-egg{padding:6px 8px}}
.pet-serial{font-size:12px;color:var(--pet-muted);white-space:nowrap;margin-right:4px}.daily-care{display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:12px;color:var(--pet-muted);margin-top:12px;line-height:1.6}.daily-care.cared>span:first-child{color:var(--pet-green)}.growth-conditions{list-style:none;padding:0;margin:10px 0 0;display:grid;gap:6px;font-size:12px;color:var(--pet-muted)}.growth-conditions li{display:flex;align-items:center;gap:5px}.growth-conditions li.ready{color:var(--pet-green)}.pet-panel .growth-recovery{color:var(--pet-warn)}.pet-panel .affinity-tip{font-size:12px;margin-top:10px}
@media(max-width:700px){.daily-care{display:grid;gap:3px}}

.pet-room{--yard-sky:#d9e8e3;--yard-cloud:#f6f6ed;--yard-grass:#d5dfb7;--yard-grass-mark:#b7c596;--yard-grass-edge:#b8ce9d;--yard-path:#ddd6b6;--yard-path-line:#c6c4a3;--yard-fence:#c7b796;--yard-outline:#907a65;--yard-house:#eee1c0;--yard-roof:#b88174;--yard-leaf:#90ad82;--yard-leaf-light:#b1c493;--yard-trunk:#9d866a}
.pet-room.is-dark{--yard-sky:#293e43;--yard-cloud:#526165;--yard-grass:#405a48;--yard-grass-mark:#526c50;--yard-grass-edge:#597657;--yard-path:#6b6954;--yard-path-line:#595c4b;--yard-fence:#827763;--yard-outline:#70665c;--yard-house:#a39a7e;--yard-roof:#815f60;--yard-leaf:#567663;--yard-leaf-light:#78917a;--yard-trunk:#7c7061}
.pet-menu-stats{margin:0 0 6px}.pet-menu-light{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;margin-top:4px}.pet-menu-light button,.pet-menu-retry{display:inline-flex;align-items:center;justify-content:center;gap:3px;flex:1;min-height:44px;min-width:44px;padding:4px 2px;border:1px solid var(--pet-line);border-radius:8px;background:var(--pet-soft);color:var(--pet-accent);font-size:12px;cursor:pointer;touch-action:manipulation}.pet-menu-light button:focus-visible,.pet-menu-retry:focus-visible{outline:2px solid var(--pet-accent);outline-offset:2px}.pet-menu-light button:disabled,.pet-menu-retry:disabled{opacity:.6;cursor:default}.pet-menu-egg{margin:6px 0 10px;font-size:12px;color:var(--pet-muted)}.pet-menu-feedback{font-size:12px;color:var(--pet-green);line-height:1.6;margin:9px 0 0}.pet-menu-pending{font-size:12px;color:var(--pet-warn);line-height:1.6;margin:9px 0 0}.pet-menu-retry{margin-top:6px;width:100%}
@media(max-height:500px){.pet-room{padding-top:10px}.room-heading p{display:none}.pet-room-header{margin-bottom:8px}}
.pet-dialog{position:fixed;width:min(780px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);margin:auto;padding:0;overflow:auto;border:1px solid var(--pet-line);border-radius:14px;background:var(--pet-panel);color:var(--pet-ink);box-shadow:0 12px 40px #0003;overscroll-behavior:contain}.pet-dialog:not([open]){display:none}.pet-dialog::backdrop{background:#10172455;backdrop-filter:blur(2px)}.pet-dialog :deep(.pet-roster){max-width:none;margin:0;border:0;border-radius:0}.pet-dialog-header{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:56px;padding:6px 12px;border-bottom:1px solid var(--pet-line);background:var(--pet-panel)}.pet-dialog-header h2{font-size:16px;font-weight:600;margin:0}.pet-dialog .pet-help{max-width:none;margin:0;padding:14px 16px;border:0;border-radius:0}.pet-help h3{font-size:14px;font-weight:600;margin:18px 0 8px}.pet-easter-list{list-style:decimal;margin:0;padding-left:20px;font-size:13px;line-height:1.6}.pet-easter-list li{padding:7px 0}.pet-easter-list strong{font-weight:600}.pet-history-body{padding:12px 16px}.pet-dialog .pet-history{max-height:none}.pet-loading,.pet-unavailable{position:absolute;inset:70px 20px 20px;min-height:0}.adopt-panel h2{font-size:18px}.adopt-panel p{margin-bottom:12px}.pet-placeholder .adopt-panel{padding:14px;border:1px solid var(--pet-line);border-radius:12px;background:var(--pet-panel)}.pet-roster-note{display:none}.rename-dialog{width:min(420px,calc(100vw - 24px))}.rename-dialog .pet-name-form{padding:16px;gap:4px}.rename-dialog .pet-name-form input{flex:1;width:0;min-height:44px}

/* The yard fills the remaining shell space; information never adds page height. */
.pet-room{display:flex;flex-direction:column;overflow:hidden;padding:12px;min-height:0}.pet-room-header{flex:none;margin:0 0 8px;min-height:44px}.room-heading{min-width:0}.room-heading>div{min-width:0}.room-heading .room-selected{display:block;max-width:min(460px,40vw);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:3px 0 0;font-size:12px;line-height:1.4}.pet-room-grid{display:block;position:relative;flex:1;min-height:0;margin:0;max-width:none;width:100%}.pet-main{height:100%;min-height:0;display:flex;flex-direction:column}.is-short .pet-room-header{margin-bottom:4px}
@media(max-width:700px){.pet-room{padding:8px 8px max(8px,env(safe-area-inset-bottom))}.room-heading h1{font-size:17px}.room-heading .room-selected{max-width:calc(100vw - 196px);font-size:11px}.room-heading>svg{display:none}.pet-room-header{gap:4px}.pet-info-footer .pet-next-egg{font-size:11px}.pet-info-float .pet-name h2{font-size:15px}}

.pet-pin-companion{display:inline-flex;align-items:center;justify-content:center;gap:4px;flex:none;min-height:44px;padding:5px 7px;border:1px solid var(--pet-line);border-radius:8px;background:var(--pet-panel);color:var(--pet-accent);white-space:nowrap;font-size:11px;cursor:pointer}.pet-pin-companion.pinned{background:var(--pet-soft)}.pet-pin-companion:disabled{opacity:.5;cursor:default}.pet-pin-companion:focus-visible{outline:2px solid var(--pet-accent);outline-offset:1px}.pet-info-footer .history-toggle{font-size:11px}


.overview-summary>summary{display:flex;align-items:center;gap:6px;min-height:44px;color:var(--pet-accent);font-size:12px;cursor:pointer}.overview-summary>summary::before{content:"▸"}.overview-summary[open]>summary::before{content:"▾"}.overview-summary>summary:focus-visible{outline:2px solid var(--pet-accent);outline-offset:-2px}.overview-summary-content{display:flex;flex-direction:column;gap:12px;padding:4px 0 8px}.room-overview{padding:12px;display:flex;flex-direction:column;gap:12px}.overview-totals{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:2px 0 10px;border-bottom:1px solid var(--pet-line)}.overview-totals>div{display:flex;align-items:baseline;gap:7px}.overview-totals strong{font-size:28px;line-height:1.2;color:var(--pet-accent)}.overview-totals span,.overview-totals p{font-size:12px;color:var(--pet-muted)}.overview-totals p{display:grid;gap:4px;margin:0}.overview-totals b{color:var(--pet-ink);margin-left:4px}.overview-affinity{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--pet-muted)}.overview-affinity strong{margin-left:auto;font-size:16px;color:var(--pet-accent);white-space:nowrap}.overview-affinity small{font-size:12px;font-weight:400}.overview-section h3{margin:0 0 8px;font-size:13px;font-weight:600}.overview-section h3 small{font-size:12px;font-weight:400;color:var(--pet-muted)}.overview-stages{display:flex;flex-wrap:wrap;gap:6px}.overview-stages span{border-radius:6px;padding:4px 6px;background:var(--pet-soft);font-size:12px;color:var(--pet-muted)}.overview-stages b{color:var(--pet-ink)}.overview-classics{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px}.overview-classics>div{display:flex;flex-direction:column;align-items:center;gap:5px;min-width:0}.overview-classics span{font-size:12px;text-align:center;color:var(--pet-muted);white-space:nowrap}.overview-care{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px;border-top:1px solid var(--pet-line);padding-top:7px}.overview-care button,.overview-footer button{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:44px;padding:6px 9px;border:1px solid var(--pet-line);border-radius:8px;background:var(--pet-soft);color:var(--pet-accent);font-size:12px;cursor:pointer}.overview-footer{display:flex;gap:6px;flex-wrap:wrap}.overview-note{margin:0;font-size:12px;line-height:1.65;color:var(--pet-muted)}.pet-menu-affinity{display:flex;align-items:center;gap:5px;margin:0 0 6px;font-size:12px;color:var(--pet-accent)}.pet-menu-affinity span{margin-left:auto;color:var(--pet-muted);font-size:11px}.pet-menu-details{margin-top:6px;padding-top:6px;border-top:1px solid var(--pet-line)}.pet-detail-panels .pet-panel{padding:8px;border:1px solid var(--pet-line);border-radius:8px;margin-bottom:8px}.pet-detail-panels .pet-panel h3{font-size:12px}.pet-detail-panels .growth-steps li{font-size:10px}.pet-menu-tools{display:flex;gap:4px;margin-top:4px}.pet-menu-tools button{display:inline-flex;align-items:center;justify-content:center;gap:4px;flex:1;min-height:44px;padding:4px 2px;min-width:0;border:1px solid var(--pet-line);border-radius:7px;background:var(--pet-panel);color:var(--pet-muted);font-size:12px;white-space:nowrap;cursor:pointer}.pet-menu-details summary:focus-visible,.pet-menu-tools button:focus-visible,.overview-care button:focus-visible,.overview-footer button:focus-visible{outline:2px solid var(--pet-accent);outline-offset:-2px}
</style>
