<script setup>
import { DEFAULT_TODO_QUADRANT } from "../../../../shared/todoPreferences.mjs";
import { computed, ref, onMounted, onBeforeUnmount, nextTick, watch } from "vue";
import {
  X,
  Check,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Trash2,
  ArrowUpRight,
  Repeat2,
  LockKeyhole,
  Users,
  Clock3,
} from "@lucide/vue";
import { repeatLabels, reminderChoices, reminderLabel } from "../../../../shared/calendarEvents.mjs";
import { getAgendaEntry, saveAgenda } from "../../api/client.js";
import { initialForm, formChanges, shiftDate, editorDraftKey, readDraft } from "../../utils/agendaForm.js";
import { scopeText, timeText, agendaTarget, agendaAccess } from "../../utils/agendaItems.js";
import { todoRequestId } from "../../utils/todoBridge.js";
import { useMobileVisualViewport } from "../../utils/useMobileVisualViewport.js";
import "./editor.css";

const props = defineProps({
  context: { type: Object, required: true },
  token: { type: String, required: true },
  canLocate: Boolean,
});
const emit = defineEmits(["close", "saved", "refresh", "locate", "choose", "pasteTitle"]);
const ctx = props.context,
  entry = ctx.entry,
  ws = ctx.workspace;
const dialog = ref(null),
  titleField = ref(null),
  content = ref(null);
const mobileViewport = useMobileVisualViewport();
function revealFocusedField() {
  if (!mobileViewport.active.value) return;
  const body = content.value;
  const field = document.activeElement;
  if (!body?.contains(field) || !field.matches("input, textarea, select")) return;
  const visible = body.getBoundingClientRect();
  const target = field.getBoundingClientRect();
  // 只移动表单，避免 scrollIntoView 连带滚动背景。
  if (target.top < visible.top) body.scrollTop += target.top - visible.top - 4;
  else if (target.bottom > visible.bottom) body.scrollTop += target.bottom - visible.bottom + 4;
}
watch(mobileViewport.style, revealFocusedField, { flush: "post" });
const original = ref(initialForm(ctx));
const draftKey = ref(editorDraftKey(ctx.account, ctx));
const recovered = readDraft(draftKey.value, entry) ?? ctx.legacy;
const form = ref(recovered?.form ?? { ...original.value });
// 旧日程以默认象限显示，只在用户改选时写入，避免影响原有日历记录。
const selectedQuadrant = computed({
  get: () => form.value.quadrant ?? DEFAULT_TODO_QUADRANT,
  set: value => { form.value.quadrant = value; },
});
const requestId = ref(recovered?.requestId ?? todoRequestId());
const scope = ref(recovered?.scope ?? "single");
if (recovered?.original) original.value = recovered.original;
const step = ref(ctx.items ? "list" : ctx.remove && !recovered ? "delete" : "form");
const extra = ref(
  !!(
    form.value.notes ||
    form.value.location ||
    form.value.quadrant ||
    form.value.reminder !== "none" ||
    form.value.repeat !== "none"
  ),
);
const busy = ref(false),
  error = ref(""),
  stale = ref(!!recovered?.stale),
  preview = ref(null);
const dirty = computed(() => JSON.stringify(form.value) !== JSON.stringify(original.value));
const multi = computed(
  () => !!entry && (scope.value !== "single" || (entry.repeat === "none" && form.value.repeat !== "none")),
);
const locked = computed(() => entry?.repeat && entry.repeat !== "none" && scope.value === "single");
const ruleOptions = computed(() =>
  reminderChoices.filter((m) => form.value.kind !== "allDay" || m % 1440 === 0),
);
const heading = computed(
  () =>
    ({
      list: ctx.heading ?? "事项列表",
      form: entry ? "编辑事项" : "新建事项",
      delete: "删除事项",
      confirm: preview.value?.action === "delete" ? "确认删除范围" : "确认修改范围",
      discard: "放弃本次修改？",
    })[step.value],
);
const controller = new AbortController();
const returnFocus = document.activeElement;
const showTip = ref(!!recovered);
const info = computed(
  () =>
    error.value ||
    (stale.value
      ? "事项已更新。草稿保留在此，核对后可载入最新版本。"
      : showTip.value
        ? "已恢复本标签页的草稿"
        : ""),
);
const cancelsReminder = computed(
  () =>
    original.value.reminder !== "none" &&
    form.value.reminder === "none" &&
    !["sent", "canceled"].includes(entry?.reminder?.state),
);
const choices = [
  ["date", "仅日期"],
  ["allDay", "全天"],
  ["timed", "时间段"],
];
const visibilityOptions = computed(() => [
  ...(ctx.canPrivate ? [{ value: "private", label: "仅自己" }] : []),
  ...(ws ? [{ value: ws.type, label: ws.name }] : []),
]);
const allowedScopes = [
  ["single", "仅本次"],
  ["future", "本次及以后"],
  ["series", "整个系列"],
];
const seriesText = computed(() =>
  scope.value === "future" ? "本次及以后" : scope.value === "series" ? "整个系列" : "仅本次",
);
function forget() {
  try {
    sessionStorage.removeItem(draftKey.value);
    sessionStorage.removeItem(ctx.pointer);
    if (ctx.legacy) sessionStorage.removeItem(ctx.legacy.key);
  } catch {}
}
function persist() {
  if (!dirty.value || stale.value || ctx.items) return;
  const workspaceId = form.value.visibility === "private" ? null : String(ws?.id);
  try {
    const next = editorDraftKey(ctx.account, { ...ctx, visibility: form.value.visibility });
    const data = {
      form: form.value,
      original: original.value,
      scope: scope.value,
      requestId: requestId.value,
      version: entry?.version,
      instanceVersion: entry?.instanceVersion,
    };
    sessionStorage.setItem(next, JSON.stringify(data));
    if (next !== draftKey.value) sessionStorage.removeItem(draftKey.value);
    draftKey.value = next;
    sessionStorage.setItem(
      ctx.pointer,
      JSON.stringify({
        date: ctx.date,
        visibility: form.value.visibility,
        workspaceId,
        itemId: entry?.itemId,
        occurrenceKey: entry?.occurrenceKey,
      }),
    );
  } catch {
    error.value = "当前无法暂存草稿，请在关闭前保存。";
  }
}
watch(
  form,
  () => {
    if (busy.value || stale.value) return;
    error.value = "";
    showTip.value = false;
    requestId.value = todoRequestId();
    if (dirty.value) persist();
    else forget();
  },
  { deep: true, flush: "sync" },
);
function kindChanged(kind) {
  form.value.kind = kind;
  if (kind === "date" && form.value.reminder === "relative") form.value.reminder = "none";
  if (kind === "allDay" && form.value.minutesBefore % 1440) form.value.minutesBefore = 0;
}
function switchStep(value) {
  error.value = "";
  step.value = value;
  nextTick(() => {
    if (content.value) content.value.scrollTop = 0;
    const firstAction = dialog.value?.querySelector("footer > button:not(:disabled)");
    const next = value === "form" ? titleField.value : firstAction;
    next?.focus({ preventScroll: true });
  });
}
function close() {
  if (busy.value) return;
  if (step.value === "confirm") {
    switchStep(preview.value.action === "delete" ? "delete" : "form");
    return;
  }
  if (step.value === "discard" || (step.value === "delete" && !ctx.remove)) {
    switchStep("form");
    return;
  }
  if (step.value === "form" && dirty.value) {
    switchStep("discard");
    return;
  }
  emit("close");
}
function discard() {
  forget();
  emit("close");
}
async function selectScope(next) {
  if (scope.value === next) return;
  if (dirty.value) {
    error.value = "请先保存或还原当前改动，再切换重复范围。";
    return;
  }
  busy.value = true;
  try {
    let nextForm = initialForm(ctx);
    if (next !== "single") {
      const result = await getAgendaEntry(
        props.token,
        entry.itemId,
        agendaTarget(ctx.view, entry),
        controller.signal,
      );
      if (result.version !== entry.version || result.entry.instanceVersion !== entry.instanceVersion)
        throw Object.assign(new Error("事项已更新，请重新打开"), { status: 409 });
      nextForm = initialForm({ entry: { ...result.fields, visibility: entry.visibility } });
      if (next === "future") shiftDate(nextForm, entry.originalDate);
    }
    scope.value = next;
    original.value = nextForm;
    form.value = { ...nextForm };
    error.value = "";
  } catch (e) {
    error.value = e.message || "读取系列失败，请重试";
    if (e.status === 409) stale.value = true;
  } finally {
    busy.value = false;
  }
}
async function submit(action = entry ? "update" : "create", policy) {
  if (busy.value || stale.value || step.value === "discard" || step.value === "list") return;
  if (
    step.value === "form" &&
    action !== "completion" &&
    (!form.value.title.trim() || (entry && !dirty.value))
  )
    return;
  error.value = "";
  busy.value = true;
  try {
    const confirming = step.value === "confirm";
    const body = confirming
      ? { ...preview.value.body, previewToken: preview.value.data.previewToken, conflictPolicy: policy }
      : {
          requestId: requestId.value,
          ...(entry
            ? agendaTarget(ctx.view, entry)
            : agendaAccess(ctx.view, form.value.visibility === "private" ? null : ws?.id)),
        };
    if (!confirming) {
      if (action === "completion") body.status = entry.status === "done" ? "open" : "done";
      else {
        if (action !== "delete") body.changes = formChanges(form.value, original.value, entry, scope.value);
        if (!entry) body.visibility = form.value.visibility;
        else body.scope = entry.repeat === "none" && form.value.repeat !== "none" ? "series" : scope.value;
      }
      if (multi.value && action !== "completion") {
        const data = await saveAgenda(
          props.token,
          action,
          entry.itemId,
          { ...body, preview: true },
          controller.signal,
        );
        preview.value = { action, body, data };
        switchStep("confirm");
        return;
      }
    }
    const result = await saveAgenda(props.token, action, entry?.itemId, body, controller.signal);
    if (controller.signal.aborted) return;
    forget();
    emit("saved", { action, entry, date: body.changes?.date ?? entry?.date ?? form.value.startDate, result });
  } catch (e) {
    if (controller.signal.aborted) return;
    if ([403, 404, 409].includes(e.status)) {
      stale.value = !!entry;
      emit("refresh");
      if (step.value === "confirm") switchStep("form");
    }
    error.value =
      e.status === 409 ? "内容或清单已变化，已保留输入。请核对最新版本。" : e.message || "保存失败，请重试";
  } finally {
    busy.value = false;
  }
}
async function reload() {
  busy.value = true;
  try {
    const latest = await getAgendaEntry(
      props.token,
      entry.itemId,
      agendaTarget(ctx.view, entry),
      controller.signal,
    );
    if (latest.entry.workspaceId !== entry.workspaceId) throw new Error("工作区已变化");
    forget();
    emit("choose", latest.entry);
  } catch (e) {
    error.value = e.message || "读取失败，请重试";
  } finally {
    busy.value = false;
  }
}
onMounted(() => {
  dialog.value.showModal();
  if (ctx.postpone && !recovered) shiftDate(form.value, ctx.postpone);
  if (ctx.legacy && !recovered?.stale) persist();
  if (!entry && !ctx.items) titleField.value?.focus({ preventScroll: true });
});
onBeforeUnmount(() => {
  controller.abort();
  dialog.value?.close();
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
});
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="ae"
      data-mobile-viewport
      :style="mobileViewport.style.value"
      :class="{ 'ae-compact': mobileViewport.compact.value }"
      aria-labelledby="ae-heading"
      @keydown.esc.stop.prevent="!$event.repeat && close()"
      @cancel.prevent="close"
      @click.self="close"
    >
      <form @submit.prevent="step === 'form' && submit()" :aria-busy="busy">
        <header>
          <div>
            <CalendarDays :size="19" />
            <h2 id="ae-heading">{{ heading }}</h2>
          </div>
          <button type="button" class="ae-close" aria-label="关闭事项窗口" :disabled="busy" @click="close">
            <X :size="19" />
          </button>
        </header>
        <div class="ae-body" ref="content" @focusin="revealFocusedField">
          <template v-if="step === 'list'">
            <button
              v-for="item in ctx.items"
              type="button"
              class="ae-list-row"
              :key="item.occurrenceKey"
              @click="emit('choose', item)"
            >
              <span>{{ item.title }}</span
              ><small
                >{{ item.date }} · {{ timeText(item) }} · {{ scopeText(item)
                }}{{ item.status === "done" ? " · 已完成" : "" }}</small
              >
            </button>
          </template>
          <template v-else-if="step === 'discard'">
            <p>尚未保存的修改会丢失。可以返回继续编辑。</p>
          </template>
          <template v-else-if="step === 'confirm'">
            <p class="ae-summary">{{ entry.title }}</p>
            <p>
              {{ preview.action === "delete" ? "删除" : "修改"
              }}{{ entry.repeat === "none" ? "本次并建立重复系列" : seriesText }}，从
              {{ preview.data.boundary }} 开始。
            </p>
            <p>
              已有 {{ preview.data.affected.length }} 条单次记录，其中
              {{ preview.data.affected.filter((r) => r.status === "done").length }} 条已完成。
            </p>
            <p v-if="preview.data.conflicts.length">
              有
              {{ preview.data.conflicts.length }} 次不再符合新规则。可以保留为独立事项，也可以取消这些日期。
            </p>
            <p v-if="preview.data.beforeReminder !== preview.data.afterReminder">
              提醒将改为 {{ preview.data.afterReminder?.replace("T", " ") || "不提醒" }}。
            </p>
          </template>
          <template v-else>
            <fieldset :disabled="busy || stale">
              <div class="ae-top" v-if="entry">
                <span
                  ><component :is="entry.visibility === 'shared' ? Users : LockKeyhole" :size="15" />{{
                    scopeText(entry)
                  }}</span
                >
                <button
                  v-if="canLocate && step === 'form'"
                  type="button"
                  class="ae-text"
                  :disabled="dirty"
                  @click="emit('locate', entry)"
                >
                  {{ ctx.view === "calendar" ? "在清单查看" : "在日历定位" }}<ArrowUpRight :size="15" />
                </button>
              </div>
              <div v-if="entry && entry.repeat !== 'none'" class="ae-scope">
                <span><Repeat2 :size="14" />{{ repeatLabels[entry.repeat] }} · 操作范围</span>
                <div class="ae-segments">
                  <button
                    v-for="[value, label] in allowedScopes"
                    :key="value"
                    type="button"
                    :aria-pressed="scope === value"
                    @click="selectScope(value)"
                  >
                    {{ label }}
                  </button>
                </div>
              </div>
              <template v-if="step === 'delete'">
                <p class="ae-summary">确定删除「{{ entry.title }}」吗？</p>
                <p>
                  {{
                    entry.repeat !== "none" ? "选择的范围为" + seriesText + "。" : ""
                  }}删除后，对应的提醒也将取消。
                </p>
              </template>
              <template v-else>
                <label class="ae-title"
                  >事项标题
                  <input
                    ref="titleField"
                    v-model="form.title"
                    @paste="!entry && emit('pasteTitle', $event)"
                    placeholder="输入事项名称"
                    maxlength="500"
                    required
                    autocomplete="off"
                  />
                </label>
                <label v-if="!entry"
                  >可见范围
                  <select v-model="form.visibility" :disabled="visibilityOptions.length < 2">
                    <option v-for="o in visibilityOptions" :key="o.value" :value="o.value">
                      {{ o.label }}
                    </option>
                  </select>
                </label>
                <div class="ae-segments" aria-label="时间类型" role="group">
                  <button
                    v-for="[value, label] in choices"
                    :key="value"
                    type="button"
                    :aria-pressed="form.kind === value"
                    @click="kindChanged(value)"
                  >
                    {{ label }}
                  </button>
                </div>
                <div class="ae-dates">
                  <label
                    >{{ form.kind === "date" ? "日期" : "开始日期"
                    }}<input
                      type="date"
                      :value="form.startDate"
                      required
                      @change="shiftDate(form, $event.target.value)"
                  /></label>
                  <label v-if="form.kind === 'timed'"
                    >开始时间<input v-model="form.startTime" type="time" required
                  /></label>
                  <label v-if="form.kind !== 'date'"
                    >结束日期<input type="date" v-model="form.endDate" required
                  /></label>
                  <label v-if="form.kind === 'timed'"
                    >结束时间<input type="time" v-model="form.endTime" required
                  /></label>
                </div>
                <button class="ae-more" type="button" :aria-expanded="extra" @click="extra = !extra">
                  <Clock3 :size="16" />{{ cancelsReminder ? "保存后将取消原提醒" : "提醒、重复与更多"
                  }}<component :is="extra ? ChevronUp : ChevronDown" :size="16" />
                </button>
                <template v-if="extra">
                  <div class="ae-pair">
                    <label
                      >提醒<select v-model="form.reminder">
                        <option value="none">不提醒</option>
                        <option v-if="form.kind !== 'date'" value="relative">按开始时间</option>
                        <option value="absolute">指定时间</option>
                      </select></label
                    >
                    <label v-if="form.reminder === 'relative'"
                      >提醒时间<select v-model.number="form.minutesBefore">
                        <option v-for="n in ruleOptions" :key="n" :value="n">
                          {{ reminderLabel(n, form.kind === "allDay") }}
                        </option>
                      </select></label
                    >
                    <label v-else-if="form.reminder === 'absolute'" class="ae-wide"
                      >指定时间（北京时间）<input type="datetime-local" v-model="form.at" required
                    /></label>
                    <label v-if="!locked"
                      >重复<select v-model="form.repeat">
                        <option v-for="(label, key) in repeatLabels" :key="key" :value="key">
                          {{ label }}
                        </option>
                      </select></label
                    >
                    <label v-if="!locked && form.repeat !== 'none'"
                      >重复截止日<input type="date" v-model="form.until" :min="form.startDate"
                    /></label>
                    <label
                      >象限<select v-model="selectedQuadrant">
                        <option
                          v-for="[id, name] in [
                            [2, '重要且紧急'],
                            [4, '重要不紧急'],
                            [1, '紧急不重要'],
                            [3, '不重要不紧急'],
                          ]"
                          :key="id"
                          :value="id"
                        >
                          {{ name }}
                        </option>
                      </select></label
                    >
                  </div>
                  <label>地点<input v-model="form.location" maxlength="200" placeholder="选填" /></label>
                  <label
                    >备注<textarea
                      v-model="form.notes"
                      rows="3"
                      maxlength="4000"
                      placeholder="选填"
                    ></textarea>
                  </label>
                </template>
              </template>
            </fieldset>
          </template>
        </div>
        <footer v-if="step !== 'list'">
          <div
            class="ae-feedback"
            v-if="info && step !== 'discard'"
            role="status"
            :class="{ error: error || stale }"
          >
            <span>{{ info }}</span>
            <button v-if="stale && entry" type="button" @click="reload" :disabled="busy">
              放弃草稿并载入
            </button>
            <button
              v-else
              type="button"
              @click="
                error = '';
                showTip = false;
              "
              aria-label="关闭提示"
            >
              <X :size="15" />
            </button>
          </div>
          <template v-if="step === 'form'">
            <button
              v-if="entry"
              type="button"
              aria-label="删除事项"
              class="ae-destructive ae-icon"
              :disabled="busy || dirty"
              @click="switchStep('delete')"
            >
              <Trash2 :size="18" />
            </button>
            <button
              v-if="entry"
              class="ae-btn"
              type="button"
              :disabled="busy || dirty || stale"
              @click="submit('completion')"
            >
              {{ entry.status === "done" ? "撤销完成" : "标记完成" }}
            </button>
            <button v-else type="button" class="ae-btn" :disabled="busy" @click="close">取消</button>
            <button
              class="ae-btn primary"
              type="submit"
              :disabled="busy || stale || !form.title.trim() || (!!entry && !dirty)"
            >
              <Check :size="16" />{{ busy ? "保存中" : "保存" }}
            </button>
          </template>
          <template v-else>
            <button type="button" class="ae-btn" @click="close" :disabled="busy">
              {{ step === "discard" ? "继续编辑" : "返回" }}
            </button>
            <button v-if="step === 'discard'" type="button" class="ae-btn ae-danger" @click="discard">
              放弃修改
            </button>
            <button
              v-else-if="step === 'delete'"
              type="button"
              class="ae-btn ae-danger"
              @click="submit('delete')"
              :disabled="busy || stale"
            >
              {{ multi ? "预览删除" : "确认删除" }}
            </button>
            <template v-else-if="preview.data.conflicts.length">
              <button
                type="button"
                class="ae-btn ae-danger"
                @click="submit(preview.action, 'cancel')"
                :disabled="busy || stale"
              >
                取消例外
              </button>
              <button
                type="button"
                class="ae-btn primary"
                @click="submit(preview.action, 'keep')"
                :disabled="busy || stale"
              >
                保留例外
              </button>
            </template>
            <button
              v-else
              type="button"
              class="ae-btn"
              :class="preview.action === 'delete' ? 'ae-danger' : 'primary'"
              :disabled="busy || stale"
              @click="submit(preview.action)"
            >
              {{ preview.action === "delete" ? "确认删除" : "确认修改" }}
            </button>
          </template>
        </footer>
      </form>
    </dialog>
  </Teleport>
</template>
