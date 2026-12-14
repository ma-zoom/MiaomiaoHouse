<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from "vue";
import { Bell, CalendarDays, MapPin, X } from "@lucide/vue";
import { getAgendaNotice, markNotificationRead } from "../api/client.js";
import { isDateKey } from "../utils/calendarDates.js";

const props = defineProps({
  sessionToken: { type: String, required: true },
  noticeId: { type: String, required: true },
  workspaceId: String,
});
const emit = defineEmits(["close", "located"]);
const dialog = ref(null),
  entry = ref(null),
  error = ref(""),
  readFailed = ref(false);
let controller,
  marked = false;
const when = computed(() => {
  const e = entry.value;
  if (!e.start) return e.date;
  if (e.kind === "allDay") {
    const last = new Date(Date.parse(e.end + "Z") - 86400000).toISOString().slice(0, 10);
    return e.date + (e.date === last ? "" : " 至 " + last) + " · 全天";
  }
  return (
    e.start.replace("T", " ") + " – " + (e.end.startsWith(e.date) ? e.end.slice(11) : e.end.replace("T", " "))
  );
});
async function load() {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  error.value = "";
  readFailed.value = false;
  entry.value = null;
  try {
    const { entry: data } = await getAgendaNotice(props.sessionToken, props.noticeId, signal);
    if (signal.aborted) return;
    if (!data || !isDateKey(data.date) || String(data.workspaceId ?? "") !== (props.workspaceId ?? "")) {
      error.value = "该提醒不属于当前清单或日历。";
      return;
    }
    entry.value = data;
    emit("located", data.date);
    if (!marked) {
      try {
        await markNotificationRead(props.sessionToken, props.noticeId);
        if (signal.aborted) return;
        marked = true;
        window.dispatchEvent(new Event("ma-light-app:agenda-notice-read"));
      } catch {
        if (!signal.aborted) readFailed.value = true;
      }
    }
  } catch (e) {
    if (signal.aborted) return;
    error.value = [403, 404, 409].includes(e.status)
      ? "事项已删除、提醒已清除或你已无权查看。"
      : "暂时无法加载事项，请重试。";
  }
}
function refresh() {
  if (document.hidden) {
    controller?.abort();
    entry.value = null;
  } else void load();
}
onMounted(() => {
  dialog.value.showModal();
  void load();
  document.addEventListener("visibilitychange", refresh);
});
onBeforeUnmount(() => {
  controller?.abort();
  document.removeEventListener("visibilitychange", refresh);
  dialog.value?.close();
});
</script>
<template>
  <dialog
    ref="dialog"
    class="agenda-notice"
    aria-labelledby="notice-heading"
    @cancel.prevent="emit('close')"
    @click.self="emit('close')"
  >
    <section>
      <header>
        <span><Bell :size="17" />事项提醒</span>
        <button class="notice-close" type="button" autofocus aria-label="关闭事项提醒" @click="emit('close')">
          <X :size="19" />
        </button>
      </header>
      <div class="notice-content" aria-live="polite">
        <template v-if="entry">
          <h2 id="notice-heading">{{ entry.title }}</h2>
          <p class="notice-time"><CalendarDays :size="18" />{{ when }}</p>
          <p v-if="entry.location"><MapPin :size="18" />{{ entry.location }}</p>
          <div v-if="entry.notes" class="notice-notes">{{ entry.notes }}</div>
          <footer>
            <span>{{
              entry.visibility === "private"
                ? "私人日程"
                : entry.visibility === "shared"
                  ? "共同清单"
                  : "个人清单"
            }}</span>
            <span>{{
              entry.status === "done" ? "已完成" : entry.status === "open" ? "未完成" : "未标记"
            }}</span>
          </footer>
          <button v-if="readFailed" class="retry" type="button" @click="load">未能标记已读，重新尝试</button>
        </template>
        <template v-else>
          <h2 id="notice-heading">{{ error || "正在读取事项…" }}</h2>
          <button v-if="error" type="button" class="retry" @click="load">重试</button>
        </template>
      </div>
    </section>
  </dialog>
</template>
<style scoped>
.agenda-notice {
  --surface: #fff;
  --ink: #182435;
  --muted: #52647b;
  --accent: #08756c;
  --edge: #dfe8ed;
  color: var(--ink);
  background: var(--surface);
  padding: 0;
  border: 0;
  border-radius: 22px;
  margin: auto;
  width: min(440px, calc(100vw - 32px));
  max-height: calc(100dvh - 40px);
  overscroll-behavior: contain;
  box-shadow: 0 16px 64px #0f172a38;
  font: inherit;
  overflow-wrap: anywhere;
}
:global(html.dark .agenda-notice) {
  --surface: #172338;
  --ink: #f1f5f9;
  --muted: #bfcee0;
  --accent: #5eead4;
  --edge: #354860;
}
.agenda-notice::backdrop {
  background: rgb(10 18 34 / 44%);
}
header,
header span,
p,
footer {
  display: flex;
  align-items: center;
  gap: 9px;
}
header,
footer {
  justify-content: space-between;
  color: var(--muted);
  font-size: 13px;
}
header {
  padding: 10px 12px 10px 22px;
  border-bottom: 1px solid var(--edge);
  font-weight: 600;
  color: var(--accent);
}
.notice-close,
.retry {
  color: var(--muted);
  display: grid;
  place-items: center;
  min-width: 42px;
  min-height: 42px;
  background: transparent;
  border: 0;
  border-radius: 12px;
  cursor: pointer;
}
.retry {
  font-size: 14px;
  padding: 0 14px;
  margin-top: 14px;
  color: var(--accent);
  border: 1px solid var(--edge);
}
button:hover,
button:focus-visible {
  background: var(--edge);
}
.notice-content {
  padding: 20px 22px 22px;
}
h2 {
  font-size: 20px;
  font-weight: 650;
  line-height: 1.45;
  margin: 0 0 14px;
}
p,
.notice-notes {
  margin: 10px 0;
  line-height: 1.6;
  font-size: 14px;
  color: var(--muted);
}
p svg {
  flex: none;
  color: var(--accent);
}
.notice-notes {
  white-space: pre-wrap;
  max-height: 35dvh;
  overflow: auto;
  overscroll-behavior: contain;
}
footer {
  border-top: 1px solid var(--edge);
  padding-top: 14px;
  margin-top: 20px;
}
footer span:last-child {
  color: var(--accent);
}
@media (max-width: 600px) {
  .agenda-notice {
    width: calc(100vw - 24px);
    margin: auto auto max(12px, env(safe-area-inset-bottom));
  }
  .notice-content {
    padding: 18px;
  }
  .notice-close {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>
