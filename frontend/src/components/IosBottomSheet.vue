<script setup>
import { onBeforeUnmount, watch } from "vue";
import { useMobileVisualViewport } from "../utils/useMobileVisualViewport.js";

const props = defineProps({
  open: {
    type: Boolean,
    default: false
  },
  titleId: {
    type: String,
    default: ""
  },
  maxWidth: {
    type: String,
    default: "560px"
  },
  closeOnBackdrop: {
    type: Boolean,
    default: true
  },
  closeOnEscape: {
    type: Boolean,
    default: true
  },
  dialogClass: {
    type: [String, Array, Object],
    default: ""
  },
  contentClass: {
    type: [String, Array, Object],
    default: ""
  },
  backdropClass: {
    type: [String, Array, Object],
    default: ""
  }
});

const emit = defineEmits(["close"]);

const {
  style: viewportStyle,
  compact: isShortViewport
} = useMobileVisualViewport(() => props.open);

let savedBodyOverflow = null;

function lockBodyScroll() {
  if (typeof document === "undefined" || savedBodyOverflow !== null) return;
  savedBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
}

function restoreBodyScroll() {
  if (typeof document === "undefined" || savedBodyOverflow === null) return;
  document.body.style.overflow = savedBodyOverflow;
  savedBodyOverflow = null;
}

function handleBackdropClick() {
  if (props.closeOnBackdrop) {
    emit("close");
  }
}

function handleKeydown(event) {
  if (props.closeOnEscape && event.key === "Escape" && props.open) {
    event.stopPropagation();
    emit("close");
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      lockBodyScroll();
    } else {
      restoreBodyScroll();
    }
  },
  { immediate: true, flush: "sync" }
);

onBeforeUnmount(() => {
  restoreBodyScroll();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="ios-sheet-fade">
      <div
        v-if="open"
        class="ios-sheet-backdrop"
        :class="backdropClass"
        :style="[viewportStyle, { '--ios-sheet-max-width': maxWidth }]"
        role="presentation"
        @click.self="handleBackdropClick"
        @keydown="handleKeydown"
      >
        <section
          class="ios-sheet-panel"
          :class="[dialogClass, { 'is-short-viewport': isShortViewport }]"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId || undefined"
        >
          <div class="ios-sheet-grabber-wrap" aria-hidden="true">
            <span class="ios-sheet-grabber"></span>
          </div>
          <div class="ios-sheet-content" :class="contentClass">
            <slot :is-short-viewport="isShortViewport" />
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.ios-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1050;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(15, 23, 42, 0.44);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  box-sizing: border-box;
}

.ios-sheet-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  width: min(var(--ios-sheet-max-width, 560px), 100%);
  max-height: min(88dvh, 840px);
  overflow: hidden;
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.98);
  color: #0f172a;
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.22);
}

:global(html.dark .ios-sheet-backdrop .ios-sheet-panel) {
  border-color: rgba(148, 163, 184, 0.2);
  background: #132032;
  color: #f1f5f9;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.56);
}

.ios-sheet-grabber-wrap {
  display: none;
}

.ios-sheet-content {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.ios-sheet-fade-enter-active,
.ios-sheet-fade-leave-active {
  transition: opacity 180ms ease;
}

.ios-sheet-fade-enter-active .ios-sheet-panel,
.ios-sheet-fade-leave-active .ios-sheet-panel {
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
}

.ios-sheet-fade-enter-from,
.ios-sheet-fade-leave-to {
  opacity: 0;
}

.ios-sheet-fade-enter-from .ios-sheet-panel,
.ios-sheet-fade-leave-to .ios-sheet-panel {
  opacity: 0;
  transform: translateY(14px) scale(0.98);
}

@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .ios-sheet-backdrop {
    top: var(--mobile-visible-top, 0px);
    bottom: auto;
    height: var(--mobile-visible-height, 100dvh);
    align-items: flex-end;
    padding: max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) 0
      max(8px, env(safe-area-inset-left));
    background: rgba(15, 23, 42, 0.5);
    backdrop-filter: blur(3px);
    -webkit-backdrop-filter: blur(3px);
  }

  .ios-sheet-panel {
    width: 100%;
    max-width: min(var(--ios-sheet-max-width, 560px), 100%);
    max-height: 100%;
    border-bottom: 0;
    border-radius: 24px 24px 0 0;
    background: rgba(255, 255, 255, 0.78);
    -webkit-backdrop-filter: blur(28px) saturate(190%);
    backdrop-filter: blur(28px) saturate(190%);
    color: var(--mobile-text, #243449);
    border: 1px solid rgba(255, 255, 255, 0.72);
    box-shadow:
      0 -12px 36px rgba(15, 23, 42, 0.16),
      inset 0 1.5px 0 rgba(255, 255, 255, 0.92);
    color-scheme: light;
  }

  :global(html.dark .ios-sheet-backdrop .ios-sheet-panel) {
    background: rgba(16, 26, 42, 0.8);
    -webkit-backdrop-filter: blur(28px) saturate(185%);
    backdrop-filter: blur(28px) saturate(185%);
    color: var(--mobile-text, #edf4ff);
    border-color: rgba(255, 255, 255, 0.18);
    box-shadow:
      0 -14px 40px rgba(0, 0, 0, 0.56),
      inset 0 1px 0 rgba(255, 255, 255, 0.22);
    color-scheme: dark;
  }

  @media (prefers-reduced-transparency: reduce) {
    .ios-sheet-panel {
      background: var(--mobile-surface, #ffffff);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }

    :global(html.dark .ios-sheet-backdrop .ios-sheet-panel) {
      background: var(--mobile-surface, #111d2e);
    }
  }

  .ios-sheet-grabber-wrap {
    display: flex;
    flex: 0 0 auto;
    justify-content: center;
    padding: 8px 0 4px;
  }

  .ios-sheet-grabber {
    width: 36px;
    height: 4px;
    border-radius: 999px;
    background: rgba(100, 116, 139, 0.34);
  }

  :global(html.dark .ios-sheet-backdrop .ios-sheet-grabber) {
    background: rgba(148, 163, 184, 0.42);
  }

  .ios-sheet-panel.is-short-viewport .ios-sheet-grabber-wrap {
    display: none;
  }

  .ios-sheet-fade-enter-from .ios-sheet-panel,
  .ios-sheet-fade-leave-to .ios-sheet-panel {
    opacity: 1;
    transform: translateY(100%);
  }
}

@media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .ios-sheet-panel {
    max-width: min(760px, 100%);
    border-radius: 18px 18px 0 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ios-sheet-fade-enter-active,
  .ios-sheet-fade-leave-active,
  .ios-sheet-fade-enter-active .ios-sheet-panel,
  .ios-sheet-fade-leave-active .ios-sheet-panel {
    transition: none !important;
  }
}
</style>
