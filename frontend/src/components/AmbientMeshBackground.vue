<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  ShaderFitOptions,
  ShaderMount,
  getShaderColorFromString,
  meshGradientFragmentShader
} from "@paper-design/shaders";

const props = defineProps({
  paused: {
    type: Boolean,
    default: false
  },
  speed: {
    type: Number,
    default: 0.65
  }
});

const LIGHT_COLORS = ["#cbe8ff", "#6de3cf", "#8ebbff", "#d6b8ff"];
const DARK_COLORS = ["#050c18", "#0a4750", "#13356b", "#2d1d54"];
const MAX_PIXEL_COUNT = 768 * 1024;
const REDUCED_MOTION_SPEED_FACTOR = 0.8;

const hostRef = ref(null);
let mountInstance = null;
let themeObserver = null;
let motionQuery = null;
let isReducedMotion = false;

function buildUniforms(isDark) {
  const palette = isDark ? DARK_COLORS : LIGHT_COLORS;
  return {
    u_colors: palette.map(getShaderColorFromString),
    u_colorsCount: palette.length,
    u_distortion: isDark ? 0.85 : 0.78,
    u_swirl: isDark ? 0.35 : 0.28,
    u_grainMixer: 0,
    u_grainOverlay: 0,
    u_fit: ShaderFitOptions.cover,
    u_scale: 1,
    u_rotation: 0,
    u_originX: 0.5,
    u_originY: 0.5,
    u_offsetX: 0,
    u_offsetY: 0,
    u_worldWidth: 0,
    u_worldHeight: 0
  };
}

function resolveTargetSpeed() {
  if (props.paused) {
    return 0;
  }
  // 与主页宠物策略一致：关闭系统“动态效果”时降速缓行而非完全冻结流体
  return isReducedMotion ? props.speed * REDUCED_MOTION_SPEED_FACTOR : props.speed;
}

function syncShaderState() {
  if (!mountInstance) return;
  const isDark = document.documentElement.classList.contains("dark");
  mountInstance.setUniforms(buildUniforms(isDark));
  mountInstance.setSpeed(resolveTargetSpeed());
}

function handlePreferenceChange() {
  isReducedMotion = Boolean(motionQuery?.matches);
  if (mountInstance) {
    mountInstance.setSpeed(resolveTargetSpeed());
  }
}

function disposeShader() {
  if (mountInstance) {
    try {
      mountInstance.dispose();
    } catch {
      // 忽略清理异常
    }
    mountInstance = null;
  }
}

function mountShader() {
  const container = hostRef.value;
  if (!container || mountInstance) return;
  if (typeof ResizeObserver === "undefined") return;

  const isDark = document.documentElement.classList.contains("dark");
  try {
    mountInstance = new ShaderMount(
      container,
      meshGradientFragmentShader,
      buildUniforms(isDark),
      { powerPreference: "low-power", preserveDrawingBuffer: false },
      resolveTargetSpeed(),
      0,
      1,
      MAX_PIXEL_COUNT
    );
  } catch {
    // 无 WebGL2 支持的环境自动降级为 CSS 渐变底色
    mountInstance = null;
  }
}

watch(
  () => [props.paused, props.speed],
  () => {
    if (mountInstance) {
      mountInstance.setSpeed(resolveTargetSpeed());
    }
  }
);

onMounted(() => {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    isReducedMotion = Boolean(motionQuery.matches);
    motionQuery.addEventListener?.("change", handlePreferenceChange);
  }

  mountShader();

  if (typeof MutationObserver !== "undefined") {
    themeObserver = new MutationObserver(() => {
      syncShaderState();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"]
    });
  }
});

onBeforeUnmount(() => {
  themeObserver?.disconnect();
  themeObserver = null;
  motionQuery?.removeEventListener?.("change", handlePreferenceChange);
  disposeShader();
});
</script>

<template>
  <div
    ref="hostRef"
    class="ambient-mesh-backdrop"
    aria-hidden="true"
  ></div>
</template>

<style scoped>
.ambient-mesh-backdrop {
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  overflow: hidden;
}

.ambient-mesh-backdrop :deep(canvas) {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
