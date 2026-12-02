import { diffArrays } from "diff";
import { createScanner, parseTree, printParseErrorCode, SyntaxKind } from "jsonc-parser";
import { appendRow, beginChange, createDiffContext, createResult, finishChange, finishResult, highlightPair, lineStarts, sourcePosition } from "./diffModel.js";
import { validateTextInput } from "./readTextFile.js";

// Decimal identity without converting IDs, coefficients or exponents to Number.
export function canonicalNumber(raw) {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match) throw new Error("无法读取 JSON 数字。");
  if ((match[4] || "").length > 100) throw new Error("数字指数过长，请切换文本模式比较。");
  let digits = (match[2] + (match[3] || "")).replace(/^0+/, "");
  if (!digits) return "0";
  let exponent = BigInt(match[4] || "0") - BigInt((match[3] || "").length);
  const zeros = /0+$/.exec(digits)?.[0].length || 0;
  if (zeros) { digits = digits.slice(0, -zeros); exponent += BigInt(zeros); }
  return `${match[1]}${digits}e${exponent}`;
}

function pathFor(path, key) {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}

function hashText(text, hash = 2166136261) {
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

function parseDocument(text, side, context) {
  validateTextInput(text);
  const starts = lineStarts(text);
  function fail(message, offset = 0) {
    const pos = sourcePosition(starts, offset);
    throw new Error(`${side}：第 ${pos.line} 行，第 ${pos.column} 列，${message}`);
  }
  const scanner = createScanner(text, true);
  let depth = 0, tokens = 0, token;
  while ((token = scanner.scan()) !== SyntaxKind.EOF) {
    if (++tokens % 256 === 0) context.check();
    if (token === SyntaxKind.OpenBraceToken || token === SyntaxKind.OpenBracketToken) {
      if (++depth > 64) fail("JSON 嵌套超过 64 层，请切换文本模式。", scanner.getTokenOffset());
    } else if (token === SyntaxKind.CloseBraceToken || token === SyntaxKind.CloseBracketToken) depth--;
  }
  context.check();
  const errors = [];
  const root = parseTree(text, errors, { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false });
  if (errors.length || !root) {
    const error = errors[0];
    fail(`JSON 格式不合法（${error ? printParseErrorCode(error.error) : "空内容"}），可切回文本模式。`, error?.offset || 0);
  }
  let count = 0;
  function prepare(node) {
    context.check();
    if (++count > 40000) fail("JSON 节点超过 4 万个，请分段比较。", node.offset);
    node.sourceLine = sourcePosition(starts, node.offset).line;
    let hash = hashText(node.type);
    if (node.type === "object") {
      node.members = new Map();
      for (const property of node.children || []) {
        const [keyNode, valueNode] = property.children;
        const key = keyNode.value;
        if (node.members.has(key)) fail(`对象包含重复键 ${JSON.stringify(key)}，请使用文本模式核对。`, keyNode.offset);
        valueNode.keyOffset = keyNode.offset;
        node.members.set(key, valueNode);
      }
      node.keys = [...node.members.keys()].sort();
      for (const key of node.keys) {
        const child = node.members.get(key);
        prepare(child);
        hash = hashText(`${key.length}:${key}:${child.fingerprint};`, hash);
      }
    } else if (node.type === "array") {
      for (const child of node.children || []) { prepare(child); hash = hashText(`${child.fingerprint};`, hash); }
    } else {
      node.atom = node.type === "number" ? canonicalNumber(text.slice(node.offset, node.offset + node.length)) : JSON.stringify(node.value);
      hash = hashText(node.atom, hash);
    }
    node.fingerprint = hash;
  }
  prepare(root);
  return { root, text, starts, line: 0 };
}

function sameNode(a, b, context) {
  context.check();
  if (a.type !== b.type || a.fingerprint !== b.fingerprint) return false;
  // A hash is only a fast rejection, never the proof of equality.
  if (a.type === "object") {
    return a.keys.length === b.keys.length && a.keys.every((key, i) => key === b.keys[i] && sameNode(a.members.get(key), b.members.get(key), context));
  }
  if (a.type === "array") {
    return a.children.length === b.children.length && a.children.every((child, i) => sameNode(child, b.children[i], context));
  }
  return a.atom === b.atom;
}

export function compareJson(aText, bText, options = {}) {
  const context = createDiffContext(options);
  const result = createResult("json");
  const aDoc = parseDocument(aText, "原内容 A", context);
  const bDoc = parseDocument(bText, "对比内容 B", context);
  function cell(doc, node, text, offset = node.keyOffset ?? node.offset) {
    return { text, line: ++doc.line, sourceLine: sourcePosition(doc.starts, offset).line, offset: node.offset, length: node.length };
  }
  function rendered(doc, node, level = 0, prefix = "", comma = "") {
    context.check();
    const indent = "  ".repeat(level);
    if (node.type !== "object" && node.type !== "array") {
      const value = node.type === "number" ? doc.text.slice(node.offset, node.offset + node.length) : JSON.stringify(node.value);
      return [cell(doc, node, `${indent}${prefix}${value}${comma}`)];
    }
    const object = node.type === "object";
    const rows = [cell(doc, node, `${indent}${prefix}${object ? "{" : "["}`)];
    const children = object ? node.keys.map(key => [key, node.members.get(key)]) : node.children.map((child, i) => [i, child]);
    for (let i = 0; i < children.length; i++) {
      const [key, child] = children[i];
      rows.push(...rendered(doc, child, level + 1, object ? `${JSON.stringify(key)}: ` : "", i + 1 < children.length ? "," : ""));
    }
    rows.push(cell(doc, node, `${indent}${object ? "}" : "]"}${comma}`, node.offset + node.length - 1));
    return rows;
  }
  function changed(a, b, level, prefixA, prefixB, commaA, commaB, pathA, pathB) {
    const change = beginChange(result, {
      type: !a ? "add" : !b ? "remove" : a.type !== b.type ? "type" : "modify",
      path: b ? pathB : pathA, pathA: a ? pathA : null, pathB: b ? pathB : null,
      aSourceLine: a?.sourceLine ?? null, bSourceLine: b?.sourceLine ?? null,
      aOffset: a?.offset ?? null, aLength: a?.length ?? 0,
      bOffset: b?.offset ?? null, bLength: b?.length ?? 0
    });
    const ar = a ? rendered(aDoc, a, level, prefixA, commaA) : [];
    const br = b ? rendered(bDoc, b, level, prefixB, commaB) : [];
    for (let i = 0; i < Math.max(ar.length, br.length); i++) {
      context.check();
      const ac = ar[i] || null, bc = br[i] || null;
      if (ac && bc) highlightPair(ac, bc, context, result);
      appendRow(result, ac, bc, ac && bc ? "modify" : ac ? "remove" : "add", change.id);
    }
    finishChange(result, change);
  }
  function walk(a, b, level = 0, prefixA = "", prefixB = "", commaA = "", commaB = "", pathA = "$", pathB = "$") {
    context.check();
    if (!a || !b || a.type !== b.type) return changed(a, b, level, prefixA, prefixB, commaA, commaB, pathA, pathB);
    if (a.type !== "object" && a.type !== "array") {
      if (!sameNode(a, b, context)) return changed(a, b, level, prefixA, prefixB, commaA, commaB, pathA, pathB);
      appendRow(result, rendered(aDoc, a, level, prefixA, commaA)[0], rendered(bDoc, b, level, prefixB, commaB)[0]);
      return;
    }
    const object = a.type === "object", indent = "  ".repeat(level);
    appendRow(result, cell(aDoc, a, `${indent}${prefixA}${object ? "{" : "["}`), cell(bDoc, b, `${indent}${prefixB}${object ? "{" : "["}`));
    if (object) {
      const keys = [...new Set([...a.keys, ...b.keys])].sort();
      const aLast = a.keys.at(-1), bLast = b.keys.at(-1);
      for (const key of keys) {
        walk(a.members.get(key), b.members.get(key), level + 1, `${JSON.stringify(key)}: `, `${JSON.stringify(key)}: `,
          key === aLast ? "" : ",", key === bLast ? "" : ",", pathFor(pathA, key), pathFor(pathB, key));
      }
    } else {
      const parts = diffArrays(a.children, b.children, { comparator: (left, right) => sameNode(left, right, context), timeout: context.remaining(), maxEditLength: 10000 });
      if (!parts) throw new Error("JSON 数组差异过大或计算超时，请切回文本模式或分段比较。");
      let ai = 0, bi = 0, removed = [], added = [];
      function visit(ac, bc, ax, bx) {
        walk(ac, bc, level + 1, "", "", ax + 1 < a.children.length ? "," : "", bx + 1 < b.children.length ? "," : "", `${pathA}[${ax}]`, `${pathB}[${bx}]`);
      }
      function flush() {
        for (let i = 0; i < Math.max(removed.length, added.length); i++) visit(removed[i]?.node, added[i]?.node, removed[i]?.index ?? ai, added[i]?.index ?? bi);
        removed = []; added = [];
      }
      for (const part of parts) {
        if (part.removed) { for (let i = 0; i < part.count; i++) removed.push({ node: a.children[ai], index: ai++ }); }
        else if (part.added) { for (let i = 0; i < part.count; i++) added.push({ node: b.children[bi], index: bi++ }); }
        else { flush(); for (let i = 0; i < part.count; i++) { visit(a.children[ai], b.children[bi], ai, bi); ai++; bi++; } }
      }
      flush();
    }
    appendRow(result, cell(aDoc, a, `${indent}${object ? "}" : "]"}${commaA}`, a.offset + a.length - 1), cell(bDoc, b, `${indent}${object ? "}" : "]"}${commaB}`, b.offset + b.length - 1));
  }
  walk(aDoc.root, bDoc.root);
  return finishResult(result);
}
