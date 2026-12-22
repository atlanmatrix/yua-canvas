import { FlowchartPreview } from "./Flowchart";
import { MindMap } from "./MindMap";
import { cardPorts } from "./connectionPorts";
import { AgentCard } from "./AgentCard";
import { MatterCard } from "./MatterCard";
import { LockedContent } from "./ComponentLock";
import React, { memo, useEffect, useRef, useState } from "react";
import {
  FileText,
  Check,
  MoreHorizontal,
  PanelsTopLeft,
  Plus,
  Download,
  Copy,
  Play,
  ArrowUpRight,
  Paintbrush,
  ListChecks,
} from "./icons";
import { cardContentBox, supportsCardPaint } from "./cardPaint";
import { CardStrokeLayer } from "./CardPaintOverlay";
import type { Card, Task } from "./storage";
import type { ContactEntry } from "./contactsData";
import { replaceBoard, type useCanvasWorkspace } from "./workspace";
import { cardRect } from "./geometry";
import {
  isTextFile,
  isMarkdownFile,
  isPdfFile,
  shouldHideTextCardTitle,
} from "./clipboard";
import { isXlsxFile, officeKind } from "./files";
import { sameEndpoint, type Endpoint } from "./connections";
import { isApplicationKind } from "./appAssociations";
import { ApplicationCard } from "./ApplicationCard";
import { Attachment } from "./Attachment";
import { GalleryCard } from "./GalleryCard";
import { Diagram } from "./Markdown";
import { Miniature } from "./Miniature";
import { miniatureViewUrl } from "./miniatureScene";
import {
  decodeTextFile,
  encodeTextFile,
  InlineFileEditor,
  type FileEditorPatch,
} from "./TextFileEditor";
import {
  capturePreviewActivationPoint,
  type MarkdownActivationPoint,
} from "./markdownCursor";
import { toggleMarkdownTaskLine } from "./markdownTasks";
import { TodoEditor } from "./TodoEditor";
import { GroupNameEditor } from "./GroupNameEditor";
import {
  isDiagramKind,
  diagramFrameStyle,
  PreviewFrame,
  TodoHeading,
  Mask,
  TypeIcon,
  Remark,
} from "./CardPresentation";

import { todoFocusAt } from "./todoCaret";
import { previewMetrics } from "./previewCache";
import { ToolCard } from "./ToolCard";
import { isToolKind } from "./tools";
import { surfaceColor, customColor } from "./presentation";
import { t as tr, usePreferences } from "./i18n";
export type CanvasCardActions = {
  setBoard: ReturnType<typeof useCanvasWorkspace>["setBoard"];
  updateRoot: ReturnType<typeof useCanvasWorkspace>["updateRoot"];
  setMenu: (
    menu: {
      x: number;
      y: number;
      id: string;
      kind: "card" | "group" | "canvas";
      anchorId?: string;
      fromMoreButton?: boolean;
    } | null,
  ) => void;
  setSelectedGroup: (id?: string) => void;
  setSelectedConnection: (id?: string) => void;
  setSelection: React.Dispatch<React.SetStateAction<string[]>>;
  setDetail: (id?: string) => void;
  setActiveMiniature: (id?: string) => void;
  setRenamingCard: (id?: string) => void;
  pointerDown: (e: React.PointerEvent, id?: string, group?: string) => void;
  resizeCard: (e: React.PointerEvent, card: Card, edge: string) => void;
  chooseConnectionTarget: (from: Endpoint) => void;
  startConnection: (e: React.PointerEvent, endpoint: Endpoint) => void;
  removeImageAnchor: (cardId: string, anchorId: string) => void;
  runApplication: (card: Card) => void;
  copyCommands: (text: string) => Promise<boolean>;
  openCard: (
    card: Card,
    task?: string,
    offset?: number,
    append?: boolean,
    activation?: MarkdownActivationPoint,
  ) => void;
  updateToolText: (card: Card, text: string) => void;
  updateCards: (fn: (cards: Card[]) => Card[]) => void;
  navigateCanvas: (path: string[]) => void;
  changeFile: (
    id: string,
    patch: FileEditorPatch,
    meta: { changed: boolean; hasContent: boolean },
  ) => void;
  registerEditorFlush: (fn: (() => void) | null) => void;
  changeTodo: (id: string, tasks: Task[]) => void;
  finishEditing: (id: string, cancelled?: boolean) => void;
  downloadCard: (card: Card) => void;
  toggleCardPaint: (id: string) => void;
  openMatterEditor: (cardId: string, path: string[]) => void;
  openGalleryPreview: (cardId: string, imageId?: string) => void;
  addGalleryFiles: (cardId: string, files: File[]) => Promise<void>;
  updateMeetingMeta?: (
    cardId: string,
    patch: {
      topic?: string;
      attendees?: string[];
      attendeeIds?: string[];
      newContacts?: ContactEntry[];
    },
  ) => void;
  generateMeetingTodos?: (cardId: string, markdown: string) => void;
  generateMeetingTodosFromCard?: (card: Card) => void;
  syncAttachedTodosFromMarkdown?: (cardId: string, markdown: string) => void;
  toggleTodoTask?: (cardId: string, taskId: string) => void;
  convertMarkdownToMeeting?: (cardId: string, markdown?: string) => void;
  convertMeetingToMarkdown?: (cardId: string) => void;
};
function CopyCommandButton({ copy }: { copy: () => Promise<boolean> }) {
  const [copiedAt, setCopiedAt] = useState(0);
  useEffect(() => {
    if (!copiedAt) return;
    const timer = setTimeout(() => setCopiedAt(0), 1500);
    return () => clearTimeout(timer);
  }, [copiedAt]);
  return (
    <button
      type="button"
      aria-label={tr("复制命令")}
      data-tooltip={tr(copiedAt ? "命令已复制" : "复制命令")}
      data-copied={copiedAt ? true : undefined}
      onClick={async () => setCopiedAt((await copy()) ? performance.now() : 0)}
    >
      {copiedAt ? <Check size={17} /> : <Copy size={17} />}
    </button>
  );
}
const emptyOffsets: Record<string, { y: number; visible: boolean }> = {};
export const CanvasCard = memo(function CanvasCard({
  card: c,
  selected,
  painting = false,
  menuOpen = false,
  dropTarget = false,
  touchMode = false,
  editing,
  editingTask,
  editingTaskOffset,
  editingFileActivation,
  renaming,
  miniatureActive,
  flowchartSource = false,
  gallerySource = false,
  groupName,
  path,
  connectionTarget,
  connectionSource,
  taskOffsets = emptyOffsets,
  lastPointerMoved,
  scheduleNow,
  contacts,
  actions,
}: {
  card: Card;
  selected: boolean;
  painting?: boolean;
  menuOpen?: boolean;
  dropTarget?: boolean;
  touchMode?: boolean;
  editing: boolean;
  editingTask?: string;
  editingTaskOffset?: number;
  editingFileActivation?: MarkdownActivationPoint;
  renaming: boolean;
  miniatureActive: boolean;
  flowchartSource?: boolean;
  gallerySource?: boolean;
  groupName: string;
  path: string[];
  connectionTarget?: Endpoint & { pullX: number; pullY: number };
  connectionSource?: boolean;
  taskOffsets?: Record<string, { y: number; visible: boolean }>;
  lastPointerMoved: React.RefObject<boolean>;
  scheduleNow?: Date;
  contacts?: ContactEntry[];
  actions: CanvasCardActions;
}) {
  previewMetrics.cardRenders++;
  usePreferences();
  const {
    setBoard,
    setMenu,
    setSelectedGroup,
    setSelectedConnection,
    setSelection,
    setActiveMiniature,
    setRenamingCard,
    pointerDown,
    resizeCard,
    startConnection,
    runApplication,
    copyCommands,
    openCard,
    updateCards,
    navigateCanvas,
    changeFile,
    changeTodo,
    finishEditing,
    downloadCard,
  } = actions;
  const workspace = { updateRoot: actions.updateRoot };
  const [fileToolbarHost, setFileToolbarHost] = useState<HTMLDivElement | null>(
    null,
  );
  const markdownTaskQueueRef = useRef(Promise.resolve());
  const latestBlobRef = useRef<Blob | undefined>(c.blob);
  latestBlobRef.current = c.blob;
  const toggleMarkdownTask = (line: number, checked: boolean) => {
    if (!isMarkdownFile(c) || c.locked || c.masked || !c.blob) return;
    const cardId = c.id;
    const mimeHint = c.mime;
    markdownTaskQueueRef.current = markdownTaskQueueRef.current.then(async () => {
      const sourceBlob = latestBlobRef.current;
      if (!sourceBlob) return;
      try {
        const { text, format } = await decodeTextFile(sourceBlob);
        const nextText = toggleMarkdownTaskLine(text, line, checked);
        if (nextText === text) return;
        const nextBlob = encodeTextFile(
          nextText,
          format,
          mimeHint || sourceBlob.type || "text/markdown",
        );
        latestBlobRef.current = nextBlob;
        updateCards((cards) =>
          cards.map((card) =>
            card.id === cardId && card.blob === sourceBlob
              ? { ...card, blob: nextBlob }
              : card,
          ),
        );
        if (c.meeting) {
          actions.syncAttachedTodosFromMarkdown?.(cardId, nextText);
        }
      } catch {
        // Ignore undecodable binary blobs
      }
    });
  };
  const editingFile =
    editing &&
    c.kind === "file" &&
    isTextFile(c) &&
    !isXlsxFile(c) &&
    !officeKind(c) &&
    !isPdfFile(c);
  const updateAspect = (width: number, height: number) => {
    const ratio = width / height;
    if (
      !Number.isFinite(ratio) ||
      ratio < 0.001 ||
      ratio > 1000 ||
      Math.abs((c.contentAspectRatio || 0) - ratio) < 0.000001
    )
      return;
    setBoard(
      (b) => ({
        ...b,
        cards: b.cards.map((card) =>
          card.id === c.id ? { ...card, contentAspectRatio: ratio } : card,
        ),
      }),
      { recordHistory: false, preserveLayout: true },
    );
  };
  const diagramFrame = diagramFrameStyle(c);
  const ports = cardPorts(c);
  const [lastPort, setLastPort] = useState<Endpoint>();
  const portTabStop =
    ports.find(
      ({ endpoint }) =>
        lastPort &&
        sameEndpoint(endpoint, lastPort) &&
        (!endpoint.task ||
          taskOffsets[`${c.id}:${endpoint.task}`]?.visible !== false),
    )?.endpoint ?? ports[0]?.endpoint;
  const displayedName = c.title || (c.kind === "todo" ? "TODO" : "");
  const nameEditor = renaming && (
    <GroupNameEditor
      name={displayedName}
      label={tr(
        c.kind === "todo"
          ? "待办名称"
          : c.kind === "flowchart"
            ? "流程图名称"
            : c.kind === "image"
              ? "图片名称"
              : "画布名称",
      )}
      placeholder={
        c.kind === "flowchart"
          ? tr("流程图名称")
          : c.kind === "image"
            ? tr("图片名称")
            : undefined
      }
      allowEmpty={c.kind === "flowchart"}
      onCancel={() => setRenamingCard(undefined)}
      onSave={(title) => {
        if (title !== displayedName)
          updateCards((cards) =>
            cards.map((card) => (card.id === c.id ? { ...card, title } : card)),
          );
        setRenamingCard(undefined);
      }}
    />
  );
  const rect = cardRect(c);
  return (
    <article
      key={c.id}
      data-testid="card"
      data-card-id={c.id}
      data-diagram-frame={diagramFrame ? true : undefined}
      data-connection-source={connectionSource || undefined}
      data-drop-target={dropTarget || undefined}
      data-menu-open={menuOpen || undefined}
      data-painting={painting || undefined}
      data-custom-color={customColor(c.color)}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest(".canvas-editor")) return;
        e.preventDefault();
        e.stopPropagation();
        setSelectedGroup(undefined);
        setSelectedConnection(undefined);
        if (!selected) setSelection([c.id]);
        setMenu({
          x: e.clientX,
          y: e.clientY,
          id: c.id,
          kind: "card",
          anchorId: (e.target as Element).closest<HTMLElement>(
            "[data-port-anchor]",
          )?.dataset.portAnchor,
        });
      }}
      className={
        (c.masked ? "is-masked " : "") +
        (c.displayMode === "small" ? "is-small " : "") +
        "card card-" +
        c.kind +
        (c.kind === "file" && isTextFile(c) ? " text-file-card" : "") +
        (isPdfFile(c) ? " pdf-file-card" : "") +
        (isMarkdownFile(c) ? " markdown-file-card" : "") +
        " " +
        (selected ? "selected" : "") +
        (editing || renaming ? " canvas-editing" : "")
      }
      tabIndex={-1}
      title={
        c.kind === "vscode" && !c.masked && c.displayMode !== "small"
          ? c.text
          : undefined
      }
      aria-label={
        c.masked
          ? tr("已遮罩组件")
          : c.displayMode === "small"
            ? c.title ||
              (c.kind === "flowchart"
                ? tr("流程图")
                : tr("{0} 组件", c.kind))
            : c.kind === "mermaid"
              ? tr("Mermaid 图表")
              : c.kind === "flowchart"
                ? c.title || tr("流程图")
                : c.kind === "gallery"
                  ? c.title || tr("图库")
                  : c.title ||
                    (c.kind === "matter" ? tr("事项") : tr("任务"))
      }
      data-group-name={groupName || ""}
      data-flowchart-source={flowchartSource ? "true" : undefined}
      data-gallery-source={gallerySource ? "true" : undefined}
      data-gallery-view={
        c.kind === "gallery" ? c.galleryViewMode || "stack" : undefined
      }
      style={{
        left: c.x,
        top: c.y,
        width: rect.width,
        height: rect.height,
        background:
          c.kind === "miniature" ||
          (c.kind === "gallery" &&
            !c.masked &&
            !c.locked &&
            c.displayMode !== "small")
            ? "transparent"
            : surfaceColor(c.color),
        ...diagramFrame,
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (
          (e.target as Element).closest(
            '.markdown-file-preview :is(a, input[type="checkbox"])',
          ) &&
          !e.ctrlKey &&
          !e.metaKey
        )
          return;
        pointerDown(e, c.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (c.locked) {
          openCard(c);
          return;
        }
        if (c.masked) return;
        if (
          (e.target as Element).closest(
            '.markdown-file-preview input[type="checkbox"]',
          )
        )
          return;
        if (c.displayMode === "small" && !isDiagramKind(c.kind)) {
          setBoard(
            (b) => ({
              ...b,
              cards: b.cards.map((card) =>
                card.id === c.id ? { ...card, displayMode: "medium" } : card,
              ),
            }),
            { preserveLayout: true },
          );
          return;
        }
        if (c.kind === "vscode") return;
        if (
          (c.kind === "canvas" ||
            c.kind === "todo" ||
            c.kind === "flowchart") &&
          !e.ctrlKey &&
          !e.metaKey &&
          document
            .elementFromPoint(e.clientX, e.clientY)
            ?.closest(
              c.kind === "todo"
                ? ".todo-title"
                : c.kind === "flowchart"
                  ? ".flowchart-card-title"
                  : ".attachment-title",
            )
        ) {
          setRenamingCard(c.id);
          return;
        }
        if (c.kind === "todo" && !e.ctrlKey && !e.metaKey) {
          const focus = todoFocusAt(e, e.target as Element);
          openCard(c, focus.task, focus.offset, !focus.task);
          return;
        }
        if (c.kind === "gallery" && !e.ctrlKey && !e.metaKey) {
          const imageId =
            (e.target as Element).closest<HTMLElement>(
              "[data-gallery-image-id]",
            )?.dataset.galleryImageId ??
            document
              .elementFromPoint(e.clientX, e.clientY)
              ?.closest<HTMLElement>("[data-gallery-image-id]")
              ?.dataset.galleryImageId;
          if (imageId) {
            actions.openGalleryPreview(c.id, imageId);
            return;
          }
        }
        if (!e.ctrlKey && !e.metaKey) {
          if (isMarkdownFile(c)) {
            const activation = capturePreviewActivationPoint(
              e.currentTarget,
              e.clientX,
              e.clientY,
            );
            openCard(c, undefined, undefined, false, activation);
          } else {
            openCard(
              c,
              document
                .elementFromPoint(e.clientX, e.clientY)
                ?.closest<HTMLElement>("[data-task-id]")?.dataset.taskId,
            );
          }
        }
      }}
    >
      {c.locked ? (
        <LockedContent onUnlock={() => openCard(c)} />
      ) : c.masked ? (
        <Mask />
      ) : c.displayMode === "small" && !editing ? (
        <TypeIcon card={c} showName />
      ) : (
        <PreviewFrame card={c} editing={editing}>
          {c.kind === "todo" ? (
            <TodoHeading title={c.title}>{nameEditor}</TodoHeading>
          ) : c.kind === "file" && !isPdfFile(c) && !isTextFile(c) ? (
            <div className="card-top">
              <span>
                <FileText size={13} /> FILE
              </span>
            </div>
          ) : null}
          {c.kind === "mindmap" ? (
            <MindMap
              text={c.text}
              onMeasure={(width, height) => {
                if (c.width === width && c.height === height) return;
                setBoard(
                  (b) => ({
                    ...b,
                    cards: b.cards.map((card) =>
                      card.id === c.id ? { ...card, width, height } : card,
                    ),
                  }),
                  { recordHistory: false, preserveLayout: true },
                );
              }}
            />
          ) : c.kind === "agent" ? (
            <AgentCard
              card={c}
              onChange={(text) =>
                updateCards((cards) =>
                  cards.map((card) =>
                    card.id === c.id ? { ...card, text } : card,
                  ),
                )
              }
            />
          ) : c.kind === "matter" ? (
            <MatterCard
              card={c}
              now={scheduleNow}
              onChange={(text) =>
                updateCards((cards) =>
                  cards.map((card) =>
                    card.id === c.id ? { ...card, text } : card,
                  ),
                )
              }
              onEdit={() => actions.openMatterEditor(c.id, path)}
            />
          ) : isToolKind(c.kind) ? (
            <ToolCard
              card={c}
              onChange={(text) => actions.updateToolText(c, text)}
            />
          ) : isApplicationKind(c.kind) ? (
            <ApplicationCard card={c} />
          ) : c.kind === "miniature" ? (
              <Miniature
                card={c}
                active={miniatureActive}
                onActiveChange={(active) =>
                  setActiveMiniature(active ? c.id : undefined)
                }
                onSelect={() => {
                  setSelection([c.id]);
                  setSelectedGroup(undefined);
                  setSelectedConnection(undefined);
                }}
                onLabelChange={(field, value) => {
                  updateCards((cards) =>
                    cards.map((card) =>
                      card.id === c.id
                        ? {
                            ...card,
                            [field]: value,
                            ...(field === "text" && card.text !== value
                              ? {
                                  blob: undefined,
                                  mime: undefined,
                                  miniatureView: undefined,
                                }
                              : {}),
                          }
                        : card,
                    ),
                  );
                }}
                onSnapshot={({ view, cover }) => {
                  if (!miniatureViewUrl(c.text, view)) return;
                  workspace.updateRoot(
                    (root) =>
                      replaceBoard(root, path, (board) => {
                        const target = board.cards.find(
                          (card) =>
                            card.id === c.id &&
                            card.kind === "miniature" &&
                            card.text === c.text,
                        );
                        if (
                          !target ||
                          (target.miniatureView === view &&
                            target.blob === cover)
                        )
                          return board;
                        return {
                          ...board,
                          cards: board.cards.map((card) =>
                            card === target
                              ? {
                                  ...card,
                                  miniatureView: view,
                                  blob: cover,
                                  mime: cover?.type,
                                }
                              : card,
                          ),
                        };
                      }),
                    { preserveLayout: true, recordHistory: false },
                  );
                }}
              />
          ) : c.kind === "canvas" ? (
            <>
              <svg
                className="canvas-card-inner-border"
                aria-hidden="true"
                focusable="false"
              >
                <rect x="0.5" y="0.5" rx="10" />
              </svg>
              <div className="canvas-card-preview">
                <button
                  className="canvas-enter"
                  aria-label={tr("进入子画布 {0}", c.title)}
                  title={tr("进入子画布")}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    pointerDown(e, c.id);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (
                      !e.detail ||
                      (!lastPointerMoved.current &&
                        !e.shiftKey &&
                        !e.ctrlKey &&
                        !e.metaKey)
                    )
                      navigateCanvas([...path, c.id]);
                  }}
                >
                  <PanelsTopLeft size={36} />
                </button>
              </div>
              <div className="attachment-title">
                <PanelsTopLeft size={16} />
                {nameEditor || <span>{c.title || tr("子画布")}</span>}
              </div>
            </>
          ) : c.kind === "flowchart" ? (
            <FlowchartPreview text={c.text} />
          ) : c.kind === "mermaid" ? (
            <div className="mermaid-preview">
              <Diagram
                source={c.text}
                language="mermaid"
                standalone
                onSize={(width, height) => {
                  updateAspect(width, height);
                  if (c.width || c.height) return;
                  const scale = Math.min(1, 800 / width, 1200 / height);
                  setBoard(
                    (b) => ({
                      ...b,
                      cards: b.cards.map((card) =>
                        card.id === c.id && !card.width && !card.height
                          ? {
                              ...card,
                              width: Math.max(180, width * scale + 24),
                              height: Math.max(100, height * scale + 24),
                            }
                          : card,
                      ),
                    }),
                    { recordHistory: false },
                  );
                }}
              />
            </div>
          ) : editingFile ? (
            <InlineFileEditor
              key={c.id}
              card={c}
              toolbarHost={fileToolbarHost}
              activationPoint={editingFileActivation}
              contacts={contacts}
              onRegisterFlush={actions.registerEditorFlush}
              onChange={(patch, meta) => changeFile(c.id, patch, meta)}
              onFinish={(cancelled) => finishEditing(c.id, cancelled)}
              onDownload={() => void downloadCard(c)}
              onUpdateMeetingMeta={
                c.meeting
                  ? (patch) => actions.updateMeetingMeta?.(c.id, patch)
                  : undefined
              }
              onGenerateMeetingTodos={
                c.meeting
                  ? (md) => actions.generateMeetingTodos?.(c.id, md)
                  : undefined
              }
              onConvertToMeeting={
                isMarkdownFile(c) && !c.meeting && !c.locked && !c.masked
                  ? (md) => actions.convertMarkdownToMeeting?.(c.id, md)
                  : undefined
              }
              onConvertToMarkdown={
                c.meeting && !c.locked && !c.masked
                  ? () => actions.convertMeetingToMarkdown?.(c.id)
                  : undefined
              }
            />
          ) : c.kind === "todo" ? (
            editing ? (
              <TodoEditor
                tasks={c.tasks || []}
                initialTask={editingTask}
                initialOffset={editingTaskOffset}
                onChange={(tasks) => changeTodo(c.id, tasks)}
                onFinish={(cancelled) => finishEditing(c.id, cancelled)}
              />
            ) : (
              <div
                className="todo-list"
                onDoubleClick={(e) => {
                  if ((e.target as HTMLElement).closest("input"))
                    e.stopPropagation();
                }}
              >
                {(c.tasks || []).map((task) => (
                  <div
                    key={task.id}
                    data-task-id={task.id}
                    className={`todo-row ${task.done ? "completed" : ""}`}
                  >
                    <input
                      type="checkbox"
                      aria-label={task.text}
                      checked={task.done}
                      onChange={() => {
                        if (actions.toggleTodoTask) {
                          actions.toggleTodoTask(c.id, task.id);
                          return;
                        }
                        updateCards((cards) =>
                          cards.map((card) =>
                            card.id === c.id
                              ? {
                                  ...card,
                                  tasks: card.tasks?.map((t) =>
                                    t.id === task.id
                                      ? { ...t, done: !t.done }
                                      : t,
                                  ),
                                }
                              : card,
                          ),
                        );
                      }}
                    />
                    <span data-task-text>{task.text}</span>
                  </div>
                ))}
              </div>
            )
          ) : c.kind === "image" ? (
            <Attachment card={c} />
          ) : c.kind === "gallery" ? (
            <GalleryCard
              card={c}
              onOpenPreview={(imageId) =>
                actions.openGalleryPreview(c.id, imageId)
              }
              onAddFiles={(files) => actions.addGalleryFiles(c.id, files)}
            />
          ) : isPdfFile(c) || isMarkdownFile(c) ? (
            <Attachment
              card={c}
              onPdfAspectChange={updateAspect}
              onToggleMarkdownTask={
                isMarkdownFile(c) && !c.locked && !c.masked && c.blob
                  ? toggleMarkdownTask
                  : undefined
              }
              onPdfPageChange={(pdfPage) => {
                setBoard(
                  (b) => ({
                    ...b,
                    cards: b.cards.map((card) =>
                      card.id === c.id ? { ...card, pdfPage } : card,
                    ),
                  }),
                  { recordHistory: false },
                );
              }}
            />
          ) : (
            <>
              <Attachment
                card={c}
                onSlideChange={(slidePage) =>
                  setBoard(
                    (board) => ({
                      ...board,
                      cards: board.cards.map((card) =>
                        card.id === c.id ? { ...card, slidePage } : card,
                      ),
                    }),
                    { recordHistory: false },
                  )
                }
              />
              {!shouldHideTextCardTitle(c) && (
                <div className="attachment-title">
                  <FileText size={16} />
                  <span>{c.title}</span>
                </div>
              )}
            </>
          )}
          {c.kind === "file" && !isTextFile(c) && !isPdfFile(c) && (
            <footer>
              <span>{c.group ? groupName : ""}</span>
              <span>
                {selected ? <Check size={13} /> : <MoreHorizontal size={16} />}
              </span>
            </footer>
          )}
        </PreviewFrame>
      )}
      <CardStrokeLayer card={c} rect={rect} />
      {!c.masked &&
        !c.locked &&
        c.kind === "image" &&
        renaming && (
          <div
            className="flowchart-card-title"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {nameEditor}
          </div>
        )}
      {!c.masked &&
        c.kind === "flowchart" &&
        (renaming || (c.displayMode !== "small" && c.title)) && (
          <div
            className="flowchart-card-title"
            title={c.title || undefined}
            onPointerDown={(e) => {
              if (renaming) e.stopPropagation();
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (!c.locked && !renaming) setRenamingCard(c.id);
            }}
          >
            {renaming ? nameEditor : c.title}
          </div>
        )}
      {!c.masked && <Remark text={c.remark} />}
      {(() => {
        const imageBox =
          c.kind === "image" && c.anchors?.length
            ? cardContentBox(c, rect)
            : undefined;
        return ports.map(({ endpoint, label, row, anchor }) => {
          const { side, task } = endpoint;
          const magnet =
            connectionTarget && sameEndpoint(connectionTarget, endpoint)
              ? connectionTarget
              : undefined;
          const offset = task ? taskOffsets[`${c.id}:${task}`] : undefined;
          return (
            <button
              key={JSON.stringify(endpoint)}
              style={
                {
                  "--magnet-x": `${magnet?.pullX ?? 0}px`,
                  "--magnet-y": `${magnet?.pullY ?? 0}px`,
                  left:
                    anchor && imageBox
                      ? imageBox.x + anchor.x * imageBox.width
                      : undefined,
                  top:
                    anchor && imageBox
                      ? imageBox.y + anchor.y * imageBox.height
                      : row !== undefined
                        ? (offset?.y ?? 54 + row * 32) - 1
                        : undefined,
                  visibility: offset && !offset.visible ? "hidden" : undefined,
                } as React.CSSProperties
              }
              className={`connection-port ${anchor ? "image-anchor-port" : `${task ? "task-port " : ""}port-${side}`} ${magnet ? "target-active" : ""}`}
              aria-label={label}
              aria-haspopup="dialog"
              tabIndex={
                endpoint === portTabStop && (!diagramFrame || selected) ? 0 : -1
              }
              onFocus={() => setLastPort(endpoint)}
              onKeyDown={(e) => {
                if (
                  anchor &&
                  (e.key === "Delete" || e.key === "Backspace") &&
                  !e.altKey &&
                  !e.ctrlKey &&
                  !e.metaKey &&
                  !e.shiftKey
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                  actions.removeImageAnchor(c.id, anchor.id);
                  return;
                }
                if (
                  anchor &&
                  (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                  const bounds = e.currentTarget.getBoundingClientRect();
                  setSelectedGroup(undefined);
                  setSelectedConnection(undefined);
                  if (!selected) setSelection([c.id]);
                  setMenu({
                    x: bounds.left + bounds.width / 2,
                    y: bounds.top + bounds.height / 2,
                    id: c.id,
                    kind: "card",
                    anchorId: anchor.id,
                  });
                  return;
                }
                if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                const step = {
                  ArrowUp: -1,
                  ArrowLeft: -1,
                  ArrowDown: 1,
                  ArrowRight: 1,
                }[e.key];
                if (!step) return;
                e.preventDefault();
                e.stopPropagation();
                const siblings = Array.from(
                  e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                    ":scope > .connection-port",
                  ),
                ).filter(
                  (port) => getComputedStyle(port).visibility === "visible",
                );
                const index = siblings.indexOf(e.currentTarget);
                siblings[
                  (index + step + siblings.length) % siblings.length
                ]?.focus({ preventScroll: true });
              }}
              data-port-card={c.id}
              data-port-side={side}
              data-port-task={task}
              data-port-anchor={anchor?.id}
              onPointerDown={(e) => startConnection(e, endpoint)}
              onClick={(e) => {
                if (e.detail === 0) actions.chooseConnectionTarget(endpoint);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <Plus size={12} aria-hidden="true" />
            </button>
          );
        });
      })()}
      <div
        ref={setFileToolbarHost}
        className={
          "card-toolbar" +
          (editingFile ? " file-edit-toolbar canvas-editor" : "")
        }
        role="toolbar"
        aria-label={tr(editingFile ? "文件编辑工具" : "组件操作")}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={
          editingFile
            ? (e) => {
                if (e.key !== "Escape") e.stopPropagation();
              }
            : undefined
        }
      >
        {!editingFile && (
          <>
            {!c.masked &&
              !c.locked &&
              c.displayMode !== "small" &&
              isApplicationKind(c.kind) && (
                <>
                  {c.kind === "iterm2" && (
                    <CopyCommandButton copy={() => copyCommands(c.text)} />
                  )}
                  <button
                    type="button"
                    aria-label={tr(
                      c.kind === "vscode" ? "在 VS Code 中打开" : "执行命令",
                    )}
                    data-tooltip={tr(
                      c.kind === "vscode"
                        ? "在 VS Code 中打开"
                        : "在 iTerm2 中执行",
                    )}
                    onClick={(e) => {
                      if (
                        e.detail < 2 &&
                        !e.ctrlKey &&
                        !e.metaKey &&
                        !e.shiftKey
                      )
                        runApplication(c);
                    }}
                  >
                    {c.kind === "vscode" ? (
                      <ArrowUpRight size={17} />
                    ) : (
                      <Play size={17} />
                    )}
                  </button>
                </>
              )}
            {!c.masked &&
              !c.locked &&
              c.displayMode !== "small" &&
              c.meeting &&
              actions.generateMeetingTodosFromCard && (
                <button
                  type="button"
                  className="card-meeting-todo"
                  aria-label={tr("生成 TODO")}
                  data-tooltip={tr("生成 TODO")}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    actions.generateMeetingTodosFromCard?.(c);
                  }}
                >
                  <ListChecks size={17} />
                </button>
              )}
            {!c.masked &&
              !c.locked &&
              c.displayMode !== "small" &&
              supportsCardPaint(c) && (
                <button
                  type="button"
                  className="card-paint-toggle"
                  aria-label={tr("控件画笔")}
                  data-tooltip={tr("画笔标注")}
                  aria-pressed={painting}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    actions.toggleCardPaint(c.id);
                  }}
                >
                  <Paintbrush size={17} />
                </button>
              )}
            {!c.masked &&
              c.displayMode !== "small" &&
              !isApplicationKind(c.kind) &&
              (c.kind !== "gallery" || Boolean(c.gallery?.length)) && (
                <button
                  className="card-download"
                  aria-label={tr(
                    "下载 {0}",
                    c.title ||
                      (c.kind === "todo"
                        ? tr("任务")
                        : c.kind === "matter"
                          ? tr("事项")
                          : c.kind === "mermaid"
                            ? "Mermaid"
                            : c.kind === "flowchart"
                              ? tr("流程图")
                              : tr("文件")),
                  )}
                  data-tooltip={tr("下载")}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    void Promise.resolve(downloadCard(c)).catch(() => {});
                  }}
                >
                  <Download size={17} />
                </button>
              )}
            <button
              className="card-more"
              aria-label={tr("更多组件操作")}
              data-tooltip={tr("更多")}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={(e) => {
                e.stopPropagation();
                if (menuOpen) {
                  setMenu(null);
                  return;
                }
                const bounds = e.currentTarget.getBoundingClientRect();
                setSelectedGroup(undefined);
                setSelectedConnection(undefined);
                if (!selected) setSelection([c.id]);
                setMenu({
                  x: bounds.left,
                  y: bounds.bottom + 8,
                  id: c.id,
                  kind: "card",
                  fromMoreButton: true,
                });
              }}
            >
              <MoreHorizontal size={17} />
            </button>
          </>
        )}
      </div>
      {c.displayMode !== "small" &&
        selected &&
        (touchMode
          ? ["ne", "nw", "se", "sw"]
          : c.kind === "vscode"
            ? ["e", "w"]
            : ["n", "s", "e", "w", "ne", "nw", "se", "sw"]
        ).map((edge) => (
          <div
            key={edge}
            className={`card-resize resize-handle resize-${edge}`}
            data-testid={`card-resize-${edge}`}
            onPointerDown={(e) => resizeCard(e, c, edge)}
          />
        ))}
    </article>
  );
});
