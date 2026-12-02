import { PET_ACTIONS, PET_STAGES } from "../../../shared/pixelPetRules.mjs";
import { getPixelPetSpecies } from "../../../shared/pixelPetSpecies.mjs";
import {isClassicCompanion,classicCompanionLines} from "./petClassicCompanions.js";
export const PET_NEED_LABELS={sick:"不舒服",hungry:"想吃饭",dirty:"想洗澡",incubating:"孵化中"};
export function petNeedKinds(pet){
  const kinds=Array.isArray(pet?.needs)?pet.needs:pet?.stage==="egg"?["incubating"]:pet?.sick?["sick"]:[];
  return kinds.filter(kind=>Object.hasOwn(PET_NEED_LABELS,kind));
}
export function petDisplayName(pet){
  const name=typeof pet?.name==="string"&&pet.name.trim()?pet.name:"这位伙伴";
  return Number.isSafeInteger(pet?.adoptionNo)&&pet.adoptionNo>0?`${name}（第${pet.adoptionNo}位）`:name;
}
export function petAccessibleLabel(pet,selected=false){
  if(isClassicCompanion(pet))return `陪伴${pet.name}，经典常驻伙伴，可拖动、逗玩和招呼${selected?"，已选中":""}`;
  const type=getPixelPetSpecies(pet?.species),stage=PET_STAGES.find(item=>item.key===pet?.stage)?.label||"小伙伴",needs=petNeedKinds(pet).map(kind=>PET_NEED_LABELS[kind]);
  return `照料${petDisplayName(pet)}，${pet?.stage==="egg"?type.eggLabel:type.label}，${stage}${needs.length?`，${needs.join("、")}`:""}${selected?"，已选中":""}`;
}
export function pendingActionDescription(command,pets=[]){
  if(!command)return "上次操作";
  if(command.kind==="adopt")return "领取神秘蛋";
  const target=pets.find(p=>p.id===command.body?.petId)||(command.target?.id===command.body?.petId?command.target:null);
  const label=command.kind==="rename"?"改名":PET_ACTIONS[command.body?.action]?.label||"照料";
  return `为${petDisplayName(target)}${label}`;
}
export function nextPetNeedingCare(pets,selectedId){
  const weights={sick:3,hungry:2,dirty:1},score=p=>Math.max(0,...petNeedKinds(p).map(kind=>weights[kind]||0));
  const candidates=pets.filter(p=>score(p)>0).sort((a,b)=>score(b)-score(a)||a.adoptionNo-b.adoptionNo);
  if(!candidates.length)return null;const index=candidates.findIndex(p=>p.id===selectedId);return candidates[(index+1)%candidates.length];
}

const speciesLines={
  "star-sprout":{
    greet:["你来啦！小耳朵先跟你打个招呼。","今天也想和你一起待在小屋。","看见你，我就把小脑袋探出来了。"],
    play:["咕叽咕叽，好痒呀！","肚肚软乎乎的，要轻轻戳哦。","被你逗得忍不住蹦了一下。"],
    tail:["小尾巴摇呀摇，星星也跟你打招呼。","尾巴上的小星星，今天为你闪一下。","看我的小尾巴！它也很喜欢你。"],
    stroke:["摸摸收到啦，小耳朵开心得抖了抖。","你的手心暖暖的，我记住啦。"],
    close:["熟悉的手心！我把耳朵也凑过来了。","最喜欢你的摸摸，小尾巴都藏不住开心。"]
  },
  "moss-turtle":{
    greet:["你来啦，头顶的小叶子晃了晃。","背着叶壳慢慢走，也能走到你身边。"],
    play:["咕叽，叶壳都被你逗得晃了一下。","肚肚软软的，小叶子也在偷笑。"],
    tail:["叶壳沙沙响，给你听一听森林的声音。","轻轻碰一下，叶壳上还留着阳光的味道。"],
    stroke:["摸摸收到，小嫩芽往手心靠了一点。","慢慢摸就好，我会把暖意收进叶壳。"],
    close:["你的手心像晒太阳，叶壳暖暖的。","认得你啦，小叶子悄悄向你摇了摇。"]
  },
  "cloud-puff":{
    greet:["云绒飘过来啦，想和你挨着待一会儿。","给你留了一小团软软的天空。"],
    play:["噗呼，好痒！云朵都蓬起来了。","肚肚像棉花，轻轻戳就会弹回来。"],
    tail:["云翼扑扑，送你一阵轻轻的风。","翅膀像云朵，轻轻碰一下就好。"],
    stroke:["你的手心好暖，云绒变得更蓬松了。","摸摸收到，想把小云朵靠在你手边。"],
    close:["熟悉的温度，我把云翼也靠过来了。","给你一个软软的云朵抱抱。"]
  },
  "ember-fox":{
    greet:["小狐狸探出头，尾尖亮了一下。","你来啦，给你留了一点暖暖的光。"],
    play:["嘿嘿，好痒！大尾巴差点藏不住。","轻轻戳就好，小狐狸怕痒。"],
    tail:["蓬松尾巴摆呀摆，给你一点暖暖的光。","尾尖的焰纹是暖光，轻轻碰就会回应你。"],
    stroke:["小耳朵放松下来，尾巴也慢慢摇了摇。","摸摸好舒服，暖意都跑到尾尖啦。"],
    close:["认得你的手心！大尾巴偷偷凑过来了。","今天也想把暖暖的光留在你身边。"]
  }
};
export function petSpeciesLines(pet,kind){if(isClassicCompanion(pet))return classicCompanionLines(pet,kind);return speciesLines[getPixelPetSpecies(pet?.species).id][kind]||speciesLines["star-sprout"].greet;}

export function petInteractionPart(pet,x,y){
  if(pet.stage==="egg")return "knock";
  if(["teen","adult"].includes(pet.stage)){
    const type=getPixelPetSpecies(pet.species).id;
    if(type==="cloud-puff"&&(x<.24||x>.8)&&y>.3&&y<.84)return "tail";
    if(type==="moss-turtle"&&(x<.28||x>.74)&&y>.42&&y<.78)return "tail";
    if(["star-sprout","ember-fox"].includes(type)&&x>.8&&y>.3&&y<.84)return "tail";
  }
  return y>.68?"play":"pet";
}

export function petRoomOverview(pets=[],classics=[]){
 const unique=[...new Map(pets.filter(p=>p&&typeof p.id==="string").map(p=>[p.id,p])).values()],hatched=unique.filter(p=>p.stage!=="egg"),count=kind=>unique.filter(p=>petNeedKinds(p).includes(kind)).length;
 const needy=unique.filter(p=>petNeedKinds(p).some(k=>["sick","hungry","dirty"].includes(k))),affinities=hatched.map(p=>p.affinity).filter(Number.isFinite);
 return {total:unique.length+classics.length,native:unique.length,classic:classics.length,needy:needy.length,sick:count("sick"),hungry:count("hungry"),dirty:count("dirty"),incubating:unique.filter(p=>p.stage==="egg").length,comfortable:hatched.length-needy.length,averageAffinity:affinities.length?Math.round(affinities.reduce((sum,n)=>sum+Math.max(0,Math.min(100,n)),0)/affinities.length):null,stages:PET_STAGES.map(stage=>({...stage,count:unique.filter(p=>p.stage===stage.key).length})),needyPets:needy};
}
