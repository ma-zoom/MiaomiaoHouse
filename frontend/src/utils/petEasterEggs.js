import {isClassicCompanion} from "./petClassicCompanions.js";
import {getPixelPetSpecies} from "../../../shared/pixelPetSpecies.mjs";
export const PET_EASTER_EGGS=Object.freeze([
  {id:"flowers",title:"一位伙伴一朵花",description:"右下角每位伙伴对应一朵花，神秘蛋也算在内；数量多时自动排成小花圃。"},
  {id:"flower-colors",title:"物种专属花色",description:"星芽紫、苔团绿、云绒蓝、焰尾橙，经典伙伴也有各自的花色。"},
  {id:"rainbow",title:"集齐四种的小彩虹",description:"院子里同时拥有四种物种时，天空会出现一弯彩虹。"},
  {id:"butterflies",title:"热闹的蝴蝶",description:"每满五位伙伴会多来一只蝴蝶，最多三只。"},
  {id:"stars",title:"夜空随陪伴点亮",description:"深色主题下，每三位伙伴点亮一颗星，不足三位也会点亮，最多十二颗。"},
  {id:"egg-lamp",title:"等你破壳的暖灯",description:"院子里有神秘蛋时，小屋窗户会亮起暖黄色的灯。"},
  {id:"healthy-hearts",title:"全员安康的爱心云",description:"伙伴们都没有不舒服时，屋顶会慢慢飘出两朵爱心云。"},
  {id:"fireflies",title:"亲近伙伴带来的萤火",description:"亲密度达到七十的伙伴会带来微光，最多八只萤火虫。"}
]);
const colors={"star-sprout":"#b99ed0","moss-turtle":"#9cb77b","cloud-puff":"#a4c9df","ember-fox":"#dfa77e"};
export function petGardenSize(count,width=800){
  count=Number.isSafeInteger(count)&&count>0?count:0;
  const bedWidth=Math.min(220,Math.max(72,(Number.isFinite(width)?width:800)*.42));
  const columns=Math.max(1,Math.floor(bedWidth/12)),rows=Math.ceil(count/columns);
  return {width:bedWidth,columns,rows,height:rows?rows*12+6:0};
}
export function petGardenEffects(pets,dark=false,width=800){
  const size=petGardenSize(pets.length,width),species=new Set(pets.filter(pet=>!isClassicCompanion(pet)).map(pet=>getPixelPetSpecies(pet.species).id));
  return {...size,flowers:pets.map((pet,index)=>({id:pet.id,color:isClassicCompanion(pet)?pet.color:colors[getPixelPetSpecies(pet.species).id],x:3+(index%size.columns)*12,y:Math.floor(index/size.columns)*12})),
    rainbow:species.size===4,butterflies:Math.min(3,Math.floor(pets.length/5)),stars:dark?Math.min(12,Math.ceil(pets.length/3)):0,
    eggLamp:pets.some(pet=>pet.stage==="egg"),healthyHearts:pets.length>0&&pets.every(pet=>!pet.sick),fireflies:Math.min(8,pets.filter(pet=>pet.affinity>=70).length)};
}
