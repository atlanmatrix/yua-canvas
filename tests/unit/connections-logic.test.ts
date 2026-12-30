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
  anchorSide,
  connectEndpoints,
  connectionIntersectsRect,
  connectionPath,
  dynamicSide,
  projectConnectionLabelPosition,
  pruneConnections,
  sameEndpoint,
  simplifyOrthogonalPoints,
  summarizeConnectionStyles,
  validEndpoint,
} from "../../src/features/canvas/connections";
import type { Board, Card } from "../../src/data";

const cards: Card[] = [
  {
    id: "a",
    kind: "text",
    title: "A",
    text: "A",
    x: 0,
    y: 0,
    width: 160,
    height: 80,
    color: "#ffffff",
  },
  {
    id: "b",
    kind: "text",
    title: "B",
    text: "B",
    x: 400,
    y: 0,
    width: 160,
    height: 80,
    color: "#ffffff",
  },
];

describe("connections logic", () => {
  test("computes anchorSide, dynamicSide, and endpoint equality", () => {
    expect(anchorSide({ x: 0.95, y: 0.5 })).toBe("e");
    expect(anchorSide({ x: 0.05, y: 0.5 })).toBe("w");
    expect(anchorSide({ x: 0.5, y: 0.05 })).toBe("n");
    expect(anchorSide({ x: 0.5, y: 0.95 })).toBe("s");
    expect(dynamicSide({ x: 0, y: 0 }, { x: 200, y: 20 }, "n")).toBe("e");
    expect(dynamicSide({ x: 0, y: 0 }, { x: 0, y: 0 }, "s")).toBe("s");
    expect(sameEndpoint({ card: "a", side: "e" }, { card: "a", side: "e" })).toBe(true);
    expect(sameEndpoint({ card: "a", side: "e" }, { card: "a", side: "w" })).toBe(false);
  });

  test("connects endpoints, prevents duplicates/self-links, validates, and prunes", () => {
    const base: Board = { version: 1, groups: [], cards, connections: [] };
    const connected = connectEndpoints(base, { card: "a", side: "e" }, { card: "b", side: "w" });
    expect(connected.connections).toHaveLength(1);

    const dup = connectEndpoints(connected, { card: "a", side: "e" }, { card: "b", side: "w" });
    expect(dup.connections).toHaveLength(1);

    const selfLink = connectEndpoints(base, { card: "a", side: "e" }, { card: "a", side: "e" });
    expect(selfLink.connections).toHaveLength(0);

    expect(validEndpoint({ card: "a", side: "e" }, cards)).toBe(true);
    expect(validEndpoint({ card: "missing", side: "e" }, cards)).toBe(false);

    const pruned = pruneConnections({ ...connected, cards: [cards[0]] });
    expect(pruned.connections).toHaveLength(0);
  });

  test("simplifies orthogonal paths, builds curve/elbow SVG paths, projects labels, and intersects rects", () => {
    expect(
      simplifyOrthogonalPoints([
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);

    const curveD = connectionPath("curve", { x: 160, y: 40 }, { x: 400, y: 40 }, "e", "w");
    const elbowD = connectionPath("elbow", { x: 160, y: 40 }, { x: 400, y: 140 }, "e", "w");
    expect(curveD).toMatch(/^M .* C /);
    expect(elbowD).toMatch(/^M .* L /);

    const conn = {
      id: "c1",
      from: { card: "a", side: "e" as const },
      to: { card: "b", side: "w" as const },
      routing: "curve" as const,
      arrowheads: "end" as const,
      selectionEffect: "highlight" as const,
    };
    const pos = projectConnectionLabelPosition(conn, cards, { x: 220, y: 100 });
    expect(pos).toBeGreaterThan(0);
    expect(pos).toBeLessThan(0.5);

    expect(
      connectionIntersectsRect(conn, cards, { x: 250, y: 0, width: 60, height: 80 }),
    ).toBe(true);
    expect(
      connectionIntersectsRect(conn, cards, { x: 250, y: 200, width: 60, height: 80 }),
    ).toBe(false);
  });

  test("summarizes mixed connection styles", () => {
    const summary = summarizeConnectionStyles([
      { routing: "curve", arrowheads: "end", selectionEffect: "highlight", alwaysFlow: true },
      { routing: "elbow", arrowheads: "end", selectionEffect: "highlight", alwaysFlow: false },
    ]);
    expect(summary.routing).toBe("mixed");
    expect(summary.arrowheads).toBe("end");
    expect(summary.selectionEffect).toBe("highlight");
    expect(summary.alwaysFlow).toBe("mixed");
  });
});
