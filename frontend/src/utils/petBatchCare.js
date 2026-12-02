import {reactive} from "vue";
import {PET_ACTIONS} from "../../../shared/pixelPetRules.mjs";
export const PET_BATCH_ACTIONS=Object.freeze([{id:"feed",label:"一键喂食",detail:"逐只喂饱伙伴"},{id:"bathe",label:"一键清洁",detail:"逐只洗去灰尘"},{id:"treat",label:"一键健康",detail:"只治疗生病伙伴"},{id:"pet",label:"一键摸头",detail:"给伙伴温柔陪伴"}]);
export function petBatchSkipReason(pet,action,now){
 const rule=PET_ACTIONS[action];if(!rule)return "无效操作";
 if(!pet||pet.kind==="classic")return "经典伙伴无需养成照料";
 if(pet.stage==="egg")return "神秘蛋正在孵化";
 if(!pet.stats||!Number.isFinite(pet.stats[rule.stat]))return "状态尚未同步";
 if((Date.parse(pet.lastActions?.[action]||"")||0)+rule.cooldown>now)return "冷却中";
 if(action==="treat"?!pet.sick:pet.stats[rule.stat]>=95)return {feed:"已经吃饱",bathe:"已经很干净",treat:"身体健康",pet:"心情很好"}[action];
 return "";
}
const initial=()=>({active:false,action:"",total:0,completed:0,currentName:"",success:0,skipped:0,failed:0,unconfirmed:0,stopRequested:false,stopped:false,reason:"",results:[]});
export function createPetBatchCare({current,prepare,perform,afterEach=()=>{},setTimer=setTimeout,clearTimer=clearTimeout}){
 const state=reactive(initial());let epoch=0,disposed=false,waiting=null;
 function release(){if(waiting){clearTimer(waiting.timer);waiting.resolve();waiting=null;}}
 function reset(){epoch++;release();Object.assign(state,initial());}
 function stop(){if(state.active)state.stopRequested=true;}
 function pause(ms){return new Promise(resolve=>{waiting={resolve,timer:setTimer(()=>{waiting=null;resolve();},ms)};});}
 async function start(action){
  const first=current();if(disposed||state.active||!PET_ACTIONS[action]||first.blocked||!first.online||!first.canCare||!first.scope)return false;
  const targets=[...new Map(first.pets.filter(p=>p.kind!=="classic").map(p=>[p.id,p])).values()].sort((a,b)=>(a.adoptionNo||0)-(b.adoptionNo||0));if(!targets.length)return false;
  const token=++epoch,scope=first.scope,valid=()=>!disposed&&token===epoch&&current().scope===scope;
  Object.assign(state,initial(),{active:true,action,total:targets.length});
  const record=(target,status,reason="")=>{state.results.push({id:target.id,name:target.name,status,reason,...(status==="pending"?{requestId:current().pending?.body?.requestId}: {})});state.completed++;state[{success:"success",skipped:"skipped",failed:"failed",pending:"unconfirmed"}[status]]++;};
  try{
   for(const target of targets){
    if(!valid())break;
    if(state.stopRequested){state.stopped=true;state.reason="已停止后续照料";break;}
    const context=current();if(!context.online||!context.canCare||context.pending){state.stopped=true;state.reason=context.pending?"请先核对未确认的操作":"连接或权限已变化，后续照料已停止";break;}
    state.currentName=target.name;
    if(target.stage==="egg"){record(target,"skipped","神秘蛋正在孵化");continue;}
    if(!context.pets.some(p=>p.id===target.id)){record(target,"skipped","已离开当前小屋");continue;}
    const detail=await prepare(target.id);if(!valid())break;
    const fresh=current();if(!fresh.pets.some(p=>p.id===target.id)){record(target,"skipped","已离开当前小屋");continue;}
    if(!fresh.online||!fresh.canCare||fresh.pending||!detail||detail.id!==target.id){state.stopped=true;state.reason="最新状态未能确认，后续照料已停止";break;}
    const item={id:target.id,name:detail.name},reason=petBatchSkipReason(detail,action,fresh.now);
    state.currentName=item.name;if(reason){record(item,"skipped",reason);continue;}
    const result=await perform(target.id,action);if(!valid())break;
    if(result?.ok){record(item,"success");if(action==="pet")await pause(850);if(!valid())break;afterEach();}
    else if(current().pending||result?.code==="unknown"){record(item,"pending",result?.message||"保存结果待确认");state.stopped=true;state.reason="有操作待确认，请先核对；后续伙伴尚未处理";break;}
    else if(result?.code==="unavailable"){record(item,"skipped",result.message||"状态已变化");afterEach();}
    else{record(item,"failed",result?.message||"本次照料未完成");state.stopped=true;state.reason=result?.code==="cancelled"?"当前照料已取消，后续照料已停止":"本次照料未完成，后续照料已停止";afterEach();break;}
   }
  }catch(error){if(valid()){state.stopped=true;state.reason=error?.message||"状态读取失败，后续照料已停止";}}
  finally{if(token===epoch){state.active=false;if(!valid()){state.stopped=true;state.reason="小屋已变化，后续照料已停止";}if(!state.reason)state.reason=state.stopRequested?"已完成当前伙伴，后续照料已停止":"本轮照料完成";if(!valid())state.stopped=true;}}
  return true;
 }
 function resolvePending(requestId,petId,action,success){
  if(!requestId||action!==state.action)return false;
  const item=state.results.find(r=>r.status==="pending"&&r.requestId===requestId&&r.id===petId);if(!item)return false;
  item.status=success?"success":"failed";item.reason=success?"已核对保存结果":"已确认未保存";state.unconfirmed--;state[success?"success":"failed"]++;state.reason=success?"上次结果已核对，后续伙伴仍未处理":"上次操作未保存，后续伙伴仍未处理";return true;
 }
 function dispose(){disposed=true;reset();}
 return {state,start,stop,reset,resolvePending,dispose};
}
