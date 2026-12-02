<script setup>
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from "vue";
import {GripVertical,HeartPulse,RotateCcw,X} from "@lucide/vue";
import {getScopedStorageItem,setScopedStorageItem,removeScopedStorageItem} from "../utils/userStorage.js";
import {PET_PROFILE_POSITION_KEY,petProfileMode,clampPetProfile,readPetProfilePosition,restorePetProfile,serializePetProfile,petProfilePopover} from "../utils/petProfilePosition.js";
const props=defineProps({open:Boolean,storageScope:{type:String,required:true},label:{type:String,default:"全体伙伴资料"}}),emit=defineEmits(["toggle","close","bounds","dragging","storage-error"]);
const launcher=ref(null),panel=ref(null),point=ref(null),frame=ref({width:360,height:600,left:0,top:0}),size=ref({width:328,height:400}),launcherSize=ref({width:116,height:44}),mode=ref(petProfileMode(window.innerWidth,window.innerHeight)),dragging=ref(false);
const storageScope=computed(()=>props.storageScope+":"+mode.value);
const buttonStyle=computed(()=>({left:(frame.value.left+(point.value?.x??8))+"px",top:(frame.value.top+(point.value?.y??12))+"px"}));
const panelPlacement=computed(()=>petProfilePopover(point.value,frame.value,launcherSize.value,size.value));
const panelStyle=computed(()=>({left:(frame.value.left+panelPlacement.value.x)+"px",top:(frame.value.top+panelPlacement.value.y)+"px",width:panelPlacement.value.width+"px",maxHeight:panelPlacement.value.maxHeight+"px"}));
let saved=null,loadedScope="",gesture=null,observer=null,boundary=null,lastBounds="",mounted=false,suppressClick=false;
function emitBounds(){if(!mounted)return;const nodes=[launcher.value,props.open?panel.value:null].filter(Boolean),boxes=nodes.map(n=>n.getBoundingClientRect()).filter(r=>r.width&&r.height),value=boxes.length?{left:Math.min(...boxes.map(r=>r.left)),top:Math.min(...boxes.map(r=>r.top)),right:Math.max(...boxes.map(r=>r.right)),bottom:Math.max(...boxes.map(r=>r.bottom))}:null;if(value){value.width=value.right-value.left;value.height=value.bottom-value.top;}const key=JSON.stringify(value);if(key!==lastBounds){lastBounds=key;emit("bounds",value);}}
function measure({restore=false}={}){
 const root=launcher.value,host=root?.parentElement;if(!root||!host)return;
 const area=host.querySelector?.(".yard-canvas")||host,r=area.getBoundingClientRect();if(!r.width||!r.height)return;
 if(boundary!==area){if(boundary)observer?.unobserve(boundary);boundary=area;observer?.observe(area);}
 const next={width:r.width,height:r.height,left:r.left,top:r.top},changed=next.width!==frame.value.width||next.height!==frame.value.height;frame.value=next;mode.value=petProfileMode(window.innerWidth,window.innerHeight);
 const scope=storageScope.value,scopeChanged=loadedScope!==scope;if(scopeChanged||restore){loadedScope=scope;saved=readPetProfilePosition(getScopedStorageItem(PET_PROFILE_POSITION_KEY,scope));}
 const buttonBox=root.getBoundingClientRect();if(buttonBox.width&&buttonBox.height)launcherSize.value={width:buttonBox.width,height:buttonBox.height};
 const box=panel.value?.getBoundingClientRect();if(props.open&&box?.width&&box?.height)size.value={width:box.width,height:box.height};
 point.value=scopeChanged||changed||restore||!point.value?restorePetProfile(saved,next,launcherSize.value,"wide"):clampPetProfile(point.value,next,launcherSize.value);
 void nextTick(emitBounds);
}
function savePosition(){if(!point.value||!loadedScope)return;const value=serializePetProfile(point.value,frame.value);saved=readPetProfilePosition(value);setScopedStorageItem(PET_PROFILE_POSITION_KEY,loadedScope,value);if(getScopedStorageItem(PET_PROFILE_POSITION_KEY,loadedScope)!==value)emit("storage-error","按钮位置已调整，但浏览器未能保存；刷新后可能恢复默认。");}
function release(current){try{if(current.node.hasPointerCapture(current.pointerId))current.node.releasePointerCapture(current.pointerId);}catch{}}
function beginDrag(event){if(gesture||event.button!==0||event.isPrimary===false)return;measure();suppressClick=false;const node=event.currentTarget,current={pointerId:event.pointerId,node,x:event.clientX,y:event.clientY,origin:{...point.value},scope:loadedScope,moved:false};try{node.setPointerCapture(event.pointerId);}catch{return;}gesture=current;dragging.value=true;emit("dragging",true);}
function moveDrag(event){if(!gesture||gesture.pointerId!==event.pointerId)return;const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;if(!gesture.moved&&Math.hypot(dx,dy)<6)return;gesture.moved=true;event.preventDefault();point.value=clampPetProfile({x:gesture.origin.x+dx,y:gesture.origin.y+dy},frame.value,launcherSize.value);}
function endDrag(event){if(!gesture||gesture.pointerId!==event.pointerId)return;const current=gesture;gesture=null;suppressClick=current.moved;dragging.value=false;emit("dragging",false);release(current);if(current.moved&&current.scope===loadedScope)savePosition();}
function cancelDrag(event){if(!gesture||(event?.pointerId!==undefined&&event.pointerId!==gesture.pointerId))return;const current=gesture;gesture=null;suppressClick=current.moved;point.value=clampPetProfile(current.origin,frame.value,launcherSize.value);dragging.value=false;emit("dragging",false);release(current);}
function activate(event){if(suppressClick&&event.detail!==0){suppressClick=false;event.preventDefault();return;}suppressClick=false;emit("toggle");}
function resetPosition(){cancelDrag();saved=null;removeScopedStorageItem(PET_PROFILE_POSITION_KEY,storageScope.value);if(getScopedStorageItem(PET_PROFILE_POSITION_KEY,storageScope.value))emit("storage-error","当前已恢复默认位置，但浏览器未能清除旧的按钮位置。");point.value=restorePetProfile(null,frame.value,launcherSize.value,"wide");}
function moveByKey(event){if(event.key==="Escape"&&gesture){event.preventDefault();event.stopPropagation();cancelDrag();return;}if(event.key==="Home"){event.preventDefault();resetPosition();return;}const step=event.shiftKey?36:16,offset={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[event.key];if(!offset||event.ctrlKey||event.altKey||event.metaKey)return;event.preventDefault();event.stopPropagation();measure();point.value=clampPetProfile({x:point.value.x+offset[0],y:point.value.y+offset[1]},frame.value,launcherSize.value);savePosition();}
function cancelByKey(event){if(gesture&&event.key==="Escape"){event.preventDefault();event.stopPropagation();cancelDrag();}}
function resized(){cancelDrag();measure();}
function focusToggle(){launcher.value?.focus({preventScroll:true});}
defineExpose({focusToggle});
watch(()=>[point.value?.x,point.value?.y,frame.value.left,frame.value.top],()=>void nextTick(emitBounds),{flush:"post"});
watch(()=>props.open,()=>{emitBounds();void nextTick(()=>measure());},{flush:"post"});
watch(()=>props.storageScope,()=>{cancelDrag();loadedScope="";saved=null;point.value=null;measure({restore:true});void nextTick(()=>measure());});
onMounted(()=>{mounted=true;observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(()=>measure()):null;observer?.observe(launcher.value);if(panel.value)observer?.observe(panel.value);measure({restore:true});void nextTick(()=>measure({restore:true}));window.addEventListener("resize",resized);window.addEventListener("keydown",cancelByKey,true);window.addEventListener("blur",cancelDrag);});
onBeforeUnmount(()=>{cancelDrag();mounted=false;observer?.disconnect();window.removeEventListener("resize",resized);window.removeEventListener("keydown",cancelByKey,true);window.removeEventListener("blur",cancelDrag);emit("bounds",null);});
</script>
<template>
 <button ref="launcher" class="pet-info-toggle" :class="{'is-profile-dragging':dragging}" :style="buttonStyle" type="button" aria-label="伙伴资料" aria-controls="pet-info-float" :aria-expanded="open" title="点击展开或收起；按住拖动，方向键移动，Home 恢复默认" @pointerdown="beginDrag" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="cancelDrag" @lostpointercapture="cancelDrag" @keydown="moveByKey" @click="activate"><GripVertical :size="14" aria-hidden="true" /><HeartPulse :size="17" aria-hidden="true" /><span>伙伴资料</span></button>
 <aside v-show="open" id="pet-info-float" ref="panel" class="pet-info-float pet-profile-panel" :style="panelStyle" :aria-label="label">
  <header class="profile-header"><div class="profile-title"><slot name="title"></slot></div><div class="profile-header-actions"><button type="button" aria-label="恢复伙伴资料按钮默认位置" title="恢复按钮默认位置" @click="resetPosition"><RotateCcw :size="15" aria-hidden="true" /></button><button type="button" aria-label="收起伙伴资料" title="收起资料" @click="emit('close')"><X :size="18" aria-hidden="true" /></button></div></header>
  <div class="profile-content"><slot></slot></div>
 </aside>
</template>
<style scoped>
.pet-info-toggle{position:fixed;z-index:9501;display:flex;align-items:center;justify-content:center;gap:4px;width:116px;min-height:44px;padding:8px;border:1px solid var(--pet-line);border-radius:10px;background:var(--pet-panel);color:var(--pet-accent);box-shadow:0 4px 18px #30283920;font-size:12px;cursor:grab;touch-action:none;user-select:none}.pet-info-toggle[aria-expanded=true]{background:var(--pet-soft);border-color:var(--pet-accent)}.pet-info-toggle.is-profile-dragging{cursor:grabbing;box-shadow:0 8px 24px #30283935}.pet-profile-panel{position:fixed;z-index:9500;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--pet-line);border-radius:14px;background:var(--pet-panel);box-shadow:0 8px 28px #30283922;color:var(--pet-ink);padding:0;isolation:isolate}.profile-header{flex:none;display:flex;align-items:center;gap:4px;min-height:48px;padding:2px 6px 2px 14px;border-bottom:1px solid var(--pet-line)}.profile-title{flex:1;min-width:0}.profile-title :deep(h2){margin:0;font-size:15px;font-weight:650;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.profile-title :deep(small){font-size:12px;color:var(--pet-muted);line-height:1.5}.profile-header-actions{display:flex;align-items:center;flex:none}.profile-header-actions>button{display:grid;place-items:center;width:44px;min-height:44px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--pet-muted);cursor:pointer}.profile-header-actions>button:hover{background:var(--pet-soft);color:var(--pet-ink)}button:focus-visible{outline:2px solid var(--pet-accent);outline-offset:-2px}.profile-content{display:flex;flex-direction:column;min-height:0;overflow:auto;overscroll-behavior:contain}
</style>
