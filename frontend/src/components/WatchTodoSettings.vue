<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { Check, Copy, Eye, EyeOff, Watch, X } from "@lucide/vue";
import { getWatchLink, issueWatchLink, setWatchPickups, revealWatchLink, restrictWatchLink, revokeWatchLink } from "../api/client.js";

const props = defineProps({ sessionToken: { type: String, required: true } });
const modal = ref(null), notice = ref(null), input = ref(null);
const settings = ref(null), busy = ref(""), allowComplete = ref(false), confirmShared = ref(false);
const link = ref(""), copied = ref(false), feedback = ref(""), confirmation = ref("");
const saving = computed(() => ["issue", "restrict", "revoke", "pickups"].includes(busy.value));
const active = computed(() => settings.value?.state === "active");
const restrict = computed(() => active.value && settings.value.allowComplete && !allowComplete.value);
const label = computed(() => restrict.value ? "改为只读" : active.value ? "重新生成链接" : "生成专属链接");
const status = computed(() => {
  if (!settings.value) return busy.value ? "正在读取…" : "未能读取";
  if (active.value) return settings.value.allowComplete ? "可标记完成" : "只读";
  return { none: "未启用", expired: "已过期", changed: "清单已切换" }[settings.value.state];
});
let generation = 0;
let trigger, copyTimer, lastControl;

function reset() {
  generation++;
  clearTimeout(copyTimer);
  lastControl = null;
  settings.value = null;
  link.value = "";
  busy.value = "";
  copied.value = allowComplete.value = confirmShared.value = false;
  notice.value?.close();
  modal.value?.close();
}
function dismiss() {
  if (saving.value) return;
  reset();
  trigger?.focus({ preventScroll: true });
}
function begin(action) {
  // 请求期间禁用按钮会让浏览器丢失键盘焦点。
  lastControl = document.activeElement;
  busy.value = action;
}
function restoreFocus() {
  if (busy.value || !modal.value?.open || notice.value?.open || modal.value.contains(document.activeElement)) return;
  const target = modal.value.contains(lastControl) && !lastControl.disabled
    ? lastControl
    : modal.value.querySelector(".body button:enabled, .body input:enabled") || modal.value.querySelector(".icon");
  target?.focus({ preventScroll: true });
}
function finish(id) {
  if (id !== generation) return;
  busy.value = "";
  nextTick(restoreFocus);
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
  begin(action);
  try {
    if (action === "load") {
      const data = await getWatchLink(props.sessionToken);
      if (id !== generation) return;
      const recheck = !!settings.value;
      link.value = "";
      copied.value = confirmShared.value = false;
      settings.value = { ...data, includePickups: data.state !== "active" || !!data.includePickups };
      allowComplete.value = data.allowComplete;
      if (recheck && active.value && !data.canReveal) inform("还未收到原书签的访问。请在手表上刷新待办后再试。");
    } else if (action === "pickups") {
      const enabled = !settings.value.includePickups;
      await setWatchPickups(props.sessionToken, settings.value, enabled);
      if (id === generation) settings.value.includePickups = enabled;
    } else if (action === "restrict") {
      await restrictWatchLink(props.sessionToken);
      if (id === generation) settings.value.allowComplete = false;
    } else if (action === "revoke") {
      await revokeWatchLink(props.sessionToken);
      if (id !== generation) return;
      settings.value.state = "none";
      settings.value.includePickups = true;
      link.value = "";
      settings.value.allowComplete = allowComplete.value = confirmShared.value = false;
    } else if (action === "issue") {
      const data = await issueWatchLink(props.sessionToken, {
        workspaceId: settings.value.workspaceId, allowComplete: allowComplete.value, includePickups: settings.value.includePickups, confirmShared: confirmShared.value
      });
      if (id !== generation) return;
      settings.value = { ...settings.value, state: "active", canReveal: true, allowComplete: data.allowComplete, expiresAt: data.expiresAt };
      copied.value = confirmShared.value = false;
      link.value = data.url;
    }
  } catch (error) {
    if (id === generation) inform(error.message || "请求失败，请重试。");
  } finally {
    finish(id);
  }
}
function submit() {
  if (restrict.value) return run("restrict");
  if (active.value) return inform("旧链接会立即失效。请在腕上浏览器中替换原书签。", "issue");
  return run("issue");
}
// Safari 需要在点按事件中立即请求写入剪贴板，链接可以在鉴权完成后再提供。
async function copyToClipboard(url) {
  if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
    const text = url.then(value => new Blob([value], { type: "text/plain" }));
    try {
      const item = new ClipboardItem({ "text/plain": text });
      await navigator.clipboard.write([item]);
      return true;
    } catch {
      await text.catch(() => {});
    }
  }
  try {
    await navigator.clipboard.writeText(await url);
    return true;
  } catch {
    return false;
  }
}
async function accessLink(action) {
  if (busy.value) return;
  copied.value = false;
  if (action === "view" && link.value) {
    link.value = "";
    return;
  }
  const id = generation;
  begin(action);
  try {
    const url = revealWatchLink(props.sessionToken, settings.value).then(value => {
      if (generation !== id) throw new Error("手表访问已关闭");
      return value;
    });
    const copying = action === "copy" && copyToClipboard(url);
    const value = await url;
    const success = copying && await copying;
    if (id !== generation) return;
    if (success) {
      copied.value = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { copied.value = false; }, 1800);
    } else {
      link.value = value;
      if (copying) inform("无法自动复制，已显示完整链接。请点按链接全选后手动复制。");
    }
  } catch (error) {
    if (id !== generation) return;
    link.value = "";
    inform(error.message || "无法读取链接，请重试。");
  } finally {
    finish(id);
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
        <button type="button" class="icon" aria-label="关闭手表访问" :disabled="saving" @click="dismiss"><X :size="20" /></button>
      </header>
      <div class="body">
        <div class="state" role="status"><strong>{{ settings?.shared ? '共同待办' : '个人待办' }}</strong><span>{{ status }}</span></div>
        <template v-if="settings">
          <p v-if="active">有效至 {{ new Date(settings.expiresAt).toLocaleDateString('zh-CN') }}。持有链接即可访问，请勿转发。</p>
          <p v-else>链接有效期为 180 天。任何拿到链接的人都能查看当天清单、长期待办和已开启的取件码，请勿转发。</p>
          <div v-if="active && settings.canReveal" class="watch-link">
            <div class="address">
              <textarea v-if="link" ref="input" :value="link" aria-label="手表专属链接" readonly spellcheck="false" autocomplete="off" @click="input.select()" />
              <p v-else>链接已隐藏，可直接复制。<br />保存书签时，请保留 # 后的内容。</p>
            </div>
            <div class="link-actions">
              <button type="button" :disabled="!!busy" @click="accessLink('view')">
                <EyeOff v-if="link" :size="17" /><Eye v-else :size="17" />
                {{ busy === 'view' ? '读取中…' : link ? '隐藏链接' : '查看链接' }}
              </button>
              <button type="button" :disabled="!!busy" aria-live="polite" @click="accessLink('copy')">
                <Check v-if="copied" :size="17" /><Copy v-else :size="17" />
                {{ busy === 'copy' ? '复制中…' : copied ? '已复制' : '复制链接' }}
              </button>
            </div>
          </div>
          <div v-else-if="active" class="watch-link">
            <p>原书签仍有效。用它在手表上刷新一次待办，再点“重新检查”，即可查看和复制链接。</p>
            <button type="button" :disabled="!!busy" @click="run('load')">{{ busy === 'load' ? '检查中…' : '重新检查' }}</button>
          </div>
          <label><input type="checkbox" v-model="allowComplete" :disabled="!!busy" />允许标记完成</label>
          <label v-if="active"><input type="checkbox" :checked="settings.includePickups" :disabled="!!busy"
            @click.prevent="settings.includePickups ? run('pickups') : inform('持有当前链接的人将能看到本清单的取件码和物品名称。确认开启？', 'pickups')" />在手表显示取件码</label>
          <label v-else><input v-model="settings.includePickups" type="checkbox" :disabled="!!busy" />在手表显示取件码</label>
          <p>允许完成时可勾选待办和取件码，撤销请在主站操作。长期待办始终只读。</p>
          <label v-if="settings.shared"><input type="checkbox" v-model="confirmShared" :disabled="!!busy" />确认新链接可访问共同清单</label>
          <footer>
            <button v-if="settings.state !== 'none'" type="button" class="danger" :disabled="!!busy"
              @click="inform('停用后，已保存的书签将无法继续访问。', 'revoke')">停用</button>
            <button type="button" class="primary" :class="{ renew: active && !restrict }" :disabled="!!busy || (!restrict && settings.shared && !confirmShared)" @click="submit">{{ saving ? '正在保存…' : label }}</button>
          </footer>
        </template>
        <button v-else-if="!busy" class="primary" type="button" @click="run('load')">重新读取</button>
      </div>
    </dialog>
    <dialog ref="notice" class="watch-settings notice" aria-labelledby="watch-feedback" @keydown.stop @close="restoreFocus">
      <p id="watch-feedback">{{ feedback }}</p>
      <footer>
        <button type="button" @click="notice.close()">{{ confirmation ? '取消' : '知道了' }}</button>
        <button v-if="confirmation" type="button" class="primary" @click="notice.close(); run(confirmation)">
          {{ confirmation === 'issue' ? '重新生成' : confirmation === 'pickups' ? '确认开启' : '确认停用' }}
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
header, .state, button, label, footer, .link-actions { display:flex; align-items:center; gap:9px; }
header { position:sticky; top:0; background:var(--surface); padding:10px 12px 6px 20px; color:var(--accent); }
h2 { margin:0; font-size:17px; font-weight:600; color:var(--ink); }
.body { padding:0 20px 20px; }
.state { justify-content:space-between; }
.state span { font-size:13px; font-weight:600; color:var(--accent); }
p { margin:6px 0 0; font-size:14px; color:var(--muted); overflow-wrap:anywhere; }
button, .watch-link { border-radius:11px; background:var(--subtle); }
button { justify-content:center; min-height:44px; min-width:64px; padding:0 12px; font-weight:600; gap:5px; cursor:pointer; border:none; color:var(--ink); }
button:disabled { cursor:default; opacity:.55; }
button:not(:disabled):hover { filter:brightness(.94); }
:is(button,input,textarea):focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.icon { margin-left:auto; background:transparent; min-width:44px; color:var(--muted); }
.watch-link { margin-top:12px; padding:10px; }
.watch-link p { margin:0; }
.address { display:flex; align-items:center; height:66px; }
.address textarea {
  width:100%; height:100%; padding:0; border:none; resize:none; overflow-wrap:anywhere;
  font:16px/22px ui-monospace,monospace; background:transparent; color:var(--ink);
}
.link-actions, .watch-link > button { margin-top:10px; }
.watch-link button { flex:1; padding:0 6px; color:var(--accent); background:var(--surface); font-size:14px; }
.watch-link > button { width:100%; }
@media (max-width:380px) { .address { height:88px; } }
label { margin-top:12px; cursor:pointer; min-height:44px; font-weight:600; }
label input { flex:none; width:19px; height:19px; accent-color:var(--accent); }
label + p { margin:0; }
footer { margin-top:18px; }
.primary { flex:1; background:var(--accent); color:var(--contrast); }
.watch-link .link-actions button:last-child { background:var(--accent); color:var(--contrast); }
.renew { color:var(--ink); background:var(--subtle); }
.danger { color:var(--danger); }
.notice { padding:18px; width:min(340px, calc(100vw - 32px)); }
.notice p { color:var(--ink); font-size:15px; }
.notice footer { justify-content:flex-end; }
</style>
