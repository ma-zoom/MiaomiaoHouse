<script setup>
import landscape480 from "../../assets/calendar-landscape-480.webp";
import landscape768 from "../../assets/calendar-landscape-768.webp";
import landscape1086 from "../../assets/calendar-landscape-1086.webp";
import landscape1536 from "../../assets/calendar-landscape-1536.webp";
import landscape2172 from "../../assets/calendar-landscape-2172.webp";
import original from "../../assets/calendar-landscape.png";

defineProps({ view: { type: String, required: true }, almanac: Boolean });

const sources = [
  `${landscape480} 480w`, `${landscape768} 768w`, `${landscape1086} 1086w`,
  `${landscape1536} 1536w`, `${landscape2172} 2172w`
].join(", ");

// 同一月视图的月历横幅和详情图共用一档，窄屏取整行宽度，矮桌面只显示侧栏插画。
const sizes = {
  month: "(max-width: 960px) 100vw, (max-height: 640px) 392px, 68vw",
  week: "(max-width: 960px) 100vw, 380px",
  day: "(max-width: 960px) 100vw, 680px"
};
</script>

<template>
  <picture>
    <source type="image/webp" :sizes="sizes[view]" :srcset="sources" />
    <img :class="{ landscape: !almanac }" :src="original" width="2172" height="724" alt="" />
  </picture>
</template>

<style scoped>
picture {
  display: contents;
}
</style>
