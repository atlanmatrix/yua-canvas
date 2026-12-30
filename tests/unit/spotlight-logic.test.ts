import { describe, expect, test, vi } from "vitest";

vi.hoisted(() => {
  if (typeof globalThis.document === "undefined") {
    vi.stubGlobal("document", {
      createElement: () => ({
        getContext: () => ({
          font: "",
          measureText: (s: string) => ({ width: s.length * 8 }),
        }),
      }),
    });
  }
  if (typeof globalThis.indexedDB === "undefined") {
    vi.stubGlobal("indexedDB", {
      open: () => ({}),
    });
  }
});

vi.mock("../../src/i18n", () => ({
  t: (s: string) => s,
  locale: () => "zh-CN",
  getPreferences: () => ({
    language: "zh",
    theme: "system",
    defaultDocFormat: "txt",
    defaultDocSize: "medium",
    defaultViewMode: "canvas",
  }),
}));

import {
  computeInlineCompletion,
  matchSlashCommands,
  parseSlashInput,
} from "../../src/features/spotlight/spotlightCommands";
import {
  canvasDistance,
  collectSpotlightItems,
  cropSnippet,
  fuzzyMatchLine,
  highlightRangesForText,
  mergeRanges,
  searchSpotlight,
} from "../../src/features/spotlight/spotlightSearch";
import {
  conversionUnitDisplay,
  evaluateSpotlightCalc,
  formatConversionOutput,
  parseConversionQuery,
} from "../../src/features/spotlight/spotlightTools";
import type { Board } from "../../src/data";

describe("spotlightCommands", () => {
  test("parses slash picker, active, unknown, and filesystem paths", () => {
    expect(parseSlashInput("/")).toEqual({
      phase: "command-picker",
      leadingSpace: "",
      rawToken: "",
    });
    expect(parseSlashInput("/Users/alice/project")).toBeNull();
    const active = parseSlashInput("/calc 1+2");
    expect(active?.phase).toBe("command-active");
    if (active?.phase === "command-active") {
      expect(active.arg).toBe("1+2");
    }
    expect(parseSlashInput("/nonexistent foo")?.phase).toBe("command-unknown");
  });

  test("fuzzy matches commands and computes inline completion", () => {
    const matches = matchSlashCommands("cal");
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].command.name).toBeDefined();
    const picker = parseSlashInput("/c");
    const completion = computeInlineCompletion("/c", picker, matches[0].command);
    expect(completion).not.toBeNull();
  });
});

describe("spotlightTools", () => {
  test("parses conversion queries and formats outputs", () => {
    const dist = parseConversionQuery("10 km to mi");
    expect(dist).toMatchObject({ mode: "distance", amount: 10, from: "km", to: "mi" });
    expect(formatConversionOutput(dist!, 6.213712)).toBe("6.213712");
    expect(conversionUnitDisplay("temperature", "C")).toBe("°C");

    const curr = parseConversionQuery("100 USD 转 CNY");
    expect(curr).toMatchObject({ mode: "currency", amount: 100, from: "USD", to: "CNY" });
    expect(formatConversionOutput(curr!, 1234.567)).toBe("1,234.57");
    expect(parseConversionQuery("10 km to USD")).toBeNull();
  });

  test("evaluates arithmetic expressions while skipping conversion queries", () => {
    expect(evaluateSpotlightCalc("= 12 * 3")?.formatted).toBe("36");
    expect(evaluateSpotlightCalc("42", { explicit: true })?.value).toBe(42);
    expect(evaluateSpotlightCalc("42")).toBeNull();
    expect(evaluateSpotlightCalc("10 km to mi")).toBeNull();
  });
});

describe("spotlightSearch", () => {
  test("computes canvas distance, range merges, fuzzy matches, and snippets", () => {
    expect(canvasDistance(["a", "b"], ["a", "b"])).toBe(0);
    expect(canvasDistance(["a", "b"], ["a"])).toBe(1);
    expect(canvasDistance(["a", "b"], ["c"])).toBe(3);

    expect(mergeRanges([[4, 6], [1, 3], [3, 5]])).toEqual([[1, 6]]);
    expect(fuzzyMatchLine("发布里程碑计划", "里计")).not.toBeNull();
    expect(highlightRangesForText("Hello world hello", "hello")).toEqual([
      [0, 5],
      [12, 17],
    ]);

    const snippet = cropSnippet("x".repeat(120) + "TARGET" + "y".repeat(60), [[120, 126]], 40);
    expect(snippet.text).toContain("TARGET");
    expect(snippet.matches.length).toBeGreaterThan(0);
  });

  test("collects and ranks nested cards by match quality and canvas distance", () => {
    const board: Board = {
      version: 1,
      groups: [],
      cards: [
        {
          id: "root-note",
          kind: "file",
          mime: "text/plain",
          title: "alpha.txt",
          text: "",
          x: 0,
          y: 0,
          width: 200,
          height: 120,
          color: "#ffffff",
        },
        {
          id: "sub",
          kind: "canvas",
          title: "项目",
          text: "",
          x: 240,
          y: 0,
          width: 240,
          height: 180,
          color: "#ffffff",
          canvas: {
            version: 1,
            groups: [],
            cards: [
              {
                id: "child-note",
                kind: "file",
                mime: "text/plain",
                title: "alpha-child.txt",
                text: "",
                x: 0,
                y: 0,
                width: 200,
                height: 120,
                color: "#ffffff",
              },
            ],
          },
        },
      ],
    };

    const decoded = new Map([["root-note", "alpha roadmap content"]]);
    const items = collectSpotlightItems(board, [], decoded);
    const results = searchSpotlight(items, "alpha");
    expect(results.map((r) => r.cardId)).toEqual(["root-note", "child-note"]);
    expect(results[0].distance).toBe(0);
    expect(results[1].distance).toBe(1);
  });
});
