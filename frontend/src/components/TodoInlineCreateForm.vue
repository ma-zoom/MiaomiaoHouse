<script setup>
import { Loader2, Plus, X } from "@lucide/vue";

defineProps({
  quadrant: {
    type: Object,
    required: true
  },
  content: {
    type: String,
    default: ""
  },
  saving: {
    type: Boolean,
    default: false
  },
  error: {
    type: String,
    default: ""
  }
});

const emit = defineEmits([
  "update:content",
  "save",
  "cancel"
]);

function saveOnEnter(event) {
  if (event.isComposing || event.keyCode === 229) {
    return;
  }
  event.preventDefault();
  emit("save");
}
</script>

<template>
  <div class="inline-create-shell">
    <!-- 移动端：保持在象限内部的紧凑录入，不改变四象限网格。 -->
    <form
      class="inline-create-mobile rounded-lg border border-current/15 bg-white/75 p-2 dark:bg-slate-950/35"
      :class="quadrant.titleText"
      @submit.prevent="emit('save')"
    >
      <label class="block">
        <span class="sr-only">待办内容</span>
        <input
          :value="content"
          :data-inline-todo-input="quadrant.key"
          type="text"
          maxlength="500"
          autocomplete="off"
          autocapitalize="sentences"
          autocorrect="on"
          spellcheck="true"
          enterkeyhint="done"
          placeholder="输入待办内容"
          class="min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-base text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          :disabled="saving"
          @input="emit('update:content', $event.target.value)"
          @keydown.enter="saveOnEnter"
          @keydown.esc.prevent="emit('cancel')"
        />
      </label>

      <p v-if="error" class="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-300" role="alert">{{ error }}</p>

      <div class="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          class="flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg bg-slate-100 px-2 text-xs font-semibold text-slate-600 transition-colors active:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-800 dark:text-slate-200 dark:active:bg-slate-700"
          :disabled="saving"
          @click="emit('cancel')"
        ><X class="h-3.5 w-3.5" />取消</button>
        <button
          type="submit"
          class="flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg bg-indigo-600 px-2 text-xs font-semibold text-white shadow-sm transition-colors active:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="!content.trim() || saving"
        >
          <Loader2 v-if="saving" class="h-3.5 w-3.5 animate-spin" />
          <Plus v-else class="h-3.5 w-3.5" />
          {{ saving ? "保存…" : "添加" }}
        </button>
      </div>
    </form>

    <!-- PC 端：单行快速录入，手动顺延由日期区统一处理。 -->
    <form
      class="inline-create-desktop rounded-xl border border-current/15 bg-white/90 p-2.5 shadow-sm dark:bg-slate-950/55"
      :class="quadrant.titleText"
      @submit.prevent="emit('save')"
    >
      <div class="flex items-center justify-between gap-2">
        <label class="min-w-0 flex-1">
          <span class="sr-only">待办内容</span>
          <input
            :value="content"
            :data-inline-todo-input="quadrant.key"
            type="text"
            maxlength="500"
            autocomplete="off"
            placeholder="输入待办，按回车添加"
            class="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            :disabled="saving"
            @input="emit('update:content', $event.target.value)"
            @keydown.esc.prevent="emit('cancel')"
          />
        </label>
        <button
          type="submit"
          class="flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="!content.trim() || saving"
        >
          <Loader2 v-if="saving" class="h-3.5 w-3.5 animate-spin" />
          <Plus v-else class="h-3.5 w-3.5" />
          {{ saving ? "保存中…" : "添加" }}
        </button>
        <button
          type="button"
          class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed dark:hover:bg-slate-800 dark:hover:text-slate-100"
          aria-label="取消新建"
          :disabled="saving"
          @click="emit('cancel')"
        ><X class="h-4 w-4" /></button>
      </div>

      <p v-if="error" class="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-300" role="alert">{{ error }}</p>
    </form>
  </div>
</template>

<style scoped>
.inline-create-mobile {
  display: block;
}

.inline-create-desktop {
  display: none;
}

@media (min-width: 821px) {
  .inline-create-mobile {
    display: none !important;
  }

  .inline-create-desktop {
    display: block !important;
  }
}

@media (min-width: 821px) and (max-width: 960px) and (max-height: 500px) and (orientation: landscape) and (hover: none) and (pointer: coarse) {
  .inline-create-mobile {
    display: block !important;
  }

  .inline-create-desktop {
    display: none !important;
  }
}
</style>
