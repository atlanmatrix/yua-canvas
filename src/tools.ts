import { GAME_KINDS, isGameKind, validGame } from "./relaxGames";
import { readToolCache, saveToolCache, toolJson } from "./toolData";
export const GENERAL_TOOL_KINDS = ["calculator", "weather"] as const;
export const LEGACY_CONVERSION_TOOL_KINDS = ["distance", "temperature", "currency"] as const;
export const TOOL_KINDS = [...GENERAL_TOOL_KINDS, ...LEGACY_CONVERSION_TOOL_KINDS, ...GAME_KINDS] as const;
export type ToolKind = (typeof TOOL_KINDS)[number];
export const CONVERSION_MODES = ["none", "distance", "temperature", "currency"] as const;
export type ConversionMode = (typeof CONVERSION_MODES)[number];
export const ACTIVE_CONVERSION_MODES = ["distance", "temperature", "currency"] as const;
export type ActiveConversionMode = (typeof ACTIVE_CONVERSION_MODES)[number];
export const CONVERSION_MODE_NAMES: Record<ConversionMode, string> = {
  none: "不转换",
  distance: "距离单位转换",
  temperature: "摄氏度 / 华氏度",
  currency: "汇率计算",
};
export const CONVERSION_SHORT_NAMES: Record<ActiveConversionMode, string> = {
  distance: "距离",
  temperature: "温度",
  currency: "汇率",
};
export type ConversionUnitPair = { from: string; to: string };
export const CONVERSION_DEFAULTS: Record<ActiveConversionMode, ConversionUnitPair> = {
  distance: { from: "m", to: "km" },
  temperature: { from: "C", to: "F" },
  currency: { from: "USD", to: "CNY" },
};
export const TOOL_NAMES: Record<ToolKind, string> = {
  calculator: "计算器",
  currency: "汇率计算",
  temperature: "摄氏度 / 华氏度",
  distance: "距离单位转换",
  weather: "天气",
  minesweeper: "扫雷",
  snake: "贪吃蛇",
  "2048": "2048",
};
export const isToolKind = (kind: string): kind is ToolKind =>
  (TOOL_KINDS as readonly string[]).includes(kind);
export const isLegacyConversionKind = (kind: string): kind is ActiveConversionMode =>
  (LEGACY_CONVERSION_TOOL_KINDS as readonly string[]).includes(kind);
export const isCalculatorToolKind = (kind: string): boolean =>
  kind === "calculator" || isLegacyConversionKind(kind);
export type ToolState = {
  expression?: string;
  history?: string[];
  conversions?: ActiveConversionMode[];
  conversionUnits?: Partial<Record<ActiveConversionMode, ConversionUnitPair>>;
  conversion?: ConversionMode;
  amount?: string;
  from?: string;
  to?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
};
export const CURRENCIES = [
  "USD",
  "CNY",
  "EUR",
  "GBP",
  "JPY",
  "HKD",
  "AUD",
  "CAD",
  "CHF",
  "SGD",
  "KRW",
  "NZD",
  "INR",
  "THB",
  "MYR",
  "IDR",
  "PHP",
  "BRL",
  "MXN",
  "ZAR",
  "SEK",
  "NOK",
  "DKK",
  "PLN",
  "CZK",
  "HUF",
  "RON",
  "TRY",
  "ILS",
  "ISK",
];
export const DISTANCES = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  in: 0.0254,
  ft: 0.3048,
  yd: 0.9144,
  mi: 1609.344,
  nmi: 1852,
};
export function conversionUnits(mode: ConversionMode): readonly string[] {
  if (mode === "currency") return CURRENCIES;
  if (mode === "distance") return Object.keys(DISTANCES);
  if (mode === "temperature") return ["C", "F"];
  return [];
}
export function toolState(text: string): ToolState {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}
export function effectiveConversionMode(
  kind: string,
  textOrState?: string | ToolState,
): ConversionMode {
  if (!isCalculatorToolKind(kind)) return "none";
  const state =
    typeof textOrState === "string" ? toolState(textOrState) : textOrState;
  if (
    state?.conversion &&
    (CONVERSION_MODES as readonly string[]).includes(state.conversion)
  ) {
    return state.conversion;
  }
  return isLegacyConversionKind(kind) ? kind : "none";
}
export function activeConversionModes(
  kind: string,
  textOrState?: string | ToolState,
): ActiveConversionMode[] {
  if (!isCalculatorToolKind(kind)) return [];
  const state =
    typeof textOrState === "string" ? toolState(textOrState) : textOrState;
  if (Array.isArray(state?.conversions)) {
    return ACTIVE_CONVERSION_MODES.filter((m) =>
      state.conversions!.includes(m),
    );
  }
  if (state?.conversion) {
    return isLegacyConversionKind(state.conversion) ? [state.conversion] : [];
  }
  return isLegacyConversionKind(kind) ? [kind] : [];
}
export function conversionPair(
  kind: string,
  textOrState: string | ToolState | undefined,
  mode: ActiveConversionMode,
): ConversionUnitPair {
  const units = conversionUnits(mode);
  const defaults = CONVERSION_DEFAULTS[mode];
  const state =
    typeof textOrState === "string" ? toolState(textOrState) : textOrState;
  const saved = state?.conversionUnits?.[mode];
  const legacyMatch =
    state?.conversion === mode || (!state?.conversion && kind === mode);
  const rawFrom = saved?.from ?? (legacyMatch ? state?.from : undefined);
  const rawTo = saved?.to ?? (legacyMatch ? state?.to : undefined);
  return {
    from: rawFrom && units.includes(rawFrom) ? rawFrom : defaults.from,
    to: rawTo && units.includes(rawTo) ? rawTo : defaults.to,
  };
}
export function validToolText(kind: ToolKind, text: unknown): boolean {
  if (typeof text !== "string" || text.length > 16000) return false;
  let state: ToolState;
  try {
    state = JSON.parse(text);
  } catch {
    return false;
  }
  if (isGameKind(kind)) return validGame(kind, state);
  if (!state || typeof state !== "object" || Array.isArray(state)) return false;
  if (
    Object.keys(state).some(
      (k) =>
        ![
          "expression",
          "history",
          "conversions",
          "conversionUnits",
          "conversion",
          "amount",
          "from",
          "to",
          "city",
          "latitude",
          "longitude",
        ].includes(k),
    )
  )
    return false;
  for (const key of ["expression", "amount", "city"] as const)
    if (
      state[key] !== undefined &&
      (typeof state[key] !== "string" || state[key]!.length > 2000)
    )
      return false;
  if (
    state.history !== undefined &&
    (!Array.isArray(state.history) ||
      state.history.length > 8 ||
      state.history.some((s) => typeof s !== "string" || s.length > 2500))
  )
    return false;
  if (
    state.conversions !== undefined &&
    (!isCalculatorToolKind(kind) ||
      !Array.isArray(state.conversions) ||
      state.conversions.length > ACTIVE_CONVERSION_MODES.length ||
      new Set(state.conversions).size !== state.conversions.length ||
      state.conversions.some(
        (m) => !(ACTIVE_CONVERSION_MODES as readonly string[]).includes(m),
      ))
  )
    return false;
  if (state.conversionUnits !== undefined) {
    if (
      !isCalculatorToolKind(kind) ||
      !state.conversionUnits ||
      typeof state.conversionUnits !== "object" ||
      Array.isArray(state.conversionUnits)
    )
      return false;
    for (const [mode, pair] of Object.entries(state.conversionUnits)) {
      if (!(ACTIVE_CONVERSION_MODES as readonly string[]).includes(mode))
        return false;
      const units = conversionUnits(mode as ActiveConversionMode);
      if (
        !pair ||
        typeof pair !== "object" ||
        Array.isArray(pair) ||
        Object.keys(pair).some((k) => k !== "from" && k !== "to") ||
        typeof pair.from !== "string" ||
        typeof pair.to !== "string" ||
        !units.includes(pair.from) ||
        !units.includes(pair.to)
      )
        return false;
    }
  }
  if (
    state.conversion !== undefined &&
    (!isCalculatorToolKind(kind) ||
      !(CONVERSION_MODES as readonly string[]).includes(state.conversion))
  )
    return false;
  if (
    state.latitude !== undefined &&
    (!Number.isFinite(state.latitude) || Math.abs(state.latitude) > 90)
  )
    return false;
  if (
    state.longitude !== undefined &&
    (!Number.isFinite(state.longitude) || Math.abs(state.longitude) > 180)
  )
    return false;
  const units = conversionUnits(effectiveConversionMode(kind, state));
  if ([state.from, state.to].some((v) => v !== undefined && !units.includes(v)))
    return false;
  return true;
}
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
