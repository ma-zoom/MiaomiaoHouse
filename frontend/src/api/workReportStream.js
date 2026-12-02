// A briefing may require several model calls. Heartbeats keep the request alive;
// a result is usable only after the server's explicit completed event.
export async function streamWorkReport(token, id, input, signal, onProgress) {
  const response = await fetch(
    `${import.meta.env.VITE_API_BASE_URL || ""}/api/doc-schedule/work-reports/${id}/generate`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
      signal,
    },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const error = Object.assign(
      new Error(data?.message || `生成请求失败 (${response.status})`),
      { status: response.status },
    );
    if (response.status === 401)
      window.dispatchEvent(
        new CustomEvent("ma-light-app:auth-expired", {
          detail: { token, message: error.message },
        }),
      );
    throw error;
  }
  if (!response.body) throw new Error("服务器没有返回生成结果，原稿已保留。");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "",
    result = null;
  const accept = (block) => {
    const text = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!text) return;
    let event;
    try {
      event = JSON.parse(text);
    } catch {
      throw new Error("生成结果传输异常，原稿已保留，请重试。");
    }
    if (event.type === "error")
      throw Object.assign(new Error(event.message), { code: event.code });
    if (event.type === "progress" || event.type === "preview")
      onProgress?.(event);
    if (event.type === "completed" && event.item) result = { item: event.item };
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || "";
      for (const block of blocks) accept(block);
      if (done) {
        if (buffer.trim()) accept(buffer);
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
  if (!result) throw new Error("生成连接提前中断，原稿已保留，请重试。");
  return result;
}
