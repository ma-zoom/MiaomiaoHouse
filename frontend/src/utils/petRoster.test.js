import {describe,it,expect} from "vitest";
import {filterPetRoster,pagePetRoster,petRosterDetails,petRosterPageSize} from "./petRoster.js";
const pets=[
  {id:"a",name:"星芽",adoptionNo:21,species:"star-sprout",stage:"adult",needs:["sick","dirty"]},
  {id:"b",name:"星芽",adoptionNo:1,species:"cloud-puff",stage:"baby",needs:["hungry"]},
  {id:"c",name:"Moss",adoptionNo:3,species:"moss-turtle",stage:"egg",needs:["incubating"]},
  {id:"d",name:"焰尾",adoptionNo:4,species:"ember-fox",stage:"teen",needs:[]}
];
const ids=result=>result.map(p=>p.id);
describe("pet roster search and combined filters",()=>{
  it("sorts a copy by adoption order without modifying the source",()=>{const before=structuredClone(pets);expect(ids(filterPetRoster(pets))).toEqual(["b","c","d","a"]);expect(pets).toEqual(before);});
  it("finds duplicate names while retaining their separate identities",()=>{expect(ids(filterPetRoster(pets,{query:"星芽"}))).toEqual(["b","a"]);expect(ids(filterPetRoster(pets,{query:"星芽 21"}))).toEqual(["a"]);});
  it("normalizes spaces, Latin case and fullwidth characters",()=>{expect(ids(filterPetRoster(pets,{query:"  ＭＯＳＳ  "}))).toEqual(["c"]);expect(ids(filterPetRoster(pets,{query:"第２１位"}))).toEqual(["a"]);});
  it("combines name, species, stage and needs",()=>{expect(ids(filterPetRoster(pets,{query:"星芽",species:"cloud-puff",stage:"baby",need:"hungry"}))).toEqual(["b"]);expect(filterPetRoster(pets,{species:"cloud-puff",stage:"adult",need:"hungry"})).toEqual([]);});
  it.each([["needs-care",["b","a"]],["sick",["a"]],["hungry",["b"]],["dirty",["a"]],["incubating",["c"]],["all",["b","c","d","a"]]])("filters %s correctly including simultaneous needs",(need,result)=>{expect(ids(filterPetRoster(pets,{need}))).toEqual(result);});
  it("treats legacy unspecified species consistently with the existing sprite",()=>{expect(filterPetRoster([{id:"old",stage:"adult",name:"old"}],{species:"star-sprout"})).toHaveLength(1);});
  it("searches beyond the twenty-item API roster page",()=>{const all=Array.from({length:31},(_,i)=>({id:String(i+1),name:i===30?"最后一位":"伙伴",adoptionNo:i+1,stage:"adult",needs:[]}));expect(ids(filterPetRoster(all,{query:"最后"}))).toEqual(["31"]);expect(ids(filterPetRoster(all,{query:"第31位"}))).toEqual(["31"]);});
  it("renders all care needs with the pet's own species and stage",()=>{expect(petRosterDetails(pets[0])).toBe("不舒服 · 想洗澡 · 星芽兽 · 成年期");expect(petRosterDetails(pets[2])).toBe("孵化中 · 苔团龟 · 神秘蛋");});
});
describe("pet roster local pages",()=>{
  const all=Array.from({length:31},(_,i)=>({id:i+1}));
  it("shows twelve at a time and retains the final partial page",()=>{expect(pagePetRoster(all)).toMatchObject({page:1,pageCount:3,total:31});expect(pagePetRoster(all).items).toHaveLength(12);expect(pagePetRoster(all,3).items.map(p=>p.id)).toEqual([25,26,27,28,29,30,31]);});
  it.each([-1,0,NaN,Infinity])("clamps an invalid page %s",page=>{expect(pagePetRoster(all,page).page).toBe(1);});
  it("clamps oversized pages, empty results and invalid page sizes",()=>{expect(pagePetRoster(all,999).page).toBe(3);expect(pagePetRoster([],9)).toEqual({page:1,pageCount:1,total:0,items:[]});expect(pagePetRoster(all,1,0).items).toHaveLength(12);});
});

describe("roster width and short-screen page sizes",()=>{
  it.each([[320,800,4],[559,800,4],[560,800,6],[800,800,6],[899,800,6],[900,800,12],[1199,800,12],[1200,800,12],[390,390,2],[800,390,4],[1000,390,6],[1300,390,8]])("keeps readable rows at %sx%s",(width,height,size)=>{expect(petRosterPageSize(width,height)).toBe(size);});
});
