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
  findCardPath,
  locateBoard,
  migrateGroups,
  moveIntoCanvas,
} from "../../src/data/canvasHierarchy";
import { duplicateFragment, selectedFragment } from "../../src/data/fragments";
import type { Board } from "../../src/data";
import {
  embedBoardViews,
  extractBoardNavigation,
  resolveAdoptedNavigation,
  safeUnlockedPath,
} from "../../src/data/workspaceViewport";

function makeBoard(): Board {
  return {
    version: 1,
    groups: [],
    cards: [
      {
        id: "c1",
        kind: "text",
        title: "One",
        text: "One",
        x: 20,
        y: 30,
        width: 160,
        height: 80,
        color: "#ffffff",
      },
      {
        id: "c2",
        kind: "text",
        title: "Two",
        text: "Two",
        x: 240,
        y: 30,
        width: 160,
        height: 80,
        color: "#ffffff",
      },
      {
        id: "sub",
        kind: "canvas",
        title: "Sub",
        text: "",
        x: 20,
        y: 160,
        width: 240,
        height: 180,
        color: "#ffffff",
        canvas: {
          id: "sub",
          version: 1,
          groups: [],
          cards: [
            {
              id: "deep",
              kind: "text",
              title: "Deep",
              text: "Deep",
              x: 10,
              y: 10,
              width: 140,
              height: 80,
              color: "#ffffff",
            },
          ],
        },
      },
    ],
    connections: [
      {
        id: "link-1",
        from: { card: "c1", side: "e" },
        to: { card: "c2", side: "w" },
        routing: "curve",
        arrowheads: "end",
        selectionEffect: "highlight",
      },
    ],
  };
}

describe("canvasHierarchy", () => {
  test("locates nested boards, finds card paths, and moves cards into subcanvas", () => {
    const board = makeBoard();
    expect(locateBoard(board, ["sub"]).board.cards[0].id).toBe("deep");
    expect(findCardPath(board, "deep")).toEqual(["sub"]);
    expect(findCardPath(board, "missing")).toBeUndefined();

    const moved = moveIntoCanvas(board, ["c1"], "sub");
    expect(moved.cards.some((c) => c.id === "c1")).toBe(false);
    expect(locateBoard(moved, ["sub"]).board.cards.some((c) => c.id === "c1")).toBe(true);
    expect(moved.connections).toHaveLength(1);
    expect(moved.connections?.[0].from.card).toBe("sub");
    expect(moved.connections?.[0].to.card).toBe("c2");

    const movedBoth = moveIntoCanvas(board, ["c1", "c2"], "sub");
    expect(movedBoth.connections).toHaveLength(0);
    expect(locateBoard(movedBoth, ["sub"]).board.connections).toHaveLength(1);
  });

  test("migrates legacy groups into nested canvas cards", () => {
    const migrated = migrateGroups({
      version: 1,
      groups: [
        { id: "g1", name: "G1", bounds: { x: 0, y: 0, width: 300, height: 200 } },
      ],
      cards: [
        {
          id: "n1",
          kind: "text",
          title: "N1",
          text: "N1",
          group: "g1",
          x: 40,
          y: 50,
          width: 120,
          height: 80,
          color: "#ffffff",
        },
      ],
    });
    expect(migrated.groups).toEqual([]);
    expect(migrated.cards[0].id).toBe("g1");
    expect(migrated.cards[0].canvas?.cards[0].id).toBe("n1");
  });
});

describe("fragments", () => {
  test("duplicates selection with remapped IDs and preserved internal connections", () => {
    const board = makeBoard();
    const frag = selectedFragment(board, ["c1", "c2"]);
    expect(frag.cards).toHaveLength(2);
    expect(frag.connections).toHaveLength(1);

    const dup = duplicateFragment(board, frag, 30);
    expect(dup.cards).toHaveLength(2);
    const ids = dup.cards;
    expect(ids).not.toContain("c1");
    expect(ids).not.toContain("c2");
    const newCards = dup.board.cards.filter((c) => ids.includes(c.id));
    const newConns = (dup.board.connections || []).filter((c) => c.id !== "link-1");
    expect(newConns).toHaveLength(1);
    expect(ids).toContain(newConns[0].from.card);
    expect(ids).toContain(newConns[0].to.card);
    expect(newCards[0].x).toBe(50);
    expect(newCards[0].y).toBe(60);
  });
});

describe("workspaceViewport", () => {
  test("embeds and extracts viewport metadata and guards unlocked paths", () => {
    const board = makeBoard();
    expect(safeUnlockedPath(board, ["sub"])).toEqual(["sub"]);
    expect(safeUnlockedPath(board, ["missing"])).toEqual([]);

    const embedded = embedBoardViews(
      board,
      {
        path: ["sub"],
        views: {
          "": { x: 10, y: 20, z: 1.5 },
          sub: { x: 30, y: 40, z: 0.8 },
        },
      },
      { x: 30, y: 40, z: 0.8 },
    );
    const extracted = extractBoardNavigation(embedded);
    expect(extracted.navigation?.views[""]).toEqual({ x: 10, y: 20, z: 1.5 });
    expect(extracted.navigation?.path).toEqual(["sub"]);

    const adopted = resolveAdoptedNavigation(embedded);
    expect(adopted.navigation?.path).toEqual(["sub"]);
    expect(adopted.view).toEqual({ x: 30, y: 40, z: 0.8 });
  });
});
