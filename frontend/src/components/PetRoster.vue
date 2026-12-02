<script setup>
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from "vue";
import {Search,X,ChevronLeft,ChevronRight} from "@lucide/vue";
import {PET_STAGES} from "../../../shared/pixelPetRules.mjs";
import {PET_SPECIES} from "../../../shared/pixelPetSpecies.mjs";
import {petDisplayName,petAccessibleLabel} from "../utils/petRoomUi.js";
import {PET_ROSTER_NEEDS,filterPetRoster,pagePetRoster,petRosterDetails,petRosterPageSize} from "../utils/petRoster.js";
import PixelPetSprite from "./PixelPetSprite.vue";
const props=defineProps({pets:{type:Array,default:()=>[]},selectedId:String,active:Boolean,disabled:Boolean,blockedReason:String,online:Boolean});
const emit=defineEmits(["select","close"]);
const query=ref(""),species=ref("all"),stage=ref("all"),need=ref("all"),page=ref(1),searchRef=ref(null),rosterRef=ref(null),rosterWidth=ref(window.innerWidth),viewportHeight=ref(window.innerHeight);
let observer=null;
const pageSize=computed(()=>petRosterPageSize(rosterWidth.value,viewportHeight.value));
const filtered=computed(()=>filterPetRoster(props.pets,{query:query.value,species:species.value,stage:stage.value,need:need.value}));
const pagination=computed(()=>pagePetRoster(filtered.value,page.value,pageSize.value));
const statusSuffix=computed(()=>!props.online?" · 资料待同步":props.disabled&&props.blockedReason!=="同步中"?` · ${props.blockedReason || '稍后定位'}`:"");
const hasFilters=computed(()=>!!query.value.trim()||[species.value,stage.value,need.value].some(value=>value!=="all"));
watch([query,species,stage,need],()=>{page.value=1;});
watch(()=>pagination.value.page,value=>{page.value=value;});
function clearFilters(){query.value="";species.value="all";stage.value="all";need.value="all";page.value=1;}
function choose(id){if(props.active&&!props.disabled&&props.pets.some(pet=>pet.id===id))emit("select",id);}
function measureRoster(){
  viewportHeight.value=window.innerHeight;const element=rosterRef.value;if(!element?.clientWidth)return;
  const style=getComputedStyle(element),width=element.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);if(width>0)rosterWidth.value=width;
}
async function focusSearch(){await nextTick();measureRoster();if(props.active&&window.matchMedia("(pointer: fine)").matches)searchRef.value?.focus({preventScroll:true});}
watch(()=>props.active,value=>{if(value)void focusSearch();});
onMounted(()=>{measureRoster();observer=new ResizeObserver(measureRoster);if(rosterRef.value)observer.observe(rosterRef.value);window.addEventListener("resize",measureRoster);if(props.active)void focusSearch();});
onBeforeUnmount(()=>{observer?.disconnect();window.removeEventListener("resize",measureRoster);});
</script>
<template>
  <section ref="rosterRef" class="pet-roster" aria-labelledby="pet-roster-title" @keydown.esc.stop="emit('close')">
    <header class="roster-header"><div><h2 id="pet-roster-title">伙伴名册</h2><span class="roster-count" role="status" aria-live="polite">{{ (hasFilters ? `找到 ${filtered.length} 位 / 共 ${pets.length} 位` : `共 ${pets.length} 位伙伴`) + statusSuffix }}</span></div><div class="roster-header-actions"><button v-if="hasFilters" class="roster-clear" type="button" @click="clearFilters">清除筛选</button><button class="roster-close" type="button" aria-label="收起伙伴名册" @click="emit('close')"><X :size="18" aria-hidden="true" /></button></div></header>
    <div class="roster-filters">
      <label class="roster-search"><span>名字或序号</span><div><Search :size="16" aria-hidden="true" /><input ref="searchRef" v-model="query" type="search" placeholder="搜索伙伴" maxlength="100" autocomplete="off" /></div></label>
      <label><span>物种</span><select v-model="species"><option value="all">全部物种</option><option v-for="type in PET_SPECIES" :key="type.id" :value="type.id">{{ type.label }}</option></select></label>
      <label><span>成长阶段</span><select v-model="stage"><option value="all">全部阶段</option><option v-for="item in PET_STAGES" :key="item.key" :value="item.key">{{ item.label }}</option></select></label>
      <label><span>照料需求</span><select v-model="need"><option v-for="item in PET_ROSTER_NEEDS" :key="item.key" :value="item.key">{{ item.label }}</option></select></label>
    </div>
    <ul v-if="pagination.total" class="roster-list" aria-label="筛选后的伙伴">
      <li v-for="item in pagination.items" :key="item.id"><button type="button" class="roster-entry" :class="{ selected: item.id === selectedId }" :disabled="disabled" :aria-pressed="item.id === selectedId" :aria-label="petAccessibleLabel(item,item.id === selectedId)" :title="petDisplayName(item) + '，' + petRosterDetails(item)" :data-roster-pet-id="item.id" @click="choose(item.id)"><span class="roster-avatar" aria-hidden="true"><PixelPetSprite :species="item.species" :stage="item.stage" :sick="item.sick" :affinity="item.affinity || 0" /></span><span class="roster-entry-main"><span class="roster-entry-name"><strong>{{ item.name || '这位伙伴' }}</strong><small>第 {{ item.adoptionNo }} 位</small><em v-if="item.id === selectedId">当前</em></span><span class="roster-entry-meta">{{ petRosterDetails(item) }}</span></span></button></li>
    </ul>
    <div v-else class="roster-empty"><p>{{ pets.length ? '没有符合条件的伙伴，试试其他名字或筛选条件。' : '小屋还没有伙伴，领取第一颗蛋后就会出现在这里。' }}</p><button v-if="hasFilters" type="button" class="roster-clear" @click="clearFilters">查看全部伙伴</button></div>
    <footer v-if="pagination.pageCount > 1" class="roster-pagination"><span>第 {{ pagination.page }} / {{ pagination.pageCount }} 页</span><div><button type="button" aria-label="上一页伙伴" :disabled="pagination.page === 1" @click="page--"><ChevronLeft :size="18" aria-hidden="true" /></button><button type="button" aria-label="下一页伙伴" :disabled="pagination.page === pagination.pageCount" @click="page++"><ChevronRight :size="18" aria-hidden="true" /></button></div></footer>
  </section>
</template>
<style scoped>
.pet-roster{max-width:1520px;margin:0 auto 14px;padding:12px;border:1px solid var(--pet-line);border-radius:12px;background:var(--pet-panel);color:var(--pet-ink);min-width:0;container-type:inline-size;container-name:pet-roster}.roster-header,.roster-header>div,.roster-header-actions{display:flex;align-items:center;gap:8px;min-width:0}.roster-header{justify-content:space-between;margin-bottom:8px}.roster-header h2{font-size:14px;font-weight:600;margin:0;white-space:nowrap}.roster-count{min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;color:var(--pet-muted);line-height:1.5}.roster-header-actions{flex-shrink:0;gap:2px}.pet-roster button{cursor:pointer;touch-action:manipulation}.pet-roster button:disabled{cursor:default}.roster-close,.roster-pagination button{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border:0;border-radius:8px;background:transparent;color:var(--pet-muted)}.roster-clear{min-height:44px;padding:6px 8px;border:0;border-radius:8px;background:var(--pet-soft);color:var(--pet-accent);font-size:12px}.roster-filters{display:grid;grid-template-columns:minmax(160px,2fr) repeat(3,minmax(0,1fr));gap:8px;margin-bottom:10px}.roster-filters label{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:12px;color:var(--pet-muted)}.roster-filters input,.roster-filters select{width:100%;min-width:0;min-height:44px;padding:8px;border:1px solid var(--pet-line);border-radius:8px;background:var(--pet-bg);color:var(--pet-ink);font-size:16px;box-sizing:border-box}.roster-search>div{position:relative}.roster-search svg{position:absolute;left:10px;top:14px;pointer-events:none}.roster-search input{padding-left:32px}.roster-list{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;list-style:none;padding:0;margin:0;overflow:visible}.roster-list li{min-width:0}.roster-entry{width:100%;min-width:0;min-height:64px;display:flex;align-items:center;gap:8px;padding:8px;border:1px solid var(--pet-line);border-radius:8px;background:var(--pet-bg);color:var(--pet-ink);text-align:left}.roster-entry.selected{border-color:var(--pet-accent);background:var(--pet-soft)}.roster-entry:hover:not(:disabled){border-color:var(--pet-accent)}.roster-entry:disabled{opacity:1}.roster-avatar{width:36px;height:36px;flex-shrink:0}.roster-avatar :deep(.pet-sprite){width:100%;height:100%}.roster-avatar :deep(*){animation:none!important}.roster-entry-main{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}.roster-entry-name{display:flex;align-items:center;gap:6px;min-width:0}.roster-entry-name strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600}.roster-entry-name small{flex-shrink:0;font-size:12px;color:var(--pet-muted)}.roster-entry-name em{margin-left:auto;flex-shrink:0;font-style:normal;font-size:12px;color:var(--pet-accent)}.roster-entry-meta{font-size:12px;color:var(--pet-muted);line-height:1.45;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.roster-note,.roster-empty{font-size:12px;line-height:1.6;color:var(--pet-muted)}.roster-note{margin:0 0 8px}.roster-empty{padding:8px 0}.roster-empty p{margin:0 0 6px}.roster-pagination{display:flex;align-items:center;justify-content:space-between;margin-top:6px;font-size:12px;color:var(--pet-muted)}.roster-pagination>div{display:flex;gap:4px}.pet-roster button:focus-visible,.pet-roster input:focus-visible,.pet-roster select:focus-visible{outline:2px solid var(--pet-accent);outline-offset:2px}.roster-close:hover,.roster-pagination button:hover:not(:disabled){background:var(--pet-soft)}
@media(max-width:700px){.roster-filters{grid-template-columns:repeat(2,minmax(0,1fr))}.roster-search{order:0}.roster-filters label:last-child{order:1}.roster-filters label:nth-child(2){order:2}.roster-filters label:nth-child(3){order:3}.roster-header>div:first-child{flex-wrap:wrap;gap:3px 8px}.pet-roster{padding:10px}}
@container pet-roster (min-width:560px){.roster-list{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container pet-roster (min-width:900px){.roster-list{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container pet-roster (min-width:1200px){.roster-list{grid-template-columns:repeat(4,minmax(0,1fr))}}
@container pet-roster (max-width:700px){.roster-filters{grid-template-columns:repeat(2,minmax(0,1fr))}.roster-search{order:0}.roster-filters label:last-child{order:1}.roster-filters label:nth-child(2){order:2}.roster-filters label:nth-child(3){order:3}.roster-header>div:first-child{flex-wrap:wrap;gap:3px 8px}}
@media(max-height:500px){.pet-roster{padding-top:10px;padding-bottom:10px}.roster-header{margin-bottom:6px}.roster-filters{margin-bottom:8px}}
</style>
