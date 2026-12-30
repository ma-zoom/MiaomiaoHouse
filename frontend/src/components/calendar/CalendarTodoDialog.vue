<script setup>
import { DEFAULT_TODO_QUADRANT } from "../../../../shared/todoPreferences.mjs";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { CalendarCheck2, X } from "@lucide/vue";
import { getPersonalTodo } from "../../api/client.js";
import { dateName, dayOffset, isDateKey } from "../../utils/calendarDates.js";
import { pastReminder, shiftedReminder, todoRequestId } from "../../utils/todoBridge.js";
import CalendarTodoSection from "./CalendarTodoSection.vue";
const props = defineProps({
  editor: Object,
  day: Object,
  source: Object,
  token: String,
  busy: Boolean,
  submitTodo: Function,
  storageScope: String,
});
const emit = defineEmits(["close"]);
const element = ref(null);
const item = ref(props.editor.item);
const moving = props.editor.mode === "move";
const listing = props.editor.mode === "list";
const requestId = ref(todoRequestId());
const key =
  "calendar:todo-draft:" + props.storageScope + ":" + props.editor.workspace + ":" + props.editor.day;
const date = ref(moving ? dayOffset(props.editor.day, 1) || props.editor.day : props.editor.day);
const content = ref("");
const reminder = ref("");
const adjusted = ref(false);
const message = ref("");
const conflict = ref(null);
const blocked = ref(false);
const suggestion = computed(() => shiftedReminder(item.value, date.value));
const preview = computed(() => {
  if (adjusted.value) return reminder.value ? reminder.value.replace("T", " ") + ":00" : null;
  return suggestion.value;
});
const invalid = computed(
  () => !isDateKey(date.value) || (moving ? date.value === item.value.todo_date : !content.value.trim()),
);
const title = computed(() => (listing ? dateName(props.editor.day) : moving ? "待办改期" : "新建待办"));
const note = computed(() => {
  if (!isDateKey(date.value)) return "请选择有效的日期";
  if (moving && date.value === item.value.todo_date) return "请选择新的待办日期";
  if (pastReminder(preview.value)) return "提醒时间已过，请改选时间或清除提醒";
  if (preview.value) return preview.value.slice(0, 16) + " 提醒（北京时间）";
  if (item.value?.remind_at) return "本次改期不再提醒，可重新设置";
  return moving ? "改期后不设置提醒" : "保存到个人待办 · 不重要不紧急";
});
function syncReminder() {
  if (!adjusted.value) reminder.value = suggestion.value?.slice(0, 16).replace(" ", "T") || "";
}
watch(suggestion, syncReminder, { immediate: true });
function changeReminder(value) {
  adjusted.value = true;
  reminder.value = value;
  message.value = "";
}
function forget() {
  if (moving || listing) return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* 会话存储不可用 */
  }
}
if (!moving && !listing) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved?.content && saved.requestId) {
      content.value = saved.content;
      requestId.value = saved.requestId;
      changeReminder(saved.reminder || "");
      message.value = "已恢复本标签页的待办草稿";
    }
  } catch {
    /* 会话存储不可用 */
  }
  watch([content, reminder], () => {
    try {
      if (!content.value.trim()) return forget();
      sessionStorage.setItem(
        key,
        JSON.stringify({ content: content.value, reminder: reminder.value, requestId: requestId.value }),
      );
    } catch {
      /* 用户仍可保存 */
    }
  });
}
onMounted(() => element.value.showModal());
onBeforeUnmount(() => {
  if (!props.source || props.editor.revoked) forget();
  element.value?.close();
});
function cancel() {
  if (props.busy) return;
  forget();
  emit("close");
}
function useLatest() {
  item.value = conflict.value;
  conflict.value = null;
  syncReminder();
  message.value = "已载入最新内容，请重新确认";
}
async function submit() {
  if (invalid.value || props.busy || blocked.value || conflict.value) return;
  if (pastReminder(preview.value)) {
    message.value = "提醒时间已过，请改选时间或清除提醒";
    return;
  }
  message.value = "";
  try {
    const saved = await props.submitTodo(item.value, {
      todo_date: date.value,
      remind_at: preview.value,
      ...(moving ? {} : { content: content.value.trim(), quadrant: DEFAULT_TODO_QUADRANT, requestId: requestId.value }),
    });
    if (saved) forget();
  } catch (error) {
    message.value = error.message || "保存失败，请重试";
    if (error.status === 404) blocked.value = true;
    if (error.status === 409 && moving) {
      blocked.value = true;
      message.value = "待办已有变化，正在核对最新版本";
      try {
        const { item: latest } = await getPersonalTodo(props.token, item.value.id, props.editor.workspace);
        if (latest.completed) message.value = "待办已完成，无法改期";
        else {
          conflict.value = latest;
          message.value = "其他成员已修改，请核对后再操作";
          blocked.value = false;
        }
      } catch {
        message.value = "暂时无法获取待办，请关闭后重新查看";
      }
    }
  }
}
</script>
<template>
  <dialog
    ref="element"
    class="cal-modal cal-todo-dialog"
    aria-labelledby="ct-heading"
    @cancel.prevent="cancel"
  >
    <div class="cal-dialog-title">
      <h2 id="ct-heading"><CalendarCheck2 :size="19" />{{ title }}</h2>
      <button :disabled="busy" aria-label="关闭" @click="cancel"><X :size="18" /></button>
    </div>
    <div v-if="listing" class="ct-scroll">
      <CalendarTodoSection :day="day" full />
      <p v-if="editor.error" role="alert">{{ editor.error }}</p>
    </div>
    <form v-else @submit.prevent="submit">
      <div class="ct-scroll">
        <div class="ct-workspace">
          {{ source?.name }} · {{ source?.isShared ? "成员共同可见" : "个人工作区" }}
        </div>
        <template v-if="moving">
          <strong class="ct-original">{{ item.content }}</strong>
          <label
            >从 {{ dateName(item.todo_date) }} 改至
            <input
              v-model="date"
              name="todo-date"
              type="date"
              min="1000-01-01"
              max="9999-12-31"
              required
              :disabled="busy"
              @input="message = ''"
          /></label>
        </template>
        <template v-else>
          <label
            >待办内容<input
              v-model="content"
              name="content"
              autofocus
              required
              placeholder="记下一件要做的事"
              maxlength="500"
              :disabled="busy"
              @input="message = ''"
          /></label>
          <div class="ct-date">{{ dateName(date) }}</div>
        </template>
        <label
          >提醒时间（可选）
          <input
            type="datetime-local"
            name="reminder"
            :value="reminder"
            :disabled="busy"
            @input="changeReminder($event.target.value)"
        /></label>
        <button v-if="reminder" type="button" class="ct-link" :disabled="busy" @click="changeReminder('')">
          清除提醒
        </button>
        <div v-if="conflict" class="ct-original">
          最新记录 · {{ conflict.todo_date }} {{ conflict.content }}
          <div>{{ conflict.reminder_state === "pending" ? conflict.remind_at?.slice(0, 16) + " 提醒" : "无待发送提醒" }}</div>
          <button type="button" class="ct-link" @click="useLatest">载入最新版本</button>
        </div>
      </div>
      <div class="ct-dialog-footer">
        <span role="status" :class="{ 'ct-error': message || pastReminder(preview) }">{{
          message || note
        }}</span>
        <button class="ct-save" :disabled="busy || invalid || blocked || !!conflict">
          {{ busy ? "保存中…" : moving ? "确认改期" : "保存" }}
        </button>
      </div>
    </form>
  </dialog>
</template>
