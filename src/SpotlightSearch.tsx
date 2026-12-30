import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Bot,
  Box,
  Calculator,
  CalendarDays,
  ChevronRight,
  CloudSun,
  Code2,
  Copy,
  EyeOff,
  FileText,
  Folder,
  Image,
  LayoutGrid,
  ListTodo,
  LockKeyhole,
  Monitor,
  Network,
  NotebookPen,
  PanelsTopLeft,
  Pin,
  Play,
  Plus,
  RotateCw,
  Search,
  Terminal,
  Workflow,
  X,
} from "./icons";
import { isMarkdownFile, isTextFile } from "./clipboard";
import {
  cardCategory,
  cardName,
  formatFileSize,
  type FileTreeCategory,
} from "./fileTreeData";
import { FlowchartPreview } from "./Flowchart";
import { parseFlowchart } from "./flowchartData";
import { locale, t as tr, usePreferences } from "./i18n";
import { Diagram, Markdown } from "./Markdown";
import { MindMap } from "./MindMap";
import { parseMindMap, type MindNode } from "./mindMapData";
import { ModalBackdrop } from "./ModalBackdrop";
import { customColor, surfaceColor } from "./presentation";
import { readPreviewText } from "./previewCache";
import {
  formatReimbursementAmount,
  formatRepeatSummary,
  parseMatterState,
  REIMBURSEMENT_STATUS_LABELS,
  REIMBURSEMENT_STATUSES,
  type ScheduleItem,
} from "./scheduleData";
import {
  collectSpotlightScheduleEntries,
  formatDaysCount,
  formatSchedulePath,
  importanceRank,
  nearestOccurrenceDate,
  parseCalendarQuery,
  queryCalendarEntries,
  queryCalendarPresetSummary,
  relativeDateBadge,
  scheduleToneLabel,
  type CalendarPresetSummary,
  type SpotlightScheduleEntry,
} from "./spotlightCalendar";
import {
  computeInlineCompletion,
  matchSlashCommands,
  parseSlashInput,
  type SpotlightCommandDef,
  type SpotlightCommandIconKind,
} from "./spotlightCommands";
import {
  collectSpotlightItems,
  cropSnippet,
  fuzzyMatchLine,
  highlightRangesForText,
  mergeRanges,
  searchSpotlight,
  type MatchRange,
  type SpotlightResult,
  type SpotlightSnippet,
} from "./spotlightSearch";
import {
  conversionUnitDisplay,
  evaluateSpotlightCalc,
  formatConversionOutput,
  parseConversionQuery,
  type SpotlightCalcResult,
  type SpotlightConversionQuery,
} from "./spotlightTools";
import {
  geocodeSpotlightPlace,
  matchBuiltinPlace,
  shouldGeocodePlace,
  type SpotlightPlace,
} from "./spotlightWeather";
import type { Board, Card, GalleryImage } from "./storage";
import { languageForFile } from "./textFormats";
import { isPrivateSession } from "./privateSession";
import { readToolCache, saveToolCache, toolJson } from "./toolData";
import {
  convertValue,
  fetchCurrencyRates,
  toolState,
  validCurrencyRates,
  type CurrencyRates,
} from "./tools";
import { VSCodeIcon } from "./VSCodeIcon";
import {
  Forecast,
  condition,
  degrees,
  validWeather,
  type WeatherData,
} from "./WeatherTool";

const LAST_SPOTLIGHT_QUERY_KEY = "yua-tool:spotlight-last-query";
let lastSpotlightQueryMemory = "";

function readLastSpotlightQuery(): string {
  if (lastSpotlightQueryMemory) return lastSpotlightQueryMemory;
  try {
    if (!isPrivateSession()) {
      return localStorage.getItem(LAST_SPOTLIGHT_QUERY_KEY) || "";
    }
  } catch {
    /* Storage can be unavailable. */
  }
  return "";
}

function saveLastSpotlightQuery(value: string): void {
  lastSpotlightQueryMemory = value;
  try {
    if (!isPrivateSession()) {
      if (value) {
        localStorage.setItem(LAST_SPOTLIGHT_QUERY_KEY, value);
      } else {
        localStorage.removeItem(LAST_SPOTLIGHT_QUERY_KEY);
      }
    }
  } catch {
    /* Storage can be unavailable. */
  }
}

type SpotlightCandidate =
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

function SpotlightCommandIcon({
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

function SpotlightCommandPreview({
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

function SpotlightIcon({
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
    case "xlsx":
      return <LayoutGrid size={size} className="ft-icon ft-icon-xlsx" />;
    case "pptx":
      return <Monitor size={size} className="ft-icon ft-icon-pptx" />;
    case "pdf":
      return <FileText size={size} className="ft-icon ft-icon-pdf" />;
    case "docx":
      return <FileText size={size} className="ft-icon ft-icon-docx" />;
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

function HighlightText({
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

function QueryHighlight({ text, query }: { text: string; query: string }) {
  const ranges = useMemo(
    () => highlightRangesForText(text, query),
    [text, query],
  );
  return <HighlightText text={text} ranges={ranges} />;
}

function SpotlightBlobImage({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  if (!url) return null;
  return <img src={url} alt={alt} />;
}

function SpotlightGalleryItem({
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

function collectMindMatches(node: MindNode, query: string, out: string[]) {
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

function distanceBadgeText(distance: number): string {
  if (distance === 0) return tr("当前画布");
  return tr("距离 {0}", distance);
}

function isExecutableApp(card: Card): boolean {
  return (
    (card.kind === "iterm2" || card.kind === "vscode") &&
    !card.locked &&
    !card.masked
  );
}

function scheduleToneClass(item: ScheduleItem): string {
  if (item.tone === "danger") return "is-danger";
  if (item.tone === "info") return "is-info";
  if (item.tone === "note" || item.tone === "muted") return "is-note";
  return "is-normal";
}

function collectTextBlobs(root: Board): { id: string; blob: Blob }[] {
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

const MAX_PREVIEW_TEXT = 12000;
const MAX_SEARCH_DECODE_BYTES = 64 * 1024;

function SpotlightDiagramMatches({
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

function SpotlightCardPreviewBody({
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
  if (
    category === "pdf" ||
    category === "docx" ||
    category === "xlsx" ||
    category === "pptx"
  ) {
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

function searchGeneralSchedule(
  root: Board,
  rawQuery: string,
  now: Date,
): SpotlightCandidate[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];
  const tokens = trimmed
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return [];

  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const rawList = collectSpotlightScheduleEntries(root, now, {
    includeMatters: false,
  });
  const candidates: SpotlightCandidate[] = [];

  for (const rec of rawList) {
    const { item } = rec;
    const titleText = item.title || tr("未命名日程");
    const detailLines = [
      ...(item.details || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
      [item.date, item.time].filter(Boolean).join(" "),
    ].filter(Boolean);

    let titleScore = 0;
    let contentScore = 0;
    let titleHit = false;
    const titleMatches: MatchRange[] = [];
    let bestLineIdx = -1;
    let bestLineScore = -1;
    let bestLineRanges: MatchRange[] = [];
    let matchedAll = true;

    for (const token of tokens) {
      const tMatch = fuzzyMatchLine(titleText, token, false);
      let lineHit: { score: number; ranges: MatchRange[] } | null = null;
      let lineIdx = -1;
      for (let i = 0; i < detailLines.length; i++) {
        const m = fuzzyMatchLine(detailLines[i], token, true);
        if (m && (!lineHit || m.score > lineHit.score)) {
          lineHit = m;
          lineIdx = i;
        }
      }
      if (!tMatch && !lineHit) {
        matchedAll = false;
        break;
      }
      if (tMatch) {
        titleHit = true;
        titleScore += tMatch.score;
        titleMatches.push(...tMatch.ranges);
      }
      if (lineHit && lineIdx >= 0) {
        contentScore += lineHit.score;
        if (lineHit.score > bestLineScore) {
          bestLineScore = lineHit.score;
          bestLineIdx = lineIdx;
          bestLineRanges = lineHit.ranges;
        }
      }
    }

    if (!matchedAll) continue;

    const occurrenceDate = nearestOccurrenceDate(item, todayIso);
    const [oy, om, od] = occurrenceDate.split("-").map(Number);
    const [ty, tm, td] = todayIso.split("-").map(Number);
    const deltaDays = Math.round(
      (Date.UTC(oy, om - 1, od) - Date.UTC(ty, tm - 1, td)) / 86400000,
    );

    const entry: SpotlightScheduleEntry = {
      key: `schedule:${item.id}:${occurrenceDate}`,
      source: "schedule",
      item,
      occurrenceDate,
      deltaDays,
      importanceRank: importanceRank(item.tone),
      completed: Boolean(item.completedDates?.includes(occurrenceDate)),
      displayPath: formatSchedulePath(titleText),
    };

    const exactTitleBonus =
      titleText.trim().toLowerCase() === trimmed.toLowerCase()
        ? 400
        : titleText.toLowerCase().includes(trimmed.toLowerCase())
          ? 120
          : 0;
    const score =
      (titleHit ? titleScore * 2 + 150 + contentScore * 0.4 : contentScore) +
      exactTitleBonus;

    const snippet =
      bestLineIdx >= 0
        ? cropSnippet(detailLines[bestLineIdx], bestLineRanges)
        : item.details?.trim()
          ? { text: item.details.trim().slice(0, 90), matches: [] }
          : {
              text: [occurrenceDate, item.time].filter(Boolean).join(" "),
              matches: [],
            };

    candidates.push({
      kind: "schedule",
      key: entry.key,
      entry,
      score,
      titleMatches: mergeRanges(titleMatches),
      snippet,
    });
  }

  return candidates;
}

export function SpotlightSearch({
  root,
  activePath,
  now,
  onClose,
  onSelect,
  onExecuteApplication,
  onOpenScheduleDate,
  onAddWeatherCard,
  onAddCalculatorCard,
  onNotify,
}: {
  root: Board;
  activePath: string[];
  now?: Date;
  onClose: () => void;
  onSelect: (result: SpotlightResult) => void;
  onExecuteApplication?: (card: Card) => void;
  onOpenScheduleDate?: (dateIso: string) => void;
  onAddWeatherCard?: (place: SpotlightPlace) => void;
  onAddCalculatorCard?: (expression: string) => void;
  onNotify?: (message: string) => void;
}) {
  const { language } = usePreferences();
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const previewCardRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const [query, setQuery] = useState(() => readLastSpotlightQuery());
  const [activeIndex, setActiveIndex] = useState(0);
  const [decodedTexts, setDecodedTexts] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [currencyState, setCurrencyState] = useState<{
    base: string;
    data?: CurrencyRates;
    stale?: boolean;
    loading: boolean;
    error?: string;
  }>({ base: "", loading: false });
  const [geocodedPlace, setGeocodedPlace] = useState<{
    query: string;
    place: SpotlightPlace | null;
  }>({ query: "", place: null });
  const [weatherState, setWeatherState] = useState<{
    key: string;
    data?: WeatherData;
    loading: boolean;
    error?: string;
  }>({ key: "", loading: false });
  const [weatherRefresh, setWeatherRefresh] = useState(0);

  const effectiveNow = useMemo(() => now ?? new Date(), [now]);

  // Decode unlocked/unmasked text/markdown/meeting file blobs so content search & preview work
  useEffect(() => {
    const controller = new AbortController();
    const targets = collectTextBlobs(root);
    if (!targets.length) {
      setDecodedTexts(new Map());
      return () => controller.abort();
    }
    void Promise.all(
      targets.map(async ({ id, blob }) => {
        try {
          const text = await readPreviewText(
            blob,
            MAX_SEARCH_DECODE_BYTES,
            controller.signal,
          );
          return [id, text] as const;
        } catch {
          return null;
        }
      }),
    ).then((pairs) => {
      if (controller.signal.aborted) return;
      const next = new Map<string, string>();
      for (const pair of pairs) {
        if (pair) next.set(pair[0], pair[1]);
      }
      setDecodedTexts(next);
    });
    return () => controller.abort();
  }, [root]);

  const slashState = useMemo(() => parseSlashInput(query), [query]);
  const isCommandPicker = slashState?.phase === "command-picker";
  const activeSlash =
    slashState?.phase === "command-active" ? slashState : null;
  const activeToolCmd =
    activeSlash && activeSlash.command.mode === "tool"
      ? activeSlash.command
      : null;
  const activeFilterCmd =
    activeSlash && activeSlash.command.mode === "filter"
      ? activeSlash.command
      : null;

  const calcResult = useMemo(() => {
    if (slashState) {
      return activeSlash && activeToolCmd?.name === "calc"
        ? evaluateSpotlightCalc(activeSlash.arg, { explicit: true })
        : null;
    }
    return evaluateSpotlightCalc(query);
  }, [query, slashState, activeSlash, activeToolCmd]);

  const conversionQuery = useMemo(() => {
    if (slashState) {
      return activeSlash &&
        (activeToolCmd?.name === "convert" || activeToolCmd?.name === "calc")
        ? parseConversionQuery(activeSlash.arg)
        : null;
    }
    return parseConversionQuery(query);
  }, [query, slashState, activeSlash, activeToolCmd]);

  const calendarQuery = useMemo(() => {
    if (slashState) {
      if (!activeSlash || activeToolCmd?.name !== "calendar") return null;
      return parseCalendarQuery(
        activeSlash.arg ? `calendar ${activeSlash.arg}` : "calendar",
        effectiveNow,
      );
    }
    return parseCalendarQuery(query, effectiveNow);
  }, [query, slashState, activeSlash, activeToolCmd, effectiveNow]);

  const builtinWeather = useMemo(() => {
    if (slashState) {
      return activeSlash && activeToolCmd?.name === "weather"
        ? matchBuiltinPlace(activeSlash.arg, { forceExplicit: true })
        : null;
    }
    return matchBuiltinPlace(query);
  }, [query, slashState, activeSlash, activeToolCmd]);

  const geocodeIntent = useMemo(() => {
    if (slashState) {
      if (!activeSlash || activeToolCmd?.name !== "weather") return null;
      if (builtinWeather) return null;
      return shouldGeocodePlace(activeSlash.arg, { forceExplicit: true });
    }
    if (calendarQuery?.mode === "calendar-command") return null;
    if (builtinWeather) return null;
    return shouldGeocodePlace(query);
  }, [slashState, activeSlash, activeToolCmd, calendarQuery, builtinWeather, query]);

  const weatherQueryKey =
    slashState?.phase === "command-active" && activeToolCmd?.name === "weather"
      ? slashState.arg
      : query.trim();

  // Fetch currency exchange rates when a currency conversion is detected
  useEffect(() => {
    if (conversionQuery?.mode !== "currency") return;
    const base = conversionQuery.from;
    if (base === conversionQuery.to) return;
    const controller = new AbortController();
    setCurrencyState((prev) =>
      prev.base === base && prev.data
        ? { ...prev, loading: false, error: undefined }
        : { base, loading: true },
    );
    fetchCurrencyRates(base, controller.signal)
      .then(({ data, stale }) => {
        if (!controller.signal.aborted) {
          setCurrencyState({ base, data, stale, loading: false });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCurrencyState({
            base,
            loading: false,
            error: tr("暂时无法获取汇率"),
          });
        }
      });
    return () => controller.abort();
  }, [conversionQuery?.mode, conversionQuery?.from, conversionQuery?.to]);

  // Debounced geocoding for place names not in the builtin table
  useEffect(() => {
    if (!geocodeIntent) {
      setGeocodedPlace({ query: "", place: null });
      return;
    }
    const controller = new AbortController();
    const q = geocodeIntent.placeQuery;
    const timer = window.setTimeout(() => {
      geocodeSpotlightPlace(q, language, geocodeIntent.explicit, controller.signal)
        .then((place) => {
          if (!controller.signal.aborted) {
            setGeocodedPlace({ query: weatherQueryKey, place });
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setGeocodedPlace({ query: weatherQueryKey, place: null });
          }
        });
    }, 240);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    geocodeIntent?.placeQuery,
    geocodeIntent?.explicit,
    language,
    weatherQueryKey,
  ]);

  const resolvedWeatherPlace = useMemo(() => {
    if (calendarQuery?.mode === "calendar-command") return null;
    if (slashState && activeToolCmd?.name !== "weather") return null;
    if (builtinWeather) return builtinWeather.place;
    if (
      geocodeIntent &&
      geocodedPlace.query === weatherQueryKey &&
      geocodedPlace.place
    ) {
      return geocodedPlace.place;
    }
    return null;
  }, [
    calendarQuery,
    slashState,
    activeToolCmd,
    builtinWeather,
    geocodeIntent,
    geocodedPlace,
    weatherQueryKey,
  ]);

  // Fetch Open-Meteo forecast for the resolved place (reusing WeatherTool cache)
  useEffect(() => {
    if (!resolvedWeatherPlace) return;
    const lat = resolvedWeatherPlace.latitude;
    const lon = resolvedWeatherPlace.longitude;
    const key = `weather:${lat.toFixed(3)}:${lon.toFixed(3)}`;
    const stored = readToolCache<WeatherData>(key);
    const cached = validWeather(stored?.data) ? stored : undefined;

    if (!weatherRefresh && cached && Date.now() - cached.saved < 1800000) {
      setWeatherState({ key, data: cached.data, loading: false });
      return;
    }

    const controller = new AbortController();
    setWeatherState({ key, data: cached?.data, loading: true });
    toolJson(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day&hourly=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=6&timezone=auto`,
      controller.signal,
    )
      .then((data) => {
        if (!validWeather(data)) throw Error("天气数据无效");
        if (!controller.signal.aborted) {
          saveToolCache(key, data);
          setWeatherState({ key, data, loading: false });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setWeatherState({
            key,
            data: cached?.data,
            loading: false,
            error: cached
              ? tr("离线缓存，数据可能已过期")
              : tr("暂时无法获取天气"),
          });
        }
      });
    return () => controller.abort();
  }, [resolvedWeatherPlace, weatherRefresh]);

  const items = useMemo(
    () => collectSpotlightItems(root, activePath, decodedTexts),
    [root, activePath, decodedTexts],
  );
  const cardResults = useMemo(() => {
    if (slashState) {
      if (
        slashState.phase === "command-active" &&
        activeFilterCmd?.matchesItem
      ) {
        const filtered = items.filter(activeFilterCmd.matchesItem);
        return searchSpotlight(filtered, slashState.arg);
      }
      return [];
    }
    return searchSpotlight(items, query);
  }, [items, query, slashState, activeFilterCmd]);

  const effectiveHighlightQuery = useMemo(() => {
    if (slashState?.phase === "command-active") {
      if (activeToolCmd?.name === "calendar") {
        return calendarQuery?.keyword || "";
      }
      return slashState.arg;
    }
    if (calendarQuery?.mode === "calendar-command") {
      return calendarQuery.keyword;
    }
    return query;
  }, [slashState, activeToolCmd, calendarQuery, query]);

  const candidates = useMemo<SpotlightCandidate[]>(() => {
    const trimmed = query.trim();

    if (slashState?.phase === "command-picker") {
      return matchSlashCommands(slashState.rawToken).map((m) => ({
        kind: "command",
        key: `cmd:${m.command.name}`,
        command: m.command,
        score: m.score,
        nameMatches: m.nameMatches,
        labelMatches: m.labelMatches,
      }));
    }

    if (slashState?.phase === "command-unknown") {
      return [];
    }

    // Explicit `calendar` command (or `/calendar` / `/cal`)
    if (calendarQuery?.mode === "calendar-command") {
      if (calendarQuery.presetQuery) {
        const summary = queryCalendarPresetSummary(
          root,
          calendarQuery.presetQuery,
          effectiveNow,
          locale(),
        );
        const entryCandidates: SpotlightCandidate[] = summary.entries.map(
          (entry) => ({
            kind: "schedule",
            key: entry.key,
            entry,
            score: 900,
            titleMatches: [],
            snippet: entry.item.details?.trim()
              ? {
                  text: entry.item.details.trim().slice(0, 90),
                  matches: [],
                }
              : undefined,
          }),
        );
        return [
          {
            kind: "schedule-preset-summary",
            key: `preset:${summary.kind}:${summary.monthIso}`,
            summary,
          },
          ...entryCandidates,
        ];
      }
      const entries = queryCalendarEntries(root, calendarQuery, effectiveNow);
      return entries.map((entry) => ({
        kind: "schedule",
        key: entry.key,
        entry,
        score: 1000,
        titleMatches: calendarQuery.keyword
          ? highlightRangesForText(entry.item.title, calendarQuery.keyword)
          : [],
        snippet: entry.item.details?.trim()
          ? {
              text: entry.item.details.trim().slice(0, 90),
              matches: calendarQuery.keyword
                ? highlightRangesForText(
                    entry.item.details.trim().slice(0, 90),
                    calendarQuery.keyword,
                  )
                : [],
            }
          : undefined,
      }));
    }

    const buildConversionCandidate = (): SpotlightCandidate | null => {
      if (!conversionQuery) return null;
      if (conversionQuery.mode === "currency") {
        const sameUnit = conversionQuery.from === conversionQuery.to;
        const stored =
          !sameUnit && currencyState.base !== conversionQuery.from
            ? readToolCache<CurrencyRates>("rates:" + conversionQuery.from)
            : undefined;
        const cachedRates =
          stored && validCurrencyRates(stored.data, conversionQuery.from)
            ? stored.data
            : undefined;
        const matchedRates =
          currencyState.base === conversionQuery.from
            ? currencyState.data
            : cachedRates;
        const rate = sameUnit
          ? 1
          : matchedRates?.rates[conversionQuery.to];
        const value =
          rate !== undefined
            ? convertValue(
                "currency",
                conversionQuery.amount,
                conversionQuery.from,
                conversionQuery.to,
                rate,
              )
            : undefined;
        return {
          kind: "conversion",
          key: `conv:${conversionQuery.rawExpression}`,
          conversion: conversionQuery,
          value,
          unitRate: rate,
          rateDate: matchedRates?.date,
          stale:
            currencyState.base === conversionQuery.from
              ? currencyState.stale
              : Boolean(
                  cachedRates && stored && Date.now() - stored.saved >= 3600000,
                ),
          loading:
            !sameUnit &&
            !matchedRates &&
            (currencyState.loading ||
              currencyState.base !== conversionQuery.from),
          error:
            currencyState.base === conversionQuery.from
              ? currencyState.error
              : undefined,
        };
      }
      const value = convertValue(
        conversionQuery.mode,
        conversionQuery.amount,
        conversionQuery.from,
        conversionQuery.to,
      );
      return {
        kind: "conversion",
        key: `conv:${conversionQuery.rawExpression}`,
        conversion: conversionQuery,
        value,
      };
    };

    const buildWeatherCandidate = (): SpotlightCandidate | null => {
      if (!resolvedWeatherPlace) return null;
      const wKey = `weather:${resolvedWeatherPlace.latitude.toFixed(3)}:${resolvedWeatherPlace.longitude.toFixed(3)}`;
      const matchesKey = weatherState.key === wKey;
      return {
        kind: "weather",
        key: wKey,
        place: resolvedWeatherPlace,
        data: matchesKey ? weatherState.data : undefined,
        loading: !matchesKey || weatherState.loading,
        error: matchesKey ? weatherState.error : undefined,
      };
    };

    if (slashState?.phase === "command-active") {
      if (activeToolCmd?.name === "calc") {
        if (calcResult) {
          return [
            {
              kind: "calc",
              key: `calc:${calcResult.normalized}`,
              calc: calcResult,
            },
          ];
        }
        const conv = buildConversionCandidate();
        return conv ? [conv] : [];
      }
      if (activeToolCmd?.name === "convert") {
        const conv = buildConversionCandidate();
        return conv ? [conv] : [];
      }
      if (activeToolCmd?.name === "weather") {
        const w = buildWeatherCandidate();
        return w ? [w] : [];
      }
      // Scoped component filter command
      return cardResults.map((result) => ({
        kind: "card",
        key: result.key,
        result,
      }));
    }

    const topTools: SpotlightCandidate[] = [];

    if (calcResult) {
      topTools.push({
        kind: "calc",
        key: `calc:${calcResult.normalized}`,
        calc: calcResult,
      });
    }

    const convCand = buildConversionCandidate();
    if (convCand) topTools.push(convCand);

    const weatherCand = buildWeatherCandidate();
    if (weatherCand) topTools.push(weatherCand);

    // Standalone time range shortcut (today / this week / etc.)
    if (calendarQuery?.mode === "range-shortcut") {
      const rangeEntries = queryCalendarEntries(
        root,
        calendarQuery,
        effectiveNow,
      ).map<SpotlightCandidate>((entry) => ({
        kind: "schedule",
        key: entry.key,
        entry,
        score: 900,
        titleMatches: [],
        snippet: entry.item.details?.trim()
          ? { text: entry.item.details.trim().slice(0, 90), matches: [] }
          : undefined,
      }));
      const cards: SpotlightCandidate[] = cardResults.map((result) => ({
        kind: "card",
        key: result.key,
        result,
      }));
      return [...topTools, ...rangeEntries, ...cards];
    }

    if (!trimmed) {
      return cardResults.map((result) => ({
        kind: "card",
        key: result.key,
        result,
      }));
    }

    // Merge card results + general schedule search results, sorted by relevance score!
    const scheduleHits = searchGeneralSchedule(root, query, effectiveNow);
    const merged: {
      candidate: SpotlightCandidate;
      score: number;
      distance: number;
      order: number;
    }[] = [
      ...cardResults.map((result) => ({
        candidate: {
          kind: "card" as const,
          key: result.key,
          result,
        },
        score: result.score,
        distance: result.distance,
        order: result.order,
      })),
      ...scheduleHits.map((hit, idx) => ({
        candidate: hit,
        score: hit.kind === "schedule" ? hit.score : 0,
        distance: 0,
        order: 100000 + idx,
      })),
    ];

    merged.sort(
      (a, b) =>
        b.score - a.score || a.distance - b.distance || a.order - b.order,
    );

    return [...topTools, ...merged.map((m) => m.candidate)];
  }, [
    query,
    slashState,
    activeToolCmd,
    calendarQuery,
    calcResult,
    conversionQuery,
    currencyState,
    resolvedWeatherPlace,
    weatherState,
    cardResults,
    root,
    effectiveNow,
  ]);

  const safeIndex =
    candidates.length > 0 ? Math.min(activeIndex, candidates.length - 1) : 0;
  const activeCandidate = candidates[safeIndex];
  const activeOptionId = activeCandidate
    ? `${listboxId}-opt-${safeIndex}`
    : undefined;

  const inlineCompletion = useMemo(
    () =>
      computeInlineCompletion(
        query,
        slashState,
        activeCandidate?.kind === "command" ? activeCandidate.command : null,
      ),
    [query, slashState, activeCandidate],
  );

  const inlineResultText = useMemo(() => {
    if (inlineCompletion) return "";
    if (calcResult) {
      return `= ${calcResult.formatted}`;
    }
    if (conversionQuery) {
      const conv = candidates.find((c) => c.kind === "conversion");
      if (
        conv &&
        conv.kind === "conversion" &&
        conv.value !== undefined &&
        Number.isFinite(conv.value)
      ) {
        return `= ${formatConversionOutput(conv.conversion, conv.value)} ${conversionUnitDisplay(conv.conversion.mode, conv.conversion.to)}`;
      }
    }
    return "";
  }, [inlineCompletion, calcResult, conversionQuery, candidates]);

  const updateQuery = (next: string) => {
    pendingCaretRef.current = null;
    setQuery(next);
    saveLastSpotlightQuery(next);
  };

  const applyQueryWithCaret = (next: string) => {
    if (next === query) {
      pendingCaretRef.current = null;
      const input = inputRef.current;
      if (input) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(next.length, next.length);
      }
      return;
    }
    updateQuery(next);
    pendingCaretRef.current = next.length;
  };

  const applyCommandCompletion = (commandName: string) => {
    applyQueryWithCaret(`/${commandName} `);
  };

  const applyExampleQuery = (example: string) => {
    applyQueryWithCaret(example);
  };

  useLayoutEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) return;
    pendingCaretRef.current = null;
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(caret, caret);
  }, [query]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    if (input.value) {
      input.select();
    }
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (ghostRef.current && inputRef.current) {
      ghostRef.current.scrollLeft = inputRef.current.scrollLeft;
    }
  }, [query, inlineCompletion, inlineResultText]);

  useEffect(() => {
    if (!activeOptionId) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[id="${CSS.escape(activeOptionId)}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeOptionId]);

  useEffect(() => {
    const el = previewCardRef.current;
    if (!el) return;
    if (!effectiveHighlightQuery.trim()) {
      el.scrollTop = 0;
      return;
    }
    const raf = requestAnimationFrame(() => {
      const firstMark = el.querySelector("mark");
      if (firstMark) {
        firstMark.scrollIntoView({ block: "center" });
      } else {
        el.scrollTop = 0;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [activeCandidate?.key, effectiveHighlightQuery]);

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => onNotify?.(label),
      () => onNotify?.(tr("无法复制，请允许剪贴板访问")),
    );
  };

  const activateCandidate = (candidate: SpotlightCandidate) => {
    if (candidate.kind === "command") {
      applyCommandCompletion(candidate.command.name);
      return;
    }
    if (candidate.kind === "calc") {
      copyText(candidate.calc.formatted, tr("已复制计算结果：{0}", candidate.calc.formatted));
      onClose();
      return;
    }
    if (candidate.kind === "conversion") {
      if (candidate.value !== undefined && Number.isFinite(candidate.value)) {
        const out = formatConversionOutput(candidate.conversion, candidate.value);
        copyText(out, tr("已复制转换结果：{0}", out));
        onClose();
      }
      return;
    }
    if (candidate.kind === "weather") {
      if (onAddWeatherCard) {
        onAddWeatherCard(candidate.place);
      } else {
        onClose();
      }
      return;
    }
    if (candidate.kind === "schedule-preset-summary") {
      const { summary } = candidate;
      const firstDate =
        summary.mode === "reimbursement"
          ? summary.rows[0]?.createdDate
          : summary.rows[0]?.dateIso;
      const targetDate = firstDate || `${summary.monthIso}-01`;
      if (onOpenScheduleDate) {
        onOpenScheduleDate(targetDate);
      } else {
        onClose();
      }
      return;
    }
    if (candidate.kind === "schedule") {
      const { entry } = candidate;
      if (entry.source === "matter" && entry.cardId && entry.parentPath) {
        const found = items.find(
          (r) =>
            r.cardId === entry.cardId &&
            JSON.stringify(r.parentPath) === JSON.stringify(entry.parentPath),
        );
        if (found) {
          onSelect({ ...found, score: 0, titleMatches: [] });
          return;
        }
      }
      if (onOpenScheduleDate) {
        onOpenScheduleDate(entry.occurrenceDate);
      } else {
        onClose();
      }
      return;
    }
    if (isExecutableApp(candidate.result.card) && onExecuteApplication) {
      onExecuteApplication(candidate.result.card);
      return;
    }
    onSelect(candidate.result);
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (
      (e.metaKey || e.ctrlKey) &&
      !e.altKey &&
      !e.shiftKey &&
      e.key.toLowerCase() === "k"
    ) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Tab") {
      if (activeCandidate?.kind === "command") {
        e.preventDefault();
        applyCommandCompletion(activeCandidate.command.name);
        return;
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (candidates.length > 0) {
        setActiveIndex((prev) => (prev + 1) % candidates.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (candidates.length > 0) {
        setActiveIndex(
          (prev) => (prev - 1 + candidates.length) % candidates.length,
        );
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeCandidate) {
        activateCandidate(activeCandidate);
      }
    }
  };

  const enterHint = useMemo(() => {
    if (!activeCandidate) return tr("跳转");
    if (activeCandidate.kind === "command") {
      return tr("调用命令");
    }
    if (activeCandidate.kind === "calc" || activeCandidate.kind === "conversion") {
      return tr("复制结果");
    }
    if (activeCandidate.kind === "weather") {
      return tr("添加到画布");
    }
    if (activeCandidate.kind === "schedule-preset-summary") {
      return tr("打开日程");
    }
    if (activeCandidate.kind === "schedule") {
      return activeCandidate.entry.source === "matter" ? tr("跳转") : tr("打开日程");
    }
    if (isExecutableApp(activeCandidate.result.card)) {
      return tr("执行");
    }
    return tr("跳转");
  }, [activeCandidate]);

  const calendarGroupLabel = useMemo(() => {
    if (!calendarQuery) return "";
    if (calendarQuery.presetQuery) {
      const firstSummary = candidates.find(
        (c): c is Extract<SpotlightCandidate, { kind: "schedule-preset-summary" }> =>
          c.kind === "schedule-preset-summary",
      )?.summary;
      if (firstSummary) {
        return `${tr("日程")} · ${firstSummary.monthLabel} · ${firstSummary.presetLabel}`;
      }
      return `${tr("日程")} · ${calendarQuery.presetQuery.monthLabel}`;
    }
    if (calendarQuery.range) {
      return `${tr("日程")} · ${calendarQuery.range.label}`;
    }
    return tr("日程 · 按临近日期与重要程度");
  }, [calendarQuery, candidates]);

  const isEmptyQuery = !query.trim();

  return (
    <ModalBackdrop
      className="modal-backdrop spotlight-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="spotlight-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={tr("Spotlight 搜索")}
        data-testid="spotlight-dialog"
        onKeyDown={handleKeyDown}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="spotlight-input-bar">
          {slashState?.phase === "command-active" ? (
            <span className="spotlight-input-icon" aria-hidden="true">
              <SpotlightCommandIcon icon={slashState.command.icon} size={18} />
            </span>
          ) : (
            <Search size={18} className="spotlight-input-icon" />
          )}
          <div className="spotlight-input-wrap">
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-controls={listboxId}
              aria-activedescendant={activeOptionId}
              aria-autocomplete="list"
              aria-label={tr("Spotlight 搜索")}
              placeholder={tr("搜索组件、日程、天气、算式，或输入 / 指定命令…")}
              value={query}
              onChange={(e) => updateQuery(e.target.value)}
              onScroll={(e) => {
                if (ghostRef.current) {
                  ghostRef.current.scrollLeft = e.currentTarget.scrollLeft;
                }
              }}
            />
            {(inlineCompletion || inlineResultText) && (
              <div
                ref={ghostRef}
                className="spotlight-inline-ghost"
                aria-hidden="true"
              >
                <span className="spotlight-inline-mirror">{query}</span>
                {inlineCompletion ? (
                  <span
                    className={`spotlight-inline-completion${inlineCompletion.spaced ? " is-spaced" : ""}`}
                    data-testid="spotlight-inline-completion"
                  >
                    {inlineCompletion.text}
                  </span>
                ) : (
                  <span
                    className="spotlight-inline-answer"
                    data-testid="spotlight-inline-result"
                  >
                    {inlineResultText}
                  </span>
                )}
              </div>
            )}
          </div>
          {query && (
            <button
              type="button"
              className="spotlight-clear-btn"
              aria-label={tr("清空搜索")}
              onClick={() => {
                updateQuery("");
                inputRef.current?.focus({ preventScroll: true });
              }}
            >
              <X size={15} />
            </button>
          )}
          <kbd className="spotlight-esc-hint">Esc</kbd>
        </div>

        <div className="spotlight-body">
          <div
            ref={listRef}
            id={listboxId}
            className="spotlight-results"
            role="listbox"
            aria-label={tr("搜索结果")}
          >
            {candidates.length === 0 ? (
              <div className="spotlight-empty">
                <Search size={24} />
                <p>
                  {slashState?.phase === "command-picker"
                    ? tr("未找到匹配的命令 /{0}", slashState.rawToken)
                    : slashState?.phase === "command-unknown"
                      ? tr("未找到命令 /{0}", slashState.rawToken)
                      : slashState?.phase === "command-active" &&
                          activeToolCmd?.name === "calc" &&
                          !slashState.arg
                        ? tr("请输入数学表达式")
                        : slashState?.phase === "command-active" &&
                            activeToolCmd?.name === "convert" &&
                            !slashState.arg
                          ? tr("请输入换算表达式")
                          : slashState?.phase === "command-active" &&
                              activeToolCmd?.name === "weather" &&
                              !slashState.arg
                            ? tr("请输入城市名称")
                            : calendarQuery?.mode === "calendar-command"
                              ? tr("当前筛选范围内暂无日程")
                              : query.trim()
                                ? tr("未找到匹配的结果")
                                : tr("当前工作区暂无组件")}
                </p>
              </div>
            ) : (
              candidates.map((cand, idx) => {
                const selected = idx === safeIndex;
                const prev = idx > 0 ? candidates[idx - 1] : undefined;
                const showCommandModeHeader =
                  slashState?.phase === "command-picker" &&
                  !slashState.rawToken &&
                  cand.kind === "command" &&
                  (!prev ||
                    prev.kind !== "command" ||
                    prev.command.mode !== cand.command.mode);
                const showCommandSearchHeader =
                  slashState?.phase === "command-picker" &&
                  Boolean(slashState.rawToken) &&
                  idx === 0 &&
                  cand.kind === "command";
                const showFilterScopeHeader =
                  slashState?.phase === "command-active" &&
                  Boolean(activeFilterCmd) &&
                  idx === 0 &&
                  cand.kind === "card";
                const showEmptyDistHeader =
                  isEmptyQuery &&
                  cand.kind === "card" &&
                  (!prev ||
                    prev.kind !== "card" ||
                    prev.result.distance !== cand.result.distance);
                const showCalendarHeader =
                  Boolean(calendarQuery) &&
                  (cand.kind === "schedule" ||
                    cand.kind === "schedule-preset-summary") &&
                  (!prev ||
                    (prev.kind !== "schedule" &&
                      prev.kind !== "schedule-preset-summary"));
                const showQuickToolHeader =
                  !isEmptyQuery &&
                  idx === 0 &&
                  (cand.kind === "calc" ||
                    cand.kind === "conversion" ||
                    cand.kind === "weather");

                const onOptionMouseDown = (e: React.MouseEvent) => {
                  // Keep focus in the search input so Enter/arrows keep working after click.
                  e.preventDefault();
                };

                return (
                  <Fragment key={cand.key}>
                    {showCommandModeHeader && cand.kind === "command" && (
                      <div className="spotlight-group-label" role="presentation">
                        {cand.command.mode === "tool"
                          ? tr("组件处理")
                          : tr("按组件检索")}
                      </div>
                    )}
                    {showCommandSearchHeader && (
                      <div className="spotlight-group-label" role="presentation">
                        {tr("斜杠命令")}
                      </div>
                    )}
                    {showFilterScopeHeader && activeFilterCmd && (
                      <div className="spotlight-group-label" role="presentation">
                        /{activeFilterCmd.name} · {tr(activeFilterCmd.label)}
                      </div>
                    )}
                    {showQuickToolHeader && (
                      <div className="spotlight-group-label" role="presentation">
                        {tr("快捷工具")}
                      </div>
                    )}
                    {showCalendarHeader && (
                      <div className="spotlight-group-label" role="presentation">
                        {calendarGroupLabel}
                      </div>
                    )}
                    {showEmptyDistHeader && cand.kind === "card" && (
                      <div className="spotlight-group-label" role="presentation">
                        {distanceBadgeText(cand.result.distance)}
                      </div>
                    )}

                    {cand.kind === "command" && (
                      <div
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={selected}
                        data-spotlight-kind="command"
                        data-command-name={cand.command.name}
                        data-spotlight-index={idx}
                        className={`spotlight-option is-command${selected ? " is-selected" : ""}`}
                        onMouseDown={onOptionMouseDown}
                        onClick={() => setActiveIndex(idx)}
                        onDoubleClick={() => activateCandidate(cand)}
                      >
                        <div className="spotlight-option-icon">
                          <SpotlightCommandIcon
                            icon={cand.command.icon}
                            size={16}
                          />
                        </div>
                        <div className="spotlight-option-main">
                          <div className="spotlight-option-head">
                            <span className="spotlight-option-title">
                              /
                              <HighlightText
                                text={cand.command.name}
                                ranges={cand.nameMatches}
                              />
                            </span>
                            <span className="spotlight-option-cmd-label">
                              <HighlightText
                                text={tr(cand.command.label)}
                                ranges={cand.labelMatches}
                              />
                            </span>
                            <span className="spotlight-option-type">
                              {cand.command.aliases.length > 0
                                ? cand.command.aliases
                                    .slice(0, 2)
                                    .map((a) => `/${a}`)
                                    .join(" ")
                                : cand.command.mode === "tool"
                                  ? tr("组件处理")
                                  : tr("按组件检索")}
                            </span>
                          </div>
                          <div className="spotlight-command-params">
                            {tr(cand.command.paramsHint)}
                          </div>
                        </div>
                      </div>
                    )}

                    {cand.kind === "calc" && (
                      <div
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={selected}
                        data-spotlight-kind="calc"
                        data-spotlight-index={idx}
                        className={`spotlight-option is-tool${selected ? " is-selected" : ""}`}
                        onMouseDown={onOptionMouseDown}
                        onClick={() => setActiveIndex(idx)}
                        onDoubleClick={() => activateCandidate(cand)}
                      >
                        <div className="spotlight-option-icon">
                          <Calculator size={16} className="ft-icon ft-icon-tool" />
                        </div>
                        <div className="spotlight-option-main">
                          <div className="spotlight-option-head">
                            <span className="spotlight-option-title is-mono">
                              = {cand.calc.formatted}
                            </span>
                            <span className="spotlight-option-type">
                              {tr("计算器")}
                            </span>
                          </div>
                          <div className="spotlight-option-snippet is-mono">
                            {cand.calc.expression}
                          </div>
                        </div>
                      </div>
                    )}

                    {cand.kind === "conversion" && (
                      <div
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={selected}
                        data-spotlight-kind="conversion"
                        data-spotlight-index={idx}
                        className={`spotlight-option is-tool${selected ? " is-selected" : ""}`}
                        onMouseDown={onOptionMouseDown}
                        onClick={() => setActiveIndex(idx)}
                        onDoubleClick={() => activateCandidate(cand)}
                      >
                        <div className="spotlight-option-icon">
                          <ArrowLeftRight
                            size={16}
                            className="ft-icon ft-icon-tool"
                          />
                        </div>
                        <div className="spotlight-option-main">
                          <div className="spotlight-option-head">
                            <span className="spotlight-option-title is-mono">
                              {cand.loading
                                ? tr("正在获取汇率…")
                                : cand.value !== undefined &&
                                    Number.isFinite(cand.value)
                                  ? `${formatConversionOutput(cand.conversion, cand.value)} ${conversionUnitDisplay(cand.conversion.mode, cand.conversion.to)}`
                                  : cand.error || "—"}
                            </span>
                            <span className="spotlight-option-type">
                              {cand.conversion.mode === "currency"
                                ? tr("汇率转换")
                                : cand.conversion.mode === "temperature"
                                  ? tr("温度转换")
                                  : tr("距离转换")}
                            </span>
                          </div>
                          <div className="spotlight-option-snippet is-mono">
                            {cand.conversion.amountText}{" "}
                            {conversionUnitDisplay(
                              cand.conversion.mode,
                              cand.conversion.from,
                            )}{" "}
                            →{" "}
                            {conversionUnitDisplay(
                              cand.conversion.mode,
                              cand.conversion.to,
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {cand.kind === "weather" && (
                      <div
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={selected}
                        data-spotlight-kind="weather"
                        data-spotlight-index={idx}
                        className={`spotlight-option is-tool${selected ? " is-selected" : ""}`}
                        onMouseDown={onOptionMouseDown}
                        onClick={() => setActiveIndex(idx)}
                        onDoubleClick={() => activateCandidate(cand)}
                      >
                        <div className="spotlight-option-icon">
                          <CloudSun size={16} className="ft-icon ft-icon-tool" />
                        </div>
                        <div className="spotlight-option-main">
                          <div className="spotlight-option-head">
                            <span className="spotlight-option-title">
                              {cand.place.name} {tr("天气")}
                            </span>
                            <span className="spotlight-option-type is-mono">
                              {cand.data
                                ? `${degrees(cand.data.current.temperature_2m)} · ${tr(condition(cand.data.current.weather_code, cand.data.current.is_day).name)}`
                                : cand.loading
                                  ? tr("查询中…")
                                  : tr("天气")}
                            </span>
                          </div>
                          <div className="spotlight-option-snippet">
                            {cand.data
                              ? tr(
                                  "最高 {0} · 最低 {1}",
                                  degrees(cand.data.daily.temperature_2m_max[0]),
                                  degrees(cand.data.daily.temperature_2m_min[0]),
                                )
                              : cand.error || cand.place.displayName}
                          </div>
                        </div>
                      </div>
                    )}

                    {cand.kind === "schedule-preset-summary" && (() => {
                      const s = cand.summary;
                      const badgeText =
                        s.mode === "reimbursement"
                          ? s.hasAnyAmount
                            ? formatReimbursementAmount(s.totalAmount)
                            : tr("共 {0} 笔", s.rows.length)
                          : tr("共 {0} 天", formatDaysCount(s.totalDays));
                      const snippetText =
                        s.rows.length === 0
                          ? tr("该月份暂无{0}记录", s.presetLabel)
                          : s.mode === "reimbursement"
                            ? tr("共 {0} 笔 · {1}", s.rows.length, REIMBURSEMENT_STATUSES.filter((st) => s.statusCounts[st] > 0).map((st) => `${tr(REIMBURSEMENT_STATUS_LABELS[st])} ${s.statusCounts[st]}`).join(" / "))
                            : s.rows
                                .slice(0, 4)
                                .map((r) => r.dateIso.slice(5))
                                .join("、") +
                              (s.rows.length > 4 ? "…" : "");
                      return (
                        <div
                          id={`${listboxId}-opt-${idx}`}
                          role="option"
                          aria-selected={selected}
                          data-spotlight-kind="schedule-preset-summary"
                          data-preset-kind={s.kind}
                          data-preset-month={s.monthIso}
                          data-spotlight-index={idx}
                          className={`spotlight-option is-tool${selected ? " is-selected" : ""}`}
                          onMouseDown={onOptionMouseDown}
                          onClick={() => setActiveIndex(idx)}
                          onDoubleClick={() => activateCandidate(cand)}
                        >
                          <div className="spotlight-option-icon">
                            <CalendarDays
                              size={16}
                              className="ft-icon ft-icon-matter"
                            />
                          </div>
                          <div className="spotlight-option-main">
                            <div className="spotlight-option-head">
                              <span className="spotlight-option-title">
                                {s.monthLabel} {s.presetLabel}
                              </span>
                              <span className="spotlight-option-type is-mono">
                                {badgeText}
                              </span>
                            </div>
                            <div className="spotlight-option-snippet">
                              {snippetText}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {cand.kind === "schedule" && (
                      <div
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={selected}
                        data-spotlight-kind="schedule"
                        data-schedule-id={cand.entry.item.id}
                        data-spotlight-index={idx}
                        className={`spotlight-option${selected ? " is-selected" : ""}`}
                        onMouseDown={onOptionMouseDown}
                        onClick={() => setActiveIndex(idx)}
                        onDoubleClick={() => activateCandidate(cand)}
                      >
                        <div className="spotlight-option-icon">
                          <CalendarDays
                            size={16}
                            className="ft-icon ft-icon-matter"
                          />
                        </div>
                        <div className="spotlight-option-main">
                          <div className="spotlight-option-head">
                            <span className="spotlight-option-title">
                              <HighlightText
                                text={cand.entry.item.title || tr("未命名日程")}
                                ranges={cand.titleMatches}
                              />
                            </span>
                            {cand.entry.item.reimbursement ? (
                              <span
                                className="spotlight-reimb-status"
                                data-reimbursement-status={
                                  cand.entry.item.reimbursement.status
                                }
                              >
                                {tr(
                                  REIMBURSEMENT_STATUS_LABELS[
                                    cand.entry.item.reimbursement.status
                                  ],
                                )}
                              </span>
                            ) : (
                              <span
                                className={`spotlight-tone-dot ${scheduleToneClass(cand.entry.item)}`}
                                title={scheduleToneLabel(cand.entry.item.tone)}
                              >
                                {scheduleToneLabel(cand.entry.item.tone)}
                              </span>
                            )}
                          </div>
                          {cand.snippet && (
                            <div className="spotlight-option-snippet">
                              <HighlightText
                                text={cand.snippet.text}
                                ranges={cand.snippet.matches}
                              />
                            </div>
                          )}
                          <div className="spotlight-option-meta">
                            <span className="spotlight-option-path">
                              {cand.entry.displayPath}
                            </span>
                            <span className="spotlight-option-type is-mono">
                              {cand.entry.item.reimbursement?.amount !== undefined
                                ? `${cand.entry.item.date} · ${formatReimbursementAmount(cand.entry.item.reimbursement.amount)}`
                                : `${relativeDateBadge(cand.entry.deltaDays)}${cand.entry.item.time ? ` · ${cand.entry.item.time}` : ""}`}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {cand.kind === "card" && (
                      <div
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={selected}
                        data-spotlight-kind="card"
                        data-card-id={cand.result.cardId}
                        data-distance={cand.result.distance}
                        data-spotlight-index={idx}
                        className={`spotlight-option${selected ? " is-selected" : ""}`}
                        onMouseDown={onOptionMouseDown}
                        onClick={() => setActiveIndex(idx)}
                        onDoubleClick={() => activateCandidate(cand)}
                      >
                        <div className="spotlight-option-icon">
                          <SpotlightIcon
                            category={cand.result.category}
                            card={cand.result.card}
                            size={16}
                          />
                        </div>
                        <div className="spotlight-option-main">
                          <div className="spotlight-option-head">
                            <span className="spotlight-option-title">
                              <HighlightText
                                text={cand.result.title}
                                ranges={cand.result.titleMatches}
                              />
                            </span>
                            {cand.result.card.pin && (
                              <Pin
                                size={11}
                                className="spotlight-option-pin"
                                aria-label={tr("已置顶")}
                              />
                            )}
                          </div>
                          {cand.result.snippet && (
                            <div className="spotlight-option-snippet">
                              <HighlightText
                                text={cand.result.snippet.text}
                                ranges={cand.result.snippet.matches}
                              />
                            </div>
                          )}
                          <div className="spotlight-option-meta">
                            <span className="spotlight-option-path">
                              {cand.result.canvasBreadcrumb}
                            </span>
                            <span className="spotlight-option-type">
                              {cand.result.typeLabel}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </Fragment>
                );
              })
            )}
          </div>

          <div
            className="spotlight-preview"
            data-testid="spotlight-preview"
            aria-label={tr("组件预览")}
          >
            {activeCandidate?.kind === "command" && (
              <SpotlightCommandPreview
                command={activeCandidate.command}
                onUse={() => applyCommandCompletion(activeCandidate.command.name)}
                onSelectExample={applyExampleQuery}
              />
            )}

            {activeCandidate?.kind === "calc" && (
              <>
                <div className="spotlight-preview-header">
                  <div className="spotlight-preview-title-row">
                    <Calculator size={18} className="ft-icon ft-icon-tool" />
                    <h3>{tr("计算器")}</h3>
                  </div>
                </div>
                <div
                  ref={previewCardRef}
                  className="spotlight-preview-card spotlight-tool-preview"
                >
                  <div className="spotlight-calc-expr">
                    {activeCandidate.calc.expression}
                  </div>
                  <div className="spotlight-calc-value">
                    = {activeCandidate.calc.formatted}
                  </div>
                </div>
                <div className="spotlight-preview-cta">
                  {onAddCalculatorCard && (
                    <button
                      type="button"
                      className="spotlight-secondary-btn"
                      onClick={() =>
                        onAddCalculatorCard(activeCandidate.calc.expression)
                      }
                    >
                      <Plus size={14} />
                      <span>{tr("添加到画布")}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="spotlight-jump-btn"
                    onClick={() => activateCandidate(activeCandidate)}
                  >
                    <Copy size={14} />
                    <span>{tr("复制结果")}</span>
                  </button>
                </div>
              </>
            )}

            {activeCandidate?.kind === "conversion" && (
              <>
                <div className="spotlight-preview-header">
                  <div className="spotlight-preview-title-row">
                    <ArrowLeftRight
                      size={18}
                      className="ft-icon ft-icon-tool"
                    />
                    <h3>
                      {activeCandidate.conversion.mode === "currency"
                        ? tr("汇率转换")
                        : activeCandidate.conversion.mode === "temperature"
                          ? tr("温度转换")
                          : tr("距离转换")}
                    </h3>
                  </div>
                </div>
                <div
                  ref={previewCardRef}
                  className="spotlight-preview-card spotlight-tool-preview"
                >
                  <div className="spotlight-calc-expr">
                    {activeCandidate.conversion.amountText}{" "}
                    {conversionUnitDisplay(
                      activeCandidate.conversion.mode,
                      activeCandidate.conversion.from,
                    )}
                  </div>
                  <div className="spotlight-calc-value">
                    {activeCandidate.loading
                      ? tr("正在获取汇率…")
                      : activeCandidate.value !== undefined &&
                          Number.isFinite(activeCandidate.value)
                        ? `= ${formatConversionOutput(activeCandidate.conversion, activeCandidate.value)} ${conversionUnitDisplay(activeCandidate.conversion.mode, activeCandidate.conversion.to)}`
                        : activeCandidate.error || "—"}
                  </div>
                  {activeCandidate.conversion.mode === "currency" &&
                    activeCandidate.unitRate !== undefined && (
                      <p className="spotlight-preview-muted">
                        1 {activeCandidate.conversion.from} ={" "}
                        {Number(activeCandidate.unitRate.toPrecision(6))}{" "}
                        {activeCandidate.conversion.to}
                        {activeCandidate.rateDate
                          ? ` · ${activeCandidate.rateDate}`
                          : ""}
                        {activeCandidate.stale ? tr("（缓存）") : ""}
                      </p>
                    )}
                </div>
                <div className="spotlight-preview-cta">
                  <button
                    type="button"
                    className="spotlight-jump-btn"
                    disabled={
                      activeCandidate.value === undefined ||
                      !Number.isFinite(activeCandidate.value)
                    }
                    onClick={() => activateCandidate(activeCandidate)}
                  >
                    <Copy size={14} />
                    <span>{tr("复制结果")}</span>
                  </button>
                </div>
              </>
            )}

            {activeCandidate?.kind === "weather" && (
              <>
                <div className="spotlight-preview-header">
                  <div className="spotlight-preview-title-row">
                    <CloudSun size={18} className="ft-icon ft-icon-tool" />
                    <h3>{activeCandidate.place.name}</h3>
                    <button
                      type="button"
                      className="spotlight-weather-refresh"
                      aria-label={tr("刷新天气")}
                      disabled={activeCandidate.loading}
                      onClick={() => setWeatherRefresh((n) => n + 1)}
                    >
                      <RotateCw
                        size={14}
                        motionBusy={activeCandidate.loading}
                      />
                    </button>
                  </div>
                  <div className="spotlight-preview-path">
                    <span>{activeCandidate.place.displayName}</span>
                  </div>
                </div>
                <div
                  ref={previewCardRef}
                  className="spotlight-preview-card spotlight-weather-preview"
                >
                  {activeCandidate.data ? (
                    <Forecast data={activeCandidate.data} showDaily />
                  ) : activeCandidate.loading ? (
                    <p className="spotlight-preview-muted">
                      {tr("正在获取天气…")}
                    </p>
                  ) : (
                    <p className="spotlight-preview-muted">
                      {activeCandidate.error || tr("暂时无法获取天气")}
                    </p>
                  )}
                  <div className="spotlight-weather-attribution">
                    <span>
                      {activeCandidate.error && activeCandidate.data
                        ? activeCandidate.error
                        : ""}
                    </span>
                    <a
                      className="tool-attribution"
                      href="https://open-meteo.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open-Meteo · CC BY 4.0
                    </a>
                  </div>
                </div>
                <div className="spotlight-preview-cta">
                  {onAddWeatherCard && (
                    <button
                      type="button"
                      className="spotlight-jump-btn"
                      onClick={() => onAddWeatherCard(activeCandidate.place)}
                    >
                      <Plus size={14} />
                      <span>{tr("添加到画布")}</span>
                    </button>
                  )}
                </div>
              </>
            )}

            {activeCandidate?.kind === "schedule-preset-summary" && (() => {
              const s = activeCandidate.summary;
              const openRowDate = (dateIso: string) => {
                if (onOpenScheduleDate) {
                  onOpenScheduleDate(dateIso);
                } else {
                  onClose();
                }
              };
              return (
                <>
                  <div className="spotlight-preview-header">
                    <div className="spotlight-preview-title-row">
                      <CalendarDays
                        size={18}
                        className="ft-icon ft-icon-matter"
                      />
                      <h3>
                        {s.monthLabel} · {s.presetLabel}
                      </h3>
                    </div>
                    <div className="spotlight-preview-badges">
                      {s.mode === "reimbursement" ? (
                        <>
                          <span className="spotlight-badge">
                            {tr("共 {0} 笔", s.rows.length)}
                          </span>
                          {s.hasAnyAmount && (
                            <span className="spotlight-badge is-distance">
                              {tr(
                                "总金额：{0}",
                                formatReimbursementAmount(s.totalAmount),
                              )}
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <span className="spotlight-badge">
                            {tr("共 {0} 条日期记录", s.rows.length)}
                          </span>
                          <span className="spotlight-badge is-distance">
                            {tr(
                              "总时长：{0} 天",
                              formatDaysCount(s.totalDays),
                            )}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div
                    ref={previewCardRef}
                    className="spotlight-preview-card spotlight-preset-summary"
                    data-testid="spotlight-preset-summary"
                    data-preset-kind={s.kind}
                    data-preset-month={s.monthIso}
                  >
                    {s.rows.length === 0 ? (
                      <p className="spotlight-preview-muted">
                        {tr("该月份暂无{0}记录", s.presetLabel)}
                      </p>
                    ) : s.mode === "reimbursement" ? (
                      <>
                        <div className="spotlight-preset-table">
                          {s.rows.map((row) => (
                            <button
                              key={row.key}
                              type="button"
                              className="spotlight-preset-row is-reimbursement"
                              data-created-date={row.createdDate}
                              data-reimbursement-status={row.status}
                              onClick={() => openRowDate(row.createdDate)}
                            >
                              <span className="spotlight-preset-date is-mono">
                                {row.createdDate}
                              </span>
                              <span className="spotlight-preset-title">
                                {row.title}
                              </span>
                              <span
                                className="spotlight-reimb-status"
                                data-reimbursement-status={row.status}
                              >
                                {tr(REIMBURSEMENT_STATUS_LABELS[row.status])}
                              </span>
                              <span className="spotlight-preset-amount is-mono">
                                {row.amount !== undefined
                                  ? formatReimbursementAmount(row.amount)
                                  : tr("未填金额")}
                              </span>
                            </button>
                          ))}
                        </div>
                        <div className="spotlight-preset-total">
                          <div className="spotlight-preset-status-breakdown">
                            {REIMBURSEMENT_STATUSES.filter(
                              (st) => s.statusCounts[st] > 0,
                            ).map((st) => (
                              <span
                                key={st}
                                className="spotlight-reimb-status"
                                data-reimbursement-status={st}
                              >
                                {tr(REIMBURSEMENT_STATUS_LABELS[st])}{" "}
                                {s.statusCounts[st]}
                              </span>
                            ))}
                          </div>
                          <strong className="is-mono">
                            {s.hasAnyAmount
                              ? tr(
                                  "总金额：{0}",
                                  formatReimbursementAmount(s.totalAmount),
                                )
                              : tr("共 {0} 笔", s.rows.length)}
                          </strong>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="spotlight-preset-table">
                          {s.rows.map((row) => (
                            <button
                              key={row.key}
                              type="button"
                              className="spotlight-preset-row"
                              data-row-date={row.dateIso}
                              onClick={() => openRowDate(row.dateIso)}
                            >
                              <span className="spotlight-preset-date is-mono">
                                {row.dateIso}
                              </span>
                              <span className="spotlight-preset-title">
                                {row.title}
                              </span>
                              <span className="spotlight-preset-slot">
                                {row.slotLabel}
                              </span>
                              <span className="spotlight-preset-duration is-mono">
                                {tr("{0} 天", formatDaysCount(row.durationDays))}
                              </span>
                            </button>
                          ))}
                        </div>
                        <div className="spotlight-preset-total">
                          <span className="spotlight-preview-muted">
                            {tr("共 {0} 条日期记录", s.rows.length)}
                          </span>
                          <strong className="is-mono">
                            {tr("总时长：{0} 天", formatDaysCount(s.totalDays))}
                          </strong>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="spotlight-preview-cta">
                    <button
                      type="button"
                      className="spotlight-jump-btn"
                      onClick={() => activateCandidate(activeCandidate)}
                    >
                      <ArrowUpRight size={14} />
                      <span>{tr("前往日程")}</span>
                    </button>
                  </div>
                </>
              );
            })()}

            {activeCandidate?.kind === "schedule" && (
              <>
                <div className="spotlight-preview-header">
                  <div className="spotlight-preview-title-row">
                    <CalendarDays
                      size={18}
                      className="ft-icon ft-icon-matter"
                    />
                    <h3>
                      <HighlightText
                        text={
                          activeCandidate.entry.item.title || tr("未命名日程")
                        }
                        ranges={activeCandidate.titleMatches}
                      />
                    </h3>
                  </div>
                  <div className="spotlight-preview-badges">
                    {activeCandidate.entry.item.reimbursement ? (
                      <>
                        <span
                          className="spotlight-reimb-status"
                          data-reimbursement-status={
                            activeCandidate.entry.item.reimbursement.status
                          }
                        >
                          {tr(
                            REIMBURSEMENT_STATUS_LABELS[
                              activeCandidate.entry.item.reimbursement.status
                            ],
                          )}
                        </span>
                        {activeCandidate.entry.item.reimbursement.amount !==
                          undefined && (
                          <span className="spotlight-badge is-distance">
                            {formatReimbursementAmount(
                              activeCandidate.entry.item.reimbursement.amount,
                            )}
                          </span>
                        )}
                      </>
                    ) : (
                      <span
                        className={`spotlight-badge spotlight-tone-badge ${scheduleToneClass(activeCandidate.entry.item)}`}
                      >
                        {scheduleToneLabel(activeCandidate.entry.item.tone)}
                      </span>
                    )}
                    <span className="spotlight-badge is-distance">
                      {relativeDateBadge(activeCandidate.entry.deltaDays)}
                    </span>
                    {!activeCandidate.entry.item.reimbursement &&
                      activeCandidate.entry.completed && (
                        <span className="spotlight-status-tag">
                          {tr("已完成")}
                        </span>
                      )}
                  </div>
                  <div className="spotlight-preview-path">
                    <CalendarDays size={12} />
                    <span>{activeCandidate.entry.displayPath}</span>
                  </div>
                </div>
                <div
                  ref={previewCardRef}
                  className="spotlight-preview-card spotlight-schedule-preview"
                >
                  <div className="spotlight-matter-meta">
                    <span>{activeCandidate.entry.occurrenceDate}</span>
                    {activeCandidate.entry.item.time && (
                      <span>{activeCandidate.entry.item.time}</span>
                    )}
                    {activeCandidate.entry.item.repeat &&
                      activeCandidate.entry.item.repeat !== "none" && (
                        <span>
                          {formatRepeatSummary(
                            activeCandidate.entry.item,
                            locale(),
                          )}
                        </span>
                      )}
                  </div>
                  {activeCandidate.entry.item.details ? (
                    <pre className="spotlight-preview-text">
                      <QueryHighlight
                        text={activeCandidate.entry.item.details}
                        query={effectiveHighlightQuery}
                      />
                    </pre>
                  ) : (
                    <p className="spotlight-preview-muted">
                      {tr("暂无详细备注")}
                    </p>
                  )}
                </div>
                <div className="spotlight-preview-cta">
                  <button
                    type="button"
                    className="spotlight-jump-btn"
                    onClick={() => activateCandidate(activeCandidate)}
                  >
                    <ArrowUpRight size={14} />
                    <span>
                      {activeCandidate.entry.source === "matter"
                        ? tr("前往此组件")
                        : tr("前往日程")}
                    </span>
                  </button>
                </div>
              </>
            )}

            {activeCandidate?.kind === "card" && (
              <>
                <div className="spotlight-preview-header">
                  <div className="spotlight-preview-title-row">
                    <SpotlightIcon
                      category={activeCandidate.result.category}
                      card={activeCandidate.result.card}
                      size={18}
                    />
                    <h3 title={activeCandidate.result.title}>
                      <HighlightText
                        text={activeCandidate.result.title}
                        ranges={activeCandidate.result.titleMatches}
                      />
                    </h3>
                  </div>
                  <div className="spotlight-preview-badges">
                    <span className="spotlight-badge">
                      {activeCandidate.result.typeLabel}
                    </span>
                    <span className="spotlight-badge is-distance">
                      {distanceBadgeText(activeCandidate.result.distance)}
                    </span>
                  </div>
                  <div className="spotlight-preview-path">
                    <PanelsTopLeft size={12} />
                    <span>{activeCandidate.result.canvasBreadcrumb}</span>
                  </div>
                </div>

                <div
                  ref={previewCardRef}
                  className="spotlight-preview-card"
                  data-custom-color={
                    !activeCandidate.result.card.locked &&
                    !activeCandidate.result.card.masked
                      ? customColor(activeCandidate.result.card.color)
                      : undefined
                  }
                  style={
                    !activeCandidate.result.card.locked &&
                    !activeCandidate.result.card.masked
                      ? {
                          background: surfaceColor(
                            activeCandidate.result.card.color,
                          ),
                        }
                      : undefined
                  }
                >
                  <SpotlightCardPreviewBody
                    result={activeCandidate.result}
                    query={effectiveHighlightQuery}
                  />
                </div>

                {!activeCandidate.result.card.locked &&
                  !activeCandidate.result.card.masked &&
                  (activeCandidate.result.card.remark ||
                    activeCandidate.result.card.pin) && (
                    <div className="spotlight-preview-extra">
                      {activeCandidate.result.card.pin && (
                        <div>
                          <Pin size={12} />
                          <span>{activeCandidate.result.card.pin}</span>
                        </div>
                      )}
                      {activeCandidate.result.card.remark && (
                        <div>
                          <span className="spotlight-preview-muted">
                            {tr("备注")}
                          </span>
                          <span>
                            <QueryHighlight
                              text={activeCandidate.result.card.remark}
                              query={effectiveHighlightQuery}
                            />
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                <div className="spotlight-preview-cta">
                  {isExecutableApp(activeCandidate.result.card) ? (
                    <>
                      <button
                        type="button"
                        className="spotlight-secondary-btn"
                        onClick={() => onSelect(activeCandidate.result)}
                      >
                        <ArrowUpRight size={14} />
                        <span>{tr("前往")}</span>
                      </button>
                      <button
                        type="button"
                        className="spotlight-jump-btn"
                        onClick={() =>
                          onExecuteApplication
                            ? onExecuteApplication(activeCandidate.result.card)
                            : onSelect(activeCandidate.result)
                        }
                      >
                        <Play size={14} />
                        <span>{tr("执行")}</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="spotlight-jump-btn"
                      onClick={() => onSelect(activeCandidate.result)}
                    >
                      <ArrowUpRight size={14} />
                      <span>{tr("前往此组件")}</span>
                    </button>
                  )}
                </div>
              </>
            )}

            {!activeCandidate && slashState?.phase === "command-active" && (
              <SpotlightCommandPreview
                command={slashState.command}
                onSelectExample={applyExampleQuery}
              />
            )}

            {!activeCandidate && slashState?.phase !== "command-active" && (
              <div className="spotlight-preview-empty">
                <Search size={28} />
                <p>{tr("选择候选项以预览内容")}</p>
              </div>
            )}
          </div>
        </div>

        <div className="spotlight-footer">
          <div className="spotlight-hints">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> {tr("循环切换")}
            </span>
            {isCommandPicker && (
              <span>
                <kbd>Tab</kbd> {tr("补全命令")}
              </span>
            )}
            <span>
              <kbd>Enter</kbd> {enterHint}
            </span>
            <span>
              <kbd>Esc</kbd> {tr("关闭")}
            </span>
          </div>
          <span className="spotlight-count">
            {tr("共 {0} 项", candidates.length)}
          </span>
        </div>
      </section>
    </ModalBackdrop>
  );
}
