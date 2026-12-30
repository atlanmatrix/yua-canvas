import { afterEach, describe, expect, test } from "vitest";
import {
  attachParents,
  emptyBoard,
  groupDepth,
  groupTreeIds,
  isValidCardKind,
  validView,
  type Board,
  type Card,
  type Group,
} from "../../src/data/boardModel";
import {
  hasInvalidCardKinds,
  hasLegacyText,
  migrateBoard,
  needsBoardMigration,
  pruneInvalidCardKinds,
} from "../../src/data/boardMigrations";
import {
  importBoard,
  serializeBoardRaw,
} from "../../src/data/boardSerialization";
import {
  listLocalKeys,
  readLocalJson,
  readLocalString,
  removeLocalByPrefix,
  removeLocalKey,
  writeLocalJson,
  writeLocalString,
} from "../../src/data/localStore";
import { fileMime } from "../../src/features/canvas/files";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

const originalLocalStorage = Object.getOwnPropertyDescriptor(
  globalThis,
  "localStorage",
);

afterEach(() => {
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
  } else {
    delete (globalThis as { localStorage?: Storage }).localStorage;
  }
});

describe("localStore", () => {
  test("operates safely when localStorage is unavailable in Node", () => {
    delete (globalThis as { localStorage?: Storage }).localStorage;
    expect(readLocalString("k")).toBeNull();
    expect(readLocalJson("k", { ok: true })).toEqual({ ok: true });
    expect(readLocalJson("k")).toBeNull();
    expect(listLocalKeys("yua-")).toEqual([]);
    expect(() => writeLocalString("k", "v")).not.toThrow();
    expect(() => writeLocalJson("k", { a: 1 })).not.toThrow();
    expect(() => removeLocalKey("k")).not.toThrow();
    expect(() => removeLocalByPrefix("yua-")).not.toThrow();
  });

  test("reads, writes, filters, and removes string and JSON values", () => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
    writeLocalString("yua-a", "hello");
    writeLocalString("yua-b", "world");
    writeLocalString("other-c", "keep");
    writeLocalJson("yua-json", { count: 3, tags: ["a", "b"] });
    writeLocalString("yua-bad", "{not-json");

    expect(readLocalString("yua-a")).toBe("hello");
    expect(readLocalJson<{ count: number }>("yua-json")).toEqual({
      count: 3,
      tags: ["a", "b"],
    });
    expect(readLocalJson("yua-bad", { fallback: 1 })).toEqual({ fallback: 1 });
    expect(listLocalKeys("yua-").sort()).toEqual([
      "yua-a",
      "yua-b",
      "yua-bad",
      "yua-json",
    ]);

    removeLocalKey("yua-a");
    expect(readLocalString("yua-a")).toBeNull();

    removeLocalByPrefix("yua-");
    expect(listLocalKeys("yua-")).toEqual([]);
    expect(readLocalString("other-c")).toBe("keep");
  });
});

describe("boardModel", () => {
  test("validates views, empty board, and card kinds", () => {
    expect(emptyBoard).toEqual({ version: 1, cards: [], groups: [] });
    expect(validView({ x: 10, y: -5, z: 1 })).toBe(true);
    expect(validView({ x: 0, y: 0, z: 0 })).toBe(false);
    expect(validView({ x: Number.NaN, y: 0, z: 1 })).toBe(false);
    expect(validView(null)).toBe(false);

    expect(isValidCardKind("file")).toBe(true);
    expect(isValidCardKind("canvas")).toBe(true);
    expect(isValidCardKind("mermaid")).toBe(true);
    expect(isValidCardKind("removed-kind")).toBe(false);
    expect(isValidCardKind(undefined)).toBe(false);
  });

  test("attaches group parents and computes group tree IDs and depth", () => {
    const groups: Group[] = [
      { id: "outer", name: "Outer", color: "#fff", bounds: { x: 0, y: 0, width: 400, height: 300 } },
      { id: "inner", name: "Inner", color: "#fff", bounds: { x: 20, y: 20, width: 150, height: 100 } },
      { id: "leaf", name: "Leaf", color: "#fff", bounds: { x: 40, y: 40, width: 60, height: 40 } },
    ];
    const attached = attachParents(groups);
    const byId = new Map(attached.map((g) => [g.id, g]));
    expect(byId.get("outer")?.parent).toBeUndefined();
    expect(byId.get("inner")?.parent).toBe("outer");
    expect(byId.get("leaf")?.parent).toBe("inner");
    expect([...groupTreeIds(attached, "outer")].sort()).toEqual([
      "inner",
      "leaf",
      "outer",
    ]);
    expect(groupDepth(attached, "outer")).toBe(0);
    expect(groupDepth(attached, "inner")).toBe(1);
    expect(groupDepth(attached, "leaf")).toBe(2);
  });
});

describe("boardMigrations and boardSerialization", () => {
  test("migrates legacy text cards and prunes invalid card kinds", () => {
    const board = {
      version: 1,
      groups: [],
      cards: [
        {
          id: "legacy-1",
          kind: "text",
          title: "Note",
          text: "Legacy content",
          x: 10,
          y: 20,
          width: 240,
          height: 120,
          color: "#ffffff",
        },
        {
          id: "bad-1",
          kind: "nonexistent",
          title: "Bad",
          text: "",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          color: "#ffffff",
        },
      ],
    } as unknown as Board;

    expect(hasLegacyText(board)).toBe(true);
    expect(hasInvalidCardKinds(board)).toBe(true);
    expect(needsBoardMigration(board)).toBe(true);

    // Calling pruneInvalidCardKinds directly strips unmigrated legacy "text" and unknown kinds.
    expect(pruneInvalidCardKinds(board).cards).toEqual([]);

    // migrateBoard converts legacy "text" to "file" before pruning invalid kinds.
    const migrated = migrateBoard(board);
    expect(migrated.cards).toHaveLength(1);
    expect(migrated.cards[0].kind).toBe("file");
    expect(migrated.cards[0].title).toBe("Note.txt");
    expect(needsBoardMigration(migrated)).toBe(false);
  });

  test("round-trips serializeBoardRaw and importBoard including transformBoard", async () => {
    const originalFileReader = globalThis.FileReader;
    class NodeFileReader {
      result: string | null = null;
      onload: (() => void) | null = null;
      onerror: ((err: unknown) => void) | null = null;
      readAsDataURL(blob: Blob) {
        blob
          .arrayBuffer()
          .then((buf) => {
            const base64 = Buffer.from(buf).toString("base64");
            this.result = `data:${blob.type || "application/octet-stream"};base64,${base64}`;
            this.onload?.();
          })
          .catch((err) => this.onerror?.(err));
      }
    }
    if (typeof globalThis.FileReader === "undefined") {
      Object.defineProperty(globalThis, "FileReader", {
        configurable: true,
        value: NodeFileReader,
      });
    }
    try {
      const card: Card = {
        id: "file-1",
        kind: "file",
        title: "hello.md",
        text: "",
        mime: "text/markdown",
        blob: new Blob(["# Hello"], { type: "text/markdown" }),
        x: 50,
        y: 60,
        width: 300,
        height: 200,
        color: "#ffffff",
      };
      const board: Board = {
        version: 1,
        id: "root-board",
        groups: [],
        cards: [
          card,
          {
            id: "sub-1",
            kind: "canvas",
            title: "Child",
            text: "",
            x: 400,
            y: 60,
            width: 240,
            height: 160,
            color: "#ffffff",
            canvas: { version: 1, id: "child-board", groups: [], cards: [] },
          },
        ],
      };

      const raw = await serializeBoardRaw(board);
      const restored = await importBoard(JSON.stringify(raw));
      expect(restored.id).toBe("root-board");
      expect(restored.cards).toHaveLength(2);
      expect(restored.cards[0].title).toBe("hello.md");
      expect(await restored.cards[0].blob?.text()).toBe("# Hello");
      expect(restored.cards[1].canvas?.id).toBe("child-board");

      const transformed = await serializeBoardRaw(board, async (b) => ({
        ...b,
        cards: b.cards.map((c) =>
          c.id === "file-1" ? { ...c, title: "sealed.md" } : c,
        ),
      }));
      const restoredTransformed = await importBoard(JSON.stringify(transformed));
      expect(restoredTransformed.cards[0].title).toBe("sealed.md");
    } finally {
      if (originalFileReader === undefined) {
        delete (globalThis as { FileReader?: typeof FileReader }).FileReader;
      } else {
        Object.defineProperty(globalThis, "FileReader", {
          configurable: true,
          value: originalFileReader,
        });
      }
    }
  });
});

describe("fileMime", () => {
  test("falls back to application/octet-stream for unsupported binary/Office formats", () => {
    expect(fileMime("report.docx")).toBe("application/octet-stream");
    expect(fileMime("slides.pptx")).toBe("application/octet-stream");
    expect(fileMime("sheet.xlsx")).toBe("application/octet-stream");
    expect(fileMime("archive.zip")).toBe("application/octet-stream");
  });

  test("returns proper MIME types for supported document, code, and image formats", () => {
    expect(fileMime("notes.txt")).toBe("text/plain");
    expect(fileMime("README.md")).toBe("text/markdown");
    expect(fileMime("manual.pdf")).toBe("application/pdf");
    expect(fileMime("main.rs")).toBe("text/x-rust");
    expect(fileMime("script.py")).toBe("text/x-python");
    expect(fileMime("config.json")).toBe("application/json");
    expect(fileMime("photo.png")).toBe("image/png");
  });
});
