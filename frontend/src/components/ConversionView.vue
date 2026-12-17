<script setup>
import { computed, ref, watch } from "vue";
import { dismissAppToast, showAppToast, useAppToastSource } from "../utils/appToast.js";
import { useToolboxCopy } from "../utils/useToolboxCopy.js";
import {
  ArrowLeftRight,
  Binary,
  CalendarClock,
  CaseSensitive,
  Check,
  Copy,
  KeyRound,
  Languages,
  RefreshCw,
  Scale,
  WalletCards
} from "@lucide/vue";
import { getExchangeRates } from "../api/client.js";
import {
  convertIntegerBases,
  convertWeight,
  formatConversionNumber,
  numberToChinese,
  numberToChineseUpper,
  numberToRmbUpper,
  weightUnits
} from "../utils/conversion.js";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  }
});

const tools = [
  { key: "exchange", label: "汇率", title: "汇率换算", icon: WalletCards },
  { key: "weight", label: "重量", title: "重量换算", icon: Scale },
  { key: "time", label: "时间戳", title: "日期与时间戳", icon: CalendarClock },
  { key: "uppercase", label: "数字大写", title: "中文数字与人民币大写", icon: Languages },
  { key: "lettercase", label: "字母大小写", title: "英文字母大小写", icon: CaseSensitive },
  { key: "codec", label: "解密解码", title: "文本编码与解码", icon: KeyRound },
  { key: "base", label: "进制", title: "整数进制转换", icon: Binary }
];

const activeTool = ref("exchange");
const { copiedKey, copyText, resetCopy } = useToolboxCopy("conversion-copy");

const activeToolItem = computed(() => {
  return tools.find((item) => item.key === activeTool.value) ?? tools[0];
});

const panel = ref(null);
function navigateTools(event) {
  const current = tools.indexOf(activeToolItem.value);
  const targets = {
    ArrowLeft: (current + tools.length - 1) % tools.length,
    ArrowRight: (current + 1) % tools.length,
    Home: 0,
    End: tools.length - 1
  };
  const index = targets[event.key];
  if (!Number.isInteger(index) || event.altKey || event.metaKey || event.ctrlKey) return;

  event.preventDefault();
  activeTool.value = tools[index].key;
  event.currentTarget.children[index].focus();
}

watch(activeTool, () => {
  if (panel.value) panel.value.scrollTop = 0;
  resetCopy();
});

const weightAmount = ref("1");
const weightFrom = ref("kg");
const weightTo = ref("jin");
const weightResult = computed(() => {
  const result = convertWeight(weightAmount.value, weightFrom.value, weightTo.value);
  return result === null ? "" : formatConversionNumber(result);
});

function swapWeightUnits() {
  [weightFrom.value, weightTo.value] = [weightTo.value, weightFrom.value];
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function toDatetimeLocalValue(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const dateTimeInput = ref(toDatetimeLocalValue());
const dateTimeZone = ref("Asia/Shanghai");
const timestampInput = ref(String(Math.floor(Date.now() / 1000)));
const timestampUnit = ref("auto");

function parseDateTime(value, zone) {
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) {
    return null;
  }

  const [, year, month, day, hour, minute, second = "0"] = match;
  const parts = [year, month, day, hour, minute, second].map(Number);
  let milliseconds;

  if (zone === "Asia/Shanghai") {
    milliseconds = Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3] - 8, parts[4], parts[5]);
  } else if (zone === "UTC") {
    milliseconds = Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]);
  } else {
    milliseconds = new Date(
      parts[0],
      parts[1] - 1,
      parts[2],
      parts[3],
      parts[4],
      parts[5]
    ).getTime();
  }

  return Number.isFinite(milliseconds) ? milliseconds : null;
}

const dateTimestamp = computed(() => parseDateTime(dateTimeInput.value, dateTimeZone.value));
const timestampSeconds = computed(() => {
  return dateTimestamp.value === null ? "" : String(Math.floor(dateTimestamp.value / 1000));
});
const timestampMilliseconds = computed(() => {
  return dateTimestamp.value === null ? "" : String(dateTimestamp.value);
});
const timestampResults = computed(() => [
  { key: "seconds", label: "秒级时间戳", value: timestampSeconds.value },
  { key: "milliseconds", label: "毫秒级时间戳", value: timestampMilliseconds.value }
]);

function parseTimestamp(value, unit) {
  const number = Number(String(value).trim());
  if (!Number.isFinite(number)) {
    return null;
  }

  const isMilliseconds = unit === "milliseconds" || (unit === "auto" && Math.abs(number) >= 1e11);
  const milliseconds = isMilliseconds ? number : number * 1000;
  const date = new Date(milliseconds);
  return Number.isNaN(date.getTime()) ? null : date;
}

const timestampDate = computed(() => parseTimestamp(timestampInput.value, timestampUnit.value));

function formatDateInZone(date, timeZone) {
  if (!date) {
    return "";
  }

  return new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).format(date);
}

const timestampChinaTime = computed(() => formatDateInZone(timestampDate.value, "Asia/Shanghai"));
const timestampUtcTime = computed(() => formatDateInZone(timestampDate.value, "UTC"));
const timestampIsoTime = computed(() => timestampDate.value?.toISOString() || "");

function useCurrentTime() {
  resetCopy();
  const now = new Date();
  dateTimeInput.value = toDatetimeLocalValue(now);
  timestampInput.value = String(Math.floor(now.getTime() / 1000));
}

const exchangeAmount = ref("100");
const exchangeFrom = ref("USD");
const exchangeTo = ref("CNY");
const exchangeData = ref(null);
const exchangeError = ref("");
const isLoadingRates = ref(false);

const currencyOptions = computed(() => {
  if (!exchangeData.value) {
    return [];
  }

  return Object.entries(exchangeData.value.currencies || {})
    .filter(([code]) => Number.isFinite(exchangeData.value.rates?.[code]))
    .map(([code, name]) => ({ code, name }));
});

const exchangeResult = computed(() => {
  const amount = Number(exchangeAmount.value);
  const rates = exchangeData.value?.rates;
  const fromRate = rates?.[exchangeFrom.value];
  const toRate = rates?.[exchangeTo.value];

  if (!Number.isFinite(amount) || !fromRate || !toRate) {
    return "";
  }

  return formatConversionNumber((amount * toRate) / fromRate, 6);
});

const exchangeRateText = computed(() => {
  const rates = exchangeData.value?.rates;
  const fromRate = rates?.[exchangeFrom.value];
  const toRate = rates?.[exchangeTo.value];
  if (!fromRate || !toRate) {
    return "";
  }
  return `1 ${exchangeFrom.value} = ${formatConversionNumber(toRate / fromRate, 6)} ${exchangeTo.value}`;
});

const exchangeUpdatedText = computed(() => {
  if (!exchangeData.value?.updatedAt) {
    return "";
  }
  return formatDateInZone(new Date(exchangeData.value.updatedAt), "Asia/Shanghai");
});

async function loadExchangeRates(refresh = false) {
  isLoadingRates.value = true;
  exchangeError.value = "";

  try {
    exchangeData.value = await getExchangeRates(props.sessionToken, { refresh });
  } catch (error) {
    exchangeError.value = error.message || "暂时无法获取汇率，请稍后重试。";
  } finally {
    isLoadingRates.value = false;
  }
}

function swapCurrencies() {
  [exchangeFrom.value, exchangeTo.value] = [exchangeTo.value, exchangeFrom.value];
}

watch(
  activeTool,
  (tool) => {
    if (tool === "exchange" && !exchangeData.value && !isLoadingRates.value) {
      void loadExchangeRates();
    }
  },
  { immediate: true }
);

const numberInput = ref("12345.67");
const commonChinese = computed(() => numberToChinese(numberInput.value) || "");
const upperChinese = computed(() => numberToChineseUpper(numberInput.value) || "");
const rmbChinese = computed(() => numberToRmbUpper(numberInput.value) || "");

const letterCaseInput = ref("Hello Ma Light App");
const letterUppercase = computed(() => letterCaseInput.value.toUpperCase());
const letterLowercase = computed(() => letterCaseInput.value.toLowerCase());
const letterTitleCase = computed(() => {
  return letterCaseInput.value
    .toLowerCase()
    .replace(/[a-z]+/g, (word) => `${word[0].toUpperCase()}${word.slice(1)}`);
});
const letterSwapCase = computed(() => {
  return Array.from(letterCaseInput.value, (char) => {
    if (char >= "a" && char <= "z") {
      return char.toUpperCase();
    }
    if (char >= "A" && char <= "Z") {
      return char.toLowerCase();
    }
    return char;
  }).join("");
});

const codecInput = ref("SGVsbG8gTWE=");
const codecOperation = ref("base64-decode");

function createCodecResult(value = "", error = "") {
  return { value, error };
}

function bytesToBinary(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return binary;
}

function normalizeBase64(value) {
  const compact = String(value).trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const remainder = compact.length % 4;
  if (remainder === 1) {
    throw new Error("Base64 长度不合法。");
  }
  return compact.padEnd(compact.length + ((4 - remainder) % 4), "=");
}

function encodeBase64Text(value) {
  if (!value) {
    return createCodecResult();
  }

  try {
    return createCodecResult(btoa(bytesToBinary(new TextEncoder().encode(value))));
  } catch {
    return createCodecResult("", "暂时无法编码当前内容。");
  }
}

function decodeBase64Text(value) {
  if (!value) {
    return createCodecResult();
  }

  try {
    const binary = atob(normalizeBase64(value));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return createCodecResult(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    return createCodecResult("", error.message || "请输入有效的 UTF-8 Base64 文本。");
  }
}

function encodeUrlText(value) {
  if (!value) {
    return createCodecResult();
  }

  try {
    return createCodecResult(encodeURIComponent(value));
  } catch {
    return createCodecResult("", "暂时无法进行 URL 编码。");
  }
}

function decodeUrlText(value) {
  if (!value) {
    return createCodecResult();
  }

  try {
    return createCodecResult(decodeURIComponent(value.replace(/\+/g, " ")));
  } catch {
    return createCodecResult("", "URL 编码格式不合法。");
  }
}

function decodeIso88591Mojibake(value) {
  if (!value) {
    return createCodecResult();
  }

  try {
    const bytes = new Uint8Array(value.length);
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      if (code > 255) {
        throw new Error("输入中包含无法按 ISO-8859-1 映射的字符。");
      }
      bytes[index] = code;
    }
    return createCodecResult(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    return createCodecResult("", error.message || "无法还原为有效 UTF-8 文本。");
  }
}

const codecOperationOptions = [
  {
    key: "base64-decode",
    label: "Base64 解码",
    description: "将 Base64 文本解码为 UTF-8 明文",
    placeholder: "例如：5L2g5aW9",
    helper: "适合处理 Base64 编码后的 UTF-8 文本，支持中文等 Unicode 内容。",
    run: decodeBase64Text
  },
  {
    key: "base64-encode",
    label: "Base64 编码",
    description: "将明文编码为 Base64",
    placeholder: "例如：你好",
    helper: "按 UTF-8 字节编码为 Base64，可直接处理中文、英文和符号。",
    run: encodeBase64Text
  },
  {
    key: "url-decode",
    label: "URL 解码",
    description: "还原 URL 百分号编码文本",
    placeholder: "例如：Hello%20Ma%2B%E4%BD%A0%E5%A5%BD",
    helper: "使用 decodeURIComponent 解码，并按查询参数习惯将 + 还原为空格。",
    run: decodeUrlText
  },
  {
    key: "url-encode",
    label: "URL 编码",
    description: "将文本转为 URL 安全文本",
    placeholder: "例如：Hello Ma+你好",
    helper: "使用 encodeURIComponent 编码，适合查询参数或路径片段中的文本。",
    run: encodeUrlText
  },
  {
    key: "iso-8859-1-decode",
    label: "ISO-8859-1 乱码还原",
    description: "还原 UTF-8 被 ISO-8859-1 错读后的乱码",
    placeholder: "例如：ä½ å¥½",
    helper: "用于把 UTF-8 字节被误按 ISO-8859-1 显示出的乱码还原为中文等原文。",
    run: decodeIso88591Mojibake
  }
];

const activeCodecOperation = computed(() => {
  return codecOperationOptions.find((item) => item.key === codecOperation.value) ?? codecOperationOptions[0];
});
const codecResult = computed(() => activeCodecOperation.value.run(codecInput.value));
const codecResultCopyKey = computed(() => `codec-${activeCodecOperation.value.key}`);

const baseInput = ref("255");
const sourceBase = ref(10);
const baseResult = computed(() => convertIntegerBases(baseInput.value, sourceBase.value));
const baseOptions = [
  { value: 2, label: "二进制" },
  { value: 10, label: "十进制" },
  { value: 16, label: "十六进制" }
];

const textResults = computed(() => {
  switch (activeTool.value) {
    case "uppercase":
      return [
        { key: "common", label: "中文数字", value: commonChinese.value },
        { key: "upper", label: "中文大写", value: upperChinese.value },
        { key: "rmb", label: "人民币大写", value: rmbChinese.value }
      ];
    case "lettercase":
      return [
        { key: "letter-upper", label: "全部大写", value: letterUppercase.value },
        { key: "letter-lower", label: "全部小写", value: letterLowercase.value },
        { key: "letter-title", label: "单词首字母大写", value: letterTitleCase.value },
        { key: "letter-swap", label: "大小写反转", value: letterSwapCase.value }
      ];
    case "codec":
      return [{ key: codecResultCopyKey.value, label: activeCodecOperation.value.label, value: codecResult.value.value }];
    case "base":
      return [
        { key: "binary", label: "二进制", value: baseResult.value?.binary },
        { key: "decimal", label: "十进制", value: baseResult.value?.decimal },
        { key: "hex", label: "十六进制", value: baseResult.value?.hexadecimal }
      ];
    default:
      return [];
  }
});

useAppToastSource(computed(() => activeTool.value === "exchange" ? exchangeError.value : ""), {
  type: "error", key: "conversion-rates"
});

const inputError = computed(() => {
  if (activeTool.value === "time" && !timestampDate.value) return "请输入有效时间戳。";
  if (activeTool.value === "uppercase" && numberInput.value.trim() && !commonChinese.value) return "请输入有效数字。";
  if (activeTool.value === "base" && baseInput.value.trim() && !baseResult.value) return "输入内容与所选进制不匹配。";
  if (activeTool.value === "codec") return codecResult.value.error;
  return "";
});

// 给负号、进制前缀和未完成的编码留出输入时间。
watch(inputError, (message, previous, onCleanup) => {
  if (!message) return;
  const key = "conversion-input";
  const timer = window.setTimeout(() => showAppToast(message, { type: "error", key }), 600);
  onCleanup(() => {
    window.clearTimeout(timer);
    dismissAppToast(key);
  });
});
</script>

<template>
  <section class="converter-page toolbox-page">
    <div class="converter-tool-tabs toolbox-tabs" role="tablist" aria-label="转化类型" @keydown="navigateTools">
      <button
        v-for="tool in tools"
        :id="`conversion-tab-${tool.key}`"
        :key="tool.key"
        class="converter-tool-tab"
        type="button"
        role="tab"
        aria-controls="conversion-panel"
        :aria-selected="activeTool === tool.key"
        :tabindex="activeTool === tool.key ? 0 : -1"
        @click="activeTool = tool.key"
      >
        <component :is="tool.icon" :size="16" aria-hidden="true" />
        <span>{{ tool.label }}</span>
      </button>
    </div>

    <section
      id="conversion-panel"
      ref="panel"
      class="converter-panel"
      role="tabpanel"
      :aria-labelledby="`conversion-tab-${activeTool}`"
      @input="resetCopy"
    >
      <div v-if="activeTool === 'weight'" class="converter-content">
        <div class="converter-form-card">
          <h2>{{ activeToolItem.title }}</h2>
          <label class="converter-field">
            <span>重量</span>
            <input v-model="weightAmount" class="converter-input" type="number" step="any" placeholder="请输入重量" />
          </label>

          <div class="converter-pair-row">
            <label class="converter-field">
              <span>从</span>
              <select v-model="weightFrom" class="converter-select">
                <option v-for="unit in weightUnits" :key="unit.key" :value="unit.key">{{ unit.label }}</option>
              </select>
            </label>
            <button class="converter-swap-button" type="button" aria-label="交换重量单位" @click="swapWeightUnits">
              <ArrowLeftRight :size="18" stroke-width="2" />
            </button>
            <label class="converter-field">
              <span>转为</span>
              <select v-model="weightTo" class="converter-select">
                <option v-for="unit in weightUnits" :key="unit.key" :value="unit.key">{{ unit.label }}</option>
              </select>
            </label>
          </div>
        </div>

        <div class="converter-result-hero">
          <span>转换结果</span>
          <strong>{{ weightResult || "请输入有效数值" }}</strong>
          <p v-if="weightResult">{{ weightUnits.find((unit) => unit.key === weightTo)?.label }}</p>
        </div>
      </div>

      <div v-else-if="activeTool === 'time'" class="converter-content" :aria-label="activeToolItem.title" role="group">
        <section class="converter-form-card">
          <div class="converter-section-heading">
            <h2>日期转时间戳</h2>
            <button class="converter-text-button toolbox-inline" type="button" @click="useCurrentTime">使用当前时间</button>
          </div>
          <label class="converter-field">
            <span>日期与时间</span>
            <input v-model="dateTimeInput" class="converter-input" type="datetime-local" step="1" />
          </label>
          <label class="converter-field">
            <span>输入时区</span>
            <select v-model="dateTimeZone" class="converter-select">
              <option value="Asia/Shanghai">中国标准时间 (UTC+8)</option>
              <option value="local">浏览器本地时区</option>
              <option value="UTC">协调世界时 (UTC)</option>
            </select>
          </label>
          <div class="converter-result-list">
            <button
              v-for="item in timestampResults"
              :key="item.key"
              type="button"
              :disabled="!item.value"
              :class="{ 'is-copied': copiedKey === item.key }"
              @click="copyText(item.key, item.value)"
            >
              <span>{{ item.label }}</span><strong>{{ item.value || "-" }}</strong>
              <span class="sr-only" aria-live="polite">{{ copiedKey === item.key ? "已复制" : "复制" }}</span>
              <Check v-if="copiedKey === item.key" :size="16" aria-hidden="true" />
              <Copy v-else :size="16" aria-hidden="true" />
            </button>
          </div>
        </section>

        <section class="converter-form-card">
          <div class="converter-section-heading"><h2>时间戳转日期</h2></div>
          <div class="timestamp-input-row">
            <label class="converter-field">
              <span>时间戳</span>
              <input v-model="timestampInput" class="converter-input" inputmode="numeric" :aria-invalid="!!inputError" placeholder="10 或 13 位时间戳" />
            </label>
            <label class="converter-field">
              <span>单位</span>
              <select v-model="timestampUnit" class="converter-select">
                <option value="auto">自动识别</option>
                <option value="seconds">秒</option>
                <option value="milliseconds">毫秒</option>
              </select>
            </label>
          </div>
          <div class="date-result-stack">
            <div><span>中国标准时间</span><strong>{{ timestampChinaTime || "-" }}</strong></div>
            <div><span>UTC</span><strong>{{ timestampUtcTime || "-" }}</strong></div>
            <div><span>ISO 8601</span><strong>{{ timestampIsoTime || "-" }}</strong></div>
          </div>
        </section>
      </div>

      <div v-else-if="activeTool === 'exchange'" class="converter-content">
        <div class="converter-form-card">
          <div class="converter-section-heading">
            <h2>{{ activeToolItem.title }}</h2>
            <button class="converter-refresh-button toolbox-inline" type="button" :disabled="isLoadingRates" :aria-busy="isLoadingRates" @click="loadExchangeRates(true)">
              <RefreshCw :size="15" :class="{ spinning: isLoadingRates }" />
              {{ isLoadingRates ? "刷新中" : "刷新汇率" }}
            </button>
          </div>
          <label class="converter-field">
            <span>金额</span>
            <input v-model="exchangeAmount" class="converter-input" type="number" step="any" placeholder="请输入金额" />
          </label>
          <div class="converter-pair-row">
            <label class="converter-field">
              <span>从</span>
              <select v-model="exchangeFrom" class="converter-select" :disabled="!exchangeData">
                <option v-for="currency in currencyOptions" :key="currency.code" :value="currency.code">
                  {{ currency.code }} · {{ currency.name }}
                </option>
              </select>
            </label>
            <button class="converter-swap-button" type="button" aria-label="交换币种" @click="swapCurrencies">
              <ArrowLeftRight :size="18" stroke-width="2" />
            </button>
            <label class="converter-field">
              <span>转为</span>
              <select v-model="exchangeTo" class="converter-select" :disabled="!exchangeData">
                <option v-for="currency in currencyOptions" :key="currency.code" :value="currency.code">
                  {{ currency.code }} · {{ currency.name }}
                </option>
              </select>
            </label>
          </div>
        </div>

        <div class="converter-result-hero exchange-result-hero" :aria-busy="isLoadingRates">
          <span>{{ exchangeAmount || "0" }} {{ exchangeFrom }}</span>
          <strong>{{ exchangeResult ? `${exchangeResult} ${exchangeTo}` : "等待汇率数据" }}</strong>
          <p>{{ exchangeRateText }}</p>
          <footer v-if="exchangeData">
            <span>更新时间：{{ exchangeUpdatedText }}</span>
            <a :href="exchangeData.source.url" target="_blank" rel="noreferrer">数据源：{{ exchangeData.source.name }}</a>
            <span v-if="exchangeData.stale" class="stale-rate">缓存数据</span>
          </footer>
        </div>
      </div>

      <div v-else class="converter-content" :class="`${activeTool}-layout`">
        <div class="converter-form-card">
          <h2>{{ activeToolItem.title }}</h2>
          <label v-if="activeTool === 'uppercase'" class="converter-field">
            <span>数字</span>
            <input v-model="numberInput" class="converter-input" inputmode="decimal" :aria-invalid="!!inputError" placeholder="例如：12345.67" />
            <small>支持负数与小数，整数部分最多 16 位。人民币大写不支持负数。</small>
          </label>
          <label v-else-if="activeTool === 'lettercase'" class="converter-field">
            <span>英文文本</span>
            <textarea
              v-model="letterCaseInput"
              class="converter-textarea"
              spellcheck="false"
              placeholder="请输入需要转换大小写的英文文本"
            ></textarea>
            <small>仅转换 A-Z / a-z，数字、中文、空格和标点会原样保留。</small>
          </label>
          <template v-else-if="activeTool === 'codec'">
            <label class="converter-field">
              <span>操作类型</span>
              <select v-model="codecOperation" class="converter-select">
                <option v-for="option in codecOperationOptions" :key="option.key" :value="option.key" :title="option.description">
                  {{ option.label }}
                </option>
              </select>
            </label>
            <label class="converter-field">
              <span>待处理文本</span>
              <textarea
                v-model="codecInput"
                class="converter-textarea codec-textarea"
                :aria-invalid="!!inputError"
                spellcheck="false"
                :placeholder="activeCodecOperation.placeholder"
              ></textarea>
              <small>{{ activeCodecOperation.helper }}</small>
            </label>
          </template>
          <template v-else>
            <label class="converter-field">
              <span>原始进制</span>
              <select v-model="sourceBase" class="converter-select">
                <option v-for="option in baseOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <label class="converter-field">
              <span>整数</span>
              <input v-model="baseInput" class="converter-input converter-mono-input" :aria-invalid="!!inputError" spellcheck="false" placeholder="请输入整数" />
              <small>支持正负整数，可使用 0b、0x 前缀和下划线分隔。</small>
            </label>
          </template>
        </div>

        <div class="converter-results" aria-label="转化结果" role="group">
          <button
            v-for="item in textResults"
            :key="item.key"
            type="button"
            :disabled="!item.value"
            :class="{ 'is-copied': copiedKey === item.key }"
            @click="copyText(item.key, item.value)"
          >
            <span class="converter-result-label">{{ item.label }}</span>
            <span class="converter-copy" aria-live="polite">
              <Check v-if="copiedKey === item.key" :size="15" />
              <Copy v-else :size="15" />
              {{ copiedKey === item.key ? "已复制" : "复制" }}
            </span>
            <strong>{{ item.value || (activeTool === "codec" && !codecInput ? "等待输入" : "-") }}</strong>
          </button>
        </div>
      </div>
    </section>
  </section>
</template>
