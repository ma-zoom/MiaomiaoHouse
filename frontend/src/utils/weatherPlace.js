import { computed, onScopeDispose, ref, watch } from "vue";

export function useWeatherPlace({ city, token, scope, request, addressRequest }) {
  const place = ref(null), placeKey = ref(""), loading = ref(false);
  const address = ref(null), addressKey = ref("");
  let controller, timer, revision = 0, requestKey = "";
  const coordinateSystem = computed(() => city.value?.coordinateSystem || (city.value?.isDeviceLocation ? "wgs84" : "gcj02"));
  const key = computed(() => !city.value?.isLocationFallback && (city.value?.isManual || city.value?.isDeviceLocation) ? JSON.stringify([token(), scope(), city.value.latitude, city.value.longitude, coordinateSystem.value, city.value.isDeviceLocation ? city.value.accuracy : null]) : "");
  async function refresh() {
    const value = key.value;
    if (value === requestKey && loading.value) return;
    const version = ++revision;
    controller?.abort(); clearTimeout(timer); place.value = null; placeKey.value = ""; address.value = null; addressKey.value = ""; loading.value = false;
    if (!value || !token()) return;
    requestKey = value;
    loading.value = true;
    controller = new AbortController(); timer = setTimeout(() => controller.abort(), 7000);
    const selected = { ...city.value }, session = token(), system = coordinateSystem.value, signal = controller.signal;
    const current = () => version === revision && value === key.value;
    const run = call => { try { return Promise.resolve(call()); } catch (error) { return Promise.reject(error); } };
    try {
      await Promise.allSettled([
        run(() => request(session, selected.latitude, selected.longitude, signal)).then(data => {
          if (current() && data?.status === "available" && data.location?.name && Math.abs(data.latitude - selected.latitude) < .001 && Math.abs(data.longitude - selected.longitude) < .001) { place.value = data.location; placeKey.value = value; }
        }),
        ...(addressRequest ? [run(() => addressRequest(session, selected.latitude, selected.longitude, { coordinateSystem: system, accuracy: selected.isDeviceLocation ? selected.accuracy : undefined }, signal)).then(data => {
          if (current() && data?.status === "available" && data.coordinateSystem === system && data.address?.name && Math.abs(data.latitude - selected.latitude) < .000001 && Math.abs(data.longitude - selected.longitude) < .000001) { address.value = data.address; addressKey.value = value; }
        })] : [])
      ]);
    } catch { /* Region lookup must not block coordinate weather. */ }
    finally { if (version === revision) { clearTimeout(timer); loading.value = false; } }
  }
  watch(key, () => { void refresh(); }, { immediate: true });
  onScopeDispose(() => { revision++; controller?.abort(); clearTimeout(timer); });
  const display = computed(() => {
    const selected = city.value;
    if (selected.isLocationFallback) {
      return {
        title: ["当前位置", "定位位置", "坐标位置", ""].includes(selected.name) ? "上次位置" : selected.name,
        badge: selected.isPreviousLocation ? "上次位置" : "默认城市",
        address: [selected.admin1, selected.country].filter(value => value && !["手动输入", "自定义"].includes(value)).join(" · "),
        accuracy: "", provider: "", note: ""
      };
    }
    const coordinateMode = selected.isManual || selected.isDeviceLocation;
    const validPlace = place.value && placeKey.value === key.value && key.value;
    const detailed = addressKey.value === key.value && key.value ? address.value : null;
    const alias = selected.isManual && !["坐标位置", "定位位置", "当前位置", ""].includes(selected.name) ? selected.name : "";
    const title = coordinateMode ? alias || detailed?.name || (validPlace ? place.value.name : selected.isDeviceLocation ? "当前位置" : "坐标位置") : selected.name;
    // 手机摘要优先展示市、区和街道。低精度定位只使用服务端已筛选的地区范围。
    const placeParts = validPlace ? [place.value.admin1, place.value.admin2, place.value.name] : [];
    const regionParts = detailed?.context
      ? detailed.context.split(" · ").filter(part => part !== detailed.admin1 || part === detailed.admin2)
      : placeParts;
    const region = [...new Set(regionParts.filter(part => part && part !== title))].join(" · ");
    const addressText = detailed ? [alias && alias !== detailed.name ? detailed.name : "", detailed.fullAddress].filter(Boolean).join(" · ") : [...new Set(placeParts.filter(Boolean))].join(" · ");
    const accuracy = selected.isDeviceLocation && Number.isFinite(selected.accuracy) ? (selected.accuracy >= 1000 ? `定位精度约 ${Math.round(selected.accuracy / 100) / 10}km` : `定位精度约 ${Math.round(selected.accuracy)}m`) : "";
    return {
      title,
      region,
      badge: coordinateMode ? selected.isDeviceLocation ? "设备定位" : "手动坐标" : [selected.admin1, selected.country].filter(Boolean).join(" · "),
      address: coordinateMode ? addressText || (loading.value ? "正在识别所在位置…" : "地区名称暂未获取") : "",
      accuracy,
      provider: detailed ? "高德地图" : "",
      note: detailed?.approximate ? "当前定位精度较低，仅显示大致位置" : detailed?.nearby ? "这是坐标附近的位置，未确认位于该小区内" : detailed ? "位置名称由地图解析，天气仍为所在地预报" : ""
    };
  });
  return { display, refresh };
}
