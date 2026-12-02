<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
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
  { key: "exchange", label: "汇率", description: "实时外汇换算", icon: WalletCards },
  { key: "weight", label: "重量", description: "公制、市制与英制", icon: Scale },
  { key: "time", label: "时间戳", description: "日期时间双向转换", icon: CalendarClock },
  { key: "uppercase", label: "数字大写", description: "中文与人民币大写", icon: Languages },
  { key: "lettercase", label: "字母大小写", description: "英文文本大小写转换", icon: CaseSensitive },
  { key: "codec", label: "解密解码", description: "Base64、URL 与乱码还原", icon: KeyRound },
  { key: "base", label: "进制", description: "二、十、十六进制", icon: Binary }
];

const activeTool = ref("exchange");
const copiedKey = ref("");
let copiedTimerId = 0;

const activeToolItem = computed(() => {
  return tools.find((item) => item.key === activeTool.value) ?? tools[0];
});
const panelTitle = computed(() => {
  return activeTool.value === "codec" ? activeToolItem.value.label : `${activeToolItem.value.label}转化`;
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

function copyCodecResult() {
  return copyText(codecResultCopyKey.value, codecResult.value.value);
}

const baseInput = ref("255");
const sourceBase = ref(10);
const baseResult = computed(() => convertIntegerBases(baseInput.value, sourceBase.value));
const baseOptions = [
  { value: 2, label: "二进制" },
  { value: 10, label: "十进制" },
  { value: 16, label: "十六进制" }
];

async function copyText(key, value) {
  if (!value) {
    return;
  }

  let success = false;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      success = true;
    } catch {
      // Fallback to legacy execCommand if modern clipboard fails
    }
  }

  if (!success) {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      success = document.execCommand("copy");
      textarea.remove();
    } catch {
      success = false;
    }
  }

  if (success) {
    copiedKey.value = key;
    window.clearTimeout(copiedTimerId);
    copiedTimerId = window.setTimeout(() => {
      copiedKey.value = "";
    }, 1600);
  } else {
    copiedKey.value = "";
  }
}

onBeforeUnmount(() => {
  window.clearTimeout(copiedTimerId);
});
</script>

<template>
  <section class="converter-page">
    <div class="converter-tool-tabs" role="tablist" aria-label="转化类型">
      <button
        v-for="tool in tools"
        :key="tool.key"
        class="converter-tool-tab"
        :class="{ active: activeTool === tool.key }"
        type="button"
        role="tab"
        :aria-selected="activeTool === tool.key"
        @click="activeTool = tool.key"
      >
        <component :is="tool.icon" :size="18" stroke-width="2" />
        <span>
          <strong>{{ tool.label }}</strong>
          <small>{{ tool.description }}</small>
        </span>
      </button>
    </div>

    <section class="converter-panel">
      <header class="converter-panel-header">
        <span class="converter-panel-icon">
          <component :is="activeToolItem.icon" :size="22" stroke-width="2" />
        </span>
        <div>
          <h2>{{ panelTitle }}</h2>
          <p>{{ activeToolItem.description }}</p>
        </div>
      </header>

      <div v-if="activeTool === 'weight'" class="converter-content converter-two-column">
        <div class="converter-form-card">
          <label class="converter-field">
            <span>数值</span>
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

      <div v-else-if="activeTool === 'time'" class="converter-content time-converter-grid">
        <section class="converter-form-card">
          <div class="converter-section-heading">
            <h3>指定时间转时间戳</h3>
            <button class="converter-text-button" type="button" @click="useCurrentTime">使用当前时间</button>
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
            <button type="button" @click="copyText('seconds', timestampSeconds)">
              <span>秒级时间戳</span><strong>{{ timestampSeconds || "-" }}</strong>
              <Check v-if="copiedKey === 'seconds'" :size="16" /><Copy v-else :size="16" />
            </button>
            <button type="button" @click="copyText('milliseconds', timestampMilliseconds)">
              <span>毫秒级时间戳</span><strong>{{ timestampMilliseconds || "-" }}</strong>
              <Check v-if="copiedKey === 'milliseconds'" :size="16" /><Copy v-else :size="16" />
            </button>
          </div>
        </section>

        <section class="converter-form-card">
          <div class="converter-section-heading"><h3>时间戳转日期</h3></div>
          <div class="converter-pair-row timestamp-input-row">
            <label class="converter-field">
              <span>时间戳</span>
              <input v-model="timestampInput" class="converter-input" inputmode="numeric" placeholder="10 或 13 位时间戳" />
            </label>
            <label class="converter-field timestamp-unit-field">
              <span>单位</span>
              <select v-model="timestampUnit" class="converter-select">
                <option value="auto">自动识别</option>
                <option value="seconds">秒</option>
                <option value="milliseconds">毫秒</option>
              </select>
            </label>
          </div>
          <div class="date-result-stack">
            <div><span>中国标准时间</span><strong>{{ timestampChinaTime || "请输入有效时间戳" }}</strong></div>
            <div><span>UTC</span><strong>{{ timestampUtcTime || "-" }}</strong></div>
            <div><span>ISO 8601</span><strong>{{ timestampIsoTime || "-" }}</strong></div>
          </div>
        </section>
      </div>

      <div v-else-if="activeTool === 'exchange'" class="converter-content converter-two-column">
        <div class="converter-form-card">
          <div class="converter-section-heading">
            <h3>实时汇率换算</h3>
            <button class="converter-refresh-button" type="button" :disabled="isLoadingRates" @click="loadExchangeRates(true)">
              <RefreshCw :size="16" :class="{ spinning: isLoadingRates }" />
              刷新汇率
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
          <p v-if="exchangeError" class="converter-inline-error" role="alert">{{ exchangeError }}</p>
        </div>

        <div class="converter-result-hero exchange-result-hero">
          <span>{{ exchangeAmount || "0" }} {{ exchangeFrom }}</span>
          <strong v-if="isLoadingRates">正在获取最新汇率…</strong>
          <strong v-else>{{ exchangeResult ? `${exchangeResult} ${exchangeTo}` : "等待汇率数据" }}</strong>
          <p>{{ exchangeRateText }}</p>
          <footer v-if="exchangeData">
            <span>更新时间：{{ exchangeUpdatedText }}</span>
            <a :href="exchangeData.source.url" target="_blank" rel="noreferrer">数据源：{{ exchangeData.source.name }}</a>
            <span v-if="exchangeData.stale" class="stale-rate">缓存数据</span>
          </footer>
        </div>
      </div>

      <div v-else-if="activeTool === 'uppercase'" class="converter-content uppercase-layout">
        <label class="converter-field uppercase-input-field">
          <span>数字</span>
          <input v-model="numberInput" class="converter-input" inputmode="decimal" placeholder="例如：12345.67" />
          <small>支持负数与小数，整数部分最多 16 位；人民币大写不支持负数。</small>
        </label>
        <p v-if="!commonChinese" class="converter-inline-error">请输入有效数字。</p>
        <div class="uppercase-results">
          <button type="button" @click="copyText('common', commonChinese)">
            <span>中文数字</span><strong>{{ commonChinese || "-" }}</strong>
            <Check v-if="copiedKey === 'common'" :size="17" /><Copy v-else :size="17" />
          </button>
          <button type="button" @click="copyText('upper', upperChinese)">
            <span>中文大写</span><strong>{{ upperChinese || "-" }}</strong>
            <Check v-if="copiedKey === 'upper'" :size="17" /><Copy v-else :size="17" />
          </button>
          <button type="button" @click="copyText('rmb', rmbChinese)">
            <span>人民币大写</span><strong>{{ rmbChinese || "-" }}</strong>
            <Check v-if="copiedKey === 'rmb'" :size="17" /><Copy v-else :size="17" />
          </button>
        </div>
      </div>

      <div v-else-if="activeTool === 'lettercase'" class="converter-content uppercase-layout">
        <label class="converter-field uppercase-input-field lettercase-input-field">
          <span>英文文本</span>
          <textarea
            v-model="letterCaseInput"
            class="converter-textarea"
            spellcheck="false"
            placeholder="请输入需要转换大小写的英文文本"
          ></textarea>
          <small>仅转换 A-Z / a-z，数字、中文、空格和标点会原样保留。</small>
        </label>
        <div class="uppercase-results lettercase-results">
          <button type="button" @click="copyText('letter-upper', letterUppercase)">
            <span>全部大写</span><strong>{{ letterUppercase || "-" }}</strong>
            <Check v-if="copiedKey === 'letter-upper'" :size="17" /><Copy v-else :size="17" />
          </button>
          <button type="button" @click="copyText('letter-lower', letterLowercase)">
            <span>全部小写</span><strong>{{ letterLowercase || "-" }}</strong>
            <Check v-if="copiedKey === 'letter-lower'" :size="17" /><Copy v-else :size="17" />
          </button>
          <button type="button" @click="copyText('letter-title', letterTitleCase)">
            <span>单词首字母大写</span><strong>{{ letterTitleCase || "-" }}</strong>
            <Check v-if="copiedKey === 'letter-title'" :size="17" /><Copy v-else :size="17" />
          </button>
          <button type="button" @click="copyText('letter-swap', letterSwapCase)">
            <span>大小写反转</span><strong>{{ letterSwapCase || "-" }}</strong>
            <Check v-if="copiedKey === 'letter-swap'" :size="17" /><Copy v-else :size="17" />
          </button>
        </div>
      </div>

      <div v-else-if="activeTool === 'codec'" class="converter-content uppercase-layout codec-layout">
        <div class="converter-form-card codec-form-card">
          <label class="converter-field codec-input-field">
            <span>操作类型</span>
            <select v-model="codecOperation" class="converter-select">
              <option v-for="option in codecOperationOptions" :key="option.key" :value="option.key">
                {{ option.label }} · {{ option.description }}
              </option>
            </select>
          </label>
          <label class="converter-field codec-input-field">
            <span>待处理文本</span>
            <textarea
              v-model="codecInput"
              class="converter-textarea codec-textarea"
              spellcheck="false"
              :placeholder="activeCodecOperation.placeholder"
            ></textarea>
            <small>{{ activeCodecOperation.helper }}</small>
          </label>
        </div>
        <div class="uppercase-results codec-results">
          <button
            type="button"
            class="codec-result-card"
            :class="{ 'has-error': codecResult.error && !codecResult.value }"
            @click="copyCodecResult"
          >
            <span>{{ activeCodecOperation.label }}</span>
            <strong v-if="codecResult.value">{{ codecResult.value }}</strong>
            <em v-else>{{ codecResult.error || "等待输入" }}</em>
            <Check v-if="copiedKey === codecResultCopyKey" :size="17" />
            <Copy v-else :size="17" />
          </button>
        </div>
      </div>

      <div v-else class="converter-content base-layout">
        <div class="converter-form-card">
          <label class="converter-field">
            <span>原始进制</span>
            <select v-model="sourceBase" class="converter-select">
              <option v-for="option in baseOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>
          <label class="converter-field">
            <span>整数</span>
            <input v-model="baseInput" class="converter-input converter-mono-input" spellcheck="false" placeholder="请输入整数" />
            <small>支持正负整数，可使用 0b、0x 前缀和下划线分隔。</small>
          </label>
          <p v-if="!baseResult" class="converter-inline-error">输入内容与所选进制不匹配。</p>
        </div>
        <div class="base-results">
          <button type="button" @click="copyText('binary', baseResult?.binary)">
            <span>二进制</span><strong>{{ baseResult?.binary || "-" }}</strong>
            <Check v-if="copiedKey === 'binary'" :size="17" /><Copy v-else :size="17" />
          </button>
          <button type="button" @click="copyText('decimal', baseResult?.decimal)">
            <span>十进制</span><strong>{{ baseResult?.decimal || "-" }}</strong>
            <Check v-if="copiedKey === 'decimal'" :size="17" /><Copy v-else :size="17" />
          </button>
          <button type="button" @click="copyText('hex', baseResult?.hexadecimal)">
            <span>十六进制</span><strong>{{ baseResult?.hexadecimal || "-" }}</strong>
            <Check v-if="copiedKey === 'hex'" :size="17" /><Copy v-else :size="17" />
          </button>
        </div>
      </div>
    </section>
  </section>
</template>
