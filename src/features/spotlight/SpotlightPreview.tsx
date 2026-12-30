import {
  Fragment,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Calculator,
  CalendarDays,
  ChevronRight,
  CloudSun,
  Code2,
  EyeOff,
  FileText,
  Folder,
  Image,
  ListTodo,
  LockKeyhole,
  Network,
  NotebookPen,
  Terminal,
  Workflow,
} from "../../shared/icons";
import {
  isMarkdownFile,
  isTextFile,
} from "../canvas/clipboard";
import {
  cardCategory,
  cardName,
  formatFileSize,
  type FileTreeCategory,
} from "../canvas/fileTreeData";
import { FlowchartPreview } from "../flowchart/Flowchart";
import { parseFlowchart } from "../flowchart/flowchartData";
import { t as tr } from "../../shared/i18n";
import {
  Diagram,
  Markdown,
} from "../editors/Markdown";
import { MindMap } from "../editors/MindMap";
import {
  parseMindMap,
  type MindNode,
} from "../editors/mindMapData";
import {
  parseMatterState,
  type ScheduleItem,
} from "../schedule/scheduleData";
import {
  type CalendarPresetSummary,
  type SpotlightScheduleEntry,
} from "./spotlightCalendar";
import {
  type SpotlightCommandDef,
  type SpotlightCommandIconKind,
} from "./spotlightCommands";
import {
  highlightRangesForText,
  type MatchRange,
  type SpotlightResult,
  type SpotlightSnippet,
} from "./spotlightSearch";
import {
  type SpotlightCalcResult,
  type SpotlightConversionQuery,
} from "./spotlightTools";
import { type SpotlightPlace } from "./spotlightWeather";
import type {
  Board,
  Card,
  GalleryImage,
} from "../../data";
import { languageForFile } from "../canvas/textFormats";
import { toolState } from "../tools/tools";
import { VSCodeIcon } from "../tools/VSCodeIcon";
import { type WeatherData } from "../tools/WeatherTool";

export type SpotlightCandidate =
  | {
      kind: "command";
      key: string;
      command: SpotlightCommandDef;
      score: number;
      nameMatches: MatchRange[];
      labelMatches: MatchRange[];
    }
  | {
      kind: "calc";
      key: string;
      calc: SpotlightCalcResult;
    }
  | {
      kind: "conversion";
      key: string;
      conversion: SpotlightConversionQuery;
      value?: number;
      unitRate?: number;
      rateDate?: string;
      stale?: boolean;
      loading?: boolean;
      error?: string;
    }
  | {
      kind: "weather";
      key: string;
      place: SpotlightPlace;
      data?: WeatherData;
      loading?: boolean;
      error?: string;
    }
  | {
      kind: "schedule-preset-summary";
      key: string;
      summary: CalendarPresetSummary;
    }
  | {
      kind: "schedule";
      key: string;
      entry: SpotlightScheduleEntry;
      score: number;
      titleMatches: MatchRange[];
      snippet?: SpotlightSnippet;
    }
  | {
      kind: "card";
      key: string;
      result: SpotlightResult;
    };

export function SpotlightCommandIcon({
  icon,
  size = 16,
}: {
  icon: SpotlightCommandIconKind;
  size?: number;
}) {
  switch (icon) {
    case "calendar":
      return <CalendarDays size={size} className="ft-icon ft-icon-matter" />;
    case "calc":
      return <Calculator size={size} className="ft-icon ft-icon-tool" />;
    case "conversion":
      return <ArrowLeftRight size={size} className="ft-icon ft-icon-tool" />;
    case "weather":
      return <CloudSun size={size} className="ft-icon ft-icon-tool" />;
    case "vscode":
      return <Code2 size={size} className="ft-icon ft-icon-app" />;
    case "iterm2":
      return <Terminal size={size} className="ft-icon ft-icon-app" />;
    default:
      return <SpotlightIcon category={icon} size={size} />;
  }
}

export function SpotlightCommandPreview({
  command,
  onUse,
  onSelectExample,
}: {
  command: SpotlightCommandDef;
  onUse?: () => void;
  onSelectExample: (example: string) => void;
}) {
  return (
    <>
      <div className="spotlight-preview-header">
        <div className="spotlight-preview-title-row">
          <SpotlightCommandIcon icon={command.icon} size={18} />
          <h3>/{command.name}</h3>
        </div>
        <div className="spotlight-preview-badges">
          <span className="spotlight-badge is-distance">
            {command.mode === "tool" ? tr("组件处理") : tr("按组件检索")}
          </span>
          <span className="spotlight-badge">{tr(command.label)}</span>
        </div>
      </div>
      <div className="spotlight-preview-card spotlight-command-preview">
        <p className="spotlight-command-desc">{tr(command.description)}</p>
        <div className="spotlight-command-section">
          <div className="spotlight-preview-muted">{tr("支持的参数")}</div>
          <div className="spotlight-command-syntax">
            <code>
              /{command.name} {tr(command.paramsHint)}
            </code>
          </div>
        </div>
        {command.aliases.length > 0 && (
          <div className="spotlight-command-section">
            <div className="spotlight-preview-muted">{tr("缩写 / 别名")}</div>
            <div className="spotlight-command-aliases">
              {command.aliases.map((alias) => (
                <button
                  key={alias}
                  type="button"
                  className="spotlight-example-btn"
                  onClick={() => onSelectExample(`/${alias} `)}
                >
                  /{alias}
                </button>
              ))}
            </div>
          </div>
        )}
        {command.examples.length > 0 && (
          <div className="spotlight-command-section">
            <div className="spotlight-preview-muted">{tr("示例")}</div>
            <div className="spotlight-command-aliases">
              {command.examples.map((example) => (
                <button
                  key={example}
                  type="button"
                  className="spotlight-example-btn"
                  onClick={() => onSelectExample(example)}
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {onUse && (
        <div className="spotlight-preview-cta">
          <button
            type="button"
            className="spotlight-jump-btn"
            onClick={onUse}
          >
            <ArrowUpRight size={14} />
            <span>{tr("使用命令")}</span>
          </button>
        </div>
      )}
    </>
  );
}

export function SpotlightIcon({
  category,
  card,
  size = 16,
}: {
  category: FileTreeCategory;
  card?: Card;
  size?: number;
}) {
  switch (category) {
    case "canvas":
      return <Folder size={size} className="ft-icon ft-icon-canvas" />;
    case "locked":
      return <LockKeyhole size={size} className="ft-icon ft-icon-locked" />;
    case "meeting":
      return <NotebookPen size={size} className="ft-icon ft-icon-meeting" />;
    case "todo":
      return <ListTodo size={size} className="ft-icon ft-icon-todo" />;
    case "image":
    case "gallery":
      return <Image size={size} className="ft-icon ft-icon-image" />;
    case "pdf":
      return <FileText size={size} className="ft-icon ft-icon-pdf" />;
    case "mindmap":
      return <Network size={size} className="ft-icon ft-icon-mindmap" />;
    case "flowchart":
      return <Workflow size={size} className="ft-icon ft-icon-flowchart" />;
    case "mermaid":
      return <Network size={size} className="ft-icon ft-icon-mermaid" />;
    case "matter":
      return <CalendarDays size={size} className="ft-icon ft-icon-matter" />;
    case "application":
      return card?.kind === "iterm2" ? (
        <Terminal size={size} className="ft-icon ft-icon-app" />
      ) : (
        <Code2 size={size} className="ft-icon ft-icon-app" />
      );
    case "tool":
      return card?.kind === "weather" ? (
        <CloudSun size={size} className="ft-icon ft-icon-tool" />
      ) : (
        <Calculator size={size} className="ft-icon ft-icon-tool" />
      );
    default:
      return <FileText size={size} className="ft-icon ft-icon-file" />;
  }
}

export function HighlightText({
  text,
  ranges,
}: {
  text: string;
  ranges: MatchRange[];
}): ReactNode {
  if (!ranges.length || !text) return text;
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < ranges.length; i++) {
    const [start, end] = ranges[i];
    if (start > cursor) {
      parts.push(
        <Fragment key={`t-${cursor}`}>{text.slice(cursor, start)}</Fragment>,
      );
    }
    parts.push(<mark key={`m-${start}-${i}`}>{text.slice(start, end)}</mark>);
    cursor = end;
  }
  if (cursor < text.length) {
    parts.push(<Fragment key={`t-${cursor}`}>{text.slice(cursor)}</Fragment>);
  }
  return parts;
}

export function QueryHighlight({ text, query }: { text: string; query: string }) {
  const ranges = useMemo(
    () => highlightRangesForText(text, query),
    [text, query],
  );
  return <HighlightText text={text} ranges={ranges} />;
}

export function SpotlightBlobImage({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  if (!url) return null;
  return <img src={url} alt={alt} />;
}

export function SpotlightGalleryItem({
  item,
  query,
}: {
  item: GalleryImage;
  query: string;
}) {
  return (
    <figure className="spotlight-gallery-item">
      <SpotlightBlobImage blob={item.blob} alt={item.title || tr("图片")} />
      <figcaption title={item.title || tr("图片")}>
        <QueryHighlight text={item.title || tr("图片")} query={query} />
      </figcaption>
    </figure>
  );
}

export function collectMindMatches(node: MindNode, query: string, out: string[]) {
  const q = query.trim();
  if (!q) return;
  if (node.text && highlightRangesForText(node.text, q).length > 0) {
    out.push(node.text);
  }
  if (node.edgeLabel && highlightRangesForText(node.edgeLabel, q).length > 0) {
    out.push(node.edgeLabel);
  }
  for (const child of node.children) {
    collectMindMatches(child, q, out);
  }
}

export function distanceBadgeText(distance: number): string {
  if (distance === 0) return tr("当前画布");
  return tr("距离 {0}", distance);
}

export function isExecutableApp(card: Card): boolean {
  return (
    (card.kind === "iterm2" || card.kind === "vscode") &&
    !card.locked &&
    !card.masked
  );
}

export function scheduleToneClass(item: ScheduleItem): string {
  if (item.tone === "danger") return "is-danger";
  if (item.tone === "info") return "is-info";
  if (item.tone === "note" || item.tone === "muted") return "is-note";
  return "is-normal";
}

export function collectTextBlobs(root: Board): { id: string; blob: Blob }[] {
  const targets: { id: string; blob: Blob }[] = [];
  const visit = (board: Board) => {
    for (const card of board.cards) {
      if (card.locked || card.masked) continue;
      if (card.kind === "file" && card.blob && isTextFile(card)) {
        targets.push({ id: card.id, blob: card.blob });
      }
      if (card.kind === "canvas" && card.canvas) {
        visit(card.canvas);
      }
    }
  };
  visit(root);
  return targets;
}

export const MAX_PREVIEW_TEXT = 12000;
export const MAX_SEARCH_DECODE_BYTES = 64 * 1024;

export function SpotlightDiagramMatches({
  lines,
  query,
}: {
  lines: string[];
  query: string;
}) {
  const matched = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const out: string[] = [];
    for (const line of lines) {
      if (line && highlightRangesForText(line, trimmed).length > 0) {
        out.push(line);
      }
      if (out.length >= 24) break;
    }
    return out;
  }, [lines, query]);

  if (!matched.length) return null;
  return (
    <div className="spotlight-diagram-matches">
      <div className="spotlight-preview-muted">{tr("匹配内容")}</div>
      <ul className="spotlight-chip-list">
        {matched.map((text, idx) => (
          <li key={`${idx}-${text.slice(0, 12)}`}>
            <QueryHighlight text={text} query={query} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SpotlightCardPreviewBody({
  result,
  query,
}: {
  result: SpotlightResult;
  query: string;
}) {
  const { card, category } = result;
  const textBody =
    result.resolvedText !== undefined ? result.resolvedText : card.text;

  if (card.locked) {
    return (
      <div className="spotlight-preview-protected">
        <LockKeyhole size={26} />
        <p>{tr("此组件已加密锁定，解锁后可查看内容。")}</p>
      </div>
    );
  }
  if (card.masked) {
    return (
      <div className="spotlight-preview-protected">
        <EyeOff size={26} />
        <p>{tr("此组件已开启遮罩保护，请在画布中取消遮罩后查看内容。")}</p>
      </div>
    );
  }
  if (category === "canvas") {
    const children = card.canvas?.cards || [];
    return (
      <div className="spotlight-preview-canvas">
        <p className="spotlight-preview-muted">
          {children.length > 0
            ? tr("包含 {0} 个子组件", children.length)
            : tr("空子画布")}
        </p>
        {children.length > 0 && (
          <ul className="spotlight-canvas-children">
            {children.slice(0, 12).map((child) => {
              const cat = cardCategory(child);
              const name = cardName(child, cat);
              return (
                <li key={child.id}>
                  <SpotlightIcon category={cat} card={child} size={14} />
                  <span>
                    <QueryHighlight text={name} query={query} />
                  </span>
                </li>
              );
            })}
            {children.length > 12 && (
              <li className="spotlight-preview-muted">
                {tr("其余 {0} 项…", children.length - 12)}
              </li>
            )}
          </ul>
        )}
      </div>
    );
  }
  if (category === "image") {
    return (
      <div className="spotlight-preview-image">
        {card.blob ? (
          <>
            <SpotlightBlobImage blob={card.blob} alt={result.title} />
            <div className="spotlight-image-meta">
              <span>{result.title}</span>
              {card.blob.size > 0 && (
                <span>{formatFileSize(card.blob.size)}</span>
              )}
            </div>
          </>
        ) : (
          <p className="spotlight-preview-muted">{tr("暂无图片预览")}</p>
        )}
      </div>
    );
  }
  if (category === "gallery") {
    const images = card.gallery || [];
    if (!images.length) {
      return <p className="spotlight-preview-muted">{tr("图集暂无图片")}</p>;
    }
    return (
      <div className="spotlight-gallery-grid">
        {images.slice(0, 12).map((img) => (
          <SpotlightGalleryItem key={img.id} item={img} query={query} />
        ))}
      </div>
    );
  }
  if (category === "todo") {
    const tasks = card.tasks || [];
    const done = tasks.filter((t) => t.done).length;
    const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
    return (
      <div className="spotlight-preview-todo">
        <div className="spotlight-todo-progress">
          <span>{tr("已完成 {0}/{1}", done, tasks.length)}</span>
          <div className="spotlight-progress-track" aria-hidden="true">
            <span style={{ width: `${pct}%` }} />
          </div>
          <span className="spotlight-preview-muted">{pct}%</span>
        </div>
        {tasks.length > 0 ? (
          <ul className="spotlight-todo-list">
            {tasks.map((task) => (
              <li key={task.id} className={task.done ? "is-done" : undefined}>
                <span aria-hidden="true">{task.done ? "☑" : "☐"}</span>
                <span>
                  <QueryHighlight
                    text={task.text || tr("未命名任务")}
                    query={query}
                  />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="spotlight-preview-muted">{tr("暂无待办项")}</p>
        )}
      </div>
    );
  }
  if (category === "mindmap") {
    try {
      const data = parseMindMap(card.text);
      const matched: string[] = [];
      collectMindMatches(data.root, query, matched);
      return (
        <div className="spotlight-preview-diagram">
          <div className="spotlight-diagram-stage is-mindmap">
            <MindMap text={card.text} />
          </div>
          <SpotlightDiagramMatches lines={matched} query={query} />
        </div>
      );
    } catch {
      return (
        <p className="spotlight-preview-muted">{tr("无法解析思维导图内容")}</p>
      );
    }
  }
  if (category === "flowchart") {
    try {
      const data = parseFlowchart(card.text);
      const lines = [
        ...data.nodes.map((n) => n.label || n.shape),
        ...data.edges.map((e) => e.label || "").filter(Boolean),
      ];
      return (
        <div className="spotlight-preview-diagram">
          <div className="spotlight-diagram-stage is-flowchart">
            <FlowchartPreview text={card.text} />
          </div>
          <SpotlightDiagramMatches lines={lines} query={query} />
        </div>
      );
    } catch {
      return (
        <p className="spotlight-preview-muted">{tr("无法解析流程图内容")}</p>
      );
    }
  }
  if (
    category === "mermaid" ||
    (category === "file" && languageForFile(card.title) === "mermaid")
  ) {
    const src = category === "mermaid" ? card.text : textBody;
    return (
      <div className="spotlight-preview-diagram">
        <div className="spotlight-diagram-stage is-mermaid">
          <Diagram source={src} language="mermaid" standalone />
        </div>
        <SpotlightDiagramMatches
          lines={src.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)}
          query={query}
        />
      </div>
    );
  }
  if (category === "application") {
    if (card.kind === "vscode") {
      return (
        <div className="spotlight-preview-app">
          <div className="vscode-pill spotlight-vscode-pill">
            <VSCodeIcon />
            <span>
              <QueryHighlight text={card.text} query={query} />
            </span>
          </div>
          <p className="spotlight-preview-muted">
            {tr("按 Enter 默认在 VS Code 中打开")}
          </p>
        </div>
      );
    }
    const lines = card.text.split("\n");
    return (
      <div className="spotlight-preview-app">
        <div className="app-terminal spotlight-terminal">
          <div className="app-terminal-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <pre>
            <code>
              {lines.map((line, index) => (
                <span className="app-terminal-line" key={index}>
                  <ChevronRight
                    className="app-terminal-prompt"
                    size={14}
                    aria-hidden="true"
                  />
                  <span>
                    <QueryHighlight text={line} query={query} />
                    {index < lines.length - 1 ? "\n" : ""}
                  </span>
                </span>
              ))}
            </code>
          </pre>
        </div>
        <p className="spotlight-preview-muted">
          {tr("按 Enter 默认执行此命令")}
        </p>
      </div>
    );
  }
  if (category === "matter") {
    const matter = parseMatterState(card.text);
    const done = Boolean(matter.completedDates?.includes(matter.date));
    return (
      <div className="spotlight-preview-matter">
        <div className="spotlight-matter-meta">
          <span>{matter.date}</span>
          {matter.time && <span>{matter.time}</span>}
          {done && <span className="spotlight-status-tag">{tr("已完成")}</span>}
        </div>
        <div className="spotlight-matter-title">
          <QueryHighlight text={matter.title || tr("事项")} query={query} />
        </div>
        {matter.details && (
          <pre className="spotlight-preview-text">
            <QueryHighlight text={matter.details} query={query} />
          </pre>
        )}
      </div>
    );
  }
  if (category === "pdf") {
    return (
      <div className="spotlight-preview-doc">
        <SpotlightIcon category={category} card={card} size={28} />
        <div>
          <strong>{result.title}</strong>
          <p className="spotlight-preview-muted">
            {[
              result.typeLabel,
              formatFileSize(card.blob?.size),
              card.pdfPage ? tr("第 {0} 页", card.pdfPage) : "",
              card.slidePage ? tr("第 {0} 页", card.slidePage) : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </div>
    );
  }
  if (category === "meeting") {
    const attendees = card.meeting?.attendees || [];
    const previewMd = textBody.slice(0, MAX_PREVIEW_TEXT);
    return (
      <div className="spotlight-preview-meeting">
        {card.meeting && (card.meeting.topic || attendees.length > 0 || card.meeting.date) && (
          <div className="spotlight-meeting-meta">
            {card.meeting.topic && (
              <div>
                <span className="spotlight-preview-muted">{tr("会议主题")}</span>
                <strong>
                  <QueryHighlight text={card.meeting.topic} query={query} />
                </strong>
              </div>
            )}
            {card.meeting.date && (
              <div>
                <span className="spotlight-preview-muted">{tr("时间")}</span>
                <span>
                  {[card.meeting.date, card.meeting.time]
                    .filter(Boolean)
                    .join(" ")}
                </span>
              </div>
            )}
            {attendees.length > 0 && (
              <div>
                <span className="spotlight-preview-muted">{tr("参会人员")}</span>
                <span>
                  <QueryHighlight text={attendees.join("、")} query={query} />
                </span>
              </div>
            )}
          </div>
        )}
        {previewMd.trim() ? (
          <div className="spotlight-preview-markdown">
            <Markdown highlightQuery={query} virtualized={false}>
              {previewMd}
            </Markdown>
          </div>
        ) : (
          <p className="spotlight-preview-muted">{tr("暂无内容")}</p>
        )}
      </div>
    );
  }
  if (category === "file" && isMarkdownFile(card) && textBody.trim()) {
    const previewMd = textBody.slice(0, MAX_PREVIEW_TEXT);
    return (
      <div className="spotlight-preview-markdown">
        <Markdown highlightQuery={query} virtualized={false}>
          {previewMd}
        </Markdown>
        {textBody.length > MAX_PREVIEW_TEXT && (
          <p className="spotlight-preview-muted">…</p>
        )}
      </div>
    );
  }
  if (category === "tool") {
    const state = toolState(card.text);
    const lines = [
      state.city ? `${tr("城市")}: ${state.city}` : "",
      state.expression ? `${tr("表达式")}: ${state.expression}` : "",
      state.amount
        ? `${state.amount} ${state.from || ""} → ${state.to || ""}`
        : "",
    ].filter(Boolean);
    return lines.length > 0 ? (
      <pre className="spotlight-preview-text is-mono">
        <QueryHighlight text={lines.join("\n")} query={query} />
      </pre>
    ) : (
      <p className="spotlight-preview-muted">{tr("工具组件")}</p>
    );
  }
  if (textBody && textBody.trim()) {
    const truncated = textBody.length > MAX_PREVIEW_TEXT;
    return (
      <pre className="spotlight-preview-text">
        <QueryHighlight
          text={truncated ? textBody.slice(0, MAX_PREVIEW_TEXT) : textBody}
          query={query}
        />
        {truncated ? "\n…" : ""}
      </pre>
    );
  }
  return (
    <p className="spotlight-preview-muted">
      {formatFileSize(card.blob?.size) || tr("暂无可预览内容")}
    </p>
  );
}
