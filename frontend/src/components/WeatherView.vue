<script setup>
import { computed, nextTick, onMounted, ref, watch, onUnmounted } from "vue";
import { 
  Sun, 
  Cloud, 
  CloudRain, 
  CloudSun, 
  CloudDrizzle, 
  CloudSnow, 
  CloudFog, 
  CloudLightning, 
  Wind, 
  Droplets, 
  Compass, 
  Sunrise, 
  Sunset, 
  Search, 
  MapPin, 
  Loader2, 
  Sparkles,
  ChartNoAxesCombined,
  Eye,
  RotateCcw,
  Check,
  CircleX,
  ChevronDown,
  Map,
  ShieldAlert,
  ShieldCheck,
  Moon
} from "@lucide/vue";
import { searchCities, getWeatherForecast, getWeatherComparison, getWeatherLocation, getWeatherAddress, getWeatherInsights, updateCurrentUserWeatherCoords, getCurrentUser } from "../api/client.js";
import WeatherTemperatureComparison from "./WeatherTemperatureComparison.vue";
import WeatherHourlyTrend from "./WeatherHourlyTrend.vue";
import WeatherLifeGuide from "./WeatherLifeGuide.vue";
import WeatherAirQualityCard from "./WeatherAirQualityCard.vue";
import WeatherMinutelyRainCard from "./WeatherMinutelyRainCard.vue";
import WeatherLifeIndicesGrid from "./WeatherLifeIndicesGrid.vue";
import { useWeatherComparison } from "../utils/weatherComparison.js";
import { useWeatherPlace } from "../utils/weatherPlace.js";
import { useWeatherInsights, alertSeverityMeta } from "../utils/weatherInsights.js";
import { weatherDateAt } from "../../../shared/weatherComparison.mjs";
import { getScopedStorageItem, setScopedStorageItem, removeScopedStorageItem } from "../utils/userStorage.js";
import { showAppToast, dismissAppToast, useAppToastSource } from "../utils/appToast.js";
import { createWeatherRefreshControl } from "../utils/weatherRefreshControl.js";
import { weatherGridKey } from "../../../shared/weatherRefreshPolicy.mjs";

const props = defineProps({
  weatherSession: {type:Object,default:null},
  sessionToken: {
    type: String,
    required: true
  },
  storageScope: {
    type: String,
    default: "anonymous"
  }
});

import { normalizeWeatherCoords, shouldAutoLocateWeather, requestWeatherLocation, weatherLocationErrorMessage, formatWeatherLocationDiagnostics } from "../utils/weatherLocation.js";

const DEFAULT_WEATHER_TIME_ZONE = "Asia/Shanghai";

// 默认城市：济南
const DEFAULT_CITY = {
  name: "济南",
  latitude: 36.67,
  longitude: 117.00,
  admin1: "山东",
  country: "中国",
  timezone: DEFAULT_WEATHER_TIME_ZONE
};

const currentCity = ref({ ...DEFAULT_CITY });
const { display: weatherPlace, refresh: refreshWeatherPlace } = useWeatherPlace({ city: currentCity, token: () => props.sessionToken, scope: () => props.storageScope, request: getWeatherLocation, addressRequest: getWeatherAddress });
const isLocating = ref(false);
const isInitializingWeather = ref(false);
const weatherClock = ref(new Date());
let weatherClockTimerId = 0;

const locationMessage = ref("");
const locationFailed = ref(false);
const locationDiagnostics = ref("");
const locationCopyMessage = ref("");
const locationDetailsDialog = ref(null);
const locationButton = ref(null);

function openLocationDetails() {
  if (locationFailed.value && !locationDetailsDialog.value?.open) locationDetailsDialog.value?.showModal();
}

function closeLocationDetails() {
  locationDetailsDialog.value?.close();
}

function presentLocationFeedback() {
  if (!locationMessage.value) {
    dismissAppToast("weather-location");
    return;
  }
  showAppToast(locationFailed.value ? "暂时无法获取位置，请查看定位帮助。" : locationMessage.value, {
    key: "weather-location",
    type: locationFailed.value ? "error" : "info",
    duration: isLocating.value || locationFailed.value ? 0 : 4500,
    actionLabel: locationFailed.value ? "查看详情" : isLocating.value ? "取消" : "",
    onAction: locationFailed.value ? openLocationDetails : isLocating.value ? cancelLocationByUser : null
  });
}

watch([locationMessage, locationFailed, isLocating], presentLocationFeedback);
let locationRevision = 0;
let weatherRevision = 0;
let disposed = false;
let locationRequest = null;
let cancelInitialProfileWait = null;

function cancelLocation(clearMessage = true) {
  closeLocationDetails();
  locationRevision++;
  cancelInitialProfileWait?.();
  locationRequest?.cancel();
  locationRequest = null;
  isLocating.value = false;
  if (clearMessage) {
    locationMessage.value = "";
    locationFailed.value = false;
    locationDiagnostics.value = "";
    locationCopyMessage.value = "";
  }
}

function cancelLocationByUser() {
  cancelLocation();
  locationMessage.value = "已取消定位，保留当前城市。";
  if (currentCity.value.isLocationFallback && !weatherData.value) {
    void fetchWeather(currentCity.value.latitude, currentCity.value.longitude);
  }
}

async function copyLocationDiagnostics() {
  const report = locationDiagnostics.value;
  if (!report) return;
  try {
    await navigator.clipboard.writeText(report);
    if (report === locationDiagnostics.value) locationCopyMessage.value = "已复制，请粘贴到对话中。";
  } catch {
    if (report === locationDiagnostics.value) locationCopyMessage.value = "无法自动复制，请长按下方文本选择并复制。";
  }
}

async function detectLocation({ refresh = false } = {}) {
  if (isLocating.value) return false;
  cancelLocation();
  const revision = locationRevision;
  const previousCity = { ...currentCity.value };
  const requestToken = props.sessionToken, requestScope = props.storageScope;
  const isCurrent = () => !disposed && revision === locationRevision && requestToken === props.sessionToken && requestScope === props.storageScope;
  isLocating.value = true;
  locationMessage.value = "正在获取位置，请在浏览器或系统提示中允许访问位置。";
  // Request before any network await, both on mobile entry and on a button click.
  locationRequest = requestWeatherLocation();
  try {
    const coords = await locationRequest.promise;
    if (!isCurrent()) return false;
    const changed = weatherGridKey(previousCity.latitude, previousCity.longitude) !== weatherGridKey(coords.latitude, coords.longitude);
    const placeChanged = !previousCity.isDeviceLocation || previousCity.isLocationFallback || previousCity.coordinateSystem !== "wgs84" ||
      previousCity.latitude !== coords.latitude || previousCity.longitude !== coords.longitude || previousCity.accuracy !== coords.accuracy;
    // Preserve this refresh's feedback when its own GPS result updates the coordinates.
    applyingRefreshLocation = refresh;
    try {
      currentCity.value = { name: "当前位置", ...coords, admin1: "", country: "", isDeviceLocation: true, coordinateSystem: "wgs84" };
    } finally { applyingRefreshLocation = false; }
    setScopedStorageItem("ma_selected_city", props.storageScope, JSON.stringify(currentCity.value));
    isLocating.value = false;
    locationMessage.value = "已获取位置，正在查询当地天气。";
    const forecast = refresh && !changed && !weatherRefresh.begin()
      ? Promise.resolve(!weatherError.value)
      : fetchWeather(coords.latitude, coords.longitude, refresh && !changed);
    if (!refresh || placeChanged) void refreshWeatherPlace();
    await forecast;
    if (isCurrent()) {
      locationMessage.value = weatherError.value ? "已获取位置，天气查询失败，请在提示中重试。" : "已显示当前位置天气。";
    }
    // A weather error must not replace a successfully acquired location with an old one.
    return true;
  } catch (error) {
    if (!isCurrent() || error?.code === "cancelled") return false;
    locationFailed.value = true;
    locationDiagnostics.value = formatWeatherLocationDiagnostics(error);
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    locationMessage.value = weatherLocationErrorMessage(error, isIOS);
    return false;
  } finally {
    if (!disposed && revision === locationRevision) {
      isLocating.value = false;
      locationRequest = null;
    }
  }
}

const searchQuery = ref("");
const searchResults = ref([]);
const isSearching = ref(false);
const showSearchResults = ref(false);
const isLoadingWeather = ref(false);
const isRefreshingWeather = ref(false);
const refreshSucceeded = ref(false);
const refreshFailed = ref(false);
const mobileWeatherQuery = "(max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)";
const isMobileWeather = ref(false);
const isCityPickerOpen = ref(false);
const cityPickerDialog = ref(null);
const cityPickerViewportStyle = ref({});
const citySearchInput = ref(null);
const cityToggleButton = ref(null);
let mobileWeatherMedia;
function syncMobileWeather(event) {
  if (!event.matches && isCityPickerOpen.value) closeCityPicker();
  isMobileWeather.value = event.matches;
}
const weatherRefresh = createWeatherRefreshControl({ city: () => currentCity.value, scope: () => props.storageScope, token: () => props.sessionToken, storage: { get: getScopedStorageItem, set: setScopedStorageItem } });
const refreshButtonTitle = computed(() => isLoadingWeather.value || isRefreshingWeather.value ? "正在刷新天气" : refreshSucceeded.value ? "刷新完成" : refreshFailed.value ? "刷新失败，点击重试" : "刷新天气");
let refreshFeedbackTimerId = 0;
let refreshResultTimerId = 0;
let refreshFeedbackRevision = 0;
let applyingRefreshLocation = false;
function resetRefreshFeedback() {
  refreshFeedbackRevision++;
  window.clearTimeout(refreshFeedbackTimerId);
  window.clearTimeout(refreshResultTimerId);
  isRefreshingWeather.value = false;
  refreshSucceeded.value = false;
  refreshFailed.value = false;
}
watch([() => props.storageScope, () => props.sessionToken, () => currentCity.value.latitude, () => currentCity.value.longitude], () => {
  if (!applyingRefreshLocation) resetRefreshFeedback();
}, { flush: "sync" });
watch(isLoadingWeather, loading => { if (loading) { refreshSucceeded.value = false; refreshFailed.value = false; } });
const weatherData = ref(null);
const weatherError = ref("");
useAppToastSource(weatherError, {
  key: "weather-load",
  type: "error",
  actionLabel: "重试",
  onAction: () => { refreshWeather(); }
});

// 静态定义 90 根多图层、斜角、带阴影反差下落雨丝数据源
const rainDrops = Array.from({ length: 90 }, (_, index) => {
  const depthIndex = index % 3;
  const depth = ["far", "mid", "near"][depthIndex];
  const length = [22, 34, 48][depthIndex] + (index % 5) * 4;
  const duration = [1.8, 1.2, 0.7][depthIndex] + (index % 4) * 0.04;
  const angle = 13 + (index % 3) * 2; // 13deg ~ 17deg

  return {
    id: index,
    depth,
    style: {
      left: `${(index * 13 + 3) % 101}%`,
      top: `${-20 - (index % 6) * 5}%`,
      "--rain-delay": `${-(index % 15) * 0.12}s`,
      "--rain-duration": `${duration}s`,
      "--rain-length": `${length}px`,
      "--rain-opacity": [0.42, 0.68, 0.90][depthIndex],
      "--rain-drift": [`-7vw`, `-11vw`, `-16vw`][depthIndex],
      "--rain-angle": `${angle}deg`
    }
  };
});

const showCoordsModal = ref(false);
const coordsViewportStyle = ref({});
function syncWeatherDialogViewport() {
  const viewport = window.visualViewport;
  if (viewport && Math.abs(viewport.scale - 1) > 0.05) return;
  cityPickerViewportStyle.value = isCityPickerOpen.value && viewport
    ? { "--weather-picker-viewport": `${viewport.height}px`, insetBlockStart: `${Math.max(0, viewport.offsetTop)}px` }
    : {};
  coordsViewportStyle.value = showCoordsModal.value && isMobileWeather.value && viewport
    ? { top: `${Math.max(0, viewport.offsetTop)}px`, bottom: "auto", height: `${viewport.height}px` }
    : {};
  void nextTick(() => {
    if (disposed || !showCoordsModal.value) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches("input, textarea, select") && active.closest(".weather-coords-dialog")) {
      active.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });
}
watch(showCoordsModal, syncWeatherDialogViewport);
const inputLat = ref("");
const inputLon = ref("");
const inputLocName = ref("");
const inputCoordinateSystem = ref("gcj02");

function manualCoordinateSystem(latitude, longitude) {
  try {
    const saved = JSON.parse(getScopedStorageItem("ma_weather_coordinate_system", props.storageScope) || "null");
    if (["gcj02", "wgs84"].includes(saved?.coordinateSystem) && Number(saved.latitude).toFixed(6) === Number(latitude).toFixed(6) && Number(saved.longitude).toFixed(6) === Number(longitude).toFixed(6)) return saved.coordinateSystem;
  } catch { /* Existing manual coordinates default to domestic map coordinates. */ }
  return "gcj02";
}

// 快捷城市选择
const quickCities = [
  { name: "济南", latitude: 36.67, longitude: 117.00, admin1: "山东" },
  { name: "北京", latitude: 39.90, longitude: 116.40, admin1: "北京" },
  { name: "上海", latitude: 31.23, longitude: 121.47, admin1: "上海" },
  { name: "广州", latitude: 23.13, longitude: 113.26, admin1: "广东" },
  { name: "深圳", latitude: 22.54, longitude: 114.06, admin1: "广东" },
  { name: "成都", latitude: 30.66, longitude: 104.06, admin1: "四川" },
  { name: "杭州", latitude: 30.27, longitude: 120.15, admin1: "浙江" }
];

// 城市搜索防抖
let debounceTimer = null;
let searchRevision = 0;
function handleSearchInput() {
  const revision = ++searchRevision;
  if (debounceTimer) clearTimeout(debounceTimer);
  
  const query = searchQuery.value.trim();
  if (!query) {
    searchResults.value = [];
    showSearchResults.value = false;
    isSearching.value = false;
    return;
  }

  isSearching.value = true;
  showSearchResults.value = true;

  debounceTimer = setTimeout(async () => {
    try {
      const data = await searchCities(props.sessionToken, query);
      if (disposed || revision !== searchRevision) return;
      // 过滤和映射结果
      if (data && data.results) {
        searchResults.value = data.results.map(item => ({
          name: item.name,
          latitude: item.latitude,
          longitude: item.longitude,
          admin1: item.admin1 || item.admin2 || "",
          country: item.country || "",
          timezone: item.timezone || ""
        }));
      } else {
        searchResults.value = [];
      }
    } catch (err) {
      console.error("搜索城市失败:", err);
    } finally {
      if (!disposed && revision === searchRevision) isSearching.value = false;
    }
  }, 400);
}

// 选择城市
async function selectCity(city) {
  try { navigator?.vibrate?.(10); } catch (_) {}
  cancelLocation();
  currentCity.value = {
    name: city.name,
    latitude: city.latitude,
    longitude: city.longitude,
    admin1: city.admin1 || "",
    country: city.country || "",
    timezone: city.timezone || ""
  };
  setScopedStorageItem("ma_selected_city", props.storageScope, JSON.stringify(currentCity.value));
  closeCityPicker();
  await fetchWeather(city.latitude, city.longitude);
}

// 快速切换快捷城市
async function selectQuickCity(city) {
  try { navigator?.vibrate?.(10); } catch (_) {}
  cancelLocation();
  currentCity.value = {
    name: city.name,
    latitude: city.latitude,
    longitude: city.longitude,
    admin1: city.admin1,
    country: "中国",
    timezone: DEFAULT_WEATHER_TIME_ZONE
  };
  setScopedStorageItem("ma_selected_city", props.storageScope, JSON.stringify(currentCity.value));
  closeCityPicker();
  await fetchWeather(city.latitude, city.longitude);
}


// 获取天气数据
async function fetchWeather(lat, lon, force = false) {
  const requestScope=props.storageScope,requestToken=props.sessionToken,requestCity={...currentCity.value,latitude:lat,longitude:lon};
  const revision = ++weatherRevision;
  if (!weatherData.value || !normalizeWeatherCoords(weatherData.value.latitude, weatherData.value.longitude) || weatherData.value.latitude.toFixed(2) !== Number(lat).toFixed(2) || weatherData.value.longitude.toFixed(2) !== Number(lon).toFixed(2)) weatherData.value = null;
  isLoadingWeather.value = true;
  weatherError.value = "";
  try {
    const data = await getWeatherForecast(requestToken, lat, lon, force);
    if (disposed || revision !== weatherRevision || requestScope!==props.storageScope || requestToken!==props.sessionToken) return;
    weatherData.value = data;
    weatherRefresh.accept(data);
    props.weatherSession?.accept(data,requestCity,{scope:requestScope,token:requestToken});
    // 缓存天气数据到本地实现秒开
    setScopedStorageItem("ma_weather_data", props.storageScope, JSON.stringify(data));
    return true;
  } catch (err) {
    if (disposed || revision !== weatherRevision || requestScope !== props.storageScope || requestToken !== props.sessionToken) return;
    weatherRefresh.fail(err);
    console.error("获取天气失败:", err);
    weatherError.value = err.message || "暂时无法获取天气数据，请检查网络或稍后重试。";
    return false;
  } finally {
    if (!disposed && revision === weatherRevision) isLoadingWeather.value = false;
  }
}

function finishRefreshFeedback(startedAt, succeeded, revision) {
  if (disposed || revision !== refreshFeedbackRevision) return;
  const remaining = Math.max(0, 800 - (performance.now() - startedAt));
  refreshFeedbackTimerId = window.setTimeout(() => {
    if (disposed || revision !== refreshFeedbackRevision) return;
    isRefreshingWeather.value = false;
    refreshSucceeded.value = succeeded;
    refreshFailed.value = !succeeded;
    refreshResultTimerId = window.setTimeout(() => {
      if (!disposed && revision === refreshFeedbackRevision) {
        refreshSucceeded.value = false;
        refreshFailed.value = false;
      }
    }, 1000);
  }, remaining);
}

async function refreshWeather() {
  if (isInitializingWeather.value || isLocating.value || isLoadingWeather.value || isRefreshingWeather.value) return;
  const revision = ++refreshFeedbackRevision;
  const token = props.sessionToken, scope = props.storageScope;
  const isCurrent = () => !disposed && revision === refreshFeedbackRevision && token === props.sessionToken && scope === props.storageScope;
  window.clearTimeout(refreshResultTimerId);
  refreshSucceeded.value = false;
  refreshFailed.value = false;
  const startedAt = performance.now();
  try { navigator?.vibrate?.(10); } catch (_) {}
  isRefreshingWeather.value = true;
  try {
    let succeeded;
    if (shouldAutoLocateWeather()) {
      const locating = detectLocation({ refresh: true });
      const locationVersion = locationRevision;
      const located = await locating;
      if (!isCurrent()) return;
      if (locationVersion !== locationRevision) {
        resetRefreshFeedback();
        return;
      }
      if (!located && weatherRefresh.begin()) {
        // Failed GPS is not a reason to bypass the old location's cooldown.
        await fetchWeather(currentCity.value.latitude, currentCity.value.longitude, true);
      }
      succeeded = located && !weatherError.value;
    } else {
      succeeded = weatherRefresh.begin()
        ? await fetchWeather(currentCity.value.latitude, currentCity.value.longitude, true)
        : !weatherError.value;
    }
    if (typeof refreshWeatherInsights === "function") void refreshWeatherInsights();
    if (isCurrent()) finishRefreshFeedback(startedAt, succeeded === true, revision);
  } catch (error) {
    if (!isCurrent()) return;
    weatherRefresh.fail(error);
    weatherError.value = error?.message || "天气刷新失败，请稍后重试。";
    finishRefreshFeedback(startedAt, false, revision);
  }
}

async function toggleCityPicker() {
  if (isCityPickerOpen.value) { closeCityPicker(true); return; }
  if (!cityPickerDialog.value) return;
  isCityPickerOpen.value = true;
  cityPickerDialog.value.showModal();
  syncWeatherDialogViewport();
  await nextTick();
  if (isCityPickerOpen.value) citySearchInput.value?.focus({ preventScroll: true });
}

function closeCityPicker(returnFocus = false) {
  isCityPickerOpen.value = false;
  cityPickerDialog.value?.close();
  clearCitySearch();
  if (returnFocus) cityToggleButton.value?.focus({ preventScroll: true });
}

// 提交手动输入的经纬度坐标
async function submitCoords() {
  const latVal = parseFloat(inputLat.value);
  const lonVal = parseFloat(inputLon.value);

  if (isNaN(latVal) || latVal < -90 || latVal > 90) {
    alert("纬度输入不合法，请输入 -90 至 90 之间的数值。");
    return;
  }
  if (isNaN(lonVal) || lonVal < -180 || lonVal > 180) {
    alert("经度输入不合法，请输入 -180 至 180 之间的数值。");
    return;
  }

  cancelLocation();
  const revision = locationRevision;
  showCoordsModal.value = false;
  closeCityPicker();
  dismissAppToast("weather-coords-save");

  let cityName = inputLocName.value.trim() || "坐标位置";
  let admin1 = "手动输入";
  let country = "自定义";

  currentCity.value = {
    name: cityName,
    latitude: latVal,
    longitude: lonVal,
    admin1: admin1,
    country: country,
    isManual: true,
    coordinateSystem: inputCoordinateSystem.value
  };

  const weatherRequest = fetchWeather(latVal, lonVal);
  setScopedStorageItem("ma_weather_coordinate_system", props.storageScope, JSON.stringify({ latitude: latVal, longitude: lonVal, coordinateSystem: inputCoordinateSystem.value }));

  // 取消 localStorage 缓存：直接从本地移除最后一次的快捷城市选择，防止其在网页刷新时发生字符串类型转换与覆盖
  removeScopedStorageItem("ma_selected_city", props.storageScope);

  // 异步将手动坐标及自定义位置名称写入 user 数据库表中
  try {
    await updateCurrentUserWeatherCoords(props.sessionToken, {
      latitude: latVal,
      longitude: lonVal,
      cityName,
      admin1,
      country
    });
    if (disposed || revision !== locationRevision) return;
    // 同步更新本地的当前用户状态引用以供弹窗即时回填使用
    if (!currentUser.value) currentUser.value = {};
    currentUser.value.weatherLat = latVal;
    currentUser.value.weatherLng = lonVal;
    currentUser.value.weatherCityName = cityName;
    currentUser.value.weatherAdmin1 = admin1;
    currentUser.value.weatherCountry = country;
  } catch (err) {
    console.error("更新手动坐标到数据库失败:", err);
    if (!disposed && revision === locationRevision) {
      showAppToast("坐标保存失败，本次仍可查看新位置的天气。", {
        key: "weather-coords-save",
        type: "error"
      });
    }
  }

  await weatherRequest;
  if (disposed || revision !== locationRevision) return;

  setTimeout(updateContainerWidth, 100);
}

// 当前登录的用户个人信息引用
const currentUser = ref(null);

// 打开手动坐标输入弹窗并回填以往输入的坐标
function openCoordsModal() {
  if (isCityPickerOpen.value) closeCityPicker(true);
  cancelLocation();
  inputCoordinateSystem.value = "gcj02";
  if (currentCity.value && currentCity.value.isManual) {
    inputLat.value = currentCity.value.latitude.toString();
    inputLon.value = currentCity.value.longitude.toString();
    inputLocName.value = (currentCity.value.name !== "坐标位置" && currentCity.value.name !== "定位位置") ? currentCity.value.name : "";
    inputCoordinateSystem.value = currentCity.value.coordinateSystem || manualCoordinateSystem(currentCity.value.latitude, currentCity.value.longitude);
  } else if (currentUser.value && currentUser.value.weatherLat !== null && currentUser.value.weatherLng !== undefined) {
    // 即使当前正在浏览热门城市（isManual 为假），开启弹窗时也会从数据库历史记录中回填以往输入的坐标
    inputLat.value = currentUser.value.weatherLat.toString();
    inputLon.value = currentUser.value.weatherLng.toString();
    inputLocName.value = currentUser.value.weatherCityName || "";
    inputCoordinateSystem.value = manualCoordinateSystem(currentUser.value.weatherLat, currentUser.value.weatherLng);
  }
  showCoordsModal.value = true;
}

// 点击外部关闭搜索下拉菜单
function clearCitySearch() {
  searchRevision++;
  clearTimeout(debounceTimer);
  searchQuery.value = "";
  searchResults.value = [];
  showSearchResults.value = false;
  isSearching.value = false;
}

function closeSearchDrop(e) {
  if (!isCityPickerOpen.value && !e.target.closest(".search-container")) {
    showSearchResults.value = false;
  }
}

// WMO 天气代码映射
function getWeatherMeta(code, isDay = 1) {
  const mapping = {
    0: { label: "晴朗", icon: Sun, color: "text-amber-500" },
    1: { label: "晴间多云", icon: CloudSun, color: "text-amber-400" },
    2: { label: "多云", icon: CloudSun, color: "text-blue-300" },
    3: { label: "阴天", icon: Cloud, color: "text-slate-400" },
    45: { label: "大雾", icon: CloudFog, color: "text-slate-300" },
    48: { label: "雾凇", icon: CloudFog, color: "text-indigo-200" },
    51: { label: "轻微毛毛雨", icon: CloudDrizzle, color: "text-sky-300" },
    53: { label: "中度毛毛雨", icon: CloudDrizzle, color: "text-sky-400" },
    55: { label: "重度毛毛雨", icon: CloudDrizzle, color: "text-sky-500" },
    56: { label: "轻微冻雨", icon: CloudSnow, color: "text-indigo-300" },
    57: { label: "重度冻雨", icon: CloudSnow, color: "text-indigo-400" },
    61: { label: "小雨", icon: CloudRain, color: "text-blue-400" },
    63: { label: "中雨", icon: CloudRain, color: "text-blue-500" },
    65: { label: "大雨", icon: CloudRain, color: "text-blue-600" },
    66: { label: "轻微冰冻雨", icon: CloudSnow, color: "text-cyan-300" },
    67: { label: "重度冰冻雨", icon: CloudSnow, color: "text-cyan-400" },
    71: { label: "小雪", icon: CloudSnow, color: "text-slate-100" },
    73: { label: "中雪", icon: CloudSnow, color: "text-slate-200" },
    75: { label: "大雪", icon: CloudSnow, color: "text-white" },
    77: { label: "冰粒", icon: CloudSnow, color: "text-slate-100" },
    80: { label: "小阵雨", icon: CloudRain, color: "text-blue-400" },
    81: { label: "中阵雨", icon: CloudRain, color: "text-blue-500" },
    82: { label: "强阵雨", icon: CloudRain, color: "text-blue-700" },
    85: { label: "小阵雪", icon: CloudSnow, color: "text-slate-200" },
    86: { label: "大阵雪", icon: CloudSnow, color: "text-white" },
    95: { label: "雷阵雨", icon: CloudLightning, color: "text-purple-400" },
    96: { label: "雷雨伴雹", icon: CloudLightning, color: "text-purple-500" },
    99: { label: "强雷雨伴雹", icon: CloudLightning, color: "text-purple-600" }
  };

  const info = mapping[code] || { label: "多云", icon: Cloud, color: "text-blue-300" };
  
  // 夜晚且为晴/晴间多云，切换为夜间模式 (Lucide无专属月亮，但可以用 Cloud 或者我们这里不强求)
  return info;
}

// 格式化观测时间
function formatObsTime(obsTimeStr) {
  if (!obsTimeStr) return "";
  try {
    const tIndex = obsTimeStr.indexOf("T");
    if (tIndex !== -1) {
      const timePart = obsTimeStr.substring(tIndex + 1, tIndex + 6);
      return `${timePart} 数据更新`;
    }
  } catch (e) {}
  return "";
}

// 获取紫外线等级文字
function getUvLabel(uv) {
  if (uv === null || uv === undefined) return "";
  if (uv <= 2) return "最弱";
  if (uv <= 5) return "弱";
  if (uv <= 7) return "中等";
  if (uv <= 10) return "强";
  return "极强";
}

// 获取紫外线 Badge 样式
function getUvBadgeClass(uv) {
  if (uv === null || uv === undefined) return "bg-slate-50 text-slate-500";
  if (uv <= 2) return "bg-green-50 text-green-600";
  if (uv <= 5) return "bg-amber-50 text-amber-600";
  if (uv <= 7) return "bg-orange-50 text-orange-600";
  return "bg-rose-50 text-rose-600";
}

// 动态卡片主题背景类 (根据天气代码和昼夜)
const weatherThemeClass = computed(() => {
  if (!weatherData.value || !weatherData.value.current) {
    return "bg-gradient-to-br from-slate-800 to-indigo-950 text-white";
  }
  const code = weatherData.value.current.weather_code;
  const isDay = isNightByTime.value ? 0 : 1;

  if (isDay === 0) {
    return "bg-gradient-to-br from-slate-900 via-slate-800 to-zinc-950 text-slate-100";
  }

  // 晴天
  if (code === 0 || code === 1) {
    return "bg-gradient-to-br from-sky-400 via-amber-300 to-orange-400 text-slate-900";
  }
  // 多云/阴
  if (code === 2 || code === 3) {
    return "bg-gradient-to-br from-blue-400 via-sky-200 to-slate-300 text-slate-900";
  }
  // 雨
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return "bg-gradient-to-br from-slate-900 via-blue-950 to-slate-800 text-white";
  }
  // 雪
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return "bg-gradient-to-br from-blue-100 via-sky-100 to-slate-200 text-slate-800";
  }
  // 雷暴
  if (code >= 95) {
    return "bg-gradient-to-br from-indigo-950 via-purple-950 to-slate-900 text-purple-100";
  }

  return "bg-gradient-to-br from-sky-400 via-blue-500 to-indigo-600 text-white";
});

// 动态环境背景色映射 (用于巨型毛玻璃发光背景球)
const ambientBgColors = computed(() => {
  if (!weatherData.value || !weatherData.value.current) {
    return {
      circle1: "rgba(99, 102, 241, 0.15)",
      circle2: "rgba(59, 130, 246, 0.15)"
    };
  }
  const code = weatherData.value.current.weather_code;
  const isDay = isNightByTime.value ? 0 : 1;

  if (isDay === 0) {
    return {
      circle1: "rgba(79, 70, 229, 0.12)",
      circle2: "rgba(124, 58, 237, 0.10)"
    };
  }

  if (code === 0 || code === 1) {
    return {
      circle1: "rgba(251, 191, 36, 0.18)",
      circle2: "rgba(56, 189, 248, 0.20)"
    };
  }
  if (code === 2 || code === 3) {
    return {
      circle1: "rgba(147, 197, 253, 0.18)",
      circle2: "rgba(203, 213, 225, 0.15)"
    };
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return {
      circle1: "rgba(37, 99, 235, 0.24)",
      circle2: "rgba(14, 165, 233, 0.18)"
    };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return {
      circle1: "rgba(255, 255, 255, 0.25)",
      circle2: "rgba(186, 230, 253, 0.20)"
    };
  }
  if (code >= 95) {
    return {
      circle1: "rgba(168, 85, 247, 0.15)",
      circle2: "rgba(16, 185, 129, 0.12)"
    };
  }

  return {
    circle1: "rgba(56, 189, 248, 0.15)",
    circle2: "rgba(99, 102, 241, 0.15)"
  };
});

function getWeatherClockMinutes(date = weatherClock.value) {
  const utcOffsetSeconds = weatherData.value?.utc_offset_seconds;
  if (Number.isFinite(utcOffsetSeconds)) {
    const locationTime = new Date(date.getTime() + utcOffsetSeconds * 1000);
    return locationTime.getUTCHours() * 60 + locationTime.getUTCMinutes();
  }

  const timeZone = weatherData.value?.timezone || currentCity.value?.timezone;
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
      }).formatToParts(date);
      const hour = Number(parts.find((part) => part.type === "hour")?.value);
      const minute = Number(parts.find((part) => part.type === "minute")?.value);
      if (Number.isInteger(hour) && Number.isInteger(minute)) {
        return hour * 60 + minute;
      }
    } catch {
      // Unknown time zones fall back to the browser clock.
    }
  }

  return date.getHours() * 60 + date.getMinutes();
}

function parseWeatherTimeMinutes(value) {
  const match = String(value || "").match(/(?:T|^)(\d{1,2}):(\d{2})/);
  if (!match) {
    return Number.NaN;
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : Number.NaN;
}

// 基于天气数据所在时区的日出和日落时间，计算当地是否已经进入夜间
const isNightByTime = computed(() => {
  if (!weatherData.value || !weatherData.value.daily || !weatherData.value.daily.sunrise || !weatherData.value.daily.sunset) {
    const hour = Math.floor(getWeatherClockMinutes() / 60);
    return hour < 6 || hour >= 19;
  }

  try {
    const nowMin = getWeatherClockMinutes();
    const riseMin = parseWeatherTimeMinutes(weatherData.value.daily.sunrise[0]);
    const setMin = parseWeatherTimeMinutes(weatherData.value.daily.sunset[0]);
    if (!Number.isFinite(riseMin) || !Number.isFinite(setMin)) {
      throw new Error("无效的日出日落时间");
    }

    // 如果当前时分已经小于日出时间，或者已经大于等于日落时间，说明已经日落/进入夜间
    return nowMin < riseMin || nowMin >= setMin;
  } catch (e) {
    console.error("计算日出日落昼夜时段失败:", e);
    const hour = Math.floor(getWeatherClockMinutes() / 60);
    return hour < 6 || hour >= 19;
  }
});

// 页面级动态天气背景：根据天气状况和昼夜（是否已日落）进行变化，支持夜色卡片高对比呈现。
const weatherPageBackgroundStyle = computed(() => {
  const isNight = isNightByTime.value;
  
  if (!weatherData.value || !weatherData.value.current) {
    return {
      background: isNight
        ? "radial-gradient(circle at 16% 18%, rgba(99,102,241,0.16), transparent 40%), linear-gradient(135deg, #0b0f19 0%, #1e293b 50%, #030712 100%)"
        : "radial-gradient(circle at 16% 18%, rgba(99,102,241,0.24), transparent 38%), radial-gradient(circle at 82% 12%, rgba(56,189,248,0.22), transparent 42%), linear-gradient(135deg, #eef2ff 0%, #e0f2fe 48%, #f8fafc 100%)"
    };
  }

  const code = weatherData.value.current.weather_code;

  // 1. 夜间背景系列 (已日落，深邃星海蓝/暗夜灰金，高度契合雨丝荧光)
  if (isNight) {
    // 雨天、骤雨或雷雨夜
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) {
      return {
        background: "radial-gradient(ellipse at 16% 12%, rgba(59,130,246,0.22), transparent 38%), radial-gradient(circle at 82% 10%, rgba(126,34,206,0.18), transparent 36%), linear-gradient(135deg, #090d16 0%, #111827 50%, #030712 100%)"
      };
    }
    // 雪夜
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
      return {
        background: "radial-gradient(circle at 18% 16%, rgba(255,255,255,0.15), transparent 40%), linear-gradient(135deg, #0a0f1d 0%, #1f293d 50%, #080c16 100%)"
      };
    }
    // 普通晴朗/多云夜
    return {
      background: "radial-gradient(circle at 16% 20%, rgba(99,102,241,0.16), transparent 42%), radial-gradient(circle at 82% 12%, rgba(20,184,166,0.12), transparent 44%), linear-gradient(135deg, #0b0f19 0%, #1e293b 50%, #020617 100%)"
    };
  }

  // 2. 白天背景系列 (日出后，明媚暖亮调)
  // 晴天
  if (code === 0 || code === 1) {
    return {
      background: "radial-gradient(circle at 16% 18%, rgba(251,191,36,0.44), transparent 40%), radial-gradient(circle at 78% 10%, rgba(56,189,248,0.32), transparent 42%), linear-gradient(135deg, #fef3c7 0%, #e0f2fe 56%, #f8fafc 100%)"
    };
  }
  // 多云
  if (code === 2 || code === 3) {
    return {
      background: "radial-gradient(circle at 18% 18%, rgba(96,165,250,0.34), transparent 42%), radial-gradient(circle at 78% 14%, rgba(148,163,184,0.34), transparent 44%), linear-gradient(135deg, #e0f2fe 0%, #dbeafe 52%, #e2e8f0 100%)"
    };
  }
  // 雨天
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return {
      background: "radial-gradient(ellipse at 14% 12%, rgba(96,165,250,0.48), transparent 40%), radial-gradient(ellipse at 82% 10%, rgba(14,165,233,0.22), transparent 36%), linear-gradient(135deg, #dbeafe 0%, #c4d4e7 46%, #eef8ff 100%)"
    };
  }
  // 雪天
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return {
      background: "radial-gradient(circle at 18% 16%, rgba(255,255,255,0.72), transparent 38%), radial-gradient(circle at 78% 14%, rgba(125,211,252,0.34), transparent 44%), linear-gradient(135deg, #ffffff 0%, #dff6ff 50%, #eff6ff 100%)"
    };
  }
  // 雷阵雨
  if (code >= 95) {
    return {
      background: "radial-gradient(circle at 16% 18%, rgba(126,34,206,0.36), transparent 42%), radial-gradient(circle at 80% 12%, rgba(20,184,166,0.24), transparent 44%), linear-gradient(135deg, #f3e8ff 0%, #dbeafe 48%, #f8fafc 100%)"
    };
  }

  // 默认白天背景
  return {
    background: "radial-gradient(circle at 18% 18%, rgba(56,189,248,0.32), transparent 42%), radial-gradient(circle at 78% 12%, rgba(99,102,241,0.26), transparent 44%), linear-gradient(135deg, #e0f2fe 0%, #e0e7ff 50%, #f8fafc 100%)"
  };
});

const weatherPageMoodClass = computed(() => {
  if (!weatherData.value || !weatherData.value.current) return "weather-mood-default";
  const code = weatherData.value.current.weather_code;
  const isDay = isNightByTime.value ? 0 : 1;

  if (isDay === 0) return "weather-mood-night";
  if (code === 0 || code === 1) return "weather-mood-sunny";
  if (code === 2 || code === 3) return "weather-mood-cloudy";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "weather-mood-rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "weather-mood-snow";
  if (code >= 95) return "weather-mood-thunder";
  return "weather-mood-default";
});

// 解耦昼夜状态，独立判断是否下雨以启用前景/中景雨丝动画
const isRaining = computed(() => {
  if (!weatherData.value || !weatherData.value.current) return false;
  const code = weatherData.value.current.weather_code;
  // 51-67 是小雨/中雨/大雨，80-82 是阵雨，95及以上是雷阵雨
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
});

// 计算雨势严重级别，划分为小雨 (light)、中雨 (moderate)、大雨/暴雨 (heavy)，以渲染差异化的积水与碰撞水花
const rainSeverity = computed(() => {
  if (!weatherData.value || !weatherData.value.current) return null;
  const code = weatherData.value.current.weather_code;
  
  const isRain = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
  if (!isRain) return null;

  // 1. 大雨 / 暴雨 / 雷雨
  if (code === 65 || code === 67 || code === 82 || code >= 95) {
    return "heavy";
  }
  // 2. 中雨 / 中度阵雨 / 密毛毛雨
  if (code === 63 || code === 81 || code === 55 || code === 57) {
    return "moderate";
  }
  // 3. 毛毛雨 / 轻阵雨 / 小雨
  return "light";
});

// 计算当前实况天气详情
const currentWeather = computed(() => {
  if (!weatherData.value || !weatherData.value.current) return null;
  const cur = weatherData.value.current;
  const isDay = isNightByTime.value ? 0 : 1;
  const meta = getWeatherMeta(cur.weather_code, isDay);
  
  // 能见度兼容处理 (Open-Meteo 返回米，和风返回千米)
  let visibility = 10;
  if (cur.visibility !== undefined) {
    visibility = cur.visibility > 200 ? Math.round(cur.visibility / 1000) : cur.visibility;
  }
  
  // 降水量兼容
  const precipitation = cur.precipitation !== undefined ? cur.precipitation : 0;
  
  // 风向风力兼容
  let windDir = cur.wind_dir || "";
  let windScale = cur.wind_scale || "";
  
  if (!windDir && cur.wind_direction_10m !== undefined) {
    // 从 Open-Meteo 的风向度数转换
    const directions = ["北风", "东北风", "东风", "东南风", "南风", "西南风", "西风", "西北风"];
    const index = Math.round(cur.wind_direction_10m / 45) % 8;
    windDir = directions[index];
  }
  
  if (!windScale && cur.wind_speed_10m !== undefined) {
    // 从 Open-Meteo 的风向度数转换
    const speed = cur.wind_speed_10m;
    if (speed < 1) windScale = "0";
    else if (speed < 6) windScale = "1";
    else if (speed < 12) windScale = "2";
    else if (speed < 20) windScale = "3";
    else if (speed < 29) windScale = "4";
    else if (speed < 39) windScale = "5";
    else if (speed < 50) windScale = "6";
    else if (speed < 62) windScale = "7";
    else windScale = "8+";
  }
  
  // 观测时间
  const obsTime = cur.obs_time 
    ? formatObsTime(cur.obs_time) 
    : (cur.time ? formatObsTime(cur.time) : "");

  return {
    temp: Math.round(cur.temperature_2m),
    humidity: cur.relative_humidity_2m,
    apparentTemp: Math.round(cur.apparent_temperature),
    windSpeed: cur.wind_speed_10m,
    windDeg: Number.isFinite(Number(cur.wind_direction_10m)) ? Math.round(Number(cur.wind_direction_10m)) : null,
    pressure: cur.pressure_msl,
    isDay,
    label: (typeof cur.weather_text === "string" && cur.weather_text.trim()) || meta.label,
    icon: meta.icon,
    iconColor: meta.color,
    visibility,
    precipitation,
    cloudCover: Number.isFinite(Number(cur.cloud_cover)) ? Math.round(Number(cur.cloud_cover)) : null,
    dewPoint: Number.isFinite(Number(cur.dew_point)) ? Math.round(Number(cur.dew_point)) : null,
    windDir,
    windScale,
    obsTime
  };
});

// 计算当前天气数据源标签
const weatherSourceLabel = computed(() => {
  if (!weatherData.value || !weatherData.value.source) return "";
  return (weatherData.value.sources?.current || weatherData.value.source) === "qweather" ? "和风天气" : "Open-Meteo · 备用";
});

const dailyForecastSource = computed(() => {
  const data = weatherData.value;
  if (!data) return "";
  const name = (data.sources?.daily || data.source) === "qweather" ? "和风天气" : "Open-Meteo · 备用";
  const timestamp = data.forecastUpdatedAt || data.fetchedAt;
  const instant = new Date(timestamp);
  let time = "";
  if (timestamp && Number.isFinite(instant.getTime())) {
    try {
      time = data.timezone
        ? new Intl.DateTimeFormat("zh-CN", { timeZone: data.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant)
        : new Date(instant.getTime() + (data.utc_offset_seconds || 0) * 1000).toISOString().slice(11, 16);
    } catch { time = formatObsTime(timestamp); }
  }
  return `${name}${time ? ` · ${data.forecastUpdatedAt ? '更新' : '获取'} ${time}` : ''}`;
});

const { model: temperatureComparison, refresh: refreshTemperatureComparison } = useWeatherComparison({
  weather: computed(() => isLocating.value && !isRefreshingWeather.value ? null : weatherData.value),
  city: currentCity,
  clock: weatherClock,
  token: () => props.sessionToken,
  scope: () => props.storageScope,
  request: getWeatherComparison,
  onRollover: () => { if (!isLoadingWeather.value && !isLocating.value) void fetchWeather(currentCity.value.latitude, currentCity.value.longitude, true); }
});

const { state: weatherInsightsState, refresh: refreshWeatherInsights } = useWeatherInsights({
  city: currentCity,
  weather: computed(() => isLocating.value && !isRefreshingWeather.value ? null : weatherData.value),
  token: () => props.sessionToken,
  scope: () => props.storageScope,
  request: getWeatherInsights
});

const alertDialog = ref(null);
const alertTrigger = ref(null);
const activeAlerts = computed(() => weatherInsightsState.alerts || []);
const primaryAlertMeta = computed(() => activeAlerts.value.length ? alertSeverityMeta(activeAlerts.value[0]) : null);
function openAlertDialog() {
  if (!alertDialog.value?.open) alertDialog.value?.showModal();
}
function closeAlertDialog() {
  alertDialog.value?.close();
}

const dayDialog = ref(null);
const selectedDayIndex = ref(null);
const selectedForecastDay = computed(() => selectedDayIndex.value != null ? forecastDays.value[selectedDayIndex.value] || null : null);
function openDayDetails(index) {
  selectedDayIndex.value = index;
  if (!dayDialog.value?.open) dayDialog.value?.showModal();
}
function closeDayDetails() {
  dayDialog.value?.close();
}

// 计算未来七天预报列表
const forecastDays = computed(() => {
  if (!weatherData.value || !weatherData.value.daily) return [];
  const daily = weatherData.value.daily;
  const today = weatherDateAt(weatherClock.value, weatherData.value.timezone || (Number.isFinite(weatherData.value.utc_offset_seconds) ? undefined : currentCity.value.timezone), weatherData.value.utc_offset_seconds);
  const list = [];
  
  const weekDays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

  for (let i = 0; i < daily.time.length; i++) {
    const dateText = String(daily.time[i] || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText) || dateText < today) continue;
    const dateMatch = dateText.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const year = dateMatch ? Number(dateMatch[1]) : 0;
    const month = dateMatch ? Number(dateMatch[2]) : 0;
    const day = dateMatch ? Number(dateMatch[3]) : 0;
    const weekIndex = dateMatch ? new Date(Date.UTC(year, month - 1, day)).getUTCDay() : 0;
    
    // 如果是今天
    let dateStr = dateMatch ? `${month}/${day}` : dateText;
    let weekName = dateMatch ? weekDays[weekIndex] : "";
    if (dateText === today) {
      weekName = "今天";
    }

    const meta = getWeatherMeta(daily.weather_code[i], 1);
    const nightCode = daily.weather_code_night?.[i] ?? daily.weather_code[i];
    const nightMeta = getWeatherMeta(nightCode, 0);
    const dayLabel = (typeof daily.weather_text_day?.[i] === "string" && daily.weather_text_day[i].trim()) || meta.label;
    const nightLabel = (typeof daily.weather_text_night?.[i] === "string" && daily.weather_text_night[i].trim()) || nightMeta.label;
    
    const uvVal = (daily.uv_index_max && daily.uv_index_max[i] !== undefined) ? daily.uv_index_max[i] : null;

    list.push({
      date: dateStr,
      rawDate: dateText,
      week: weekName,
      code: daily.weather_code[i],
      label: dayLabel,
      nightLabel,
      nightIcon: nightMeta.icon,
      icon: meta.icon,
      tempMax: Math.round(daily.temperature_2m_max[i]),
      tempMin: Math.round(daily.temperature_2m_min[i]),
      precipProb: daily.precipitation_probability_max[i],
      precipSum: Number.isFinite(Number(daily.precipitation_sum?.[i])) ? Number(daily.precipitation_sum[i]) : null,
      sunrise: daily.sunrise?.[i]?.split("T")[1] || "--:--",
      sunset: daily.sunset?.[i]?.split("T")[1] || "--:--",
      moonrise: daily.moonrise?.[i] || "",
      moonset: daily.moonset?.[i] || "",
      moonPhase: daily.moon_phase?.[i] || "",
      humidity: Number.isFinite(Number(daily.humidity?.[i])) ? Math.round(Number(daily.humidity[i])) : null,
      pressure: Number.isFinite(Number(daily.pressure?.[i])) ? Math.round(Number(daily.pressure[i])) : null,
      visibility: Number.isFinite(Number(daily.visibility?.[i])) ? Number(daily.visibility[i]) : null,
      cloudCover: Number.isFinite(Number(daily.cloud_cover?.[i])) ? Math.round(Number(daily.cloud_cover[i])) : null,
      uvIndex: uvVal,
      uvLabel: getUvLabel(uvVal),
      windDir: (daily.wind_dir_day && daily.wind_dir_day[i]) ? daily.wind_dir_day[i] : "",
      windScale: (daily.wind_scale_day && daily.wind_scale_day[i]) ? daily.wind_scale_day[i] : "",
      windDirNight: daily.wind_dir_night?.[i] || "",
      windScaleNight: daily.wind_scale_night?.[i] || ""
    });
  }
  return list;
});

// 全周极端气温区间（用于移动端仿 iOS Apple Weather 气温胶囊条）
const weekGlobalTempRange = computed(() => {
  const days = forecastDays.value;
  if (!days || days.length === 0) return { min: 0, max: 30, span: 30 };
  const mins = days.map(d => d.tempMin);
  const maxs = days.map(d => d.tempMax);
  const min = Math.min(...mins);
  const max = Math.max(...maxs);
  const span = Math.max(max - min, 1);
  return { min, max, span };
});

function getDayTempBarStyle(day) {
  const { min, span } = weekGlobalTempRange.value;
  const left = Math.max(0, Math.min(100, ((day.tempMin - min) / span) * 100));
  const right = Math.max(0, Math.min(100, ((day.tempMax - min) / span) * 100));
  const width = Math.max(right - left, 6);
  return {
    left: `${left.toFixed(1)}%`,
    width: `${width.toFixed(1)}%`
  };
}

const currentTempDotStyle = computed(() => {
  if (!currentWeather.value) return null;
  const curTemp = currentWeather.value.temp;
  const { min, span } = weekGlobalTempRange.value;
  const percent = Math.max(0, Math.min(100, ((curTemp - min) / span) * 100));
  return {
    left: `${percent.toFixed(1)}%`
  };
});

// SVG 温度折线图点坐标计算
const svgPoints = computed(() => {
  const days = forecastDays.value;
  if (days.length === 0) return { maxPath: "", minPath: "", maxFill: "", minFill: "", maxPoints: [], minPoints: [] };

  const allMaxs = days.map(d => d.tempMax);
  const allMins = days.map(d => d.tempMin);
  
  const maxTemp = Math.max(...allMaxs);
  const minTemp = Math.min(...allMins);
  const tempRange = (maxTemp - minTemp) || 1;

  const width = containerWidth.value;
  const height = trendPlotHeight.value;
  const topMargin = height < 110 ? 26 : 30;
  const bottomMargin = height < 110 ? 22 : 30;
  const temperatureY = temp => height - bottomMargin - (temp - minTemp) / tempRange * (height - topMargin - bottomMargin);
  const stepX = width / 7;
  const startX = stepX / 2;

  const maxPoints = days.map((d, i) => {
    const x = startX + i * stepX;
    const y = temperatureY(d.tempMax);
    return { x: Math.round(x), y: Math.round(y), temp: d.tempMax };
  });

  const minPoints = days.map((d, i) => {
    const x = startX + i * stepX;
    const y = temperatureY(d.tempMin);
    return { x: Math.round(x), y: Math.round(y), temp: d.tempMin };
  });

  // 创建路径
  const maxPath = "M " + maxPoints.map(p => `${p.x} ${p.y}`).join(" L ");
  const minPath = "M " + minPoints.map(p => `${p.x} ${p.y}`).join(" L ");

  // 渐变填充路径 (闭合到 SVG 底部)
  const maxFill = `${maxPath} L ${maxPoints[maxPoints.length - 1].x} ${height} L ${maxPoints[0].x} ${height} Z`;
  const minFill = `${minPath} L ${minPoints[minPoints.length - 1].x} ${height} L ${minPoints[0].x} ${height} Z`;

  return { maxPath, minPath, maxFill, minFill, maxPoints, minPoints };
});

// 相对湿度状态舒适度评估
const humidityStatus = computed(() => {
  if (!currentWeather.value) return { text: "未知", desc: "", color: "text-slate-500" };
  const h = currentWeather.value.humidity;
  if (h < 35) return { text: "干燥", desc: "建议开启室内加湿", color: "text-amber-600 bg-amber-50/50 border-amber-200/50" };
  if (h <= 65) return { text: "舒适", desc: "当前环境湿度宜人", color: "text-green-600 bg-green-50/50 border-green-200/50" };
  if (h <= 80) return { text: "潮湿", desc: "注意开窗通风排湿", color: "text-blue-600 bg-blue-50/50 border-blue-200/50" };
  return { text: "极湿", desc: "注意室内防潮除湿", color: "text-indigo-600 bg-indigo-50/50 border-indigo-200/50" };
});

// 风速与风力等级换算
const windStatus = computed(() => {
  if (!currentWeather.value) return { level: 0, text: "无风", desc: "", spinSpeed: "0s" };
  const speed = currentWeather.value.windSpeed;
  
  let spinSpeed = "0s";
  if (speed > 1) {
    const duration = Math.max(0.4, 40 / (speed + 2));
    spinSpeed = `${duration.toFixed(2)}s`;
  }

  let level = 0;
  let text = "无风";
  let desc = "静风，烟直上";
  
  if (speed >= 1 && speed < 6) {
    level = 1;
    text = "软风";
    desc = "树叶微动，吹脸有微温感";
  } else if (speed >= 6 && speed < 12) {
    level = 2;
    text = "轻风";
    desc = "树叶沙沙作响，微风拂面";
  } else if (speed >= 12 && speed < 20) {
    level = 3;
    text = "微风";
    desc = "红旗迎风展开，嫩枝摇动";
  } else if (speed >= 20 && speed < 29) {
    level = 4;
    text = "和风";
    desc = "吹起地上面纸，灰尘飞扬";
  } else if (speed >= 29 && speed < 39) {
    level = 5;
    text = "清风";
    desc = "小树随风摇摆，湖面起波澜";
  } else if (speed >= 39) {
    level = 6;
    text = "强风";
    desc = "大树摇动，出行请注意安全";
  }

  return { level, text, desc, spinSpeed };
});

// 大气气压与仪表盘指针角度
const pressureStatus = computed(() => {
  if (!currentWeather.value) return { text: "未知", desc: "", degree: 0 };
  const p = currentWeather.value.pressure;
  
  const minP = 950;
  const maxP = 1050;
  const percent = Math.min(1, Math.max(0, (p - minP) / (maxP - minP)));
  const degree = -65 + percent * 130; // 仪表盘表针在左右 -65deg 至 65deg 之间偏转

  let text = "正常";
  let desc = "标准气压，感觉舒适";
  let color = "text-green-600 bg-green-50/50 border-green-200/50";
  
  if (p < 1000) {
    text = "低压";
    desc = "气压较低，可能有闷热感";
    color = "text-sky-600 bg-sky-50/50 border-sky-200/50";
  } else if (p > 1020) {
    text = "高压";
    desc = "气压偏高，天气多晴朗";
    color = "text-amber-600 bg-amber-50/50 border-amber-200/50";
  }

  return { text, desc, degree, color };
});

// 计算日光时长
const daylightDuration = computed(() => {
  if (!weatherData.value || !weatherData.value.daily) {
    return "未知";
  }
  const daily = weatherData.value.daily;
  const sunriseStr = daily.sunrise[0];
  const sunsetStr = daily.sunset[0];
  if (!sunriseStr || !sunsetStr) return "未知";

  try {
    const parseTime = (str) => {
      const timeStr = str.includes("T") ? str.split("T")[1] : str;
      const parts = timeStr.split(":");
      return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
    };

    const riseMin = parseTime(sunriseStr);
    const setMin = parseTime(sunsetStr);
    const diff = setMin - riseMin;

    const hours = Math.floor(diff / 60);
    const minutes = diff % 60;
    return `${hours}小时 ${minutes}分钟`;
  } catch (e) {
    return "未知";
  }
});

// 日出日落太阳位置轨迹计算 (优化为 viewBox 200 * 100，完全复刻截图坐标系)
const sunPosition = computed(() => {
  if (!weatherData.value || !weatherData.value.daily) {
    return { isDaylight: false, x: 100, y: 60, progress: 0 };
  }
  const daily = weatherData.value.daily;
  const sunriseStr = daily.sunrise[0];
  const sunsetStr = daily.sunset[0];
  if (!sunriseStr || !sunsetStr) return { isDaylight: false, x: 100, y: 60, progress: 0 };

  try {
    const riseMin = parseWeatherTimeMinutes(sunriseStr);
    const setMin = parseWeatherTimeMinutes(sunsetStr);
    const curMin = getWeatherClockMinutes();

    if (Number.isFinite(riseMin) && Number.isFinite(setMin) && curMin >= riseMin && curMin < setMin) {
      const progress = (curMin - riseMin) / (setMin - riseMin);
      
      // 二次贝塞尔曲线 M 50 60 Q 100 -20 150 60
      const x = 50 + progress * 100;
      const y = 60 - 160 * progress * (1 - progress);

      return {
        isDaylight: true,
        x: Math.round(x),
        y: Math.round(y),
        progress: Math.round(progress * 100)
      };
    }
  } catch (e) {
    console.error("计算太阳位置失败:", e);
  }

  return { isDaylight: false, x: 100, y: 60, progress: 0 };
});

const containerWidth = ref(700);
const chartContainerRef = ref(null);
const trendPlotRef = ref(null);
const trendPlotHeight = ref(120);
let trendResizeObserver = null;
function updateContainerWidth() {
  if (chartContainerRef.value) {
    containerWidth.value = chartContainerRef.value.clientWidth;
  }
  if (trendPlotRef.value) {
    trendPlotHeight.value = isMobileWeather.value ? 120 : Math.max(80, trendPlotRef.value.clientHeight);
  }
}

watch(chartContainerRef, (element) => {
  trendResizeObserver?.disconnect();
  if (!element) return;
  trendResizeObserver = new ResizeObserver(updateContainerWidth);
  trendResizeObserver.observe(element);
  if (trendPlotRef.value) trendResizeObserver.observe(trendPlotRef.value);
  updateContainerWidth();
}, { flush: "post" });

watch(weatherData, async () => {
  await nextTick();
  if (!disposed) updateContainerWidth();
});

async function loadInitialWeatherUser(token, scope) {
  try {
    const response = await getCurrentUser(token);
    if (!disposed && token === props.sessionToken && scope === props.storageScope && response?.user) {
      currentUser.value = response.user;
      return response.user;
    }
  } catch (err) {
    console.error("初始化拉取用户信息失败:", err);
  }
  return null;
}

function restoreInitialWeather(user, fallback = false) {
  // A malformed weather cache must never override a valid selected city.
  let savedCity;
  try { savedCity = JSON.parse(getScopedStorageItem("ma_selected_city", props.storageScope) || "null"); } catch {}
  const savedCoords = savedCity && normalizeWeatherCoords(savedCity.latitude, savedCity.longitude);
  const manualCoords = user && normalizeWeatherCoords(user.weatherLat, user.weatherLng);
  if (savedCoords) {
    currentCity.value = { ...DEFAULT_CITY, ...savedCity, ...savedCoords };
  } else if (manualCoords) {
    currentCity.value = {
      name: user.weatherCityName || "坐标位置", ...manualCoords,
      admin1: user.weatherAdmin1 || "手动输入",
      country: user.weatherCountry || "自定义", isManual: true,
      coordinateSystem: manualCoordinateSystem(manualCoords.latitude, manualCoords.longitude)
    };
  } else {
    currentCity.value = { ...DEFAULT_CITY };
  }
  currentCity.value.isLocationFallback = fallback;
  currentCity.value.isPreviousLocation = !!(savedCoords || manualCoords);
  try {
    const cached = JSON.parse(getScopedStorageItem("ma_weather_data", props.storageScope) || "null");
    if (cached?.cacheVersion === 2 && cached.current && normalizeWeatherCoords(cached.latitude, cached.longitude) &&
        cached.latitude.toFixed(2) === Number(currentCity.value.latitude).toFixed(2) &&
        cached.longitude.toFixed(2) === Number(currentCity.value.longitude).toFixed(2) &&
        Date.now() - Date.parse(cached.fetchedAt) >= 0 && Date.now() - Date.parse(cached.fetchedAt) < 15 * 60_000 &&
        cached.daily?.time?.[0] === weatherDateAt(weatherClock.value, cached.timezone || (Number.isFinite(cached.utc_offset_seconds) ? undefined : currentCity.value.timezone), cached.utc_offset_seconds)) {
      weatherData.value = cached;
      weatherRefresh.accept(cached, { fromCache: true });
    }
  } catch { /* Fetch fresh data when cache is corrupt. */ }
  return !!savedCoords;
}

function waitForInitialWeatherUser(promise) {
  return new Promise(resolve => {
    let settled = false;
    const finish = user => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cancelInitialProfileWait = null;
      resolve(user);
    };
    const timer = window.setTimeout(() => finish(null), 1500);
    cancelInitialProfileWait = () => finish(null);
    promise.then(finish, () => finish(null));
  });
}

async function initializeWeather() {
  const token = props.sessionToken, scope = props.storageScope;
  let revision = locationRevision;
  const isCurrent = () => !disposed && revision === locationRevision && token === props.sessionToken && scope === props.storageScope;
  isInitializingWeather.value = true;
  try {
    if (shouldAutoLocateWeather()) {
      // Cached weather is only a preview; do not query the previous location before GPS.
      const hasSavedCity = restoreInitialWeather(null, true);
      const locating = detectLocation();
      revision = locationRevision;
      const profile = loadInitialWeatherUser(token, scope);
      const located = await locating;
      if (!isCurrent()) return;
      if (!located) {
        if (!hasSavedCity) {
          const user = await waitForInitialWeatherUser(profile);
          if (!isCurrent()) return;
          restoreInitialWeather(user, true);
        }
        await fetchWeather(currentCity.value.latitude, currentCity.value.longitude);
      }
    } else {
      const user = await loadInitialWeatherUser(token, scope);
      if (!isCurrent()) return;
      restoreInitialWeather(user);
      await fetchWeather(currentCity.value.latitude, currentCity.value.longitude);
    }
    await nextTick();
    if (!disposed) updateContainerWidth();
  } finally {
    if (!disposed && token === props.sessionToken && scope === props.storageScope) isInitializingWeather.value = false;
  }
}

onMounted(() => {
  mobileWeatherMedia = window.matchMedia(mobileWeatherQuery);
  syncMobileWeather(mobileWeatherMedia);
  mobileWeatherMedia.addEventListener("change", syncMobileWeather);
  weatherClockTimerId = window.setInterval(() => {
    weatherClock.value = new Date();
  }, 30 * 1000);
  window.addEventListener("storage", weatherRefresh.reload);
  window.addEventListener("click", closeSearchDrop);
  window.addEventListener("resize", updateContainerWidth);
  window.addEventListener("resize", syncWeatherDialogViewport);
  window.visualViewport?.addEventListener("resize", syncWeatherDialogViewport);
  window.visualViewport?.addEventListener("scroll", syncWeatherDialogViewport);
  void initializeWeather();
});

onUnmounted(() => {
  disposed = true;
  mobileWeatherMedia?.removeEventListener("change", syncMobileWeather);
  cancelLocation();
  dismissAppToast("weather-location");
  dismissAppToast("weather-coords-save");
  weatherRevision++;
  clearTimeout(debounceTimer);
  window.clearInterval(weatherClockTimerId);
  window.clearTimeout(refreshFeedbackTimerId);
  window.clearTimeout(refreshResultTimerId);
  refreshFeedbackRevision++;
  window.removeEventListener("storage", weatherRefresh.reload);
  weatherRefresh.dispose();
  trendResizeObserver?.disconnect();
  window.removeEventListener("click", closeSearchDrop);
  window.removeEventListener("resize", updateContainerWidth);
  window.removeEventListener("resize", syncWeatherDialogViewport);
  window.visualViewport?.removeEventListener("resize", syncWeatherDialogViewport);
  window.visualViewport?.removeEventListener("scroll", syncWeatherDialogViewport);
});

</script>

<template>
  <div
    class="weather-view rounded-3xl p-2.5 xl:p-3.5 overflow-y-auto xl:h-full xl:max-h-full relative flex flex-col justify-between min-h-0 transition-[background] duration-1000 ease-in-out"
    :class="[weatherPageMoodClass, { 'weather-local-night': isNightByTime, 'is-desktop-layout': !isMobileWeather }]"
    :style="weatherPageBackgroundStyle"
  >
    <!-- 动态气象感应背景光晕 -->
    <div class="weather-atmosphere absolute inset-0 overflow-hidden pointer-events-none z-0" aria-hidden="true">
      <div 
        class="weather-ambient-light weather-ambient-light--primary absolute w-[620px] h-[250px] blur-[110px] animate-pulse-slow transition-all duration-1000 ease-in-out"
        :style="{
          background: ambientBgColors.circle1,
          top: '-96px',
          right: '-8%'
        }"
      ></div>
      <div 
        class="weather-ambient-light weather-ambient-light--secondary absolute w-[720px] h-[260px] blur-[130px] animate-float-slow transition-all duration-1000 ease-in-out"
        :style="{
          background: ambientBgColors.circle2,
          bottom: '4%',
          left: '-14%'
        }"
      ></div>
      <div class="weather-sky-sheen absolute inset-x-0 -top-[10%] h-[52%]"></div>

      <!-- 真实雨丝与碰撞水花及底面积水特效 (z-index 设为 25，使其在卡片上层自然划过，增强空间感) -->
      <div v-if="isRaining" class="weather-rainfall" aria-hidden="true">
        <span
          v-for="drop in rainDrops"
          :key="drop.id"
          class="weather-rain-drop"
          :class="`weather-rain-drop--${drop.depth}`"
          :style="drop.style"
        ></span>
        <!-- 碰撞溅起的水花点 (根据雨势差异化控制粒子数量) -->
        <span
          v-for="i in (rainSeverity === 'heavy' ? 20 : (rainSeverity === 'moderate' ? 12 : 6))"
          :key="`splash-${i}`"
          class="weather-rain-splash"
          :style="{
            left: `${(i * 19 + 11) % 96}%`,
            bottom: `${(i * 13 + 6) % 22}%`,
            animationDelay: `${-(i % 5) * 0.22}s`,
            animationDuration: `${0.7 + (i % 3) * 0.1}s`
          }"
        ></span>

        <!-- 最下方积水效果：根据小雨、中雨、大雨动态调整高度并激发不规则波浪 -->
        <div v-if="rainSeverity" class="weather-puddle-container" :class="`weather-puddle--${rainSeverity}`">
          <!-- 积水水底 Base -->
          <div class="weather-puddle-base"></div>
          <!-- 动态浪纹 1 -->
          <div class="weather-puddle-wave weather-puddle-wave--primary"></div>
          <!-- 动态浪纹 2 -->
          <div class="weather-puddle-wave weather-puddle-wave--secondary"></div>
        </div>
      </div>
    </div>
    <div class="weather-readable-scrim absolute inset-0 pointer-events-none z-[1]"></div>

    <!-- 主内容区 -->
    <div class="weather-content relative z-10 space-y-3.5 xl:space-y-3 flex flex-col xl:flex-1 xl:min-h-0 justify-between">
      <!-- 顶栏与城市搜索 -->
      <header class="weather-topbar flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div class="weather-location-summary flex items-center gap-2">
          <h1 class="weather-page-title" :class="{ 'sr-only': isMobileWeather }">天气预报</h1>
          <div class="weather-location-icon p-2 bg-primary/10 text-primary rounded-xl">
            <MapPin class="animate-bounce" :size="20" />
          </div>
          <div class="weather-location-copy">
            <h2 class="weather-city-title text-xl font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <span class="weather-place-name weather-city-name-static" :title="weatherPlace.title">{{ weatherPlace.title }}</span>
              <button ref="cityToggleButton" type="button" class="weather-city-toggle" :aria-expanded="isCityPickerOpen" aria-haspopup="dialog" aria-controls="weather-city-picker-dialog" :aria-label="`切换城市，${weatherPlace.title}`" title="切换城市" @click="toggleCityPicker">
                <span class="weather-city-name-text">{{ weatherPlace.title }}</span><ChevronDown :size="16" aria-hidden="true"/>
              </button>
              <span v-if="weatherPlace.badge" class="weather-location-badge text-xs font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                {{ weatherPlace.badge }}
              </span>
            </h2>
            <p class="weather-location-detail" :title="[weatherPlace.address, weatherPlace.note, weatherPlace.accuracy, `纬度 ${currentCity.latitude.toFixed(6)}，经度 ${currentCity.longitude.toFixed(6)}`].filter(Boolean).join(' · ')">
              <span v-if="weatherPlace.address" class="weather-resolved-address">{{ weatherPlace.address }}</span>
              <span class="weather-location-coords">纬度 {{ currentCity.latitude.toFixed(6) }}，经度 {{ currentCity.longitude.toFixed(6) }}</span>
              <span v-if="weatherPlace.accuracy" class="weather-location-accuracy">{{ weatherPlace.accuracy }}</span>
              <span v-if="weatherPlace.provider" class="weather-address-source" :title="weatherPlace.note">{{ weatherPlace.provider }}</span>
            </p>
          </div>
          <button
            ref="locationButton"
            type="button"
            class="weather-locate-button"
            :disabled="isLocating"
            :aria-busy="isLocating"
            :aria-pressed="!!currentCity.isDeviceLocation && !currentCity.isLocationFallback"
            title="获取当前设备所在位置的天气"
            @click="detectLocation"
          >
            <Loader2 v-if="isLocating" :size="15" class="weather-locate-icon animate-spin" aria-hidden="true" />
            <MapPin v-else :size="15" class="weather-locate-icon" aria-hidden="true" />
            <span>{{ isLocating ? '正在定位...' : '使用当前位置' }}</span>
          </button>
        </div>
  
        <!-- 搜索框 -->
        <Teleport defer to="#weather-city-picker-dialog" :disabled="!isMobileWeather">
        <div id="weather-city-search-panel" class="weather-search relative search-container w-full md:w-60" @keydown.esc.stop.prevent="closeCityPicker(true)">
          <div class="relative">
            <input
              id="weather-city-search"
              ref="citySearchInput"
              v-model="searchQuery"
              type="text"
              placeholder="搜索国内城市..."
              class="weather-search-input input input-sm input-bordered bg-white/50 dark:bg-slate-900/40 border-slate-200/50 dark:border-slate-800/50 w-full pl-9 pr-12 text-xs shadow-soft backdrop-blur-md focus:border-primary/60 focus:outline-none transition-all duration-300 rounded-xl"
              aria-label="搜索国内城市"
              aria-autocomplete="list"
              aria-controls="weather-city-results"
              :aria-expanded="showSearchResults"
              @input="handleSearchInput"
              @focus="showSearchResults = true"
            />
            <Search class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" :size="14" />
            <button
              v-if="searchQuery"
              class="weather-search-clear btn btn-ghost btn-xs px-1.5 h-6 min-h-0 absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md text-[10px] text-slate-400"
              type="button"
              aria-label="清除城市搜索内容"
              @click="clearCitySearch"
            >
              清除
            </button>
          </div>
  
          <!-- 搜索结果下拉菜单 -->
          <ul
            v-if="showSearchResults && (isSearching || searchResults.length > 0)"
            id="weather-city-results"
            class="absolute left-0 right-0 mt-1 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border border-slate-200/50 dark:border-slate-800/50 rounded-xl shadow-lg z-50 max-h-60 overflow-y-auto py-1"
            role="listbox"
            aria-label="城市搜索结果"
          >
            <li v-if="isSearching" class="flex items-center justify-center py-4 text-slate-400 gap-2">
              <Loader2 class="animate-spin text-primary" :size="18" />
              <span>正在检索城市...</span>
            </li>
            <template v-else>
              <li
                v-for="(city, index) in searchResults"
                :key="index"
                class="weather-search-result px-4 py-2.5 hover:bg-primary/5 cursor-pointer flex flex-col transition"
                role="option"
                tabindex="0"
                :aria-selected="currentCity.name === city.name"
                :aria-label="`${city.name}，${city.admin1} ${city.country}`"
                @click="selectCity(city)"
                @keydown.enter.prevent="selectCity(city)"
                @keydown.space.prevent="selectCity(city)"
              >
                <span class="text-slate-800 dark:text-slate-200 font-medium text-sm">{{ city.name }}</span>
                <span class="text-[10px] text-slate-500">
                  {{ city.admin1 }} · {{ city.country }} (纬度: {{ city.latitude.toFixed(2) }}, 经度: {{ city.longitude.toFixed(2) }})
                </span>
              </li>
            </template>
          </ul>
          <div 
            v-else-if="showSearchResults && searchQuery.trim() && searchResults.length === 0"
            class="absolute left-0 right-0 mt-1 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border border-slate-200/50 dark:border-slate-800/50 rounded-xl shadow-lg z-50 py-4 text-center text-slate-400 text-xs"
            role="status"
          >
            未找到相关城市，请尝试拼音或简体字
          </div>
        </div>
        </Teleport>

      <!-- 快捷城市导航 -->
      <Teleport defer to="#weather-city-picker-dialog" :disabled="!isMobileWeather">
      <div id="weather-quick-cities" class="weather-quick-cities flex flex-wrap items-center gap-2" aria-label="快捷城市">
        <span class="weather-quick-cities-label text-xs font-bold text-slate-400 uppercase tracking-wider mr-1">热门推荐:</span>
        
        <!-- 手动坐标按钮 -->
        <button
          type="button"
          class="weather-quick-chip px-3 py-1 text-xs font-bold rounded-full border transition-colors duration-300 flex items-center gap-1.5 shadow-sm"
          :class="currentCity.isManual
            ? 'bg-primary text-primary-content border-primary'
            : 'bg-white/40 dark:bg-slate-900/30 border-slate-200/40 dark:border-slate-800/40 text-slate-600 dark:text-slate-300 hover:bg-white/60 hover:border-slate-300'"
          :aria-pressed="!!currentCity.isManual && !currentCity.isLocationFallback"
          @click="openCoordsModal"
        >
          <Map :size="11" />
          <span>手动输入坐标</span>
        </button>

        <button
          v-for="qc in quickCities"
          :key="qc.name"
          type="button"
          class="weather-quick-chip px-3 py-1 text-xs font-bold rounded-full border transition-colors duration-300 shadow-sm"
          :class="currentCity.name === qc.name 
            ? 'bg-primary text-primary-content border-primary' 
            : 'bg-white/40 dark:bg-slate-900/30 border-slate-200/40 dark:border-slate-800/40 text-slate-600 dark:text-slate-300 hover:bg-white/60 hover:border-slate-300'"
          :aria-pressed="currentCity.name === qc.name"
          @click="selectQuickCity(qc)"
        >
          {{ qc.name }}
        </button>
      </div>
      </Teleport>
      </header>

      <Teleport to="body">
        <dialog
          id="weather-city-picker-dialog"
          ref="cityPickerDialog"
          class="weather-city-picker-dialog"
          :style="cityPickerViewportStyle"
          aria-labelledby="weather-city-picker-title"
          @cancel.prevent="closeCityPicker(true)"
          @click.self="closeCityPicker(true)"
        >
          <header class="insight-dialog-header">
            <h2 id="weather-city-picker-title">切换城市</h2>
            <button type="button" class="insight-dialog-close" aria-label="关闭城市选择" @click="closeCityPicker(true)">×</button>
          </header>
        </dialog>
      </Teleport>

    <!-- 首次加载/切换城市加载中：若无任何缓存天气数据，则显示全局加载 -->
    <div v-if="!currentWeather && (isInitializingWeather || isLoadingWeather || isLocating)" class="weather-loading-state flex flex-col items-center justify-center py-24 space-y-4" role="status" aria-live="polite">
      <span class="loading loading-spinner loading-lg text-primary"></span>
      <p class="text-slate-500 text-sm font-medium">{{ isLocating ? '正在获取当前位置…' : '正在读取实况气象与 7 天预测数据...' }}</p>
    </div>

    <!-- 天气主面板 -->
    <div v-if="currentWeather" class="weather-main-grid relative flex flex-col gap-3 flex-1 min-h-0">
      <span class="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {{ isRefreshingWeather ? '正在刷新天气' : refreshSucceeded ? '天气刷新完成' : refreshFailed ? '天气刷新失败，请稍后重试' : '' }}
      </span>

      <!-- 实时天气、温差对比、空气质量与短时降水 -->
      <div class="weather-hero-row grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3 shrink-0">
        <div class="weather-conditions-stack">
          <!-- 实时天气看板 -->
          <div
            class="weather-live-card weather-stage-card weather-stage-card--live card shadow-soft overflow-hidden transition-colors duration-300 border border-white/30 dark:border-slate-800/40 relative backdrop-blur-md xl:h-full flex flex-col justify-between"
            :class="weatherThemeClass"
          >
            <!-- 毛玻璃装饰背景圆 -->
            <div class="weather-live-glow-main absolute -right-6 -top-6 w-44 h-44 rounded-full bg-white/10 blur-2xl animate-pulse-slow pointer-events-none"></div>
            <div class="weather-live-glow-soft absolute -left-8 -bottom-8 w-28 h-28 rounded-full bg-black/10 blur-xl pointer-events-none"></div>

            <div class="weather-live-content relative z-10 p-4 xl:p-3.5 flex flex-row justify-between items-center h-full w-full">
              <!-- 左侧文字详情 -->
              <div class="weather-live-copy flex flex-col justify-between h-full space-y-1 min-w-0">
                <div class="weather-live-badges flex items-center gap-1.5 flex-wrap">
                  <span class="badge badge-sm bg-white/25 border-none text-current font-extrabold backdrop-blur-sm shadow-sm shrink-0">
                    实时天气
                  </span>
                  <span v-if="weatherSourceLabel" class="weather-source-label text-[9px] opacity-75 font-black bg-black/5 dark:bg-white/10 px-1.5 py-0.5 rounded backdrop-blur-sm shrink-0">
                    {{ weatherSourceLabel }}
                  </span>
                  <!-- 气象灾害预警固定槽位胶囊 (零布局抖动) -->
                  <button
                    ref="alertTrigger"
                    type="button"
                    class="weather-alert-pill shrink-0"
                    :class="{ 'has-alerts': activeAlerts.length > 0 }"
                    :style="primaryAlertMeta ? { color: primaryAlertMeta.accent, backgroundColor: primaryAlertMeta.bg, borderColor: primaryAlertMeta.border } : undefined"
                    :title="activeAlerts.length ? activeAlerts[0].headline : '查看气象预警状态'"
                    @click="openAlertDialog"
                  >
                    <ShieldAlert v-if="activeAlerts.length" :size="11" aria-hidden="true" />
                    <ShieldCheck v-else :size="11" aria-hidden="true" />
                    <span>{{ activeAlerts.length ? `${activeAlerts[0].eventName || '气象预警'}${activeAlerts.length > 1 ? ` (${activeAlerts.length})` : ''}` : '无预警' }}</span>
                  </button>
                  <!-- 重新获取最新天气按钮 -->
                  <button
                    type="button"
                    class="weather-refresh-button shrink-0"
                    :aria-busy="isLoadingWeather || isRefreshingWeather"
                    :aria-label="refreshButtonTitle"
                    @click="refreshWeather"
                    :title="refreshButtonTitle"
                  >
                    <span class="weather-refresh-icon" :class="{ 'is-spinning': isLoadingWeather || isRefreshingWeather }" aria-hidden="true"><Check v-if="refreshSucceeded && !isLoadingWeather && !isRefreshingWeather" class="weather-refresh-check" :size="10" :stroke-width="1.7"/><CircleX v-else-if="refreshFailed && !isLoadingWeather && !isRefreshingWeather" class="weather-refresh-error" :size="10" :stroke-width="1.7"/><RotateCcw v-else :size="10" :stroke-width="1.7" /></span>
                    <span>{{ isLoadingWeather || isRefreshingWeather ? '刷新中' : refreshSucceeded ? '完成' : refreshFailed ? '重试' : '刷新' }}</span>
                  </button>
                </div>

                <div class="weather-live-reading">
                  <div class="flex items-baseline select-none">
                    <span class="text-4xl xl:text-5xl font-black tracking-tighter drop-shadow-sm tabular-nums">{{ currentWeather.temp }}</span>
                    <span class="text-xl font-light opacity-90 ml-0.5">°C</span>
                  </div>
                  <p class="text-sm xl:text-base font-bold opacity-95 flex items-center gap-1.5 drop-shadow-sm select-none truncate">
                    {{ currentWeather.label }}
                    <span class="text-[11px] opacity-80 font-semibold">
                      (体感 {{ currentWeather.apparentTemp }}°C)
                    </span>
                  </p>
                </div>

                <p v-if="currentWeather.obsTime || currentWeather.dewPoint != null || currentWeather.cloudCover != null" class="weather-observed-at text-[10px] opacity-75 font-semibold tracking-wide truncate">
                  {{ [currentWeather.obsTime, currentWeather.dewPoint != null ? `露点 ${currentWeather.dewPoint}°` : '', currentWeather.cloudCover != null ? `云量 ${currentWeather.cloudCover}%` : ''].filter(Boolean).join(' · ') }}
                </p>
              </div>

              <!-- 右侧天气图标 -->
              <div class="weather-live-icon-shell flex items-center justify-center p-2.5 rounded-full bg-white/10 dark:bg-black/10 border border-white/15 shadow-inner relative transition-colors duration-300 shrink-0 select-none">
                <div class="absolute inset-0 rounded-full blur-md bg-white/20 dark:bg-white/5"></div>
                <component
                  :is="currentWeather.icon"
                  :size="52"
                  class="weather-live-main-icon relative z-10 drop-shadow-[0_4px_10px_rgba(255,255,255,0.35)] dark:drop-shadow-[0_4px_10px_rgba(0,0,0,0.3)]"
                  :class="currentWeather.iconColor"
                />
              </div>

            </div>
            <div v-if="isMobileWeather" class="weather-live-comparison">
              <WeatherTemperatureComparison :model="temperatureComparison" @retry="refreshTemperatureComparison" />
            </div>
          </div>
          <WeatherTemperatureComparison
            v-if="!isMobileWeather"
            class="weather-comparison-card weather-glass-panel weather-stage-card"
            sidebar
            :model="temperatureComparison"
            @retry="refreshTemperatureComparison"
          />
        </div>
        <WeatherAirQualityCard class="xl:col-span-4" :air-quality="weatherInsightsState.airQuality" :loading="weatherInsightsState.loading" />
        <WeatherMinutelyRainCard class="xl:col-span-4" :minutely="weatherInsightsState.minutely" :loading="weatherInsightsState.loading" />
      </div>

      <!-- 下部主工作区：左侧 24h+7天大图表 + 右侧紧凑 3×2 实况指标与出行生活指南 -->
      <div class="weather-workspace-row grid grid-cols-1 xl:grid-cols-12 gap-3 flex-1 min-h-0">
        <!-- 主图栏：24小时变化趋势图 + 未来7天天气 -->
        <div class="weather-charts-stack flex flex-col gap-3 min-h-0">
          <!-- 逐小时天气预报 (24h) -->
          <div class="weather-glass-panel weather-hourly-card weather-stage-card weather-stage-card--hourly card bg-white/30 dark:bg-slate-900/30 backdrop-blur-xl border border-white/30 dark:border-slate-800/30 shadow-[0_8px_32px_0_rgba(15,23,42,0.04)] transition-colors duration-300 shrink-0">
            <div class="weather-hourly-body card-body p-4 xl:p-3">
              <div class="weather-hourly-heading">
                <h3 id="weather-hourly-title" class="text-md font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 select-none">
                  <ChartNoAxesCombined class="text-slate-500" :size="16" aria-hidden="true" />
                  24小时变化趋势图
                </h3>
              </div>

              <WeatherHourlyTrend :weather="weatherData" :now="weatherClock" :fill-card="!isMobileWeather" />
            </div>
          </div>

          <!-- 未来 7 天气温走势折线图 -->
          <div class="weather-glass-panel weather-trend-card weather-stage-card weather-stage-card--trend card bg-white/30 dark:bg-slate-900/30 backdrop-blur-xl border border-white/30 dark:border-slate-800/30 shadow-[0_8px_32px_0_rgba(15,23,42,0.04)] transition-colors duration-300 xl:flex-1 xl:h-full xl:min-h-0 flex flex-col justify-between">
            <div class="weather-trend-body card-body p-4 xl:p-3 flex flex-col gap-2 xl:gap-1.5 xl:h-full">
              <h3 id="weather-trend-title" class="weather-section-title weather-trend-heading text-md font-bold text-slate-800 dark:text-slate-100">
                <span>未来 7 天天气</span>
                <small class="weather-forecast-origin">{{ dailyForecastSource }} · 点击日期看昼夜详情</small>
              </h3>

              <ul class="weather-daily-list" aria-labelledby="weather-trend-title">
                <li v-for="(day, dIdx) in forecastDays" :key="day.date">
                  <button type="button" class="weather-daily-row weather-daily-row-btn" @click="openDayDetails(dIdx)">
                    <div class="weather-daily-date"><strong>{{ day.week }}</strong><span>{{ day.date }}</span></div>
                    <div class="weather-daily-condition">
                      <component :is="day.icon" :size="20" aria-hidden="true" />
                      <div>
                        <span>{{ day.nightLabel && day.nightLabel !== day.label ? `${day.label}转${day.nightLabel}` : day.label }}</span>
                        <small v-if="day.precipSum > 0"><span>{{ day.precipSum }}mm</span><span>降水{{ day.precipProb }}%</span></small>
                        <small v-else-if="day.precipProb > 0">降水 {{ day.precipProb }}%</small>
                      </div>
                    </div>
                    <div class="weather-daily-range-wrap">
                      <span class="weather-daily-min" aria-label="最低温度">{{ day.tempMin }}°</span>
                      <div class="weather-temp-range-track" aria-hidden="true">
                        <div class="weather-temp-range-bar" :style="getDayTempBarStyle(day)"></div>
                        <div v-if="dIdx === 0 && currentTempDotStyle" class="weather-temp-range-dot" :style="currentTempDotStyle" title="当前实时温度"></div>
                      </div>
                      <strong class="weather-daily-max" aria-label="最高温度">{{ day.tempMax }}°</strong>
                    </div>
                  </button>
                </li>
              </ul>
              <div class="weather-trend-scroll w-full overflow-x-auto flex-1" tabindex="0" aria-labelledby="weather-trend-title">
                <div ref="chartContainerRef" class="weather-trend-track w-full min-w-[520px] xl:min-w-0 mx-auto grid grid-rows-[minmax(112px,1fr)_auto] xl:grid-rows-[minmax(118px,1fr)_auto] gap-1.5 xl:gap-1 h-full">
                  <div ref="trendPlotRef" class="weather-trend-plot relative min-h-[112px] xl:min-h-[118px] flex items-center pt-0">
                    <svg class="w-full h-[112px] xl:h-[118px] block" :viewBox="`0 0 ${containerWidth} ${trendPlotHeight}`" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
                      <defs>
                        <linearGradient id="maxGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.2"/>
                          <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.0"/>
                        </linearGradient>
                        <linearGradient id="minGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.12"/>
                          <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.0"/>
                        </linearGradient>
                      </defs>

                      <line
                        v-for="p in svgPoints.maxPoints"
                        :key="'grid-' + p.x"
                        :x1="p.x" y1="10" :x2="p.x" :y2="trendPlotHeight - 10"
                        stroke="rgba(226,232,240,0.4)" stroke-width="1.2" stroke-dasharray="4 4"
                      />

                      <path :d="svgPoints.maxFill" fill="url(#maxGrad)" />
                      <path :d="svgPoints.minFill" fill="url(#minGrad)" />

                      <path :d="svgPoints.maxPath" fill="none" stroke="#f59e0b" stroke-width="7" stroke-linecap="round" stroke-opacity="0.15" />
                      <path :d="svgPoints.minPath" fill="none" stroke="#3b82f6" stroke-width="7" stroke-linecap="round" stroke-opacity="0.15" />

                      <path :d="svgPoints.maxPath" fill="none" stroke="#f59e0b" stroke-width="3" stroke-linecap="round" class="weather-chart-line weather-chart-line--max" />
                      <path :d="svgPoints.minPath" fill="none" stroke="#3b82f6" stroke-width="3" stroke-linecap="round" class="weather-chart-line weather-chart-line--min" />

                      <g v-for="(p, i) in svgPoints.maxPoints" :key="'max-pt-' + i">
                        <circle :cx="p.x" :cy="p.y" r="8" fill="#f59e0b" fill-opacity="0.2" class="weather-chart-halo" />
                        <circle :cx="p.x" :cy="p.y" r="4.5" fill="#f59e0b" stroke="#ffffff" stroke-width="1.8" />
                        <circle :cx="p.x" :cy="p.y" r="1.2" fill="#ffffff" />
                        <text :x="p.x" :y="p.y - 12" text-anchor="middle" fill="#d97706" class="weather-chart-label select-none">
                          {{ p.temp }}°
                        </text>
                      </g>

                      <g v-for="(p, i) in svgPoints.minPoints" :key="'min-pt-' + i">
                        <circle :cx="p.x" :cy="p.y" r="8" fill="#3b82f6" fill-opacity="0.2" class="weather-chart-halo" />
                        <circle :cx="p.x" :cy="p.y" r="4.5" fill="#3b82f6" stroke="#ffffff" stroke-width="1.8" />
                        <circle :cx="p.x" :cy="p.y" r="1.2" fill="#ffffff" />
                        <text :x="p.x" :y="p.y + 18" text-anchor="middle" fill="#2563eb" class="weather-chart-label select-none">
                          {{ p.temp }}°
                        </text>
                      </g>
                    </svg>
                  </div>

                  <!-- 折线图对应的天数和昼夜天气状况头部（支持点击查看详细昼夜与月相） -->
                  <div class="weather-day-strip grid grid-cols-7 text-center gap-0 pt-1 border-t border-slate-100/50 bg-white/20 dark:bg-black/10 rounded-xl p-1 xl:py-0.5 xl:px-0 mt-1 xl:mt-0.5">
                    <button
                      v-for="(day, i) in forecastDays"
                      :key="i"
                      type="button"
                      class="weather-day-strip-btn flex flex-col items-center justify-between min-h-[72px] xl:min-h-0"
                      :title="`${day.week} (${day.date})：白天${day.label}，夜间${day.nightLabel}，点击查看详情`"
                      @click="openDayDetails(i)"
                    >
                      <span class="weather-day-week text-[11px] font-bold text-slate-800 dark:text-slate-200 select-none">
                        {{ day.week }}
                        <span class="text-[9px] font-normal text-slate-400 ml-0.5 xl:hidden">{{ day.date }}</span>
                      </span>

                      <div class="weather-day-chip mt-1 xl:mt-0.5 flex flex-col items-center gap-0.5 p-0.5 xl:py-0.5 xl:px-1 bg-white/30 dark:bg-slate-800/30 rounded-lg shadow-sm border border-slate-200/10 backdrop-blur-sm">
                        <div class="flex items-center gap-1">
                          <component :is="day.icon" :size="15" class="text-slate-500 dark:text-slate-400" />
                          <span class="weather-mini-label text-[10px] xl:text-[10.5px] text-slate-600 dark:text-slate-300 font-semibold select-none leading-none">{{ day.label }}</span>
                        </div>
                        <span v-if="day.nightLabel && day.nightLabel !== day.label" class="text-[9px] text-slate-400 dark:text-slate-400 leading-none truncate max-w-[68px]">
                          夜 {{ day.nightLabel }}
                        </span>
                      </div>

                      <div class="weather-day-details flex flex-col items-center gap-0.5 mt-1 xl:mt-0.5">
                        <div class="weather-day-badges flex items-center gap-1 xl:gap-0.5">
                          <span
                            v-if="day.uvIndex !== null && day.uvIndex !== undefined"
                            class="weather-metric-badge weather-uv-badge text-[9px] font-bold px-1.5 py-[1px] rounded shadow-sm leading-none"
                            :class="getUvBadgeClass(day.uvIndex)"
                            :title="`紫外线: ${day.uvIndex} (${day.uvLabel})`"
                          >
                            U{{ day.uvIndex }}
                          </span>
                          <span
                            v-if="day.precipProb > 10"
                            class="weather-metric-badge text-[9px] font-bold text-blue-500 bg-blue-50 dark:bg-blue-950/40 px-1 py-[1px] rounded leading-none"
                            :title="day.precipSum > 0 ? `预计降水量 ${day.precipSum}mm` : '最高降水概率'"
                          >
                            <span class="weather-precip-emoji" aria-hidden="true">💧</span>
                            <Droplets class="weather-precip-icon" :size="9" aria-hidden="true" />
                            {{ day.precipSum > 0 ? `${day.precipSum}mm` : `${day.precipProb}%` }}
                          </span>
                        </div>
                        <span v-if="day.windScale" class="weather-wind-scale text-[10px] text-slate-400 dark:text-slate-500 font-semibold leading-none" :title="day.windDir">
                          {{ day.windScale }}级
                        </span>
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

        </div>

        <div class="weather-telemetry-stack flex flex-col gap-3 min-h-0">
          <!-- 多维度气象指标看板 (紧凑 3×2) -->
          <div
            class="weather-glass-panel weather-stage-card weather-stage-card--metrics card bg-white/30 dark:bg-slate-900/30 backdrop-blur-xl border border-white/30 dark:border-slate-800/30 shadow-soft xl:shrink-0 flex flex-col justify-between text-slate-800 dark:text-slate-200"
          >
            <div class="weather-metrics-body relative z-10 p-3 flex flex-col min-h-0 w-full">
              <div class="weather-metrics-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 xl:grid-cols-3 gap-2 min-h-0 auto-rows-fr items-stretch">
            <!-- 相对湿度微卡 -->
            <div class="weather-metric-card bg-white/20 dark:bg-black/15 border border-white/20 dark:border-black/10 backdrop-blur-md rounded-2xl p-2.5 xl:p-2 flex flex-col justify-between min-h-44 xl:min-h-[140px] transition-colors duration-300">
              <div class="weather-metric-heading flex justify-between items-center text-xs opacity-75 font-bold w-full">
                <span>湿度</span>
                <Droplets :size="14" stroke-width="2.5" class="animate-pulse" />
              </div>
              
              <div class="weather-metric-content flex flex-col items-center justify-center flex-1 w-full my-0.5 xl:my-0">
                <svg class="weather-metric-droplet w-16 h-16 xl:w-12 xl:h-12" viewBox="0 0 100 80" xmlns="http://www.w3.org/2000/svg">
                  <defs>
                    <clipPath id="waterDropClip">
                      <path d="M 50 10 C 18 45 18 72 50 72 C 82 72 82 45 50 10 Z" />
                    </clipPath>
                    <linearGradient id="waterGrad" x1="0" y1="1" x2="0" y2="0">
                      <stop offset="0%" stop-color="#2563eb" />
                      <stop offset="100%" stop-color="#60a5fa" />
                    </linearGradient>
                  </defs>
                  <path d="M 50 10 C 18 45 18 72 50 72 C 82 72 82 45 50 10 Z" fill="currentColor" opacity="0.1" stroke="currentColor" stroke-width="1.5" />
                  <g clip-path="url(#waterDropClip)">
                    <rect x="5" :y="72 - (currentWeather.humidity / 100) * 62" width="90" :height="(currentWeather.humidity / 100) * 62" fill="url(#waterGrad)" class="transition-all duration-1000 ease-out" />
                  </g>
                  <text x="50" y="52" text-anchor="middle" fill="currentColor" class="text-sm font-black select-none" opacity="0.9">
                    {{ currentWeather.humidity }}%
                  </text>
                </svg>
                <div class="text-xs font-bold mt-0.5 xl:mt-0 text-center">
                  <span v-if="!isMobileWeather" class="weather-metric-value block">{{ currentWeather.humidity }}%</span>
                  {{ humidityStatus.text }}
                </div>
              </div>

              <div class="weather-metric-footer flex justify-between items-center text-[10px] xl:text-[9px] font-bold opacity-60 w-full">
                <span>{{ currentWeather.dewPoint != null ? `露点: ${currentWeather.dewPoint}°` : `当前: ${currentWeather.humidity}%` }}</span>
                <span>适宜: 30-60%</span>
              </div>
            </div>

            <!-- 风速风力微卡 -->
            <div class="weather-metric-card bg-white/20 dark:bg-black/15 border border-white/20 dark:border-black/10 backdrop-blur-md rounded-2xl p-2.5 xl:p-2 flex flex-col justify-between min-h-44 xl:min-h-[140px] transition-colors duration-300">
              <div class="weather-metric-heading flex justify-between items-center text-xs opacity-75 font-bold w-full">
                <span>风速风力</span>
                <Wind :size="14" stroke-width="2.5" />
              </div>
              
              <div class="weather-metric-content flex flex-col items-center justify-center flex-1 w-full my-0.5 xl:my-0 relative">
                <svg class="absolute inset-0 w-full h-full" viewBox="0 0 100 80" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
                  <path d="M 5 25 Q 50 10, 95 25" fill="none" stroke="currentColor" opacity="0.25" stroke-width="2" class="animate-wind-flow" stroke-linecap="round" />
                  <path d="M 5 55 Q 50 70, 95 55" fill="none" stroke="currentColor" opacity="0.25" stroke-width="2" class="animate-wind-flow" stroke-linecap="round" />
                </svg>
                <div class="p-2 xl:p-1.5 bg-white/20 backdrop-blur-md rounded-full border border-white/10 shadow-sm text-current z-10">
                  <Wind class="animate-wind-spin" :style="{ '--wind-spin-speed': windStatus.spinSpeed }" :size="26" stroke-width="2.2" />
                </div>
                <div class="text-xs font-bold mt-0.5 xl:mt-0 z-10 text-center">
                  <span class="weather-metric-value">{{ windStatus.text }}</span>
                </div>
              </div>

              <div class="weather-metric-footer flex flex-col items-center text-[10px] xl:text-[9px] font-bold opacity-60 w-full gap-0 text-center leading-tight">
                <span>{{ currentWeather.windDir || '微风' }}{{ currentWeather.windDeg != null ? ` (${currentWeather.windDeg}°)` : '' }}</span>
                <span>{{ currentWeather.windScale || windStatus.level }}级 ({{ currentWeather.windSpeed.toFixed(0) }}km/h)</span>
              </div>
            </div>

            <!-- 大气气压微卡 -->
            <div class="weather-metric-card bg-white/20 dark:bg-black/15 border border-white/20 dark:border-black/10 backdrop-blur-md rounded-2xl p-2.5 xl:p-2 flex flex-col justify-between min-h-44 xl:min-h-[140px] transition-colors duration-300">
              <div class="weather-metric-heading flex justify-between items-center text-xs opacity-75 font-bold w-full">
                <span>大气气压</span>
                <Compass :size="14" stroke-width="2.5" />
              </div>
              
              <div class="weather-metric-content flex flex-col items-center justify-center flex-1 w-full my-0.5 xl:my-0">
                <svg class="weather-metric-gauge w-20 h-13 xl:w-16 xl:h-11" viewBox="0 0 100 70" xmlns="http://www.w3.org/2000/svg">
                  <defs>
                    <linearGradient id="pressGrad" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stop-color="#38bdf8"/>
                      <stop offset="50%" stop-color="#34d399"/>
                      <stop offset="100%" stop-color="#fbbf24"/>
                    </linearGradient>
                  </defs>
                  <path d="M 14 60 A 36 36 0 0 1 86 60" fill="none" stroke="currentColor" opacity="0.15" stroke-width="5" stroke-linecap="round" />
                  <path d="M 14 60 A 36 36 0 0 1 86 60" fill="none" stroke="url(#pressGrad)" stroke-width="4.5" stroke-linecap="round" />
                  
                  <circle cx="14" cy="60" r="2.5" fill="#38bdf8" />
                  <circle cx="86" cy="60" r="2.5" fill="#fbbf24" />

                  <g :style="{ transform: `rotate(${pressureStatus.degree}deg)`, transformOrigin: '50px 60px' }" class="transition-transform duration-1000 ease-out">
                    <line x1="50" y1="60" x2="50" y2="22" stroke="#3b82f6" stroke-width="3.2" stroke-linecap="round" />
                    <circle cx="50" cy="60" r="4.5" fill="#3b82f6" />
                  </g>
                  <circle cx="50" cy="60" r="1.8" fill="#ffffff" />
                </svg>
                <div class="text-center flex flex-col items-center leading-none mt-0.5 xl:mt-0">
                  <span class="weather-metric-value text-xs font-black">{{ currentWeather.pressure }} <span class="weather-metric-unit">hPa</span></span>
                  <span class="text-[10px] xl:text-[9px] font-bold opacity-75 mt-0.5">{{ pressureStatus.text }}</span>
                </div>
              </div>

              <div class="weather-metric-footer flex justify-between items-center text-[10px] xl:text-[9px] font-bold opacity-60 w-full">
                <span>当前: {{ currentWeather.pressure }}</span>
                <span>标准: 1013</span>
              </div>
            </div>

            <!-- 日光与月相微卡 -->
            <div class="weather-metric-card bg-white/20 dark:bg-black/15 border border-white/20 dark:border-black/10 backdrop-blur-md rounded-2xl p-2.5 xl:p-2 flex flex-col justify-between min-h-44 xl:min-h-[140px] transition-colors duration-300">
              <div class="weather-metric-heading flex justify-between items-center text-xs opacity-75 font-bold w-full">
                <span>日光与月相</span>
                <span v-if="forecastDays[0]?.moonPhase" class="text-[9px] px-1.5 py-0.5 rounded bg-white/30 dark:bg-black/20 font-semibold">{{ forecastDays[0].moonPhase }}</span>
                <Sunrise v-else :size="14" stroke-width="2.5" />
              </div>
              
              <div class="weather-metric-content flex flex-col items-center justify-center flex-1 w-full my-0.5 xl:my-0">
                <svg class="weather-metric-sun-path w-full h-12 xl:h-10 px-1" viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">
                  <defs>
                    <linearGradient id="rainbowGrad" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stop-color="#f97316"/>
                      <stop offset="50%" stop-color="#ef4444"/>
                      <stop offset="100%" stop-color="#8b5cf6"/>
                    </linearGradient>
                  </defs>
                  <line x1="15" y1="60" x2="185" y2="60" stroke="currentColor" opacity="0.2" stroke-width="1.2" stroke-dasharray="3 3" />
                  <path d="M 25 85 Q 38 72 50 60" fill="none" stroke="currentColor" opacity="0.15" stroke-width="2.5" stroke-linecap="round" />
                  <path d="M 150 60 Q 162 72 175 85" fill="none" stroke="currentColor" opacity="0.15" stroke-width="2.5" stroke-linecap="round" />
                  <path d="M 50 60 Q 100 -20 150 60" fill="none" stroke="url(#rainbowGrad)" stroke-width="2.8" stroke-dasharray="4 2" stroke-linecap="round" />
                  <circle cx="50" cy="60" r="3" fill="#ffffff" stroke="currentColor" opacity="0.5" stroke-width="1.5" />
                  <circle cx="150" cy="60" r="3" fill="#ffffff" stroke="currentColor" opacity="0.5" stroke-width="1.5" />
                  <g v-if="sunPosition.isDaylight">
                    <circle :cx="sunPosition.x" :cy="sunPosition.y" r="9" fill="#f59e0b" fill-opacity="0.25" class="animate-ping-slow" />
                    <circle :cx="sunPosition.x" :cy="sunPosition.y" r="7" fill="#f59e0b" fill-opacity="0.3" />
                    <circle :cx="sunPosition.x" :cy="sunPosition.y" r="4.5" fill="#ffffff" stroke="#f59e0b" stroke-width="1.5" />
                  </g>
                  <path v-else d="M 96 32 A 6 6 0 1 0 104 40 A 4.5 4.5 0 1 1 96 32 Z" fill="#3b82f6" opacity="0.7" class="animate-pulse-slow" />
                </svg>
                <div class="text-xs font-bold mt-0.5 xl:mt-0 text-center">
                  <span class="weather-metric-value weather-metric-duration">{{ daylightDuration }}</span>
                </div>
              </div>

              <div class="weather-metric-footer flex justify-between items-center text-[10px] xl:text-[9px] font-bold opacity-60 w-full">
                <span>升: {{ forecastDays[0]?.sunrise || '--:--' }}</span>
                <span>落: {{ forecastDays[0]?.sunset || '--:--' }}</span>
              </div>
            </div>

            <!-- 能见度微卡 -->
            <div class="weather-metric-card bg-white/20 dark:bg-black/15 border border-white/20 dark:border-black/10 backdrop-blur-md rounded-2xl p-2.5 xl:p-2 flex flex-col justify-between min-h-44 xl:min-h-[140px] transition-colors duration-300">
              <div class="weather-metric-heading flex justify-between items-center text-xs opacity-75 font-bold w-full">
                <span>能见度</span>
                <Eye :size="14" stroke-width="2.5" />
              </div>
              
              <div class="weather-metric-content flex flex-col items-center justify-center flex-1 w-full my-0.5 xl:my-0">
                <div class="p-2 xl:p-1.5 bg-white/25 backdrop-blur-md rounded-full border border-white/10 shadow-sm text-current">
                  <Eye :size="26" stroke-width="2.2" />
                </div>
                <div class="text-xs font-bold mt-1 xl:mt-0.5 text-center">
                  <span class="weather-metric-value">{{ currentWeather.visibility }} <span class="weather-metric-unit">km</span></span>
                </div>
              </div>

              <div class="weather-metric-footer flex justify-between items-center text-[10px] xl:text-[9px] font-bold opacity-60 w-full">
                <span>当前: {{ currentWeather.visibility }} km</span>
                <span>状态: {{ currentWeather.visibility >= 10 ? '清晰' : '有雾' }}</span>
              </div>
            </div>

            <!-- 降水量与云量微卡 -->
            <div class="weather-metric-card bg-white/20 dark:bg-black/15 border border-white/20 dark:border-black/10 backdrop-blur-md rounded-2xl p-2.5 xl:p-2 flex flex-col justify-between min-h-44 xl:min-h-[140px] transition-colors duration-300">
              <div class="weather-metric-heading flex justify-between items-center text-xs opacity-75 font-bold w-full">
                <span>降水与云量</span>
                <Droplets :size="14" stroke-width="2.5" />
              </div>
              
              <div class="weather-metric-content flex flex-col items-center justify-center flex-1 w-full my-0.5 xl:my-0">
                <div class="p-2 xl:p-1.5 bg-white/25 backdrop-blur-md rounded-full border border-white/10 shadow-sm text-current">
                  <Droplets :size="26" stroke-width="2.2" />
                </div>
                <div class="text-xs font-bold mt-1 xl:mt-0.5 text-center">
                  <span class="weather-metric-value">{{ currentWeather.precipitation }} <span class="weather-metric-unit">mm</span></span>
                </div>
              </div>

              <div class="weather-metric-footer flex justify-between items-center text-[10px] xl:text-[9px] font-bold opacity-60 w-full">
                <span>{{ currentWeather.precipitation > 0 ? `近1h: ${currentWeather.precipitation}mm` : '近1h无降水' }}</span>
                <span>{{ currentWeather.cloudCover != null ? `云量: ${currentWeather.cloudCover}%` : '实时观测' }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

        <!-- 出行与生活指南 + 和风生活指数 -->
        <div class="weather-glass-panel weather-life-card weather-stage-card weather-stage-card--life card bg-white/30 dark:bg-slate-900/30 backdrop-blur-xl border border-white/30 dark:border-slate-800/30 shadow-[0_8px_32px_0_rgba(15,23,42,0.04)] transition-colors duration-300 xl:flex-1 xl:min-h-0 flex flex-col">
          <div class="weather-life-body card-body p-4 xl:p-3 space-y-2.5 flex flex-col justify-start xl:h-full">
            <WeatherLifeGuide :weather="weatherData" :now="weatherClock" :insights="weatherInsightsState" />
            <WeatherLifeIndicesGrid :indices="weatherInsightsState.indices" :loading="weatherInsightsState.loading" />
          </div>
        </div>
      </div>
      </div>

      <Teleport to="body">
        <dialog ref="alertDialog" class="weather-insight-dialog" aria-labelledby="weather-alert-dialog-title" @click.self="closeAlertDialog" @close="alertTrigger?.focus({ preventScroll: true })">
          <header class="insight-dialog-header">
            <div>
              <h2 id="weather-alert-dialog-title">气象灾害预警</h2>
              <p>{{ activeAlerts.length ? `当前共有 ${activeAlerts.length} 条生效预警` : '实时预警监测状态' }}</p>
            </div>
            <button type="button" class="insight-dialog-close" aria-label="关闭气象预警详情" @click="closeAlertDialog">×</button>
          </header>
          <div v-if="activeAlerts.length" class="alert-dialog-list">
            <article v-for="(alert, idx) in activeAlerts" :key="alert.id || idx" class="alert-dialog-card">
              <div class="alert-dialog-top">
                <span class="alert-dialog-badge" :style="{ color: alertSeverityMeta(alert).accent, backgroundColor: alertSeverityMeta(alert).bg }">
                  {{ alert.eventName || alertSeverityMeta(alert).levelLabel }}
                </span>
                <small>{{ alert.senderName }}</small>
              </div>
              <h3>{{ alert.headline }}</h3>
              <p v-if="alert.effectiveTime || alert.expireTime" class="alert-dialog-time">
                生效时间：{{ [alert.effectiveTime, alert.expireTime].filter(Boolean).map(t => t.replace('T', ' ').slice(0, 16)).join(' 至 ') }}
              </p>
              <p v-if="alert.description" class="alert-dialog-desc">{{ alert.description }}</p>
              <div v-if="alert.instruction" class="alert-dialog-guide">
                <strong>防御指南：</strong>{{ alert.instruction }}
              </div>
            </article>
          </div>
          <div v-else class="alert-dialog-empty">
            <ShieldCheck :size="28" aria-hidden="true" />
            <p>当前所在地区暂无生效中的气象灾害预警。</p>
          </div>
        </dialog>

        <dialog ref="dayDialog" class="weather-insight-dialog" aria-labelledby="weather-day-dialog-title" @click.self="closeDayDetails">
          <header class="insight-dialog-header">
            <div>
              <h2 id="weather-day-dialog-title">{{ selectedForecastDay ? `${selectedForecastDay.week}（${selectedForecastDay.date}）气象详情` : '单日气象详情' }}</h2>
              <p v-if="selectedForecastDay">{{ selectedForecastDay.tempMin }}°C ～ {{ selectedForecastDay.tempMax }}°C</p>
            </div>
            <button type="button" class="insight-dialog-close" aria-label="关闭单日气象详情" @click="closeDayDetails">×</button>
          </header>
          <div v-if="selectedForecastDay" class="day-dialog-body">
            <div class="day-dialog-split">
              <div class="day-dialog-phase">
                <span>白天</span>
                <div class="day-dialog-phase-main">
                  <component :is="selectedForecastDay.icon" :size="22" aria-hidden="true" />
                  <strong>{{ selectedForecastDay.label }}</strong>
                </div>
                <small>{{ [selectedForecastDay.windDir, selectedForecastDay.windScale ? `${selectedForecastDay.windScale}级` : ''].filter(Boolean).join(' ') || '风力平稳' }}</small>
              </div>
              <div class="day-dialog-phase">
                <span>夜间</span>
                <div class="day-dialog-phase-main">
                  <component :is="selectedForecastDay.nightIcon" :size="22" aria-hidden="true" />
                  <strong>{{ selectedForecastDay.nightLabel }}</strong>
                </div>
                <small>{{ [selectedForecastDay.windDirNight, selectedForecastDay.windScaleNight ? `${selectedForecastDay.windScaleNight}级` : ''].filter(Boolean).join(' ') || '风力平稳' }}</small>
              </div>
            </div>
            <div class="day-dialog-metrics">
              <div class="day-dialog-metric"><span>日出 / 日落</span><strong>{{ selectedForecastDay.sunrise }} / {{ selectedForecastDay.sunset }}</strong></div>
              <div class="day-dialog-metric"><span>月相</span><strong>{{ selectedForecastDay.moonPhase || '—' }}</strong></div>
              <div v-if="selectedForecastDay.moonrise || selectedForecastDay.moonset" class="day-dialog-metric"><span>月升 / 月落</span><strong>{{ selectedForecastDay.moonrise || '--:--' }} / {{ selectedForecastDay.moonset || '--:--' }}</strong></div>
              <div class="day-dialog-metric"><span>紫外线指数</span><strong>{{ selectedForecastDay.uvIndex != null ? `${selectedForecastDay.uvIndex} (${selectedForecastDay.uvLabel})` : '—' }}</strong></div>
              <div class="day-dialog-metric"><span>日降水量</span><strong>{{ selectedForecastDay.precipSum != null ? `${selectedForecastDay.precipSum} mm` : '—' }}</strong></div>
              <div class="day-dialog-metric"><span>相对湿度</span><strong>{{ selectedForecastDay.humidity != null ? `${selectedForecastDay.humidity}%` : '—' }}</strong></div>
              <div class="day-dialog-metric"><span>大气气压</span><strong>{{ selectedForecastDay.pressure != null ? `${selectedForecastDay.pressure} hPa` : '—' }}</strong></div>
              <div class="day-dialog-metric"><span>能见度</span><strong>{{ selectedForecastDay.visibility != null ? `${selectedForecastDay.visibility} km` : '—' }}</strong></div>
            </div>
          </div>
        </dialog>

        <dialog ref="locationDetailsDialog" class="weather-location-dialog" aria-labelledby="weather-location-title" @close="!disposed && locationButton?.focus({ preventScroll: true })">
          <header>
            <h2 id="weather-location-title">定位帮助</h2>
            <button type="button" autofocus aria-label="关闭定位帮助" @click="closeLocationDetails">×</button>
          </header>
          <p>{{ locationMessage }}</p>
          <details v-if="locationDiagnostics" class="weather-location-diagnostics">
            <summary>定位诊断</summary>
            <p>仅在本页显示，不会自动上传。</p>
            <button type="button" @click="copyLocationDiagnostics">复制诊断信息</button>
            <span role="status">{{ locationCopyMessage }}</span>
            <textarea readonly aria-label="定位诊断信息" :value="locationDiagnostics" rows="7"></textarea>
          </details>
          <footer>
            <button type="button" @click="closeLocationDetails">关闭</button>
            <button type="button" class="weather-location-retry" @click="detectLocation">重新定位</button>
          </footer>
        </dialog>

      <!-- 手动输入坐标弹窗：与导航分离，避免滚动与层级遮挡。 -->
      <div v-if="showCoordsModal" class="weather-coords-modal fixed inset-0 flex items-center justify-center z-[100] p-4 animate-fade-in" :style="coordsViewportStyle">
        <!-- 遮罩背景 -->
        <div class="weather-coords-backdrop absolute inset-0 bg-slate-900/40 backdrop-blur-sm" aria-hidden="true" @click="showCoordsModal = false"></div>

        <!-- 弹窗主体 -->
        <div
          class="weather-coords-dialog relative bg-white/90 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/50 dark:border-slate-800/50 rounded-3xl p-6 shadow-2xl w-full max-w-sm transform transition-all duration-300 scale-100 flex flex-col space-y-4 text-slate-800 dark:text-slate-100"
          role="dialog"
          aria-modal="true"
          aria-labelledby="weather-coords-title"
        >

          <div class="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800">
            <h3 id="weather-coords-title" class="font-bold text-base flex items-center gap-2 text-slate-800 dark:text-slate-100">
              <Compass class="text-primary animate-spin-slow" :size="18" />
              手动输入坐标获取天气
            </h3>
            <button type="button" class="weather-coords-close btn btn-sm btn-circle btn-ghost" aria-label="关闭坐标输入弹窗" @click="showCoordsModal = false">×</button>
          </div>

          <div class="weather-coords-fields space-y-4 text-left">
            <!-- 纬度 -->
            <div class="form-control w-full">
              <label class="label py-1" for="weather-coordinate-latitude">
                <span class="label-text font-bold text-xs text-slate-500">纬度 (Latitude) *</span>
              </label>
              <input 
                id="weather-coordinate-latitude"
                v-model="inputLat" 
                type="number" 
                inputmode="decimal"
                step="any" 
                placeholder="例如: 36.67 (北纬为正，南纬为负)" 
                class="input input-bordered input-sm input-primary w-full text-sm font-semibold rounded-xl"
              />
            </div>

            <!-- 经度 -->
            <div class="form-control w-full">
              <label class="label py-1" for="weather-coordinate-longitude">
                <span class="label-text font-bold text-xs text-slate-500">经度 (Longitude) *</span>
              </label>
              <input 
                id="weather-coordinate-longitude"
                v-model="inputLon" 
                type="number" 
                inputmode="decimal"
                step="any" 
                placeholder="例如: 117.00 (东经为正，西经为负)" 
                class="input input-bordered input-sm input-primary w-full text-sm font-semibold rounded-xl"
              />
            </div>

            <div class="form-control w-full">
              <label class="label py-1" for="weather-coordinate-system"><span class="label-text font-bold text-xs text-slate-500">坐标来源</span></label>
              <select id="weather-coordinate-system" v-model="inputCoordinateSystem" class="select select-bordered select-sm select-primary w-full text-sm rounded-xl">
                <option value="gcj02">高德／腾讯地图（GCJ-02）</option>
                <option value="wgs84">GPS／浏览器定位（WGS84）</option>
              </select>
            </div>

            <!-- 自定义地名 -->
            <div class="form-control w-full">
              <label class="label py-1" for="weather-coordinate-name">
                <span class="label-text font-bold text-xs text-slate-500">地名备注 (可选)</span>
              </label>
              <input 
                id="weather-coordinate-name"
                v-model="inputLocName" 
                type="text" 
                placeholder="例如: 山东济南 (留空将联网自动反查)" 
                class="input input-bordered input-sm input-primary w-full text-sm font-semibold rounded-xl"
              />
            </div>
          </div>

          <div class="weather-coords-actions flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" class="btn btn-sm btn-ghost rounded-full" @click="showCoordsModal = false">
              取消
            </button>
            <button type="button" class="btn btn-sm btn-primary rounded-full px-6 shadow-md shadow-primary/20" @click="submitCoords">
              确认获取
            </button>
          </div>
        </div>
      </div>
      </Teleport>

    </div>
  </div>
</div>
</template>

<style scoped>
@keyframes wind-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.animate-wind-spin {
  animation: wind-spin var(--wind-spin-speed, 3s) linear infinite;
}
@keyframes wind-flow {
  0% { stroke-dashoffset: 20; }
  100% { stroke-dashoffset: -20; }
}
.animate-wind-flow {
  stroke-dasharray: 6 6;
  animation: wind-flow 2.5s linear infinite;
}
.weather-view {
  isolation: isolate;
  scrollbar-width: thin;
  background-attachment: fixed;
}
.weather-hourly-heading {
  position: relative;
  display: flex;
  align-items: center;
}
@media (min-width: 821px) {
  .weather-hourly-heading { --hourly-divider: rgb(100 116 139 / .18); }
  .weather-hourly-heading::after { content: ""; position: absolute; left: 0; right: 0; bottom: -4px; height: 1px; background: var(--hourly-divider); pointer-events: none; }
  :global(html.dark .weather-hourly-heading),
  .weather-local-night .weather-hourly-heading { --hourly-divider: rgb(148 163 184 / .22); }
}
.weather-conditions-stack { display: contents; }
.weather-live-comparison { display: none; }
.weather-source-label, .weather-refresh-button { font-size: 9px; font-weight: 900; color: inherit; opacity: .75; }
.weather-refresh-button { position: relative; display: inline-flex; flex: 0 0 64px; width: 64px; height: 24px; min-height: 24px; align-items: center; justify-content: center; gap: 4px; padding: 0 6px; border: 0; border-radius: 8px; background: transparent; box-shadow: none; line-height: 16px; white-space: nowrap; cursor: pointer; transition: background-color 160ms ease; }
.weather-refresh-button svg { flex-shrink: 0; }
.weather-refresh-icon { display: inline-flex; align-items: center; justify-content: center; width: 10px; height: 10px; flex-shrink: 0; transform-origin: center; }
.weather-refresh-icon.is-spinning { animation: weather-refresh-spin 700ms linear infinite; }
@keyframes weather-refresh-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .weather-refresh-icon.is-spinning { animation: none; } }
.weather-refresh-button:hover:not(:disabled) { background: rgb(255 255 255 / .14); }
.weather-refresh-button:disabled { background: transparent; box-shadow: none; opacity: .75; cursor: default; }
.weather-refresh-button:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; }
.weather-city-toggle { display: none; }
.weather-location-copy, .weather-location-summary { min-width: 0; }
.weather-place-name, .weather-resolved-address { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.weather-place-name { max-width: 100%; }
.weather-address-source { flex-shrink: 0; font-size: 10px; white-space: nowrap; }
.weather-location-detail { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 8px; margin-top: 2px; color: #64748b; font-size: 10px; line-height: 15px; }
.weather-location-accuracy { white-space: nowrap; }
.weather-trend-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.weather-forecast-origin { font-size: 10px; line-height: 1.4; font-weight: 500; color: #64748b; text-align: right; }
:global(html.dark .weather-location-detail), :global(.weather-local-night .weather-location-detail),
:global(html.dark .weather-forecast-origin), :global(.weather-local-night .weather-forecast-origin) { color: #b4c4d8; }
@media (min-width: 821px) {
  .weather-location-detail { flex-wrap: nowrap; }
  .weather-location-coords, .weather-location-accuracy { flex-shrink: 0; white-space: nowrap; }
  /* 桌面天空背景随当地昼夜变化，地址文字也需跟随实际背景。 */
  .weather-view:not(.weather-local-night) .weather-city-title { color: #1e293b !important; }
  .weather-view:not(.weather-local-night) :is(.weather-location-detail, .weather-quick-cities-label) { color: #475569; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (max-width: 960px) and (max-height: 500px) and (orientation: landscape) {
  .weather-city-name-static { display: none; }
  .weather-city-toggle { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; min-width: 44px; max-width: 100%; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .weather-city-toggle:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; border-radius: 6px; }
  .weather-city-name-text {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    min-width: 0;
    overflow: hidden;
    overflow-wrap: anywhere;
    font-size: 18px;
    line-height: 1.2;
  }
  .weather-city-toggle svg { flex-shrink: 0; }
  .weather-hourly-heading::after { display: none; }
  .weather-live-comparison { display: block; margin-inline: 14px; padding: 10px 0 12px; border-top: 1px solid rgb(148 163 184 / .2); }
  .weather-live-content { flex: 0 0 auto; height: auto !important; }
  .weather-location-detail { flex-wrap: nowrap; min-height: 16px; font-size: 11px; line-height: 16px; }
  .weather-location-accuracy { flex-shrink: 0; font-size: 10px; }
  .weather-address-source { flex-shrink: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
}
.weather-ambient-light {
  opacity: 0.68;
  mix-blend-mode: soft-light;
  will-change: transform, opacity;
}
.weather-sky-sheen {
  pointer-events: none;
  opacity: 0;
  transform-origin: 50% 0%;
  will-change: transform, opacity;
}
.weather-view::before {
  position: absolute;
  z-index: 0;
  inset: 0;
  pointer-events: none;
  content: "";
  opacity: 0.82;
  transition: background 1000ms ease, opacity 1000ms ease;
}
.weather-view::after {
  position: absolute;
  z-index: 0;
  inset: 0;
  pointer-events: none;
  content: "";
  opacity: 0.58;
  background:
    radial-gradient(ellipse at 32% 0%, rgba(255, 255, 255, 0.34), transparent 42%),
    radial-gradient(ellipse at 74% 74%, rgba(14, 165, 233, 0.12), transparent 38%),
    linear-gradient(90deg, rgba(255, 255, 255, 0.14), transparent 26%, rgba(255, 255, 255, 0.10));
}
.weather-mood-default::before {
  background:
    radial-gradient(circle at 18% 24%, rgba(14, 165, 233, 0.16), transparent 34%),
    radial-gradient(circle at 82% 12%, rgba(99, 102, 241, 0.12), transparent 36%);
}
.weather-mood-sunny::before {
  background:
    radial-gradient(circle at 14% 14%, rgba(251, 191, 36, 0.46), transparent 28%),
    radial-gradient(circle at 78% 12%, rgba(56, 189, 248, 0.24), transparent 34%),
    linear-gradient(115deg, rgba(251, 191, 36, 0.16), transparent 42%);
}
.weather-mood-sunny::after {
  opacity: 0.72;
  background:
    linear-gradient(112deg, rgba(255, 255, 255, 0.48), transparent 24%, rgba(255, 255, 255, 0.14) 52%, transparent 72%),
    radial-gradient(ellipse at 78% 12%, rgba(253, 230, 138, 0.30), transparent 36%),
    radial-gradient(ellipse at 22% 82%, rgba(125, 211, 252, 0.20), transparent 38%);
  animation: weather-sky-shift 16s ease-in-out infinite;
}
.weather-mood-sunny .weather-sky-sheen {
  opacity: 0.70;
  background: linear-gradient(118deg, transparent 0 16%, rgba(255, 255, 255, 0.42) 34%, transparent 54% 100%);
  animation: weather-sky-shift 18s ease-in-out infinite reverse;
}
.weather-mood-cloudy::before {
  background:
    radial-gradient(ellipse at 18% 22%, rgba(148, 163, 184, 0.36), transparent 34%),
    radial-gradient(ellipse at 58% 12%, rgba(226, 232, 240, 0.62), transparent 30%),
    radial-gradient(ellipse at 86% 24%, rgba(96, 165, 250, 0.22), transparent 36%);
}
.weather-mood-cloudy::after {
  opacity: 0.68;
  background:
    radial-gradient(ellipse at 18% 18%, rgba(255, 255, 255, 0.46), transparent 30%),
    radial-gradient(ellipse at 72% 8%, rgba(226, 232, 240, 0.66), transparent 32%),
    linear-gradient(120deg, rgba(255, 255, 255, 0.18), transparent 42%, rgba(148, 163, 184, 0.12));
  animation: weather-cloud-drift 20s ease-in-out infinite;
}
.weather-mood-cloudy .weather-sky-sheen {
  opacity: 0.52;
  background: linear-gradient(108deg, transparent 0 20%, rgba(255, 255, 255, 0.32) 38%, transparent 58% 100%);
  animation: weather-cloud-drift 22s ease-in-out infinite reverse;
}
.weather-mood-rain::before {
  opacity: 0.62;
  background:
    repeating-linear-gradient(112deg, rgba(30, 64, 175, 0.14) 0 1px, transparent 1px 26px),
    repeating-linear-gradient(112deg, rgba(255, 255, 255, 0.16) 0 1px, transparent 1px 46px),
    radial-gradient(ellipse at 20% 20%, rgba(37, 99, 235, 0.26), transparent 38%),
    radial-gradient(ellipse at 86% 18%, rgba(125, 211, 252, 0.18), transparent 36%),
    linear-gradient(135deg, rgba(15, 23, 42, 0.08), transparent 48%, rgba(37, 99, 235, 0.12));
  background-size: 30px 30px, 56px 56px, auto, auto, auto;
  animation: weather-rain-drift 24s linear infinite;
}
.weather-mood-rain::after {
  opacity: 0.78;
  background:
    radial-gradient(ellipse at 18% 8%, rgba(255, 255, 255, 0.42), transparent 32%),
    radial-gradient(ellipse at 92% 16%, rgba(191, 219, 254, 0.30), transparent 36%),
    radial-gradient(ellipse at 38% 86%, rgba(255, 255, 255, 0.24), transparent 40%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.12), rgba(148, 163, 184, 0.08));
  animation: weather-rain-sheen 18s ease-in-out infinite;
}
.weather-mood-rain .weather-sky-sheen {
  opacity: 0.22;
  background: linear-gradient(112deg, transparent 0 28%, rgba(255, 255, 255, 0.24) 46%, transparent 64% 100%);
  animation: weather-rain-sheen 20s ease-in-out infinite reverse;
}
.weather-mood-snow::before {
  background:
    radial-gradient(circle at 12% 20%, rgba(255, 255, 255, 0.68) 0 2px, transparent 3px),
    radial-gradient(circle at 46% 14%, rgba(125, 211, 252, 0.24) 0 2px, transparent 3px),
    radial-gradient(circle at 84% 22%, rgba(255, 255, 255, 0.72) 0 2px, transparent 3px),
    linear-gradient(135deg, rgba(186, 230, 253, 0.22), transparent 44%);
  background-size: 140px 120px, 180px 150px, 220px 160px, auto;
}
.weather-mood-thunder::before {
  opacity: 0.9;
  background:
    linear-gradient(118deg, transparent 0 46%, rgba(250, 204, 21, 0.26) 47%, transparent 49%),
    radial-gradient(circle at 16% 22%, rgba(126, 34, 206, 0.36), transparent 36%),
    radial-gradient(circle at 82% 16%, rgba(20, 184, 166, 0.22), transparent 38%),
    linear-gradient(135deg, rgba(30, 41, 59, 0.12), transparent 52%);
}
.weather-mood-night::before {
  opacity: 0.88;
  background:
    radial-gradient(circle at 16% 18%, rgba(30, 41, 59, 0.30), transparent 38%),
    radial-gradient(circle at 82% 12%, rgba(79, 70, 229, 0.26), transparent 40%),
    radial-gradient(circle at 62% 22%, rgba(255, 255, 255, 0.18) 0 1px, transparent 2px);
  background-size: auto, auto, 120px 90px;
}
.weather-view::-webkit-scrollbar {
  width: 5px;
}
.weather-view::-webkit-scrollbar-thumb {
  background-color: #cbd5e1;
  border-radius: 4px;
}
.weather-readable-scrim {
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.24), rgba(255, 255, 255, 0.08) 42%, rgba(255, 255, 255, 0.28)),
    radial-gradient(circle at 50% 10%, rgba(255, 255, 255, 0.12), transparent 38%);
}
.weather-mood-rain .weather-readable-scrim {
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.28), rgba(255, 255, 255, 0.10) 42%, rgba(219, 234, 254, 0.24)),
    radial-gradient(ellipse at 48% 4%, rgba(255, 255, 255, 0.24), transparent 42%),
    radial-gradient(ellipse at 78% 86%, rgba(191, 219, 254, 0.16), transparent 38%);
}
.scrollbar-none {
  scrollbar-width: none;
}
.scrollbar-none::-webkit-scrollbar {
  display: none;
}

.weather-glass-panel {
  position: relative;
  overflow: hidden;
  background:
    linear-gradient(145deg, rgba(248, 250, 252, 0.58), rgba(219, 234, 254, 0.34) 54%, rgba(226, 232, 240, 0.24)) !important;
  border-color: rgba(255, 255, 255, 0.58) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.58),
    0 18px 45px rgba(30, 64, 175, 0.10),
    0 2px 12px rgba(15, 23, 42, 0.04) !important;
}
.weather-stage-card {
  animation: weather-card-enter 620ms cubic-bezier(0.22, 1, 0.36, 1) both;
  will-change: transform, opacity;
}
.weather-stage-card--metrics { animation-delay: 60ms; }
.weather-stage-card--hourly { animation-delay: 100ms; }
.weather-stage-card--trend { animation-delay: 150ms; }
.weather-stage-card--life { animation-delay: 200ms; }
.weather-glass-panel::before {
  position: absolute;
  inset: 0;
  pointer-events: none;
  content: "";
  opacity: 0.72;
  background:
    linear-gradient(120deg, rgba(255, 255, 255, 0.42), transparent 34%),
    radial-gradient(circle at 100% 0%, rgba(59, 130, 246, 0.12), transparent 28%);
}
.weather-glass-panel > * {
  position: relative;
  z-index: 1;
}
.weather-mood-rain .weather-glass-panel {
  background:
    linear-gradient(145deg, rgba(248, 250, 252, 0.62), rgba(219, 234, 254, 0.38) 55%, rgba(191, 219, 254, 0.26)) !important;
  border-color: rgba(255, 255, 255, 0.64) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.66),
    0 20px 50px rgba(30, 64, 175, 0.14),
    0 2px 16px rgba(15, 23, 42, 0.06) !important;
}
.weather-live-card {
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.18),
    0 20px 46px rgba(15, 23, 42, 0.24) !important;
}
.weather-mood-sunny .weather-live-card {
  color: #0f172a !important;
  background:
    radial-gradient(circle at 86% 18%, rgba(254, 240, 138, 0.88), transparent 24%),
    radial-gradient(ellipse at 12% 110%, rgba(255, 255, 255, 0.66), transparent 44%),
    linear-gradient(142deg, rgba(240, 249, 255, 0.90), rgba(186, 230, 253, 0.74) 54%, rgba(191, 219, 254, 0.54)) !important;
  border-color: rgba(255, 255, 255, 0.74) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.76),
    0 20px 46px rgba(30, 64, 175, 0.16),
    0 2px 16px rgba(15, 23, 42, 0.06) !important;
}
.weather-mood-cloudy .weather-live-card,
.weather-mood-default .weather-live-card {
  color: #0f172a !important;
  background:
    radial-gradient(ellipse at 82% 18%, rgba(226, 232, 240, 0.72), transparent 28%),
    radial-gradient(ellipse at 16% 104%, rgba(255, 255, 255, 0.54), transparent 42%),
    linear-gradient(142deg, rgba(248, 250, 252, 0.84), rgba(191, 219, 254, 0.62) 54%, rgba(203, 213, 225, 0.46)) !important;
  border-color: rgba(255, 255, 255, 0.72) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.74),
    0 20px 46px rgba(51, 65, 85, 0.14),
    0 2px 16px rgba(15, 23, 42, 0.06) !important;
}
.weather-mood-rain .weather-live-card {
  color: #0f172a !important;
  background:
    radial-gradient(circle at 82% 20%, rgba(96, 165, 250, 0.26), transparent 34%),
    radial-gradient(circle at 16% 100%, rgba(255, 255, 255, 0.40), transparent 36%),
    linear-gradient(145deg, rgba(248, 250, 252, 0.78), rgba(219, 234, 254, 0.58) 52%, rgba(191, 219, 254, 0.42)) !important;
  border-color: rgba(255, 255, 255, 0.68) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 18px 44px rgba(30, 64, 175, 0.16),
    0 2px 16px rgba(15, 23, 42, 0.06) !important;
}
.weather-live-card::after {
  position: absolute;
  z-index: 0;
  inset: 0;
  pointer-events: none;
  content: "";
  opacity: 0.62;
  background:
    radial-gradient(circle at 82% 28%, rgba(96, 165, 250, 0.28), transparent 26%),
    linear-gradient(120deg, rgba(255, 255, 255, 0.10), transparent 44%);
}
.weather-mood-rain .weather-live-card::after {
  opacity: 0.72;
  background:
    repeating-linear-gradient(112deg, rgba(37, 99, 235, 0.10) 0 1px, transparent 1px 24px),
    radial-gradient(circle at 86% 34%, rgba(37, 99, 235, 0.20), transparent 24%),
    linear-gradient(120deg, rgba(255, 255, 255, 0.42), transparent 42%);
  background-size: 34px 34px, auto, auto;
}
.weather-live-content,
.weather-live-comparison {
  position: relative;
  z-index: 1;
}
.weather-mood-sunny .weather-live-icon-shell,
.weather-mood-cloudy .weather-live-icon-shell,
.weather-mood-default .weather-live-icon-shell {
  background: rgba(255, 255, 255, 0.30) !important;
  border-color: rgba(255, 255, 255, 0.56) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.62),
    0 12px 28px rgba(30, 64, 175, 0.14) !important;
}
.weather-mood-sunny .weather-live-main-icon,
.weather-mood-cloudy .weather-live-main-icon,
.weather-mood-default .weather-live-main-icon {
  animation: weather-weather-icon-float 5.6s ease-in-out infinite;
}
.weather-mood-rain .weather-live-glow-main {
  background: rgba(59, 130, 246, 0.20) !important;
}
.weather-mood-rain .weather-live-glow-soft {
  background: rgba(255, 255, 255, 0.42) !important;
}
.weather-mood-rain .weather-live-card .badge {
  background: rgba(255, 255, 255, 0.48) !important;
  color: #1e3a8a !important;
}
.weather-mood-rain .weather-live-icon-shell {
  background: rgba(255, 255, 255, 0.34) !important;
  border-color: rgba(255, 255, 255, 0.54) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.62),
    0 12px 28px rgba(37, 99, 235, 0.16) !important;
}
.weather-mood-rain .weather-live-icon-shell > div {
  background: rgba(59, 130, 246, 0.16) !important;
}
.weather-mood-rain .weather-live-main-icon {
  filter: drop-shadow(0 8px 18px rgba(37, 99, 235, 0.24));
}
.weather-search-input {
  background: rgba(248, 250, 252, 0.66) !important;
  border-color: rgba(255, 255, 255, 0.62) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 14px 36px rgba(30, 64, 175, 0.10) !important;
}
.weather-mood-rain .weather-search-input {
  background: rgba(248, 250, 252, 0.70) !important;
}
.weather-quick-chip {
  backdrop-filter: blur(12px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.46),
    0 6px 18px rgba(30, 64, 175, 0.07);
}
.weather-metric-card {
  position: relative;
  overflow: hidden;
  background:
    linear-gradient(145deg, rgba(255, 255, 255, 0.46), rgba(226, 232, 240, 0.24)) !important;
  border-color: rgba(255, 255, 255, 0.44) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.50),
    0 10px 26px rgba(30, 64, 175, 0.08);
}
.weather-metric-card::before {
  position: absolute;
  inset: 0;
  pointer-events: none;
  content: "";
  opacity: 0.34;
  background: radial-gradient(circle at 82% 10%, rgba(59, 130, 246, 0.18), transparent 34%);
}
.weather-metric-card > * {
  position: relative;
  z-index: 1;
}
/* 桌面填满可用区域，绘图区随卡片伸缩，避免固定小图居中产生留白。 */
.weather-alert-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(255, 255, 255, 0.34);
  color: inherit;
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 150ms ease, transform 150ms ease;
}
.weather-alert-pill:hover { background: rgba(255, 255, 255, 0.56); }
.weather-alert-pill:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; }
.weather-alert-pill > svg { flex-shrink: 0; }
.weather-alert-pill > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.weather-day-strip-btn {
  padding: 2px 1px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  transition: background-color 140ms ease;
}
.weather-day-strip-btn:hover { background: rgba(255, 255, 255, 0.35); }
.weather-day-strip-btn:focus-visible { outline: 2px solid #0f766e; outline-offset: 1px; }
:global(html.dark .weather-day-strip-btn:hover),
:global(.weather-local-night .weather-day-strip-btn:hover) { background: rgba(255, 255, 255, 0.08); }

@media (min-width: 821px) {
  .weather-view.is-desktop-layout {
    --weather-canvas: #edf3f7;
    --weather-panel: #f9fcfe;
    --weather-panel-border: #d7e2ec;
    --weather-panel-ink: #1e293b;
    --weather-panel-muted: #52647a;
    --weather-board-gap: clamp(8px, .65vw, 14px);
    height: 100%;
    max-height: 100%;
    padding: clamp(12px, 2.2vh, 24px) clamp(12px, 1.65vw, 40px);
    border-radius: 0;
    background: var(--weather-canvas) !important;
    overflow: hidden auto;
    justify-content: flex-start;
  }

  :global(html.dark .weather-view.is-desktop-layout),
  .weather-view.is-desktop-layout.weather-local-night {
    --weather-canvas: #0f1928;
    --weather-panel: #172536;
    --weather-panel-border: #304157;
    --weather-panel-ink: #e2e8f0;
    --weather-panel-muted: #b4c4d8;
  }

  .is-desktop-layout :is(.weather-atmosphere, .weather-readable-scrim),
  .weather-view.is-desktop-layout::before,
  .weather-view.is-desktop-layout::after {
    display: none;
  }

  .is-desktop-layout .weather-content {
    flex: 1 1 0;
    min-height: 0;
    justify-content: flex-start;
    gap: var(--weather-board-gap);
  }

  .is-desktop-layout .weather-content > * + * { margin-top: 0 !important; }

  .is-desktop-layout .weather-topbar {
    display: grid;
    grid-template:
      "location search" auto
      "quick quick" auto /
      minmax(0, 1fr) clamp(144px, 19vw, 224px);
    align-items: center;
    gap: 4px 14px;
    min-width: 0;
    padding: 8px 12px;
    border: 1px solid var(--weather-panel-border);
    border-radius: 14px;
    background: var(--weather-panel);
  }

  .is-desktop-layout .weather-location-summary { grid-area: location; gap: 10px; }
  .is-desktop-layout .weather-location-icon { display: none; }

  .weather-page-title {
    flex-shrink: 0;
    margin: 0;
    padding-inline-end: 12px;
    border-inline-end: 1px solid var(--weather-panel-border);
    color: var(--weather-panel-ink);
    font-size: 18px;
    font-weight: 800;
    line-height: 34px;
    white-space: nowrap;
  }

  .is-desktop-layout .weather-city-title { font-size: 16px; line-height: 21px; }
  .weather-view.is-desktop-layout:not(.weather-local-night) .weather-city-title {
    color: var(--weather-panel-ink) !important;
  }
  .weather-view.is-desktop-layout .weather-location-detail { color: var(--weather-panel-muted); overflow: hidden; }
  .is-desktop-layout .weather-location-badge { flex-shrink: 0; white-space: nowrap; }
  .is-desktop-layout .weather-location-summary .weather-locate-button { min-height: 34px; margin-inline-start: 0; }
  .is-desktop-layout .weather-search { grid-area: search; width: 100%; min-width: 0; }
  .is-desktop-layout .weather-quick-cities { grid-area: quick; gap: 5px; min-width: 0; }
  .is-desktop-layout .weather-quick-cities-label { display: none; }
  .is-desktop-layout .weather-quick-chip { min-height: 26px; padding-inline: 10px; white-space: nowrap; }

  .is-desktop-layout .weather-main-grid {
    display: grid;
    flex: 1 1 0;
    min-width: 0;
    min-height: calc(648px + var(--weather-board-gap));
    grid-template-columns: minmax(188px, .85fr) minmax(0, 1.85fr);
    grid-template-rows: minmax(0, 1fr) 218px;
    gap: var(--weather-board-gap);
  }

  .is-desktop-layout .weather-workspace-row { display: contents; }

  .is-desktop-layout :is(.weather-hero-row, .weather-charts-stack, .weather-telemetry-stack) {
    display: grid;
    min-width: 0;
    min-height: 0;
    gap: var(--weather-board-gap);
  }

  .is-desktop-layout .weather-hero-row {
    grid-area: 1 / 1;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(176px, 1fr) minmax(116px, .6fr) minmax(124px, 1.22fr);
    container-type: inline-size;
    container-name: weather-current;
  }

  .is-desktop-layout .weather-hero-row > * { grid-column: auto; }

  .is-desktop-layout .weather-conditions-stack {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
    gap: var(--weather-board-gap);
    min-width: 0;
    min-height: 0;
    container: weather-conditions / size;
  }

  .is-desktop-layout .weather-comparison-card {
    border: 1px solid var(--weather-panel-border);
    overflow: hidden;
  }

  .is-desktop-layout .weather-charts-stack {
    grid-area: 1 / 2;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(224px, 1fr) minmax(198px, 1fr);
  }

  .is-desktop-layout .weather-telemetry-stack {
    grid-area: 2 / 1 / auto / -1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .is-desktop-layout .weather-stage-card {
    min-width: 0;
    min-height: 0;
    border-radius: 14px;
    animation: none;
    will-change: auto;
  }

  .weather-view.is-desktop-layout .weather-glass-panel {
    background: var(--weather-panel) !important;
    border-color: var(--weather-panel-border) !important;
    box-shadow: 0 1px 3px rgb(15 23 42 / .06) !important;
  }

  .weather-view.is-desktop-layout .weather-glass-panel::before { display: none; }

  .is-desktop-layout .weather-live-content {
    display: grid;
    grid-template: "badges badges" auto "reading icon" minmax(min-content, 1fr) "observation observation" auto / minmax(0, 1fr) auto;
    align-items: center;
    gap: 7px 6px;
    height: 100%;
    padding: clamp(10px, 1.2vw, 20px);
  }

  .is-desktop-layout .weather-live-copy { display: contents; }
  .is-desktop-layout .weather-live-copy > * + * { margin-top: 0 !important; }
  .is-desktop-layout .weather-live-badges { grid-area: badges; gap: 4px; }
  .is-desktop-layout .weather-live-reading { grid-area: reading; min-width: 0; }
  .is-desktop-layout .weather-live-icon-shell { grid-area: icon; padding: clamp(6px, .65vw, 14px); }
  .is-desktop-layout .weather-live-main-icon { width: clamp(32px, 3.6vw, 76px); height: auto; }
  .is-desktop-layout .weather-observed-at { grid-area: observation; font-size: 11px; white-space: normal; }

  .is-desktop-layout .weather-live-reading .text-4xl {
    font-size: clamp(34px, 4.6vw, 92px);
    line-height: .98;
  }

  .is-desktop-layout .weather-live-reading > p { flex-wrap: wrap; margin-top: 6px; }
  .is-desktop-layout .weather-refresh-button { flex: 0 0 49px; width: 49px; padding-inline: 4px; margin-inline-start: auto; }
  .is-desktop-layout .weather-alert-pill { min-width: 0; max-width: 100%; flex-shrink: 1; }

  .is-desktop-layout :is(.weather-aq-card, .weather-minutely-card) {
    justify-content: flex-start;
    gap: 8px;
    padding: clamp(10px, 1vw, 18px);
  }

  .is-desktop-layout :deep(.aq-body),
  .is-desktop-layout :deep(.minutely-body) { flex: 1 1 auto; min-height: 0; }
  .is-desktop-layout :deep(.aq-body) {
    justify-content: flex-start;
    gap: clamp(5px, 5cqh, 10px);
  }
  .is-desktop-layout :deep(.aq-title-group h4) { flex-shrink: 0; white-space: nowrap; }
  .is-desktop-layout :deep(.aq-score) { font-size: clamp(24px, 2.5vw, 45px); }
  .is-desktop-layout :deep(.aq-meter-track) { flex-shrink: 0; }
  .is-desktop-layout .weather-aq-card {
    container-type: size;
    container-name: weather-air;
    padding-block: 10px;
    gap: 6px;
  }
  .is-desktop-layout :deep(.aq-advice) {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    white-space: normal;
  }
  .is-desktop-layout :deep(.minutely-bars) { flex: 1 1 auto; min-height: 30px; height: auto; }
  .is-desktop-layout :deep(.minutely-summary-row) { flex-wrap: wrap; gap: 2px 8px; }
  .is-desktop-layout :deep(.minutely-summary) { flex: 1 1 140px; white-space: normal; }

  .is-desktop-layout :is(.weather-hourly-body, .weather-trend-body) {
    height: 100%;
    min-height: 0;
    padding: clamp(9px, .8vw, 16px);
    gap: 8px;
  }

  .is-desktop-layout .weather-hourly-body {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
  }

  .is-desktop-layout .weather-hourly-heading { min-height: 28px; }

  .is-desktop-layout .weather-trend-scroll { min-height: 0; }
  .is-desktop-layout .weather-trend-track { min-width: 0; grid-template-rows: minmax(80px, 1fr) auto; gap: 3px; }
  .is-desktop-layout .weather-trend-plot { min-height: 0; }
  .is-desktop-layout .weather-trend-plot > svg { height: 100%; }
  .is-desktop-layout .weather-day-strip { margin-top: 0; padding: 2px 0; }
  .is-desktop-layout .weather-day-strip-btn { min-width: 0; min-height: 44px; }
  .is-desktop-layout .weather-day-chip { min-width: 0; }
  .is-desktop-layout .weather-day-badges { flex-wrap: wrap; justify-content: center; }

  .is-desktop-layout .weather-metrics-body { flex: 1; padding: 10px; }
  .is-desktop-layout .weather-stage-card--metrics { container-type: size; container-name: weather-metrics; }
  .is-desktop-layout .weather-metrics-grid {
    flex: 1;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-template-rows: repeat(2, minmax(76px, 1fr));
    grid-auto-rows: auto;
    gap: 7px;
  }

  .is-desktop-layout .weather-metric-card {
    min-width: 0;
    min-height: 0;
    padding: 7px 8px;
    gap: 3px;
  }

  .is-desktop-layout .weather-metric-heading { gap: 4px; font-size: 11px; line-height: 15px; }
  .is-desktop-layout .weather-metric-heading > svg { flex-shrink: 0; }
  .is-desktop-layout .weather-metric-content { min-width: 0; min-height: 0; gap: 4px; }
  .is-desktop-layout .weather-metric-content > div:last-child { font-size: 11px; line-height: 1.2; }
  .is-desktop-layout .weather-metric-content > svg { min-height: 0; max-width: 100%; flex-shrink: 1; }
  .is-desktop-layout .weather-metric-content > svg.absolute { opacity: .5; }
  .is-desktop-layout .weather-metric-value {
    font-size: var(--weather-metric-value-size, 20px);
    font-weight: 700;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
  }
  .is-desktop-layout .weather-metric-duration { font-size: var(--weather-metric-duration-size, 17px); }
  .is-desktop-layout .weather-metric-unit { font-size: .65em; font-weight: 600; }
  .is-desktop-layout .weather-metric-content > div:not(:last-child) { padding: 5px; }
  .is-desktop-layout .weather-metric-content > div > svg { width: 24px; height: 24px; }
  .is-desktop-layout .weather-metric-droplet { width: 50px; height: 40px; }
  .is-desktop-layout .weather-metric-droplet text { display: none; }
  .is-desktop-layout .weather-metric-gauge { width: 62px; height: auto; }
  .is-desktop-layout .weather-metric-sun-path { width: 72px; height: 36px; }

  .is-desktop-layout .weather-metric-footer {
    flex-wrap: wrap;
    gap: 1px 4px;
    font-size: 10px;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .is-desktop-layout .weather-metric-card {
    background: color-mix(in srgb, var(--weather-panel), var(--weather-panel-border) 30%) !important;
    border-color: var(--weather-panel-border) !important;
    box-shadow: none !important;
  }
}

@container weather-current (max-width: 245px) {
  .is-desktop-layout .weather-minutely-card { padding-block: 6px; gap: 3px; }
  .is-desktop-layout :deep(.minutely-tag) { display: none; }
  .is-desktop-layout :deep(.aq-primary) { white-space: normal; text-align: end; }
}

@container weather-current (max-width: 210px) {
  .is-desktop-layout :deep(.minutely-bars) { min-height: 22px; }
  .is-desktop-layout :deep(.minutely-summary) { line-height: 1.25; }
}

@container weather-air (max-height: 120px) {
  .is-desktop-layout :deep(.aq-advice) { display: none; }
  .is-desktop-layout :deep(.aq-score) { font-size: clamp(24px, 2vw, 34px); }
}

@container weather-metrics (max-width: 325px) {
  .is-desktop-layout .weather-metric-heading > svg { display: none; }
}

@container weather-metrics (max-height: 285px) {
  .is-desktop-layout .weather-metric-content {
    --weather-metric-value-size: 14px;
    --weather-metric-duration-size: 13px;
    flex-direction: row;
    justify-content: flex-start;
  }
  .is-desktop-layout .weather-metric-content > div:last-child {
    min-width: 0;
    margin-top: 0;
    align-items: flex-start;
    text-align: start;
  }
  .is-desktop-layout .weather-metric-content > div:not(:last-child) { padding: 0; border: 0; box-shadow: none; }
  .is-desktop-layout .weather-metric-content > div > svg { width: 17px; height: 17px; }
  .is-desktop-layout :is(.weather-metric-gauge, .weather-metric-sun-path) { flex: 0 0 22px; width: 22px; height: 20px; padding: 0; }
  .is-desktop-layout .weather-metric-content > :is(.absolute, .weather-metric-droplet) { display: none; }
}

@container weather-metrics (min-height: 465px) {
  .is-desktop-layout .weather-metrics-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: repeat(3, minmax(76px, 1fr));
  }
  .is-desktop-layout .weather-metric-heading { font-size: 13px; }
  .is-desktop-layout .weather-metric-footer { font-size: 11px; }
}

@media (min-width: 1240px) {
  .weather-view .weather-main-grid {
    min-height: 434px;
    grid-template-columns: minmax(218px, .9fr) minmax(0, 2.1fr) minmax(304px, 1.18fr);
    grid-template-rows: minmax(0, 1fr);
  }

  .weather-view .weather-telemetry-stack {
    grid-area: 1 / 3;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(192px, .78fr) minmax(194px, 1fr);
  }
}

@media (min-width: 1440px) {
  .weather-view .weather-topbar {
    grid-template: "location quick search" auto / minmax(0, 1fr) auto clamp(164px, 17vw, 304px);
  }
}

@media (min-width: 821px) and (max-width: 1239px) {
  .is-desktop-layout .weather-content { min-height: min-content; }
  .is-desktop-layout .weather-hero-row .weather-live-card { height: 100%; }
  .is-desktop-layout .weather-live-content { padding: 10px; gap: 4px; }
  .is-desktop-layout .weather-live-reading .text-4xl { font-size: clamp(33px, 4vw, 56px); }
  .is-desktop-layout .weather-live-reading > p { margin-top: 2px; line-height: 1.25; }
  .is-desktop-layout :is(.weather-day-week > span, .weather-day-chip > span, .weather-wind-scale, .weather-uv-badge) { display: none; }
  .is-desktop-layout .weather-day-chip svg { display: none; }
  .is-desktop-layout .weather-day-chip { min-height: 0; }
  .is-desktop-layout .weather-day-details { margin-top: 2px; }
}

@media (min-width: 821px) and (max-width: 1239px) and (max-height: 780px) {
  .weather-view.is-desktop-layout { padding-block: var(--weather-board-gap); }
}

@media (min-width: 821px) and (max-width: 960px) {
  .is-desktop-layout .weather-main-grid {
    min-height: calc(910px + var(--weather-board-gap));
    grid-template-rows: minmax(0, 1fr) 450px;
  }
  .is-desktop-layout .weather-hero-row { grid-template-rows: minmax(176px, 1fr) minmax(128px, .7fr) minmax(136px, 1.22fr); }
  .is-desktop-layout .weather-telemetry-stack {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 210px minmax(0, 1fr);
  }
}

@media (min-width: 821px) and (max-height: 780px) {
  .is-desktop-layout .weather-live-reading .text-4xl { font-size: clamp(36px, 4vw, 68px); }
  .is-desktop-layout .weather-metric-droplet { height: 34px; }
  .is-desktop-layout .weather-day-chip > span, .is-desktop-layout .weather-wind-scale { display: none; }
}

@container weather-conditions (max-height: 290px) {
  .is-desktop-layout .weather-live-content { padding: 7px 10px; gap: 3px 6px; }
  .is-desktop-layout .weather-live-reading .text-4xl { font-size: clamp(34px, 3.7vw, 50px); }
  .is-desktop-layout .weather-live-reading > p { margin-top: 3px; }
  .is-desktop-layout .weather-live-main-icon { width: 44px; }
}

@container weather-conditions (max-height: 250px) {
  .is-desktop-layout .weather-live-content { padding: 6px 8px; gap: 3px 5px; }
  .is-desktop-layout .weather-live-badges { flex-wrap: nowrap; gap: 3px; }
  .is-desktop-layout .weather-live-reading { display: flex; align-items: center; gap: 6px; }
  .is-desktop-layout .weather-live-reading .text-4xl { font-size: clamp(27px, 3vw, 39px); }
  .is-desktop-layout .weather-live-reading .text-xl { font-size: 14px; }
  .is-desktop-layout .weather-live-reading > p {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    margin-top: 0;
    min-width: 0;
    font-size: 12px;
    line-height: 1.2;
    white-space: normal;
  }
  .is-desktop-layout .weather-live-reading > p span { font-size: 10px; }
  .is-desktop-layout .weather-live-icon-shell { padding: 4px; }
  .is-desktop-layout .weather-live-main-icon { width: 28px; }
  .is-desktop-layout .weather-observed-at { font-size: 10px; line-height: 1.2; }
  .is-desktop-layout .weather-refresh-button { flex-basis: 24px; width: 24px; }
  .is-desktop-layout .weather-refresh-button > span:last-child { display: none; }
}

.weather-day-strip {
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.34), rgba(255, 255, 255, 0.18)) !important;
  border-color: rgba(255, 255, 255, 0.42) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.42);
}
.weather-tip-card {
  background:
    linear-gradient(135deg, rgba(255, 255, 255, 0.46), rgba(219, 234, 254, 0.24)) !important;
  border-color: rgba(148, 163, 184, 0.26) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.52),
    0 8px 22px rgba(30, 64, 175, 0.07);
  backdrop-filter: blur(14px);
}

.weather-trend-card,
.weather-life-card {
  font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif;
  letter-spacing: 0;
}

.weather-section-title {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.25;
}

.weather-chart-label {
  font-family: "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
  font-size: 16px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  paint-order: stroke fill;
  stroke: rgba(255, 255, 255, 0.76);
  stroke-linejoin: round;
  stroke-width: 2.1px;
}

.weather-day-week {
  font-weight: 700;
  line-height: 1.15;
}

.weather-day-chip {
  min-height: 22px;
}

.weather-mini-label {
  font-weight: 600;
  line-height: 1.1;
}

.weather-metric-badge,
.weather-wind-scale {
  font-family: "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
  letter-spacing: 0;
}

.weather-tip-title {
  font-weight: 700;
  line-height: 1.25;
}

.weather-tip-copy {
  font-weight: 500;
  line-height: 1.5;
}

.weather-chart-line {
  opacity: 0;
  animation: weather-chart-line-in 700ms ease-out forwards;
}
.weather-chart-line--hourly { animation-delay: 180ms; }
.weather-chart-line--max { animation-delay: 220ms; }
.weather-chart-line--min { animation-delay: 300ms; }
.weather-chart-halo {
  transition: opacity 180ms ease-out;
}

@media (min-width: 1280px) {
  .weather-section-title {
    font-size: 14.5px;
  }

  .weather-chart-label {
    font-size: 16px;
    stroke-width: 2px;
  }

  .weather-day-week {
    font-size: 11px;
  }

  .weather-mini-label {
    font-size: 10.5px;
  }

  .weather-tip-title {
    font-size: 12px;
  }

  .weather-tip-copy {
    font-size: 11.5px;
    line-height: 1.48;
  }
}

/* Premium 视觉动效关键帧 */
@keyframes pulse-slow {
  0%, 100% { opacity: 0.25; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(1.06); }
}
.animate-pulse-slow {
  animation: pulse-slow 8s ease-in-out infinite;
}

@keyframes float-slow {
  0%, 100% { transform: translateY(0) scale(1); }
  50% { transform: translateY(-20px) scale(1.04); }
}
.animate-float-slow {
  animation: float-slow 12s ease-in-out infinite;
}

@keyframes ping-slow {
  0% { transform: scale(1); opacity: 0.9; }
  80%, 100% { transform: scale(1.8); opacity: 0; }
}
.animate-ping-slow {
  animation: ping-slow 3s cubic-bezier(0, 0, 0.2, 1) infinite;
}

@keyframes weather-rain-drift {
  from {
    background-position: 0 0, 0 0, 0 0, 0 0;
  }
  to {
    background-position: 120px 180px, 80px 120px, 0 0, 0 0;
  }
}

@keyframes weather-sky-shift {
  0%, 100% { opacity: 0.58; transform: translate3d(-2%, 0, 0) scale(1); }
  50% { opacity: 0.82; transform: translate3d(2%, 1%, 0) scale(1.03); }
}

@keyframes weather-cloud-drift {
  0%, 100% { opacity: 0.50; transform: translate3d(-3%, 0, 0) scale(1); }
  50% { opacity: 0.72; transform: translate3d(3%, 1%, 0) scale(1.025); }
}

@keyframes weather-rain-sheen {
  0%, 100% { opacity: 0.58; transform: translate3d(-1.5%, 0, 0) scale(1); }
  50% { opacity: 0.82; transform: translate3d(1.5%, 1%, 0) scale(1.02); }
}

@keyframes weather-card-enter {
  from { opacity: 0; transform: translate3d(0, 10px, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}

@keyframes weather-weather-icon-float {
  0%, 100% { transform: translate3d(0, 0, 0) rotate(-2deg); }
  50% { transform: translate3d(0, -3px, 0) rotate(2deg); }
}

@keyframes weather-chart-line-in {
  from { opacity: 0.18; }
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .weather-mood-rain::before,
  .weather-mood-rain::after,
  .weather-mood-rain .weather-sky-sheen,
  .weather-mood-sunny::after,
  .weather-mood-sunny .weather-sky-sheen,
  .weather-mood-cloudy::after,
  .weather-mood-cloudy .weather-sky-sheen,
  .weather-stage-card,
  .weather-live-main-icon,
  .weather-chart-line {
    animation: none;
  }
  .weather-chart-line { opacity: 1; }
}

/* ==========================================================================
   拟真下雨动效与底端积水分级联动样式集
   ========================================================================== */

/* 雨落容器 */
.weather-rainfall {
  position: absolute;
  z-index: 25; /* 提升图层，飘洒于所有卡片（z-10）上方，但在 modal 交互层之下，极具空间层次感 */
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  opacity: 0.88;
}

/* 雨滴 */
.weather-rain-drop {
  position: absolute;
  width: 1px;
  height: var(--rain-length);
  border-radius: 999px;
  opacity: 0;
  transform-origin: center;
  will-change: transform, opacity;
  /* 增加高反差细微阴影，保证雨落轨迹在明亮或卡片毛玻璃背景前依然清晰根根分明 */
  filter: drop-shadow(0px 1.5px 2px rgba(0, 0, 0, 0.28));
  animation: weather-raindrop-fall var(--rain-duration) cubic-bezier(0.25, 0.1, 0.25, 1.0) var(--rain-delay) infinite;
}
.weather-rain-drop--far {
  width: 1.2px;
  background: linear-gradient(180deg, transparent, rgba(203, 213, 225, 0.70), transparent);
}
.weather-rain-drop--mid {
  width: 1.8px;
  background: linear-gradient(180deg, transparent, rgba(186, 230, 253, 0.88), transparent);
  box-shadow: 0 0 5px rgba(186, 230, 253, 0.35);
}
.weather-rain-drop--near {
  width: 2.5px;
  background: linear-gradient(180deg, transparent, rgba(224, 242, 254, 0.98), transparent);
  box-shadow: 0 0 9px rgba(125, 211, 252, 0.45);
}

/* 雨滴下落动画 */
@keyframes weather-raindrop-fall {
  0% {
    opacity: 0;
    transform: translate3d(0, -15vh, 0) rotate(var(--rain-angle));
  }
  12%, 78% {
    opacity: var(--rain-opacity);
  }
  100% {
    opacity: 0;
    transform: translate3d(var(--rain-drift), 120vh, 0) rotate(var(--rain-angle));
  }
}

/* 溅落碰撞水花 */
.weather-rain-splash {
  position: absolute;
  width: 14px;
  height: 4.5px;
  border-radius: 50%;
  border: 1.5px solid rgba(224, 242, 254, 0.85); /* 加粗白边，提高可见度 */
  background: radial-gradient(circle, rgba(224, 242, 254, 0.35) 0%, transparent 80%);
  box-shadow: 0 0 6px rgba(186, 230, 253, 0.40);
  transform: scale(0);
  opacity: 0;
  will-change: transform, opacity;
  transform-origin: center bottom;
  animation: weather-splash-expand 1.0s ease-out infinite;
}
@keyframes weather-splash-expand {
  0% {
    transform: scale(0.1) translate3d(0, 0, 0);
    opacity: 0;
  }
  15% {
    opacity: 0.95;
  }
  100% {
    transform: scale(2.2) translate3d(0, -8px, 0);
    opacity: 0;
  }
}

/* 积水池底与波浪 */
.weather-puddle-container {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 2; /* 位于雨丝层下方，但在磨砂背景之上 */
  pointer-events: none;
  overflow: hidden;
  border-bottom-left-radius: 1.5rem; /* rounded-3xl */
  border-bottom-right-radius: 1.5rem;
  transition: height 0.8s cubic-bezier(0.34, 1.56, 0.64, 1);
  will-change: height;
}

/* 1. 小雨积水：极薄浅，6px 高，无浪头，微光 */
.weather-puddle--light {
  height: 6px;
}
.weather-puddle--light .weather-puddle-base {
  background: linear-gradient(180deg, rgba(186, 230, 253, 0.20) 0%, rgba(186, 230, 253, 0.35) 100%);
}
.weather-puddle--light .weather-puddle-wave {
  display: none;
}

/* 2. 中雨积水：略深，13px 高，波浪轻柔 */
.weather-puddle--moderate {
  height: 13px;
}
.weather-puddle--moderate .weather-puddle-base {
  background: linear-gradient(180deg, rgba(14, 165, 233, 0.25) 0%, rgba(14, 165, 233, 0.48) 100%);
  box-shadow: inset 0 1.5px 3px rgba(255, 255, 255, 0.2);
}
.weather-puddle--moderate .weather-puddle-wave--primary {
  bottom: -199.35vw;
  background: rgba(186, 230, 253, 0.26);
}
.weather-puddle--moderate .weather-puddle-wave--secondary {
  bottom: -199.2vw;
  background: rgba(56, 189, 248, 0.16);
}

/* 3. 大雨/暴雨积水：25px 深，水流激荡，带明显反差发光 */
.weather-puddle--heavy {
  height: 25px;
}
.weather-puddle--heavy .weather-puddle-base {
  background: linear-gradient(180deg, rgba(2, 132, 199, 0.38) 0%, rgba(2, 132, 199, 0.62) 100%);
  box-shadow: inset 0 2.5px 5px rgba(255, 255, 255, 0.3), 0 0 8px rgba(56, 189, 248, 0.25);
}
.weather-puddle--heavy .weather-puddle-wave--primary {
  bottom: -198.8vw;
  background: rgba(224, 242, 254, 0.38);
  animation-duration: 6s; /* 大雨浪速加快 */
}
.weather-puddle--heavy .weather-puddle-wave--secondary {
  bottom: -198.6vw;
  background: rgba(125, 211, 252, 0.28);
  animation-duration: 4.2s;
}

.weather-puddle-base {
  position: absolute;
  inset: 0;
  z-index: 2;
  transition: background 0.8s ease;
}
.weather-puddle-wave {
  position: absolute;
  left: -50%;
  width: 200%;
  height: 200vw;
  border-radius: 43% 45% 42% 44%;
  transform-origin: center bottom;
  will-change: transform;
}
.weather-puddle-wave--primary {
  animation: weather-wave-rotate 9s linear infinite;
  z-index: 3;
}
.weather-puddle-wave--secondary {
  animation: weather-wave-rotate 6.5s linear infinite reverse;
  z-index: 1;
}

@keyframes weather-wave-rotate {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
}

.weather-mobile-scroll-hint {
  display: none;
}

.weather-precip-icon {
  display: none;
}

/* 天气页移动端：统一沿用 AppShell 的 820px 与触控横屏判定。 */
@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (max-width: 960px) and (max-height: 500px) {
  .weather-view {
    width: 100%;
    max-width: 720px;
    height: 100% !important;
    max-height: 100% !important;
    margin: 0 auto;
    padding: 12px max(12px, env(safe-area-inset-right))
      calc(32px + env(safe-area-inset-bottom))
      max(12px, env(safe-area-inset-left)) !important;
    overflow: visible !important;
    border-radius: 18px;
    background-attachment: scroll;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC",
      "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  }

  .weather-content {
    min-width: 0;
    gap: 12px;
  }

  .weather-topbar {
    flex-direction: column !important;
    align-items: stretch !important;
    gap: 12px !important;
  }

  .weather-location-summary,
  .weather-location-copy,
  .weather-city-title {
    min-width: 0;
  }

  .weather-location-summary {
    align-items: flex-start;
  }

  .weather-location-icon {
    display: inline-flex;
    width: 40px;
    height: 40px;
    flex: 0 0 40px;
    align-items: center;
    justify-content: center;
    padding: 0;
  }

  .weather-city-title {
    flex-wrap: wrap;
    gap: 4px 8px;
    font-size: 19px;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .weather-location-badge {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .weather-location-coords {
    font-size: 11px;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .weather-search {
    width: 100% !important;
  }

  .weather-search-input {
    height: 44px;
    min-height: 44px;
    padding-right: 52px;
    font-size: 16px !important;
    line-height: 1.4;
  }

  .weather-search-clear {
    top: 0;
    right: 0;
    width: 48px;
    min-width: 48px;
    height: 44px;
    min-height: 44px;
    transform: none;
    font-size: 11px;
  }

  .search-container > ul,
  .search-container > div:last-child:not(:first-child) {
    max-height: min(50dvh, 320px);
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
  }

  .weather-search-result {
    min-height: 52px;
    justify-content: center;
    padding: 9px 12px;
    outline: none;
  }

  .weather-search-result > span:last-child {
    font-size: 11px;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .weather-quick-cities-label,
  .weather-quick-chip {
    flex: 0 0 auto;
  }

  .weather-quick-cities-label {
    font-size: 11px;
  }

  .weather-quick-chip {
    min-height: 34px !important;
    height: 34px !important;
    padding: 0 13px !important;
    border-radius: 999px !important;
    font-size: 13px !important;
    transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  }

  .weather-quick-chip:active {
    background-color: rgb(20 184 166 / .14);
  }

  .weather-view button {
    min-height: 44px;
    touch-action: manipulation;
  }

  .weather-view button:active:not(:disabled) {
    opacity: 0.78;
  }

  .weather-error-state {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 8px 10px;
    padding: 12px;
  }

  .weather-error-state > button {
    grid-column: 1 / -1;
    width: 100%;
  }

  .weather-loading-state {
    min-height: 240px;
    padding-block: 52px;
    text-align: center;
  }

  .weather-main-grid {
    grid-template-columns: minmax(0, 1fr) !important;
    gap: 12px !important;
    min-width: 0;
  }

  .weather-hero-row,
  .weather-workspace-row,
  .weather-charts-stack,
  .weather-telemetry-stack {
    min-width: 0;
    gap: 12px !important;
  }

  .weather-live-card {
    height: auto !important;
    min-height: 164px;
  }

  .weather-live-content {
    min-height: 164px;
    gap: 10px;
    padding: 14px !important;
  }

  .weather-live-content > div:first-child {
    min-width: 0;
  }

  .weather-refresh-button {
    min-width: 44px;
    padding-inline: 6px;
  }

  .weather-live-icon-shell {
    padding: 8px !important;
  }

  .weather-metrics-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    gap: 8px !important;
  }

  .weather-metric-card {
    height: auto !important;
    min-height: 148px;
    padding: 10px !important;
    transform: none !important;
  }

  .weather-hourly-card,
  .weather-trend-card,
  .weather-life-card,
  .weather-tip-card {
    transform: none !important;
  }

  .weather-hourly-body,
  .weather-trend-body,
  .weather-life-card > .card-body {
    padding: 12px !important;
  }

  #weather-hourly-title {
    justify-content: space-between;
    gap: 10px;
    font-size: 15px;
  }

  .weather-mobile-scroll-hint {
    display: inline-flex;
    flex: 0 0 auto;
    color: rgb(100 116 139);
    font-size: 11px;
    font-weight: 600;
  }

  .weather-hourly-scroll {
    padding-bottom: 8px;
    touch-action: pan-x pinch-zoom;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior-inline: contain;
    scroll-snap-type: x proximity;
    cursor: auto;
    -webkit-mask-image: linear-gradient(to right, transparent 0, black 16px, black calc(100% - 16px), transparent 100%);
    mask-image: linear-gradient(to right, transparent 0, black 16px, black calc(100% - 16px), transparent 100%);
  }

  .weather-hourly-track > div:last-child > div {
    scroll-snap-align: start;
  }

  .weather-hourly-scroll:focus-visible,
  .weather-trend-scroll:focus-visible,
  .weather-search-result:focus-visible,
  .weather-view button:focus-visible,
  .weather-view input:focus-visible {
    outline: 2px solid rgb(37 99 235);
    outline-offset: 2px;
  }

  .weather-trend-scroll {
    overflow: visible;
  }

  .weather-trend-track {
    min-width: 0 !important;
    width: 100% !important;
  }

  .weather-day-strip {
    min-width: 0;
    padding: 4px 2px !important;
  }

  .weather-day-strip > div {
    min-width: 0;
    min-height: 84px !important;
    padding-inline: 1px;
  }

  .weather-day-week {
    font-size: 10px !important;
  }

  .weather-day-week > span {
    display: block;
    margin: 2px 0 0 !important;
    font-size: 8.5px !important;
  }

  .weather-day-chip {
    max-width: 100%;
    flex-direction: column;
    gap: 1px !important;
    padding: 2px !important;
  }

  .weather-mini-label {
    display: block;
    max-width: 100%;
    overflow: hidden;
    font-size: 9px !important;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .weather-day-details {
    max-width: 100%;
  }

  .weather-day-badges {
    flex-direction: column;
    gap: 2px !important;
  }

  .weather-metric-badge {
    max-width: 100%;
    padding: 1px 2px !important;
    font-size: 8px !important;
  }

  .weather-precip-emoji {
    display: none;
  }

  .weather-precip-icon {
    display: inline-block;
    flex: 0 0 auto;
    vertical-align: -1px;
  }

  .weather-wind-scale {
    font-size: 9px !important;
  }

  .weather-life-list {
    grid-template-columns: minmax(0, 1fr) !important;
    gap: 8px !important;
    padding-right: 0 !important;
    overflow: visible !important;
  }

  .weather-tip-card {
    min-height: 68px;
    padding: 12px !important;
  }

  .weather-tip-title {
    font-size: 13px !important;
  }

  .weather-tip-copy {
    font-size: 13px !important;
    line-height: 1.5 !important;
  }

  .weather-coords-modal {
    z-index: 50;
    align-items: flex-end !important;
    padding: 0 !important;
  }

  .weather-coords-dialog {
    width: 100%;
    max-width: 720px;
    max-height: min(88dvh, 640px);
    padding: 18px max(16px, env(safe-area-inset-right))
      calc(16px + env(safe-area-inset-bottom))
      max(16px, env(safe-area-inset-left)) !important;
    overflow: hidden;
    border-radius: 24px 24px 0 0 !important;
  }

  .weather-coords-close {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
    font-size: 24px;
  }

  .weather-coords-fields {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
  }

  .weather-coords-fields input, .weather-coords-fields select {
    height: 44px;
    min-height: 44px;
    font-size: 16px !important;
  }

  .weather-coords-fields .label-text {
    font-size: 13px;
  }

  .weather-coords-actions > button {
    min-width: 0;
    flex: 1 1 0;
  }

  .weather-ambient-light {
    animation: none !important;
  }

  .weather-rainfall {
    opacity: 0.68;
  }

  .weather-rain-drop--far,
  .weather-rain-splash {
    display: none;
  }

  .weather-stage-card {
    animation-duration: 300ms;
    will-change: auto;
  }
}

@media (max-width: 359.98px) {
  .weather-view {
    padding-left: max(10px, env(safe-area-inset-left)) !important;
    padding-right: max(10px, env(safe-area-inset-right)) !important;
    border-radius: 14px;
  }

  .weather-live-content {
    align-items: flex-start !important;
  }

  .weather-live-main-icon {
    width: 44px;
    height: 44px;
  }

  .weather-day-week > span,
  .weather-wind-scale {
    display: none;
  }
}

@media (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (min-width: 560px) and (max-width: 960px) and (max-height: 500px) {
  .weather-view {
    max-width: none;
  }

  .weather-metrics-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  }

  .weather-coords-modal {
    align-items: center !important;
    padding: max(12px, env(safe-area-inset-top))
      max(12px, env(safe-area-inset-right))
      max(12px, env(safe-area-inset-bottom))
      max(12px, env(safe-area-inset-left)) !important;
  }

  .weather-coords-dialog {
    max-width: 560px;
    max-height: calc(100dvh - 24px);
    border-radius: 22px !important;
  }
}

@media (prefers-reduced-motion: reduce) {
  .weather-view,
  .weather-view::before,
  .weather-view::after,
  .weather-ambient-light,
  .weather-sky-sheen,
  .weather-rainfall,
  .weather-stage-card,
  .weather-live-main-icon,
  .weather-chart-line,
  .weather-chart-halo,
  .weather-puddle-container,
  .weather-puddle-wave,
  .animate-bounce,
  .animate-pulse,
  .animate-pulse-slow,
  .animate-float-slow,
  .animate-ping-slow,
  .animate-wind-flow,
  .animate-wind-spin,
  .animate-spin-slow {
    animation: none !important;
    transition-duration: 0.01ms !important;
  }

  .weather-rainfall {
    display: none;
  }

  .weather-hourly-scroll {
    scroll-behavior: auto;
  }
}
/* Compact forecast flow for touch screens, including iPhone Safari. */
.weather-daily-list { display: none; }
:global(html.dark .weather-hourly-precip) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 40px;
  min-height: 20px;
  padding: 1px 5px;
  border: 1px solid #28516d;
  border-radius: 6px;
  background: #17324a;
  color: #bae6fd;
  font-size: 11px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}
.weather-locate-button {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex-shrink: 0;
  height: 36px;
  min-height: 36px;
  padding: 0 13px;
  margin-left: auto;
  border: 1px solid rgba(255, 255, 255, 0.72);
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.52);
  backdrop-filter: blur(14px) saturate(160%);
  -webkit-backdrop-filter: blur(14px) saturate(160%);
  color: #334155;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.9);
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}

.weather-locate-button::before {
  content: "";
  position: absolute;
  top: -5px;
  bottom: -5px;
  left: 0;
  right: 0;
}

.weather-locate-button:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.82);
  border-color: rgba(255, 255, 255, 0.95);
  color: #0f172a;
}

.weather-locate-button:active:not(:disabled) {
  background: rgba(255, 255, 255, 0.7);
}

.weather-locate-button[aria-pressed="true"] {
  background: rgba(204, 251, 241, 0.8);
  border-color: rgba(13, 148, 136, 0.4);
  color: #0f766e;
  box-shadow: 0 2px 10px rgba(13, 148, 136, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.9);
}

.weather-locate-button:disabled {
  opacity: 0.65;
  cursor: wait;
}

.weather-locate-icon {
  color: #0d9488;
}

.weather-location-dialog { position: fixed; width: min(480px, calc(100vw - 32px)); max-height: min(80dvh, 680px); margin: auto; padding: 20px; overflow-y: auto; overscroll-behavior: contain; border: 1px solid #dce5e7; border-radius: 20px; background: #fff; color: #334155; font-size: 14px; line-height: 1.7; box-shadow: 0 20px 60px #0f172a33; }
.weather-location-dialog:not([open]) { display: none; }
.weather-location-dialog::backdrop { background: #0f172a66; }
.weather-location-dialog header, .weather-location-dialog footer { display: flex; align-items: center; gap: 10px; }
.weather-location-dialog header { justify-content: space-between; margin-bottom: 12px; }
.weather-location-dialog h2 { font-size: 17px; font-weight: 700; }
.weather-location-dialog button { min-width: 44px; min-height: 44px; padding: 0 12px; border-radius: 10px; font-weight: 600; }
.weather-location-dialog button:focus-visible, .weather-location-diagnostics summary:focus-visible { outline: 2px solid #0d9488; outline-offset: 2px; }
.weather-location-dialog header button { font-size: 24px; }
.weather-location-dialog footer { justify-content: flex-end; margin-top: 20px; }
.weather-location-retry { background: #0f766e; color: #fff; }
.weather-location-diagnostics { min-width: 0; margin-top: 12px; border-top: 1px solid #94a3b844; }
.weather-location-diagnostics summary { cursor: pointer; padding: 12px 0; font-weight: 600; }
.weather-location-diagnostics textarea { display: block; box-sizing: border-box; width: 100%; margin-top: 8px; padding: 10px; border: 1px solid currentColor; border-radius: 8px; background: transparent; color: inherit; font-size: 16px; line-height: 1.5; resize: vertical; user-select: text; -webkit-user-select: text; }

:global(html.dark .weather-locate-button) {
  background: rgba(30, 41, 59, 0.65);
  border-color: rgba(255, 255, 255, 0.14);
  color: #e2e8f0;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

:global(html.dark .weather-locate-button:hover:not(:disabled)) {
  background: rgba(51, 65, 85, 0.78);
  border-color: rgba(255, 255, 255, 0.24);
  color: #ffffff;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.15);
}

:global(html.dark .weather-locate-button[aria-pressed="true"]) {
  background: rgba(15, 118, 110, 0.32);
  border-color: rgba(45, 212, 191, 0.45);
  color: #5eead4;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(45, 212, 191, 0.25);
}

:global(html.dark .weather-locate-icon) {
  color: #2dd4bf;
}

:global(html.dark .weather-location-dialog) { background: #172333; color: #e2e8f0; border-color: #405066; color-scheme: dark; }
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (max-width: 960px) and (max-height: 500px) and (orientation: landscape) {
  .weather-content { justify-content: flex-start; gap: 12px; }
  .weather-content > * + * { margin-top: 0 !important; }
  .weather-location-summary { flex-wrap: wrap; align-items: center; gap: 8px; }
  .weather-location-icon { display: none; }
  .weather-location-copy { flex: 1 1 120px; }
  .weather-location-coords { display: none; }
  .weather-location-badge { background: transparent; padding: 0; font-weight: 500; }
  .weather-city-title { display: flex; flex-direction: column; align-items: flex-start; }
  .weather-locate-button {
    height: 34px;
    min-height: 34px;
    padding: 0 11px;
    font-size: 12px;
    gap: 4px;
  }
  .weather-quick-cities-label { display: none; }
  .weather-main-grid { display: flex; flex-direction: column; gap: 12px; }
  .weather-hero-row, .weather-workspace-row, .weather-charts-stack, .weather-telemetry-stack { display: contents; }
  .weather-main-grid .weather-stage-card {
    flex: 0 0 auto !important;
    height: auto !important;
    min-height: 0 !important;
    margin-top: 0 !important;
  }
  .weather-main-grid .weather-stage-card > .card-body {
    flex: 0 0 auto !important;
    height: auto !important;
    min-height: 0 !important;
  }
  .weather-live-card { order: 1; }
  .weather-live-glow-main, .weather-live-glow-soft { display: none; }
  .weather-minutely-card { order: 2; }
  .weather-hourly-card { order: 3; }
  .weather-trend-card { order: 4; }
  .weather-aq-card { order: 5; }
  .weather-life-card { order: 6; }
  .weather-stage-card--metrics { order: 7; }
  .weather-live-card { min-height: 0; }
  .weather-live-content {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    min-height: 0;
    gap: 6px 10px;
  }
  .weather-live-copy { display: contents; }
  .weather-live-badges {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: max-content max-content minmax(0, 1fr) max-content;
    align-items: center;
    gap: 4px;
  }
  .weather-live-badges .weather-source-label { grid-column: 2; }
  .weather-live-badges .weather-alert-pill {
    grid-column: 3;
    justify-self: start;
    max-width: 100%;
    min-height: 44px;
    margin: 0;
    padding-inline: 8px;
    font-size: 11px;
  }
  .weather-live-badges .weather-alert-pill > span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    white-space: normal;
    line-height: 1.2;
  }
  .weather-live-badges .weather-refresh-button {
    grid-column: 4;
    width: 54px;
    min-height: 44px;
    margin: 0;
    font-size: 11px;
  }
  .weather-live-reading { grid-column: 1; grid-row: 2; margin-top: 0; }
  .weather-live-icon-shell { grid-column: 2; grid-row: 2; }
  .weather-live-content .weather-observed-at {
    grid-column: 1 / -1;
    grid-row: 3;
    margin-top: 0;
    white-space: normal;
  }
  .weather-trend-scroll { display: none; }
  .weather-daily-list { display: block; margin: 0; padding: 0; list-style: none; }
  .weather-daily-list > li { border-top: 1px solid rgb(148 163 184 / .18); }
  .weather-daily-list > li:first-child { border-top: 0; }
  .weather-daily-row-btn {
    width: 100%;
    border: 0;
    background: transparent;
    text-align: left;
    cursor: pointer;
    padding: 4px 2px;
  }
  .weather-daily-row-btn:active { opacity: 0.78; }
  .weather-daily-row {
    display: grid;
    grid-template-columns: 46px minmax(72px, 94px) 1fr;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    color: #1e293b;
  }
  .weather-daily-date { display: flex; flex-direction: column; gap: 1px; }
  .weather-daily-date strong { font-size: 14px; font-weight: 600; line-height: 1.3; }
  .weather-daily-date > span { font-size: 11px; color: #64748b; }
  .weather-daily-condition { display: flex; align-items: center; gap: 7px; min-width: 0; }
  .weather-daily-condition > svg { flex-shrink: 0; }
  .weather-daily-condition > div { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .weather-daily-condition span { font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
  .weather-daily-condition small { font-size: 10px; color: #3b82f6; font-weight: 600; }
  .weather-daily-condition small:has(span) { display: flex; flex-wrap: wrap; gap: 0 4px; }
  .weather-daily-condition small > span { font: inherit; white-space: nowrap; }
  .weather-trend-heading { align-items: baseline; }
  .weather-trend-heading > span { flex-shrink: 0; white-space: nowrap; }
  
  .weather-daily-range-wrap {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    font-variant-numeric: tabular-nums;
  }
  .weather-daily-min {
    min-width: 26px;
    text-align: right;
    font-size: 18px;
    font-weight: 600;
    color: #64748b;
    flex-shrink: 0;
  }
  .weather-daily-max {
    min-width: 26px;
    text-align: left;
    font-size: 18px;
    font-weight: 700;
    flex-shrink: 0;
  }
  .weather-temp-range-track {
    position: relative;
    flex: 1 1 0;
    height: 5px;
    min-width: 50px;
    border-radius: 999px;
    background: rgba(148, 163, 184, 0.22);
    overflow: visible;
  }
  .weather-temp-range-bar {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 999px;
    background: linear-gradient(90deg, #38bdf8 0%, #3b82f6 35%, #f59e0b 75%, #ef4444 100%);
    box-shadow: 0 0 6px rgba(56, 189, 248, 0.35);
  }
  .weather-temp-range-dot {
    position: absolute;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 0 0 1.5px rgba(15, 23, 42, 0.4), 0 1px 3px rgba(0, 0, 0, 0.35);
    z-index: 2;
  }
  .weather-metrics-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    gap: 8px !important;
  }
  .weather-metric-card {
    min-height: 126px !important;
    padding: 10px 11px !important;
  }
  .weather-stage-card--metrics { color: #1e293b; }
  .weather-metric-heading { font-size: 12px; font-weight: 700; }
  .weather-metric-footer {
    font-size: 10.5px !important;
    letter-spacing: -0.2px;
    white-space: nowrap !important;
    gap: 2px !important;
    line-height: 1.3 !important;
  }
  .weather-metric-footer span {
    white-space: nowrap !important;
  }
  .weather-hourly-track { margin-inline: 0; }
  .weather-hourly-track > div:last-child { font-size: 13px; }
  .weather-hourly-track > div:last-child > div > span:last-child { font-size: 12px; }
  .weather-coords-dialog { max-height: 88vh; max-height: min(88dvh,640px); }
  :global(html.dark .weather-view) { background: #101c2b !important; }
  :global(html.dark .weather-stage-card--metrics) { color: #e2e8f0; }
  :global(html.dark .weather-location-badge), :global(html.dark .weather-mobile-scroll-hint) { color: #cbd5e1; }
  :global(html.dark .weather-quick-chip:not([aria-pressed="true"])) { background: #1e293b; border-color: #475569; color: #e2e8f0; }
  :global(html.dark .weather-search-input) { background: #1e293b; color: #f1f5f9; border-color: #475569; }
  :global(html.dark .weather-daily-list > li) { border-top-color: rgba(255, 255, 255, 0.1); }
  :global(html.dark .weather-daily-row) { color: #f1f5f9; }
  :global(html.dark .weather-daily-date > span), :global(html.dark .weather-daily-condition small) { color: #cbd5e1; }
  :global(html.dark .weather-temp-range-track) { background: rgba(255, 255, 255, 0.12); }
  :global(html.dark .weather-temp-range-bar) { box-shadow: 0 0 8px rgba(56, 189, 248, 0.45); }
  :global(html.dark .weather-temp-range-dot) { background: #ffffff; box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.9), 0 0 5px rgba(0, 0, 0, 0.7); }
  :global(html.dark .weather-daily-min) { color: #94a3b8; }
  :global(html.dark .weather-daily-max) { color: #f8fafc; }
}
@supports (-webkit-touch-callout: none) {
  @media (max-width: 960px) {
    .weather-view {
      -webkit-text-size-adjust: 100%;
      overscroll-behavior-y: contain;
      padding-bottom: calc(3.5rem + env(safe-area-inset-bottom, 24px)) !important;
    }
    .weather-ambient-light, .weather-puddle-container, .weather-rainfall { display: none; }
    .weather-live-card,
    .weather-hourly-card,
    .weather-trend-card,
    .weather-life-card,
    .weather-metric-card,
    .weather-aq-card,
    .weather-minutely-card {
      -webkit-backdrop-filter: blur(16px) saturate(160%) !important;
      backdrop-filter: blur(16px) saturate(160%) !important;
      border: 1px solid rgba(255, 255, 255, 0.65) !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7), 0 4px 18px rgba(15, 23, 42, 0.05) !important;
      transform: translateZ(0);
    }
    :global(html.dark .weather-live-card),
    :global(html.dark .weather-hourly-card),
    :global(html.dark .weather-trend-card),
    :global(html.dark .weather-life-card),
    :global(html.dark .weather-metric-card),
    :global(html.dark .weather-aq-card),
    :global(html.dark .weather-minutely-card) {
      border: 1px solid rgba(255, 255, 255, 0.1) !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 4px 18px rgba(0, 0, 0, 0.25) !important;
    }
    .weather-stage-card, .weather-live-main-icon { animation: none; }
  }
}
/* 天气保留天空渐变；阅读卡片提高不透明度，避免多层玻璃降低对比。 */
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .weather-view { --weather-reading-surface: rgba(255,255,255,.92); --weather-reading-text: #243449; --weather-reading-muted: #52637a; }
  html.dark .weather-view, .weather-view.weather-local-night {
    --weather-reading-surface: #172638;
    --weather-reading-text: #edf4ff;
    --weather-reading-muted: #b4c4d8;
  }
  html .weather-view .weather-stage-card:not(.weather-stage-card--live),
  html .weather-view .weather-metrics-grid .weather-metric-card {
    background: var(--weather-reading-surface) !important;
    color: var(--weather-reading-text);
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    box-shadow: var(--mobile-card-shadow) !important;
  }
  .weather-live-card {
    background: radial-gradient(ellipse at 100% 0, var(--mobile-glow-blue), transparent 72%), var(--weather-reading-surface) !important;
    box-shadow: var(--mobile-card-shadow) !important;
  }
  html .weather-view .weather-live-card.weather-stage-card {
    background: radial-gradient(ellipse at 100% 0, var(--mobile-glow-blue), transparent 72%), var(--weather-reading-surface) !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
  }
  .weather-view::before, .weather-view::after { animation: none; }
  html.dark .weather-view::before, html.dark .weather-view::after,
  .weather-view.weather-local-night::before, .weather-view.weather-local-night::after { opacity: .16; }
  .weather-ambient-light, .weather-sky-sheen { display: none; }
  .weather-quick-chip, .weather-locate-button { min-height: 44px !important; height: 44px !important; }
  .weather-location-badge, .weather-mobile-scroll-hint, .weather-daily-date > span,
  .weather-daily-condition small { font-size: 12px; color: var(--weather-reading-muted); }
  .weather-daily-row { grid-template-columns: 46px minmax(0, 1fr) minmax(92px, .85fr); gap: 6px; color: var(--weather-reading-text); }
  .weather-daily-min { color: var(--weather-reading-muted); }
  .weather-temp-range-track { min-width: 20px; }
  .weather-metric-heading { font-size: 14px; }
  .weather-observed-at { font-size: 12px; line-height: 1.5; opacity: 1; color: var(--weather-reading-muted); }
  .weather-metric-heading, .weather-metric-footer { opacity: 1; color: var(--weather-reading-muted); }
  .weather-metric-footer { font-size: 12px !important; line-height: 1.5 !important; white-space: normal !important; flex-wrap: wrap; }
  .weather-metric-footer span { white-space: normal !important; }
  .weather-hourly-scroll { touch-action: pan-x pan-y pinch-zoom; }
  .weather-view .text-slate-400 { color: var(--weather-reading-muted); }
  .weather-stage-card { animation-duration: 280ms; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .weather-view {
    height: 100%;
    max-height: 100%;
    max-width: none;
    min-height: 0;
    border-radius: 0;
    padding: 8px max(12px, env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)) !important;
    justify-content: flex-start;
    overflow-y: auto !important;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    background: var(--mobile-surface-soft, #f5f8fc) !important;
    --weather-reading-surface: var(--mobile-surface, #ffffff);
    --weather-reading-border: var(--mobile-border, #dce5ee);
  }
  :global(html.dark) .weather-view, .weather-view.weather-local-night {
    background: #17263a !important;
    --weather-reading-surface: #111d2e;
    --weather-reading-border: #314259;
  }
  .weather-content { flex: 0 0 auto; }
  .weather-hourly-scroll { scroll-padding-inline: 8px; }
  .weather-stage-card { border-radius: 16px !important; border-color: var(--weather-reading-border) !important; }
  .weather-coords-modal { padding: calc(12px + env(safe-area-inset-top)) 0 0 !important; }
  .weather-coords-dialog { max-height: 100%; overflow-y: auto; overscroll-behavior: contain; background: var(--mobile-surface, #ffffff); color: var(--mobile-text, #243449); }
  .weather-coords-dialog > * { flex-shrink: 0; }
  .weather-coords-fields { overflow: visible; }
  .weather-coords-dialog input, .weather-coords-dialog select { font-size: 16px !important; }
  .weather-coords-dialog button { min-height: 44px; }
}
@media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .weather-coords-modal { align-items: center !important; padding: 12px max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)) !important; }
  .weather-coords-dialog { width: min(600px, 100%); border-radius: 20px !important; padding: 16px !important; }
}

/* 双曲线与详细指南共享原有布局边界，消除 space-between 空白并按可用高度平滑自适应。 */
.weather-life-body { justify-content: flex-start !important; gap: 8px; }
.weather-life-body > * + * { margin-top: 0 !important; }
.weather-life-body > .weather-life-guide { min-width: 0; }
.weather-city-picker-dialog {
  position: fixed;
  inset: 0 0 auto;
  width: min(460px, calc(100% - 24px));
  max-height: calc(var(--weather-picker-viewport, 100dvh) - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  margin: max(12px, env(safe-area-inset-top)) auto 0;
  padding: 14px 16px 16px;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid #dbe4ef;
  border-radius: 20px;
  background: #f8fafc;
  color: #1e293b;
  box-shadow: 0 24px 80px rgb(15 23 42 / .28);
  --city-input-surface: #fff;
  --city-input-border: #94a3b8;
  --city-input-placeholder: #52637a;
}
.weather-city-picker-dialog::backdrop { background: rgb(15 23 42 / .52); }
.weather-city-picker-dialog .insight-dialog-header { margin-bottom: 10px; }
.weather-city-picker-dialog .weather-search-input {
  background: var(--city-input-surface) !important;
  border-color: var(--city-input-border);
  color: inherit;
  box-shadow: none !important;
}
.weather-city-picker-dialog .weather-search-input::placeholder { color: var(--city-input-placeholder); }
.weather-city-picker-dialog :is(button, input, .weather-search-result):focus-visible {
  outline: 2px solid var(--city-input-border);
  outline-offset: 2px;
}
.weather-city-picker-dialog .weather-search .absolute[role] {
  position: static;
  max-height: min(42dvh, 280px);
  box-shadow: none;
}
.weather-city-picker-dialog .weather-search:has(.absolute[role]) + .weather-quick-cities { display: none; }
.weather-city-picker-dialog .weather-quick-cities { margin-top: 12px; }
.weather-city-picker-dialog .weather-quick-chip { min-height: 44px !important; }
:global(html.dark .weather-city-picker-dialog) {
  background: #172638;
  color: #e2e8f0;
  border-color: #334155;
  color-scheme: dark;
  --city-input-surface: #0f172a;
  --city-input-border: #64748b;
  --city-input-placeholder: #b4c4d8;
}

.is-desktop-layout .weather-life-body {
  height: 100%;
  min-height: 0;
  padding: 10px 12px;
  gap: 5px;
  overflow: auto;
  container-type: size;
  container-name: weather-life;
}
@container weather-life (max-height: 238px) {
  .weather-life-guide :deep(.clothing-carry) { display: none; }
  .weather-life-guide :deep(.clothing-grid > div) { padding-block: 3px; }
}
@container weather-life (min-height: 370px) {
  .weather-life-body { padding: 13px 14px; gap: 8px; }
}

.weather-insight-dialog {
  box-sizing: border-box;
  width: min(540px, calc(100% - 24px));
  max-height: 88dvh;
  margin: auto;
  padding: 20px;
  border: 1px solid #dbe4ef;
  border-radius: 20px;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: #f8fafc;
  color: #1e293b;
  box-shadow: 0 24px 80px rgba(15, 23, 42, 0.28);
}
.weather-insight-dialog::backdrop { background: rgba(15, 23, 42, 0.52); }
.insight-dialog-header { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 16px; }
.insight-dialog-header h2 { margin: 0; font-size: 18px; font-weight: 700; }
.insight-dialog-header p { margin: 3px 0 0; font-size: 12px; color: #64748b; }
.insight-dialog-close {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  border: 1px solid #cbd5e1;
  background: transparent;
  font-size: 24px;
  cursor: pointer;
}
.alert-dialog-list { display: flex; flex-direction: column; gap: 12px; }
.alert-dialog-card {
  padding: 14px;
  border-radius: 14px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(255, 255, 255, 0.72);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.alert-dialog-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.alert-dialog-badge { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; }
.alert-dialog-top small { font-size: 11px; color: #64748b; }
.alert-dialog-card h3 { margin: 0; font-size: 15px; font-weight: 700; line-height: 1.4; }
.alert-dialog-time { margin: 0; font-size: 11.5px; color: #64748b; }
.alert-dialog-desc { margin: 0; font-size: 13px; line-height: 1.6; }
.alert-dialog-guide {
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(15, 118, 110, 0.08);
  font-size: 12.5px;
  line-height: 1.55;
}
.alert-dialog-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 28px 12px;
  color: #0f766e;
  text-align: center;
}
.alert-dialog-empty p { margin: 0; font-size: 14px; color: #475569; }
.day-dialog-body { display: flex; flex-direction: column; gap: 14px; }
.day-dialog-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.day-dialog-phase {
  padding: 12px;
  border-radius: 14px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(255, 255, 255, 0.7);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.day-dialog-phase > span { font-size: 11px; font-weight: 700; color: #64748b; }
.day-dialog-phase-main { display: flex; align-items: center; gap: 8px; }
.day-dialog-phase-main strong { font-size: 15px; font-weight: 700; }
.day-dialog-phase > small { font-size: 11.5px; color: #64748b; }
.day-dialog-metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.day-dialog-metric {
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(148, 163, 184, 0.12);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.day-dialog-metric span { font-size: 11px; color: #64748b; }
.day-dialog-metric strong { font-size: 13.5px; font-weight: 700; font-variant-numeric: tabular-nums; }

:global(html.dark .weather-insight-dialog) { background: #172638; color: #e2e8f0; border-color: #334155; color-scheme: dark; }
:global(html.dark .insight-dialog-header p),
:global(html.dark .alert-dialog-top small),
:global(html.dark .alert-dialog-time),
:global(html.dark .alert-dialog-empty p),
:global(html.dark .day-dialog-phase > span),
:global(html.dark .day-dialog-phase > small),
:global(html.dark .day-dialog-metric span) { color: #b4c4d8; }
:global(html.dark .insight-dialog-close) { border-color: #475569; color: #e2e8f0; }
:global(html.dark .alert-dialog-card),
:global(html.dark .day-dialog-phase) { background: rgba(15, 23, 42, 0.45); border-color: #334155; }
:global(html.dark .alert-dialog-empty) { color: #5eead4; }

@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .weather-insight-dialog {
    width: 100%;
    max-width: 720px;
    margin-bottom: 0;
    border-radius: 24px 24px 0 0;
    padding: 18px max(16px, env(safe-area-inset-right)) calc(18px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  }
}
</style>
