export const MAX_TOMBSTONES_CLIENT = 2000;
const IGNORED_MERGE_KEYS = new Set(["updatedAt", "sync"]);

export function semanticMergeEqual(
  a: unknown,
  b: unknown,
  blobHashes: WeakMap<Blob, string>,
): boolean {
  if (Object.is(a, b)) return true;
  if (typeof Blob !== "undefined" && (a instanceof Blob || b instanceof Blob)) {
    if (!(a instanceof Blob && b instanceof Blob)) return false;
    const ha = blobHashes.get(a);
    const hb = blobHashes.get(b);
    if (ha && hb) return ha === hb;
    return a.size === b.size && a.type === b.type;
  }
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    for (let i = 0; i < a.length; i++) {
      if (!semanticMergeEqual(a[i], b[i], blobHashes)) return false;
    }
    return true;
  }
  if (typeof a === "object" && typeof b === "object") {
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    const keysA = Object.keys(recA).filter(
      (k) => !IGNORED_MERGE_KEYS.has(k) && recA[k] !== undefined,
    );
    const keysB = Object.keys(recB).filter(
      (k) => !IGNORED_MERGE_KEYS.has(k) && recB[k] !== undefined,
    );
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(recB, k)) return false;
      if (!semanticMergeEqual(recA[k], recB[k], blobHashes)) return false;
    }
    return true;
  }
  return false;
}
