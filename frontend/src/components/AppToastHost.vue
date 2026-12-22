<script setup>
import { computed } from "vue";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "@lucide/vue";
import { dismissAppToast, runAppToastAction, useAppToasts } from "../utils/appToast.js";
import { useMobileVisualViewport } from "../utils/useMobileVisualViewport.js";

const { toasts } = useAppToasts();
const props = defineProps({
  placement: { type: String, default: "global" }
});
const toastViewport = useMobileVisualViewport(() => props.placement === "global");
const visibleToasts = computed(() => {
  const items = toasts.filter(toast => (toast.placement || "global") === props.placement);
  return props.placement === "global" && toastViewport.active.value ? items.slice(-1) : items;
});

const icons = {
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  error: AlertCircle
};
</script>

<template>
  <Teleport to="body" :disabled="placement !== 'global'">
    <TransitionGroup name="app-toast" tag="section" class="app-toast-region" :style="toastViewport.style.value" :class="{ 'app-toast-region--anchored': placement !== 'global', 'app-toast-region--short': toastViewport.compact.value }" aria-label="系统提示">
      <article
        v-for="toast in visibleToasts"
        :key="toast.id"
        class="app-toast"
        :class="[`is-${toast.type}`, { 'app-toast--bottom': toast.mobilePosition === 'bottom' }]"
        :role="toast.type === 'error' ? 'alert' : 'status'"
        :aria-live="toast.type === 'error' ? 'assertive' : 'polite'"
        aria-atomic="true"
      >
        <component :is="icons[toast.type]" class="app-toast-icon" :size="19" stroke-width="2.2" aria-hidden="true" />
        <p>{{ toast.message }}</p>
        <button
          v-if="toast.actionLabel"
          type="button"
          class="app-toast-action"
          @click="runAppToastAction(toast)"
        >{{ toast.actionLabel }}</button>
        <button
          type="button"
          class="app-toast-close"
          aria-label="关闭提示"
          @click="dismissAppToast(toast.id)"
        ><X :size="17" stroke-width="2.2" aria-hidden="true" /></button>
      </article>
    </TransitionGroup>
  </Teleport>
</template>

<style scoped>
.app-toast-region {
  position: fixed;
  top: 88px;
  right: 24px;
  z-index: 120;
  display: flex;
  width: min(390px, calc(100vw - 48px));
  flex-direction: column;
  gap: 10px;
  pointer-events: none;
}

.app-toast {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.96);
  padding: 8px 8px 8px 14px;
  color: #334155;
  box-shadow: 0 18px 44px rgba(15, 23, 42, 0.16), 0 3px 10px rgba(15, 23, 42, 0.08);
  backdrop-filter: blur(14px);
  pointer-events: auto;
}

.app-toast p {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.app-toast-icon { color: #4f46e5; }
.app-toast.is-success .app-toast-icon { color: #059669; }
.app-toast.is-warning .app-toast-icon { color: #d97706; }
.app-toast.is-error .app-toast-icon { color: #e11d48; }

.app-toast-action,
.app-toast-close {
  min-height: 40px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.app-toast-action {
  padding: 0 10px;
  color: #4f46e5;
  font-size: 12px;
  font-weight: 750;
  white-space: nowrap;
}

.app-toast-close {
  display: grid;
  width: 40px;
  padding: 0;
  place-items: center;
  color: #64748b;
}

.app-toast-action:hover,
.app-toast-close:hover { background: rgba(148, 163, 184, 0.14); }

.app-toast-action:focus-visible,
.app-toast-close:focus-visible {
  outline: 2px solid #6366f1;
  outline-offset: 1px;
}

.app-toast-enter-active { transition: opacity 180ms ease-out, transform 180ms ease-out; }
.app-toast-leave-active { pointer-events: none; transition: opacity 140ms ease-in, transform 140ms ease-in; }
.app-toast-enter-from,
.app-toast-leave-to { opacity: 0; transform: translateY(-8px); }

:global(html.dark .app-toast) {
  border-color: rgba(100, 116, 139, 0.48);
  background: rgba(15, 23, 42, 0.96);
  color: #e2e8f0;
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.36), 0 3px 10px rgba(0, 0, 0, 0.22);
}

:global(html.dark .app-toast-close) { color: #94a3b8; }
:global(html.dark .app-toast-action) { color: #a5b4fc; }

@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .app-toast-region:not(.app-toast-region--anchored) {
    top: calc(var(--mobile-visible-top, 0px) + env(safe-area-inset-top) + 72px);
    right: auto;
    bottom: auto;
    left: 50%;
    width: max-content;
    max-width: min(360px, calc(100vw - 24px));
    transform: translateX(-50%);
    gap: 6px;
  }

  .app-toast-region.app-toast-region--short {
    top: calc(var(--mobile-visible-top, 0px) + max(8px, env(safe-area-inset-top)));
  }

  .app-toast-region:not(.app-toast-region--anchored) .app-toast {
    width: 100%;
    gap: 6px;
    min-height: 52px;
    padding: 4px 4px 4px 10px;
    border-radius: 16px;
    box-shadow: 0 8px 24px rgb(15 23 42 / .12);
  }

  .app-toast-region:not(.app-toast-region--anchored) .app-toast p {
    max-height: min(54px, calc(var(--mobile-visible-height, 100dvh) * .2));
    overflow-y: auto;
    overscroll-behavior: contain;
    font-weight: 550;
    line-height: 18px;
  }

  .app-toast-region:not(.app-toast-region--anchored) .app-toast-icon { width: 16px; height: 16px; }
  .app-toast-region:not(.app-toast-region--anchored) .app-toast-leave-active { position: absolute; top: 0; left: 0; }

  .app-toast-action,
  .app-toast-close { min-height: 44px; }

  .app-toast-close { width: 44px; }

  .app-toast-region:not(.app-toast-region--anchored) .app-toast-action { padding-inline: 6px; }

  .app-toast-enter-from,
  .app-toast-leave-to { transform: translateY(-4px); }

  /* 底部提示在同一格内交替，退场期间仍保留自身的宽度和底部锚点。 */
  .app-toast-region:not(.app-toast-region--anchored):has(> .app-toast--bottom) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    place-items: end center;
    width: min(360px, calc(100vw - 24px));
    top: auto;
    bottom: calc(100% - var(--mobile-visible-top, 0px) - var(--mobile-visible-height, 100dvh) + max(12px, env(safe-area-inset-bottom)));
  }

  .app-toast-region:not(.app-toast-region--anchored) .app-toast--bottom {
    position: static;
    grid-area: 1 / 1;
    width: max-content;
    max-width: 100%;
  }

  @media (prefers-reduced-motion: no-preference) {
    .app-toast--bottom.app-toast-enter-from,
    .app-toast--bottom.app-toast-leave-to { transform: translateY(6px); }
  }

  .app-toast-region--anchored .app-toast {
    min-height: 56px;
  }
}

.app-toast-region.app-toast-region--anchored {
  position: absolute;
  top: auto;
  right: auto;
  bottom: calc(100% + 12px);
  left: 50%;
  width: max-content;
  max-width: min(390px, 100%);
  transform: translateX(-50%);
  flex-direction: column;
}

.app-toast-region--anchored .app-toast p {
  max-height: 3em;
  overflow-y: auto;
}

@media (prefers-reduced-motion: reduce) {
  .app-toast-enter-active,
  .app-toast-leave-active { transition: opacity 100ms linear; }

  .app-toast-enter-from,
  .app-toast-leave-to { transform: none; }
}
</style>
