import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  ArrowUpRight,
  Bot,
  Box,
  Calculator,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CloudSun,
  Code2,
  Download,
  EyeOff,
  FileText,
  Folder,
  Image,
  LayoutGrid,
  List,
  ListTodo,
  LockKeyhole,
  Monitor,
  Network,
  NotebookPen,
  PanelsTopLeft,
  Pencil,
  Pin,
  Play,
  Search,
  Terminal,
  Trash2,
  Workflow,
  X,
} from "./icons";
import {
  ancestorKeysForPath,
  buildFileTree,
  canvasKeyForPath,
  collectCanvasKeys,
  filterFileTree,
  findTreeNode,
  flattenVisibleTree,
  formatFileSize,
  type FileTreeCanvasNode,
  type FileTreeCardNode,
  type FileTreeCategory,
  type FileTreeNode,
  type FileTreeSort,
} from "./fileTreeData";
import { parseFlowchart } from "./flowchartData";
import { cardRect } from "./geometry";
import { locale, t as tr } from "./i18n";
import { parseMindMap, type MindNode } from "./mindMapData";
import { parseMatterState } from "./scheduleData";
import type { Board, Card, GalleryImage } from "./storage";
import { toolState } from "./tools";

function CategoryIcon({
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

function BlobImagePreview({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState<string>("");
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  if (!url) return null;
  return <img src={url} alt={alt} />;
}

function GalleryThumbnail({ item }: { item: GalleryImage }) {
  return (
    <figure className="file-tree-gallery-item">
      <BlobImagePreview blob={item.blob} alt={item.title || tr("图片")} />
      <figcaption title={item.title || tr("图片")}>
        {item.title || tr("图片")}
      </figcaption>
    </figure>
  );
}

function MindMapOutline({ node, depth = 0 }: { node: MindNode; depth?: number }) {
  return (
    <li className="file-tree-outline-item">
      <div
        className="file-tree-outline-label"
        style={{ "--outline-depth": depth } as CSSProperties}
      >
        <span className="file-tree-outline-dot" aria-hidden="true" />
        <span>{node.text || tr("空节点")}</span>
      </div>
      {node.children.length > 0 && (
        <ul className="file-tree-outline-list">
          {node.children.map((child) => (
            <MindMapOutline key={child.id} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function formatDate(ts?: number): string {
  if (typeof ts !== "number" || !Number.isFinite(ts)) return "";
  try {
    return new Intl.DateTimeFormat(locale(), {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

const MAX_TEXT_PREVIEW = 12_000;

function CardPreview({
  node,
  onUnlock,
  onToggleTodoTask,
}: {
  node: FileTreeCardNode;
  onUnlock: () => void;
  onToggleTodoTask: (taskId: string) => void;
}) {
  const { card, category } = node;
  if (card.locked) {
    return (
      <div className="file-tree-preview-empty is-protected">
        <LockKeyhole size={28} />
        <p>{tr("此组件已加密锁定，解锁后可查看内容。")}</p>
        <button type="button" className="file-tree-btn primary" onClick={onUnlock}>
          <LockKeyhole size={15} />
          <span>{tr("解锁组件")}</span>
        </button>
      </div>
    );
  }
  if (card.masked) {
    return (
      <div className="file-tree-preview-empty is-protected">
        <EyeOff size={28} />
        <p>{tr("此组件已开启遮罩保护，请在画布中取消遮罩后查看内容。")}</p>
      </div>
    );
  }
  if (category === "image") {
    return (
      <div className="file-tree-image-preview">
        {card.blob ? (
          <BlobImagePreview blob={card.blob} alt={node.name} />
        ) : (
          <p className="file-tree-muted">{tr("暂无图片预览")}</p>
        )}
      </div>
    );
  }
  if (category === "gallery") {
    const images = card.gallery || [];
    if (!images.length) {
      return (
        <div className="file-tree-preview-empty">
          <Image size={28} />
          <p>{tr("图集暂无图片")}</p>
        </div>
      );
    }
    return (
      <div className="file-tree-gallery-grid">
        {images.map((img) => (
          <GalleryThumbnail key={img.id} item={img} />
        ))}
      </div>
    );
  }
  if (category === "todo") {
    const tasks = card.tasks || [];
    const doneCount = tasks.filter((t) => t.done).length;
    const percent = tasks.length
      ? Math.round((doneCount / tasks.length) * 100)
      : 0;
    return (
      <div className="file-tree-todo-preview">
        <div className="file-tree-todo-progress">
          <span>{tr("已完成 {0}/{1}", doneCount, tasks.length)}</span>
          <div className="file-tree-progress-track" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
          <span className="file-tree-muted">{percent}%</span>
        </div>
        {tasks.length === 0 ? (
          <p className="file-tree-muted">{tr("暂无待办项")}</p>
        ) : (
          <ul className="file-tree-todo-list">
            {tasks.map((task) => (
              <li key={task.id} className={task.done ? "is-done" : undefined}>
                <label>
                  <input
                    type="checkbox"
                    checked={task.done}
                    onChange={() => onToggleTodoTask(task.id)}
                  />
                  <span>{task.text || tr("未命名任务")}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if (category === "mindmap") {
    try {
      const data = parseMindMap(card.text);
      return (
        <ul className="file-tree-outline-list is-root">
          <MindMapOutline node={data.root} />
        </ul>
      );
    } catch {
      return <p className="file-tree-muted">{tr("无法解析思维导图内容")}</p>;
    }
  }
  if (category === "flowchart") {
    try {
      const data = parseFlowchart(card.text);
      return (
        <div className="file-tree-flowchart-preview">
          <p className="file-tree-summary-line">
            {tr("{0} 节点 · {1} 连线", data.nodes.length, data.edges.length)}
          </p>
          {data.nodes.length > 0 && (
            <ul className="file-tree-chip-list">
              {data.nodes.slice(0, 60).map((n) => (
                <li key={n.id}>{n.label || n.shape}</li>
              ))}
            </ul>
          )}
        </div>
      );
    } catch {
      return <p className="file-tree-muted">{tr("无法解析流程图内容")}</p>;
    }
  }
  if (category === "matter") {
    const matter = parseMatterState(card.text);
    return (
      <div className="file-tree-matter-preview">
        <div className="file-tree-matter-meta">
          <span>{matter.date}</span>
          {matter.time && <span>{matter.time}</span>}
          {Boolean(matter.completedDates?.includes(matter.date)) && (
            <span className="file-tree-badge is-success">{tr("已完成")}</span>
          )}
        </div>
        <p className="file-tree-matter-title">{matter.title || tr("事项")}</p>
        {matter.details && (
          <pre className="file-tree-text-preview">{matter.details}</pre>
        )}
      </div>
    );
  }
  if (category === "mermaid") {
    return card.text.trim() ? (
      <pre className="file-tree-text-preview is-mono">{card.text}</pre>
    ) : (
      <p className="file-tree-muted">{tr("暂无内容")}</p>
    );
  }
  if (category === "application") {
    return (
      <pre className="file-tree-text-preview is-mono">
        {card.text.trim() || tr("未配置路径或命令")}
      </pre>
    );
  }
  if (category === "tool") {
    const state = toolState(card.text);
    const lines = [
      state.city ? `${tr("城市")}: ${state.city}` : "",
      state.expression ? `${tr("表达式")}: ${state.expression}` : "",
      state.amount ? `${state.amount} ${state.from || ""} → ${state.to || ""}` : "",
    ].filter(Boolean);
    return lines.length > 0 ? (
      <pre className="file-tree-text-preview">{lines.join("\n")}</pre>
    ) : (
      <p className="file-tree-muted">{tr("工具组件")}</p>
    );
  }
  if (
    category === "pdf" ||
    category === "docx" ||
    category === "xlsx" ||
    category === "pptx"
  ) {
    return (
      <div className="file-tree-doc-summary">
        <CategoryIcon category={category} card={card} size={32} />
        <div>
          <strong>{node.name}</strong>
          <p className="file-tree-muted">
            {[
              node.typeLabel,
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
      <div className="file-tree-meeting-preview">
        {(card.meeting.topic || attendees.length > 0) && (
          <div className="file-tree-meeting-meta">
            {card.meeting.topic && (
              <div>
                <span className="file-tree-muted">{tr("会议主题")}</span>
                <strong>{card.meeting.topic}</strong>
              </div>
            )}
            {attendees.length > 0 && (
              <div>
                <span className="file-tree-muted">{tr("参会人员")}</span>
                <span>{attendees.join("、")}</span>
              </div>
            )}
          </div>
        )}
        {card.text.trim() ? (
          <pre className="file-tree-text-preview">
            {card.text.slice(0, MAX_TEXT_PREVIEW)}
            {card.text.length > MAX_TEXT_PREVIEW ? "\n…" : ""}
          </pre>
        ) : (
          <p className="file-tree-muted">{tr("暂无内容")}</p>
        )}
      </div>
    );
  }
  if (card.text && card.text.trim()) {
    const truncated = card.text.length > MAX_TEXT_PREVIEW;
    return (
      <div className="file-tree-text-wrap">
        <pre className="file-tree-text-preview">
          {truncated ? card.text.slice(0, MAX_TEXT_PREVIEW) : card.text}
        </pre>
        {truncated && (
          <p className="file-tree-muted">{tr("内容较长，仅预览前部分")}</p>
        )}
      </div>
    );
  }
  return (
    <div className="file-tree-preview-empty">
      <CategoryIcon category={category} card={card} size={28} />
      <p>
        {formatFileSize(card.blob?.size) || tr("暂无可预览内容")}
      </p>
    </div>
  );
}

export function FileTreeView({
  root,
  activePath,
  onOpenCanvas,
  onLocateCard,
  onUnlockCard,
  onRenameCard,
  onDeleteCard,
  onDownloadCard,
  onToggleTodoTask,
}: {
  root: Board;
  activePath: string[];
  onOpenCanvas: (path: string[]) => void;
  onLocateCard: (parentPath: string[], cardId: string) => void;
  onUnlockCard: (parentPath: string[], cardId: string) => void;
  onRenameCard: (parentPath: string[], cardId: string, nextTitle: string) => void;
  onDeleteCard: (parentPath: string[], cardId: string) => void;
  onDownloadCard: (card: Card) => void;
  onToggleTodoTask: (
    parentPath: string[],
    cardId: string,
    taskId: string,
  ) => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<FileTreeSort>("folders-first");
  const [dirLayout, setDirLayout] = useState<"list" | "grid">("list");
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(
    () =>
      new Set([
        "root",
        ...ancestorKeysForPath(activePath),
        canvasKeyForPath(activePath),
      ]),
  );
  const [selectedKey, setSelectedKey] = useState<string>(() =>
    canvasKeyForPath(activePath),
  );
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const rawTree = useMemo(() => buildFileTree(root, sort), [root, sort]);
  const filterResult = useMemo(
    () => filterFileTree(rawTree, query),
    [rawTree, query],
  );
  const displayTree = filterResult.tree;
  const activeCanvasKey = useMemo(
    () => canvasKeyForPath(activePath),
    [activePath],
  );

  const effectiveExpanded = useMemo(() => {
    if (!query.trim()) return expandedKeys;
    const merged = new Set(expandedKeys);
    for (const k of filterResult.autoExpandKeys) merged.add(k);
    return merged;
  }, [expandedKeys, filterResult.autoExpandKeys, query]);

  const selectedNode = useMemo(() => {
    return (
      findTreeNode(rawTree, selectedKey) ||
      findTreeNode(rawTree, "root") ||
      rawTree
    );
  }, [rawTree, selectedKey]);

  const selectedDisplayNode = useMemo(() => {
    return (
      findTreeNode(displayTree, selectedNode.key) ||
      (query.trim() ? selectedNode : displayTree)
    );
  }, [displayTree, selectedNode, query]);

  useEffect(() => {
    if (selectedNode.key !== selectedKey) {
      setSelectedKey(selectedNode.key);
    }
  }, [selectedNode.key, selectedKey]);

  useEffect(() => {
    if (renamingKey) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingKey]);

  const visibleNodes = useMemo(
    () => flattenVisibleTree(displayTree, effectiveExpanded),
    [displayTree, effectiveExpanded],
  );

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const ensureExpanded = (keys: string[]) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedKeys(new Set(collectCanvasKeys(rawTree)));
  };

  const collapseAll = () => {
    setExpandedKeys(new Set(["root"]));
  };

  const selectNode = (node: FileTreeNode, expandParent = false) => {
    setSelectedKey(node.key);
    setConfirmDeleteKey(null);
    if (renamingKey && renamingKey !== node.key) setRenamingKey(null);
    if (expandParent) {
      ensureExpanded([
        ...ancestorKeysForPath(node.parentPath),
        canvasKeyForPath(node.parentPath),
      ]);
    }
  };

  const focusTreeItem = (key: string) => {
    requestAnimationFrame(() => {
      treeRef.current
        ?.querySelector<HTMLElement>(
          `[role="treeitem"][data-node-key="${CSS.escape(key)}"]`,
        )
        ?.focus({ preventScroll: false });
    });
  };

  const handleTreeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
      return;
    const currentIndex = visibleNodes.findIndex((n) => n.key === selectedNode.key);
    if (currentIndex === -1) return;
    const current = visibleNodes[currentIndex];

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = visibleNodes[Math.min(currentIndex + 1, visibleNodes.length - 1)];
      if (next) {
        selectNode(next);
        focusTreeItem(next.key);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = visibleNodes[Math.max(currentIndex - 1, 0)];
      if (prev) {
        selectNode(prev);
        focusTreeItem(prev.key);
      }
    } else if (event.key === "Home") {
      event.preventDefault();
      const first = visibleNodes[0];
      if (first) {
        selectNode(first);
        focusTreeItem(first.key);
      }
    } else if (event.key === "End") {
      event.preventDefault();
      const last = visibleNodes[visibleNodes.length - 1];
      if (last) {
        selectNode(last);
        focusTreeItem(last.key);
      }
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (current.nodeType === "canvas") {
        if (!effectiveExpanded.has(current.key)) {
          ensureExpanded([current.key]);
        } else if (current.children.length > 0) {
          selectNode(current.children[0]);
          focusTreeItem(current.children[0].key);
        }
      }
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (current.nodeType === "canvas" && effectiveExpanded.has(current.key)) {
        if (!current.isRoot || current.children.length > 0) {
          toggleExpand(current.key);
        }
      } else if (!(current.nodeType === "canvas" && current.isRoot)) {
        const parentKey = canvasKeyForPath(current.parentPath);
        const parent = findTreeNode(displayTree, parentKey);
        if (parent) {
          selectNode(parent);
          focusTreeItem(parent.key);
        }
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (current.nodeType === "canvas") {
        if (event.shiftKey) {
          onOpenCanvas(current.canvasPath);
        } else {
          toggleExpand(current.key);
        }
      } else if (current.card.locked) {
        onUnlockCard(current.parentPath, current.cardId);
      } else {
        onLocateCard(current.parentPath, current.cardId);
      }
    }
  };

  const beginRename = (node: FileTreeNode) => {
    if (!node.card || node.card.locked || node.card.masked) return;
    setRenamingKey(node.key);
    setRenameDraft(node.card.title || node.name);
    setConfirmDeleteKey(null);
  };

  const commitRename = () => {
    if (!renamingKey) return;
    const node = findTreeNode(rawTree, renamingKey);
    const trimmed = renameDraft.trim();
    if (node?.card && node.cardId && trimmed) {
      onRenameCard(node.parentPath, node.cardId, trimmed);
    }
    setRenamingKey(null);
  };

  const handleDelete = (node: FileTreeNode) => {
    if (!node.cardId) return;
    const parentKey = canvasKeyForPath(node.parentPath);
    onDeleteCard(node.parentPath, node.cardId);
    setConfirmDeleteKey(null);
    setSelectedKey(parentKey);
  };

  const renderTreeNode = (node: FileTreeNode) => {
    const isCanvas = node.nodeType === "canvas";
    const isExpanded = isCanvas && effectiveExpanded.has(node.key);
    const isSelected = selectedNode.key === node.key;
    const isActiveCanvas = isCanvas && node.key === activeCanvasKey;
    const hasChildren = isCanvas && node.children.length > 0;

    return (
      <div key={node.key} className="file-tree-branch" role="none">
        <div
          role="treeitem"
          aria-level={node.depth + 1}
          aria-selected={isSelected}
          aria-expanded={isCanvas ? isExpanded : undefined}
          data-node-key={node.key}
          data-node-kind={node.category}
          tabIndex={isSelected ? 0 : -1}
          className={`file-tree-row${isSelected ? " is-selected" : ""}${isActiveCanvas ? " is-current-canvas" : ""}`}
          style={{ "--tree-depth": node.depth } as CSSProperties}
          onClick={() => selectNode(node)}
          onDoubleClick={() => {
            if (isCanvas) {
              toggleExpand(node.key);
            } else if (node.card.locked) {
              onUnlockCard(node.parentPath, node.cardId);
            } else {
              onLocateCard(node.parentPath, node.cardId);
            }
          }}
        >
          {isCanvas ? (
            <button
              type="button"
              className="file-tree-disclosure"
              aria-label={isExpanded ? tr("折叠") : tr("展开")}
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(node.key);
              }}
              style={{ visibility: hasChildren ? "visible" : "hidden" }}
            >
              {isExpanded ? (
                <ChevronDown size={14} />
              ) : (
                <ChevronRight size={14} />
              )}
            </button>
          ) : (
            <span className="file-tree-disclosure-spacer" aria-hidden="true" />
          )}
          <CategoryIcon category={node.category} card={node.card} size={15} />
          <span className="file-tree-label" title={node.name}>
            {node.name}
          </span>
          <span className="file-tree-row-badges">
            {isActiveCanvas && (
              <span className="file-tree-current-tag">{tr("当前")}</span>
            )}
            {node.card?.pin && (
              <Pin size={11} className="file-tree-row-flag" aria-label={tr("已置顶")} />
            )}
            {node.card?.masked && !node.card.locked && (
              <EyeOff size={11} className="file-tree-row-flag" aria-label={tr("已遮罩")} />
            )}
            {isCanvas && hasChildren && (
              <span className="file-tree-count">{node.children.length}</span>
            )}
          </span>
        </div>
        {isCanvas && isExpanded && hasChildren && (
          <div className="file-tree-children" role="group">
            {node.children.map(renderTreeNode)}
          </div>
        )}
      </div>
    );
  };

  const canRenameSelected =
    selectedNode.card && !selectedNode.card.locked && !selectedNode.card.masked;
  const canDeleteSelected = Boolean(
    selectedNode.cardId &&
      !(selectedNode.nodeType === "canvas" && selectedNode.isRoot),
  );
  const canDownloadSelected = Boolean(
    selectedNode.nodeType === "card" &&
      selectedNode.card.blob &&
      !selectedNode.card.locked &&
      !selectedNode.card.masked &&
      (selectedNode.card.kind === "file" || selectedNode.card.kind === "image"),
  );

  const canvasChildren: FileTreeNode[] =
    selectedNode.nodeType === "canvas"
      ? selectedDisplayNode.nodeType === "canvas" &&
        selectedDisplayNode.key === selectedNode.key
        ? selectedDisplayNode.children
        : selectedNode.children
      : [];

  return (
    <section
      className="file-tree-view"
      aria-label={tr("文件树视图")}
      data-testid="file-tree-view"
    >
      <div className="file-tree-shell">
        <aside className="file-tree-sidebar">
          <div className="file-tree-sidebar-header">
            <div className="file-tree-title-group">
              <h2>{tr("文件树")}</h2>
              <span className="file-tree-total-pill">
                {query.trim()
                  ? tr("匹配 {0} 项", filterResult.matchCount)
                  : tr("{0} 项", rawTree.totalCount)}
              </span>
            </div>
            <div className="file-tree-header-actions">
              <button
                type="button"
                className="file-tree-icon-btn"
                aria-label={tr("全部展开")}
                data-tooltip={tr("全部展开")}
                onClick={expandAll}
              >
                <ChevronDown size={15} />
              </button>
              <button
                type="button"
                className="file-tree-icon-btn"
                aria-label={tr("全部折叠")}
                data-tooltip={tr("全部折叠")}
                onClick={collapseAll}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
          <div className="file-tree-controls">
            <div className="file-tree-search-wrap">
              <Search size={14} className="file-tree-search-icon" />
              <input
                type="search"
                className="file-tree-search"
                aria-label={tr("搜索组件")}
                placeholder={tr("搜索组件或画布…")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="file-tree-search-clear"
                  aria-label={tr("清空搜索")}
                  onClick={() => setQuery("")}
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <select
              className="file-tree-sort"
              aria-label={tr("排序方式")}
              value={sort}
              onChange={(e) => setSort(e.target.value as FileTreeSort)}
            >
              <option value="folders-first">{tr("文件夹优先")}</option>
              <option value="name">{tr("按名称")}</option>
              <option value="type">{tr("按类型")}</option>
              <option value="created">{tr("按创建时间")}</option>
            </select>
          </div>
          <div
            ref={treeRef}
            className="file-tree-list"
            role="tree"
            aria-label={tr("组件文件树")}
            onKeyDown={handleTreeKeyDown}
          >
            {renderTreeNode(displayTree)}
            {query.trim() && filterResult.matchCount === 0 && (
              <p className="file-tree-search-empty">{tr("未找到匹配的组件")}</p>
            )}
          </div>
        </aside>

        <section className="file-tree-detail" aria-label={tr("组件详情")}>
          <nav className="file-tree-breadcrumb" aria-label={tr("组件路径")}>
            {selectedNode.breadcrumb.map((crumb, idx) => {
              const last = idx === selectedNode.breadcrumb.length - 1;
              return (
                <span key={crumb.key} className="file-tree-crumb-item">
                  {idx > 0 && (
                    <ChevronRight size={13} className="file-tree-crumb-sep" />
                  )}
                  <button
                    type="button"
                    aria-current={last ? "location" : undefined}
                    onClick={() => {
                      const target = findTreeNode(rawTree, crumb.key);
                      if (target) {
                        selectNode(target, true);
                        if (target.nodeType === "canvas") {
                          ensureExpanded([target.key]);
                        }
                      }
                    }}
                  >
                    {crumb.name}
                  </button>
                </span>
              );
            })}
          </nav>

          <div className="file-tree-detail-header">
            <div className="file-tree-detail-title">
              <div className="file-tree-detail-icon">
                <CategoryIcon
                  category={selectedNode.category}
                  card={selectedNode.card}
                  size={22}
                />
              </div>
              <div className="file-tree-detail-heading">
                {renamingKey === selectedNode.key ? (
                  <form
                    className="file-tree-rename-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitRename();
                    }}
                  >
                    <input
                      ref={renameInputRef}
                      type="text"
                      aria-label={tr("新名称")}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          setRenamingKey(null);
                        }
                      }}
                    />
                    <button
                      type="submit"
                      className="file-tree-icon-btn is-primary"
                      aria-label={tr("保存名称")}
                    >
                      <Check size={14} />
                    </button>
                    <button
                      type="button"
                      className="file-tree-icon-btn"
                      aria-label={tr("取消重命名")}
                      onClick={() => setRenamingKey(null)}
                    >
                      <X size={14} />
                    </button>
                  </form>
                ) : (
                  <h1>{selectedNode.name}</h1>
                )}
                <div className="file-tree-detail-sub">
                  <span className="file-tree-type-badge">
                    {selectedNode.typeLabel}
                  </span>
                  {selectedNode.summary && (
                    <span className="file-tree-muted">
                      {selectedNode.summary}
                    </span>
                  )}
                  {selectedNode.nodeType === "canvas" &&
                    selectedNode.key === activeCanvasKey && (
                      <span className="file-tree-badge is-accent">
                        {tr("当前画布")}
                      </span>
                    )}
                </div>
              </div>
            </div>

            <div className="file-tree-detail-actions">
              {selectedNode.nodeType === "canvas" ? (
                <>
                  <button
                    type="button"
                    className="file-tree-btn primary"
                    onClick={() => onOpenCanvas(selectedNode.canvasPath)}
                  >
                    <PanelsTopLeft size={15} />
                    <span>{tr("在画布中打开")}</span>
                  </button>
                  <div
                    className="file-tree-layout-toggle"
                    role="group"
                    aria-label={tr("目录显示方式")}
                  >
                    <button
                      type="button"
                      aria-label={tr("列表视图")}
                      aria-pressed={dirLayout === "list"}
                      className={dirLayout === "list" ? "is-active" : undefined}
                      onClick={() => setDirLayout("list")}
                    >
                      <List size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={tr("网格视图")}
                      aria-pressed={dirLayout === "grid"}
                      className={dirLayout === "grid" ? "is-active" : undefined}
                      onClick={() => setDirLayout("grid")}
                    >
                      <LayoutGrid size={15} />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="file-tree-btn primary"
                    onClick={() =>
                      onLocateCard(selectedNode.parentPath, selectedNode.cardId)
                    }
                  >
                    <ArrowUpRight size={15} />
                    <span>{tr("在画布中定位")}</span>
                  </button>
                  {canDownloadSelected && selectedNode.card && (
                    <button
                      type="button"
                      className="file-tree-btn"
                      onClick={() => onDownloadCard(selectedNode.card!)}
                    >
                      <Download size={15} />
                      <span>{tr("下载")}</span>
                    </button>
                  )}
                </>
              )}
              {canRenameSelected && (
                <button
                  type="button"
                  className="file-tree-btn"
                  onClick={() => beginRename(selectedNode)}
                >
                  <Pencil size={15} />
                  <span>{tr("重命名")}</span>
                </button>
              )}
              {canDeleteSelected &&
                (confirmDeleteKey === selectedNode.key ? (
                  <div className="file-tree-confirm-delete">
                    <button
                      type="button"
                      className="file-tree-btn danger"
                      onClick={() => handleDelete(selectedNode)}
                    >
                      <span>{tr("确认删除")}</span>
                    </button>
                    <button
                      type="button"
                      className="file-tree-btn"
                      onClick={() => setConfirmDeleteKey(null)}
                    >
                      <span>{tr("取消")}</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="file-tree-btn is-danger-ghost"
                    onClick={() => setConfirmDeleteKey(selectedNode.key)}
                  >
                    <Trash2 size={15} />
                    <span>{tr("删除")}</span>
                  </button>
                ))}
            </div>
          </div>

          <div className="file-tree-detail-body">
            {selectedNode.nodeType === "canvas" ? (
              canvasChildren.length === 0 ? (
                <div className="file-tree-empty-dir">
                  <Folder size={34} />
                  <p>{tr("此画布暂无组件")}</p>
                  <button
                    type="button"
                    className="file-tree-btn"
                    onClick={() => onOpenCanvas(selectedNode.canvasPath)}
                  >
                    <span>{tr("前往画布")}</span>
                  </button>
                </div>
              ) : dirLayout === "list" ? (
                <div className="file-tree-dir-table-wrap">
                  <table className="file-tree-dir-table">
                    <thead>
                      <tr>
                        <th>{tr("名称")}</th>
                        <th>{tr("类型")}</th>
                        <th>{tr("摘要")}</th>
                        <th className="is-actions">{tr("操作")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {canvasChildren.map((child) => (
                        <tr
                          key={child.key}
                          data-dir-key={child.key}
                          onClick={() => {
                            selectNode(child);
                            ensureExpanded([selectedNode.key]);
                          }}
                          onDoubleClick={() => {
                            if (child.nodeType === "canvas") {
                              selectNode(child);
                              ensureExpanded([selectedNode.key, child.key]);
                            } else if (child.card.locked) {
                              onUnlockCard(child.parentPath, child.cardId);
                            } else {
                              onLocateCard(child.parentPath, child.cardId);
                            }
                          }}
                        >
                          <td>
                            <div className="file-tree-cell-name">
                              <CategoryIcon
                                category={child.category}
                                card={child.card}
                                size={16}
                              />
                              <span title={child.name}>{child.name}</span>
                            </div>
                          </td>
                          <td>
                            <span className="file-tree-muted">
                              {child.typeLabel}
                            </span>
                          </td>
                          <td>
                            <span
                              className="file-tree-muted file-tree-cell-summary"
                              title={child.summary}
                            >
                              {child.summary || "—"}
                            </span>
                          </td>
                          <td className="is-actions">
                            <button
                              type="button"
                              className="file-tree-row-action"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (child.nodeType === "canvas") {
                                  onOpenCanvas(child.canvasPath);
                                } else {
                                  onLocateCard(child.parentPath, child.cardId);
                                }
                              }}
                            >
                              {child.nodeType === "canvas"
                                ? tr("进入")
                                : tr("定位")}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="file-tree-dir-grid">
                  {canvasChildren.map((child) => (
                    <button
                      key={child.key}
                      type="button"
                      className="file-tree-grid-card"
                      data-dir-key={child.key}
                      onClick={() => {
                        selectNode(child);
                        ensureExpanded([selectedNode.key]);
                      }}
                      onDoubleClick={() => {
                        if (child.nodeType === "canvas") {
                          selectNode(child);
                          ensureExpanded([selectedNode.key, child.key]);
                        } else if (child.card.locked) {
                          onUnlockCard(child.parentPath, child.cardId);
                        } else {
                          onLocateCard(child.parentPath, child.cardId);
                        }
                      }}
                    >
                      <div className="file-tree-grid-icon">
                        <CategoryIcon
                          category={child.category}
                          card={child.card}
                          size={24}
                        />
                      </div>
                      <span className="file-tree-grid-name" title={child.name}>
                        {child.name}
                      </span>
                      <span className="file-tree-grid-meta">
                        {child.summary || child.typeLabel}
                      </span>
                    </button>
                  ))}
                </div>
              )
            ) : (
              <div className="file-tree-card-detail">
                <div className="file-tree-preview-panel">
                  <CardPreview
                    node={selectedNode}
                    onUnlock={() =>
                      onUnlockCard(selectedNode.parentPath, selectedNode.cardId)
                    }
                    onToggleTodoTask={(taskId) =>
                      onToggleTodoTask(
                        selectedNode.parentPath,
                        selectedNode.cardId,
                        taskId,
                      )
                    }
                  />
                </div>
                <dl className="file-tree-meta-grid">
                  <div>
                    <dt>{tr("所在画布")}</dt>
                    <dd>
                      {selectedNode.breadcrumb
                        .slice(0, -1)
                        .map((b) => b.name)
                        .join(" / ") || tr("根画布")}
                    </dd>
                  </div>
                  <div>
                    <dt>{tr("组件类型")}</dt>
                    <dd>{selectedNode.typeLabel}</dd>
                  </div>
                  {selectedNode.card.pin && (
                    <div>
                      <dt>{tr("置顶")}</dt>
                      <dd>{selectedNode.card.pin}</dd>
                    </div>
                  )}
                  {selectedNode.card.remark &&
                    !selectedNode.card.locked &&
                    !selectedNode.card.masked && (
                      <div>
                        <dt>{tr("备注")}</dt>
                        <dd>{selectedNode.card.remark}</dd>
                      </div>
                    )}
                  {formatFileSize(selectedNode.card.blob?.size) &&
                    !selectedNode.card.locked && (
                      <div>
                        <dt>{tr("大小")}</dt>
                        <dd>{formatFileSize(selectedNode.card.blob?.size)}</dd>
                      </div>
                    )}
                  {selectedNode.createdAt && (
                    <div>
                      <dt>{tr("创建时间")}</dt>
                      <dd>{formatDate(selectedNode.createdAt)}</dd>
                    </div>
                  )}
                  {selectedNode.updatedAt && (
                    <div>
                      <dt>{tr("更新时间")}</dt>
                      <dd>{formatDate(selectedNode.updatedAt)}</dd>
                    </div>
                  )}
                  <div>
                    <dt>{tr("位置与尺寸")}</dt>
                    <dd className="is-mono">
                      {(() => {
                        const rect = cardRect(selectedNode.card);
                        return `(${Math.round(rect.x)}, ${Math.round(rect.y)}) · ${Math.round(rect.width)} × ${Math.round(rect.height)}`;
                      })()}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
