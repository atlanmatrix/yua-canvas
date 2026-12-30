import { digest } from "./cloud";
import { pruneConnections } from "../canvas/connections";
import { locateBoard } from "../../data/canvasHierarchy";
import type { ContactEntry } from "../schedule/contactsData";
import type { ScheduleItem, ScheduleState } from "../schedule/scheduleData";
import type { Board, Card } from "../../data";
import { MAX_TOMBSTONES_CLIENT, diff3Lines, semanticMergeEqual } from "./canvasMergeHelpers";

export type ConflictEntityType =
  | "card"
  | "group"
  | "connection"
  | "stroke"
  | "schedule_item"
  | "board";

export type ConflictType =
  | "modify_modify"
  | "modify_delete"
  | "delete_modify"
  | "add_add"
  | "board_property"
  | "dangling_connection";

export type ConflictChoice = "local" | "remote" | "both";

export type CanvasConflict = {
  id: string;
  entityType: ConflictEntityType;
  entityId: string;
  entityTitle: string;
  entityKind: string;
  boardPath: string[];
  boardPathNames: string[];
  conflictType: ConflictType;
  fields: string[];
  summary: string;
  localValue: Record<string, unknown> | null;
  remoteValue: Record<string, unknown> | null;
  baseValue: Record<string, unknown> | null;
};

export function normalizeServerConflicts(raw: unknown): CanvasConflict[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      id: String(item.id || ""),
      entityType: String(item.entity_type || item.entityType || "card") as ConflictEntityType,
      entityId: String(item.entity_id || item.entityId || ""),
      entityTitle: String(item.entity_title || item.entityTitle || ""),
      entityKind: String(item.entity_kind || item.entityKind || "file"),
      boardPath: Array.isArray(item.board_path || item.boardPath)
        ? ((item.board_path || item.boardPath) as unknown[]).map(String)
        : [],
      boardPathNames: Array.isArray(item.board_path_names || item.boardPathNames)
        ? ((item.board_path_names || item.boardPathNames) as unknown[]).map(String)
        : [],
      conflictType: String(
        item.conflict_type || item.conflictType || "modify_modify",
      ) as ConflictType,
      fields: Array.isArray(item.fields) ? item.fields.map(String) : [],
      summary: String(item.summary || ""),
      localValue: (item.local_value ?? item.localValue ?? null) as Record<string, unknown> | null,
      remoteValue: (item.remote_value ?? item.remoteValue ?? null) as Record<string, unknown> | null,
      baseValue: (item.base_value ?? item.baseValue ?? null) as Record<string, unknown> | null,
    }));
}

export async function hashBoardBlobs(
  board: Board,
  hashes = new WeakMap<Blob, string>(),
): Promise<WeakMap<Blob, string>> {
  for (const card of board.cards) {
    if (card.blob && !hashes.has(card.blob)) {
      hashes.set(card.blob, await digest(await card.blob.arrayBuffer()));
    }
    if (card.gallery?.length) {
      for (const item of card.gallery) {
        if (item.blob && !hashes.has(item.blob)) {
          hashes.set(item.blob, await digest(await item.blob.arrayBuffer()));
        }
      }
    }
    if (card.canvas) await hashBoardBlobs(card.canvas, hashes);
  }
  return hashes;
}

const CARD_GROUPS: [string, string[]][] = [
  ["position", ["x", "y"]],
  [
    "size",
    [
      "width",
      "height",
      "displayMode",
      "customSize",
      "previewWidth",
      "previewHeight",
      "contentAspectRatio",
    ],
  ],
  ["text", ["text", "textRuns"]],
  [
    "attachment",
    ["blob", "mime", "blobType", "blobName", "blobLastModified"],
  ],
];
const CARD_SCALARS = [
  "title",
  "color",
  "remark",
  "masked",
  "pin",
  "pinColor",
  "group",
  "strokesHidden",
  "galleryViewMode",
  "textStyle",
  "textMode",
  "markdownMode",
  "linkDisabled",
  "textAutoHeight",
  "editableFile",
  "autoTitle",
  "pdfPage",
  "slidePage",
  "meeting",
  "meetingTodo",
];
const CARD_SUBITEMS = ["tasks", "anchors", "strokes", "gallery"] as const;

function cardPreview(card: Card | undefined): Record<string, unknown> | null {
  if (!card) return null;
  const { canvas, blob, gallery, ...rest } = card;
  return {
    ...rest,
    ...(blob ? { blobSize: blob.size, blobType: blob.type } : {}),
    ...(gallery ? { galleryCount: gallery.length } : {}),
    ...(canvas ? { canvasCardCount: canvas.cards.length } : {}),
  };
}

function entityTitle(type: ConflictEntityType, ...items: (Record<string, unknown> | undefined)[]): string {
  for (const it of items) {
    if (!it) continue;
    if (type === "card") {
      const t = String(it.title || "").trim();
      const body = String(it.text || "").trim();
      return t || (body ? body.slice(0, 40) : String(it.kind || "card"));
    }
    if (type === "group") return String(it.name || "").trim() || "分组";
    if (type === "connection") return String(it.label || "").trim() || "连线";
    if (type === "schedule_item") return String(it.title || "").trim() || "日程事项";
  }
  return type;
}

function makeConflict(
  entityType: ConflictEntityType,
  entityId: string,
  boardPath: string[],
  boardPathNames: string[],
  conflictType: ConflictType,
  fields: string[],
  summary: string,
  localObj: Record<string, unknown> | undefined,
  remoteObj: Record<string, unknown> | undefined,
  baseObj: Record<string, unknown> | undefined,
  title?: string,
  kind?: string,
): CanvasConflict {
  return {
    id: `${entityType}:${boardPath.join("/")}:${entityId}`,
    entityType,
    entityId,
    entityTitle: title || entityTitle(entityType, localObj, remoteObj, baseObj),
    entityKind: kind || String((localObj || remoteObj || baseObj)?.kind || entityType),
    boardPath: [...boardPath],
    boardPathNames: [...boardPathNames],
    conflictType,
    fields,
    summary,
    localValue: entityType === "card" ? cardPreview(localObj as Card | undefined) : (localObj ? structuredClone(localObj) : null),
    remoteValue: entityType === "card" ? cardPreview(remoteObj as Card | undefined) : (remoteObj ? structuredClone(remoteObj) : null),
    baseValue: entityType === "card" ? cardPreview(baseObj as Card | undefined) : (baseObj ? structuredClone(baseObj) : null),
  };
}

function threeWay<T>(b: T, r: T, l: T, blobs: WeakMap<Blob, string>): { value: T; conflicted: boolean; auto: boolean } {
  if (semanticMergeEqual(r, b, blobs)) {
    return { value: l, conflicted: false, auto: !semanticMergeEqual(l, b, blobs) };
  }
  if (semanticMergeEqual(l, b, blobs) || semanticMergeEqual(l, r, blobs)) {
    return { value: r, conflicted: false, auto: true };
  }
  return { value: l, conflicted: true, auto: false };
}

function mergeKeyed<T extends { id: string }>(
  bList: T[],
  rList: T[],
  lList: T[],
  blobs: WeakMap<Blob, string>,
): { merged: T[]; conflicted: boolean; auto: number } {
  const bMap = new Map(bList.map((x) => [x.id, x]));
  const rMap = new Map(rList.map((x) => [x.id, x]));
  const lMap = new Map(lList.map((x) => [x.id, x]));
  const ordered = [...new Set([...rMap.keys(), ...lMap.keys(), ...bMap.keys()])];
  const merged: T[] = [];
  let conflicted = false;
  let auto = 0;
  for (const id of ordered) {
    const b = bMap.get(id), r = rMap.get(id), l = lMap.get(id);
    if (!b) {
      if (r && !l) merged.push(r);
      else if (l && !r) { merged.push(l); auto++; }
      else if (r && l) { merged.push(l); if (!semanticMergeEqual(r, l, blobs)) conflicted = true; }
      continue;
    }
    if (!r && !l) continue;
    if (!r) { if (semanticMergeEqual(b, l, blobs)) auto++; else { merged.push(l!); conflicted = true; } continue; }
    if (!l) { if (semanticMergeEqual(b, r, blobs)) auto++; else { merged.push(r); conflicted = true; } continue; }
    if (semanticMergeEqual(r, b, blobs)) { merged.push(l); if (!semanticMergeEqual(l, b, blobs)) auto++; continue; }
    if (semanticMergeEqual(l, b, blobs) || semanticMergeEqual(l, r, blobs)) { merged.push(r); continue; }
    const item: Record<string, unknown> = { id };
    let itemConflicted = false;
    let itemAuto = 0;
    for (const k of new Set([...Object.keys(b), ...Object.keys(r), ...Object.keys(l)])) {
      if (k === "id" || k === "updatedAt") continue;
      const res = threeWay((b as any)[k], (r as any)[k], (l as any)[k], blobs);
      if (res.conflicted) itemConflicted = true;
      else if (res.auto) itemAuto++;
      if (res.value !== undefined) item[k] = res.value;
    }
    const ts = Math.max((r as any).updatedAt || 0, (l as any).updatedAt || 0);
    if (ts > 0) item.updatedAt = ts;
    if (itemConflicted) {
      merged.push(l);
      conflicted = true;
    } else {
      merged.push(item as T);
      auto += itemAuto || 1;
    }
  }
  return { merged, conflicted, auto };
}

function mergeCard(
  b: Card,
  r: Card,
  l: Card,
  path: string[],
  pathNames: string[],
  blobs: WeakMap<Blob, string>,
  conflicts: CanvasConflict[],
  counter: { auto: number },
): Card {
  if (r.locked || l.locked || !semanticMergeEqual(r.lock, l.lock, blobs)) {
    if (semanticMergeEqual(r, b, blobs)) {
      if (!semanticMergeEqual(l, b, blobs)) counter.auto++;
      return l;
    }
    if (semanticMergeEqual(l, b, blobs) || semanticMergeEqual(l, r, blobs)) return r;
    conflicts.push(makeConflict("card", l.id, path, pathNames, "modify_modify", ["lock"], "加密组件在两端均有修改", l, r, b));
    return l;
  }
  if (r.kind !== l.kind) {
    conflicts.push(makeConflict("card", l.id, path, pathNames, "modify_modify", ["kind"], "卡片类型在两端修改冲突", l, r, b));
    return l;
  }
  const merged: Record<string, unknown> = {
    id: l.id,
    kind: l.kind,
    ...(l.createdAt ?? r.createdAt ? { createdAt: l.createdAt ?? r.createdAt } : {}),
  };
  const cfields: string[] = [];
  const handled = new Set(["id", "kind", "createdAt", "updatedAt", "canvas"]);
  for (const [gname, keys] of CARD_GROUPS) {
    keys.forEach((k) => handled.add(k));
    const slice = (src: Card) => Object.fromEntries(keys.filter((k) => (src as any)[k] !== undefined).map((k) => [k, (src as any)[k]]));
    let res = threeWay(slice(b), slice(r), slice(l), blobs);
    if (res.conflicted && gname === "text") {
      const canDiff3 =
        (l.kind === "file" ||
          l.kind === "mermaid" ||
          (l.kind as string) === "text") &&
        typeof b.text === "string" &&
        typeof r.text === "string" &&
        typeof l.text === "string";
      const runsRes = threeWay(b.textRuns, r.textRuns, l.textRuns, blobs);
      if (canDiff3 && !runsRes.conflicted) {
        const lineMerge = diff3Lines(b.text, r.text, l.text);
        if (!lineMerge.conflicted) {
          res = {
            value: {
              text: lineMerge.text,
              ...(runsRes.value !== undefined ? { textRuns: runsRes.value } : {}),
            },
            conflicted: false,
            auto: true,
          };
        }
      }
    }
    if (res.conflicted) cfields.push(gname);
    else if (res.auto) counter.auto++;
    Object.assign(merged, res.value);
  }
  for (const key of CARD_SCALARS) {
    handled.add(key);
    const res = threeWay((b as any)[key], (r as any)[key], (l as any)[key], blobs);
    if (res.conflicted) cfields.push(key);
    else if (res.auto) counter.auto++;
    if (res.value !== undefined) merged[key] = res.value;
  }
  for (const key of CARD_SUBITEMS) {
    handled.add(key);
    if ((b as any)[key] === undefined && (r as any)[key] === undefined && (l as any)[key] === undefined) continue;
    const sub = mergeKeyed(((b as any)[key] || []) as any[], ((r as any)[key] || []) as any[], ((l as any)[key] || []) as any[], blobs);
    if (sub.conflicted) cfields.push(key);
    counter.auto += sub.auto;
    if (sub.merged.length || (l as any)[key] !== undefined || (r as any)[key] !== undefined) {
      merged[key] = sub.merged;
    }
  }
  for (const key of new Set([...Object.keys(b), ...Object.keys(r), ...Object.keys(l)])) {
    if (handled.has(key)) continue;
    const res = threeWay((b as any)[key], (r as any)[key], (l as any)[key], blobs);
    if (res.conflicted) cfields.push(key);
    else if (res.auto) counter.auto++;
    if (res.value !== undefined) merged[key] = res.value;
  }
  if (b.canvas && r.canvas && l.canvas) {
    merged.canvas = mergeBoardThreeWay(
      b.canvas,
      r.canvas,
      l.canvas,
      [...path, l.id],
      [...pathNames, entityTitle("card", l, r, b)],
      blobs,
      conflicts,
      counter,
    );
  } else if (l.canvas || r.canvas) {
    const res = threeWay(b.canvas, r.canvas, l.canvas, blobs);
    if (res.conflicted) cfields.push("canvas");
    else if (res.auto) counter.auto++;
    if (res.value !== undefined) merged.canvas = res.value;
  }
  const ts = Math.max(r.updatedAt || 0, l.updatedAt || 0);
  if (ts > 0) merged.updatedAt = ts;
  if (cfields.length) {
    conflicts.push(makeConflict("card", l.id, path, pathNames, "modify_modify", cfields, `卡片字段冲突 (${cfields.join(", ")})`, l, r, b));
  }
  return merged as Card;
}

function mergeScheduleThreeWay(
  b: ScheduleState | undefined,
  r: ScheduleState | undefined,
  l: ScheduleState | undefined,
  blobs: WeakMap<Blob, string>,
  conflicts: CanvasConflict[],
  counter: { auto: number },
): ScheduleState | undefined {
  if (!r && !l) return undefined;
  if (!b) {
    if (r && !l) return r;
    if (l && !r) {
      counter.auto++;
      return l;
    }
    b = {
      version: 1,
      month: r!.month || l!.month,
      selectedDate: r!.selectedDate || l!.selectedDate,
      items: [],
    };
  }
  const bMap = new Map((b?.items || []).map((x) => [x.id, x]));
  const rMap = new Map((r?.items || []).map((x) => [x.id, x]));
  const lMap = new Map((l?.items || []).map((x) => [x.id, x]));
  const items: ScheduleItem[] = [];
  for (const id of new Set([...rMap.keys(), ...lMap.keys(), ...bMap.keys()])) {
    const bi = bMap.get(id), ri = rMap.get(id), li = lMap.get(id);
    if (!bi) {
      if (ri && !li) items.push(ri);
      else if (li && !ri) { items.push(li); counter.auto++; }
      else if (ri && li) {
        items.push(li);
        if (!semanticMergeEqual(ri, li, blobs)) {
          conflicts.push(makeConflict("schedule_item", id, [], [], "add_add", [], "日程事项在两端新增冲突", li as any, ri as any, undefined));
        }
      }
      continue;
    }
    if (!ri && !li) continue;
    if (!ri) { if (semanticMergeEqual(bi, li, blobs)) counter.auto++; else { items.push(li!); conflicts.push(makeConflict("schedule_item", id, [], [], "modify_delete", [], "日程在本地修改但云端已删除", li as any, undefined, bi as any)); } continue; }
    if (!li) { if (semanticMergeEqual(bi, ri, blobs)) counter.auto++; else { items.push(ri); conflicts.push(makeConflict("schedule_item", id, [], [], "delete_modify", [], "日程在本地删除但云端已修改", undefined, ri as any, bi as any)); } continue; }
    if (semanticMergeEqual(ri, bi, blobs)) { items.push(li); if (!semanticMergeEqual(li, bi, blobs)) counter.auto++; continue; }
    if (semanticMergeEqual(li, bi, blobs) || semanticMergeEqual(li, ri, blobs)) { items.push(ri); continue; }
    const out: Record<string, unknown> = { id };
    const cfields: string[] = [];
    for (const key of new Set([...Object.keys(bi), ...Object.keys(ri), ...Object.keys(li)])) {
      if (key === "id" || key === "updatedAt") continue;
      if (key === "completedDates") {
        const bs = new Set(bi.completedDates || []), rs = new Set(ri.completedDates || []), ls = new Set(li.completedDates || []);
        const dates = [...new Set([...[...rs].filter((d) => ls.has(d) || !bs.has(d)), ...[...ls].filter((d) => !bs.has(d))])].sort();
        if (dates.length) out.completedDates = dates;
        counter.auto++;
        continue;
      }
      const res = threeWay((bi as any)[key], (ri as any)[key], (li as any)[key], blobs);
      if (res.conflicted) cfields.push(key);
      else if (res.auto) counter.auto++;
      if (res.value !== undefined) out[key] = res.value;
    }
    if (cfields.length) {
      conflicts.push(makeConflict("schedule_item", id, [], [], "modify_modify", cfields, `日程字段冲突 (${cfields.join(", ")})`, li as any, ri as any, bi as any));
    }
    const ts = Math.max(ri.updatedAt || 0, li.updatedAt || 0);
    if (ts > 0) out.updatedAt = ts;
    items.push(out as ScheduleItem);
  }
  const tpl = l || r || b!;
  return { ...tpl, version: 1, items };
}

function mergeContacts(
  base: ContactEntry[] | undefined,
  remote: ContactEntry[] | undefined,
  local: ContactEntry[] | undefined,
): ContactEntry[] | undefined {
  if (!base?.length && !remote?.length && !local?.length) return undefined;
  const bMap = new Map((base || []).map((c) => [c.id, c]));
  const rMap = new Map((remote || []).map((c) => [c.id, c]));
  const lMap = new Map((local || []).map((c) => [c.id, c]));
  const order: string[] = [];
  const seen = new Set<string>();
  for (const list of [local || [], remote || [], base || []]) {
    for (const c of list) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        order.push(c.id);
      }
    }
  }
  const merged: ContactEntry[] = [];
  for (const id of order) {
    const bc = bMap.get(id);
    const rc = rMap.get(id);
    const lc = lMap.get(id);
    if (!bc) {
      if (rc && lc) {
        merged.push((lc.updatedAt || 0) >= (rc.updatedAt || 0) ? lc : rc);
      } else if (lc) {
        merged.push(lc);
      } else if (rc) {
        merged.push(rc);
      }
      continue;
    }
    if (!rc && !lc) continue;
    if (!rc) {
      if (JSON.stringify(bc) !== JSON.stringify(lc)) merged.push(lc!);
      continue;
    }
    if (!lc) {
      if (JSON.stringify(bc) !== JSON.stringify(rc)) merged.push(rc);
      continue;
    }
    if (JSON.stringify(rc) === JSON.stringify(bc)) {
      merged.push(lc);
    } else if (JSON.stringify(lc) === JSON.stringify(bc)) {
      merged.push(rc);
    } else {
      merged.push((lc.updatedAt || 0) >= (rc.updatedAt || 0) ? lc : rc);
    }
  }
  return merged.length > 0 ? merged : undefined;
}

function mergeViewportMeta<T>(
  bVal: T | undefined,
  rVal: T | undefined,
  lVal: T | undefined,
  rUpdatedAt: number,
  lUpdatedAt: number,
  blobs: WeakMap<Blob, string>,
): T | undefined {
  if (semanticMergeEqual(rVal, bVal, blobs)) return lVal;
  if (semanticMergeEqual(lVal, bVal, blobs) || semanticMergeEqual(lVal, rVal, blobs)) {
    return rVal;
  }
  return lUpdatedAt >= rUpdatedAt ? lVal : rVal;
}

function mergeViewportNoBase<T>(
  rVal: T | undefined,
  lVal: T | undefined,
  rUpdatedAt: number,
  lUpdatedAt: number,
  blobs: WeakMap<Blob, string>,
): T | undefined {
  if (rVal === undefined) return lVal;
  if (lVal === undefined) return rVal;
  if (semanticMergeEqual(rVal, lVal, blobs)) return lVal;
  return lUpdatedAt >= rUpdatedAt ? lVal : rVal;
}

function mergeBoardThreeWay(
  b: Board,
  r: Board,
  l: Board,
  path: string[],
  pathNames: string[],
  blobs: WeakMap<Blob, string>,
  conflicts: CanvasConflict[],
  counter: { auto: number },
): Board {
  const out: Board = {
    version: 1,
    ...(l.id || r.id || b.id ? { id: l.id || r.id || b.id } : {}),
    cards: [],
    groups: [],
  };
  const rSyncTs = r.sync?.updatedAt || 0;
  const lSyncTs = l.sync?.updatedAt || 0;
  const mergedView = mergeViewportMeta(b.view, r.view, l.view, rSyncTs, lSyncTs, blobs);
  if (mergedView !== undefined) out.view = mergedView;
  const mergedActivePath = !path.length
    ? mergeViewportMeta(b.activePath, r.activePath, l.activePath, rSyncTs, lSyncTs, blobs)
    : undefined;
  for (const prop of ["parentCreated", "strokesHidden", "lockProfile", "protection"] as const) {
    const res = threeWay(b[prop], r[prop], l[prop], blobs);
    if (res.conflicted) {
      conflicts.push(makeConflict("board", prop, path, pathNames, "board_property", [prop], `画布属性 ${prop} 冲突`, { [prop]: l[prop] }, { [prop]: r[prop] }, { [prop]: b[prop] }, prop, "board"));
    } else if (res.auto) counter.auto++;
    if (res.value !== undefined) (out as any)[prop] = res.value;
  }

  // Cards
  const bc = new Map(b.cards.map((c) => [c.id, c]));
  const rc = new Map(r.cards.map((c) => [c.id, c]));
  const lc = new Map(l.cards.map((c) => [c.id, c]));
  for (const id of new Set([...rc.keys(), ...lc.keys(), ...bc.keys()])) {
    const bItem = bc.get(id), rItem = rc.get(id), lItem = lc.get(id);
    if (!bItem) {
      if (rItem && !lItem) out.cards.push(rItem);
      else if (lItem && !rItem) { out.cards.push(lItem); counter.auto++; }
      else if (rItem && lItem) {
        if (semanticMergeEqual(rItem, lItem, blobs)) out.cards.push(rItem);
        else { out.cards.push(lItem); conflicts.push(makeConflict("card", id, path, pathNames, "add_add", [], "卡片在两端均有新增", lItem, rItem, undefined)); }
      }
      continue;
    }
    if (!rItem && !lItem) continue;
    if (!rItem) { if (semanticMergeEqual(bItem, lItem, blobs)) counter.auto++; else { out.cards.push(lItem!); conflicts.push(makeConflict("card", id, path, pathNames, "modify_delete", [], "本地修改了云端已删除的卡片", lItem, undefined, bItem)); } continue; }
    if (!lItem) { if (semanticMergeEqual(bItem, rItem, blobs)) counter.auto++; else { out.cards.push(rItem); conflicts.push(makeConflict("card", id, path, pathNames, "delete_modify", [], "本地删除了云端已修改的卡片", undefined, rItem, bItem)); } continue; }
    out.cards.push(mergeCard(bItem, rItem, lItem, path, pathNames, blobs, conflicts, counter));
  }

  // Groups, connections, strokes
  const mergeGeneric = <T extends { id: string }>(
    etype: ConflictEntityType,
    bList: T[],
    rList: T[],
    lList: T[],
  ): T[] => {
    const bm = new Map(bList.map((x) => [x.id, x]));
    const rm = new Map(rList.map((x) => [x.id, x]));
    const lm = new Map(lList.map((x) => [x.id, x]));
    const resList: T[] = [];
    for (const id of new Set([...rm.keys(), ...lm.keys(), ...bm.keys()])) {
      const bi = bm.get(id), ri = rm.get(id), li = lm.get(id);
      if (!bi) {
        if (ri && !li) resList.push(ri);
        else if (li && !ri) { resList.push(li); counter.auto++; }
        else if (ri && li) {
          resList.push(li);
          if (!semanticMergeEqual(ri, li, blobs)) conflicts.push(makeConflict(etype, id, path, pathNames, "add_add", [], `${etype} 在两端均有新增`, li as any, ri as any, undefined));
        }
        continue;
      }
      if (!ri && !li) continue;
      if (!ri) { if (semanticMergeEqual(bi, li, blobs)) counter.auto++; else { resList.push(li!); conflicts.push(makeConflict(etype, id, path, pathNames, "modify_delete", [], "本地修改但云端已删除", li as any, undefined, bi as any)); } continue; }
      if (!li) { if (semanticMergeEqual(bi, ri, blobs)) counter.auto++; else { resList.push(ri); conflicts.push(makeConflict(etype, id, path, pathNames, "delete_modify", [], "本地删除但云端已修改", undefined, ri as any, bi as any)); } continue; }
      if (semanticMergeEqual(ri, bi, blobs)) { resList.push(li); if (!semanticMergeEqual(li, bi, blobs)) counter.auto++; continue; }
      if (semanticMergeEqual(li, bi, blobs) || semanticMergeEqual(li, ri, blobs)) { resList.push(ri); continue; }
      const item: Record<string, unknown> = { id };
      const cfields: string[] = [];
      for (const k of new Set([...Object.keys(bi), ...Object.keys(ri), ...Object.keys(li)])) {
        if (k === "id" || k === "updatedAt") continue;
        const v = threeWay((bi as any)[k], (ri as any)[k], (li as any)[k], blobs);
        if (v.conflicted) cfields.push(k);
        else if (v.auto) counter.auto++;
        if (v.value !== undefined) item[k] = v.value;
      }
      if (cfields.length) conflicts.push(makeConflict(etype, id, path, pathNames, "modify_modify", cfields, `属性冲突 (${cfields.join(", ")})`, li as any, ri as any, bi as any));
      else counter.auto++;
      resList.push(item as T);
    }
    return resList;
  };

  out.groups = mergeGeneric("group", b.groups, r.groups, l.groups);
  if (b.connections || r.connections || l.connections) {
    out.connections = mergeGeneric("connection", b.connections || [], r.connections || [], l.connections || []);
  }
  if (b.strokes || r.strokes || l.strokes) {
    out.strokes = mergeGeneric("stroke", b.strokes || [], r.strokes || [], l.strokes || []);
  }
  if (!path.length && (b.schedule || r.schedule || l.schedule)) {
    const s = mergeScheduleThreeWay(b.schedule, r.schedule, l.schedule, blobs, conflicts, counter);
    if (s) out.schedule = s;
  }
  if (!path.length && (b.contacts || r.contacts || l.contacts)) {
    const c = mergeContacts(b.contacts, r.contacts, l.contacts);
    if (c) out.contacts = c;
  }
  const pruned = pruneConnections(out);
  if (!path.length && Array.isArray(mergedActivePath) && mergedActivePath.length > 0) {
    const safePath = locateBoard(pruned, mergedActivePath).path;
    if (safePath.length > 0) pruned.activePath = safePath;
  }
  const tombs: Record<string, number> = { ...(r.sync?.tombstones || {}), ...(l.sync?.tombstones || {}) };
  for (const [k, ts] of Object.entries(r.sync?.tombstones || {})) {
    if (ts > (tombs[k] || 0)) tombs[k] = ts;
  }
  const live = new Set<string>([
    ...pruned.cards.map((c) => `card:${c.id}`),
    ...pruned.groups.map((g) => `group:${g.id}`),
    ...(pruned.connections || []).map((c) => `connection:${c.id}`),
    ...(pruned.strokes || []).map((s) => `stroke:${s.id}`),
    ...(pruned.schedule?.items || []).map((it) => `schedule:${it.id}`),
  ]);
  const cleanTombs = Object.fromEntries(
    Object.entries(tombs)
      .filter(([k]) => !live.has(k))
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_TOMBSTONES_CLIENT)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  const updatedAt = Math.max(r.sync?.updatedAt || 0, l.sync?.updatedAt || 0) || undefined;
  if (Object.keys(cleanTombs).length || updatedAt) {
    pruned.sync = {
      schema: 2,
      ...(updatedAt ? { updatedAt } : {}),
      ...(Object.keys(cleanTombs).length ? { tombstones: cleanTombs } : {}),
    };
  }
  return pruned;
}

function mergeNoBaseBoards(
  r: Board,
  l: Board,
  path: string[],
  pathNames: string[],
  blobs: WeakMap<Blob, string>,
  conflicts: CanvasConflict[],
  counter: { auto: number },
): Board {
  const out: Board = {
    version: 1,
    ...(l.id || r.id ? { id: l.id || r.id } : {}),
    cards: [],
    groups: [],
  };
  const rSyncTs = r.sync?.updatedAt || 0;
  const lSyncTs = l.sync?.updatedAt || 0;
  const mergedView = mergeViewportNoBase(r.view, l.view, rSyncTs, lSyncTs, blobs);
  if (mergedView !== undefined) out.view = mergedView;
  const mergedActivePath = !path.length
    ? mergeViewportNoBase(r.activePath, l.activePath, rSyncTs, lSyncTs, blobs)
    : undefined;
  const rTombs = r.sync?.tombstones || {};
  const lTombs = l.sync?.tombstones || {};

  for (const prop of [
    "parentCreated",
    "strokesHidden",
    "lockProfile",
    "protection",
  ] as const) {
    const rv = r[prop];
    const lv = l[prop];
    if (semanticMergeEqual(rv, lv, blobs)) {
      if (lv !== undefined) (out as any)[prop] = lv;
    } else if (lv === undefined) {
      if (rv !== undefined) (out as any)[prop] = rv;
    } else if (rv === undefined) {
      (out as any)[prop] = lv;
      counter.auto++;
    } else {
      (out as any)[prop] = lv;
      conflicts.push(
        makeConflict(
          "board",
          prop,
          path,
          pathNames,
          "board_property",
          [prop],
          `画布属性 ${prop} 冲突`,
          { [prop]: lv },
          { [prop]: rv },
          undefined,
          prop,
          "board",
        ),
      );
    }
  }

  const rc = new Map(r.cards.map((c) => [c.id, c]));
  const lc = new Map(l.cards.map((c) => [c.id, c]));
  for (const id of new Set([...rc.keys(), ...lc.keys()])) {
    const rItem = rc.get(id);
    const lItem = lc.get(id);
    if (rItem && !lItem) {
      const tombTs = lTombs[`card:${id}`];
      if (tombTs !== undefined) {
        if (tombTs >= (rItem.updatedAt || 0)) {
          counter.auto++;
        } else {
          out.cards.push(rItem);
          conflicts.push(
            makeConflict(
              "card",
              id,
              path,
              pathNames,
              "delete_modify",
              [],
              "本地删除了云端已修改的卡片",
              undefined,
              rItem,
              undefined,
            ),
          );
        }
      } else {
        out.cards.push(rItem);
      }
      continue;
    }
    if (lItem && !rItem) {
      const tombTs = rTombs[`card:${id}`];
      if (tombTs !== undefined) {
        if (tombTs >= (lItem.updatedAt || 0)) {
          counter.auto++;
        } else {
          out.cards.push(lItem);
          conflicts.push(
            makeConflict(
              "card",
              id,
              path,
              pathNames,
              "modify_delete",
              [],
              "本地修改了云端已删除的卡片",
              lItem,
              undefined,
              undefined,
            ),
          );
        }
      } else {
        out.cards.push(lItem);
        counter.auto++;
      }
      continue;
    }
    if (rItem && lItem) {
      if (semanticMergeEqual(rItem, lItem, blobs)) {
        out.cards.push(lItem);
        continue;
      }
      if (rItem.kind === "canvas" && lItem.kind === "canvas" && rItem.canvas && lItem.canvas) {
        const mergedSub = mergeNoBaseBoards(
          rItem.canvas,
          lItem.canvas,
          [...path, lItem.id],
          [...pathNames, entityTitle("card", lItem, rItem, undefined)],
          blobs,
          conflicts,
          counter,
        );
        const rNoCanvas = { ...rItem, canvas: undefined };
        const lNoCanvas = { ...lItem, canvas: undefined };
        if (semanticMergeEqual(rNoCanvas, lNoCanvas, blobs)) {
          out.cards.push({ ...lItem, canvas: mergedSub });
          continue;
        }
        out.cards.push({ ...lItem, canvas: mergedSub });
        conflicts.push(
          makeConflict(
            "card",
            id,
            path,
            pathNames,
            "add_add",
            [],
            "卡片在两端均有新增",
            lItem,
            rItem,
            undefined,
          ),
        );
        continue;
      }
      out.cards.push(lItem);
      conflicts.push(
        makeConflict(
          "card",
          id,
          path,
          pathNames,
          "add_add",
          [],
          "卡片在两端均有新增",
          lItem,
          rItem,
          undefined,
        ),
      );
    }
  }

  const mergeNoBaseGeneric = <T extends { id: string; updatedAt?: number }>(
    etype: ConflictEntityType,
    prefix: string,
    rList: T[],
    lList: T[],
  ): T[] => {
    const rm = new Map(rList.map((x) => [x.id, x]));
    const lm = new Map(lList.map((x) => [x.id, x]));
    const resList: T[] = [];
    for (const id of new Set([...rm.keys(), ...lm.keys()])) {
      const ri = rm.get(id);
      const li = lm.get(id);
      if (ri && !li) {
        const tombTs = lTombs[`${prefix}:${id}`];
        if (tombTs !== undefined) {
          if (tombTs >= (ri.updatedAt || 0)) counter.auto++;
          else {
            resList.push(ri);
            conflicts.push(
              makeConflict(
                etype,
                id,
                path,
                pathNames,
                "delete_modify",
                [],
                "本地删除但云端已修改",
                undefined,
                ri as any,
                undefined,
              ),
            );
          }
        } else {
          resList.push(ri);
        }
        continue;
      }
      if (li && !ri) {
        const tombTs = rTombs[`${prefix}:${id}`];
        if (tombTs !== undefined) {
          if (tombTs >= (li.updatedAt || 0)) counter.auto++;
          else {
            resList.push(li);
            conflicts.push(
              makeConflict(
                etype,
                id,
                path,
                pathNames,
                "modify_delete",
                [],
                "本地修改但云端已删除",
                li as any,
                undefined,
                undefined,
              ),
            );
          }
        } else {
          resList.push(li);
          counter.auto++;
        }
        continue;
      }
      if (ri && li) {
        resList.push(li);
        if (!semanticMergeEqual(ri, li, blobs)) {
          conflicts.push(
            makeConflict(
              etype,
              id,
              path,
              pathNames,
              "add_add",
              [],
              `${etype} 在两端均有新增`,
              li as any,
              ri as any,
              undefined,
            ),
          );
        }
      }
    }
    return resList;
  };

  out.groups = mergeNoBaseGeneric("group", "group", r.groups, l.groups);
  if (r.connections || l.connections) {
    out.connections = mergeNoBaseGeneric(
      "connection",
      "connection",
      r.connections || [],
      l.connections || [],
    );
  }
  if (r.strokes || l.strokes) {
    out.strokes = mergeNoBaseGeneric(
      "stroke",
      "stroke",
      r.strokes || [],
      l.strokes || [],
    );
  }
  if (!path.length && (r.schedule || l.schedule)) {
    const s = mergeScheduleThreeWay(
      undefined,
      r.schedule,
      l.schedule,
      blobs,
      conflicts,
      counter,
    );
    if (s) out.schedule = s;
  }
  if (!path.length && (r.contacts || l.contacts)) {
    const c = mergeContacts(undefined, r.contacts, l.contacts);
    if (c) out.contacts = c;
  }
  const pruned = pruneConnections(out);
  if (!path.length && Array.isArray(mergedActivePath) && mergedActivePath.length > 0) {
    const safePath = locateBoard(pruned, mergedActivePath).path;
    if (safePath.length > 0) pruned.activePath = safePath;
  }
  const tombs: Record<string, number> = { ...lTombs };
  for (const [k, ts] of Object.entries(rTombs)) {
    if (ts > (tombs[k] || 0)) tombs[k] = ts;
  }
  const live = new Set<string>([
    ...pruned.cards.map((c) => `card:${c.id}`),
    ...pruned.groups.map((g) => `group:${g.id}`),
    ...(pruned.connections || []).map((c) => `connection:${c.id}`),
    ...(pruned.strokes || []).map((s) => `stroke:${s.id}`),
    ...(pruned.schedule?.items || []).map((it) => `schedule:${it.id}`),
  ]);
  const cleanTombs = Object.fromEntries(
    Object.entries(tombs)
      .filter(([k]) => !live.has(k))
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_TOMBSTONES_CLIENT)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  const updatedAt = Math.max(r.sync?.updatedAt || 0, l.sync?.updatedAt || 0) || undefined;
  if (Object.keys(cleanTombs).length || updatedAt) {
    pruned.sync = {
      schema: 2,
      ...(updatedAt ? { updatedAt } : {}),
      ...(Object.keys(cleanTombs).length ? { tombstones: cleanTombs } : {}),
    };
  }
  return pruned;
}

export async function diffAndMergeBoards(
  base: Board | undefined,
  remote: Board,
  local: Board,
  options: { autoMergeDisjoint?: boolean } = {},
): Promise<{ merged: Board; conflicts: CanvasConflict[]; autoMergedCount: number }> {
  const blobs = await hashBoardBlobs(local);
  await hashBoardBlobs(remote, blobs);
  if (base) await hashBoardBlobs(base, blobs);

  const conflicts: CanvasConflict[] = [];
  if (!base) {
    if (semanticMergeEqual(remote, local, blobs)) {
      return { merged: remote, conflicts: [], autoMergedCount: 0 };
    }
    if (options.autoMergeDisjoint !== false) {
      const counter = { auto: 0 };
      const merged = mergeNoBaseBoards(remote, local, [], [], blobs, conflicts, counter);
      return { merged, conflicts, autoMergedCount: counter.auto };
    }
    const pushDiff = <T extends { id: string }>(etype: ConflictEntityType, rList: T[], lList: T[]) => {
      const rm = new Map(rList.map((x) => [x.id, x]));
      const lm = new Map(lList.map((x) => [x.id, x]));
      for (const id of new Set([...lm.keys(), ...rm.keys()])) {
        const ri = rm.get(id), li = lm.get(id);
        if (ri && li && semanticMergeEqual(ri, li, blobs)) continue;
        const ctype: ConflictType = ri && li ? "modify_modify" : li ? "modify_delete" : "delete_modify";
        conflicts.push(makeConflict(etype, id, [], [], ctype, [], "缺少共同基线版本，需要手动确认", li as any, ri as any, undefined));
      }
    };
    pushDiff("card", remote.cards, local.cards);
    pushDiff("group", remote.groups, local.groups);
    pushDiff("connection", remote.connections || [], local.connections || []);
    pushDiff("stroke", remote.strokes || [], local.strokes || []);
    for (const prop of ["parentCreated", "strokesHidden", "lockProfile", "protection"] as const) {
      if (!semanticMergeEqual(remote[prop], local[prop], blobs)) {
        conflicts.push(
          makeConflict(
            "board",
            prop,
            [],
            [],
            "board_property",
            [prop],
            "画布属性存在差异",
            { [prop]: local[prop] },
            { [prop]: remote[prop] },
            undefined,
            prop,
            "board",
          ),
        );
      }
    }
    if (!semanticMergeEqual(remote.schedule, local.schedule, blobs)) {
      conflicts.push(makeConflict("board", "schedule", [], [], "board_property", ["schedule"], "日程或画布设置存在差异", { schedule: local.schedule }, { schedule: remote.schedule }, undefined, "画布", "board"));
    }
    return { merged: local, conflicts, autoMergedCount: 0 };
  }
  const counter = { auto: 0 };
  const merged = mergeBoardThreeWay(base, remote, local, [], [], blobs, conflicts, counter);
  return { merged, conflicts, autoMergedCount: counter.auto };
}

function cloneCardWithFreshSubIds(card: Card): Card {
  if (card.kind !== "canvas" || !card.canvas) {
    return { ...card, id: crypto.randomUUID(), x: card.x + 36, y: card.y + 36 };
  }
  const cloneBoard = (b: Board): Board => ({
    ...b,
    id: crypto.randomUUID(),
    cards: b.cards.map((c) => (c.canvas ? { ...c, canvas: cloneBoard(c.canvas) } : { ...c })),
  });
  return {
    ...card,
    id: crypto.randomUUID(),
    x: card.x + 36,
    y: card.y + 36,
    canvas: cloneBoard(card.canvas),
  };
}

function pruneTreeConnections(board: Board): Board {
  const cards = board.cards.map((c) =>
    c.kind === "canvas" && c.canvas ? { ...c, canvas: pruneTreeConnections(c.canvas) } : c,
  );
  return pruneConnections({ ...board, cards });
}

function replaceBoardAtPath(
  root: Board,
  path: string[],
  update: (board: Board) => Board,
): Board {
  if (!path.length) return update(root);
  const [id, ...rest] = path;
  const card = root.cards.find((c) => c.id === id && c.kind === "canvas");
  if (!card?.canvas) return root;
  const canvas = replaceBoardAtPath(card.canvas, rest, update);
  return canvas === card.canvas
    ? root
    : {
        ...root,
        cards: root.cards.map((c) => (c === card ? { ...c, canvas } : c)),
      };
}

export function applyConflictResolutions({
  baseMerged,
  localBoard,
  remoteBoard,
  conflicts,
  choices,
}: {
  baseMerged: Board;
  localBoard: Board;
  remoteBoard: Board;
  conflicts: CanvasConflict[];
  choices: Record<string, ConflictChoice>;
}): Board {
  let root = baseMerged;
  const sorted = [...conflicts].sort((a, b) => a.boardPath.length - b.boardPath.length);
  const cardGroupFields = Object.fromEntries(CARD_GROUPS);

  for (const conflict of sorted) {
    const choice = choices[conflict.id] || "local";
    if (conflict.entityType === "schedule_item") {
      const localItem = localBoard.schedule?.items.find((it) => it.id === conflict.entityId);
      const remoteItem = remoteBoard.schedule?.items.find((it) => it.id === conflict.entityId);
      const chosen = choice === "remote" ? remoteItem : localItem;
      const baseSched = root.schedule || localBoard.schedule || remoteBoard.schedule;
      if (!baseSched) continue;
      const existing = baseSched.items.some((it) => it.id === conflict.entityId);
      let items = baseSched.items;
      if (!chosen) items = items.filter((it) => it.id !== conflict.entityId);
      else if (existing) items = items.map((it) => (it.id === conflict.entityId ? chosen : it));
      else items = [...items, chosen];
      root = { ...root, schedule: { ...baseSched, items } };
      continue;
    }

    const localSlice = locateBoard(localBoard, conflict.boardPath);
    const remoteSlice = locateBoard(remoteBoard, conflict.boardPath);
    const localMatch = localSlice.matched === conflict.boardPath.length ? localSlice.board : undefined;
    const remoteMatch = remoteSlice.matched === conflict.boardPath.length ? remoteSlice.board : undefined;

    root = replaceBoardAtPath(root, conflict.boardPath, (board) => {
      if (conflict.entityType === "board") {
        const src = choice === "remote" ? remoteMatch : localMatch;
        if (!src) return board;
        const next: Record<string, unknown> = { ...board };
        const keys = conflict.fields.length ? conflict.fields : [conflict.entityId];
        for (const field of keys) {
          const val = (src as Record<string, unknown>)[field];
          if (val === undefined) delete next[field];
          else next[field] = val;
        }
        return next as Board;
      }

      if (conflict.entityType === "card") {
        const lCard = localMatch?.cards.find((c) => c.id === conflict.entityId);
        const rCard = remoteMatch?.cards.find((c) => c.id === conflict.entityId);
        if (choice === "both" && lCard && rCard) {
          const clone = cloneCardWithFreshSubIds(rCard);
          const hasLocal = board.cards.some((c) => c.id === lCard.id);
          const cards = hasLocal
            ? board.cards.map((c) => (c.id === lCard.id ? lCard : c))
            : [...board.cards, lCard];
          return { ...board, cards: [...cards, clone] };
        }
        const chosen = choice === "remote" ? rCard : lCard;
        if (!chosen) {
          return { ...board, cards: board.cards.filter((c) => c.id !== conflict.entityId) };
        }
        const current = board.cards.find((c) => c.id === conflict.entityId);
        const isPartialFieldModify =
          conflict.conflictType === "modify_modify" &&
          conflict.fields.length > 0 &&
          !!current &&
          !conflict.fields.includes("lock") &&
          !conflict.fields.includes("kind");
        let finalCard: Card;
        if (isPartialFieldModify && current) {
          const nextCard: Record<string, unknown> = { ...current };
          for (const field of conflict.fields) {
            if (field === "canvas") {
              if (chosen.canvas === undefined) delete nextCard.canvas;
              else nextCard.canvas = chosen.canvas;
              continue;
            }
            const keys = cardGroupFields[field] || [field];
            for (const key of keys) {
              const val = (chosen as Record<string, unknown>)[key];
              if (val === undefined) delete nextCard[key];
              else nextCard[key] = val;
            }
          }
          finalCard = nextCard as Card;
        } else {
          const preserveInnerCanvas =
            current?.canvas &&
            chosen.kind === "canvas" &&
            !conflict.fields.includes("canvas") &&
            !conflict.fields.includes("lock");
          finalCard = preserveInnerCanvas ? { ...chosen, canvas: current.canvas } : chosen;
        }
        return {
          ...board,
          cards: current
            ? board.cards.map((c) => (c.id === conflict.entityId ? finalCard : c))
            : [...board.cards, finalCard],
        };
      }

      const key =
        conflict.entityType === "group"
          ? "groups"
          : conflict.entityType === "connection"
            ? "connections"
            : "strokes";
      const lList = ((localMatch as any)?.[key] || []) as Array<{ id: string }>;
      const rList = ((remoteMatch as any)?.[key] || []) as Array<{ id: string }>;
      const chosen =
        choice === "remote"
          ? rList.find((x) => x.id === conflict.entityId)
          : lList.find((x) => x.id === conflict.entityId);
      const curList = ((board as any)[key] || []) as Array<{ id: string }>;
      if (!chosen) {
        return { ...board, [key]: curList.filter((x) => x.id !== conflict.entityId) };
      }
      const exists = curList.some((x) => x.id === conflict.entityId);
      return {
        ...board,
        [key]: exists
          ? curList.map((x) => (x.id === conflict.entityId ? chosen : x))
          : [...curList, chosen],
      };
    });
  }

  return pruneTreeConnections(root);
}
