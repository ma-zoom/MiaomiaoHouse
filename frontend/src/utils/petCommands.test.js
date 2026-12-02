import {describe,it,expect,vi,beforeEach,afterEach} from "vitest";
import {randomUUID} from "node:crypto";
import {createPetSession} from "./petSession.js";
import {MemoryPixelPetStore} from "../../../backend/src/pixelPetStore.js";
import {createPixelPetService} from "../../../backend/src/pixelPetService.js";
import {PET_INCUBATION_MS} from "../../../shared/pixelPetRules.mjs";
const START=Date.parse("2026-10-13T02:00:00Z");
const flush=()=>new Promise(r=>setImmediate(r));
beforeEach(()=>vi.useFakeTimers({toFake:["setTimeout","clearTimeout"]}));
afterEach(()=>vi.useRealTimers());
function storage(){const items=new Map();return {items,get:(k,s)=>items.get(k+":"+s)||null,set:(k,s,v)=>items.set(k+":"+s,v),remove:(k,s)=>items.delete(k+":"+s)};}
async function fixture(){
  let clock=START;const store=new MemoryPixelPetStore(),service=createPixelPetService({store,now:()=>new Date(clock)});
  await service.adopt(1,{requestId:randomUUID()});clock+=PET_INCUBATION_MS;
  return {store,service,initial:await service.read(1),advance:ms=>clock+=ms};
}
async function setup(f,adapter=null,saved=storage()){
  const request=vi.fn(async(token,path="",options={})=>{
    if(adapter){const custom=await adapter(token,path,options);if(custom!==undefined)return custom;}
    try{return options.method?(path==="/actions"?await f.service.act(1,options.body):path==="/eggs"?await f.service.adopt(1,options.body):await f.service.rename(1,options.body)):await f.service.read(token==="second"?2:1,{petId:new URLSearchParams(path.slice(1)).get("petId")||undefined});}
    catch(e){throw Object.assign(e,{data:{code:e.code}});}
  });
  const c=createPetSession({request,storage:saved});c.configure({token:"first",userId:1,storageScope:"round2",enabled:true,roomActive:true});await c.read();
  const intent=origin=>({origin,petId:c.companion.id,context:c.state.context,version:c.packet(c.companion.id).pet.version});
  return {c,request,saved,intent};
}
describe("shared pet command coordination",()=>{
  it("serializes writes across entry points and updates the authoritative packet",async()=>{
    const f=await fixture();let finish;const r=await setup(f,async(_t,_p,o)=>{if(o.method){const result=await f.service.act(1,o.body);return new Promise(resolve=>finish=()=>resolve(result));}});
    try{const first=r.c.commands.start("care",{action:"feed"},r.intent("home"));expect(r.c.commands.state.working).toBe(true);expect((await r.c.commands.start("care",{action:"bathe"},r.intent("sidebar"))).code).toBe("busy");await flush();finish();expect((await first).ok).toBe(true);expect(r.request.mock.calls.filter(x=>x[2].method)).toHaveLength(1);expect(r.c.packet(r.c.companion.id).pet.stats.satiety).toBe(100);expect(r.c.packet(r.c.companion.id).pet.affinity).toBe(3);}finally{r.c.dispose();}
  });
  it("GET does not confirm an uncertain write and replay does not award twice",async()=>{
    const f=await fixture();let posts=0;const r=await setup(f,async(_t,_p,o)=>{if(o.method){posts++;const result=await f.service.act(1,o.body);if(posts===1)throw Object.assign(new Error("response lost"),{status:0});return result;}});
    try{expect((await r.c.commands.start("care",{action:"feed"},r.intent("sidebar"))).code).toBe("unknown");const body=JSON.parse(JSON.stringify(r.c.commands.state.pending.body));await r.c.refresh();expect(r.c.commands.state.pending.body).toEqual(body);expect(posts).toBe(1);const replay=await r.c.commands.retry("home");expect(replay).toMatchObject({ok:true,replayed:true});expect(posts).toBe(2);expect(r.c.packet(body.petId).pet.affinity).toBe(3);expect(r.c.packet(body.petId).pet.careDays).toBe(1);expect(f.store.users.get(1).events.filter(e=>e.category==="care")).toHaveLength(1);expect(r.c.commands.state.message).not.toContain("+3");expect(r.c.commands.state.pending).toBeNull();}finally{r.c.dispose();}
  });
  it("restores the original receipt after a new session and preserves the request body",async()=>{
    const f=await fixture(),saved=storage();let original;const first=await setup(f,async(_t,_p,o)=>{if(o.method){original=JSON.parse(JSON.stringify(o.body));await f.service.act(1,o.body);throw Object.assign(new Error("lost"),{status:503});}},saved);
    await first.c.commands.start("care",{action:"bathe"},first.intent("home"));first.c.dispose();
    const next=await setup(f,null,saved);try{expect(next.c.commands.state.pending.body).toEqual(original);expect((await next.c.commands.retry("room")).replayed).toBe(true);expect(next.request.mock.calls.find(x=>x[2].method)[2].body).toEqual(original);expect([...saved.items.keys()].filter(k=>k.startsWith("ma-pixel-pet-pending"))).toEqual([]);}finally{next.c.dispose();}
  });
  it("does not publish a response after the account changes and keeps its old receipt",async()=>{
    const f=await fixture();let finish;const r=await setup(f,async(_t,_p,o)=>{if(o.method){const result=await f.service.act(1,o.body);return new Promise(resolve=>finish=()=>resolve(result));}});
    try{const sending=r.c.commands.start("care",{action:"pet"},r.intent("home"));await flush();r.c.configure({token:"second",userId:2,storageScope:"other",enabled:true,roomActive:true});await r.c.read();finish();expect((await sending).code).toBe("stale");expect(r.c.state.roster).toEqual([]);expect(r.c.commands.state.result).toBeNull();expect([...r.saved.items.keys()].some(k=>k.includes("round2:user-1:personal:1:v0"))).toBe(true);}finally{r.c.dispose();}
  });
  it("rejects a receipt for a different target as unknown rather than showing success",async()=>{
    const f=await fixture();const r=await setup(f,async(_t,_p,o)=>o.method?{...f.initial,pet:{...f.initial.pet,id:randomUUID()},action:o.body.action,replayed:false,message:"wrong target"}:undefined);
    try{const result=await r.c.commands.start("care",{action:"pet"},r.intent("home"));expect(result.code).toBe("unknown");expect(r.c.commands.state.pending.body.petId).toBe(f.initial.pet.id);expect(r.c.commands.state.result).toBeNull();expect(r.c.commands.state.message).toBe("");}finally{r.c.dispose();}
  });
  it("clears a definite conflict and refreshes without creating a replacement write",async()=>{
    const f=await fixture();const r=await setup(f,async(_t,_p,o)=>{if(o.method)throw Object.assign(new Error("version changed"),{status:409,data:{code:"version_conflict"}});});
    try{expect((await r.c.commands.start("care",{action:"pet"},r.intent("room"))).code).toBe("version_conflict");expect(r.c.commands.state.pending).toBeNull();expect(r.request.mock.calls.filter(x=>x[2].method)).toHaveLength(1);expect(r.request.mock.calls.filter(x=>!x[2].method)).toHaveLength(2);expect(r.c.commands.state.message).toBe("");}finally{r.c.dispose();}
  });
  it("enforces egg, permission, full-stat and cooldown guards before submitting",async()=>{
    const f=await fixture(),r=await setup(f);try{await r.c.commands.start("care",{action:"feed"},r.intent("home"));expect((await r.c.commands.start("care",{action:"feed"},r.intent("sidebar"))).code).toBe("unavailable");const target=r.c.packet(r.c.companion.id);r.c.accept({...target,context:{...target.context,capabilities:{...target.context.capabilities,canCare:false}}});expect((await r.c.commands.start("care",{action:"pet"},r.intent("home"))).code).toBe("permission");r.c.accept({...target,pet:{...target.pet,stage:"egg"}});expect((await r.c.commands.start("care",{action:"pet"},r.intent("home"))).ok).toBe(false);expect(r.request.mock.calls.filter(x=>x[2].method)).toHaveLength(1);}finally{r.c.dispose();}
  });
  it("does not submit when the browser cannot persist a recovery receipt",async()=>{
    const f=await fixture(),r=await setup(f,null,{get:()=>null,set:()=>{},remove:()=>{}});try{expect((await r.c.commands.start("care",{action:"feed"},r.intent("home"))).code).toBe("storage");expect(r.request.mock.calls.some(x=>x[2].method)).toBe(false);expect(r.c.commands.state.pending).toBeNull();}finally{r.c.dispose();}
  });
  it("does not restore a receipt from an old membership and refuses a stale target version",async()=>{
    const f=await fixture(),r=await setup(f);try{const intent={...r.intent("sidebar"),version:0};expect((await r.c.commands.start("care",{action:"pet"},intent)).code).toBe("stale_target");const pending={kind:"care",body:{requestId:randomUUID(),scopeKey:"personal:1",membershipVersion:99,petId:f.initial.pet.id,version:f.initial.pet.version,action:"pet"}};r.saved.set("ma-pixel-pet-pending","round2:user-1:personal:1:v0",JSON.stringify(pending));r.c.commands.sync();expect(r.c.commands.state.pending).toBeNull();expect(r.request.mock.calls.some(x=>x[2].method)).toBe(false);}finally{r.c.dispose();}
  });
  it("invalidates an in-flight result after membership changes",async()=>{
    const f=await fixture();let finish;const r=await setup(f,async(_t,_p,o)=>{if(o.method){const result=await f.service.act(1,o.body);return new Promise(resolve=>finish=()=>resolve(result));}});
    try{const sending=r.c.commands.start("care",{action:"pet"},r.intent("home"));await flush();const newer=await f.service.read(1);r.c.accept({...newer,context:{...newer.context,membershipVersion:1}});finish();expect((await sending).code).toBe("stale");expect(r.c.commands.state.result).toBeNull();expect(r.c.commands.state.pending).toBeNull();expect([...r.saved.items.keys()].some(k=>k.endsWith(":v0"))).toBe(true);}finally{r.c.dispose();}
  });
});

it("shared members reuse a lost receipt while a peer's stale write receives a definite conflict",async()=>{
 const clock=START+PET_INCUBATION_MS,store=new MemoryPixelPetStore(),owner={id:1,username:"MAMA",displayName:"MAMA",role:"super_admin",status:"active",roleStatus:"active"},member={id:2,username:"member",displayName:"伙伴",role:"user",status:"active",roleStatus:"active"};
 store.setAccounts([owner,member]);const service=createPixelPetService({store,now:()=>new Date(clock)});
 await service.setSharing(owner,2,{enabled:true,expectedMembershipVersion:0});
 const empty=await service.read(owner);await service.adopt(owner,{requestId:randomUUID(),scopeKey:empty.context.scopeKey,membershipVersion:empty.context.membershipVersion,expectedCollectionVersion:0,predecessorPetId:null});
 store.users.get(1).pets[0].stage="baby";let lost=true;
 const make=async(actor)=>{
  const c=createPetSession({storage:storage(),request:async(_t,path,o)=>{try{if(o.method){const result=await service.act(actor,o.body);if(actor.id===2&&lost){lost=false;throw Object.assign(new Error("lost shared reply"),{status:503});}return result;}return await service.read(actor,{petId:new URLSearchParams(path.slice(1)).get("petId")||undefined});}catch(e){throw Object.assign(e,{data:{code:e.code}});}}});
  c.configure({token:"shared",userId:actor.id,storageScope:actor.username,enabled:true,roomActive:true});await c.read();return c;
 };
 const a=await make(owner),b=await make(member),intent=c=>({origin:"home",petId:c.companion.id,context:c.state.context,version:c.packet(c.companion.id).pet.version});
 try{expect((await b.commands.start("care",{action:"feed"},intent(b))).code).toBe("unknown");expect(b.state.context).toBeNull();expect(b.state.roster).toEqual([]);expect((await b.commands.retry("sidebar")).replayed).toBe(true);expect((await a.commands.start("care",{action:"pet"},intent(a))).code).toBe("version_conflict");expect(a.commands.state.pending).toBeNull();expect(b.commands.state.pending).toBeNull();expect(b.packet(b.companion.id).pet.affinity).toBe(3);expect(store.users.get(1).events.filter(e=>e.category==="care")).toHaveLength(1);}finally{a.dispose();b.dispose();}
});

it("can persist and submit a stable command when randomUUID is unavailable",async()=>{
 const f=await fixture(),r=await setup(f);vi.stubGlobal("crypto",undefined);
 try{const outcome=await r.c.commands.start("care",{action:"pet"},r.intent("home"));expect(outcome.ok).toBe(true);const sent=r.request.mock.calls.find(x=>x[2].method)[2].body.requestId;expect(sent).toMatch(/^[A-Za-z0-9_-]{16,80}$/);expect(r.c.commands.state.result.requestId).toBe(sent);}finally{r.c.dispose();vi.unstubAllGlobals();}
});

it("keeps the same pending receipt when a success payload has incomplete stats",async()=>{const f=await fixture(),r=await setup(f,async(_t,_p,o)=>o.method?{...f.initial,pet:{...f.initial.pet,stats:{}},action:o.body.action,replayed:false,message:"saved"}:undefined);try{expect((await r.c.commands.start("care",{action:"pet"},r.intent("home"))).code).toBe("unknown");expect(r.c.commands.state.pending).not.toBeNull();expect(r.c.commands.state.result).toBeNull();expect(r.c.commands.state.message).toBe("");}finally{r.c.dispose();}});
