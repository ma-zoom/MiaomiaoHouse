<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { CalendarCheck2, ChevronRight, Pencil, Trash2, X } from "@lucide/vue";
import { deleteHolidayOverride, saveHolidayOverride } from "../../api/client.js";
import { yearStats } from "../../utils/calendarWorkdays.js";
import { annualGroups, annualNotices } from "../../utils/calendarHolidays.js";
import { dateName, isDateKey } from "../../utils/calendarDates.js";
import { useMobileVisualViewport } from "../../utils/useMobileVisualViewport.js";

const props = defineProps({
  date: { type: String, required: true },
  rules: Map,
  state: String,
  canManage: Boolean,
  token: String,
});
const emit = defineEmits(["changed", "retry", "select", "close"]);
const viewport = useMobileVisualViewport();
const dialog = ref(null),
  confirm = ref(null),
  panel = ref(null);
const year = computed(() => props.date.slice(0, 4));
const totals = computed(() => yearStats(year.value, props.rules));
const holidays = computed(() => annualGroups(year.value));
const overrides = computed(() =>
  [...(props.rules?.values() ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
);
const section = ref("annual");
const editing = ref(false);
const form = ref(storedForm(props.date));
const busy = ref(false);
const removing = ref(null);
const error = ref("");
const message = ref("");
const canEdit = computed(() => props.canManage && props.state === "ready" && !busy.value);
const unchanged = computed(() => {
  const saved = props.rules?.get(form.value.date);
  return saved && saved.type === form.value.type && saved.name === form.value.name.trim();
});
// 首次打开时排班可能还在读取，重试后保留已填写的内容。
watch(
  () => props.state,
  (state, previous) => {
    if (state === "ready" && previous !== "ready" && !editing.value && !form.value.name && !message.value) {
      form.value = storedForm(form.value.date);
    }
  },
);
const focusedBefore = document.activeElement;
onMounted(() => dialog.value.showModal());
onBeforeUnmount(() => {
  confirm.value?.close();
  dialog.value?.close();
  if (focusedBefore?.isConnected) focusedBefore.focus({ preventScroll: true });
});

watch(
  viewport.style,
  () => {
    const field = document.activeElement;
    if (!viewport.active.value || !panel.value?.contains(field) || !field.matches("input, select")) return;
    const frame = panel.value.getBoundingClientRect();
    const box = field.getBoundingClientRect();
    if (box.bottom > frame.bottom) panel.value.scrollTop += box.bottom - frame.bottom + 4;
    else if (box.top < frame.top) panel.value.scrollTop += box.top - frame.top - 4;
  },
  { flush: "post" },
);

function blank(date = props.date) {
  return { date, name: "", type: "holiday" };
}
function storedForm(date) {
  const item = props.rules?.get(date);
  return item ? { date, type: item.type, name: item.name } : blank(date);
}
function loadSelectedRule() {
  if (props.rules?.has(form.value.date)) form.value = storedForm(form.value.date);
}
function close() {
  if (!busy.value) emit("close");
}
function switchSection(next) {
  section.value = next;
  message.value = error.value = "";
  nextTick(() => {
    panel.value.scrollTop = 0;
  });
}
function edit(item) {
  switchSection("company");
  editing.value = !!item;
  form.value = storedForm(item?.date ?? props.date);
}
function prefill(holiday) {
  const existing = props.rules?.get(holiday.firstDate);
  edit(existing);
  if (!existing) form.value = { ...blank(holiday.firstDate), name: holiday.fullName + "调休" };
}
function askRemove(item) {
  removing.value = item;
  message.value = error.value = "";
  confirm.value.showModal();
}
async function submit(deleting = false) {
  if (!canEdit.value || (!deleting && unchanged.value)) return;
  const { date, type, name } = deleting ? removing.value : form.value;
  if (!isDateKey(date)) {
    error.value = "请选择有效日期";
    return;
  }
  busy.value = true;
  error.value = message.value = "";
  try {
    if (deleting) {
      await deleteHolidayOverride(props.token, date);
      emit("changed", date, null);
      if (form.value.date === date) {
        form.value = blank(date);
        editing.value = false;
      }
      message.value = dateName(date) + " 已恢复默认安排";
    } else {
      const result = await saveHolidayOverride(props.token, {
        date,
        type,
        name: name.trim() || (type === "holiday" ? "公司放假" : "调休上班"),
      });
      if (result?.item?.date !== date) throw new Error("保存结果异常，请重新加载");
      emit("changed", date, result.item);
      form.value = { date, type: result.item.type, name: result.item.name };
      editing.value = false;
      message.value = dateName(date) + " 已保存";
    }
  } catch (reason) {
    error.value = reason.message || "操作失败，请重试";
  } finally {
    busy.value = false;
    if (deleting) confirm.value.close();
  }
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="ch-sheet"
      data-mobile-viewport
      :style="viewport.style.value"
      aria-labelledby="holiday-settings-title"
      @cancel.prevent="close"
      @click.self="close"
    >
      <div class="ch-layout">
        <header>
          <h2 id="holiday-settings-title">
            <CalendarCheck2 :size="20" />{{ canManage ? "假期安排与管理设置" : "假期安排" }}
          </h2>
          <button type="button" class="ch-icon" aria-label="关闭假期设置" :disabled="busy" @click="close">
            <X :size="19" />
          </button>
        </header>
        <nav aria-label="假期类型">
          <button
            type="button"
            :aria-pressed="section === 'annual'"
            :disabled="busy"
            @click="switchSection('annual')"
          >
            法定节假日
          </button>
          <button type="button" :aria-pressed="section === 'stats'" :disabled="busy" @click="switchSection('stats')">
            班休统计
          </button>
          <button
            type="button"
            :aria-pressed="section === 'company'"
            :disabled="busy"
            @click="switchSection('company')"
          >
            公司调休与排班
          </button>
        </nav>
        <div ref="panel" class="ch-body">
          <template v-if="section === 'annual'">
            <div class="ch-heading">
              <strong>{{ year }} 年放假安排</strong>
              <a
                v-if="annualNotices[year]"
                :href="annualNotices[year].url"
                target="_blank"
                rel="noopener noreferrer"
                >查看年度通知 ↗</a
              >
            </div>
            <p v-if="!holidays.length" class="ch-empty">暂无 {{ year }} 年的法定放假安排</p>
            <article
              v-for="holiday in holidays"
              :key="holiday.firstDate"
              :class="{ current: holiday.month === Number(date.slice(5, 7)) }"
            >
              <div class="ch-details">
                <strong
                  >{{ holiday.fullName }} <small>放假 {{ holiday.daysCount }} 天</small></strong
                >
                <span>{{ holiday.rangeText }}</span>
                <small v-if="holiday.lunarLabel">农历{{ holiday.lunarLabel }}</small>
                <small>{{ holiday.desc }}</small>
              </div>
              <div class="ch-actions">
                <button type="button" @click="emit('select', holiday.firstDate)">
                  日历查看<ChevronRight :size="14" />
                </button>
                <button v-if="canManage" type="button" :disabled="!canEdit" @click="prefill(holiday)">
                  自定义调休
                </button>
              </div>
            </article>
          </template>
          <section v-else-if="section === 'stats'" class="ch-stats">
            <h3>{{ year }} 年 · {{ totals.estimated || state !== 'ready' ? "预计" : "" }}工作 {{ totals.work }} 天，休息 {{ totals.rest }} 天</h3>
            <p>最长连续上班 {{ totals.longestWork }} 天 · 最长连休 {{ totals.longestRest }} 天</p>
            <p v-if="totals.estimated || state !== 'ready'">排班不完整，按已知安排及周末估算</p>
            <p>公司排班优先，补班计入工作日。点击月份查看。</p>
            <table>
              <thead><tr><th>月份</th><th>工作</th><th>休息</th><th>补班日期</th></tr></thead>
              <tbody>
                <tr v-for="(row, i) in totals.months" :key="row.month">
                  <td><button type="button" @click="emit('select',row.month + '-01')">{{ i+1 }} 月</button></td>
                  <td>{{ row.work }} 天</td><td>{{ row.rest }} 天</td>
                  <td>{{ row.shifts.map(d => Number(d.slice(8)) + '日').join("、") || "—" }}</td>
                </tr>
              </tbody>
            </table>
          </section>
          <template v-else>
            <form v-if="canManage" class="ch-form" @input="message = error = ''" @submit.prevent="submit()">
              <strong>{{ editing ? "编辑排班" : "新增放假或调休" }}</strong>
              <label
                >日期<input
                  v-model="form.date"
                  @change="loadSelectedRule"
                  type="date"
                  required
                  min="1000-01-01"
                  max="9999-12-31"
                  :disabled="editing || !canEdit"
              /></label>
              <label
                >类型<select v-model="form.type" :disabled="!canEdit">
                  <option value="holiday">放假</option>
                  <option value="workday">调休上班</option>
                </select></label
              >
              <label class="ch-name"
                >名称<input
                  v-model="form.name"
                  type="text"
                  maxlength="64"
                  :disabled="!canEdit"
                  :placeholder="form.type === 'holiday' ? '公司放假' : '调休上班'"
              /></label>
              <div class="ch-actions">
                <button v-if="editing" type="button" :disabled="busy" @click="edit(null)">取消编辑</button>
                <button class="ch-primary" type="submit" :disabled="!canEdit || unchanged">
                  {{ editing || rules?.has(form.date) ? "更新配置" : "保存配置" }}
                </button>
              </div>
            </form>
            <div class="ch-heading">
              <strong>公司排班 · {{ overrides.length }} 条</strong>
              <button type="button" :disabled="busy || state === 'pending'" @click="emit('retry')">
                {{ state === "error" ? "重试" : "刷新" }}
              </button>
            </div>
            <p v-if="!overrides.length && state === 'ready'" class="ch-empty">
              暂无自定义排班，按法定安排执行
            </p>
            <article v-for="item in overrides" :key="item.date">
              <button type="button" class="ch-details" :disabled="busy" @click="emit('select', item.date)">
                <strong>{{ item.name }}</strong>
                <small>{{ item.date }} · {{ item.type === "holiday" ? "放假" : "调休上班" }}</small>
              </button>
              <div v-if="canManage" class="ch-actions">
                <button
                  type="button"
                  class="ch-icon"
                  :aria-label="'编辑 ' + item.date"
                  :disabled="!canEdit"
                  @click="edit(item)"
                >
                  <Pencil :size="16" />
                </button>
                <button
                  type="button"
                  class="ch-icon ch-remove"
                  :aria-label="'删除 ' + item.date"
                  :disabled="!canEdit"
                  @click="askRemove(item)"
                >
                  <Trash2 :size="16" />
                </button>
              </div>
            </article>
          </template>
        </div>
        <footer role="status" :class="{ failed: error || state === 'error' }">
          {{
            busy
              ? "正在保存…"
              : error ||
                (state === "error"
                  ? "公司排班未能加载，请在公司排班中重试"
                  : state === "pending"
                    ? "正在读取排班…"
                    : message || "公司排班优先于法定安排")
          }}
        </footer>
      </div>
    </dialog>
    <dialog
      ref="confirm"
      class="ch-confirm"
      aria-labelledby="ch-delete-title"
      @cancel="busy && $event.preventDefault()"
    >
      <h2 id="ch-delete-title">删除排班</h2>
      <p>删除 {{ removing?.date }} 的「{{ removing?.name }}」后，将恢复当天的默认安排。</p>
      <div class="ch-actions">
        <button type="button" :disabled="busy" @click="confirm.close()">取消</button>
        <button type="button" class="ch-remove" :disabled="!canEdit" @click="submit(true)">确认删除</button>
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped>
dialog {
  --base: #fff;
  --text: #182b43;
  --muted: #516780;
  --line: #dce4ef;
  --soft: #f2f6fb;
  --accent: #255fcc;
  --danger: #b42330;
  position: fixed;
  inset: 0;
  padding: 0;
  border: 0;
  margin: auto;
  border-radius: 20px;
  background: var(--base);
  color: var(--text);
  box-shadow: 0 18px 65px #0e1e3840;
  font: inherit;
  font-size: 14px;
  line-height: 1.45;
  overscroll-behavior: contain;
}
:global(html.dark .ch-sheet),
:global(html.dark .ch-confirm) {
  color-scheme: dark;
  --base: #162238;
  --text: #f1f5fc;
  --muted: #bccde4;
  --line: #354764;
  --soft: #101b2e;
  --accent: #95bfff;
  --danger: #ffa29f;
}
dialog::backdrop {
  background: #0a172d66;
}
.ch-sheet {
  --visible: var(--mobile-visible-height, 100dvh);
  --offset: var(--mobile-visible-top, 0px);
  --gutter: 20px;
  inset: var(--offset) 0 max(0px, 100% - var(--visible) - var(--offset));
  width: min(610px, 100vw - 24px);
  max-width: 100%;
  height: min(648px, var(--visible) - 32px);
  max-height: none;
  overflow: hidden;
}
.ch-layout {
  height: 100%;
  display: flex;
  flex-direction: column;
}
header,
h2,
nav,
.ch-actions,
.ch-heading,
article,
button {
  display: flex;
  align-items: center;
  gap: 8px;
}
h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
}
h2 svg {
  color: var(--accent);
}
header,
nav,
footer {
  flex: none;
}
header,
.ch-heading,
article {
  justify-content: space-between;
}
header {
  padding: 10px var(--gutter);
}
button,
a {
  color: var(--accent);
  font: inherit;
  cursor: pointer;
  text-decoration: none;
}
button {
  min-height: 40px;
  min-width: 0;
  justify-content: center;
  padding: 0 10px;
  border: none;
  border-radius: 10px;
  background: none;
  font-weight: 550;
}
button:not(:disabled):hover {
  background: var(--soft);
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
button:focus-visible,
input:focus-visible,
select:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.ch-icon {
  min-width: 40px;
  padding: 0;
  color: var(--muted);
}
nav {
  margin: 0 var(--gutter) 6px;
  background: var(--soft);
  border-radius: 12px;
  padding: 4px;
  gap: 4px;
}
nav button {
  flex: 1;
  color: var(--muted);
  font-weight: 600;
  white-space: nowrap;
  padding: 0;
}
nav button[aria-pressed="true"] {
  background: var(--base);
  color: var(--accent);
  box-shadow: 0 1px 4px #0f172a18;
}
.ch-body {
  min-height: 0;
  flex: 1;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  padding: 8px var(--gutter) 16px;
}
.ch-heading {
  min-height: 44px;
}
.ch-heading a,
.ch-details small {
  font-size: 13px;
}
.ch-empty {
  padding: 28px 0;
  text-align: center;
  color: var(--muted);
}
article {
  padding: 14px 0;
  border-top: 1px solid var(--line);
  flex-wrap: wrap;
}
article.current strong {
  color: var(--accent);
}
.ch-details {
  flex: 1 1 186px;
  min-width: 0;
  display: grid;
  gap: 3px;
  color: var(--text);
  overflow-wrap: anywhere;
  justify-content: start;
  text-align: left;
  padding: 0;
}
.ch-details strong {
  font-size: 15px;
}
.ch-details small {
  color: var(--muted);
  font-weight: 400;
}
.ch-details strong small {
  margin-left: 6px;
}
.ch-actions {
  margin-left: auto;
  gap: 4px;
  justify-content: flex-end;
}
.ch-form {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 12px;
  padding: 16px;
  border-radius: 14px;
  background: var(--soft);
  margin: 4px 0 10px;
}
.ch-form strong,
.ch-name,
.ch-form .ch-actions {
  grid-column: 1/-1;
}
label {
  display: grid;
  gap: 4px;
  min-width: 0;
  color: var(--muted);
  font-size: 13px;
}
input,
select {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  height: 42px;
  border: 1px solid var(--line);
  border-radius: 9px;
  font: inherit;
  font-size: 15px;
  color: var(--text);
  background: var(--base);
  padding: 0 8px;
}
button.ch-primary,
button.ch-primary:not(:disabled):hover {
  background: #255ad0;
  color: white;
  padding: 0 16px;
}
.ch-remove,
footer.failed {
  color: var(--danger);
}
footer {
  height: 40px;
  box-sizing: border-box;
  overflow: auto;
  border-top: 1px solid var(--line);
  padding: 9px var(--gutter);
  font-size: 13px;
  color: var(--muted);
  overflow-wrap: anywhere;
}
.ch-confirm {
  width: min(360px, 100vw - 32px);
  padding: 20px;
  box-sizing: border-box;
  overflow-wrap: anywhere;
}
.ch-confirm p {
  margin: 14px 0;
  color: var(--muted);
}
@media (max-width: 650px), (pointer: coarse) and (max-height: 500px) {
  .ch-sheet {
    --gutter: max(14px, env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px));
    width: 100%;
    height: min(720px, var(--visible) - max(8px, env(safe-area-inset-top, 0px) - var(--offset)));
    margin: auto auto 0;
    border-radius: 18px 18px 0 0;
  }
  .ch-body {
    scrollbar-gutter: auto;
  }
  header {
    padding-block: 4px;
  }
  h2 {
    font-size: 16px;
  }
  button {
    min-height: 44px;
  }
  .ch-icon {
    min-width: 44px;
  }
  .ch-form {
    padding: 12px;
    gap: 10px;
  }
  input,
  select {
    font-size: 16px;
    height: 44px;
  }
  footer {
    margin-bottom: max(0px, env(safe-area-inset-bottom, 0px) - (100dvh - var(--visible) - var(--offset)));
  }
}
@media (max-width: 370px) {
  .ch-form {
    grid-template-columns: minmax(0, 1fr);
  }
}
.ch-stats h3 { font-size:16px; font-weight:650; margin:8px 0 }
.ch-stats p { color:var(--muted); font-size:13px; margin:5px 0 }
.ch-stats table { width:100%; margin-top:12px; font-size:14px; text-align:center; border-collapse:collapse }
.ch-stats th { background:var(--soft); padding:8px 2px }
.ch-stats td { border-bottom:1px solid var(--line); padding:2px; min-width:50px }
.ch-stats td button { color:var(--accent); margin:auto; min-height:40px; padding-inline:5px }
@media(max-width:420px) { .ch-sheet nav { gap:0 } .ch-sheet nav button { font-size:12px; padding-inline:3px } }
</style>
