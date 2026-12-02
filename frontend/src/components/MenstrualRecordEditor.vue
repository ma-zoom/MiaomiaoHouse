<script setup>
import { computed, onBeforeUnmount, reactive, ref, useId } from "vue";
import MenstrualDialog from "./MenstrualDialog.vue";
import { menstrualRequest } from "../api/client.js";
import { dateParts, FLOW_OPTIONS, PAIN_OPTIONS, SYMPTOM_OPTIONS, MOOD_OPTIONS } from "../utils/menstrualDate.js";

const props = defineProps({ kind: String, initial: { type: Object, default: () => ({}) }, settings: Object, today: String, sessionToken: String, concealed: Boolean });
const emit = defineEmits(["close", "saved"]);
const formId = useId();
const busy = ref(false);
const uncertain = ref(false);
const failure = ref("");
const fieldErrors = reactive({});
const conflict = ref(null);
let active = true;
const requestId = globalThis.crypto?.randomUUID?.() || `record-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const dataGeneration = props.settings.dataGeneration;
function values(item) {
  if (props.kind === "settings") return { predictionEnabled: !!item.predictionEnabled, predictionPaused: !!item.predictionPaused,
    manualCycleDays: item.manualCycleDays ?? "", timeZone: item.timeZone || "Asia/Shanghai", predictionHistoryFrom: item.predictionHistoryFrom || "", version: item.version || 0 };
  if (props.kind === "daily") return { date: item.date || props.today, flow: item.flow ?? "", pain: item.pain ?? "", symptoms: [...(item.symptoms || [])], moods: [...(item.moods || [])], note: item.note || "", version: item.version || 0 };
  return { startDate: item.startDate || props.today, endDate: item.endDate || "", endState: item.endState || "unknown", excludeNextInterval: !!item.excludeNextInterval, version: item.version || 0 };
}
const form = reactive(values(props.initial));
let original = JSON.stringify(form);
const dirty = computed(() => JSON.stringify(form) !== original);
const title = computed(() => props.kind === "settings" ? "记录设置" : props.kind === "daily" ? `${form.date} · 每日感受` : props.initial.id ? "编辑开始记录" : "记录她的开始日期");
const resumeFresh = ref(true);
const isResuming = computed(() => props.kind === "settings" && props.initial.predictionPaused && !form.predictionPaused);
function canLeave() {
  if (busy.value) return false;
  return !(dirty.value || uncertain.value) || window.confirm(uncertain.value ? "保存结果尚未确认。确定离开并稍后核对记录吗？" : "内容尚未保存，确定放弃本次修改吗？");
}
function close() { if (canLeave()) emit("close"); }
function toggle(key, value) { form[key] = form[key].includes(value) ? form[key].filter((v) => v !== value) : [...form[key], value]; }
function validate() {
  for (const key of Object.keys(fieldErrors)) delete fieldErrors[key];
  if (props.kind === "period") {
    if (!dateParts(form.startDate) || form.startDate > props.today) fieldErrors.startDate = "请选择今天或更早的有效日期。";
    if (form.endState === "confirmed" && (!dateParts(form.endDate) || form.endDate < form.startDate || form.endDate > props.today)) fieldErrors.endDate = "结束日期应在开始日期至今天之间。";
  } else if (props.kind === "daily" && [...form.note].length > 1000) fieldErrors.note = "备注最多 1000 字。";
  if (props.kind === "settings" && form.manualCycleDays !== "" && (!Number.isInteger(Number(form.manualCycleDays)) || Number(form.manualCycleDays) < 1 || Number(form.manualCycleDays) > 365)) fieldErrors.manualCycleDays = "请填写 1～365 的整数，或留空。";
  return Object.keys(fieldErrors).length === 0;
}
function payload() {
  const base = { dataGeneration };
  if (props.kind === "settings") return { ...base, version: form.version, predictionEnabled: form.predictionEnabled, predictionPaused: form.predictionPaused,
    timeZone: form.timeZone, manualCycleDays: form.manualCycleDays === "" ? null : Number(form.manualCycleDays),
    predictionHistoryFrom: isResuming.value && resumeFresh.value ? props.today : form.predictionHistoryFrom || null };
  if (props.kind === "daily") return { ...base, version: form.version, flow: form.flow || null, pain: form.pain || null, symptoms: [...form.symptoms], moods: [...form.moods], note: form.note };
  return { ...base, startDate: form.startDate, endDate: form.endState === "confirmed" ? form.endDate : null, endState: form.endState,
    excludeNextInterval: form.excludeNextInterval, ...(props.initial.id ? { version: form.version } : { clientRequestId: requestId }) };
}
let submittedBody = null;
const endpoint = () => props.kind === "settings" ? "/settings" : props.kind === "daily" ? `/daily-logs/${form.date}` : props.initial.id ? `/periods/${props.initial.id}` : "/periods";
async function loadConflict() {
  try {
    const result = await menstrualRequest(props.sessionToken, endpoint());
    if (!active) return;
    conflict.value = props.kind === "daily" ? result.item : result;
    if (!conflict.value) failure.value = "此记录已被删除。当前输入保留，请关闭后刷新再决定是否新建。";
  } catch { /* Keep original input and the explicit conflict notice. */ }
}
async function save() {
  if (busy.value || conflict.value) return;
  if (!validate()) { failure.value = "请先修正标出的字段。"; return; }
  busy.value = true; failure.value = "";
  if (!uncertain.value) submittedBody = payload();
  try {
    const result = await menstrualRequest(props.sessionToken, endpoint(), { method: props.kind === "period" ? props.initial.id ? "PATCH" : "POST" : "PUT", body: submittedBody });
    if (active) emit("saved", result);
  } catch (error) {
    if (!active) return;
    failure.value = error.status === 0 ? "保存结果待确认，输入已保留。请点击重试确认，避免重复记录。" : error.message;
    uncertain.value = error.status === 0;
    if (error.data?.field) fieldErrors[error.data.field] = error.message;
    if (error.data?.code === "version_conflict") await loadConflict();
  } finally { if (active) busy.value = false; }
}
function resolveConflict(useServer) {
  if (useServer) Object.assign(form, values(conflict.value));
  else form.version = conflict.value.version;
  conflict.value = null; uncertain.value = false; submittedBody = null; failure.value = "请核对内容后重新保存。";
}
function beforeUnload(event) { if (dirty.value || busy.value || uncertain.value) { event.preventDefault(); event.returnValue = ""; } }
window.addEventListener("beforeunload", beforeUnload);
onBeforeUnmount(() => { active = false; window.removeEventListener("beforeunload", beforeUnload); });
defineExpose({ canLeave });
</script>

<template>
  <MenstrualDialog :title="title" :busy="busy" :concealed="concealed" :compact="kind === 'period'" @close="close">
    <form :id="formId" class="mc-form" @submit.prevent="save">
      <p v-if="failure" class="mc-error-box" role="alert">{{ failure }}</p>
      <section v-if="conflict" class="mc-error-box">
        <strong>另一设备保存的最新内容</strong>
        <template v-if="kind === 'period'"><p>{{ conflict.startDate }} ～ {{ conflict.endDate || (conflict.endState === 'ongoing' ? '尚未结束' : '结束日不详') }}</p><p>{{ conflict.excludeNextInterval ? '不参与下次间隔估算' : '参与间隔估算' }}</p></template>
        <template v-else-if="kind === 'daily'"><p>经量：{{ FLOW_OPTIONS.find(([key]) => key === (conflict.flow || ''))?.[1] }} · 疼痛：{{ PAIN_OPTIONS.find(([key]) => key === (conflict.pain || ''))?.[1] }}</p><p>{{ [...SYMPTOM_OPTIONS, ...MOOD_OPTIONS].filter(([key]) => [...conflict.symptoms, ...conflict.moods].includes(key)).map(([, label]) => label).join('、') || '未填感受标签' }}</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">{{ conflict.note || '无备注' }}</p></template>
        <template v-else><p>{{ conflict.timeZone }} · {{ conflict.predictionEnabled ? '估算已开启' : '估算未开启' }} · {{ conflict.predictionPaused ? '暂停中' : '未暂停' }}</p><p>参考周期：{{ conflict.manualCycleDays || '未填' }}；样本起始：{{ conflict.predictionHistoryFrom || '全部历史' }}</p></template>
        <div class="mc-choice-list"><button type="button" @click="resolveConflict(true)">采用最新内容</button><button type="button" @click="resolveConflict(false)">保留我的输入，继续核对</button></div>
      </section>
      <fieldset class="mc-form" :disabled="busy || uncertain || !!conflict">
        <template v-if="kind === 'period'">
          <label>开始日期<input v-model="form.startDate" type="date" min="1900-01-01" :max="today" required :aria-invalid="!!fieldErrors.startDate" :aria-describedby="fieldErrors.startDate ? `${formId}-start-error` : undefined" /><span v-if="fieldErrors.startDate" :id="`${formId}-start-error`" class="mc-field-error">{{ fieldErrors.startDate }}</span></label>
          <p class="mc-help">记下开始日期，即可查看下次预计时间。</p>
          <details class="mc-optional" :open="form.endState !== 'unknown' || form.excludeNextInterval"><summary>补充结束日期等信息（选填）</summary>
          <label>结束状态<select v-model="form.endState"><option value="ongoing">尚未结束</option><option value="confirmed">已确认结束日期</option><option value="unknown">仅记录开始（无需填写结束）</option></select><span v-if="fieldErrors.endState" class="mc-field-error">{{ fieldErrors.endState }}</span></label>
          <label v-if="form.endState === 'confirmed'">结束日期<input v-model="form.endDate" type="date" :min="form.startDate || '1900-01-01'" :max="today" required :aria-invalid="!!fieldErrors.endDate" :aria-describedby="fieldErrors.endDate ? `${formId}-end-error` : undefined" /><span v-if="fieldErrors.endDate" :id="`${formId}-end-error`" class="mc-field-error">{{ fieldErrors.endDate }}</span></label>
          <p class="mc-help">不知道结束日期也可以保存，不影响下次开始预测。</p>
          <label class="mc-check"><input v-model="form.excludeNextInterval" type="checkbox" />本次到下次开始的间隔不参与估算</label><small>有漏记或不希望参考这次间隔时勾选，原始记录仍会保留。</small>
          </details>
        </template>
        <template v-else-if="kind === 'daily'">
          <fieldset><legend>经量 <small>选填 · 主观感受</small></legend><div class="mc-choice-list"><button v-for="[value,label] in FLOW_OPTIONS" :key="value" type="button" :aria-pressed="form.flow === value" @click="form.flow = value">{{ label }}</button></div></fieldset>
          <fieldset><legend>疼痛程度 <small>选填</small></legend><div class="mc-choice-list"><button v-for="[value,label] in PAIN_OPTIONS" :key="value" type="button" :aria-pressed="form.pain === value" @click="form.pain = value">{{ label }}</button></div></fieldset>
          <fieldset><legend>身体感受 <small>可多选</small></legend><div class="mc-choice-list"><button v-for="[value,label] in SYMPTOM_OPTIONS" :key="value" type="button" :aria-pressed="form.symptoms.includes(value)" @click="toggle('symptoms',value)">{{ label }}</button></div></fieldset>
          <fieldset><legend>心情 <small>可多选</small></legend><div class="mc-choice-list"><button v-for="[value,label] in MOOD_OPTIONS" :key="value" type="button" :aria-pressed="form.moods.includes(value)" @click="toggle('moods',value)">{{ label }}</button></div></fieldset>
          <label>备注<textarea v-model="form.note" rows="4" maxlength="1000" placeholder="记录今天的感受，也可以留空" :aria-invalid="!!fieldErrors.note" /><small>{{ [...form.note].length }}/1000 · 不填写不代表没有症状</small><span v-if="fieldErrors.note" class="mc-field-error">{{ fieldErrors.note }}</span></label>
        </template>
        <template v-else>
          <label class="mc-check"><input v-model="form.predictionEnabled" type="checkbox" />开启周期估算</label>
          <p class="mc-help">以最近最多 6 个已记录间隔的中位数作参考，不用于避孕或诊断。</p>
          <p class="mc-help">没有已确认结束的有效记录时，经期持续天数默认按 7 天估算；不需要补填实际结束日期。</p>
          <label v-if="form.predictionEnabled" class="mc-check"><input v-model="form.predictionPaused" type="checkbox" />暂停估算（无需填写原因）</label>
          <label v-if="isResuming" class="mc-check"><input v-model="resumeFresh" type="checkbox" />恢复后从今天起重新积累样本</label>
          <label>参考周期天数（可留空）<input v-model="form.manualCycleDays" type="number" inputmode="numeric" min="1" max="365" step="1" placeholder="留空默认 28 天" /><span v-if="fieldErrors.manualCycleDays" class="mc-field-error">{{ fieldErrors.manualCycleDays }}</span><small>指两次开始之间的间隔，不是经期持续天数。有历史间隔时优先用历史；无历史且留空时默认参考 28 天。</small></label>
          <label>记录时区<input v-model.trim="form.timeZone" type="text" list="mc-time-zones" autocomplete="off" required maxlength="80" /><datalist id="mc-time-zones"><option value="Asia/Shanghai" /><option value="Asia/Hong_Kong" /><option value="Asia/Tokyo" /><option value="Europe/London" /><option value="America/Los_Angeles" /><option value="America/New_York" /></datalist><small>填写 IANA 时区名称；只改变“今天”的判断，不移动已有记录日期。</small><span v-if="fieldErrors.timeZone" class="mc-field-error">{{ fieldErrors.timeZone }}</span></label>
          <label>估算样本起始日期（可留空）<input v-model="form.predictionHistoryFrom" type="date" min="1900-01-01" :max="today" /><small>留空表示使用全部历史中的最近样本。</small><span v-if="fieldErrors.predictionHistoryFrom" class="mc-field-error">{{ fieldErrors.predictionHistoryFrom }}</span></label>
        </template>
      </fieldset>
    </form>
    <template #footer><button type="button" class="mc-button" :disabled="busy" @click="close">取消</button><button class="mc-button mc-primary" type="submit" :form="formId" :disabled="busy || !!conflict">{{ busy ? '正在保存…' : uncertain ? '重试确认' : '保存' }}</button></template>
  </MenstrualDialog>
</template>
<style scoped>
.mc-optional>summary{min-height:44px;align-content:center;cursor:pointer;font-size:14px;color:var(--mc-muted)}
.mc-optional[open]{display:grid;gap:12px}
</style>
