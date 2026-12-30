export const TASK_LINE_RE =
  /^(\s*(?:>\s*)*)([-*+])([ \t]+)\[([ xX])\]((?:[ \t]+.*)?|[ \t]*)$/;

export function toggleMarkdownTaskLine(
  source: string,
  lineNumber1Based: number,
  nextChecked?: boolean,
): string {
  const lines = source.split("\n");
  const idx = lineNumber1Based - 1;
  if (idx < 0 || idx >= lines.length) return source;
  const rawLine = lines[idx];
  const hasCr = rawLine.endsWith("\r");
  const line = hasCr ? rawLine.slice(0, -1) : rawLine;
  const match = TASK_LINE_RE.exec(line);
  if (!match) return source;
  const currentChecked = match[4].toLowerCase() === "x";
  const checked = nextChecked ?? !currentChecked;
  const mark = checked ? "x" : " ";
  const updated = `${match[1]}${match[2]}${match[3]}[${mark}]${match[5]}${hasCr ? "\r" : ""}`;
  if (updated === rawLine) return source;
  lines[idx] = updated;
  return lines.join("\n");
}

interface AstNodeLike {
  type: string;
  children?: AstNodeLike[];
  value?: string;
  checked?: boolean | null;
  tagName?: string;
  properties?: Record<string, unknown>;
  position?: {
    start?: { line?: number; column?: number; offset?: number };
    end?: { line?: number; column?: number; offset?: number };
  };
}

function walkAst(node: AstNodeLike, visit: (node: AstNodeLike) => void): void {
  visit(node);
  if (!node.children) return;
  for (const child of node.children) {
    walkAst(child, visit);
  }
}

/**
 * Supports bare GFM task markers such as `- [ ]` and `- [x]` without trailing whitespace/text,
 * which `remark-gfm` ignores by default because CommonMark/GFM requires whitespace after `[ ]`.
 */
export function remarkBareTaskListItems() {
  return (tree: AstNodeLike) => {
    walkAst(tree, (node) => {
      if (node.type !== "listItem" || node.checked != null) return;
      const firstChild = node.children?.[0];
      if (!firstChild || firstChild.type !== "paragraph" || !firstChild.children?.length) {
        return;
      }
      const firstInline = firstChild.children[0];
      if (!firstInline || firstInline.type !== "text" || typeof firstInline.value !== "string") {
        return;
      }
      const match = /^\[([ xX])\](?:([ \t]+)|(?=\r?\n|$))/.exec(firstInline.value);
      if (!match) return;
      node.checked = match[1].toLowerCase() === "x";
      const rest = firstInline.value.slice(match[0].length);
      if (rest.length > 0) {
        firstInline.value = rest;
      } else {
        firstChild.children.shift();
        if (firstChild.children.length === 0) {
          node.children!.shift();
        }
      }
    });
  };
}

const BLOCK_BOUNDARY_TAGS = new Set([
  "ul",
  "ol",
  "blockquote",
  "pre",
  "table",
  "div",
  "hr",
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);

function hasClass(node: AstNodeLike, name: string): boolean {
  const cls = node.properties?.className;
  if (Array.isArray(cls)) return cls.includes(name);
  if (typeof cls === "string") return cls.split(/\s+/).includes(name);
  return false;
}

function findDirectTaskCheckbox(
  liNode: AstNodeLike,
): { checkbox: AstNodeLike; parentChildren: AstNodeLike[]; index: number } | undefined {
  const children = liNode.children;
  if (!children) return undefined;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (
      child.type === "element" &&
      child.tagName === "input" &&
      child.properties?.type === "checkbox"
    ) {
      return { checkbox: child, parentChildren: children, index: i };
    }
    if (child.type === "element" && child.tagName === "p") {
      const pChildren = child.children;
      if (pChildren) {
        for (let j = 0; j < pChildren.length; j++) {
          const inner = pChildren[j];
          if (
            inner.type === "element" &&
            inner.tagName === "input" &&
            inner.properties?.type === "checkbox"
          ) {
            return { checkbox: inner, parentChildren: pChildren, index: j };
          }
        }
      }
      break;
    }
    if (child.type === "element" && (child.tagName === "ul" || child.tagName === "ol")) {
      break;
    }
  }
  return undefined;
}

/**
 * Annotates task-list `<input type="checkbox">` elements with `data-task-line` (1-indexed markdown source line),
 * marks `<li class="task-list-item">` with `data-task-checked`, and wraps tight item label content in
 * `<span class="task-list-item-text">` so checked styling never leaks into nested sublists.
 */
export function rehypeTaskListLines() {
  return (tree: AstNodeLike) => {
    walkAst(tree, (node) => {
      if (node.type !== "element" || node.tagName !== "li" || !hasClass(node, "task-list-item")) {
        return;
      }
      const found = findDirectTaskCheckbox(node);
      if (!found) return;

      const { checkbox, parentChildren, index } = found;
      checkbox.properties ??= {};
      node.properties ??= {};

      const line = node.position?.start?.line;
      if (typeof line === "number" && line > 0) {
        checkbox.properties["data-task-line"] = String(line);
      }
      node.properties["data-task-checked"] = checkbox.properties.checked ? "true" : "false";

      // Tight task list item: input sits directly inside <li>.
      if (parentChildren === node.children) {
        let end = index + 1;
        while (end < parentChildren.length) {
          const sibling = parentChildren[end];
          if (
            sibling.type === "element" &&
            sibling.tagName &&
            BLOCK_BOUNDARY_TAGS.has(sibling.tagName)
          ) {
            break;
          }
          end++;
        }
        const inlineSlice = parentChildren.slice(index + 1, end);
        const hasVisibleContent = inlineSlice.some(
          (item) =>
            item.type !== "text" ||
            (typeof item.value === "string" && item.value.replace(/[ \t\r\n]/g, "").length > 0),
        );
        const checkboxWrap: AstNodeLike = {
          type: "element",
          tagName: "span",
          properties: { className: ["markdown-task-checkbox-wrap"] },
          children: [checkbox],
        };
        if (hasVisibleContent) {
          const first = inlineSlice[0];
          if (first?.type === "text" && typeof first.value === "string") {
            first.value = first.value.replace(/^[ \t]+/, "");
          }
          // Trim trailing pure-newline spacer right before a nested list
          const tailNewlines: AstNodeLike[] = [];
          while (inlineSlice.length > 0) {
            const last = inlineSlice[inlineSlice.length - 1];
            if (
              last.type === "text" &&
              typeof last.value === "string" &&
              /^[ \t\r\n]+$/.test(last.value)
            ) {
              tailNewlines.unshift(inlineSlice.pop()!);
            } else {
              break;
            }
          }
          const wrapped: AstNodeLike = {
            type: "element",
            tagName: "span",
            properties: {
              className:
                inlineSlice.length > 0
                  ? ["task-list-item-text"]
                  : ["task-list-item-text", "is-empty"],
            },
            children: inlineSlice,
          };
          if (inlineSlice.length === 0) {
            wrapped.properties!["aria-hidden"] = "true";
          }
          parentChildren.splice(index, end - index, checkboxWrap, wrapped, ...tailNewlines);
        } else {
          const emptySpan: AstNodeLike = {
            type: "element",
            tagName: "span",
            properties: {
              className: ["task-list-item-text", "is-empty"],
              "aria-hidden": "true",
            },
            children: [],
          };
          parentChildren.splice(index, end - index, checkboxWrap, emptySpan);
        }
      } else {
        // Loose task list item: lift checkbox out of <p> into a leading wrapper matching WYSIWYG DOM.
        parentChildren.splice(index, 1);
        const afterInput = parentChildren[index];
        if (afterInput?.type === "text" && typeof afterInput.value === "string") {
          afterInput.value = afterInput.value.replace(/^[ \t]+/, "");
          if (afterInput.value.length === 0) {
            parentChildren.splice(index, 1);
          }
        }
        const firstP = node.children?.find(
          (child) => child.type === "element" && child.tagName === "p",
        );
        if (firstP && (!firstP.children || firstP.children.length === 0)) {
          firstP.properties ??= {};
          const existing = Array.isArray(firstP.properties.className)
            ? firstP.properties.className
            : typeof firstP.properties.className === "string"
              ? firstP.properties.className.split(/\s+/).filter(Boolean)
              : [];
          if (!existing.includes("is-empty")) existing.push("is-empty");
          firstP.properties.className = existing;
        }
        const checkboxWrap: AstNodeLike = {
          type: "element",
          tagName: "span",
          properties: { className: ["markdown-task-checkbox-wrap"] },
          children: [checkbox],
        };
        node.children ??= [];
        node.children.unshift(checkboxWrap);
      }
    });
  };
}
