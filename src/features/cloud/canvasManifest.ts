import { digest } from "./cloud";
import { sealBoard } from "../../data/encryption";
import { importBoard, type Board, type Card } from "../../data";

export type ManifestEntityType =
  | "card"
  | "group"
  | "connection"
  | "stroke"
  | "schedule_item"
  | "board_meta"
  | "schedule_meta";

export type ManifestCardRef = {
  id: string;
  kind: string;
  hash: string;
  child_board_id?: string;
};

export type ManifestEntityRef = {
  id: string;
  hash: string;
};

export type ManifestBoardEntry = {
  id: string;
  meta_hash: string;
  cards: ManifestCardRef[];
  groups: ManifestEntityRef[];
  connections: ManifestEntityRef[];
  strokes: ManifestEntityRef[];
  sync?: Record<string, unknown>;
  board_hash: string;
};

export type ManifestSchedule = {
  meta_hash: string;
  items: ManifestEntityRef[];
};

export type CanvasManifest = {
  schema: 2;
  root_board_id: string;
  boards: Record<string, ManifestBoardEntry>;
  schedule?: ManifestSchedule;
};

export type DecomposedObject = {
  hash: string;
  entity_type: ManifestEntityType;
  payload: string;
};

export type DecomposedBoard = {
  manifest: CanvasManifest;
  manifestHash: string;
  objects: Map<string, DecomposedObject>;
  assets: Map<string, Blob>;
};

const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const MAX_OBJECT_BYTES = 2 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_DEPTH = 32;
const MAX_ELEMENTS = 10000;
const HEX_64_RE = /^[a-f0-9]{64}$/;
const textEncoder = new TextEncoder();
const blobDigestCache = new WeakMap<Blob, Promise<string>>();

function utf8Length(text: string): number {
  return textEncoder.encode(text).length;
}

export async function sha256Text(text: string): Promise<string> {
  return digest(textEncoder.encode(text));
}

export function blobSha256(blob: Blob): Promise<string> {
  if (blob.size > MAX_ASSET_BYTES) {
    return Promise.reject(Error("单个附件不能超过 25 MB"));
  }
  const cached = blobDigestCache.get(blob);
  if (cached) return cached;
  const task = blob
    .arrayBuffer()
    .then((buf) => digest(buf))
    .catch((err) => {
      blobDigestCache.delete(blob);
      throw err;
    });
  blobDigestCache.set(blob, task);
  return task;
}

export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "null";
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      parts.push(
        item === undefined ||
          typeof item === "function" ||
          typeof item === "symbol"
          ? "null"
          : canonicalJson(item),
      );
    }
    return `[${parts.join(",")}]`;
  }
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const parts: string[] = [];
    for (const key of keys) {
      const v = rec[key];
      if (
        v === undefined ||
        typeof v === "function" ||
        typeof v === "symbol"
      ) {
        continue;
      }
      parts.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
    }
    return `{${parts.join(",")}}`;
  }
  return "null";
}

export async function computeBoardHash(
  entry: Omit<ManifestBoardEntry, "board_hash"> & { board_hash?: string },
): Promise<string> {
  const body: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry)) {
    if (k !== "board_hash" && v !== undefined) body[k] = v;
  }
  return sha256Text(canonicalJson(body));
}

export async function collectLocalBlobsByHash(
  board: Board,
): Promise<Map<string, Blob>> {
  const map = new Map<string, Blob>();
  async function visit(b: Board, depth = 0) {
    if (depth > MAX_DEPTH) return;
    for (const card of b.cards) {
      if (card.blob) {
        map.set(await blobSha256(card.blob), card.blob);
      }
      if (card.kind === "gallery" && Array.isArray(card.gallery)) {
        for (const item of card.gallery) {
          if (item?.blob) {
            map.set(await blobSha256(item.blob), item.blob);
          }
        }
      }
      if (card.canvas) {
        await visit(card.canvas, depth + 1);
      }
    }
  }
  await visit(board);
  return map;
}

function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export async function decomposeBoardToManifest(
  rawBoard: Board,
): Promise<DecomposedBoard> {
  const board = await sealBoard(rawBoard);
  const objects = new Map<string, DecomposedObject>();
  const assets = new Map<string, Blob>();
  const boards: Record<string, ManifestBoardEntry> = {};

  async function putObject(
    entity_type: ManifestEntityType,
    obj: Record<string, unknown>,
  ): Promise<string> {
    const payload = canonicalJson(obj);
    if (utf8Length(payload) > MAX_OBJECT_BYTES) {
      throw Error("画布单个组件数据超过 2 MB 限制");
    }
    const hash = await sha256Text(payload);
    if (!objects.has(hash)) {
      objects.set(hash, { hash, entity_type, payload });
    }
    return hash;
  }

  async function serializeCardObject(c: Card): Promise<Record<string, unknown>> {
    const raw = { ...(c as Record<string, unknown>) };
    delete raw.canvas;
    delete raw.blob;

    if (c.blob) {
      const archiveFile = await blobSha256(c.blob);
      assets.set(archiveFile, c.blob);
      raw.archiveFile = archiveFile;
      raw.blobType = c.blob.type;
      if (c.blob instanceof File) {
        raw.blobName = c.blob.name;
        raw.blobLastModified = c.blob.lastModified;
      } else {
        delete raw.blobName;
        delete raw.blobLastModified;
      }
    }

    if (c.kind === "gallery" && Array.isArray(c.gallery)) {
      const items: Record<string, unknown>[] = [];
      for (const item of c.gallery) {
        const itemRec: Record<string, unknown> = {
          ...(item as Record<string, unknown>),
        };
        delete itemRec.blob;
        if (item.blob) {
          const itemHash = await blobSha256(item.blob);
          assets.set(itemHash, item.blob);
          itemRec.archiveFile = itemHash;
          itemRec.blobType = item.blob.type;
          if (item.blob instanceof File) {
            itemRec.blobName = item.blob.name;
            itemRec.blobLastModified = item.blob.lastModified;
          } else {
            delete itemRec.blobName;
            delete itemRec.blobLastModified;
          }
        }
        items.push(stripUndefined(itemRec));
      }
      raw.gallery = items;
    }

    return stripUndefined(raw);
  }

  async function visitBoard(b: Board, fallbackKey: string): Promise<string> {
    let boardKey =
      typeof b.id === "string" && b.id.length > 0 ? b.id : fallbackKey;
    while (boardKey in boards) {
      boardKey = `${boardKey}:${Object.keys(boards).length}`;
    }
    // Reserve key before descending into children so siblings cannot collide.
    boards[boardKey] = {} as ManifestBoardEntry;

    const meta: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(b as Record<string, unknown>)) {
      if (
        k !== "cards" &&
        k !== "groups" &&
        k !== "connections" &&
        k !== "strokes" &&
        k !== "schedule" &&
        k !== "sync" &&
        v !== undefined &&
        v !== null
      ) {
        meta[k] = v;
      }
    }
    meta.version = 1;
    if (b.connections !== undefined) meta.hasConnections = true;
    if (b.strokes !== undefined) meta.hasStrokes = true;
    const meta_hash = await putObject("board_meta", meta);

    const cards: ManifestCardRef[] = [];
    for (const card of b.cards || []) {
      const cardObj = await serializeCardObject(card);
      const hash = await putObject("card", cardObj);
      const entry: ManifestCardRef = {
        id: String(card.id),
        kind: String(card.kind || "text"),
        hash,
      };
      if (card.canvas) {
        entry.child_board_id = await visitBoard(
          card.canvas,
          `child:${card.id}`,
        );
      }
      cards.push(entry);
    }

    const groups: ManifestEntityRef[] = [];
    for (const g of b.groups || []) {
      groups.push({
        id: String(g.id),
        hash: await putObject("group", stripUndefined({ ...g })),
      });
    }

    const connections: ManifestEntityRef[] = [];
    for (const conn of b.connections || []) {
      connections.push({
        id: String(conn.id),
        hash: await putObject("connection", stripUndefined({ ...conn })),
      });
    }

    const strokes: ManifestEntityRef[] = [];
    for (const stroke of b.strokes || []) {
      strokes.push({
        id: String(stroke.id),
        hash: await putObject("stroke", stripUndefined({ ...stroke })),
      });
    }

    const baseEntry: Omit<ManifestBoardEntry, "board_hash"> = {
      id: boardKey,
      meta_hash,
      cards,
      groups,
      connections,
      strokes,
      ...(b.sync && typeof b.sync === "object"
        ? { sync: JSON.parse(canonicalJson(b.sync)) }
        : {}),
    };
    const board_hash = await computeBoardHash(baseEntry);
    boards[boardKey] = { ...baseEntry, board_hash };
    return boardKey;
  }

  const root_board_id = await visitBoard(board, "root");
  let schedule: ManifestSchedule | undefined;
  if (board.schedule && typeof board.schedule === "object") {
    const schedMeta: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(
      board.schedule as unknown as Record<string, unknown>,
    )) {
      if (k !== "items" && v !== undefined && v !== null) {
        schedMeta[k] = v;
      }
    }
    schedMeta.version = 1;
    const meta_hash = await putObject("schedule_meta", schedMeta);
    const items: ManifestEntityRef[] = [];
    for (const item of board.schedule.items || []) {
      items.push({
        id: String(item.id),
        hash: await putObject("schedule_item", stripUndefined({ ...item })),
      });
    }
    schedule = { meta_hash, items };
  }

  const manifest: CanvasManifest = {
    schema: 2,
    root_board_id,
    boards,
    ...(schedule ? { schedule } : {}),
  };
  const encodedManifest = canonicalJson(manifest);
  if (utf8Length(encodedManifest) > MAX_MANIFEST_BYTES) {
    throw Error("画布结构索引超过 2 MB 限制");
  }
  const manifestHash = await sha256Text(encodedManifest);
  return { manifest, manifestHash, objects, assets };
}

export function manifestObjectTypes(
  manifest: CanvasManifest,
): Map<string, ManifestEntityType> {
  const types = new Map<string, ManifestEntityType>();
  for (const board of Object.values(manifest.boards || {})) {
    if (typeof board.meta_hash === "string") {
      types.set(board.meta_hash, "board_meta");
    }
    for (const c of board.cards || []) {
      if (typeof c.hash === "string") types.set(c.hash, "card");
    }
    for (const g of board.groups || []) {
      if (typeof g.hash === "string") types.set(g.hash, "group");
    }
    for (const conn of board.connections || []) {
      if (typeof conn.hash === "string") types.set(conn.hash, "connection");
    }
    for (const stroke of board.strokes || []) {
      if (typeof stroke.hash === "string") types.set(stroke.hash, "stroke");
    }
  }
  if (manifest.schedule) {
    if (typeof manifest.schedule.meta_hash === "string") {
      types.set(manifest.schedule.meta_hash, "schedule_meta");
    }
    for (const item of manifest.schedule.items || []) {
      if (typeof item.hash === "string") types.set(item.hash, "schedule_item");
    }
  }
  return types;
}

export function manifestObjectHashes(manifest: CanvasManifest): Set<string> {
  return new Set(manifestObjectTypes(manifest).keys());
}

export function diffManifestForPull(
  remoteManifest: CanvasManifest,
  availableHashes: Set<string>,
): string[] {
  const missing: string[] = [];
  for (const hash of manifestObjectHashes(remoteManifest)) {
    if (!availableHashes.has(hash)) missing.push(hash);
  }
  missing.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return missing;
}

export function collectManifestAssetRefs(
  manifest: CanvasManifest,
  objectsByHash: Map<string, string>,
): Map<string, string> {
  const refs = new Map<string, string>();
  for (const board of Object.values(manifest.boards || {})) {
    for (const cEntry of board.cards || []) {
      const raw = objectsByHash.get(cEntry.hash);
      if (!raw) continue;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw Error("画布组件数据无效");
      }
      if (typeof parsed.archiveFile === "string") {
        if (!HEX_64_RE.test(parsed.archiveFile)) throw Error("附件引用无效");
        refs.set(
          parsed.archiveFile,
          (typeof parsed.blobType === "string" && parsed.blobType) ||
            (typeof parsed.mime === "string" && parsed.mime) ||
            "application/octet-stream",
        );
      }
      if (parsed.kind === "gallery" && Array.isArray(parsed.gallery)) {
        for (const item of parsed.gallery) {
          if (item && typeof item === "object") {
            const rec = item as Record<string, unknown>;
            if (typeof rec.archiveFile === "string") {
              if (!HEX_64_RE.test(rec.archiveFile)) throw Error("附件引用无效");
              refs.set(
                rec.archiveFile,
                (typeof rec.blobType === "string" && rec.blobType) ||
                  (typeof rec.mime === "string" && rec.mime) ||
                  "application/octet-stream",
              );
            }
          }
        }
      }
    }
  }
  return refs;
}

export async function assembleBoardFromManifest(
  manifest: CanvasManifest,
  objectsByHash: Map<string, string>,
  assetsByHash: Map<string, Blob>,
): Promise<Board> {
  if (
    !manifest ||
    manifest.schema !== 2 ||
    typeof manifest.root_board_id !== "string" ||
    !manifest.boards ||
    !manifest.boards[manifest.root_board_id]
  ) {
    throw Error("画布结构索引无效");
  }

  const boards = manifest.boards;
  const visited = new Set<string>();
  let elementCount = 0;

  function loadObj(hash: string): Record<string, unknown> {
    const raw = objectsByHash.get(hash);
    if (raw === undefined) throw Error(`缺少画布组件 ${hash.slice(0, 8)}`);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw Error("画布组件格式无效");
    }
    return parsed as Record<string, unknown>;
  }

  function buildBoard(boardId: string, depth = 0): Record<string, unknown> {
    if (depth > MAX_DEPTH || visited.has(boardId)) {
      throw Error("画布层级过深或存在循环引用");
    }
    visited.add(boardId);
    const entry = boards[boardId];
    if (!entry) throw Error("画布结构引用了不存在的子画布");

    const meta = loadObj(entry.meta_hash);
    const hasConns = Boolean(meta.hasConnections);
    const hasStrokes = Boolean(meta.hasStrokes);
    delete meta.hasConnections;
    delete meta.hasStrokes;

    const board: Record<string, unknown> = { ...meta, version: 1 };
    const cardEntries = entry.cards || [];
    const groupEntries = entry.groups || [];
    const connEntries = entry.connections || [];
    const strokeEntries = entry.strokes || [];

    elementCount += cardEntries.length + groupEntries.length + connEntries.length;
    if (elementCount > MAX_ELEMENTS) throw Error("画布元素过多");

    board.cards = cardEntries.map((cEntry) => {
      const card = loadObj(cEntry.hash);
      if (typeof cEntry.child_board_id === "string") {
        card.canvas = buildBoard(cEntry.child_board_id, depth + 1);
      }
      return card;
    });
    board.groups = groupEntries.map((g) => loadObj(g.hash));
    if (connEntries.length > 0 || hasConns) {
      board.connections = connEntries.map((c) => loadObj(c.hash));
    }
    if (strokeEntries.length > 0 || hasStrokes) {
      board.strokes = strokeEntries.map((s) => loadObj(s.hash));
    }
    if (entry.sync && typeof entry.sync === "object") {
      board.sync = entry.sync;
    }
    return board;
  }

  const root = buildBoard(manifest.root_board_id, 0);
  if (manifest.schedule) {
    const schedMeta = loadObj(manifest.schedule.meta_hash);
    root.schedule = {
      ...schedMeta,
      version: 1,
      items: (manifest.schedule.items || []).map((it) => loadObj(it.hash)),
    };
  }

  return importBoard(JSON.stringify(root), (id) => assetsByHash.get(id));
}
