import { onScopeDispose, ref } from "vue";
import { dismissAppToast, showAppToast } from "./appToast.js";

function copySelection(text) {
  const previous = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none";
  document.body.appendChild(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previous?.focus({ preventScroll: true });
  }
}

// 选择了其他工具、修改了输入或离开页面时，忽略尚未结束的剪贴板请求。
export function useToolboxCopy(toastKey) {
  const copiedKey = ref("");
  let timer;
  let revision = 0;

  function resetCopy() {
    revision++;
    window.clearTimeout(timer);
    copiedKey.value = "";
    dismissAppToast(toastKey);
  }

  async function copyText(key, value) {
    if (!value) return;
    resetCopy();
    const request = revision;
    let success = false;
    if (window.isSecureContext && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(value);
        success = true;
      } catch {
        // 内嵌浏览器可能拒绝 Clipboard API，此时再尝试兼容方式。
      }
    }
    if (request !== revision) return;
    if (!success && !copySelection(value)) {
      showAppToast("复制失败，请选中结果后手动复制。", {
        key: toastKey, type: "error", duration: 4000
      });
      return;
    }
    copiedKey.value = key;
    timer = window.setTimeout(() => { copiedKey.value = ""; }, 1800);
  }

  onScopeDispose(resetCopy);
  return { copiedKey, copyText, resetCopy };
}
