<script setup>
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical, LockKeyhole } from "@lucide/vue";

defineOptions({
  name: "MenuPermissionTree"
});

const props = defineProps({
  nodes: {
    type: Array,
    default: () => []
  },
  level: {
    type: Number,
    default: 0
  },
  isSaving: {
    type: Boolean,
    default: false
  }
});

const emit = defineEmits(["toggle-node", "toggle-expanded", "move-node", "drag-start", "drag-over", "drop-node", "drag-end"]);

function hasChildren(node) {
  return Array.isArray(node.children) && node.children.length > 0;
}

function typeLabel(node) {
  if (node.type === "group") return "目录";
  if (node.type === "action") return "操作";
  return "页面";
}

function forwardMoveNode(menuKey, direction) {
  emit("move-node", menuKey, direction);
}

function forwardDragStart(menuKey) {
  emit("drag-start", menuKey);
}

function forwardDragOver(menuKey) {
  emit("drag-over", menuKey);
}

function forwardDropNode(menuKey) {
  emit("drop-node", menuKey);
}

function handleDragStart(event, node) {
  if (!node.draggable || props.isSaving) {
    event.preventDefault();
    return;
  }

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", node.key);
  }
  emit("drag-start", node.key);
}

function handleDragOver(event, node) {
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = node.canDrop ? "move" : "none";
  }
  emit("drag-over", node.key);
}

function handleDrop(event, node) {
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "move";
  }
  emit("drop-node", node.key);
}
</script>

<template>
  <div class="menu-permission-tree flex flex-col gap-2">
    <div v-for="node in nodes" :key="node.key" class="flex flex-col gap-2">
      <div
        class="permission-tree-node flex h-12 min-h-[48px] max-h-[48px] overflow-hidden items-center gap-3 rounded border border-slate-200 bg-white px-3 py-1.5 text-sm transition hover:bg-slate-50"
        :class="{
          'border-emerald-200 bg-emerald-50/40': node.checked,
          'border-amber-200 bg-amber-50/50': node.mixed,
          'border-dashed opacity-55': node.isDragging,
          'ring-2 ring-teal-300 ring-offset-1': node.isDragTarget
        }"
        :style="{ marginLeft: `${level * 18}px` }"
        @dragover.prevent="handleDragOver($event, node)"
        @drop.prevent="handleDrop($event, node)"
      >
        <button
          v-if="hasChildren(node)"
          class="btn btn-square btn-xs bg-white text-slate-500"
          type="button"
          :aria-label="node.expanded ? '折叠菜单' : '展开菜单'"
          :title="node.expanded ? '折叠' : '展开'"
          @click="emit('toggle-expanded', node.key)"
        >
          <ChevronDown v-if="node.expanded" :size="14" stroke-width="2" />
          <ChevronRight v-else :size="14" stroke-width="2" />
        </button>
        <span v-else class="h-6 w-6 shrink-0"></span>

        <label class="permission-tree-check-hit inline-flex shrink-0 cursor-pointer items-center justify-center">
          <input
            class="checkbox checkbox-sm shrink-0"
            type="checkbox"
            :checked="node.checked"
            :indeterminate="node.mixed"
            :disabled="node.disabled || isSaving"
            :aria-checked="node.mixed ? 'mixed' : String(node.checked)"
            @change="emit('toggle-node', node.key)"
          />
          <span class="sr-only">切换 {{ node.label }} 权限</span>
        </label>

        <div class="permission-tree-node-content min-w-0 flex-1">
          <div class="permission-tree-node-title flex items-center gap-2 truncate">
            <span class="font-semibold text-slate-800">{{ node.label }}</span>
            <span class="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">{{ typeLabel(node) }}</span>
            <span
              v-if="node.visibleInSidebar === false && node.type === 'page'"
              class="rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-600"
            >
              隐藏入口
            </span>
            <span v-if="node.disabled" class="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
              <LockKeyhole :size="12" stroke-width="2" />
              固定
            </span>
          </div>
          <p class="mt-0.5 truncate text-xs text-slate-500" :title="node.description">
            {{ node.description || node.key }}
          </p>
        </div>

        <div class="permission-tree-actions flex shrink-0 items-center gap-1">
          <span
            class="permission-tree-drag-handle inline-flex h-8 w-8 items-center justify-center rounded text-slate-400 transition"
            :class="node.draggable && !isSaving ? 'cursor-grab hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing' : 'opacity-35'"
            :draggable="node.draggable && !isSaving"
            :title="node.draggable ? '拖拽调整顺序或移动目录' : '当前节点不可拖拽'"
            @dragstart.stop="handleDragStart($event, node)"
            @dragend="emit('drag-end')"
          >
            <GripVertical :size="15" stroke-width="2" />
          </span>
          <button
            class="btn btn-square btn-xs bg-white text-slate-500"
            type="button"
            aria-label="上移菜单"
            title="上移"
            :disabled="isSaving || !node.canMoveUp"
            @click="emit('move-node', node.key, -1)"
          >
            <ArrowUp :size="14" stroke-width="2" />
          </button>
          <button
            class="btn btn-square btn-xs bg-white text-slate-500"
            type="button"
            aria-label="下移菜单"
            title="下移"
            :disabled="isSaving || !node.canMoveDown"
            @click="emit('move-node', node.key, 1)"
          >
            <ArrowDown :size="14" stroke-width="2" />
          </button>
        </div>
      </div>

      <MenuPermissionTree
        v-if="hasChildren(node) && node.expanded"
        :nodes="node.children"
        :level="level + 1"
        :is-saving="isSaving"
        @toggle-node="emit('toggle-node', $event)"
        @toggle-expanded="emit('toggle-expanded', $event)"
        @move-node="forwardMoveNode"
        @drag-start="forwardDragStart"
        @drag-over="forwardDragOver"
        @drop-node="forwardDropNode"
        @drag-end="emit('drag-end')"
      />
    </div>
  </div>
</template>

<style scoped>
.permission-tree-check-hit {
  min-width: 24px;
  min-height: 24px;
}

@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .menu-permission-tree {
    min-width: 0;
    gap: 10px;
  }

  .menu-permission-tree .menu-permission-tree {
    margin-left: 14px;
    padding-left: 10px;
    border-left: 2px solid rgb(203 213 225 / 0.8);
  }

  .permission-tree-node {
    display: grid;
    grid-template-columns: 44px 44px minmax(0, 1fr);
    height: auto;
    min-height: 68px;
    max-height: none;
    margin-left: 0 !important;
    padding: 10px;
    gap: 6px;
    overflow: visible;
    align-items: center;
  }

  .permission-tree-node > button,
  .permission-tree-node > span,
  .permission-tree-check-hit,
  .permission-tree-actions > button {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
  }

  .permission-tree-node-content {
    grid-column: 3;
  }

  .permission-tree-node-title {
    flex-wrap: wrap;
    white-space: normal;
    overflow: visible;
    row-gap: 4px;
  }

  .permission-tree-node-content > p {
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
    overflow-wrap: anywhere;
    line-height: 1.4;
  }

  .permission-tree-actions {
    grid-column: 1 / -1;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 4px;
    border-top: 1px solid rgb(226 232 240 / 0.8);
  }

  .permission-tree-drag-handle {
    display: none;
  }

  .permission-tree-node:hover {
    transform: none;
  }

  :global(html.dark .menu-permission-tree .menu-permission-tree) {
    border-left-color: rgb(71 85 105 / 0.9);
  }

  :global(html.dark .permission-tree-actions) {
    border-top-color: rgb(71 85 105 / 0.8);
  }
}

@media (prefers-reduced-motion: reduce) {
  .permission-tree-node,
  .permission-tree-drag-handle {
    transition: none;
  }
}
</style>
