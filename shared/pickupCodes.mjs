// 码用字符串保存，避免丢掉前导零。自动识别从严，手动校对可保留短码或长码。
export const pickupBatchLimit = 100;
export const pickupNameLimit = 120;

export function normalizePickupCode(value) {
  return value.normalize("NFKC").trim().replace(/[‐‑‒–—−]/g, "-");
}

export function validPickupCode(code) {
  return code.length <= 40 && /\d/.test(code) && /^[A-Za-z\d]+(?:-[A-Za-z\d]+)*$/.test(code);
}

function candidate(token) {
  return validPickupCode(token) && token.length <= 20 &&
    !/^\d{4}-\d{1,2}-\d{1,2}$/.test(token) &&
    (/^\d+$/.test(token) ? /^\d{4,8}$/.test(token) : (token.match(/\d/g) || []).length >= 2);
}

export function parsePickupText(text) {
  return text.split(/[\r\n;；]+/).map(line => line.trim()).filter(Boolean).map(source => {
    const unknown = { source, code: "", name: "", review: true };
    const tokens = source.replace(/^(?:取件码|取货码|提货码)\s*[:：]?\s*/, "")
      .split(/[\s,，:：]+/).filter(Boolean);
    const codes = tokens.map(normalizePickupCode);
    const indexes = codes.flatMap((value, i) => candidate(value) ? [i] : []);
    if (indexes.length !== 1 || /手机号(?:码)?|尾号|联系电话|运单号|订单号|验证码|(?:^|\D)1\d{10}(?:\D|$)/.test(source)) return unknown;
    const index = indexes[0];
    if (index !== 0 && index !== codes.length - 1) return unknown;
    const name = tokens.filter((_, i) => i !== index).join(" ");
    return { source, code: codes[index], name, review: name.length > pickupNameLimit };
  });
}

export function previewPickups(text, existing) {
  const seen = new Set(existing.map(row => row.code.toUpperCase()));
  return parsePickupText(text).map(row => {
    const key = row.code.toUpperCase();
    const duplicate = !!key && seen.has(key);
    seen.add(key);
    return { ...row, duplicate, selected: !row.review && !duplicate };
  });
}
