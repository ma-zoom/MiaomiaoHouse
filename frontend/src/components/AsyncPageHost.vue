<script setup>
import { onBeforeUnmount, onMounted, ref, shallowRef } from "vue";

defineOptions({ inheritAttrs: false });
const props = defineProps({
  loader: { type: Function, required: true },
  label: { type: String, default: "页面" }
});
const page = shallowRef(null);
const pending = ref(false);
const failed = ref(false);
let alive = true;

async function load() {
  if (!alive || pending.value || page.value) return;
  pending.value = true;
  failed.value = false;
  try {
    const module = await props.loader();
    if (alive) page.value = module.default || module;
  } catch {
    if (alive) failed.value = true;
  } finally {
    if (alive) pending.value = false;
  }
}

onMounted(load);
onBeforeUnmount(() => { alive = false; });
</script>

<template>
  <component v-if="page" :is="page" v-bind="$attrs" />
  <div v-else class="flex flex-col items-center gap-3 p-6" role="status" aria-live="polite">
    <template v-if="failed">
      <p>{{ label }}加载失败，请检查网络后重试。</p>
      <button type="button" class="btn btn-primary" :aria-label="`重新加载${label}`" :disabled="pending" @click="load">重新加载</button>
    </template>
    <span v-else class="loading loading-ring loading-lg text-primary" :aria-label="`正在加载${label}`"></span>
  </div>
</template>
