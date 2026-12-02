const NETWORK_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ENETUNREACH", "EHOSTUNREACH", "EPIPE"]);
const TIMEOUT_CODES = new Set(["ETIMEDOUT", "ESOCKETTIMEDOUT", "ERR_SOCKET_CONNECTION_TIMEOUT", "UND_ERR_CONNECT_TIMEOUT"]);
const DNS_CODES = new Set(["ENOTFOUND", "EAI_AGAIN"]);
const TLS_CODES = new Set(["CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "ERR_TLS_CERT_ALTNAME_INVALID"]);

function serviceHost(endpoint) {
  try {
    const host = new URL(endpoint).hostname;
    if (host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com"
      || host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com")) return host;
  } catch { /* 只返回已知厂商域名，绝不记录完整订阅地址。 */ }
  return "unknown";
}

function errorChain(error) {
  const nodes = [];
  const queue = [error];
  const seen = new Set();
  while (queue.length && nodes.length < 16) {
    const item = queue.shift();
    if (!item || typeof item !== "object" || seen.has(item)) continue;
    seen.add(item); nodes.push(item);
    if (item.cause) queue.push(item.cause);
    if (Array.isArray(item.errors)) queue.push(...item.errors.slice(0, 8));
  }
  return nodes;
}

// 返回有限、可公开的诊断字段，不回显原始响应、URL、密钥、JWT 或异常堆栈。
export function describeWebPushError(error, endpoint) {
  const host = serviceHost(endpoint);
  const target = host === "fcm.googleapis.com" ? "Chrome 推送服务"
    : host.endsWith(".push.apple.com") ? "Apple 推送服务"
      : host.endsWith(".notify.windows.com") ? "Windows 推送服务" : "设备推送服务";
  const value = Number(error?.statusCode);
  const upstreamStatus = Number.isInteger(value) && value >= 400 && value <= 599 ? value : null;
  const base = { serviceHost: host, upstreamStatus, retryable: false, subscriptionExpired: false, httpStatus: 502 };
  const failure = (code, message, extra = {}) => ({ ...base, code, message, ...extra });
  if (upstreamStatus === 404 || upstreamStatus === 410) {
    return failure("PUSH_SUBSCRIPTION_EXPIRED", "设备订阅已失效，请关闭后重新开启本设备通知。", { subscriptionExpired: true, httpStatus: 410 });
  }
  if (upstreamStatus === 401 || upstreamStatus === 403) {
    // 不能向前端返回 HTTP 401，否则会被当作本站登录失效。
    return failure("PUSH_AUTH_REJECTED", `${target}拒绝了推送身份验证（HTTP ${upstreamStatus}）。请检查服务器推送密钥及时间；若更换过密钥，请关闭后重新开启本设备通知。`);
  }
  if (upstreamStatus === 429) return failure("PUSH_RATE_LIMITED", `${target}请求过于频繁，请稍后重试。`, { retryable: true, httpStatus: 503 });
  if (upstreamStatus >= 500) return failure("PUSH_PROVIDER_UNAVAILABLE", `${target}返回 HTTP ${upstreamStatus}，请稍后重试。`, { retryable: true, httpStatus: 503 });
  if (upstreamStatus) return failure("PUSH_REQUEST_REJECTED", `${target}拒绝通知请求（HTTP ${upstreamStatus}），请联系管理员检查推送配置。`);

  const nodes = errorChain(error);
  const codeIn = (codes) => nodes.find((item) => codes.has(item.code))?.code;
  const timeout = codeIn(TIMEOUT_CODES);
  // web-push 3.6.7 的超时异常只有固定 message，没有 code。
  if (timeout || nodes.some((item) => item.message === "Socket timeout")) {
    return failure("PUSH_NETWORK_TIMEOUT", `服务器连接${target}超时，请检查服务器到推送服务的出站网络。`, { errorCode: timeout || "ETIMEDOUT", retryable: true, httpStatus: 504 });
  }
  const dns = codeIn(DNS_CODES);
  if (dns) return failure("PUSH_DNS_ERROR", `服务器无法解析${target}地址，请检查服务器 DNS。`, { errorCode: dns, retryable: dns === "EAI_AGAIN" });
  const tls = codeIn(TLS_CODES);
  if (tls) return failure("PUSH_TLS_ERROR", `服务器与${target}的安全连接校验失败，请检查服务器时间和证书。`, { errorCode: tls });
  const network = codeIn(NETWORK_CODES);
  if (network) return failure("PUSH_NETWORK_ERROR", `服务器无法连接${target}，请检查服务器网络、防火墙或代理设置。`, { errorCode: network, retryable: true });
  if (nodes.some((item) => ["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND"].includes(item.code))) {
    return failure("PUSH_LIBRARY_LOAD_FAILED", "服务器无法加载推送依赖，请联系管理员检查安装。", { httpStatus: 503 });
  }
  if (error?.status === 400) return failure("PUSH_SUBSCRIPTION_INVALID", "设备订阅数据不正确，请关闭后重新开启本设备通知。");
  return failure("PUSH_SEND_FAILED", "推送发送失败，请联系管理员查看后端推送诊断日志。");
}

export function logWebPushFailure(logger, context, failure) {
  logger.warn?.("设备推送失败", {
    context, code: failure.code, serviceHost: failure.serviceHost,
    upstreamStatus: failure.upstreamStatus, errorCode: failure.errorCode || null,
    retryable: failure.retryable
  });
}
