<script setup>
import { Waves } from "@lucide/vue";

defineProps({
  enabled: Boolean,
  disabled: Boolean
});
defineEmits(["toggle"]);
</script>

<template>
  <button
    class="topbar-icon-button fluid-bg-toggle"
    :class="{ 'is-active': enabled }"
    type="button"
    role="switch"
    :aria-checked="enabled"
    :disabled="disabled"
    aria-label="流体动态背景开关"
    :title="enabled ? '流体动态背景：已开启（点击关闭）' : '流体动态背景：已关闭（点击开启）'"
    @click="$emit('toggle')"
  >
    <Waves :size="17" stroke-width="1.9" aria-hidden="true" />
    <span class="fluid-bg-toggle-dot" aria-hidden="true"></span>
  </button>
</template>
