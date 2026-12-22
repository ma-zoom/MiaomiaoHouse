<script setup>
import {petBedroomStations,petGatherPositions} from "../utils/petGather.js";
import {petSocialTargets,advancePetSocial} from "../utils/petSocial.js";
import PetYardWeather from "./PetYardWeather.vue";
import {homeWeatherCondition} from "../utils/homeWeather.js";
import {PET_YARD_ACTIVITIES,petYardActivityPoint,petYardShelterPoint,petYardActivityAt,petYardFreeSlots,petYardVisitors} from "../utils/petYardScenery.js";
import PetYardScenery from "./PetYardScenery.vue";
import PetHouseEntrance from "./PetHouseEntrance.vue";
import { computed,nextTick,onBeforeUnmount,onMounted,ref,watch,useId } from "vue";
import {bedroomCanWander,bedroomWalkEnvironment,bedroomFreePoint,bedroomWalkTarget,advanceBedroomPosition} from "../utils/petBedroomWalk.js";
import PetRoomInterior from "./PetRoomInterior.vue";
import {PET_ROOMS,PET_CARE_ZONES,petRoomKey,petRoomName,petCareZoneName,petHabitatRecord,petDraggableYardActivity} from "../utils/petHabitat.js";
import PixelPetSprite from "./PixelPetSprite.vue";
import ClassicPetSprite from "./ClassicPetSprite.vue";
import {CLASSIC_PETS,isClassicCompanion} from "../utils/petClassicCompanions.js";
import {ChevronLeft,ChevronRight,Heart,HeartPulse,Utensils,Droplets,Egg,Pause,Play,Move,Maximize2,Minimize2,Users,X,Smile,Sparkles} from "@lucide/vue";
import {petDisplayName,petAccessibleLabel,petNeedKinds,PET_NEED_LABELS,petSpeciesLines} from "../utils/petRoomUi.js";
import {getScopedStorageItem,setScopedStorageItem} from "../utils/userStorage.js";
import {YARD_LAYOUT_VERSION,yardLayout,yardViewportLayout,yardPageForPet,yardHomePositions,clampYardPosition,normalizeYardPosition,restoreYardPosition,nearestYardSpace,advanceYardPosition,yardWalkTarget,yardWalkSpeed,readYardPlacement} from "../utils/petYard.js";
import {petMenuPosition,petBubblePosition} from "../utils/petOverlays.js";
import {petGardenEffects,petGardenSize} from "../utils/petEasterEggs.js";
const props = defineProps({weather:Object,weatherFresh:Boolean,weatherLoading:Boolean,weatherTestCode:{type:Number,default:null},weatherTestDisabled:Boolean,autoWeather:{type:Boolean,default:true}, displayRoom:{type:String,default:""}, roomPanel:Boolean, showHabitatTask:{type:Boolean,default:true}, habitat:{type:Object,default:null}, habitatBusy:Boolean, gatherDisabled:Boolean, bedroomDropId:String, bedroomDropSleeping:Boolean, activityDrop:{type:Object,default:null}, pet: Object, pets: { type: Array, default: ()=>[] }, action: { type: String, default: "idle" }, celebration: String, active: { type: Boolean, default: true }, disabled: Boolean, careDisabled: Boolean, selectionDisabled: Boolean, pettingDisabled: Boolean, petCooldown: { type: Number, default: 0 }, interactionScope: String, selectionLoading: Boolean, dark: Boolean, needyCount: {type:Number,default:0}, classicCompanions:Boolean, profileBounds:{type:Object,default:null}, selectedClassicId:{type:String,default:""}, fitToFrame:Boolean, reservedRight:{type:Number,default:0} });
const emit = defineEmits(["pet","select","classic-select","dragging","find-needy","menu-state","menu-space-needed","habitat-view","habitat-recall","habitat-cancel","habitat-skip","habitat-activity","habitat-finish","weather-auto","weather-control","weather-refresh","weather-test","room-drag","habitat-drop","pet-handled","yard-activity-drag","habitat-gather"]);
const habitatTabsId=useId();
const habitatRoom=computed(()=>petRoomKey(props.displayRoom||props.habitat?.view)||"yard");
const climate=computed(()=>homeWeatherCondition(props.weather?.weatherCode,Number(props.weather?.windSpeed)));
const weatherWet=computed(()=>props.weatherFresh&&climate.value.hazard);
const weatherShelter=id=>props.habitat?.shelters?.[id];
const weatherPlaced=item=>habitatRoom.value==="yard"&&weatherShelter(item.id)?.place==="pavilion"&&["entering","sheltered","held"].includes(weatherShelter(item.id).phase)&&props.habitat?.journey?.id!==item.id;
const weatherOrigins=new Map();let weatherPageBefore=null,weatherPageManual=false,weatherEpisode=false;
const pavilionShelters=computed(()=>Object.values(props.habitat?.shelters||{}).filter(s=>s.place==="pavilion"&&["entering","sheltered","held"].includes(s.phase)&&props.habitat?.journey?.id!==s.id).map(s=>({...s,point:petYardShelterPoint(s.slot,layout.value)})));
const habitant=id=>petHabitatRecord(props.habitat?.records,id);
const inRoom=item=>!props.habitat||habitant(item.id).room===habitatRoom.value;
const nativePopulation=computed(()=>[...props.pets].filter(p=>habitatRoom.value==="bedroom"||inRoom(p)).sort((a,b)=>a.adoptionNo-b.adoptionNo));
const classicPopulation=computed(()=>(props.classicCompanions?CLASSIC_PETS:[]).filter(p=>habitatRoom.value==="bedroom"||inRoom(p)));
const population=computed(()=>[...nativePopulation.value,...classicPopulation.value]);
const selectedClassic=computed(()=>classicPopulation.value.find(item=>item.id===props.selectedClassicId)||null);
function selectItem(item){emit(isClassicCompanion(item)?"classic-select":"select",item.id);}
const isCareTarget=item=>!isClassicCompanion(item)&&!props.selectedClassicId&&item.id===props.pet?.id;
const sceneRoot=ref(null),reaction=ref(null);
const phraseIndex=new Map();let motionTimer=0,speechTimer=0;
const lines={
  knock:["咚、咚……蛋里传来轻轻的回应。","嘘，我在里面伸了个小懒腰。","听见你啦！再等我睡一小会儿。"],
  gentle:["有点没精神，轻轻陪陪我就好。","你在旁边，我就安心一些。"],
  content:["已经超级开心啦，再陪我待一会儿就好。","小脑袋靠过来，安静贴贴也很舒服。"]
};
function clearReaction(){window.clearTimeout(motionTimer);window.clearTimeout(speechTimer);reaction.value=null;}
function respond(item,kind,choices){
  clearReaction();const key=`${item.id}:${kind}`,index=phraseIndex.get(key)||0;phraseIndex.set(key,index+1);
  reaction.value={petId:item.id,kind,text:choices[index%choices.length],active:true};
  motionTimer=window.setTimeout(()=>{if(reaction.value?.petId===item.id)reaction.value.active=false;},1600);
  speechTimer=window.setTimeout(()=>{reaction.value=null;},4200);
}
const reactsTo=item=>reaction.value?.petId===item.id;
const movingReaction=item=>reactsTo(item)&&reaction.value.active&&props.action==="idle";
function expressionFor(item){
  if(weatherPlaced(item))return "content";
  if(yardActing(item))return yardAction(item)==="splash"?"happy":"content";
  if(habitant(item.id).sleeping)return "content";
  if(isCareTarget(item)&&props.action!=="idle")return props.action==="pet"?"content":"neutral";
  if(!movingReaction(item))return "neutral";
  return {play:"happy",greet:"wink",tail:"wink",gentle:"content",content:"content",stroke:"content"}[reaction.value.kind]||"neutral";
}
function greet(item){respond(item,item.sick?"gentle":"greet",item.sick?lines.gentle:petSpeciesLines(item,"greet"));}
function play(item,kind="play"){
  if(item.stage==="egg")respond(item,"knock",lines.knock);
  else if(item.sick)respond(item,"gentle",lines.gentle);
  else respond(item,kind,petSpeciesLines(item,kind));
}
function stroke(item){
  if(isClassicCompanion(item)){respond(item,"content",petSpeciesLines(item,"greet"));return;}
  if(props.careDisabled){respond(item,"content",["小屋正在更新，先陪你安静待一会儿。"]);return;}
  if(props.pettingDisabled){
    if(item.sick)respond(item,"gentle",lines.gentle);
    else if(props.petCooldown>0)respond(item,"content",[`刚刚摸过啦，${Math.ceil(props.petCooldown/1000)} 秒后再亲近一点。`,"我还在回味刚才的摸摸，先陪我待一会儿。"]);
    else respond(item,"content",lines.content);
    return;
  }
  respond(item,"waiting",["把小脑袋凑过来了，等你轻轻摸摸…"]);emit("pet");
}
function interactionTitle(item){return habitant(item.id).sleeping?`睡眠中，不可拖动；点击打开${petDisplayName(item)}的操作并叫醒`:habitatRoom.value==="bedroom"?`按住拖动${petDisplayName(item)}，可在卧室摆放或拖到院子`:`点击打开${petDisplayName(item)}的操作，按住可拖动摆放`;}
function activate(item,event){
  if(props.disabled||draggingId.value)return;
  if(event?.detail>0&&suppressClick?.id===item.id&&performance.now()<suppressClick.until){suppressClick=null;return;}
  if(menuId.value===item.id){closeActions();return;}
  openActions(item.id,{keyboard:event?.detail===0});
}
function keyInteract(item,event){
  if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();if(!props.disabled&&!gesture)moveByKey(item,event);return;}
  if(event.ctrlKey||event.metaKey||event.altKey||!["p","g"].includes(event.key.toLowerCase()))return;
  event.preventDefault();if(props.disabled||event.repeat)return;
  if(!isSelected(item)){activate(item);return;}
  closeActions();if(item.stage==="egg")play(item);else if(event.key.toLowerCase()==="p")play(item);else greet(item);
}
watch(()=>props.action,value=>{
  if(value!=="idle"){closeActions(true);clearReaction();}
  else restoreMenuFocus();
  if(value==="pet"&&props.pet){const item=props.pet;const choices=item.sick?["轻轻摸就好，谢谢你陪着我。"]:petSpeciesLines(item,item.affinity>=40?"close":"stroke");
    respond(item,"stroke",choices);
  }
});
watch(()=>props.interactionScope,()=>{closeActions(false);deferredFocus=null;clearReaction();phraseIndex.clear();});
watch(()=>props.active,value=>{if(!value){closeActions(false);clearReaction();}});
watch(()=>props.pets,items=>{for(const item of items){const model=models.get(item.id);if(model)model.pet=item;}});
watch(()=>population.value.map(item=>item.id).join(","),()=>{if(reaction.value&&!population.value.some(item=>item.id===reaction.value.petId))clearReaction();if(menuId.value&&!population.value.some(item=>item.id===menuId.value))closeActions(false);});
watch(()=>props.disabled,value=>{if(value&&reaction.value?.kind!=="waiting")clearReaction();});
onBeforeUnmount(clearReaction);
const stage = computed(() => props.pet?.stage || "egg");
const isSelected=item=>props.selectedClassicId?item.id===props.selectedClassicId:item.id===props.pet?.id;
async function revealSelected(){if(props.habitat){const id=props.selectedClassicId||props.pet?.id;if(id&&habitant(id).room!==habitatRoom.value){emit("habitat-view",habitant(id).room);await nextTick();}}showSelectedPage();await nextTick();if(!props.fitToFrame){const target=nodes.get(props.pet?.id);target?.scrollIntoView({block:"nearest",inline:"nearest",behavior:"auto"});}}
function focusSelected(){if(menuId.value===props.pet?.id){if(menuKeyboard.value)menuRoot.value?.focus({preventScroll:true});return;}const target=[...(sceneRoot.value?.querySelectorAll(".pet-character")||[])].find(node=>node.dataset.petId===props.pet?.id);target?.focus({preventScroll:true});}
function interact(kind){const item=selectedClassic.value||props.pet;if(props.disabled||!item)return;if(kind==="pet")stroke(item);else if(kind==="greet"&&item.stage!=="egg")greet(item);else play(item);}
function classicAction(kind){const item=menuPet.value;if(!isClassicCompanion(item)||props.disabled)return;closeActions();if(kind==="greet")greet(item);else play(item);}
const needIcons={sick:HeartPulse,hungry:Utensils,dirty:Droplets,incubating:Egg};
function changeHabitatView(room){for(const model of models.values())if(saveablePosition(model)&&!(props.habitat?.journey?.activity&&props.habitat.journey.id===model.id))anchors[model.id]=normalizeYardPosition(model,layout.value.bounds);persistPlacement();emit("habitat-view",room);}
function chooseHabitatRoom(room){if(room!==habitatRoom.value&&PET_ROOMS.some(item=>item.id===room))changeHabitatView(room);}
function habitatTabKey(event){
 if(event.altKey||event.ctrlKey||event.metaKey)return;
 const index=Math.max(0,PET_ROOMS.findIndex(room=>room.id===habitatRoom.value));let next;
 if(event.key==="ArrowRight")next=(index+1)%PET_ROOMS.length;
 else if(event.key==="ArrowLeft")next=(index+PET_ROOMS.length-1)%PET_ROOMS.length;
 else if(event.key==="Home")next=0;
 else if(event.key==="End")next=PET_ROOMS.length-1;
 else return;
 event.preventDefault();event.stopPropagation();chooseHabitatRoom(PET_ROOMS[next].id);
 if(next===index)focusRoomEntry();
}
function focusRoomEntry(){sceneRoot.value?.querySelector('.habitat-tab[aria-selected="true"]')?.focus({preventScroll:true});}
defineExpose({focusSelected,revealSelected,interact,openActions,closeActions,focusRoomEntry,cancelDrag:cancelGesture,yardDropTarget,yardActivityDropTarget,placePetInYard,bedroomDropTargets,prepareBedroomDrop,placePetInBedroom,dropPage:()=>yardPage.value,restoreDropPage,protectedPetIds,socialContext,arrangeGathered});

const speaker=computed(()=>props.habitat?.journey?.activity?population.value.find(p=>p.id===props.habitat.journey.id)||null:props.action!=="idle"?props.pet:reaction.value?population.value.find(item=>item.id===reaction.value.petId)||props.pet:selectedClassic.value||props.pet);
const speech = computed(() => {
  const j=props.habitat?.journey;const shelter=weatherShelter(speaker.value?.id);if(shelter&&!j)return shelter.phase==="returning"?"天气转好了，回院子继续玩。":shelter.place==="pavilion"?"到亭子里躲一躲，听雨声滴答。":"外面天气不好，先回屋陪你。";if(j?.activity)return j.phase==="acting"?(j.action==="splash"?"扑通！一起拍水花，鱼儿也来凑热闹。":"亭子里凉凉的，眯一会儿再陪你。"):(j.phase==="returning"?"玩好啦，回到刚才的地方。":"换个地方，去院子里放松一下。");
  const autonomous=props.habitat?.roaming?.[speaker.value?.id];if(autonomous?.activity)return autonomous.phase==="acting"?(autonomous.action==="splash"?"扑通！玩一会儿水花，再去逛逛。":autonomous.action==="bench"?"在长凳上歇歇脚，再去院子里逛逛。":"亭子里凉凉的，歇一会儿再去逛逛。"):(autonomous.phase==="returning"?"玩好啦，继续自由逛游。":"去院子里放松一会儿。");
  if(props.action!=="idle")return props.action==="pet"&&reaction.value?.kind==="stroke"?reaction.value.text:{feed:"啊呜，好好吃！",bathe:"泡泡把烦恼也洗掉啦。",treat:"舒服多啦，谢谢你。",pet:"今天也很喜欢你。"}[props.action];
  if(reaction.value)return reaction.value.text;
  if(selectedClassic.value)return petSpeciesLines(selectedClassic.value,"greet")[0];
  if (!props.pet) return "一颗蛋，一段新的陪伴。";
  if (stage.value === "egg") return "嘘……小伙伴正在慢慢醒来。";
  if (props.celebration === "hatched") return "你好呀！以后请多多关照。";
  if (props.celebration === "grown") return "看，我又长大了一点！";
  if (props.pet.sick) return "有点不舒服，能帮帮我吗？";
  if (props.pet.stats.satiety < 35) return "小肚子咕噜咕噜……";
  if (props.pet.stats.cleanliness < 35) return "想洗个香香的澡。";
  if (props.pet.affinity >= 40) return "你回来啦，我一直在等你。";
  if (props.pet.affinity >= 20) return "今天也想和你贴贴。";
  return "摸摸我的脑袋吧。";
});

const canvas=ref(null),canvasWidth=ref(800),canvasHeight=ref(600),yardPage=ref(0),viewportWidth=ref(window.innerWidth),viewportHeight=ref(window.innerHeight),expanded=ref(false),draggingId=ref(""),walkingEnabled=ref(false);
const showInvitation = computed(() => classicPopulation.value.length && !nativePopulation.value.length && !props.pet);
const separateInvitation = computed(() => canvasWidth.value < 720 || viewportHeight.value <= 500);
let layoutCache=null,layoutKey="";
const layout=computed(()=>{const sceneCount=habitatRoom.value==="care"?Math.max(3,population.value.length+PET_CARE_ZONES.filter(z=>!population.value.some(p=>habitant(p.id).zone===z.id)).length):population.value.length;const key=`${canvasWidth.value}:${canvasHeight.value}:${viewportHeight.value}:${sceneCount}:${expanded.value}:${props.fitToFrame}:${props.reservedRight}`;if(key!==layoutKey){layoutKey=key;layoutCache=props.fitToFrame?yardViewportLayout(canvasWidth.value,canvasHeight.value,sceneCount,expanded.value?0:props.reservedRight):yardLayout(canvasWidth.value,viewportHeight.value,sceneCount,expanded.value);if(habitatRoom.value==="care"){layoutCache.bounds.minY=Math.max(layoutCache.bounds.minY,layoutCache.height<=280?60:100);layoutCache.bounds.maxY=Math.max(layoutCache.bounds.minY,layoutCache.bounds.maxY);}if(!props.fitToFrame){const reserve=Math.max(0,petGardenSize(population.value.length,layoutCache.width).height-20);layoutCache.bounds.maxY=Math.max(layoutCache.bounds.minY,layoutCache.bounds.maxY-reserve);}}return layoutCache;});
const yardCapacity=computed(()=>props.fitToFrame?layout.value.capacity:Math.max(1,population.value.length));
// Keep the five guests together on each page when the canvas has room for them.
const keepClassics=computed(()=>habitatRoom.value==="yard"&&classicPopulation.value.length>0&&yardCapacity.value>classicPopulation.value.length);
const pagedPopulation=computed(()=>keepClassics.value?nativePopulation.value:population.value);
const pageCapacity=computed(()=>Math.max(1,yardCapacity.value-(habitatRoom.value==="care"?2:keepClassics.value?classicPopulation.value.length:0)));
const yardPageCount=computed(()=>Math.max(1,Math.ceil(pagedPopulation.value.length/pageCapacity.value)));
const pagePets=computed(()=>[...pagedPopulation.value.slice(yardPage.value*pageCapacity.value,(yardPage.value+1)*pageCapacity.value),...(keepClassics.value?classicPopulation.value:[])]);
const pageResidents=computed(()=>{const base=pagePets.value.filter(inRoom);if(habitatRoom.value!=="yard")return base;const extra=population.value.filter(p=>inRoom(p)&&(props.habitat?.roaming?.[p.id]?.activity||props.habitat?.journey?.activity&&props.habitat.journey.id===p.id||props.habitat?.shelters?.[p.id]?.place==="pavilion"));return [...new Map([...base,...extra].map(p=>[p.id,p])).values()];});
const roomStations=computed(()=>{const l=layout.value,b=l.bounds;if(habitatRoom.value==="yard")return [];if(habitatRoom.value==="care"){const slots=PET_CARE_ZONES.flatMap(zone=>{const residents=pageResidents.value.filter(p=>habitant(p.id).zone===zone.id);return (residents.length?residents:[null]).map((pet,index)=>({id:"station-"+zone.id+"-"+index,occupantId:pet?.id,zone:zone.id,label:zone.name}));}),n=slots.length,columns=Math.min(n,l.columns,Math.max(Math.ceil(n/Math.max(1,l.rows||1)),l.width>=700?3:2)),rows=Math.ceil(n/columns),span=b.maxY-b.minY,trim=rows>1&&span>0?Math.min(.18,Math.max(0,(span-(rows-1)*(l.spotHeight+8))/(2*span))):0;return slots.map((slot,i)=>{const row=Math.floor(i/columns),rowCount=Math.min(columns,n-row*columns);return {...slot,x:b.minX+(b.maxX-b.minX)*(rowCount===1?.5:(i%columns)/(rowCount-1)),y:b.minY+(b.maxY-b.minY)*(rows===1?.4:trim+(1-2*trim)*row/(rows-1))};});}return petBedroomStations(pagePets.value,l);});
const bedroomEnvironment=computed(()=>bedroomWalkEnvironment(layout.value,roomStations.value,props.habitat?.records||{}));
const bedroomRover=item=>habitatRoom.value==="bedroom"&&bedroomEnvironment.value.available&&bedroomCanWander(item,habitant(item.id))&&props.habitat?.journey?.id!==item.id&&!props.habitat?.roaming?.[item.id]&&(!weatherShelter(item.id)||weatherShelter(item.id).place==="bedroom"&&weatherShelter(item.id).phase==="sheltered");
const saveablePosition=model=>habitatRoom.value==="bedroom"?(bedroomCanWander(model.pet,habitant(model.id))||model.bedroomDragged&&!habitant(model.id).sleeping):!weatherShelter(model.id);
function rememberBedroomPositions(){if(habitatRoom.value!=="bedroom")return;for(const model of models.values())if(saveablePosition(model)&&props.habitat?.journey?.id!==model.id)anchors[model.id]=normalizeYardPosition(model,layout.value.bounds);}
function roomArrivalPoint(id){const item=population.value.find(p=>p.id===id),j=props.habitat?.journey;if(habitatRoom.value!=="bedroom"||!item||j?.sleeping||item.stage==="egg"||item.sick)return stationPoint(id);return bedroomFreePoint(restoreYardPosition(anchors[id],layout.value.bounds)||stationPoint(id),bedroomEnvironment.value,[...models.values()].filter(m=>m.id!==id));}
function stationPoint(id){const station=roomStations.value.find(s=>s.id===id||s.occupantId===id)||roomStations.value[0];return station?{x:station.x,y:station.y}:{x:layout.value.bounds.minX,y:layout.value.bounds.minY};}
function doorPoint(){const b=layout.value.bounds;return {x:b.minX+(b.maxX-b.minX)*(habitatRoom.value==="yard"?.12:.5),y:habitatRoom.value==="yard"?b.minY:b.maxY};}
function showSelectedPage(){if(Object.keys(props.habitat?.roaming||{}).length)return;if(props.fitToFrame){if(props.selectedClassicId&&keepClassics.value)return;yardPage.value=yardPageForPet(pagedPopulation.value,props.selectedClassicId||props.pet?.id,pageCapacity.value);}}
function changeYardPage(offset){if(weatherEpisode)weatherPageManual=true;if(props.selectionDisabled||props.disabled||gesture)return;cancelGesture();closeActions(false);clearReaction();yardPage.value=Math.max(0,Math.min(yardPageCount.value-1,yardPage.value+offset));}
watch([()=>props.pet?.id,()=>props.selectedClassicId,()=>habitatRoom.value,()=>pageCapacity.value,()=>props.interactionScope],showSelectedPage,{flush:"post"});
watch(yardPageCount,count=>{yardPage.value=Math.min(yardPage.value,count-1);});
// 领养引导切换为独立一行后，在绘制前按剩余高度重新定位院内景物。
watch(() => showInvitation.value && separateInvitation.value, measure, { flush: "post" });
watch(pageResidents,reconcile,{flush:"post"});
const garden=computed(()=>petGardenEffects(population.value,props.dark,layout.value.width));
const gardenStyle=computed(()=>({width:`${garden.value.width}px`,height:`${garden.value.height}px`,transform:props.fitToFrame&&garden.value.height>48?`scale(${48/garden.value.height})`:undefined,transformOrigin:"bottom right"}));
const yardActivityTarget=computed(()=>CLASSIC_PETS.find(p=>p.id===props.selectedClassicId)||props.pet);
const yardActivityFor=item=>props.habitat?.journey?.activity&&props.habitat.journey.id===item.id?props.habitat.journey:props.habitat?.roaming?.[item.id]?.activity?props.habitat.roaming[item.id]:null;
const draggableActivity=id=>habitatRoom.value==="yard"?petDraggableYardActivity(props.habitat,id):null;
const matchesDraggedActivity=current=>{const active=draggableActivity(current.id);return !!active&&["id","scope","source","serial","groupId"].every(key=>active[key]===current.activity[key]);};
const yardAction=item=>yardActivityFor(item)?.action;
const yardActivities=computed(()=>[...(props.habitat?.journey?.activity?[props.habitat.journey]:[]),...Object.values(props.habitat?.roaming||{}).filter(m=>m.activity)]);
const yardSelectedActivity=computed(()=>yardActivityTarget.value?yardActivityFor(yardActivityTarget.value):null);
const yardOccupancy=computed(()=>Object.fromEntries(Object.keys(PET_YARD_ACTIVITIES).map(kind=>[kind,petYardVisitors(props.habitat,kind)])));
const yardPointFor=item=>{const m=yardActivityFor(item);return m?petYardActivityPoint(m.action,layout.value,{slot:m.slot,count:m.seatCount||(m.groupId?2:1)}):null;};
const pavilionActivityPoints=computed(()=>yardActivities.value.filter(m=>m.action==="pavilion"&&["entering","arrived","acting"].includes(m.phase)).map(m=>petYardActivityPoint(m.action,layout.value,{slot:m.slot,count:m.seatCount||(m.groupId?2:1)})));
const yardSceneActivity=computed(()=>yardSelectedActivity.value||(props.habitat?.journey?.activity?props.habitat.journey:Object.values(props.habitat?.roaming||{}).find(move=>move.activity&&pageResidents.value.some(item=>item.id===move.id))||null));
const yardActivityPoint=computed(()=>{const move=yardSceneActivity.value;if(!move)return null;const point=petYardActivityPoint(move.action,layout.value,{slot:move.slot,count:move.seatCount||(move.groupId?2:1)});if(move.groupId){const other=petYardActivityPoint(move.action,layout.value,{slot:1,count:2});return {...point,y:Math.max(point.y,other.y)};}return point;});
const yardPlaced=item=>habitatRoom.value==="yard"&&["entering","arrived","acting"].includes(yardActivityFor(item)?.phase);
const yardActing=item=>yardPlaced(item)&&yardActivityFor(item)?.phase==="acting";
const yardSceneName=computed(()=>{const move=yardSceneActivity.value,first=population.value.find(item=>item.id===move?.id)?.name||yardActivityTarget.value?.name;return move?.groupId?first+"和"+move.peerName:first;});
function finishYardActivity(){const move=yardSceneActivity.value;if(move?.activity&&props.habitat?.roaming?.[move.id]?.serial===move.serial)emit("pet-handled",move.id);else emit("habitat-finish");}
function useYardPlace(kind){const item=yardActivityTarget.value;if(!item||item.stage==="egg"||props.careDisabled||props.habitatBusy)return;emit("habitat-activity",{petId:item.id,kind});}
const journeyLabel=computed(()=>{const j=props.habitat?.journey;if(!j)return "";const name=[...props.pets,...CLASSIC_PETS].find(p=>p.id===j.id)?.name||"伙伴";if(j.activity)return name+" · "+({leaving:"前往"+PET_YARD_ACTIVITIES[j.action]?.name,entering:"进入活动区",arrived:"已经到位",acting:j.action==="splash"?"戏水中 · 约8秒":"亭下歇息 · 约12秒",returning:"回到原来的位置"}[j.phase]||"");return name+" · "+({leaving:"前往"+petRoomName(j.to)+(j.to==="care"?" · "+petCareZoneName(j.zone):""),entering:"正在进入"+petRoomName(j.to),arrived:"已经到位",saving:"正在确认照料",pending:"照料结果待核对",acting:"正在"+({feed:"吃饭",bathe:"洗澡",treat:"接受护理"}[j.action]||"休息"),returning:"回到原来的位置"}[j.phase]||"");});
const canvasStyle=computed(()=>({height:props.fitToFrame?undefined:`${layout.value.height}px`,"--yard-horizon":`${layout.value.horizon||112}px`,"--pet-size":`${layout.value.size}px`,"--spot-width":`${layout.value.spotWidth}px`,"--spot-height":`${layout.value.spotHeight}px`}));
const nodes=new Map(),models=new Map(),hovered=new Set(),roamOrigins=new Map(),socialGroups=new Map();
const menuId=ref(""),menuRoot=ref(null),menuKeyboard=ref(false),bubbleRoot=ref(null),menuTheme=ref({});
watch(menuId,id=>emit("menu-state",{open:!!id,targetId:id}));
const menuPet=computed(()=>population.value.find(item=>item.id===menuId.value)||null);
const menuReady=computed(()=>!!menuPet.value&&(isClassicCompanion(menuPet.value)||isCareTarget(menuPet.value)));
const menuStyle=computed(()=>({...menuTheme.value,width:`${Math.min(280,viewportWidth.value-20)}px`,maxHeight:`${Math.max(1,viewportHeight.value-20)}px`}));
let menuObserver=null,bubbleObserver=null,bubbleSize={width:220,height:70},canvasView={left:0,top:0},deferredFocus=null,focusCheckTimer=0;
const PLACEMENT_KEY="ma-pet-yard-placement";
let placementRoom="yard";
let activitySerial=0,activityReturn=null;
let anchors={},previousLayout=null,gesture=null,suppressClick=null,frame=0,lastFrame=0,observer=null,mounted=false,placementTimer=0;
const placementScope=()=>props.interactionScope+(habitatRoom.value==="yard"?"":":"+habitatRoom.value);
function restorePlacement(){placementRoom=habitatRoom.value;const saved=readYardPlacement(getScopedStorageItem(PLACEMENT_KEY,placementScope()));anchors=saved?.positions||{};walkingEnabled.value=saved?.walking!==false;}
function persistPlacement(){
  window.clearTimeout(placementTimer);if(!props.interactionScope)return;
  const ids=new Set([...props.pets,...(props.classicCompanions?CLASSIC_PETS:[])].map(item=>item.id)),positions={};for(const [id,point] of Object.entries(anchors))if(ids.has(id))positions[id]=point;
  setScopedStorageItem(PLACEMENT_KEY,placementScope(),JSON.stringify({version:YARD_LAYOUT_VERSION,positions,walking:walkingEnabled.value}));
}
function saveAnchor(model){anchors[model.id]=normalizeYardPosition(model,layout.value.bounds);persistPlacement();}
function registerNode(id,node){if(node){nodes.set(id,node);const model=models.get(id);if(model)paint(model,false,true);}else nodes.delete(id);}
// 位置移动是宠物活动的功能反馈；仅此处覆盖全局减少动态效果的过渡时长。
function setMovementTransition(node,value){node.style.setProperty("transition",value,"important");}
function paint(model,walking=false,force=false){
  const node=nodes.get(model.id);if(!node)return;
  if(habitatRoom.value==="bedroom"&&props.habitat?.journey?.id!==model.id&&!props.habitat?.roaming?.[model.id])setMovementTransition(node,"none");
  const x=Math.round(model.x*10)/10,y=Math.round(model.y*10)/10;
  if(x!==model.paintedX)node.dataset.facing=x<model.paintedX?"left":"right";
  if(force||x!==model.paintedX||y!==model.paintedY){node.style.transform=`translate3d(${x}px,${y}px,0)`;node.style.zIndex=String(Math.round(y)+10);model.paintedX=x;model.paintedY=y;}
  node.dataset.walking=String(walking);node.dataset.dragging=String(draggingId.value===model.id);
  if(model.id===speaker.value?.id)updateBubble();
}
function reconcile(){
  if(!mounted)return;const next=layout.value,homes=yardHomePositions(pageResidents.value,next),ids=new Set(pageResidents.value.map(item=>item.id));
  if(gesture&&!ids.has(gesture.id))cancelGesture();
  for(const id of models.keys())if(!ids.has(id)){models.delete(id);hovered.delete(id);}
  const reshaped=previousLayout&&(previousLayout.width!==next.width||previousLayout.height!==next.height||previousLayout.spotWidth!==next.spotWidth||previousLayout.spotHeight!==next.spotHeight||previousLayout.bounds.maxX!==next.bounds.maxX||previousLayout.bounds.maxY!==next.bounds.maxY),placed=[];
  const repack=!Object.keys(props.habitat?.roaming||{}).length && next.fitted && pagePets.value.length>12 && (reshaped || !previousLayout || [...ids].some(id=>!models.has(id)));
  const ordered=[...pageResidents.value].sort((a,b)=>Number(!!anchors[b.id])-Number(!!anchors[a.id]));
  for(const item of ordered){
    let model=models.get(item.id);
    if(model){if(previousLayout&&reshaped){const relative=normalizeYardPosition(model,previousLayout.bounds);Object.assign(model,restoreYardPosition(relative,next.bounds));}model.pet=item;if(habitatRoom.value!=="bedroom"||reshaped)model.target=null;}
    else{const home=homes.find(p=>p.id===item.id),point=restoreYardPosition(anchors[item.id],next.bounds)||home;model={id:item.id,...nearestYardSpace(point,[...models.values()],next),pet:item,target:null,waitUntil:performance.now()+400+Math.random()*800,keyboardFocused:false};models.set(item.id,model);}
    if(repack&&habitatRoom.value!=="bedroom"){const home=homes.find(p=>p.id===item.id);Object.assign(model,{x:home.x,y:home.y});}else if(reshaped&&habitatRoom.value!=="bedroom")Object.assign(model,nearestYardSpace(model,placed,next));placed.push(model);paint(model,false,true);
  }
  if(habitatRoom.value==="bedroom"){
    const fixed=model=>habitant(model.id).sleeping||(props.habitat?.journey?.id===model.id&&props.habitat.journey.sleeping)||(!bedroomCanWander(model.pet,habitant(model.id))&&!model.bedroomDragged&&!anchors[model.id]);
    for(const model of models.values())if(fixed(model)){Object.assign(model,stationPoint(model.id));model.target=null;model.bedroomFixed=true;paint(model,false,true);}
    for(const model of models.values())if(!fixed(model)){
      const first=model.bedroomFixed===undefined,preferred=model.bedroomFixed?stationPoint(model.id):first?(restoreYardPosition(anchors[model.id],next.bounds)||stationPoint(model.id)):model;
      const point=bedroomFreePoint(preferred,bedroomEnvironment.value,[...models.values()].filter(other=>other.id!==model.id));
      if(first||model.bedroomFixed||reshaped||point.x!==model.x||point.y!==model.y){Object.assign(model,point);model.target=null;model.waitUntil=performance.now()+1200;}
      model.bedroomFixed=false;paint(model,false,true);
    }
  }else if(habitatRoom.value!=="yard"){for(const model of models.values()){Object.assign(model,stationPoint(model.id));paint(model,false,true);}}
  previousLayout=next;paintWeather();paintRoaming();updateBubble();updateMenuPosition();ensureFrame();
}
function measure(){if(!mounted)return;captureCanvasView();const width=canvas.value?.clientWidth;if(width)canvasWidth.value=width;const height=canvas.value?.clientHeight;if(height)canvasHeight.value=height;viewportWidth.value=window.innerWidth;viewportHeight.value=window.innerHeight;}
function stopFrame(){cancelAnimationFrame(frame);frame=0;lastFrame=0;for(const model of models.values())paint(model,false);}
function hasSocialMotion(){return habitatRoom.value==="yard"&&Object.values(props.habitat?.roaming||{}).some(m=>m.groupId&&!m.activity&&m.phase==="acting"&&models.has(m.id));}
function ensureFrame(){if(!mounted||frame||!props.active||props.disabled||(!walkingEnabled.value&&!hasSocialMotion()))return;frame=requestAnimationFrame(step);}
function step(now){
  frame=0;if(!mounted||!props.active||props.disabled||(!walkingEnabled.value&&!hasSocialMotion())){lastFrame=0;return;}
  if(lastFrame&&now-lastFrame<32){ensureFrame();return;}
  const dt=lastFrame?Math.min(100,now-lastFrame):0;lastFrame=now;
  for(const model of models.values()){
    const social=props.habitat?.roaming?.[model.id],group=social?.groupId?socialGroups.get(social.groupId):null;
    if(social?.groupId&&!social.activity&&social.phase==="acting"&&group&&habitatRoom.value==="yard"){
      const targets=petSocialTargets(social.socialKind,layout.value,group.origins,now-group.started,social.groupId),result=advancePetSocial(model,targets[social.slot],social.socialKind,dt,layout.value,[...models.values()].filter(other=>other.id!==model.id));model.x=result.x;model.y=result.y;model.target=null;paint(model,!result.arrived&&!result.blocked&&dt>0);continue;
    }
    const bedroom=habitatRoom.value==="bedroom",resting=!walkingEnabled.value||(habitatRoom.value!=="yard"&&!bedroom)||(bedroom&&!bedroomRover(model.pet))||habitant(model.id).sleeping||(!bedroom&&!!weatherShelter(model.id))||props.habitat?.journey?.id===model.id||!!props.habitat?.roaming?.[model.id]||!yardWalkSpeed(model.pet)||hovered.has(model.id)||model.keyboardFocused||menuId.value===model.id||draggingId.value===model.id||(isSelected(model.pet)&&props.action!=="idle");
    if(resting||now<model.waitUntil){paint(model,false);continue;}
    const others=[...models.values()].filter(other=>other.id!==model.id);
    if(bedroom){
      if(!model.target)model.target=bedroomWalkTarget(model,bedroomEnvironment.value,others);
      if(!model.target){model.waitUntil=now+1000;paint(model,false);continue;}
      const result=advanceBedroomPosition(model,model.target,yardWalkSpeed(model.pet)*.8,dt,bedroomEnvironment.value,others);model.x=result.x;model.y=result.y;
      if(result.arrived||result.blocked){model.target=null;model.waitUntil=now+(result.blocked?150+Math.random()*200:500+Math.random()*900);}
      paint(model,!result.arrived&&!result.blocked&&dt>0);continue;
    }
    if(!model.target)model.target=yardWalkTarget(model,layout.value,others);
    if(!model.target){model.waitUntil=now+400+Math.random()*500;paint(model,false);continue;}
    const result=advanceYardPosition(model,model.target,yardWalkSpeed(model.pet),dt,layout.value,others);model.x=result.x;model.y=result.y;
    if(result.arrived||result.blocked){model.target=null;model.waitUntil=now+(result.blocked?150+Math.random()*200:500+Math.random()*900);}
    paint(model,!result.arrived&&!result.blocked&&dt>0);
  }
  ensureFrame();
}
function toggleWalking(){walkingEnabled.value=!walkingEnabled.value;rememberBedroomPositions();persistPlacement();}
function hoverPet(id,value){if(value)hovered.add(id);else{hovered.delete(id);const model=models.get(id);if(model)model.waitUntil=performance.now()+700;}}
function focusPet(id,event,value){const model=models.get(id);if(model)model.keyboardFocused=value&&event.currentTarget.matches(":focus-visible");}
function pointerAllowed(id){const activity=draggableActivity(id);return ["yard","bedroom"].includes(habitatRoom.value)&&!habitant(id).sleeping&&(!props.habitat?.roaming?.[id]||activity?.source==="roam")&&(props.habitat?.journey?.id!==id||activity?.source==="manual")&&!(habitatRoom.value==="bedroom"&&props.habitatBusy)&&!["leaving","entering","returning"].includes(weatherShelter(id)?.phase)&&!props.disabled;}
// Resolve overlapping transparent buttons by the nearest visible sprite center.
function captureActivityPointer(event){
 const direct=event.target.closest?.(".pet-character");if(gesture||event.button!==0||!event.isPrimary||!direct)return;
 let nearest=null;
 for(const model of models.values()){
  if(!pointerAllowed(model.id))continue;
  const node=nodes.get(model.id)?.querySelector?.(".pet-character"),rect=node?.querySelector?.(".pet-visual")?.getBoundingClientRect();
  if(!rect||event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)continue;
  const distance=Math.hypot(event.clientX-(rect.left+rect.right)/2,event.clientY-(rect.top+rect.bottom)/2);
  if(!nearest||distance<nearest.distance||distance===nearest.distance&&node===direct)nearest={model,node,distance};
 }
 if(!nearest||nearest.node===direct)return;
 event.preventDefault();event.stopPropagation();beginPointer(nearest.model.pet,{button:event.button,isPrimary:event.isPrimary,pointerId:event.pointerId,clientX:event.clientX,clientY:event.clientY,currentTarget:nearest.node});
}
function beginPointer(item,event){
  if(!pointerAllowed(item.id)||gesture||event.button!==0||!event.isPrimary)return;
  suppressClick=null;const model=models.get(item.id);if(!model)return;
  const activity=draggableActivity(item.id),rect=(activity?event.currentTarget.querySelector?.(".pet-visual")?.getBoundingClientRect():null)||event.currentTarget.getBoundingClientRect?.(),ratio=(point,start,length)=>length?Math.max(0,Math.min(1,(point-start)/length)):.5;
  gesture={id:item.id,item,pointerId:event.pointerId,node:event.currentTarget,startX:event.clientX,startY:event.clientY,origin:{x:model.x,y:model.y},activity,activityPaused:false,scope:props.interactionScope,room:habitatRoom.value,grabX:ratio(event.clientX,rect?.left,rect?.width),grabY:ratio(event.clientY,rect?.top,rect?.height),moved:false};
  model.target=null;model.waitUntil=performance.now()+2000;
  try{event.currentTarget.setPointerCapture(event.pointerId);}catch{gesture=null;}
}
function roomDragPayload(current,event,phase){return {phase,room:current.room,activity:current.activityPaused?current.activity:undefined,petId:current.id,item:current.item,scope:current.scope,size:layout.value.size,clientX:event?.clientX??current.startX,clientY:event?.clientY??current.startY,grabX:current.grabX,grabY:current.grabY};}
function movePointer(event){
  if(!gesture||gesture.pointerId!==event.pointerId)return;
  if(!pointerAllowed(gesture.id)||gesture.activity&&!matchesDraggedActivity(gesture)||gesture.scope!==props.interactionScope||gesture.room!==habitatRoom.value){cancelGesture();return;}
  const model=models.get(gesture.id);if(!model){cancelGesture();return;}
  const dx=event.clientX-gesture.startX,dy=event.clientY-gesture.startY;
  if(!gesture.moved&&Math.hypot(dx,dy)<7)return;
  if(!gesture.moved){
   if(gesture.activity){let held=null;emit("yard-activity-drag",{phase:"start",activity:gesture.activity,done:value=>{held=value;}});if(!held){cancelGesture();return;}gesture.activity=held;gesture.activityPaused=true;}
   closeActions(false);gesture.moved=true;draggingId.value=model.id;emit("dragging",true);
  }
  event.preventDefault();Object.assign(model,clampYardPosition({x:gesture.origin.x+dx,y:gesture.origin.y+dy},layout.value.bounds));paint(model,false,true);
  if(props.habitat)emit("room-drag",roomDragPayload(gesture,event,"move"));
}
function releaseCapture(current){try{if(current.node.hasPointerCapture(current.pointerId))current.node.releasePointerCapture(current.pointerId);}catch{}}
function restoreGesture(current,model){if(!model||current.scope!==props.interactionScope||current.activity&&!matchesDraggedActivity(current))return;Object.assign(model,current.activity?current.origin:habitant(model.id).sleeping?stationPoint(model.id):clampYardPosition(current.origin,layout.value.bounds));model.target=null;model.waitUntil=performance.now()+1500;paint(model,false,true);}
function endPointer(event){
  if(!gesture||gesture.pointerId!==event.pointerId)return;
  if(!pointerAllowed(gesture.id)||gesture.activity&&!matchesDraggedActivity(gesture)||gesture.scope!==props.interactionScope||gesture.room!==habitatRoom.value){cancelGesture();return;}
  const current=gesture;gesture=null;const model=models.get(current.id),wasDrag=current.moved;
  draggingId.value="";if(wasDrag)emit("dragging",false);releaseCapture(current);
  if(!model||!wasDrag)return;
  suppressClick={id:model.id,until:performance.now()+800};
  let finished=false;const finish=kind=>{if(finished)return;finished=true;
    if(!pointerAllowed(current.id)||current.scope!==props.interactionScope){restoreGesture(current,model);if(current.activityPaused)emit("yard-activity-drag",{phase:"cancel",activity:current.activity});return;}
    if(current.activityPaused){restoreGesture(current,model);if(kind!=="activity-drop")emit("yard-activity-drag",{phase:"cancel",activity:current.activity});return;}
    if(kind!==current.room){restoreGesture(current,model);if(current.room==="yard"&&kind==="bedroom")saveAnchor(model);return;}
    const others=[...models.values()].filter(other=>other.id!==model.id);
    Object.assign(model,current.room==="bedroom"?bedroomFreePoint(model,bedroomEnvironment.value,others):nearestYardSpace(model,others,layout.value));
    if(current.room==="bedroom"){model.bedroomDragged=true;model.bedroomFixed=false;}
    model.target=null;model.waitUntil=performance.now()+2500;if(weatherShelter(model.id))emit("weather-control",model.id);emit("pet-handled",model.id);paint(model,false,true);saveAnchor(model);
    if(current.room==="yard"){
      respond(model.pet,model.pet.sick?"gentle":"greet",[model.pet.stage==="egg"?"在这里安静孵化，等我慢慢醒来。":"换个位置，陪你在院子里待一会儿。"]);
      void nextTick().then(()=>{if(mounted&&current.scope===props.interactionScope&&!props.disabled&&(!props.selectionDisabled||isClassicCompanion(model.pet))&&!isSelected(model.pet))selectItem(model.pet);});
    }
  };
  if(props.habitat)emit("room-drag",{...roomDragPayload(current,event,"end"),finish});
  if(!finished)finish(current.room==="yard"?"yard":"cancel");
}
function cancelGesture(event){
  if(!gesture||(event?.pointerId!==undefined&&event.pointerId!==gesture.pointerId))return;
  const current=gesture;gesture=null;draggingId.value="";restoreGesture(current,models.get(current.id));
  if(current.activityPaused)emit("yard-activity-drag",{phase:"cancel",activity:current.activity});
  if(current.moved){suppressClick={id:current.id,until:performance.now()+800};emit("dragging",false);if(props.habitat)emit("room-drag",roomDragPayload(current,null,"cancel"));}releaseCapture(current);
}
function yardActivityDropTarget(p){
 if(habitatRoom.value!=="yard"||p.scope!==props.interactionScope)return null;
 const rect=canvas.value?.getBoundingClientRect();if(!rect)return null;
 const kind=petYardActivityAt({x:p.clientX-rect.left,y:p.clientY-rect.top},layout.value);if(!kind)return null;
 const item=[...props.pets,...(props.classicCompanions?CLASSIC_PETS:[])].find(item=>item.id===p.petId);if(!item)return null;
 const reason=item.stage==="egg"?"神秘蛋暂不能参与景观活动":habitant(item.id).sleeping?"睡着的伙伴需要先叫醒":props.disabled||props.habitatBusy?"正在照料或互动，请稍后再来":kind==="splash"&&weatherWet.value?"雨雪或大风天气暂不戏水":kind==="bench"&&weatherWet.value?"雨雪或大风天气长凳暂不开放":!petYardFreeSlots(props.habitat,kind,[item.id]).length?PET_YARD_ACTIVITIES[kind].name+"已满（3/3），先拖出一位伙伴":"";
 return {kind,allowed:!reason,reason};
}
function yardDropTarget(){const rect=canvas.value?.getBoundingClientRect();if(!rect)return null;return {left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,floorTop:rect.top+layout.value.bounds.minY+layout.value.spotHeight-28};}
async function placePetInYard(id,drop){
  if(habitatRoom.value!=="yard"||drop.scope!==props.interactionScope||!population.value.some(p=>p.id===id))return false;
  if(!keepClassics.value||!isClassicCompanion(population.value.find(p=>p.id===id)))yardPage.value=yardPageForPet(pagedPopulation.value,id,pageCapacity.value);await nextTick();
  if(!mounted||drop.scope!==props.interactionScope||habitatRoom.value!=="yard"||habitant(id).room!=="yard")return false;
  reconcile();const model=models.get(id),rect=canvas.value?.getBoundingClientRect();if(!model||!rect)return false;
  const l=layout.value,point={x:drop.clientX-rect.left-(l.spotWidth-l.size)/2-drop.grabX*l.size,y:drop.clientY-rect.top-(l.spotHeight-l.size-28)-drop.grabY*l.size};
  Object.assign(model,nearestYardSpace(clampYardPosition(point,l.bounds),[...models.values()].filter(other=>other.id!==id),l));model.target=null;model.waitUntil=performance.now()+2500;paint(model,false,true);saveAnchor(model);suppressClick={id,until:performance.now()+800};return true;
}
function bedroomDropTargets(){
 if(habitatRoom.value!=="bedroom")return null;const rect=canvas.value?.getBoundingClientRect();if(!rect)return null;
 const nests=Array.from(sceneRoot.value?.querySelectorAll(".room-station.nest")||[]).flatMap(node=>{const r=node.querySelector(".nest-cover")?.getBoundingClientRect(),p=node.querySelector(".nest-pillow")?.getBoundingClientRect();return r?[{id:node.dataset.stationId,left:r.left-5,right:r.right+5,top:(p?.top??r.top)-5,bottom:r.bottom+8}]:[];});
 return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,floorTop:rect.top+Math.max(70,bedroomEnvironment.value.bounds.minY+layout.value.spotHeight-layout.value.size-28),nests};
}
function restoreDropPage(page,scope){if(scope===props.interactionScope&&habitatRoom.value==="bedroom")yardPage.value=Math.max(0,Math.min(yardPageCount.value-1,page));}
async function prepareBedroomDrop(id,scope){
 if(!mounted||scope!==props.interactionScope||habitatRoom.value!=="bedroom"||!population.value.some(p=>p.id===id))return false;
 yardPage.value=yardPageForPet(pagedPopulation.value,id,pageCapacity.value);await nextTick();return mounted&&scope===props.interactionScope&&habitatRoom.value==="bedroom";
}
async function placePetInBedroom(id,drop){
 if(!await prepareBedroomDrop(id,drop.scope)||habitant(id).room!=="bedroom")return false;
 reconcile();const model=models.get(id),rect=canvas.value?.getBoundingClientRect();if(!model||!rect)return false;
 if(habitant(id).sleeping||drop.target==="nest"&&model.pet.stage==="egg"){Object.assign(model,stationPoint(id));model.bedroomFixed=true;if(model.pet.stage==="egg"){model.bedroomDragged=false;delete anchors[id];persistPlacement();}}
 else{const l=layout.value,point=drop.entry?{x:(l.bounds.minX+l.bounds.maxX)/2,y:l.bounds.minY+(l.bounds.maxY-l.bounds.minY)*.6}:{x:drop.clientX-rect.left-(l.spotWidth-l.size)/2-drop.grabX*l.size,y:drop.clientY-rect.top-(l.spotHeight-l.size-28)-drop.grabY*l.size};Object.assign(model,bedroomFreePoint(point,bedroomEnvironment.value,[...models.values()].filter(other=>other.id!==id)));model.bedroomDragged=true;model.bedroomFixed=false;saveAnchor(model);}
 model.target=null;model.waitUntil=performance.now()+2500;paint(model,false,true);suppressClick={id,until:performance.now()+800};return true;
}
function moveByKey(item,event){
  if(habitatRoom.value!=="yard"||props.habitat?.journey?.id===item.id||props.habitat?.roaming?.[item.id])return;
  closeActions(false);const model=models.get(item.id);if(!model)return;if(weatherShelter(item.id))emit("weather-control",item.id);const step=event.shiftKey?36:16,offset={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[event.key];
  const target=clampYardPosition({x:model.x+offset[0],y:model.y+offset[1]},layout.value.bounds),others=[...models.values()].filter(other=>other.id!==model.id);
  const result=advanceYardPosition(model,target,step*10,100,layout.value,others);model.target=null;model.waitUntil=performance.now()+2500;model.keyboardFocused=true;
  if(result.blocked){respond(item,"content",["旁边有伙伴啦，换个方向挪动吧。"]);return;}
  model.x=result.x;model.y=result.y;emit("pet-handled",model.id);paint(model,false,true);
  anchors[model.id]=normalizeYardPosition(model,layout.value.bounds);window.clearTimeout(placementTimer);placementTimer=window.setTimeout(persistPlacement,250);
}
function gatherPets(){
  if(props.habitat){if(props.disabled||props.gatherDisabled||gesture||props.habitat.gathering||!["yard","bedroom"].includes(habitatRoom.value))return;closeActions(false);emit("habitat-gather",{room:habitatRoom.value,scope:props.interactionScope});return;}
  if(habitatRoom.value!=="yard"||props.habitatBusy)return;
  if(props.disabled||gesture)return;closeActions(false);const homes=yardHomePositions(pagePets.value,layout.value);
  for(const home of homes){const model=models.get(home.id);if(model&&!weatherShelter(model.id)){Object.assign(model,home);model.target=null;model.waitUntil=performance.now()+3000;anchors[model.id]=normalizeYardPosition(model,layout.value.bounds);emit("pet-handled",model.id);paint(model,false,true);}}
  persistPlacement();
}
async function arrangeGathered(ids,scope){
 await nextTick();if(!mounted||scope!==props.interactionScope||!["yard","bedroom"].includes(habitatRoom.value))return 0;
 reconcile();const room=habitatRoom.value,l=layout.value,eligible=new Set(ids.filter(id=>{const p=population.value.find(p=>p.id===id),r=habitant(id);return p&&p.stage!=="egg"&&r.room===room&&!r.sleeping&&props.habitat?.journey?.id!==id&&!props.habitat?.roaming?.[id];})),seen=new Set();
 for(let page=0;page<yardPageCount.value;page++){
  const items=[...pagedPopulation.value.slice(page*pageCapacity.value,(page+1)*pageCapacity.value),...(keepClassics.value?classicPopulation.value:[])],moving=items.filter(p=>eligible.has(p.id)&&!seen.has(p.id)).map(p=>p.id),set=new Set(moving),defaults=room==="bedroom"?petBedroomStations(items,l):yardHomePositions(items,l);
  const occupied=items.filter(p=>!set.has(p.id)&&habitant(p.id).room===room).map(p=>models.get(p.id)||restoreYardPosition(anchors[p.id],l.bounds)||defaults.find(point=>point.id===p.id));
  for(const point of petGatherPositions(items,l,{room,ids:moving,records:props.habitat?.records||{},occupied})){seen.add(point.id);anchors[point.id]=normalizeYardPosition(point,l.bounds);const m=models.get(point.id);if(!m)continue;const node=nodes.get(m.id);if(node)setMovementTransition(node,"transform .4s ease-in-out");Object.assign(m,point);m.target=null;m.waitUntil=performance.now()+3000;if(room==="bedroom"){m.bedroomDragged=true;m.bedroomFixed=false;}paint(m,false,true);}
 }
 persistPlacement();ensureFrame();return seen.size;
}
function onEscape(event){if(event.key!=="Escape")return;if(gesture){event.preventDefault();cancelGesture();}else if(menuId.value){event.preventDefault();closeActions();}}
function openActions(id,{keyboard=false}={}){
  if(props.disabled||draggingId.value)return;const item=population.value.find(p=>p.id===id);if(!item)return;
  if(!isClassicCompanion(item)&&!isSelected(item)&&props.selectionDisabled){respond(item,"content",["小屋正在同步，稍后再打开我的操作吧。"]);return;}
  menuId.value=id;menuKeyboard.value=keyboard;deferredFocus=null;
  if(!isSelected(item))selectItem(item);
  void nextTick().then(()=>{if(menuId.value!==id)return;updateMenuTheme();updateMenuPosition();menuRoot.value?.focus({preventScroll:true});});
}
function closeActions(returnFocus=true){
  const id=menuId.value;if(!id)return;const hadFocus=menuRoot.value?.contains(document.activeElement),keyboard=menuKeyboard.value;
  menuId.value="";menuKeyboard.value=false;
  if(returnFocus&&(hadFocus||keyboard)){const button=nodes.get(id)?.querySelector(".pet-character");if(button&&!button.disabled)button.focus({preventScroll:true});else{deferredFocus={id,scope:props.interactionScope};sceneRoot.value?.focus({preventScroll:true});}}
}
function restoreMenuFocus(){
  if(!deferredFocus)return;const target=deferredFocus;deferredFocus=null;
  void nextTick().then(()=>{if(target.scope===props.interactionScope&&document.activeElement===sceneRoot.value){const button=nodes.get(target.id)?.querySelector(".pet-character");if(button&&!button.disabled)button.focus({preventScroll:true});}});
}
function updateMenuTheme(){
  if(!sceneRoot.value)return;const style=getComputedStyle(sceneRoot.value),values={fontFamily:style.fontFamily};
  for(const key of ["bg","panel","soft","ink","muted","line","accent","green","warn","track"]){const name=`--pet-${key}`;values[name]=style.getPropertyValue(name).trim();}
  menuTheme.value=values;
}
function updateMenuPosition(){
  const root=menuRoot.value,model=models.get(menuId.value),world=canvas.value;if(!root||!model||!world)return;
  const r=world.getBoundingClientRect(),l=layout.value,left=r.left+model.x+(l.spotWidth-l.size)/2,top=r.top+model.y+l.spotHeight-l.size-28;
  const anchor={left,top,right:left+l.size,bottom:top+l.size};
  if(anchor.bottom<0||anchor.top>window.innerHeight||anchor.right<0||anchor.left>window.innerWidth){closeActions(false);return;}
  const pos=petMenuPosition(anchor,{width:root.offsetWidth,height:root.offsetHeight},{width:window.innerWidth,height:window.innerHeight},10,props.profileBounds?[props.profileBounds]:[]);
  if(pos.blocked&&props.profileBounds)emit("menu-space-needed");
  root.style.left=`${pos.x}px`;root.style.top=`${pos.y}px`;root.dataset.side=pos.side;root.style.setProperty("--menu-tail-x",`${pos.tailX}px`);root.style.setProperty("--menu-tail-y",`${pos.tailY}px`);
}
function updateBubble(){
  const root=bubbleRoot.value,model=models.get(speaker.value?.id);if(!root||!model)return;
  const l=layout.value,top=canvasView.top+model.y,bottom=top+l.spotHeight;
  if(bottom<0||top>window.innerHeight){root.style.visibility="hidden";return;}root.style.visibility="";
  const visible={minX:Math.max(8,8-canvasView.left),maxX:Math.min(l.width-8,window.innerWidth-canvasView.left-8),minY:Math.max(8,8-canvasView.top),maxY:Math.min(l.height-8,window.innerHeight-canvasView.top-8)};
  if(props.habitat&&habitatRoom.value==="yard")visible.minY=Math.max(visible.minY,64);
  const pos=petBubblePosition(model,l,bubbleSize,visible);root.style.transform=`translate3d(${pos.x}px,${pos.y}px,0)`;root.dataset.side=pos.side;root.style.setProperty("--bubble-tail-x",`${pos.tailX}px`);
}
function captureCanvasView(){const r=canvas.value?.getBoundingClientRect();if(r)canvasView={left:r.left,top:r.top};}
function trackScroll(){captureCanvasView();updateBubble();updateMenuPosition();}
function measureBubble(){captureCanvasView();const root=bubbleRoot.value;if(root?.offsetWidth&&root.offsetHeight)bubbleSize={width:root.offsetWidth,height:root.offsetHeight};updateBubble();}
function outsidePointer(event){if(!menuId.value||menuRoot.value?.contains(event.target)||event.target.closest?.(".pet-character"))return;closeActions(false);}
function menuKeyInteract(event){if(menuReady.value&&["p","g"].includes(event.key.toLowerCase()))keyInteract(menuPet.value,event);}
function menuFocusOut(event){
  const id=menuId.value;if(!id||props.disabled)return;const next=event.relatedTarget;
  if(menuRoot.value?.contains(next)||nodes.get(id)?.contains(next))return;
  window.clearTimeout(focusCheckTimer);
  focusCheckTimer=window.setTimeout(()=>{if(menuId.value===id&&!props.disabled&&!menuRoot.value?.contains(document.activeElement)&&!nodes.get(id)?.contains(document.activeElement))closeActions(false);},0);
}
watch(menuRoot,(node,old)=>{if(old)menuObserver?.unobserve(old);if(node){menuObserver?.observe(node);void nextTick(updateMenuPosition);}});
watch(bubbleRoot,(node,old)=>{if(old)bubbleObserver?.unobserve(old);if(node){bubbleObserver?.observe(node);void nextTick(measureBubble);}});
watch(()=>[speaker.value?.id,speech.value,menuId.value],()=>void nextTick(measureBubble),{flush:"post"});
watch(()=>props.pet?.id,()=>{if(menuId.value&&!props.selectionLoading&&!isClassicCompanion(menuPet.value)&&props.pet?.id!==menuId.value)closeActions(false);});
watch(()=>props.selectedClassicId,()=>{if(menuId.value&&menuPet.value&&!isSelected(menuPet.value)&&!(props.selectionLoading&&!isClassicCompanion(menuPet.value)))closeActions(false);});
watch(()=>props.dark,()=>void nextTick(updateMenuTheme));
watch(()=>props.profileBounds,()=>void nextTick(updateMenuPosition),{flush:"post"});
function paintWeather(){
 if(habitatRoom.value!=="yard")return;
 for(const shelter of Object.values(props.habitat?.shelters||{})){
  const model=models.get(shelter.id);if(!model||gesture?.moved&&gesture.id===shelter.id||props.habitat?.journey?.id===shelter.id)continue;
  let saved=weatherOrigins.get(shelter.id);
  if(!saved||saved.serial!==shelter.serial){const anchor=shelter.phase==="returning"&&anchors[shelter.id]?anchors[shelter.id]:normalizeYardPosition(model,layout.value.bounds);saved={scope:props.interactionScope,serial:shelter.serial,anchor,from:shelter.before.room};weatherOrigins.set(shelter.id,saved);if(shelter.before.room==="yard"&&shelter.phase!=="returning"){anchors[shelter.id]=anchor;persistPlacement();}}
  const node=nodes.get(shelter.id);if(node)setMovementTransition(node,"transform .45s ease-in-out");
  let point;if(shelter.phase==="returning")point=shelter.before.room==="yard"?(restoreYardPosition(anchors[shelter.id],layout.value.bounds)||doorPoint()):doorPoint();
  else if(shelter.place==="pavilion")point=shelter.phase==="leaving"?petYardActivityPoint("pavilion",layout.value,{entrance:true}):petYardShelterPoint(shelter.slot,layout.value);
  else point=doorPoint();
  if(point){Object.assign(model,{x:point.x,y:point.y});model.target=null;paint(model,["leaving","entering","returning"].includes(shelter.phase),true);}
 }
 for(const [id,saved] of weatherOrigins){if(props.habitat?.shelters?.[id])continue;weatherOrigins.delete(id);const model=models.get(id);if(!model||saved.scope!==props.interactionScope||props.habitat?.weatherManual?.[id]||saved.from!=="yard")continue;const point=restoreYardPosition(saved.anchor,layout.value.bounds);if(point){Object.assign(model,point);model.target=null;paint(model,false,true);}}
}
function socialContext(){const l=layout.value;return {ids:habitatRoom.value==="yard"?[...models.keys()]:[],positions:Object.fromEntries([...models].map(([id,m])=>[id,{x:m.x,y:m.y}])),canChase:l.bounds.maxX-l.bounds.minX>=l.size*2.8&&l.bounds.maxY-l.bounds.minY>=l.size*1.2,canWalk:l.bounds.maxX-l.bounds.minX>=l.size*.9};}
function protectedPetIds(){return [...new Set([...hovered,...[...models.values()].filter(m=>m.keyboardFocused).map(m=>m.id),...(menuId.value?[menuId.value]:[]),...(gesture?[gesture.id]:[])])];}
function paintRoaming(){
 const moves=props.habitat?.roaming||{};
 for(const move of Object.values(moves)){
  const model=models.get(move.id);if(!model||gesture?.moved&&gesture.id===move.id)continue;let saved=roamOrigins.get(move.id);
  if(!saved||saved.serial!==move.serial){saved={serial:move.serial,scope:props.interactionScope,from:move.from,activity:!!move.activity,socialKind:move.socialKind||"",anchor:move.phase==="leaving"?normalizeYardPosition(model,layout.value.bounds):move.activity?(anchors[move.id]||normalizeYardPosition(model,layout.value.bounds)):null,phase:""};roamOrigins.set(move.id,saved);if(saved.anchor){anchors[move.id]=saved.anchor;persistPlacement();}}
  const node=nodes.get(move.id);model.target=null;
  if(move.groupId&&!move.activity&&habitatRoom.value==="yard"){
   if(!socialGroups.has(move.groupId)){const members=Object.values(moves).filter(m=>m.groupId===move.groupId).sort((a,b)=>a.slot-b.slot);socialGroups.set(move.groupId,{started:performance.now(),origins:members.map(m=>{const p=models.get(m.id)||restoreYardPosition(anchors[m.id],layout.value.bounds)||model;return {x:p.x,y:p.y};})});}
   if(move.phase==="returning"){if(!saved.scatter)saved.scatter=nearestYardSpace({x:model.x+(move.slot===0?-1:1)*layout.value.size*.28,y:model.y},[...models.values()].filter(m=>m.id!==move.id),layout.value);if(node)setMovementTransition(node,"transform .4s ease-in-out");Object.assign(model,saved.scatter);paint(model,false,true);}else{if(node)setMovementTransition(node,"none");ensureFrame();}
   saved.phase=move.phase;continue;
  }
  if(move.activity&&habitatRoom.value==="yard"){
   const target=move.phase==="returning"?(move.from!=="yard"?doorPoint():nearestYardSpace(restoreYardPosition(saved.anchor||anchors[move.id],layout.value.bounds)||model,[...models.values()].filter(other=>other.id!==move.id),layout.value)):petYardActivityPoint(move.action,layout.value,{entrance:move.phase==="leaving",slot:move.slot,count:move.seatCount||(move.groupId?2:1)});
   if(node)setMovementTransition(node,(!saved.phase&&move.phase==="acting")?"none":"transform .45s ease-in-out");
   if(target){Object.assign(model,{x:target.x,y:target.y});model.waitUntil=performance.now()+1200;paint(model,move.phase!=="acting",true);}saved.phase=move.phase;continue;
  }
  if(move.phase==="leaving"){
   if(node)setMovementTransition(node,"transform .45s ease-in-out");
   Object.assign(model,move.from===move.to&&move.sleeping?stationPoint(move.id):doorPoint());paint(model,true,true);
  }else if(move.phase==="entering"&&saved.phase!=="entering"){
   if(node)setMovementTransition(node,"none");Object.assign(model,move.from===move.to&&move.sleeping?stationPoint(move.id):doorPoint());paint(model,false,true);
   void nextTick(()=>requestAnimationFrame(()=>{const current=props.habitat?.roaming?.[move.id];if(!mounted||saved.scope!==props.interactionScope||current?.serial!==move.serial||current.phase!=="entering")return;
    const target=habitatRoom.value==="bedroom"?(move.sleeping||move.bedtime&&model.pet.stage==="egg"?stationPoint(move.id):roomArrivalPoint(move.id)):nearestYardSpace(restoreYardPosition(anchors[move.id],layout.value.bounds)||doorPoint(),[...models.values()].filter(m=>m.id!==move.id),layout.value);
    if(node)setMovementTransition(node,"transform .5s ease-in-out");Object.assign(model,target);model.waitUntil=performance.now()+1500;if(!move.sleeping)saveAnchor(model);paint(model,true,true);
   }));
  }
  saved.phase=move.phase;
 }
 for(const [id,saved]of roamOrigins){if(moves[id])continue;roamOrigins.delete(id);const model=models.get(id);if(!model||saved.scope!==props.interactionScope||weatherShelter(id)||props.habitat?.journey?.id===id)continue;const node=nodes.get(id);if(node)setMovementTransition(node,"none");
  if(saved.anchor&&habitant(id).room===habitatRoom.value&&!habitant(id).sleeping){const origin=["chase","walk"].includes(saved.socialKind)?model:restoreYardPosition(saved.anchor,layout.value.bounds);Object.assign(model,(saved.activity||saved.socialKind)?nearestYardSpace(origin,[...models.values()].filter(other=>other.id!==id),layout.value):origin);model.target=null;model.waitUntil=performance.now()+1200;if(saved.activity||saved.socialKind)saveAnchor(model);paint(model,false,true);}
 }
 for(const id of socialGroups.keys())if(!Object.values(moves).some(m=>m.groupId===id))socialGroups.delete(id);
}
watch(()=>JSON.stringify(props.habitat?.roaming||{}),()=>void nextTick(()=>{reconcile();paintJourney();paintWeather();paintRoaming();}),{flush:"post"});
watch(()=>JSON.stringify(props.habitat?.shelters||{}),()=>{
 const hasShelters=Object.keys(props.habitat?.shelters||{}).length>0;
 if(hasShelters&&!weatherEpisode){weatherEpisode=true;weatherPageBefore=yardPage.value;weatherPageManual=false;}
 if(!hasShelters&&weatherEpisode){weatherEpisode=false;if(!weatherPageManual&&weatherPageBefore!==null)yardPage.value=Math.min(weatherPageBefore,yardPageCount.value-1);weatherPageBefore=null;weatherPageManual=false;}
 void nextTick(()=>{reconcile();paintJourney();paintWeather();});
},{flush:"post"});
function paintJourney(){const j=props.habitat?.journey;if(!j){const saved=activityReturn;activityReturn=null;if(saved?.scope===props.interactionScope&&saved.from==="yard"&&habitatRoom.value==="yard"){const model=models.get(saved.id),point=restoreYardPosition(saved.anchor,layout.value.bounds);if(model&&point){Object.assign(model,point);model.target=null;paint(model,false,true);}}return;}const model=models.get(j.id);if(!model||gesture?.moved&&gesture.id===j.id)return;const node=nodes.get(j.id),phase=j.phase,serial=j.serial,token=j.token;model.target=null;
 if(j.activity&&habitatRoom.value==="yard"){
  if(activitySerial!==serial){activitySerial=serial;if(j.before.room==="yard"&&phase!=="returning"){anchors[j.id]=normalizeYardPosition(model,layout.value.bounds);persistPlacement();}activityReturn={id:j.id,scope:props.interactionScope,from:j.before.room,anchor:anchors[j.id]};}
  if(node)setMovementTransition(node,j.skipTravel?"none":"transform .45s ease-in-out");
  const target=phase==="returning"?(j.before.room==="yard"?(restoreYardPosition(anchors[j.id],layout.value.bounds)||doorPoint()):doorPoint()):petYardActivityPoint(j.action,layout.value,{entrance:phase==="leaving"});
  if(target){
   if(phase==="entering"&&j.before.room!=="yard"){
    if(node)setMovementTransition(node,"none");Object.assign(model,doorPoint());paint(model,false,true);
    void nextTick(()=>requestAnimationFrame(()=>{const current=props.habitat?.journey;if(!mounted||current?.serial!==serial||current.token!==token||current.phase!=="entering")return;if(node)setMovementTransition(node,j.skipTravel?"none":"transform .45s ease-in-out");Object.assign(model,{x:target.x,y:target.y});paint(model,true,true);}));
   }else{Object.assign(model,{x:target.x,y:target.y});paint(model,["leaving","entering","returning"].includes(phase),true);}
  }return;
 }
 if(node)setMovementTransition(node,"transform .4s linear");if(habitatRoom.value==="care"&&j.from==="care"&&j.to==="care"){const zone=phase==="returning"?j.before.zone:j.zone,station=roomStations.value.find(s=>s.zone===zone&&(!s.occupantId||s.occupantId===j.id))||roomStations.value.find(s=>s.zone===zone);if(station){Object.assign(model,{x:station.x,y:station.y});paint(model,phase==="leaving"||phase==="returning",true);}return;}if(phase==="leaving"||phase==="returning"){Object.assign(model,doorPoint());paint(model,true,true);}else if(phase==="entering"){Object.assign(model,doorPoint());paint(model,false,true);void nextTick(()=>requestAnimationFrame(()=>{const current=props.habitat?.journey;if(!mounted||current?.serial!==serial||current.token!==token||current.phase!=="entering")return;Object.assign(model,habitatRoom.value==="yard"?(restoreYardPosition(anchors[j.id],layout.value.bounds)||doorPoint()):roomArrivalPoint(j.id));paint(model,true,true);}));}else if(habitatRoom.value!=="yard"){Object.assign(model,roomArrivalPoint(j.id));paint(model,false,true);}}
watch(()=>[habitatRoom.value,props.habitat?.journey?.phase,props.habitat?.journey?.serial],()=>{if(placementRoom===habitatRoom.value&&props.habitat?.journey?.phase==="leaving"){for(const model of models.values())if(saveablePosition(model))anchors[model.id]=normalizeYardPosition(model,layout.value.bounds);persistPlacement();}if(placementRoom!==habitatRoom.value){clearReaction();closeActions(false);cancelGesture();models.clear();hovered.clear();previousLayout=null;restorePlacement();}void nextTick(()=>{reconcile();paintJourney();});},{flush:"post"});
watch(()=>props.habitat?.activityDrag?.dragToken,()=>void nextTick(()=>{paintJourney();paintRoaming();paintWeather();}));
watch(layout,()=>{cancelGesture();reconcile();paintJourney();paintWeather();},{flush:"post"});
watch(()=>props.pets,items=>{for(const item of items){const model=models.get(item.id);if(model)model.pet=item;}});
watch(()=>props.pets.map(item=>`${item.id}:${item.stage}:${!!item.sick}`).join("|"),reconcile,{flush:"post"});
watch(()=>props.interactionScope,()=>{cancelGesture();models.clear();weatherOrigins.clear();roamOrigins.clear();weatherEpisode=false;weatherPageBefore=null;weatherPageManual=false;hovered.clear();previousLayout=null;restorePlacement();void nextTick(reconcile);});
watch(()=>[props.active,props.disabled,walkingEnabled.value],()=>{if(!props.active||props.disabled){cancelGesture();stopFrame();}else{measure();if(!walkingEnabled.value&&!hasSocialMotion())stopFrame();else ensureFrame();}});
onMounted(()=>{mounted=true;restorePlacement();measure();reconcile();observer=new ResizeObserver(measure);observer.observe(canvas.value);menuObserver=new ResizeObserver(updateMenuPosition);bubbleObserver=new ResizeObserver(measureBubble);if(bubbleRoot.value)bubbleObserver.observe(bubbleRoot.value);window.addEventListener("resize",measure);window.addEventListener("scroll",trackScroll,true);window.addEventListener("pointerdown",outsidePointer,true);window.addEventListener("keydown",onEscape);window.addEventListener("blur",cancelGesture);});
onBeforeUnmount(()=>{closeActions(false);cancelGesture();rememberBedroomPositions();persistPlacement();mounted=false;stopFrame();window.clearTimeout(focusCheckTimer);observer?.disconnect();menuObserver?.disconnect();bubbleObserver?.disconnect();window.clearTimeout(placementTimer);window.removeEventListener("resize",measure);window.removeEventListener("scroll",trackScroll,true);window.removeEventListener("pointerdown",outsidePointer,true);window.removeEventListener("keydown",onEscape);window.removeEventListener("blur",cancelGesture);nodes.clear();models.clear();});
</script>

<template>
  <div ref="sceneRoot" class="pet-scene pet-yard" tabindex="-1" :class="[{ 'is-paused': !active, 'is-expanded': expanded, 'is-immersive': fitToFrame, 'is-interior': habitatRoom!=='yard', 'is-room-panel': roomPanel, 'has-room-tabs': !!habitat }, `action-${action}`]" role="group" :aria-label="`${habitat ? petRoomName(habitatRoom) : '宠物院子'}，当前${pageResidents.length}位伙伴`">
    <div class="yard-toolbar"><div class="yard-title"><Users :size="16" aria-hidden="true" /><div v-if="habitat" class="habitat-tabs" role="tablist" aria-label="宠物活动区域" @keydown="habitatTabKey"><button v-for="room in PET_ROOMS" :id="habitatTabsId+'-'+room.id" :key="room.id" type="button" class="habitat-tab" role="tab" :aria-selected="habitatRoom===room.id" :aria-controls="habitatTabsId+'-panel'" :tabindex="habitatRoom===room.id?0:-1" @click="chooseHabitatRoom(room.id)">{{ room.name }}</button></div><template v-else><span class="yard-title-text">伙伴的院子</span><span class="yard-title-short">院子</span></template><small :title="classicPopulation.length ? `养成 ${nativePopulation.length} 只 · 经典 ${classicPopulation.length} 位` : undefined">{{ population.length }} {{ habitatRoom==='bedroom'?'窝':'只' }}</small></div><div class="yard-tools"><template v-if="roomPanel"><button v-if="habitatRoom==='bedroom'" class="bedroom-walking-toggle" type="button" :disabled="disabled" :aria-pressed="walkingEnabled" :aria-label="walkingEnabled?'暂停卧室漫步':'开启卧室漫步'" @click="toggleWalking"><Pause v-if="walkingEnabled" :size="15" aria-hidden="true"/><Play v-else :size="15" aria-hidden="true"/><span>{{ walkingEnabled?'暂停漫步':'开始漫步' }}</span></button><button class="gather-button" type="button" :disabled="disabled || gatherDisabled || !!draggingId || !!habitat?.gathering" :aria-label="'集合到'+(habitatRoom==='bedroom'?'卧室':'院子')" :title="'召集清醒伙伴到'+(habitatRoom==='bedroom'?'卧室':'院子')+'，睡眠和照料保持原状'" @click="gatherPets"><Move :size="15" aria-hidden="true"/><span>{{ habitat?.gathering?'集合中':'集合' }}</span></button><slot name="room-controls"></slot></template><template v-else><button v-if="needyCount" type="button" :disabled="careDisabled" :aria-label="`寻找需要照料的伙伴，共${needyCount}只`" @click="emit('find-needy')"><HeartPulse :size="15" aria-hidden="true" /><span>待照料 {{ needyCount }}</span><small class="yard-needy-count" aria-hidden="true">{{ needyCount }}</small></button><button type="button" :disabled="disabled || habitatRoom==='care'" :aria-pressed="walkingEnabled" :aria-label="habitatRoom==='bedroom'?(walkingEnabled?'暂停卧室漫步':'开启卧室漫步'):(walkingEnabled ? '暂停宠物漫步' : '开启宠物漫步')" @click="toggleWalking"><Pause v-if="walkingEnabled" :size="15" aria-hidden="true" /><Play v-else :size="15" aria-hidden="true" /><span>{{ walkingEnabled ? '暂停漫步' : '开始漫步' }}</span></button><button class="gather-button" type="button" :disabled="disabled || gatherDisabled || !!draggingId || !!habitat?.gathering" :aria-label="'集合到'+(habitatRoom==='bedroom'?'卧室':'院子')" :title="'召集清醒伙伴到'+(habitatRoom==='bedroom'?'卧室':'院子')+'，睡眠和照料保持原状'" @click="gatherPets"><Move :size="15" aria-hidden="true"/><span>{{ habitat?.gathering?'集合中':'集合' }}</span></button><button type="button" :aria-pressed="expanded" :aria-label="expanded ? '收起放大的院子' : '放大院子'" @click="expanded = !expanded"><Minimize2 v-if="expanded" :size="15" aria-hidden="true" /><Maximize2 v-else :size="15" aria-hidden="true" /><span>{{ expanded ? '收起' : '放大' }}</span></button></template></div></div>
    <!-- 窄屏为领养引导单独留一行，天气和资料按钮继续以院子画布为定位边界。 -->
    <div v-if="showInvitation && separateInvitation && $slots.empty" class="pet-invite-row">
      <slot name="empty"></slot>
    </div>
    <div ref="canvas" class="yard-canvas" :id="habitat?habitatTabsId+'-panel':undefined" :role="habitat?'tabpanel':undefined" :aria-labelledby="habitat?habitatTabsId+'-'+habitatRoom:undefined" :tabindex="habitat?0:undefined" :style="canvasStyle">
      <PetRoomInterior :drop-pet-id="bedroomDropId" :drop-sleeping="bedroomDropSleeping" v-if="habitatRoom!=='yard'" :room="habitatRoom" :width="layout.width" :height="layout.height" :paged="yardPageCount>1" :slots="roomStations" :records="habitat?.records" :size="layout.size" :dark="dark" @recall="emit('habitat-recall',$event)" @navigate="changeHabitatView" />
      <div class="yard-sky" aria-hidden="true"><span class="yard-sun"></span><span class="yard-cloud first"></span><span class="yard-cloud second"></span><svg v-if="garden.rainbow" class="yard-rainbow" viewBox="0 0 64 32" shape-rendering="crispEdges" data-easter-egg="rainbow"><path fill="#d79a9d" d="M4 28V16h8V8h8V4h24v4h8v8h8v12H4z"/><path fill="#e2c88c" d="M8 28V18h8v-8h8V8h16v2h8v8h8v10H8z"/><path fill="#a9c6a1" d="M12 28V20h8v-8h24v8h8v8H12z"/><path fill="#a4bdd5" d="M16 28V22h8v-6h16v6h8v6H16z"/><path fill="var(--yard-sky)" d="M22 32V24h6v-4h8v4h6v8z"/></svg><i v-for="i in garden.stars" :key="i" class="yard-star" :style="{left:(24 + (i*13)%63)+'%',top:(12+(i%4)*22)+'px','--i':i}" data-easter-egg="stars"></i></div>
      <div class="yard-lawn" aria-hidden="true"></div><div class="yard-path" aria-hidden="true"></div><div class="yard-fence" aria-hidden="true"></div>
      <PetHouseEntrance v-if="habitatRoom==='yard'" :interactive="!!habitat" :egg-lamp="garden.eggLamp" @enter="changeHabitatView('bedroom')" />
      <svg class="yard-tree left" viewBox="0 0 64 80" shape-rendering="crispEdges" aria-hidden="true"><path fill="var(--yard-trunk,#9d866a)" d="M27 38h10v40H27z"/><path fill="var(--yard-leaf,#90ad82)" d="M19 6h26v7h9v10h7v21h-8v9H12v-9H4V24h8V13h7z"/><path fill="var(--yard-leaf-light,#b1c493)" d="M20 12h21v6H20v10H10v-8h10z"/></svg>
      <svg class="yard-tree right" viewBox="0 0 64 80" shape-rendering="crispEdges" aria-hidden="true"><path fill="var(--yard-trunk,#9d866a)" d="M27 38h10v40H27z"/><path fill="var(--yard-leaf,#90ad82)" d="M19 6h26v7h9v10h7v21h-8v9H12v-9H4V24h8V13h7z"/><path fill="var(--yard-leaf-light,#b1c493)" d="M20 12h21v6H20v10H10v-8h10z"/><path fill="#dbb58a" d="M42 31h6v6h-6zM18 38h5v5h-5z"/></svg>
      <PetYardScenery v-if="habitat && habitatRoom==='yard'" :width="layout.width" :height="layout.height" :horizon="layout.horizon || 112" :dark="dark"  :drop-target="activityDrop" :pet-count="population.length" :weather-wet="weatherWet" :weather-severe="climate.severe" :shelters="pavilionShelters" :selected-name="yardSceneName" :can-interact="!!yardActivityTarget && yardActivityTarget.stage!=='egg' && !careDisabled && !habitatBusy" :activity="yardSelectedActivity" :activities="yardActivities" :occupancy="yardOccupancy" :activity-points="pavilionActivityPoints" :activity-point="yardActivityPoint" @activity="useYardPlace" @finish="finishYardActivity" />
      <PetYardWeather v-if="habitat && habitatRoom==='yard'" :weather="weather" :fresh="weatherFresh" :loading="weatherLoading" :test-code="weatherTestCode" :test-disabled="weatherTestDisabled" :auto="autoWeather" :width="layout.width" :height="layout.height" :horizon="layout.horizon || 112" :shelters="habitat.shelters || {}" @auto="emit('weather-auto',$event)" @refresh="emit('weather-refresh')" @test="emit('weather-test',$event)" />
      <div class="yard-flowers" :style="gardenStyle" aria-hidden="true" data-easter-egg="flowers"><i v-for="flower in garden.flowers" :key="flower.id" :style="{left:flower.x+'px',bottom:flower.y+'px','--flower-color':flower.color}"></i></div><div class="yard-easter-decorations" aria-hidden="true"><i v-for="i in garden.butterflies" :key="'butterfly'+i" class="yard-butterfly" :style="{left:(36+i*15)+'%',top:(132+i*15)+'px','--i':i}" data-easter-egg="butterflies"></i><Heart v-for="i in (garden.healthyHearts ? 2 : 0)" :key="'heart'+i" class="yard-heart-cloud" :size="12" :style="{left:(7+i*3)+'%',top:(6+i*15)+'px','--i':i}" data-easter-egg="healthy-hearts"/><i v-for="i in garden.fireflies" :key="'firefly'+i" class="yard-firefly" :style="{right:(4+(i*7)%35)+'%',bottom:(16+(i%3)*13)+'px','--i':i}" data-easter-egg="fireflies"></i></div>
      <p v-if="speaker && !habitant(speaker.id).sleeping && pageResidents.some(item => item.id === speaker.id)" ref="bubbleRoot" class="pet-speech" :class="{ 'is-muted': menuId === speaker.id }" :data-speaker-id="speaker.id" role="status" aria-live="polite" aria-atomic="true"><strong v-if="population.length > 1">{{ petDisplayName(speaker) }}</strong>{{ speech }}</p>
      <div v-if="showInvitation && !separateInvitation && $slots.empty" class="pet-empty-invite"><slot name="empty"></slot></div>
      <span id="pet-direct-interaction-help" class="pet-interaction-help">点击伙伴打开喂食、洗澡、治疗、摸头和轻互动菜单。清醒的伙伴可在院子或卧室按住拖动，卧室拖到回院子门口或右侧院子可外出，右边缘停留可展开院子；睡眠中不可拖动，可点击叫醒。院子里方向键也可挪动，Shift 加速挪动。Enter 或空格打开操作，P 逗玩，G 招呼；神秘蛋可以轻敲，经典常驻伙伴可逗玩和招呼。拖动时按 Escape 可取消。</span>
      <div v-if="population.length" class="pet-population" @pointerdown.capture="captureActivityPointer">
        <div v-for="(item,index) in pageResidents" :key="item.id" :ref="node=>registerNode(item.id,node)" class="pet-spot" :data-room-roaming="habitat?.roaming?.[item.id]?.phase" :data-social-kind="habitat?.roaming?.[item.id]?.socialKind" :data-social-group="habitat?.roaming?.[item.id]?.groupId" @pointerenter="hoverPet(item.id,true)" @pointerleave="hoverPet(item.id,false)" :class="[{ 'is-selected': isSelected(item), 'is-weather-sheltered': weatherPlaced(item), 'is-yard-place': yardPlaced(item) || weatherPlaced(item), 'is-activity-draggable': !!draggableActivity(item.id), 'is-yard-splash': yardActing(item) && yardAction(item)==='splash', 'is-yard-resting': weatherPlaced(item) || (yardActing(item) && ['pavilion','bench'].includes(yardAction(item))), 'is-sleeping': habitant(item.id).sleeping, 'is-egg': item.stage === 'egg', 'is-sick': item.sick, 'is-close': item.affinity >= 40, 'is-celebrating': isCareTarget(item) && celebration }, `action-${isCareTarget(item) ? action : 'idle'}`, `touch-${movingReaction(item) ? reaction.kind : 'idle'}`]" :style="{ '--pet-index': index, '--yard-activity-scale': weatherPlaced(item) ? petYardShelterPoint(weatherShelter(item.id).slot,layout).scale : yardPlaced(item) ? yardPointFor(item)?.scale : 1 }" :data-yard-activity="yardActing(item) ? yardAction(item) : undefined" :data-bedroom-roaming="bedroomRover(item) ? 'true' : undefined" :data-weather-shelter="weatherShelter(item.id)?.place" :data-shelter-phase="weatherShelter(item.id)?.phase" :data-pet-id="item.id" :data-classic-type="item.classicType">
          <span v-if="habitat?.roaming?.[item.id]?.groupId && !yardPlaced(item)" class="pet-social-mark" :title="'和'+habitat.roaming[item.id].peerName+' · '+(habitat.roaming[item.id].socialKind==='chase'?'互相追逐':'结伴逛游')">{{ habitat.roaming[item.id].socialKind==='chase'?'追逐':'结伴' }} ♡</span>
          <span v-if="habitant(item.id).sleeping" class="pet-sleep-mark" aria-label="睡眠中">z Z</span>
          <svg v-if="weatherWet && weatherShelter(item.id)?.phase==='leaving'" class="pet-weather-umbrella" viewBox="0 0 32 28" aria-hidden="true"><path fill="#655575" d="M14 1h4v3h6v4h4v5h4v5H0v-5h4V8h4V4h6z"/><path fill="#bfa8d8" d="M14 5h4v2h6v4h4v4H4v-4h4V7h6z"/><path fill="#e7d9ef" d="M14 5h4v10h-4z"/><path fill="#655575" d="M15 17h3v8h-3v3H9v-3h6z"/></svg>
          <span class="pet-shadow" aria-hidden="true"></span>
          <button class="pet-character" type="button" :disabled="disabled" :aria-pressed="isSelected(item)" :aria-expanded="menuId === item.id" aria-haspopup="dialog" :aria-controls="menuId === item.id ? 'pet-context-actions' : undefined" :data-pet-id="item.id" :aria-label="petAccessibleLabel(item,isSelected(item))+(draggableActivity(item.id)?'，可拖到院子结束互动':'')+(habitant(item.id).sleeping?'，睡眠中，可点击叫醒，不可拖动':'')" :title="interactionTitle(item)" aria-describedby="pet-direct-interaction-help" @pointerdown="beginPointer(item,$event)" @pointermove="movePointer" @pointerup="endPointer" @pointercancel="cancelGesture" @lostpointercapture="cancelGesture" @focus="focusPet(item.id,$event,true)" @blur="focusPet(item.id,$event,false)" @dragstart.prevent @click="activate(item,$event)" @keydown="keyInteract(item,$event)">
            <span class="pet-visual"><ClassicPetSprite v-if="isClassicCompanion(item)" :character="item.classicType" :size="layout.size" :blinking="habitant(item.id).sleeping || (yardActing(item) && yardAction(item)==='pavilion')" square />
            <PixelPetSprite v-else :species="item.species" :stage="item.stage" :sick="item.sick" :action="isCareTarget(item) ? action : 'idle'" :affinity="item.affinity || 0" :expression="expressionFor(item)" /></span>
            <span v-if="yardActing(item) && yardAction(item)==='splash'" class="yard-water-play" aria-hidden="true"><i class="yard-water-ring"></i><i v-for="drop in 6" :key="drop" class="yard-water-drop" :style="{'--drop':drop}"></i></span>
          </button>
          <svg v-if="isCareTarget(item) && action === 'pet'" class="pet-stroking-hand" viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true"><path fill="#74595e" d="M4 11h3V6h3v4h1V3h3v7h1V5h3v7h3v8h-3v3H8v-3H4z"/><path fill="#f1ceb2" d="M6 12h3V7h1v6h3V4h1v9h3V6h1v9h2v4h-3v3H9v-3H6z"/><path fill="#fff0d7" d="M9 15h6v3H9z"/></svg>
          <svg v-if="movingReaction(item) && reaction.kind === 'play'" class="pet-giggle" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9 2h5v3h-3v7a3 3 0 1 1-2-2V2zM2 5h3v2H2z"/></svg>
          <div v-if="movingReaction(item) && ['knock','tail','greet'].includes(reaction.kind)" class="pet-touch-sparkles" aria-hidden="true"><span v-for="i in 3" :key="i" :style="{ '--i': i }"></span></div>
          <span v-if="petNeedKinds(item).length" class="pet-need-badge" :class="{ incubating: item.stage === 'egg' }" :title="petNeedKinds(item).map(kind=>PET_NEED_LABELS[kind]).join('、')"><component :is="needIcons[petNeedKinds(item)[0]]" :size="12" aria-hidden="true" />{{ PET_NEED_LABELS[petNeedKinds(item)[0]] }}</span>
          <span class="pet-name-tag" :title="petDisplayName(item)"><strong><span v-if="isSelected(item)" class="selected-marker" aria-hidden="true">·</span>{{ item.name }}</strong><small v-if="isClassicCompanion(item)"><template v-if="habitatRoom==='care'">{{ petCareZoneName(habitant(item.id).zone) }} · </template>经典伙伴</small><small v-else><template v-if="habitatRoom==='care'">{{ petCareZoneName(habitant(item.id).zone) }} · </template>第 {{ item.adoptionNo }} 位</small></span>
          <svg v-if="isCareTarget(item) && action === 'feed'" class="pet-food" data-food="apple" viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true"><path fill="#775143" d="M11 3h2v6h-2z"/><path fill="#3f7b52" d="M13 2h6v2h-2v2h-4z"/><path fill="#9ccf7b" d="M14 3h3v1h-3z"/><path fill="#702c46" d="M6 7h5v1h2V7h5v2h2v3h1v5h-2v3h-3v1h-3v-1h-2v1H8v-1H5v-3H3v-5h1V9h2z"/><path fill="#e95765" d="M6 8h4v2h4V8h4v2h1v7h-2v2h-3v-1h-2v1H8v-1H6v-2H5v-5h1z"/><path fill="#c63e55" d="M17 11h2v6h-2v2h-3v-1h2v-3h1z"/><path fill="#ffe2da" d="M7 10h3v2H8v3H6v-3h1z"/></svg>
          <div v-if="isCareTarget(item) && action === 'bathe'" class="pet-bubbles" aria-hidden="true"><span v-for="i in 8" :key="i" :style="{ '--i': i }"></span></div>
          <div v-if="isCareTarget(item) && action === 'treat'" class="pet-heal" aria-hidden="true"><span v-for="i in 3" :key="i" :style="{ '--i': i }">+</span></div>
          <div v-if="isCareTarget(item) && action === 'pet'" class="pet-love" aria-hidden="true"><svg viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#d97899" d="M2 3h4v2h4V3h4v7h-2v2h-2v2H6v-2H4v-2H2z"/></svg></div>
          <div v-if="isCareTarget(item) && celebration" class="pet-sparkles" aria-hidden="true"><span v-for="i in 8" :key="i" :style="{ '--i': i }"></span></div>
        </div>
      </div>
      <div v-else-if="habitatRoom==='yard' && !pet && !pets.length" class="pet-placeholder"><slot name="empty"><PixelPetSprite stage="egg" /></slot></div>
      <div v-if="showHabitatTask !== false && habitat?.journey" class="habitat-task" :class="{paged:yardPageCount>1,'is-compact-activity':habitatRoom==='yard' && habitat.journey.activity && (layout.width<600 || layout.height<300)}" :data-yard-task="habitatRoom==='yard' && habitat.journey.activity?habitat.journey.action:undefined" role="status"><span>{{ journeyLabel }}</span><button v-if="habitat.journey.activity && habitat.journey.phase==='acting'" type="button" @click="emit('habitat-finish')">结束活动</button><button v-else-if="['leaving','entering','acting'].includes(habitat.journey.phase) || (habitat.journey.activity && habitat.journey.phase==='returning')" type="button" @click="emit('habitat-skip')">{{ habitat.journey.activity ? (habitat.journey.phase==='returning'?'快回':'快到') : '跳过' }}</button><button v-if="['leaving','entering'].includes(habitat.journey.phase)" type="button" @click="emit('habitat-cancel')">取消</button></div>
      <div v-if="yardPageCount > 1" class="yard-pagination" role="group" :aria-label="habitatRoom==='bedroom'?'卧室小窝分页':'院子伙伴分页'"><button type="button" :aria-label="habitatRoom==='bedroom'?'上一页伙伴小窝':'上一页院子伙伴'" :disabled="yardPage === 0 || selectionDisabled || disabled" @click="changeYardPage(-1)"><ChevronLeft :size="16" aria-hidden="true" /></button><span role="status" aria-live="polite">{{ yardPage + 1 }} / {{ yardPageCount }}</span><button type="button" :aria-label="habitatRoom==='bedroom'?'下一页伙伴小窝':'下一页院子伙伴'" :disabled="yardPage >= yardPageCount - 1 || selectionDisabled || disabled" @click="changeYardPage(1)"><ChevronRight :size="16" aria-hidden="true" /></button></div><span v-if="draggingId" class="scene-caption">松开放下伙伴 · Esc 取消</span>
    </div>
    <Teleport to="body">
      <div v-if="menuPet" id="pet-context-actions" ref="menuRoot" class="pet-context-menu" :style="menuStyle" :data-menu-pet-id="menuPet.id" role="dialog" :aria-label="`${petDisplayName(menuPet)}的操作`" tabindex="-1" @keydown="menuKeyInteract" @focusout="menuFocusOut">
        <header class="pet-context-header"><strong>{{ petDisplayName(menuPet) }}</strong><button type="button" aria-label="关闭宠物操作" @click="closeActions()"><X :size="16" aria-hidden="true" /></button></header>
        <div v-if="isClassicCompanion(menuPet)" class="classic-context-actions"><div><button type="button" :disabled="disabled" :aria-label="'逗'+menuPet.name+'玩'" @click="classicAction('play')"><Smile :size="15" aria-hidden="true" />逗逗</button><button type="button" :disabled="disabled" :aria-label="'向'+menuPet.name+'打招呼'" @click="classicAction('greet')"><Sparkles :size="15" aria-hidden="true" />招呼</button><slot name="habitat-actions" :item="menuPet" :close="closeActions"></slot></div></div>
        <slot v-else-if="menuReady" name="actions" :target="menuPet.id" :close="closeActions"></slot>
        <p v-else class="pet-context-loading" role="status">{{ selectionLoading ? '正在读取这位伙伴的状态…' : disabled ? '小屋暂时无法操作，请先恢复同步。' : '暂时未选中，请重新点选这位伙伴。' }}</p>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.pet-yard{container-type:inline-size;container-name:pet-yard}.yard-title-short{display:none}.yard-title-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.yard-title{min-width:0}.yard-tools{flex-shrink:0}.yard-needy-count{display:none;font-size:11px;font-variant-numeric:tabular-nums}.pet-scene{position:relative;min-width:0;border:1px solid var(--pet-line);border-radius:16px;background:var(--pet-panel);isolation:isolate;overflow:hidden}
.yard-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:4px 12px;border-bottom:1px solid var(--pet-line);min-height:52px;background:var(--pet-panel)}.yard-title{display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:600;color:var(--pet-ink);white-space:nowrap}.yard-title small{font-size:12px;font-weight:400;color:var(--pet-muted)}.yard-tools{display:flex;gap:4px}.yard-tools button{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:44px;min-height:44px;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:var(--pet-muted);font-size:12px;cursor:pointer;touch-action:manipulation}.yard-tools button:hover:not(:disabled){background:var(--pet-soft);color:var(--pet-accent)}.yard-tools button:focus-visible{outline:2px solid var(--pet-accent);outline-offset:2px}.yard-tools button:disabled{opacity:.5;cursor:default}.yard-tools .gather-button>span{display:inline!important}
.yard-canvas{position:relative;width:100%;min-width:0;overflow:hidden;isolation:isolate;touch-action:pan-y;background:var(--yard-sky,#d9e8e3)}.yard-sky{position:absolute;inset:0 0 auto;height:122px;pointer-events:none}.yard-sun{position:absolute;width:36px;height:36px;top:18px;right:22%;background:#eed698;box-shadow:0 0 0 5px #eed69830}.yard-cloud{position:absolute;width:58px;height:14px;background:var(--yard-cloud,#f6f6ed);box-shadow:12px -8px 0 -2px var(--yard-cloud,#f6f6ed),27px -14px 0 -5px var(--yard-cloud,#f6f6ed)}.yard-cloud.first{left:31%;top:32px}.yard-cloud.second{right:9%;top:62px;opacity:.75}.yard-lawn{position:absolute;inset:106px 0 0;background-color:var(--yard-grass,#d5dfb7);background-image:radial-gradient(var(--yard-grass-mark,#b7c596) 1px,transparent 1px);background-size:22px 20px;border-top:10px solid var(--yard-grass-edge,#b8ce9d)}.yard-path{position:absolute;left:13%;top:120px;bottom:-35px;width:13%;transform:rotate(-16deg);background:var(--yard-path,#ddd6b6);border:4px solid var(--yard-path-line,#c6c4a3);background-image:linear-gradient(var(--yard-path-line,#c6c4a3) 2px,transparent 2px),linear-gradient(90deg,var(--yard-path-line,#c6c4a3) 2px,transparent 2px);background-size:48px 38px;opacity:.75}.yard-fence{position:absolute;top:98px;left:0;right:0;height:32px;background-image:repeating-linear-gradient(90deg,var(--yard-fence,#c7b796) 0 8px,transparent 8px 34px);border-top:4px solid var(--yard-fence,#c7b796);border-bottom:4px solid var(--yard-fence,#c7b796);opacity:.9}.yard-house{position:absolute;left:5%;top:5px;width:132px;height:132px}.yard-tree{position:absolute;width:82px;height:102px;top:16px}.yard-tree.left{left:1%;width:68px;top:12px}.yard-tree.right{right:3%;width:96px;height:120px;top:12px}.yard-flowers{position:absolute;bottom:6px;right:3%;pointer-events:none}.yard-flowers i{position:absolute;bottom:0;width:3px;height:13px;background:var(--yard-leaf,#90ad82)}.yard-flowers i::before{content:'';position:absolute;width:6px;height:6px;background:var(--flower-color,#d6a6b4);left:-2px;top:-4px;box-shadow:0 3px 0 -1px #e8c99b,3px 0 0 -1px var(--flower-color,#d6a6b4),-3px 0 0 -1px var(--flower-color,#d6a6b4)}
.pet-population{position:absolute;inset:0;pointer-events:none}.is-interior .pet-population{pointer-events:none}.pet-spot{position:absolute;left:0;top:0;width:var(--spot-width);height:var(--spot-height);will-change:transform;pointer-events:none}.pet-character{position:absolute;bottom:28px;left:calc((var(--spot-width) - var(--pet-size))/2);width:var(--pet-size);height:var(--pet-size);padding:0;border:0;background:transparent;cursor:grab;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none}.pet-character:disabled{opacity:1;cursor:default}.pet-character:focus-visible{outline:3px solid var(--pet-accent);outline-offset:3px;border-radius:12px}.pet-character :deep(.pet-sprite){width:100%;height:100%;pointer-events:none}.pet-shadow{position:absolute;bottom:30px;left:25%;width:50%;height:10px;background:#344c4325;border-radius:50%;pointer-events:none}.pet-spot.is-selected .pet-shadow{outline:2px solid var(--pet-accent);outline-offset:3px;background:var(--pet-rug)}.is-interior .pet-spot[data-dragging=true]{opacity:0}.pet-spot.is-sleeping .pet-character{cursor:pointer}.pet-spot[data-dragging=true]{z-index:1800!important}.pet-spot[data-dragging=true] .pet-character{animation:none!important;cursor:grabbing;transform:translateY(-8px);filter:drop-shadow(0 10px 3px #33452e25)}.pet-spot[data-dragging=true] .pet-shadow{transform:scale(.8)}.pet-spot[data-room-roaming] .pet-character{cursor:default}.pet-spot[data-walking=true] .pet-character{animation:pet-walk .42s steps(2,end) infinite}.pet-spot.is-egg .pet-character{animation:egg-rock 3s steps(3,end) infinite}.pet-spot.is-sick .pet-character{animation:none}.pet-spot.action-feed .pet-character,.pet-spot.action-pet .pet-character,.pet-spot.is-celebrating .pet-character{animation:pet-bounce .6s steps(2,end) infinite}.pet-spot.action-pet.is-close .pet-character{animation:pet-dance .6s steps(3,end) infinite}.pet-spot.action-bathe .pet-character{animation:pet-shake .5s steps(2,end) infinite}.pet-spot.action-treat .pet-character{animation:none}.pet-name-tag{position:absolute;bottom:0;left:0;width:100%;display:flex;flex-direction:column;gap:1px;line-height:1.2;text-align:center;color:var(--pet-ink);pointer-events:none}.pet-name-tag strong{font-size:12px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pet-name-tag small{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.is-selected .pet-name-tag strong{font-weight:600}.selected-marker{color:var(--pet-accent)}.selected-marker{margin-right:3px}.pet-need-badge{position:absolute;top:0;right:0;display:inline-flex;align-items:center;gap:3px;max-width:100%;min-height:20px;padding:2px 4px;border:1px solid var(--pet-warn);border-radius:6px;background:var(--pet-panel);color:var(--pet-warn);font-size:11px;line-height:1.2;white-space:nowrap;pointer-events:none}.pet-need-badge.incubating{border-color:var(--pet-line);color:var(--pet-muted)}
.pet-speech{position:absolute;left:0;top:0;z-index:3000;width:max-content;max-width:min(240px,calc(100% - 24px));margin:0;padding:8px 11px;border:1px solid var(--pet-line);border-radius:10px;background:var(--pet-panel);color:var(--pet-ink);font-size:13px;line-height:1.5;text-align:center;box-shadow:0 3px 0 var(--pet-room-shadow);pointer-events:none;will-change:transform}.pet-speech strong{display:block;font-size:12px;font-weight:600;color:var(--pet-muted);margin-bottom:3px}.pet-speech::after{content:'';position:absolute;bottom:-6px;left:calc(var(--bubble-tail-x,50%) - 5px);width:10px;height:10px;transform:rotate(45deg);background:var(--pet-panel);border-right:1px solid var(--pet-line);border-bottom:1px solid var(--pet-line)}.pet-speech[data-side=below]::after{bottom:auto;top:-6px;border:0;border-left:1px solid var(--pet-line);border-top:1px solid var(--pet-line)}.pet-speech.is-muted{visibility:hidden}
.pet-context-menu{position:fixed;z-index:10000;box-sizing:border-box;left:10px;top:10px;max-width:calc(100vw - 20px);overflow:auto;overscroll-behavior:contain;padding:10px;border:1px solid var(--pet-line);border-radius:12px;background:var(--pet-panel);color:var(--pet-ink);box-shadow:0 8px 28px #30283926;font-size:13px;line-height:1.5}.pet-context-menu:focus{outline:none}.pet-context-menu:focus-visible{outline:2px solid var(--pet-accent);outline-offset:2px}.pet-context-header{display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:5px}.pet-context-header strong{min-width:0;overflow-wrap:anywhere;font-size:13px}.pet-context-header button{display:grid;place-items:center;flex-shrink:0;min-width:44px;min-height:44px;padding:4px;border:0;border-radius:8px;background:transparent;color:var(--pet-muted);cursor:pointer}.pet-context-header button:hover{background:var(--pet-soft)}.pet-context-header button:focus-visible{outline:2px solid var(--pet-accent);outline-offset:1px}.pet-context-loading{margin:6px 0 10px;font-size:12px;color:var(--pet-muted)}
.scene-caption{position:absolute;top:136px;left:12px;padding:4px 8px;border-radius:7px;background:var(--pet-panel);z-index:1900;font-size:11px;line-height:1.4;color:var(--pet-ink);pointer-events:none}.pet-interaction-help{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}.pet-placeholder{position:absolute;left:50%;top:50%;width:min(360px,calc(100% - 24px));transform:translate(-50%,-50%)}.pet-placeholder>svg{width:112px;height:112px}
.pet-spot>svg,.pet-bubbles,.pet-heal,.pet-love,.pet-touch-sparkles,.pet-sparkles{pointer-events:none}.pet-food{--pet-food-size:clamp(22px,calc(var(--pet-size) * .25),32px);position:absolute;width:var(--pet-food-size);height:var(--pet-food-size);bottom:34px;left:50%;transform:translateX(-50%);animation:food-hop .8s steps(2,end) infinite}.pet-bubbles{position:absolute;inset:0}.pet-bubbles span{position:absolute;width:14px;height:14px;left:calc(var(--i)*10px);bottom:calc(10px + var(--i)*4px);border:2px solid #90b7c6;border-radius:50%;background:#e1f2f9c0;animation:bubble-rise 1.4s ease-out infinite;animation-delay:calc(var(--i)*-.17s)}.pet-heal span{position:absolute;left:calc(8px + var(--i)*24px);bottom:42px;font-size:26px;font-weight:800;color:#5c9977;animation:bubble-rise 1.2s steps(4,end) infinite;animation-delay:calc(var(--i)*-.25s)}.pet-love{position:absolute;width:28px;height:28px;top:8px;right:4px;animation:bubble-rise 1.2s steps(4,end) infinite}.pet-sparkles span{position:absolute;width:6px;height:6px;background:#dfb969;left:calc(var(--i)*12px);top:calc(16px + var(--i)*7px);animation:sparkle 1s steps(2,end) infinite;animation-delay:calc(var(--i)*-.12s)}.pet-stroking-hand{position:absolute;top:8px;left:42%;width:30px;height:30px;animation:pet-stroke .7s steps(3,end) infinite}.pet-giggle{position:absolute;right:4px;top:12px;width:20px;height:20px;color:var(--pet-accent);animation:bubble-rise 1.3s steps(3,end) infinite}.pet-touch-sparkles{position:absolute;inset:0}.pet-touch-sparkles span{position:absolute;left:calc(12px + var(--i)*16px);top:calc(12px + var(--i)*8px);width:5px;height:5px;background:#dfb969;box-shadow:0 3px 0 -1px #dfb969,0 -3px 0 -1px #dfb969,3px 0 0 -1px #dfb969,-3px 0 0 -1px #dfb969;animation:sparkle .7s steps(2,end) infinite}.pet-spot.touch-play .pet-character{animation:pet-tickle .65s steps(3,end) infinite}.pet-spot.touch-greet .pet-character{animation:pet-hello .8s steps(3,end) infinite}.pet-spot.touch-knock .pet-character{animation:egg-answer .65s steps(3,end) infinite}.pet-spot.touch-gentle .pet-character,.pet-spot.touch-content .pet-character{animation:pet-soothe 1.2s steps(2,end) infinite}.touch-tail :deep(.pet-tail){animation:tail-wave .35s steps(2,end) infinite}.touch-greet :deep(.pet-ear-left),.touch-play :deep(.pet-ear-right),.pet-spot.action-pet :deep(.pet-ear-left){animation:ear-greet .45s steps(2,end) infinite}
.pet-scene:not(.is-paused) .pet-spot[data-walking=true]:not(.is-yard-place) .pet-character{animation:pet-walk .42s steps(2,end) infinite!important}
@keyframes pet-walk{50%{transform:translateY(-2px)}}@keyframes egg-rock{0%,65%,100%{transform:rotate(0)}75%{transform:rotate(-5deg)}85%{transform:rotate(5deg)}}@keyframes pet-dance{25%{transform:translateX(-4px) rotate(-4deg)}75%{transform:translateX(4px) rotate(4deg)}}@keyframes pet-bounce{50%{transform:translateY(-4px)}}@keyframes pet-shake{25%{transform:translateX(-3px)}75%{transform:translateX(3px)}}@keyframes food-hop{0%,100%{transform:translate(-50%,1px)}50%{transform:translate(-50%,-4px)}}@keyframes bubble-rise{0%{transform:translateY(0);opacity:1}100%{transform:translateY(-40px);opacity:0}}@keyframes sparkle{50%{opacity:.2;transform:translateY(-4px)}}@keyframes pet-stroke{50%{transform:translate(6px,3px)}}@keyframes pet-tickle{25%{transform:translateY(-3px) rotate(-3deg)}75%{transform:translateY(-2px) rotate(3deg)}}@keyframes pet-hello{25%{transform:rotate(-3deg)}75%{transform:rotate(3deg)}}@keyframes egg-answer{25%{transform:rotate(-4deg)}75%{transform:rotate(4deg)}}@keyframes pet-soothe{50%{transform:translateY(2px)}}@keyframes tail-wave{50%{transform:rotate(18deg)}}@keyframes ear-greet{50%{transform:rotate(-12deg)}}.is-paused :deep(*),.is-paused *{animation-play-state:paused!important}
@media(max-width:600px){.yard-title-text{display:none}.yard-title-short{display:inline}.yard-needy-count{display:inline}.yard-toolbar{padding:4px 8px;gap:4px}.yard-title{font-size:12px;gap:4px}.yard-title>svg{display:none}.yard-tools{gap:0}.yard-tools button{padding:4px 6px}.yard-tools button span{display:none}.pet-speech{font-size:12px}.yard-house{left:9%;width:116px;height:116px;top:18px}.yard-tree.left{left:-9px}.yard-tree.right{right:-15px;width:74px;top:28px}.yard-sun{right:24%;width:28px;height:28px}.yard-path{width:22%;left:18%}.scene-caption{font-size:11px}.yard-key-hint{display:none}}
@media(prefers-reduced-motion:reduce){.pet-scene :deep(*),.pet-scene *{animation:none!important}.pet-bubbles span,.pet-heal span,.pet-love{opacity:1}}
@container pet-yard (max-width:600px){.yard-title-text{display:none}.yard-title-short{display:inline}.yard-toolbar{padding:4px 8px;gap:4px}.yard-title{font-size:12px;gap:4px}.yard-title>svg{display:none}.yard-tools{gap:0}.yard-tools button{padding:4px 6px}.yard-tools button>span{display:none}.yard-needy-count{display:inline}}
.yard-rainbow{position:absolute;top:15px;left:43%;width:64px;height:32px;opacity:.8;pointer-events:none}.yard-star{position:absolute;width:3px;height:3px;background:#e6d6ae;box-shadow:0 3px 0 -1px #e6d6ae,0 -3px 0 -1px #e6d6ae,3px 0 0 -1px #e6d6ae,-3px 0 0 -1px #e6d6ae;animation:easter-glow 4s ease-in-out infinite;animation-delay:calc(var(--i)*-.3s);pointer-events:none}.yard-easter-decorations{position:absolute;inset:0;pointer-events:none}.yard-butterfly{position:absolute;width:3px;height:8px;background:#81746e;animation:easter-float 4s ease-in-out infinite;animation-delay:calc(var(--i)*-.6s)}.yard-butterfly::before,.yard-butterfly::after{content:'';position:absolute;top:0;width:7px;height:6px;background:#d6adbd;box-shadow:0 5px 0 -1px #e3c895}.yard-butterfly::before{right:2px}.yard-butterfly::after{left:2px}.yard-heart-cloud{position:absolute;color:#cd9dab;opacity:.65;animation:easter-float 5s ease-in-out infinite;animation-delay:calc(var(--i)*-.8s)}.yard-firefly{position:absolute;width:3px;height:3px;border-radius:50%;background:#e1d79b;box-shadow:0 0 5px #e1d79b90;animation:easter-glow 4s ease-in-out infinite;animation-delay:calc(var(--i)*-.5s)}.yard-house.has-egg-lamp{filter:drop-shadow(0 0 2px #f4cf8640)}@keyframes easter-float{50%{transform:translateY(-5px)}}@keyframes easter-glow{50%{opacity:.45}}

.is-immersive{display:flex;flex-direction:column;height:100%;min-height:0;margin:0;overflow:hidden}.is-immersive .yard-toolbar{flex:none}.is-immersive .yard-canvas{flex:1;min-height:0}.is-immersive.is-expanded{position:fixed;inset:max(8px,env(safe-area-inset-top)) max(8px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left));height:auto;z-index:9000;background:var(--pet-panel)}.is-immersive .yard-sky{height:var(--yard-horizon)}.is-immersive .yard-lawn{top:calc(var(--yard-horizon) - 6px)}.is-immersive .yard-fence{top:calc(var(--yard-horizon) - 14px)}.is-immersive .yard-house{top:0;width:calc(var(--yard-horizon)*1.12);height:calc(var(--yard-horizon)*1.12)}.is-immersive .yard-tree{max-height:calc(var(--yard-horizon)*1.1);max-width:calc(var(--yard-horizon)*.9)}.is-immersive .yard-path{top:var(--yard-horizon)}.yard-pagination{position:absolute;left:8px;bottom:6px;z-index:3100;display:flex;align-items:center;gap:2px;padding:0 2px;background:var(--pet-panel);border:1px solid var(--pet-line);border-radius:10px;color:var(--pet-ink);box-shadow:0 3px 12px #30283915}.yard-pagination button{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--pet-accent);cursor:pointer}.yard-pagination button:disabled{opacity:.4;cursor:default}.yard-pagination span{min-width:42px;text-align:center;font-size:12px;font-variant-numeric:tabular-nums}.yard-pagination button:focus-visible{outline:2px solid var(--pet-accent);outline-offset:-2px}
.pet-invite-row {
  flex: none;
  padding: 8px 12px;
  border-bottom: 1px solid var(--pet-line);
  background: var(--pet-soft);
}
/* 横屏高度有限，利用院子左侧的空间，保留伙伴脚下的名字和分页。 */
@media (max-height: 500px) and (min-width: 540px) {
  .is-immersive:has(> .pet-invite-row) {
    display: grid;
    grid-template-columns: 168px minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }
  .is-immersive:has(> .pet-invite-row) > .yard-toolbar { grid-column: 1 / -1; }
  .pet-invite-row {
    overflow-y: auto;
    align-content: center;
    border-bottom: 0;
    border-right: 1px solid var(--pet-line);
  }
}
.pet-empty-invite{position:absolute;z-index:1200;left:50%;top:10px;width:min(420px,calc(100% - 24px));transform:translateX(-50%);padding:8px 12px;border:1px solid var(--pet-line);border-radius:12px;background:var(--pet-panel);box-shadow:0 4px 16px #30283915}.classic-context-actions p{margin:8px 0;color:var(--pet-muted);font-size:12px;line-height:1.6}.classic-context-actions>div{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}.classic-context-actions button{display:flex;align-items:center;justify-content:center;gap:6px;flex:1;min-height:44px;border:1px solid var(--pet-line);border-radius:8px;background:var(--pet-soft);color:var(--pet-ink);cursor:pointer}.classic-context-actions button:focus-visible{outline:2px solid var(--pet-accent);outline-offset:2px}.pet-spot[data-facing=left] :deep(.classic-pet-sprite){--classic-pet-direction:-1}.pet-spot[data-walking=true] :deep(.classic-pet-art>span){animation:pixel-pony-bob .42s steps(2,end) infinite}.pet-spot[data-walking=true] :deep(.cat-leg),.pet-spot[data-walking=true] :deep(.dino-leg),.pet-spot[data-walking=true] :deep(.dog-leg),.pet-spot[data-walking=true] :deep(.pony-leg),.pet-spot[data-walking=true] :deep(.tf-leg){animation:pixel-pony-step .42s steps(2,end) infinite}
.is-room-panel .yard-toolbar{padding:4px 8px;gap:4px}.is-room-panel .yard-title{gap:4px}.is-interior .yard-sky,.is-interior .yard-lawn,.is-interior .yard-path,.is-interior .yard-fence,.is-interior .yard-house,.is-interior .yard-tree,.is-interior .yard-flowers,.is-interior .yard-easter-decorations{display:none}.habitat-task{position:absolute;z-index:3400;bottom:8px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:4px;width:max-content;max-width:calc(100% - 16px);padding:2px 6px 2px 10px;border:1px solid var(--pet-line);border-radius:10px;background:var(--pet-panel);color:var(--pet-ink);box-shadow:0 3px 16px #30283925;font-size:12px}.habitat-task.paged,.is-interior .habitat-task{bottom:58px}.habitat-task.is-compact-activity{max-width:calc(50% - 12px);width:max-content;transform:none;flex-wrap:wrap;gap:3px;padding:4px 6px;font-size:11px}.habitat-task.is-compact-activity[data-yard-task=splash]{left:auto;right:8px}.habitat-task.is-compact-activity[data-yard-task=pavilion]{left:8px;right:auto}.habitat-task.is-compact-activity span{flex-basis:100%;white-space:normal;line-height:1.4;overflow:visible}.habitat-task.is-compact-activity button{min-height:44px;padding:0 6px}.habitat-task span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.habitat-task button{flex:none;white-space:nowrap;padding:0 8px;min-height:44px;min-width:44px;border:0;border-radius:7px;background:var(--pet-soft);color:var(--pet-accent);font-size:12px;cursor:pointer}.pet-sleep-mark{position:absolute;top:5px;right:0;color:var(--pet-accent);font-size:16px;font-weight:600;pointer-events:none}.pet-spot.is-sleeping .pet-character{animation:habitat-breathe 3.5s ease-in-out infinite}.pet-spot.is-sleeping .pet-name-tag small::after{content:' · 休息中'}@keyframes habitat-breathe{50%{transform:translateY(2px)}}@media(prefers-reduced-motion:reduce){.pet-spot.is-sleeping .pet-character{animation:none}}@media(max-width:600px){.habitat-task{font-size:11px}}
.habitat-tabs{display:inline-flex;align-items:stretch;flex-shrink:0;gap:2px;box-shadow:inset 0 -1px 0 var(--pet-line)}.habitat-tab{display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;margin:0;padding:6px 8px;border:0;border-bottom:2px solid transparent;border-radius:7px 7px 0 0;background:transparent;color:var(--pet-muted);font:inherit;font-size:12px;font-weight:400;line-height:18px;white-space:nowrap;cursor:pointer;touch-action:manipulation}.habitat-tab[aria-selected=true]{border-bottom-color:var(--pet-accent);background:var(--pet-soft);color:var(--pet-accent);font-weight:600}.habitat-tab:hover{background:var(--pet-soft);color:var(--pet-accent)}.habitat-tab:focus-visible{outline:2px solid var(--pet-accent);outline-offset:-2px}
.has-room-tabs .yard-toolbar{flex-wrap:wrap;row-gap:0}.has-room-tabs .yard-title{flex:1 0 auto}.has-room-tabs .yard-tools{margin-left:auto}
@container pet-yard (max-width:350px){.has-room-tabs.is-room-panel .yard-title>small{display:none}.has-room-tabs.is-room-panel .yard-tools :deep(.room-size-toggle span){display:none}}
</style>

<style scoped>
.pet-social-mark{position:absolute;z-index:2;left:50%;top:-13px;transform:translateX(-50%);padding:2px 5px;border:1px solid var(--pet-line);border-radius:7px;background:var(--pet-panel);color:var(--pet-accent);font-size:10px;line-height:1.3;white-space:nowrap;pointer-events:none}.pet-visual{position:absolute;inset:0;display:block;pointer-events:none;transform-origin:50% 100%}.is-yard-place .pet-visual{transform:scale(var(--yard-activity-scale));transition:transform .35s ease}.is-yard-place .pet-shadow,.is-yard-place .pet-name-tag{visibility:hidden}.is-yard-place .pet-character{animation:none!important;cursor:default}.is-yard-place.is-activity-draggable .pet-character{cursor:grab}.pet-scene:not(.is-paused) .is-yard-splash .pet-visual{clip-path:inset(0 0 24% 0);animation:yard-splash 1.1s ease-in-out infinite!important}.is-yard-resting .pet-visual{animation:yard-rest 2.8s ease-in-out infinite}.yard-water-play{position:absolute;left:50%;top:calc(100% - var(--pet-size)*var(--yard-activity-scale)*.24);width:calc(var(--pet-size)*var(--yard-activity-scale));height:1px;transform:translateX(-50%);pointer-events:none}.pet-scene:not(.is-paused) .is-yard-splash .yard-water-ring{position:absolute;left:-8%;top:-3px;width:116%;height:10px;border:2px solid #e8fff0;border-radius:50%;animation:yard-ripple 1.1s ease-out infinite!important}.pet-scene:not(.is-paused) .is-yard-splash .yard-water-drop{display:block;position:absolute;left:50%;top:0;width:4px;height:6px;background:#dcfff6;border-radius:60% 60% 50% 50%;animation:yard-droplet 1.1s ease-out infinite!important;animation-delay:calc(var(--drop)*-.17s)!important;--drop-x:calc((var(--drop) - 3.5)*13px)}
@keyframes yard-splash{0%,100%{transform:scale(var(--yard-activity-scale)) rotate(-5deg)}35%{transform:translateY(-5px) scale(var(--yard-activity-scale)) rotate(6deg)}65%{transform:translateY(2px) scale(var(--yard-activity-scale)) rotate(-3deg)}}@keyframes yard-rest{50%{transform:scale(calc(var(--yard-activity-scale)*1.025),calc(var(--yard-activity-scale)*.975))}}@keyframes yard-ripple{from{opacity:.9;transform:scale(.6)}to{opacity:0;transform:scale(1.35)}}@keyframes yard-droplet{0%{opacity:0;transform:translate(0,0)}20%{opacity:1}70%{opacity:.9}100%{opacity:0;transform:translate(var(--drop-x),-30px)}}@media(prefers-reduced-motion:reduce){.is-yard-place .pet-visual{animation:none;transition:none}.yard-water-ring,.yard-water-drop{animation:none}.yard-water-drop{display:none}}
</style>

<style scoped>.pet-weather-umbrella{position:absolute;z-index:2;left:calc(50% - 20px);bottom:calc(var(--pet-size) + 17px);width:40px;height:35px;pointer-events:none}.is-weather-sheltered .pet-visual{animation:yard-rest 3.5s ease-in-out infinite}.yard-canvas:has(.weather-rain) .yard-sun,.yard-canvas:has(.weather-storm) .yard-sun,.yard-canvas:has(.weather-snow) .yard-sun,.yard-canvas:has(.weather-fog) .yard-sun,.yard-canvas:has(.weather-night) .yard-sun{opacity:0}.yard-canvas:has(.weather-cloudy) .yard-sun{opacity:.35}.yard-canvas:has(.weather-rain) .yard-rainbow,.yard-canvas:has(.weather-storm) .yard-rainbow{display:none}@media(prefers-reduced-motion:reduce){.is-weather-sheltered .pet-visual{animation:none}}</style>

<style scoped>
@container pet-yard (max-width:460px){.is-room-panel .bedroom-walking-toggle span{display:none}}
@container pet-yard (max-width:360px){.has-room-tabs.is-room-panel .yard-toolbar{gap:2px;padding-left:3px;padding-right:3px}.is-room-panel .yard-title>svg{display:none}.is-room-panel .yard-tools{gap:0}.is-room-panel .habitat-tabs{gap:0}.is-room-panel .habitat-tab{padding-left:4px;padding-right:4px}.is-room-panel .yard-title{gap:0}}
</style>
