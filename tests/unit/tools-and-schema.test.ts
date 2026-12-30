import { describe, expect, test } from "vitest";
import {
  activeConversionModes,
  conversionPair,
  conversionUnits,
  effectiveConversionMode,
  isCalculatorToolKind,
  isLegacyConversionKind,
  isToolKind,
  validToolText,
} from "../../src/features/tools/toolSchema";
import {
  calculate,
  convertValue,
  numberText,
  tryCalculate,
  validCurrencyRates,
} from "../../src/features/tools/tools";

describe("toolSchema", () => {
  test("classifies tool and legacy conversion kinds", () => {
    expect(isToolKind("calculator")).toBe(true);
    expect(isToolKind("weather")).toBe(true);
    expect(isToolKind("currency")).toBe(true);
    expect(isToolKind("miniature")).toBe(false);
    expect(isLegacyConversionKind("distance")).toBe(true);
    expect(isLegacyConversionKind("calculator")).toBe(false);
    expect(isCalculatorToolKind("calculator")).toBe(true);
    expect(isCalculatorToolKind("temperature")).toBe(true);
    expect(isCalculatorToolKind("weather")).toBe(false);
  });

  test("resolves effective conversion modes and pairs with safe fallbacks", () => {
    expect(effectiveConversionMode("weather", JSON.stringify({ conversion: "distance" }))).toBe("none");
    expect(effectiveConversionMode("distance", "{}")).toBe("distance");
    expect(effectiveConversionMode("calculator", JSON.stringify({ conversion: "currency" }))).toBe("currency");
    expect(activeConversionModes("calculator", JSON.stringify({ conversions: ["currency", "distance"] }))).toEqual([
      "distance",
      "currency",
    ]);
    expect(activeConversionModes("temperature", "{}")).toEqual(["temperature"]);
    expect(
      conversionPair("distance", JSON.stringify({ from: "mi", to: "BAD" }), "distance"),
    ).toEqual({ from: "mi", to: "km" });
    expect(
      conversionPair(
        "calculator",
        JSON.stringify({ conversionUnits: { currency: { from: "EUR", to: "JPY" } } }),
        "currency",
      ),
    ).toEqual({ from: "EUR", to: "JPY" });
    expect(conversionUnits("temperature")).toEqual(["C", "F"]);
    expect(conversionUnits("none")).toEqual([]);
  });

  test("validToolText accepts valid tool states and rejects malformed inputs", () => {
    expect(
      validToolText(
        "calculator",
        JSON.stringify({
          expression: "1 + 2",
          history: ["1 + 2 = 3"],
          conversions: ["distance", "temperature"],
          conversionUnits: { distance: { from: "m", to: "km" } },
        }),
      ),
    ).toBe(true);
    expect(
      validToolText(
        "weather",
        JSON.stringify({ city: "Tokyo", latitude: 35.68, longitude: 139.69 }),
      ),
    ).toBe(true);

    expect(validToolText("calculator", "not-json")).toBe(false);
    expect(validToolText("calculator", "[]")).toBe(false);
    expect(validToolText("calculator", JSON.stringify({ unknown: 1 }))).toBe(false);
    expect(validToolText("calculator", JSON.stringify({ history: Array(9).fill("1") }))).toBe(false);
    expect(validToolText("calculator", JSON.stringify({ conversions: ["distance", "distance"] }))).toBe(false);
    expect(validToolText("weather", JSON.stringify({ conversions: ["distance"] }))).toBe(false);
    expect(validToolText("weather", JSON.stringify({ latitude: 95 }))).toBe(false);
    expect(validToolText("weather", JSON.stringify({ longitude: -181 }))).toBe(false);
    expect(validToolText("distance", JSON.stringify({ from: "USD" }))).toBe(false);
    expect(
      validToolText(
        "calculator",
        JSON.stringify({ conversionUnits: { distance: { from: "m", to: "USD" } } }),
      ),
    ).toBe(false);
  });
});

describe("tools arithmetic & conversion", () => {
  test("calculate evaluates arithmetic, precedence, Unicode operators, constants, and functions", () => {
    expect(calculate("2 + 3 × 4")).toBe(14);
    expect(calculate("(10 − 4) ÷ 2")).toBe(3);
    expect(calculate("-2^3")).toBe(-8);
    expect(calculate("50% * 200")).toBe(100);
    expect(calculate("sqrt(16) + abs(-5) + log(100)")).toBe(11);
    expect(calculate("sin(0) + cos(0)")).toBe(1);
    expect(calculate("ln(e)")).toBeCloseTo(1, 10);
    expect(calculate("π")).toBeCloseTo(Math.PI, 10);
    expect(numberText(1 / 3)).toBe("0.333333333333");
    expect(numberText(NaN)).toBe("—");
  });

  test("calculate rejects injection, malformed expressions, and excessive nesting", () => {
    expect(() => calculate("alert(1)")).toThrow();
    expect(() => calculate("1/0")).toThrow();
    expect(() => calculate("(1+2")).toThrow();
    expect(() => calculate("(".repeat(85) + "1" + ")".repeat(85))).toThrow();
    expect(Number.isNaN(tryCalculate(" "))).toBe(true);
    expect(Number.isNaN(tryCalculate("2 + * 3"))).toBe(true);
  });

  test("convertValue and validCurrencyRates handle temperature, distance, and currency", () => {
    expect(convertValue("temperature", 0, "C", "F")).toBe(32);
    expect(convertValue("temperature", -40, "F", "C")).toBe(-40);
    expect(convertValue("temperature", 25, "C", "C")).toBe(25);
    expect(convertValue("distance", 1, "mi", "m")).toBeCloseTo(1609.344, 6);
    expect(convertValue("currency", 10, "USD", "CNY", 7.25)).toBeCloseTo(72.5, 6);
    expect(Number.isNaN(convertValue("currency", 10, "USD", "CNY"))).toBe(true);
    expect(convertValue("currency", 10, "USD", "USD")).toBe(10);

    expect(
      validCurrencyRates({ base: "USD", date: "2026-10-28", rates: { CNY: 7.25 } }, "USD"),
    ).toBe(true);
    expect(
      validCurrencyRates({ base: "EUR", date: "2026-10-28", rates: { CNY: 7.25 } }, "USD"),
    ).toBe(false);
    expect(
      validCurrencyRates({ base: "USD", date: "bad-date", rates: { CNY: 7.25 } }, "USD"),
    ).toBe(false);
    expect(
      validCurrencyRates({ base: "USD", date: "2026-10-28", rates: { CNY: -1 } }, "USD"),
    ).toBe(false);
  });
});
