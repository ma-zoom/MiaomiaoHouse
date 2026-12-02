import { compareText } from "../utils/textDiff.js";
import { compareJson } from "../utils/jsonDiff.js";

self.onmessage = ({ data }) => {
  const { requestId, a, b, mode, options } = data;
  try {
    const result = mode === "json" ? compareJson(a, b, options) : compareText(a, b, options);
    self.postMessage({ requestId, result });
  } catch (error) {
    self.postMessage({ requestId, error: error?.message || "比较失败，请缩小内容后重试。" });
  }
};
