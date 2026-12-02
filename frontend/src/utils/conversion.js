const COMMON_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
const UPPER_DIGITS = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"];
const COMMON_SMALL_UNITS = ["", "十", "百", "千"];
const UPPER_SMALL_UNITS = ["", "拾", "佰", "仟"];
const BIG_UNITS = ["", "万", "亿", "兆"];

export const weightUnits = [
  { key: "kg", label: "千克 (kg)", kilograms: 1 },
  { key: "g", label: "克 (g)", kilograms: 0.001 },
  { key: "mg", label: "毫克 (mg)", kilograms: 0.000001 },
  { key: "t", label: "吨 (t)", kilograms: 1000 },
  { key: "jin", label: "市斤", kilograms: 0.5 },
  { key: "liang", label: "市两", kilograms: 0.05 },
  { key: "lb", label: "磅 (lb)", kilograms: 0.45359237 },
  { key: "oz", label: "盎司 (oz)", kilograms: 0.028349523125 }
];

export function convertWeight(value, fromKey, toKey) {
  const amount = Number(value);
  const from = weightUnits.find((unit) => unit.key === fromKey);
  const to = weightUnits.find((unit) => unit.key === toKey);

  if (!Number.isFinite(amount) || !from || !to) {
    return null;
  }

  return (amount * from.kilograms) / to.kilograms;
}

export function formatConversionNumber(value, maximumFractionDigits = 10) {
  if (!Number.isFinite(value)) {
    return "";
  }

  return new Intl.NumberFormat("zh-CN", {
    maximumFractionDigits,
    useGrouping: true
  }).format(value);
}

function sectionToChinese(section, digits, smallUnits) {
  let result = "";
  let unitIndex = 0;
  let zeroPending = false;

  while (section > 0) {
    const digit = section % 10;

    if (digit === 0) {
      if (result) {
        zeroPending = true;
      }
    } else {
      result = `${digits[digit]}${smallUnits[unitIndex]}${zeroPending ? "零" : ""}${result}`;
      zeroPending = false;
    }

    section = Math.floor(section / 10);
    unitIndex += 1;
  }

  return result;
}

function integerToChinese(integerText, digits, smallUnits) {
  const normalized = integerText.replace(/^0+(?=\d)/, "");

  if (normalized === "0") {
    return digits[0];
  }

  const sections = [];
  for (let end = normalized.length; end > 0; end -= 4) {
    sections.push(Number(normalized.slice(Math.max(0, end - 4), end)));
  }

  let result = "";
  let zeroPending = false;

  for (let index = sections.length - 1; index >= 0; index -= 1) {
    const section = sections[index];

    if (section === 0) {
      if (result) {
        zeroPending = true;
      }
      continue;
    }

    if (result && (zeroPending || section < 1000)) {
      result += "零";
    }

    result += `${sectionToChinese(section, digits, smallUnits)}${BIG_UNITS[index]}`;
    zeroPending = false;
  }

  return result;
}

function parseDecimalText(value) {
  const text = String(value ?? "").trim().replace(/,/g, "");
  const match = text.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);

  if (!match || match[2].length > 16) {
    return null;
  }

  return {
    negative: match[1] === "-",
    integer: match[2].replace(/^0+(?=\d)/, ""),
    decimal: match[3] || ""
  };
}

export function numberToChinese(value) {
  const parsed = parseDecimalText(value);

  if (!parsed) {
    return null;
  }

  let result = integerToChinese(parsed.integer, COMMON_DIGITS, COMMON_SMALL_UNITS);
  if (result.startsWith("一十")) {
    result = result.slice(1);
  }

  if (parsed.decimal) {
    result += `点${Array.from(parsed.decimal, (digit) => COMMON_DIGITS[Number(digit)]).join("")}`;
  }

  return parsed.negative && result !== "零" ? `负${result}` : result;
}

export function numberToChineseUpper(value) {
  const parsed = parseDecimalText(value);

  if (!parsed) {
    return null;
  }

  let result = integerToChinese(parsed.integer, UPPER_DIGITS, UPPER_SMALL_UNITS);
  if (parsed.decimal) {
    result += `点${Array.from(parsed.decimal, (digit) => UPPER_DIGITS[Number(digit)]).join("")}`;
  }

  return parsed.negative && result !== "零" ? `负${result}` : result;
}

export function numberToRmbUpper(value) {
  const parsed = parseDecimalText(value);

  if (!parsed || parsed.negative) {
    return null;
  }

  const decimalDigits = `${parsed.decimal}000`;
  let cents = Number(decimalDigits.slice(0, 2));
  let integer = parsed.integer;

  if (Number(decimalDigits[2]) >= 5) {
    cents += 1;
  }

  if (cents === 100) {
    integer = (BigInt(integer) + 1n).toString();
    cents = 0;
  }

  const decimal = String(cents).padStart(2, "0");

  if (integer.length > 16) {
    return null;
  }

  let result = `${integerToChinese(integer, UPPER_DIGITS, UPPER_SMALL_UNITS)}元`;
  const jiao = Number(decimal[0]);
  const fen = Number(decimal[1]);

  if (jiao === 0 && fen === 0) {
    return `${result}整`;
  }

  if (jiao > 0) {
    result += `${UPPER_DIGITS[jiao]}角`;
  } else if (fen > 0) {
    result += "零";
  }

  if (fen > 0) {
    result += `${UPPER_DIGITS[fen]}分`;
  }

  return result;
}

export function convertIntegerBases(value, sourceBase) {
  const original = String(value ?? "").trim().replace(/_/g, "");
  const negative = original.startsWith("-");
  let unsigned = negative || original.startsWith("+") ? original.slice(1) : original;

  if (sourceBase === 2) {
    unsigned = unsigned.replace(/^0b/i, "");
  } else if (sourceBase === 16) {
    unsigned = unsigned.replace(/^0x/i, "");
  }

  const patterns = {
    2: /^[01]+$/,
    10: /^\d+$/,
    16: /^[\da-f]+$/i
  };

  if (!patterns[sourceBase]?.test(unsigned)) {
    return null;
  }

  try {
    const magnitude =
      sourceBase === 2
        ? BigInt(`0b${unsigned}`)
        : sourceBase === 16
          ? BigInt(`0x${unsigned}`)
          : BigInt(unsigned);
    const parsed = negative ? -magnitude : magnitude;

    return {
      binary: parsed.toString(2),
      decimal: parsed.toString(10),
      hexadecimal: parsed.toString(16).toUpperCase()
    };
  } catch {
    return null;
  }
}
