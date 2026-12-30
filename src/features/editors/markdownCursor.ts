import type { Node as PmNode } from "prosemirror-model";

export type MarkdownCursorSnapshot = {
  sourceOffset: number;
  scrollTop: number;
  mode: "wysiwyg" | "source";
  plainOffset?: number;
};

export type MarkdownActivationPoint = {
  clientX: number;
  clientY: number;
  previewScrollTop: number;
  plainOffset?: number;
};

const cursorSnapshotMap = new Map<string, MarkdownCursorSnapshot>();
const previewScrollMap = new Map<string, number>();

export function saveMarkdownCursor(
  cardId: string,
  snap: Partial<MarkdownCursorSnapshot>,
): void {
  if (!cardId) return;
  const prev = cursorSnapshotMap.get(cardId);
  cursorSnapshotMap.set(cardId, {
    sourceOffset: snap.sourceOffset ?? prev?.sourceOffset ?? 0,
    scrollTop: snap.scrollTop ?? prev?.scrollTop ?? 0,
    mode: snap.mode ?? prev?.mode ?? "wysiwyg",
    ...(snap.plainOffset !== undefined
      ? { plainOffset: snap.plainOffset }
      : prev?.plainOffset !== undefined
        ? { plainOffset: prev.plainOffset }
        : {}),
  });
}

export function getMarkdownCursor(
  cardId: string,
): MarkdownCursorSnapshot | undefined {
  return cardId ? cursorSnapshotMap.get(cardId) : undefined;
}

export function savePreviewScrollTop(cardId: string, scrollTop: number): void {
  if (!cardId || !Number.isFinite(scrollTop)) return;
  previewScrollMap.set(cardId, Math.max(0, scrollTop));
}

export function getPreviewScrollTop(cardId: string): number {
  return (cardId && previewScrollMap.get(cardId)) || 0;
}

const PREVIEW_LEAF_BLOCKS = new Set([
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "P",
  "PRE",
  "TD",
  "TH",
  "DT",
  "DD",
  "LI",
]);

function hasNestedBlockChild(el: Element): boolean {
  for (let i = 0; i < el.children.length; i++) {
    const ch = el.children[i]!;
    if (PREVIEW_LEAF_BLOCKS.has(ch.tagName) || ch.tagName === "BLOCKQUOTE" || ch.tagName === "UL" || ch.tagName === "OL" || ch.tagName === "DIV" || ch.tagName === "TABLE") {
      return true;
    }
    if (hasNestedBlockChild(ch)) return true;
  }
  return false;
}

function measurePreviewPlainOffset(
  previewEl: HTMLElement,
  targetNode: Node,
  targetOffset: number,
): number {
  let plain = 0;
  let startedBlock = false;
  let activeTextblock: Element | null = null;
  let reached = false;

  const visitChildren = (parent: Node, limit?: number) => {
    const children = parent.childNodes;
    const count = limit !== undefined ? Math.min(limit, children.length) : children.length;
    for (let i = 0; i < count; i++) {
      if (reached) return;
      visitNode(children[i]!);
    }
  };

  const visitNode = (node: Node) => {
    if (reached) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || "";
      if (!activeTextblock && /^\s*$/.test(text)) {
        if (node === targetNode) reached = true;
        return;
      }
      if (node === targetNode) {
        plain += Math.max(0, Math.min(targetOffset, text.length));
        reached = true;
        return;
      }
      plain += text.length;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "BUTTON" || tag === "SVG" || el.classList.contains("md-task-checkbox")) {
      if (el === targetNode || el.contains(targetNode)) reached = true;
      return;
    }
    if (tag === "BR") {
      if (el === targetNode) {
        reached = true;
        return;
      }
      plain += 1;
      return;
    }

    const isLeafTextblock =
      PREVIEW_LEAF_BLOCKS.has(tag) &&
      (tag !== "LI" || !hasNestedBlockChild(el));

    const prevBlock = activeTextblock;
    if (isLeafTextblock) {
      if (startedBlock) plain += 1;
      startedBlock = true;
      activeTextblock = el;
    }

    if (el === targetNode) {
      visitChildren(el, targetOffset);
      reached = true;
      activeTextblock = prevBlock;
      return;
    }

    visitChildren(el);
    activeTextblock = prevBlock;
  };

  if (previewEl === targetNode) {
    visitChildren(previewEl, targetOffset);
  } else {
    visitChildren(previewEl);
  }
  return plain;
}

export function capturePreviewActivationPoint(
  cardEl: HTMLElement | null,
  clientX: number,
  clientY: number,
): MarkdownActivationPoint {
  const previewEl =
    cardEl?.querySelector<HTMLElement>(".markdown-file-preview") || null;
  const previewScrollTop = previewEl?.scrollTop || 0;
  let plainOffset: number | undefined;

  if (previewEl && typeof document !== "undefined") {
    try {
      let targetNode: Node | null = null;
      let targetOffset = 0;
      const docWithPos = document as Document & {
        caretPositionFromPoint?: (
          x: number,
          y: number,
        ) => { offsetNode: Node; offset: number } | null;
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
      };
      if (typeof docWithPos.caretPositionFromPoint === "function") {
        const pos = docWithPos.caretPositionFromPoint(clientX, clientY);
        if (pos && previewEl.contains(pos.offsetNode)) {
          targetNode = pos.offsetNode;
          targetOffset = pos.offset;
        }
      } else if (typeof docWithPos.caretRangeFromPoint === "function") {
        const range = docWithPos.caretRangeFromPoint(clientX, clientY);
        if (range && previewEl.contains(range.startContainer)) {
          targetNode = range.startContainer;
          targetOffset = range.startOffset;
        }
      }

      if (targetNode) {
        plainOffset = measurePreviewPlainOffset(
          previewEl,
          targetNode,
          targetOffset,
        );
      }
    } catch {
      plainOffset = undefined;
    }
  }

  return {
    clientX,
    clientY,
    previewScrollTop,
    ...(plainOffset !== undefined ? { plainOffset } : {}),
  };
}

function buildSourcePlainMapping(markdown: string): {
  sourceToPlain: number[];
  plainToSource: number[];
} {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const len = normalized.length;
  const sourceToPlain = new Array<number>(len + 1).fill(0);
  const plainToSource: number[] = [];

  const emitChar = (srcIdx: number) => {
    plainToSource.push(srcIdx);
  };

  let i = 0;
  let atLineStart = true;

  while (i < len) {
    sourceToPlain[i] = plainToSource.length;
    const ch = normalized[i];

    if (atLineStart) {
      // Skip fence delimiter lines ``` or ~~~
      const rest = normalized.slice(i);
      const fenceMatch = /^ {0,3}(?:`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(rest);
      if (fenceMatch) {
        const end = i + fenceMatch[0].length;
        for (let k = i; k < end; k++) sourceToPlain[k] = plainToSource.length;
        i = end;
        atLineStart = true;
        continue;
      }
      // Skip leading blockquote markers `> `
      const bqMatch = /^ {0,3}>\s?/.exec(rest);
      if (bqMatch) {
        const end = i + bqMatch[0].length;
        for (let k = i; k < end; k++) sourceToPlain[k] = plainToSource.length;
        i = end;
        atLineStart = false;
        // After stripping `> `, check heading/list prefixes right inside quote
        const afterRest = normalized.slice(i);
        const headingInQuote = /^#{1,6}[ \t]+/.exec(afterRest);
        const taskInQuote = /^(?:[-*+]|\d+[.)])[ \t]+\[[ xX]\][ \t]*/.exec(afterRest);
        const listInQuote = !taskInQuote
          ? /^(?:[-*+]|\d+[.)])[ \t]+/.exec(afterRest)
          : null;
        const inner = headingInQuote || taskInQuote || listInQuote;
        if (inner) {
          const innerEnd = i + inner[0].length;
          for (let k = i; k < innerEnd; k++) {
            sourceToPlain[k] = plainToSource.length;
          }
          i = innerEnd;
        }
        continue;
      }
      // Skip ATX heading prefix `# `
      const headingMatch = /^ {0,3}#{1,6}[ \t]+/.exec(rest);
      if (headingMatch) {
        const end = i + headingMatch[0].length;
        for (let k = i; k < end; k++) sourceToPlain[k] = plainToSource.length;
        i = end;
        atLineStart = false;
        continue;
      }
      // Skip task list prefix `- [ ] ` / `- [x] `
      const taskMatch = /^ {0,6}(?:[-*+]|\d+[.)])[ \t]+\[[ xX]\][ \t]*/.exec(
        rest,
      );
      if (taskMatch) {
        const end = i + taskMatch[0].length;
        for (let k = i; k < end; k++) sourceToPlain[k] = plainToSource.length;
        i = end;
        atLineStart = false;
        continue;
      }
      // Skip bullet / ordered list prefix
      const listMatch = /^ {0,6}(?:[-*+]|\d+[.)])[ \t]+/.exec(rest);
      if (listMatch) {
        const end = i + listMatch[0].length;
        for (let k = i; k < end; k++) sourceToPlain[k] = plainToSource.length;
        i = end;
        atLineStart = false;
        continue;
      }
    }

    if (ch === "\n") {
      sourceToPlain[i] = plainToSource.length;
      emitChar(i);
      i += 1;
      // Collapse additional blank separator lines (\n[ \t]*\n...) between Markdown blocks
      // so source-to-plain matches ProseMirror's single inter-block separator.
      while (i < len) {
        let scan = i;
        while (scan < len && (normalized[scan] === " " || normalized[scan] === "\t")) {
          scan += 1;
        }
        if (normalized[scan] === "\n") {
          for (let k = i; k <= scan; k++) {
            sourceToPlain[k] = plainToSource.length;
          }
          i = scan + 1;
          continue;
        }
        break;
      }
      atLineStart = true;
      continue;
    }

    atLineStart = false;

    // Backslash escape of ASCII punctuation (`\_`, `\*`, `\[`, etc.)
    if (
      ch === "\\" &&
      i + 1 < len &&
      /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/.test(normalized[i + 1]!)
    ) {
      sourceToPlain[i] = plainToSource.length;
      sourceToPlain[i + 1] = plainToSource.length;
      emitChar(i + 1);
      i += 2;
      continue;
    }

    // Inline image `![alt](url)` or link `[label](url)` -> keep label text
    if (
      (ch === "!" && normalized[i + 1] === "[") ||
      ch === "["
    ) {
      const rest = normalized.slice(i);
      const linkMatch = /^!?\[([^\]\n]*)\]\([^)\n]*\)/.exec(rest);
      if (linkMatch) {
        const bracketIdx = i + (ch === "!" ? 2 : 1);
        const labelEnd = bracketIdx + linkMatch[1].length;
        const fullEnd = i + linkMatch[0].length;
        for (let k = i; k < bracketIdx; k++) {
          sourceToPlain[k] = plainToSource.length;
        }
        for (let k = bracketIdx; k < labelEnd; k++) {
          sourceToPlain[k] = plainToSource.length;
          emitChar(k);
        }
        for (let k = labelEnd; k < fullEnd; k++) {
          sourceToPlain[k] = plainToSource.length;
        }
        i = fullEnd;
        continue;
      }
    }

    // Inline formatting markers `**`, `__`, `~~`, `*`, `_`, `` ` `` (when unescaped)
    const prevCh = i > 0 ? normalized[i - 1] : "";
    if (prevCh !== "\\") {
      if (
        (ch === "*" && normalized[i + 1] === "*") ||
        (ch === "_" && normalized[i + 1] === "_") ||
        (ch === "~" && normalized[i + 1] === "~")
      ) {
        sourceToPlain[i] = plainToSource.length;
        sourceToPlain[i + 1] = plainToSource.length;
        i += 2;
        continue;
      }
      if (ch === "*" || ch === "`") {
        sourceToPlain[i] = plainToSource.length;
        i += 1;
        continue;
      }
    }

    sourceToPlain[i] = plainToSource.length;
    emitChar(i);
    i += 1;
  }

  sourceToPlain[len] = plainToSource.length;
  plainToSource.push(len);

  return { sourceToPlain, plainToSource };
}

export function sourceOffsetToPlainOffset(
  markdown: string,
  sourceOffset: number,
): number {
  const { sourceToPlain } = buildSourcePlainMapping(markdown);
  const clamped = Math.max(0, Math.min(sourceToPlain.length - 1, Math.round(sourceOffset)));
  return sourceToPlain[clamped] ?? 0;
}

export function plainOffsetToSourceOffset(
  markdown: string,
  plainOffset: number,
): number {
  const { plainToSource } = buildSourcePlainMapping(markdown);
  const clamped = Math.max(0, Math.min(plainToSource.length - 1, Math.round(plainOffset)));
  return plainToSource[clamped] ?? 0;
}

export function pmPosToPlainOffset(doc: PmNode, pmPos: number): number {
  const clampedTarget = Math.max(0, Math.min(doc.content.size, pmPos));
  let plain = 0;
  let startedBlock = false;
  let result: number | null = null;

  doc.descendants((node, pos) => {
    if (result !== null) return false;
    if (node.isTextblock) {
      if (startedBlock) {
        if (pos >= clampedTarget) {
          result = plain;
          return false;
        }
        plain += 1; // newline between textblocks
      }
      startedBlock = true;
      const contentStart = pos + 1;
      const contentEnd = pos + node.nodeSize - 1;
      if (clampedTarget <= contentStart) {
        result = plain;
        return false;
      }
      if (clampedTarget <= contentEnd) {
        let localPlain = 0;
        node.forEach((child, childOffset) => {
          if (result !== null) return;
          const absStart = contentStart + childOffset;
          const absEnd = absStart + child.nodeSize;
          if (clampedTarget <= absStart) {
            result = plain + localPlain;
            return;
          }
          if (child.isText) {
            const len = child.text?.length || 0;
            if (clampedTarget <= absEnd) {
              result = plain + localPlain + (clampedTarget - absStart);
              return;
            }
            localPlain += len;
          } else {
            const step = child.type.name === "hard_break" ? 1 : 0;
            if (clampedTarget <= absEnd) {
              result = plain + localPlain + step;
              return;
            }
            localPlain += step;
          }
        });
        if (result === null) {
          result = plain + localPlain;
        }
        return false;
      }
      plain += node.textContent.length;
      node.forEach((child) => {
        if (child.type.name === "hard_break") plain += 1;
      });
      return false;
    }
    return true;
  });

  return result ?? plain;
}

export function plainOffsetToPmPos(doc: PmNode, targetPlain: number): number {
  const goal = Math.max(0, Math.round(targetPlain));
  let plain = 0;
  let startedBlock = false;
  let foundPos: number | null = null;
  let lastValidPos = Math.min(1, doc.content.size);

  doc.descendants((node, pos) => {
    if (foundPos !== null) return false;
    if (node.isTextblock) {
      if (startedBlock) {
        plain += 1;
      }
      startedBlock = true;
      const contentStart = pos + 1;
      lastValidPos = contentStart;
      if (goal <= plain) {
        foundPos = contentStart;
        return false;
      }
      let blockPlain = 0;
      node.forEach((child, childOffset) => {
        if (foundPos !== null) return;
        const absStart = contentStart + childOffset;
        if (child.isText) {
          const len = child.text?.length || 0;
          if (goal <= plain + blockPlain + len) {
            foundPos = absStart + Math.max(0, goal - (plain + blockPlain));
            return;
          }
          blockPlain += len;
          lastValidPos = absStart + len;
        } else {
          const step = child.type.name === "hard_break" ? 1 : 0;
          if (step && goal <= plain + blockPlain + step) {
            foundPos = absStart + child.nodeSize;
            return;
          }
          blockPlain += step;
          lastValidPos = absStart + child.nodeSize;
        }
      });
      plain += blockPlain;
      if (foundPos === null) {
        lastValidPos = pos + node.nodeSize - 1;
      }
      return false;
    }
    return true;
  });

  return foundPos ?? lastValidPos;
}

export function pmPosToSourceOffset(
  doc: PmNode,
  pmPos: number,
  markdown: string,
): number {
  const plain = pmPosToPlainOffset(doc, pmPos);
  return plainOffsetToSourceOffset(markdown, plain);
}

export function sourceOffsetToPmPos(
  doc: PmNode,
  sourceOffset: number,
  markdown: string,
): number {
  const plain = sourceOffsetToPlainOffset(markdown, sourceOffset);
  return plainOffsetToPmPos(doc, plain);
}
