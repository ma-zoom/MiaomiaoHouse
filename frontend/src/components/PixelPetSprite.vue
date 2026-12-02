<script setup>
import { computed } from "vue";
import { getPixelPetSpecies } from "../../../shared/pixelPetSpecies.mjs";
const props = defineProps({ species: { type:String,default:"star-sprout" },stage: { type: String, default: "egg" }, sick: Boolean, action: { type: String, default: "idle" }, affinity: { type: Number, default: 0 }, expression: { type: String, default: "neutral" } });
const type=computed(()=>getPixelPetSpecies(props.species));
const grown = computed(() => ["child", "teen", "adult"].includes(props.stage));
const big = computed(() => ["teen", "adult"].includes(props.stage));
const adult=computed(()=>props.stage==="adult");
</script>

<template>
  <svg viewBox="0 0 64 64" class="pet-sprite" :data-species="type.id" :data-stage="stage" shape-rendering="crispEdges" aria-hidden="true">
    <g v-if="stage === 'egg'" class="pet-egg">
      <path fill="#53465e" d="M26 12h12v4h6v6h4v8h4v16h-4v6h-6v4H22v-4h-6v-6h-4V30h4v-8h4v-6h6z" />
      <path :fill="type.eggShell" d="M26 16h12v4h6v10h4v16h-6v6H22v-6h-6V30h4V20h6z" />
      <path :fill="type.id === 'star-sprout' ? '#fff3d9' : '#fff3e8'" d="M26 20h8v4h-8v8h-6v-8h6z" />
      <path :fill="type.eggPatch" d="M34 25h6v6h-6zM22 37h8v6h-8zM36 44h6v5h-6z" />
      <path v-if="type.id === 'star-sprout'" :fill="type.eggMark" d="M30 30h4v4h4v4h-8v4h-4v-8h4z" />
      <g v-else-if="type.id === 'moss-turtle'" class="egg-leaf"><path :fill="type.eggMark" d="M26 32h12v4h-4v4h-8z"/><path fill="#dce6bd" d="M28 34h2v6h-2z"/></g>
      <path v-else-if="type.id === 'cloud-puff'" class="egg-cloud" :fill="type.eggMark" d="M28 31h8v4h4v5H24v-5h4z" />
      <g v-else class="egg-flame"><path :fill="type.eggMark" d="M31 29h4v5h4v8H27v-8h4z"/><path fill="#f7cb79" d="M31 36h4v5h-4z"/></g>
    </g>
    <g v-else :class="[type.id, { 'is-sick': sick }]">
      <g v-if="type.id === 'star-sprout'" class="pet-body">
      <g v-if="big" class="pet-tail">
        <path fill="#53465e" d="M48 34h6v-8h6v16h-4v8H46z" />
        <path fill="#c4a8e2" d="M50 38h6v-8h2v10h-4v6h-6z" />
        <path v-if="stage === 'adult'" fill="#f4cf77" d="M55 24h4v-4h2v4h3v4h-3v4h-4v-4h-3v-4z" />
      </g>
      <g class="pet-ear-left">
        <path v-if="grown" fill="#53465e" d="M18 26V10h8v8h4v10z" />
        <path v-if="grown" fill="#acceb7" d="M21 22V13h3v8h4v5z" />
        <path v-else fill="#53465e" d="M20 24v-8h8v12z" />
        <path v-if="!grown" fill="#b6d7c0" d="M23 21v-2h3v5z" />
      </g>
      <g class="pet-ear-right">
        <path v-if="grown" fill="#53465e" d="M38 26V18h4V8h8v18z" />
        <path v-if="grown" fill="#acceb7" d="M41 24v-4h4v-9h3v13z" />
        <path v-else fill="#53465e" d="M38 27v-9h8v8z" />
        <path v-if="!grown" fill="#b6d7c0" d="M41 23v-2h3v3z" />
      </g>
      <path fill="#53465e" :d="big ? 'M20 22h24v4h6v8h4v14h-4v6H16v-6h-4V34h4v-8h4z' : 'M24 24h16v4h8v8h4v12h-4v6H16v-6h-4V36h4v-8h8z'" />
      <path :fill="sick ? '#b8aec5' : '#cbb5e7'" :d="big ? 'M20 28h24v2h6v18h-6v3H20v-3h-4V34h4z' : 'M24 28h16v4h8v6h1v10h-7v3H22v-3h-7V38h1v-6h8z'" />
      <path fill="#e5d6f3" d="M24 30h10v3H24v6h-4v-6h4z" />
      <path fill="#eadff4" d="M26 45h14v6H26z" />
      <path v-if="big" fill="#acceb7" d="M17 41h4v4h-4zM44 41h5v4h-5z" />
      <path fill="#53465e" d="M20 51h8v5h-8zM38 51h8v5h-8z" />
      </g>
      <g v-else-if="type.id === 'moss-turtle'" class="pet-body">
        <g v-if="big" class="pet-tail"><path fill="#435e53" d="M48 39h10v4h4v4H48z"/><path fill="#a4c779" d="M50 41h8v4h-8z"/></g>
        <path fill="#435e53" :d="big ? 'M18 24h26v4h10v6h4v14h-6v6H14v-6H8V34h4v-6h6z' : 'M24 28h16v4h8v6h4v10h-6v6H18v-6h-6V38h4v-6h8z'" />
        <path :fill="sick ? '#a8b6a4' : '#729878'" :d="big ? 'M18 28h26v4h10v14h-6v5H18v-5h-6V34h6z' : 'M24 32h16v4h8v12h-6v3H22v-3h-7V38h9z'" />
        <path v-if="grown" fill="#a3bd77" d="M20 28h22v4H20zM12 35h6v10h-6zM48 35h6v10h-6z" />
        <path v-if="big" fill="#435e53" d="M18 29h3v6h-3zM42 29h3v6h-3zM10 40h9v3h-9zM45 40h10v3H45z" />
        <g class="pet-ear-left"><path fill="#435e53" :d="grown ? 'M27 29V17H17v-7h10v5h5v14z' : 'M28 30V22h-7v-6h7v5h4v9z'"/><path fill="#b1d17b" :d="grown ? 'M20 13h6v5h-6zM29 19h2v8h-2z' : 'M23 18h4v3h-4zM29 24h2v4h-2z'"/></g>
        <g v-if="grown" class="pet-ear-right"><path fill="#435e53" d="M33 28V17h4v-5h10v7H37v9z"/><path fill="#91b96e" d="M37 15h7v3h-7zM35 19h2v7h-2z"/></g>
        <g v-if="adult" class="pet-flower"><path fill="#edc4cc" d="M26 9h5V6h5v3h5v5h-5v3h-5v-3h-5z"/><path fill="#e6bb68" d="M31 9h5v5h-5z"/></g>
        <path :fill="sick ? '#c5cbbb' : '#cadbaa'" d="M23 33h20v4h5v11h-5v4H21v-4h-5V37h7z" />
        <path fill="#e4ebc9" d="M24 34h10v3H24zM26 47h14v4H26z" />
        <path fill="#435e53" d="M17 51h10v5H17zM38 51h10v5H38z" />
      </g>
      <g v-else-if="type.id === 'cloud-puff'" class="pet-body">
        <g v-if="big" class="pet-ear-left pet-wing"><path fill="#516b8e" :d="adult ? 'M18 33H8v-7H2v16h4v7h16z' : 'M18 35H8v8H4v5h18z'"/><path fill="#e9f3fa" :d="adult ? 'M16 35H8v-5H5v12h4v4h11z' : 'M18 38h-7v6H7v2h13z'"/></g>
        <g v-if="big" class="pet-tail pet-wing"><path fill="#516b8e" :d="adult ? 'M46 33h10v-7h6v16h-4v7H42z' : 'M46 35h10v8h4v5H42z'"/><path fill="#e9f3fa" :d="adult ? 'M48 35h8v-5h3v12h-4v4H44z' : 'M46 38h7v6h4v2H44z'"/></g>
        <g class="pet-ear-right"><path fill="#516b8e" :d="grown ? 'M23 25v-9h6v-6h9v6h7v11z' : 'M25 29v-8h7v-5h6v13z'"/><path fill="#eff6fa" :d="grown ? 'M26 25v-7h6v-5h3v5h7v7z' : 'M28 28v-5h6v-5h2v10z'"/></g>
        <path fill="#516b8e" :d="big ? 'M20 25h24v4h8v6h4v11h-4v5h-7v5H20v-4h-9v-6H7V35h5v-6h8z' : 'M23 28h20v4h7v5h4v10h-6v6H18v-5h-6V36h5v-4h6z'" />
        <path :fill="sick ? '#b6c3d0' : '#bfdcee'" :d="big ? 'M20 29h24v3h8v14h-8v6H20v-4h-8V35h8z' : 'M23 32h20v3h7v12h-7v3H20v-3h-5V36h8z'" />
        <path fill="#eaf4fa" :d="big ? 'M18 32h9v-3h15v3h8v5h-7v-3H27v4h-9z' : 'M20 33h8v-2h11v4H28v3h-8z'" />
        <path v-if="grown" fill="#9bbbd8" d="M14 43h5v4h-5zM46 43h6v4h-6z" />
        <path fill="#eaf4fa" d="M25 47h17v4H25z" />
        <path fill="#516b8e" d="M20 51h8v5h-8zM38 51h8v5h-8z" />
        <g v-if="adult" class="pet-cloud-crown"><path fill="#f3d991" d="M25 19h4v-6h7v4h5v3H25z"/><path fill="#fff1bb" d="M30 14h4v4h-4z"/></g>
      </g>
      <g v-else class="pet-body">
        <g v-if="grown" class="pet-tail"><path fill="#785349" :d="big ? 'M44 37h8v-8h4v-9h6v26h-4v7H44z' : 'M45 42h8v-8h7v14h-5v5H43z'"/><path :fill="sick ? '#c7b3a1' : '#df9868'" :d="big ? 'M48 40h7v-9h4v-7h1v21h-5v5h-9z' : 'M48 44h7v-7h3v9h-5v4h-7z'"/><path fill="#f8dfae" :d="big ? 'M56 24h4v13h-5v-6h1z' : 'M55 37h3v7h-3z'"/><path v-if="adult" fill="#edba62" d="M56 20h3v-6h3v10h2v7h-4v5h-5v-8h1z"/><path v-if="adult" fill="#fff0bb" d="M59 22h3v8h-3z"/></g>
        <g class="pet-ear-left"><path fill="#785349" :d="grown ? 'M16 29V9h6v5h6v9h5v8z' : 'M19 30V18h7v5h5v9z'"/><path fill="#e3a185" :d="grown ? 'M19 23V13h2v5h4v6z' : 'M22 26v-5h3v5z'"/></g>
        <g class="pet-ear-right"><path fill="#785349" :d="grown ? 'M36 30v-9h5v-9h5V7h5v22z' : 'M37 31v-8h5v-7h6v14z'"/><path fill="#e3a185" :d="grown ? 'M41 25v-3h3v-7h4v9z' : 'M41 27v-3h3v-5h2v8z'"/></g>
        <path fill="#785349" :d="big ? 'M20 24h24v4h6v8h4v8h-6v6h-5v5H23v-5h-7v-6h-5V34h5v-6h4z' : 'M24 28h16v4h9v7h4v8h-6v7H18v-7h-6V37h6v-5h6z'" />
        <path :fill="sick ? '#c7b3a1' : '#e8ae79'" :d="big ? 'M20 28h24v4h6v11h-6v5h-4v4H24v-4h-5v-5h-5v-9h6z' : 'M24 32h16v3h9v11h-6v5H22v-5h-7V38h9z'" />
        <path fill="#f4c794" d="M22 30h10v3H22z" />
        <path fill="#f8e4bf" d="M20 40h9v3h9v-3h10v8h-6v4H24v-4h-4z" />
        <path v-if="big" fill="#b27654" d="M29 28h8v3h-8zM31 32h4v2h-4z" />
        <path v-if="adult" fill="#f8e4bf" d="M20 49h6v5h13v-5h7v4h-5v4H25v-4h-5z" />
        <path fill="#785349" d="M21 51h8v5h-8zM38 51h8v5h-8z" />
      </g>
      <g class="pet-face">
        <path v-if="sick" fill="#53465e" d="M22 36h8v2h-8zM37 36h8v2h-8zM29 44h10v2H29z" />
        <g v-else>
          <g v-if="expression === 'happy'" class="pet-happy-eyes"><path fill="#423447" d="M23 37h2v-2h4v2h2v2h-2v-2h-4v2h-2zM38 37h2v-2h4v2h2v2h-2v-2h-4v2h-2z" /></g>
          <g v-else-if="expression === 'content'" class="pet-content-eyes"><path fill="#423447" d="M23 38h8v2h-8zM38 38h8v2h-8z" /></g>
          <g v-else-if="expression === 'wink'" class="pet-wink-eyes"><path fill="#423447" d="M23 38h8v2h-8zM39 35h4v7h-4z" /><path fill="#fff5e8" d="M40 35h2v2h-2z" /></g>
          <g v-else class="pet-eyes"><path fill="#423447" d="M24 35h4v7h-4zM39 35h4v7h-4z" /><path fill="#fff5e8" d="M25 35h2v2h-2zM40 35h2v2h-2z" /></g>
          <path v-if="action === 'feed'" fill="#53465e" d="M31 43h6v5h-6z" />
          <path v-else-if="expression === 'happy'" fill="#53465e" d="M29 43h10v2h-2v3h-6v-3h-2z" />
          <path v-else fill="#53465e" d="M30 44h2v2h4v-2h2v4h-8z" />
        </g>
        <path fill="#e9a8b2" d="M20 42h6v3h-6zM42 42h5v3h-5z" />
      </g>
      <path v-if="type.id === 'ember-fox'" fill="#785349" d="M32 42h4v2h-4z" />
      <path v-if="affinity >= 70" class="pet-affinity-star" fill="#f4cf77" d="M31 22h4v-4h3v4h4v3h-4v4h-3v-4h-4z" />
    </g>
  </svg>
</template>

<style scoped>
.pet-sprite { display:block; width:128px; height:128px; overflow:visible; image-rendering:pixelated; }
.pet-tail,.pet-ear-left,.pet-ear-right { transform-box:fill-box; transform-origin:bottom center; }
.pet-tail { animation:tail-sway 2.4s steps(2,end) infinite; }
.pet-eyes { animation:pet-blink 6s steps(1,end) infinite; transform-origin:center; transform-box:fill-box; }
@keyframes tail-sway { 50% { transform:rotate(8deg); } }
@keyframes pet-blink { 0%,93%,100%{transform:scaleY(1)}95%,97%{transform:scaleY(.15)} }
@media(prefers-reduced-motion:reduce) { .pet-tail,.pet-eyes { animation:none; } }
</style>