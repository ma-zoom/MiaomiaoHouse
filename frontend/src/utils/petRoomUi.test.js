import {describe,it,expect} from "vitest";
import {petDisplayName,petAccessibleLabel,pendingActionDescription,nextPetNeedingCare,petSpeciesLines,petInteractionPart,petRoomOverview} from "./petRoomUi.js";
describe("pet room identity and pending target",()=>{
  const a={id:"a",name:"星芽",adoptionNo:1,stage:"adult",needs:["hungry"]},b={id:"b",name:"星芽",adoptionNo:2,stage:"adult",needs:[]};
  it("distinguishes duplicate names for people and accessibility",()=>{expect(petDisplayName(a)).not.toBe(petDisplayName(b));expect(petAccessibleLabel(a,true)).toContain("第1位");expect(petAccessibleLabel(a,true)).toContain("想吃饭");});
  it("describes original pending target regardless of selected pet",()=>{expect(pendingActionDescription({kind:"care",body:{petId:"a",action:"feed"}},[b,a])).toBe("为星芽（第1位）喂食");});
  it("keeps saved target metadata if no current roster is available",()=>{expect(pendingActionDescription({kind:"care",body:{petId:"a",action:"pet"},target:a},[])).toContain("第1位");});
  it("does not trust target metadata with a different ID",()=>{expect(pendingActionDescription({kind:"care",body:{petId:"a",action:"pet"},target:b},[])).not.toContain("第2位");});
  it("finds sick pets first and cycles without including eggs",()=>{const sick={...b,id:"c",needs:["sick"]},egg={...b,id:"d",needs:["incubating"]};expect(nextPetNeedingCare([a,b,sick,egg],null).id).toBe("c");expect(nextPetNeedingCare([a,b,sick,egg],"c").id).toBe("a");expect(nextPetNeedingCare([egg,b],null)).toBeNull();});
});

describe("species-aware interaction wording",()=>{
  it("includes a species or egg pattern in accessible labels",()=>{expect(petAccessibleLabel({name:'云绒',species:'cloud-puff',stage:'adult'})).toContain('云绒灵');expect(petAccessibleLabel({name:'苔团',species:'moss-turtle',stage:'egg'})).toContain('叶纹蛋');});
  it("uses each pet's own features in reactions",()=>{expect(petSpeciesLines({species:'moss-turtle'},'tail').join('')).toContain('叶壳');expect(petSpeciesLines({species:'cloud-puff'},'tail').join('')).toContain('云翼');expect(petSpeciesLines({species:'ember-fox'},'tail').join('')).toContain('焰纹');for(const id of ['moss-turtle','cloud-puff','ember-fox'])expect(petSpeciesLines({species:id},'tail').join('')).not.toContain('小星星');});
  it("has greetings, play and stroke responses with legacy fallback",()=>{for(const species of ['star-sprout','moss-turtle','cloud-puff','ember-fox',undefined])for(const kind of ['greet','play','tail','stroke','close'])expect(petSpeciesLines({species},kind).length).toBeGreaterThan(0);});
});

describe("species feature touch zones",()=>{
  it("recognizes both cloud wings and the turtle shell edges",()=>{for(const x of [.1,.9])expect(petInteractionPart({species:'cloud-puff',stage:'adult'},x,.6)).toBe('tail');for(const x of [.15,.85])expect(petInteractionPart({species:'moss-turtle',stage:'teen'},x,.6)).toBe('tail');});
  it("keeps head and belly care separate for all species",()=>{for(const species of ['star-sprout','moss-turtle','cloud-puff','ember-fox']){expect(petInteractionPart({species,stage:'adult'},.5,.4)).toBe('pet');expect(petInteractionPart({species,stage:'adult'},.5,.75)).toBe('play');expect(petInteractionPart({species,stage:'egg'},.5,.4)).toBe('knock');}});
});

describe("whole room overview",()=>{
 const guests=Array.from({length:5},(_,i)=>({id:'classic-'+i}));
 it("counts each native once, includes classics and keeps incubating eggs out of healthy and affinity counts",()=>{const a={id:'a',stage:'adult',needs:['sick','hungry','dirty'],affinity:80},b={id:'b',stage:'baby',needs:[],affinity:40},egg={id:'egg',stage:'egg',needs:['incubating'],affinity:0},r=petRoomOverview([a,b,egg,a],guests);expect(r).toMatchObject({total:8,native:3,classic:5,needy:1,sick:1,hungry:1,dirty:1,incubating:1,comfortable:1,averageAffinity:60});expect(r.stages.reduce((sum,s)=>sum+s.count,0)).toBe(3);});
 it("represents an empty native room without pretending that classics have care stats",()=>{expect(petRoomOverview([],guests)).toMatchObject({total:5,native:0,classic:5,averageAffinity:null,comfortable:0,needy:0});});
 it("ignores missing affinity and clamps corrupt out-of-range values",()=>{expect(petRoomOverview([{id:'a',stage:'adult',affinity:200},{id:'b',stage:'adult',affinity:-20},{id:'c',stage:'adult'}]).averageAffinity).toBe(50);});
});
