<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { EditorContent, useEditor } from "@tiptap/vue-3";
import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Color, TextStyle } from "@tiptap/extension-text-style";
import { Bold, Italic, Underline, List, ListOrdered, Undo2, Redo2, Eraser, ALargeSmall, ListTree, X } from "@lucide/vue";
const props = defineProps({ content: { type: Object, required: true }, readonly: Boolean, disabled: Boolean });
const emit = defineEmits(["change", "composition"]);
const transactionCount = ref(0);
const moreTools = ref(false);
const outlineOpen = ref(false);
const editorRoot = ref(null);
const outlinePanel = ref(null);
const compactOutline = ref(true);
const outlineRoot = ref(null);
const outlineTrigger = ref(null);
const contentRef = ref(null);
let outlineResizeObserver;
let editorResizeObserver;
let caretFrame = 0;
function revealCaret() {
  cancelAnimationFrame(caretFrame);
  caretFrame = requestAnimationFrame(() => {
    const instance = editor.value;
    const scroller = contentRef.value?.$el;
    if (!scroller || !instance?.isFocused || instance.view.composing) return;
    const caret = instance.view.coordsAtPos(instance.state.selection.head);
    const bounds = scroller.getBoundingClientRect();
    // 只滚动正文，保留选区和输入法状态，不把整个页面拉离顶部。
    if (caret.bottom > bounds.bottom - 12) scroller.scrollTop += caret.bottom - bounds.bottom + 12;
    else if (caret.top < bounds.top + 12) scroller.scrollTop += caret.top - bounds.top - 12;
  });
}
const paragraphAfterHeading = Extension.create({
  name: "paragraphAfterHeading", priority: 1100,
  addKeyboardShortcuts() {
    return { Enter: () => {
      const { selection } = this.editor.state;
      if (this.editor.view.composing || !selection.empty || !this.editor.isActive("heading") || selection.$from.parentOffset !== selection.$from.parent.content.size) return false;
      return this.editor.chain().splitBlock().setParagraph().run();
    } };
  }
});
const editor = useEditor({
  content: props.content, editable: !props.readonly && !props.disabled,
  extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: false, code: false, codeBlock: false }), TextStyle, Color, paragraphAfterHeading],
  enableInputRules: false,
  enablePasteRules: false,
  editorProps: {
    attributes: { class: "note-prose", role: "textbox", "aria-label": "笔记正文", "aria-multiline": "true", spellcheck: "false" },
    handleDOMEvents: {
      compositionstart: () => { emit("composition", true); return false; },
      compositionend: () => { emit("composition", false); return false; }
    }
  },
  onUpdate: ({ editor: instance }) => emit("change", instance.getJSON()),
  onTransaction: () => { transactionCount.value++; }
});
const headingLevel = computed(() => {
  void transactionCount.value;
  return editor.value?.isActive("heading") ? String(editor.value.getAttributes("heading").level) : "0";
});
const currentColor = computed(() => {
  void transactionCount.value;
  let color = editor.value?.getAttributes("textStyle").color?.toLowerCase() || "";
  const rgb = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(color);
  if (rgb) color = `#${rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, "0")).join("")}`;
  return ["", "#dc2626", "#2563eb", "#0d9488", "#9333ea"].includes(color) ? color : "custom";
});
const isEmpty = computed(() => { void transactionCount.value; return editor.value?.isEmpty ?? true; });
const headings = computed(() => {
  void transactionCount.value;
  const entries = [];
  editor.value?.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading" && [1, 2, 3].includes(node.attrs.level)) {
      entries.push({ pos, level: node.attrs.level, text: node.textContent.trim() || "未命名标题" });
    }
  });
  return entries;
});
function closeOutline(restoreFocus = false) {
  if (outlinePanel.value?.open) outlinePanel.value.close();
  outlineOpen.value = false;
  if (restoreFocus) outlineTrigger.value?.focus({ preventScroll: true });
}
function toggleOutline() {
  if (outlineOpen.value) { closeOutline(true); return; }
  if (compactOutline.value) moreTools.value = false;
  outlineOpen.value = true;
}
function toggleMoreTools() {
  if (compactOutline.value) closeOutline();
  moreTools.value = !moreTools.value;
}
watch([outlineOpen, compactOutline], async ([open, compact]) => {
  await nextTick();
  if (open && compact && outlineOpen.value && compactOutline.value && !outlinePanel.value?.open) outlinePanel.value?.showModal();
});
function closeOnBackdrop(event) {
  if (!compactOutline.value || event.target !== outlinePanel.value) return;
  const rect = outlinePanel.value.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeOutline(true);
}
async function jumpToHeading(pos) {
  const target = editor.value?.view.nodeDOM(pos);
  if (compactOutline.value) closeOutline(true);
  await nextTick();
  const scroller = contentRef.value?.$el;
  if (!target || !scroller) return;
  const top = scroller.scrollTop + target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
  scroller.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}
function dismissOutline(event) {
  if (compactOutline.value && !outlineRoot.value?.contains(event.target) && !outlinePanel.value?.contains(event.target)) closeOutline();
}
function outlineFocusLeft(event) {
  if (compactOutline.value && !outlineRoot.value?.contains(event.relatedTarget) && !outlinePanel.value?.contains(event.relatedTarget)) closeOutline();
}
onMounted(() => {
  document.addEventListener("pointerdown", dismissOutline);
  outlineResizeObserver = new ResizeObserver(([entry]) => { compactOutline.value = entry.contentRect.width <= 720; });
  outlineResizeObserver.observe(editorRoot.value);
  editorResizeObserver = new ResizeObserver(revealCaret);
  if (contentRef.value?.$el) editorResizeObserver.observe(contentRef.value.$el);
});
onBeforeUnmount(() => { document.removeEventListener("pointerdown", dismissOutline); outlineResizeObserver?.disconnect(); editorResizeObserver?.disconnect(); cancelAnimationFrame(caretFrame); });
function active(name) { void transactionCount.value; return editor.value?.isActive(name) || false; }
function heading(event) {
  const level = Number(event.target.value);
  if (level) editor.value?.chain().focus().setHeading({ level }).run();
  else editor.value?.chain().focus().setParagraph().run();
}
function color(event) {
  if (event.target.value) editor.value?.chain().focus().setColor(event.target.value).run();
  else editor.value?.chain().focus().unsetColor().run();
}
// A temporary interaction lock must not emit a content update or enter the save queue.
watch(() => props.readonly || props.disabled, value => editor.value?.setEditable(!value, false));
</script>

<template>
  <div ref="editorRoot" class="note-editor" :class="{ 'is-outline-compact': compactOutline }" @keydown.esc="outlineOpen && closeOutline(true)">
    <div class="note-controls">
    <fieldset v-if="!readonly && editor" class="note-toolbar" :class="{ 'show-more-tools': moreTools }" :disabled="disabled" aria-label="正文排版">
      <div class="note-toolbar-primary">
      <select :value="headingLevel" aria-label="段落样式" @change="heading">
        <option value="0">正文</option><option value="1">一级标题</option><option value="2">二级标题</option><option value="3">三级标题</option>
      </select>
      <button type="button" title="加粗（Ctrl/Cmd+B）" aria-label="加粗" :aria-pressed="active('bold')" @mousedown.prevent @click="editor.chain().focus().toggleBold().run()"><Bold :size="17" /></button>
      <button type="button" title="无序列表" aria-label="无序列表" :aria-pressed="active('bulletList')" @mousedown.prevent @click="editor.chain().focus().toggleBulletList().run()"><List :size="18" /></button>
      <button class="note-more" type="button" title="更多排版工具" aria-label="更多排版工具" :aria-expanded="moreTools" @mousedown.prevent @click="toggleMoreTools"><ALargeSmall :size="19" /></button>
      </div>
      <div class="note-toolbar-extra">
      <div class="note-extra-format">
      <button class="note-secondary" type="button" title="斜体" aria-label="斜体" :aria-pressed="active('italic')" @mousedown.prevent @click="editor.chain().focus().toggleItalic().run()"><Italic :size="17" /></button>
      <button class="note-secondary" type="button" title="下划线" aria-label="下划线" :aria-pressed="active('underline')" @mousedown.prevent @click="editor.chain().focus().toggleUnderline().run()"><Underline :size="17" /></button>
      <select class="note-color note-secondary" :value="currentColor" aria-label="文字颜色" @change="color">
        <option value="">默认</option><option value="#dc2626">红色</option><option value="#2563eb">蓝色</option><option value="#0d9488">青色</option><option value="#9333ea">紫色</option>
        <option v-if="currentColor === 'custom'" value="custom" disabled>其他颜色</option>
      </select>
      <button class="note-secondary" type="button" title="编号列表" aria-label="编号列表" :aria-pressed="active('orderedList')" @mousedown.prevent @click="editor.chain().focus().toggleOrderedList().run()"><ListOrdered :size="18" /></button>
      </div>
      <div class="note-extra-history">
      <button class="note-secondary" type="button" title="撤销（Ctrl/Cmd+Z）" aria-label="撤销" :disabled="!editor.can().undo()" @mousedown.prevent @click="editor.chain().focus().undo().run()"><Undo2 :size="17" /><span>撤销</span></button>
      <button class="note-secondary" type="button" title="重做" aria-label="重做" :disabled="!editor.can().redo()" @mousedown.prevent @click="editor.chain().focus().redo().run()"><Redo2 :size="17" /><span>重做</span></button>
      <button class="note-secondary" type="button" title="清除所选内容格式" aria-label="清除所选内容格式" @mousedown.prevent @click="editor.chain().focus().unsetAllMarks().clearNodes().run()"><Eraser :size="17" /><span>清除格式</span></button>
      </div>
      </div>
    </fieldset>
      <div ref="outlineRoot" class="note-outline" @focusout="outlineFocusLeft">
        <button ref="outlineTrigger" type="button" class="note-outline-trigger" aria-label="笔记目录" :aria-expanded="outlineOpen" :disabled="disabled" @click="toggleOutline"><ListTree :size="17" /><span>目录</span></button>
      </div>
    </div>
    <div class="note-editor-body">
      <EditorContent ref="contentRef" :editor="editor" class="note-editor-content" :class="{ 'is-empty': isEmpty, 'is-readonly': readonly }" />
        <component :is="compactOutline ? 'dialog' : 'nav'" v-if="outlineOpen" ref="outlinePanel" class="note-outline-panel" :class="{ 'note-outline-sheet': compactOutline }" aria-label="标题目录" @focusout="outlineFocusLeft" @cancel.prevent="closeOutline(true)" @click="closeOnBackdrop">
          <div class="note-outline-header"><strong>本文目录</strong><button type="button" aria-label="关闭目录" @click="closeOutline(true)"><X :size="16" /></button></div>
          <ol v-if="headings.length">
            <li v-for="item in headings" :key="item.pos">
              <button type="button" :class="`note-outline-depth-${item.level}`" :style="{ paddingLeft: `${12 + (item.level - 1) * 14}px` }" :aria-label="`${item.level}级标题：${item.text}`" @click="jumpToHeading(item.pos)">{{ item.text }}</button>
            </li>
          </ol>
          <p v-else>暂无标题。将正文的段落样式设为一级、二级或三级标题，即可在这里快速跳转。</p>
        </component>
    </div>
  </div>
</template>

<style scoped>
.note-editor { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.note-editor-body { position: relative; display: flex; flex: 1; min-height: 0; min-width: 0; }
.note-controls { position: relative; display: flex; flex: 0 0 auto; align-items: flex-start; min-width: 0; border-bottom: 1px solid var(--note-border); }
.note-toolbar { display: flex; flex: 1; min-width: 0; margin: 0; flex-wrap: wrap; align-items: center; gap: 4px; padding: 8px 16px; border: 0; }
.note-toolbar-primary, .note-toolbar-extra, .note-extra-format, .note-extra-history { display: contents; }
.note-extra-history span { display: none; }
.note-outline { margin-left: auto; flex-shrink: 0; padding: 8px 8px 8px 0; }
.note-outline button, .note-outline-panel button { color: var(--note-text); background: transparent; border: 0; border-radius: 6px; cursor: pointer; }
.note-outline button:hover, .note-outline-trigger[aria-expanded="true"], .note-outline-panel button:hover { color: var(--note-accent); background: var(--note-soft); }
.note-outline button:focus-visible, .note-outline-panel button:focus-visible { outline: 2px solid var(--note-accent); outline-offset: -2px; }
.note-outline button:disabled { opacity: .35; cursor: default; }
.note-outline-trigger { display: flex; align-items: center; justify-content: center; gap: 4px; min-height: 40px; padding: 0 8px; font-size: 13px; }
.note-outline-panel { flex: 0 0 208px; min-width: 0; display: flex; flex-direction: column; align-self: stretch; margin: 20px 16px 20px 0; padding-left: 16px; overflow: hidden; border-left: 1px solid var(--note-border); color: var(--note-text); background: var(--note-surface); }
.note-outline-header { display: flex; align-items: center; flex-shrink: 0; min-height: 36px; padding-left: 12px; margin-bottom: 4px; color: var(--note-muted); font-size: 12px; }
.note-outline-header strong { font-weight: 500; letter-spacing: .08em; }
.note-outline-header button { display: grid; place-items: center; margin-left: auto; width: 36px; height: 36px; color: var(--note-muted); }
.note-outline-panel ol { list-style: none; margin: 0; padding: 0; overflow-y: auto; overscroll-behavior: contain; }
.note-outline-panel li + li { margin-top: 2px; }
.note-outline-panel li button { display: block; width: 100%; min-height: 34px; padding: 7px 10px; text-align: left; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; transition: color .15s, background-color .15s; }
.note-outline-panel .note-outline-depth-1 { font-weight: 600; }
.note-outline-panel .note-outline-depth-3 { color: var(--note-muted); }
.note-outline-panel p { margin: 0; padding: 8px 12px; font-size: 13px; line-height: 1.7; color: var(--note-muted); }
.is-outline-compact .note-outline-panel { position: fixed; z-index: 40; inset: auto 0 0; box-sizing: border-box; width: 100%; max-width: 560px; max-height: min(60dvh, 480px); margin: 0 auto; padding: 8px 16px calc(12px + env(safe-area-inset-bottom)); border: 0; border-top: 1px solid var(--note-border); border-radius: 18px 18px 0 0; box-shadow: 0 -8px 32px rgb(0 0 0 / .12); }
.note-outline-sheet::backdrop { background: rgb(15 23 42 / .24); }
.is-outline-compact .note-outline-header { padding-left: 12px; margin-bottom: 4px; color: var(--note-text); font-size: 15px; }
.is-outline-compact .note-outline-header strong { font-weight: 600; letter-spacing: 0; }
.is-outline-compact .note-outline-header button { width: 44px; height: 44px; }
.is-outline-compact .note-outline-panel li button { min-height: 44px; font-size: 15px; }
@media (prefers-reduced-motion: reduce) { .note-outline-panel li button { transition: none; } }
.note-toolbar button, .note-toolbar select { min-height: 40px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--note-text); cursor: pointer; transition: background-color .18s ease, color .18s ease, border-color .18s ease; }
.note-toolbar button { display: inline-flex; align-items: center; justify-content: center; min-width: 40px; }
.note-toolbar select { max-width: 120px; padding: 0 6px; background: var(--note-surface); font-size: 13px; }
.note-toolbar option { background: var(--note-surface); color: var(--note-text); }
.note-toolbar button:hover, .note-toolbar button[aria-pressed="true"] { background: var(--note-soft); color: var(--note-accent); }
.note-toolbar button:disabled { opacity: .35; cursor: default; }
.note-toolbar .note-more { display: none; }
.note-toolbar :focus-visible { outline: 2px solid var(--note-accent); outline-offset: 1px; }
.note-editor-content { flex: 1; min-width: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.note-editor-content :deep(.note-prose) { min-height: 100%; padding: 24px clamp(16px, 4vw, 56px) 80px; color: var(--note-text); font-size: 16px; line-height: 1.8; overflow-wrap: anywhere; outline: none; }
/* 预设文字颜色仅适配显示，保留 Tiptap 原始颜色和笔记数据；覆盖其行内颜色。 */
.note-editor-content :deep(span:is([style*="color: #dc2626"], [style*="color: rgb(220, 38, 38)"])) { color: var(--note-ink-red) !important; }
.note-editor-content :deep(span:is([style*="color: #2563eb"], [style*="color: rgb(37, 99, 235)"])) { color: var(--note-ink-blue) !important; }
.note-editor-content :deep(span:is([style*="color: #0d9488"], [style*="color: rgb(13, 148, 136)"])) { color: var(--note-ink-teal) !important; }
.note-editor-content :deep(span:is([style*="color: #9333ea"], [style*="color: rgb(147, 51, 234)"])) { color: var(--note-ink-purple) !important; }
.note-editor-content :deep(.note-prose:focus-visible) { box-shadow: inset 0 0 0 2px var(--note-accent); }
.note-editor-content.is-empty:not(.is-readonly) :deep(.note-prose > p:first-child)::before { content: "在这里写下想法，可用上方工具设置标题和列表…"; float: left; height: 0; color: var(--note-muted); pointer-events: none; }
.note-editor-content :deep(p) { margin: 0 0 .7em; }
.note-editor-content :deep(h1) { font-size: 1.9em; line-height: 1.4; font-weight: 750; margin: 1em 0 .5em; }
.note-editor-content :deep(h2) { font-size: 1.5em; line-height: 1.5; font-weight: 700; margin: 1em 0 .5em; }
.note-editor-content :deep(h3) { font-size: 1.2em; line-height: 1.5; font-weight: 650; margin: 1em 0 .5em; }
.note-editor-content :deep(.note-prose > :first-child) { margin-top: 0; }
.note-editor-content :deep(ul) { list-style: disc; padding-left: 1.6em; margin: .5em 0; }
.note-editor-content :deep(ol) { list-style: decimal; padding-left: 1.6em; margin: .5em 0; }
.note-editor-content :deep(li p) { margin: 0; }
.note-editor-content :deep(blockquote) { border-left: 3px solid var(--note-accent); padding-left: 16px; margin: 16px 0; color: var(--note-muted); }
.note-editor-content :deep(hr) { border-color: var(--note-border); margin: 20px 0; }
@media (max-width: 1000px) {
  .note-outline { position: absolute; top: 0; right: 0; padding: 3px 6px 3px 0; }
  .note-outline-trigger { min-height: 44px; padding: 0 5px; }
  .note-controls { min-height: 50px; }
  .note-toolbar { display: block; padding: 3px 6px; overflow: visible; }
  .note-toolbar-primary { display: flex; align-items: center; gap: 3px; padding-right: 60px; min-width: 0; }
  .note-toolbar-extra { display: none; }
  .note-toolbar.show-more-tools .note-toolbar-extra { display: flex; flex-direction: column; gap: 2px; margin-top: 4px; padding: 4px; border-top: 1px solid var(--note-border); background: var(--note-bg); border-radius: 0 0 8px 8px; }
  .note-extra-format { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: center; gap: 4px; }
  .note-extra-history { display: grid; grid-template-columns: 1fr 1fr 1.3fr; gap: 4px; border-top: 1px solid var(--note-border); padding-top: 2px; }
  .note-extra-history span { display: inline; font-size: 12px; }
  .note-extra-history button { gap: 6px; }
  .note-toolbar button { flex: 0 0 auto; min-width: 44px; min-height: 44px; }
  .note-toolbar select { flex: 0 0 auto; min-height: 44px; }
  .note-toolbar select:first-child { width: 92px; max-width: 92px; }
  .note-toolbar .note-color { width: 100%; max-width: none; }
  .note-toolbar .note-more { display: inline-flex; }
  .note-toolbar .note-secondary { display: inline-flex; }
  .note-editor-content :deep(.note-prose) { padding: 16px 16px calc(60px + env(safe-area-inset-bottom)); }
}
@media (max-width: 1000px) {
  /* 原生 select 使用 16px，避免 iPhone 聚焦时放大工具栏。 */
  .note-toolbar select { font-size: 16px; }
  .note-controls { background: var(--note-bg); }
  .note-toolbar button[aria-pressed="true"] { box-shadow: inset 0 0 0 1px var(--note-accent); }
  .note-outline-sheet::backdrop { background: rgb(2 6 23 / .52); }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .note-editor-content :deep(.note-prose) { padding-bottom: 24px; }
  .note-editor-content :deep(h1) { font-size: 1.5em; line-height: 1.4; }
  .note-editor-content :deep(h2) { font-size: 1.3em; }
  .note-editor-content :deep(h3) { font-size: 1.15em; }
  .is-outline-compact .note-outline-panel {
    top: calc(var(--mobile-visible-top, 0px) + var(--mobile-visible-height, 100dvh));
    bottom: auto;
    transform: translateY(-100%);
    max-height: min(480px, calc(var(--mobile-visible-height, 100dvh) - 12px - env(safe-area-inset-top)));
    padding-inline: max(16px, env(safe-area-inset-left)) max(16px, env(safe-area-inset-right));
  }
  .note-outline-panel button { min-height: 44px; }
  .note-controls { max-height: max(50px, calc(var(--mobile-visible-height, 100dvh) * .3)); overflow-y: auto; }
}

</style>
