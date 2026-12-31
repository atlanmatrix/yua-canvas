import type { Board, Card, GalleryImage } from "./boardModel";
import { blobSha256, seedBlobSha256 } from "./blobHash";

export type StoredBlobRef = {
  __yuaBlobRef: 1;
  hash: string;
  type: string;
  name?: string;
  lastModified?: number;
};

export type StoredBlobRecord = {
  hash: string;
  blob: Blob;
  size: number;
  updatedAt: number;
};

const HEX_64_RE = /^[a-f0-9]{64}$/;

export function isStoredBlobRef(value: unknown): value is StoredBlobRef {
  if (!value || typeof value !== "object") return false;
  const ref = value as Record<string, unknown>;
  return (
    ref.__yuaBlobRef === 1 &&
    typeof ref.hash === "string" &&
    HEX_64_RE.test(ref.hash) &&
    typeof ref.type === "string"
  );
}

async function toStoredBlobRef(
  blob: Blob,
  blobs: Map<string, Blob>,
): Promise<StoredBlobRef> {
  const hash = await blobSha256(blob);
  if (!blobs.has(hash)) blobs.set(hash, blob);
  const ref: StoredBlobRef = {
    __yuaBlobRef: 1,
    hash,
    type: blob.type || "",
  };
  if (typeof File !== "undefined" && blob instanceof File) {
    ref.name = blob.name;
    if (Number.isFinite(blob.lastModified)) ref.lastModified = blob.lastModified;
  }
  return ref;
}

async function dehydrateCard(
  card: Card,
  blobs: Map<string, Blob>,
): Promise<Card> {
  let nextCard: Card = card;
  const rawBlob = card.blob as unknown;
  if (rawBlob instanceof Blob) {
    const ref = await toStoredBlobRef(rawBlob, blobs);
    nextCard = { ...nextCard, blob: ref as unknown as Blob };
  }
  if (Array.isArray(card.gallery) && card.gallery.length > 0) {
    let galleryChanged = false;
    const nextGallery: GalleryImage[] = new Array(card.gallery.length);
    for (let i = 0; i < card.gallery.length; i++) {
      const item = card.gallery[i];
      const itemBlob = item.blob as unknown;
      if (itemBlob instanceof Blob) {
        const ref = await toStoredBlobRef(itemBlob, blobs);
        nextGallery[i] = { ...item, blob: ref as unknown as Blob };
        galleryChanged = true;
      } else {
        nextGallery[i] = item;
      }
    }
    if (galleryChanged) {
      nextCard = { ...nextCard, gallery: nextGallery };
    }
  }
  if (card.canvas) {
    const nested = await dehydrateBoardTree(card.canvas, blobs);
    if (nested !== card.canvas) {
      nextCard = { ...nextCard, canvas: nested };
    }
  }
  return nextCard;
}

async function dehydrateBoardTree<T extends { cards: Card[] }>(
  board: T,
  blobs: Map<string, Blob>,
): Promise<T> {
  if (!Array.isArray(board.cards) || board.cards.length === 0) return board;
  let changed = false;
  const nextCards: Card[] = new Array(board.cards.length);
  for (let i = 0; i < board.cards.length; i++) {
    const card = board.cards[i];
    const nextCard = await dehydrateCard(card, blobs);
    nextCards[i] = nextCard;
    if (nextCard !== card) changed = true;
  }
  return changed ? { ...board, cards: nextCards } : board;
}

export async function dehydrateBoardBlobs<T extends { cards: Card[] }>(
  board: T,
): Promise<{ board: T; blobs: Map<string, Blob> }> {
  const blobs = new Map<string, Blob>();
  const dehydrated = await dehydrateBoardTree(board, blobs);
  return { board: dehydrated, blobs };
}

export function collectBoardBlobHashes(
  value: unknown,
  out = new Set<string>(),
): Set<string> {
  if (!value || typeof value !== "object") return out;
  const board = value as { cards?: unknown };
  if (!Array.isArray(board.cards)) return out;
  for (const rawCard of board.cards) {
    if (!rawCard || typeof rawCard !== "object") continue;
    const card = rawCard as {
      blob?: unknown;
      gallery?: unknown;
      canvas?: unknown;
    };
    if (isStoredBlobRef(card.blob)) out.add(card.blob.hash);
    if (Array.isArray(card.gallery)) {
      for (const item of card.gallery) {
        if (item && typeof item === "object") {
          const blob = (item as { blob?: unknown }).blob;
          if (isStoredBlobRef(blob)) out.add(blob.hash);
        }
      }
    }
    if (card.canvas) collectBoardBlobHashes(card.canvas, out);
  }
  return out;
}

function restoreBlobFromRecord(
  ref: StoredBlobRef,
  record: StoredBlobRecord | undefined,
): Blob {
  const fallbackType = ref.type || "";
  if (!record || !(record.blob instanceof Blob)) {
    console.warn("[blobStore] missing blob record for hash:", ref.hash);
    return new Blob([], { type: fallbackType });
  }
  let restored: Blob;
  if (typeof ref.name === "string" && typeof File !== "undefined") {
    if (
      record.blob instanceof File &&
      record.blob.name === ref.name &&
      record.blob.type === fallbackType &&
      (ref.lastModified === undefined ||
        record.blob.lastModified === ref.lastModified)
    ) {
      restored = record.blob;
    } else {
      restored = new File([record.blob], ref.name, {
        type: fallbackType || record.blob.type,
        ...(typeof ref.lastModified === "number"
          ? { lastModified: ref.lastModified }
          : {}),
      });
    }
  } else if (fallbackType && record.blob.type !== fallbackType) {
    restored = record.blob.slice(0, record.blob.size, fallbackType);
  } else {
    restored = record.blob;
  }
  seedBlobSha256(restored, ref.hash);
  return restored;
}

function rehydrateBoardTree<T extends { cards: Card[] }>(
  board: T,
  records: Map<string, StoredBlobRecord | undefined>,
): T {
  if (!Array.isArray(board.cards) || board.cards.length === 0) return board;
  let changed = false;
  const nextCards: Card[] = new Array(board.cards.length);
  for (let i = 0; i < board.cards.length; i++) {
    const card = board.cards[i];
    let nextCard = card;
    const rawBlob = card.blob as unknown;
    if (isStoredBlobRef(rawBlob)) {
      nextCard = {
        ...nextCard,
        blob: restoreBlobFromRecord(rawBlob, records.get(rawBlob.hash)),
      };
    }
    if (Array.isArray(card.gallery) && card.gallery.length > 0) {
      let galleryChanged = false;
      const nextGallery: GalleryImage[] = new Array(card.gallery.length);
      for (let j = 0; j < card.gallery.length; j++) {
        const item = card.gallery[j];
        const itemBlob = item.blob as unknown;
        if (isStoredBlobRef(itemBlob)) {
          nextGallery[j] = {
            ...item,
            blob: restoreBlobFromRecord(itemBlob, records.get(itemBlob.hash)),
          };
          galleryChanged = true;
        } else {
          nextGallery[j] = item;
        }
      }
      if (galleryChanged) nextCard = { ...nextCard, gallery: nextGallery };
    }
    if (card.canvas) {
      const nested = rehydrateBoardTree(card.canvas, records);
      if (nested !== card.canvas) nextCard = { ...nextCard, canvas: nested };
    }
    nextCards[i] = nextCard;
    if (nextCard !== card) changed = true;
  }
  return changed ? { ...board, cards: nextCards } : board;
}

export async function rehydrateBoardBlobs<T extends { cards: Card[] }>(
  db: IDBDatabase,
  board: T,
): Promise<T> {
  const hashes = collectBoardBlobHashes(board);
  if (hashes.size === 0) return board;
  const records = await new Promise<Map<string, StoredBlobRecord | undefined>>(
    (resolve, reject) => {
      const out = new Map<string, StoredBlobRecord | undefined>();
      const tx = db.transaction("blobs", "readonly");
      const store = tx.objectStore("blobs");
      for (const hash of hashes) {
        const req = store.get(hash);
        req.onsuccess = () => {
          out.set(hash, req.result as StoredBlobRecord | undefined);
        };
        req.onerror = () => reject(req.error);
      }
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    },
  );
  return rehydrateBoardTree(board, records);
}

export function putBlobsInTx(
  blobStore: IDBObjectStore,
  blobs: Map<string, Blob>,
  now = Date.now(),
): void {
  for (const [hash, blob] of blobs) {
    const req = blobStore.getKey(hash);
    req.onsuccess = () => {
      if (req.result === undefined) {
        const record: StoredBlobRecord = {
          hash,
          blob,
          size: blob.size,
          updatedAt: now,
        };
        blobStore.put(record, hash);
      }
    };
  }
}

export type BoardLike = Board | { cards: Card[] };
