<script setup>
import { Clock3, Moon, Sun } from "@lucide/vue";
import { computed } from "vue";
import { isDark, setThemeMode, themeMode, themeSchedule } from "../theme.js";

const props = defineProps({
  iconOnly: {
    type: Boolean,
    default: false
  },
  compact: {
    type: Boolean,
    default: false
  }
});

const options = [
  { value: "auto", label: "自动", icon: Clock3 },
  { value: "light", label: "日间", icon: Sun },
  { value: "dark", label: "黑暗", icon: Moon }
];

const scheduleTitle = computed(() => {
  if (!themeSchedule.value.enabled) {
    return "全局自动切换未启用，自动模式当前使用日间主题";
  }
  return `自动模式：${themeSchedule.value.darkStart} 进入黑暗主题，${themeSchedule.value.darkEnd} 恢复日间主题`;
});
</script>

<template>
  <div
    class="theme-switcher"
    :class="{ 'is-compact': props.compact, 'is-icon-only': props.iconOnly, 'is-dark': isDark }"
    role="group"
    aria-label="界面主题"
    :title="scheduleTitle"
  >
    <button
      v-for="option in options"
      :key="option.value"
      class="theme-switcher-option"
      :class="{ 'is-active': themeMode === option.value }"
      type="button"
      :aria-pressed="themeMode === option.value"
      :aria-label="`${option.label}主题`"
      :title="option.value === 'auto' ? scheduleTitle : `${option.label}主题`"
      @click="setThemeMode(option.value)"
    >
      <component :is="option.icon" :size="props.iconOnly ? 17 : props.compact ? 14 : 15" stroke-width="2.1" />
      <span v-if="!props.iconOnly">{{ option.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.theme-switcher {
  display: inline-grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  border-radius: 10px;
  background: rgba(248, 250, 252, 0.9);
  padding: 3px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
}

.theme-switcher-option {
  display: inline-flex;
  min-width: 64px;
  height: 32px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #64748b;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  user-select: none;
  -webkit-user-select: none;
  cursor: pointer;
  transition: background 150ms ease, color 150ms ease, box-shadow 150ms ease;
}

.theme-switcher-option:hover {
  color: #0f766e;
  background: rgba(204, 251, 241, 0.72);
}

.theme-switcher-option.is-active {
  color: #0f766e;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.12), 0 1px 2px rgba(15, 23, 42, 0.04);
}

.theme-switcher-option:focus-visible {
  outline: 2px solid rgba(20, 184, 166, 0.65);
  outline-offset: 1px;
}

.theme-switcher.is-compact {
  width: 100%;
  box-shadow: none;
}

.theme-switcher.is-compact .theme-switcher-option {
  min-width: 0;
  height: 29px;
  gap: 4px;
  font-size: 11px;
}

.theme-switcher.is-icon-only {
  width: auto;
  flex: 0 0 auto;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
}

.theme-switcher.is-icon-only .theme-switcher-option {
  width: 30px;
  height: 30px;
  padding: 0;
  border-radius: 5px;
}

.theme-switcher.is-dark {
  border-color: rgba(100, 116, 139, 0.42);
  background: rgba(15, 23, 42, 0.82);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24);
}

.theme-switcher.is-dark .theme-switcher-option {
  color: #94a3b8;
}

.theme-switcher.is-dark .theme-switcher-option:hover {
  color: #99f6e4;
  background: rgba(15, 118, 110, 0.24);
}

.theme-switcher.is-dark .theme-switcher-option.is-active {
  color: #ccfbf1;
  background: #1e293b;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
}

@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .theme-switcher.is-compact .theme-switcher-option {
    height: 44px;
    touch-action: manipulation;
  }

  .theme-switcher.is-icon-only .theme-switcher-option {
    width: 44px;
    height: 44px;
  }
}
</style>
