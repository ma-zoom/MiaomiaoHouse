// Read an unfinished JSON response without evaluating it. Incomplete string
// values are useful for a provisional preview; only strict JSON is committed.
export function readPartialWorkReportJson(input) {
  const text = String(input || "");
  let index = text.indexOf("{");
  if (index < 0) return null;
  const whitespace = () => {
    while (/\s/.test(text[index] || "") && index < text.length) index++;
  };
  function string() {
    index++;
    let value = "";
    while (index < text.length) {
      const character = text[index++];
      if (character === '"') return { value, complete: true };
      if (character !== "\\") {
        if (index === text.length && /[\uD800-\uDBFF]/.test(character)) break;
        value += character;
        continue;
      }
      if (index >= text.length) break;
      const escape = text[index++];
      if (escape === "u") {
        const hex = text.slice(index, index + 4);
        if (!/^[0-9a-f]{4}$/i.test(hex)) break;
        value += String.fromCharCode(parseInt(hex, 16));
        index += 4;
      } else {
        const escapes = {
          '"': '"',
          "\\": "\\",
          "/": "/",
          b: "\b",
          f: "\f",
          n: "\n",
          r: "\r",
          t: "\t",
        };
        if (!Object.hasOwn(escapes, escape)) break;
        value += escapes[escape];
      }
    }
    return { value: value.replace(/[\uD800-\uDBFF]$/, ""), complete: false };
  }
  function value(depth = 0) {
    if (depth > 25) return undefined;
    whitespace();
    if (text[index] === '"') return string().value;
    if (text[index] === "{") {
      const object = Object.create(null);
      index++;
      while (index < text.length) {
        whitespace();
        if (text[index] === "}") {
          index++;
          break;
        }
        if (text[index] !== '"') break;
        const key = string();
        if (!key.complete) break;
        whitespace();
        if (text[index++] !== ":") break;
        const before = index;
        const item = value(depth + 1);
        if (item !== undefined) object[key.value] = item;
        if (index === before) break;
        whitespace();
        if (text[index] === ",") index++;
        else if (text[index] !== "}") break;
      }
      return object;
    }
    if (text[index] === "[") {
      const array = [];
      index++;
      while (index < text.length) {
        whitespace();
        if (text[index] === "]") {
          index++;
          break;
        }
        const before = index;
        const item = value(depth + 1);
        if (item !== undefined) array.push(item);
        if (index === before) break;
        whitespace();
        if (text[index] === ",") index++;
        else if (text[index] !== "]") break;
      }
      return array;
    }
    const literal = /^(true|false|null|-?\d+(?:\.\d+)?)/.exec(
      text.slice(index),
    );
    if (literal) {
      index += literal[0].length;
      return JSON.parse(literal[0]);
    }
    return undefined;
  }
  try {
    return value();
  } catch {
    return null;
  }
}

export function workReportTextBlocks(text, titles = []) {
  const knownTitles = new Set(titles);
  return String(text || "")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      const clean = line.trim();
      if (index === 0) return { kind: "title", text: clean };
      if (/^(范围|纳入日报)[：:]/.test(clean))
        return { kind: "subtitle", text: clean };
      if (/^[一二三四五六七八九十]+、/.test(clean) || knownTitles.has(clean))
        return { kind: "heading", text: clean };
      const status =
        /^(已完成|持续推进|工作记录|重点进展|进度)[：:]\s*(.*)$/.exec(clean);
      if (status)
        return {
          kind: status[1] === "进度" ? "meta" : "status",
          label: status[1],
          text: status[2],
        };
      const item = /^\d+[.、]\s*(.*)$/.exec(clean);
      return {
        kind: item ? "item" : "paragraph",
        text: item ? item[1] : clean,
      };
    });
}
