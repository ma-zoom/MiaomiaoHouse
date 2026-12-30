<script setup>
import { computed, ref, nextTick } from "vue";
import { ArrowUpRight, BookOpenText, X } from "@lucide/vue";
import { newsTime } from "../utils/dailyNews.js";

const dialog = ref(null);
const current = ref(null);
// 同题稿共用导语时只展示一次文字，仍保留每家原文和它自己的发布时间。
const reports = computed(() => {
  const groups = new Map();
  for (const link of current.value?.links || []) {
    const summary = link.summary || "";
    if (!groups.has(summary)) groups.set(summary, []);
    groups.get(summary).push(link);
  }
  return Array.from(groups, ([summary, links]) => ({ summary, links }));
});

async function open(item) {
  current.value = item;
  await nextTick();
  dialog.value?.showModal();
}

function cycleFocus(event) {
  const controls = event.currentTarget.querySelectorAll('button, [tabindex="0"], a[href]');
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
defineExpose({ open });
</script>

<template>
  <dialog ref="dialog" class="daily-digest" aria-labelledby="daily-digest-title"
    @keydown.tab="cycleFocus" @click.self="dialog.close()" @close="current = null">
    <div v-if="current" class="daily-sheet">
      <header>
        <BookOpenText :size="18" aria-hidden="true" />新闻速读
        <button type="button" aria-label="关闭速读" autofocus @click="dialog.close()"><X :size="20" /></button>
      </header>
      <div class="daily-reading-text" tabindex="0">
        <h2 id="daily-digest-title">{{ current.title }}</h2>
        <section v-for="report in reports" :key="report.links[0].url">
          <div class="daily-byline">
            <a v-for="link in report.links" :key="link.url" :href="link.url" target="_blank" rel="noopener noreferrer">
              {{ link.publisher }}<time>{{ newsTime(link.publishedAt) }}</time>原文<ArrowUpRight :size="14" aria-hidden="true" />
            </a>
          </div>
          <p v-if="report.summary">{{ report.summary }}</p>
        </section>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.daily-digest {
  background: var(--daily-base);
  color: var(--daily-ink);
  border: 1px solid var(--daily-line);
  border-radius: 18px;
  margin: auto;
  padding: 0;
  width: min(570px, calc(100vw - 24px));
  max-width: none;
  max-height: none;
  box-shadow: 0 20px 90px rgb(0 15 29 / 24%);
  overflow: hidden;
  overscroll-behavior: contain;
}
.daily-digest::backdrop { background: rgb(7 21 33 / 52%); }
.daily-sheet {
  --pad: clamp(16px, 4vw, 28px);
  display: flex;
  flex-direction: column;
  max-height: calc(90dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom));
}
header, button, .daily-byline, a { display: flex; align-items: center; }
header {
  flex: none;
  color: var(--daily-accent);
  font-size: 15px;
  font-weight: 650;
  gap: 8px;
  padding: 5px calc(var(--pad) - 10px) 5px var(--pad);
  border-bottom: 1px solid var(--daily-line);
}
button { margin-left: auto; justify-content: center; width: 44px; height: 44px; color: var(--daily-muted); border-radius: 9px; }
button:hover { background: var(--daily-soft); }
.daily-reading-text {
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 18px var(--pad) 24px;
  overflow-wrap: anywhere;
}
.daily-reading-text:focus-visible { outline: 2px solid var(--daily-accent); outline-offset: -3px; }
h2 { font-size: clamp(20px, 4vw, 24px); line-height: 1.48; font-weight: 750; text-wrap: pretty; }
section { margin-top: 6px; }
section + section { border-top: 1px solid var(--daily-line); margin-top: 15px; padding-top: 6px; }
.daily-byline { flex-wrap: wrap; gap: 0 18px; }
a { min-height: 44px; font-size: 13px; gap: 4px; color: var(--daily-accent); font-weight: 600; }
a:hover { text-decoration: underline; text-underline-offset: 4px; }
time { color: var(--daily-muted); font-weight: 400; margin-right: 4px; }
p { font-size: 16px; line-height: 1.85; }
</style>
