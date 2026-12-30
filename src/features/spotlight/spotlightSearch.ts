import {
  cardCategory,
  cardName,
  cardTypeLabel,
  type FileTreeCategory,
} from "../canvas/fileTreeData";
import { parseFlowchart } from "../flowchart/flowchartData";
import { t as tr } from "../../shared/i18n";
import { parseMindMap, type MindNode } from "../editors/mindMapData";
import { parseMatterState } from "../schedule/scheduleData";
import type { Board, Card } from "../../data";
import { toolState } from "../tools/tools";

export type MatchRange = [number, number];

export type SpotlightItem = {
  key: string;
  cardId: string;
  card: Card;
  parentPath: string[];
  canvasNames: string[];
  canvasBreadcrumb: string;
  distance: number;
  order: number;
  category: FileTreeCategory;
  typeLabel: string;
  title: string;
  searchableTitle: string;
  resolvedText?: string;
  contentLines: string[];
  defaultSnippet: string;
};

export type SpotlightSnippet = {
  text: string;
  matches: MatchRange[];
};

export type SpotlightResult = SpotlightItem & {
  score: number;
  titleMatches: MatchRange[];
  snippet?: SpotlightSnippet;
};

export function formatSpotlightPath(
  canvasNames: string[],
  itemTitle: string,
): string {
  const parts = [...canvasNames, itemTitle]
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length ? `/${parts.join("/")}` : "/";
}

export function canvasDistance(fromPath: string[], toPath: string[]): number {
  let common = 0;
  const max = Math.min(fromPath.length, toPath.length);
  while (common < max && fromPath[common] === toPath[common]) {
    common++;
  }
  return fromPath.length - common + (toPath.length - common);
}

function extractMindMapLines(node: MindNode, out: string[]) {
  if (node.text?.trim()) out.push(node.text.trim());
  if (node.edgeLabel?.trim()) out.push(node.edgeLabel.trim());
  for (const child of node.children) {
    extractMindMapLines(child, out);
  }
}

function extractContentLines(
  card: Card,
  category: FileTreeCategory,
  resolvedText?: string,
): string[] {
  if (card.locked || card.masked) return [];
  const lines: string[] = [];
  const textBody = resolvedText !== undefined ? resolvedText : card.text;
  const pushText = (raw?: string) => {
    if (!raw) return;
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) lines.push(trimmed);
    }
  };

  switch (category) {
    case "todo":
      for (const task of card.tasks || []) {
        if (task.text?.trim()) lines.push(task.text.trim());
      }
      break;
    case "mindmap":
      try {
        extractMindMapLines(parseMindMap(card.text).root, lines);
      } catch {
        pushText(card.text);
      }
      break;
    case "flowchart":
      try {
        const data = parseFlowchart(card.text);
        for (const node of data.nodes) {
          if (node.label?.trim()) lines.push(node.label.trim());
        }
        for (const edge of data.edges) {
          if (edge.label?.trim()) lines.push(edge.label.trim());
        }
      } catch {
        pushText(card.text);
      }
      break;
    case "matter": {
      const matter = parseMatterState(card.text);
      if (matter.title?.trim()) lines.push(matter.title.trim());
      if (matter.date?.trim()) lines.push(matter.date.trim());
      if (matter.time?.trim()) lines.push(matter.time.trim());
      pushText(matter.details);
      break;
    }
    case "gallery":
      for (const img of card.gallery || []) {
        if (img.title?.trim()) lines.push(img.title.trim());
      }
      break;
    case "tool": {
      const state = toolState(card.text);
      if (state.city?.trim()) lines.push(state.city.trim());
      if (state.expression?.trim()) lines.push(state.expression.trim());
      if (state.amount?.trim()) {
        lines.push(
          [state.amount, state.from, state.to].filter(Boolean).join(" "),
        );
      }
      for (const h of state.history || []) {
        if (h.trim()) lines.push(h.trim());
      }
      break;
    }
    case "meeting":
      if (card.meeting?.attendees?.length) {
        lines.push(card.meeting.attendees.join("、"));
      }
      pushText(textBody);
      break;
    case "canvas":
      // Child cards inside a subcanvas are indexed separately at their own distance.
      break;
    default:
      pushText(textBody);
      break;
  }

  if (card.remark?.trim()) lines.push(card.remark.trim());
  if (card.pin?.trim()) lines.push(card.pin.trim());
  return lines;
}

function buildDefaultSnippet(
  card: Card,
  category: FileTreeCategory,
  contentLines: string[],
): string {
  if (card.locked) return tr("需密码解锁");
  if (card.masked) return tr("已开启遮罩保护");
  if (category === "canvas") {
    const count = card.canvas?.cards.length || 0;
    return count > 0 ? tr("{0} 个子项", count) : tr("空子画布");
  }
  const first = contentLines[0] || "";
  return first.length > 90 ? `${first.slice(0, 90)}…` : first;
}

export function collectSpotlightItems(
  root: Board,
  activePath: string[],
  decodedTexts?: ReadonlyMap<string, string>,
): SpotlightItem[] {
  const items: SpotlightItem[] = [];
  let order = 0;

  const visit = (board: Board, path: string[], canvasNames: string[]) => {
    const distance = canvasDistance(activePath, path);
    for (const card of board.cards) {
      const category = cardCategory(card);
      const title = cardName(card, category);
      const typeLabel = cardTypeLabel(card, category);
      const key = path.length ? `${path.join("/")}/${card.id}` : card.id;
      const isProtected = Boolean(card.locked || card.masked);
      const canvasBreadcrumb = formatSpotlightPath(canvasNames, title);
      const decoded = !isProtected ? decodedTexts?.get(card.id) : undefined;
      const resolvedText =
        !isProtected && (category === "file" || category === "meeting")
          ? decoded !== undefined
            ? decoded
            : card.text
          : undefined;
      const searchableTitle = isProtected
        ? [title, card.pin].filter(Boolean).join(" ")
        : [
            title,
            category === "meeting" &&
            card.meeting?.topic &&
            card.meeting.topic.trim() !== title.trim()
              ? card.meeting.topic.trim()
              : "",
          ]
            .filter(Boolean)
            .join(" ");
      const contentLines = extractContentLines(card, category, resolvedText);

      items.push({
        key,
        cardId: card.id,
        card,
        parentPath: path,
        canvasNames,
        canvasBreadcrumb,
        distance,
        order: order++,
        category,
        typeLabel,
        title,
        searchableTitle,
        resolvedText,
        contentLines,
        defaultSnippet: buildDefaultSnippet(card, category, contentLines),
      });

      if (
        card.kind === "canvas" &&
        card.canvas &&
        !card.locked &&
        !card.masked
      ) {
        visit(
          card.canvas,
          [...path, card.id],
          [...canvasNames, card.title.trim() || tr("子画布")],
        );
      }
    }
  };

  visit(root, [], []);
  return items;
}

export function mergeRanges(ranges: MatchRange[]): MatchRange[] {
  if (ranges.length <= 1) return ranges;
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: MatchRange[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push(curr);
    }
  }
  return merged;
}

function isBoundary(text: string, index: number): boolean {
  if (index <= 0) return true;
  const prev = text[index - 1];
  const curr = text[index];
  if (/[\s/\\\-_.·:：,，;；()（）[\]【】]/.test(prev)) return true;
  if (/[a-z]/.test(prev) && /[A-Z]/.test(curr)) return true;
  return false;
}

function indicesToRanges(indices: number[]): MatchRange[] {
  if (!indices.length) return [];
  const ranges: MatchRange[] = [];
  let start = indices[0];
  let end = start + 1;
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] === end) {
      end++;
    } else {
      ranges.push([start, end]);
      start = indices[i];
      end = start + 1;
    }
  }
  ranges.push([start, end]);
  return ranges;
}

export function fuzzyMatchLine(
  source: string,
  token: string,
  strictSpan = false,
): { score: number; ranges: MatchRange[] } | null {
  if (!token) return null;
  const lower = source.toLowerCase();
  const tLen = token.length;

  // 1. Exact contiguous substring match (highest priority)
  const idx = lower.indexOf(token);
  if (idx !== -1) {
    let score = 120;
    if (lower.length === tLen) score += 60;
    if (idx === 0) score += 40;
    else if (isBoundary(source, idx)) score += 24;
    score -= Math.min(30, (lower.length - tLen) * 0.4);
    return { score, ranges: [[idx, idx + tLen]] };
  }

  // 2. Fuzzy subsequence match (best greedy alignment from each start of token[0])
  if (tLen < 2 || lower.length < tLen) return null;
  const maxSpan = strictSpan
    ? Math.max(tLen * 6, 36)
    : Math.max(lower.length, tLen * 10);

  let best: { score: number; indices: number[] } | null = null;
  const firstChar = token[0];
  let attempts = 0;

  for (let start = 0; start <= lower.length - tLen && attempts < 24; start++) {
    if (lower[start] !== firstChar) continue;
    attempts++;
    const indices = [start];
    let pos = start + 1;
    let ti = 1;
    while (ti < tLen && pos < lower.length) {
      if (pos - start > maxSpan) break;
      const found = lower.indexOf(token[ti], pos);
      if (found === -1 || found - start > maxSpan) break;
      indices.push(found);
      pos = found + 1;
      ti++;
    }
    if (ti < tLen) continue;

    let score = 40;
    if (isBoundary(source, indices[0])) score += 18;
    for (let i = 1; i < indices.length; i++) {
      const gap = indices[i] - indices[i - 1] - 1;
      if (gap === 0) score += 18;
      else score -= Math.min(12, gap * 1.5);
      if (isBoundary(source, indices[i])) score += 15;
    }
    const span = indices[indices.length - 1] - indices[0] + 1;
    score -= Math.min(20, (span - tLen) * 0.5);

    if (!best || score > best.score) {
      best = { score, indices };
    }
  }

  if (!best) return null;
  return { score: Math.max(1, best.score), ranges: indicesToRanges(best.indices) };
}

export function cropSnippet(
  text: string,
  ranges: MatchRange[],
  maxLength = 96,
): SpotlightSnippet {
  const merged = mergeRanges(ranges);
  if (text.length <= maxLength || merged.length === 0) {
    return { text, matches: merged };
  }
  const firstStart = merged[0][0];
  const lastEnd = merged[merged.length - 1][1];
  let windowStart = Math.max(0, firstStart - 22);
  let windowEnd = Math.min(text.length, windowStart + maxLength);
  if (lastEnd > windowEnd) {
    windowEnd = Math.min(text.length, lastEnd + 22);
    windowStart = Math.max(0, windowEnd - maxLength);
  }
  const prefix = windowStart > 0 ? "…" : "";
  const suffix = windowEnd < text.length ? "…" : "";
  const shift = prefix.length - windowStart;
  const croppedRanges: MatchRange[] = merged
    .map(([s, e]): MatchRange => [
      Math.max(windowStart, s) + shift,
      Math.min(windowEnd, e) + shift,
    ])
    .filter(([s, e]) => e > s);
  return {
    text: `${prefix}${text.slice(windowStart, windowEnd)}${suffix}`,
    matches: croppedRanges,
  };
}

export function highlightRangesForText(
  text: string,
  rawQuery: string,
): MatchRange[] {
  const tokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length || !text) return [];
  const lower = text.toLowerCase();
  const all: MatchRange[] = [];
  for (const token of tokens) {
    let foundAny = false;
    let pos = 0;
    let count = 0;
    while (pos <= lower.length - token.length && count < 200) {
      const idx = lower.indexOf(token, pos);
      if (idx === -1) break;
      all.push([idx, idx + token.length]);
      pos = idx + token.length;
      foundAny = true;
      count++;
    }
    if (!foundAny) {
      const match = fuzzyMatchLine(text, token, true);
      if (match) all.push(...match.ranges);
    }
  }
  return mergeRanges(all);
}

export function searchSpotlight(
  items: SpotlightItem[],
  rawQuery: string,
): SpotlightResult[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return [...items]
      .sort((a, b) => a.distance - b.distance || a.order - b.order)
      .map((item) => ({
        ...item,
        score: 0,
        titleMatches: [],
        snippet: item.defaultSnippet
          ? { text: item.defaultSnippet, matches: [] }
          : undefined,
      }));
  }

  const tokens = trimmed
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const fullQueryLower = trimmed.toLowerCase();
  const results: SpotlightResult[] = [];

  for (const item of items) {
    let titleScore = 0;
    let contentScore = 0;
    let titleHit = false;
    const rawTitleMatches: MatchRange[] = [];
    const lineScores = new Map<
      number,
      { score: number; matches: MatchRange[]; tokenHits: number }
    >();
    let matchedAll = true;

    for (const token of tokens) {
      const tMatch = fuzzyMatchLine(item.searchableTitle, token, false);
      const displayMatch = fuzzyMatchLine(item.title, token, false);
      let bestLineIdx = -1;
      let bestLineMatch: { score: number; ranges: MatchRange[] } | null = null;

      for (let i = 0; i < item.contentLines.length; i++) {
        const lm = fuzzyMatchLine(item.contentLines[i], token, true);
        if (lm && (!bestLineMatch || lm.score > bestLineMatch.score)) {
          bestLineMatch = lm;
          bestLineIdx = i;
        }
      }

      if (!tMatch && !bestLineMatch) {
        matchedAll = false;
        break;
      }

      if (tMatch) {
        titleHit = true;
        titleScore += tMatch.score;
        if (displayMatch) rawTitleMatches.push(...displayMatch.ranges);
      }
      if (bestLineMatch && bestLineIdx >= 0) {
        contentScore += bestLineMatch.score;
        const prev = lineScores.get(bestLineIdx);
        if (prev) {
          prev.score += bestLineMatch.score;
          prev.matches.push(...bestLineMatch.ranges);
          prev.tokenHits++;
        } else {
          lineScores.set(bestLineIdx, {
            score: bestLineMatch.score,
            matches: [...bestLineMatch.ranges],
            tokenHits: 1,
          });
        }
      }
    }

    if (!matchedAll) continue;

    let snippet: SpotlightSnippet | undefined;
    if (lineScores.size > 0) {
      let bestEntry: {
        idx: number;
        score: number;
        matches: MatchRange[];
        tokenHits: number;
      } | null = null;
      for (const [idx, info] of lineScores) {
        if (
          !bestEntry ||
          info.tokenHits > bestEntry.tokenHits ||
          (info.tokenHits === bestEntry.tokenHits &&
            info.score > bestEntry.score)
        ) {
          bestEntry = { idx, ...info };
        }
      }
      if (bestEntry) {
        snippet = cropSnippet(
          item.contentLines[bestEntry.idx],
          bestEntry.matches,
        );
      }
    } else if (item.defaultSnippet) {
      snippet = { text: item.defaultSnippet, matches: [] };
    }

    const exactTitleBonus =
      item.title.trim().toLowerCase() === fullQueryLower
        ? 400
        : item.title.toLowerCase().includes(fullQueryLower)
          ? 120
          : 0;
    const totalScore =
      (titleHit ? titleScore * 2 + 150 + contentScore * 0.4 : contentScore) +
      exactTitleBonus;

    results.push({
      ...item,
      score: totalScore,
      titleMatches: mergeRanges(rawTitleMatches),
      snippet,
    });
  }

  results.sort(
    (a, b) =>
      b.score - a.score || a.distance - b.distance || a.order - b.order,
  );
  return results;
}
