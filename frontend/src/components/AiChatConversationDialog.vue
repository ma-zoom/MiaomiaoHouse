<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { Loader2, Trash2, X } from "@lucide/vue";
import { deleteAiChatConversation, renameAiChatConversation } from "../api/client.js";
import { useAppToastSource } from "../utils/appToast.js";
import AppToastHost from "./AppToastHost.vue";

const props = defineProps({
  conversation: { type: Object, required: true },
  sessionToken: { type: String, required: true }
});
const emit = defineEmits(["close", "renamed", "deleted"]);
const dialog = ref(null);
const titleInput = ref(null);
const cancelDelete = ref(null);
const title = ref(props.conversation.title);
const confirming = ref(false);
const pending = ref(false);
const error = ref("");
useAppToastSource(error, { type: "error", placement: "ai-chat-edit", key: "ai-chat-edit-error" });

onMounted(() => {
  dialog.value.showModal();
  titleInput.value.select();
});
onBeforeUnmount(() => dialog.value?.close());

function close() {
  if (!pending.value) emit("close");
}

function cancel() {
  if (confirming.value) void changeMode(false);
  else close();
}

async function changeMode(deleting) {
  if (pending.value) return;
  error.value = "";
  confirming.value = deleting;
  await nextTick();
  (deleting ? cancelDelete.value : titleInput.value)?.focus({ preventScroll: true });
}

async function submit() {
  const { conversation, sessionToken } = props;
  const nextTitle = title.value.trim();
  if (pending.value || (!confirming.value && (!nextTitle || nextTitle === conversation.title))) return;
  pending.value = true;
  error.value = "";
  try {
    if (confirming.value) {
      await deleteAiChatConversation(sessionToken, conversation.id);
      emit("deleted", conversation.id);
    } else {
      const result = await renameAiChatConversation(sessionToken, conversation.id, {
        title: nextTitle,
        revision: conversation.revision
      });
      emit("renamed", result.item);
    }
    emit("close");
  } catch (cause) {
    error.value = cause.message || (confirming.value ? "删除会话失败。" : "重命名失败。");
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <dialog ref="dialog" class="chat-edit" aria-labelledby="chat-edit-heading"
    @keydown.esc.prevent.stop="cancel" @cancel.prevent="cancel" @click.self="close">
    <AppToastHost placement="ai-chat-edit" />
    <form @submit.prevent="submit" :aria-busy="pending">
      <header>
        <h2 id="chat-edit-heading">{{ confirming ? "删除这段对话？" : "管理对话" }}</h2>
        <button type="button" aria-label="关闭会话设置" :disabled="pending" @click="close"><X :size="18" /></button>
      </header>
      <template v-if="confirming">
        <p>将删除「{{ conversation.title }}」及其全部消息。删除后无法恢复。</p>
        <footer>
          <button ref="cancelDelete" type="button" :disabled="pending" @click="changeMode(false)">取消</button>
          <button type="submit" class="confirm" :disabled="pending">
            <Loader2 v-if="pending" :size="16" class="animate-spin" />确认删除
          </button>
        </footer>
      </template>
      <template v-else>
        <label>会话标题
          <input ref="titleInput" v-model="title" autofocus maxlength="120" autocomplete="off" :readonly="pending" />
        </label>
        <footer>
          <button type="button" class="remove" :disabled="pending" @click="changeMode(true)">
            <Trash2 :size="16" />删除
          </button>
          <button type="button" :disabled="pending" @click="close">取消</button>
          <button type="submit" class="save" :disabled="pending || !title.trim() || title.trim() === conversation.title">
            <Loader2 v-if="pending" :size="16" class="animate-spin" />保存
          </button>
        </footer>
      </template>
    </form>
  </dialog>
</template>

<style scoped>
.chat-edit {
  --dialog-bg: #fff;
  --dialog-text: #1e293b;
  --dialog-danger: #be123c;
  width: min(390px, calc(100vw - 28px));
  margin: auto;
  padding: 0;
  border: 1px solid var(--chat-border);
  border-radius: 18px;
  background: var(--dialog-bg);
  color: var(--dialog-text);
  box-shadow: 0 20px 60px #0f172a33;
}
:global(html.dark .chat-edit) {
  --dialog-bg: #172336;
  --dialog-text: #f1f5f9;
  --dialog-danger: #fda4af;
}
.chat-edit::backdrop { background: #0f172a66; }
.chat-edit :deep(.app-toast-region--anchored) {
  position: fixed;
  top: max(12px, env(safe-area-inset-top));
  bottom: auto;
  max-width: calc(100vw - 28px);
}
form { padding: 12px 18px 18px; }
header, footer, button { display: flex; align-items: center; gap: 6px; }
header { justify-content: space-between; margin: 0 -10px 12px 0; }
h2 { margin: 0; font-size: 17px; font-weight: 750; }
p { margin: 0; overflow-wrap: anywhere; font-size: 14px; line-height: 1.7; }
label { display: grid; gap: 6px; font-size: 13px; }
input {
  min-width: 0;
  width: 100%;
  height: 44px;
  border: 1px solid var(--chat-border);
  border-radius: 10px;
  background: transparent;
  color: inherit;
  padding-inline: 10px;
  font-size: 16px;
}
footer { justify-content: flex-end; margin-top: 20px; }
button {
  justify-content: center;
  min-height: 44px;
  min-width: 44px;
  border: 0;
  border-radius: 10px;
  padding: 0 14px;
  background: transparent;
  color: inherit;
  font-size: 14px;
  font-weight: 650;
  cursor: pointer;
}
button:hover:not(:disabled) { box-shadow: inset 0 0 0 1px var(--chat-border); }
button:disabled { opacity: .55; cursor: default; }
button:focus-visible, input:focus { outline: 2px solid #0d9488; outline-offset: 1px; }
.remove { margin-right: auto; padding-inline: 6px; color: var(--dialog-danger); }
.confirm { background: #be123c; color: #fff; }
.save { background: #0f766e; color: white; }
</style>
