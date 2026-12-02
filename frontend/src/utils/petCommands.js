import {reactive,computed} from "vue";
import {PET_ACTIONS,PET_STAGES} from "../../../shared/pixelPetRules.mjs";
import {pendingActionDescription} from "./petRoomUi.js";
import {getScopedStorageItem,setScopedStorageItem,removeScopedStorageItem} from "./userStorage.js";

const PENDING_KEY="ma-pixel-pet-pending";
const contextKey=c=>c?c.scopeKey+":v"+c.membershipVersion:"";
const uuid=/^[a-f0-9-]{36}$/i;
const requestIdPattern=/^[A-Za-z0-9_-]{16,80}$/;
const fail=(message,code)=>({ok:false,code,message});
const validCommand=c=>c&&["adopt","rename","care"].includes(c.kind)&&requestIdPattern.test(c.body?.requestId||"")&&typeof c.body.scopeKey==="string"&&Number.isSafeInteger(c.body.membershipVersion)&&c.body.membershipVersion>=0&&(c.kind==="adopt"?Number.isSafeInteger(c.body.expectedCollectionVersion):(uuid.test(c.body.petId||"")&&Number.isSafeInteger(c.body.version)))&&(c.kind!=="care"||!!PET_ACTIONS[c.body.action]);
export function createPetCommands({request,current,packet,accept,refresh,reject=()=>{},storage={get:getScopedStorageItem,set:setScopedStorageItem,remove:removeScopedStorageItem},newId=()=>globalThis.crypto?.randomUUID?.()||"pet-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2).padEnd(12,"0")+"-"+Math.random().toString(36).slice(2).padEnd(12,"0"),onActivity=()=>{},setTimer=setTimeout,clearTimer=clearTimeout}){
  const state=reactive({pending:null,working:false,error:"",help:"",message:"",origin:"room",result:null,resultSerial:0,dismissed:false,openPanels:{home:false,sidebar:false}});
  let scope="",generation=0,controller=null,run=null,messageTimer=0,disposed=false;
  const scopeFor=c=>c.actorKey+":"+contextKey(c.context);
  function clearMessage(){clearTimer(messageTimer);messageTimer=0;state.message="";}
  function clearFeedback(){clearMessage();state.error="";state.help="";state.dismissed=false;}
  function showError(message){clearMessage();state.error=message;state.dismissed=false;}
  function reset(){generation++;controller?.abort();controller=null;run=null;scope="";state.pending=null;state.working=false;state.result=null;clearFeedback();onActivity();}
  function sync(){
    const c=current();if(!c.enabled||!c.context)return;
    const next=scopeFor(c);if(scope!==next){reset();scope=next;}
    if(state.pending||state.working)return;
    try{const saved=JSON.parse(storage.get(PENDING_KEY,scope)||"null");if(validCommand(saved)&&contextKey(saved.body)===contextKey(c.context)){state.pending=saved;state.origin=saved.origin||"room";state.dismissed=false;}}catch{}
  }
  function clearPending({keep=false}={}){
    if(!keep&&scope){try{if(storage.remove)storage.remove(PENDING_KEY,scope);else storage.set(PENDING_KEY,scope,"");}catch{}}
    state.pending=null;
  }
  const label=computed(()=>state.pending&&contextKey(current().context)===contextKey(state.pending.body)?pendingActionDescription(state.pending,[]):"上次操作");
  const feedback=computed(()=>{
    const c=current(),pending=state.pending?(state.working?label.value+"，正在确认保存结果…":label.value+"，结果尚未确认，请核对后继续。"):"";
    const message=pending?(pending+(state.error?" "+state.error:"")):state.error||state.message;
    return {active:!!message&&!state.dismissed,message,type:state.error?"error":state.pending?"warning":"info",disabled:state.working||c.loading,actionLabel:state.pending&&!state.working?(state.pending.kind==="adopt"?"核对领取结果":"核对上次操作"):state.error&&!state.working?"重新同步":""};
  });
  function responseValid(data,command,c){
    return data?.context&&Number(data.context.actorUserId)===Number(c.userId)&&contextKey(data.context)===contextKey(command.body)&&Array.isArray(data.scenePets)&&Array.isArray(data.events)&&data.pet?.stats&&["satiety","cleanliness","health","mood"].every(k=>Number.isFinite(data.pet.stats[k]))&&PET_STAGES.some(s=>s.key===data.pet.stage)&&Number.isSafeInteger(data.pet.version)&&Number.isSafeInteger(data.collection?.version)&&Number.isSafeInteger(data.collection?.total)&&Array.isArray(data.pets?.items)&&Number.isSafeInteger(data.context.membershipVersion)&&data.summary&&Number.isFinite(Date.parse(data.serverNow))&&data.action===(command.kind==="care"?command.body.action:command.kind)&&typeof data.replayed==="boolean"&&(command.kind==="adopt"?uuid.test(data.pet.id)&&data.collection?.version>command.body.expectedCollectionVersion:data.pet.id===command.body.petId);
  }
  async function send(origin){
    if(disposed||state.working||!state.pending)return fail("已有操作正在保存或没有待核对操作。","busy");
    const command=state.pending,c=current(),epoch=generation;
    if(!c.enabled)return fail("当前没有宠物小屋访问权限。","permission");
    if(!c.context){await refresh();if(epoch!==generation||!state.pending)return fail("小屋已经变化，请重新查看。","context_changed");return send(origin);}
    if(contextKey(c.context)!==contextKey(command.body)){clearPending({keep:true});showError("小屋已变化，请先同步当前小屋。");return fail(state.error,"context_changed");}
    state.origin=origin||state.origin;state.working=true;clearFeedback();controller=new AbortController();onActivity();
    const sendScope=scope,source=state.origin;
    const task=(async()=>{
      let outcome;
      try{
        const path={adopt:"/eggs",rename:"/name",care:"/actions"}[command.kind];
        const data=await request(path,{method:command.kind==="rename"?"PATCH":"POST",body:JSON.parse(JSON.stringify(command.body)),signal:controller.signal});
        if(disposed||epoch!==generation||scope!==sendScope)return fail("原会话操作已结束。","stale");
        if(!responseValid(data,command,c))throw Object.assign(new Error("保存回执不完整，请核对上次操作。"),{status:0});
        accept(data);clearPending();state.error="";state.help="";
        state.message=data.replayed?"已核对："+pendingActionDescription(command,data.scenePets)+"，操作已保存。":data.message;
        state.result={packet:data,kind:command.kind,requestId:command.body.requestId,origin:source,replayed:data.replayed};state.resultSerial++;state.dismissed=false;
        messageTimer=setTimer(()=>{state.message="";},5000);
        outcome={ok:true,data,replayed:data.replayed};
      }catch(error){
        if(disposed||epoch!==generation||scope!==sendScope)return fail("原会话操作已结束。","stale");
        state.help=error.data?.help||"";
        const uncertain=!error.status||error.isNetworkError||error.status>=500;
        showError(uncertain?(error.message+" 刚才的操作尚未确认，可以重试核对。"):error.message);
        if(uncertain)reject(error);
        else{
          clearPending({keep:error.data?.code==="context_changed"});
          if([401,403].includes(error.status)&&error.data?.code!=="operation_forbidden")reject(error);
        }
        outcome=fail(state.error,uncertain?"unknown":error.data?.code||"rejected");
        outcome.refresh=!uncertain&&([404,409].includes(error.status)||error.data?.code==="operation_forbidden");
      }finally{
        if(epoch===generation){state.working=false;controller=null;onActivity();}
      }
      return outcome;
    })();
    run=task;const outcome=await task;if(run===task)run=null;
    if(outcome.refresh&&epoch===generation){try{await refresh(command.body.petId||null);}catch{}}
    return outcome;
  }
  async function start(kind,extra={},intent={}){
    const c=current();if(disposed||state.working||state.pending)return fail("请先核对上次操作。","busy");
    state.origin=intent.origin||"room";
    if(!c.enabled||!c.online||c.loading||!c.context)return fail("请先同步宠物状态。","unavailable");
    if(intent.context&&contextKey(intent.context)!==contextKey(c.context))return fail("小屋已经变化，请重新打开操作。","context_changed");
    const p=packet(intent.petId),pet=p?.pet;
    if(kind==="adopt"){
      if(!c.context.capabilities.canAdopt||!c.collection?.canAdopt)return fail("现在还不能领取下一颗蛋。","permission");
    }else if(!pet||pet.id!==intent.petId||!p.scenePets?.some(item=>item.id===intent.petId)||contextKey(p.context)!==contextKey(c.context)||(intent.version!==undefined&&intent.version!==pet.version)){
      showError("伙伴状态已变化，请重新同步后操作。");return fail(state.error,"stale_target");
    }else if(kind==="care"){
      const rule=PET_ACTIONS[extra.action];
      if(!rule||pet.stage==="egg"||!c.context.capabilities.canCare)return fail("当前不能照料这位伙伴。","permission");
      const cooldown=(Date.parse(pet.lastActions?.[extra.action]||"")||0)+rule.cooldown-(c.serverNow||Date.parse(p.serverNow));
      if(cooldown>0||(extra.action==="treat"?!pet.sick:pet.stats[rule.stat]>=95))return fail("请等待冷却或选择其它照料。","unavailable");
    }else if(kind==="rename"){
      if(!c.context.capabilities.canRename)return fail("当前没有改名权限。","permission");
      if(typeof extra.name!=="string"||!extra.name.trim()||[...extra.name.trim()].length>12)return fail("名字需要1～12个字符。","invalid");
    }else return fail("请选择有效操作。","invalid");
    const body={requestId:newId(),scopeKey:c.context.scopeKey,membershipVersion:c.context.membershipVersion,...(kind==="adopt"?{expectedCollectionVersion:c.collection.version,predecessorPetId:c.collection.lastAdoptedPetId}:{petId:pet.id,version:pet.version}),...(kind==="care"?{action:extra.action}:kind==="rename"?{name:extra.name.trim()}:{})};
    const command={kind,body,origin:state.origin,...(kind!=="adopt"?{target:{id:pet.id,name:pet.name,adoptionNo:pet.adoptionNo}}:{})};
    scope=scopeFor(c);
    try{const value=JSON.stringify(command);storage.set(PENDING_KEY,scope,value);if(storage.get(PENDING_KEY,scope)!==value)throw Error("storage");}
    catch{showError("浏览器暂时无法保存操作凭据，请恢复本地存储后再照料。");return fail(state.error,"storage");}
    state.pending=command;return send(state.origin);
  }
  function dispose(){disposed=true;reset();}
  return {state,get feedback(){return feedback.value;},get hasQuickPanel(){return Object.values(state.openPanels).some(Boolean);},sync,reset,start,retry:send,clearPending,clearFeedback,dismissFeedback:()=>{state.dismissed=true;},setPanel:(surface,open)=>{if(surface in state.openPanels)state.openPanels[surface]=!!open;},wait:()=>run||Promise.resolve(),dispose};
}
