import {reactive,computed} from "vue";
import {createPetCommands} from "./petCommands.js";
import {getScopedStorageItem,setScopedStorageItem} from "./userStorage.js";
const UUID=/^[a-f0-9-]{36}$/i;
const contextKey=ctx=>ctx?ctx.scopeKey+":v"+ctx.membershipVersion:"";
const abortError=()=>Object.assign(new Error("读取已取消"),{name:"AbortError"});
const unavailable=()=>Object.assign(new Error("当前无法读取宠物小屋。"),{status:403});
export function createPetSession({request,storage={get:getScopedStorageItem,set:setScopedStorageItem},now=()=>Date.now(),setTimer=setTimeout,clearTimer=clearTimeout}={}){
  if(typeof request!=="function")throw new TypeError("Pet request adapter required");
  const state=reactive({enabled:false,context:null,collection:null,roster:[],details:{},companionId:null,homeMode:"classic",sidebarMode:"classic",online:false,loading:false,error:"",sideAllowed:false,actorKey:""});
  let cfg={},generation=0,flight=null,timer=0,lastRead=-Infinity,lastStamp=-Infinity,visible=true,disposed=false,clockBase=0,clockAnchor=0;
  const companion=computed(()=>state.roster.find(p=>p.id===state.companionId)||state.roster.find(p=>p.id===state.collection?.growingPetId)||state.roster.find(p=>p.id===state.collection?.lastAdoptedPetId)||[...state.roster].sort((a,b)=>b.adoptionNo-a.adoptionNo)[0]||null);
  const readSetting=(key,scope)=>{try{return storage.get(key,scope);}catch{return null;}};
  const writeSetting=(key,scope,value)=>{try{storage.set(key,scope,value);return storage.get(key,scope)===value;}catch{return false;}};
  const pinScope=()=>state.actorKey+":"+(state.context?.scopeKey||"unconfirmed");
  function stop(){if(timer){clearTimer(timer);timer=0;}}
  function clearData(){state.context=null;state.collection=null;state.roster=[];state.details={};state.companionId=null;state.online=false;state.error="";lastStamp=-Infinity;lastRead=-Infinity;}
  function reset(){commands.reset();generation++;stop();flight?.controller.abort();flight=null;state.loading=false;clearData();}
  function wanted(){return state.enabled&&visible&&!commands.state.working&&!cfg.roomActive&&((cfg.homeVisible&&state.homeMode==="house")||(cfg.sidebarVisible&&(state.sidebarMode==="house"||cfg.sidebarForced)));}
  function replan(){stop();if(disposed||!wanted())return;const interval=cfg.homeVisible&&state.homeMode==="house"?30000:60000;timer=setTimer(async()=>{timer=0;try{await refresh();}catch{}finally{replan();}},Math.max(250,interval-(now()-lastRead)));}
  function configure(next){
    if(disposed)return;const actor=String(next.storageScope||"anonymous")+":user-"+Number(next.userId),enabled=!!next.enabled&&Number.isSafeInteger(Number(next.userId))&&Number(next.userId)>0&&!!next.token;
    const changed=state.actorKey!==actor,tokenChanged=cfg.token!==next.token,permissionLost=state.enabled&&!enabled;
    if(changed||tokenChanged||permissionLost)reset();cfg={...next,userId:Number(next.userId)};state.actorKey=actor;state.enabled=enabled;state.sideAllowed=!!next.sideAllowed;
    if(changed){state.homeMode=readSetting("ma-pet-home-mode",actor)==="house"?"house":"classic";state.sidebarMode=readSetting("ma-pet-sidebar-mode",actor)==="house"?"house":"classic";}
    if(!enabled)clearData();replan();
  }
  function valid(data){const c=data?.context;return c&&Number(c.actorUserId)===cfg.userId&&typeof c.scopeKey==="string"&&Number.isSafeInteger(c.membershipVersion)&&c.membershipVersion>=0&&c.capabilities&&Array.isArray(data.scenePets)&&data.scenePets.every(p=>typeof p.id==="string"&&UUID.test(p.id))&&Number.isSafeInteger(data.collection?.version)&&Number.isSafeInteger(data.collection?.total)&&Array.isArray(data.events)&&Array.isArray(data.pets?.items)&&Number.isFinite(Date.parse(data.serverNow))&&(!data.pet||(UUID.test(data.pet.id)&&Number.isSafeInteger(data.pet.version)&&data.pet.stats&&["satiety","cleanliness","health","mood"].every(k=>Number.isFinite(data.pet.stats[k]))&&["egg","baby","child","teen","adult"].includes(data.pet.stage)&&data.summary));}
  function accept(data,{online=true}={}){
    if(disposed||!state.enabled||!valid(data))return false;const stamp=Date.parse(data.serverNow),sameScope=state.context?.scopeKey===data.context.scopeKey;
    if(sameScope&&data.context.membershipVersion<state.context.membershipVersion)return false;
    if(stamp<lastStamp)return false;
    const prior=state.details[data.pet?.id];if(contextKey(state.context)===contextKey(data.context)&&prior&&(data.pet.version<prior.pet.version||(data.pet.version===prior.pet.version&&Date.parse(data.asOf||data.serverNow)<Date.parse(prior.asOf||prior.serverNow))))return false;
    if(contextKey(state.context)!==contextKey(data.context)){state.details={};state.context=data.context;const pinned=readSetting("ma-pet-companion",pinScope());state.companionId=pinned&&UUID.test(pinned)?pinned:null;}
    state.context=data.context;state.collection=data.collection;state.roster=data.scenePets;
    if(state.companionId&&!state.roster.some(p=>p.id===state.companionId)){state.companionId=null;writeSetting("ma-pet-companion",pinScope(),"");}
    if(data.pet)state.details[data.pet.id]=data;state.online=online;state.error="";lastStamp=stamp;clockBase=stamp;clockAnchor=now();if(online)lastRead=now();commands.sync();return true;
  }
  function reject(error){state.online=false;state.error=error?.message||"宠物状态待同步";if([401,403].includes(error?.status)||state.context?.isShared){const message=state.error;clearData();state.error=message;}}
  function latest(id){const packet=state.details[id];return packet?{...packet,context:state.context,collection:state.collection,scenePets:state.roster}:null;}
  async function read(id=null,{signal}={}){
    if(disposed||!state.enabled)throw unavailable();if(signal?.aborted)throw abortError();const epoch=generation,key=id||"";if(commands.state.working){await commands.wait();if(epoch!==generation||signal?.aborted)throw abortError();return read(id,{signal});}
    if(flight){if(flight.key!==key){try{await flight.promise;}catch{}if(epoch!==generation||signal?.aborted)throw abortError();return read(id,{signal});}const value=await flight.promise;if(signal?.aborted)throw abortError();return value;}
    const rec={key,controller:new AbortController(),promise:null};flight=rec;state.loading=true;const token=cfg.token;
    rec.promise=Promise.resolve().then(()=>request(token,id?"?petId="+encodeURIComponent(id):"",{signal:rec.controller.signal})).then(data=>{
      if(epoch!==generation||disposed)throw abortError();if(!valid(data))throw unavailable();if(id&&data.pet?.id!==id)throw Object.assign(new Error("同步对象已变化，请重新打开伙伴操作。"),{status:409,data:{code:"target_mismatch"}});const accepted=accept(data);lastRead=now();if(!accepted){const cached=latest(id||data.pet?.id);if(cached)return cached;throw Object.assign(new Error("宠物状态已变化，请重新同步。"),{status:409});}return data;
    }).catch(error=>{if(epoch===generation&&!disposed&&error.name!=="AbortError"){reject(error);lastRead=now();}throw error;}).finally(()=>{if(flight===rec){flight=null;state.loading=false;replan();}});
    const data=await rec.promise;if(signal?.aborted)throw abortError();return data;
  }
  async function refresh(){let id=companion.value?.id||null;try{return await read(id);}catch(error){if(error.data?.code==="pet_missing"&&id)return read();throw error;}}
  function setMode(surface,mode){if(!["home","sidebar"].includes(surface)||!["house","classic"].includes(mode))return false;state[surface+"Mode"]=mode;const saved=writeSetting("ma-pet-"+surface+"-mode",state.actorKey,mode);replan();return saved;}
  function pin(id,expectedContext){if(commands.state.pending||commands.state.working||!state.enabled||!state.online||!UUID.test(id)||!state.roster.some(p=>p.id===id)||contextKey(expectedContext)!==contextKey(state.context))return {ok:false,saved:false};state.companionId=id;const saved=writeSetting("ma-pet-companion",pinScope(),id),homeSaved=setMode("home","house"),sideSaved=setMode("sidebar","house");return {ok:true,saved:saved&&homeSaved&&sideSaved};}
  function setVisible(value){visible=!!value;if(visible)lastRead=-Infinity;replan();}
  function dispose(){disposed=true;reset();commands.dispose();state.enabled=false;}
  const commands=createPetCommands({request:(path,options)=>request(cfg.token,path,options),current:()=>({actorKey:state.actorKey,userId:cfg.userId,enabled:state.enabled,online:state.online,loading:state.loading,context:state.context,collection:state.collection,serverNow:serverNow()}),packet:latest,accept,refresh:id=>read(id),reject,storage,onActivity:replan,setTimer,clearTimer});
  function serverNow(){return clockBase+(state.online?Math.max(0,now()-clockAnchor):0);}
  return {state,commands,packet:latest,serverNow,get companion(){return companion.value;},configure,read,refresh,accept,reject,pin,setMode,setVisible,dispose};
}
