<script setup>
defineProps({frontOnly:Boolean,hideFront:Boolean,resting:Boolean,sheltering:Boolean});
</script>
<template>
 <svg viewBox="0 0 160 150" shape-rendering="crispEdges" aria-hidden="true">
  <g v-if="!frontOnly">
   <path fill="var(--scenery-shadow)" d="m15 119 74-25 65 26-74 29z"/>
   <path fill="var(--scenery-stoneShade)" d="m18 112 58 26v8l-58-26z"/><path fill="var(--scenery-stone)" d="m76 138 72-24v8l-72 24z"/>
   <path fill="var(--scenery-floor)" d="m18 112 70-24 60 26-72 24z"/><path fill="var(--scenery-timberLight)" d="m27 112 61-20 50 22-62 21z"/>
   <path fill="var(--scenery-timber)" d="m45 108 51 22 2-1-50-22zm22-7 50 22 2-1-49-22zm21-7 48 21 2-1-47-21z" opacity=".45"/>
   <path fill="var(--scenery-stoneLight)" d="m81 140 24-8 13 5-25 9z"/><path fill="var(--scenery-stone)" d="m93 146 25-9v4l-25 9z"/>
   <path fill="var(--scenery-timberShade)" d="m85 29 7 2v65l-7 2zM31 88l54-18v5L31 94z"/>
   <path fill="var(--scenery-timber)" d="m88 32 3 1v61l-3 1zM37 92l3-1v19l-3 1zm23-8 3-1v19l-3 1z"/>
   <path fill="var(--scenery-timberLight)" d="m31 86 54-18v4L31 90zm4 17 49-16 5 4-49 17z"/>
   <path fill="var(--scenery-timberShade)" d="m40 108 49-17v4l-49 17zM45 110l4-1v9l-4-1zm32-11 4-1v9l-4 2z"/>
   <path fill="var(--scenery-stoneShade)" d="m76 99 8 3v17l-8-3z"/><path fill="var(--scenery-stone)" d="m84 102 8-3v17l-8 3z"/><path fill="var(--scenery-stoneLight)" d="m65 97 18-6 19 7-18 6z"/>
  </g>
  <g v-if="!hideFront">
   <path fill="var(--scenery-timberShade)" d="m24 51 7 3v62l-7-3zm110-6 7 3v70l-7 3zM72 71l7 3v63l-7-3z"/>
   <path fill="var(--scenery-timberLight)" d="m26 55 2 1v55l-2-1zm110-5 2 1v65l-2 1zM75 77l2 1v54l-2-1z"/>
   <path fill="var(--scenery-timber)" d="m79 119 55-18v4l-55 18zM91 119l3-1v15l-3 1zm22-7 3-1v15l-3 1z"/>
   <path fill="var(--scenery-timberLight)" d="m79 117 55-18v3l-55 18z"/>
   <path fill="var(--scenery-roofEdge)" d="m4 41 80-26 72 29v8L73 81 4 49z"/>
   <path fill="var(--scenery-roof)" d="M4 41 57 19 79 3 85 4 99 21 156 44 73 73z"/>
   <path fill="var(--scenery-roofLight)" d="m84 6 15 15 57 23-83 29 11-38z"/>
   <path fill="var(--scenery-roofEdge)" d="m82 5 4 1-1 28-11 39-3-1 10-39z"/>
   <path fill="var(--scenery-roofLight)" d="m20 38 55-19-2 4-47 17zm20 9 34-12-1 4-27 10z" opacity=".7"/>
   <path fill="var(--scenery-roof)" d="m85 23 38 16-4 2-35-14zm-3 16 58 10-6 2-53-8zM79 56l34 5-5 2-30-3z"/>
   <path fill="var(--scenery-timberShade)" d="m77 0 11 2v5L77 5zM5 43l68 30v4L5 47z"/>
   <g class="pavilion-lantern"><path fill="var(--scenery-timberShade)" d="M43 63h2v8h-2zM117 65h2v8h-2z"/><path fill="var(--scenery-lamp)" d="M40 71h8v11h-8zM114 73h8v11h-8z"/><path fill="var(--scenery-timber)" d="M39 70h10v2H39zM39 81h10v2H39zM113 72h10v2h-10zM113 83h10v2h-10z"/></g>
   <g v-if="sheltering" transform="translate(138 88)"><path fill="var(--scenery-waterDeep)" d="M-6 0h12v2h3v4H-9V2h3zM0 6h2v9h-2z"/><path fill="var(--scenery-waterLight)" d="M-4 0h8v2h3v2H-7V2h3z"/></g>
   <g v-if="resting" class="pavilion-dozing" fill="var(--scenery-koiWhite)"><text x="139" y="97" font-size="9">z</text><text x="145" y="86" font-size="12">Z</text></g>
  </g>
 </svg>
</template>
