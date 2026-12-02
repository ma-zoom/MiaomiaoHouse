<script setup>
import { computed } from "vue";
import { Heart, Droplets, Smile, Utensils } from "@lucide/vue";
const props = defineProps({ pet: { type: Object, required: true }, compact: Boolean });
const stats = computed(() => [
  { key: "satiety", label: "饱食", icon: Utensils, value: props.pet.stats.satiety },
  { key: "cleanliness", label: "清洁", icon: Droplets, value: props.pet.stats.cleanliness },
  { key: "health", label: "健康", icon: Heart, value: props.pet.stats.health },
  { key: "mood", label: "心情", icon: Smile, value: props.pet.stats.mood }
]);
</script>
<template>
  <div class="pet-stats" :class="{ 'is-compact': compact }" aria-label="宠物状态">
    <div v-for="stat in stats" :key="stat.key" class="pet-stat" :class="{ low: stat.value < 35 }">
      <div class="stat-label"><component :is="stat.icon" :size="15" aria-hidden="true" /><span>{{ stat.label }}</span><strong>{{ Math.round(stat.value) }}<small v-if="!compact">/100</small></strong></div>
      <progress :value="stat.value" max="100" :aria-label="`${stat.label} ${Math.round(stat.value)}，满分100`"></progress>
    </div>
  </div>
</template>
<style scoped>
.pet-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 20px;}.stat-label{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--pet-muted);margin-bottom:6px}.stat-label>svg{flex-shrink:0}.stat-label>span{white-space:nowrap}.stat-label strong{flex-shrink:0;margin-left:auto;font-size:14px;color:var(--pet-ink);font-variant-numeric:tabular-nums}.stat-label small{font-size:10px;font-weight:400;color:var(--pet-muted);margin-left:2px}.pet-stat progress{display:block;width:100%;height:7px;border:0;border-radius:4px;overflow:hidden;background:var(--pet-track);color:var(--pet-green);appearance:none}.pet-stat progress::-webkit-progress-bar{background:var(--pet-track)}.pet-stat progress::-webkit-progress-value{background:var(--pet-green);border-radius:4px}.pet-stat progress::-moz-progress-bar{background:var(--pet-green);border-radius:4px}.pet-stat.low progress{color:var(--pet-warn)}.pet-stat.low progress::-webkit-progress-value{background:var(--pet-warn)}.pet-stat.low progress::-moz-progress-bar{background:var(--pet-warn)}
.pet-stats.is-compact{gap:7px 10px}.pet-stats.is-compact .stat-label{gap:4px;margin-bottom:3px;font-size:12px;line-height:16px}.pet-stats.is-compact .stat-label>svg{width:12px;height:12px}.pet-stats.is-compact .stat-label strong{font-size:12px;line-height:16px}.pet-stats.is-compact .pet-stat progress{height:5px}
</style>