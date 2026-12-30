import { expect, test, vi } from "vitest";

const { stubs } = vi.hoisted(() => ({ stubs: true }));
void stubs;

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
  if (typeof globalThis.FileReader === "undefined") {
    class NodeFileReader {
      result: string | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL(blob: Blob) {
        blob
          .arrayBuffer()
          .then((buf) => {
            const type = blob.type || "application/octet-stream";
            this.result = `data:${type};base64,${Buffer.from(buf).toString("base64")}`;
            this.onload?.();
          })
          .catch(() => this.onerror?.());
      }
    }
    vi.stubGlobal("FileReader", NodeFileReader);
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

import { exportBoard, importBoard } from "../../src/storage";

test("explicit legacy parents survive partial overlap and blank groups survive migration", async () => {
  const migrated = await importBoard(
    JSON.stringify({
      version: 1,
      groups: [
        {
          id: "p",
          name: "父组",
          bounds: { x: 0, y: 0, width: 400, height: 300 },
        },
        {
          id: "c",
          name: "子组",
          parent: "p",
          bounds: { x: 300, y: 50, width: 400, height: 300 },
        },
        { id: "empty", name: "空组", parent: "c" },
      ],
      cards: [
        {
          id: "file",
          kind: "text",
          x: 350,
          y: 120,
          title: "",
          text: "保留内容",
          color: "#ffffff",
          group: "c",
        },
      ],
    }),
  );
  const child = migrated.cards[0].canvas!.cards.find((c) => c.id === "c")!;
  const fileCard = child.canvas!.cards.find((c) => c.id === "file")!;
  const fileText = fileCard.blob
    ? await fileCard.blob.text()
    : String(fileCard.text || "");

  expect(migrated.cards.map((c) => c.id)).toEqual(["p"]);
  expect(fileText).toBe("保留内容");
  expect(child.canvas!.cards).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: "file",
        kind: "file",
        title: "未命名.txt",
        x: 50,
        y: 70,
      }),
      expect.objectContaining({
        id: "empty",
        canvas: expect.objectContaining({ cards: [] }),
      }),
    ]),
  );
});

test("equal legacy frames remain siblings, including when a card reuses a group ID", async () => {
  const bounds = { x: 0, y: 0, width: 400, height: 400 };
  const board = await importBoard(
    JSON.stringify({
      version: 1,
      groups: [
        { id: "a", name: "甲", bounds },
        { id: "b", name: "乙", bounds },
      ],
      cards: [
        {
          id: "a",
          group: "a",
          kind: "text",
          title: "",
          text: "a",
          x: 40,
          y: 60,
        },
        {
          id: "b",
          group: "b",
          kind: "text",
          title: "",
          text: "b",
          x: 40,
          y: 60,
        },
      ],
      connections: [
        {
          id: "ab",
          from: { card: "a", side: "e" },
          to: { card: "b", side: "w" },
        },
      ],
    }),
  );
  const data = await importBoard(await exportBoard(board));
  expect(data.groups).toEqual([]);
  expect(data.cards.map((c) => c.canvas?.cards[0].id)).toEqual(["a", "b"]);
  expect(data.connections![0].from.card).toBe(data.cards[0].id);
  expect(data.connections![0].to.card).toBe(data.cards[1].id);
});
