import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  Bot,
  Box,
  Calculator,
  CalendarDays,
  CloudSun,
  Code2,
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
  Search,
  Terminal,
  Workflow,
  X,
} from "./icons";
import {
  cardCategory,
  cardName,
  formatFileSize,
  type FileTreeCategory,
} from "./fileTreeData";
import { parseFlowchart } from "./flowchartData";
import { t as tr } from "./i18n";
import { parseMindMap, type MindNode } from "./mindMapData";
import { ModalBackdrop } from "./ModalBackdrop";
import { customColor, surfaceColor } from "./presentation";
import { parseMatterState } from "./scheduleData";
import {
  collectSpotlightItems,
  highlightRangesForText,
  searchSpotlight,
  type MatchRange,
  type SpotlightResult,
} from "./spotlightSearch";
import type { Board, Card, GalleryImage } from "./storage";
import { toolState } from "./tools";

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
    case "miniature":
      return <Box size={size} className="ft-icon ft-icon-miniature" />;
    case "matter":
      return <CalendarDays size={size} className="ft-icon ft-icon-matter" />;
    case "application":
      return card?.kind === "iterm2" ? (
        <Terminal size={size} className="ft-icon ft-icon-app" />
      ) : (
        <Code2 size={size} className="ft-icon ft-icon-app" />
      );
    case "agent":
      return <Bot size={size} className="ft-icon ft-icon-agent" />;
    case "tool":
      return card?.kind === "weather" ? (
        <CloudSun size={size} className="ft-icon ft-icon-tool" />
      ) : (
        <Calculator size={size} className="ft-icon ft-icon-tool" />
      );
    case "relax":
      return <Play size={size} className="ft-icon ft-icon-relax" />;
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

function SpotlightGalleryItem({ item }: { item: GalleryImage }) {
  return (
    <figure className="spotlight-gallery-item">
      <SpotlightBlobImage blob={item.blob} alt={item.title || tr("图片")} />
      <figcaption title={item.title || tr("图片")}>
        {item.title || tr("图片")}
      </figcaption>
    </figure>
  );
}

function SpotlightMindOutline({
  node,
  query,
  depth = 0,
}: {
  node: MindNode;
  query: string;
  depth?: number;
}) {
  return (
    <li>
      <div
        className="spotlight-outline-row"
        style={{ "--outline-depth": depth } as CSSProperties}
      >
        <span className="spotlight-outline-dot" aria-hidden="true" />
        <span>
          <QueryHighlight text={node.text || tr("空节点")} query={query} />
        </span>
      </div>
      {node.children.length > 0 && (
        <ul className="spotlight-outline-list">
          {node.children.map((child) => (
            <SpotlightMindOutline
              key={child.id}
              node={child}
              query={query}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function distanceBadgeText(distance: number): string {
  if (distance === 0) return tr("当前画布");
  return tr("距离 {0}", distance);
}

const MAX_PREVIEW_TEXT = 6000;

function SpotlightPreviewBody({
  result,
  query,
}: {
  result: SpotlightResult;
  query: string;
}) {
  const { card, category } = result;
  const textBoxRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const el = textBoxRef.current;
    if (!el || !query.trim()) return;
    const firstMark = el.querySelector("mark");
    if (firstMark) {
      firstMark.scrollIntoView({ block: "center" });
    } else {
      el.scrollTop = 0;
    }
  }, [result.key, query]);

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
                  <span>{name}</span>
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
          <SpotlightBlobImage blob={card.blob} alt={result.title} />
        ) : (
          <p className="spotlight-preview-muted">{tr("暂无图片预览")}</p>
        )}
      </div>
    );
  }
  if (category === "gallery") {
    const images = card.gallery || [];
    if (!images.length) {
      return (
        <p className="spotlight-preview-muted">{tr("图集暂无图片")}</p>
      );
    }
    return (
      <div className="spotlight-gallery-grid">
        {images.slice(0, 12).map((img) => (
          <SpotlightGalleryItem key={img.id} item={img} />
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
      return (
        <ul className="spotlight-outline-list is-root">
          <SpotlightMindOutline node={data.root} query={query} />
        </ul>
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
      return (
        <div className="spotlight-preview-flow">
          <p className="spotlight-preview-muted">
            {tr("{0} 节点 · {1} 连线", data.nodes.length, data.edges.length)}
          </p>
          <ul className="spotlight-chip-list">
            {data.nodes.slice(0, 40).map((n) => (
              <li key={n.id}>
                <QueryHighlight text={n.label || n.shape} query={query} />
              </li>
            ))}
          </ul>
        </div>
      );
    } catch {
      return (
        <p className="spotlight-preview-muted">{tr("无法解析流程图内容")}</p>
      );
    }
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
          <pre ref={textBoxRef} className="spotlight-preview-text">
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
  if (category === "meeting" && card.meeting) {
    const attendees = card.meeting.attendees || [];
    return (
      <div className="spotlight-preview-meeting">
        {(card.meeting.topic || attendees.length > 0) && (
          <div className="spotlight-meeting-meta">
            {card.meeting.topic && (
              <div>
                <span className="spotlight-preview-muted">{tr("会议主题")}</span>
                <strong>
                  <QueryHighlight text={card.meeting.topic} query={query} />
                </strong>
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
        {card.text.trim() ? (
          <pre ref={textBoxRef} className="spotlight-preview-text">
            <QueryHighlight
              text={card.text.slice(0, MAX_PREVIEW_TEXT)}
              query={query}
            />
          </pre>
        ) : (
          <p className="spotlight-preview-muted">{tr("暂无内容")}</p>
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
      <pre ref={textBoxRef} className="spotlight-preview-text is-mono">
        <QueryHighlight text={lines.join("\n")} query={query} />
      </pre>
    ) : (
      <p className="spotlight-preview-muted">{tr("工具组件")}</p>
    );
  }
  if (card.text && card.text.trim()) {
    const isMono = category === "mermaid" || category === "application";
    const truncated = card.text.length > MAX_PREVIEW_TEXT;
    return (
      <pre
        ref={textBoxRef}
        className={`spotlight-preview-text${isMono ? " is-mono" : ""}`}
      >
        <QueryHighlight
          text={truncated ? card.text.slice(0, MAX_PREVIEW_TEXT) : card.text}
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

export function SpotlightSearch({
  root,
  activePath,
  onClose,
  onSelect,
}: {
  root: Board;
  activePath: string[];
  onClose: () => void;
  onSelect: (result: SpotlightResult) => void;
}) {
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo(
    () => collectSpotlightItems(root, activePath),
    [root, activePath],
  );
  const results = useMemo(
    () => searchSpotlight(items, query),
    [items, query],
  );

  const safeIndex =
    results.length > 0 ? Math.min(activeIndex, results.length - 1) : 0;
  const activeResult = results[safeIndex];
  const activeOptionId = activeResult ? `${listboxId}-opt-${safeIndex}` : undefined;

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!activeOptionId) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[id="${CSS.escape(activeOptionId)}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeOptionId]);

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
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeResult) {
        onSelect(activeResult);
      }
    }
  };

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
          <Search size={18} className="spotlight-input-icon" />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            aria-label={tr("Spotlight 搜索")}
            placeholder={tr("搜索所有画布的标题与内容…")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="spotlight-clear-btn"
              aria-label={tr("清空搜索")}
              onClick={() => {
                setQuery("");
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
            {results.length === 0 ? (
              <div className="spotlight-empty">
                <Search size={24} />
                <p>
                  {query.trim()
                    ? tr("未找到匹配的组件")
                    : tr("当前工作区暂无组件")}
                </p>
              </div>
            ) : (
              results.map((result, idx) => {
                const showGroupHeader =
                  idx === 0 || results[idx - 1].distance !== result.distance;
                const selected = idx === safeIndex;
                return (
                  <Fragment key={result.key}>
                    {showGroupHeader && (
                      <div
                        className="spotlight-group-label"
                        role="presentation"
                      >
                        {distanceBadgeText(result.distance)}
                      </div>
                    )}
                    <div
                      id={`${listboxId}-opt-${idx}`}
                      role="option"
                      aria-selected={selected}
                      data-card-id={result.cardId}
                      data-distance={result.distance}
                      data-spotlight-index={idx}
                      className={`spotlight-option${selected ? " is-selected" : ""}`}
                      onPointerMove={(e) => {
                        const prev = lastPointerRef.current;
                        if (
                          prev &&
                          prev.x === e.clientX &&
                          prev.y === e.clientY
                        ) {
                          return;
                        }
                        lastPointerRef.current = { x: e.clientX, y: e.clientY };
                        if (!selected) setActiveIndex(idx);
                      }}
                      onClick={() => onSelect(result)}
                    >
                      <div className="spotlight-option-icon">
                        <SpotlightIcon
                          category={result.category}
                          card={result.card}
                          size={16}
                        />
                      </div>
                      <div className="spotlight-option-main">
                        <div className="spotlight-option-head">
                          <span className="spotlight-option-title">
                            <HighlightText
                              text={result.title}
                              ranges={result.titleMatches}
                            />
                          </span>
                          {result.card.pin && (
                            <Pin
                              size={11}
                              className="spotlight-option-pin"
                              aria-label={tr("已置顶")}
                            />
                          )}
                        </div>
                        {result.snippet && (
                          <div className="spotlight-option-snippet">
                            <HighlightText
                              text={result.snippet.text}
                              ranges={result.snippet.matches}
                            />
                          </div>
                        )}
                        <div className="spotlight-option-meta">
                          <span className="spotlight-option-path">
                            {result.canvasBreadcrumb}
                          </span>
                          <span className="spotlight-option-type">
                            {result.typeLabel}
                          </span>
                        </div>
                      </div>
                    </div>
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
            {activeResult ? (
              <>
                <div className="spotlight-preview-header">
                  <div className="spotlight-preview-title-row">
                    <SpotlightIcon
                      category={activeResult.category}
                      card={activeResult.card}
                      size={18}
                    />
                    <h3 title={activeResult.title}>
                      <HighlightText
                        text={activeResult.title}
                        ranges={activeResult.titleMatches}
                      />
                    </h3>
                  </div>
                  <div className="spotlight-preview-badges">
                    <span className="spotlight-badge">
                      {activeResult.typeLabel}
                    </span>
                    <span className="spotlight-badge is-distance">
                      {distanceBadgeText(activeResult.distance)}
                    </span>
                  </div>
                  <div className="spotlight-preview-path">
                    <PanelsTopLeft size={12} />
                    <span>{activeResult.canvasBreadcrumb}</span>
                  </div>
                </div>

                <div
                  className="spotlight-preview-card"
                  data-custom-color={
                    !activeResult.card.locked && !activeResult.card.masked
                      ? customColor(activeResult.card.color)
                      : undefined
                  }
                  style={
                    !activeResult.card.locked && !activeResult.card.masked
                      ? { background: surfaceColor(activeResult.card.color) }
                      : undefined
                  }
                >
                  <SpotlightPreviewBody result={activeResult} query={query} />
                </div>

                {!activeResult.card.locked &&
                  !activeResult.card.masked &&
                  (activeResult.card.remark || activeResult.card.pin) && (
                    <div className="spotlight-preview-extra">
                      {activeResult.card.pin && (
                        <div>
                          <Pin size={12} />
                          <span>{activeResult.card.pin}</span>
                        </div>
                      )}
                      {activeResult.card.remark && (
                        <div>
                          <span className="spotlight-preview-muted">
                            {tr("备注")}
                          </span>
                          <span>
                            <QueryHighlight
                              text={activeResult.card.remark}
                              query={query}
                            />
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                <div className="spotlight-preview-cta">
                  <button
                    type="button"
                    className="spotlight-jump-btn"
                    onClick={() => onSelect(activeResult)}
                  >
                    <ArrowUpRight size={14} />
                    <span>{tr("前往此组件")}</span>
                  </button>
                </div>
              </>
            ) : (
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
            <span>
              <kbd>Enter</kbd> {tr("跳转")}
            </span>
            <span>
              <kbd>Esc</kbd> {tr("关闭")}
            </span>
          </div>
          <span className="spotlight-count">
            {tr("共 {0} 项", results.length)}
          </span>
        </div>
      </section>
    </ModalBackdrop>
  );
}
