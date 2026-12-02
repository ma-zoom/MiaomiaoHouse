import {describe,it,expect} from "vitest";
import {petProfileStatusRows,petProfileHatchText} from "./petProfileStatus.js";
import {CLASSIC_PETS} from "./petClassicCompanions.js";
const p=(id,n,extra={})=>({id,adoptionNo:n,name:id,stage:"adult",affinity:59,...extra});
describe("compact all-pet profile state",()=>{
 it("places the most recently adopted pet first without changing the source or selected pet",()=>{const old=p("old",1),newest=p("new",3,{stage:"egg"}),middle=p("middle",2),pets=[old,newest,middle],before=[...pets],rows=petProfileStatusRows(pets,[],{},old);expect(rows.map(p=>p.id)).toEqual(["new","middle","old"]);expect(rows.map(p=>p.latest)).toEqual([true,false,false]);expect(pets).toEqual(before);expect(old).not.toHaveProperty("latest");});
 it("deduplicates native IDs and keeps classic companions after every native",()=>{const rows=petProfileStatusRows([p("one",1),p("one",1,{name:"updated"}),p("two",2)],CLASSIC_PETS);expect(rows).toHaveLength(7);expect(rows.slice(0,2).map(p=>p.id)).toEqual(["two","one"]);expect(rows[1].name).toBe("updated");expect(rows.slice(2).map(p=>p.id)).toEqual(CLASSIC_PETS.map(p=>p.id));});
 it("uses creation time and a stable ID order if adoption sequences tie",()=>{const rows=petProfileStatusRows([p("a",2,{createdAt:"2026-10-01"}),p("b",2,{createdAt:"2026-10-02"}),p("c",2,{createdAt:"2026-10-02"})]);expect(rows.map(p=>p.id)).toEqual(["b","c","a"]);});
 it("preserves true zero values while leaving missing or invalid stats unknown",()=>{const row=petProfileStatusRows([p("one",1,{stats:{satiety:0,cleanliness:NaN,health:Infinity}})])[0];expect(row.meters.map(s=>s.value)).toEqual([0,null,null,null]);expect(petProfileStatusRows([p("none",2)])[0].meters.every(s=>s.value===null)).toBe(true);});
 it("limits displayed meters without mutating authoritative state",()=>{const source=p("one",1,{stats:{satiety:-2,cleanliness:102,health:79.6,mood:10.1}}),row=petProfileStatusRows([source])[0];expect(row.meters.map(s=>s.value)).toEqual([0,100,80,10]);expect(source.stats).toEqual({satiety:-2,cleanliness:102,health:79.6,mood:10.1});});
 it("fills only the matching selected pet from older detail packets and never invents a removed pet",()=>{const detail=p("one",1,{stats:{satiety:88,cleanliness:77,health:66,mood:55}}),rows=petProfileStatusRows([p("one",1),p("two",2)],[],{},detail);expect(rows[1].meters.map(s=>s.value)).toEqual([88,77,66,55]);expect(rows[0].meters.every(s=>s.value===null)).toBe(true);expect(petProfileStatusRows([p("two",2)],[],{},detail).map(p=>p.id)).toEqual(["two"]);});
 it("shows room zones and sleep states while classics and eggs have no fabricated care meters",()=>{const records={one:{room:"care",zone:"bathroom"},"classic-cat":{room:"bedroom",sleeping:true}},rows=petProfileStatusRows([p("one",1),p("egg",2,{stage:"egg"})],CLASSIC_PETS,records);expect(rows[0].meters).toEqual([]);expect(rows[1].location).toBe("照料室 · 洗浴区");expect(rows.find(p=>p.id==="classic-cat")).toMatchObject({classic:true,location:"卧室 · 睡眠中",meters:[]});expect(rows.find(p=>p.id==="classic-dog").location).toBe("院子 · 清醒");});
 it("uses unknown affinity rather than a made-up value",()=>{expect(petProfileStatusRows([p("one",1,{affinity:undefined})])[0].affinityValue).toBe(null);});
 it("handles egg countdown, due hatch and incomplete cached timestamps",()=>{const now=Date.parse("2026-10-27T01:00:00Z");expect(petProfileHatchText({hatchAt:new Date(now+75000).toISOString()},now)).toBe("距破壳 1分15秒");expect(petProfileHatchText({hatchAt:new Date(now).toISOString()},now)).toBe("正在准备破壳");expect(petProfileHatchText({},now)).toContain("等待同步");});
});


it('shows an autonomous visit in the compact location without changing stats',()=>{const pet={id:'room-visitor',name:'串门伙伴',stage:'adult',adoptionNo:1,stats:{satiety:70,cleanliness:80,health:100,mood:75}},rows=petProfileStatusRows([pet],[],{},null,null,{}, {[pet.id]:{from:'yard',to:'bedroom',sleeping:false}});expect(rows[0].location).toContain('串门中');expect(rows[0].meters[0].value).toBe(70);});


it('shows autonomous water play and return in the compact summary',()=>{const p={id:'splashing',stage:'adult',adoptionNo:1,stats:{mood:80}},base={activity:true,action:'splash',from:'yard',to:'yard',phase:'acting'};expect(petProfileStatusRows([p],[],{},null,null,{}, {[p.id]:base})[0].location).toBe('水池 · 戏水中');expect(petProfileStatusRows([p],[],{},null,null,{}, {[p.id]:{...base,phase:'returning'}})[0].location).toContain('返回中');});


it('shows the named social partner in the compact status',()=>{const p={id:'a',name:'甲',stage:'adult',adoptionNo:1};expect(petProfileStatusRows([p],[],{},null,null,{}, {a:{socialKind:'walk',peerName:'小马',phase:'acting'}})[0].location).toBe('和小马 · 结伴逛游中');});

it('distinguishes scheduled bedtime from an automatic short nap',()=>{const p={id:'a',stage:'adult',adoptionNo:1};expect(petProfileStatusRows([p],[],{},null,null,{}, {a:{from:'yard',to:'bedroom',bedtime:true,sleeping:true}})[0].location).toContain('定时回窝');});
