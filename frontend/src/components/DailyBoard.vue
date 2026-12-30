<script setup>
import { computed } from "vue";
import { ChevronRight, TrendingUp } from "@lucide/vue";
import { heatScore, newsStatus, newsTime } from "../utils/dailyNews.js";

const props = defineProps({
  board: { type: Object, required: true },
  feed: { type: Object, required: true },
  preview: Boolean,
  single: Boolean
});
defineEmits(["more", "retry"]);
const items = computed(() => {
  const list = props.feed.data?.items || [];
  return props.preview ? list.slice(0, 6) : list;
});
</script>

<template>
  <section class="daily-board" :class="{ 'is-preview': preview }" :aria-label="board.label" :aria-busy="feed.loading">
    <header>
      <h2 v-if="!single"><TrendingUp :size="16" aria-hidden="true" />{{ board.label }}</h2>
      <span v-else class="daily-time">{{ items.length ? items.length + " 条" : board.label }}</span>
      <span v-if="!preview" class="daily-time">{{ newsStatus(feed) }}</span>
      <button v-if="preview" class="daily-action" type="button" @click="$emit('more')">
        全部榜单<ChevronRight :size="15" aria-hidden="true" />
      </button>
    </header>
    <div v-if="preview" class="daily-time preview-time">{{ newsStatus(feed) }}</div>
    <ol v-if="items.length" :aria-label="board.label">
      <li v-for="item in items" :key="item.rank">
        <a :href="item.url" target="_blank" rel="noopener noreferrer">
          <b>{{ item.rank }}</b>
          <span class="board-copy">{{ item.title }}
            <small v-if="item.publishedAt">{{ newsTime(item.publishedAt) }} 发布</small>
            <small v-else-if="item.score">{{ board.metric }} {{ heatScore(item.score) }}</small>
          </span>
        </a>
      </li>
    </ol>
    <div v-else-if="feed.loading || !feed.failed" class="daily-skeleton" role="status" :aria-label="'正在加载' + board.label">
      <i v-for="n in 6" :key="n"></i>
    </div>
    <div v-else class="daily-empty">
      <span>暂无{{ board.label }}数据</span>
      <button type="button" class="daily-action" @click="$emit('retry')">重新加载</button>
    </div>
  </section>
</template>

<style scoped>
.daily-board { display:flex; flex-direction:column; min-width:0; min-height:0; }
header, h2 { display:flex; align-items:center; gap:7px; }
header { min-height:44px; justify-content:space-between; flex-wrap:wrap; padding-inline:6px; border-bottom:1px solid var(--daily-line); }
h2 { font-size:15px; font-weight:650; color:var(--daily-accent); }
ol { margin:0; padding:0; overflow-y:auto; scrollbar-width:thin; overscroll-behavior:contain; }
li + li { border-top:1px solid var(--daily-line); }
li a { display:grid; grid-template-columns:24px minmax(0,1fr); gap:10px; padding:12px 8px; border-radius:7px; align-items:baseline; }
b { color:var(--daily-muted); text-align:center; font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; }
li:nth-child(-n+3) b { color:var(--daily-hot); font-weight:750; }
.board-copy { font-size:15px; line-height:1.55; overflow-wrap:anywhere; text-wrap:pretty; }
small { display:block; margin-top:3px; color:var(--daily-muted); font-size:12px; font-variant-numeric:tabular-nums; }
.is-preview ol { overflow:visible; }
.is-preview .board-copy { font-size:14px; }
.is-preview header { padding-right:0; }
.preview-time { padding:6px 6px 0; }
@media (max-width:820px), (hover:none) and (pointer:coarse) and (orientation:landscape) and (max-width:960px) and (max-height:500px) {
  ol { overflow:visible; }
  li a { padding-inline:2px; gap:6px; }
  header { padding-inline:3px; }
}
</style>
