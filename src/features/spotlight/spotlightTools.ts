import {
  CURRENCIES,
  DISTANCES,
  calculate,
  numberText,
  tryCalculate,
  type ActiveConversionMode,
} from "../tools/tools";

export type SpotlightCalcResult = {
  expression: string;
  normalized: string;
  value: number;
  formatted: string;
};

export type SpotlightConversionQuery = {
  mode: ActiveConversionMode;
  amount: number;
  amountText: string;
  from: string;
  to: string;
  rawExpression: string;
};

const CURRENCY_SET = new Set(CURRENCIES.map((c) => c.toUpperCase()));
const CURRENCY_ALIASES: Record<string, string> = {
  rmb: "CNY",
  "¥": "CNY",
  "￥": "CNY",
  人民币: "CNY",
  元: "CNY",
  "$": "USD",
  美元: "USD",
  美金: "USD",
  "€": "EUR",
  欧元: "EUR",
  "£": "GBP",
  英镑: "GBP",
  日元: "JPY",
  日圆: "JPY",
  港币: "HKD",
  港元: "HKD",
  新元: "SGD",
  新加坡元: "SGD",
  韩元: "KRW",
  澳元: "AUD",
  加元: "CAD",
  瑞郎: "CHF",
  瑞士法郎: "CHF",
  泰铢: "THB",
  卢比: "INR",
  新西兰元: "NZD",
  纽币: "NZD",
  马币: "MYR",
  林吉特: "MYR",
};

const DISTANCE_SET = new Set(Object.keys(DISTANCES).map((u) => u.toLowerCase()));
const DISTANCE_ALIASES: Record<string, string> = {
  毫米: "mm",
  millimeter: "mm",
  millimeters: "mm",
  厘米: "cm",
  centimeter: "cm",
  centimeters: "cm",
  米: "m",
  meter: "m",
  meters: "m",
  千米: "km",
  公里: "km",
  kilometer: "km",
  kilometers: "km",
  英寸: "in",
  inch: "in",
  inches: "in",
  英尺: "ft",
  foot: "ft",
  feet: "ft",
  码: "yd",
  yard: "yd",
  yards: "yd",
  英里: "mi",
  mile: "mi",
  miles: "mi",
  海里: "nmi",
  nauticalmile: "nmi",
};

const TEMP_ALIASES: Record<string, "C" | "F"> = {
  c: "C",
  "°c": "C",
  "℃": "C",
  celsius: "C",
  centigrade: "C",
  摄氏度: "C",
  摄氏: "C",
  f: "F",
  "°f": "F",
  "℉": "F",
  fahrenheit: "F",
  华氏度: "F",
  华氏: "F",
};

function resolveUnit(
  raw: string,
): { mode: ActiveConversionMode; unit: string } | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const upper = cleaned.toUpperCase();
  const lower = cleaned.toLowerCase();

  if (TEMP_ALIASES[lower]) {
    return { mode: "temperature", unit: TEMP_ALIASES[lower] };
  }
  if (TEMP_ALIASES[cleaned]) {
    return { mode: "temperature", unit: TEMP_ALIASES[cleaned] };
  }
  if (CURRENCY_SET.has(upper)) {
    return { mode: "currency", unit: upper };
  }
  if (CURRENCY_ALIASES[lower]) {
    return { mode: "currency", unit: CURRENCY_ALIASES[lower] };
  }
  if (CURRENCY_ALIASES[cleaned]) {
    return { mode: "currency", unit: CURRENCY_ALIASES[cleaned] };
  }
  if (DISTANCE_SET.has(lower)) {
    return { mode: "distance", unit: lower };
  }
  if (DISTANCE_ALIASES[lower]) {
    return { mode: "distance", unit: DISTANCE_ALIASES[lower] };
  }
  if (DISTANCE_ALIASES[cleaned]) {
    return { mode: "distance", unit: DISTANCE_ALIASES[cleaned] };
  }
  return null;
}

export function isKnownUnitToken(raw: string): boolean {
  return resolveUnit(raw) !== null;
}

function normalizeAmountExpression(raw: string): string {
  return raw
    .trim()
    .replaceAll(",", "")
    .replaceAll("，", "")
    .replaceAll("＋", "+")
    .replaceAll("－", "-")
    .replaceAll("（", "(")
    .replaceAll("）", ")")
    .replaceAll("×", "*")
    .replaceAll("÷", "/")
    .replaceAll("−", "-");
}

const CONVERSION_CONNECTOR_RE =
  /^(.+?)\s*([^\d\s()+\-*/^%.,，]+?)\s*(?:to|in|->|=>|→|=|转|换成|转为|成|换)\s*([^\s()+\-*/^%]+)$/i;
const CONVERSION_SPACE_RE =
  /^([+-]?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+))\s*([^\d\s()+\-*/^%.,，]+?)\s+([^\s()+\-*/^%]+)$/i;

export function parseConversionQuery(
  rawQuery: string,
): SpotlightConversionQuery | null {
  const trimmed = rawQuery.trim();
  if (!trimmed || trimmed.length > 160) return null;

  const tryMatch = (match: RegExpMatchArray | null) => {
    if (!match) return null;
    const rawAmount = match[1].trim();
    const rawFrom = match[2].trim();
    const rawTo = match[3].trim();
    const fromInfo = resolveUnit(rawFrom);
    const toInfo = resolveUnit(rawTo);
    if (!fromInfo || !toInfo || fromInfo.mode !== toInfo.mode) return null;

    const normalizedAmount = normalizeAmountExpression(rawAmount);
    if (!normalizedAmount) return null;
    const amount = tryCalculate(normalizedAmount);
    if (!Number.isFinite(amount)) return null;

    return {
      mode: fromInfo.mode,
      amount,
      amountText: numberText(amount),
      from: fromInfo.unit,
      to: toInfo.unit,
      rawExpression: trimmed,
    };
  };

  return (
    tryMatch(trimmed.match(CONVERSION_CONNECTOR_RE)) ??
    tryMatch(trimmed.match(CONVERSION_SPACE_RE))
  );
}

export function formatConversionOutput(
  query: SpotlightConversionQuery,
  value: number,
): string {
  if (!Number.isFinite(value)) return "—";
  if (query.mode === "currency") {
    const abs = Math.abs(value);
    if (abs >= 1000) {
      return value.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
    if (abs >= 1) {
      return Number(value.toFixed(4)).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      });
    }
    return Number(value.toPrecision(6)).toString();
  }
  return numberText(value);
}

export function conversionUnitDisplay(
  mode: ActiveConversionMode,
  unit: string,
): string {
  return mode === "temperature" ? `°${unit}` : unit;
}

const MATH_SIGNAL_RE = /[+\-*/×÷−^%()]|\b(?:sqrt|abs|sin|cos|tan|log|ln|pi)\b|π/i;
const MATH_ALLOWED_RE = /^[0-9a-zA-Z\s.+\-*/×÷−^%(),，π]+$/;

export function evaluateSpotlightCalc(
  rawQuery: string,
  options?: { explicit?: boolean },
): SpotlightCalcResult | null {
  const trimmed = rawQuery.trim();
  if (!trimmed || trimmed.length > 240) return null;
  if (parseConversionQuery(trimmed)) return null;

  const hasLeadingEq = trimmed.startsWith("=") || trimmed.startsWith("＝");
  const explicit = hasLeadingEq || Boolean(options?.explicit);
  let expr = trimmed;
  if (hasLeadingEq) expr = expr.slice(1).trim();
  if (expr.endsWith("=") || expr.endsWith("＝")) {
    expr = expr.slice(0, -1).trim();
  }
  if (!expr) return null;

  const normalized = expr
    .replaceAll("＋", "+")
    .replaceAll("－", "-")
    .replaceAll("（", "(")
    .replaceAll("）", ")")
    .replaceAll("×", "*")
    .replaceAll("÷", "/")
    .replaceAll("−", "-")
    .replaceAll("，", "");

  if (!MATH_ALLOWED_RE.test(normalized)) return null;
  if (!explicit && !MATH_SIGNAL_RE.test(normalized)) return null;

  // Reject pure bare words like "sin" or "pi" unless explicit / prefixed with "=" or paired with numbers/ops
  if (
    !explicit &&
    !/\d/.test(normalized) &&
    !/[+\-*/^%()]/.test(normalized)
  ) {
    return null;
  }

  try {
    const value = calculate(normalized);
    if (!Number.isFinite(value)) return null;
    const formatted = numberText(value);
    if (!explicit && formatted === normalized.trim()) return null;
    return {
      expression: expr,
      normalized,
      value,
      formatted,
    };
  } catch {
    return null;
  }
}
