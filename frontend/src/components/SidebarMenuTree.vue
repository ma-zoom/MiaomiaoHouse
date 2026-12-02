<script setup>
import { ChevronDown, ChevronRight } from "@lucide/vue";

defineOptions({
  name: "SidebarMenuTree"
});

const props = defineProps({
  nodes: {
    type: Array,
    default: () => []
  },
  activeKey: {
    type: String,
    default: ""
  },
  collapsedKeys: {
    type: Array,
    default: () => []
  },
  level: {
    type: Number,
    default: 0
  }
});

const emit = defineEmits(["navigate", "toggle"]);

function hasChildren(node) {
  return Array.isArray(node.children) && node.children.length > 0;
}

function isCollapsed(node) {
  return props.collapsedKeys.includes(node.key);
}

function isNodeActive(node) {
  if (node.key === props.activeKey) {
    return true;
  }

  return hasChildren(node) && node.children.some((child) => isNodeActive(child));
}

function isExactActive(node) {
  return node.key === props.activeKey;
}
</script>

<template>
  <div class="sidebar-menu-level" :style="{ '--menu-level': level }">
    <div v-for="node in nodes" :key="node.key" class="sidebar-menu-node">
      <button
        v-if="hasChildren(node)"
        class="sidebar-link sidebar-group-trigger"
        :class="{ active: isExactActive(node), 'active-parent': isNodeActive(node) && !isExactActive(node) }"
        type="button"
        :aria-expanded="!isCollapsed(node)"
        @click="emit('toggle', node.key)"
      >
        <component :is="node.icon" :size="18" stroke-width="2" class="sidebar-link-icon" />
        <span class="sidebar-link-label">{{ node.label }}</span>
        <ChevronDown v-if="!isCollapsed(node)" :size="16" stroke-width="2" class="sidebar-chevron" />
        <ChevronRight v-else :size="16" stroke-width="2" class="sidebar-chevron" />
      </button>

      <button
        v-else
        class="sidebar-link"
        :class="{ active: isExactActive(node) }"
        type="button"
        @click="emit('navigate', node.key)"
      >
        <component :is="node.icon" :size="18" stroke-width="2" class="sidebar-link-icon" />
        <span class="sidebar-link-label">{{ node.label }}</span>
      </button>

      <Transition name="sidebar-submenu">
        <SidebarMenuTree
          v-if="hasChildren(node) && !isCollapsed(node)"
          :nodes="node.children"
          :active-key="activeKey"
          :collapsed-keys="collapsedKeys"
          :level="level + 1"
          @navigate="emit('navigate', $event)"
          @toggle="emit('toggle', $event)"
        />
      </Transition>
    </div>
  </div>
</template>
