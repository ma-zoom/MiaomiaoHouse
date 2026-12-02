<script setup>
import {computed} from "vue";
import {petRoomDecorLayout} from "../utils/petRoomDecor.js";
const props=defineProps({room:String,width:Number,height:Number,size:Number,slots:{type:Array,default:()=>[]},paged:Boolean,dark:Boolean});
const decor=computed(()=>petRoomDecorLayout(props.room,props.width,props.height,props.slots,props.size,props.paged));
const boxStyle=box=>({left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px'});
</script>
<template>
 <div v-if="room==='bedroom'||room==='care'" class="room-decoration" :class="{'is-night':dark}" aria-hidden="true">
  <div class="room-garland" :class="{'care-garland':room==='care'}"><i v-for="i in 9" :key="i" :style="{'--charm':i}"></i></div>
  <svg v-for="item in decor.wall" :key="item.id" class="room-wall-decoration" :data-room-decor="item.kind" :style="boxStyle(item)" viewBox="0 0 80 52" shape-rendering="crispEdges">
   <template v-if="item.kind==='books' || item.kind==='pantry'">
    <path fill="var(--room-trim)" d="M3 6h74v44H3z"/><path fill="var(--room-shelf)" d="M7 10h66v35H7z"/><path fill="var(--room-white)" d="M8 10h64v14H8zM8 28h64v14H8z" opacity=".25"/><path fill="var(--room-trim)" d="M5 24h70v4H5zM8 45h5v7H8zM67 45h5v7h-5z"/>
    <g v-if="item.kind==='books'"><path fill="var(--room-fabric-alt)" d="M11 12h6v12h-6zM48 31h7v11h-7z"/><path fill="var(--room-fabric-third)" d="M19 10h5v14h-5zM58 29h5v13h-5z"/><path fill="var(--room-fabric)" d="M27 13h7v11h-7zM11 33h21v4H11z"/><path fill="var(--room-white)" d="M12 15h4v2h-4zM20 14h3v2h-3zM14 37h20v5H14zM49 33h5v2h-5z"/><path fill="var(--room-fabric-alt)" d="M46 12h4V9h5v3h8v-3h5v5h-3v8H46z"/><path fill="var(--room-white)" d="M51 16h9v6h-9z"/><path fill="var(--room-ink)" d="M50 14h2v2h-2zM60 14h2v2h-2zM55 18h2v2h-2z"/></g>
    <g v-else><path fill="var(--room-fabric-alt)" d="M11 14h12v10H11zM45 33h12v9H45z"/><path fill="var(--room-fabric)" d="M29 12h15v12H29zM11 32h23v10H11z"/><path fill="var(--room-fabric-third)" d="M51 14h15v10H51zM61 30h8v12h-8z"/><path fill="var(--room-trim)" d="M10 11h14v3H10zM28 9h17v3H28zM50 11h17v3H50zM10 29h25v3H10zM44 30h14v3H44zM60 27h10v3H60z"/><path fill="var(--room-white)" d="M14 17h6v4h-6zM34 15h5v6h-5zM55 17h7v4h-7zM17 35h10v4H17zM48 35h6v4h-6z"/></g>
   </template>
   <template v-else-if="item.kind==='mobile'">
    <path fill="var(--room-trim)" d="M39 1h2v8h-2zM8 10h64v2H8zM13 12h2v17h-2zM39 12h2v8h-2zM65 12h2v17h-2z"/>
    <path class="decor-moon" fill="var(--decor-star)" d="M33 20h11v4h-7v10h7v4H33v-4h-4V24h4z"/><path fill="var(--room-fabric-alt)" d="M11 30h6v4h5v5h-5v5h-6v-5H6v-5h5z"/><path fill="var(--room-fabric-third)" d="M63 30h6v4h5v5h-5v5h-6v-5h-5v-5h5z"/>
   </template>
   <template v-else-if="item.kind==='photos'">
    <path fill="var(--room-trim)" d="M3 9h31v35H3zM42 4h35v32H42z"/><path fill="var(--room-white)" d="M7 13h23v27H7zM46 8h27v24H46z"/><path fill="var(--room-fabric-alt)" d="M13 23h12v12H13zM11 20h5v5h-5zM23 20h5v5h-5z"/><path fill="var(--room-fabric-third)" d="M51 21h16v7H51zM55 14h8v9h-8z"/><path fill="var(--room-ink)" d="M16 27h2v2h-2zM23 27h2v2h-2z"/><path fill="var(--decor-star)" d="M51 10h4v4h-4z"/>
   </template>
   <template v-else-if="item.kind==='towels'">
    <path fill="var(--room-trim)" d="M4 6h72v4H4zM9 10h3v6H9zM38 10h3v6h-3zM66 10h3v6h-3z"/><path fill="var(--room-fabric-alt)" d="M7 16h19v29H7z"/><path fill="var(--room-fabric-third)" d="M32 16h21v33H32z"/><path fill="var(--room-white)" d="M59 16h15v24H59zM9 37h15v3H9zM35 41h15v3H35z"/><path fill="var(--room-trim)" d="M6 45h21v3H6zM31 49h23v3H31z"/>
   </template>
   <template v-else-if="item.kind==='medical'">
    <path fill="var(--room-trim)" d="M3 4h43v45H3zM53 12h23v33H53z"/><path fill="var(--room-white)" d="M7 8h35v37H7zM56 16h17v26H56z"/><path fill="var(--room-fabric)" d="M20 13h9v6h6v8h-6v7h-9v-7h-6v-8h6z"/><path fill="var(--room-shelf)" d="M59 10h10v8H59z"/><path fill="var(--room-fabric-third)" d="M59 23h11v2H59zM59 29h8v2h-8zM59 35h10v2H59z"/>
   </template>
   <template v-else>
    <path fill="var(--room-trim)" d="M23 3h34v4h6v7h4v24h-4v7h-6v4H23v-4h-6v-7h-4V14h4V7h6z"/><path fill="var(--room-white)" d="M25 7h30v4h6v28h-6v6H25v-6h-6V11h6z"/><path fill="var(--room-line)" d="M38 10h3v5h-3zM38 38h3v5h-3zM22 24h5v3h-5zM53 24h5v3h-5z"/><path fill="var(--room-ink)" d="M37 18h4v10H30v-4h7zM41 26h11v3H41z"/>
   </template>
  </svg>
  <svg v-for="item in decor.floor" :key="item.id" class="room-floor-decoration" :data-room-decor="item.kind" :style="boxStyle(item)" :viewBox="'0 0 '+(item.kind==='plant'?'40 64':'80 44')" shape-rendering="crispEdges">
   <template v-if="item.kind==='plant'"><path fill="var(--decor-shadow)" d="M5 59h31v5H5z"/><path fill="var(--room-trim)" d="M8 40h25v17h-4v5H12v-5H8z"/><path fill="var(--room-fabric-alt)" d="M11 43h19v12H11z"/><path fill="var(--decor-leaf)" d="M18 17h4v25h-4zM5 13h12v6h5v10h-9v-4H9v-4H5zM22 5h11v5h4v9h-6v5h-9z"/><path fill="var(--decor-leaf-light)" d="M9 15h7v4h-7zM26 8h6v5h-6z"/></template>
   <template v-else-if="item.kind==='toybox'"><path fill="var(--decor-shadow)" d="M4 37h72v6H4z"/><path fill="var(--room-trim)" d="M5 16h70v24H5z"/><path fill="var(--room-shelf)" d="M9 20h62v16H9z"/><path fill="var(--room-fabric-alt)" d="M13 6h6V2h8v4h6v16H13z"/><path fill="var(--room-white)" d="M17 12h12v8H17zM31 22h18v5H31z"/><path fill="var(--room-fabric-third)" d="M49 10h11V5h8v10h-3v7H49z"/><path fill="var(--room-ink)" d="M17 8h2v2h-2zM27 8h2v2h-2z"/></template>
   <template v-else-if="item.kind==='bookstack'"><path fill="var(--decor-shadow)" d="M4 36h72v6H4z"/><path fill="var(--room-fabric-third)" d="M5 29h68v10H5z"/><path fill="var(--room-white)" d="M11 31h58v5H11zM18 21h52v5H18z"/><path fill="var(--room-fabric-alt)" d="M12 18h61v11H12z"/><path fill="var(--room-white)" d="M18 21h50v5H18z"/><path fill="var(--room-fabric)" d="M7 7h56v11H7z"/><path fill="var(--room-white)" d="M13 10h46v5H13z"/></template>
   <template v-else-if="item.kind==='hamper'"><path fill="var(--decor-shadow)" d="M9 37h62v6H9z"/><path fill="var(--room-trim)" d="M12 13h56v25H12zM9 11h62v5H9z"/><path fill="var(--room-fabric-third)" d="M17 16h46v19H17z"/><path fill="var(--room-white)" d="M18 8h22v8H18zM31 4h25v9H31z"/><path fill="var(--room-line)" d="M20 21h40v2H20zM20 28h40v2H20zM27 17h2v17h-2zM49 17h2v17h-2z"/></template>
   <template v-else><path fill="var(--decor-shadow)" d="M5 38h70v6H5z"/><path fill="var(--room-trim)" d="M7 12h4v24H7zM68 12h4v24h-4zM7 17h65v5H7zM7 31h65v5H7zM13 37h7v6h-7zM59 37h7v6h-7z"/><path fill="var(--room-fabric-third)" d="M15 6h11v11H15zM29 8h13v9H29z"/><path fill="var(--room-white)" d="M14 3h13v4H14zM49 5h13v12H49zM17 25h40v6H17z"/><path fill="var(--room-fabric)" d="M53 7h4v2h3v4h-3v3h-4v-3h-3V9h3z"/></template>
  </svg>
 </div>
</template>
<style scoped>
.room-decoration{--decor-leaf:#76966f;--decor-leaf-light:#a4bb8b;--decor-star:#e3c88f;--decor-shadow:#65452a22;position:absolute;inset:0;pointer-events:none}.room-decoration *{pointer-events:none}.room-wall-decoration,.room-floor-decoration{position:absolute;display:block;overflow:visible}.room-wall-decoration{z-index:2}.room-floor-decoration{z-index:0}.room-garland{position:absolute;z-index:2;left:10px;right:10px;top:7px;height:10px;border-top:1px dashed var(--room-line);display:flex;justify-content:space-around}.room-garland i{display:block;width:7px;height:9px;clip-path:polygon(50% 0,63% 35%,100% 38%,73% 61%,81% 100%,50% 77%,19% 100%,27% 61%,0 38%,37% 35%);background:var(--decor-star);transform:translateY(calc(var(--charm)*1px / 6))}.care-garland i{width:6px;height:7px;clip-path:polygon(50% 0,100% 40%,50% 100%,0 40%);background:var(--room-fabric-third)}.is-night{--decor-leaf:#879b76;--decor-leaf-light:#a3b38d;--decor-star:#d4ba85;--decor-shadow:#111c192e}.is-night .room-garland i{animation:room-star-glow 4s ease-in-out infinite;animation-delay:calc(var(--charm)*-.4s)}@keyframes room-star-glow{50%{opacity:.55}}@media(prefers-reduced-motion:reduce){.is-night .room-garland i{animation:none}}
</style>
