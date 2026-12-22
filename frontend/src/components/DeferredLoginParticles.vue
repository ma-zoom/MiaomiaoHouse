<script setup>
import { onBeforeUnmount, onMounted, shallowRef } from "vue";

const props = defineProps({ defer: Boolean });
const background = shallowRef(null);
let timer;

async function loadBackground() {
  try {
    background.value = (await import("./LoginParticleBackground.vue")).default;
  } catch (error) {
    // 动效加载失败时保留启动状态和登录表单。
    console.warn("登录背景加载失败", error);
  }
}

onMounted(() => {
  // 已有会话通常很快恢复。只有连接较慢时才为启动页下载 Three.js。
  if (props.defer) timer = window.setTimeout(loadBackground, 500);
  else void loadBackground();
});

onBeforeUnmount(() => window.clearTimeout(timer));
</script>

<template>
  <component :is="background" v-if="background" />
</template>
