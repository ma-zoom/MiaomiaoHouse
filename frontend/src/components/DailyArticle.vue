<script setup>
import { computed } from "vue";
import { ArrowUpRight, BookOpenText } from "@lucide/vue";
import { newsTime } from "../utils/dailyNews.js";

const props = defineProps({
  item: { type: Object, required: true },
  day: { type: String, required: true },
  lead: Boolean,
  compact: Boolean
});
defineEmits(["read"]);
const excerpt = computed(() => props.item.links.find((link) => link.summary));
</script>

<template>
  <article :class="lead ? 'daily-lead' : 'daily-story'">
    <slot />
    <time v-if="!lead" class="daily-stamp">{{ newsTime(item.links[0].publishedAt, day) }}</time>
    <h3>
      <a class="daily-headline" :href="item.links[0].url" target="_blank" rel="noopener noreferrer">
        {{ item.title }}
      </a>
    </h3>
    <p v-if="excerpt && !compact" class="daily-excerpt">
      <span v-if="excerpt !== item.links[0]">{{ excerpt.publisher }} · </span>{{ excerpt.summary }}
    </p>
    <footer class="daily-origins">
      <a v-for="(link, i) in item.links" :key="link.url" :class="{ 'daily-other': i > 0 }"
        :href="link.url" target="_blank" rel="noopener noreferrer"
        :aria-label="'在' + link.publisher + '阅读原文，' + newsTime(link.publishedAt, day) + ' 发布'">
        {{ link.publisher }}
        <time :class="{ 'daily-primary-time': !lead && !i }">{{ newsTime(link.publishedAt, day) }}</time>
        <ArrowUpRight :size="13" aria-hidden="true" />
      </a>
      <button v-if="excerpt" type="button" class="daily-read" aria-haspopup="dialog"
        :aria-label="'速读 ' + item.title" @click="$emit('read', item)">
        <BookOpenText :size="15" aria-hidden="true" />速读
      </button>
    </footer>
  </article>
</template>
