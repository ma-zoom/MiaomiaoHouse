const DEFAULT_TIMEOUT_MS = 5000;

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        Referer: "https://stockapp.finance.qq.com/",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        ...(options.headers || {})
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`上游股票服务返回异常状态: ${response.status}`);
    }

    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function createStockService() {
  // 获取实时行情
  async function getRealtime(codes) {
    if (!codes || codes.length === 0) {
      return {};
    }

    // 腾讯接口支持逗号分隔批量获取
    const codesStr = Array.isArray(codes) ? codes.join(",") : codes;
    const url = `http://qt.gtimg.cn/q=${codesStr}`;

    try {
      const res = await fetchWithTimeout(url);
      const buffer = await res.arrayBuffer();
      const decoder = new TextDecoder("gbk");
      const rawText = decoder.decode(buffer);

      const lines = rawText.split("\n").filter((line) => line.trim());
      const results = {};

      for (const line of lines) {
        const match = line.match(/v_([a-zA-Z0-9_]+)\s*=\s*"([\s\S]*)"\s*;/);
        if (!match) continue;

        const code = match[1];
        const fields = match[2].split("~");

        if (fields.length < 5) continue;

        results[code] = {
          code: code,
          name: fields[1] || "未知股票",
          symbol: fields[2] || "",
          price: parseFloat(fields[3]) || 0,
          prevClose: parseFloat(fields[4]) || 0,
          open: parseFloat(fields[5]) || 0,
          volume: parseFloat(fields[6]) || 0,
          time: fields[30] || "",
          change: parseFloat(fields[31]) || 0,
          changePercent: parseFloat(fields[32]) || 0,
          high: parseFloat(fields[33]) || 0,
          low: parseFloat(fields[34]) || 0,
          amount: parseFloat(fields[37]) || 0,
          turnover: parseFloat(fields[38]) || 0,
          pe: parseFloat(fields[39]) || null,
          marketCap: parseFloat(fields[45]) || 0
        };
      }

      return results;
    } catch (error) {
      console.error("Stock realtime service error:", error);
      throw error;
    }
  }

  // 获取分时线（今日分钟走势）
  async function getTrend(code) {
    if (!code) {
      throw new Error("缺少股票代码");
    }

    const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${code}`;

    try {
      const res = await fetchWithTimeout(url);
      const json = await res.json();

      if (json.code !== 0 || !json.data || !json.data[code]) {
        throw new Error(json.msg || "无法获取分时数据");
      }

      const stockData = json.data[code];
      const minuteData = stockData.data;

      if (!minuteData || !minuteData.data) {
        return {
          date: minuteData?.date || "",
          points: []
        };
      }

      const points = [];
      const dataArr = Array.isArray(minuteData.data) ? minuteData.data : [];

      for (const item of dataArr) {
        if (typeof item !== "string") continue;
        const parts = item.split(" ");
        if (parts.length < 2) continue;

        points.push({
          time: parts[0],                 // e.g. "0930"
          price: parseFloat(parts[1]) || 0,
          volume: parseFloat(parts[2]) || 0,
          avgPrice: parseFloat(parts[3]) || null
        });
      }

      return {
        date: minuteData.date || "",
        points
      };
    } catch (error) {
      console.error(`Stock trend service error for ${code}:`, error);
      throw error;
    }
  }

  // 获取历史日 K 线
  async function getKline(code, limit = 100) {
    if (!code) {
      throw new Error("缺少股票代码");
    }

    const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${code},day,,,${limit},qfq`;

    try {
      const res = await fetchWithTimeout(url);
      const json = await res.json();

      if (json.code !== 0 || !json.data || !json.data[code]) {
        throw new Error(json.msg || "无法获取日K线数据");
      }

      const stockData = json.data[code];
      const rawKList = stockData.qfqday || stockData.day || [];

      const list = [];
      for (const item of rawKList) {
        if (!Array.isArray(item) || item.length < 6) continue;
        list.push({
          date: item[0],                  // e.g. "2026-06-25"
          open: parseFloat(item[1]) || 0,
          close: parseFloat(item[2]) || 0,
          high: parseFloat(item[3]) || 0,
          low: parseFloat(item[4]) || 0,
          volume: parseFloat(item[5]) || 0
        });
      }

      return {
        list,
        prec: parseFloat(stockData.prec) || null
      };
    } catch (error) {
      console.error(`Stock kline service error for ${code}:`, error);
      throw error;
    }
  }

  return {
    getRealtime,
    getTrend,
    getKline
  };
}
