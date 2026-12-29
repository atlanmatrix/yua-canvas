import {
  DOMParser as PmDOMParser,
  Fragment,
  Mark,
  Schema,
  Slice,
  type MarkType,
  type Node as PmNode,
  type ResolvedPos,
} from "prosemirror-model";
import {
  EditorState,
  TextSelection,
  type Command,
  type Transaction,
} from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { keymap } from "prosemirror-keymap";
import { history, undo, redo } from "prosemirror-history";

export type MarkdownCommand =
  | "bold"
  | "italic"
  | "code"
  | "strike"
  | "list"
  | "todo"
  | "link";

export type ActiveMarkdownState = {
  bold: boolean;
  italic: boolean;
  code: boolean;
  strike: boolean;
  list: boolean;
  todo: boolean;
  link: boolean;
};

export function sanitizeMarkdownUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^(?:javascript|vbscript|data\s*:\s*text\/html):/i.test(trimmed)) {
    return "";
  }
  return trimmed;
}

export const markdownSchema = new Schema({
  nodes: {
    doc: {
      content: "block+",
    },
    paragraph: {
      content: "inline*",
      group: "block",
      parseDOM: [{ tag: "p" }],
      toDOM() {
        return ["p", 0];
      },
    },
    heading: {
      attrs: { level: { default: 1 } },
      content: "inline*",
      group: "block",
      defining: true,
      parseDOM: [
        { tag: "h1", attrs: { level: 1 } },
        { tag: "h2", attrs: { level: 2 } },
        { tag: "h3", attrs: { level: 3 } },
        { tag: "h4", attrs: { level: 4 } },
        { tag: "h5", attrs: { level: 5 } },
        { tag: "h6", attrs: { level: 6 } },
      ],
      toDOM(node) {
        const level = Math.min(6, Math.max(1, Number(node.attrs.level) || 1));
        return ["h" + level, 0];
      },
    },
    blockquote: {
      content: "block+",
      group: "block",
      defining: true,
      parseDOM: [{ tag: "blockquote" }],
      toDOM() {
        return ["blockquote", 0];
      },
    },
    horizontal_rule: {
      group: "block",
      selectable: true,
      parseDOM: [{ tag: "hr" }],
      toDOM() {
        return ["hr"];
      },
    },
    code_block: {
      attrs: { language: { default: "" } },
      content: "text*",
      marks: "",
      group: "block",
      code: true,
      defining: true,
      parseDOM: [
        {
          tag: "pre",
          preserveWhitespace: "full",
          getAttrs(dom) {
            const el = dom as HTMLElement;
            const clsLang =
              el.querySelector("code")?.className.match(/language-([^\s]+)/)?.[1] ||
              "";
            return { language: el.dataset.language || clsLang };
          },
        },
      ],
      toDOM(node) {
        return [
          "pre",
          {
            class: "md-wysiwyg-code",
            "data-language": String(node.attrs.language || ""),
          },
          ["code", 0],
        ];
      },
    },
    bullet_list: {
      content: "list_item+",
      group: "block",
      parseDOM: [{ tag: "ul:not(.contains-task-list)" }],
      toDOM() {
        return ["ul", 0];
      },
    },
    ordered_list: {
      attrs: { start: { default: 1 } },
      content: "list_item+",
      group: "block",
      parseDOM: [
        {
          tag: "ol",
          getAttrs(dom) {
            const raw = (dom as HTMLElement).getAttribute("start");
            const start = raw ? Number.parseInt(raw, 10) : 1;
            return { start: Number.isFinite(start) && start > 0 ? start : 1 };
          },
        },
      ],
      toDOM(node) {
        const start = Number(node.attrs.start) || 1;
        return start === 1 ? ["ol", 0] : ["ol", { start: String(start) }, 0];
      },
    },
    task_list: {
      content: "task_item+",
      group: "block",
      parseDOM: [{ tag: "ul.contains-task-list" }],
      toDOM() {
        return ["ul", { class: "contains-task-list" }, 0];
      },
    },
    list_item: {
      content: "paragraph block*",
      defining: true,
      parseDOM: [{ tag: "li:not(.task-list-item)" }],
      toDOM() {
        return ["li", 0];
      },
    },
    task_item: {
      attrs: { checked: { default: false } },
      content: "paragraph block*",
      defining: true,
      parseDOM: [
        {
          tag: "li.task-list-item",
          getAttrs(dom) {
            const el = dom as HTMLElement;
            const input = el.querySelector('input[type="checkbox"]') as
              | HTMLInputElement
              | null;
            return {
              checked:
                el.dataset.taskChecked === "true" || Boolean(input?.checked),
            };
          },
        },
      ],
      toDOM(node) {
        return [
          "li",
          {
            class: "task-list-item",
            "data-task-checked": node.attrs.checked ? "true" : "false",
          },
          0,
        ];
      },
    },
    table: {
      content: "table_row+",
      group: "block",
      isolating: true,
      parseDOM: [{ tag: "table" }],
      toDOM() {
        return ["table", ["tbody", 0]];
      },
    },
    table_row: {
      content: "(table_header | table_cell)+",
      parseDOM: [{ tag: "tr" }],
      toDOM() {
        return ["tr", 0];
      },
    },
    table_header: {
      attrs: { align: { default: null } },
      content: "inline*",
      isolating: true,
      parseDOM: [
        {
          tag: "th",
          getAttrs(dom) {
            const align = (dom as HTMLElement).style.textAlign || null;
            return {
              align:
                align === "left" || align === "center" || align === "right"
                  ? align
                  : null,
            };
          },
        },
      ],
      toDOM(node) {
        const align = node.attrs.align as string | null;
        return ["th", align ? { style: `text-align:${align}` } : {}, 0];
      },
    },
    table_cell: {
      attrs: { align: { default: null } },
      content: "inline*",
      isolating: true,
      parseDOM: [
        {
          tag: "td",
          getAttrs(dom) {
            const align = (dom as HTMLElement).style.textAlign || null;
            return {
              align:
                align === "left" || align === "center" || align === "right"
                  ? align
                  : null,
            };
          },
        },
      ],
      toDOM(node) {
        const align = node.attrs.align as string | null;
        return ["td", align ? { style: `text-align:${align}` } : {}, 0];
      },
    },
    image: {
      inline: true,
      group: "inline",
      draggable: true,
      attrs: {
        src: {},
        alt: { default: "" },
        title: { default: null },
      },
      parseDOM: [
        {
          tag: "img[src]",
          getAttrs(dom) {
            const el = dom as HTMLElement;
            const safeSrc = sanitizeMarkdownUrl(el.getAttribute("src") || "");
            if (!safeSrc) return false;
            return {
              src: safeSrc,
              alt: el.getAttribute("alt") || "",
              title: el.getAttribute("title"),
            };
          },
        },
      ],
      toDOM(node) {
        const attrs: Record<string, string> = {
          src: String(node.attrs.src || ""),
          alt: String(node.attrs.alt || ""),
        };
        if (node.attrs.title) attrs.title = String(node.attrs.title);
        return ["img", attrs];
      },
    },
    hard_break: {
      inline: true,
      group: "inline",
      selectable: false,
      parseDOM: [{ tag: "br" }],
      toDOM() {
        return ["br"];
      },
    },
    text: {
      group: "inline",
    },
  },
  marks: {
    link: {
      attrs: {
        href: {},
        title: { default: null },
      },
      inclusive: false,
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs(dom) {
            const el = dom as HTMLElement;
            const safeHref = sanitizeMarkdownUrl(el.getAttribute("href") || "");
            if (!safeHref) return false;
            return {
              href: safeHref,
              title: el.getAttribute("title"),
            };
          },
        },
      ],
      toDOM(mark) {
        const attrs: Record<string, string> = {
          href: String(mark.attrs.href || ""),
          rel: "noopener noreferrer",
        };
        if (mark.attrs.title) attrs.title = String(mark.attrs.title);
        return ["a", attrs, 0];
      },
    },
    strong: {
      parseDOM: [
        { tag: "strong" },
        {
          tag: "b",
          getAttrs: (dom) =>
            (dom as HTMLElement).style.fontWeight !== "normal" && null,
        },
        {
          style: "font-weight=400",
          clearMark: (m) => m.type.name === "strong",
        },
        {
          style: "font-weight",
          getAttrs: (val) =>
            /^(bold(er)?|[5-9]\d{2,})$/.test(String(val)) && null,
        },
      ],
      toDOM() {
        return ["strong", 0];
      },
    },
    em: {
      parseDOM: [
        { tag: "em" },
        {
          tag: "i",
          getAttrs: (dom) =>
            (dom as HTMLElement).style.fontStyle !== "normal" && null,
        },
        { style: "font-style=italic" },
      ],
      toDOM() {
        return ["em", 0];
      },
    },
    strike: {
      parseDOM: [
        { tag: "del" },
        { tag: "s" },
        { tag: "strike" },
        {
          style: "text-decoration",
          getAttrs: (val) => /\bline-through\b/.test(String(val)) && null,
        },
      ],
      toDOM() {
        return ["del", 0];
      },
    },
    code: {
      excludes: "strong em strike code",
      parseDOM: [{ tag: "code" }],
      toDOM() {
        return ["code", 0];
      },
    },
  },
});

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const ATX_HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*$/;
const HR_RE = /^ {0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/;
const BQ_RE = /^ {0,3}> ?(.*)$/;
const TASK_LIST_LINE_RE =
  /^([ \t]*)([-*+])([ \t]+)\[([ xX])\](?:[ \t]+(.*)|[ \t]*)$/;
const BULLET_LIST_LINE_RE = /^([ \t]*)([-*+])[ \t]+(.*)$/;
const ORDERED_LIST_LINE_RE = /^([ \t]*)(\d{1,9})([.)])[ \t]+(.*)$/;

type TableAlign = "left" | "center" | "right" | null;

function expandTabs(line: string): string {
  return line.replace(/\t/g, "  ");
}

function leadingSpaces(line: string): number {
  let n = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === " ") n++;
    else if (line[i] === "\t") n += 2;
    else break;
  }
  return n;
}

function stripLeadingColumns(line: string, cols: number): string {
  let removed = 0;
  let idx = 0;
  while (idx < line.length && removed < cols) {
    if (line[idx] === " ") {
      removed += 1;
      idx++;
    } else if (line[idx] === "\t") {
      removed += 2;
      idx++;
    } else {
      break;
    }
  }
  return line.slice(idx);
}

function splitTableRow(line: string): string[] | null {
  if (!line.includes("|")) return null;
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) {
    trimmed = trimmed.slice(0, -1);
  }
  const cells: string[] = [];
  let current = "";
  let inCode = false;
  let codeTicks = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && !inCode && i + 1 < trimmed.length) {
      if (trimmed[i + 1] === "|") {
        current += "|";
        i++;
        continue;
      }
      current += ch + trimmed[i + 1];
      i++;
      continue;
    }
    if (ch === "`") {
      let run = 1;
      while (trimmed[i + run] === "`") run++;
      if (!inCode) {
        inCode = true;
        codeTicks = run;
      } else if (run === codeTicks) {
        inCode = false;
        codeTicks = 0;
      }
      current += trimmed.slice(i, i + run);
      i += run - 1;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells.length > 0 ? cells : null;
}

function parseTableAlignRow(line: string): TableAlign[] | null {
  const cells = splitTableRow(line);
  if (!cells || cells.length === 0) return null;
  const aligns: TableAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-{1,}:?$/.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    aligns.push(
      left && right ? "center" : right ? "right" : left ? "left" : null,
    );
  }
  return aligns;
}

function appendTextNode(
  out: PmNode[],
  text: string,
  marks: readonly Mark[],
): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.isText && Mark.sameSet(last.marks, marks)) {
    out[out.length - 1] = markdownSchema.text((last.text || "") + text, marks);
    return;
  }
  out.push(markdownSchema.text(text, marks));
}

function findClosingDelimiter(
  src: string,
  from: number,
  delim: string,
): number {
  for (let i = from; i <= src.length - delim.length; i++) {
    if (src[i] === "\\") {
      i++;
      continue;
    }
    if (src[i] === "`") {
      let ticks = 1;
      while (src[i + ticks] === "`") ticks++;
      const close = src.indexOf("`".repeat(ticks), i + ticks);
      if (close !== -1) {
        i = close + ticks - 1;
        continue;
      }
    }
    if (src.startsWith(delim, i)) {
      if (delim.length === 1 && src[i + 1] === delim) {
        i++;
        continue;
      }
      if (delim === "_" && /\w/.test(src[i - 1] || "") && /\w/.test(src[i + 1] || "")) {
        continue;
      }
      if (i > from && !/^\s$/.test(src[i - 1])) {
        return i;
      }
    }
  }
  return -1;
}

function findBalancedBrackets(src: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < src.length; i++) {
    const ch = src[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "`") {
      let ticks = 1;
      while (src[i + ticks] === "`") ticks++;
      const close = src.indexOf("`".repeat(ticks), i + ticks);
      if (close !== -1) {
        i = close + ticks - 1;
        continue;
      }
    }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseLinkDestination(
  src: string,
  parenStart: number,
): { url: string; title: string | null; endIndex: number } | null {
  if (src[parenStart] !== "(") return null;
  let i = parenStart + 1;
  while (i < src.length && /[ \t\n]/.test(src[i])) i++;

  let url = "";
  if (src[i] === "<") {
    const closeAngle = src.indexOf(">", i + 1);
    if (closeAngle === -1) return null;
    url = src.slice(i + 1, closeAngle);
    i = closeAngle + 1;
  } else {
    let parenDepth = 0;
    const urlStart = i;
    while (i < src.length) {
      const ch = src[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (/[ \t\r\n]/.test(ch)) break;
      if (ch === "(") parenDepth++;
      else if (ch === ")") {
        if (parenDepth === 0) break;
        parenDepth--;
      }
      i++;
    }
    url = src.slice(urlStart, i).replace(/\\([\\()[\]])/g, "$1");
  }

  while (i < src.length && /[ \t\r\n]/.test(src[i])) i++;
  let title: string | null = null;
  if (src[i] === '"' || src[i] === "'" || src[i] === "(") {
    const quote = src[i] === "(" ? ")" : src[i];
    i++;
    const titleStart = i;
    while (i < src.length && src[i] !== quote) {
      if (src[i] === "\\") i++;
      i++;
    }
    if (src[i] !== quote) return null;
    title = src.slice(titleStart, i).replace(/\\(.)/g, "$1");
    i++;
    while (i < src.length && /[ \t\r\n]/.test(src[i])) i++;
  }

  if (src[i] !== ")") return null;
  return { url, title, endIndex: i + 1 };
}

function parseInlineMarkdown(
  src: string,
  activeMarks: readonly Mark[] = [],
): PmNode[] {
  const out: PmNode[] = [];
  let i = 0;
  let plain = "";

  const flushPlain = () => {
    if (plain) {
      appendTextNode(out, plain, activeMarks);
      plain = "";
    }
  };

  while (i < src.length) {
    const ch = src[i];

    // Hard line break: two+ spaces or backslash before \n; bare \n is a soft space
    if (ch === "\n") {
      plain += " ";
      i++;
      continue;
    }

    if (
      (ch === "\\" && src[i + 1] === "\n") ||
      (ch === " " && src[i + 1] === " " && /^ +\n/.test(src.slice(i)))
    ) {
      flushPlain();
      const nl = src.indexOf("\n", i);
      out.push(markdownSchema.nodes.hard_break.create());
      i = nl + 1;
      continue;
    }

    // Backslash escape
    if (ch === "\\" && i + 1 < src.length && /[\\`*_~[\]()#+\-.!|>|<]/.test(src[i + 1])) {
      plain += src[i + 1];
      i += 2;
      continue;
    }

    // Inline code span
    if (ch === "`") {
      let ticks = 1;
      while (src[i + ticks] === "`") ticks++;
      const fence = "`".repeat(ticks);
      const close = src.indexOf(fence, i + ticks);
      if (close !== -1 && (src[close + ticks] !== "`" || ticks > 1)) {
        let content = src.slice(i + ticks, close).replace(/\n/g, " ");
        if (
          content.length >= 2 &&
          content.startsWith(" ") &&
          content.endsWith(" ") &&
          content.trim().length > 0
        ) {
          content = content.slice(1, -1);
        }
        flushPlain();
        const nextMarks = markdownSchema.marks.code
          .create()
          .addToSet(activeMarks);
        appendTextNode(out, content, nextMarks);
        i = close + ticks;
        continue;
      }
    }

    // Image: ![alt](src "title")
    if (ch === "!" && src[i + 1] === "[") {
      const labelClose = findBalancedBrackets(src, i + 1);
      if (labelClose !== -1 && src[labelClose + 1] === "(") {
        const dest = parseLinkDestination(src, labelClose + 1);
        if (dest) {
          const safeSrc = sanitizeMarkdownUrl(dest.url);
          if (safeSrc) {
            flushPlain();
            out.push(
              markdownSchema.nodes.image.create({
                src: safeSrc,
                alt: src.slice(i + 2, labelClose),
                title: dest.title,
              }),
            );
            i = dest.endIndex;
            continue;
          }
        }
      }
    }

    // Link: [label](href "title")
    if (ch === "[") {
      const labelClose = findBalancedBrackets(src, i);
      if (labelClose !== -1 && src[labelClose + 1] === "(") {
        const dest = parseLinkDestination(src, labelClose + 1);
        if (dest) {
          const safeHref = sanitizeMarkdownUrl(dest.url);
          if (safeHref) {
            flushPlain();
            const linkMark = markdownSchema.marks.link.create({
              href: safeHref,
              title: dest.title,
            });
            const labelNodes = parseInlineMarkdown(
              src.slice(i + 1, labelClose),
              linkMark.addToSet(activeMarks),
            );
            if (labelNodes.length > 0) {
              out.push(...labelNodes);
            }
            i = dest.endIndex;
            continue;
          }
        }
      }
    }

    // Autolink: <https://...>
    if (ch === "<") {
      const auto = /^<(https?:\/\/[^\s>]+)>/i.exec(src.slice(i));
      if (auto) {
        const safeHref = sanitizeMarkdownUrl(auto[1]);
        if (safeHref) {
          flushPlain();
          const linkMark = markdownSchema.marks.link.create({ href: safeHref });
          appendTextNode(out, auto[1], linkMark.addToSet(activeMarks));
          i += auto[0].length;
          continue;
        }
      }
    }

    // Triple emphasis ***text*** or ___text___
    if ((src.startsWith("***", i) || src.startsWith("___", i)) && src[i + 3] && !/\s/.test(src[i + 3])) {
      const delim = src.slice(i, i + 3);
      const close = findClosingDelimiter(src, i + 3, delim);
      if (close !== -1) {
        flushPlain();
        let nextMarks = markdownSchema.marks.strong.create().addToSet(activeMarks);
        nextMarks = markdownSchema.marks.em.create().addToSet(nextMarks);
        out.push(...parseInlineMarkdown(src.slice(i + 3, close), nextMarks));
        i = close + 3;
        continue;
      }
    }

    // Strong **text** or __text__
    if ((src.startsWith("**", i) || src.startsWith("__", i)) && src[i + 2] && !/\s/.test(src[i + 2])) {
      const delim = src.slice(i, i + 2);
      const close = findClosingDelimiter(src, i + 2, delim);
      if (close !== -1) {
        flushPlain();
        const nextMarks = markdownSchema.marks.strong
          .create()
          .addToSet(activeMarks);
        out.push(...parseInlineMarkdown(src.slice(i + 2, close), nextMarks));
        i = close + 2;
        continue;
      }
    }

    // Strikethrough ~~text~~
    if (src.startsWith("~~", i) && src[i + 2] && !/\s/.test(src[i + 2])) {
      const close = findClosingDelimiter(src, i + 2, "~~");
      if (close !== -1) {
        flushPlain();
        const nextMarks = markdownSchema.marks.strike
          .create()
          .addToSet(activeMarks);
        out.push(...parseInlineMarkdown(src.slice(i + 2, close), nextMarks));
        i = close + 2;
        continue;
      }
    }

    // Italic *text* or _text_
    if ((ch === "*" || ch === "_") && src[i + 1] && !/\s/.test(src[i + 1])) {
      const underscoreBlocked =
        ch === "_" && i > 0 && /\w/.test(src[i - 1] || "");
      if (!underscoreBlocked) {
        const close = findClosingDelimiter(src, i + 1, ch);
        if (close !== -1) {
          flushPlain();
          const nextMarks = markdownSchema.marks.em
            .create()
            .addToSet(activeMarks);
          out.push(...parseInlineMarkdown(src.slice(i + 1, close), nextMarks));
          i = close + 1;
          continue;
        }
      }
    }

    plain += ch;
    i++;
  }

  flushPlain();
  return out;
}

type ListKind = "task" | "bullet" | "ordered";

type ParsedListLine = {
  kind: ListKind;
  indent: number;
  contentIndent: number;
  start?: number;
  checked?: boolean;
  text: string;
};

function matchListLine(line: string): ParsedListLine | null {
  const expanded = expandTabs(line);
  const task = TASK_LIST_LINE_RE.exec(expanded);
  if (task) {
    return {
      kind: "task",
      indent: task[1].length,
      contentIndent: task[1].length + 2,
      checked: task[4].toLowerCase() === "x",
      text: task[5] ?? "",
    };
  }
  const bullet = BULLET_LIST_LINE_RE.exec(expanded);
  if (bullet) {
    return {
      kind: "bullet",
      indent: bullet[1].length,
      contentIndent: bullet[1].length + 2,
      text: bullet[3] ?? "",
    };
  }
  const ordered = ORDERED_LIST_LINE_RE.exec(expanded);
  if (ordered) {
    return {
      kind: "ordered",
      indent: ordered[1].length,
      contentIndent: ordered[1].length + ordered[2].length + 2,
      start: Number.parseInt(ordered[2], 10) || 1,
      text: ordered[4] ?? "",
    };
  }
  return null;
}

function isBlockStart(line: string): boolean {
  return (
    FENCE_OPEN_RE.test(line) ||
    ATX_HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    BQ_RE.test(line) ||
    matchListLine(line) !== null
  );
}

function parseBlockLines(lines: string[]): PmNode[] {
  const blocks: PmNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = FENCE_OPEN_RE.exec(line);
    if (fence) {
      const markerChar = fence[1][0];
      const markerLen = fence[1].length;
      const language = fence[2].trim().split(/\s+/)[0] || "";
      const codeLines: string[] = [];
      i++;
      const closeRe = new RegExp(`^ {0,3}${markerChar}{${markerLen},}[ \\t]*$`);
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const codeText = codeLines.join("\n");
      blocks.push(
        markdownSchema.nodes.code_block.create(
          { language },
          codeText ? markdownSchema.text(codeText) : undefined,
        ),
      );
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push(markdownSchema.nodes.horizontal_rule.create());
      i++;
      continue;
    }

    // ATX Heading
    const heading = ATX_HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = (heading[2] || "").trim();
      blocks.push(
        markdownSchema.nodes.heading.create(
          { level },
          parseInlineMarkdown(text),
        ),
      );
      i++;
      continue;
    }

    // Blockquote
    const bq = BQ_RE.exec(line);
    if (bq) {
      const bqLines: string[] = [bq[1]];
      i++;
      while (i < lines.length) {
        const nextBq = BQ_RE.exec(lines[i]);
        if (nextBq) {
          bqLines.push(nextBq[1]);
          i++;
        } else if (lines[i].trim() && !isBlockStart(lines[i])) {
          bqLines.push(lines[i]);
          i++;
        } else {
          break;
        }
      }
      const inner = parseBlockLines(bqLines);
      blocks.push(
        markdownSchema.nodes.blockquote.create(
          null,
          inner.length > 0 ? inner : [markdownSchema.nodes.paragraph.create()],
        ),
      );
      continue;
    }

    // GFM Pipe Table
    if (i + 1 < lines.length) {
      const headerCells = splitTableRow(line);
      const aligns = parseTableAlignRow(lines[i + 1]);
      if (headerCells && aligns && headerCells.length === aligns.length) {
        const colCount = aligns.length;
        const rows: PmNode[] = [];
        rows.push(
          markdownSchema.nodes.table_row.create(
            null,
            aligns.map((align, col) =>
              markdownSchema.nodes.table_header.create(
                { align },
                parseInlineMarkdown(headerCells[col] || ""),
              ),
            ),
          ),
        );
        i += 2;
        while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
          if (isBlockStart(lines[i])) break;
          const rowCells = splitTableRow(lines[i]);
          if (!rowCells) break;
          rows.push(
            markdownSchema.nodes.table_row.create(
              null,
              aligns.map((align, col) =>
                markdownSchema.nodes.table_cell.create(
                  { align },
                  parseInlineMarkdown(rowCells[col] || ""),
                ),
              ),
            ),
          );
          i++;
        }
        blocks.push(markdownSchema.nodes.table.create(null, rows));
        continue;
      }
    }

    // List (task_list / bullet_list / ordered_list)
    const firstItem = matchListLine(line);
    if (firstItem) {
      const listKind = firstItem.kind;
      const baseIndent = firstItem.indent;
      const startNum = firstItem.start ?? 1;
      const itemNodes: PmNode[] = [];

      while (i < lines.length) {
        const curItem = matchListLine(lines[i]);
        if (
          !curItem ||
          curItem.indent !== baseIndent ||
          curItem.kind !== listKind
        ) {
          break;
        }

        const itemFirstLines: string[] = [curItem.text];
        const nestedLines: string[] = [];
        const minSubIndent = baseIndent + 2;
        i++;

        while (i < lines.length) {
          const next = lines[i];
          if (!next.trim()) {
            // Peek next non-blank line to see whether it belongs inside this item or starts another sibling/block
            let peek = i + 1;
            while (peek < lines.length && !lines[peek].trim()) peek++;
            if (peek >= lines.length) {
              i = peek;
              break;
            }
            const nextNonBlankIndent = leadingSpaces(lines[peek]);
            const nextSibling = matchListLine(lines[peek]);
            if (
              nextNonBlankIndent >= minSubIndent ||
              (nextSibling &&
                nextSibling.indent === baseIndent &&
                nextSibling.kind === listKind)
            ) {
              // If continuing inside this item (indented >= minSubIndent), record blank line for nested block parsing
              if (nextNonBlankIndent >= minSubIndent) {
                nestedLines.push("");
                i++;
                continue;
              }
              // Blank line between sibling items of this list
              i++;
              break;
            }
            break;
          }

          const nextIndent = leadingSpaces(next);
          if (nextIndent >= minSubIndent) {
            const stripped = stripLeadingColumns(
              expandTabs(next),
              Math.min(curItem.contentIndent, nextIndent),
            );
            if (nestedLines.length === 0 && !isBlockStart(stripped)) {
              itemFirstLines.push(stripped);
            } else {
              nestedLines.push(stripped);
            }
            i++;
            continue;
          }

          // Lazy continuation line (non-blank, not starting a new block, not nested)
          if (!isBlockStart(next) && nestedLines.length === 0) {
            itemFirstLines.push(next.trimStart());
            i++;
            continue;
          }

          break;
        }

        const firstParaText = itemFirstLines.join("\n");
        const firstPara = markdownSchema.nodes.paragraph.create(
          null,
          parseInlineMarkdown(firstParaText),
        );
        const nestedBlocks = nestedLines.length
          ? parseBlockLines(nestedLines)
          : [];
        const itemChildren = [firstPara, ...nestedBlocks];
        if (listKind === "task") {
          itemNodes.push(
            markdownSchema.nodes.task_item.create(
              { checked: Boolean(curItem.checked) },
              itemChildren,
            ),
          );
        } else {
          itemNodes.push(
            markdownSchema.nodes.list_item.create(null, itemChildren),
          );
        }
      }

      if (listKind === "task") {
        blocks.push(markdownSchema.nodes.task_list.create(null, itemNodes));
      } else if (listKind === "ordered") {
        blocks.push(
          markdownSchema.nodes.ordered_list.create(
            { start: startNum },
            itemNodes,
          ),
        );
      } else {
        blocks.push(markdownSchema.nodes.bullet_list.create(null, itemNodes));
      }
      continue;
    }

    // Paragraph (join consecutive prose lines cleanly; preserve trailing 2+ spaces / backslash hard breaks)
    const paraParts: string[] = [line];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      if (!next.trim() || isBlockStart(next)) break;
      // Stop before a table header line followed by align row
      if (
        i + 1 < lines.length &&
        splitTableRow(next) &&
        parseTableAlignRow(lines[i + 1])
      ) {
        break;
      }
      paraParts.push(next);
      i++;
    }
    let paraSrc = "";
    for (let p = 0; p < paraParts.length; p++) {
      const segment = paraParts[p];
      if (p === paraParts.length - 1) {
        paraSrc += segment;
      } else if (/  +$/.test(segment) || segment.endsWith("\\")) {
        paraSrc += segment + "\n";
      } else {
        paraSrc += segment + "\n";
      }
    }
    blocks.push(
      markdownSchema.nodes.paragraph.create(null, parseInlineMarkdown(paraSrc)),
    );
  }

  return blocks;
}

export function parseMarkdownToDoc(markdown: string): PmNode {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const blocks = normalized ? parseBlockLines(normalized.split("\n")) : [];
  return markdownSchema.nodes.doc.create(
    null,
    blocks.length > 0 ? blocks : [markdownSchema.nodes.paragraph.create()],
  );
}

function markOpenSyntax(mark: Mark): string {
  switch (mark.type.name) {
    case "strong":
      return "**";
    case "em":
      return "*";
    case "strike":
      return "~~";
    case "link":
      return "[";
    case "code":
      return "`";
    default:
      return "";
  }
}

function markCloseSyntax(mark: Mark): string {
  switch (mark.type.name) {
    case "strong":
      return "**";
    case "em":
      return "*";
    case "strike":
      return "~~";
    case "code":
      return "`";
    case "link": {
      const href = String(mark.attrs.href || "");
      const title = mark.attrs.title ? ` "${String(mark.attrs.title).replace(/"/g, '\\"')}"` : "";
      const safeUrl = /[()\s]/.test(href) ? `<${href}>` : href;
      return `](${safeUrl}${title})`;
    }
    default:
      return "";
  }
}

const MARK_ORDER = ["link", "strike", "strong", "em", "code"];

function sortMarks(marks: readonly Mark[]): Mark[] {
  return [...marks].sort(
    (a, b) => MARK_ORDER.indexOf(a.type.name) - MARK_ORDER.indexOf(b.type.name),
  );
}

function escapeProseText(text: string): string {
  return text
    .replace(/([\\`])/g, "\\$1")
    .replace(/\*/g, "\\*")
    .replace(/~~/g, "\\~~")
    .replace(/\[(?=[^\]]*\]\()/g, "\\[");
}

function serializeInline(
  node: PmNode,
  opts: { inTableCell?: boolean; escapeParagraphPrefix?: boolean } = {},
): string {
  let result = "";
  let active: Mark[] = [];
  const children: PmNode[] = [];
  node.forEach((child) => children.push(child));

  const closeFrom = (index: number) => {
    for (let k = active.length - 1; k >= index; k--) {
      result += markCloseSyntax(active[k]);
    }
    active = active.slice(0, index);
  };

  for (let idx = 0; idx < children.length; idx++) {
    const child = children[idx];
    if (child.type.name === "hard_break") {
      closeFrom(0);
      result += opts.inTableCell ? " " : "  \n";
      continue;
    }
    if (child.type.name === "image") {
      closeFrom(0);
      const alt = String(child.attrs.alt || "").replace(/\]/g, "\\]");
      const src = String(child.attrs.src || "");
      const title = child.attrs.title
        ? ` "${String(child.attrs.title).replace(/"/g, '\\"')}"`
        : "";
      result += `![${alt}](${src}${title})`;
      continue;
    }

    const desired = sortMarks(child.marks);
    let common = 0;
    while (
      common < active.length &&
      common < desired.length &&
      active[common].eq(desired[common])
    ) {
      common++;
    }
    closeFrom(common);
    for (let k = common; k < desired.length; k++) {
      result += markOpenSyntax(desired[k]);
      active.push(desired[k]);
    }

    const rawText = child.text || "";
    const isCode = desired.some((m) => m.type.name === "code");
    if (isCode && rawText.includes("`")) {
      const maxRun = (rawText.match(/`+/g) || []).reduce(
        (m, r) => Math.max(m, r.length),
        1,
      );
      const fence = "`".repeat(maxRun + 1);
      const openIdx = result.lastIndexOf("`");
      if (openIdx !== -1) {
        result = result.slice(0, openIdx);
      }
      const needsPad = rawText.startsWith("`") || rawText.endsWith("`");
      const codeBody = opts.inTableCell ? rawText.replace(/\|/g, "\\|") : rawText;
      result += `${fence}${needsPad ? ` ${codeBody} ` : codeBody}${fence}`;
      active = active.filter((m) => m.type.name !== "code");
      continue;
    }
    let segment = isCode ? rawText : escapeProseText(rawText);
    if (opts.inTableCell) {
      segment = segment.replace(/\|/g, "\\|");
    }
    result += segment;
  }

  closeFrom(0);
  if (opts.escapeParagraphPrefix) {
    result = result.replace(
      /^([ \t]*)(#{1,6}[ \t]|>[ \t]?|[-*+][ \t]|(\d+)[.)][ \t]|`{3}|~{3}|---+$)/,
      (_m, ws, tok) => `${ws}\\${tok}`,
    );
  }
  return result;
}

function serializeBlocks(nodes: readonly PmNode[]): string {
  const parts: string[] = [];
  for (const child of nodes) {
    parts.push(serializeBlock(child));
  }
  return parts.join("\n\n");
}

function indentContinuation(text: string, prefix: string): string {
  return text
    .split("\n")
    .map((line) => (line ? prefix + line : ""))
    .join("\n");
}

function serializeListItem(
  item: PmNode,
  firstPrefix: string,
  contPrefix: string,
): string {
  const children: PmNode[] = [];
  item.forEach((child) => children.push(child));
  if (children.length === 0) return firstPrefix;
  const first = children[0];
  const firstText = serializeInline(first);
  const head = firstPrefix + firstText;
  if (children.length === 1) return head;

  const rest = children.slice(1);
  const chunks: string[] = [head];
  for (const child of rest) {
    const serialized = serializeBlock(child);
    const isSubList =
      child.type.name === "task_list" ||
      child.type.name === "bullet_list" ||
      child.type.name === "ordered_list";
    chunks.push(
      (isSubList ? "" : "\n") + indentContinuation(serialized, contPrefix),
    );
  }
  return chunks.join("\n");
}

function serializeBlock(node: PmNode): string {
  switch (node.type.name) {
    case "paragraph":
      return serializeInline(node, { escapeParagraphPrefix: false });
    case "heading": {
      const hashes = "#".repeat(Math.min(6, Math.max(1, Number(node.attrs.level) || 1)));
      const text = serializeInline(node);
      return text ? `${hashes} ${text}` : `${hashes} `;
    }
    case "horizontal_rule":
      return "---";
    case "blockquote": {
      const inner: PmNode[] = [];
      node.forEach((c) => inner.push(c));
      return serializeBlocks(inner)
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
    }
    case "code_block": {
      const content = node.textContent;
      const runs = content.match(/`+/g) || [];
      const maxRun = runs.reduce((m, r) => Math.max(m, r.length), 2);
      const fence = "`".repeat(maxRun + 1);
      const lang = String(node.attrs.language || "");
      return content
        ? `${fence}${lang}\n${content}\n${fence}`
        : `${fence}${lang}\n${fence}`;
    }
    case "bullet_list": {
      const lines: string[] = [];
      node.forEach((item) => {
        lines.push(serializeListItem(item, "- ", "  "));
      });
      return lines.join("\n");
    }
    case "ordered_list": {
      const start = Number(node.attrs.start) || 1;
      const lines: string[] = [];
      node.forEach((item, _offset, idx) => {
        const prefix = `${start + idx}. `;
        lines.push(
          serializeListItem(item, prefix, " ".repeat(prefix.length)),
        );
      });
      return lines.join("\n");
    }
    case "task_list": {
      const lines: string[] = [];
      node.forEach((item) => {
        const prefix = item.attrs.checked ? "- [x] " : "- [ ] ";
        lines.push(serializeListItem(item, prefix, "  "));
      });
      return lines.join("\n");
    }
    case "table": {
      const rows: string[][] = [];
      const aligns: TableAlign[] = [];
      node.forEach((row, _off, rowIdx) => {
        const rowCells: string[] = [];
        row.forEach((cell, _cOff, colIdx) => {
          if (rowIdx === 0) {
            aligns[colIdx] = (cell.attrs.align as TableAlign) || null;
          }
          rowCells.push(serializeInline(cell, { inTableCell: true }));
        });
        rows.push(rowCells);
      });
      if (rows.length === 0) return "";
      const out: string[] = [];
      out.push(`| ${rows[0].join(" | ")} |`);
      out.push(
        `| ${aligns
          .map((a) =>
            a === "center"
              ? ":---:"
              : a === "left"
                ? ":---"
                : a === "right"
                  ? "---:"
                  : "---",
          )
          .join(" | ")} |`,
      );
      for (let r = 1; r < rows.length; r++) {
        out.push(`| ${rows[r].join(" | ")} |`);
      }
      return out.join("\n");
    }
    default:
      return node.textContent;
  }
}

export function serializeDocToMarkdown(doc: PmNode): string {
  if (
    doc.childCount === 1 &&
    doc.firstChild?.type.name === "paragraph" &&
    doc.firstChild.content.size === 0
  ) {
    return "";
  }
  const children: PmNode[] = [];
  doc.forEach((child) => children.push(child));
  return serializeBlocks(children);
}

function isMarkActive(state: EditorState, markType: MarkType): boolean {
  const { from, $from, to, empty } = state.selection;
  if (empty) {
    return Boolean(
      markType.isInSet(state.storedMarks || $from.marks()),
    );
  }
  return state.doc.rangeHasMark(from, to, markType);
}

type ListAncestor = {
  itemDepth: number;
  listDepth: number;
  itemPos: number;
  listPos: number;
  itemIndex: number;
  item: PmNode;
  list: PmNode;
};

function findEnclosingList(
  $pos: ResolvedPos,
  targetNames?: string[],
): ListAncestor | null {
  for (let d = $pos.depth; d >= 1; d--) {
    const node = $pos.node(d);
    if (node.type.name === "task_item" || node.type.name === "list_item") {
      if (d < 2) continue;
      const list = $pos.node(d - 1);
      if (
        list.type.name === "task_list" ||
        list.type.name === "bullet_list" ||
        list.type.name === "ordered_list"
      ) {
        if (targetNames && !targetNames.includes(list.type.name)) {
          continue;
        }
        return {
          itemDepth: d,
          listDepth: d - 1,
          itemPos: $pos.before(d),
          listPos: $pos.before(d - 1),
          itemIndex: $pos.index(d - 1),
          item: node,
          list,
        };
      }
    }
  }
  return null;
}

export function getActiveMarkdownState(
  state: EditorState,
): ActiveMarkdownState {
  const { marks } = markdownSchema;
  const listAnc = findEnclosingList(state.selection.$from);
  return {
    bold: isMarkActive(state, marks.strong),
    italic: isMarkActive(state, marks.em),
    code: isMarkActive(state, marks.code),
    strike: isMarkActive(state, marks.strike),
    list: listAnc?.list.type.name === "bullet_list",
    todo: listAnc?.list.type.name === "task_list",
    link: isMarkActive(state, marks.link),
  };
}

export function toggleMarkCommand(markType: MarkType): Command {
  return (state, dispatch) => {
    const { from, to, empty, $cursor } = state.selection as TextSelection;
    if (empty) {
      if ($cursor) {
        const stored = state.storedMarks || $cursor.marks();
        const active = markType.isInSet(stored);
        if (dispatch) {
          dispatch(
            active
              ? state.tr.removeStoredMark(markType)
              : state.tr.addStoredMark(markType.create()),
          );
        }
        return true;
      }
      return false;
    }
    const active = state.doc.rangeHasMark(from, to, markType);
    if (dispatch) {
      dispatch(
        active
          ? state.tr.removeMark(from, to, markType)
          : state.tr.addMark(from, to, markType.create()),
      );
    }
    return true;
  };
}

function getMarkRange(
  $pos: ResolvedPos,
  markType: MarkType,
): { from: number; to: number; mark: Mark } | null {
  const { parent, parentOffset } = $pos;
  const index = $pos.index();
  const nodeAt = parent.maybeChild(index);
  const nodeBefore = parentOffset > 0 ? $pos.nodeBefore : null;
  let targetMark = nodeAt ? markType.isInSet(nodeAt.marks) : undefined;
  let startOff = $pos.start();
  let matchIdx = index;
  if (!targetMark && nodeBefore) {
    targetMark = markType.isInSet(nodeBefore.marks);
    matchIdx = index - 1;
  }
  if (!targetMark) return null;

  let fromIdx = matchIdx;
  while (fromIdx > 0 && targetMark.isInSet(parent.child(fromIdx - 1).marks)) {
    fromIdx--;
  }
  let toIdx = matchIdx + 1;
  while (
    toIdx < parent.childCount &&
    targetMark.isInSet(parent.child(toIdx).marks)
  ) {
    toIdx++;
  }
  let fromPos = startOff;
  for (let i = 0; i < fromIdx; i++) fromPos += parent.child(i).nodeSize;
  let toPos = fromPos;
  for (let i = fromIdx; i < toIdx; i++) toPos += parent.child(i).nodeSize;
  return { from: fromPos, to: toPos, mark: targetMark };
}

export function getCurrentLinkHref(state: EditorState): string {
  const { from, to, $from } = state.selection;
  const linkMark = markdownSchema.marks.link;
  const range = getMarkRange($from, linkMark);
  if (range) return String(range.mark.attrs.href || "");
  let found = "";
  state.doc.nodesBetween(from, to, (node) => {
    if (found) return false;
    const mark = linkMark.isInSet(node.marks);
    if (mark) {
      found = String(mark.attrs.href || "");
      return false;
    }
  });
  return found;
}

export function setLinkCommand(
  href: string,
  fallbackText = "链接文字",
): Command {
  return (state, dispatch) => {
    const safeHref = sanitizeMarkdownUrl(href);
    if (!safeHref) return false;
    const linkMark = markdownSchema.marks.link.create({ href: safeHref });
    const { from, to, empty, $from } = state.selection;
    if (!dispatch) return true;
    if (empty) {
      const existing = getMarkRange($from, markdownSchema.marks.link);
      if (existing) {
        const tr = state.tr
          .removeMark(existing.from, existing.to, markdownSchema.marks.link)
          .addMark(existing.from, existing.to, linkMark);
        dispatch(tr.scrollIntoView());
        return true;
      }
      const labelNode = markdownSchema.text(fallbackText, [linkMark]);
      const tr = state.tr.replaceSelectionWith(labelNode, false);
      dispatch(
        tr
          .setSelection(
            TextSelection.create(
              tr.doc,
              from,
              from + fallbackText.length,
            ),
          )
          .scrollIntoView(),
      );
      return true;
    }
    const tr = state.tr
      .removeMark(from, to, markdownSchema.marks.link)
      .addMark(from, to, linkMark);
    dispatch(tr.scrollIntoView());
    return true;
  };
}

export function removeLinkCommand(): Command {
  return (state, dispatch) => {
    const linkMark = markdownSchema.marks.link;
    const { from, to, empty, $from } = state.selection;
    if (empty) {
      const existing = getMarkRange($from, linkMark);
      if (!existing) return false;
      if (dispatch) {
        dispatch(state.tr.removeMark(existing.from, existing.to, linkMark));
      }
      return true;
    }
    if (!state.doc.rangeHasMark(from, to, linkMark)) return false;
    if (dispatch) {
      dispatch(state.tr.removeMark(from, to, linkMark));
    }
    return true;
  };
}

function makeListItem(
  targetListType: "task_list" | "bullet_list" | "ordered_list",
  children: readonly PmNode[],
  checked = false,
): PmNode {
  const safeChildren =
    children.length > 0 && children[0].type.name === "paragraph"
      ? children
      : [markdownSchema.nodes.paragraph.create(), ...children];
  return targetListType === "task_list"
    ? markdownSchema.nodes.task_item.create({ checked }, safeChildren)
    : markdownSchema.nodes.list_item.create(null, safeChildren);
}

function makeListNode(
  targetListType: "task_list" | "bullet_list" | "ordered_list",
  items: readonly PmNode[],
): PmNode {
  return targetListType === "task_list"
    ? markdownSchema.nodes.task_list.create(null, items)
    : targetListType === "ordered_list"
      ? markdownSchema.nodes.ordered_list.create({ start: 1 }, items)
      : markdownSchema.nodes.bullet_list.create(null, items);
}

function replaceListItemAt(
  tr: Transaction,
  anc: ListAncestor,
  replacement: PmNode[],
  cursorDeltaInside: number,
): Transaction {
  const { listPos, itemIndex, list } = anc;
  const items: PmNode[] = [];
  list.forEach((child) => items.push(child));
  const before = items.slice(0, itemIndex);
  const after = items.slice(itemIndex + 1);
  const nodesToInsert: PmNode[] = [];
  if (before.length > 0) {
    nodesToInsert.push(list.copy(Fragment.from(before)));
  }
  const offsetBeforeReplacement = nodesToInsert.reduce(
    (sum, n) => sum + n.nodeSize,
    0,
  );
  nodesToInsert.push(...replacement);
  if (after.length > 0) {
    nodesToInsert.push(list.copy(Fragment.from(after)));
  }
  tr.replaceWith(listPos, listPos + list.nodeSize, Fragment.from(nodesToInsert));
  const targetPos = Math.min(
    tr.doc.content.size,
    Math.max(1, listPos + offsetBeforeReplacement + cursorDeltaInside),
  );
  tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos)));
  return tr;
}

function convertListItemKind(
  state: EditorState,
  anc: ListAncestor,
  targetListType: "task_list" | "bullet_list" | "ordered_list",
  checked = false,
): Transaction {
  const { itemPos, listPos, list, item } = anc;
  const cursorOffsetInItem = Math.max(
    1,
    state.selection.$from.pos - itemPos,
  );
  const children: PmNode[] = [];
  item.forEach((c) => children.push(c));
  const newItem = makeListItem(targetListType, children, checked);
  const wrappedList = makeListNode(targetListType, [newItem]);

  // If the entire list only contains this single item, swap cleanly without splitting
  if (list.childCount === 1) {
    const tr = state.tr.replaceWith(
      listPos,
      listPos + list.nodeSize,
      wrappedList,
    );
    const targetPos = Math.min(
      tr.doc.content.size,
      Math.max(1, listPos + 1 + cursorOffsetInItem),
    );
    tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos)));
    return tr;
  }

  return replaceListItemAt(
    state.tr,
    anc,
    [wrappedList],
    1 + cursorOffsetInItem,
  );
}

function unwrapListItem(state: EditorState, anc: ListAncestor): Transaction {
  const { itemPos, item } = anc;
  const cursorOffsetInItem = Math.max(
    0,
    state.selection.$from.pos - itemPos - 1,
  );
  const itemChildren: PmNode[] = [];
  item.forEach((child) => itemChildren.push(child));
  const tr = replaceListItemAt(state.tr, anc, itemChildren, cursorOffsetInItem);
  return tr;
}

function toggleListKindCommand(
  targetKind: "bullet_list" | "task_list",
): Command {
  return (state, dispatch) => {
    const anc = findEnclosingList(state.selection.$from);
    if (anc) {
      if (!dispatch) return true;
      const tr =
        anc.list.type.name === targetKind
          ? unwrapListItem(state, anc)
          : convertListItemKind(state, anc, targetKind, false);
      dispatch(tr.scrollIntoView());
      return true;
    }

    const { $from } = state.selection;
    if ($from.depth < 1) return false;
    // Find block depth inside parent container (doc, blockquote, etc.)
    const blockDepth = $from.depth;
    const block = $from.node(blockDepth);
    if (
      block.type.name !== "paragraph" &&
      block.type.name !== "heading"
    ) {
      return false;
    }
    if (!dispatch) return true;

    const blockPos = $from.before(blockDepth);
    const offsetInBlock = Math.max(0, $from.pos - blockPos - 1);
    const para =
      block.type.name === "paragraph"
        ? block
        : markdownSchema.nodes.paragraph.create(null, block.content);
    const item = makeListItem(targetKind, [para], false);
    const listNode = makeListNode(targetKind, [item]);
    const tr = state.tr.replaceWith(
      blockPos,
      blockPos + block.nodeSize,
      listNode,
    );
    const cursorPos = Math.min(
      tr.doc.content.size,
      blockPos + 2 + 1 + offsetInBlock,
    );
    tr.setSelection(TextSelection.near(tr.doc.resolve(cursorPos)));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

export const toggleBulletListCommand = toggleListKindCommand("bullet_list");
export const toggleTaskListCommand = toggleListKindCommand("task_list");

export const toggleTaskCheckedCommand: Command = (state, dispatch) => {
  const anc = findEnclosingList(state.selection.$from, ["task_list"]);
  if (!anc) return false;
  if (dispatch) {
    dispatch(
      state.tr.setNodeMarkup(anc.itemPos, undefined, {
        ...anc.item.attrs,
        checked: !anc.item.attrs.checked,
      }),
    );
  }
  return true;
};

export const outdentListItem: Command = (state, dispatch) => {
  const anc = findEnclosingList(state.selection.$from);
  if (!anc) return false;
  if (!dispatch) return true;

  // Check if this list is nested inside an outer list item
  const $listPos = state.doc.resolve(anc.listPos);
  const outer = findEnclosingList($listPos);
  if (!outer) {
    dispatch(unwrapListItem(state, anc).scrollIntoView());
    return true;
  }

  // Lift item out of inner list into outer list right after outer.item
  const cursorRel = Math.max(0, state.selection.$from.pos - anc.itemPos);
  const tr = state.tr;
  const { list, itemIndex, itemPos, item } = anc;
  const innerAfter: PmNode[] = [];
  for (let idx = itemIndex + 1; idx < list.childCount; idx++) {
    innerAfter.push(list.child(idx));
  }
  const outerCompatible =
    (outer.list.type.name === "task_list" &&
      item.type.name === "task_item") ||
    (outer.list.type.name !== "task_list" &&
      item.type.name === "list_item");
  const movedChildren: PmNode[] = [];
  item.forEach((c) => movedChildren.push(c));
  if (innerAfter.length > 0) {
    movedChildren.push(list.copy(Fragment.from(innerAfter)));
  }
  const movedItem = outerCompatible
    ? item.copy(Fragment.from(movedChildren))
    : makeListItem(
        outer.list.type.name as "task_list" | "bullet_list" | "ordered_list",
        movedChildren,
        Boolean(item.attrs.checked),
      );

  // Remove item and trailing inner siblings from inner list (or remove entire inner list if itemIndex === 0)
  const removeFrom = itemIndex === 0 ? anc.listPos : itemPos;
  const removeTo = anc.listPos + list.nodeSize;
  tr.delete(removeFrom, removeTo);
  const outerAfterEnd = tr.mapping.map(outer.itemPos + outer.item.nodeSize);
  tr.insert(outerAfterEnd, movedItem);
  const targetCursor = Math.min(
    tr.doc.content.size,
    outerAfterEnd + cursorRel,
  );
  tr.setSelection(TextSelection.near(tr.doc.resolve(targetCursor)));
  dispatch(tr.scrollIntoView());
  return true;
};

export const indentListItem: Command = (state, dispatch) => {
  const anc = findEnclosingList(state.selection.$from);
  if (!anc) return false;
  if (anc.itemIndex === 0) return true; // Consume Tab inside first item without breaking focus
  if (!dispatch) return true;

  const cursorRel = Math.max(0, state.selection.$from.pos - anc.itemPos);
  const prevSibling = anc.list.child(anc.itemIndex - 1);
  const prevPos = anc.itemPos - prevSibling.nodeSize;
  const listKind = anc.list.type.name as
    | "task_list"
    | "bullet_list"
    | "ordered_list";
  const lastOfPrev = prevSibling.lastChild;
  const tr = state.tr;

  tr.delete(anc.itemPos, anc.itemPos + anc.item.nodeSize);
  if (lastOfPrev && lastOfPrev.type.name === listKind) {
    const appendPos = prevPos + prevSibling.nodeSize - 2;
    tr.insert(appendPos, anc.item);
    tr.setSelection(
      TextSelection.near(tr.doc.resolve(appendPos + cursorRel)),
    );
  } else {
    const newList = makeListNode(listKind, [anc.item]);
    const insertPos = prevPos + prevSibling.nodeSize - 1;
    tr.insert(insertPos, newList);
    tr.setSelection(
      TextSelection.near(tr.doc.resolve(insertPos + 1 + cursorRel)),
    );
  }
  dispatch(tr.scrollIntoView());
  return true;
};

function handleCodeOrHrOnEnter(
  state: EditorState,
  dispatch?: (tr: Transaction) => void,
): boolean {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type.name !== "paragraph") return false;
  const text = $from.parent.textContent;
  const fence = /^```([a-zA-Z0-9_+#.-]*)$/.exec(text);
  if (fence && $from.parentOffset === text.length) {
    if (!dispatch) return true;
    const from = $from.before();
    const to = $from.after();
    const codeNode = markdownSchema.nodes.code_block.create({
      language: fence[1] || "",
    });
    const tr = state.tr.replaceWith(from, to, codeNode);
    tr.setSelection(TextSelection.near(tr.doc.resolve(from + 1)));
    dispatch(tr.scrollIntoView());
    return true;
  }
  if (HR_RE.test(text) && $from.parentOffset === text.length) {
    if (!dispatch) return true;
    const from = $from.before();
    const to = $from.after();
    const hr = markdownSchema.nodes.horizontal_rule.create();
    const para = markdownSchema.nodes.paragraph.create();
    const tr = state.tr.replaceWith(from, to, Fragment.from([hr, para]));
    tr.setSelection(TextSelection.near(tr.doc.resolve(from + hr.nodeSize + 1)));
    dispatch(tr.scrollIntoView());
    return true;
  }
  return false;
}

export const handleListEnter: Command = (state, dispatch) => {
  if (handleCodeOrHrOnEnter(state, dispatch)) return true;

  const { $from, empty } = state.selection;
  const anc = findEnclosingList($from);
  if (!anc) return false;
  if ($from.depth !== anc.itemDepth + 1 || $from.index(anc.itemDepth) !== 0) {
    return false;
  }

  const para = $from.parent;
  if (para.type.name !== "paragraph") return false;

  // Empty item -> outdent / exit list
  if (empty && anc.item.childCount === 1 && para.content.size === 0) {
    return outdentListItem(state, dispatch);
  }

  if (!dispatch) return true;
  const tr = state.tr;
  const cursorAbs = $from.pos;
  const paraEnd = $from.end();
  const afterContent = tr.doc.slice(cursorAbs, paraEnd).content;

  // Delete trailing content of first item if splitting mid-line (or selected range)
  const deleteFrom = state.selection.from;
  if (deleteFrom < paraEnd) {
    tr.delete(deleteFrom, paraEnd);
  } else if (!empty) {
    tr.deleteSelection();
  }

  // If item had nested blocks below its first paragraph, move them to the new item
  const trailingBlocks: PmNode[] = [];
  for (let c = 1; c < anc.item.childCount; c++) {
    trailingBlocks.push(anc.item.child(c));
  }
  if (trailingBlocks.length > 0) {
    const mappedTrailingStart = tr.mapping.map(
      anc.itemPos + 1 + para.nodeSize,
    );
    const mappedItemEnd = tr.mapping.map(anc.itemPos + anc.item.nodeSize - 1);
    tr.delete(mappedTrailingStart, mappedItemEnd);
  }

  const newPara = markdownSchema.nodes.paragraph.create(null, afterContent);
  const newItemChildren = [newPara, ...trailingBlocks];
  const newItem =
    anc.item.type.name === "task_item"
      ? markdownSchema.nodes.task_item.create(
          { checked: false },
          newItemChildren,
        )
      : markdownSchema.nodes.list_item.create(null, newItemChildren);

  const insertPos = tr.mapping.map(anc.itemPos + anc.item.nodeSize);
  tr.insert(insertPos, newItem);
  tr.setSelection(TextSelection.near(tr.doc.resolve(insertPos + 2)));
  dispatch(tr.scrollIntoView());
  return true;
};

export const handleEditorEnter: Command = (state, dispatch) => {
  if (handleListEnter(state, dispatch)) return true;

  const { $from, empty } = state.selection;
  // Code block: newline inside code
  if ($from.parent.type.name === "code_block") {
    if (!dispatch) return true;
    const tr = empty
      ? state.tr.insertText("\n", $from.pos)
      : state.tr.insertText("\n", state.selection.from, state.selection.to);
    dispatch(tr.scrollIntoView());
    return true;
  }

  // Blockquote empty paragraph exits blockquote
  if (
    empty &&
    $from.depth >= 2 &&
    $from.node($from.depth - 1).type.name === "blockquote" &&
    $from.parent.type.name === "paragraph" &&
    $from.parent.content.size === 0 &&
    $from.index($from.depth - 1) === $from.node($from.depth - 1).childCount - 1
  ) {
    if (!dispatch) return true;
    const bqDepth = $from.depth - 1;
    const bqPos = $from.before(bqDepth);
    const bqNode = $from.node(bqDepth);
    const paraPos = $from.before($from.depth);
    const paraSize = $from.parent.nodeSize;
    const tr = state.tr;
    if (bqNode.childCount === 1) {
      tr.replaceWith(
        bqPos,
        bqPos + bqNode.nodeSize,
        markdownSchema.nodes.paragraph.create(),
      );
      tr.setSelection(TextSelection.near(tr.doc.resolve(bqPos + 1)));
    } else {
      tr.delete(paraPos, paraPos + paraSize);
      const afterBq = tr.mapping.map(bqPos + bqNode.nodeSize);
      tr.insert(afterBq, markdownSchema.nodes.paragraph.create());
      tr.setSelection(TextSelection.near(tr.doc.resolve(afterBq + 1)));
    }
    dispatch(tr.scrollIntoView());
    return true;
  }

  // Heading at end splits into plain paragraph (not another heading)
  if ($from.parent.type.name === "heading") {
    if (!dispatch) return true;
    const tr = state.tr;
    if (!empty) tr.deleteSelection();
    const $mapped = tr.selection.$from;
    const afterEnd = $mapped.end();
    const restContent = tr.doc.slice($mapped.pos, afterEnd).content;
    if ($mapped.pos < afterEnd) {
      tr.delete($mapped.pos, afterEnd);
    }
    const insertPos = tr.mapping.map($mapped.after());
    const newPara = markdownSchema.nodes.paragraph.create(null, restContent);
    tr.insert(insertPos, newPara);
    tr.setSelection(TextSelection.near(tr.doc.resolve(insertPos + 1)));
    dispatch(tr.scrollIntoView());
    return true;
  }

  // Generic split block into paragraph
  if ($from.parent.type.name === "paragraph" || $from.parent.type.name.startsWith("table_")) {
    if (!dispatch) return true;
    const tr = state.tr;
    if (!empty) tr.deleteSelection();
    if ($from.parent.type.name.startsWith("table_")) {
      tr.replaceSelectionWith(markdownSchema.nodes.hard_break.create());
    } else {
      tr.split(tr.selection.from);
    }
    dispatch(tr.scrollIntoView());
    return true;
  }

  return false;
};

function joinParagraphBackward(
  state: EditorState,
  dispatch?: (tr: Transaction) => void,
): boolean {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0) return false;
  if ($from.parent.type.name !== "paragraph") return false;

  const paraDepth = $from.depth;
  const containerDepth = paraDepth - 1;
  const paraIndex = $from.index(containerDepth);
  if (paraIndex === 0) return false;

  const container = $from.node(containerDepth);
  const paraPos = $from.before(paraDepth);
  const paraNode = $from.parent;
  const prevSibling = container.child(paraIndex - 1);
  const prevPos = paraPos - prevSibling.nodeSize;

  if (prevSibling.type.name === "horizontal_rule") {
    if (!dispatch) return true;
    const tr = state.tr.delete(prevPos, paraPos);
    tr.setSelection(TextSelection.near(tr.doc.resolve(prevPos + 1)));
    dispatch(tr.scrollIntoView());
    return true;
  }

  let curNode = prevSibling;
  let curEndPos = paraPos;
  while (!curNode.isTextblock && curNode.lastChild) {
    curNode = curNode.lastChild;
    curEndPos -= 1;
  }

  if (curNode.type.name === "horizontal_rule") {
    if (!dispatch) return true;
    const hrStart = curEndPos - curNode.nodeSize;
    const tr = state.tr.delete(hrStart, curEndPos);
    dispatch(tr.scrollIntoView());
    return true;
  }

  if (!curNode.isTextblock) return false;
  if (!dispatch) return true;

  const joinPos = curEndPos - 1;
  const tr = state.tr.delete(paraPos, paraPos + paraNode.nodeSize);
  if (curNode.type.name === "code_block") {
    if (paraNode.textContent) {
      tr.insertText(paraNode.textContent, joinPos);
    }
  } else if (paraNode.content.size > 0) {
    tr.insert(joinPos, paraNode.content);
  }
  const safePos = Math.min(Math.max(1, joinPos), tr.doc.content.size);
  tr.setSelection(TextSelection.create(tr.doc, safePos));
  dispatch(tr.scrollIntoView());
  return true;
}

export const handleEditorBackspace: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty) {
    if (!dispatch) return true;
    dispatch(state.tr.deleteSelection().scrollIntoView());
    return true;
  }

  if ($from.parentOffset > 0) {
    if ($from.nodeBefore?.type.name === "hard_break") {
      if (!dispatch) return true;
      dispatch(state.tr.delete($from.pos - 1, $from.pos).scrollIntoView());
      return true;
    }
    return false;
  }

  // At start of list/task item's first paragraph
  const anc = findEnclosingList($from);
  if (anc && $from.depth === anc.itemDepth + 1 && $from.index(anc.itemDepth) === 0) {
    return outdentListItem(state, dispatch);
  }

  // At start of heading -> revert to paragraph
  if ($from.parent.type.name === "heading") {
    if (!dispatch) return true;
    const pos = $from.before();
    const tr = state.tr.setNodeMarkup(pos, markdownSchema.nodes.paragraph);
    dispatch(tr.scrollIntoView());
    return true;
  }

  // At start of empty code_block -> revert to paragraph
  if ($from.parent.type.name === "code_block" && $from.parent.content.size === 0) {
    if (!dispatch) return true;
    const pos = $from.before();
    const tr = state.tr.setNodeMarkup(pos, markdownSchema.nodes.paragraph);
    dispatch(tr.scrollIntoView());
    return true;
  }

  // At start of first paragraph inside blockquote -> unwrap from blockquote
  if (
    $from.depth >= 2 &&
    $from.node($from.depth - 1).type.name === "blockquote" &&
    $from.index($from.depth - 1) === 0
  ) {
    if (!dispatch) return true;
    const bqDepth = $from.depth - 1;
    const bqPos = $from.before(bqDepth);
    const bq = $from.node(bqDepth);
    const first = bq.firstChild!;
    const tr = state.tr;
    if (bq.childCount === 1) {
      tr.replaceWith(bqPos, bqPos + bq.nodeSize, first);
      tr.setSelection(TextSelection.near(tr.doc.resolve(bqPos + 1)));
    } else {
      tr.delete(bqPos + 1, bqPos + 1 + first.nodeSize);
      tr.insert(bqPos, first);
      tr.setSelection(TextSelection.near(tr.doc.resolve(bqPos + 1)));
    }
    dispatch(tr.scrollIntoView());
    return true;
  }

  return joinParagraphBackward(state, dispatch);
};

function handleTableTab(dir: 1 | -1): Command {
  return (state, dispatch) => {
    const { $from } = state.selection;
    let tableDepth = -1;
    let rowDepth = -1;
    let cellDepth = -1;
    for (let d = $from.depth; d >= 1; d--) {
      const name = $from.node(d).type.name;
      if (cellDepth === -1 && (name === "table_cell" || name === "table_header")) {
        cellDepth = d;
      } else if (rowDepth === -1 && name === "table_row") {
        rowDepth = d;
      } else if (tableDepth === -1 && name === "table") {
        tableDepth = d;
        break;
      }
    }
    if (tableDepth === -1 || rowDepth === -1 || cellDepth === -1) return false;
    if (!dispatch) return true;

    const table = $from.node(tableDepth);
    const tablePos = $from.before(tableDepth);
    const rowIndex = $from.index(tableDepth);
    const colIndex = $from.index(rowDepth);
    const row = table.child(rowIndex);

    const targets: Array<{ r: number; c: number; pos: number }> = [];
    let pos = tablePos + 1;
    for (let r = 0; r < table.childCount; r++) {
      const trNode = table.child(r);
      let cellPos = pos + 1;
      for (let c = 0; c < trNode.childCount; c++) {
        targets.push({ r, c, pos: cellPos + 1 });
        cellPos += trNode.child(c).nodeSize;
      }
      pos += trNode.nodeSize;
    }

    const curIdx = targets.findIndex((t) => t.r === rowIndex && t.c === colIndex);
    if (curIdx === -1) return false;
    const nextIdx = curIdx + dir;
    if (nextIdx >= 0 && nextIdx < targets.length) {
      const target = targets[nextIdx];
      dispatch(
        state.tr
          .setSelection(TextSelection.near(state.doc.resolve(target.pos)))
          .scrollIntoView(),
      );
      return true;
    }
    if (dir === 1) {
      // Append new row when Tab at last cell
      const newCells: PmNode[] = [];
      for (let c = 0; c < row.childCount; c++) {
        newCells.push(
          markdownSchema.nodes.table_cell.create({
            align: row.child(c).attrs.align || null,
          }),
        );
      }
      const newRow = markdownSchema.nodes.table_row.create(null, newCells);
      const insertPos = tablePos + table.nodeSize - 1;
      const tr = state.tr.insert(insertPos, newRow);
      tr.setSelection(TextSelection.near(tr.doc.resolve(insertPos + 2)));
      dispatch(tr.scrollIntoView());
      return true;
    }
    return true;
  };
}

export function handleMarkdownTextInput(
  view: EditorView,
  from: number,
  to: number,
  text: string,
): boolean {
  if (view.composing) return false;
  const { state } = view;
  const $from = state.doc.resolve(from);
  const parent = $from.parent;

  if (parent.type.name === "code_block") return false;

  // Prefix inside current parent up to cursor + typed text
  const blockStart = $from.start();
  const prefixBeforeCursor = parent.textBetween(
    0,
    from - blockStart,
    undefined,
    "\ufffc",
  );
  const combinedPrefix = prefixBeforeCursor + text;

  // Trigger block rules when typed text ends with a space
  if (text.endsWith(" ")) {
    const anc = findEnclosingList($from);
    if (
      anc &&
      anc.list.type.name === "bullet_list" &&
      $from.depth === anc.itemDepth + 1 &&
      $from.index(anc.itemDepth) === 0
    ) {
      const bareBracket = /^\[([ xX]?)\][ \t]+$/.exec(combinedPrefix);
      if (bareBracket) {
        const checked = bareBracket[1].toLowerCase() === "x";
        const restAfterCursor = parent.content.cut(
          to - blockStart,
          parent.content.size,
        );
        const firstPara = markdownSchema.nodes.paragraph.create(
          null,
          restAfterCursor,
        );
        const children: PmNode[] = [firstPara];
        for (let c = 1; c < anc.item.childCount; c++) {
          children.push(anc.item.child(c));
        }
        const taskItem = markdownSchema.nodes.task_item.create(
          { checked },
          children,
        );
        const taskList = markdownSchema.nodes.task_list.create(null, [
          taskItem,
        ]);
        const tr =
          anc.list.childCount === 1
            ? state.tr.replaceWith(
                anc.listPos,
                anc.listPos + anc.list.nodeSize,
                taskList,
              )
            : replaceListItemAt(state.tr, anc, [taskList], 3);
        if (anc.list.childCount === 1) {
          tr.setSelection(
            TextSelection.near(tr.doc.resolve(anc.listPos + 3)),
          );
        }
        view.dispatch(tr.scrollIntoView());
        return true;
      }
    }

    if (parent.type.name === "paragraph" && !anc) {
      const restContent = parent.content.cut(
        to - blockStart,
        parent.content.size,
      );
      const paraFrom = $from.before();
      const paraTo = $from.after();

      // Task list item: "- [ ] " or "- [x] " or "[ ] " or "[x] "
      const taskMatch =
        /^(?:[-*+][ \t]+\[([ xX]?)\]|\[([ xX])\])[ \t]+$/.exec(
          combinedPrefix,
        );
      if (taskMatch) {
        const markChar = taskMatch[1] ?? taskMatch[2] ?? " ";
        const checked = markChar.toLowerCase() === "x";
        const item = markdownSchema.nodes.task_item.create(
          { checked },
          markdownSchema.nodes.paragraph.create(null, restContent),
        );
        const listNode = markdownSchema.nodes.task_list.create(null, [item]);
        const tr = state.tr.replaceWith(paraFrom, paraTo, listNode);
        tr.setSelection(TextSelection.near(tr.doc.resolve(paraFrom + 3)));
        view.dispatch(tr.scrollIntoView());
        return true;
      }

      // Heading: "# " .. "###### "
      const headingMatch = /^(#{1,6}) $/.exec(combinedPrefix);
      if (headingMatch) {
        const headingNode = markdownSchema.nodes.heading.create(
          { level: headingMatch[1].length },
          restContent,
        );
        const tr = state.tr.replaceWith(paraFrom, paraTo, headingNode);
        tr.setSelection(TextSelection.near(tr.doc.resolve(paraFrom + 1)));
        view.dispatch(tr.scrollIntoView());
        return true;
      }

      // Bullet list: "- " / "* " / "+ "
      const bulletMatch = /^[-*+] $/.exec(combinedPrefix);
      if (bulletMatch) {
        const item = markdownSchema.nodes.list_item.create(
          null,
          markdownSchema.nodes.paragraph.create(null, restContent),
        );
        const listNode = markdownSchema.nodes.bullet_list.create(null, [item]);
        const tr = state.tr.replaceWith(paraFrom, paraTo, listNode);
        tr.setSelection(TextSelection.near(tr.doc.resolve(paraFrom + 3)));
        view.dispatch(tr.scrollIntoView());
        return true;
      }

      // Ordered list: "1. " / "1) "
      const orderedMatch = /^(\d{1,9})[.)] $/.exec(combinedPrefix);
      if (orderedMatch) {
        const start = Number.parseInt(orderedMatch[1], 10) || 1;
        const item = markdownSchema.nodes.list_item.create(
          null,
          markdownSchema.nodes.paragraph.create(null, restContent),
        );
        const listNode = markdownSchema.nodes.ordered_list.create(
          { start },
          [item],
        );
        const tr = state.tr.replaceWith(paraFrom, paraTo, listNode);
        tr.setSelection(TextSelection.near(tr.doc.resolve(paraFrom + 3)));
        view.dispatch(tr.scrollIntoView());
        return true;
      }

      // Blockquote: "> "
      if (combinedPrefix === "> ") {
        const quote = markdownSchema.nodes.blockquote.create(
          null,
          markdownSchema.nodes.paragraph.create(null, restContent),
        );
        const tr = state.tr.replaceWith(paraFrom, paraTo, quote);
        tr.setSelection(TextSelection.near(tr.doc.resolve(paraFrom + 2)));
        view.dispatch(tr.scrollIntoView());
        return true;
      }
    }
  }

  // Inline markdown shortcuts
  if (from === to && !prefixBeforeCursor.includes("\ufffc")) {
    if (text === "*") {
      // Bold **text**
      const boldMatch = /\*\*([^\s*][^*]*)\*\*$/.exec(combinedPrefix);
      if (boldMatch) {
        const inner = boldMatch[1];
        const matchStart = from - (boldMatch[0].length - 1);
        const tr = state.tr
          .delete(matchStart, from)
          .insertText(inner, matchStart)
          .addMark(
            matchStart,
            matchStart + inner.length,
            markdownSchema.marks.strong.create(),
          )
          .removeStoredMark(markdownSchema.marks.strong);
        view.dispatch(tr);
        return true;
      }
      // Italic *text* (avoid triggering inside closing **bold**)
      const emMatch =
        !/\*\*[^\s*][^*]*\*$/.test(combinedPrefix) &&
        /(?:^|[^*])\*([^\s*][^*]*)\*$/.exec(combinedPrefix);
      if (emMatch) {
        const inner = emMatch[1];
        const markerLen = inner.length + 2;
        const matchStart = from - (markerLen - 1);
        const tr = state.tr
          .delete(matchStart, from)
          .insertText(inner, matchStart)
          .addMark(
            matchStart,
            matchStart + inner.length,
            markdownSchema.marks.em.create(),
          )
          .removeStoredMark(markdownSchema.marks.em);
        view.dispatch(tr);
        return true;
      }
    }

    if (text === "~") {
      const strikeMatch = /~~([^\s~][^~]*)~~$/.exec(combinedPrefix);
      if (strikeMatch) {
        const inner = strikeMatch[1];
        const matchStart = from - (strikeMatch[0].length - 1);
        const tr = state.tr
          .delete(matchStart, from)
          .insertText(inner, matchStart)
          .addMark(
            matchStart,
            matchStart + inner.length,
            markdownSchema.marks.strike.create(),
          )
          .removeStoredMark(markdownSchema.marks.strike);
        view.dispatch(tr);
        return true;
      }
    }

    if (text === "`") {
      const codeMatch = /(?:^|[^`])`([^`]+)`$/.exec(combinedPrefix);
      if (codeMatch && !prefixBeforeCursor.endsWith("``")) {
        const inner = codeMatch[1];
        const matchStart = from - (inner.length + 1);
        const tr = state.tr
          .delete(matchStart, from)
          .insertText(inner, matchStart)
          .addMark(
            matchStart,
            matchStart + inner.length,
            markdownSchema.marks.code.create(),
          )
          .removeStoredMark(markdownSchema.marks.code);
        view.dispatch(tr);
        return true;
      }
    }

    if (text === ")") {
      const linkMatch = /\[([^\]]+)\]\(([^)\s]+)\)$/.exec(combinedPrefix);
      if (linkMatch) {
        const label = linkMatch[1];
        const safeHref = sanitizeMarkdownUrl(linkMatch[2]);
        if (safeHref) {
          const matchStart = from - (linkMatch[0].length - 1);
          const linkMark = markdownSchema.marks.link.create({ href: safeHref });
          const tr = state.tr
            .delete(matchStart, from)
            .insertText(label, matchStart)
            .addMark(matchStart, matchStart + label.length, linkMark)
            .removeStoredMark(markdownSchema.marks.link);
          view.dispatch(tr);
          return true;
        }
      }
    }
  }

  return false;
}

function shouldParsePastedTextAsMarkdown(text: string): boolean {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (
    lines.some(
      (line) =>
        TASK_LIST_LINE_RE.test(line) ||
        ATX_HEADING_RE.test(line) ||
        FENCE_OPEN_RE.test(line) ||
        BULLET_LIST_LINE_RE.test(line) ||
        ORDERED_LIST_LINE_RE.test(line) ||
        BQ_RE.test(line) ||
        HR_RE.test(line),
    )
  ) {
    return true;
  }
  return /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\)|~~[^~\n]+~~)/.test(
    text,
  );
}

export function createMarkdownEditorState(
  markdown: string,
  extraBindings: Record<string, Command> = {},
): EditorState {
  const doc = parseMarkdownToDoc(markdown);
  const { marks } = markdownSchema;
  return EditorState.create({
    doc,
    schema: markdownSchema,
    plugins: [
      history(),
      keymap({
        ...extraBindings,
        "Mod-z": undo,
        "Mod-Shift-z": redo,
        "Mod-y": redo,
        "Mod-b": toggleMarkCommand(marks.strong),
        "Mod-i": toggleMarkCommand(marks.em),
        "Mod-e": toggleMarkCommand(marks.code),
        "Mod-Shift-x": toggleMarkCommand(marks.strike),
        "Shift-Enter": (state, dispatch) => {
          const { $from } = state.selection;
          if ($from.parent.type.name === "code_block") {
            return handleEditorEnter(state, dispatch);
          }
          if (dispatch) {
            dispatch(
              state.tr
                .replaceSelectionWith(markdownSchema.nodes.hard_break.create())
                .scrollIntoView(),
            );
          }
          return true;
        },
        Enter: handleEditorEnter,
        Backspace: handleEditorBackspace,
        Tab: (state, dispatch) => {
          if (handleTableTab(1)(state, dispatch)) return true;
          if (indentListItem(state, dispatch)) return true;
          if (state.selection.$from.parent.type.name === "code_block") {
            if (dispatch) {
              dispatch(state.tr.insertText("  ").scrollIntoView());
            }
            return true;
          }
          return true;
        },
        "Shift-Tab": (state, dispatch) => {
          if (handleTableTab(-1)(state, dispatch)) return true;
          if (outdentListItem(state, dispatch)) return true;
          return true;
        },
      }),
    ],
  });
}

export function createMarkdownClipboardProps(): {
  handlePaste: (view: EditorView, event: ClipboardEvent) => boolean;
} {
  return {
    handlePaste(view, event) {
      const clipboard = event.clipboardData;
      if (!clipboard) return false;
      const html = clipboard.getData("text/html");
      const text = clipboard.getData("text/plain");
      if (!text) return false;
      if (view.state.selection.$from.parent.type.name === "code_block") {
        event.preventDefault();
        event.stopPropagation();
        view.dispatch(view.state.tr.insertText(text).scrollIntoView());
        return true;
      }
      // Prefer parsing plain text when there's no HTML or when plain text looks like Markdown source
      if (!html || shouldParsePastedTextAsMarkdown(text)) {
        if (!shouldParsePastedTextAsMarkdown(text)) return false;
        event.preventDefault();
        event.stopPropagation();
        const doc = parseMarkdownToDoc(text);
        const slice =
          doc.childCount === 1 && doc.firstChild?.type.name === "paragraph"
            ? new Slice(doc.firstChild.content, 0, 0)
            : new Slice(doc.content, 1, 1);
        view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
        return true;
      }
      return false;
    },
  };
}

export function parseDomToMarkdownDoc(dom: HTMLElement): PmNode {
  return PmDOMParser.fromSchema(markdownSchema).parse(dom);
}
