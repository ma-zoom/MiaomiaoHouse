import { createHash, randomUUID } from "node:crypto";
import { createPixelPet, settlePixelPet, applyPixelPetAction, pixelPetSummary, petError, PET_ACTIONS, pixelPetNeeds, isPixelPetAction } from "../../shared/pixelPetRules.mjs";
import { nextPixelPetSpecies } from "../../shared/pixelPetSpecies.mjs";
function fields(input, allowed) {
  if (!input || typeof input!=="object" || Array.isArray(input) || Object.keys(input).some(key=>!allowed.includes(key))) throw petError("请求内容不正确，请刷新后重试。");
}
function requestKey(input) {
  if(typeof input.requestId!=="string" || !/^[A-Za-z0-9_-]{16,80}$/.test(input.requestId)) throw petError("操作标识不正确，请刷新后重试。");
}
function petId(value) {
  if(value!==undefined && (typeof value!=="string" || !/^[a-f0-9-]{36}$/i.test(value))) throw petError("宠物编号不正确。");
  return value;
}
function nameInput(value) {
  if(typeof value!=="string") throw petError("请填写宠物名字。");
  const name=value.trim(); if(!name||[...name].length>12||/[\x00-\x1f\x7f]/.test(name)) throw petError("名字需要 1～12 个字符，不能包含控制字符。"); return name;
}
const defaultPet=state=>state.pets.find(p=>p.stage!=="adult")||state.pets.at(-1)||null;
function selected(state,id) {
  const pet=id?state.pets.find(p=>p.id===id):defaultPet(state);
  if(id&&!pet) throw petError("找不到这位小伙伴，请重新同步。",404,"pet_missing");
  state.pet=pet;return pet;
}
export function createPixelPetService({ store, now=()=>new Date(), getUsers=null, canAccessMenu=null }) {
  const time=()=>{const ms=new Date(now()).getTime();if(!Number.isFinite(ms)) throw new Error("Invalid pet clock");return ms;};
  const settledTime=state=>Math.max(time(),...state.pets.map(p=>Date.parse(p.lastSettledAt)||0));
  async function hydrate() {
    if(store.setAccounts && getUsers) {
      const users=await getUsers();
      if(Array.isArray(users)) store.setAccounts(await Promise.all(users.map(async user=>({...user,hasPetAccess:canAccessMenu?await canAccessMenu(user):user.hasPetAccess!==false}))));
    }
  }
  function addEvents(state, pet, events, actor=null) {
    let sequence=Math.max(0,...state.events.map(event=>event.sequenceId||0));
    state.events.push(...events.map(event=>({...event,id:randomUUID(),petId:pet.id,sequenceId:++sequence,
      category:event.category||"growth",actorUserId:actor?.id||null,actorDisplayName:actor?.displayName||actor?.username||null})));
  }
  function settle(state,pet,ms) {
    if(!pet) return null;
    const result=settlePixelPet(pet,ms);if(result.events.length) result.pet.version++;
    state.pets[state.pets.findIndex(p=>p.id===pet.id)]=result.pet;
    addEvents(state,result.pet,result.events);return result.pet;
  }
  function settleGrowing(state,ms) {
    for(const pet of state.pets.filter(p=>p.stage!=="adult")) settle(state,pet,ms);
  }
  function collection(state,ctx) {
    const growing=state.pets.find(p=>p.stage!=="adult");
    return {version:state.collectionVersion,total:state.pets.length,growingPetId:growing?.id||null,lastAdoptedPetId:state.pets.at(-1)?.id||null,
      canAdopt:ctx.capabilities.canAdopt&&!growing,reason:growing?"growing_pet":!ctx.capabilities.canAdopt?"owner_only":null};
  }
  function summaries(state,before=null,limit=20,withStatus=false) {
    const all=[...state.pets].reverse().filter(p=>!before||p.adoptionNo<before),items=all.slice(0,limit).map(p=>({id:p.id,name:p.name,species:p.species,stage:p.stage,adoptionNo:p.adoptionNo,createdAt:p.createdAt,sick:p.sick,affinity:p.affinity,needs:pixelPetNeeds(p),...(withStatus?{stats:{...p.stats},hatchAt:p.hatchAt}:{})}));
    return {items,nextCursor:all.length>limit?items.at(-1).adoptionNo:null};
  }
  function snapshot(state,ms,ctx,id) {
    const pet=selected(state,id),sorted=state.events.filter(e=>e.petId===pet?.id).sort((a,b)=>(b.sequenceId||0)-(a.sequenceId||0));
    return {context:ctx,collection:collection(state,ctx),pets:summaries(state),scenePets:summaries(state,null,state.pets.length,true).items,pet,summary:pixelPetSummary(pet,ms),events:sorted.filter(e=>e.category!=="care").slice(0,40),
      latestCare:sorted.find(e=>e.category==="care")||null,serverNow:new Date(ms).toISOString(),asOf:pet?.lastSettledAt||new Date(ms).toISOString()};
  }
  async function mutate(actor,kind,input) {
    fields(input,["requestId","scopeKey","membershipVersion",...(kind==="adopt"?["expectedCollectionVersion","predecessorPetId"]:kind==="rename"?["petId","version","name"]:["petId","version","action"])]);
    requestKey(input);
    if(kind==="care"&&!isPixelPetAction(input.action)) throw petError("请选择有效的照料操作。");
    if(kind!=="adopt"){if(typeof input.petId!=="string") throw petError("请选择要照料的宠物。");petId(input.petId);}
    if(kind==="adopt"&&input.predecessorPetId!==null) petId(input.predecessorPetId);
    if(input.expectedCollectionVersion!==undefined&&(!Number.isSafeInteger(input.expectedCollectionVersion)||input.expectedCollectionVersion<0)) throw petError("小屋版本不正确。");
    const legacy=typeof actor==="number";
    if(!legacy&&(typeof input.scopeKey!=="string"||!Number.isSafeInteger(input.membershipVersion)||input.membershipVersion<0)) throw petError("请先重新同步小屋，再进行操作。",409,"context_changed");
    const name=kind==="rename"?nameInput(input.name):null;
    await hydrate();
    return store.withContext(actor,(state,ctx)=>{
      const ms=settledTime(state);
      if((kind==="adopt"&&!ctx.capabilities.canAdopt)||(kind==="rename"&&!ctx.capabilities.canRename)) throw petError("共同宠物的领取和改名由 MAMA 负责。",403,"operation_forbidden");
      const operator=typeof actor==="object"?{...actor,id:ctx.actorUserId}:{id:ctx.actorUserId,displayName:`用户${ctx.actorUserId}`};
      const base=[kind,input.petId||null,input.version??null,input.action||null,name];
      const oldBase=[...base,ctx.actorUserId,ctx.scopeKey,ctx.membershipVersion];
      const fingerprint=createHash("sha256").update(JSON.stringify(kind==="adopt"&&input.expectedCollectionVersion!==undefined?[...oldBase,input.expectedCollectionVersion,input.predecessorPetId??null]:oldBase)).digest("hex");
      const receipt=state.receipts.find(item=>item.id===input.requestId);
      if(receipt) {
        const oldFingerprint=createHash("sha256").update(JSON.stringify(base)).digest("hex");
        const ownsReceipt=(receipt.actorUserId??ctx.ownerUserId)===ctx.actorUserId;
        if(!ownsReceipt || (receipt.fingerprint!==fingerprint && !(receipt.actorUserId===undefined&&ctx.actorUserId===ctx.ownerUserId&&ctx.membershipVersion===0&&receipt.fingerprint===oldFingerprint))) throw petError("此操作标识已经用于另一项操作。",409,"request_conflict");
        const target=receipt.createdPetId||receipt.targetPetId||input.petId||state.firstPetId;
        settleGrowing(state,ms);settle(state,selected(state,target),ms);
        return {...snapshot(state,ms,ctx,target),message:receipt.message,action:receipt.action,reward:receipt.reward||null,replayed:true};
      }
      let message;let action=kind;let target;let reward=null;
      if(kind==="adopt") {
        settleGrowing(state,ms);
        if(state.pets.some(p=>p.stage!=="adult")) throw petError("小屋里还有正在成长的小伙伴，成年后再领取下一颗蛋吧。",409,"growing_pet_exists");
        // Old clients may claim their first egg, but cannot accidentally claim later eggs.
        if((state.pets.length&&input.expectedCollectionVersion===undefined)||(input.expectedCollectionVersion!==undefined&&(input.expectedCollectionVersion!==state.collectionVersion||(input.predecessorPetId??null)!==(state.pets.at(-1)?.id||null)))) throw petError("小屋的宠物列表已更新，请同步后再领取。",409,"collection_conflict");
        target=createPixelPet(randomUUID(),ms,nextPixelPetSpecies(state.pets));target.adoptionNo=(state.pets.at(-1)?.adoptionNo||0)+1;
        state.pets.push(target);state.collectionVersion++;state.firstPetId ||= target.id;
        addEvents(state,target,[{type:"adopted",at:new Date(ms).toISOString(),message:"领到一颗神秘蛋，孵化开始啦。"}],operator);
        message="孵化开始啦，约 10 分钟后就能见到小伙伴。";
      } else {
        target=selected(state,input.petId);
        if(!target) throw petError("找不到这位小伙伴，请重新同步。",404,"pet_missing");
        if(!Number.isSafeInteger(input.version)||input.version!==target.version) throw petError("其他人已经更新了宠物状态，请同步后再照料。",409,"version_conflict");
        const version=target.version;target=settle(state,target,ms);
        if(kind==="rename") {
          target.name=name;message=`以后就叫${name}啦。`;
          addEvents(state,target,[{type:"renamed",category:"care",action:"rename",at:new Date(ms).toISOString(),message:`${operator.displayName||operator.username}把小伙伴命名为${name}。`}],operator);
        } else {
          action=input.action;const result=applyPixelPetAction(target,action,ms);message=result.message;reward=result.reward;
          addEvents(state,target,[{type:"care",category:"care",action,at:new Date(ms).toISOString(),message:`${operator.displayName||operator.username}完成了${PET_ACTIONS[action].label}。`}],operator);
          target=settle(state,target,ms);
        }
        target.version=version+1;
      }
      state.receipts.push({id:input.requestId,fingerprint,actorUserId:ctx.actorUserId,scopeKey:ctx.scopeKey,membershipVersion:ctx.membershipVersion,targetPetId:target.id,
        ...(kind==="adopt"?{createdPetId:target.id,collectionVersion:state.collectionVersion}:{}),message,action,reward,at:new Date(ms).toISOString()});
      return {...snapshot(state,ms,ctx,target.id),message,action,reward,replayed:false};
    },{requestId:input.requestId,...(input.petId?{petId:input.petId}:{}),...(!legacy?{scopeKey:input.scopeKey,membershipVersion:input.membershipVersion}:{})});
  }
  return {
    async read(actor,query={}) {
      petId(query.petId);await hydrate();return store.withContext(actor,(state,ctx)=>{const ms=settledTime(state);for(const pet of [...state.pets])settle(state,pet,ms);const pet=selected(state,query.petId);return snapshot(state,ms,ctx,pet?.id);},{...(query.petId?{petId:query.petId}:{})});
    },
    async listPets(actor,query={}) {
      const limit=Number(query.limit||20),before=query.before?Number(query.before):null;
      if(!Number.isSafeInteger(limit)||limit<1||limit>40||(before!==null&&(!Number.isSafeInteger(before)||before<1))) throw petError("宠物列表参数不正确。");
      await hydrate();return store.withContext(actor,(state,ctx)=>{settleGrowing(state,settledTime(state));return {...summaries(state,before,limit),collection:collection(state,ctx),context:ctx};},query.scopeKey?{scopeKey:query.scopeKey,membershipVersion:Number(query.membershipVersion)}:{});
    },
    adopt:(actor,input)=>mutate(actor,"adopt",input),act:(actor,input)=>mutate(actor,"care",input),rename:(actor,input)=>mutate(actor,"rename",input),
    async history(actor,query={}) {
      petId(query.petId);const category=query.category||"growth",limit=Number(query.limit||20),before=query.before?Number(query.before):null;
      if(!["growth","care"].includes(category)||!Number.isSafeInteger(limit)||limit<1||limit>40||(before!==null&&(!Number.isSafeInteger(before)||before<1))) throw petError("记录查询参数不正确。");
      await hydrate();return store.withContext(actor,(state,ctx,history)=>({...history,petId:selected(state,query.petId)?.id||null,context:ctx}),{
        ...(query.petId?{petId:query.petId}:{}),...(query.scopeKey?{scopeKey:query.scopeKey,membershipVersion:Number(query.membershipVersion)}:{}),history:{category,limit,before}});
    },
    async listSharing(actor) { await hydrate();return {items:await store.listSharing(actor)}; },
    async setSharing(actor,targetId,input) {
      fields(input,["enabled","expectedMembershipVersion"]);
      if(typeof input.enabled!=="boolean"||!Number.isSafeInteger(input.expectedMembershipVersion)||input.expectedMembershipVersion<0) throw petError("共享配置参数不正确。");
      await hydrate();return {item:await store.setSharedMember(actor,targetId,input)};
    }
  };
}
