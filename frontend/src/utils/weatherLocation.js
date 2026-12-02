export function normalizeWeatherCoords(latitude, longitude) {
  if ([latitude, longitude].some(value => value == null || String(value).trim() === "")) return null;
  const lat = Number(latitude);
  const lon = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { latitude: lat, longitude: lon } : null;
}

export function shouldAutoLocateWeather(env = globalThis) {
  const device = env.navigator;
  if (/Android|iPhone|iPad|iPod/i.test(device?.userAgent || "") ||
      (device?.platform === "MacIntel" && device?.maxTouchPoints > 1)) return true;
  try {
    return !!env.matchMedia?.("(max-width: 820px), (hover: none) and (pointer: coarse) and (max-width: 960px) and (max-height: 500px)").matches;
  } catch { return false; }
}

// Capture synchronously so diagnostics never delay the user-initiated location request.
export function captureWeatherLocationContext(env = globalThis) {
  const read = fn => { try { return fn() ?? "unknown"; } catch { return "unavailable"; } };
  return {
    diagnosticVersion: 1,
    origin: read(() => env.location?.origin),
    standalone: read(() => !!env.navigator?.standalone || !!env.matchMedia?.("(display-mode: standalone)").matches),
    secureContext: read(() => env.isSecureContext),
    topLevel: read(() => env.self === env.top),
    geolocationSupported: read(() => !!env.navigator?.geolocation),
    geolocationPolicy: read(() => (env.document?.permissionsPolicy || env.document?.featurePolicy)?.allowsFeature("geolocation")),
    visibility: read(() => env.document?.visibilityState),
    userActivation: read(() => env.navigator?.userActivation?.isActive),
    userAgent: read(() => env.navigator?.userAgent)
  };
}

export function formatWeatherLocationDiagnostics(error) {
  if (!error?.diagnostics) return "";
  return JSON.stringify({
    ...error.diagnostics,
    errorCode: error.code ?? "unknown",
    errorName: error.name || "",
    errorMessage: error.message || ""
  }, null, 2);
}

// A single fresh browser location request per attempt; no third-party reverse lookup.
export function requestWeatherLocation({
  geolocation = globalThis.navigator?.geolocation,
  secure = globalThis.isSecureContext,
  deadlineMs = 45000
} = {}) {
  let cancel = () => {};
  const promise = new Promise((resolve, reject) => {
    const context = captureWeatherLocationContext();
    const startedAt = Date.now();
    const diagnosticError = (error, source) => ({
      code: error?.code ?? 2,
      name: error?.name || "",
      message: error?.message || "",
      diagnostics: { ...context, source, elapsedMs: Date.now() - startedAt }
    });
    if (!secure) return reject(diagnosticError({ code: "insecure" }, "preflight"));
    if (!geolocation) return reject(diagnosticError({ code: "unsupported" }, "preflight"));
    let settled = false;
    let timer;
    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      handler(value);
    };
    cancel = () => finish(reject, { code: "cancelled" });
    timer = setTimeout(() => finish(reject, diagnosticError({ code: 3 }, "deadline")), deadlineMs);
    try {
      geolocation.getCurrentPosition(position => {
        const coords = normalizeWeatherCoords(position.coords?.latitude, position.coords?.longitude);
        const accuracy = position.coords?.accuracy;
        finish(coords ? resolve : reject, coords ? { ...coords, ...(Number.isFinite(accuracy) && accuracy >= 0 ? { accuracy } : {}) } : { code: 2 });
      }, error => finish(reject, diagnosticError(error, "callback")), {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000
      });
    } catch (error) {
      finish(reject, diagnosticError({ code: error?.name === "SecurityError" ? 1 : 2, name: error?.name, message: error?.message }, "exception"));
    }
  });
  return { promise, cancel: () => cancel() };
}

export function weatherLocationErrorMessage(error, isIOS = false) {
  if (error?.code === "insecure") return "定位需要安全连接，请使用本站 HTTPS 域名打开，再点击“使用当前位置”。";
  if (error?.code === "unsupported") return "当前浏览器不支持定位，可在 Safari 中打开，或搜索城市查看天气。";
  if (error?.code === 1 && error?.diagnostics?.geolocationPolicy === false) return "当前页面的权限策略禁止定位，请展开定位诊断反馈此问题；可先搜索城市查看天气。";
  if (error?.code === 1 && isIOS && error?.diagnostics?.standalone === true) return "主屏幕应用的定位请求被拒绝。请检查“设置 → 隐私与安全性 → 定位服务 → 系统服务 → App 内网页浏览”是否开启；若仍失败，可复制定位诊断。";
  if (error?.code === 1) return isIOS
    ? "尚未允许定位。请在 iPhone“设置 → 隐私与安全性 → 定位服务”中检查 Safari 网站权限，并在 Safari 的本站网站设置中允许访问位置，再重试；也可搜索城市。"
    : "尚未允许定位，请在浏览器的本站权限设置中允许访问位置，再重试；也可搜索城市。";
  if (error?.code === 3) return "定位等待超时，请确认已回应位置授权提示，并检查网络与定位服务后重试；也可搜索城市。";
  return "暂时无法获取位置，请检查手机定位服务与网络后重试；也可搜索城市。";
}
