<script setup>
import {computed,nextTick,onBeforeUnmount,ref,watch} from "vue";
import {Maximize2,Minimize2,X} from "@lucide/vue";
import PetScene from "./PetScene.vue";
import PixelPetSprite from "./PixelPetSprite.vue";
import ClassicPetSprite from "./ClassicPetSprite.vue";
import {isClassicCompanion} from "../utils/petClassicCompanions.js";
import {petDisplayName} from "../utils/petRoomUi.js";
import {petHabitatRecord,petRoomName} from "../utils/petHabitat.js";
defineOptions({inheritAttrs:false});
const props=defineProps(PetScene.props);
const emit=defineEmits(PetScene.emits);
const yardRef=ref(null),roomRef=ref(null),roomExpanded=ref(false),shownRoom=ref(props.habitat?.view&&props.habitat.view!=="yard"?props.habitat.view:"bedroom"),menuSource=ref("");
const stageRef=ref(null),dragPreview=ref(null);let peekTimer=0,dragSerial=0;
const storedRoomOpen=computed(()=>!!props.habitat&&props.habitat.view!=="yard");
const roomOpen=computed(()=>storedRoomOpen.value||!!dragPreview.value?.openBedroom);
const displayedRoom=computed(()=>dragPreview.value?.source==="yard"&&dragPreview.value.openBedroom?"bedroom":shownRoom.value);
const displayedExpanded=computed(()=>dragPreview.value?.source==="yard"&&dragPreview.value.openBedroom?false:roomExpanded.value);
const currentScene=()=>roomOpen.value?roomRef.value:yardRef.value;
watch(()=>props.habitat?.view,(room,previous)=>{if(room&&room!=="yard"){shownRoom.value=room;if(room!==previous){roomExpanded.value=false;void nextTick(()=>roomRef.value?.focusRoomEntry());}}if(room!==previous){if(!dragPreview.value?.committing)cancelRoomDrag();yardRef.value?.closeActions(false);roomRef.value?.closeActions(false);}});
watch(()=>props.interactionScope,()=>{cancelRoomDrag();roomExpanded.value=false;menuSource.value="";});
function openRoom(room){if(room==="yard")return closeRoom();emit("habitat-view",room);}
function menuState(source,state){if(state.open){(source==="room"?yardRef:roomRef).value?.closeActions(false);menuSource.value=source;}else if(menuSource.value===source)menuSource.value="";emit("menu-state",state);}
async function closeRoom(){roomRef.value?.closeActions(false);emit("habitat-view","yard");await nextTick();yardRef.value?.focusRoomEntry();}
function closeActions(returnFocus=true){yardRef.value?.closeActions(returnFocus);roomRef.value?.closeActions(returnFocus);}
async function revealSelected(){const id=props.selectedClassicId||props.pet?.id,room=petHabitatRecord(props.habitat?.records,id).room;if(props.habitat&&props.habitat.view!==room)emit("habitat-view",room);await nextTick();await currentScene()?.revealSelected();}
function focusSelected(){currentScene()?.focusSelected();}
function interact(kind){currentScene()?.interact(kind);}
async function openActions(id,options){if(props.habitat){const room=petHabitatRecord(props.habitat.records,id).room;if(props.habitat.view!==room)emit("habitat-view",room);}await nextTick();currentScene()?.openActions(id,options);}
function toggleRoomSize(){closeActions(false);roomExpanded.value=!roomExpanded.value;}
function escapeRoom(event){if(dragPreview.value){event.preventDefault();cancelRoomDrag();return;}if(menuSource.value||event.defaultPrevented)return;event.preventDefault();void closeRoom();}
function clearDrag({restore=true}={}){window.clearTimeout(peekTimer);peekTimer=0;const preview=dragPreview.value;if(restore&&preview?.source==="yard"&&preview.beforePage!==undefined&&preview.scope===props.interactionScope)roomRef.value?.restoreDropPage(preview.beforePage,preview.scope);dragPreview.value=null;}
function cancelRoomDrag(){const preview=dragPreview.value;(preview?.source==="yard"?yardRef:roomRef).value?.cancelDrag();clearDrag();}
const inside=(p,r)=>!!r&&p.clientX>=r.left&&p.clientX<=r.right&&p.clientY>=r.top&&p.clientY<=r.bottom;
function blockedDrop(p){return document.elementFromPoint?.(p.clientX,p.clientY)?.closest?.(".pet-info-float,.pet-info-toggle,.pet-context-menu,.pet-dialog");}
function bedroomTarget(p){
 const room=roomRef.value?.bedroomDropTargets();if(!room)return "cancel";
 const nest=room.nests.find(r=>inside(p,r));if(nest)return nest.id===p.petId?"nest":"cancel";
 const top=document.elementFromPoint?.(p.clientX,p.clientY);
 if(inside(p,room)&&p.clientY>=room.floorTop&&!top?.closest?.("button:not(.pet-character),.room-station"))return "bedroom";
 return "cancel";
}
function yardTarget(p,yard){
 if(!inside(p,yard))return "cancel";
 const hit=yardRef.value?.yardActivityDropTarget?.(p);if(hit)return hit.allowed?hit.kind:"blocked-"+hit.kind;
 return p.clientY>=yard.floorTop?"yard":"cancel";
}
const activityDrop=computed(()=>{const p=dragPreview.value;return p&&["splash","pavilion","bench","blocked-splash","blocked-pavilion","blocked-bench"].includes(p.target)?yardRef.value?.yardActivityDropTarget?.(p):null;});
const dragLabel=computed(()=>{const p=dragPreview.value;if(!p)return "";if(p.activity)return p.target==="yard"?"松开放到院子，结束当前互动":"拖到院子空地，松开结束互动";if(activityDrop.value)return activityDrop.value.allowed?(activityDrop.value.kind==="splash"?"松开到水池戏水":activityDrop.value.kind==="bench"?"松开到长凳休息":"松开到小亭休息或避雨"):activityDrop.value.reason;return p.target==="nest"?(p.item.stage==="egg"?"松开回窝孵化":"松开回自己的窝睡觉"):p.target==="entry"?"松开进入卧室":p.target==="yard"||p.target==="door"?(p.source==="yard"?"松开放在院子":"松开回院子"):p.target==="bedroom"?"松开放在卧室":"请移到空地或自己的窝";});
function dropTarget(p){
 const preview=dragPreview.value,drawer=stageRef.value?.querySelector(".pet-room-drawer"),door=drawer?.querySelector(".room-exit"),yard=yardRef.value?.yardDropTarget();
 if(blockedDrop(p))return "cancel";
 if(p.activity){if(!inside(p,yard)||inside(p,drawer?.getBoundingClientRect()))return "cancel";if(yardRef.value?.yardActivityDropTarget?.(p))return "activity";return p.clientY>=yard.floorTop?"yard":"cancel";}
 if(preview?.source==="yard"){
  if(roomOpen.value&&displayedRoom.value==="bedroom"&&inside(p,drawer?.getBoundingClientRect())){const target=bedroomTarget(p);if(target!=="cancel")return target;}
  if(!storedRoomOpen.value&&inside(p,preview.entrance))return "entry";
  if(!inside(p,drawer?.getBoundingClientRect()))return yardTarget(p,yard);
  return "cancel";
 }
 if(inside(p,door?.getBoundingClientRect())&&!preview?.peek)return "door";
 if((preview?.peek||!inside(p,drawer?.getBoundingClientRect()))&&inside(p,yard))return yardTarget(p,yard);
 if(!preview?.peek)return bedroomTarget(p);
 return "cancel";
}
async function prepareBedroom(preview){
 await nextTick();if(dragPreview.value?.serial!==preview.serial||preview.scope!==props.interactionScope)return;
 if(preview.beforePage===undefined)preview.beforePage=roomRef.value?.dropPage();
 await roomRef.value?.prepareBedroomDrop(preview.petId,preview.scope);
 if(dragPreview.value?.serial===preview.serial)preview.target=dropTarget(preview);
}
function updateRoomDrag(p){
 const source=p.room||"bedroom";
 if(p.scope!==props.interactionScope||!["yard","bedroom"].includes(source)||source==="bedroom"&&displayedRoom.value!=="bedroom"){p.finish?.("cancel");cancelRoomDrag();return;}
 if(p.phase==="cancel"){clearDrag();return;}
 if(!dragPreview.value){const entrance=stageRef.value?.querySelector(":scope > .pet-scene .house-entrance")?.getBoundingClientRect();dragPreview.value={...p,source,serial:++dragSerial,peek:false,openBedroom:false,target:source,entrance};if(source==="yard"&&!p.activity&&storedRoomOpen.value&&shownRoom.value==="bedroom")void prepareBedroom(dragPreview.value);}
 const preview=dragPreview.value;if(preview.petId!==p.petId||preview.source!==source){p.finish?.("cancel");cancelRoomDrag();return;}
 Object.assign(preview,{clientX:p.clientX,clientY:p.clientY});preview.target=dropTarget(p);
 const rect=stageRef.value?.querySelector(".pet-room-drawer")?.getBoundingClientRect(),yard=yardRef.value?.yardDropTarget();
 let trigger="";
 if(source==="bedroom"&&!preview.peek&&inside(p,rect)&&p.clientX>=rect.right-22)trigger="yard";
 if(source==="yard"&&!p.activity&&!preview.openBedroom&&!props.habitatBusy&&!blockedDrop(p)){
  const tab=document.elementFromPoint?.(p.clientX,p.clientY)?.closest?.('.habitat-tab'),atTab=tab?.textContent.trim()==="卧室",atEdge=inside(p,yard)&&p.clientX<=yard.left+22&&p.clientY>=yard.floorTop;
  if(inside(p,preview.entrance)||atTab||atEdge)trigger="bedroom";
 }
 if(preview.trigger!==trigger){window.clearTimeout(peekTimer);peekTimer=0;preview.trigger=trigger;}
 if(trigger&&!peekTimer)peekTimer=window.setTimeout(()=>{peekTimer=0;if(dragPreview.value?.serial!==preview.serial)return;if(trigger==="yard"){preview.peek=true;preview.target=dropTarget(preview);}else{preview.openBedroom=true;void prepareBedroom(preview);}},320);
 if(p.phase!=="end")return;
 window.clearTimeout(peekTimer);peekTimer=0;
 const target=preview.target;
 if(p.activity){
  if(target!=="yard"){p.finish?.("cancel");clearDrag();return;}
  p.finish?.("activity-drop");preview.committing=true;emit("habitat-drop",{petId:p.petId,scope:p.scope,from:"yard",to:"yard",target:"yard",activityDrag:p.activity,clientX:p.clientX,clientY:p.clientY,grabX:p.grabX,grabY:p.grabY,done:accepted=>{if(!accepted)emit("yard-activity-drag",{phase:"cancel",activity:p.activity});if(dragPreview.value?.serial===preview.serial)clearDrag();}});return;
 }
 if(target==="bedroom"&&source==="bedroom"||target==="yard"&&source==="yard"){p.finish?.(source);clearDrag();return;}
 const to=["yard","door","splash","pavilion","bench"].includes(target)?"yard":["bedroom","nest","entry"].includes(target)?"bedroom":"";
 if(!to||props.habitatBusy){p.finish?.("cancel");clearDrag();return;}
 // Restore the source before committing the bound room/sleep change.
 p.finish?.(["splash","pavilion","bench"].includes(target)?"cancel":source==="yard"?"bedroom":"cancel");
 const drop={petId:p.petId,scope:p.scope,from:source,to,target:target==="bedroom"?"floor":target,nestId:target==="nest"?p.petId:undefined,entry:target==="entry",clientX:p.clientX,clientY:p.clientY,grabX:p.grabX,grabY:p.grabY};
 if(target==="door"){if(!yard){clearDrag();return;}drop.clientX=yard.left+(yard.right-yard.left)*.75;drop.clientY=Math.max(yard.floorTop+12,yard.top+(yard.bottom-yard.top)*.65);}
 preview.committing=true;emit("habitat-drop",{...drop,done:accepted=>{if(dragPreview.value?.serial===preview.serial)clearDrag({restore:!accepted});}});
}
async function placePetInYard(id,drop){return await yardRef.value?.placePetInYard(id,drop)||false;}
async function placePetInBedroom(id,drop){await nextTick();return await roomRef.value?.placePetInBedroom(id,drop)||false;}

async function arrangeGathered(room,ids,scope){await nextTick();return await (room==="yard"?yardRef.value:roomOpen.value&&displayedRoom.value==="bedroom"?roomRef.value:null)?.arrangeGathered?.(ids,scope)||0;}
function socialContext(){return yardRef.value?.socialContext?.();}
function protectedPetIds(){return [...new Set([...(yardRef.value?.protectedPetIds?.()||[]),...(roomRef.value?.protectedPetIds?.()||[])])];}
onBeforeUnmount(clearDrag);
defineExpose({focusSelected,revealSelected,interact,openActions,closeActions,placePetInYard,placePetInBedroom,protectedPetIds,socialContext,arrangeGathered});
</script>
<template>
 <div ref="stageRef" class="pet-habitat-stage" :class="{'is-yard-drag':dragPreview?.source==='yard'}">
  <PetScene ref="yardRef" v-bind="{...props,...$attrs}" display-room="yard" :activity-drop="activityDrop" :active="props.active && (!dragPreview || dragPreview.source==='yard')" @room-drag="updateRoomDrag" @yard-activity-drag="emit('yard-activity-drag',$event)" :room-panel="false" :show-habitat-task="!roomOpen" @habitat-view="openRoom" @habitat-gather="emit('habitat-gather',$event)" @habitat-recall="emit('habitat-recall',$event)" @habitat-cancel="emit('habitat-cancel')" @habitat-skip="emit('habitat-skip')" @habitat-activity="emit('habitat-activity',$event)" @habitat-finish="emit('habitat-finish')" @weather-auto="emit('weather-auto',$event)" @weather-test="emit('weather-test',$event)" @weather-refresh="emit('weather-refresh')" @weather-control="emit('weather-control',$event)" @pet-handled="emit('pet-handled',$event)" @pet="emit('pet')" @select="emit('select',$event)" @classic-select="emit('classic-select',$event)" @dragging="emit('dragging',$event)" @find-needy="emit('find-needy')" @menu-state="menuState('yard',$event)" @menu-space-needed="emit('menu-space-needed')">
   <template v-for="(_,name) in $slots" #[name]="slotProps"><slot :name="name" v-bind="slotProps || {}" /></template>
  </PetScene>
  <Transition name="room-drawer">
   <section v-if="roomOpen" class="pet-room-drawer" :class="{'is-room-expanded':displayedExpanded,'is-drag-peek':dragPreview?.peek}" role="region" :aria-label="petRoomName(displayedRoom)+'侧边房间'" @keydown.esc="escapeRoom">
    <PetScene ref="roomRef" v-bind="props" @pet-handled="emit('pet-handled',$event)" @room-drag="updateRoomDrag" @yard-activity-drag="emit('yard-activity-drag',$event)" :display-room="displayedRoom" :active="props.active && (!dragPreview || dragPreview.source==='bedroom')" :bedroom-drop-id="dragPreview?.petId" :bedroom-drop-sleeping="dragPreview?.target==='nest'" :room-panel="true" :show-habitat-task="true" @habitat-view="openRoom" @habitat-gather="emit('habitat-gather',$event)" @habitat-recall="emit('habitat-recall',$event)" @habitat-cancel="emit('habitat-cancel')" @habitat-skip="emit('habitat-skip')" @habitat-activity="emit('habitat-activity',$event)" @habitat-finish="emit('habitat-finish')" @weather-auto="emit('weather-auto',$event)" @weather-test="emit('weather-test',$event)" @weather-refresh="emit('weather-refresh')" @weather-control="emit('weather-control',$event)" @pet="emit('pet')" @select="emit('select',$event)" @classic-select="emit('classic-select',$event)" @dragging="emit('dragging',$event)" @find-needy="emit('find-needy')" @menu-state="menuState('room',$event)" @menu-space-needed="emit('menu-space-needed')">
     <template #room-controls><button type="button" class="room-panel-control room-size-toggle" :aria-label="displayedExpanded?'恢复半屏房间':'展开全部房间'" :aria-pressed="displayedExpanded" @click="toggleRoomSize"><Minimize2 v-if="displayedExpanded" :size="16" aria-hidden="true"/><Maximize2 v-else :size="16" aria-hidden="true"/><span>{{ displayedExpanded?'恢复半屏':'展开全部' }}</span></button><button type="button" class="room-panel-control" aria-label="收起室内房间" @click="closeRoom"><X :size="17" aria-hidden="true"/></button></template>
     <template v-for="(_,name) in $slots" #[name]="slotProps"><slot :name="name" v-bind="slotProps || {}" /></template>
    </PetScene>
   </section>
  </Transition>
  <Teleport to="body"><div v-if="dragPreview" class="room-drag-ghost" aria-hidden="true" :data-drop-target="dragPreview.target" :style="{left:(dragPreview.clientX-dragPreview.grabX*dragPreview.size)+'px',top:(dragPreview.clientY-dragPreview.grabY*dragPreview.size-8)+'px',width:dragPreview.size+'px',height:dragPreview.size+'px','--pointer-x':dragPreview.clientX+'px','--pointer-y':dragPreview.clientY+'px'}">
   <ClassicPetSprite v-if="isClassicCompanion(dragPreview.item)" :character="dragPreview.item.classicType" :size="dragPreview.size" square/><PixelPetSprite v-else :species="dragPreview.item.species" :stage="dragPreview.item.stage" :sick="dragPreview.item.sick"/>
   <span>{{ petDisplayName(dragPreview.item) }} · {{ dragLabel }}</span>
  </div></Teleport>
  <div v-if="dragPreview && !dragPreview.committing" class="room-drop-hint" role="status">{{ dragPreview.activity||activityDrop?dragLabel:dragPreview.source==='yard'?(roomOpen?'放在空地保持清醒，放进自己的窝睡觉；Esc 取消':'拖到小屋、卧室标签或左边缘稍停，展开卧室'):dragPreview.peek?'院子已展开，移到草地松开':dragPreview.target==='nest'?'松开回自己的窝，安心睡一觉':dragPreview.target==='door'?'松开即可回院子':'拖到回院子门口，或在右边缘稍停，按 Esc 取消' }}</div>
 </div>
</template>
<style scoped>
.pet-habitat-stage{position:relative;display:flex;flex:1;min-width:0;min-height:0;isolation:isolate;overflow:hidden;border-radius:16px;container-type:inline-size;container-name:pet-habitat-stage}
.pet-habitat-stage.is-yard-drag :deep(.pet-spot[data-dragging=true]){opacity:0}.pet-habitat-stage>:deep(.pet-scene){flex:1;min-height:0}.pet-room-drawer{position:absolute;z-index:12;inset:0 auto 0 0;width:50%;min-width:0;display:flex;border-radius:16px;box-shadow:10px 0 30px #2b352b30;overflow:hidden;background:var(--pet-panel)}.pet-room-drawer>:deep(.pet-scene){width:100%;height:100%;min-height:0;flex:1;border-radius:16px}.pet-room-drawer.is-room-expanded{width:100%}.is-room-expanded :deep(.yard-canvas){animation:room-detail-in .22s ease-out}
.room-drawer-enter-active,.room-drawer-leave-active{transition:transform .26s cubic-bezier(.22,.7,.3,1),opacity .2s ease;will-change:transform,opacity}.room-drawer-enter-from,.room-drawer-leave-to{transform:translateX(-100%);opacity:0}.room-drawer-enter-to,.room-drawer-leave-from{transform:translateX(0);opacity:1}
.pet-room-drawer.is-drag-peek{opacity:0;pointer-events:none}.room-drag-ghost{position:fixed;z-index:12000;pointer-events:none;display:flex;align-items:center;justify-content:center}.room-drag-ghost>:first-child{filter:drop-shadow(0 8px 5px #253a3630)}.room-drag-ghost :deep(.pet-sprite){width:100%;height:100%}.room-drag-ghost>span:last-child{position:fixed;top:clamp(8px,calc(var(--pointer-y) + 30px),calc(100vh - 56px));left:clamp(8px,calc(var(--pointer-x) - 110px),calc(100vw - 228px));padding:5px 8px;border-radius:9px;background:#fffdf7;color:#514260;box-shadow:0 2px 10px #30283a20;font:12px/1.4 sans-serif;white-space:normal;max-width:min(220px,calc(100vw - 16px));width:max-content;text-align:center}.room-drag-ghost[data-drop-target=cancel]{opacity:.65}.room-drop-hint{position:absolute;z-index:30;bottom:12px;left:50%;transform:translateX(-50%);max-width:calc(100% - 20px);width:max-content;padding:7px 11px;border:1px solid var(--pet-line);border-radius:10px;background:var(--pet-panel);color:var(--pet-ink);box-shadow:0 3px 14px #30283a18;font-size:12px;pointer-events:none;text-align:center}
.room-panel-control{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:44px;min-height:44px;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:var(--pet-muted);font-size:12px;white-space:nowrap;cursor:pointer;touch-action:manipulation}.room-panel-control:hover{background:var(--pet-soft);color:var(--pet-accent)}.room-panel-control:focus-visible{outline:2px solid var(--pet-accent);outline-offset:-2px}
@keyframes room-detail-in{from{opacity:.65}to{opacity:1}}
@container pet-habitat-stage (max-width:720px){.pet-room-drawer{width:min(92%,440px)}.pet-room-drawer.is-room-expanded{width:100%}}
@container pet-habitat-stage (max-width:460px){.room-size-toggle span{display:none}}
@media(prefers-reduced-motion:reduce){.room-drawer-enter-active,.room-drawer-leave-active{transition:none;will-change:auto}.is-room-expanded :deep(.yard-canvas){animation:none}}
</style>
