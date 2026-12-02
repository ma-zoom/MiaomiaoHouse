<script setup>
import { onBeforeUnmount, onMounted } from "vue";
import { Trophy, Check } from "@lucide/vue";

defineProps({ count: { type: Number, required: true } });
const emit = defineEmits(["finished"]);
const colors = ["#14b8a6", "#3b82f6", "#fbbf24", "#a78bfa", "#fb7185"];
const pieces = Array.from({ length: 48 }, (_, index) => ({
  left: `${(index * 37) % 100}%`,
  backgroundColor: colors[index % colors.length],
  borderRadius: index % 3 === 0 ? "50%" : "2px",
  "--delay": `${(index % 8) * 65}ms`,
  "--duration": `${2300 + (index % 5) * 170}ms`,
  "--drift": `${((index * 29) % 180) - 90}px`,
  "--spin": `${index % 2 ? 540 : -540}deg`
}));
let timer;
onMounted(() => { timer = setTimeout(() => emit("finished"), 3600); });
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <Teleport to="body">
    <div class="daily-completion-celebration">
      <div class="completion-confetti" aria-hidden="true">
        <i v-for="(piece, index) in pieces" :key="index" :style="piece"></i>
      </div>
      <div class="completion-message" role="status" aria-live="polite" aria-atomic="true">
        <span class="completion-trophy"><Trophy :size="28" aria-hidden="true" /></span>
        <div><strong>今日待办全部完成！</strong><p>{{ count }} 项待办已完成，辛苦啦</p></div>
        <Check class="completion-check" :size="20" aria-hidden="true" />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.daily-completion-celebration { position: fixed; inset: 0; z-index: 1300; pointer-events: none; overflow: hidden; }
.completion-confetti { position: absolute; inset: 0; }
.completion-confetti i { position: absolute; top: -20px; width: 8px; height: 13px; opacity: 0; animation: completion-fall var(--duration) cubic-bezier(.2,.65,.5,1) var(--delay) both; }
.completion-message { position: absolute; top: max(80px, calc(env(safe-area-inset-top) + 20px)); left: 50%; display: flex; align-items: center; gap: 14px; width: max-content; max-width: calc(100vw - 32px); padding: 16px 20px; border: 1px solid #99f6e4; border-radius: 18px; background: #f0fdfa; color: #134e4a; box-shadow: 0 12px 40px #0f766e26; transform: translateX(-50%); animation: completion-message 3.6s ease both; }
.completion-trophy { display: flex; flex-shrink: 0; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 14px; color: #b45309; background: #fef3c7; }
.completion-message strong { display: block; font-size: 17px; line-height: 1.5; }
.completion-message p { margin: 3px 0 0; font-size: 13px; color: #0f766e; }
.completion-check { flex-shrink: 0; color: #0d9488; }
:global(html.dark) .completion-message { color: #ccfbf1; background: #134e4a; border-color: #0f766e; }
:global(html.dark) .completion-message p { color: #99f6e4; }
:global(html.dark) .completion-check { color: #5eead4; }
@keyframes completion-fall { 0% { opacity: 0; transform: translate3d(0, -20px, 0) rotate(0); } 8% { opacity: 1; } 80% { opacity: .9; } 100% { opacity: 0; transform: translate3d(var(--drift), 95vh, 0) rotate(var(--spin)); } }
@keyframes completion-message { 0% { opacity: 0; transform: translate(-50%, -14px) scale(.96); } 10%, 82% { opacity: 1; transform: translate(-50%, 0) scale(1); } 100% { opacity: 0; transform: translate(-50%, -8px); } }
@media (max-width: 600px) { .completion-message { gap: 10px; padding: 12px 14px; } .completion-message strong { font-size: 15px; } .completion-check { display: none; } }
@media (prefers-reduced-motion: reduce) { .completion-confetti { display: none; } .completion-message { animation: none; } }
</style>
