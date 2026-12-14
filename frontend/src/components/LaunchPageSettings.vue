<script setup>
import { onBeforeUnmount, ref, watch } from "vue";
import { Home, CloudSun, ListChecks, WalletCards, Smartphone, Check, X } from "@lucide/vue";
import { MOBILE_START_PAGES } from "../../../shared/launchPreferences.mjs";
import { getLaunchPreferences, saveLaunchPreferences } from "../api/client.js";
import { showAppToast } from "../utils/appToast.js";

const props = defineProps({ sessionToken: { type: String, required: true }, canAccess: { type: Function, required: true } });
const emit = defineEmits(["saved"]);
const pageDetails = {
  home: { icon: Home, description: "时钟、日历与工作倒计时" },
  weather: { icon: CloudSun, description: "先看看天气，安排今天的出行" },
  "personal-todo": { icon: ListChecks, description: "从今天要处理的事项开始" },
  accounting: { icon: WalletCards, description: "快捷记录收支，按日期查看账单" }
};
const dialog = ref(null), selected = ref("personal-todo"), loading = ref(false), saving = ref(false), error = ref("");
let epoch = 0;
async function open() {
  const id = ++epoch;
  error.value = ""; loading.value = true;
  if (!dialog.value.open) dialog.value.showModal();
  try {
    const result = await getLaunchPreferences(props.sessionToken);
    if (id === epoch) selected.value = result.preferences.mobileStartPage;
  } catch (e) { if (id === epoch) error.value = e.message || "读取失败，请重试。"; }
  finally { if (id === epoch) loading.value = false; }
}
async function save() {
  const id = epoch;
  saving.value = true; error.value = "";
  try {
    await saveLaunchPreferences(props.sessionToken, { mobileStartPage: selected.value });
    if (id !== epoch) return;
    dialog.value.close(); emit("saved");
    showAppToast("默认页面已保存，下次从手机入口打开时生效。", "success");
  } catch (e) { if (id === epoch) error.value = e.message || "保存失败，请重试。"; }
  finally { if (id === epoch) saving.value = false; }
}
watch(() => props.sessionToken, () => { epoch++; dialog.value?.close(); loading.value = false; saving.value = false; });
onBeforeUnmount(() => { epoch++; });
</script>

<template>
  <button type="button" class="launch-settings-entry" title="设置手机默认进入页面" aria-label="设置移动端默认进入页面" @click="open">
    <Smartphone :size="16" stroke-width="1.8" aria-hidden="true" /><span>启动页</span>
  </button>
  <Teleport to="body">
    <dialog ref="dialog" class="launch-settings-dialog" aria-labelledby="launch-settings-title" aria-describedby="launch-settings-description" @cancel="saving && $event.preventDefault()" @click="!saving && $event.target === dialog && dialog.close()">
      <form class="launch-form" @submit.prevent="save">
        <header class="launch-heading">
          <span class="launch-heading-icon" aria-hidden="true"><Smartphone :size="22" stroke-width="1.8" /></span>
          <div class="launch-heading-copy"><h2 id="launch-settings-title">手机启动页</h2><p id="launch-settings-description">每次打开，从你习惯的页面开始</p></div>
          <button type="button" class="launch-close" aria-label="关闭设置" :disabled="saving" @click="dialog.close()"><X :size="19" /></button>
        </header>
        <fieldset class="launch-options" :disabled="loading || saving"><legend class="sr-only">选择默认页面</legend>
          <label v-for="page in MOBILE_START_PAGES" :key="page.key" class="launch-option" :class="{ chosen: selected === page.key, unavailable: !canAccess(page.key) }">
            <input v-model="selected" class="launch-radio" type="radio" name="mobile-start-page" :value="page.key" :disabled="!canAccess(page.key)" />
            <span class="launch-option-icon" aria-hidden="true"><component :is="pageDetails[page.key].icon" :size="20" stroke-width="1.8" /></span>
            <span class="launch-option-copy"><strong>{{ page.label }}</strong><span>{{ canAccess(page.key) ? pageDetails[page.key].description : '当前账号未开通此页面' }}</span></span>
            <span class="launch-selection" aria-hidden="true"><Check v-if="selected === page.key" :size="12" stroke-width="3" /></span>
          </label>
        </fieldset>
        <div class="launch-info" role="status"><span class="launch-sync-dot" aria-hidden="true"></span><span>{{ loading ? '正在同步账号设置…' : '按账号同步，换设备也会记住' }}</span></div>
        <p v-if="error" class="launch-error" role="alert">{{ error }} <button v-if="!saving" type="button" @click="open">重新读取</button></p>
        <footer class="launch-footer"><p>下次从手机入口打开时生效</p><div class="launch-footer-actions"><button class="launch-cancel" type="button" :disabled="saving" @click="dialog.close()">取消</button><button class="launch-save" type="submit" :disabled="loading || saving || !!error || !canAccess(selected)">{{ saving ? '保存中…' : '保存设置' }}</button></div></footer>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
:global(.topbar-actions:has(.launch-settings-entry)) { flex-wrap: wrap; }
.launch-settings-entry { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; gap: 6px; height: 36px; padding: 0 10px; border: 1px solid rgba(148,163,184,.28); border-radius: 8px; background: rgba(255,255,255,.82); color: #475569; font-size: 12px; font-weight: 500; line-height: 1; white-space: nowrap; transition: background 160ms ease, border-color 160ms ease; }
.launch-settings-entry svg { flex-shrink: 0; }
.launch-settings-entry:hover { border-color: #97cfc4; background: #edf9f5; color: #0f766e; }
.launch-settings-entry:focus-visible { outline: 2px solid #0f766e; outline-offset: 3px; }
.launch-settings-dialog { --lp-surface: #fff; --lp-ink: #172b32; --lp-muted: #72828b; --lp-line: #e5ecee; --lp-soft: #f4f7f8; --lp-accent: #0f766e; --lp-selected: #f0faf6; --lp-selected-line: #80bfb0; width: min(440px, calc(100vw - 40px)); max-height: calc(100dvh - 40px); margin: auto; padding: 0; overflow-y: auto; border: 1px solid var(--lp-line); border-radius: 20px; background: var(--lp-surface); color: var(--lp-ink); box-shadow: 0 24px 80px #0f172a30; font-size: 14px; font-weight: 400; line-height: 1.5; text-align: left; }
.launch-settings-dialog::backdrop { background: rgba(15,23,42,.4); backdrop-filter: blur(3px); }
.launch-form { padding: 24px; }
.launch-heading { display: flex; align-items: center; gap: 12px; }
.launch-heading-icon { display: grid; place-items: center; flex: 0 0 44px; height: 44px; border-radius: 13px; background: var(--lp-selected); color: var(--lp-accent); }
.launch-heading-copy { min-width: 0; flex: 1; }
.launch-heading-copy h2 { margin: 0; font-size: 19px; font-weight: 650; letter-spacing: -.02em; line-height: 1.4; }
.launch-heading-copy p { margin: 3px 0 0; color: var(--lp-muted); font-size: 12px; font-weight: 400; line-height: 1.6; }
.launch-close { display: grid; place-items: center; flex: 0 0 36px; height: 36px; margin-right: -6px; padding: 0; border: 0; border-radius: 10px; color: var(--lp-muted); background: transparent; }
.launch-close:hover { background: var(--lp-soft); color: var(--lp-ink); }
.launch-options { display: grid; gap: 10px; margin: 24px 0 0; padding: 0; border: 0; }
.launch-option { position: relative; display: flex; align-items: center; gap: 12px; min-height: 78px; padding: 14px; border: 1px solid var(--lp-line); border-radius: 13px; cursor: pointer; transition: border-color 160ms ease, background-color 160ms ease; }
.launch-option:hover { background: var(--lp-soft); }
.launch-option.chosen { background: var(--lp-selected); border-color: var(--lp-selected-line); }
.launch-radio { position: absolute; width: 1px; height: 1px; opacity: 0; }
.launch-option:has(input:focus-visible) { outline: 2px solid var(--lp-accent); outline-offset: 3px; }
.launch-option-icon { display: grid; place-items: center; flex: 0 0 38px; height: 38px; border-radius: 10px; background: var(--lp-soft); color: #667b84; }
.chosen .launch-option-icon { background: var(--lp-surface); color: var(--lp-accent); }
.launch-option-copy { display: grid; gap: 3px; min-width: 0; flex: 1; }
.launch-option-copy strong { font-size: 14px; font-weight: 600; color: var(--lp-ink); line-height: 1.4; }
.launch-option-copy > span { color: var(--lp-muted); font-size: 12px; line-height: 1.5; }
.launch-selection { display: grid; place-items: center; flex: 0 0 18px; height: 18px; border: 1.5px solid #ccd7da; border-radius: 50%; color: white; }
.chosen .launch-selection { background: var(--lp-accent); border-color: var(--lp-accent); }
.launch-option.unavailable { opacity: .5; cursor: default; }
.launch-options:disabled { opacity: .65; }
.launch-info { display: flex; align-items: center; justify-content: center; gap: 7px; margin: 16px 0 22px; color: var(--lp-muted); font-size: 12px; }
.launch-sync-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--lp-accent); }
.launch-footer { border-top: 1px solid var(--lp-line); padding-top: 18px; }
.launch-footer > p { margin: 0 0 14px; color: var(--lp-muted); font-size: 12px; text-align: center; }
.launch-footer-actions { display: flex; justify-content: flex-end; gap: 10px; }
.launch-footer-actions button { min-width: 92px; min-height: 42px; padding: 9px 18px; border: 1px solid var(--lp-line); border-radius: 10px; font-size: 14px; font-weight: 500; }
.launch-cancel { background: var(--lp-surface); color: var(--lp-ink); }
.launch-save { border-color: var(--lp-accent) !important; background: var(--lp-accent); color: #fff; }
.launch-footer-actions button:hover { filter: brightness(.97); }
.launch-form button:focus-visible { outline: 2px solid var(--lp-accent); outline-offset: 3px; }
.launch-form button:disabled { opacity: .5; cursor: default; }
.launch-error { margin: 12px 0; padding: 10px; border-radius: 8px; background: #fef2f2; color: #b91c1c; font-size: 13px; }
.launch-error button { padding: 4px; text-decoration: underline; }
:global(html.dark .launch-settings-entry) { border-color: #33434f; background: #192836; color: #b9c9d3; }
:global(html.dark .launch-settings-entry:hover) { border-color: #428577; background: #203d3b; color: #9de4d0; }
:global(html.dark .launch-settings-dialog) { --lp-surface: #18252d; --lp-ink: #e7eff0; --lp-muted: #a3b3bd; --lp-line: #32424a; --lp-soft: #23333d; --lp-accent: #80d4be; --lp-selected: #203b35; --lp-selected-line: #528e7f; }
:global(html.dark .launch-save) { color: #12372f; }
:global(html.dark .launch-error) { background: #44262d; color: #ffc1c1; }
@media (max-width: 540px) {
  .launch-settings-entry { height: 44px; padding-inline: 8px; }
  .launch-settings-dialog { width: 100%; max-width: none; max-height: calc(100dvh - 24px); margin: auto 0 0; border-radius: 22px 22px 0 0; border-bottom: 0; }
  .launch-form { padding: 24px 20px calc(20px + env(safe-area-inset-bottom, 0px)); }
  .launch-heading { gap: 10px; }
  .launch-heading-copy h2 { font-size: 18px; }
  .launch-close { flex-basis: 44px; height: 44px; }
  .launch-option { padding: 12px; min-height: 76px; gap: 10px; }
  .launch-footer-actions { display: grid; grid-template-columns: 1fr 1fr; }
  .launch-footer-actions button { min-height: 46px; }
}
@media (prefers-reduced-motion: reduce) { .launch-settings-entry, .launch-option { transition: none; } }
</style>