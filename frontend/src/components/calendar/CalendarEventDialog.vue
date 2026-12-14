<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from "vue";
import {
  X,
  CalendarDays,
  MapPin,
  Bell,
  Repeat2,
  Clock3,
  ChevronRight,
  Trash2,
  Pencil,
  AlignLeft,
  ArrowLeft,
} from "@lucide/vue";
import { getCalendarSeries, saveCalendarEvent } from "../../api/client.js";
import { newEvent, toForm, fromForm } from "../../utils/calendarEventLayout.js";
import {
  addDays,
  addMinutes,
  minute,
  repeatLabels,
  reminderChoices,
  reminderLabel,
  validateEvent,
  triggerMinute,
  nowInChina,
} from "../../../../shared/calendarEvents.mjs";
const props = defineProps({ context: Object, token: String, draftKey: String });
const emit = defineEmits(["close", "saved", "refresh"]);
const dialog = ref(null),
  busy = ref(false),
  message = ref(""),
  conflict = ref(null);
const { draft, items } = props.context;
const item = ref(draft?.item || props.context.item);
const page = ref(items ? "list" : draft ? "form" : item.value ? "detail" : "form");
const scope = ref(draft?.scope || "series"),
  form = ref(draft?.form || null);
const action = ref("edit"),
  dirty = ref(!!draft);
const clientId = ref(draft?.clientId || uuid());
let controller,
  disposed = false;
function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return [...bytes]
    .map((n, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + n.toString(16).padStart(2, "0"))
    .join("");
}
const heading = computed(
  () =>
    ({
      list: "日程列表",
      detail: "日程详情",
      form: item.value ? "编辑日程" : "新建日程",
      scope: action.value === "delete" ? "删除重复日程" : "编辑重复日程",
      remove: "确认删除",
      discard: "放弃修改？",
      conflict: "日程已更新",
    })[page.value],
);
const repeatName = computed(() => repeatLabels[item.value?.series?.repeat || item.value?.repeat]);
const reminders = computed(() => reminderChoices.filter((n) => !form.value.allDay || n % 1440 === 0));
function label(event) {
  if (event.allDay) {
    const last = addDays(event.end.slice(0, 10), -1),
      first = event.start.slice(0, 10);
    return first + (first === last ? "" : " 至 " + last) + " · 全天";
  }
  return (
    event.start.replace("T", " ") +
    " – " +
    (event.start.slice(0, 10) === event.end.slice(0, 10) ? event.end.slice(11) : event.end.replace("T", " "))
  );
}
function removeDraft() {
  try {
    sessionStorage.removeItem(props.draftKey);
  } catch {}
}
function storeDraft() {
  if (!dirty.value || !form.value) return;
  try {
    sessionStorage.setItem(
      props.draftKey,
      JSON.stringify({ item: item.value, form: form.value, clientId: clientId.value, scope: scope.value }),
    );
  } catch {
    message.value = "无法暂存草稿，关闭前请保存";
  }
}
function newForm() {
  const { date, time } = props.context;
  form.value = toForm(newEvent(date, time === "all" ? "00:00" : time));
  if (time === "all") form.value.allDay = true;
}
if (!form.value && page.value === "form") newForm();
if (draft) message.value = "已恢复此账号在本标签页的草稿";
watch(
  form,
  (value, old) => {
    if (!old || value !== old || page.value !== "form") return;
    dirty.value = true;
    message.value = "";
    storeDraft();
  },
  { deep: true, flush: "sync" },
);
function close() {
  if (busy.value) return;
  if (page.value === "discard") {
    page.value = "form";
    return;
  }
  if (page.value === "conflict") {
    page.value = "form";
    return;
  }
  if (page.value === "form" && dirty.value) {
    page.value = "discard";
    return;
  }
  if (["scope", "remove"].includes(page.value) || (item.value && page.value === "form")) {
    page.value = "detail";
    message.value = "";
    return;
  }
  emit("close");
}
function discard() {
  removeDraft();
  dirty.value = false;
  emit("close");
}
function choose(row) {
  item.value = row;
  page.value = "detail";
}
function start(which) {
  message.value = "";
  action.value = which;
  if (item.value.series) page.value = "scope";
  else chooseScope("series");
}
function chooseScope(value) {
  scope.value = value;
  if (action.value === "delete") {
    page.value = "remove";
    return;
  }
  const original = value === "series" && item.value.series ? item.value.series : item.value;
  form.value = toForm(original);
  if (value === "single") {
    form.value.repeat = "none";
    form.value.until = "";
  }
  dirty.value = false;
  page.value = "form";
}
function moveStart(field, value) {
  const f = form.value,
    before = fromForm(f);
  f[field] = value;
  if (!value) return;
  const after = fromForm(f);
  const duration = minute(before.end) - minute(before.start);
  if (duration > 0) {
    const end = addMinutes(after.start, duration);
    if (!end) return;
    f.endDate = f.allDay ? addDays(end.slice(0, 10), -1) : end.slice(0, 10);
    if (!f.allDay) f.endTime = end.slice(11);
  }
}
function toggleDay() {
  const f = form.value;
  f.allDay = !f.allDay;
  if (f.allDay) {
    if (f.endTime === "00:00" && f.endDate > f.startDate) f.endDate = addDays(f.endDate, -1);
    if (f.reminder % 1440) f.reminder = 0;
  } else if (f.endDate === f.startDate && f.endTime <= f.startTime) f.endDate = addDays(f.startDate, 1);
}
function asCopy() {
  clientId.value = uuid();
  item.value = null;
  scope.value = "series";
  page.value = "form";
  dirty.value = true;
  message.value = "将另存为新日程";
  storeDraft();
}
async function submit(deleting = false) {
  if (busy.value) return;
  const event = deleting ? null : fromForm(form.value);
  if (event) {
    message.value = validateEvent(event);
    if (message.value) return;
  }
  busy.value = true;
  message.value = deleting ? "正在删除…" : "保存中…";
  const method = deleting ? "DELETE" : item.value ? "PUT" : "POST";
  const body = {
    id: item.value?.id || clientId.value,
    version: item.value?.version || 0,
    scope: scope.value,
    event,
    originalDate: scope.value === "single" ? item.value.originalDate : undefined,
  };
  controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const result = await saveCalendarEvent(props.token, method, body, controller.signal);
    if (disposed) return;
    if (!result?.version) throw new Error("未能确认保存结果，请重试");
    message.value = deleting ? "已删除" : "已保存";
    removeDraft();
    dirty.value = false;
    emit("saved", { event, method, scope: scope.value, original: item.value });
  } catch (error) {
    if (disposed) return;
    message.value = controller.signal.aborted ? "请求超时，请重试" : error.message || "保存失败，请重试";
    if ([409, 404].includes(error.status)) {
      emit("refresh");
      if (deleting) {
        message.value = "记录已更新，请关闭后重新选择";
        return;
      }
      conflict.value = null;
      if (error.status === 409) {
        try {
          const latest = await getCalendarSeries(props.token, body.id, controller.signal);
          conflict.value =
            scope.value === "single" && Object.hasOwn(latest.exceptions, body.originalDate)
              ? latest.exceptions[body.originalDate]
              : latest.event;
        } catch {
          message.value = "未能获取最新内容，请稍后重试";
        }
      }
      if (!disposed) page.value = "conflict";
    }
  } finally {
    clearTimeout(timeout);
    busy.value = false;
  }
}
const late = computed(() => {
  const e = form.value && fromForm(form.value);
  return e?.reminder != null && triggerMinute(e) < nowInChina();
});
onMounted(() => dialog.value.showModal());
onBeforeUnmount(() => {
  disposed = true;
  controller?.abort();
  dialog.value?.close();
});
function backdrop(event) {
  if (event.target !== dialog.value) return;
  const r = dialog.value.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
    close();
}
</script>
<template>
  <dialog
    ref="dialog"
    class="cal-modal schedule-modal"
    aria-labelledby="event-title"
    @cancel.prevent="close"
    @click="backdrop"
  >
    <div class="cal-dialog-title">
      <button v-if="items && page === 'detail'" aria-label="返回列表" @click="page = 'list'">
        <ArrowLeft :size="18" />
      </button>
      <span v-else class="event-icon"><CalendarDays :size="20" /></span>
      <h2 id="event-title">{{ heading }}</h2>
      <button aria-label="关闭" :disabled="busy" @click="close"><X :size="19" /></button>
    </div>
    <div v-if="page === 'list'" class="event-scroll">
      <button v-for="row in items" :key="row.key" class="event-choice" @click="choose(row)">
        <span
          ><b>{{ row.title }}</b
          ><small>{{ label(row) }}</small></span
        ><ChevronRight :size="18" />
      </button>
    </div>
    <template v-else-if="page === 'detail'">
      <div class="event-scroll event-detail">
        <h3>{{ item.title }}</h3>
        <p><Clock3 />{{ label(item) }}</p>
        <p v-if="item.series">
          <Repeat2 />{{ repeatName }}{{ item.series.until ? " · 至 " + item.series.until : "" }}
        </p>
        <p><Bell />{{ reminderLabel(item.reminder, item.allDay) }}</p>
        <p v-if="item.location"><MapPin />{{ item.location }}</p>
        <p v-if="item.notes"><AlignLeft />{{ item.notes }}</p>
      </div>
      <div class="cal-actions">
        <button class="danger" @click="start('delete')"><Trash2 :size="16" />删除</button>
        <button class="primary" @click="start('edit')"><Pencil :size="16" />编辑</button>
      </div>
    </template>
    <template v-else-if="page === 'scope'">
      <p>{{ item.title }} · {{ repeatName }}</p>
      <button class="event-choice" @click="chooseScope('single')">仅这一次<ChevronRight :size="17" /></button>
      <button class="event-choice" @click="chooseScope('series')">整个系列<ChevronRight :size="17" /></button>
    </template>
    <template v-else-if="page === 'remove'">
      <p>
        确定删除「{{ item.title }}」{{
          item.series ? (scope === "single" ? "的这一次" : "的整个系列和所有单次调整") : ""
        }}？删除后无法撤销。
      </p>
      <p class="event-feedback" role="status">{{ message }}</p>
      <div class="cal-actions">
        <button :disabled="busy" @click="close">取消</button
        ><button class="destructive" :disabled="busy" @click="submit(true)">确认删除</button>
      </div>
    </template>
    <template v-else-if="page === 'discard'">
      <p>还没有保存这次修改。放弃后将清除本次草稿。</p>
      <div class="cal-actions">
        <button class="danger" @click="discard">放弃修改</button
        ><button class="primary" @click="close">继续编辑</button>
      </div>
    </template>
    <template v-else-if="page === 'conflict'">
      <div class="event-scroll">
        <p>{{ message }}。当前输入已保留。</p>
        <div class="cal-detail" v-if="conflict">
          <small>最新记录</small>{{ conflict.title }}
          <p>{{ label(conflict) }} {{ conflict.location }}</p>
          <p>{{ conflict.notes }}</p>
        </div>
        <div class="cal-detail">
          <small>你的输入</small>{{ form.title }}
          <p>{{ label(fromForm(form)) }} {{ form.location }}</p>
          <p>{{ form.notes }}</p>
        </div>
      </div>
      <div class="cal-actions">
        <button @click="close">返回</button><button @click="discard">放弃修改</button
        ><button class="primary" @click="asCopy">另存为新日程</button>
      </div>
    </template>
    <form v-else class="event-form" novalidate @submit.prevent="submit()">
      <div class="event-scroll">
        <fieldset :disabled="busy">
          <input
            name="title"
            aria-label="日程标题"
            v-model="form.title"
            placeholder="添加日程标题"
            maxlength="120"
            autofocus
            autocomplete="off"
          />
          <button type="button" role="switch" class="cal-switch" :aria-checked="form.allDay" @click="toggleDay">
            全天<i></i>
          </button>
          <div class="event-date-line">
            <span>开始</span>
            <input
              aria-label="开始日期"
              name="startDate"
              type="date"
              :value="form.startDate"
              @input="moveStart('startDate', $event.target.value)"
            />
            <input
              v-if="!form.allDay"
              aria-label="开始时间"
              name="startTime"
              type="time"
              :value="form.startTime"
              @input="moveStart('startTime', $event.target.value)"
            />
          </div>
          <div class="event-date-line">
            <span>结束</span>
            <input aria-label="结束日期" name="endDate" type="date" v-model="form.endDate" />
            <input v-if="!form.allDay" aria-label="结束时间" name="endTime" type="time" v-model="form.endTime" />
          </div>
          <div class="event-options">
            <label v-if="scope !== 'single'"
              ><span><Repeat2 />重复</span
              ><select name="repeat" v-model="form.repeat">
                <option v-for="(text, key) in repeatLabels" :value="key" :key="key">{{ text }}</option>
              </select></label
            >
            <label
              ><span><Bell />站内提醒</span
              ><select name="reminder" v-model="form.reminder">
                <option :value="null">不提醒</option>
                <option v-for="n in reminders" :key="n" :value="n">{{ reminderLabel(n, form.allDay) }}</option>
              </select></label
            >
          </div>
          <template v-if="form.repeat !== 'none'">
            <label class="event-until"
              >重复截止日<input type="date" name="until" v-model="form.until" :min="form.startDate"
            /></label>
            <small
              >留空则持续重复。{{
                ["monthly", "yearly"].includes(form.repeat) ? "遇到不存在的日期时跳过该次。" : ""
              }}</small
            >
          </template>
          <small v-if="item?.exceptionCount && scope === 'series'"
            >修改系列首日或重复方式将重置单次调整。缩短截止日会移除超出范围的调整。</small
          >
          <input
            name="location"
            v-model="form.location"
            maxlength="200"
            aria-label="地点"
            placeholder="地点（可选）"
          />
          <textarea
            name="notes"
            aria-label="备注"
            v-model="form.notes"
            rows="2"
            maxlength="4000"
            placeholder="备注（可选）"
          ></textarea>
        </fieldset>
      </div>
      <div class="event-footer">
        <p class="event-feedback" role="status" :title="message">
          {{
            message ||
            (late ? "已过的提醒时间不会补发" : "北京时间 · " + (scope === "single" ? "仅修改这一次" : "个人日程"))
          }}
        </p>
        <button class="primary" :disabled="busy">保存</button>
      </div>
    </form>
  </dialog>
</template>
