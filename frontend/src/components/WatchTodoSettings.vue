<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { Check, Copy, Watch, X } from "@lucide/vue";
import { getWatchLink, issueWatchLink, restrictWatchLink, revokeWatchLink } from "../api/client.js";

const props = defineProps({ sessionToken: { type: String, required: true } });
const modal = ref(null), notice = ref(null), input = ref(null);
const settings = ref(null), busy = ref(false), allowComplete = ref(false), confirmShared = ref(false);
const link = ref(""), copied = ref(false), feedback = ref(""), confirmation = ref("");
const active = computed(() => settings.value?.state === "active");
const restrict = computed(() => active.value && settings.value.allowComplete && !allowComplete.value);
const label = computed(() => restrict.value ? "改为只读" : active.value ? "重新生成链接" : "生成专属链接");
const status = computed(() => {
  if (!settings.value) return busy.value ? "正在读取…" : "未能读取";
  if (active.value) return settings.value.allowComplete ? "可标记完成" : "只读";
  return { none: "未启用", expired: "已过期", changed: "清单已切换" }[settings.value.state];
});
let generation = 0;
let trigger;

function reset() {
  generation++;
  settings.value = null;
  link.value = "";
  copied.value = busy.value = allowComplete.value = confirmShared.value = false;
  notice.value?.close();
  modal.value?.close();
}
function dismiss() {
  if (busy.value && settings.value) return;
  reset();
  trigger?.focus({ preventScroll: true });
}
function inform(message, action = "") {
  feedback.value = message;
  confirmation.value = action;
  nextTick(() => {
    if (modal.value?.open && !notice.value.open) notice.value.showModal();
  });
}
async function open() {
  trigger = document.activeElement;
  reset();
  modal.value.showModal();
  await run("load");
}
async function run(action) {
  if (busy.value) return;
  const id = generation;
  busy.value = true;
  try {
    if (action === "load") {
      const data = await getWatchLink(props.sessionToken);
      if (id !== generation) return;
      settings.value = data;
      allowComplete.value = data.allowComplete;
    } else if (action === "restrict") {
      await restrictWatchLink(props.sessionToken);
      if (id === generation) settings.value.allowComplete = false;
    } else if (action === "revoke") {
      await revokeWatchLink(props.sessionToken);
      if (id !== generation) return;
      settings.value.state = "none";
      link.value = "";
      settings.value.allowComplete = allowComplete.value = confirmShared.value = false;
    } else if (action === "issue") {
      const data = await issueWatchLink(props.sessionToken, {
        workspaceId: settings.value.workspaceId, allowComplete: allowComplete.value, confirmShared: confirmShared.value
      });
      if (id !== generation) return;
      settings.value = { ...settings.value, state: "active", allowComplete: data.allowComplete, expiresAt: data.expiresAt };
      copied.value = false;
      link.value = data.url;
    }
  } catch (error) {
    if (id === generation) inform(error.message || "请求失败，请重试。");
  } finally {
    if (id === generation) busy.value = false;
  }
}
function submit() {
  if (restrict.value) return run("restrict");
  if (active.value) return inform("旧链接会立即失效。请在腕上浏览器中替换原书签。", "issue");
  return run("issue");
}
async function copy() {
  const id = generation;
  try {
    await navigator.clipboard.writeText(link.value);
    if (generation === id) copied.value = true;
  } catch {
    if (generation !== id) return;
    input.value?.select();
    inform("无法自动复制，请长按链接手动复制。");
  }
}
defineExpose({ open });
watch(() => props.sessionToken, reset);
onBeforeUnmount(reset);
</script>

<template>
  <Teleport to="body">
    <dialog ref="modal" class="watch-settings" aria-labelledby="watch-title" @cancel.prevent="dismiss" @keydown.stop>
      <header>
        <Watch :size="21" aria-hidden="true" /><h2 id="watch-title">手表访问</h2>
        <button type="button" class="icon" aria-label="关闭手表访问" :disabled="busy && !!settings" @click="dismiss"><X :size="20" /></button>
      </header>
      <div class="body">
        <div class="state" role="status"><strong>{{ settings?.shared ? '共同待办' : '个人待办' }}</strong><span>{{ status }}</span></div>
        <template v-if="settings">
          <p v-if="active">有效至 {{ new Date(settings.expiresAt).toLocaleDateString('zh-CN') }}。{{ link ? '请先复制，关闭后不再显示。' : '如需再次复制，请重新生成。' }}</p>
          <p v-else>无需登录即可查看当天清单和长期待办。链接有效期为 180 天，任何拿到链接的人都能访问，请勿转发。</p>
          <div v-if="link" class="link">
            <input ref="input" :value="link" aria-label="手表专属链接" readonly @click="input.select()" />
            <button type="button" @click="copy"><Check v-if="copied" :size="16" /><Copy v-else :size="16" />{{ copied ? '已复制' : '复制' }}</button>
          </div>
          <p v-if="link">将完整链接存入腕上浏览器的书签，保留 # 后的内容。</p>
          <label><input type="checkbox" v-model="allowComplete" :disabled="busy" />允许标记完成</label>
          <p>勾选后可完成当天任务，不能撤销。长期待办始终只读。</p>
          <label v-if="settings.shared"><input type="checkbox" v-model="confirmShared" :disabled="busy" />确认链接可访问共同清单</label>
          <footer>
            <button v-if="settings.state !== 'none'" type="button" class="danger" :disabled="busy"
              @click="inform('停用后，已保存的书签将无法继续访问。', 'revoke')">停用</button>
            <button type="button" class="primary" :disabled="busy || (!restrict && settings.shared && !confirmShared)" @click="submit">{{ busy ? '正在保存…' : label }}</button>
          </footer>
        </template>
        <button v-else-if="!busy" class="primary" type="button" @click="run('load')">重新读取</button>
      </div>
    </dialog>
    <dialog ref="notice" class="watch-settings notice" aria-labelledby="watch-feedback" @keydown.stop>
      <p id="watch-feedback">{{ feedback }}</p>
      <footer>
        <button type="button" @click="notice.close()">{{ confirmation ? '取消' : '知道了' }}</button>
        <button v-if="confirmation" type="button" class="primary" @click="notice.close(); run(confirmation)">
          {{ confirmation === 'issue' ? '重新生成' : '确认停用' }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.watch-settings {
  --surface:#fff; --ink:#182932; --muted:#52637a; --subtle:#f0f5f6; --accent:#076b63; --contrast:white; --danger:#ae3030;
  position:fixed; inset:0; margin:auto; width:min(416px, calc(100vw - 24px)); max-width:none;
  max-height:calc(100dvh - 32px); padding:0; border:0; border-radius:20px; overflow:auto; overscroll-behavior:contain;
  box-shadow:0 20px 72px #0003; background:var(--surface); color:var(--ink); font-size:15px; line-height:1.55;
}
:global(html.dark .watch-settings) {
  --surface:#19232e; --ink:#edf2f7; --muted:#b4c4d8; --subtle:#243443; --accent:#78e5cf; --contrast:#073b37; --danger:#ffaca4;
}
.watch-settings::backdrop { background:#0f172a69; }
header, .state, button, label, footer, .link { display:flex; align-items:center; gap:9px; }
header { position:sticky; top:0; background:var(--surface); padding:10px 12px 6px 20px; color:var(--accent); }
h2 { margin:0; font-size:17px; font-weight:600; color:var(--ink); }
.body { padding:0 20px 20px; }
.state { justify-content:space-between; }
.state span { font-size:13px; font-weight:600; color:var(--accent); }
p { margin:6px 0 0; font-size:14px; color:var(--muted); overflow-wrap:anywhere; }
button, .link { border-radius:11px; background:var(--subtle); }
button { justify-content:center; min-height:44px; min-width:64px; padding:0 12px; font-weight:600; gap:5px; cursor:pointer; border:none; color:var(--ink); }
button:disabled { cursor:default; opacity:.55; }
button:not(:disabled):hover { filter:brightness(.94); }
:is(button,input):focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.icon { margin-left:auto; background:transparent; min-width:44px; color:var(--muted); }
.link { margin-top:12px; padding-left:10px; }
.link input { flex:1; min-width:0; font-size:16px; border:none; background:transparent; color:var(--ink); }
.link button { min-width:88px; color:var(--accent); font-size:14px; }
label { margin-top:12px; cursor:pointer; min-height:44px; font-weight:600; }
label input { flex:none; width:19px; height:19px; accent-color:var(--accent); }
label + p { margin:0; }
footer { margin-top:18px; }
.primary { flex:1; background:var(--accent); color:var(--contrast); }
.danger { color:var(--danger); }
.notice { padding:18px; width:min(340px, calc(100vw - 32px)); }
.notice p { color:var(--ink); font-size:15px; }
.notice footer { justify-content:flex-end; }
</style>
