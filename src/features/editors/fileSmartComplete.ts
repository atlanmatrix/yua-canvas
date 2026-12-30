export type CompletionKind =
  | "key"
  | "value"
  | "snippet"
  | "heading"
  | "language"
  | "tag"
  | "attr"
  | "property"
  | "keyword"
  | "identifier"
  | "anchor"
  | "callout";

export type CompletionItem = {
  label: string;
  insertText: string;
  detail?: string;
  kind: CompletionKind;
  cursorOffset?: number;
  replaceStart: number;
  replaceEnd: number;
  triggerNext?: boolean;
};

export type EditResult = {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  triggerCompletion?: boolean;
};

export type JsonDiagnostic =
  | { valid: true }
  | { valid: false; message: string; line: number; column: number };

const FENCE_LANGUAGES = [
  { label: "typescript", detail: "TypeScript" },
  { label: "javascript", detail: "JavaScript" },
  { label: "json", detail: "JSON" },
  { label: "python", detail: "Python" },
  { label: "bash", detail: "Shell / Bash" },
  { label: "html", detail: "HTML" },
  { label: "css", detail: "CSS" },
  { label: "sql", detail: "SQL" },
  { label: "yaml", detail: "YAML" },
  { label: "mermaid", detail: "Mermaid 图表" },
  { label: "go", detail: "Go" },
  { label: "rust", detail: "Rust" },
  { label: "java", detail: "Java" },
  { label: "c", detail: "C" },
  { label: "cpp", detail: "C++" },
  { label: "tsx", detail: "TSX" },
  { label: "jsx", detail: "JSX" },
  { label: "diff", detail: "Diff" },
  { label: "markdown", detail: "Markdown" },
  { label: "plaintext", detail: "纯文本" },
];

const CALLOUT_TYPES = [
  { name: "NOTE", detail: "提示说明" },
  { name: "TIP", detail: "实用技巧" },
  { name: "IMPORTANT", detail: "重要信息" },
  { name: "WARNING", detail: "注意警告" },
  { name: "CAUTION", detail: "危险警示" },
];

const COMMON_JSON_KEYS: { key: string; template: string; cursorShift: number; detail: string }[] = [
  { key: "name", template: '""', cursorShift: 1, detail: "名称" },
  { key: "id", template: '""', cursorShift: 1, detail: "唯一标识" },
  { key: "title", template: '""', cursorShift: 1, detail: "标题" },
  { key: "type", template: '""', cursorShift: 1, detail: "类型" },
  { key: "description", template: '""', cursorShift: 1, detail: "描述" },
  { key: "version", template: '"1.0.0"', cursorShift: 7, detail: "版本号" },
  { key: "enabled", template: "true", cursorShift: 4, detail: "启用开关" },
  { key: "status", template: '""', cursorShift: 1, detail: "状态" },
  { key: "data", template: "{}", cursorShift: 1, detail: "数据对象" },
  { key: "items", template: "[]", cursorShift: 1, detail: "列表数组" },
  { key: "tags", template: "[]", cursorShift: 1, detail: "标签列表" },
  { key: "config", template: "{}", cursorShift: 1, detail: "配置项" },
  { key: "url", template: '"https://"', cursorShift: 9, detail: "链接地址" },
  { key: "createdAt", template: '""', cursorShift: 1, detail: "创建时间" },
  { key: "updatedAt", template: '""', cursorShift: 1, detail: "更新时间" },
  { key: "metadata", template: "{}", cursorShift: 1, detail: "元数据" },
];

const YAML_KEYS = [
  "name",
  "version",
  "description",
  "services",
  "image",
  "ports",
  "environment",
  "volumes",
  "steps",
  "jobs",
  "on",
  "runs-on",
  "uses",
  "with",
  "run",
  "env",
];

const HTML_VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
  "path",
  "circle",
  "rect",
  "line",
]);

const HTML_TAGS: { tag: string; detail: string; snippet?: string; cursor?: number }[] = [
  { tag: "div", detail: "块级容器" },
  { tag: "span", detail: "行内容器" },
  { tag: "p", detail: "段落" },
  { tag: "a", detail: "超链接", snippet: '<a href=""></a>', cursor: 9 },
  { tag: "button", detail: "按钮", snippet: '<button type="button"></button>', cursor: 22 },
  { tag: "section", detail: "分区" },
  { tag: "header", detail: "页眉 / 头部" },
  { tag: "main", detail: "主体内容" },
  { tag: "footer", detail: "页脚" },
  { tag: "ul", detail: "无序列表" },
  { tag: "ol", detail: "有序列表" },
  { tag: "li", detail: "列表项" },
  { tag: "h1", detail: "一级标题" },
  { tag: "h2", detail: "二级标题" },
  { tag: "h3", detail: "三级标题" },
  { tag: "img", detail: "图片", snippet: '<img src="" alt="" />', cursor: 10 },
  { tag: "input", detail: "输入框", snippet: '<input type="text" />', cursor: 18 },
  { tag: "label", detail: "标签" },
  { tag: "form", detail: "表单" },
  { tag: "textarea", detail: "多行文本" },
  { tag: "select", detail: "下拉选择" },
  { tag: "option", detail: "选项" },
  { tag: "table", detail: "表格" },
  { tag: "tr", detail: "表格行" },
  { tag: "th", detail: "表头单元格" },
  { tag: "td", detail: "表格单元格" },
  { tag: "svg", detail: "矢量图" },
  { tag: "path", detail: "SVG 路径", snippet: '<path d="" />', cursor: 9 },
  { tag: "script", detail: "脚本" },
  { tag: "style", detail: "样式" },
];

const HTML_ATTRS = [
  "class",
  "id",
  "href",
  "src",
  "alt",
  "type",
  "name",
  "value",
  "style",
  "aria-label",
  "role",
  "placeholder",
  "data-testid",
  "viewBox",
  "fill",
  "stroke",
  "width",
  "height",
];

const CSS_PROPERTIES: { prop: string; detail: string }[] = [
  { prop: "display", detail: "布局显示模式" },
  { prop: "position", detail: "定位方式" },
  { prop: "flex-direction", detail: "弹性主轴方向" },
  { prop: "justify-content", detail: "主轴对齐" },
  { prop: "align-items", detail: "交叉轴对齐" },
  { prop: "gap", detail: "间距" },
  { prop: "padding", detail: "内边距" },
  { prop: "margin", detail: "外边距" },
  { prop: "width", detail: "宽度" },
  { prop: "height", detail: "高度" },
  { prop: "min-width", detail: "最小宽度" },
  { prop: "max-width", detail: "最大宽度" },
  { prop: "background", detail: "背景" },
  { prop: "color", detail: "文字颜色" },
  { prop: "border", detail: "边框" },
  { prop: "border-radius", detail: "圆角" },
  { prop: "font-size", detail: "字号" },
  { prop: "font-weight", detail: "字重" },
  { prop: "line-height", detail: "行高" },
  { prop: "overflow", detail: "溢出处理" },
  { prop: "z-index", detail: "层叠顺序" },
  { prop: "opacity", detail: "透明度" },
  { prop: "transition", detail: "过渡动画" },
  { prop: "transform", detail: "变换" },
  { prop: "box-shadow", detail: "阴影" },
  { prop: "cursor", detail: "鼠标指针" },
];

const CSS_VALUES: Record<string, string[]> = {
  display: ["flex", "grid", "block", "inline-flex", "inline-block", "none", "contents"],
  position: ["relative", "absolute", "fixed", "sticky", "static"],
  "flex-direction": ["row", "column", "row-reverse", "column-reverse"],
  "justify-content": ["center", "space-between", "flex-start", "flex-end", "space-around"],
  "align-items": ["center", "stretch", "flex-start", "flex-end", "baseline"],
  overflow: ["hidden", "auto", "scroll", "visible", "clip"],
  "overflow-x": ["hidden", "auto", "scroll", "visible"],
  "overflow-y": ["hidden", "auto", "scroll", "visible"],
  "text-align": ["left", "center", "right", "justify"],
  cursor: ["pointer", "default", "text", "grab", "not-allowed"],
  "font-weight": ["400", "500", "600", "700"],
  "box-sizing": ["border-box", "content-box"],
};

function todayIsoDate(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function lineStartAt(text: string, pos: number): number {
  const idx = text.lastIndexOf("\n", pos - 1);
  return idx === -1 ? 0 : idx + 1;
}

function lineEndAt(text: string, pos: number): number {
  const idx = text.indexOf("\n", pos);
  return idx === -1 ? text.length : idx;
}

function leadingSpaces(line: string): string {
  return line.match(/^[\t ]*/)?.[0] || "";
}

function isInsideMarkdownCodeFence(text: string, cursor: number): boolean {
  const before = text.slice(0, lineStartAt(text, cursor));
  let openFence: string | null = null;
  for (const line of before.split("\n")) {
    const m = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!m) continue;
    const marker = m[1];
    if (!openFence) {
      openFence = marker[0];
    } else if (marker[0] === openFence && m[2].trim() === "") {
      openFence = null;
    }
  }
  return openFence !== null;
}

function slugifyHeading(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "");
}

function extractIdentifiers(text: string, minLen = 2, exclude?: string): string[] {
  const seen = new Set<string>();
  const matches = text.match(/[A-Za-z_$\p{L}][A-Za-z0-9_$\p{L}-]*/gu) || [];
  for (const word of matches) {
    if (word.length >= minLen && word !== exclude && !seen.has(word)) {
      seen.add(word);
      if (seen.size >= 80) break;
    }
  }
  return [...seen];
}

function hasClosingFenceAhead(text: string, cursor: number, fenceChar: string): boolean {
  const rest = text.slice(lineEndAt(text, cursor));
  const lines = rest.split("\n").slice(1, 30);
  for (const line of lines) {
    const m = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!m) continue;
    return m[1][0] === fenceChar && m[2].trim() === "";
  }
  return false;
}

function markdownCompletions(
  text: string,
  cursor: number,
  manual: boolean,
): CompletionItem[] {
  const start = lineStartAt(text, cursor);
  const lineBefore = text.slice(start, cursor);
  const items: CompletionItem[] = [];

  // 1. Code fence language
  const fenceMatch = lineBefore.match(/^(\s*)(`{3,}|~{3,})([A-Za-z0-9_+#.-]*)$/);
  if (fenceMatch) {
    const indent = fenceMatch[1];
    const fence = fenceMatch[2];
    const prefix = fenceMatch[3].toLowerCase();
    const replaceStart = cursor - fenceMatch[3].length;
    const needsClose = !hasClosingFenceAhead(text, cursor, fence[0]);
    const tail = text.slice(cursor, lineEndAt(text, cursor));
    const atLineEnd = tail.trim() === "";
    const emptyBlockAhead =
      !needsClose &&
      atLineEnd &&
      new RegExp(`^\\n${indent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n${indent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${fence[0]}{3,}`).test(
        text.slice(cursor),
      );
    for (const lang of FENCE_LANGUAGES) {
      if (prefix && !lang.label.toLowerCase().startsWith(prefix)) continue;
      const insertText =
        needsClose && atLineEnd
          ? `${lang.label}\n${indent}\n${indent}${fence}`
          : lang.label;
      items.push({
        label: lang.label,
        detail: lang.detail,
        kind: "language",
        insertText,
        cursorOffset:
          (needsClose && atLineEnd) || emptyBlockAhead
            ? lang.label.length + 1 + indent.length
            : lang.label.length,
        replaceStart,
        replaceEnd: cursor,
      });
    }
    return items.slice(0, 12);
  }

  // 2. Callout syntax > [!
  const calloutMatch = lineBefore.match(/^\s*>\s*\[!([A-Za-z]*)$/);
  if (calloutMatch) {
    const prefix = calloutMatch[1].toUpperCase();
    const replaceStart = cursor - calloutMatch[1].length - 2;
    const replaceEnd = text[cursor] === "]" ? cursor + 1 : cursor;
    for (const c of CALLOUT_TYPES) {
      if (prefix && !c.name.startsWith(prefix)) continue;
      items.push({
        label: `[!${c.name}]`,
        detail: c.detail,
        kind: "callout",
        insertText: `[!${c.name}]\n> `,
        replaceStart,
        replaceEnd,
      });
    }
    return items;
  }

  // 3. Heading anchor ](#
  const anchorMatch = lineBefore.match(/\]\(#([^\s)]*)$/);
  if (anchorMatch) {
    const prefix = anchorMatch[1].toLowerCase();
    const replaceStart = cursor - anchorMatch[1].length;
    const replaceEnd = text[cursor] === ")" ? cursor + 1 : cursor;
    const seen = new Set<string>();
    const headingRegex = /^#{1,6}\s+(.+?)\s*#*$/gm;
    let m: RegExpExecArray | null;
    while ((m = headingRegex.exec(text)) !== null) {
      const raw = m[1].trim();
      const slug = slugifyHeading(raw);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      if (prefix && !slug.includes(prefix) && !raw.toLowerCase().includes(prefix)) continue;
      items.push({
        label: `#${slug}`,
        detail: raw,
        kind: "anchor",
        insertText: `${slug})`,
        replaceStart,
        replaceEnd,
      });
    }
    return items.slice(0, 12);
  }

  // 4. Task checkbox after - [
  const taskMatch = lineBefore.match(/^\s*[-*+]\s+\[([ xX]?)$/);
  if (taskMatch) {
    const replaceStart = cursor - taskMatch[1].length - 1;
    const replaceEnd = text[cursor] === "]" ? cursor + 1 : cursor;
    return [
      {
        label: "[ ] 未完成待办",
        detail: "Task item",
        kind: "snippet",
        insertText: "[ ] ",
        replaceStart,
        replaceEnd,
      },
      {
        label: "[x] 已完成待办",
        detail: "Completed task",
        kind: "snippet",
        insertText: "[x] ",
        replaceStart,
        replaceEnd,
      },
    ];
  }

  if (isInsideMarkdownCodeFence(text, cursor)) return [];

  // 5. Slash commands at line start or after whitespace
  const slashMatch = lineBefore.match(/(?:^|\s)\/([A-Za-z0-9_-]*)$/);
  if (slashMatch) {
    const prefix = slashMatch[1].toLowerCase();
    const replaceStart = cursor - slashMatch[1].length - 1;
    const dateStr = todayIsoDate();
    const commands: {
      cmd: string;
      detail: string;
      kind: CompletionKind;
      insertText: string;
      cursorOffset?: number;
      triggerNext?: boolean;
    }[] = [
      { cmd: "/h1", detail: "一级标题", kind: "heading", insertText: "# " },
      { cmd: "/h2", detail: "二级标题", kind: "heading", insertText: "## " },
      { cmd: "/h3", detail: "三级标题", kind: "heading", insertText: "### " },
      { cmd: "/todo", detail: "待办列表", kind: "snippet", insertText: "- [ ] " },
      { cmd: "/list", detail: "无序列表", kind: "snippet", insertText: "- " },
      { cmd: "/ol", detail: "有序列表", kind: "snippet", insertText: "1. " },
      {
        cmd: "/code",
        detail: "代码块",
        kind: "snippet",
        insertText: "```\n\n```",
        cursorOffset: 3,
        triggerNext: true,
      },
      {
        cmd: "/table",
        detail: "Markdown 表格",
        kind: "snippet",
        insertText: "|  |  |\n| --- | --- |\n|  |  |",
        cursorOffset: 2,
      },
      { cmd: "/quote", detail: "引用块", kind: "snippet", insertText: "> " },
      {
        cmd: "/link",
        detail: "超链接",
        kind: "snippet",
        insertText: "[](https://)",
        cursorOffset: 1,
      },
      {
        cmd: "/img",
        detail: "图片",
        kind: "snippet",
        insertText: "![](https://)",
        cursorOffset: 2,
      },
      { cmd: "/hr", detail: "分割线", kind: "snippet", insertText: "---\n" },
      {
        cmd: "/mermaid",
        detail: "Mermaid 流程图",
        kind: "snippet",
        insertText: "```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n```",
        cursorOffset: 24,
      },
      {
        cmd: "/callout",
        detail: "提示框",
        kind: "callout",
        insertText: "> [!NOTE]\n> ",
      },
      { cmd: "/date", detail: `今日日期 (${dateStr})`, kind: "snippet", insertText: dateStr },
    ];
    for (const c of commands) {
      if (prefix && !c.cmd.slice(1).startsWith(prefix)) continue;
      items.push({
        label: c.cmd,
        detail: c.detail,
        kind: c.kind,
        insertText: c.insertText,
        cursorOffset: c.cursorOffset,
        replaceStart,
        replaceEnd: cursor,
        triggerNext: c.triggerNext,
      });
    }
    return items.slice(0, 12);
  }

  // 6. Heading shortcuts at line start (#, ##, ...)
  const headingPrefix = lineBefore.match(/^(\s*)(#{1,6})$/);
  if (headingPrefix) {
    const hashes = headingPrefix[2];
    const replaceStart = cursor - hashes.length;
    const allLevels = [
      { level: "#", detail: "一级标题" },
      { level: "##", detail: "二级标题" },
      { level: "###", detail: "三级标题" },
      { level: "####", detail: "四级标题" },
    ];
    for (const h of allLevels) {
      if (!h.level.startsWith(hashes)) continue;
      items.push({
        label: `${h.level} ${h.detail}`,
        detail: h.level,
        kind: "heading",
        insertText: `${h.level} `,
        replaceStart,
        replaceEnd: cursor,
      });
    }
    return items;
  }

  if (manual) {
    return [
      {
        label: "/table",
        detail: "插入表格",
        kind: "snippet",
        insertText: "|  |  |\n| --- | --- |\n|  |  |",
        cursorOffset: 2,
        replaceStart: cursor,
        replaceEnd: cursor,
      },
      {
        label: "/code",
        detail: "插入代码块",
        kind: "snippet",
        insertText: "```\n\n```",
        cursorOffset: 3,
        replaceStart: cursor,
        replaceEnd: cursor,
        triggerNext: true,
      },
      {
        label: "/todo",
        detail: "插入待办项",
        kind: "snippet",
        insertText: "- [ ] ",
        replaceStart: cursor,
        replaceEnd: cursor,
      },
      {
        label: todayIsoDate(),
        detail: "今日日期",
        kind: "snippet",
        insertText: todayIsoDate(),
        replaceStart: cursor,
        replaceEnd: cursor,
      },
    ];
  }

  return [];
}

// --- JSON structural analyzer & completions ---

type JsonFrame = {
  type: "object" | "array";
  start: number;
  expect: "key" | "colon" | "value" | "comma";
  keys: Set<string>;
  currentKey?: string;
};

type JsonContext = {
  slot: "key" | "value" | "root" | "none";
  inString: boolean;
  stringStart: number;
  prefix: string;
  currentKey?: string;
  existingKeys: Set<string>;
  enclosingArrayStart?: number;
};

function scanJsonSiblingObjects(
  text: string,
  arrayStart: number,
): Array<Record<string, unknown>> {
  const results: Array<Record<string, unknown>> = [];
  let i = arrayStart + 1;
  const n = text.length;
  const skipWs = () => {
    while (i < n && /\s/.test(text[i])) i++;
  };
  const readString = (): string | null => {
    if (text[i] !== '"') return null;
    i++;
    let out = "";
    while (i < n) {
      const ch = text[i++];
      if (ch === "\\") {
        if (i < n) out += text[i++];
      } else if (ch === '"') {
        return out;
      } else {
        out += ch;
      }
    }
    return null;
  };
  const readSampleValue = (): unknown => {
    skipWs();
    if (i >= n) return undefined;
    const ch = text[i];
    if (ch === '"') {
      return readString() ?? "";
    }
    if (ch === "{") {
      let depth = 0;
      let inStr = false;
      while (i < n) {
        const c = text[i++];
        if (inStr) {
          if (c === "\\") i++;
          else if (c === '"') inStr = false;
        } else if (c === '"') inStr = true;
        else if (c === "{") depth++;
        else if (c === "}") {
          depth--;
          if (depth === 0) break;
        }
      }
      return {};
    }
    if (ch === "[") {
      let depth = 0;
      let inStr = false;
      while (i < n) {
        const c = text[i++];
        if (inStr) {
          if (c === "\\") i++;
          else if (c === '"') inStr = false;
        } else if (c === '"') inStr = true;
        else if (c === "[") depth++;
        else if (c === "]") {
          depth--;
          if (depth === 0) break;
        }
      }
      return [];
    }
    const rest = text.slice(i);
    const boolM = rest.match(/^(true|false)\b/);
    if (boolM) {
      i += boolM[0].length;
      return boolM[1] === "true";
    }
    const nullM = rest.match(/^null\b/);
    if (nullM) {
      i += 4;
      return null;
    }
    const numM = rest.match(/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (numM) {
      i += numM[0].length;
      return Number(numM[0]);
    }
    return undefined;
  };

  while (i < n && results.length < 25) {
    skipWs();
    if (i >= n || text[i] === "]") break;
    const startIdx = i;
    if (text[i] === ",") {
      i++;
      continue;
    }
    if (text[i] === "{") {
      i++;
      const obj: Record<string, unknown> = {};
      while (i < n) {
        skipWs();
        if (i >= n) break;
        const innerStart = i;
        if (text[i] === "}") {
          i++;
          break;
        }
        if (text[i] === ",") {
          i++;
          continue;
        }
        const key = readString();
        if (key === null) break;
        skipWs();
        if (text[i] !== ":") {
          if (key) obj[key] = obj[key] ?? "";
          break;
        }
        i++;
        const val = readSampleValue();
        if (val !== undefined) obj[key] = val;
        if (i === innerStart) break;
      }
      if (Object.keys(obj).length) results.push(obj);
    } else {
      readSampleValue();
    }
    if (i === startIdx) i++;
  }
  return results;
}

function analyzeJsonContext(text: string, cursor: number): JsonContext {
  const stack: JsonFrame[] = [];
  let inString = false;
  let stringStart = -1;
  let stringKind: "key" | "value" = "value";
  let escaped = false;
  let currentTokenStart = -1;

  for (let i = 0; i < cursor; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        const strVal = text.slice(stringStart + 1, i);
        inString = false;
        const top = stack.at(-1);
        if (top && top.type === "object" && stringKind === "key") {
          top.currentKey = strVal;
          top.keys.add(strVal);
          top.expect = "colon";
        } else if (top) {
          top.expect = "comma";
        }
      }
      continue;
    }

    if (/\s/.test(ch)) {
      currentTokenStart = -1;
      continue;
    }

    const top = stack.at(-1);
    if (ch === '"') {
      inString = true;
      stringStart = i;
      currentTokenStart = -1;
      stringKind =
        top && top.type === "object" && (top.expect === "key" || top.expect === "comma")
          ? "key"
          : "value";
      continue;
    }
    if (ch === "{") {
      currentTokenStart = -1;
      stack.push({ type: "object", start: i, expect: "key", keys: new Set() });
      continue;
    }
    if (ch === "}") {
      currentTokenStart = -1;
      stack.pop();
      const parent = stack.at(-1);
      if (parent) parent.expect = "comma";
      continue;
    }
    if (ch === "[") {
      currentTokenStart = -1;
      stack.push({ type: "array", start: i, expect: "value", keys: new Set() });
      continue;
    }
    if (ch === "]") {
      currentTokenStart = -1;
      stack.pop();
      const parent = stack.at(-1);
      if (parent) parent.expect = "comma";
      continue;
    }
    if (ch === ":") {
      currentTokenStart = -1;
      if (top && top.type === "object") top.expect = "value";
      continue;
    }
    if (ch === ",") {
      currentTokenStart = -1;
      if (top) {
        if (top.type === "object") {
          top.expect = "key";
          top.currentKey = undefined;
        } else {
          top.expect = "value";
        }
      }
      continue;
    }
    if (currentTokenStart === -1) currentTokenStart = i;
  }

  const top = stack.at(-1);
  if (!top) {
    return {
      slot: text.slice(0, cursor).trim() === "" ? "root" : "none",
      inString,
      stringStart,
      prefix: "",
      existingKeys: new Set(),
    };
  }

  if (inString) {
    const prefix = text.slice(stringStart + 1, cursor);
    return {
      slot: stringKind,
      inString: true,
      stringStart,
      prefix,
      currentKey: top.currentKey,
      existingKeys: top.keys,
      enclosingArrayStart:
        top.type === "object" && stack.at(-2)?.type === "array"
          ? stack.at(-2)!.start
          : undefined,
    };
  }

  const unquotedPrefix =
    currentTokenStart >= 0 ? text.slice(currentTokenStart, cursor) : "";
  const enclosingArrayStart =
    top.type === "object" && stack.at(-2)?.type === "array"
      ? stack.at(-2)!.start
      : top.type === "array"
        ? top.start
        : undefined;

  if (top.type === "object") {
    if (top.expect === "key" || (top.expect === "comma" && unquotedPrefix.length > 0)) {
      return {
        slot: "key",
        inString: false,
        stringStart: -1,
        prefix: unquotedPrefix,
        existingKeys: top.keys,
        enclosingArrayStart,
      };
    }
    if (top.expect === "value") {
      return {
        slot: "value",
        inString: false,
        stringStart: -1,
        prefix: unquotedPrefix,
        currentKey: top.currentKey,
        existingKeys: top.keys,
        enclosingArrayStart,
      };
    }
    return {
      slot: "none",
      inString: false,
      stringStart: -1,
      prefix: "",
      existingKeys: top.keys,
      enclosingArrayStart,
    };
  }

  return {
    slot: top.expect === "value" || unquotedPrefix.length > 0 ? "value" : "none",
    inString: false,
    stringStart: -1,
    prefix: unquotedPrefix,
    existingKeys: new Set(),
    enclosingArrayStart,
  };
}

function templateForSampleValue(value: unknown): {
  template: string;
  cursorShift: number;
  detail: string;
} {
  if (typeof value === "string") {
    return { template: '""', cursorShift: 1, detail: "字符串" };
  }
  if (typeof value === "boolean") {
    return { template: String(value), cursorShift: String(value).length, detail: "布尔值" };
  }
  if (typeof value === "number") {
    return { template: "0", cursorShift: 1, detail: "数字" };
  }
  if (Array.isArray(value)) {
    return { template: "[]", cursorShift: 1, detail: "数组" };
  }
  if (value && typeof value === "object") {
    return { template: "{}", cursorShift: 1, detail: "对象" };
  }
  return { template: '""', cursorShift: 1, detail: "值" };
}

function extractDocumentJsonKeys(text: string): string[] {
  const keys = new Set<string>();
  const re = /"([^"\\\n]+)"\s*:/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    keys.add(m[1]);
    if (keys.size >= 60) break;
  }
  return [...keys];
}

function jsonCompletions(
  text: string,
  cursor: number,
  manual: boolean,
): CompletionItem[] {
  const ctx = analyzeJsonContext(text, cursor);

  if (ctx.slot === "root") {
    if (!manual) return [];
    return [
      {
        label: "{ ... } 对象",
        detail: "JSON 对象骨架",
        kind: "snippet",
        insertText: '{\n  "": ""\n}',
        cursorOffset: 5,
        replaceStart: cursor,
        replaceEnd: cursor,
      },
      {
        label: "[ ... ] 数组",
        detail: "JSON 数组骨架",
        kind: "snippet",
        insertText: "[\n  {}\n]",
        cursorOffset: 5,
        replaceStart: cursor,
        replaceEnd: cursor,
      },
    ];
  }

  const siblings =
    ctx.enclosingArrayStart !== undefined
      ? scanJsonSiblingObjects(text, ctx.enclosingArrayStart)
      : [];

  if (ctx.slot === "key") {
    if (!ctx.inString && !ctx.prefix && !manual && !/^\s*$/.test(text.slice(lineStartAt(text, cursor), cursor).replace(/[{,]/g, ""))) {
      return [];
    }
    // Auto-trigger on `"` or prefix inside `{...}`, or manual
    if (!ctx.inString && !ctx.prefix && !manual) {
      const before = text.slice(0, cursor);
      if (!/[{,]\s*$/.test(before)) return [];
    }
    const prefixLower = ctx.prefix.toLowerCase();
    const replaceStart = ctx.inString
      ? ctx.stringStart
      : cursor - ctx.prefix.length;
    const replaceEnd =
      ctx.inString && text[cursor] === '"' ? cursor + 1 : cursor;
    const hasColonAhead = /^\s*:/.test(text.slice(replaceEnd));

    const candidates = new Map<
      string,
      { template: string; cursorShift: number; detail: string; priority: number }
    >();

    // 1. Sibling keys in same array
    for (const obj of siblings) {
      for (const [k, v] of Object.entries(obj)) {
        if (ctx.existingKeys.has(k) || candidates.has(k)) continue;
        const tpl = templateForSampleValue(v);
        candidates.set(k, {
          ...tpl,
          detail: `同级字段 · ${tpl.detail}`,
          priority: 1,
        });
      }
    }

    // 2. Document keys
    for (const k of extractDocumentJsonKeys(text)) {
      if (ctx.existingKeys.has(k) || candidates.has(k)) continue;
      candidates.set(k, {
        template: '""',
        cursorShift: 1,
        detail: "文档已有字段",
        priority: 2,
      });
    }

    // 3. Common schema keys
    for (const k of COMMON_JSON_KEYS) {
      if (ctx.existingKeys.has(k.key) || candidates.has(k.key)) continue;
      candidates.set(k.key, {
        template: k.template,
        cursorShift: k.cursorShift,
        detail: k.detail,
        priority: 3,
      });
    }

    const items: CompletionItem[] = [];
    for (const [key, meta] of candidates) {
      if (prefixLower && !key.toLowerCase().startsWith(prefixLower)) continue;
      const quotedKey = JSON.stringify(key);
      const insertText = hasColonAhead
        ? quotedKey
        : `${quotedKey}: ${meta.template}`;
      const cursorOffset = hasColonAhead
        ? quotedKey.length
        : quotedKey.length + 2 + meta.cursorShift;
      items.push({
        label: quotedKey,
        detail: meta.detail,
        kind: "key",
        insertText,
        cursorOffset,
        replaceStart,
        replaceEnd,
        triggerNext: !hasColonAhead && meta.template === '""',
      });
    }
    return items.slice(0, 12);
  }

  if (ctx.slot === "value") {
    const prefixLower = ctx.prefix.toLowerCase();
    const replaceStart = ctx.inString
      ? ctx.stringStart
      : cursor - ctx.prefix.length;
    const replaceEnd =
      ctx.inString && text[cursor] === '"' ? cursor + 1 : cursor;

    if (!ctx.inString && !ctx.prefix && !manual) {
      const before = text.slice(0, cursor);
      if (!/:\s*$/.test(before)) return [];
    }

    const items: CompletionItem[] = [];
    const seen = new Set<string>();
    const pushVal = (label: string, insertText: string, detail: string, cursorOffset?: number) => {
      if (seen.has(insertText)) return;
      if (prefixLower) {
        const cleanLabel = label.replace(/^"/, "").toLowerCase();
        if (!cleanLabel.startsWith(prefixLower) && !label.toLowerCase().startsWith(prefixLower))
          return;
      }
      seen.add(insertText);
      items.push({
        label,
        detail,
        kind: "value",
        insertText,
        cursorOffset,
        replaceStart,
        replaceEnd,
      });
    };

    // 1. Sibling enum values for same key
    if (ctx.currentKey) {
      for (const obj of siblings) {
        const v = obj[ctx.currentKey];
        if (typeof v === "string" && v !== "") {
          pushVal(JSON.stringify(v), JSON.stringify(v), `同级 ${ctx.currentKey} 值`);
        }
      }
      const keyLower = ctx.currentKey.toLowerCase();
      if (/^(?:is|has|can|should)|(?:enabled|active|done|visible|public)$/i.test(ctx.currentKey)) {
        pushVal("true", "true", "布尔值");
        pushVal("false", "false", "布尔值");
      } else if (/(?:items|list|tags|children|files|steps)$/i.test(ctx.currentKey)) {
        pushVal("[]", "[]", "数组", 1);
      } else if (/(?:config|meta|metadata|options|data|settings)$/i.test(ctx.currentKey)) {
        pushVal("{}", "{}", "对象", 1);
      } else if (keyLower.endsWith("at") || keyLower.includes("date")) {
        const iso = new Date().toISOString();
        pushVal(JSON.stringify(iso), JSON.stringify(iso), "当前时间 (ISO)");
      }
    }

    if (!ctx.inString) {
      pushVal("true", "true", "布尔值");
      pushVal("false", "false", "布尔值");
      pushVal("null", "null", "空值");
      pushVal('""', '""', "空字符串", 1);
      pushVal("{}", "{}", "空对象", 1);
      pushVal("[]", "[]", "空数组", 1);
      pushVal("0", "0", "数字");
    }

    return items.slice(0, 12);
  }

  return [];
}

function yamlCompletions(
  text: string,
  cursor: number,
  manual: boolean,
): CompletionItem[] {
  const start = lineStartAt(text, cursor);
  const lineBefore = text.slice(start, cursor);
  const items: CompletionItem[] = [];

  const valMatch = lineBefore.match(/^(\s*[^:\n#]+:\s+)([A-Za-z0-9_{}[\]"]*)$/);
  if (valMatch) {
    const prefix = valMatch[2].toLowerCase();
    if (!prefix && !manual) return [];
    const replaceStart = cursor - valMatch[2].length;
    for (const [val, detail] of [
      ["true", "布尔值"],
      ["false", "布尔值"],
      ["null", "空值"],
      ["[]", "空数组"],
      ["{}", "空对象"],
    ] as const) {
      if (prefix && !val.startsWith(prefix)) continue;
      items.push({
        label: val,
        detail,
        kind: "value",
        insertText: val,
        cursorOffset: val === "[]" || val === "{}" ? 1 : val.length,
        replaceStart,
        replaceEnd: cursor,
      });
    }
    return items;
  }

  const keyMatch = lineBefore.match(/^\s*(?:-\s+)?([A-Za-z0-9_.-]*)$/);
  if (keyMatch) {
    const prefix = keyMatch[1].toLowerCase();
    if (prefix.length < 2 && !manual) return [];
    const replaceStart = cursor - keyMatch[1].length;
    const hasColon = text[cursor] === ":";
    const docKeys = new Set<string>();
    for (const m of text.matchAll(/^\s*(?:-\s+)?([A-Za-z0-9_.-]+)\s*:/gm)) {
      docKeys.add(m[1]);
    }
    const all = [...new Set([...docKeys, ...YAML_KEYS])];
    for (const key of all) {
      if (prefix && !key.toLowerCase().startsWith(prefix)) continue;
      items.push({
        label: key,
        detail: docKeys.has(key) ? "文档已有键" : "常用配置键",
        kind: "key",
        insertText: hasColon ? key : `${key}: `,
        replaceStart,
        replaceEnd: cursor,
      });
    }
    return items.slice(0, 12);
  }

  return [];
}

function xmlCompletions(
  text: string,
  cursor: number,
  manual: boolean,
): CompletionItem[] {
  const start = lineStartAt(text, cursor);
  const lineBefore = text.slice(start, cursor);

  // Attribute completions inside an opening tag
  const attrMatch = lineBefore.match(/<[A-Za-z][A-Za-z0-9:-]*\s+[^>]*?([A-Za-z:-]*)$/);
  if (attrMatch && !/=[\s"']*[^"'>]*$/.test(lineBefore)) {
    const prefix = attrMatch[1].toLowerCase();
    if (!prefix && !manual) return [];
    const replaceStart = cursor - attrMatch[1].length;
    return HTML_ATTRS.filter((a) => !prefix || a.toLowerCase().startsWith(prefix))
      .slice(0, 12)
      .map((attr) => ({
        label: attr,
        detail: "HTML / SVG 属性",
        kind: "attr",
        insertText: `${attr}=""`,
        cursorOffset: attr.length + 2,
        replaceStart,
        replaceEnd: cursor,
      }));
  }

  // Tag completions after <
  const tagMatch = lineBefore.match(/<([A-Za-z][A-Za-z0-9:-]*)?$/);
  if (tagMatch) {
    const prefix = (tagMatch[1] || "").toLowerCase();
    const replaceStart = cursor - prefix.length - 1;
    const replaceEnd = text[cursor] === ">" ? cursor + 1 : cursor;
    return HTML_TAGS.filter((t) => !prefix || t.tag.startsWith(prefix))
      .slice(0, 12)
      .map((t) => {
        const insertText =
          t.snippet ??
          (HTML_VOID_TAGS.has(t.tag)
            ? `<${t.tag} />`
            : `<${t.tag}></${t.tag}>`);
        const cursorOffset =
          t.cursor ??
          (HTML_VOID_TAGS.has(t.tag) ? insertText.length : t.tag.length + 2);
        return {
          label: `<${t.tag}>`,
          detail: t.detail,
          kind: "tag",
          insertText,
          cursorOffset,
          replaceStart,
          replaceEnd,
        };
      });
  }

  return [];
}

function cssCompletions(
  text: string,
  cursor: number,
  manual: boolean,
): CompletionItem[] {
  const start = lineStartAt(text, cursor);
  const lineBefore = text.slice(start, cursor);

  // Value position after `prop:`
  const valMatch = lineBefore.match(/([a-z-]+)\s*:\s*([^;{}\n]*)$/i);
  if (valMatch) {
    const prop = valMatch[1].toLowerCase();
    const prefix = valMatch[2].toLowerCase();
    const candidates = CSS_VALUES[prop] || [];
    if (!candidates.length || (!prefix && !manual && !/:\s*$/.test(lineBefore)))
      return [];
    const replaceStart = cursor - valMatch[2].length;
    const hasSemi = text[cursor] === ";";
    return candidates
      .filter((v) => !prefix || v.startsWith(prefix))
      .slice(0, 12)
      .map((v) => ({
        label: v,
        detail: `${prop} 取值`,
        kind: "value",
        insertText: hasSemi ? v : `${v};`,
        cursorOffset: v.length,
        replaceStart,
        replaceEnd: cursor,
      }));
  }

  // Property position
  const propMatch = lineBefore.match(/(?:^|[{;])\s*([a-z-]*)$/i);
  if (propMatch) {
    const prefix = propMatch[1].toLowerCase();
    if (prefix.length < 2 && !manual) return [];
    const replaceStart = cursor - propMatch[1].length;
    return CSS_PROPERTIES.filter((p) => !prefix || p.prop.startsWith(prefix))
      .slice(0, 12)
      .map((p) => ({
        label: p.prop,
        detail: p.detail,
        kind: "property",
        insertText: `${p.prop}: ;`,
        cursorOffset: p.prop.length + 2,
        replaceStart,
        replaceEnd: cursor,
        triggerNext: true,
      }));
  }

  return [];
}

function codeCompletions(
  text: string,
  cursor: number,
  language: string,
  manual: boolean,
): CompletionItem[] {
  const start = lineStartAt(text, cursor);
  const lineBefore = text.slice(start, cursor);
  const wordMatch = lineBefore.match(/([A-Za-z_$][A-Za-z0-9_$]*)$/);
  const prefix = wordMatch ? wordMatch[1] : "";
  if (prefix.length < 2 && !manual) return [];
  const prefixLower = prefix.toLowerCase();
  const replaceStart = cursor - prefix.length;

  const entries: { label: string; insertText: string; detail: string; kind: CompletionKind; cursorOffset?: number }[] = [];

  if (language === "javascript" || language === "typescript") {
    entries.push(
      { label: "const", insertText: "const ", detail: "常量声明", kind: "keyword" },
      { label: "let", insertText: "let ", detail: "变量声明", kind: "keyword" },
      { label: "function", insertText: "function () {\n  \n}", detail: "函数声明", kind: "snippet", cursorOffset: 9 },
      { label: "async function", insertText: "async function () {\n  \n}", detail: "异步函数", kind: "snippet", cursorOffset: 15 },
      { label: "return", insertText: "return ", detail: "返回语句", kind: "keyword" },
      { label: "import", insertText: 'import {  } from "";', detail: "模块导入", kind: "snippet", cursorOffset: 9 },
      { label: "export", insertText: "export ", detail: "导出", kind: "keyword" },
      { label: "console.log", insertText: "console.log()", detail: "日志输出", kind: "snippet", cursorOffset: 12 },
      { label: "try / catch", insertText: "try {\n  \n} catch (error) {\n  \n}", detail: "异常捕获", kind: "snippet", cursorOffset: 8 },
    );
    if (language === "typescript") {
      entries.push(
        { label: "interface", insertText: "interface  {\n  \n}", detail: "TS 接口", kind: "keyword", cursorOffset: 10 },
        { label: "type", insertText: "type  = ", detail: "TS 类型别名", kind: "keyword", cursorOffset: 5 },
      );
    }
  } else if (language === "python") {
    entries.push(
      { label: "def", insertText: "def ():\n    ", detail: "函数定义", kind: "snippet", cursorOffset: 4 },
      { label: "async def", insertText: "async def ():\n    ", detail: "异步函数", kind: "snippet", cursorOffset: 10 },
      { label: "class", insertText: "class :\n    ", detail: "类定义", kind: "snippet", cursorOffset: 6 },
      { label: "import", insertText: "import ", detail: "导入模块", kind: "keyword" },
      { label: "from", insertText: "from  import ", detail: "从模块导入", kind: "keyword", cursorOffset: 5 },
      { label: "return", insertText: "return ", detail: "返回", kind: "keyword" },
      { label: "print", insertText: "print()", detail: "打印输出", kind: "snippet", cursorOffset: 6 },
      { label: "if __main__", insertText: 'if __name__ == "__main__":\n    ', detail: "主程序入口", kind: "snippet" },
      { label: "True", insertText: "True", detail: "布尔真", kind: "keyword" },
      { label: "False", insertText: "False", detail: "布尔假", kind: "keyword" },
      { label: "None", insertText: "None", detail: "空值", kind: "keyword" },
    );
  } else if (language === "sql") {
    entries.push(
      { label: "SELECT", insertText: "SELECT * FROM ", detail: "查询语句", kind: "keyword" },
      { label: "WHERE", insertText: "WHERE ", detail: "条件筛选", kind: "keyword" },
      { label: "INSERT INTO", insertText: "INSERT INTO  () VALUES ();", detail: "插入数据", kind: "snippet", cursorOffset: 12 },
      { label: "UPDATE", insertText: "UPDATE  SET  WHERE ;", detail: "更新数据", kind: "snippet", cursorOffset: 7 },
      { label: "DELETE FROM", insertText: "DELETE FROM  WHERE ;", detail: "删除数据", kind: "snippet", cursorOffset: 12 },
      { label: "CREATE TABLE", insertText: "CREATE TABLE  (\n  id INTEGER PRIMARY KEY\n);", detail: "创建表", kind: "snippet", cursorOffset: 13 },
      { label: "LEFT JOIN", insertText: "LEFT JOIN  ON ", detail: "左连接", kind: "keyword", cursorOffset: 10 },
      { label: "ORDER BY", insertText: "ORDER BY ", detail: "排序", kind: "keyword" },
      { label: "GROUP BY", insertText: "GROUP BY ", detail: "分组", kind: "keyword" },
      { label: "LIMIT", insertText: "LIMIT ", detail: "分页限制", kind: "keyword" },
    );
  } else if (language === "mermaid") {
    entries.push(
      { label: "flowchart LR", insertText: "flowchart LR\n  A[开始] --> B[结束]", detail: "横向流程图", kind: "snippet" },
      { label: "flowchart TD", insertText: "flowchart TD\n  A[开始] --> B[结束]", detail: "纵向流程图", kind: "snippet" },
      { label: "sequenceDiagram", insertText: "sequenceDiagram\n  Alice->>Bob: 消息", detail: "时序图", kind: "snippet" },
      { label: "stateDiagram-v2", insertText: "stateDiagram-v2\n  [*] --> Active", detail: "状态图", kind: "snippet" },
      { label: "classDiagram", insertText: "classDiagram\n  class Item", detail: "类图", kind: "snippet" },
      { label: "subgraph", insertText: "subgraph \n  \nend", detail: "子图分组", kind: "snippet", cursorOffset: 9 },
      { label: "participant", insertText: "participant ", detail: "参与者", kind: "keyword" },
    );
  } else if (language === "bash") {
    entries.push(
      { label: "#!/usr/bin/env bash", insertText: "#!/usr/bin/env bash\nset -euo pipefail\n", detail: "Bash 脚本头", kind: "snippet" },
      { label: "echo", insertText: 'echo ""', detail: "输出文本", kind: "keyword", cursorOffset: 6 },
      { label: "if [ ... ]", insertText: "if [  ]; then\n  \nfi", detail: "条件判断", kind: "snippet", cursorOffset: 5 },
      { label: "for ... in", insertText: "for item in ; do\n  \ndone", detail: "循环", kind: "snippet", cursorOffset: 12 },
      { label: "curl", insertText: "curl -fsSL ", detail: "HTTP 请求", kind: "keyword" },
    );
  }

  const seen = new Set(entries.map((e) => e.label));
  for (const id of extractIdentifiers(text, 2, prefix)) {
    if (!seen.has(id)) {
      seen.add(id);
      entries.push({
        label: id,
        insertText: id,
        detail: "文档标识符",
        kind: "identifier",
      });
    }
  }

  return entries
    .filter((e) => !prefixLower || e.label.toLowerCase().startsWith(prefixLower))
    .slice(0, 12)
    .map((e) => ({
      ...e,
      replaceStart,
      replaceEnd: cursor,
    }));
}

function plaintextCompletions(
  text: string,
  cursor: number,
  manual: boolean,
): CompletionItem[] {
  if (!manual) return [];
  const start = lineStartAt(text, cursor);
  const lineBefore = text.slice(start, cursor);
  const wordMatch = lineBefore.match(/([A-Za-z0-9_\p{L}-]+)$/u);
  const prefix = wordMatch ? wordMatch[1] : "";
  const prefixLower = prefix.toLowerCase();
  const replaceStart = cursor - prefix.length;

  const items: CompletionItem[] = [];
  const dateStr = todayIsoDate();
  if (!prefixLower || dateStr.startsWith(prefixLower)) {
    items.push({
      label: dateStr,
      detail: "今日日期",
      kind: "snippet",
      insertText: dateStr,
      replaceStart,
      replaceEnd: cursor,
    });
  }
  for (const word of extractIdentifiers(text, 2, prefix)) {
    if (prefixLower && !word.toLowerCase().startsWith(prefixLower)) continue;
    items.push({
      label: word,
      detail: "文档词汇",
      kind: "identifier",
      insertText: word,
      replaceStart,
      replaceEnd: cursor,
    });
    if (items.length >= 12) break;
  }
  return items;
}

export function getCompletions(
  text: string,
  cursor: number,
  language = "plaintext",
  manual = false,
): CompletionItem[] {
  const pos = Math.max(0, Math.min(text.length, cursor));
  switch (language) {
    case "markdown":
      return markdownCompletions(text, pos, manual);
    case "json":
      return jsonCompletions(text, pos, manual);
    case "yaml":
      return yamlCompletions(text, pos, manual);
    case "xml":
      return xmlCompletions(text, pos, manual);
    case "css":
    case "scss":
    case "less":
      return cssCompletions(text, pos, manual);
    case "javascript":
    case "typescript":
    case "python":
    case "sql":
    case "mermaid":
    case "bash":
      return codeCompletions(text, pos, language, manual);
    default:
      return plaintextCompletions(text, pos, manual);
  }
}

export function applyCompletion(text: string, item: CompletionItem): EditResult {
  const before = text.slice(0, item.replaceStart);
  const after = text.slice(item.replaceEnd);
  const next = before + item.insertText + after;
  const pos =
    item.replaceStart + (item.cursorOffset ?? item.insertText.length);
  return {
    text: next,
    selectionStart: pos,
    selectionEnd: pos,
    triggerCompletion: item.triggerNext,
  };
}

export function handleSmartEnter(
  text: string,
  start: number,
  end: number,
  language = "plaintext",
): EditResult | null {
  const baseText =
    start === end ? text : text.slice(0, start) + text.slice(end);
  const pos = Math.min(start, end);
  const lineStart = lineStartAt(baseText, pos);
  const lineBefore = baseText.slice(lineStart, pos);
  const indent = leadingSpaces(lineBefore);
  const step = language === "python" ? "    " : "  ";
  const prevChar = baseText[pos - 1];
  const nextChar = baseText[pos];

  // 1. Expand empty bracket pair `{|}`, `[|]`, `(|)`
  if (
    (prevChar === "{" && nextChar === "}") ||
    (prevChar === "[" && nextChar === "]") ||
    (prevChar === "(" && nextChar === ")")
  ) {
    const insertion = `\n${indent}${step}\n${indent}`;
    const caret = pos + 1 + indent.length + step.length;
    return {
      text: baseText.slice(0, pos) + insertion + baseText.slice(pos),
      selectionStart: caret,
      selectionEnd: caret,
    };
  }

  // 2. Markdown smart Enter
  if (language === "markdown") {
    // Auto-close fenced code block on Enter
    const fenceM = lineBefore.match(/^(\s*)(`{3,}|~{3,})([A-Za-z0-9_+#.-]*)$/);
    if (fenceM && !hasClosingFenceAhead(baseText, pos, fenceM[2][0])) {
      const insertion = `\n${fenceM[1]}\n${fenceM[1]}${fenceM[2]}`;
      const caret = pos + 1 + fenceM[1].length;
      return {
        text: baseText.slice(0, pos) + insertion + baseText.slice(pos),
        selectionStart: caret,
        selectionEnd: caret,
      };
    }

    if (!isInsideMarkdownCodeFence(baseText, pos)) {
      // Task list
      const taskM = lineBefore.match(/^(\s*)([-*+])\s+\[([ xX])\]\s*(.*)$/);
      if (taskM) {
        if (!taskM[4].trim() && baseText.slice(pos, lineEndAt(baseText, pos)).trim() === "") {
          return {
            text: baseText.slice(0, lineStart) + taskM[1] + baseText.slice(pos),
            selectionStart: lineStart + taskM[1].length,
            selectionEnd: lineStart + taskM[1].length,
          };
        }
        const prefix = `\n${taskM[1]}${taskM[2]} [ ] `;
        const caret = pos + prefix.length;
        return {
          text: baseText.slice(0, pos) + prefix + baseText.slice(pos),
          selectionStart: caret,
          selectionEnd: caret,
        };
      }

      // Ordered list
      const olM = lineBefore.match(/^(\s*)(\d+)\.\s+(.*)$/);
      if (olM) {
        if (!olM[3].trim() && baseText.slice(pos, lineEndAt(baseText, pos)).trim() === "") {
          return {
            text: baseText.slice(0, lineStart) + olM[1] + baseText.slice(pos),
            selectionStart: lineStart + olM[1].length,
            selectionEnd: lineStart + olM[1].length,
          };
        }
        const prefix = `\n${olM[1]}${Number(olM[2]) + 1}. `;
        const caret = pos + prefix.length;
        return {
          text: baseText.slice(0, pos) + prefix + baseText.slice(pos),
          selectionStart: caret,
          selectionEnd: caret,
        };
      }

      // Unordered list
      const ulM = lineBefore.match(/^(\s*)([-*+])\s+(.*)$/);
      if (ulM) {
        if (!ulM[3].trim() && baseText.slice(pos, lineEndAt(baseText, pos)).trim() === "") {
          return {
            text: baseText.slice(0, lineStart) + ulM[1] + baseText.slice(pos),
            selectionStart: lineStart + ulM[1].length,
            selectionEnd: lineStart + ulM[1].length,
          };
        }
        const prefix = `\n${ulM[1]}${ulM[2]} `;
        const caret = pos + prefix.length;
        return {
          text: baseText.slice(0, pos) + prefix + baseText.slice(pos),
          selectionStart: caret,
          selectionEnd: caret,
        };
      }

      // Blockquote
      const quoteM = lineBefore.match(/^(\s*(?:>\s*)+)(.*)$/);
      if (quoteM) {
        if (!quoteM[2].trim() && baseText.slice(pos, lineEndAt(baseText, pos)).trim() === "") {
          return {
            text: baseText.slice(0, lineStart) + indent + baseText.slice(pos),
            selectionStart: lineStart + indent.length,
            selectionEnd: lineStart + indent.length,
          };
        }
        const prefix = `\n${quoteM[1].replace(/\s*$/, "")} `;
        const caret = pos + prefix.length;
        return {
          text: baseText.slice(0, pos) + prefix + baseText.slice(pos),
          selectionStart: caret,
          selectionEnd: caret,
        };
      }

      // Markdown table row continuation (when cursor is at end of a table row)
      const fullLine = baseText.slice(lineStart, lineEndAt(baseText, pos));
      if (
        pos === lineEndAt(baseText, pos) &&
        /^\s*\|.+\|\s*$/.test(fullLine)
      ) {
        const rawCells = fullLine.trim().slice(1, -1).split("|");
        const isSeparator = rawCells.every((cell) => /^[\s:-]+$/.test(cell));
        if (!isSeparator && rawCells.length >= 1) {
          const allEmpty = rawCells.every((cell) => cell.trim() === "");
          if (allEmpty) {
            return {
              text: baseText.slice(0, lineStart) + baseText.slice(pos),
              selectionStart: lineStart,
              selectionEnd: lineStart,
            };
          }
          const prevLineEnd = lineStart > 0 ? lineStart - 1 : -1;
          const prevLine =
            prevLineEnd >= 0
              ? baseText.slice(lineStartAt(baseText, prevLineEnd), prevLineEnd)
              : "";
          const nextLineStart = pos + 1;
          const nextLine =
            nextLineStart <= baseText.length
              ? baseText.slice(nextLineStart, lineEndAt(baseText, nextLineStart))
              : "";
          const nextIsSep = /^\s*\|[\s|:-]+\|\s*$/.test(nextLine);
          const prevIsTable = /^\s*\|.*\|\s*$/.test(prevLine);
          if (!prevIsTable && !nextIsSep) {
            const sep = `\n${indent}| ${rawCells.map(() => "---").join(" | ")} |`;
            const row = `\n${indent}| ${rawCells.map(() => "").join(" | ")} |`;
            const caret = pos + sep.length + 1 + indent.length + 2;
            return {
              text: baseText.slice(0, pos) + sep + row + baseText.slice(pos),
              selectionStart: caret,
              selectionEnd: caret,
            };
          }
          const row = `\n${indent}| ${rawCells.map(() => "").join(" | ")} |`;
          const caret = pos + 1 + indent.length + 2;
          return {
            text: baseText.slice(0, pos) + row + baseText.slice(pos),
            selectionStart: caret,
            selectionEnd: caret,
          };
        }
      }
    }
  }

  // 3. YAML smart Enter
  if (language === "yaml") {
    const yamlList = lineBefore.match(/^(\s*)-\s+(.*)$/);
    if (yamlList) {
      if (!yamlList[2].trim()) {
        return {
          text: baseText.slice(0, lineStart) + yamlList[1] + baseText.slice(pos),
          selectionStart: lineStart + yamlList[1].length,
          selectionEnd: lineStart + yamlList[1].length,
        };
      }
      const prefix = `\n${yamlList[1]}- `;
      const caret = pos + prefix.length;
      return {
        text: baseText.slice(0, pos) + prefix + baseText.slice(pos),
        selectionStart: caret,
        selectionEnd: caret,
      };
    }
    if (/:\s*$/.test(lineBefore) && !lineBefore.trim().startsWith("#")) {
      const insertion = `\n${indent}${step}`;
      const caret = pos + insertion.length;
      return {
        text: baseText.slice(0, pos) + insertion + baseText.slice(pos),
        selectionStart: caret,
        selectionEnd: caret,
      };
    }
  }

  // 4. Structured / Code block indentation
  const trimmedBefore = lineBefore.trimEnd();
  if (
    /[{[(]$/.test(trimmedBefore) ||
    (language === "python" && /:\s*$/.test(trimmedBefore))
  ) {
    const insertion = `\n${indent}${step}`;
    const caret = pos + insertion.length;
    return {
      text: baseText.slice(0, pos) + insertion + baseText.slice(pos),
      selectionStart: caret,
      selectionEnd: caret,
    };
  }

  if (indent.length > 0) {
    const insertion = `\n${indent}`;
    const caret = pos + insertion.length;
    return {
      text: baseText.slice(0, pos) + insertion + baseText.slice(pos),
      selectionStart: caret,
      selectionEnd: caret,
    };
  }

  return null;
}

const PAIR_MAP: Record<string, string> = {
  "{": "}",
  "[": "]",
  "(": ")",
  '"': '"',
  "'": "'",
  "`": "`",
};

const CLOSE_CHARS = new Set(["}", "]", ")", '"', "'", "`"]);

export function handleSmartKey(
  text: string,
  start: number,
  end: number,
  key: string,
  language = "plaintext",
): EditResult | null {
  const isProse = language === "plaintext";
  const allowQuotes = language !== "plaintext";
  const allowSingleQuote =
    allowQuotes && language !== "json" && language !== "markdown";
  const allowBacktick =
    language === "markdown" ||
    language === "javascript" ||
    language === "typescript" ||
    language === "bash";

  // 1. Smart Backspace: delete matching empty pair
  if (key === "Backspace" && start === end && start > 0 && start < text.length) {
    const left = text[start - 1];
    const right = text[start];
    if (PAIR_MAP[left] === right) {
      return {
        text: text.slice(0, start - 1) + text.slice(start + 1),
        selectionStart: start - 1,
        selectionEnd: start - 1,
      };
    }
    return null;
  }

  // 2. Selection wrapping
  if (start !== end) {
    let close: string | undefined = PAIR_MAP[key];
    if (key === "'" && !allowSingleQuote) close = undefined;
    if (key === '"' && !allowQuotes) close = undefined;
    if (key === "`" && !allowBacktick) close = undefined;
    if (!close && language === "markdown" && (key === "*" || key === "~")) {
      close = key;
    }
    if (close) {
      const selected = text.slice(start, end);
      return {
        text: text.slice(0, start) + key + selected + close + text.slice(end),
        selectionStart: start + 1,
        selectionEnd: end + 1,
      };
    }
    return null;
  }

  // 2.5. Markdown fenced code block backticks at line start
  if (language === "markdown" && key === "`" && start === end) {
    const lineStart = lineStartAt(text, start);
    const lineBefore = text.slice(lineStart, start);
    if (/^\s*`$/.test(lineBefore) && text[start] === "`") {
      return {
        text: text.slice(0, start) + "`" + text.slice(start + 1),
        selectionStart: start + 1,
        selectionEnd: start + 1,
      };
    }
    if (/^\s*`{2,}$/.test(lineBefore)) {
      const next = text.slice(0, start) + "`" + text.slice(start);
      return {
        text: next,
        selectionStart: start + 1,
        selectionEnd: start + 1,
        triggerCompletion: true,
      };
    }
  }

  // 3. Skip over matching closer
  if (CLOSE_CHARS.has(key) && text[start] === key) {
    if (key === '"' || key === "'" || key === "`" || !isProse) {
      return {
        text,
        selectionStart: start + 1,
        selectionEnd: start + 1,
      };
    }
  }

  // 4. HTML / XML auto-close tag when typing `>`
  if (key === ">" && language === "xml") {
    const lineStart = lineStartAt(text, start);
    const lineBefore = text.slice(lineStart, start);
    const openMatch = lineBefore.match(
      /<([A-Za-z][A-Za-z0-9:-]*)(?:\s[^<>]*)?$/,
    );
    if (
      openMatch &&
      !lineBefore.endsWith("/") &&
      !HTML_VOID_TAGS.has(openMatch[1].toLowerCase())
    ) {
      const tag = openMatch[1];
      const next = text.slice(0, start) + `></${tag}>` + text.slice(start);
      return {
        text: next,
        selectionStart: start + 1,
        selectionEnd: start + 1,
      };
    }
  }

  // 5. JSON smart colon after `"key"`
  if (key === ":" && language === "json") {
    const ctx = analyzeJsonContext(text, start);
    if (!ctx.inString && /"\s*$/.test(text.slice(lineStartAt(text, start), start))) {
      const rest = text.slice(start);
      if (!/^\s*:/.test(rest)) {
        const next = text.slice(0, start) + ": " + rest;
        return {
          text: next,
          selectionStart: start + 2,
          selectionEnd: start + 2,
          triggerCompletion: true,
        };
      }
    }
  }

  // 6. Auto-pair opening delimiter at collapsed cursor
  const close = PAIR_MAP[key];
  if (!close) return null;
  if (isProse && key !== "(" && key !== "[" && key !== "{") return null;
  if (key === '"' && !allowQuotes) return null;
  if (key === "'" && (!allowSingleQuote || /\w/.test(text[start - 1] || "")))
    return null;
  if (key === "`" && !allowBacktick) return null;

  const afterChar = text[start];
  if (afterChar && !/[\s}\]),;:]/.test(afterChar)) return null;
  if (
    (key === '"' || key === "'") &&
    /\w/.test(text[start - 1] || "")
  )
    return null;

  const next = text.slice(0, start) + key + close + text.slice(start);
  return {
    text: next,
    selectionStart: start + 1,
    selectionEnd: start + 1,
    triggerCompletion:
      (language === "json" && (key === '"' || key === "{")) || undefined,
  };
}

export function handleSmartTab(
  text: string,
  start: number,
  end: number,
  shiftKey: boolean,
  language = "plaintext",
): EditResult {
  const step = language === "python" ? "    " : "  ";
  if (start === end && !shiftKey) {
    return {
      text: text.slice(0, start) + step + text.slice(end),
      selectionStart: start + step.length,
      selectionEnd: start + step.length,
    };
  }
  const blockStart = lineStartAt(text, start);
  const blockEnd = lineEndAt(text, end > start && text[end - 1] === "\n" ? end - 1 : end);
  const lines = text.slice(blockStart, blockEnd).split("\n");
  let firstDelta = 0;
  let totalDelta = 0;
  const updated = lines.map((line, index) => {
    if (!shiftKey) {
      if (index === 0) firstDelta = step.length;
      totalDelta += step.length;
      return step + line;
    }
    const match = line.match(new RegExp(`^(?:\t| {1,${step.length}})`));
    const remove = match ? match[0].length : 0;
    if (index === 0) firstDelta = -remove;
    totalDelta -= remove;
    return line.slice(remove);
  });
  const nextText =
    text.slice(0, blockStart) + updated.join("\n") + text.slice(blockEnd);
  return {
    text: nextText,
    selectionStart: Math.max(blockStart, start + firstDelta),
    selectionEnd: Math.max(blockStart, end + totalDelta),
  };
}

export function applyMarkdownCommand(
  text: string,
  start: number,
  end: number,
  command: "bold" | "italic" | "code" | "list" | "todo" | "link",
): EditResult {
  const selected = text.slice(start, end);
  if (command === "bold" || command === "italic" || command === "code") {
    const marker = command === "bold" ? "**" : command === "italic" ? "*" : "`";
    if (
      start >= marker.length &&
      text.slice(start - marker.length, start) === marker &&
      text.slice(end, end + marker.length) === marker
    ) {
      const next =
        text.slice(0, start - marker.length) +
        selected +
        text.slice(end + marker.length);
      return {
        text: next,
        selectionStart: start - marker.length,
        selectionEnd: end - marker.length,
      };
    }
    const next = text.slice(0, start) + marker + selected + marker + text.slice(end);
    return {
      text: next,
      selectionStart: start + marker.length,
      selectionEnd: end + marker.length,
    };
  }
  if (command === "link") {
    const label = selected || "链接文字";
    const snippet = `[${label}](https://)`;
    const urlStart = start + label.length + 3;
    return {
      text: text.slice(0, start) + snippet + text.slice(end),
      selectionStart: urlStart,
      selectionEnd: urlStart + 8,
    };
  }
  const blockStart = lineStartAt(text, start);
  const blockEnd = lineEndAt(text, end > start && text[end - 1] === "\n" ? end - 1 : end);
  const lines = text.slice(blockStart, blockEnd).split("\n");
  const prefix = command === "todo" ? "- [ ] " : "- ";
  const updated = lines.map((line) => {
    if (command === "todo") {
      if (/^\s*[-*+]\s+\[[ xX]\]\s*/.test(line))
        return line.replace(/^(\s*)[-*+]\s+\[[ xX]\]\s*/, "$1");
      return line.replace(/^(\s*)(?:[-*+]\s+)?/, "$1- [ ] ");
    }
    if (/^\s*[-*+]\s+/.test(line)) return line.replace(/^(\s*)[-*+]\s+/, "$1");
    return prefix + line;
  });
  const joined = updated.join("\n");
  const next = text.slice(0, blockStart) + joined + text.slice(blockEnd);
  return {
    text: next,
    selectionStart: blockStart + joined.length,
    selectionEnd: blockStart + joined.length,
  };
}

export function validateJson(text: string): JsonDiagnostic {
  const trimmed = text.trim();
  if (!trimmed) return { valid: true };
  try {
    JSON.parse(text);
    return { valid: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "JSON 语法错误";
    const posMatch = msg.match(/position\s+(\d+)/i);
    let line = 1;
    let column = 1;
    if (posMatch) {
      const offset = Math.min(text.length, Number(posMatch[1]));
      const slice = text.slice(0, offset);
      const lines = slice.split("\n");
      line = lines.length;
      column = lines.at(-1)!.length + 1;
    } else {
      const lcMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
      if (lcMatch) {
        line = Number(lcMatch[1]);
        column = Number(lcMatch[2]);
      }
    }
    return { valid: false, message: msg, line, column };
  }
}

export function formatJsonText(text: string): { ok: true; text: string } | { ok: false; diagnostic: Extract<JsonDiagnostic, { valid: false }> } {
  const diag = validateJson(text);
  if (!diag.valid) return { ok: false, diagnostic: diag };
  if (!text.trim()) return { ok: true, text: "" };
  return { ok: true, text: JSON.stringify(JSON.parse(text), null, 2) };
}
