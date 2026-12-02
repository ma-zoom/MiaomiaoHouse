<script setup>
import {Pause,Play} from "@lucide/vue";
const props=defineProps({pet:{type:Object,required:true},mode:{type:String,default:"auto"},disabled:Boolean,compact:Boolean});
const emit=defineEmits(["change"]);
</script>
<template><button class="pet-roaming-mode" type="button" :disabled="disabled || pet.stage==='egg'" :aria-pressed="mode==='stay'" :aria-label="'让'+pet.name+(mode==='stay'?'自由串门':'暂留当前区域')" :title="pet.stage==='egg'?'神秘蛋先安心孵化':mode==='stay'?'恢复自由串门；睡眠中的伙伴需先叫醒':'暂留当前区域，仍可在房间内漫步'" @click="emit('change',mode==='stay'?'auto':'stay')"><Play v-if="mode==='stay'" :size="14" aria-hidden="true"/><Pause v-else :size="14" aria-hidden="true"/>{{ compact?(mode==='stay'?'串门':'暂留'):(mode==='stay'?'自由串门':'暂留这里') }}</button></template>
<style scoped>.pet-roaming-mode{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:44px;min-width:44px;padding:6px 8px;border:1px solid var(--pet-line);border-radius:8px;background:var(--pet-panel);color:var(--pet-accent);font:inherit;font-size:12px;cursor:pointer}.pet-roaming-mode>svg{flex-shrink:0}.pet-roaming-mode:disabled{opacity:.5;cursor:default}.pet-roaming-mode:focus-visible{outline:2px solid var(--pet-accent);outline-offset:2px}</style>
