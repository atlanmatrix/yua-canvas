import { t as tr, useDarkTheme, usePreferences } from "../../shared/i18n";
import { instantiateSvg } from "./svgPreview";
import { CodePreview } from "./CodePreview";
import {
  Children,
  isValidElement,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import DOMPurify from "dompurify";
import { CircleAlert } from "../../shared/icons";
import { PreviewBoundary } from "../../shared/PreviewBoundary";
import {
  PreviewCache,
  diagramQueue,
  previewMetrics,
  checkAbort,
} from "../../data/previewCache";
import { cachedMarkdownParser, virtualMarkdownChunks } from "./markdownPreview";
import { remarkBareTaskListItems, rehypeTaskListLines } from "./markdownTasks";
import { highlightRangesForText } from "../spotlight/spotlightSearch";
let mermaidModule: Promise<typeof import("mermaid")> | undefined;
let mermaidTheme: string | undefined;
function loadMermaid(dark: boolean) {
  const theme = dark ? "dark" : "neutral";
  return (mermaidModule ||= import("mermaid")).then((module) => {
    if (mermaidTheme !== theme) {
      mermaidTheme = theme;
      module.default.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme,
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        fontFamily: "sans-serif",
      });
    }
    return module;
  });
}
type DiagramResult = { svg: string; width?: number; height?: number };
const diagrams = new PreviewCache<string, DiagramResult>(16 * 1024 * 1024, 128);
function renderDiagram(
  source: string,
  language: string,
  dark: boolean,
  signal: AbortSignal,
) {
  const key = JSON.stringify([language, dark, source]);
  const cached = diagrams.get(key);
  if (cached) return Promise.resolve(cached);
  return diagramQueue.run(async () => {
    const cached = diagrams.get(key);
    if (cached) return cached;
    checkAbort(signal);
    const staging = document.createElement("div");
    staging.className = "diagram-staging";
    staging.setAttribute("aria-hidden", "true");
    document.body.append(staging);
    try {
      let svg: string;
      previewMetrics.diagramRenders++;
      if (
        language !== "mermaid" &&
        /\w+\s*=>\s*(start|end|operation|condition|inputoutput|subroutine|parallel)/.test(
          source,
        )
      ) {
        const flowchart = (await import("flowchart.js")).default;
        checkAbort(signal);
        const diagram = flowchart.parse(source);
        try {
          diagram.drawSVG(staging, {
            "line-color": dark ? "#94a3b8" : "#64748b",
            "element-color": dark ? "#64748b" : "#64748b",
            "font-color": dark ? "#f8fafc" : "#334155",
            fill: dark ? "#131c2e" : "#ffffff",
            "font-size": 14,
            "line-width": 2,
          });
          const element = staging.querySelector("svg");
          if (!element) throw Error("Invalid diagram");
          element.setAttribute(
            "viewBox",
            `0 0 ${element.getAttribute("width")} ${element.getAttribute("height")}`,
          );
          svg = element.outerHTML;
        } finally {
          diagram.clean();
        }
      } else {
        const mermaid = (await loadMermaid(dark)).default;
        checkAbort(signal);
        const code =
          language !== "mermaid" && !/^\s*(?:flowchart|graph)\s/m.test(source)
            ? `flowchart TD\n${source}`
            : source;
        svg = (
          await mermaid.render(`diagram-${crypto.randomUUID()}`, code, staging)
        ).svg;
      }
      checkAbort(signal);
      const clean = DOMPurify.sanitize(svg, {
        USE_PROFILES: { html: true, svg: true, svgFilters: true },
        ADD_TAGS: ["foreignObject"],
      });
      const viewBox = new DOMParser()
        .parseFromString(clean, "image/svg+xml")
        .documentElement.getAttribute("viewBox")
        ?.trim()
        .split(/[\s,]+/)
        .map(Number);
      const result = { svg: clean, width: viewBox?.[2], height: viewBox?.[3] };
      diagrams.set(key, result, (source.length + clean.length) * 2);
      return result;
    } finally {
      staging.remove();
    }
  }, signal);
}
const DiagramContent = memo(function DiagramContent({
  source,
  language,
  standalone = false,
  onSize,
}: {
  source: string;
  language: string;
  standalone?: boolean;
  onSize?: (width: number, height: number) => void;
}) {
  usePreferences();
  const dark = useDarkTheme();
  const instance = useRef(`preview-${crypto.randomUUID()}`);
  const [result, setResult] = useState<DiagramResult & { state: string }>({
    svg: "",
    state: "loading",
  });
  const svg = useMemo(
    () => instantiateSvg(result.svg, instance.current),
    [result.svg],
  );
  useEffect(() => {
    if (result.width && result.height) onSize?.(result.width, result.height);
  }, [result, onSize]);
  useEffect(() => {
    const controller = new AbortController();
    setResult({ svg: "", state: "loading" });
    void renderDiagram(source, language, dark, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setResult({ ...value, state: "ready" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ svg: "", state: "error" });
      });
    return () => controller.abort();
  }, [source, language, dark]);
  return (
    <div
      className="markdown-diagram"
      data-diagram-state={result.state}
      aria-label={tr("{0} 图表", language)}
    >
      {result.svg ? (
        <div dangerouslySetInnerHTML={{ __html: svg }} />
      ) : standalone ? (
        result.state === "error" ? (
          <CircleAlert
            className="diagram-error"
            aria-label={tr("Mermaid 语法有误，双击编辑")}
          />
        ) : null
      ) : (
        <pre>
          <code>{source}</code>
        </pre>
      )}
    </div>
  );
});
export function Diagram(props: {
  source: string;
  language: string;
  standalone?: boolean;
  onSize?: (width: number, height: number) => void;
}) {
  const size = useRef(props.onSize);
  size.current = props.onSize;
  const handler = useRef((w: number, h: number) =>
    size.current?.(w, h),
  ).current;
  return (
    <PreviewBoundary allowTiny={props.standalone}>
      <DiagramContent
        source={props.source}
        language={props.language}
        standalone={props.standalone}
        onSize={props.onSize ? handler : undefined}
      />
    </PreviewBoundary>
  );
}
function MarkdownChunk(props: {
  children?: ReactNode;
  "data-preview-id"?: string;
  "data-preview-height"?: number;
  "data-preview-anchors"?: string;
}) {
  const id = props["data-preview-id"] || "";
  return (
    <PreviewBoundary
      key={id}
      chunk
      force={id.endsWith(":0")}
      estimate={Number(props["data-preview-height"]) || 240}
      cacheKey={id}
      anchors={props["data-preview-anchors"]}
    >
      {props.children}
    </PreviewBoundary>
  );
}
const baseMarkdownComponents: Components = {
  a: ({ children, ...props }) => (
    <a
      {...props}
      target={props.href?.startsWith("#") ? undefined : "_blank"}
      rel="noopener noreferrer"
      onClick={(event) => {
        if (!props.href?.startsWith("#")) return;
        let id: string;
        try {
          id = decodeURIComponent(props.href.slice(1));
        } catch {
          return;
        }
        if (!id) return;
        const markdown = event.currentTarget.closest(".markdown");
        const target = markdown?.querySelector<HTMLElement>(
          `#${CSS.escape(id)}`,
        );
        if (target) {
          event.preventDefault();
          target.scrollIntoView({ block: "nearest" });
          return;
        }
        const chunk = [
          ...(markdown?.querySelectorAll<HTMLElement>(
            "[data-preview-anchors]",
          ) || []),
        ].find((el) => {
          try {
            return JSON.parse(el.dataset.previewAnchors || "[]").includes(id);
          } catch {
            return false;
          }
        });
        if (chunk) {
          event.preventDefault();
          chunk.dispatchEvent(new Event("preview-reveal"));
          requestAnimationFrame(() =>
            markdown
              ?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
              ?.scrollIntoView({ block: "nearest" }),
          );
        }
      }}
    >
      {children}
    </a>
  ),
  pre: ({ children }) => {
    const code = Children.toArray(children)[0];
    if (isValidElement<{ className?: string; children?: string }>(code)) {
      const language = code.props.className
        ?.replace(/^language-/, "")
        .toLowerCase();
      if (
        language &&
        ["mermaid", "flowchart", "flowchart.js", "flow"].includes(language)
      )
        return (
          <Diagram
            source={String(code.props.children || "").trimEnd()}
            language={language}
          />
        );
      if (language)
        return (
          <CodePreview
            source={String(code.props.children || "")}
            language={language}
            className="markdown-code"
            lazy={false}
          />
        );
    }
    return <pre>{children}</pre>;
  },
  ...({ "markdown-chunk": MarkdownChunk } as Components),
};
const remarkPlugins = [remarkGfm, cachedMarkdownParser, remarkBareTaskListItems],
  defaultRehypePlugins = [rehypeTaskListLines, virtualMarkdownChunks],
  unvirtualizedRehypePlugins = [rehypeTaskListLines];

type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

const SKIP_HIGHLIGHT_TAGS = new Set(["script", "style", "svg", "mark"]);

function isDiagramCodeElement(node: HastNode): boolean {
  if (node.type !== "element" || node.tagName !== "code") return false;
  const cls = node.properties?.className;
  const list = Array.isArray(cls) ? cls : typeof cls === "string" ? [cls] : [];
  return list.some((c) => {
    const lang = String(c).replace(/^language-/, "").toLowerCase();
    return ["mermaid", "flowchart", "flowchart.js", "flow"].includes(lang);
  });
}

function createRehypeHighlight(query: string) {
  return () => (tree: HastNode) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const visit = (node: HastNode, skip: boolean) => {
      if (skip || !node.children?.length) return;
      if (
        node.type === "element" &&
        ((node.tagName && SKIP_HIGHLIGHT_TAGS.has(node.tagName)) ||
          isDiagramCodeElement(node))
      ) {
        return;
      }
      const next: HastNode[] = [];
      let changed = false;
      for (const child of node.children) {
        if (child.type === "text" && typeof child.value === "string") {
          const ranges = highlightRangesForText(child.value, trimmed);
          if (ranges.length === 0) {
            next.push(child);
            continue;
          }
          changed = true;
          let cursor = 0;
          for (const [start, end] of ranges) {
            if (start > cursor) {
              next.push({ type: "text", value: child.value.slice(cursor, start) });
            }
            next.push({
              type: "element",
              tagName: "mark",
              properties: { className: ["spotlight-mark"] },
              children: [{ type: "text", value: child.value.slice(start, end) }],
            });
            cursor = end;
          }
          if (cursor < child.value.length) {
            next.push({ type: "text", value: child.value.slice(cursor) });
          }
        } else {
          visit(child, false);
          next.push(child);
        }
      }
      if (changed) node.children = next;
    };
    visit(tree, false);
  };
}

export const Markdown = memo(function Markdown({
  children,
  onToggleTask,
  highlightQuery,
  virtualized = true,
}: {
  children: string;
  onToggleTask?: (line: number, checked: boolean) => void;
  highlightQuery?: string;
  virtualized?: boolean;
}) {
  const toggleTaskRef = useRef(onToggleTask);
  toggleTaskRef.current = onToggleTask;
  const interactive = Boolean(onToggleTask);
  const trimmedHighlight = highlightQuery?.trim() || "";
  const rehypePlugins = useMemo(() => {
    const base = virtualized ? defaultRehypePlugins : unvirtualizedRehypePlugins;
    if (!trimmedHighlight) return base;
    return [...base, createRehypeHighlight(trimmedHighlight)];
  }, [virtualized, trimmedHighlight]);
  const components = useMemo<Components>(
    () => ({
      ...baseMarkdownComponents,
      input: ({
        node: _node,
        type,
        checked,
        disabled: _disabled,
        className,
        ...props
      }) => {
        const rawLine = (props as Record<string, unknown>)["data-task-line"];
        const line =
          typeof rawLine === "string"
            ? Number.parseInt(rawLine, 10)
            : Number(rawLine);
        if (type === "checkbox" && Number.isInteger(line) && line > 0) {
          const isChecked = Boolean(checked);
          const mergedClass = [className, "markdown-task-checkbox"]
            .filter(Boolean)
            .join(" ");
          if (interactive) {
            return (
              <input
                {...props}
                type="checkbox"
                className={mergedClass}
                checked={isChecked}
                disabled={false}
                aria-label={tr("切换待办状态")}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onChange={(e) => toggleTaskRef.current?.(line, e.target.checked)}
              />
            );
          }
          return (
            <input
              {...props}
              type="checkbox"
              className={mergedClass}
              checked={isChecked}
              disabled
              readOnly
            />
          );
        }
        return (
          <input
            {...props}
            type={type}
            className={className}
            checked={checked}
            disabled={_disabled}
          />
        );
      },
    }),
    [interactive],
  );
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        skipHtml
        components={components}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
