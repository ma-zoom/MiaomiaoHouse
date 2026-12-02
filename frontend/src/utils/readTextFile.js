export const MAX_DIFF_BYTES = 1024 * 1024;

export function textByteLength(text) {
  return new TextEncoder().encode(String(text)).byteLength;
}

export function validateTextInput(text) {
  if (textByteLength(text) > MAX_DIFF_BYTES) throw new Error("单侧内容不能超过 1 MB，请缩小内容后重试。");
}

export async function readTextFile(file, encoding = "auto") {
  if (!file || typeof file.arrayBuffer !== "function") throw new Error("请选择一个文本文件。");
  if (file.size > MAX_DIFF_BYTES) throw new Error("单个文件不能超过 1 MB。");
  if (/\.(?:pdf|docx?|xlsx?|pptx?|zip|7z|rar|png|jpe?g|gif|webp|exe|dll)$/i.test(file.name || "")) {
    throw new Error("该文件不是支持的文本文件，请选择文本、JSON、日志或代码文件。");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let actualEncoding = encoding;
  if (encoding === "auto") {
    actualEncoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  }
  let text;
  try {
    text = new TextDecoder(actualEncoding, { fatal: true }).decode(bytes);
  } catch {
    throw new Error("文件解码失败。请切换为 GBK 或 UTF-16 编码重试，或重新选择文件。");
  }
  if (/[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/.test(text)) {
    throw new Error("文件包含二进制控制字符，无法作为文本比较。");
  }
  validateTextInput(text);
  return { text, name: file.name || "文本文件", encoding: actualEncoding, bytes: file.size };
}
