import { readToolCache, saveToolCache, toolJson } from "./toolData";
import { DISTANCES, type ActiveConversionMode } from "./toolSchema";
export * from "./toolSchema";
export const numberText = (value: number) =>
  Number.isFinite(value) ? Number(value.toPrecision(12)).toString() : "—";

export function tryCalculate(input: string): number {
  if (!input.trim()) return NaN;
  try {
    return calculate(input);
  } catch {
    return NaN;
  }
}

export function convertValue(
  mode: ActiveConversionMode,
  value: number,
  from: string,
  to: string,
  rate?: number,
): number {
  if (!Number.isFinite(value)) return NaN;
  if (mode === "temperature") {
    if (from === to) return value;
    return from === "C" ? (value * 9) / 5 + 32 : ((value - 32) * 5) / 9;
  }
  if (mode === "distance") {
    const f = DISTANCES[from as keyof typeof DISTANCES];
    const t = DISTANCES[to as keyof typeof DISTANCES];
    if (!f || !t) return NaN;
    return (value * f) / t;
  }
  return from === to ? value : rate === undefined ? NaN : value * rate;
}

// Small expression parser: pasted expressions never execute JavaScript.
export function calculate(input: string): number {
  const source = input
    .replaceAll("×", "*")
    .replaceAll("÷", "/")
    .replaceAll("−", "-")
    .replaceAll("π", "pi")
    .toLowerCase();
  if (source.length > 2000) throw Error("表达式过长");
  const tokens =
    source.match(
      /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z]+|[()+*/%^\-]|\S/g,
    ) || [];
  let at = 0,
    depth = 0;
  const primary = (): number => {
    if (++depth > 80) throw Error("表达式过深");
    let value: number;
    const token = tokens[at++];
    if (token === "(") {
      value = expression();
      if (tokens[at++] !== ")") throw Error("缺少右括号");
    } else if (token === "pi" || token === "e")
      value = token === "pi" ? Math.PI : Math.E;
    else if (/^(sqrt|abs|sin|cos|tan|log|ln)$/.test(token || "")) {
      if (tokens[at++] !== "(") throw Error("函数需要括号");
      const arg = expression();
      if (tokens[at++] !== ")") throw Error("缺少右括号");
      const functions: Record<string, (n: number) => number> = {
        sqrt: Math.sqrt,
        abs: Math.abs,
        sin: Math.sin,
        cos: Math.cos,
        tan: Math.tan,
        log: Math.log10,
        ln: Math.log,
      };
      value = functions[token](arg);
    } else if (/^(?:\d|\.)/.test(token || "")) value = Number(token);
    else throw Error("表达式无效");
    while (tokens[at] === "%") {
      at++;
      value /= 100;
    }
    depth--;
    return value;
  };
  const power = (): number => {
    const left = primary();
    return tokens[at] === "^" ? (at++, left ** unary()) : left;
  };
  const unary = (): number =>
    tokens[at] === "+"
      ? (at++, unary())
      : tokens[at] === "-"
        ? (at++, -unary())
        : power();
  const term = (): number => {
    let value = unary();
    while (["*", "/"].includes(tokens[at])) {
      const op = tokens[at++],
        right = unary();
      value = op === "*" ? value * right : value / right;
    }
    return value;
  };
  const expression = (): number => {
    let value = term();
    while (["+", "-"].includes(tokens[at])) {
      const op = tokens[at++],
        right = term();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  };
  const value = expression();
  if (at !== tokens.length || !Number.isFinite(value))
    throw Error("无法计算，请检查表达式");
  return value;
}

export type CurrencyRates = {
  base: string;
  date: string;
  rates: Record<string, number>;
};

export function validCurrencyRates(
  data: unknown,
  base: string,
): data is CurrencyRates {
  if (!data || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  return (
    record.base === base &&
    typeof record.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(record.date) &&
    Boolean(record.rates) &&
    typeof record.rates === "object" &&
    !Array.isArray(record.rates) &&
    Object.values(record.rates as Record<string, unknown>).every(
      (v) => typeof v === "number" && Number.isFinite(v) && v > 0,
    )
  );
}

export async function fetchCurrencyRates(
  base: string,
  signal: AbortSignal,
  force = false,
): Promise<{ data: CurrencyRates; stale: boolean }> {
  const key = "rates:" + base;
  const stored = readToolCache<CurrencyRates>(key);
  const cached = validCurrencyRates(stored?.data, base) ? stored : undefined;
  if (!force && cached && Date.now() - cached.saved < 3600000) {
    return { data: cached.data, stale: false };
  }
  try {
    const data = await toolJson(
      `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}`,
      signal,
    );
    if (!validCurrencyRates(data, base)) throw Error("汇率数据无效");
    saveToolCache(key, data);
    return { data, stale: false };
  } catch (err) {
    if (signal.aborted) throw err;
    if (cached) return { data: cached.data, stale: true };
    throw err;
  }
}
