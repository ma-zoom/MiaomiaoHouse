<script setup>
import { ref, onMounted, onBeforeUnmount, watch, computed, nextTick } from "vue";
import { getHoldingDailyProfit, getStockQuoteDate, isStockDate, normalizeStockPurchaseBasis } from "../../../shared/stockHolding.mjs";
import {
  getStockRealtime, getStockTrend, getStockKline,
  getFundRealtime, getFundKline, getStockWatchlist, syncStockWatchlist,
  getStockHoldings, syncStockHoldings
} from "../api/client.js";
import { getScopedStorageItem, getStorageItem, removeScopedStorageItem, removeStorageItem, setScopedStorageItem } from "../utils/userStorage.js";
import { isDark } from "../theme.js";
import { usePullToRefresh } from "../utils/pullToRefresh.js";
import { 
  TrendingUp, TrendingDown, Search, Plus, Trash2, RefreshCw, 
  Clock, Award, HelpCircle, Activity, BarChart2, DollarSign, Pin, ChevronDown
} from "@lucide/vue";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  },
  storageScope: {
    type: String,
    default: "anonymous"
  }
});
// 视角模式："stock" (股票) 或 "fund" (基金)
const viewMode = ref(getScopedStorageItem("ma_stock_view_mode", props.storageScope) || "stock");

// 状态定义
const activeTab = ref("trend"); // "trend" | "kline"
const searchInput = ref("");
const selectedCode = ref("sh000001");
const stocksRealtime = ref({});
const trendData = ref({ date: "", points: [] });
const klineData = ref({ list: [], prec: null });

// 基金相关状态定义
const fundSearchInput = ref("");
const selectedFundCode = ref("");
const fundWatchlist = ref([]);
const fundPinnedCodes = ref([]);
const fundsRealtime = ref({});
const fundHistoryData = ref({ list: [] });

const isSearching = ref(false);
const isLoadingChart = ref(false);
const isRefreshing = ref(false);
const refreshInterval = ref(10); // 默认10秒自动刷新一次，支持前台自主调节
const refreshCountdown = ref(10);
const fundRefreshInterval = ref(60); // 基金默认60秒自动刷新一次，支持前台自主调节
const fundRefreshCountdown = ref(60);
const chartCanvasRef = ref(null);
const chartContainerRef = ref(null);

// 移动端下拉刷新：绑定仪表盘根滚动容器，复用手动刷新逻辑。
const stockDashboardRef = ref(null);
const stockPtr = usePullToRefresh(stockDashboardRef, () => triggerManualRefresh());
let resizeObserver = null;
const canvasWidth = ref(800);
const canvasHeight = ref(450);

// 十字光标悬浮点
const hoverIndex = ref(-1);
const mouseX = ref(0);
const mouseY = ref(0);
const isHovering = ref(false);

let countdownTimer = null;
let autoRefreshTimer = null;
let chartRequestVersion = 0;
let holdingsLoadVersion = 0;

const CHART_TONES = Object.freeze({
  up: {
    line: "#e11d48",
    softLine: "rgba(225, 29, 72, 0.4)",
    areaTop: "rgba(244, 63, 94, 0.18)",
    areaBottom: "rgba(244, 63, 94, 0.02)",
    glow: "rgba(244, 63, 94, 0.26)",
    text: "#e11d48"
  },
  down: {
    line: "#059669",
    softLine: "rgba(5, 150, 105, 0.42)",
    areaTop: "rgba(16, 185, 129, 0.16)",
    areaBottom: "rgba(16, 185, 129, 0.02)",
    glow: "rgba(16, 185, 129, 0.26)",
    text: "#059669"
  },
  flat: {
    line: "#64748b",
    softLine: "rgba(100, 116, 139, 0.36)",
    areaTop: "rgba(100, 116, 139, 0.12)",
    areaBottom: "rgba(100, 116, 139, 0.01)",
    glow: "rgba(100, 116, 139, 0.22)",
    text: "#64748b"
  }
});

function getChartPalette() {
  return isDark.value
    ? {
        background: "rgba(15, 23, 42, 0.58)",
        grid: "rgba(148, 163, 184, 0.14)",
        gridStrong: "rgba(148, 163, 184, 0.34)",
        muted: "#94a3b8",
        focus: "#0f172a",
        zoneMiddle: "rgba(15, 23, 42, 0.12)",
        tooltip: "#020617",
        tooltipText: "#f8fafc"
      }
    : {
        background: "rgba(255, 255, 255, 0.4)",
        grid: "rgba(100, 116, 139, 0.06)",
        gridStrong: "rgba(100, 116, 139, 0.3)",
        muted: "#64748b",
        focus: "#ffffff",
        zoneMiddle: "rgba(255, 255, 255, 0.02)",
        tooltip: "#1e293b",
        tooltipText: "#ffffff"
      };
}

function getMarketTone(diff) {
  if (diff > 0) return "up";
  if (diff < 0) return "down";
  return "flat";
}

function getToneColors(diff) {
  return CHART_TONES[getMarketTone(diff)];
}

function getClampedY(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// 自选股代码列表，使用 localStorage 保存
const DEFAULT_CODES = ["sh000001", "sz399001", "hk00700", "usAAPL", "sh600519", "sz000002"];
const watchlist = ref([]);
const pinnedCodes = ref([]);

const DEFAULT_FUND_CODES = ["001811", "161725", "005827", "003095"];

// 排序后的自选列表：置顶股票靠前，非置顶股票靠后；内部按涨跌幅由高到低（降序）排序
const sortedWatchlist = computed(() => {
  const getChangePercent = (code) => {
    const info = stocksRealtime.value[code];
    return info ? (info.changePercent || 0) : 0;
  };
  
  const pinned = watchlist.value.filter(code => pinnedCodes.value.includes(code));
  const unpinned = watchlist.value.filter(code => !pinnedCodes.value.includes(code));
  
  pinned.sort((a, b) => getChangePercent(b) - getChangePercent(a));
  unpinned.sort((a, b) => getChangePercent(b) - getChangePercent(a));
  
  return [...pinned, ...unpinned];
});

// 排序后的自选基金列表：置顶基金靠前，非置顶基金靠后；内部按涨跌幅由高到低（降序）排序
const sortedFundWatchlist = computed(() => {
  const getFundChangePercent = (code) => {
    const info = fundsRealtime.value[code];
    return info ? (info.changePercent || 0) : 0;
  };
  
  const pinned = fundWatchlist.value.filter(code => fundPinnedCodes.value.includes(code));
  const unpinned = fundWatchlist.value.filter(code => !fundPinnedCodes.value.includes(code));
  
  pinned.sort((a, b) => getFundChangePercent(b) - getFundChangePercent(a));
  unpinned.sort((a, b) => getFundChangePercent(b) - getFundChangePercent(a));
  
  return [...pinned, ...unpinned];
});

// 同步自选到数据库
async function syncWatchlistToDb() {
  try {
    await syncStockWatchlist(props.sessionToken, {
      watchlist: watchlist.value,
      pinnedCodes: pinnedCodes.value,
      fundWatchlist: fundWatchlist.value,
      fundPinnedCodes: fundPinnedCodes.value
    });
  } catch (err) {
    console.error("同步自选列表至数据库失败:", err);
  }
}

function togglePin(code, event) {
  event.stopPropagation();
  if (pinnedCodes.value.includes(code)) {
    pinnedCodes.value = pinnedCodes.value.filter(c => c !== code);
  } else {
    pinnedCodes.value.push(code);
  }
  syncWatchlistToDb();
}

function toggleFundPin(code, event) {
  event.stopPropagation();
  if (fundPinnedCodes.value.includes(code)) {
    fundPinnedCodes.value = fundPinnedCodes.value.filter(c => c !== code);
  } else {
    fundPinnedCodes.value.push(code);
  }
  syncWatchlistToDb();
}

// 异步自选列表加载函数
async function loadWatchlistFromDb() {
  try {
    const data = await getStockWatchlist(props.sessionToken);
    if (data && (data.watchlist?.length > 0 || data.fundWatchlist?.length > 0)) {
      watchlist.value = data.watchlist || [];
      pinnedCodes.value = data.pinnedCodes || [];
      fundWatchlist.value = data.fundWatchlist || [];
      fundPinnedCodes.value = data.fundPinnedCodes || [];
    } else {
      watchlist.value = [...DEFAULT_CODES];
      pinnedCodes.value = [];
      fundWatchlist.value = [...DEFAULT_FUND_CODES];
      fundPinnedCodes.value = [];
      void syncWatchlistToDb();
    }
  } catch (err) {
    console.error("从数据库加载自选列表失败，以降级数据初始化", err);
    watchlist.value = [...DEFAULT_CODES];
    pinnedCodes.value = [];
    fundWatchlist.value = [...DEFAULT_FUND_CODES];
    fundPinnedCodes.value = [];
  }
}

function saveWatchlist() {
  syncWatchlistToDb();
}

function saveFundWatchlist() {
  syncWatchlistToDb();
}

// 初始化自动刷新频率
function initRefreshInterval() {
  const saved = getScopedStorageItem("ma_stock_refresh_interval", props.storageScope);
  if (saved) {
    const val = parseInt(saved, 10);
    if (!isNaN(val)) {
      refreshInterval.value = val;
      refreshCountdown.value = val;
    }
  }
  
  const savedFund = getScopedStorageItem("ma_fund_refresh_interval", props.storageScope);
  if (savedFund) {
    const val = parseInt(savedFund, 10);
    if (!isNaN(val)) {
      fundRefreshInterval.value = val;
      fundRefreshCountdown.value = val;
    }
  }
}

// 判断指定股票代码当前是否在交易时间内（仅在工作日交易时段返回 true）
function isMarketOpen(code) {
  if (!code) return false;
  const cleanCode = code.toLowerCase();
  
  // 1. 获取北京时间
  const bjDateStr = new Date().toLocaleString("en-US", { timeZone: "Asia/Shanghai" });
  const bjDate = new Date(bjDateStr);
  const bjDay = bjDate.getDay(); // 0-6 (0是周日, 6是周六)
  const bjTimeValue = bjDate.getHours() * 100 + bjDate.getMinutes(); // HHMM
  
  // 公募基金（6位数字）
  if (/^\d{6}$/.test(cleanCode)) {
    // 工作日 北京时间 09:30 - 11:30, 13:00 - 15:00
    if (bjDay === 0 || bjDay === 6) return false;
    return (bjTimeValue >= 930 && bjTimeValue <= 1130) || (bjTimeValue >= 1300 && bjTimeValue <= 1500);
  }
  
  // A股 (sh/sz)
  if (cleanCode.startsWith("sh") || cleanCode.startsWith("sz")) {
    // 周一至周五 北京时间 09:15 - 11:30, 13:00 - 15:00
    if (bjDay === 0 || bjDay === 6) return false;
    return (bjTimeValue >= 915 && bjTimeValue <= 1130) || (bjTimeValue >= 1300 && bjTimeValue <= 1500);
  }
  
  // 港股 (hk)
  if (cleanCode.startsWith("hk")) {
    // 周一至周五 北京时间 09:00 - 12:00, 13:00 - 16:10
    if (bjDay === 0 || bjDay === 6) return false;
    return (bjTimeValue >= 900 && bjTimeValue <= 1200) || (bjTimeValue >= 1300 && bjTimeValue <= 1610);
  }
  
  // 美股 (us)
  if (cleanCode.startsWith("us")) {
    // 周一至周五 美东时间 09:30 - 16:00
    const nyDateStr = new Date().toLocaleString("en-US", { timeZone: "America/New_York" });
    const nyDate = new Date(nyDateStr);
    const nyDay = nyDate.getDay(); // 0-6 (0是周日, 6是周六)
    if (nyDay === 0 || nyDay === 6) return false;
    const nyTimeValue = nyDate.getHours() * 100 + nyDate.getMinutes(); // HHMM
    return nyTimeValue >= 930 && nyTimeValue <= 1600;
  }
  
  // 兜底其他股票：周一至周五北京时间 09:00 - 16:00
  if (bjDay === 0 || bjDay === 6) return false;
  return bjTimeValue >= 900 && bjTimeValue <= 1600;
}

// 格式化腾讯接口返回的 14位或8位数字时间戳
function formatStockTime(raw) {
  if (!raw) return "--";
  const str = String(raw).trim();
  if (str.length === 14) {
    // YYYYMMDDHHMMSS -> YYYY-MM-DD HH:MM:SS
    return `${str.slice(0, 4)}-${str.slice(4, 6)}-${str.slice(6, 8)} ${str.slice(8, 10)}:${str.slice(10, 12)}:${str.slice(12, 14)}`;
  }
  if (str.length === 8) {
    // HHMMSS -> HH:MM:SS
    return `${str.slice(0, 2)}:${str.slice(2, 4)}:${str.slice(4, 6)}`;
  }
  return raw;
}

// 自动识别和格式化股票代码
function formatStockCode(raw) {
  let code = raw.trim();
  if (!code) return "";
  
  // 如果全是数字
  if (/^\d+$/.test(code)) {
    if (code.length === 6) {
      // 6位数字，通常为A股
      if (code.startsWith("60") || code.startsWith("68") || code.startsWith("90")) {
        return "sh" + code;
      } else {
        return "sz" + code;
      }
    } else if (code.length === 5) {
      // 5位数字，通常为港股
      return "hk" + code;
    } else if (code.length < 5) {
      // 不满5位数字，如港股代码 700 补全为 hk00700
      return "hk" + code.padStart(5, "0");
    }
  }
  
  // 字母开头
  if (/^[a-zA-Z]/.test(code)) {
    // 已经有前缀的
    if (/^(sh|sz|hk|us)[a-zA-Z0-9]+$/i.test(code)) {
      // 保留前缀，但确保前缀小写，后面大写或保留
      const prefix = code.slice(0, 2).toLowerCase();
      const rest = code.slice(2);
      return prefix + (prefix === "us" ? rest.toUpperCase() : rest);
    }
    // 比如 AAPL 识别为 usAAPL
    return "us" + code.toUpperCase();
  }
  
  return code.toLowerCase();
}

// 批量拉取自选股实时数据
async function fetchRealtimeData() {
  if (watchlist.value.length === 0) return;
  try {
    const data = await getStockRealtime(props.sessionToken, watchlist.value.join(","));
    stocksRealtime.value = { ...stocksRealtime.value, ...data };
  } catch (err) {
    console.error("获取实时股票数据失败", err);
  }
}

// 批量拉取自选基金实时数据
async function fetchFundRealtimeData() {
  if (fundWatchlist.value.length === 0) return;
  try {
    const data = await getFundRealtime(props.sessionToken, fundWatchlist.value.join(","));
    fundsRealtime.value = { ...fundsRealtime.value, ...data };
  } catch (err) {
    console.error("获取实时基金数据失败", err);
  }
}

// 获取选中股票的分时或K线数据
async function fetchChartData(code = selectedCode.value, isSilent = false) {
  if (!code) return;
  const requestVersion = ++chartRequestVersion;
  const requestedTab = activeTab.value;
  if (!isSilent) {
    isLoadingChart.value = true;
  }
  try {
    let data;
    if (requestedTab === "trend") {
      data = await getStockTrend(props.sessionToken, code);
    } else {
      data = await getStockKline(props.sessionToken, code, 100);
    }

    if (
      requestVersion !== chartRequestVersion ||
      viewMode.value !== "stock" ||
      selectedCode.value !== code ||
      activeTab.value !== requestedTab
    ) {
      return;
    }

    if (requestedTab === "trend") {
      trendData.value = data;
    } else {
      klineData.value = data;
    }
    await nextTick();
    if (requestVersion === chartRequestVersion) {
      drawChart();
    }
  } catch (err) {
    console.error(`拉取股票 ${code} 图表数据失败`, err);
  } finally {
    if (requestVersion === chartRequestVersion) {
      isLoadingChart.value = false;
    }
  }
}

// 获取选中基金的历史净值走势数据
async function fetchFundChartData(code = selectedFundCode.value, isSilent = false) {
  if (!code) return;
  const requestVersion = ++chartRequestVersion;
  if (!isSilent) {
    isLoadingChart.value = true;
  }
  try {
    const data = await getFundKline(props.sessionToken, code, 120);
    if (
      requestVersion !== chartRequestVersion ||
      viewMode.value !== "fund" ||
      selectedFundCode.value !== code
    ) {
      return;
    }
    fundHistoryData.value = data;
    await nextTick();
    if (requestVersion === chartRequestVersion) {
      drawChart();
    }
  } catch (err) {
    console.error(`拉取基金 ${code} 净值图表数据失败`, err);
  } finally {
    if (requestVersion === chartRequestVersion) {
      isLoadingChart.value = false;
    }
  }
}

// 自选股操作
async function addStock() {
  const code = formatStockCode(searchInput.value);
  if (!code) return;
  
  if (watchlist.value.includes(code)) {
    searchInput.value = "";
    selectedCode.value = code;
    return;
  }
  
  isSearching.value = true;
  try {
    // 尝试拉取单只股票实时行情，验证代码是否真实存在
    const res = await getStockRealtime(props.sessionToken, code);
    if (res && res[code] && res[code].name && res[code].name !== "未知股票") {
      watchlist.value.push(code);
      saveWatchlist();
      stocksRealtime.value[code] = res[code];
      selectedCode.value = code;
      searchInput.value = "";
    } else {
      alert("未查询到此股票，请输入合法的股票代码(如: 600000, 700, AAPL)");
    }
  } catch (err) {
    alert("网络异常，股票验证失败");
  } finally {
    isSearching.value = false;
  }
}

// 自选基金操作
async function addFund() {
  const code = fundSearchInput.value.trim();
  if (!code || !/^\d{6}$/.test(code)) {
    alert("请输入合法的6位数字基金代码(如: 001811)");
    return;
  }
  
  if (fundWatchlist.value.includes(code)) {
    fundSearchInput.value = "";
    selectedFundCode.value = code;
    return;
  }
  
  isSearching.value = true;
  try {
    const res = await getFundRealtime(props.sessionToken, code);
    if (res && res[code] && res[code].name && res[code].name !== "未知基金" && res[code].name !== "加载失败") {
      fundWatchlist.value.push(code);
      saveFundWatchlist();
      fundsRealtime.value[code] = res[code];
      selectedFundCode.value = code;
      fundSearchInput.value = "";
    } else {
      alert("未查询到此基金，请输入合法的基金代码(如: 001811, 161725)");
    }
  } catch (err) {
    alert("网络异常，基金验证失败");
  } finally {
    isSearching.value = false;
  }
}

function removeStock(code, event) {
  event.stopPropagation();
  watchlist.value = watchlist.value.filter(c => c !== code);
  saveWatchlist();
  
  if (selectedCode.value === code) {
    if (watchlist.value.length > 0) {
      selectedCode.value = watchlist.value[0];
    } else {
      selectedCode.value = "";
      trendData.value = { date: "", points: [] };
      klineData.value = { list: [], prec: null };
    }
  }
}

function removeFund(code, event) {
  event.stopPropagation();
  fundWatchlist.value = fundWatchlist.value.filter(c => c !== code);
  saveFundWatchlist();
  
  if (selectedFundCode.value === code) {
    if (fundWatchlist.value.length > 0) {
      selectedFundCode.value = fundWatchlist.value[0];
    } else {
      selectedFundCode.value = "";
      fundHistoryData.value = { list: [] };
    }
  }
}

// 刷新逻辑
async function triggerManualRefresh() {
  if (viewMode.value === "stock") {
    if (refreshInterval.value < 99999) {
      refreshCountdown.value = refreshInterval.value;
    }
  } else {
    if (fundRefreshInterval.value < 99999) {
      fundRefreshCountdown.value = fundRefreshInterval.value;
    }
  }
  isRefreshing.value = true;
  try {
    if (viewMode.value === "stock") {
      await Promise.all([
        fetchRealtimeData(),
        fetchChartData(selectedCode.value, true)
      ]);
    } else {
      await Promise.all([
        fetchFundRealtimeData(),
        fetchFundChartData(selectedFundCode.value, true)
      ]);
    }
  } catch (err) {
    console.error("手动刷新失败", err);
  } finally {
    isRefreshing.value = false;
  }
}

function handleIntervalChange() {
  setScopedStorageItem("ma_stock_refresh_interval", props.storageScope, String(refreshInterval.value));
  refreshCountdown.value = refreshInterval.value;
  startTimer();
}

function handleFundIntervalChange() {
  setScopedStorageItem("ma_fund_refresh_interval", props.storageScope, String(fundRefreshInterval.value));
  fundRefreshCountdown.value = fundRefreshInterval.value;
  startTimer();
}

// 定时刷新和倒计时
function startTimer() {
  stopTimer();
  
  countdownTimer = setInterval(() => {
    const isStock = viewMode.value === "stock";
    const interval = isStock ? refreshInterval.value : fundRefreshInterval.value;
    if (interval > 99999) {
      return;
    }
    
    // 非交易时间不进行自动刷新，倒计时停止以节省资源
    const activeCode = isStock ? selectedCode.value : selectedFundCode.value;
    if (activeCode && !isMarketOpen(activeCode)) {
      return;
    }
    
    if (isStock) {
      if (refreshCountdown.value > 1) {
        refreshCountdown.value--;
      } else {
        refreshCountdown.value = refreshInterval.value;
        isRefreshing.value = true;
        Promise.all([
          fetchRealtimeData(),
          fetchChartData(selectedCode.value, true)
        ]).catch(err => {
          console.error("股票自动刷新失败", err);
        }).finally(() => {
          isRefreshing.value = false;
        });
      }
    } else {
      if (fundRefreshCountdown.value > 1) {
        fundRefreshCountdown.value--;
      } else {
        fundRefreshCountdown.value = fundRefreshInterval.value;
        isRefreshing.value = true;
        Promise.all([
          fetchFundRealtimeData(),
          fetchFundChartData(selectedFundCode.value, true)
        ]).catch(err => {
          console.error("基金自动刷新失败", err);
        }).finally(() => {
          isRefreshing.value = false;
        });
      }
    }
  }, 1000);
}

function stopTimer() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

// 获取对应股票的昨收价（基准价）
const selectedStockInfo = computed(() => {
  return stocksRealtime.value[selectedCode.value] || {
    name: "加载中...",
    price: 0,
    prevClose: 0,
    open: 0,
    change: 0,
    changePercent: 0,
    high: 0,
    low: 0,
    volume: 0,
    amount: 0,
    turnover: 0,
    marketCap: 0,
    time: ""
  };
});

// 获取对应基金的估算净值信息
const selectedFundInfo = computed(() => {
  return fundsRealtime.value[selectedFundCode.value] || {
    name: "加载中...",
    price: null,
    prevClose: null,
    change: null,
    changePercent: null,
    time: "",
    dwjz: null,
    jzrq: "",
    dataStatus: "loading",
    message: "正在加载最新净值"
  };
});

const isCurrentMarketOpen = computed(() => {
  const activeCode = viewMode.value === "stock" ? selectedCode.value : selectedFundCode.value;
  return isMarketOpen(activeCode);
});

// 隐蔽持仓计算小功能
const holdings = ref({});
const fundHoldings = ref({});
const holdingsLoadState = ref("loading");
const showHoldingEditor = ref(false);
const holdingEditorDialog = ref(null);
const isHoldingSaving = ref(false);
const isHoldingSummaryOpen = ref(false);
const holdingSummaryTrigger = ref(null);
const holdingSummaryPanel = ref(null);
const holdingSummaryPosition = ref({});
const editHoldingPrice = ref("");
const editHoldingCount = ref("");
const editHoldingBuyDate = ref("");
const holdingEditorToday = ref("");
const holdingEditorTarget = ref(null);
const holdingEditorError = ref("");
const simulatedBuyPrice = ref("");
const simulatedBuyCount = ref("");

const simulatedBuyPrevCloseComparison = computed(() => {
  if (viewMode.value !== "stock") return null;
  const prevClosePrice = Number(selectedStockInfo.value.prevClose);
  if (!Number.isFinite(prevClosePrice) || prevClosePrice <= 0) {
    return { text: "暂无昨收价", tone: "flat", title: "昨日收盘价暂不可用，无法计算相对变化" };
  }
  const reference = `昨日收盘价 ${formatHoldingPrice(prevClosePrice)}`;
  const buyPrice = Number(simulatedBuyPrice.value);
  if (!Number.isFinite(buyPrice) || buyPrice <= 0) {
    return { text: "较昨收 --", tone: "flat", title: `${reference}；输入有效加仓价格后显示变化百分比` };
  }
  const percent = (buyPrice / prevClosePrice - 1) * 100;
  if (!Number.isFinite(percent)) {
    return { text: "较昨收 --", tone: "flat", title: "价格超出可计算范围" };
  }
  const rounded = Number(percent.toFixed(2));
  const sign = rounded > 0 ? "+" : "";
  return {
    text: `较昨收 ${sign}${rounded.toFixed(2)}%`,
    tone: rounded > 0 ? "up" : rounded < 0 ? "down" : "flat",
    title: `${reference}；（加仓价格 − 昨日收盘价）÷ 昨日收盘价 × 100%`
  };
});

function parseStoredHoldings(saved) {
  if (!saved) return {};
  try {
    const parsed = JSON.parse(saved);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function readLegacyHoldings(storageKey) {
  const scopedSaved = getScopedStorageItem(storageKey, props.storageScope);
  const legacySaved = getStorageItem(storageKey);
  return parseStoredHoldings(scopedSaved ?? legacySaved);
}

function clearLegacyHoldings() {
  removeScopedStorageItem("ma_stock_holdings", props.storageScope);
  removeScopedStorageItem("ma_fund_holdings", props.storageScope);
  removeStorageItem("ma_stock_holdings");
  removeStorageItem("ma_fund_holdings");
}

function normalizeHoldingsResponse(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

async function loadHoldingsFromDb() {
  const loadVersion = ++holdingsLoadVersion;
  const loadScope = props.storageScope;
  const token = props.sessionToken;
  holdingsLoadState.value = "loading";

  try {
    const data = await getStockHoldings(token);
    if (loadVersion !== holdingsLoadVersion || loadScope !== props.storageScope) return;

    const databaseHoldings = normalizeHoldingsResponse(data?.holdings);
    const databaseFundHoldings = normalizeHoldingsResponse(data?.fundHoldings);
    const legacyHoldings = readLegacyHoldings("ma_stock_holdings");
    const legacyFundHoldings = readLegacyHoldings("ma_fund_holdings");
    const migrateStocks = Object.keys(databaseHoldings).length === 0 && Object.keys(legacyHoldings).length > 0;
    const migrateFunds = Object.keys(databaseFundHoldings).length === 0 && Object.keys(legacyFundHoldings).length > 0;
    const nextHoldings = migrateStocks ? legacyHoldings : databaseHoldings;
    const nextFundHoldings = migrateFunds ? legacyFundHoldings : databaseFundHoldings;

    if (migrateStocks || migrateFunds) {
      await syncStockHoldings(token, {
        holdings: nextHoldings,
        fundHoldings: nextFundHoldings
      });
      if (loadVersion !== holdingsLoadVersion || loadScope !== props.storageScope) return;
    }

    holdings.value = nextHoldings;
    fundHoldings.value = nextFundHoldings;
    holdingsLoadState.value = "ready";
    if (holdingEditorTarget.value) fillHoldingEditor(holdingEditorTarget.value);
    clearLegacyHoldings();
  } catch (err) {
    if (loadVersion !== holdingsLoadVersion || loadScope !== props.storageScope) return;
    holdingsLoadState.value = "error";
    console.error("从数据库加载持仓信息失败", err);
  }
}

async function persistHolding(target, holding) {
  if (isHoldingSaving.value || holdingsLoadState.value !== "ready") return false;

  const isStock = target.mode === "stock";
  const source = isStock ? holdings : fundHoldings;
  const next = { ...source.value };
  if (holding) next[target.code] = holding;
  else delete next[target.code];

  const version = holdingsLoadVersion;
  isHoldingSaving.value = true;
  holdingEditorError.value = "";
  try {
    await syncStockHoldings(props.sessionToken, {
      holdings: isStock ? next : holdings.value,
      fundHoldings: isStock ? fundHoldings.value : next
    });
    if (version !== holdingsLoadVersion) return false;
    source.value = next;
    return holdingEditorTarget.value === target;
  } catch (err) {
    if (version === holdingsLoadVersion && holdingEditorTarget.value === target) {
      holdingEditorError.value = "保存持仓失败，请重试。";
    }
    console.error("同步持仓信息到数据库失败", err);
    return false;
  } finally {
    if (version === holdingsLoadVersion) isHoldingSaving.value = false;
  }
}

function closeHoldingEditor() {
  isHoldingSummaryOpen.value = false;
  holdingEditorDialog.value?.close();
  showHoldingEditor.value = false;
  holdingEditorTarget.value = null;
  holdingEditorError.value = "";
  editHoldingPrice.value = "";
  editHoldingCount.value = "";
  editHoldingBuyDate.value = "";
  resetHoldingPurchaseProjection();
}

const shanghaiDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"
});

function fillHoldingEditor({ mode, code }) {
  const source = mode === "stock" ? holdings.value : fundHoldings.value;
  const current = source[code] || { price: "", count: "" };
  editHoldingPrice.value = current.price;
  editHoldingCount.value = current.count;
  const purchase = current.purchaseBasis;
  editHoldingBuyDate.value = purchase && purchase.count === current.count ? purchase.date : "";
}

function openHoldingEditor(mode, code) {
  if (!code || showHoldingEditor.value) return;
  isHoldingSummaryOpen.value = false;
  holdingEditorTarget.value = { mode, code };
  fillHoldingEditor(holdingEditorTarget.value);
  holdingEditorToday.value = shanghaiDateFormatter.format(new Date());
  holdingEditorError.value = "";
  showHoldingEditor.value = true;
  resetHoldingPurchaseProjection();
  holdingEditorDialog.value?.showModal();
}

function cancelHoldingEditor(event) {
  event.preventDefault();
  if (!isHoldingSaving.value) closeHoldingEditor();
}

function getActiveHoldingEditorTarget() {
  const target = holdingEditorTarget.value;
  const activeCode = viewMode.value === "stock" ? selectedCode.value : selectedFundCode.value;
  if (!showHoldingEditor.value || !target || target.mode !== viewMode.value || target.code !== activeCode) {
    closeHoldingEditor();
    return null;
  }
  return target;
}

async function saveCurrentHolding() {
  const target = getActiveHoldingEditorTarget();
  if (!target) return;

  const price = Number(editHoldingPrice.value);
  const count = Number(editHoldingCount.value);
  if (!Number.isFinite(price) || !Number.isFinite(count) || price <= 0 || count <= 0) {
    holdingEditorError.value = "请输入大于 0 的有效成本价和持仓数量";
    return;
  }
  if (target.mode === "stock" && !Number.isInteger(count)) {
    holdingEditorError.value = "股票持仓数量必须为整数";
    return;
  }

  const next = { price, count };
  if (target.mode === "stock") {
    const buyDate = editHoldingBuyDate.value;
    if (buyDate) {
      if (!isStockDate(buyDate) || buyDate > shanghaiDateFormatter.format(new Date())) {
        holdingEditorError.value = "请输入今天或更早的买入日期。";
        return;
      }
      next.purchaseBasis = { date: buyDate, count, cost: price * count };
    } else {
      const current = holdings.value[target.code];
      if (current?.purchaseBasis && current.purchaseBasis.count < current.count &&
          current.count === count && current.price === price) {
        next.purchaseBasis = current.purchaseBasis;
      }
    }
  }
  if (await persistHolding(target, next)) closeHoldingEditor();
}

async function clearCurrentHolding() {
  const target = getActiveHoldingEditorTarget();
  if (!target) return;
  if (await persistHolding(target, null)) closeHoldingEditor();
}

function resetHoldingPurchaseProjection() {
  simulatedBuyPrice.value = "";
  simulatedBuyCount.value = "";
}

function initSimulatedBuyPriceIfEmpty() {
  // 加仓价格默认使用当前标的的实时价格，持仓成本价仅参与测算公式。
  if (simulatedBuyPrice.value === "" || simulatedBuyPrice.value === null) {
    const quote = viewMode.value === "stock" ? selectedStockInfo.value : selectedFundInfo.value;
    const qPrice = Number(quote.price);
    if (Number.isFinite(qPrice) && qPrice > 0) {
      simulatedBuyPrice.value = qPrice;
    }
  }
}

function formatHoldingPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price)) return "--";

  const text = String(price);
  if (/[eE]/.test(text)) {
    return price.toLocaleString("zh-CN", {
      useGrouping: false,
      minimumFractionDigits: 2,
      maximumFractionDigits: 12
    });
  }

  const decimalLength = text.split(".")[1]?.length || 0;
  if (decimalLength === 0) return `${text}.00`;
  if (decimalLength === 1) return `${text}0`;
  return text;
}

function formatProjectedHoldingPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price)) return "--";
  return price.toLocaleString("zh-CN", {
    useGrouping: false,
    minimumFractionDigits: 2,
    maximumFractionDigits: 8
  });
}

function formatHoldingQuantity(value) {
  const quantity = Number(value);
  if (!Number.isFinite(quantity)) return "--";
  return quantity.toLocaleString("zh-CN", {
    maximumFractionDigits: 8
  });
}

const configuredHoldingForProjection = computed(() => {
  const target = holdingEditorTarget.value;
  if (!showHoldingEditor.value || !target) return null;
  const holding = target.mode === "stock"
    ? holdings.value[target.code]
    : fundHoldings.value[target.code];
  if (!holding) return null;

  const price = Number(holding.price);
  const count = Number(holding.count);
  if (!Number.isFinite(price) || !Number.isFinite(count) || price <= 0 || count <= 0) {
    return null;
  }

  return { price, count, totalCost: price * count };
});

const holdingPurchaseProjection = computed(() => {
  const holding = configuredHoldingForProjection.value;
  const buyPrice = Number(simulatedBuyPrice.value);
  const buyCount = Number(simulatedBuyCount.value);
  if (!holding || !Number.isFinite(buyPrice) || !Number.isFinite(buyCount) || buyPrice <= 0 || buyCount <= 0) {
    return null;
  }
  if (holdingEditorTarget.value?.mode === "stock" && !Number.isInteger(buyCount)) {
    return null;
  }

  const newCount = holding.count + buyCount;
  const purchaseTotal = buyPrice * buyCount;
  const newTotalCost = holding.totalCost + purchaseTotal;
  return {
    newCount,
    buyCount,
    purchaseTotal,
    newTotalCost,
    newPrice: newTotalCost / newCount
  };
});

const projectionAmountFormatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

const holdingProjectionMetrics = computed(() => {
  const projection = holdingPurchaseProjection.value;
  const isStock = viewMode.value === "stock";
  return [
    { label: "加仓金额", value: projection ? projectionAmountFormatter.format(projection.purchaseTotal) : "" },
    { label: "新成本价", value: projection ? formatProjectedHoldingPrice(projection.newPrice) : "" },
    { label: isStock ? "新持股" : "新份额", value: projection ? `${formatHoldingQuantity(projection.newCount)} ${isStock ? "股" : "份"}` : "" },
    { label: "新总成本", value: projection ? projectionAmountFormatter.format(projection.newTotalCost) : "" }
  ];
});

async function applyHoldingPurchaseProjection() {
  const target = getActiveHoldingEditorTarget();
  const projection = holdingPurchaseProjection.value;
  if (!target || !projection) return;

  const next = { price: projection.newPrice, count: projection.newCount };
  if (target.mode === "stock") {
    const date = shanghaiDateFormatter.format(new Date());
    const purchase = holdings.value[target.code]?.purchaseBasis;
    const earlierToday = purchase?.date === date ? purchase : null;
    next.purchaseBasis = {
      date,
      count: (earlierToday?.count ?? 0) + projection.buyCount,
      cost: (earlierToday?.cost ?? 0) + projection.purchaseTotal
    };
  }
  if (await persistHolding(target, next)) {
    fillHoldingEditor(target);
    resetHoldingPurchaseProjection();
  }
}

const currentHoldingInfo = computed(() => {
  const isStock = viewMode.value === "stock";
  const holding = isStock
    ? holdings.value[selectedCode.value]
    : fundHoldings.value[selectedFundCode.value];
  const quote = isStock ? selectedStockInfo.value : selectedFundInfo.value;

  if (!holding) return null;

  const price = Number(holding.price);
  const count = Number(holding.count);
  const currentPrice = Number(quote.price);
  if (!Number.isFinite(price) || !Number.isFinite(count) || !Number.isFinite(currentPrice) || price <= 0 || count <= 0 || currentPrice <= 0) {
    return null;
  }

  const cost = price * count;
  const currentVal = currentPrice * count;
  const profit = currentVal - cost;
  const profitPercent = (profit / cost) * 100;
  const daily = getHoldingDailyProfit({
    count,
    currentPrice,
    prevClose: Number(quote.prevClose),
    purchaseBasis: isStock ? normalizeStockPurchaseBasis(holding.purchaseBasis, count, cost) : null,
    quoteDate: isStock ? getStockQuoteDate(quote.time) : ""
  });

  return {
    price,
    count,
    cost,
    currentVal,
    profit,
    profitPercent,
    profitTone: getMarketTone(profit),
    dailyEstimated: isStock && daily.estimated,
    dailyUnavailable: daily.unavailable,
    dailyProfit: daily.profit,
    dailyProfitPercent: daily.percent,
    dailyProfitTone: getMarketTone(daily.profit ?? 0)
  };
});

function positionHoldingSummary() {
  const trigger = holdingSummaryTrigger.value;
  const panel = holdingSummaryPanel.value;
  if (!trigger || !panel) return;

  const anchor = trigger.getBoundingClientRect();
  const { width, height } = panel.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight;
  const compact = viewportWidth < 640;
  const rightFits = anchor.right + width + 22 <= viewportWidth;
  const belowFits = anchor.bottom + height + 20 <= viewportHeight;
  const left = compact ? (viewportWidth - width) / 2 : rightFits ? anchor.right + 10 : anchor.left - width - 10;
  const top = compact ? (belowFits ? anchor.bottom + 8 : anchor.top - height - 8) : (anchor.top + anchor.bottom - height) / 2;
  holdingSummaryPosition.value = {
    left: `${Math.max(12, Math.min(left, viewportWidth - width - 12))}px`,
    top: `${Math.max(12, Math.min(top, viewportHeight - height - 12))}px`,
    visibility: "visible"
  };
}

function dismissHoldingSummary(event) {
  if (!holdingSummaryTrigger.value?.contains(event.target) && !holdingSummaryPanel.value?.contains(event.target)) {
    isHoldingSummaryOpen.value = false;
  }
}

watch([isHoldingSummaryOpen, currentHoldingInfo], () => {
  if (!isHoldingSummaryOpen.value) holdingSummaryPosition.value = {};
  else positionHoldingSummary();
}, { flush: "post" });

// 监听切换
watch(selectedCode, (newVal) => {
  if (newVal && viewMode.value === "stock") {
    closeHoldingEditor();
    hoverIndex.value = -1;
    isHovering.value = false;
    trendData.value = { date: "", points: [] };
    klineData.value = { list: [], prec: null };
    void fetchChartData(newVal, false);
  }
});

watch(selectedFundCode, (newVal) => {
  if (newVal && viewMode.value === "fund") {
    closeHoldingEditor();
    hoverIndex.value = -1;
    isHovering.value = false;
    fundHistoryData.value = { list: [] };
    void fetchFundChartData(newVal, false);
  }
});

watch(activeTab, () => {
  if (viewMode.value === "stock") {
    hoverIndex.value = -1;
    isHovering.value = false;
    trendData.value = { date: "", points: [] };
    klineData.value = { list: [], prec: null };
    void fetchChartData(selectedCode.value, false);
  }
});

watch(viewMode, (newVal) => {
  if (newVal) {
    closeHoldingEditor();
    chartRequestVersion += 1;
    isLoadingChart.value = false;
    setScopedStorageItem("ma_stock_view_mode", props.storageScope, newVal);
    hoverIndex.value = -1;
    isHovering.value = false;
    
    if (newVal === "stock") {
      refreshCountdown.value = refreshInterval.value;
      void fetchRealtimeData();
      void fetchChartData(selectedCode.value, false);
    } else {
      fundRefreshCountdown.value = fundRefreshInterval.value;
      void fetchFundRealtimeData();
      void fetchFundChartData(selectedFundCode.value, false);
    }
    
    startTimer();
  }
});

watch([() => props.storageScope, () => props.sessionToken], () => {
  closeHoldingEditor();
  isHoldingSaving.value = false;
  holdings.value = {};
  fundHoldings.value = {};
  void loadHoldingsFromDb();
});

// Canvas 高保真绘制函数
function drawChart() {
  const canvas = chartCanvasRef.value;
  if (!canvas) return;
  
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  
  // 防锯齿超分处理
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);
  
  const width = rect.width;
  const height = rect.height;
  canvasWidth.value = width;
  canvasHeight.value = height;
  
  ctx.clearRect(0, 0, width, height);
  
  // 背景设计
  ctx.fillStyle = getChartPalette().background;
  ctx.fillRect(0, 0, width, height);
  
  // 定义图表主体边距
  const paddingLeft = 60;
  const paddingRight = 60;
  const paddingTop = 30;
  const paddingBottom = 40;
  
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;
  
  if (viewMode.value === "fund") {
    drawFundHistoryChart(ctx, paddingLeft, paddingTop, chartWidth, chartHeight);
  } else if (activeTab.value === "trend") {
    drawTrendChart(ctx, paddingLeft, paddingTop, chartWidth, chartHeight);
  } else {
    drawKlineChart(ctx, paddingLeft, paddingTop, chartWidth, chartHeight);
  }
}

// 绘制基金历史单位净值走势图
function drawFundHistoryChart(ctx, xOffset, yOffset, w, h) {
  const palette = getChartPalette();
  const list = fundHistoryData.value.list || [];
  if (list.length === 0) {
    ctx.fillStyle = palette.muted;
    ctx.font = "14px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("暂无净值历史数据", xOffset + w / 2, yOffset + h / 2);
    return;
  }

  // 1. 确定价格（净值）上下限
  let maxVal = -Infinity;
  let minVal = Infinity;
  list.forEach(item => {
    if (item.close > maxVal) maxVal = item.close;
    if (item.close < minVal) minVal = item.close;
  });

  if (maxVal === -Infinity) maxVal = 1.0;
  if (minVal === Infinity) minVal = 1.0;

  let diff = maxVal - minVal;
  if (diff < 0.001) diff = 0.01;

  // 上下浮动预留 12% 间距，留出顶部和底部边界
  const yMax = maxVal + diff * 0.12;
  const yMin = Math.max(0, minVal - diff * 0.12);

  // 2. 绘制网格线和价格刻度
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;

  const gridLines = 5;
  for (let i = 0; i < gridLines; i++) {
    const y = yOffset + (h / (gridLines - 1)) * i;
    ctx.beginPath();
    ctx.setLineDash([2, 2]);
    ctx.moveTo(xOffset, y);
    ctx.lineTo(xOffset + w, y);
    ctx.stroke();
    ctx.setLineDash([]);

    // 价格刻度文字
    ctx.font = "11px Inter, sans-serif";
    ctx.fillStyle = palette.muted;
    ctx.textBaseline = "middle";

    const curVal = yMax - ((yMax - yMin) / (gridLines - 1)) * i;

    // 左侧刻度
    ctx.textAlign = "right";
    ctx.fillText(curVal.toFixed(4), xOffset - 8, y);

    // 右侧刻度
    ctx.textAlign = "left";
    ctx.fillText(curVal.toFixed(4), xOffset + w + 8, y);
  }

  // 纵向网格线（5条）
  for (let i = 0; i < 5; i++) {
    const x = xOffset + (w / 4) * i;
    ctx.beginPath();
    ctx.moveTo(x, yOffset);
    ctx.lineTo(x, yOffset + h);
    ctx.stroke();
  }

  // 3. X 轴时间标尺
  ctx.fillStyle = palette.muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  
  ctx.fillText(list[0].date, xOffset, yOffset + h + 8);
  if (list.length > 2) {
    const midIdx = Math.floor(list.length / 2);
    ctx.fillText(list[midIdx].date, xOffset + w / 2, yOffset + h + 8);
  }
  ctx.fillText(list[list.length - 1].date, xOffset + w, yOffset + h + 8);

  // 4. 转换物理绘图坐标点
  const points = list.map((item, idx) => {
    const x = xOffset + (idx / (list.length - 1 || 1)) * w;
    const y = yOffset + h - ((item.close - yMin) / (yMax - yMin || 1)) * h;
    return { x, y };
  });

  // 5. 填充发光面积渐变
  const fillGradient = ctx.createLinearGradient(0, yOffset, 0, yOffset + h);
  fillGradient.addColorStop(0, "rgba(59, 130, 246, 0.16)");
  fillGradient.addColorStop(1, "rgba(59, 130, 246, 0.01)");
  ctx.fillStyle = fillGradient;

  ctx.beginPath();
  ctx.moveTo(points[0].x, yOffset + h);
  ctx.lineTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.lineTo(points[points.length - 1].x, yOffset + h);
  ctx.closePath();
  ctx.fill();

  // 6. 绘制净值连线
  ctx.strokeStyle = "#3b82f6";
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.stroke();

  // 7. 绘制十字光标悬浮交点
  if (isHovering.value && hoverIndex.value >= 0 && hoverIndex.value < points.length) {
    const pt = points[hoverIndex.value];
    
    // 绘制十字虚线
    ctx.strokeStyle = "rgba(59, 130, 246, 0.4)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    // 垂直线
    ctx.beginPath();
    ctx.moveTo(pt.x, yOffset);
    ctx.lineTo(pt.x, yOffset + h);
    ctx.stroke();

    // 水平线
    ctx.beginPath();
    ctx.moveTo(xOffset, pt.y);
    ctx.lineTo(xOffset + w, pt.y);
    ctx.stroke();

    ctx.setLineDash([]);

    // 焦点发光点
    ctx.fillStyle = "#3b82f6";
    ctx.strokeStyle = palette.focus;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

// 绘制分时走势图
function drawTrendChart(ctx, xOffset, yOffset, w, h) {
  const palette = getChartPalette();
  const points = trendData.value.points || [];
  const info = selectedStockInfo.value;
  const prevClose = info.prevClose || (points.length > 0 ? points[0].price : 0) || 1;
  
  // 1. 确定价格上下限 (以昨收价对称)
  let maxDiff = 0.01; // 最小波动边界，防平线
  
  points.forEach(p => {
    const diff = Math.abs(p.price - prevClose);
    if (diff > maxDiff) maxDiff = diff;
  });
  
  // 上下浮动预留 15% 间距
  maxDiff = maxDiff * 1.15;
  
  const priceMax = prevClose + maxDiff;
  const priceMin = prevClose - maxDiff;
  const percentMax = (maxDiff / prevClose) * 100;
  
  // A股交易分钟数是 240 分钟 (9:30-11:30, 13:00-15:00)
  // 美股通常是 390 分钟 (9:30-16:00)，港股也是 330 分钟。
  // 为了兼容不同市场的线，X轴总点数我们设为 points 数组长度与标准分钟数中的较大值
  const isUS = selectedCode.value.startsWith("us");
  const isHK = selectedCode.value.startsWith("hk");
  const maxTicks = isUS ? 390 : (isHK ? 330 : 240);
  const totalPointsCount = Math.max(points.length, maxTicks);
  const baselineY = getClampedY(yOffset + h - ((prevClose - priceMin) / (priceMax - priceMin)) * h, yOffset, yOffset + h);
  
  const zoneGradient = ctx.createLinearGradient(0, yOffset, 0, yOffset + h);
  zoneGradient.addColorStop(0, "rgba(244, 63, 94, 0.06)");
  zoneGradient.addColorStop(0.5, palette.zoneMiddle);
  zoneGradient.addColorStop(1, "rgba(16, 185, 129, 0.06)");
  ctx.fillStyle = zoneGradient;
  ctx.fillRect(xOffset, yOffset, w, h);
  
  // 2. 绘制网格线
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  
  // 横虚网格 (共4个格子，5条横线)
  const gridLines = 5;
  for (let i = 0; i < gridLines; i++) {
    const y = yOffset + (h / (gridLines - 1)) * i;
    ctx.beginPath();
    if (i === 2) {
      // 昨收价位置：用深一点的颜色绘制虚线
      ctx.strokeStyle = palette.gridStrong;
      ctx.setLineDash([5, 5]);
    } else {
      ctx.strokeStyle = palette.grid;
      ctx.setLineDash([2, 2]);
    }
    ctx.moveTo(xOffset, y);
    ctx.lineTo(xOffset + w, y);
    ctx.stroke();
    ctx.setLineDash([]); // 还原实线
    
    // 绘制价格刻度
    ctx.font = "11px Inter, sans-serif";
    ctx.textBaseline = "middle";
    
    const curPrice = priceMax - ((priceMax - priceMin) / (gridLines - 1)) * i;
    const curPercent = percentMax - ((percentMax * 2) / (gridLines - 1)) * i;
    
    // 价格轴颜色：昨收线以上红，以下绿/蓝，中间灰
    if (i < 2) {
      ctx.fillStyle = "#ef4444"; // 涨红
    } else if (i > 2) {
      ctx.fillStyle = "#10b981"; // 跌绿
    } else {
      ctx.fillStyle = palette.muted; // 昨收灰
    }
    
    // 左侧写绝对价格
    ctx.textAlign = "right";
    ctx.fillText(curPrice.toFixed(2), xOffset - 8, y);
    
    // 右侧写百分比涨跌幅
    ctx.textAlign = "left";
    ctx.fillText((curPercent > 0 ? "+" : "") + curPercent.toFixed(2) + "%", xOffset + w + 8, y);
  }
  
  // 纵网格线 (分成4等份，5条纵线)
  ctx.strokeStyle = palette.grid;
  for (let i = 0; i < 5; i++) {
    const x = xOffset + (w / 4) * i;
    ctx.beginPath();
    ctx.moveTo(x, yOffset);
    ctx.lineTo(x, yOffset + h);
    ctx.stroke();
  }
  
  // X轴时间标尺
  ctx.fillStyle = palette.muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  
  if (isUS) {
    ctx.fillText("09:30", xOffset, yOffset + h + 8);
    ctx.fillText("12:45", xOffset + w / 2, yOffset + h + 8);
    ctx.fillText("16:00", xOffset + w, yOffset + h + 8);
  } else if (isHK) {
    ctx.fillText("09:30", xOffset, yOffset + h + 8);
    ctx.fillText("12:00 / 13:00", xOffset + w / 2, yOffset + h + 8);
    ctx.fillText("16:00", xOffset + w, yOffset + h + 8);
  } else {
    // 默认 A 股
    ctx.fillText("09:30", xOffset, yOffset + h + 8);
    ctx.fillText("11:30 / 13:00", xOffset + w / 2, yOffset + h + 8);
    ctx.fillText("15:00", xOffset + w, yOffset + h + 8);
  }
  
  if (points.length === 0) {
    ctx.fillStyle = palette.muted;
    ctx.font = "14px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("暂无今日实时分时行情", xOffset + w / 2, yOffset + h / 2);
    return;
  }
  
  // 3. 绘制折线与渐变填充
  const pointsCoords = points.map((p, idx) => {
    const x = xOffset + (w / (totalPointsCount - 1)) * idx;
    // 防止Y越界
    const ratio = (p.price - priceMin) / (priceMax - priceMin);
    const y = yOffset + h - ratio * h;
    return { x, y, price: p.price, time: p.time, avgPrice: p.avgPrice };
  });
  
  const traceTrendArea = () => {
    ctx.beginPath();
    ctx.moveTo(pointsCoords[0].x, baselineY);
    pointsCoords.forEach(pt => {
      ctx.lineTo(pt.x, pt.y);
    });
    ctx.lineTo(pointsCoords[pointsCoords.length - 1].x, baselineY);
    ctx.closePath();
  };
  
  // 昨收线上方用红色面积、下方用绿色面积，快速区分涨跌区间。
  ctx.save();
  ctx.beginPath();
  ctx.rect(xOffset, yOffset, w, baselineY - yOffset);
  ctx.clip();
  traceTrendArea();
  const upFillGradient = ctx.createLinearGradient(0, yOffset, 0, baselineY);
  upFillGradient.addColorStop(0, CHART_TONES.up.areaTop);
  upFillGradient.addColorStop(1, CHART_TONES.up.areaBottom);
  ctx.fillStyle = upFillGradient;
  ctx.fill();
  ctx.restore();
  
  ctx.save();
  ctx.beginPath();
  ctx.rect(xOffset, baselineY, w, yOffset + h - baselineY);
  ctx.clip();
  traceTrendArea();
  const downFillGradient = ctx.createLinearGradient(0, baselineY, 0, yOffset + h);
  downFillGradient.addColorStop(0, CHART_TONES.down.areaBottom);
  downFillGradient.addColorStop(1, CHART_TONES.down.areaTop);
  ctx.fillStyle = downFillGradient;
  ctx.fill();
  ctx.restore();
  
  ctx.beginPath();
  ctx.strokeStyle = "rgba(100, 116, 139, 0.46)";
  ctx.setLineDash([5, 5]);
  ctx.moveTo(xOffset, baselineY);
  ctx.lineTo(xOffset + w, baselineY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = palette.muted;
  ctx.font = "10px Inter, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillText(`昨收 ${prevClose.toFixed(2)}`, xOffset + w - 4, baselineY - 4);
  
  // 绘制价格走势折线：价格在昨收线上方为红色，下方为绿色。
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 1; i < pointsCoords.length; i++) {
    const prev = pointsCoords[i - 1];
    const cur = pointsCoords[i];
    const tone = getToneColors(((prev.price + cur.price) / 2) - prevClose);
    ctx.beginPath();
    ctx.strokeStyle = tone.line;
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(cur.x, cur.y);
    ctx.stroke();
  }
  
  // 绘制均线折线 (若包含均价数据)
  const hasAvgPrice = points.some(p => p.avgPrice && p.avgPrice > 0);
  if (hasAvgPrice) {
    ctx.beginPath();
    ctx.strokeStyle = "#eab308"; // 黄色均线
    ctx.lineWidth = 1;
    pointsCoords.forEach((pt, idx) => {
      if (pt.avgPrice && pt.avgPrice > 0) {
        const ratio = (pt.avgPrice - priceMin) / (priceMax - priceMin);
        const avgY = yOffset + h - ratio * h;
        if (idx === 0) {
          ctx.moveTo(pt.x, avgY);
        } else {
          ctx.lineTo(pt.x, avgY);
        }
      }
    });
    ctx.stroke();
  }
  
  // 绘制末尾小呼吸点 (实时的最新价格圆点)
  const lastPt = pointsCoords[pointsCoords.length - 1];
  const lastTone = getToneColors(lastPt.price - prevClose);
  ctx.beginPath();
  ctx.fillStyle = lastTone.line;
  ctx.arc(lastPt.x, lastPt.y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.strokeStyle = lastTone.glow;
  ctx.lineWidth = 2;
  ctx.arc(lastPt.x, lastPt.y, 7, 0, Math.PI * 2);
  ctx.stroke();
  
  // 最新价与均价图例
  const legendY = yOffset + 8;
  const legendX = xOffset + 10;
  ctx.font = "11px Inter, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = lastTone.text;
  ctx.fillRect(legendX, legendY - 3, 16, 3);
  ctx.fillText("价格", legendX + 22, legendY);
  if (hasAvgPrice) {
    ctx.fillStyle = "#eab308";
    ctx.fillRect(legendX + 62, legendY - 3, 16, 3);
    ctx.fillText("均价", legendX + 84, legendY);
  }
  
  // 4. 绘制悬浮十字光标与 Tooltip
  if (isHovering.value && hoverIndex.value >= 0 && hoverIndex.value < pointsCoords.length) {
    const pt = pointsCoords[hoverIndex.value];
    const hoverTone = getToneColors(pt.price - prevClose);
    
    // 垂直辅助线
    ctx.beginPath();
    ctx.strokeStyle = "rgba(100, 116, 139, 0.4)";
    ctx.setLineDash([4, 4]);
    ctx.moveTo(pt.x, yOffset);
    ctx.lineTo(pt.x, yOffset + h);
    ctx.stroke();
    
    // 水平辅助线
    ctx.beginPath();
    ctx.moveTo(xOffset, pt.y);
    ctx.lineTo(xOffset + w, pt.y);
    ctx.stroke();
    ctx.setLineDash([]); // 还原
    
    // 交点圈
    ctx.beginPath();
    ctx.fillStyle = palette.focus;
    ctx.strokeStyle = hoverTone.line;
    ctx.lineWidth = 2;
    ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    
    // 刻度背景标签
    ctx.fillStyle = palette.tooltip;
    
    // 价格框
    ctx.fillRect(0, pt.y - 10, xOffset - 2, 20);
    ctx.fillStyle = palette.tooltipText;
    ctx.textAlign = "right";
    ctx.font = "10px Inter, sans-serif";
    ctx.fillText(pt.price.toFixed(2), xOffset - 8, pt.y);
    
    // 时间框
    ctx.fillStyle = palette.tooltip;
    const formattedTime = pt.time.slice(0, 2) + ":" + pt.time.slice(2, 4);
    const timeWidth = ctx.measureText(formattedTime).width + 12;
    ctx.fillRect(pt.x - timeWidth / 2, yOffset + h + 2, timeWidth, 18);
    ctx.fillStyle = palette.tooltipText;
    ctx.textAlign = "center";
    ctx.fillText(formattedTime, pt.x, yOffset + h + 11);
  }
}

// 绘制日 K 线图
function drawKlineChart(ctx, xOffset, yOffset, w, h) {
  const palette = getChartPalette();
  const kline = klineData.value.list || [];
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  
  if (kline.length === 0) {
    ctx.fillStyle = palette.muted;
    ctx.font = "14px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("暂无日K线行情数据", xOffset + w / 2, yOffset + h / 2);
    return;
  }
  
  // K 线和下部成交量图高度分成 4:1
  const klineHeight = h * 0.75;
  const volHeight = h * 0.2;
  const volYOffset = yOffset + h * 0.8;
  
  // 1. 确定最值范围
  let priceMax = -Infinity;
  let priceMin = Infinity;
  let volMax = -Infinity;
  
  kline.forEach(d => {
    if (d.high > priceMax) priceMax = d.high;
    if (d.low < priceMin) priceMin = d.low;
    if (d.volume > volMax) volMax = d.volume;
  });
  
  const priceDiff = priceMax - priceMin || 0.1;
  priceMax = priceMax + priceDiff * 0.05;
  priceMin = priceMin - priceDiff * 0.05;
  
  // 2. 绘制网格线 (仅在 K 线主区画横网格)
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  const klineGridLines = 4;
  
  for (let i = 0; i < klineGridLines; i++) {
    const y = yOffset + (klineHeight / (klineGridLines - 1)) * i;
    ctx.beginPath();
    ctx.moveTo(xOffset, y);
    ctx.lineTo(xOffset + w, y);
    ctx.stroke();
    
    // 价格轴
    ctx.font = "11px Inter, sans-serif";
    ctx.fillStyle = palette.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const curPrice = priceMax - ((priceMax - priceMin) / (klineGridLines - 1)) * i;
    ctx.fillText(curPrice.toFixed(2), xOffset - 8, y);
  }
  
  // 3. 计算每个蜡烛的间距与位置
  const count = kline.length;
  // 预留蜡烛左右边隙
  const candleGap = 2.5;
  const colWidth = w / count;
  const candleWidth = Math.max(1.5, colWidth - candleGap);
  
  const klineCoords = kline.map((d, idx) => {
    const cx = xOffset + colWidth * idx + colWidth / 2;
    
    const scaleY = (val) => {
      const ratio = (val - priceMin) / (priceMax - priceMin);
      return yOffset + klineHeight - ratio * klineHeight;
    };
    
    const yOpen = scaleY(d.open);
    const yClose = scaleY(d.close);
    const yHigh = scaleY(d.high);
    const yLow = scaleY(d.low);
    
    const isUp = d.close >= d.open;
    
    // 成交量Y
    const vHeight = (d.volume / volMax) * volHeight;
    const vY = volYOffset + volHeight - vHeight;
    
    return { cx, yOpen, yClose, yHigh, yLow, isUp, data: d, vY, vHeight };
  });
  
  // 4. 绘制成交量网格基线
  ctx.beginPath();
  ctx.moveTo(xOffset, volYOffset);
  ctx.lineTo(xOffset + w, volYOffset);
  ctx.stroke();
  
  // 5. 绘制所有 K 线蜡烛与成交量柱体
  klineCoords.forEach(c => {
    const color = c.isUp ? "#ef4444" : "#10b981"; // 红涨绿跌
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.2;
    
    // 影线
    ctx.beginPath();
    ctx.moveTo(c.cx, c.yHigh);
    ctx.lineTo(c.cx, c.yLow);
    ctx.stroke();
    
    // 实体矩形
    const rectX = c.cx - candleWidth / 2;
    const rectY = Math.min(c.yOpen, c.yClose);
    const rectH = Math.max(1.5, Math.abs(c.yOpen - c.yClose));
    
    if (c.isUp) {
      // 涨：空心或实心，通常为实心比较突出
      ctx.fillRect(rectX, rectY, candleWidth, rectH);
    } else {
      // 跌：实心
      ctx.fillRect(rectX, rectY, candleWidth, rectH);
    }
    
    // 成交量柱状图
    ctx.fillRect(c.cx - candleWidth / 2, c.vY, candleWidth, c.vHeight);
  });
  
  // 6. X轴刻度 (日期标度，绘制起止和中点日期)
  ctx.fillStyle = palette.muted;
  ctx.font = "11px Inter, sans-serif";
  ctx.textBaseline = "top";
  
  ctx.textAlign = "left";
  ctx.fillText(kline[0].date, xOffset, yOffset + h + 8);
  
  ctx.textAlign = "center";
  ctx.fillText(kline[Math.floor(count / 2)].date, xOffset + w / 2, yOffset + h + 8);
  
  ctx.textAlign = "right";
  ctx.fillText(kline[count - 1].date, xOffset + w, yOffset + h + 8);
  
  // 7. 绘制交互十字线
  if (isHovering.value && hoverIndex.value >= 0 && hoverIndex.value < klineCoords.length) {
    const c = klineCoords[hoverIndex.value];
    
    ctx.beginPath();
    ctx.strokeStyle = "rgba(100, 116, 139, 0.4)";
    ctx.setLineDash([4, 4]);
    ctx.moveTo(c.cx, yOffset);
    ctx.lineTo(c.cx, yOffset + h);
    ctx.stroke();
    
    const hoverY = mouseY.value;
    if (hoverY >= yOffset && hoverY <= yOffset + klineHeight) {
      ctx.beginPath();
      ctx.moveTo(xOffset, hoverY);
      ctx.lineTo(xOffset + w, hoverY);
      ctx.stroke();
      
      // 水平价格标签
      ctx.setLineDash([]);
      ctx.fillStyle = palette.tooltip;
      ctx.fillRect(0, hoverY - 10, xOffset - 2, 20);
      
      // 反向折算当前鼠标Y的价格
      const hoverRatio = (yOffset + klineHeight - hoverY) / klineHeight;
      const hoverPrice = priceMin + hoverRatio * (priceMax - priceMin);
      
      ctx.fillStyle = palette.tooltipText;
      ctx.font = "10px Inter, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(hoverPrice.toFixed(2), xOffset - 8, hoverY);
    }
    ctx.setLineDash([]);
  }
}

// 监听鼠标事件用于十字光标
function handleMouseMove(e) {
  const canvas = chartCanvasRef.value;
  if (!canvas) return;
  
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  
  mouseX.value = x;
  mouseY.value = y;
  
  const paddingLeft = 60;
  const paddingRight = 60;
  const chartWidth = rect.width - paddingLeft - paddingRight;
  
  if (x >= paddingLeft && x <= rect.width - paddingRight) {
    isHovering.value = true;
    
    if (viewMode.value === "fund") {
      const count = fundHistoryData.value.list?.length || 0;
      if (count > 0) {
        const colWidth = chartWidth / (count - 1 || 1);
        const relativeX = x - paddingLeft;
        let idx = Math.round(relativeX / colWidth);
        if (idx < 0) idx = 0;
        if (idx >= count) idx = count - 1;
        
        if (idx !== hoverIndex.value) {
          hoverIndex.value = idx;
          drawChart();
        }
      }
    } else {
      const count = activeTab.value === "trend" 
        ? Math.max(trendData.value.points.length, selectedCode.value.startsWith("us") ? 390 : (selectedCode.value.startsWith("hk") ? 330 : 240))
        : klineData.value.list.length;
        
      if (count > 0) {
        const colWidth = chartWidth / count;
        const relativeX = x - paddingLeft;
        let idx = Math.floor(relativeX / colWidth);
        if (idx < 0) idx = 0;
        if (idx >= count) idx = count - 1;
        
        // 特殊防御，防止分时图点还没全满时越界
        if (activeTab.value === "trend" && idx >= trendData.value.points.length) {
          idx = trendData.value.points.length - 1;
        }
        
        if (idx !== hoverIndex.value) {
          hoverIndex.value = idx;
          drawChart();
        }
      }
    }
  } else {
    if (isHovering.value) {
      isHovering.value = false;
      hoverIndex.value = -1;
      drawChart();
    }
  }
}

function handleMouseLeave() {
  if (isHovering.value) {
    isHovering.value = false;
    hoverIndex.value = -1;
    drawChart();
  }
}

// 获取十字星定位点的详情数据
const hoverDetail = computed(() => {
  if (!isHovering.value || hoverIndex.value < 0) return null;
  
  if (viewMode.value === "fund") {
    const k = fundHistoryData.value.list[hoverIndex.value];
    if (!k) return null;
    const changePercent = k.changePercent;
    
    return {
      title: "净值详情",
      time: k.date,
      price: k.close.toFixed(4),
      change: (k.close * changePercent / (100 + changePercent) || 0).toFixed(4),
      changePercent: (changePercent > 0 ? "+" : "") + changePercent.toFixed(2) + "%",
      accumulatedClose: k.accumulatedClose ? k.accumulatedClose.toFixed(4) : "--"
    };
  }
  
  if (activeTab.value === "trend") {
    const pt = trendData.value.points[hoverIndex.value];
    if (!pt) return null;
    const prevClose = selectedStockInfo.value.prevClose || pt.price;
    const change = pt.price - prevClose;
    const changePercent = (change / prevClose) * 100;
    
    return {
      title: "分时指标",
      time: pt.time.slice(0, 2) + ":" + pt.time.slice(2, 4),
      price: pt.price.toFixed(2),
      change: change.toFixed(2),
      changePercent: changePercent.toFixed(2) + "%",
      avgPrice: pt.avgPrice ? pt.avgPrice.toFixed(2) : "--",
      volume: (pt.volume / 100).toFixed(0) + "手"
    };
  } else {
    const k = klineData.value.list[hoverIndex.value];
    if (!k) return null;
    const isUp = k.close >= k.open;
    const change = k.close - k.open;
    const changePercent = (change / k.open) * 100;
    
    return {
      title: "日K数据",
      time: k.date,
      open: k.open.toFixed(2),
      close: k.close.toFixed(2),
      high: k.high.toFixed(2),
      low: k.low.toFixed(2),
      change: change.toFixed(2),
      changePercent: changePercent.toFixed(2) + "%",
      volume: (k.volume / 10000).toFixed(2) + "万股",
      isUp
    };
  }
});

const displayDetail = computed(() => {
  if (isHovering.value && hoverIndex.value >= 0) {
    return hoverDetail.value;
  }
  
  if (viewMode.value === "fund") {
    const info = selectedFundInfo.value;
    if (!info || !selectedFundCode.value) return null;
    
    const change = Number(info.change);
    const changePercent = Number(info.changePercent);
    const changeStr = Number.isFinite(change) ? change.toFixed(4) : "--";
    const changePercentStr = Number.isFinite(changePercent)
      ? (changePercent > 0 ? "+" : "") + changePercent.toFixed(2) + "%"
      : "--";
    
    return {
      title: "基金净值",
      time: info.time || "--:--",
      price: info.price ? info.price.toFixed(4) : "--",
      change: changeStr,
      changePercent: changePercentStr,
      dwjz: info.dwjz ? info.dwjz.toFixed(4) : "--",
      jzrq: info.jzrq || "--"
    };
  }
  
  const info = selectedStockInfo.value;
  if (!info || !selectedCode.value) return null;
  
  const isUp = info.changePercent > 0;
  const changeStr = info.change !== undefined ? info.change.toFixed(2) : "0.00";
  const changePercentStr = info.changePercent !== undefined ? info.changePercent.toFixed(2) + "%" : "0.00%";
  
  if (activeTab.value === "trend") {
    // 格式化未 Hover 时的分时走向时间 (时分秒)
    let formattedTime = "--:--";
    if (info.time) {
      const rawTime = String(info.time).trim();
      if (rawTime.length === 14) {
        formattedTime = `${rawTime.slice(8, 10)}:${rawTime.slice(10, 12)}:${rawTime.slice(12, 14)}`;
      } else if (rawTime.length === 8) {
        formattedTime = `${rawTime.slice(0, 2)}:${rawTime.slice(2, 4)}:${rawTime.slice(4, 6)}`;
      } else {
        formattedTime = info.time.split(" ")[1]?.slice(0, 5) || info.time;
      }
    }
    
    return {
      title: "今日实时",
      time: formattedTime,
      price: info.price ? info.price.toFixed(2) : "--",
      change: changeStr,
      changePercent: changePercentStr,
      avgPrice: "--",
      volume: info.volume ? (info.volume / 10000).toFixed(2) + "万手" : "--"
    };
  } else {
    // 格式化未 Hover 时的日K线时间 (年月日)
    let formattedTime = "-----";
    if (info.time) {
      const rawTime = String(info.time).trim();
      if (rawTime.length === 14) {
        formattedTime = `${rawTime.slice(0, 4)}-${rawTime.slice(4, 6)}-${rawTime.slice(6, 8)}`;
      } else {
        formattedTime = info.time.split(" ")[0] || info.time;
      }
    }
    
    return {
      title: "最新日K",
      time: formattedTime,
      open: info.open ? info.open.toFixed(2) : "--",
      close: info.price ? info.price.toFixed(2) : "--",
      high: info.high ? info.high.toFixed(2) : "--",
      low: info.low ? info.low.toFixed(2) : "--",
      change: changeStr,
      changePercent: changePercentStr,
      volume: info.volume ? (info.volume / 10000).toFixed(2) + "万手" : "--",
      isUp
    };
  }
});

const displayDetailTone = computed(() => {
  let changeVal = 0;
  const detail = displayDetail.value;
  if (detail) {
    if (detail.change) {
      changeVal = parseFloat(detail.change);
    } else if (detail.changePercent) {
      changeVal = parseFloat(detail.changePercent);
    }
  }
  return getMarketTone(Number.isFinite(changeVal) ? changeVal : 0);
});

// 重绘适应屏幕尺寸变化
// 挂载
onMounted(async () => {
  stockPtr.bind();
  window.addEventListener("resize", positionHoldingSummary);
  window.addEventListener("scroll", positionHoldingSummary, true);
  document.addEventListener("pointerdown", dismissHoldingSummary);
  await loadWatchlistFromDb();
  await loadHoldingsFromDb();
  initRefreshInterval();
  
  let codeChanged = false;
  if (watchlist.value.length > 0) {
    // 默认展示第一只股票
    const savedCode = getScopedStorageItem("ma_stock_last_selected", props.storageScope);
    const targetCode = (savedCode && watchlist.value.includes(savedCode)) ? savedCode : watchlist.value[0];
    if (selectedCode.value !== targetCode) {
      selectedCode.value = targetCode;
      codeChanged = true;
    }
  }
  
  let fundCodeChanged = false;
  if (fundWatchlist.value.length > 0) {
    // 默认展示第一只基金
    const savedFundCode = getScopedStorageItem("ma_fund_last_selected", props.storageScope);
    const targetFundCode = (savedFundCode && fundWatchlist.value.includes(savedFundCode)) ? savedFundCode : fundWatchlist.value[0];
    if (selectedFundCode.value !== targetFundCode) {
      selectedFundCode.value = targetFundCode;
      fundCodeChanged = true;
    }
  }
  
  if (viewMode.value === "stock") {
    void fetchRealtimeData();
    if (!codeChanged) {
      void fetchChartData(selectedCode.value, false);
    }
  } else {
    void fetchFundRealtimeData();
    if (!fundCodeChanged) {
      void fetchFundChartData(selectedFundCode.value, false);
    }
  }
  
  startTimer();
  
  if (chartContainerRef.value) {
    resizeObserver = new ResizeObserver(() => {
      drawChart();
    });
    resizeObserver.observe(chartContainerRef.value);
  }
});

onBeforeUnmount(() => {
  holdingsLoadVersion += 1;
  window.removeEventListener("resize", positionHoldingSummary);
  window.removeEventListener("scroll", positionHoldingSummary, true);
  document.removeEventListener("pointerdown", dismissHoldingSummary);
  stopTimer();
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
});

// 记住上次选中的股票
watch(selectedCode, (newVal) => {
  if (newVal) {
    setScopedStorageItem("ma_stock_last_selected", props.storageScope, newVal);
  }
});

// 记住上次选中的基金
watch(selectedFundCode, (newVal) => {
  if (newVal) {
    setScopedStorageItem("ma_fund_last_selected", props.storageScope, newVal);
  }
});

watch(isDark, () => {
  void nextTick(drawChart);
});
</script>

<template>
  <div
    ref="stockDashboardRef"
    class="stock-dashboard p-3 lg:p-4 h-auto lg:h-full min-h-0 overflow-y-auto lg:overflow-hidden bg-slate-50/50 flex flex-col lg:grid lg:grid-rows-[auto_1fr] gap-3 lg:gap-3.5"
    :style="{ '--ptr-distance': `${stockPtr.state.distance}px` }"
  >
    <!-- 移动端下拉刷新指示器 -->
    <div class="ptr-indicator flex lg:hidden" aria-hidden="true">
      <RefreshCw :size="14" :class="{ 'is-spinning': stockPtr.state.refreshing }" />
      <span>{{ stockPtr.state.refreshing ? "正在刷新行情" : "下拉刷新行情" }}</span>
    </div>
    <!-- 头部功能区 -->
    <div class="stock-dashboard-header flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 glass-card py-1.5 px-3 rounded-xl border border-slate-100 bg-white/70 backdrop-blur-md shrink-0">
      <div class="stock-heading-group flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-6 w-full sm:w-auto">
        <div class="stock-title-block flex items-center gap-3">
          <div class="w-10 h-10 rounded-2xl bg-blue-500/10 flex items-center justify-center text-blue-500">
            <TrendingUp :size="22" stroke-width="2.5" />
          </div>
          <div>
            <h2 class="text-lg font-bold text-slate-800">{{ viewMode === 'stock' ? '股票实时走向' : '基金最新净值' }}</h2>
            <p class="text-xs text-slate-500" v-if="viewMode === 'stock'">
              大陆极速行情直连 • 
              <span v-if="refreshInterval > 99999">自动刷新已暂停</span>
              <span v-else>每 {{ refreshInterval }}s 自动刷新</span>
            </p>
            <p class="text-xs text-slate-500" v-else>
              大陆极速行情直连 • 
              <span v-if="fundRefreshInterval > 99999">自动刷新已暂停</span>
              <span v-else>每 {{ fundRefreshInterval }}s 自动刷新</span>
            </p>
          </div>
        </div>
        
        <!-- 股票/基金 视图切换滑块 -->
        <div class="stock-mode-switch flex p-0.5 rounded-xl bg-slate-100/80 border border-slate-200/50 self-start sm:self-auto shrink-0 shadow-inner">
          <button 
            @click="viewMode = 'stock'" 
            class="stock-mode-tab flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold transition-all duration-200"
            :class="[viewMode === 'stock' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800']"
          >
            <span>股票走向</span>
          </button>
          <button 
            @click="viewMode = 'fund'" 
            class="stock-mode-tab flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold transition-all duration-200"
            :class="[viewMode === 'fund' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800']"
          >
            <span>基金估值</span>
          </button>
        </div>
      </div>
      
      <!-- 倒计时与刷新 -->
      <div class="stock-refresh-row flex items-center gap-2 self-stretch sm:self-auto justify-between sm:justify-end">
        <div class="refresh-control" v-if="viewMode === 'stock'">
          <div class="relative shrink-0">
            <Clock :size="13" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <select 
              v-model="refreshInterval" 
              class="refresh-select"
              @change="handleIntervalChange"
            >
              <option :value="5">5s 极速</option>
              <option :value="10">10s 快速</option>
              <option :value="15">15s 常规</option>
              <option :value="30">30s 宽松</option>
              <option :value="60">60s 慢速</option>
              <option :value="999999">暂停自动</option>
            </select>
            <ChevronDown :size="14" class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
          <span 
            v-if="refreshInterval < 99999" 
            class="refresh-countdown"
            :class="{ 'is-paused': !isCurrentMarketOpen }"
            :title="!isCurrentMarketOpen ? '当前所选股票市场处于休市时段，自动刷新已暂停' : ''"
          >
            {{ isCurrentMarketOpen ? refreshCountdown + 's' : '休市' }}
          </span>
          <span v-else class="refresh-countdown is-paused">暂停</span>
        </div>
        
        <div class="refresh-control" v-else>
          <div class="relative shrink-0">
            <Clock :size="13" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <select 
              v-model="fundRefreshInterval" 
              class="refresh-select"
              @change="handleFundIntervalChange"
            >
              <option :value="60">60s 快速</option>
              <option :value="120">120s 正常</option>
              <option :value="300">300s 宽松</option>
              <option :value="600">600s 慢速</option>
              <option :value="999999">暂停自动</option>
            </select>
            <ChevronDown :size="14" class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
          <span 
            v-if="fundRefreshInterval < 99999" 
            class="refresh-countdown"
            :class="{ 'is-paused': !isCurrentMarketOpen }"
            :title="!isCurrentMarketOpen ? '当前基金估值处于休市时段，自动刷新已暂停' : ''"
          >
            {{ isCurrentMarketOpen ? fundRefreshCountdown + 's' : '休市' }}
          </span>
          <span v-else class="refresh-countdown is-paused">暂停</span>
        </div>
        
        <button 
          type="button"
          @click="triggerManualRefresh" 
          class="stock-refresh-button flex items-center justify-center w-9 h-9 rounded-full bg-blue-50 border border-blue-100 text-blue-600 hover:bg-blue-100 hover:scale-105 active:scale-95 transition"
          aria-label="立即刷新行情"
          title="立即刷新"
        >
          <RefreshCw :size="16" :class="{ 'animate-spin': isLoadingChart || isRefreshing }" />
        </button>
      </div>
    </div>

    <!-- 主体布局 -->
    <div class="stock-layout min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(264px,1fr)_minmax(0,3fr)] gap-4">
      <!-- 左侧栏：自选股列表 -->
      <div class="stock-sidebar lg:col-span-1 flex flex-col gap-4 lg:h-full lg:min-h-0">
        <!-- 搜索添加栏 -->
        <div class="stock-add-card glass-card p-4 rounded-3xl border border-slate-100 bg-white/70 backdrop-blur-md flex flex-col gap-3 shrink-0">
          <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">添加自选</span>
          <div class="flex gap-2">
            <div class="relative flex-1" v-if="viewMode === 'stock'">
              <input 
                v-model="searchInput"
                type="text" 
                placeholder="代号(如: 700, AAPL)" 
                class="w-full pl-9 pr-3 py-2 text-sm rounded-2xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                @keyup.enter="addStock"
              />
              <Search :size="15" class="absolute left-3.5 top-3 text-slate-400" />
            </div>
            <div class="relative flex-1" v-else>
              <input 
                v-model="fundSearchInput"
                type="text" 
                placeholder="基金代码(如: 001811)" 
                class="w-full pl-9 pr-3 py-2 text-sm rounded-2xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                @keyup.enter="addFund"
              />
              <Search :size="15" class="absolute left-3.5 top-3 text-slate-400" />
            </div>
            <button 
              type="button"
              @click="viewMode === 'stock' ? addStock() : addFund()"
              :disabled="isSearching"
              class="stock-add-button w-9 h-9 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shadow-lg shadow-blue-500/10 hover:shadow-blue-500/20 transition disabled:opacity-50"
              :aria-label="viewMode === 'stock' ? '添加自选股票' : '添加自选基金'"
            >
              <Plus :size="18" />
            </button>
          </div>
        </div>

        <!-- 自选列表 -->
        <div class="stock-watchlist-card glass-card p-4 rounded-3xl border border-slate-100 bg-white/70 backdrop-blur-md flex-1 min-h-0 flex flex-col gap-3">
          <div class="flex justify-between items-center px-1">
            <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider" v-if="viewMode === 'stock'">
              自选股票 ({{ watchlist.length }})
            </span>
            <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider" v-else>
              自选基金 ({{ fundWatchlist.length }})
            </span>
          </div>
          
          <!-- 股票自选列表 -->
          <div v-if="viewMode === 'stock'" class="flex-1 min-h-0 flex flex-col gap-2.5 overflow-y-auto pr-1 scrollbar-thin">
            <div 
              v-for="code in sortedWatchlist" 
              :key="code"
              @click="selectedCode = code"
              :aria-current="selectedCode === code ? 'true' : undefined"
              class="stock-watchlist-item group relative flex items-center justify-between p-3.5 rounded-2xl border transition cursor-pointer hover:-translate-y-[2px]"
              :class="[
                selectedCode === code 
                  ? 'bg-blue-50/60 border-blue-200 text-blue-900 shadow-md shadow-blue-500/5' 
                  : 'bg-white border-slate-100 hover:bg-slate-50/50 hover:border-slate-200 text-slate-800'
              ]"
            >
              <div class="flex flex-col gap-0.5">
                <span class="font-bold text-sm truncate max-w-[120px]">{{ stocksRealtime[code]?.name || '加载中...' }}</span>
                <span class="text-[10px] text-slate-400 font-mono tracking-wider flex items-center gap-1">
                  <Pin v-if="pinnedCodes.includes(code)" :size="9" class="text-amber-500 shrink-0" />
                  <span>{{ code.toUpperCase() }}</span>
                </span>
              </div>

              <div class="flex items-center gap-1.5">
                <div class="flex flex-col items-end">
                  <span class="font-mono font-bold text-sm">
                    {{ stocksRealtime[code]?.price ? stocksRealtime[code].price.toFixed(2) : '--' }}
                  </span>
                  
                  <!-- 涨跌幅Badge -->
                  <span 
                    v-if="stocksRealtime[code]"
                    class="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                    :class="[
                      stocksRealtime[code].changePercent > 0 
                        ? 'bg-rose-50 text-rose-600' 
                        : (stocksRealtime[code].changePercent < 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500')
                    ]"
                  >
                    {{ stocksRealtime[code].changePercent > 0 ? '+' : '' }}{{ stocksRealtime[code].changePercent.toFixed(2) }}%
                  </span>
                </div>

                <!-- 操作按钮组 -->
                <div class="flex items-center gap-1">
                  <!-- 置顶按钮 -->
                  <button 
                    @click="togglePin(code, $event)"
                    class="stock-list-action-button w-7 h-7 rounded-xl flex items-center justify-center transition shrink-0"
                    :class="[
                      pinnedCodes.includes(code)
                        ? 'text-amber-500 bg-amber-50 hover:bg-amber-100 opacity-100'
                        : 'opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-600 hover:bg-slate-100'
                    ]"
                    :title="pinnedCodes.includes(code) ? '取消置顶' : '置顶股票'"
                  >
                    <Pin :size="12" :class="{ 'rotate-45 text-slate-400': !pinnedCodes.includes(code) }" />
                  </button>

                  <!-- 删除按钮 -->
                  <button 
                    @click="removeStock(code, $event)"
                    class="stock-list-action-button opacity-0 group-hover:opacity-100 w-7 h-7 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-500 flex items-center justify-center transition shrink-0"
                    title="移出名单"
                  >
                    <Trash2 :size="13" />
                  </button>
                </div>
              </div>
            </div>

            <div v-if="watchlist.length === 0" class="text-center py-8 text-slate-400 text-xs flex flex-col gap-2 items-center">
              <HelpCircle :size="24" class="text-slate-300" />
              <span>暂无自选股，请在上方输入添加</span>
            </div>
          </div>
          
          <!-- 基金自选列表 -->
          <div v-else class="flex-1 min-h-0 flex flex-col gap-2.5 overflow-y-auto pr-1 scrollbar-thin">
            <div 
              v-for="code in sortedFundWatchlist" 
              :key="code"
              @click="selectedFundCode = code"
              :aria-current="selectedFundCode === code ? 'true' : undefined"
              class="stock-watchlist-item group relative flex items-center justify-between p-3.5 rounded-2xl border transition cursor-pointer hover:-translate-y-[2px]"
              :class="[
                selectedFundCode === code 
                  ? 'bg-blue-50/60 border-blue-200 text-blue-900 shadow-md shadow-blue-500/5' 
                  : 'bg-white border-slate-100 hover:bg-slate-50/50 hover:border-slate-200 text-slate-800'
              ]"
            >
              <div class="flex flex-col gap-0.5">
                  <span class="font-bold text-sm whitespace-normal break-all max-w-[140px]">{{ fundsRealtime[code]?.name || '加载中...' }}</span>
                <span class="text-[10px] text-slate-400 font-mono tracking-wider flex items-center gap-1">
                  <Pin v-if="fundPinnedCodes.includes(code)" :size="9" class="text-amber-500 shrink-0" />
                  <span>{{ code }}</span>
                </span>
              </div>

              <div class="flex items-center gap-1.5">
                <div class="flex flex-col items-end">
                  <span class="font-mono font-bold text-sm">
                    {{ fundsRealtime[code]?.price ? fundsRealtime[code].price.toFixed(4) : '--' }}
                  </span>
                  
                  <!-- 涨跌幅Badge -->
                  <span 
                    v-if="fundsRealtime[code]?.dataStatus === 'available'"
                    class="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                    :class="[
                      fundsRealtime[code].changePercent > 0 
                        ? 'bg-rose-50 text-rose-600' 
                        : (fundsRealtime[code].changePercent < 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500')
                    ]"
                  >
                    {{ fundsRealtime[code].changePercent > 0 ? '+' : '' }}{{ fundsRealtime[code].changePercent.toFixed(2) }}%
                  </span>
                  <span v-else-if="fundsRealtime[code]?.dataStatus === 'unavailable'" class="text-[10px] font-semibold text-amber-600">暂不可用</span>
                </div>

                <!-- 操作按钮组 -->
                <div class="flex items-center gap-1">
                  <!-- 置顶按钮 -->
                  <button 
                    @click="toggleFundPin(code, $event)"
                    class="stock-list-action-button w-7 h-7 rounded-xl flex items-center justify-center transition shrink-0"
                    :class="[
                      fundPinnedCodes.includes(code)
                        ? 'text-amber-500 bg-amber-50 hover:bg-amber-100 opacity-100'
                        : 'opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-600 hover:bg-slate-100'
                    ]"
                    :title="fundPinnedCodes.includes(code) ? '取消置顶' : '置顶基金'"
                  >
                    <Pin :size="12" :class="{ 'rotate-45 text-slate-400': !fundPinnedCodes.includes(code) }" />
                  </button>

                  <!-- 删除按钮 -->
                  <button 
                    @click="removeFund(code, $event)"
                    class="stock-list-action-button opacity-0 group-hover:opacity-100 w-7 h-7 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-500 flex items-center justify-center transition shrink-0"
                    title="移出名单"
                  >
                    <Trash2 :size="13" />
                  </button>
                </div>
              </div>
            </div>

            <div v-if="fundWatchlist.length === 0" class="text-center py-8 text-slate-400 text-xs flex flex-col gap-2 items-center">
              <HelpCircle :size="24" class="text-slate-300" />
              <span>暂无自选基金，请在上方输入添加</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 右侧栏：图表查看器 -->
      <div class="stock-primary min-w-0 flex flex-col gap-4 lg:h-full lg:min-h-0 lg:overflow-y-auto">
        <!-- 实时详细行情板块 -->
        <div
          class="stock-quote-card glass-card p-3 lg:py-2.5 lg:px-4 rounded-3xl border border-slate-100 bg-white/70 backdrop-blur-md flex flex-col gap-2.5 shrink-0"
        >
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <div class="flex items-center gap-2.5">
                <h1 class="text-lg lg:text-xl font-bold text-slate-800">
                  {{ viewMode === 'stock' ? selectedStockInfo.name : selectedFundInfo.name }}
                </h1>
                <button
                  type="button"
                  @click="openHoldingEditor(viewMode, viewMode === 'stock' ? selectedCode : selectedFundCode)"
                  class="stock-code-trigger text-xs font-mono px-2 py-0.5 rounded bg-slate-100 border border-slate-200/50 text-slate-500 tracking-wider cursor-pointer select-none hover:bg-slate-200 active:scale-95 transition"
                  title="配置持仓"
                  aria-haspopup="dialog"
                  aria-controls="stock-holding-editor"
                >
                  {{ viewMode === 'stock' ? selectedCode.toUpperCase() : selectedFundCode }}
                </button>
                <button
                  v-if="currentHoldingInfo"
                  ref="holdingSummaryTrigger"
                  type="button"
                  class="holding-profit-trigger"
                  :class="`holding-profit-trigger-${currentHoldingInfo.profitTone}`"
                  :aria-expanded="isHoldingSummaryOpen"
                  aria-controls="holding-profit-popover-panel"
                  aria-label="查看持仓盈亏"
                  @pointerenter="$event.pointerType === 'mouse' && (isHoldingSummaryOpen = true)"
                  @pointerleave="$event.pointerType === 'mouse' && (isHoldingSummaryOpen = false)"
                  @focus="$event.target.matches(':focus-visible') && (isHoldingSummaryOpen = true)"
                  @blur="isHoldingSummaryOpen = false"
                  @keydown.esc="isHoldingSummaryOpen = false"
                  @click="isHoldingSummaryOpen = true"
                >
                  <DollarSign :size="14" aria-hidden="true" />
                </button>
                <Teleport to="body">
                  <section
                    v-if="isHoldingSummaryOpen && currentHoldingInfo"
                    id="holding-profit-popover-panel"
                    ref="holdingSummaryPanel"
                    class="holding-profit-popover-panel"
                    :style="holdingSummaryPosition"
                    aria-label="持仓盈亏摘要"
                  >
                    <div class="holding-profit-context">
                      <span class="holding-profit-title">持仓盈亏</span>
                      <div class="holding-profit-meta">
                        <span class="holding-profit-meta-item">
                          <span class="holding-profit-meta-label">持仓</span>
                          <strong class="holding-profit-meta-value">{{ currentHoldingInfo.count }}{{ viewMode === 'stock' ? '股' : '份' }}</strong>
                        </span>
                        <span class="holding-profit-meta-item">
                          <span class="holding-profit-meta-label">成本价</span>
                          <strong class="holding-profit-meta-value">{{ formatHoldingPrice(currentHoldingInfo.price) }}</strong>
                        </span>
                        <span class="holding-profit-meta-item">
                          <span class="holding-profit-meta-label">总成本</span>
                          <strong class="holding-profit-meta-value">{{ currentHoldingInfo.cost.toFixed(2) }}</strong>
                        </span>
                        <span class="holding-profit-meta-item">
                          <span class="holding-profit-meta-label">市值</span>
                          <strong class="holding-profit-meta-value">{{ currentHoldingInfo.currentVal.toFixed(2) }}</strong>
                        </span>
                      </div>
                    </div>

                    <div class="holding-profit-grid">
                      <div class="holding-profit-item" :class="`holding-profit-${currentHoldingInfo.profitTone}`">
                        <div class="holding-profit-label-row">
                          <span>总盈亏</span>
                          <span class="holding-profit-state">
                            {{ currentHoldingInfo.profitTone === 'up' ? '盈利' : (currentHoldingInfo.profitTone === 'down' ? '亏损' : '持平') }}
                          </span>
                        </div>
                        <strong class="holding-profit-value">
                          {{ currentHoldingInfo.profit > 0 ? '+' : '' }}{{ currentHoldingInfo.profit.toFixed(2) }}
                        </strong>
                        <span class="holding-profit-percent">
                          {{ currentHoldingInfo.profitPercent > 0 ? '+' : '' }}{{ currentHoldingInfo.profitPercent.toFixed(2) }}%
                        </span>
                      </div>

                      <div class="holding-profit-item" :class="`holding-profit-${currentHoldingInfo.dailyProfitTone}`">
                        <div class="holding-profit-label-row">
                          <span>{{ currentHoldingInfo.dailyEstimated ? '较昨收估算' : '当日盈亏' }}</span>
                          <span class="holding-profit-state">
                            {{ currentHoldingInfo.dailyUnavailable ? '' : (currentHoldingInfo.dailyProfitTone === 'up' ? '盈利' : (currentHoldingInfo.dailyProfitTone === 'down' ? '亏损' : '持平')) }}
                          </span>
                        </div>
                        <template v-if="!currentHoldingInfo.dailyUnavailable">
                          <strong class="holding-profit-value">
                            {{ currentHoldingInfo.dailyProfit > 0 ? '+' : '' }}{{ currentHoldingInfo.dailyProfit.toFixed(2) }}
                          </strong>
                          <span class="holding-profit-percent">
                            {{ currentHoldingInfo.dailyProfitPercent > 0 ? '+' : '' }}{{ currentHoldingInfo.dailyProfitPercent.toFixed(2) }}%
                          </span>
                        </template>
                        <span v-else class="holding-profit-unavailable">{{ currentHoldingInfo.dailyUnavailable }}</span>
                      </div>
                    </div>
                  </section>
                </Teleport>
              </div>
              <p class="text-xs text-slate-400 mt-0.5">
                {{ viewMode === 'stock' ? `更新时间: ${formatStockTime(selectedStockInfo.time)}` : `净值日期: ${selectedFundInfo.jzrq || '--'}` }}
              </p>
            </div>

            <!-- 价格大字号显示 -->
            <div class="flex items-baseline gap-3">
              <span class="text-2xl lg:text-3xl font-extrabold font-mono tracking-tight" :class="[ (viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) > 0 ? 'text-rose-500' : ((viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) < 0 ? 'text-emerald-500' : 'text-slate-700')]">
                {{ viewMode === 'stock' ? (selectedStockInfo.price ? selectedStockInfo.price.toFixed(2) : '--') : (selectedFundInfo.price ? selectedFundInfo.price.toFixed(4) : '--') }}
              </span>
              <div class="flex flex-col">
                <span class="text-xs font-bold font-mono" :class="[(viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) > 0 ? 'text-rose-500' : ((viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) < 0 ? 'text-emerald-500' : 'text-slate-500')]">
                  {{ (viewMode === 'stock' ? selectedStockInfo.change : selectedFundInfo.change) > 0 ? '+' : '' }}{{ viewMode === 'stock' ? (selectedStockInfo.change ? selectedStockInfo.change.toFixed(2) : '0.00') : (selectedFundInfo.change ? selectedFundInfo.change.toFixed(4) : '0.0000') }}
                </span>
                <span class="text-xs font-black font-mono" :class="[(viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) > 0 ? 'text-rose-500' : ((viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) < 0 ? 'text-emerald-500' : 'text-slate-500')]">
                  {{ (viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) > 0 ? '+' : '' }}{{ (viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) ? (viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent).toFixed(2) : '0.00' }}%
                </span>
              </div>
            </div>
          </div>

          <Teleport to="body">
            <dialog
              id="stock-holding-editor"
              ref="holdingEditorDialog"
              class="holding-editor"
              aria-labelledby="stock-holding-editor-title"
              @cancel="cancelHoldingEditor"
              @click="$event.target === holdingEditorDialog && !isHoldingSaving && closeHoldingEditor()"
            >
              <div class="holding-editor-content">
                <header class="holding-editor-heading">
                  <h2 id="stock-holding-editor-title">持仓配置</h2>
                  <span>{{ viewMode === 'stock' ? selectedStockInfo.name : selectedFundInfo.name }}</span>
                  <button type="button" :disabled="isHoldingSaving" autofocus @click="closeHoldingEditor">关闭</button>
                </header>

                <p v-if="holdingsLoadState !== 'ready'" class="holding-editor-status" role="status">
                  {{ holdingsLoadState === 'loading' ? '正在读取持仓…' : '读取持仓失败。' }}
                  <button v-if="holdingsLoadState === 'error'" type="button" @click="loadHoldingsFromDb">重试</button>
                </p>
                <fieldset v-else :disabled="isHoldingSaving" class="holding-editor-fields">
                  <form class="holding-editor-form" novalidate @submit.prevent="saveCurrentHolding">
                    <div class="holding-editor-inputs">
                      <label>
                        <span>{{ viewMode === 'stock' ? '买入均价' : '买入净值' }}</span>
                        <input v-model="editHoldingPrice" name="holding-price" type="number" min="0" step="any" inputmode="decimal" @input="holdingEditorError = ''" />
                      </label>
                      <label>
                        <span>{{ viewMode === 'stock' ? '持仓股数' : '持有份额' }}</span>
                        <input v-model="editHoldingCount" name="holding-count" type="number" min="0" :step="viewMode === 'stock' ? 1 : 'any'" :inputmode="viewMode === 'stock' ? 'numeric' : 'decimal'" @input="holdingEditorError = ''" />
                      </label>
                      <div v-if="viewMode === 'stock'" class="holding-editor-date">
                        <label>
                          <span>全部买入日期（选填）</span>
                          <input v-model="editHoldingBuyDate" name="holding-buy-date" type="date" :max="holdingEditorToday" @input="holdingEditorError = ''" />
                        </label>
                        <button type="button" @click="editHoldingBuyDate = shanghaiDateFormatter.format(new Date()); holdingEditorError = ''">今天</button>
                      </div>
                    </div>
                    <div class="holding-editor-actions">
                      <button type="button" @click="clearCurrentHolding">清空持仓</button>
                      <button type="submit" class="holding-editor-primary">{{ isHoldingSaving ? '保存中…' : '保存' }}</button>
                    </div>
                  </form>

                  <form v-if="configuredHoldingForProjection" class="holding-editor-add" novalidate @submit.prevent="applyHoldingPurchaseProjection">
                    <h3>加仓测算</h3>
                    <div class="holding-editor-inputs">
                      <div class="stock-buy-price-field">
                        <label for="stock-buy-price">加仓价格</label>
                        <input
                          v-model="simulatedBuyPrice"
                          id="stock-buy-price"
                          type="number"
                          min="0"
                          :step="viewMode === 'stock' ? 0.01 : 'any'"
                          inputmode="decimal"
                          :aria-describedby="viewMode === 'stock' ? 'stock-buy-price-open-change' : undefined"
                          @focus="initSimulatedBuyPriceIfEmpty"
                          @mousedown="initSimulatedBuyPriceIfEmpty"
                          @touchstart="initSimulatedBuyPriceIfEmpty"
                        />
                        <span v-if="simulatedBuyPrevCloseComparison"
                              id="stock-buy-price-open-change"
                              class="stock-buy-open-comparison"
                              :class="`is-${simulatedBuyPrevCloseComparison.tone}`"
                              :title="simulatedBuyPrevCloseComparison.title"
                              role="status">
                          {{ simulatedBuyPrevCloseComparison.text }}
                        </span>
                      </div>
                      <label>
                        <span>{{ viewMode === 'stock' ? '加仓股数' : '加仓份额' }}</span>
                        <input
                          v-model="simulatedBuyCount"
                          name="holding-add-count"
                          type="number"
                          min="0"
                          :step="viewMode === 'stock' ? 100 : 'any'"
                          :inputmode="viewMode === 'stock' ? 'numeric' : 'decimal'"
                        />
                      </label>
                    </div>

                    <dl class="holding-editor-projection" aria-label="加仓测算结果">
                      <div v-for="metric in holdingProjectionMetrics" :key="metric.label">
                        <dt>{{ metric.label }}</dt>
                        <dd :class="{ 'is-empty': !metric.value }" :title="metric.value || undefined">{{ metric.value || '—' }}</dd>
                      </div>
                    </dl>

                    <div class="holding-editor-actions">
                      <button type="button" @click="resetHoldingPurchaseProjection">清空测算</button>
                      <button type="submit" class="holding-editor-primary" :disabled="!holdingPurchaseProjection">
                        {{ viewMode === 'stock' ? '记录今日加仓' : '一键加仓' }}
                      </button>
                    </div>
                  </form>
                  <p class="holding-editor-error" role="alert">{{ holdingEditorError }}</p>
                </fieldset>
              </div>
            </dialog>
          </Teleport>

          <!-- 六大核心数据网格 (股票) -->
          <div v-if="viewMode === 'stock'" class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 lg:gap-4 py-1.5 px-3 rounded-2xl bg-slate-50/50 border border-slate-200/20">
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">今日开盘</span>
              <span class="font-mono text-sm font-bold text-slate-700">{{ selectedStockInfo.open ? selectedStockInfo.open.toFixed(2) : '--' }}</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">昨日收盘</span>
              <span class="font-mono text-sm font-bold text-slate-700">{{ selectedStockInfo.prevClose ? selectedStockInfo.prevClose.toFixed(2) : '--' }}</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">最高价格</span>
              <span class="font-mono text-sm font-bold text-rose-500">{{ selectedStockInfo.high ? selectedStockInfo.high.toFixed(2) : '--' }}</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">最低价格</span>
              <span class="font-mono text-sm font-bold text-emerald-500">{{ selectedStockInfo.low ? selectedStockInfo.low.toFixed(2) : '--' }}</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">换手率</span>
              <span class="font-mono text-sm font-bold text-slate-700">{{ selectedStockInfo.turnover ? selectedStockInfo.turnover.toFixed(2) + '%' : '--' }}</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">总市值</span>
              <span class="font-mono text-sm font-bold text-slate-700">{{ selectedStockInfo.marketCap ? selectedStockInfo.marketCap.toFixed(2) + '亿' : '--' }}</span>
            </div>
          </div>
          
          <!-- 六大核心数据网格 (基金) -->
          <div v-else class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 lg:gap-4 py-1.5 px-3 rounded-2xl bg-slate-50/50 border border-slate-200/20">
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">最新单位净值</span>
              <span class="font-mono text-sm font-bold text-blue-600">{{ selectedFundInfo.price ? selectedFundInfo.price.toFixed(4) : '--' }}</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">上个净值</span>
              <span class="font-mono text-sm font-bold text-slate-700">{{ selectedFundInfo.dwjz ? selectedFundInfo.dwjz.toFixed(4) : '--' }}</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">最新净值日期</span>
              <span class="font-mono text-sm font-bold text-slate-700">{{ selectedFundInfo.jzrq || '--' }}</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">净值涨跌幅</span>
              <span class="font-mono text-sm font-bold" :class="[selectedFundInfo.changePercent > 0 ? 'text-rose-500' : (selectedFundInfo.changePercent < 0 ? 'text-emerald-500' : 'text-slate-700')]">
                {{ selectedFundInfo.changePercent > 0 ? '+' : '' }}{{ selectedFundInfo.changePercent ? selectedFundInfo.changePercent.toFixed(2) + '%' : '0.00%' }}
              </span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">数据状态</span>
              <span class="font-mono text-sm font-bold" :class="selectedFundInfo.dataStatus === 'available' ? 'text-emerald-600' : 'text-amber-600'">{{ selectedFundInfo.dataStatus === 'available' ? '已更新' : (selectedFundInfo.message || '加载中') }}</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">净值变动</span>
              <span class="font-mono text-sm font-bold" :class="[selectedFundInfo.change > 0 ? 'text-rose-500' : (selectedFundInfo.change < 0 ? 'text-emerald-500' : 'text-slate-700')]">
                {{ selectedFundInfo.change > 0 ? '+' : '' }}{{ selectedFundInfo.change ? selectedFundInfo.change.toFixed(4) : '0.0000' }}
              </span>
            </div>
          </div>
        </div>

        <!-- 趋势图表舱 -->
        <div
          class="stock-chart-card glass-card p-4 lg:p-5 rounded-3xl border border-slate-100 bg-white/70 backdrop-blur-md flex-1 min-h-0 flex flex-col gap-4"
          :class="{ 'stock-chart-card--fund': viewMode === 'fund' }"
        >
          <div class="stock-mobile-chart-summary" aria-label="当前标的行情摘要">
            <div class="stock-mobile-chart-name">
              <strong>{{ viewMode === 'stock' ? selectedStockInfo.name : selectedFundInfo.name }}</strong>
              <span>{{ viewMode === 'stock' ? selectedCode.toUpperCase() : selectedFundCode }}</span>
            </div>
            <div class="stock-mobile-chart-price">
              <strong :class="[(viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) > 0 ? 'text-rose-500' : ((viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) < 0 ? 'text-emerald-500' : 'text-slate-700')]">
                {{ viewMode === 'stock' ? (selectedStockInfo.price ? selectedStockInfo.price.toFixed(2) : '--') : (selectedFundInfo.price ? selectedFundInfo.price.toFixed(4) : '--') }}
              </strong>
              <span :class="[(viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) > 0 ? 'text-rose-500' : ((viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) < 0 ? 'text-emerald-500' : 'text-slate-500')]">
                {{ (viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) > 0 ? '+' : '' }}{{ (viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent) ? (viewMode === 'stock' ? selectedStockInfo.changePercent : selectedFundInfo.changePercent).toFixed(2) : '0.00' }}%
              </span>
            </div>
          </div>
          <!-- 切换 Tab 及十字标详情栏 -->
          <div class="stock-chart-toolbar flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
            <div class="stock-chart-tabs flex p-0.5 rounded-xl bg-slate-100 border border-slate-200/30 self-start" v-if="viewMode === 'stock'">
              <button 
                @click="activeTab = 'trend'" 
                class="stock-chart-tab flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold transition"
                :class="[activeTab === 'trend' ? 'bg-white text-blue-600 shadow' : 'text-slate-500 hover:text-slate-800']"
              >
                <Activity :size="13" />
                <span>分时走向</span>
              </button>
              <button 
                @click="activeTab = 'kline'" 
                class="stock-chart-tab flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold transition"
                :class="[activeTab === 'kline' ? 'bg-white text-blue-600 shadow' : 'text-slate-500 hover:text-slate-800']"
              >
                <BarChart2 :size="13" />
                <span>日 K 线</span>
              </button>
            </div>
            
            <div class="stock-fund-chart-label flex p-0.5 rounded-xl bg-slate-100 border border-slate-200/30 self-start cursor-default" v-else>
              <div class="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-white text-blue-600 shadow">
                <TrendingUp :size="13" />
                <span>历史单位净值走势</span>
              </div>
            </div>
            
            <!-- 十字光标悬浮/实时报价常驻详情栏 -->
            <div 
              v-if="displayDetail" 
              class="market-detail-bar w-full md:flex-1 grid grid-cols-2 md:grid-cols-6 gap-2 h-auto md:h-9 items-center px-4 py-2 md:py-0 rounded-2xl text-[11px] font-medium shrink-0"
              :class="`market-detail-${displayDetailTone}`"
            >
              <!-- 标题 -->
              <div class="market-detail-title flex items-center gap-1 font-bold col-span-1 whitespace-nowrap">
                <Award :size="12" class="market-detail-icon shrink-0" />
                <span>{{ displayDetail.title }}</span>
              </div>
              
              <!-- 股票属性 -->
              <template v-if="viewMode === 'stock'">
                <!-- 时间 -->
                <div class="whitespace-nowrap text-slate-500">
                  时间: <strong class="font-mono text-slate-700">{{ displayDetail.time }}</strong>
                </div>
                <!-- 价格/开收 -->
                <div class="whitespace-nowrap text-slate-500">
                  <template v-if="displayDetail.price !== undefined">
                    价格: <strong class="font-mono market-detail-emphasis">{{ displayDetail.price }}</strong>
                  </template>
                  <template v-else-if="displayDetail.open !== undefined">
                    开/收: <strong class="font-mono text-slate-700">{{ displayDetail.open }}/{{ displayDetail.close }}</strong>
                  </template>
                </div>
                <!-- 均价/高低 -->
                <div class="whitespace-nowrap text-slate-500">
                  <template v-if="displayDetail.avgPrice !== undefined">
                    均价: <strong class="font-mono text-slate-700">{{ displayDetail.avgPrice }}</strong>
                  </template>
                  <template v-else-if="displayDetail.high !== undefined">
                    高/低: <strong class="font-mono text-slate-700">{{ displayDetail.high }}/{{ displayDetail.low }}</strong>
                  </template>
                </div>
                <!-- 涨跌幅 -->
                <div class="whitespace-nowrap text-slate-500">
                  涨跌: 
                  <strong 
                    class="font-mono" 
                    :class="[
                      displayDetail.change.startsWith('-') 
                        ? 'text-emerald-600 font-bold' 
                        : (displayDetail.change === '0.00' ? 'text-slate-500' : 'text-rose-600 font-bold')
                    ]"
                  >
                    {{ displayDetail.change }} ({{ displayDetail.changePercent }})
                  </strong>
                </div>
                <!-- 成交量 -->
                <div class="whitespace-nowrap text-slate-500">
                  成交量: <strong class="font-mono text-slate-700">{{ displayDetail.volume }}</strong>
                </div>
              </template>
              
              <!-- 基金属性 -->
              <template v-else>
                <!-- 时间 / 日期 -->
                <div class="whitespace-nowrap text-slate-500">
                  日期/时间: <strong class="font-mono text-slate-700">{{ displayDetail.time }}</strong>
                </div>
                <!-- 净值 / 估值 -->
                <div class="whitespace-nowrap text-slate-500">
                  单位净值: <strong class="font-mono market-detail-emphasis">{{ displayDetail.price }}</strong>
                </div>
                <!-- 累计净值 -->
                <div class="whitespace-nowrap text-slate-500">
                  累计净值: <strong class="font-mono text-slate-700">{{ displayDetail.accumulatedClose || displayDetail.dwjz || '--' }}</strong>
                </div>
                <!-- 净值增长率 -->
                <div class="whitespace-nowrap text-slate-500 col-span-2">
                  净值涨跌:
                  <strong 
                    class="font-mono" 
                    :class="[
                      displayDetail.changePercent.startsWith('-') 
                        ? 'text-emerald-600 font-bold' 
                        : (displayDetail.changePercent === '0.00%' ? 'text-slate-500' : 'text-rose-600 font-bold')
                    ]"
                  >
                    {{ displayDetail.change }} ({{ displayDetail.changePercent }})
                  </strong>
                </div>
                <div></div>
              </template>
            </div>
          </div>

          <!-- Canvas 容器 -->
          <div ref="chartContainerRef" class="stock-chart-canvas relative w-full aspect-[16/9] lg:aspect-auto lg:flex-1 lg:min-h-[220px] bg-slate-50/40 rounded-2xl border border-slate-200/30 overflow-hidden">
            <canvas 
              ref="chartCanvasRef"
              @mousemove="handleMouseMove"
              @mouseleave="handleMouseLeave"
              class="absolute inset-0 w-full h-full cursor-crosshair"
            ></canvas>
            
            <div 
              v-if="isLoadingChart" 
              class="absolute inset-0 flex items-center justify-center bg-white/40 backdrop-blur-[1px] transition"
            >
              <span class="loading loading-spinner loading-md text-blue-500"></span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stock-dashboard {
  container: stock-view / inline-size;
}

.stock-watchlist-card {
  container: watchlist / inline-size;
}

.stock-watchlist-item {
  flex-shrink: 0;
  flex-wrap: wrap;
  gap: 6px;
}

.stock-watchlist-item > div:first-child {
  flex: 1 1 76px;
  min-width: 0;
}

.stock-watchlist-item > div:last-child {
  margin-left: auto;
}

@container watchlist (max-width: 250px) {
  .stock-watchlist-item { padding: 9px 8px; }
}

:global(html.dark .stock-dashboard .stock-mode-tab.text-blue-600),
:global(html.dark .stock-dashboard .stock-chart-tab.text-blue-600) {
  color: #93c5fd;
}

/* 行情详情按字段分行，避免窄图表把六组数字压在一起。 */
@media (min-width: 821px) {
  .stock-chart-toolbar {
    flex-wrap: wrap;
    gap: 8px 16px;
  }

  .stock-chart-tabs, .stock-fund-chart-label {
    flex-shrink: 0;
  }

  .market-detail-bar {
    display: flex;
    flex: 1 1 540px;
    flex-wrap: wrap;
    gap: 4px 12px;
    justify-content: space-between;
    min-height: 36px;
    height: auto;
    padding-block: 6px;
  }
}

/* 让名称和价格继承浅色前景，涨跌标记仍用自身的配色。 */
:global(html.dark .stock-watchlist-item[aria-current="true"]) {
  color: #bfdbfe;
}

.holding-editor,
.holding-profit-popover-panel {
  --holding-surface: #fff;
  --holding-text: #1e293b;
  --holding-muted: #52647a;
  --holding-border: #cbd5e1;
  --holding-soft: #f1f5f9;
  --holding-accent: #1d4ed8;
  --holding-accent-text: #fff;
  --holding-up: #be123c;
  --holding-down: #047857;
}

:global(html.dark :is(.holding-editor, .holding-profit-popover-panel)) {
  --holding-surface: #182436;
  --holding-text: #e2e8f0;
  --holding-muted: #b0bed1;
  --holding-border: #475569;
  --holding-soft: #253348;
  --holding-accent: #93c5fd;
  --holding-accent-text: #172554;
  --holding-up: #fda4af;
  --holding-down: #6ee7b7;
  color-scheme: dark;
}

.holding-editor {
  width: min(480px, calc(100% - 24px));
  max-height: calc(100dvh - 24px);
  margin: auto;
  padding: 0;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--holding-border);
  border-radius: 16px;
  background: var(--holding-surface);
  color: var(--holding-text);
  box-shadow: 0 16px 48px #0f172a40;
}

.holding-editor::backdrop { background: #0f172a66; }
.holding-editor-content { padding: clamp(12px, 4vw, 20px); }
.holding-editor-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
.holding-editor-heading h2 { font-size: 17px; font-weight: 700; }
.holding-editor-heading span { flex: 1; color: var(--holding-muted); font-size: 13px; }
.holding-editor-fields { min-width: 0; }
.holding-editor-inputs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.holding-editor label, .stock-buy-price-field { display: grid; align-content: start; gap: 4px; min-width: 0; font-size: 13px; }
.holding-editor-date { display: flex; align-items: end; gap: 8px; grid-column: 1 / -1; }
.holding-editor-date label { flex: 1; }
.holding-editor input, .holding-editor button {
  min-height: 44px;
  border: 1px solid var(--holding-border);
  border-radius: 8px;
  color: var(--holding-text);
}
.holding-editor input { width: 100%; min-width: 0; padding: 6px 9px; background: var(--holding-surface); font-size: 16px; }
.holding-editor button { padding: 6px 12px; background: var(--holding-soft); font-size: 13px; font-weight: 600; }
.holding-editor .holding-editor-primary { border-color: var(--holding-accent); background: var(--holding-accent); color: var(--holding-accent-text); }
.holding-editor button:disabled { cursor: default; opacity: .55; }
.holding-editor :is(input, button):focus-visible { outline: 2px solid var(--holding-accent); outline-offset: 2px; }
.holding-editor-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.holding-editor-add { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--holding-border); }
.holding-editor-add h3 { margin-bottom: 6px; font-size: 14px; font-weight: 700; }
.holding-editor-projection {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px 10px;
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid var(--holding-border);
  border-radius: 10px;
  background: var(--holding-soft);
}

.holding-editor-projection dt {
  color: var(--holding-muted);
  font-size: 12px;
  line-height: 1.4;
}

.holding-editor-projection dd {
  margin-top: 2px;
  overflow: hidden;
  color: var(--holding-text);
  font-size: 16px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.holding-editor-projection dd.is-empty { color: var(--holding-muted); font-weight: 500; }

@media (max-width: 420px) {
  .holding-editor-projection { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.holding-editor-error, .holding-editor-status { font-size: 13px; line-height: 1.5; }
.holding-editor-error { min-height: 1.5em; margin-top: 6px; color: var(--holding-up); }
.holding-editor-status { color: var(--holding-muted); }

.stock-buy-open-comparison {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 3px 7px;
  border-radius: 6px;
  background: #f1f5f9;
  white-space: nowrap;
  color: #64748b;
  font-size: 11px;
  line-height: 1.3;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.stock-buy-open-comparison.is-up { color: #be123c; background: #fff1f2; }
.stock-buy-open-comparison.is-down { color: #047857; background: #ecfdf5; }
:global(html.dark .stock-buy-open-comparison) { color: #94a3b8; background: #1e293b; }
:global(html.dark .stock-buy-open-comparison.is-up) { color: #fda4af; background: #4c1625; }
:global(html.dark .stock-buy-open-comparison.is-down) { color: #6ee7b7; background: #103b30; }

.glass-card {
  box-shadow: 0 8px 32px 0 rgba(148, 163, 184, 0.04);
}

/* 移动端下拉刷新指示器：高度跟随拉动位移增长。 */
.ptr-indicator {
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: var(--ptr-distance, 0px);
  flex: 0 0 auto;
  overflow: hidden;
  color: #64748b;
  font-size: 11px;
  font-weight: 650;
  transition: height 140ms ease;
}

.ptr-indicator .is-spinning {
  animation: ptr-spin 900ms linear infinite;
}

@keyframes ptr-spin {
  to { transform: rotate(360deg); }
}

.stock-mobile-chart-summary {
  display: none;
}
.refresh-control {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 12.3rem;
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 16px;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.94), rgba(248, 250, 252, 0.86));
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.055), inset 0 1px 0 rgba(255, 255, 255, 0.92);
  padding: 4px;
}

.refresh-select {
  display: block;
  width: 8.45rem;
  height: 2rem;
  border: 1px solid rgba(148, 163, 184, 0.28);
  border-radius: 12px;
  appearance: none;
  background: rgba(255, 255, 255, 0.92);
  color: #334155;
  cursor: pointer;
  font-size: 12px;
  font-weight: 800;
  line-height: 2rem;
  outline: none;
  padding: 0 2rem 0 2.1rem;
  transition: border-color 160ms ease, box-shadow 160ms ease, background 160ms ease;
}

.refresh-select:hover {
  border-color: rgba(14, 165, 233, 0.35);
  background: #ffffff;
}

.refresh-select:focus-visible {
  border-color: rgba(14, 165, 233, 0.52);
  box-shadow: 0 0 0 3px rgba(14, 165, 233, 0.12);
}

.refresh-countdown {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 3.35rem;
  min-width: 3.35rem;
  height: 2rem;
  border: 1px solid rgba(245, 158, 11, 0.22);
  border-radius: 12px;
  background: #fffbeb;
  color: #b45309;
  font-family: ui-monospace, "Cascadia Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 900;
  letter-spacing: 0;
}

.refresh-countdown.is-paused {
  border-color: rgba(148, 163, 184, 0.28);
  background: #f8fafc;
  color: #64748b;
}

.market-detail-bar {
  border: 1px solid rgba(148, 163, 184, 0.24);
  color: #334155;
  transition: background 180ms ease, border-color 180ms ease;
}

.market-detail-up {
  border-color: rgba(244, 63, 94, 0.18);
  background: linear-gradient(90deg, rgba(255, 241, 242, 0.88), rgba(255, 255, 255, 0.72));
}

.market-detail-down {
  border-color: rgba(16, 185, 129, 0.18);
  background: linear-gradient(90deg, rgba(236, 253, 245, 0.9), rgba(255, 255, 255, 0.72));
}

.market-detail-flat {
  border-color: rgba(148, 163, 184, 0.24);
  background: rgba(248, 250, 252, 0.68);
}

.market-detail-up .market-detail-title,
.market-detail-up .market-detail-icon,
.market-detail-up .market-detail-emphasis {
  color: #e11d48;
}

.market-detail-down .market-detail-title,
.market-detail-down .market-detail-icon,
.market-detail-down .market-detail-emphasis {
  color: #059669;
}

.market-detail-flat .market-detail-title,
.market-detail-flat .market-detail-icon,
.market-detail-flat .market-detail-emphasis {
  color: #475569;
}

.holding-profit-trigger {
  display: grid;
  flex: none;
  width: 28px;
  height: 28px;
  place-items: center;
  border: 1px solid rgba(100, 116, 139, 0.22);
  border-radius: 999px;
  background: rgba(248, 250, 252, 0.88);
  color: #64748b;
  cursor: help;
  transition: background 160ms ease, border-color 160ms ease, color 160ms ease, box-shadow 160ms ease;
}

.holding-profit-trigger:hover,
.holding-profit-trigger:focus-visible {
  border-color: rgba(59, 130, 246, 0.5);
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.12);
  outline: none;
}

.holding-profit-trigger-up {
  color: #e11d48;
}

.holding-profit-trigger-down {
  color: #059669;
}

:global(html.dark .holding-profit-trigger) { border-color: #475569; background: #233146; color: #b0bed1; }
:global(html.dark .holding-profit-trigger-up) { color: #fda4af; }
:global(html.dark .holding-profit-trigger-down) { color: #6ee7b7; }

.holding-profit-popover-panel {
  position: fixed;
  z-index: 90;
  top: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  width: min(380px, calc(100% - 24px));
  max-height: calc(100dvh - 24px);
  overflow: auto;
  visibility: hidden;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--holding-border);
  border-radius: 8px;
  background: var(--holding-surface);
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
  animation: holding-profit-popover-in 160ms ease-out;
}

.holding-profit-context {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.18);
}

.holding-profit-title {
  color: var(--holding-text);
  font-size: 14px;
  font-weight: 800;
  line-height: 1.25;
}

.holding-profit-meta {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  font-family: ui-monospace, "Cascadia Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  font-variant-numeric: tabular-nums;
}

.holding-profit-meta-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.holding-profit-meta-label {
  color: var(--holding-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.25;
}

.holding-profit-meta-value {
  overflow: hidden;
  color: var(--holding-text);
  font-size: 12px;
  font-weight: 800;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.holding-profit-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  min-width: 0;
}

.holding-profit-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  row-gap: 3px;
  min-width: 0;
  padding: 0 10px;
}

.holding-profit-item:first-child {
  padding-left: 0;
}

.holding-profit-item:last-child {
  padding-right: 0;
}

.holding-profit-item + .holding-profit-item {
  border-left: 1px solid rgba(148, 163, 184, 0.18);
}

.holding-profit-label-row {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--holding-muted);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.3;
}

.holding-profit-state {
  color: var(--holding-muted);
  font-size: 11px;
  font-weight: 600;
}

.holding-profit-value,
.holding-profit-percent,
.holding-profit-unavailable {
  font-family: ui-monospace, "Cascadia Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  font-variant-numeric: tabular-nums;
}

.holding-profit-value {
  overflow: hidden;
  color: var(--holding-text);
  font-size: 18px;
  font-weight: 800;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.holding-profit-percent {
  align-self: end;
  margin-bottom: 2px;
  color: var(--holding-muted);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.25;
}

.holding-profit-unavailable {
  grid-column: 1 / -1;
  color: var(--holding-muted);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
}

.holding-profit-up .holding-profit-value,
.holding-profit-up .holding-profit-percent,
.holding-profit-up .holding-profit-state {
  color: var(--holding-up);
}

.holding-profit-down .holding-profit-value,
.holding-profit-down .holding-profit-percent,
.holding-profit-down .holding-profit-state {
  color: var(--holding-down);
}

@keyframes holding-profit-popover-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@media (max-width: 639px) {
  .holding-profit-meta {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (prefers-reduced-motion: reduce) {
  .holding-profit-popover-panel {
    animation: none;
  }
}

@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (max-width: 960px) and (max-height: 500px) {
  .stock-dashboard {
    gap: 12px;
    overflow: visible;
    padding: 12px max(12px, env(safe-area-inset-right))
      calc(20px + env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  }

  .stock-dashboard-header,
  .stock-add-card,
  .stock-watchlist-card,
  .stock-quote-card,
  .stock-chart-card {
    border-radius: 18px;
  }

  .stock-dashboard-header {
    gap: 12px;
    padding: 12px;
  }

  .stock-heading-group,
  .stock-title-block,
  .stock-mode-switch,
  .stock-refresh-row {
    width: 100%;
  }

  .stock-mode-switch,
  .stock-chart-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .stock-mode-tab,
  .stock-chart-tab {
    min-width: 0;
    justify-content: center;
    padding-inline: 10px;
  }

  .stock-refresh-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 44px;
    gap: 8px;
  }

  .stock-refresh-row .refresh-control {
    display: grid;
    width: 100%;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr) 52px;
  }

  .stock-refresh-row .refresh-select {
    width: 100%;
  }

  .stock-refresh-button,
  .stock-add-button,
  .stock-list-action-button {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
  }

  .stock-list-action-button {
    border-radius: 12px;
  }

  .stock-list-action-button svg {
    width: 16px;
    height: 16px;
  }

  .stock-layout {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .stock-primary {
    order: 1;
    gap: 12px;
  }

  .stock-sidebar {
    order: 2;
    gap: 12px;
  }

  .stock-chart-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(132px, 0.95fr);
    order: 1;
    gap: 10px;
    padding: 12px;
  }

  .stock-quote-card {
    order: 2;
    gap: 10px;
    padding: 12px;
  }

  .stock-mobile-chart-summary {
    display: flex;
    grid-column: 1;
    min-width: 0;
    min-height: 44px;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 2px;
  }

  .stock-chart-card--fund .stock-mobile-chart-summary {
    grid-column: 1 / -1;
  }

  .stock-chart-card--fund .stock-fund-chart-label {
    display: none;
  }

  .stock-mobile-chart-name,
  .stock-mobile-chart-price {
    display: flex;
    min-width: 0;
    flex-direction: column;
  }

  .stock-mobile-chart-name strong {
    overflow: hidden;
    color: #1e293b;
    font-size: 16px;
    font-weight: 800;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .stock-mobile-chart-name span {
    color: #94a3b8;
    font-family: ui-monospace, "Cascadia Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .stock-mobile-chart-price {
    flex: none;
    align-items: flex-end;
    font-family: ui-monospace, "Cascadia Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    font-variant-numeric: tabular-nums;
  }

  .stock-mobile-chart-price strong {
    font-size: 18px;
    font-weight: 900;
    line-height: 1.2;
  }

  .stock-mobile-chart-price span {
    font-size: 12px;
    font-weight: 800;
    line-height: 1.2;
  }

  .stock-chart-toolbar {
    display: contents;
  }

  .stock-chart-tabs {
    grid-column: 2;
    min-height: 44px;
    width: 100%;
  }

  .stock-chart-toolbar .market-detail-bar {
    display: flex;
    flex-wrap: nowrap;
    justify-content: flex-start;
    grid-column: 1 / -1;
    min-height: 44px;
    align-items: center;
    gap: 14px;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    padding: 8px 12px;
    font-size: 12px;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .stock-chart-toolbar .market-detail-bar::-webkit-scrollbar {
    display: none;
  }

  .stock-chart-canvas {
    grid-column: 1 / -1;
    height: clamp(220px, 60vw, 260px);
    flex: none;
    aspect-ratio: auto;
  }

  .stock-code-trigger {
    position: relative;
    touch-action: manipulation;
  }

  .stock-code-trigger::before {
    content: "";
    position: absolute;
    inset: -11px -6px;
    border-radius: 12px;
  }

  .stock-watchlist-item {
    touch-action: manipulation;
  }

  .stock-watchlist-item:hover {
    transform: none;
  }

  :global(html.dark .stock-mobile-chart-name strong) {
    color: #f8fafc;
  }

  :global(html.dark .stock-mobile-chart-name span) {
    color: #94a3b8;
  }
}

@media (max-width: 480px) {
  .stock-dashboard {
    gap: 10px;
  }

  .stock-dashboard-header {
    gap: 8px;
    padding: 10px 12px;
  }

  .stock-heading-group {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(132px, 0.95fr);
    align-items: center;
    gap: 8px;
  }

  .stock-title-block {
    width: auto;
    min-width: 0;
    gap: 6px;
  }

  .stock-title-block > div:first-child {
    width: 32px;
    height: 32px;
    flex: none;
    border-radius: 12px;
  }

  .stock-title-block > div:first-child svg {
    width: 18px;
    height: 18px;
  }

  .stock-title-block > div:last-child {
    min-width: 0;
  }

  .stock-title-block h2 {
    overflow: hidden;
    font-size: 14px;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .stock-title-block p {
    display: none;
  }

  .stock-mode-switch,
  .stock-mode-tab {
    min-height: 44px;
  }

  .stock-mode-switch,
  .stock-chart-tabs {
    padding: 0;
  }

  .stock-mode-tab {
    padding-inline: 4px;
    font-size: 11px;
  }

  .stock-refresh-row .refresh-control {
    padding: 0;
  }

  .stock-refresh-row .refresh-select,
  .stock-refresh-row .refresh-countdown {
    height: 44px;
  }

  .stock-chart-card {
    gap: 8px;
    padding: 10px;
  }

  .stock-mobile-chart-name strong {
    font-size: 14px;
  }

  .stock-mobile-chart-name span {
    font-size: 10px;
  }

  .stock-mobile-chart-price strong {
    font-size: 16px;
  }

  .stock-mobile-chart-price span,
  .stock-chart-tab {
    font-size: 11px;
  }

  .stock-chart-tab {
    gap: 3px;
    padding-inline: 4px;
  }

  .stock-chart-tab svg {
    display: none;
  }
}

@media (min-width: 700px) and (max-width: 820px),
  (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (min-width: 821px) and (max-width: 960px) and (max-height: 500px) {
  .stock-dashboard-header {
    display: grid;
    grid-template-columns: minmax(180px, 0.8fr) minmax(210px, 1fr) minmax(250px, 1.1fr);
    align-items: center;
  }

  .stock-heading-group {
    display: contents;
  }

  .stock-title-block,
  .stock-mode-switch,
  .stock-refresh-row {
    min-width: 0;
    width: 100%;
  }
}

/* 侧栏展开时以面板净宽决定工具栏分行。 */
@container stock-view (max-width: 710px) {
  .stock-dashboard-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    gap: 8px;
  }

  .stock-heading-group {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(132px, auto);
    align-items: center;
    gap: 8px;
    width: 100%;
  }

  .stock-title-block { min-width: 0; }
  .stock-title-block > div:first-child { flex: none; }
  .stock-title-block h2, .stock-mode-tab { white-space: nowrap; }
  .stock-refresh-row { justify-content: flex-end; }
}

@container stock-view (max-width: 376px) {
  .stock-mobile-chart-summary, .stock-chart-tabs {
    grid-column: 1 / -1;
  }

  .stock-mobile-chart-name strong {
    white-space: normal;
    overflow-wrap: anywhere;
  }
}

@container stock-view (max-width: 308px) {
  .stock-heading-group { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 820px) and (orientation: landscape) and (max-height: 500px),
  (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (min-width: 821px) and (max-width: 960px) and (max-height: 500px) {
  .stock-chart-canvas {
    height: min(52dvh, 230px);
  }
}

.scrollbar-thin {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
.scrollbar-thin:hover {
  scrollbar-color: rgba(59, 130, 246, 0.15) transparent;
}
.scrollbar-thin::-webkit-scrollbar {
  width: 5px;
}
.scrollbar-thin::-webkit-scrollbar-track {
  background: transparent;
}
.scrollbar-thin::-webkit-scrollbar-thumb {
  background-color: transparent; /* 默认完全透明，保持清爽 */
  border-radius: 10px;
  border: 1px solid transparent;
  background-clip: padding-box;
  transition: background-color 0.25s ease;
}
.scrollbar-thin:hover::-webkit-scrollbar-thumb {
  background-color: rgba(59, 130, 246, 0.15); /* 鼠标滑入列表区域才显现淡蓝 */
}
.scrollbar-thin::-webkit-scrollbar-thumb:hover {
  background-color: rgba(59, 130, 246, 0.35) !important; /* 直接滑入滑块变深 */
}
</style>
