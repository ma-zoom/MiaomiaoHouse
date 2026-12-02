const DEFAULT_TIMEOUT_MS = 5000;
const FUND_NAV_API = "https://api.fund.eastmoney.com/f10/lsjz";
const FUND_DETAIL_API = "https://fund.eastmoney.com/pingzhongdata";

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      ...options,
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`上游基金服务返回异常状态: ${response.status}`);
    }

    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

function toFiniteNumber(value) {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : null;
}

function getFallbackFundName(code) {
  return `基金 ${code}`;
}

export function createFundService({ fetchImpl = fetch } = {}) {
  async function getFundName(code) {
    const url = `${FUND_DETAIL_API}/${encodeURIComponent(code)}.js?v=${Date.now()}`;
    const response = await fetchWithTimeout(url, {
      headers: {
        Referer: "https://fund.eastmoney.com/",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
      }
    }, DEFAULT_TIMEOUT_MS, fetchImpl);
    const source = await response.text();
    const name = source.match(/var\s+fS_name\s*=\s*"([^"\\]*(?:\\.[^"\\]*)*)"\s*;/)?.[1];
    return name ? name.replace(/\\"/g, '"') : getFallbackFundName(code);
  }

  async function getLatestNav(code) {
    const query = new URLSearchParams({ fundCode: code, pageIndex: "1", pageSize: "2" });
    const response = await fetchWithTimeout(`${FUND_NAV_API}?${query.toString()}`, {
      headers: {
        Referer: "https://fundf10.eastmoney.com/",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9"
      }
    }, DEFAULT_TIMEOUT_MS, fetchImpl);
    const json = await response.json();
    if (Number(json.ErrCode) !== 0) {
      throw new Error(json.ErrMsg || "上游基金净值接口返回错误");
    }

    const list = Array.isArray(json.Data?.LSJZList) ? json.Data.LSJZList : [];
    const latest = list[0];
    const previous = list[1];
    const price = toFiniteNumber(latest?.DWJZ);
    if (!latest || price === null || price <= 0) {
      throw new Error("上游基金净值接口未返回有效净值");
    }

    const previousPrice = toFiniteNumber(previous?.DWJZ);
    const reportedChangePercent = toFiniteNumber(latest.JZZZL);
    const change = previousPrice === null ? 0 : price - previousPrice;
    const changePercent = reportedChangePercent ?? (
      previousPrice && previousPrice > 0 ? (change / previousPrice) * 100 : 0
    );

    return {
      price,
      prevClose: previousPrice ?? price,
      change,
      changePercent,
      dwjz: price,
      jzrq: latest.FSRQ || ""
    };
  }

  // 基金盘中估值公开接口已下线，页面改为展示最新公布的单位净值。
  async function getRealtime(codes) {
    if (!codes) return {};

    const codesList = (Array.isArray(codes) ? codes : String(codes).split(","))
      .map((code) => code.trim())
      .filter(Boolean);
    if (codesList.length === 0) return {};

    const results = {};
    await Promise.all(codesList.map(async (code) => {
      const [navResult, nameResult] = await Promise.allSettled([
        getLatestNav(code),
        getFundName(code)
      ]);
      const name = nameResult.status === "fulfilled" ? nameResult.value : getFallbackFundName(code);

      if (navResult.status === "fulfilled") {
        results[code] = {
          code,
          name,
          ...navResult.value,
          time: navResult.value.jzrq,
          dataStatus: "available",
          dataSource: "latest_nav"
        };
        return;
      }

      console.error(`Fetch latest fund NAV error for code ${code}:`, navResult.reason);
      results[code] = {
        code,
        name,
        price: null,
        prevClose: null,
        change: null,
        changePercent: null,
        time: "",
        dwjz: null,
        jzrq: "",
        dataStatus: "unavailable",
        dataSource: "latest_nav",
        message: "暂未获取到最新净值"
      };
    }));

    return results;
  }

  // 获取基金历史净值（对应 K 线概念，但基金只有单线条折线）
  async function getKline(code, limit = 100) {
    if (!code) {
      throw new Error("缺少基金代码");
    }

    const query = new URLSearchParams({ fundCode: code, pageIndex: "1", pageSize: String(limit) });
    try {
      const response = await fetchWithTimeout(`${FUND_NAV_API}?${query.toString()}`, {
        headers: {
          Referer: "https://fundf10.eastmoney.com/",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "application/json, text/plain, */*",
          "Accept-Language": "zh-CN,zh;q=0.9"
        }
      }, DEFAULT_TIMEOUT_MS, fetchImpl);
      const json = await response.json();
      if (Number(json.ErrCode) !== 0) {
        throw new Error(json.ErrMsg || "上游基金历史净值接口返回错误");
      }

      const list = (json.Data?.LSJZList || [])
        .map((item) => {
          const close = toFiniteNumber(item.DWJZ);
          if (close === null || close <= 0) return null;
          return {
            date: item.FSRQ,
            close,
            accumulatedClose: toFiniteNumber(item.LJJZ),
            changePercent: toFiniteNumber(item.JZZZL) ?? 0
          };
        })
        .filter(Boolean)
        .reverse();

      return { list };
    } catch (err) {
      console.error(`Fetch historical fund NAV error for ${code}:`, err);
      throw err;
    }
  }

  return {
    getRealtime,
    getKline
  };
}
