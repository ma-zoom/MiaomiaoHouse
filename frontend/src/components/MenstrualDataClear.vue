<script setup>
import { onBeforeUnmount, ref, useId } from "vue";
import MenstrualDialog from "./MenstrualDialog.vue";
import { menstrualRequest, verifyMenstrualClear } from "../api/client.js";
const props = defineProps({ sessionToken: String, currentUser: Object });
const emit = defineEmits(["close", "cleared"]);
const password = ref(""); const dynamicToken = ref(""); const confirmation = ref("");
const busy = ref(false); const error = ref(""); const uncertain = ref(false); const formId = useId();
let active = true;
async function clear() {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try {
    const verified = await verifyMenstrualClear(props.sessionToken, { password: password.value, dynamicToken: dynamicToken.value });
    if (!active) return;
    await menstrualRequest(props.sessionToken, "/data", { method: "DELETE", body: { proof: verified.proof, confirmation: confirmation.value } });
    if (active) emit("cleared");
  } catch (e) {
    if (active) { uncertain.value = e.status === 0; error.value = e.status === 0 ? "清除结果待确认，请返回页面刷新核对。重试会重新验证身份。" : e.message; }
  } finally { if (active) busy.value = false; password.value = ""; dynamicToken.value = ""; }
}
function close() { if (!busy.value) emit("close"); }
onBeforeUnmount(() => { active = false; password.value = ""; dynamicToken.value = ""; });
</script>

<template>
  <MenstrualDialog title="清除本人经期数据" :busy="busy" @close="close">
    <form :id="formId" class="mc-form" @submit.prevent="clear">
      <p class="mc-help">将删除当前账号的全部经期、每日感受和设置。不会影响待办、记账或其他账号。本操作不可撤销；服务器备份按实际保留策略清理。</p>
      <p v-if="error" class="mc-error-box" role="alert">{{ error }}</p>
      <label>当前账号<input :value="currentUser?.username" readonly autocomplete="username" /></label>
      <label>再次输入登录密码<input v-model="password" type="password" autocomplete="current-password" required :disabled="busy" /></label>
      <label v-if="currentUser?.authType === 'dynamic'">动态令牌<input v-model="dynamicToken" type="text" inputmode="numeric" autocomplete="one-time-code" required :disabled="busy" /></label>
      <label>输入“清除本人经期数据”确认<input v-model="confirmation" type="text" autocomplete="off" required :disabled="busy" /></label>
      <p v-if="uncertain" class="mc-help">请先核对是否已清除，避免不必要的重复操作。</p>
    </form>
    <template #footer><button type="button" class="mc-button" :disabled="busy" @click="close">取消</button><button type="submit" :form="formId" class="mc-button mc-danger" :disabled="busy || confirmation !== '清除本人经期数据'">{{ busy ? '正在验证并清除…' : '验证并清除' }}</button></template>
  </MenstrualDialog>
</template>
