<script setup>
import {computed} from "vue";
import {CLASSIC_PET_SIZE} from "../utils/petClassicCompanions.js";
const props=defineProps({character:{type:String,default:"pony"},pose:{type:String,default:"side-right"},blinking:Boolean,size:{type:Number,default:CLASSIC_PET_SIZE},square:Boolean});
const dimension=computed(()=>Math.max(16,Number.isFinite(props.size)?props.size:CLASSIC_PET_SIZE));
const frameStyle=computed(()=>({width:dimension.value+"px",height:(props.square?dimension.value:dimension.value*62/76)+"px","--classic-pet-scale":dimension.value/76}));
</script>
<template><span class="classic-pet-sprite" :data-classic-type="character" :style="frameStyle" aria-hidden="true"><span class="classic-pet-motion"><span class="classic-pet-art">
      <!-- 🦄 像素小马 -->
      <span v-if="character === 'pony'" class="pixel-pony" :class="[`pose-${pose}`, { 'is-blinking': blinking }]">
        <span class="pony-tail"></span>
        <span class="pony-body"></span>
        <span class="pony-belly"></span>
        <span class="pony-patch"></span>
        <span class="pony-neck"></span>
        <span class="pony-mane"></span>
        <span class="pony-head"></span>
        <span class="pony-ear ear-left"></span>
        <span class="pony-ear ear-right"></span>
        <span class="pony-muzzle"></span>
        <span class="pony-nostril"></span>
        <span class="pony-eye eye-left"></span>
        <span class="pony-eye eye-right"></span>
        <span class="pony-cheek"></span>
        <span class="pony-scarf"></span>
        <span class="pony-leg leg-front-left"></span>
        <span class="pony-leg leg-front-right"></span>
        <span class="pony-leg leg-back-left"></span>
        <span class="pony-leg leg-back-right"></span>
      </span>

      <!-- 🐱 像素小猫 -->
      <span v-else-if="character === 'cat'" class="pixel-cat" :class="[`pose-${pose}`, { 'is-blinking': blinking }]">
        <span class="cat-tail"></span>
        <span class="cat-body"></span>
        <span class="cat-head"></span>
        <span class="cat-ear ear-left"></span>
        <span class="cat-ear ear-right"></span>
        <span class="cat-eye eye-left"></span>
        <span class="cat-eye eye-right"></span>
        <span class="cat-nose"></span>
        <span class="cat-whisker whisker-left"></span>
        <span class="cat-whisker whisker-right"></span>
        <span class="cat-leg leg-left"></span>
        <span class="cat-leg leg-right"></span>
      </span>

      <!-- 🦖 像素小恐龙 -->
      <span v-else-if="character === 'dino'" class="pixel-dino" :class="[`pose-${pose}`]">
        <span class="dino-tail"></span>
        <span class="dino-body"></span>
        <span class="dino-head"></span>
        <span class="dino-eye"></span>
        <span class="dino-spikes"></span>
        <span class="dino-leg leg-left"></span>
        <span class="dino-leg leg-right"></span>
      </span>

      <!-- 🐶 像素小狗 -->
      <span v-else-if="character === 'dog'" class="pixel-dog" :class="[`pose-${pose}`, { 'is-blinking': blinking }]">
        <span class="dog-tail"></span>
        <span class="dog-body"></span>
        <span class="dog-head"></span>
        <span class="dog-muzzle"></span>
        <span class="dog-ear ear-left"></span>
        <span class="dog-ear ear-right"></span>
        <span class="dog-eye eye-left"></span>
        <span class="dog-eye eye-right"></span>
        <span class="dog-nose"></span>
        <span class="dog-leg leg-left"></span>
        <span class="dog-leg leg-right"></span>
      </span>

      <!-- 🤖 像素变形金刚 -->
      <span v-else-if="character === 'transformer'" class="pixel-transformer" :class="[`pose-${pose}`]">
        <span class="tf-head">
          <span class="tf-antenna antenna-left"></span>
          <span class="tf-antenna antenna-right"></span>
          <span class="tf-crest"></span>
          <span class="tf-mask"></span>
          <span class="tf-eye eye-left"></span>
          <span class="tf-eye eye-right"></span>
        </span>
        <span class="tf-chest">
          <span class="tf-window window-left"></span>
          <span class="tf-window window-right"></span>
        </span>
        <span class="tf-shoulder shoulder-left"></span>
        <span class="tf-shoulder shoulder-right"></span>
        <span class="tf-arm arm-left"></span>
        <span class="tf-arm arm-right"></span>
        <span class="tf-waist"></span>
        <span class="tf-leg leg-left"></span>
        <span class="tf-leg leg-right"></span>
      </span>

</span></span></span></template>
<style scoped>
.classic-pet-sprite{position:relative;display:block;flex:none;pointer-events:none}.classic-pet-motion{position:absolute;inset:0;transform:scaleX(var(--classic-pet-direction,1))}.classic-pet-art{position:absolute;left:50%;top:50%;width:76px;height:62px;transform:translate(-50%,-50%) scale(var(--classic-pet-scale,1));transform-origin:center}
@media(prefers-reduced-motion:reduce){.classic-pet-motion,.classic-pet-art :deep(*){animation:none!important;transition:none!important}}
</style>
