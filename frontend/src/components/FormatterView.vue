<script setup>
import { computed, nextTick, ref } from "vue";
import { ArrowRight, Check, Copy, FileCode2, Play, Sparkles, Trash2 } from "@lucide/vue";
import { formatCode } from "../utils/formatCode.js";
import { useAppToastSource } from "../utils/appToast.js";

const formatTypes = [
  { key: "html", label: "HTML", extension: ".html" },
  { key: "json", label: "JSON", extension: ".json" },
  { key: "javascript", label: "JavaScript", extension: ".js" },
  { key: "xml", label: "XML", extension: ".xml" },
  { key: "sql", label: "SQL", extension: ".sql" },
  { key: "java", label: "Java", extension: ".java" }
];

const samples = {
  html: '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>格式化示例</title></head><body><main class="page"><h1>你好，Ma!</h1><p>这是一段待格式化的 HTML。</p></main></body></html>',
  json: '{"project":"Ma\'s妙妙屋","features":["HTML","JSON","JavaScript","XML","SQL"],"settings":{"theme":"light","indent":2},"enabled":true}',
  javascript: 'const tools=["HTML","JSON","JavaScript","XML","SQL"];function describe(name){return {name,enabled:true,createdAt:new Date().toISOString()}};console.log(tools.map(describe));',
  xml: '<?xml version="1.0" encoding="UTF-8"?><workspace name="Ma\'s妙妙屋"><formatter type="xml" enabled="true"><indent>2</indent><theme>light</theme></formatter></workspace>',
  sql: 'select u.id,u.name,count(o.id) as order_count from users u left join orders o on o.user_id=u.id where u.status="active" group by u.id,u.name order by order_count desc;',
  java: 'public class HelloWorld { public static void main(String[] args) { System.out.println("Hello, World!"); } }'
};

const activeType = ref("html");
const source = ref("");
const result = ref("");
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "formatter-error" });
const isFormatting = ref(false);
const copied = ref(false);
const sourceEditor = ref(null);
let copiedTimerId = 0;

const activeFormat = computed(() => {
  return formatTypes.find((item) => item.key === activeType.value) ?? formatTypes[0];
});

const sourceCount = computed(() => source.value.length);
const resultCount = computed(() => result.value.length);

function selectType(type) {
  activeType.value = type;
  source.value = "";
  result.value = "";
  errorMessage.value = "";
  copied.value = false;
  void nextTick(() => sourceEditor.value?.focus());
}

function fillSample() {
  source.value = samples[activeType.value];
  result.value = "";
  errorMessage.value = "";
  copied.value = false;
  void nextTick(() => sourceEditor.value?.focus());
}

function clearContent() {
  source.value = "";
  result.value = "";
  errorMessage.value = "";
  copied.value = false;
  void nextTick(() => sourceEditor.value?.focus());
}

function getFriendlyError(error) {
  const rawMessage = error instanceof Error ? error.message : String(error || "未知错误");
  const conciseMessage = rawMessage.split(/\r?\n/)[0];
  return `无法格式化 ${activeFormat.value.label}：${conciseMessage}`;
}

async function handleFormat() {
  if (!source.value.trim()) {
    result.value = "";
    errorMessage.value = "请先在左侧输入需要格式化的内容。";
    sourceEditor.value?.focus();
    return;
  }

  isFormatting.value = true;
  errorMessage.value = "";
  copied.value = false;

  try {
    result.value = await formatCode(activeType.value, source.value);
  } catch (error) {
    result.value = "";
    errorMessage.value = getFriendlyError(error);
  } finally {
    isFormatting.value = false;
  }
}

async function writeClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // 部分内嵌浏览器会拒绝剪贴板权限，继续使用兼容方案。
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copiedSuccessfully = document.execCommand("copy");
  textarea.remove();

  if (!copiedSuccessfully) {
    throw new Error("浏览器未允许复制操作。");
  }
}

async function copyResult() {
  if (!result.value) {
    errorMessage.value = "请先完成格式化，再复制结果。";
    return;
  }

  try {
    await writeClipboard(result.value);
    errorMessage.value = "";
    copied.value = true;
    window.clearTimeout(copiedTimerId);
    copiedTimerId = window.setTimeout(() => {
      copied.value = false;
    }, 1800);
  } catch {
    errorMessage.value = "复制失败，请选中右侧内容后手动复制。";
  }
}

function handleEditorKeydown(event) {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    void handleFormat();
  }
}
</script>

<template>
  <section class="formatter-page">
    <div class="formatter-toolbar">
      <div class="format-tabs" role="tablist" aria-label="格式类型">
        <button
          v-for="item in formatTypes"
          :key="item.key"
          class="format-tab"
          :class="{ active: activeType === item.key }"
          type="button"
          role="tab"
          :aria-selected="activeType === item.key"
          @click="selectType(item.key)"
        >
          {{ item.label }}
        </button>
      </div>

      <div class="formatter-actions">
        <button class="formatter-button secondary" type="button" @click="fillSample">
          <Sparkles :size="16" stroke-width="2" />
          填充示例
        </button>
        <button class="formatter-button secondary" type="button" @click="clearContent">
          <Trash2 :size="16" stroke-width="2" />
          清空
        </button>
        <button class="formatter-button primary" type="button" :disabled="isFormatting" @click="handleFormat">
          <span v-if="isFormatting" class="loading loading-spinner loading-xs"></span>
          <Play v-else :size="16" fill="currentColor" stroke-width="2" />
          {{ isFormatting ? "格式化中" : "开始格式化" }}
        </button>
      </div>
    </div>

    <div class="formatter-workbench">
      <section class="editor-panel">
        <header class="editor-header">
          <div class="editor-title">
            <span class="editor-icon source"><FileCode2 :size="17" stroke-width="2" /></span>
            <div>
              <h2>格式化前</h2>
              <p>输入原始 {{ activeFormat.label }} 内容</p>
            </div>
          </div>
          <span class="file-extension">{{ activeFormat.extension }}</span>
        </header>

        <textarea
          ref="sourceEditor"
          v-model="source"
          class="code-editor"
          :placeholder="`在这里粘贴 ${activeFormat.label} 内容…`"
          spellcheck="false"
          aria-label="格式化前的内容"
          @keydown="handleEditorKeydown"
        ></textarea>

        <footer class="editor-footer">
          <span>{{ sourceCount.toLocaleString() }} 个字符</span>
          <span>Ctrl / ⌘ + Enter 格式化</span>
        </footer>
      </section>

      <div class="format-direction" aria-hidden="true">
        <ArrowRight :size="18" stroke-width="2.2" />
      </div>

      <section class="editor-panel output-panel">
        <header class="editor-header">
          <div class="editor-title">
            <span class="editor-icon result"><Check :size="17" stroke-width="2.2" /></span>
            <div>
              <h2>格式化后</h2>
              <p>规整、清晰，可直接使用</p>
            </div>
          </div>
          <button
            class="copy-button"
            :class="{ copied }"
            type="button"
            :disabled="!result"
            @click="copyResult"
          >
            <Check v-if="copied" :size="16" stroke-width="2.4" />
            <Copy v-else :size="16" stroke-width="2" />
            {{ copied ? "已复制" : "一键复制" }}
          </button>
        </header>

        <textarea
          :value="result"
          class="code-editor result-editor"
          placeholder="格式化结果会显示在这里…"
          readonly
          spellcheck="false"
          aria-label="格式化后的内容"
        ></textarea>

        <footer class="editor-footer">
          <span>{{ resultCount.toLocaleString() }} 个字符</span>
          <span>{{ result ? "格式化完成" : "等待格式化" }}</span>
        </footer>
      </section>
    </div>
  </section>
</template>
