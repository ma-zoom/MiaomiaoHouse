import { diffArrays } from "diff";
import { appendRow, beginChange, createDiffContext, createResult, finishChange, finishResult, highlightPair } from "./diffModel.js";
import { validateTextInput } from "./readTextFile.js";

function lines(text) {
  const normalized = text.replace(/\r\n?/g, "\n");
  const tokens = normalized.match(/[^\n]*\n|[^\n]+$/g) || [];
  if (tokens.length > 80000) throw new Error("单侧超过 8 万行，请分段比较。");
  return tokens.map((token, index) => ({
    text: token.endsWith("\n") ? token.slice(0, -1) : token,
    token, line: index + 1, sourceLine: index + 1, noFinalNewline: !token.endsWith("\n")
  }));
}

function newlineKind(text) {
  const kinds = new Set((text.match(/\r\n|\r|\n/g) || []).map(value => value === "\r\n" ? "CRLF" : value === "\r" ? "CR" : "LF"));
  return [...kinds].sort().join(" / ") || "无换行";
}

export function compareText(aText, bText, options = {}) {
  validateTextInput(aText);
  validateTextInput(bText);
  const context = createDiffContext(options);
  const result = createResult("text");
  const a = lines(aText), b = lines(bText);
  if (newlineKind(aText) !== newlineKind(bText)) result.warnings.push(`换行风格：A ${newlineKind(aText)}，B ${newlineKind(bText)}；已忽略换行风格差异。`);
  const key = cell => options.ignoreTrailingWhitespace
    ? cell.text.replace(/[ \t]+$/g, "") + (cell.noFinalNewline ? "" : "\n") : cell.token;
  context.check();
  const parts = diffArrays(a.map(key), b.map(key), { timeout: context.remaining(), maxEditLength: 25000 });
  if (!parts) throw new Error("差异量过大或计算超时，请缩小内容后重试。");
  let ai = 0, bi = 0, removed = [], added = [];
  function flush() {
    if (!removed.length && !added.length) return;
    const change = beginChange(result, {
      type: removed.length && added.length ? "modify" : added.length ? "add" : "remove",
      aSourceLine: removed[0]?.sourceLine ?? null,
      bSourceLine: added[0]?.sourceLine ?? null
    });
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      context.check();
      const ac = removed[i] ? { ...removed[i] } : null;
      const bc = added[i] ? { ...added[i] } : null;
      if (ac && bc) highlightPair(ac, bc, context, result);
      appendRow(result, ac, bc, ac && bc ? "modify" : ac ? "remove" : "add", change.id);
    }
    finishChange(result, change);
    removed = []; added = [];
  }
  for (const part of parts) {
    context.check();
    if (part.removed) { removed.push(...a.slice(ai, ai + part.count)); ai += part.count; }
    else if (part.added) { added.push(...b.slice(bi, bi + part.count)); bi += part.count; }
    else {
      flush();
      for (let i = 0; i < part.count; i++) appendRow(result, a[ai++], b[bi++]);
    }
  }
  flush();
  return finishResult(result);
}
