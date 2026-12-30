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

type LineHunk = { start: number; end: number; lines: string[] };

function splitLinesKeepEnds(text: string): string[] {
  if (!text) return [];
  return text.match(/[^\r\n]*\r?\n|[^\r\n]+/g) || [];
}

function linesEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function changedLineHunks(baseLines: string[], targetLines: string[]): LineHunk[] {
  let prefix = 0;
  const minLen = Math.min(baseLines.length, targetLines.length);
  while (prefix < minLen && baseLines[prefix] === targetLines[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    baseLines[baseLines.length - 1 - suffix] ===
      targetLines[targetLines.length - 1 - suffix]
  ) {
    suffix++;
  }
  const bMid = baseLines.slice(prefix, baseLines.length - suffix);
  const tMid = targetLines.slice(prefix, targetLines.length - suffix);
  if (!bMid.length && !tMid.length) return [];
  if (!bMid.length || !tMid.length || bMid.length * tMid.length > 400_000) {
    return [
      {
        start: prefix,
        end: baseLines.length - suffix,
        lines: tMid,
      },
    ];
  }

  const m = bMid.length;
  const n = tMid.length;
  const stride = n + 1;
  const dp = new Int32Array((m + 1) * (n + 1));
  for (let i = m - 1; i >= 0; i--) {
    const row = i * stride;
    const nextRow = (i + 1) * stride;
    const bLine = bMid[i];
    for (let j = n - 1; j >= 0; j--) {
      if (bLine === tMid[j]) {
        dp[row + j] = dp[nextRow + j + 1] + 1;
      } else {
        const down = dp[nextRow + j];
        const right = dp[row + j + 1];
        dp[row + j] = down >= right ? down : right;
      }
    }
  }

  const anchors: Array<[number, number]> = [];
  let bi = 0;
  let ti = 0;
  while (bi < m && ti < n) {
    if (bMid[bi] === tMid[ti]) {
      anchors.push([bi, ti]);
      bi++;
      ti++;
    } else if (dp[(bi + 1) * stride + ti] >= dp[bi * stride + ti + 1]) {
      bi++;
    } else {
      ti++;
    }
  }
  anchors.push([m, n]);

  const hunks: LineHunk[] = [];
  let bCursor = 0;
  let tCursor = 0;
  for (const [ab, at] of anchors) {
    if (bCursor < ab || tCursor < at) {
      hunks.push({
        start: prefix + bCursor,
        end: prefix + ab,
        lines: tMid.slice(tCursor, at),
      });
    }
    bCursor = ab + 1;
    tCursor = at + 1;
  }
  return hunks;
}

function hunksOverlap(a: LineHunk, b: LineHunk): boolean {
  if (a.start === a.end && b.start === b.end) return a.start === b.start;
  if (a.start === a.end) return b.start <= a.start && a.start <= b.end;
  if (b.start === b.end) return a.start <= b.start && b.start <= a.end;
  return a.start < b.end && b.start < a.end;
}

export function diff3Lines(
  baseText: string,
  remoteText: string,
  localText: string,
): { text: string; conflicted: boolean } {
  if (remoteText === localText) return { text: remoteText, conflicted: false };
  if (remoteText === baseText) return { text: localText, conflicted: false };
  if (localText === baseText) return { text: remoteText, conflicted: false };

  const baseLines = splitLinesKeepEnds(baseText);
  const remoteHunks = changedLineHunks(baseLines, splitLinesKeepEnds(remoteText));
  const localHunks = changedLineHunks(baseLines, splitLinesKeepEnds(localText));

  const combined: LineHunk[] = [];
  let ri = 0;
  let li = 0;
  while (ri < remoteHunks.length && li < localHunks.length) {
    const rh = remoteHunks[ri];
    const lh = localHunks[li];
    if (
      rh.start === lh.start &&
      rh.end === lh.end &&
      linesEqual(rh.lines, lh.lines)
    ) {
      combined.push(rh);
      ri++;
      li++;
    } else if (hunksOverlap(rh, lh)) {
      return { text: localText, conflicted: true };
    } else if (rh.end < lh.end || (rh.end === lh.end && rh.start <= lh.start)) {
      combined.push(rh);
      ri++;
    } else {
      combined.push(lh);
      li++;
    }
  }
  while (ri < remoteHunks.length) combined.push(remoteHunks[ri++]);
  while (li < localHunks.length) combined.push(localHunks[li++]);

  const out: string[] = [];
  let cursor = 0;
  for (const hunk of combined) {
    if (hunk.start < cursor) return { text: localText, conflicted: true };
    for (let i = cursor; i < hunk.start; i++) out.push(baseLines[i]);
    out.push(...hunk.lines);
    cursor = hunk.end;
  }
  for (let i = cursor; i < baseLines.length; i++) out.push(baseLines[i]);
  return { text: out.join(""), conflicted: false };
}
