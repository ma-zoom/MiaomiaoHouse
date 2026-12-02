<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { getScopedStorageItem, setScopedStorageItem } from "../utils/userStorage.js";

const props = defineProps({
  pets: {
    type: Array,
    default: () => []
  },
  storageScope: {
    type: String,
    default: "anonymous"
  }
});

const ANIMATIONS = Object.freeze({
  idle: { row: 0, loops: 8, durations: [280, 110, 110, 140, 140, 320] },
  waving: { row: 3, loops: 12, durations: [140, 140, 140, 280] },
  jumping: { row: 4, loops: 10, durations: [140, 140, 140, 140, 280] },
  failed: { row: 5, loops: 2, durations: [140, 140, 140, 140, 140, 140, 140, 240] },
  waiting: { row: 6, loops: 9, durations: [150, 150, 150, 150, 150, 260] },
  running: { row: 7, loops: 11, durations: [120, 120, 120, 120, 120, 220] },
  review: { row: 8, loops: 9, durations: [150, 150, 150, 150, 150, 280] }
});

const ACTION_SEQUENCE = Object.freeze([
  "idle",
  "waving",
  "jumping",
  "waiting",
  "running",
  "review"
]);
const PET_ACTION_SEQUENCES = Object.freeze({
  kabi: Object.freeze(["idle", "waving", "jumping"])
});

const FAILED_CLICK_THRESHOLD = 5;
const FAILED_CLICK_WINDOW_MS = 2000;
const REDUCED_MOTION_FAILED_MS = 2800;

const actionIndex = ref(0);
const frameIndex = ref(0);
const completedLoops = ref(0);
const reducedMotion = ref(false);
const isFailedReaction = ref(false);
const selectedPetIndex = ref(0);

let frameTimerId = 0;
let clickResetTimerId = 0;
let reducedMotionFailedTimerId = 0;
let consecutiveClicks = 0;
let motionPreference = null;

const currentPet = computed(() => props.pets[selectedPetIndex.value] ?? props.pets[0] ?? null);
const currentActionSequence = computed(() => PET_ACTION_SEQUENCES[currentPet.value?.id] ?? ACTION_SEQUENCE);
const currentActionName = computed(() =>
  isFailedReaction.value ? "failed" : currentActionSequence.value[actionIndex.value]
);
const currentAnimation = computed(() => ANIMATIONS[currentActionName.value]);
const spriteStyle = computed(() => ({
  backgroundImage: currentPet.value ? `url("${currentPet.value.spritesheetSrc}")` : "none",
  backgroundPosition: `${(frameIndex.value / 7) * 100}% ${(currentAnimation.value.row / 8) * 100}%`
}));

function clearFrameTimer() {
  if (frameTimerId) {
    window.clearTimeout(frameTimerId);
    frameTimerId = 0;
  }
}

function clearClickResetTimer() {
  if (clickResetTimerId) {
    window.clearTimeout(clickResetTimerId);
    clickResetTimerId = 0;
  }
}

function clearReducedMotionFailedTimer() {
  if (reducedMotionFailedTimerId) {
    window.clearTimeout(reducedMotionFailedTimerId);
    reducedMotionFailedTimerId = 0;
  }
}

function resetClickSequence() {
  consecutiveClicks = 0;
  clearClickResetTimer();
}

function advanceAction() {
  actionIndex.value = (actionIndex.value + 1) % currentActionSequence.value.length;
  frameIndex.value = 0;
  completedLoops.value = 0;
}

function resetAnimation() {
  clearFrameTimer();
  clearReducedMotionFailedTimer();
  resetClickSequence();
  actionIndex.value = 0;
  frameIndex.value = 0;
  completedLoops.value = 0;
  isFailedReaction.value = false;
}

// 缓存与还原选中宠物
function syncSelectedPetFromStorage() {
  const savedPetId = getScopedStorageItem("selected_sidebar_pet", props.storageScope);
  if (savedPetId && props.pets.length > 0) {
    const idx = props.pets.findIndex(p => p.id === savedPetId);
    if (idx !== -1) {
      selectedPetIndex.value = idx;
      return;
    }
  }
  selectedPetIndex.value = Math.min(selectedPetIndex.value, Math.max(props.pets.length - 1, 0));
}

// 缓存与还原各宠物的缩放比例配置
const currentScale = ref(1.0);

function syncScaleFromStorage() {
  if (!currentPet.value) return;
  const savedScale = getScopedStorageItem(`sidebar_pet_scale_${currentPet.value.id}`, props.storageScope);
  if (savedScale) {
    const parsed = parseFloat(savedScale);
    if (!isNaN(parsed) && parsed >= 0.5 && parsed <= 2.0) {
      currentScale.value = parsed;
      return;
    }
  }
  currentScale.value = 1.0;
}

function adjustScale(amount) {
  if (!currentPet.value) return;
  let nextScale = Math.round((currentScale.value + amount) * 10) / 10;
  if (nextScale < 0.5) nextScale = 0.5;
  if (nextScale > 2.0) nextScale = 2.0;
  currentScale.value = nextScale;
  setScopedStorageItem(`sidebar_pet_scale_${currentPet.value.id}`, props.storageScope, String(nextScale));
}

function resetScale() {
  if (!currentPet.value) return;
  currentScale.value = 1.0;
  setScopedStorageItem(`sidebar_pet_scale_${currentPet.value.id}`, props.storageScope, "1.0");
}

function switchPet(offset) {
  if (props.pets.length <= 1) {
    return;
  }
  resetAnimation();
  selectedPetIndex.value = (selectedPetIndex.value + offset + props.pets.length) % props.pets.length;
  if (currentPet.value) {
    setScopedStorageItem("selected_sidebar_pet", props.storageScope, currentPet.value.id);
  }
  playNextFrame();
}

function finishFailedReaction() {
  isFailedReaction.value = false;
  frameIndex.value = 0;
  completedLoops.value = 0;
}

function startFailedReaction() {
  clearFrameTimer();
  resetClickSequence();
  isFailedReaction.value = true;
  frameIndex.value = 0;
  completedLoops.value = 0;

  if (reducedMotion.value) {
    clearReducedMotionFailedTimer();
    reducedMotionFailedTimerId = window.setTimeout(() => {
      finishFailedReaction();
    }, REDUCED_MOTION_FAILED_MS);
    return;
  }

  playNextFrame();
}

function playNextFrame() {
  clearFrameTimer();

  if (reducedMotion.value) {
    return;
  }

  const animation = currentAnimation.value;
  frameTimerId = window.setTimeout(() => {
    if (frameIndex.value >= animation.durations.length - 1) {
      const nextCompletedLoops = completedLoops.value + 1;
      if (nextCompletedLoops >= animation.loops) {
        if (isFailedReaction.value) {
          finishFailedReaction();
        } else {
          advanceAction();
        }
      } else {
        completedLoops.value = nextCompletedLoops;
        frameIndex.value = 0;
      }
    } else {
      frameIndex.value += 1;
    }

    playNextFrame();
  }, animation.durations[frameIndex.value]);
}

function handleManualAction() {
  if (isFailedReaction.value) {
    return;
  }

  consecutiveClicks += 1;
  clearClickResetTimer();

  if (consecutiveClicks >= FAILED_CLICK_THRESHOLD) {
    startFailedReaction();
    return;
  }

  clickResetTimerId = window.setTimeout(resetClickSequence, FAILED_CLICK_WINDOW_MS);

  clearFrameTimer();
  advanceAction();
  playNextFrame();
}

function handleMotionPreferenceChange(event) {
  reducedMotion.value = event.matches;
  resetAnimation();
  playNextFrame();
}

watch(
  [() => props.pets.map((pet) => pet.id).join("|"), () => props.storageScope],
  () => {
    syncSelectedPetFromStorage();
    resetAnimation();
    playNextFrame();
  }
);

watch(
  [() => currentPet.value?.id, () => props.storageScope],
  () => {
    syncScaleFromStorage();
  }
);

onMounted(() => {
  syncSelectedPetFromStorage();
  syncScaleFromStorage();
  motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  reducedMotion.value = motionPreference.matches;
  motionPreference.addEventListener?.("change", handleMotionPreferenceChange);
  playNextFrame();
});

onBeforeUnmount(() => {
  clearFrameTimer();
  clearClickResetTimer();
  clearReducedMotionFailedTimer();
  motionPreference?.removeEventListener?.("change", handleMotionPreferenceChange);
});
</script>

<template>
  <section v-if="currentPet" class="sidebar-pet" :aria-label="`${currentPet.displayName} 宠物`">
    <!-- 悬浮缩放控制面板 -->
    <div class="sidebar-pet-scale-controls">
      <button
        class="scale-btn"
        type="button"
        title="缩小 (最小 50%)"
        aria-label="缩小宠物"
        @click.stop="adjustScale(-0.1)"
      >
        -
      </button>
      <span class="scale-val">{{ Math.round(currentScale * 100) }}%</span>
      <button
        class="scale-btn"
        type="button"
        title="放大 (最大 200%)"
        aria-label="放大宠物"
        @click.stop="adjustScale(0.1)"
      >
        +
      </button>
      <button
        class="scale-btn reset-btn"
        type="button"
        title="重置缩放"
        aria-label="重置宠物缩放"
        @click.stop="resetScale"
      >
        ↺
      </button>
    </div>

    <button
      class="sidebar-pet-button"
      type="button"
      :title="`点击 ${currentPet.displayName} 切换动作，连续点击会触发特殊反应`"
      :aria-label="`点击 ${currentPet.displayName} 切换动作，连续点击会触发特殊反应`"
      :data-action="currentActionName"
      @click="handleManualAction"
    >
      <!-- Q弹的物理缩放容器 -->
      <div :style="{ transform: `scale(${currentScale})`, transformOrigin: 'bottom center', transition: 'transform 260ms cubic-bezier(0.34, 1.56, 0.64, 1)' }">
        <span class="sidebar-pet-sprite" :style="spriteStyle" aria-hidden="true"></span>
      </div>
    </button>
    <div
      class="sidebar-pet-switcher"
      :class="{ 'is-yier-bubu': currentPet.id === 'yier-bubu' }"
    >
      <button
        v-if="pets.length > 1"
        class="sidebar-pet-switch-button"
        type="button"
        title="上一个宠物"
        aria-label="切换到上一个宠物"
        @click="switchPet(-1)"
      >‹</button>
      <span class="sidebar-pet-name" :title="currentPet.description">{{ currentPet.displayName }}</span>
      <button
        v-if="pets.length > 1"
        class="sidebar-pet-switch-button"
        type="button"
        title="下一个宠物"
        aria-label="切换到下一个宠物"
        @click="switchPet(1)"
      >›</button>
    </div>
  </section>
</template>

<style scoped>
.sidebar-pet {
  position: relative;
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  margin: 0 0 4px;
  overflow: visible;
}

/* 缩放控制面板容器 */
.sidebar-pet-scale-controls {
  position: absolute;
  top: 5px;
  right: -2px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 220ms cubic-bezier(0.25, 0.8, 0.25, 1), transform 220ms cubic-bezier(0.25, 0.8, 0.25, 1);
  transform: translateX(8px) scale(0.95);
  background: rgba(255, 255, 255, 0.82);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(15, 118, 110, 0.16);
  border-radius: 8px;
  padding: 4px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05), 0 1px 3px rgba(0, 0, 0, 0.02);
  z-index: 50;
}

.sidebar-pet:hover .sidebar-pet-scale-controls {
  opacity: 1;
  pointer-events: auto;
  transform: translateX(0) scale(1);
}

/* 缩放控制微型按钮 */
.scale-btn {
  display: grid;
  width: 18px;
  height: 18px;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: #f1f5f9;
  color: #334155;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease, transform 100ms ease;
  user-select: none;
}

.scale-btn:hover {
  background: #0f766e;
  color: #ffffff;
}

.scale-btn:active {
  transform: scale(0.9);
}

/* 缩放比数值显示 */
.scale-val {
  font-size: 8px;
  font-weight: 800;
  color: #0f766e;
  text-align: center;
  min-width: 24px;
  line-height: 1.2;
  user-select: none;
  padding: 1px 0;
}

/* 重置按钮特殊色调 */
.reset-btn {
  background: #e2e8f0;
  font-size: 9px;
}


.sidebar-pet-button {
  display: grid;
  place-items: center;
  gap: 0;
  min-width: 120px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  padding: 0 12px;
  color: #64748b;
  cursor: pointer;
  transition: background-color 160ms ease, color 160ms ease, transform 160ms ease;
}

.sidebar-pet-button:hover {
  background: rgba(240, 253, 250, 0.8);
  color: #0f766e;
  transform: translateY(-1px);
}

.sidebar-pet-button:focus-visible {
  outline: 2px solid rgba(15, 118, 110, 0.55);
  outline-offset: -2px;
}

.sidebar-pet-sprite {
  display: block;
  width: 96px;
  height: 104px;
  background-repeat: no-repeat;
  background-size: 800% 900%;
  image-rendering: pixelated;
  pointer-events: none;
}

.sidebar-pet-name {
  max-width: 88px;
  overflow: hidden;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: 0.02em;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sidebar-pet-switcher {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 20px;
  margin-top: 3px;
}

.sidebar-pet-switcher.is-yier-bubu {
  margin-top: -7px;
}

.sidebar-pet-switch-button {
  display: grid;
  width: 22px;
  height: 20px;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  padding: 0;
  color: #94a3b8;
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
}

.sidebar-pet-switch-button:hover,
.sidebar-pet-switch-button:focus-visible {
  background: rgba(226, 232, 240, 0.8);
  color: #0f766e;
}

@media (max-height: 700px) and (min-width: 821px) {
  .sidebar-pet-sprite {
    width: 72px;
    height: 78px;
  }

  .sidebar-pet-name {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sidebar-pet-button {
    transition: none;
  }
}
</style>
