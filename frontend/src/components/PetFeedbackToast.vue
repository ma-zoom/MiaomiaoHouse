<script setup>
import {X} from "@lucide/vue";
const props=defineProps({active:Boolean,message:String,type:String,actionLabel:String,disabled:Boolean});
const emit=defineEmits(["retry","dismiss"]);
</script>
<template>
  <aside v-if="active && message" class="pet-feedback-toast" :class="{ error:type === 'error' }" :role="type === 'error' ? 'alert' : 'status'" :aria-live="type === 'error' ? 'assertive' : 'polite'" aria-atomic="true"><p>{{ message }}</p><button v-if="actionLabel" class="pet-toast-action" type="button" :disabled="disabled" @click="emit('retry')">{{ actionLabel }}</button><button class="pet-toast-close" type="button" aria-label="关闭提示" @click="emit('dismiss')"><X :size="16" aria-hidden="true" /></button></aside>
</template>
<style scoped>
.pet-feedback-toast{position:fixed;z-index:11000;top:max(76px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:4px 8px;width:min(380px,calc(100vw - 24px));max-height:min(45dvh,300px);overflow:auto;margin:0;padding:10px;border:1px solid var(--pet-accent);border-radius:12px;background:var(--pet-panel);color:var(--pet-ink);box-shadow:0 6px 24px #30283926;font-size:13px;line-height:1.6}.pet-feedback-toast.error{border-color:var(--pet-warn)}.pet-feedback-toast p{margin:0;overflow-wrap:anywhere}.pet-toast-close{grid-column:2;grid-row:1/3;display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--pet-muted);cursor:pointer}.pet-toast-action{justify-self:start;min-height:44px;padding:6px 10px;border:1px solid var(--pet-line);border-radius:8px;background:var(--pet-soft);color:var(--pet-accent);cursor:pointer;font-size:12px}.pet-toast-action:disabled{opacity:.6;cursor:default}.pet-feedback-toast button:focus-visible{outline:2px solid var(--pet-accent);outline-offset:2px}
</style>
