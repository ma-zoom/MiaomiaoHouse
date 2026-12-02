<script setup>
import { computed } from "vue";
import { Utensils, Droplets, HeartPulse, Hand, LoaderCircle } from "@lucide/vue";
import { PET_ACTIONS } from "../../../shared/pixelPetRules.mjs";
const props = defineProps({ pet: { type: Object, required: true }, now: Number, disabled: Boolean, workingAction: String, blockedReason: String, compact: Boolean, dense: Boolean });
const emit = defineEmits(["care"]);
const icons = { feed: Utensils, bathe: Droplets, treat: HeartPulse, pet: Hand };
const items = computed(() => Object.entries(PET_ACTIONS).map(([key, rule]) => {
  const cooldown = Math.max(0, (Date.parse(props.pet.lastActions[key] || "") || 0) + rule.cooldown - props.now);
  const full = key === "treat" ? !props.pet.sick : props.pet.stats[rule.stat] >= 95;
  return { key, label: rule.label, icon: icons[key], disabled: props.disabled || cooldown > 0 || full,
    detail: props.disabled&&props.blockedReason ? props.blockedReason : cooldown > 0 ? `${Math.ceil(cooldown / 1000)}秒后` : full ? { feed: "已经吃饱", bathe: "很干净啦", treat: "很健康", pet: "心情很好" }[key] : { feed: "香香的食物", bathe: "泡泡洗干净", treat: "恢复精神", pet: "贴贴小伙伴" }[key] };
}));
</script>
<template>
  <div class="pet-care-bar" :class="{ 'is-compact': compact, 'is-dense': dense }" aria-label="照料宠物">
    <button v-for="item in items" :key="item.key" type="button" :disabled="item.disabled" :class="{ 'needs-treatment': item.key === 'treat' && pet.sick }" :title="item.label + '：' + (workingAction === item.key ? '保存中' : item.detail)" :aria-label="dense ? item.label + '，' + (workingAction === item.key ? '保存中' : item.detail) : undefined" @click="emit('care', item.key)">
      <LoaderCircle v-if="workingAction === item.key" :size="20" class="spin" aria-hidden="true" /><component v-else :is="item.icon" :size="20" aria-hidden="true" />
      <strong>{{ item.label }}</strong><small v-if="!dense || item.disabled || workingAction === item.key">{{ workingAction === item.key ? '保存中' : item.detail }}</small>
    </button>
  </div>
</template>
<style scoped>
.pet-care-bar{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.pet-care-bar button{min-width:0;min-height:84px;padding:10px 4px;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:5px;border:1px solid var(--pet-line);border-radius:12px;background:var(--pet-panel);color:var(--pet-ink);cursor:pointer;touch-action:manipulation;transition:background .18s,border-color .18s,color .18s}.pet-care-bar button:hover:not(:disabled){background:var(--pet-soft);border-color:var(--pet-accent)}.pet-care-bar button:active:not(:disabled){background:var(--pet-track)}.pet-care-bar button:focus-visible{outline:2px solid var(--pet-accent);outline-offset:3px}.pet-care-bar button:disabled{opacity:1;cursor:default;background:var(--pet-bg);color:var(--pet-muted)}.pet-care-bar button:disabled>svg{opacity:.5}.pet-care-bar strong{font-size:13px;font-weight:600}.pet-care-bar small{font-size:12px;line-height:1.5;color:var(--pet-muted);text-align:center;overflow-wrap:anywhere}.pet-care-bar .needs-treatment{border-color:var(--pet-warn);color:var(--pet-warn)}.spin{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}@media(max-width:350px){.pet-care-bar small{font-size:12px}.pet-care-bar{gap:5px}}@media(prefers-reduced-motion:reduce){.spin{animation:none}}
.pet-care-bar.is-compact{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.pet-care-bar.is-compact button{display:grid;grid-template-columns:20px minmax(0,1fr);grid-template-rows:auto auto;gap:2px 6px;min-height:60px;padding:8px;text-align:left;border-radius:8px}.pet-care-bar.is-compact button>svg{grid-row:1/3}.pet-care-bar.is-compact small{text-align:left}.pet-care-bar.is-compact strong{font-size:12px}
.pet-care-bar.is-dense{grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}.pet-care-bar.is-dense button{grid-template-columns:14px minmax(0,1fr);grid-template-rows:auto auto;gap:2px 3px;min-height:44px;padding:4px;border-radius:7px}.pet-care-bar.is-dense button>svg{grid-row:1;width:14px;height:14px}.pet-care-bar.is-dense strong{font-size:12px;line-height:16px;white-space:nowrap}.pet-care-bar.is-dense small{grid-column:1/-1;line-height:13px;font-size:11px;text-align:center;white-space:nowrap}
</style>