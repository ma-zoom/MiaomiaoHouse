import {PET_STAGES} from "../../../shared/pixelPetRules.mjs";
import {getPixelPetSpecies} from "../../../shared/pixelPetSpecies.mjs";
import {petDisplayName,petNeedKinds,PET_NEED_LABELS} from "./petRoomUi.js";
export const PET_ROSTER_PAGE_SIZE=12;
export function petRosterPageSize(width,height=Infinity){
  const columns=width<560?1:width<900?2:width<1200?3:4;
  return height<500?columns*2:columns===1?4:columns===2?6:12;
}
export const PET_ROSTER_NEEDS=Object.freeze([
  {key:"all",label:"全部需求"},{key:"needs-care",label:"待照料"},
  {key:"sick",label:"不舒服"},{key:"hungry",label:"想吃饭"},
  {key:"dirty",label:"想洗澡"},{key:"incubating",label:"孵化中"}
]);
const normalize=value=>String(value||"").normalize("NFKC").trim().toLocaleLowerCase("zh-CN");
export function filterPetRoster(pets,{query="",species="all",stage="all",need="all"}={}){
  const terms=normalize(query).split(/\s+/).filter(Boolean);
  return pets.filter(pet=>{
    const type=getPixelPetSpecies(pet.species),needs=petNeedKinds(pet);
    if(species!=="all"&&type.id!==species)return false;
    if(stage!=="all"&&pet.stage!==stage)return false;
    if(need==="needs-care"&&!needs.some(kind=>kind!=="incubating"))return false;
    if(need!=="all"&&need!=="needs-care"&&!needs.includes(need))return false;
    const name=normalize(petDisplayName(pet));return terms.every(term=>name.includes(term));
  }).sort((a,b)=>(a.adoptionNo||0)-(b.adoptionNo||0));
}
export function pagePetRoster(pets,page=1,size=PET_ROSTER_PAGE_SIZE){
  size=Number.isSafeInteger(size)&&size>0?size:PET_ROSTER_PAGE_SIZE;
  const pageCount=Math.max(1,Math.ceil(pets.length/size));
  page=Math.min(pageCount,Math.max(1,Number.isSafeInteger(page)?page:1));
  return {page,pageCount,total:pets.length,items:pets.slice((page-1)*size,page*size)};
}
export function petRosterDetails(pet){
  const type=getPixelPetSpecies(pet.species),stage=PET_STAGES.find(item=>item.key===pet.stage)?.label||"小伙伴";
  const needs=petNeedKinds(pet).map(kind=>PET_NEED_LABELS[kind]);
  return [...needs,type.label,stage].join(" · ");
}
