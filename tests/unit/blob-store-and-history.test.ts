import { describe, expect, it } from "vitest";
import { blobSha256, seedBlobSha256 } from "../../src/data/blobHash";
import {
  collectBoardBlobHashes,
  dehydrateBoardBlobs,
  isStoredBlobRef,
} from "../../src/data/blobStore";
import type { Board, Card } from "../../src/data/boardModel";
import { rebaseBoardSnapshot } from "../../src/data/historyRebase";
import { localSyncCoordinator } from "../../src/data/localSyncCoordinator";
import { instantiateSvg } from "../../src/features/editors/svgPreview";

function makeCard(id: string, overrides: Partial<Card> = {}): Card {
  return {
    id,
    kind: "file",
    title: id,
    text: `text-${id}`,
    x: 0,
    y: 0,
    width: 240,
    height: 160,
    color: "#ffffff",
    ...overrides,
  };
}

function makeBoard(id: string, cards: Card[], extra: Partial<Board> = {}): Board {
  return {
    version: 1,
    id,
    cards,
    groups: [],
    ...extra,
  };
}

describe("blobHash shared cache", () => {
  it("caches the same Promise per Blob instance and rejects when maxBytes is exceeded", async () => {
    const blob = new Blob(["hello yua-canvas CAS"], { type: "text/plain" });
    const p1 = blobSha256(blob);
    const p2 = blobSha256(blob);
    expect(p1).toBe(p2);
    const h1 = await p1;
    expect(h1).toMatch(/^[a-f0-9]{64}$/);
    expect(await blobSha256(blob)).toBe(h1);

    await expect(blobSha256(blob, 4)).rejects.toThrow("单个附件不能超过 25 MB");
  });

  it("short-circuits hashing when pre-seeded with seedBlobSha256", async () => {
    const blob = new Blob(["seeded"], { type: "application/octet-stream" });
    const fakeHash = "a".repeat(64);
    seedBlobSha256(blob, fakeHash);
    expect(await blobSha256(blob)).toBe(fakeHash);
  });
});

describe("blobStore CAS dehydration and hash collection", () => {
  it("deduplicates identical blobs across card, gallery, and nested canvas while preserving File metadata", async () => {
    const sharedBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const fileA = new File([sharedBytes], "photo.png", {
      type: "image/png",
      lastModified: 1700000000000,
    });
    const duplicateBlob = new Blob([sharedBytes], { type: "image/png" });
    const nestedBlob = new Blob([new Uint8Array([9, 8, 7])], {
      type: "application/pdf",
    });

    const board = makeBoard("root", [
      makeCard("img-1", { kind: "image", blob: fileA }),
      makeCard("gal-1", {
        kind: "gallery",
        gallery: [
          {
            id: "g1",
            title: "dup",
            width: 100,
            height: 100,
            blob: duplicateBlob,
          },
        ],
      }),
      makeCard("sub-1", {
        kind: "canvas",
        canvas: makeBoard("child", [
          makeCard("pdf-1", { blob: nestedBlob }),
        ]),
      }),
    ]);

    const { board: dehydrated, blobs } = await dehydrateBoardBlobs(board);
    // Two distinct content payloads: sharedBytes and [9,8,7]
    expect(blobs.size).toBe(2);

    const imgRef = dehydrated.cards[0].blob as unknown;
    expect(isStoredBlobRef(imgRef)).toBe(true);
    if (isStoredBlobRef(imgRef)) {
      expect(imgRef.name).toBe("photo.png");
      expect(imgRef.type).toBe("image/png");
      expect(imgRef.lastModified).toBe(1700000000000);
    }

    const galRef = dehydrated.cards[1].gallery![0].blob as unknown;
    expect(isStoredBlobRef(galRef)).toBe(true);
    if (isStoredBlobRef(imgRef) && isStoredBlobRef(galRef)) {
      expect(galRef.hash).toBe(imgRef.hash);
    }

    const nestedRef = dehydrated.cards[2].canvas!.cards[0].blob as unknown;
    expect(isStoredBlobRef(nestedRef)).toBe(true);

    const collected = collectBoardBlobHashes(dehydrated);
    expect(collected.size).toBe(2);
    expect([...collected].sort()).toEqual([...blobs.keys()].sort());
  });
});

describe("historyRebase", () => {
  it("preserves local undo delta while keeping disjoint remote edits, additions, and deletions", () => {
    const cardA_old = makeCard("A", { text: "local-before" });
    const cardA_new = makeCard("A", { text: "local-after" });
    const cardB_old = makeCard("B", { text: "remote-before" });
    const cardB_new = makeCard("B", { text: "remote-after" });
    const cardC_remote = makeCard("C", { text: "added-remotely" });
    const cardD_old = makeCard("D", { text: "untouched-deleted" });

    // User edited A (past snapshot has cardA_old, prevCurrent has cardA_new).
    const pastSnap = makeBoard("root", [cardA_old, cardB_old, cardD_old]);
    const prevCurrent = makeBoard("root", [cardA_new, cardB_old, cardD_old]);
    // Background sync changed B, added C, deleted D, leaving A untouched.
    const nextCurrent = makeBoard("root", [cardA_new, cardB_new, cardC_remote]);

    const rebased = rebaseBoardSnapshot(pastSnap, prevCurrent, nextCurrent);
    expect(rebased.cards.map((c) => c.id)).toEqual(["A", "B", "C"]);
    expect(rebased.cards.find((c) => c.id === "A")?.text).toBe("local-before");
    expect(rebased.cards.find((c) => c.id === "B")?.text).toBe("remote-after");
    expect(rebased.cards.find((c) => c.id === "C")?.text).toBe("added-remotely");
  });

  it("recurses into nested sub-canvases and preserves user undo snapshot on conflicting card edits", () => {
    const nestedPast = makeBoard("sub", [
      makeCard("n1", { text: "local-old" }),
      makeCard("n2", { text: "shared-old" }),
    ]);
    const nestedPrev = makeBoard("sub", [
      makeCard("n1", { text: "local-new" }),
      makeCard("n2", { text: "shared-old" }),
    ]);
    const nestedNext = makeBoard("sub", [
      makeCard("n1", { text: "local-new" }),
      makeCard("n2", { text: "remote-new" }),
    ]);

    const conflictOld = makeCard("X", { text: "user-undo" });
    const conflictPrev = makeCard("X", { text: "user-current" });
    const conflictRemote = makeCard("X", { text: "remote-overwrite" });

    const snap = makeBoard("root", [
      makeCard("sub-card", { kind: "canvas", canvas: nestedPast }),
      conflictOld,
    ]);
    const prev = makeBoard("root", [
      makeCard("sub-card", { kind: "canvas", canvas: nestedPrev }),
      conflictPrev,
    ]);
    const next = makeBoard("root", [
      makeCard("sub-card", { kind: "canvas", canvas: nestedNext }),
      conflictRemote,
    ]);

    const rebased = rebaseBoardSnapshot(snap, prev, next);
    const sub = rebased.cards.find((c) => c.id === "sub-card")!.canvas!;
    expect(sub.cards.find((c) => c.id === "n1")?.text).toBe("local-old");
    expect(sub.cards.find((c) => c.id === "n2")?.text).toBe("remote-new");
    expect(rebased.cards.find((c) => c.id === "X")?.text).toBe("user-undo");
  });
});

describe("syncNormalizedBoard", () => {
  it("marks normalized adopted board as already saved without overwriting unrelated boards", () => {
    const raw = makeBoard("raw", [makeCard("a")]);
    const normalized = makeBoard("raw", [makeCard("a")]);
    const other = makeBoard("other", [makeCard("b")]);

    localSyncCoordinator.init(undefined, 0);
    localSyncCoordinator.markBoardAdopted(raw, 1);
    expect(localSyncCoordinator.isBoardAlreadySaved(normalized)).toBe(false);

    localSyncCoordinator.syncNormalizedBoard(normalized, raw);
    expect(localSyncCoordinator.isBoardAlreadySaved(normalized)).toBe(true);
    expect(localSyncCoordinator.isBoardAlreadySaved(raw)).toBe(true);
    expect(localSyncCoordinator.isBoardAlreadySaved(other)).toBe(false);

    // Must not associate unrelated boards.
    const unrelated = makeBoard("unrelated", []);
    localSyncCoordinator.syncNormalizedBoard(unrelated, other);
    expect(localSyncCoordinator.isBoardAlreadySaved(unrelated)).toBe(false);

    localSyncCoordinator.init(undefined, 0);
  });
});

describe("instantiateSvg parsererror guard", () => {
  it("returns empty string when DOMParser produces a parsererror or non-svg root", () => {
    const originalDOMParser = globalThis.DOMParser;
    class MockDOMParser {
      parseFromString(src: string) {
        if (src.includes("broken")) {
          return {
            querySelector: (sel: string) =>
              sel === "parsererror" ? {} : null,
            documentElement: { nodeName: "parsererror" },
          };
        }
        return {
          querySelector: () => null,
          documentElement: { nodeName: "html" },
        };
      }
    }
    Object.defineProperty(globalThis, "DOMParser", {
      configurable: true,
      value: MockDOMParser,
    });
    try {
      expect(instantiateSvg("<svg><broken", "p1")).toBe("");
      expect(instantiateSvg("<html><body>nope</body></html>", "p1")).toBe("");
    } finally {
      if (originalDOMParser === undefined) {
        delete (globalThis as { DOMParser?: typeof DOMParser }).DOMParser;
      } else {
        Object.defineProperty(globalThis, "DOMParser", {
          configurable: true,
          value: originalDOMParser,
        });
      }
    }
  });
});
