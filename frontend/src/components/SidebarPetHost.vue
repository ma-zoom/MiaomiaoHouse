<script setup>
import {computed,ref,watch} from "vue";
import {Settings} from "@lucide/vue";
import YierBubuPet from "./YierBubuPet.vue";
import PetCompanionWidget from "./PetCompanionWidget.vue";
import PetCompanionSettings from "./PetCompanionSettings.vue";
import {HOUSE_COMPANION_ID} from "../constants/sidebarPets.js";
const props=defineProps({pets:{type:Array,default:()=>[]},session:Object,storageScope:String,active:{type:Boolean,default:true}}),emit=defineEmits(["open-room"]),settings=ref(null);
const classicPets=computed(()=>props.pets.filter(p=>p.id!==HOUSE_COMPANION_ID)),allowHouse=computed(()=>props.pets.some(p=>p.id===HOUSE_COMPANION_ID)&&!!props.session?.state.enabled),houseActive=computed(()=>allowHouse.value&&(props.session.state.sidebarMode==="house"||!classicPets.value.length)),visible=computed(()=>houseActive.value||classicPets.value.length>0);
function openSettings(){settings.value?.open();}
watch(allowHouse,value=>{if(!value)settings.value?.close();});
</script>
<template><div v-if="visible" class="sidebar-pet-host"><PetCompanionWidget v-if="houseActive" surface="sidebar" :session="session" :active="active" @settings="openSettings" @open-room="id => emit('open-room',id)" /><template v-else><YierBubuPet :pets="classicPets" :storage-scope="storageScope" /><button v-if="session?.state.enabled" class="classic-mode-settings" type="button" aria-label="侧栏陪伴设置" title="陪伴设置" @click="openSettings"><Settings :size="16" aria-hidden="true" /></button></template><PetCompanionSettings ref="settings" surface="sidebar" :session="session" :allow-house="allowHouse" :classic-available="classicPets.length > 0" @open-room="id => emit('open-room',id)" /></div></template>
<style scoped>.sidebar-pet-host{position:relative;flex:0 0 auto;min-width:0}.classic-mode-settings{position:absolute;left:0;top:0;display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:9px;background:transparent;color:#64748b;cursor:pointer}.classic-mode-settings:focus-visible{outline:2px solid #8b68a8;outline-offset:1px}html.dark .classic-mode-settings{color:#b8aebf}</style>
