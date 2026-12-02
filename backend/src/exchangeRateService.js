const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 8000;

const CURRENCY_NAMES = {
  CNY: "人民币",
  USD: "美元",
  EUR: "欧元",
  JPY: "日元",
  GBP: "英镑",
  HKD: "港币",
  AUD: "澳大利亚元",
  CAD: "加拿大元",
  CHF: "瑞士法郎",
  SGD: "新加坡元",
  KRW: "韩国元",
  THB: "泰国铢",
  NZD: "新西兰元",
  RUB: "卢布",
  MOP: "澳门元",
  MYR: "林吉特"
};

const BOC_CURRENCY_CODES = Object.fromEntries(
  Object.entries(CURRENCY_NAMES)
    .filter(([code]) => code !== "CNY")
    .map(([code, name]) => [name, code])
);

const SUPPORTED_CODES = Object.keys(CURRENCY_NAMES);

function stripHtml(value) {
  return String(value || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .trim();
}

function parseNumber(value) {
  const result = Number.parseFloat(String(value || "").replace(/,/g, ""));
  return Number.isFinite(result) && result > 0 ? result : null;
}

function parseChinaDateTime(value) {
  const match = String(value || "").match(
    /^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/
  );

  if (!match) {
    return new Date().toISOString();
  }

  const [, year, month, day, hour, minute, second] = match;
  return new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`).toISOString();
}

export function parseBocRates(html) {
  const rates = { CNY: 1 };
  let latestPublishedAt = "";
  const rowPattern = /<tr[^>]*data-currency=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/tr>/gi;

  for (const rowMatch of html.matchAll(rowPattern)) {
    const currencyName = stripHtml(rowMatch[1]);
    const code = BOC_CURRENCY_CODES[currencyName];

    if (!code) {
      continue;
    }

    const cells = Array.from(rowMatch[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi), (match) =>
      stripHtml(match[1])
    );
    const convertedPrice = parseNumber(cells[5]);
    const spotBuy = parseNumber(cells[1]);
    const spotSell = parseNumber(cells[3]);
    const cnyPerHundred = convertedPrice ?? (spotBuy && spotSell ? (spotBuy + spotSell) / 2 : null);

    if (!cnyPerHundred) {
      continue;
    }

    rates[code] = 100 / cnyPerHundred;
    latestPublishedAt = cells[6] || latestPublishedAt;
  }

  if (Object.keys(rates).length < 6) {
    throw new Error("中国银行牌价解析结果不完整");
  }

  return {
    base: "CNY",
    currencies: CURRENCY_NAMES,
    rates,
    updatedAt: parseChinaDateTime(latestPublishedAt),
    source: {
      id: "boc",
      name: "中国银行外汇牌价",
      url: "https://www.boc.cn/sourcedb/whpj/"
    },
    notice: "牌价以 100 外币折算人民币的中行折算价换算，仅供参考。"
  };
}

function normalizeRates(inputRates) {
  const rates = { CNY: 1 };

  for (const code of SUPPORTED_CODES) {
    const value = Number(inputRates?.[code]);
    if (Number.isFinite(value) && value > 0) {
      rates[code] = value;
    }
  }

  if (Object.keys(rates).length < 6) {
    throw new Error("汇率数据不完整");
  }

  return rates;
}

async function fetchWithTimeout(fetchImpl, url, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      headers: {
        Accept: "application/json,text/html;q=0.9,*/*;q=0.8",
        "User-Agent": "Ma-Light-App/0.1"
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`上游服务返回 ${response.status}`);
    }

    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchBocRates(fetchImpl, timeoutMs) {
  const response = await fetchWithTimeout(
    fetchImpl,
    "https://www.boc.cn/sourcedb/whpj/",
    timeoutMs
  );
  return parseBocRates(await response.text());
}

async function fetchExchangeRateApi(fetchImpl, timeoutMs) {
  const response = await fetchWithTimeout(
    fetchImpl,
    "https://open.er-api.com/v6/latest/CNY",
    timeoutMs
  );
  const data = await response.json();

  if (data.result !== "success" || data.base_code !== "CNY") {
    throw new Error("ExchangeRate-API 返回无效数据");
  }

  return {
    base: "CNY",
    currencies: CURRENCY_NAMES,
    rates: normalizeRates(data.rates),
    updatedAt: new Date(data.time_last_update_unix * 1000).toISOString(),
    source: {
      id: "exchange-rate-api",
      name: "ExchangeRate-API",
      url: "https://www.exchangerate-api.com"
    },
    notice: "公开汇率每日更新，仅供参考。"
  };
}

async function fetchFrankfurterRates(fetchImpl, timeoutMs) {
  const quotes = SUPPORTED_CODES.filter((code) => code !== "CNY").join(",");
  const response = await fetchWithTimeout(
    fetchImpl,
    `https://api.frankfurter.dev/v2/rates?base=CNY&quotes=${quotes}`,
    timeoutMs
  );
  const data = await response.json();
  const rawRates = Object.fromEntries(
    Array.isArray(data) ? data.map((item) => [item.quote, item.rate]) : []
  );
  const latestDate = Array.isArray(data) ? data[0]?.date : "";

  return {
    base: "CNY",
    currencies: CURRENCY_NAMES,
    rates: normalizeRates(rawRates),
    updatedAt: latestDate
      ? new Date(`${latestDate}T00:00:00Z`).toISOString()
      : new Date().toISOString(),
    source: {
      id: "frankfurter",
      name: "Frankfurter",
      url: "https://frankfurter.dev/"
    },
    notice: "中央银行参考汇率，仅供参考。"
  };
}

export function createExchangeRateService(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let cache = null;

  async function getLatestRates({ force = false } = {}) {
    const currentTime = now();

    if (cache && !force && currentTime - cache.fetchedAt < cacheTtlMs) {
      return { ...cache.data, cached: true, stale: false };
    }

    const sources = [fetchBocRates, fetchExchangeRateApi, fetchFrankfurterRates];
    const errors = [];

    for (const loadSource of sources) {
      try {
        const data = await loadSource(fetchImpl, timeoutMs);
        cache = { data, fetchedAt: currentTime };
        return { ...data, cached: false, stale: false };
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }

    if (cache) {
      return {
        ...cache.data,
        cached: true,
        stale: true,
        warning: "实时汇率源暂时不可用，当前展示最近一次成功获取的数据。"
      };
    }

    throw new Error(`所有汇率源均不可用：${errors.join("；")}`);
  }

  return { getLatestRates };
}
