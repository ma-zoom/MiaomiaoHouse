<script setup>
import { computed } from "vue";
import { ChevronRight, Flame, Newspaper, TrendingUp } from "@lucide/vue";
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
const peak = computed(() => Math.max(0, ...items.value.map((item) => item.score || 0)));
</script>

<template>
  <section class="daily-board" :class="{ 'is-preview': preview }" :aria-label="board.label" :aria-busy="feed.loading">
    <header>
      <h2 v-if="!single">
        <component :is="board.key === 'toutiao' ? Flame : board.key === 'baidu' ? TrendingUp : Newspaper"
          :size="19" aria-hidden="true" />{{ board.label }}
      </h2>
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
          <span class="board-copy">
            {{ item.title }}
            <span v-if="item.summary" class="board-summary">{{ item.summary }}</span>
            <small>
              <span v-if="item.topic" class="board-topic">{{ item.topic }}</span>
              <span v-if="item.publishedAt">{{ newsTime(item.publishedAt) }} 发布</span>
              <template v-else-if="item.score">
                <span class="board-meter" aria-hidden="true"><i :style="{ width: (item.score / peak * 100) + '%' }"></i></span>
                <span>{{ board.metric }} {{ heatScore(item.score) }}</span>
              </template>
            </small>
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
h2 { font-size:16px; font-weight:700; }
h2 svg { color:var(--daily-hot); }
ol { margin:0; padding:0; overflow-y:auto; scrollbar-width:thin; overscroll-behavior:contain; }
li + li { border-top:1px solid var(--daily-line); }
li a { display:grid; grid-template-columns:24px minmax(0,1fr); gap:11px; padding:15px 6px; border-radius:7px; align-items:start; }
b { color:var(--daily-muted); font-size:14px; font-weight:650; font-variant-numeric:tabular-nums; text-align:center; line-height:24px; }
li:nth-child(-n+3) b { background:var(--daily-soft); color:var(--daily-hot); border-radius:7px; font-weight:750; }
li:nth-child(1) b { background:#cd4729; color:white; }
li:nth-child(2) b { background:color-mix(in srgb, var(--daily-hot) 16%, var(--daily-base)); }
li:nth-child(3) b { background:color-mix(in srgb, var(--daily-hot) 9%, var(--daily-base)); }
.board-copy { font-size:15px; line-height:1.6; font-weight:550; overflow-wrap:anywhere; text-wrap:pretty; }
.board-summary {
  display:-webkit-box;
  -webkit-box-orient:vertical;
  -webkit-line-clamp:3;
  overflow:hidden;
  margin-top:5px;
  line-height:1.7;
  font-size:14px;
  font-weight:400;
  color:var(--daily-muted);
}
small { display:flex; align-items:center; gap:5px 10px; flex-wrap:wrap; margin-top:6px; font-weight:400; color:var(--daily-muted); font-size:12px; font-variant-numeric:tabular-nums; }
small span { max-width:100%; }
.board-topic { color:var(--daily-accent); }
.board-meter { flex:0 1 60px; height:4px; border-radius:4px; background:var(--daily-line); }
.board-meter i { display:block; min-width:1px; height:100%; border-radius:inherit; background:var(--daily-muted); opacity:.6; }
li:nth-child(-n+3) .board-meter i { background:linear-gradient(90deg,#e45736,#f3a455); opacity:1; }
.is-preview ol { overflow:visible; }
.is-preview header { padding-right:0; }
.is-preview li a { padding-block:18px; }
.preview-time { padding:8px 6px 0; }
@media (max-width:820px), (hover:none) and (pointer:coarse) and (orientation:landscape) and (max-width:960px) and (max-height:500px) {
  ol { overflow:visible; }
  li a { padding-inline:2px; gap:6px; }
  header { padding-inline:3px; }
}
</style>
