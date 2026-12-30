import "./styles/index.css";
import { CanvasToast, inferToastTone, type CanvasToastTone } from "./CanvasToast";
import { ModalBackdrop } from "./ModalBackdrop";
import { findCardPath, moveIntoCanvas } from "./canvasHierarchy";
import { useCanvasTouch } from "./useCanvasTouch";
import { useCanvasWheelGuard } from "./useCanvasWheelGuard";
import {
  effectiveItemReminder,
  formatClockTime,
  formatIsoDate,
  hasActiveReminderRules,
  isRecurringItem,
  matterCardTitle,
  moveMatterStateByDays,
  normalizeScheduleState,
  occursOnDate,
  parseMatterState,
  parseStartMinutes,
  summarizeTodaySchedule,
  toggleMatterCompleted as toggleMatterItemCompleted,
  type MatterState,
  type ScheduleItem,
  type ScheduleState,
} from "./scheduleData";
import type {
  ScheduleItemDraftInput,
  ScheduleItemSavePayload,
} from "./ScheduleItemEditor";
import {
  collectScheduleReminderPins,
  dispatchScheduleNotification,
  evaluateScheduleNotifications,
  getNotificationPermission,
  requestNotificationPermission,
  type ReminderPermission,
  type ScheduleReminderPin,
} from "./scheduleReminders";
import { collectWorkspaceScheduleEntries } from "./scheduleWorkspace";
import {
  captureScheduleRevealOrigin,
  type ScheduleRevealOrigin,
} from "./scheduleReveal";
import { newMindMap } from "./mindMapData";
import { MindMapEditor } from "./MindMapEditor";
import { CanvasCard } from "./CanvasCard";
import type { PasswordAction } from "./MasterPasswordDialog";
import { CloudSyncProvider } from "./CloudServers";
import type { SettingsTab } from "./SettingsDialog";
import { ComponentLockDialog } from "./ComponentLock";
import {
  createLockProfile,
  hasMasterAuthorization,
  authorizeMaster,
  clearEncryptionSession,
  changeMasterPassword,
  findLockProfile,
  lockCard,
  unlockIsolated,
  removeEncryption,
  releaseUnusedKeys,
  inheritProtection,
  forgetCard,
  hasProtected,
  sealBoard,
  duplicateProtected,
} from "./encryption";
import {
  GENERAL_TOOL_KINDS,
  TOOL_NAMES,
  isToolKind,
  type ToolKind,
} from "./tools";
import { TOOL_ICONS } from "./ToolCard";
import { ExportMenu, type ExportFormat } from "./ExportMenu";
import { MenuButton } from "./MenuShortcut";
import { SettingsMenu } from "./SettingsMenu";
import type { SpotlightResult } from "./spotlightSearch";
import { getPreferences, locale, setPreferences, t as tr, usePreferences } from "./i18n";
import { detectTextFormat, splitFileName, withFileExtension } from "./textFormats";
import { GroupNameEditor } from "./GroupNameEditor";
import {
  clearCardTarget,
  readCanvasPath,
  readCardTarget,
  writeCanvasPath,
} from "./canvasUrl";
import { useLatestActions } from "./useLatestActions";
import React, {
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
} from "react";
import { createRoot } from "react-dom/client";
import {
  ListTodo,
  LockKeyhole,
  Bot,
  Box,
  PanelsTopLeft,
  ArrowLeft,
  Pencil,
  Plus,
  ArrowUpRight,
  Download,
  ImagePlus,
  FileUp,
  Minus,
  Maximize,
  FolderUp,
  Check,
  CircleAlert,
  Copy,
  Scissors,
  Pin,
  ClipboardPaste,
  X,
  Trash2,
  FileText,
  Network,
  Workflow,
  Terminal,
  Code2,
  EyeOff,
  Eye,
  MessageSquare,
  Square,
  List,
  LayoutGrid,
  Monitor,
  Paintbrush,
  Link2,
  Unlink,
  CalendarCheck,
  CalendarDays,
  ListChecks,
  NotebookPen,
  Sparkles,
  Users,
} from "./icons";
import {
  type Board,
  type Card,
  type Task,
  type Rect,
  groupTreeIds,
  containingGroup,
  emptyBoard,
  readBoardWithMeta,
  readCanvasClipboard,
  saveCanvasClipboard,
  clearCanvasClipboard,
  readView,
  readNavigation,
  exportBoard,
  type Navigation,
} from "./storage";
import {
  matchContact,
  normalizeContacts,
  type ContactEntry,
} from "./contactsData";
import {
  applyTasksToMarkdownGroup,
  buildDefaultMeetingMarkdown,
  extractMarkdownTaskGroups,
  extractMeetingAttendeesFromMarkdown,
  extractMeetingTopicFromMarkdown,
  formatMeetingScheduleDetails,
  MEETING_DEFAULT_HEIGHT,
  MEETING_DEFAULT_WIDTH,
  syncTasksPreserveIds,
  type MeetingMeta,
} from "./meetingMinutes";
import {
  exportWorkspace,
  readCanvasImport,
  workspaceCounts,
  type CanvasImport,
} from "./workspaceBackup";
function openLink(href: string) {
  if (href.startsWith("mailto:")) window.location.href = href;
  else window.open(href, "_blank", "noopener,noreferrer");
}
import { TodoEditor } from "./TodoEditor";
import {
  decodeTextFile,
  InlineFileEditor,
  type FileEditorPatch,
} from "./TextFileEditor";
import type { MarkdownActivationPoint } from "./markdownCursor";
import {
  FlowchartBottomDock,
  FlowchartModeOverlays,
  FlowchartTopActions,
  FlowchartWorldStage,
} from "./FlowchartEditor";
import { useFlowchartMode, type FlowModeController } from "./useFlowchartMode";
import { newFlowchart, parseFlowchart } from "./flowchartData";
import {
  drawioDownloadName,
  exportFlowchartDrawio,
  flowchartExportBaseName,
  isDrawioContent,
  isDrawioFileName,
  parseDrawioFlowchart,
} from "./flowchartDrawio";
import { MermaidEditor } from "./MermaidEditor";
import { Attachment } from "./Attachment";
import { ImagePreview, canvasImages } from "./ImagePreview";
import { PaintLayer } from "./PaintLayer";
import { PaintControls } from "./PaintControls";
import { usePaintActions } from "./usePaintActions";
import { todoFocusAt } from "./todoCaret";
import {
  Mask,
  Remark,
  StaticContent,
  isDiagramKind,
  presentationHidden,
  groupFrame,
} from "./CardPresentation";
import { strokeBounds, remarkBounds } from "./presentation";
import { mermaidSource, DEFAULT_MERMAID } from "./mermaidSource";
import { ApplicationDialog, type ApplicationDraft } from "./ApplicationDialog";
import { LocalLauncherDialog } from "./LocalLauncherDialog";
import { isApplicationKind, localPathName, vscodeUrl } from "./appAssociations";
import {
  itermUrl,
  launcherInstalled,
  openApplicationUrl,
} from "./localAppLauncher";
import {
  CanvasContextMenu,
  ContextSubmenu,
  ColorPalette,
  MenuSection,
} from "./CanvasContextMenu";
import { ConnectionView } from "./ConnectionView";
import { ConnectionStyleMenu } from "./ConnectionStyleMenu";
import { OfficePreview } from "./OfficePreview";
import { XlsxPreview } from "./XlsxPreview";
import { cardsFromFiles, fileMime, isXlsxFile, officeKind, type OfficeKind } from "./files";
import {
  clipboardCopy,
  canvasClipboard,
  FileClipboardUnsupported,
  isTextFile,
  isMarkdownFile,
  isPdfFile,
  shouldIgnoreCanvasPaste,
} from "./clipboard";
import {
  useCanvasWorkspace,
  newBoard,
  canvasCard,
  replaceBoard,
  locateBoard,
} from "./workspace";
import { extractBoardNavigation } from "./workspaceViewport";
import {
  archiveSelection,
  selectedFragment,
  duplicateFragment,
  type Fragment,
} from "./fragments";
import {
  cardRect,
  savedCustomSize,
  resizeRect,
  pdfGeometry,
} from "./geometry";
import {
  cardContentBox,
  cardStrokeWorldBounds,
  cardStrokesForPage,
  exportCardFile,
  supportsCardPaint,
} from "./cardPaint";
import { CardPaintCanvas, CardPaintToolbar } from "./CardPaintOverlay";
import {
  type Endpoint,
  type Reconnect,
  connectEndpoints,
  connectionIntersectsRect,
  type MagneticTarget,
  type Side,
  endpointPoint,
  hasVisibleAnchor,
  sameEndpoint,
  summarizeConnectionStyles,
} from "./connections";
import { useAutosave } from "./autosave";
import {
  localSyncCoordinator,
  type LocalConflictSession,
} from "./localSyncCoordinator";
import { useAnimatedView } from "./useAnimatedView";
import { MagneticConnectionDraft } from "./MagneticConnectionDraft";
import { ConnectionArrow } from "./ConnectionArrow";
import {
  captureTransfer,
  directoriesFragment,
  nodesFromFiles,
  type ImportNode,
} from "./directories";
import { CanvasOverview } from "./CanvasOverview";
import { PinBar } from "./PinBar";
import { HelpDialog } from "./HelpDialog";
import { type PinnedItem } from "./pins";
import { useMinimapGeometry } from "./minimapGeometry";
import { ConnectionTargetDialog } from "./ConnectionTargetDialog";
import { MIN_CANVAS_ZOOM, MAX_CANVAS_ZOOM } from "./storage";
import { installTooltips } from "./tooltips";
import { installIconMotion } from "./iconMotion";
import { registerPwa } from "./pwa";
void registerPwa();
if (import.meta.env.MODE === "e2e") {
  const bridgePromise = import("./e2eBridge").then((m) => m.e2eModules);
  window.__yuaTest = async (name: string) => {
    const mods = await bridgePromise;
    const loader = mods[name as keyof typeof mods];
    if (!loader) throw new Error(`Unknown e2e bridge module: ${name}`);
    return loader();
  };
}
import { GalleryDialog } from "./GalleryDialog";
import {
  GalleryBottomDock,
  GalleryModeOverlays,
  GalleryTopActions,
  GalleryWorldStage,
} from "./GalleryModeView";
import { useGalleryMode, type GalleryModeController } from "./useGalleryMode";
import { createGalleryCard, galleryImagesFromFiles } from "./galleryData";
import { galleryDownload } from "./downloads";

const SchedulePage = lazy(() =>
  import("./SchedulePage").then((m) => ({ default: m.SchedulePage })),
);
const SpotlightSearch = lazy(() =>
  import("./SpotlightSearch").then((m) => ({ default: m.SpotlightSearch })),
);
const ScheduleItemEditor = lazy(() =>
  import("./ScheduleItemEditor").then((m) => ({
    default: m.ScheduleItemEditor,
  })),
);
const FileTreeView = lazy(() =>
  import("./FileTreeView").then((m) => ({ default: m.FileTreeView })),
);
const SettingsDialog = lazy(() =>
  import("./SettingsDialog").then((m) => ({ default: m.SettingsDialog })),
);
const ConflictResolver = lazy(() =>
  import("./ConflictResolver").then((m) => ({ default: m.ConflictResolver })),
);
const ShareViewer = lazy(() =>
  import("./ShareViewer").then((m) => ({ default: m.ShareViewer })),
);
const uid = () => crypto.randomUUID();
const colors = ["#ffffff"];
function App({
  scheduleOpen = false,
}: {
  scheduleOpen?: boolean;
}) {
  usePreferences();
  const workspace = useCanvasWorkspace();
  const {
    board,
    root,
    path,
    names,
    navigation,
    view,
    setBoard,
    restore,
    begin,
    end,
    undo,
    redo,
    cancel,
  } = workspace;
  const { setView, animateView, animateToView, cancelViewAnimation } =
    useAnimatedView(
      view,
      workspace.setView,
      board.id || "",
    );
  const latestWorkspace = useRef({ root, view, navigation });
  latestWorkspace.current = { root, view, navigation };
  const [lockRequest, setLockRequest] = useState<{
    id?: string;
    path: string[];
    mode: "lock" | "unlock" | "relock" | "copy" | "remove";
    fragment?: Fragment;
    offset?: number | { x: number; y: number };
  } | null>(null);
  const currentLockRequest = useRef(lockRequest);
  const [lockBusy, setLockBusy] = useState(false);
  const [localConflict, setLocalConflict] =
    useState<LocalConflictSession | null>(null);
  const [settingsDialogTab, setSettingsDialogTab] =
    useState<SettingsTab | null>(null);
  const [, updateAuthorization] = useState(0);
  currentLockRequest.current = lockRequest;
  const [dragCursor, setDragCursor] = useState(false);
  const [touchMode, setTouchMode] = useState(
    () => matchMedia("(pointer: coarse)").matches,
  );
  const [linkModifier, setLinkModifier] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [viewMode, setViewMode] = useState<"canvas" | "tree">(
    () => getPreferences().defaultViewMode,
  );
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [canvasTransition, setCanvasTransition] = useState<
    "in" | "out" | "switch" | null
  >(null);
  const canvasTransitionTimer = useRef<number | null>(null);
  const [pendingCardJump, setPendingCardJump] = useState<{
    path: string[];
    cardId: string;
    animate?: boolean;
    transition?: "in" | "out" | "switch";
  }>();
  const [matterDraft, setMatterDraft] = useState<{
    id?: string;
    path: string[];
    x: number;
    y: number;
    initial?: ScheduleItemDraftInput;
  }>();
  const [connectionPicker, setConnectionPicker] = useState<{
    from: Endpoint;
    reconnect?: Reconnect;
  }>();
  const chooseConnectionTarget = (from: Endpoint, reconnect?: Reconnect) =>
    setConnectionPicker({ from, reconnect });
  const [linkDraft, setLinkDraft] = useState<{
      from: Endpoint;
      to?: MagneticTarget;
      reconnect?: Reconnect;
      point: { x: number; y: number };
    } | null>(null),
    [selectedConnections, setSelectedConnections] = useState<string[]>([]),
    [editingConnection, setEditingConnection] = useState<string>(),
    [taskOffsets, setTaskOffsets] = useState<
      Record<string, { y: number; visible: boolean }>
    >({});
  const setSelectedConnection = (id?: string) =>
    setSelectedConnections(id ? [id] : []);
  const [selectedGroup, setSelectedGroup] = useState<string>(),
    [connectionAnchorLayer, setConnectionAnchorLayer] =
      useState<SVGSVGElement | null>(null),
    [menu, setMenu] = useState<{
      x: number;
      y: number;
      id: string;
      kind: "card" | "group" | "canvas" | "connection";
      anchorId?: string;
      fromMoreButton?: boolean;
    } | null>(null);
  const [applicationDraft, setApplicationDraft] = useState<ApplicationDraft>();
  const [launcherSetup, setLauncherSetup] = useState<{ commands?: string }>();
  const internalCopy = useRef<{
    token: string;
    fragment: Fragment;
    offset: number;
  } | null>(null);
  const [ready, setReady] = useState(false),
    [saveStatus, setSaveStatus] = useState("正在读取"),
    [selection, setSelection] = useState<string[]>([]),
    [tool, setTool] = useState<"browse" | "select" | "hand" | "draw">("browse"),
    [detail, setDetail] = useState<string>(),
    [galleryPreview, setGalleryPreview] = useState<{
      cardId: string;
      imageId: string;
    }>(),
    [renamingCard, setRenamingCard] = useState<string>(),
    [renamingCurrentCanvas, setRenamingCurrentCanvas] = useState(false),
    [editingCard, setEditingCard] = useState<string>(),
    [editingTask, setEditingTask] = useState<string>(),
    [editingTaskOffset, setEditingTaskOffset] = useState<number>(),
    [editingFileActivation, setEditingFileActivation] =
      useState<MarkdownActivationPoint>(),
    [createPreview, setCreatePreview] = useState<{
      kind: Card["kind"];
      x: number;
      y: number;
    } | null>(null),
    [copyFiles, setCopyFiles] = useState<Card[]>([]),
    [toastState, setToastState] = useState<{
      message: string;
      tone: CanvasToastTone;
    } | null>(null),
    [confirmImport, setConfirmImport] = useState<CanvasImport | null>(null),
    [importBusy, setImportBusy] = useState(false),
    [marquee, setMarquee] = useState<{
      x: number;
      y: number;
      w: number;
      h: number;
    } | null>(null);
  const [brushColor, setBrushColor] = useState("#27272a");
  const [brushWidth, setBrushWidth] = useState(4);
  const [notificationPermission, setNotificationPermission] =
    useState<ReminderPermission>(() => getNotificationPermission());
  const [scheduleNow, setScheduleNow] = useState(() => new Date());
  const latestFlowMode = useRef<FlowModeController | null>(null);
  const latestGalleryMode = useRef<GalleryModeController | null>(null);
  useEffect(() => {
    const syncPermission = () =>
      setNotificationPermission(getNotificationPermission());
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncPermission();
        setScheduleNow(new Date());
      }
    };
    window.addEventListener("focus", syncPermission);
    document.addEventListener("visibilitychange", onVisibility);
    let timer = 0;
    const scheduleTick = () => {
      const current = new Date();
      const delay =
        (60 - current.getSeconds()) * 1000 - current.getMilliseconds() + 50;
      timer = window.setTimeout(() => {
        setScheduleNow(new Date());
        scheduleTick();
      }, Math.max(250, delay));
    };
    scheduleTick();
    return () => {
      window.removeEventListener("focus", syncPermission);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(timer);
    };
  }, []);
  const paint = usePaintActions(
    board.id || JSON.stringify(path),
    board.strokes,
    (strokes) => setBoard((b) => ({ ...b, strokes }), { preserveLayout: true }),
  );
  const [paintingCardId, setPaintingCardId] = useState<string>();
  const paintingCard = useMemo(() => {
    if (!paintingCardId || tool === "draw") return undefined;
    const card = board.cards.find((c) => c.id === paintingCardId);
    if (
      !card ||
      card.masked ||
      card.locked ||
      card.displayMode === "small" ||
      !supportsCardPaint(card)
    )
      return undefined;
    return card;
  }, [board.cards, paintingCardId, tool]);
  useEffect(() => {
    if (paintingCardId && !paintingCard) setPaintingCardId(undefined);
  }, [paintingCardId, paintingCard]);
  const paintingPdfPage =
    paintingCard && isPdfFile(paintingCard) ? paintingCard.pdfPage || 1 : 0;
  const paintingPageStrokes = useMemo(
    () => (paintingCard ? cardStrokesForPage(paintingCard) : undefined),
    [paintingCard],
  );
  const cardPaint = usePaintActions(
    paintingCard
      ? `${board.id || JSON.stringify(path)}:${paintingCard.id}:${paintingPdfPage}`
      : "",
    paintingPageStrokes,
    (nextPageStrokes) => {
      if (!paintingCard) return;
      const targetId = paintingCard.id;
      const pdf = isPdfFile(paintingCard);
      const page = paintingCard.pdfPage || 1;
      setBoard(
        (b) => ({
          ...b,
          cards: b.cards.map((card) => {
            if (card.id !== targetId) return card;
            const merged = pdf
              ? [
                  ...(card.strokes || []).filter((s) => (s.page ?? 1) !== page),
                  ...nextPageStrokes,
                ]
              : nextPageStrokes;
            return {
              ...card,
              strokes: merged.length ? merged : undefined,
            };
          }),
        }),
        { preserveLayout: true },
      );
    },
  );
  const [remarkDraft, setRemarkDraft] = useState<{
    id: string;
    kind: "card" | "group";
    text: string;
  }>();
  const flushActiveEditor = useRef<(() => void) | null>(null);
  const editSession = useRef<{
    id: string;
    kind: "file" | "todo";
    value?: string;
    original?: string;
    tasks?: Task[];
    changed?: boolean;
    converted?: boolean;
    hasContent: boolean;
    fresh: boolean;
    keepEmpty?: boolean;
  } | null>(null);
  const surface = useRef<HTMLDivElement>(null),
    connectionEditors = useRef<HTMLDivElement>(null),
    connectionLabels = useRef<SVGSVGElement>(null),
    officeInput = useRef<HTMLInputElement>(null),
    fileInput = useRef<HTMLInputElement>(null),
    directoryInput = useRef<HTMLInputElement>(null),
    imageInput = useRef<HTMLInputElement>(null),
    importInput = useRef<HTMLInputElement>(null),
    pendingUpload = useRef<{ x: number; y: number } | undefined>(undefined),
    suppressToolbarClick = useRef(false),
    suppressConnectionClick = useRef(false),
    gesture = useRef<{
      kind: "pan" | "move" | "select" | "resize" | "create" | "link";
      pointerId?: number;
      from?: Endpoint;
      reconnect?: Reconnect;
      createKind?: Card["kind"];
      button?: number;
      link?: string;
      toggleCard?: string;
      toggleConnection?: string;
      selectCardOnUp?: string;
      clearSelectionOnUp?: boolean;
      narrowSelectionOnUp?: string;
      context?: {
        id: string;
        kind: "card" | "group" | "canvas" | "connection";
        anchorId?: string;
      };
      bounds?: Rect;
      edge?: string;
      cardId?: string;
      x: number;
      y: number;
      view: typeof view;
      cards: Card[];
      ids: string[];
      connectionIds?: string[];
      startX: number;
      startY: number;
      moved: boolean;
    } | null>(null),
    space = useRef(false),
    cardActivatedAtRef = useRef<{ id: string; time: number } | null>(null);
  const latestBoard = useRef(board);
  latestBoard.current = board;
  const clipboardBusy = useRef(false);
  const importSeq = useRef(0);
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined);
  const [dropTarget, setDropTarget] = useState<string>();
  const canvasUnderPointer = (x: number, y: number, moving: string[]) => {
    const hits = document.elementsFromPoint(x, y);
    if (!surface.current?.contains(hits[0])) return;
    for (const hit of hits) {
      const el = hit.closest<HTMLElement>(".card");
      if (!el || moving.includes(el.dataset.cardId!)) continue;
      const target = board.cards.find((c) => c.id === el.dataset.cardId);
      return target?.canvas && !target.locked && !target.masked
        ? target.id
        : undefined;
    }
  };
  const lastPointerMoved = useRef(false);
  const activeCanvasKey = useRef(board.id || "");
  activeCanvasKey.current = board.id || "";
  const { viewport, projection } = useMinimapGeometry(board, view, surface);
  const cancelGesture = () => {
    const g = gesture.current;
    gesture.current = null;
    setDropTarget(undefined);
    setDragCursor(false);
    setMarquee(null);
    setCreatePreview(null);
    setLinkDraft(null);
    if (g?.kind === "create") suppressToolbarClick.current = true;
    if (g?.kind === "resize" || g?.kind === "move") {
      cancel();
      return;
    }
    if (g) end();
  };
  useLayoutEffect(() => {
    const el = surface.current;
    if (!el) return;
    const measure = () => {
      const next: Record<string, { y: number; visible: boolean }> = {};
      el.querySelectorAll<HTMLElement>(".card-todo").forEach((card) => {
        const listElement = card.querySelector(".todo-list");
        if (!listElement) return;
        const box = card.getBoundingClientRect(),
          list = listElement.getBoundingClientRect();
        card.querySelectorAll<HTMLElement>("[data-task-id]").forEach((row) => {
          const r = row.getBoundingClientRect(),
            center = (r.top + r.bottom) / 2;
          next[`${card.dataset.cardId}:${row.dataset.taskId}`] = {
            y: Math.max(
              8,
              Math.min(box.height / view.z - 8, (center - box.top) / view.z),
            ),
            visible: center >= list.top && center <= list.bottom,
          };
        });
      });
      setTaskOffsets((old) =>
        JSON.stringify(old) === JSON.stringify(next) ? old : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    el.querySelectorAll(".card-todo,.todo-list,[data-task-id]").forEach((row) =>
      observer.observe(row),
    );
    el.addEventListener("scroll", measure, true);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure, true);
    };
  }, [board.cards, view.z]);
  const notify = (message: string, tone?: CanvasToastTone) => {
    setCopyFiles([]);
    setToastState({ message, tone: tone ?? inferToastTone(message) });
  };
  useEffect(() => {
    if (!toastState) return;
    const t = setTimeout(
      () => setToastState(null),
      copyFiles.length ? 15000 : 4000,
    );
    return () => clearTimeout(t);
  }, [toastState, copyFiles.length]);
  useEffect(() => {
    Promise.all([
      readBoardWithMeta(),
      readView(),
      readNavigation(),
      readCanvasClipboard(),
    ])
      .then(([{ board: b, meta }, savedView, savedNavigation, clipboard]) => {
        if (clipboard) internalCopy.current = clipboard;
        const initialRoot = b || emptyBoard;
        localSyncCoordinator.init(initialRoot, meta.localVersion);
        const urlPath = readCanvasPath();
        const urlCardId = readCardTarget();
        const resolvedCardPath = urlCardId
          ? findCardPath(initialRoot, urlCardId, urlPath)
          : undefined;
        if (urlCardId && !resolvedCardPath) clearCardTarget();
        const embedded = extractBoardNavigation(initialRoot);
        const mergedViews = {
          ...(embedded.navigation?.views || {}),
          ...(savedNavigation?.views || {}),
        };
        const effectiveNavigation: Navigation | undefined = savedNavigation
          ? { path: savedNavigation.path, views: mergedViews }
          : embedded.navigation;
        const effectiveView = savedView ?? embedded.view;
        const targetPath = resolvedCardPath ?? urlPath;
        restore(
          initialRoot,
          targetPath === undefined ||
            JSON.stringify(targetPath) ===
              JSON.stringify(effectiveNavigation?.path || [])
            ? effectiveView
            : undefined,
          targetPath === undefined
            ? effectiveNavigation
            : { path: targetPath, views: effectiveNavigation?.views || {} },
        );
        if (urlCardId && resolvedCardPath)
          setPendingCardJump({ path: resolvedCardPath, cardId: urlCardId });
        setReady(true);
        setSaveStatus("已保存至本地");
      })
      .catch(() => {
        setSaveStatus("本地存储不可用");
        notify("无法读取浏览器存储，请检查浏览器设置后刷新。");
      });
  }, []);
  useAutosave(
    root,
    view,
    ready && !importBusy && !lockBusy && !localConflict,
    setSaveStatus,
    navigation,
    {
      onMerged: (merged) => {
        restore(
          merged,
          latestWorkspace.current.view,
          latestWorkspace.current.navigation,
        );
      },
      onConflict: (session) => {
        setLocalConflict(session);
      },
    },
  );
  useEffect(() => {
    if (!ready || lockBusy || importBusy || localConflict) return;
    return localSyncCoordinator.subscribeExternalUpdates({
      getCurrentBoard: () => latestWorkspace.current.root,
      getCurrentView: () => latestWorkspace.current.view,
      getCurrentNavigation: () => latestWorkspace.current.navigation,
      onAdopt: (adopted) => {
        restore(
          adopted,
          latestWorkspace.current.view,
          latestWorkspace.current.navigation,
        );
        setSaveStatus("已保存至本地");
      },
      onConflict: (session) => {
        setLocalConflict(session);
        setSaveStatus("发现多页签冲突");
      },
    });
  }, [ready, lockBusy, importBusy, localConflict]);
  useEffect(() => {
    if (saveStatus === "保存失败")
      notify("保存失败，请检查存储空间或导出备份");
  }, [saveStatus]);
  useCanvasWheelGuard(surface, {
    forceCanvas: () =>
      gesture.current?.kind === "select" ||
      (gesture.current?.kind === "pan" && gesture.current.button === 2),
  });
  useEffect(() => {
    const inputs = [fileInput.current, imageInput.current, officeInput.current];
    const cancel = () => {
      pendingUpload.current = undefined;
    };
    inputs.forEach((input) => input?.addEventListener("cancel", cancel));
    return () =>
      inputs.forEach((input) => input?.removeEventListener("cancel", cancel));
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(".context-menu")) setMenu(null);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);
  const updateCards = (fn: (cards: Card[]) => Card[]) =>
    setBoard((b) => ({ ...b, cards: fn(b.cards) }));
  const deleteItems = (
    ids: string[],
    groupId?: string,
    extraConnectionIds?: string[],
  ) => {
    const family = groupId ? groupTreeIds(board.groups, groupId) : undefined;
    const cardIds = new Set(ids);
    const connIds = extraConnectionIds?.length
      ? new Set(extraConnectionIds)
      : undefined;
    const isDeletedCard = (card: Card) =>
      cardIds.has(card.id) || (!!card.group && !!family?.has(card.group));
    const deletedMeetingIds = new Set<string>();
    const deletedScheduleIds = new Set<string>();
    for (const card of board.cards) {
      if (isDeletedCard(card) && card.meeting) {
        deletedMeetingIds.add(card.id);
        meetingMarkdownCacheRef.current.delete(card.id);
        if (card.meeting.scheduleItemId) {
          deletedScheduleIds.add(card.meeting.scheduleItemId);
        }
      }
    }
    setBoard((b) => ({
      ...b,
      groups: family
        ? b.groups.filter((group) => !family.has(group.id))
        : b.groups,
      cards: b.cards
        .filter((card) => !isDeletedCard(card))
        .map((card) => {
          if (
            card.meetingTodo &&
            deletedMeetingIds.has(card.meetingTodo.meetingCardId)
          ) {
            const { meetingTodo: _detached, ...standalone } = card;
            return standalone;
          }
          return card;
        }),
      ...(connIds
        ? {
            connections: b.connections?.filter(
              (connection) => !connIds.has(connection.id),
            ),
          }
        : {}),
    }));
    if (deletedMeetingIds.size > 0 || deletedScheduleIds.size > 0) {
      workspace.updateRoot(
        (r) => {
          if (!r.schedule?.items?.length) return r;
          const nextItems = r.schedule.items.filter(
            (it) =>
              !deletedScheduleIds.has(it.id) &&
              (!it.meetingCardId || !deletedMeetingIds.has(it.meetingCardId)),
          );
          return nextItems.length === r.schedule.items.length
            ? r
            : { ...r, schedule: { ...r.schedule, items: nextItems } };
        },
        { preserveLayout: true, recordHistory: false },
      );
    }
    setSelection([]);
    setSelectedGroup(undefined);
    setSelectedConnections([]);
    if (connIds) {
      setEditingConnection((current) =>
        current && connIds.has(current) ? undefined : current,
      );
    }
    setMenu(null);
  };
  const removeSelected = () => {
    const connIds = selectedConnections.filter((id) =>
      (board.connections || []).some((connection) => connection.id === id),
    );
    if (selectedGroup || selection.length) {
      deleteItems(selectedGroup ? [] : selection, selectedGroup, connIds);
    } else if (connIds.length) {
      const dead = new Set(connIds);
      setBoard((b) => ({
        ...b,
        connections: b.connections?.filter(
          (connection) => !dead.has(connection.id),
        ),
      }));
      setSelectedConnections([]);
      setEditingConnection((current) =>
        current && dead.has(current) ? undefined : current,
      );
      setMenu(null);
    }
  };
  const center = () => {
    const r = surface.current!.getBoundingClientRect();
    const p = {
      x: (r.width / 2 - view.x) / view.z - 120,
      y: (r.height / 2 - view.y) / view.z - 100,
    };
    return p;
  };
  const addNodes = async (
    nodes: ImportNode[],
    point?: { x: number; y: number },
    pastedImages = false,
    groupMultipleImages = false,
  ) => {
    if (!nodes.length) throw Error("浏览器未提供目录内容，请使用导入目录");
    const p = point || center();
    const destination = board.id || "";
    try {
      const incoming = nodes.flatMap((node) =>
        node.kind === "file" ? [node.file] : [],
      );
      const directories = nodes.filter(
        (node): node is Extract<ImportNode, { kind: "directory" }> =>
          node.kind === "directory",
      );
      const next = await cardsFromFiles(
        incoming,
        p,
        pastedImages,
        groupMultipleImages,
      );
      const fragments: Fragment[] = [];
      if (directories.length)
        fragments.push(
          await directoriesFragment(
            directories,
            next.length
              ? {
                  x:
                    Math.max(
                      ...next.map((card) => card.x + cardRect(card).width),
                    ) + 32,
                  y: p.y,
                }
              : p,
          ),
        );
      let added: string[] = [];
      let directoryGroup: string | undefined;
      let imported: Board | undefined;
      setBoard((b) => {
        let updated = {
          ...b,
          cards: [
            ...b.cards,
            ...next.map((c) => ({
              ...c,
              group: containingGroup(c, b.groups),
            })),
          ],
        };
        added = next.map((c) => c.id);
        for (const fragment of fragments) {
          const result = duplicateFragment(updated, fragment, 0);
          updated = result.board;
          added.push(...result.cards);
          if (nodes.length === 1 && directories.length === 1)
            directoryGroup = result.group;
        }
        imported = updated;
        return updated;
      });
      if (activeCanvasKey.current !== destination) return;
      setSelection(directoryGroup ? [] : added);
      setSelectedGroup(directoryGroup);
      if (directories.length && imported)
        fit(imported.cards, imported.groups, true);
      notify(`已添加 ${added.length} 个元素`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "文件导入失败");
    }
  };
  const addFiles = async (
    files: FileList | File[] | null,
    point?: { x: number; y: number },
  ) => {
    if (!files?.length) return;
    try {
      await addNodes(nodesFromFiles(Array.from(files)), point);
    } catch (error) {
      notify(error instanceof Error ? error.message : "目录读取失败");
    }
  };
  const addTransfer = async (
    nodes: Promise<ImportNode[]>,
    point?: { x: number; y: number },
    pastedImages = false,
    groupMultipleImages = false,
  ) => {
    try {
      await addNodes(await nodes, point, pastedImages, groupMultipleImages);
    } catch (error) {
      notify(error instanceof Error ? error.message : "目录读取失败");
    }
  };
  const pasteClipboard = (
    clipboard: DataTransfer,
    point?: { x: number; y: number },
  ) => {
    const marker = new DOMParser()
      .parseFromString(clipboard.getData("text/html"), "text/html")
      .querySelector("[data-yua-copy]")
      ?.getAttribute("data-yua-copy");
    if (internalCopy.current && marker === internalCopy.current.token) {
      const fragment = internalCopy.current.fragment;
      const positions = [
        ...fragment.cards.map(cardRect),
        ...fragment.groups.flatMap((g) => g.bounds || []),
      ];
      if (!positions.length) return false;
      const left = Math.min(...positions.map((p) => p.x)),
        top = Math.min(...positions.map((p) => p.y));
      const bounds = surface.current!.getBoundingClientRect();
      const cursor = pointer.current;
      if (
        !point &&
        cursor &&
        surface.current!.contains(document.elementFromPoint(cursor.x, cursor.y))
      ) {
        point = {
          x: (cursor.x - bounds.left - view.x) / view.z,
          y: (cursor.y - bounds.top - view.y) / view.z,
        };
      }
      const offset = point
        ? { x: point.x - left, y: point.y - top }
        : {
            x:
              (bounds.width / 2 - view.x) / view.z -
              (left + Math.max(...positions.map((p) => p.x + p.width))) / 2,
            y:
              (bounds.height / 2 - view.y) / view.z -
              (top + Math.max(...positions.map((p) => p.y + p.height))) / 2,
          };
      if (hasProtected(fragment)) {
        setLockRequest({ path: [...path], mode: "copy", fragment, offset });
        return true;
      }
      const result = duplicateFragment(latestBoard.current, fragment, offset);
      setBoard(() => result.board);
      setSelection(result.group ? [] : result.cards);
      setSelectedGroup(result.group);
      notify("已粘贴");
      return true;
    }
    const transfer = captureTransfer(clipboard);
    if (transfer.hasFiles) {
      void addTransfer(transfer.nodes, point, true);
      return true;
    }
    const text = clipboard.getData("text/plain");
    if (!text.trim()) return false;
    const diagram = mermaidSource(text);
    const format = diagram === undefined ? detectTextFormat(text) : undefined;
    const id = uid();
    setBoard((b) => ({
      ...b,
      cards: [
        ...b.cards,
        {
          id,
          kind: diagram !== undefined ? "mermaid" : "file",
          createdAt: Date.now(),
          displayMode: "medium",
          title:
            diagram !== undefined
              ? ""
              : format
                ? `pasted.${format.extension}`
                : "pasted.txt",
          text: diagram ?? "",
          color: colors[0],
          ...(point || center()),
          ...(diagram === undefined
            ? {
                width: format ? 480 : 460,
                height: format ? 360 : 342,
                blob: new Blob([format ? format.content : text], {
                  type: format
                    ? fileMime(`pasted.${format.extension}`)
                    : "text/plain",
                }),
                mime: format
                  ? fileMime(`pasted.${format.extension}`)
                  : "text/plain",
                editableFile: true,
                autoTitle: true,
                ...(!format ? { textMode: "wrap" as const } : {}),
              }
            : {}),
        },
      ],
    }));
    setSelection([id]);
    setSelectedGroup(undefined);
    return true;
  };
  const pasteFromMenu = async (point: { x: number; y: number }) => {
    const destination = activeCanvasKey.current;
    setMenu(null);
    try {
      if (!navigator.clipboard?.read) throw Error("当前浏览器不支持读取剪贴板");
      const items = await navigator.clipboard.read();
      const data = new DataTransfer();
      for (const item of items) {
        for (const type of ["text/plain", "text/html"]) {
          if (item.types.includes(type))
            data.setData(type, await (await item.getType(type)).text());
        }
        const type = item.types.includes("image/png")
          ? "image/png"
          : item.types.find((t) => !["text/plain", "text/html"].includes(t));
        if (type) {
          const blob = await item.getType(type);
          data.items.add(
            new File(
              [blob],
              type === "image/png" ? "粘贴图片.png" : "粘贴附件",
              { type },
            ),
          );
        }
      }
      if (activeCanvasKey.current !== destination) return;
      if (!pasteClipboard(data, point)) notify("剪贴板没有可粘贴的内容");
    } catch {
      notify("无法读取剪贴板，请允许访问，或使用 ⌘/Ctrl + V 粘贴");
    }
  };
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if (
        !ready ||
        scheduleOpen ||
        viewMode === "tree" ||
        spotlightOpen ||
        settingsDialogTab !== null ||
        Boolean(detail) ||
        Boolean(galleryPreview) ||
        Boolean(editingCard) ||
        Boolean(editSession.current) ||
        Boolean(renamingCard) ||
        renamingCurrentCanvas ||
        Boolean(latestFlowMode.current?.isActive) ||
        Boolean(latestGalleryMode.current?.isActive) ||
        document.querySelector(
          '[role="dialog"]:not(.settings-popover), .settings-popover:popover-open',
        ) ||
        shouldIgnoreCanvasPaste(event)
      )
        return;
      if (event.clipboardData && pasteClipboard(event.clipboardData))
        event.preventDefault();
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [
    ready,
    addFiles,
    board,
    scheduleOpen,
    viewMode,
    spotlightOpen,
    settingsDialogTab,
    detail,
    galleryPreview,
    editingCard,
    renamingCard,
    renamingCurrentCanvas,
  ]);
  const finishEditing = (id: string, cancelled = false) => {
    const session = editSession.current;
    if (!session || session.id !== id) return;
    if (!cancelled && session.kind === "file") {
      flushActiveEditor.current?.();
    }
    const finalSession = editSession.current;
    if (!finalSession) return;
    editSession.current = null;
    setEditingCard(undefined);
    setEditingFileActivation(undefined);
    const tasks = finalSession.tasks
      ?.filter((task) => task.text.trim())
      .map((task) => ({ ...task, text: task.text.trim() }));
    const value = tasks ? JSON.stringify(tasks) : finalSession.value;
    if (
      cancelled ||
      (finalSession.fresh
        ? !finalSession.keepEmpty && !finalSession.hasContent
        : finalSession.kind === "file"
          ? !finalSession.changed
          : value === finalSession.original)
    ) {
      cancel();
      if (finalSession.fresh) setSelection([]);
    } else {
      if (tasks) {
        updateCards((cards) =>
          cards.map((card) => (card.id === id ? { ...card, tasks } : card)),
        );
        void syncMeetingMarkdownFromTodo(id, tasks);
      }
      end();
    }
  };
  const editCard = (
    card: Card,
    fresh = false,
    task?: string,
    offset?: number,
    appendTask = false,
    keepEmpty = false,
    activation?: MarkdownActivationPoint,
  ) => {
    if (editSession.current) finishEditing(editSession.current.id);
    begin();
    if (fresh)
      setBoard((b) => ({
        ...b,
        cards: [
          ...b.cards,
          {
            ...card,
            displayMode:
              card.kind === "canvas" ? undefined : card.displayMode || "medium",
            group: containingGroup(card, b.groups),
          },
        ],
      }));
    const tasks = card.kind === "todo" ? card.tasks || [] : undefined;
    if (card.kind === "todo") {
      const value = JSON.stringify(tasks);
      editSession.current = {
        id: card.id,
        kind: "todo",
        value,
        original: value,
        tasks,
        hasContent: tasks!.some((t) => !!t.text.trim()),
        fresh,
        keepEmpty,
      };
    } else {
      editSession.current = {
        id: card.id,
        kind: "file",
        changed: false,
        hasContent: !!card.blob && card.blob.size > 0,
        fresh,
        keepEmpty,
      };
    }
    setEditingCard(card.id);
    setEditingFileActivation(card.kind === "file" ? activation : undefined);
    if (appendTask && tasks) {
      const next = { id: uid(), text: "", done: false };
      changeTodo(card.id, [...tasks, next]);
      setEditingTask(next.id);
      setEditingTaskOffset(0);
    } else {
      setEditingTask(task);
      setEditingTaskOffset(offset);
    }
    setSelection([card.id]);
    setSelectedGroup(undefined);
    setSelectedConnection(undefined);
    setMenu(null);
  };
  const addFile = (
    point?: { x: number; y: number },
    options?: { keepEmpty?: boolean },
  ) => {
    const { defaultDocFormat, defaultDocSize } = getPreferences();
    const isMd = defaultDocFormat === "md";
    const isLarge = defaultDocSize === "large";
    const mime = isMd ? "text/markdown" : "text/plain";
    editCard(
      {
        id: uid(),
        kind: "file",
        createdAt: Date.now(),
        displayMode: defaultDocSize,
        title: tr(isMd ? "未命名.md" : "未命名.txt"),
        text: "",
        color: colors[0],
        width: isLarge ? 918 : 460,
        height: isLarge ? 681 : 342,
        mime,
        blob: new Blob([""], { type: mime }),
        editableFile: true,
        autoTitle: true,
        textMode: "wrap",
        ...(isMd ? { markdownMode: "wysiwyg" as const } : {}),
        ...(point || center()),
      },
      true,
      undefined,
      undefined,
      false,
      !!options?.keepEmpty,
    );
  };
  const meetingMarkdownCacheRef = useRef(new Map<string, string>());

  const syncAttachedTodosFromMarkdown = (
    meetingCardId: string,
    markdownText: string,
  ) => {
    meetingMarkdownCacheRef.current.set(meetingCardId, markdownText);
    const extractedTopic = extractMeetingTopicFromMarkdown(markdownText);
    const rawGroups = extractMarkdownTaskGroups(markdownText);
    const itemsByGroup = new Map(
      rawGroups.map((g) => [
        g.groupIndex,
        g.items.filter((it) => it.text.trim()),
      ]),
    );
    const snapshot = latestWorkspace.current;
    const currentBoardNow = locateBoard(snapshot.root, path).board;
    const meetingCard = currentBoardNow.cards.find(
      (c) => c.id === meetingCardId,
    );
    const attachedTodos = currentBoardNow.cards.filter(
      (c) => c.kind === "todo" && c.meetingTodo?.meetingCardId === meetingCardId,
    );

    const todosNeedUpdate = attachedTodos.some((todoCard) => {
      const groupItems =
        itemsByGroup.get(todoCard.meetingTodo!.groupIndex) ?? [];
      const nextTasks = syncTasksPreserveIds(todoCard.tasks, groupItems, uid);
      return JSON.stringify(nextTasks) !== JSON.stringify(todoCard.tasks || []);
    });

    const topicChanged =
      !!extractedTopic &&
      !!meetingCard?.meeting &&
      extractedTopic !== meetingCard.meeting.topic;

    if (todosNeedUpdate) {
      updateCards((cards) =>
        cards.map((card) => {
          if (
            card.kind === "todo" &&
            card.meetingTodo?.meetingCardId === meetingCardId
          ) {
            const groupItems =
              itemsByGroup.get(card.meetingTodo.groupIndex) ?? [];
            const nextTasks = syncTasksPreserveIds(
              card.tasks,
              groupItems,
              uid,
            );
            return JSON.stringify(nextTasks) !== JSON.stringify(card.tasks || [])
              ? { ...card, tasks: nextTasks }
              : card;
          }
          if (card.id === meetingCardId && topicChanged && card.meeting) {
            return {
              ...card,
              meeting: { ...card.meeting, topic: extractedTopic },
            };
          }
          return card;
        }),
      );
    } else if (topicChanged && meetingCard?.meeting) {
      updateCards((cards) =>
        cards.map((card) =>
          card.id === meetingCardId && card.meeting
            ? { ...card, meeting: { ...card.meeting, topic: extractedTopic } }
            : card,
        ),
      );
    }

    if (topicChanged && meetingCard?.meeting) {
      const targetSchId = meetingCard.meeting.scheduleItemId;
      workspace.updateRoot(
        (r) => {
          if (!r.schedule?.items?.length) return r;
          let hit = false;
          const nextItems = r.schedule.items.map((it) => {
            if (
              (targetSchId && it.id === targetSchId) ||
              it.meetingCardId === meetingCardId
            ) {
              hit = true;
              return { ...it, title: extractedTopic };
            }
            return it;
          });
          return hit
            ? { ...r, schedule: { ...r.schedule, items: nextItems } }
            : r;
        },
        { preserveLayout: true, recordHistory: false },
      );
    }
  };

  const syncMeetingMarkdownFromTodo = async (
    todoCardId: string,
    nextTasks: Task[],
  ) => {
    const cardsNow = locateBoard(latestWorkspace.current.root, path).board.cards;
    const todoCard = cardsNow.find((c) => c.id === todoCardId);
    const link = todoCard?.meetingTodo;
    if (!link) return;
    const parentCard = cardsNow.find((c) => c.id === link.meetingCardId);
    if (!parentCard) return;

    let currentMd = meetingMarkdownCacheRef.current.get(parentCard.id);
    if (currentMd === undefined && parentCard.blob) {
      try {
        currentMd = (await decodeTextFile(parentCard.blob)).text;
      } catch {
        return;
      }
    }
    if (currentMd === undefined) return;

    const cleanTasks = nextTasks
      .filter((t) => t.text.trim())
      .map((t) => ({ text: t.text, done: t.done }));
    const nextMd = applyTasksToMarkdownGroup(
      currentMd,
      link.groupIndex,
      cleanTasks,
    );
    if (nextMd === currentMd) return;

    meetingMarkdownCacheRef.current.set(parentCard.id, nextMd);
    const mime = parentCard.mime || "text/markdown";
    const nextBlob = new Blob([nextMd], { type: mime });
    updateCards((cards) =>
      cards.map((card) =>
        card.id === parentCard.id ? { ...card, blob: nextBlob } : card,
      ),
    );
  };

  const updateMeetingMeta = (
    cardId: string,
    patch: {
      topic?: string;
      attendees?: string[];
      attendeeIds?: string[];
      newContacts?: ContactEntry[];
    },
  ) => {
    const curPath = [...path];
    workspace.updateRoot(
      (r) => {
        const { board: targetBoard, path: resolvedPath } = locateBoard(
          r,
          curPath,
        );
        const targetCard = targetBoard.cards.find((c) => c.id === cardId);
        if (!targetCard?.meeting) return r;
        const curMeeting = targetCard.meeting;
        const nextTopic =
          patch.topic !== undefined
            ? patch.topic.trim() || tr("会议纪要")
            : curMeeting.topic;
        const nextAttendees =
          patch.attendees !== undefined
            ? patch.attendees
            : curMeeting.attendees;
        const nextAttendeeIds =
          patch.attendeeIds !== undefined
            ? patch.attendeeIds
            : curMeeting.attendeeIds;
        const nextMeeting = {
          ...curMeeting,
          topic: nextTopic,
          attendees: nextAttendees,
          ...(nextAttendeeIds !== undefined
            ? { attendeeIds: nextAttendeeIds }
            : {}),
        };
        const nextBoard: Board = {
          ...targetBoard,
          cards: targetBoard.cards.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  ...(patch.topic !== undefined
                    ? { title: `${nextTopic}.md` }
                    : {}),
                  meeting: nextMeeting,
                }
              : c,
          ),
        };
        let nextRoot = replaceBoard(r, resolvedPath, () => nextBoard);

        if (patch.newContacts?.length) {
          const existing = [...(nextRoot.contacts || [])];
          for (const candidate of patch.newContacts) {
            if (!matchContact(existing, candidate.name)) {
              existing.push(candidate);
            }
          }
          nextRoot = {
            ...nextRoot,
            contacts: normalizeContacts(existing),
          };
        }

        if (nextRoot.schedule?.items?.length) {
          const nextDetails = formatMeetingScheduleDetails(nextAttendees);
          const nextItems = nextRoot.schedule.items.map((it) => {
            if (
              (curMeeting.scheduleItemId && it.id === curMeeting.scheduleItemId) ||
              it.meetingCardId === cardId
            ) {
              const updated: ScheduleItem = {
                ...it,
                title: nextTopic,
              };
              if (nextDetails) updated.details = nextDetails;
              else delete updated.details;
              return updated;
            }
            return it;
          });
          nextRoot = {
            ...nextRoot,
            schedule: { ...nextRoot.schedule, items: nextItems },
          };
        }
        return nextRoot;
      },
      { preserveLayout: true },
    );
  };

  const generateMeetingTodos = (cardId: string, markdownText: string) => {
    meetingMarkdownCacheRef.current.set(cardId, markdownText);
    const rawGroups = extractMarkdownTaskGroups(markdownText);
    const groups = rawGroups
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => it.text.trim()),
      }))
      .filter((g) => g.items.length > 0);
    if (groups.length === 0) {
      notify(tr("文档中未找到待办事项"));
      return;
    }
    setBoard((b) => {
      const meetingCard = b.cards.find((c) => c.id === cardId);
      if (!meetingCard) return b;
      const mRect = cardRect(meetingCard);
      const validGroupIndices = new Set(groups.map((g) => g.groupIndex));
      const existingByGroup = new Map<number, Card>();
      const removedIds = new Set<string>();
      for (const c of b.cards) {
        if (c.kind === "todo" && c.meetingTodo?.meetingCardId === cardId) {
          if (validGroupIndices.has(c.meetingTodo.groupIndex)) {
            existingByGroup.set(c.meetingTodo.groupIndex, c);
          } else {
            removedIds.add(c.id);
          }
        }
      }
      const topicLabel = meetingCard.meeting?.topic || tr("会议纪要");
      const updatedExisting = new Map<string, Card>();
      const createdCards: Card[] = [];
      const newConnections = [...(b.connections || [])].filter(
        (conn) => !removedIds.has(conn.from.card) && !removedIds.has(conn.to.card),
      );

      groups.forEach((group, slot) => {
        const existing = existingByGroup.get(group.groupIndex);
        const nextTitle =
          group.title ||
          (groups.length > 1
            ? `${topicLabel} · TODO ${slot + 1}`
            : `${topicLabel} · TODO`);
        const nextTasks = syncTasksPreserveIds(
          existing?.tasks,
          group.items,
          uid,
        );
        if (existing) {
          updatedExisting.set(existing.id, {
            ...existing,
            title: nextTitle,
            tasks: nextTasks,
          });
        } else {
          const offsetX = mRect.width + 24;
          const offsetY = slot * 196;
          const todoId = uid();
          const newCard: Card = {
            id: todoId,
            kind: "todo",
            createdAt: Date.now(),
            displayMode: "medium",
            title: nextTitle,
            text: "",
            tasks: nextTasks,
            color: colors[0],
            width: 280,
            x: meetingCard.x + offsetX,
            y: meetingCard.y + offsetY,
            group: meetingCard.group,
            meetingTodo: {
              meetingCardId: cardId,
              groupIndex: group.groupIndex,
              offsetX,
              offsetY,
            },
          };
          createdCards.push(newCard);
          newConnections.push({
            id: uid(),
            from: { card: cardId, side: "e" },
            to: { card: todoId, side: "w" },
          });
        }
      });

      const nextCards = [
        ...b.cards
          .filter((c) => !removedIds.has(c.id))
          .map((c) => updatedExisting.get(c.id) ?? c),
        ...createdCards,
      ];
      return {
        ...b,
        cards: nextCards,
        connections: newConnections,
      };
    });
    notify(tr("已生成 {0} 组待办事项", String(groups.length)));
  };

  const generateMeetingTodosFromCard = async (card: Card) => {
    let md = meetingMarkdownCacheRef.current.get(card.id);
    if (md === undefined && card.blob) {
      try {
        md = (await decodeTextFile(card.blob)).text;
      } catch {
        md = "";
      }
    }
    generateMeetingTodos(card.id, md || "");
  };

  const toggleTodoTask = (cardId: string, taskId: string) => {
    const curCard = locateBoard(
      latestWorkspace.current.root,
      path,
    ).board.cards.find((c) => c.id === cardId);
    if (!curCard?.tasks) return;
    const nextTasks = curCard.tasks.map((t) =>
      t.id === taskId ? { ...t, done: !t.done } : t,
    );
    updateCards((cards) =>
      cards.map((card) =>
        card.id === cardId ? { ...card, tasks: nextTasks } : card,
      ),
    );
    void syncMeetingMarkdownFromTodo(cardId, nextTasks);
  };

  const addMeetingMinutes = (point = center()) => {
    const nowDate = new Date();
    const date = formatIsoDate(nowDate);
    const time = formatClockTime(nowDate);
    const topic = tr("会议纪要");
    const cardId = uid();
    const scheduleItemId = `sch-${uid()}`;
    const md = buildDefaultMeetingMarkdown(topic, []);
    meetingMarkdownCacheRef.current.set(cardId, md);
    const card: Card = {
      id: cardId,
      kind: "file",
      createdAt: Date.now(),
      displayMode: "large",
      title: `${topic}.md`,
      text: "",
      color: colors[0],
      width: MEETING_DEFAULT_WIDTH,
      height: MEETING_DEFAULT_HEIGHT,
      mime: "text/markdown",
      blob: new Blob([md], { type: "text/markdown" }),
      editableFile: true,
      textMode: "wrap",
      markdownMode: "wysiwyg",
      meeting: {
        scheduleItemId,
        topic,
        attendees: [],
        date,
        time,
      },
      ...point,
    };
    const scheduleItem: ScheduleItem = {
      id: scheduleItemId,
      date,
      time,
      title: topic,
      tone: "normal",
      reminder: { enabled: false, advanceValue: 1, advanceUnit: "day" },
      meetingCardId: cardId,
    };
    const curPath = [...path];
    let createdCard = card;
    workspace.updateRoot((r) => {
      const { board: targetBoard, path: resolvedPath } = locateBoard(
        r,
        curPath,
      );
      createdCard = {
        ...card,
        group: containingGroup(card, targetBoard.groups),
      };
      const curSchedule = normalizeScheduleState(
        r.schedule || {
          version: 1,
          month: date.slice(0, 7),
          selectedDate: date,
          items: [],
        },
      );
      const nextBoard: Board = {
        ...targetBoard,
        cards: [...targetBoard.cards, createdCard],
      };
      const withBoard = replaceBoard(r, resolvedPath, () => nextBoard);
      return {
        ...withBoard,
        schedule: {
          ...curSchedule,
          items: [...curSchedule.items, scheduleItem],
        },
      };
    });
    editCard(createdCard, false);
  };

  const convertMarkdownToMeeting = async (
    cardId: string,
    overrideMarkdown?: string,
  ) => {
    if (editSession.current?.id === cardId && overrideMarkdown === undefined) {
      flushActiveEditor.current?.();
    }
    const curPath = [...path];
    const snapshotRoot = latestWorkspace.current.root;
    const card = locateBoard(snapshotRoot, curPath).board.cards.find(
      (c) => c.id === cardId,
    );
    if (
      !card ||
      !isMarkdownFile(card) ||
      card.meeting ||
      card.locked ||
      card.masked
    ) {
      return;
    }

    let md = overrideMarkdown;
    if (md === undefined) {
      if (card.blob) {
        try {
          md = (await decodeTextFile(card.blob)).text;
        } catch {
          md = "";
        }
      } else {
        md = "";
      }
    }

    const stem = splitFileName(card.title || "").stem.trim();
    const defaultTopic = tr("会议纪要");
    const unnamedLabel = tr("未命名");
    const topic =
      extractMeetingTopicFromMarkdown(md) ||
      (stem && stem !== unnamedLabel ? stem : "") ||
      defaultTopic;
    const attendees = extractMeetingAttendeesFromMarkdown(md);
    const contactsList = latestWorkspace.current.root.contacts || [];
    const attendeeIds: string[] = [];
    for (const att of attendees) {
      const matched = matchContact(contactsList, att);
      if (matched && !attendeeIds.includes(matched.id)) {
        attendeeIds.push(matched.id);
      }
    }

    const finalMd = md.trim() ? md : buildDefaultMeetingMarkdown(topic, attendees);
    const nextTitle = withFileExtension(card.title || `${topic}.md`, "md");
    const nextBlob =
      !md.trim() || !card.blob
        ? new Blob([finalMd], { type: "text/markdown" })
        : card.blob.type !== "text/markdown"
          ? card.blob.slice(0, card.blob.size, "text/markdown")
          : card.blob;

    const nowDate = new Date();
    const date = formatIsoDate(nowDate);
    const time = formatClockTime(nowDate);
    const scheduleItemId = `sch-${uid()}`;
    const meeting: MeetingMeta = {
      scheduleItemId,
      topic,
      attendees,
      ...(attendeeIds.length ? { attendeeIds } : {}),
      date,
      time,
    };
    const scheduleDetails = formatMeetingScheduleDetails(attendees);
    const scheduleItem: ScheduleItem = {
      id: scheduleItemId,
      date,
      time,
      title: topic,
      ...(scheduleDetails ? { details: scheduleDetails } : {}),
      tone: "normal",
      reminder: { enabled: false, advanceValue: 1, advanceUnit: "day" },
      meetingCardId: cardId,
    };

    meetingMarkdownCacheRef.current.set(cardId, finalMd);
    workspace.updateRoot((r) => {
      const { board: targetBoard, path: resolvedPath } = locateBoard(
        r,
        curPath,
      );
      const targetCard = targetBoard.cards.find((c) => c.id === cardId);
      if (
        !targetCard ||
        !isMarkdownFile(targetCard) ||
        targetCard.meeting ||
        targetCard.locked ||
        targetCard.masked
      ) {
        return r;
      }
      const upgradeToLarge =
        (!targetCard.displayMode || targetCard.displayMode === "medium") &&
        !targetCard.previewWidth &&
        !targetCard.previewHeight;
      const nextBoard: Board = {
        ...targetBoard,
        cards: targetBoard.cards.map((c) =>
          c.id === cardId
            ? {
                ...c,
                ...(upgradeToLarge
                  ? {
                      displayMode: "large" as const,
                      width: MEETING_DEFAULT_WIDTH,
                      height: MEETING_DEFAULT_HEIGHT,
                    }
                  : {}),
                title: nextTitle,
                mime: "text/markdown",
                blob: nextBlob,
                editableFile: true,
                markdownMode: c.markdownMode || "wysiwyg",
                meeting,
              }
            : c,
        ),
      };
      const curSchedule = normalizeScheduleState(
        r.schedule || {
          version: 1,
          month: date.slice(0, 7),
          selectedDate: date,
          items: [],
        },
      );
      const withBoard = replaceBoard(r, resolvedPath, () => nextBoard);
      return {
        ...withBoard,
        schedule: {
          ...curSchedule,
          items: [...curSchedule.items, scheduleItem],
        },
      };
    });

    if (editSession.current?.id === cardId) {
      editSession.current.converted = true;
      editSession.current.changed = true;
      editSession.current.hasContent = true;
    }
    notify(tr("已转为会议纪要"));
  };

  const convertMeetingToMarkdown = (cardId: string) => {
    if (editSession.current?.id === cardId) {
      flushActiveEditor.current?.();
    }
    const curPath = [...path];
    meetingMarkdownCacheRef.current.delete(cardId);
    let didConvert = false;

    workspace.updateRoot(
      (r) => {
        const { board: targetBoard, path: resolvedPath } = locateBoard(
          r,
          curPath,
        );
        const targetCard = targetBoard.cards.find((c) => c.id === cardId);
        if (
          !targetCard ||
          targetCard.kind !== "file" ||
          !targetCard.meeting ||
          targetCard.locked ||
          targetCard.masked
        ) {
          return r;
        }
        didConvert = true;
        const oldMeeting = targetCard.meeting;
        const nextBoard: Board = {
          ...targetBoard,
          cards: targetBoard.cards.map((c) => {
            if (c.id === cardId) {
              const { meeting: _removed, ...plainCard } = c;
              return plainCard;
            }
            if (c.meetingTodo?.meetingCardId === cardId) {
              const { meetingTodo: _detached, ...standalone } = c;
              return standalone;
            }
            return c;
          }),
        };
        let nextRoot = replaceBoard(r, resolvedPath, () => nextBoard);
        if (nextRoot.schedule?.items?.length) {
          const nextItems = nextRoot.schedule.items.filter(
            (it) =>
              !(
                (oldMeeting.scheduleItemId &&
                  it.id === oldMeeting.scheduleItemId) ||
                it.meetingCardId === cardId
              ),
          );
          if (nextItems.length !== nextRoot.schedule.items.length) {
            nextRoot = {
              ...nextRoot,
              schedule: { ...nextRoot.schedule, items: nextItems },
            };
          }
        }
        return nextRoot;
      },
      { preserveLayout: true },
    );

    if (!didConvert) return;
    if (editSession.current?.id === cardId) {
      editSession.current.converted = true;
      editSession.current.changed = true;
      editSession.current.hasContent = true;
    }
    notify(tr("已转为 Markdown 文档"));
  };

  const changeFile = (
    id: string,
    patch: FileEditorPatch,
    meta: { changed: boolean; hasContent: boolean },
  ) => {
    if (editSession.current?.id !== id) return;
    editSession.current.changed =
      meta.changed || !!editSession.current.converted;
    editSession.current.hasContent =
      meta.hasContent || !!editSession.current.converted;
    const { plainText, ...cardPatch } = patch;
    updateCards((cards) =>
      cards.map((card) => (card.id === id ? { ...card, ...cardPatch } : card)),
    );
    if (plainText !== undefined) {
      const targetCard = locateBoard(
        latestWorkspace.current.root,
        path,
      ).board.cards.find((c) => c.id === id);
      if (targetCard?.meeting) {
        syncAttachedTodosFromMarkdown(id, plainText);
      }
    }
  };
  const changeTodo = (id: string, tasks: Task[]) => {
    if (editSession.current?.id !== id) return;
    editSession.current.tasks = tasks;
    editSession.current.value = JSON.stringify(tasks);
    editSession.current.hasContent = tasks.some((task) => !!task.text.trim());
    updateCards((cards) =>
      cards.map((card) => (card.id === id ? { ...card, tasks } : card)),
    );
    void syncMeetingMarkdownFromTodo(id, tasks);
  };
  const clearCanvasUI = () => {
    latestFlowMode.current?.forceClose();
    latestGalleryMode.current?.forceClose();
    setConnectionPicker(undefined);
    cancelViewAnimation();
    if (editSession.current) finishEditing(editSession.current.id);
    setEditingFileActivation(undefined);
    setSettingsDialogTab(null);
    cancelGesture();
    setSelection([]);
    setSelectedGroup(undefined);
    setSelectedConnection(undefined);
    setMenu(null);
    setDetail(undefined);
    setGalleryPreview(undefined);
    setApplicationDraft(undefined);
    setLauncherSetup(undefined);

    setRenamingCard(undefined);
    setRenamingCurrentCanvas(false);

    setConfirmImport(null);
    setToastState(null);
    setRemarkDraft(undefined);
    setMatterDraft(undefined);
    setPaintingCardId(undefined);
    setTool("browse");
  };
  const navigateCanvas = (next: string[]) => {
    clearCanvasUI();
    writeCanvasPath(next, true);
    workspace.navigate(next);
  };
  useLayoutEffect(() => {
    if (ready) writeCanvasPath(path);
  }, [ready, JSON.stringify(path)]);
  useEffect(() => {
    if (!ready) return;
    const onPopState = () => {
      clearCanvasUI();
      const urlPath = readCanvasPath();
      const urlCardId = readCardTarget();
      const rootNow = latestWorkspace.current.root;
      const resolvedCardPath = urlCardId
        ? findCardPath(rootNow, urlCardId, urlPath)
        : undefined;
      if (urlCardId && !resolvedCardPath) clearCardTarget();
      const nextPath = resolvedCardPath ?? urlPath ?? [];
      workspace.navigate(nextPath);
      if (urlCardId && resolvedCardPath)
        setPendingCardJump({ path: resolvedCardPath, cardId: urlCardId });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  });
  useEffect(() => {
    setRenamingCurrentCanvas(false);
  }, [JSON.stringify(path)]);
  const addCanvas = (point = center()) => {
    const card = canvasCard(newBoard(), tr("子画布"), point);
    setBoard((b) => ({
      ...b,
      cards: [...b.cards, { ...card, group: containingGroup(card, b.groups) }],
    }));
    setSelection([card.id]);
    setSelectedGroup(undefined);
    setMenu(null);
  };
  const addGallery = (point = center()) => {
    const card = createGalleryCard([], point);
    setBoard((b) => ({
      ...b,
      cards: [...b.cards, { ...card, group: containingGroup(card, b.groups) }],
    }));
    setSelection([card.id]);
    setSelectedGroup(undefined);
    setMenu(null);
    setDetail(card.id);
  };
  const addGalleryFiles = async (cardId: string, files: File[]) => {
    const incoming = await galleryImagesFromFiles(files);
    if (!incoming.length) return;
    updateCards((cards) =>
      cards.map((card) =>
        card.id === cardId && card.kind === "gallery"
          ? { ...card, gallery: [...(card.gallery || []), ...incoming] }
          : card,
      ),
    );
  };
  const createFromMenu = (
    kind: Card["kind"] | "xlsx" | OfficeKind | "meeting",
  ) => {
    if (!menu || !ready || !surface.current) return;
    const rect = surface.current.getBoundingClientRect();
    const point = {
      x: (menu.x - rect.left - view.x) / view.z,
      y: (menu.y - rect.top - view.y) / view.z,
    };
    setMenu(null);
    if (kind === "xlsx" || kind === "docx" || kind === "pptx") {
      pendingUpload.current = point;
      if (officeInput.current) {
        officeInput.current.accept = "." + kind;
        officeInput.current.click();
      }
      return;
    }
    if (kind === "meeting") addMeetingMinutes(point);
    else if (kind === "todo") addTodo(point);
    else if (kind === "matter") {
      setMatterDraft({ path: [...path], x: point.x, y: point.y });
    } else if (kind === "file") {
      addFile(point, { keepEmpty: true });
    } else if (isToolKind(kind)) {
      const card: Card = {
        id: uid(),
        kind,
        createdAt: Date.now(),
        title: tr(TOOL_NAMES[kind]),
        text: "{}",
        color: colors[0],
        displayMode: "medium",
        width: kind === "calculator" ? 268 : 360,
        height:
          kind === "calculator"
            ? 380
            : kind === "weather"
              ? 370
              : 290,
        ...point,
      };
      setBoard((b) => ({
        ...b,
        cards: [
          ...b.cards,
          { ...card, group: containingGroup(card, b.groups) },
        ],
      }));
      setSelection([card.id]);
      setSelectedGroup(undefined);
    } else if (isApplicationKind(kind))
      setApplicationDraft({ kind, ...point, text: "" });
    else if (isDiagramKind(kind)) {
      const mind = kind === "mindmap" ? newMindMap() : undefined;
      const id = uid();
      const card: Card = {
        id,
        kind,
        createdAt: Date.now(),
        displayMode: mind ? "large" : "medium",
        title: mind ? tr("思维导图") : "",
        text: mind
          ? JSON.stringify(mind)
          : kind === "mermaid"
            ? DEFAULT_MERMAID
            : kind === "flowchart"
              ? JSON.stringify(newFlowchart(tr))
              : "",
        color: colors[0],
        ...point,
        ...(kind === "flowchart" ? { width: 460, height: 420 } : {}),
      };
      setBoard((b) => ({
        ...b,
        cards: [
          ...b.cards,
          {
            ...card,
            displayMode: card.displayMode || "medium",
            group: containingGroup(card, b.groups),
          },
        ],
      }));
      setSelection([id]);
      setSelectedGroup(undefined);
    } else if (kind === "canvas") addCanvas(point);
    else if (kind === "gallery") addGallery(point);
    else {
      pendingUpload.current = point;
      (kind === "image" ? imageInput : fileInput).current?.click();
    }
  };
  const renderToolMenuItem = (kind: ToolKind) => {
    const Icon = TOOL_ICONS[kind];
    return (
      <button
        role="menuitem"
        key={kind}
        disabled={!ready}
        onClick={() => createFromMenu(kind)}
      >
        <Icon size={14} />
        {tr(TOOL_NAMES[kind])}
      </button>
    );
  };
  const createParentCanvas = () => {
    if (!workspace.canCreateParent) return;
    clearCanvasUI();
    workspace.wrapParent();
  };
  const syncFlowchartCard = (cardId: string, text: string) => {
    setBoard(
      (b) => {
        const target = b.cards.find((c) => c.id === cardId);
        if (!target || target.text === text) return b;
        return {
          ...b,
          cards: b.cards.map((c) => (c.id === cardId ? { ...c, text } : c)),
        };
      },
      { preserveLayout: true },
    );
  };
  const isInlineEditableFile = (card: Card) =>
    card.kind === "file" &&
    isTextFile(card) &&
    !isXlsxFile(card) &&
    !officeKind(card) &&
    !isPdfFile(card);
  const openCard = (
    card: Card,
    task?: string,
    offset?: number,
    appendTask = false,
    activation?: MarkdownActivationPoint,
  ) => {
    if (card.locked) {
      setLockRequest({ id: card.id, path: [...path], mode: "unlock" });
      return;
    }
    if (card.masked) return;
    if (
      presentationHidden(board, card.group) &&
      (card.kind === "todo" || isInlineEditableFile(card))
    ) {
      editCard(card, false, task, offset, appendTask, false, activation);
      setDetail(card.id);
      return;
    }
    if (card.displayMode === "small")
      setBoard(
        (b) => ({
          ...b,
          cards: b.cards.map((c) =>
            c.id === card.id ? { ...c, displayMode: "medium" } : c,
          ),
        }),
        { preserveLayout: true },
      );
    if (isToolKind(card.kind)) return;
    if (card.kind === "matter") {
      openMatterEditor(card.id, [...path]);
      return;
    }
    if (isApplicationKind(card.kind))
      setApplicationDraft({
        kind: card.kind,
        id: card.id,
        x: card.x,
        y: card.y,
        text: card.text,
      });
    else if (card.kind === "canvas") navigateCanvas([...path, card.id]);
    else if (card.kind === "flowchart") {
      if (tool === "draw") setTool("browse");
      if (paintingCardId) setPaintingCardId(undefined);
      latestGalleryMode.current?.forceClose();
      setDetail(undefined);
      setMenu(null);
      setSelection([]);
      setSelectedGroup(undefined);
      setSelectedConnection(undefined);
      latestFlowMode.current?.enter(card);
      return;
    } else if (card.kind === "gallery") {
      if ((card.gallery?.length || 0) > 0) {
        setDetail(undefined);
        setGalleryPreview({ cardId: card.id, imageId: card.gallery![0].id });
      } else {
        setGalleryPreview(undefined);
        setDetail(card.id);
      }
      return;
    } else if (card.kind === "todo" || isInlineEditableFile(card))
      editCard(card, false, task, offset, appendTask, false, activation);
    else {
      setGalleryPreview(undefined);
      setDetail(card.id);
    }
  };
  const enterGalleryMode = (card: Card) => {
    if (card.kind !== "gallery" || card.masked || card.locked) return;
    if (tool === "draw") setTool("browse");
    if (paintingCardId) setPaintingCardId(undefined);
    latestFlowMode.current?.forceClose();
    setGalleryPreview(undefined);
    setDetail(undefined);
    setMenu(null);
    setSelection([]);
    setSelectedGroup(undefined);
    setSelectedConnection(undefined);
    latestGalleryMode.current?.enter(card);
  };
  const saveApplication = (text: string) => {
    if (!applicationDraft) return;
    const draft = applicationDraft;
    const title = draft.kind === "vscode" ? localPathName(text) : tr("命令执行");
    const context = document.createElement("canvas").getContext("2d");
    if (context) context.font = "500 14px system-ui";
    const width =
      draft.kind === "vscode"
        ? Math.min(
            760,
            Math.max(
              200,
              Math.ceil(
                context?.measureText(tr("使用 VS Code 打开 {0}", title))
                  .width || 300,
              ) + 66,
            ),
          )
        : 420;
    const height =
      draft.kind === "vscode"
        ? 44
        : Math.min(460, Math.max(180, 66 + text.split("\n").length * 22));
    const id = draft.id || uid();
    setBoard((b) =>
      draft.id
        ? {
            ...b,
            cards: b.cards.map((card) =>
              card.id === draft.id
                ? {
                    ...card,
                    text,
                    title,
                    ...(draft.kind === "vscode" ? { width, height } : {}),
                  }
                : card,
            ),
          }
        : {
            ...b,
            cards: [
              ...b.cards,
              {
                id,
                kind: draft.kind,
                createdAt: Date.now(),
                displayMode: "medium",
                title,
                text,
                x: draft.x,
                y: draft.y,
                color: "#ffffff",
                width,
                height,
                group: containingGroup(
                  { x: draft.x, y: draft.y, width, height },
                  b.groups,
                ),
              },
            ],
          },
    );
    setSelection([id]);
    setSelectedGroup(undefined);
    setApplicationDraft(undefined);
  };
  const runApplication = (card: Card) => {
    try {
      if (card.kind === "vscode") openApplicationUrl(vscodeUrl(card.text));
      else if (card.kind === "iterm2") {
        if (!launcherInstalled()) setLauncherSetup({ commands: card.text });
        else openApplicationUrl(itermUrl(card.text));
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "无法打开本地应用");
    }
  };
  const copyCommands = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify("命令已复制");
      return true;
    } catch {
      notify("无法复制命令，请允许剪贴板访问后重试");
      return false;
    }
  };
  const addTodo = (point?: { x: number; y: number }) => {
    editCard(
      {
        id: uid(),
        kind: "todo",
        width: 280,
        displayMode: "medium",
        title: "",
        text: "",
        color: colors[0],
        createdAt: Date.now(),
        tasks: [{ id: uid(), text: "", done: false }],
        ...(point || center()),
      },
      true,
    );
  };
  const scheduleRevealRef = useRef<ScheduleRevealOrigin | null>(null);
  const scheduleRevealElRef = useRef<Element | null>(null);
  const [scheduleClosing, setScheduleClosing] = useState(false);
  const openSchedulePage = (originEl?: Element | null) => {
    if (isScheduleHash(location.hash)) return;
    scheduleRevealElRef.current = originEl ?? null;
    setScheduleClosing(false);
    scheduleRevealRef.current = captureScheduleRevealOrigin(originEl);
    history.pushState(null, "", "#/schedule");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const closeSchedulePage = () => {
    if (!isScheduleHash(location.hash)) return;
    history.replaceState(null, "", location.pathname + location.search);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const resolveScheduleCloseOrigin = () => {
    const el = scheduleRevealElRef.current?.isConnected
      ? scheduleRevealElRef.current
      : document.querySelector(".schedule-entry-button");
    return captureScheduleRevealOrigin(el) ?? scheduleRevealRef.current;
  };
  useEffect(() => {
    if (!scheduleOpen) {
      scheduleRevealRef.current = null;
      scheduleRevealElRef.current = null;
      setScheduleClosing(false);
    }
  }, [scheduleOpen]);
  useEffect(
    () => () => {
      if (canvasTransitionTimer.current !== null) {
        window.clearTimeout(canvasTransitionTimer.current);
      }
    },
    [],
  );
  const triggerCanvasTransition = (direction: "in" | "out" | "switch") => {
    if (canvasTransitionTimer.current !== null) {
      window.clearTimeout(canvasTransitionTimer.current);
    }
    setCanvasTransition(direction);
    canvasTransitionTimer.current = window.setTimeout(() => {
      setCanvasTransition(null);
      canvasTransitionTimer.current = null;
    }, 460);
  };
  useEffect(() => {
    if (
      scheduleOpen ||
      viewMode === "tree" ||
      !ready ||
      !pendingCardJump ||
      JSON.stringify(path) !== JSON.stringify(pendingCardJump.path)
    )
      return;
    const request = pendingCardJump;
    setPendingCardJump(undefined);
    clearCardTarget();
    const card = board.cards.find((c) => c.id === request.cardId);
    if (!card) return;
    const r = cardRect(card),
      viewport = surface.current?.getBoundingClientRect();
    if (viewport) {
      const z = Math.max(
        0.2,
        Math.min(
          request.animate ? 1.15 : 1,
          (viewport.width - 120) / r.width,
          (viewport.height - 170) / r.height,
        ),
      );
      const targetView = {
        z,
        x: viewport.width / 2 - (r.x + r.width / 2) * z,
        y: viewport.height / 2 - (r.y + r.height / 2) * z,
      };
      if (request.animate) {
        const direction = request.transition ?? "switch";
        const fromScale =
          direction === "in" ? 0.82 : direction === "out" ? 1.14 : 0.9;
        const fromZ = Math.max(
          MIN_CANVAS_ZOOM,
          Math.min(MAX_CANVAS_ZOOM, z * fromScale),
        );
        const shiftX = direction === "switch" ? 36 : 0;
        const fromView = {
          z: fromZ,
          x: viewport.width / 2 - (r.x + r.width / 2) * fromZ + shiftX,
          y: viewport.height / 2 - (r.y + r.height / 2) * fromZ,
        };
        animateToView(targetView, {
          viewport,
          from: fromView,
          duration: 480,
        });
      } else {
        setView(targetView);
      }
    }
    setSelection([card.id]);
    setSelectedGroup(undefined);
    setSelectedConnection(undefined);
  }, [
    scheduleOpen,
    viewMode,
    ready,
    pendingCardJump,
    board,
    JSON.stringify(path),
  ]);
  const jumpFromSpotlight = (result: SpotlightResult) => {
    setSpotlightOpen(false);
    const sameCanvas =
      viewMode === "canvas" &&
      JSON.stringify(result.parentPath) === JSON.stringify(path);
    if (sameCanvas) {
      const card = board.cards.find((c) => c.id === result.cardId);
      if (!card) return;
      const r = cardRect(card);
      const viewport = surface.current?.getBoundingClientRect();
      if (viewport) {
        const z = Math.max(
          0.2,
          Math.min(
            1.15,
            (viewport.width - 120) / r.width,
            (viewport.height - 170) / r.height,
          ),
        );
        animateView(
          {
            z,
            x: viewport.width / 2 - (r.x + r.width / 2) * z,
            y: viewport.height / 2 - (r.y + r.height / 2) * z,
          },
          viewport,
          r,
        );
      }
      setSelection([card.id]);
      setSelectedGroup(undefined);
      setSelectedConnection(undefined);
      return;
    }
    const direction: "in" | "out" | "switch" =
      result.parentPath.length > path.length
        ? "in"
        : result.parentPath.length < path.length
          ? "out"
          : "switch";
    setViewMode("canvas");
    triggerCanvasTransition(direction);
    navigateCanvas(result.parentPath);
    setPendingCardJump({
      path: result.parentPath,
      cardId: result.cardId,
      animate: true,
      transition: direction,
    });
  };
  useEffect(() => {
    const onSpotlightShortcut = (e: KeyboardEvent) => {
      if (
        spotlightOpen &&
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !e.isComposing &&
        e.keyCode !== 229
      ) {
        e.preventDefault();
        e.stopPropagation();
        setSpotlightOpen(false);
        return;
      }
      if (
        !(e.metaKey || e.ctrlKey) ||
        e.altKey ||
        e.shiftKey ||
        e.key.toLowerCase() !== "k"
      )
        return;
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        !ready ||
        lockBusy ||
        scheduleOpen ||
        importBusy ||
        Boolean(latestFlowMode.current?.isActive) ||
        Boolean(latestGalleryMode.current?.isActive)
      )
        return;
      if (spotlightOpen) {
        e.preventDefault();
        e.stopPropagation();
        setSpotlightOpen(false);
        return;
      }
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (
        target?.isContentEditable ||
        target?.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
        )
      )
        return;
      if (
        document.querySelector(
          '[role="dialog"]:not(.settings-popover):not(.spotlight-dialog)',
        )
      )
        return;
      const openSettingsPopover = document.querySelector<HTMLElement>(
        ".settings-popover:popover-open",
      );
      openSettingsPopover?.hidePopover?.();
      setMenu(null);
      e.preventDefault();
      e.stopPropagation();
      setSpotlightOpen(true);
    };
    window.addEventListener("keydown", onSpotlightShortcut);
    return () => window.removeEventListener("keydown", onSpotlightShortcut);
  }, [ready, lockBusy, scheduleOpen, importBusy, spotlightOpen]);
  const switchViewMode = (next: "canvas" | "tree") => {
    if (next === "tree") {
      if (editSession.current) finishEditing(editSession.current.id);
      if (tool === "draw") setTool("browse");
      if (paintingCardId) setPaintingCardId(undefined);
      latestFlowMode.current?.forceClose();
      latestGalleryMode.current?.forceClose();
      setMenu(null);
      setDetail(undefined);
      setGalleryPreview(undefined);
      setRenamingCard(undefined);
    }
    setViewMode(next);
  };
  const changeViewMode = (next: "canvas" | "tree") => {
    switchViewMode(next);
    setPreferences({ defaultViewMode: next });
  };
  const openCanvasFromTree = (targetPath: string[]) => {
    navigateCanvas(targetPath);
    setViewMode("canvas");
  };
  const locateCardFromTree = (parentPath: string[], cardId: string) => {
    setViewMode("canvas");
    navigateCanvas(parentPath);
    setPendingCardJump({ path: parentPath, cardId });
  };
  const jumpToCardFromSchedule = (targetPath: string[], cardId: string) => {
    setViewMode("canvas");
    closeSchedulePage();
    navigateCanvas(targetPath);
    setPendingCardJump({ path: targetPath, cardId });
  };
  const unlockCardFromTree = (parentPath: string[], cardId: string) => {
    setLockRequest({ id: cardId, path: parentPath, mode: "unlock" });
  };
  const renameCardFromTree = (
    parentPath: string[],
    cardId: string,
    nextTitle: string,
  ) => {
    const trimmed = nextTitle.trim();
    if (!trimmed) return;
    workspace.updateRoot((r) =>
      replaceBoard(r, parentPath, (b) => ({
        ...b,
        cards: b.cards.map((c) =>
          c.id === cardId && !c.locked && !c.masked
            ? {
                ...c,
                title: trimmed,
                ...(c.kind === "file" ? { autoTitle: false } : {}),
                updatedAt: Date.now(),
              }
            : c,
        ),
      })),
    );
  };
  const deleteCardFromTree = (parentPath: string[], cardId: string) => {
    const deletedMeetingIds = new Set<string>();
    const deletedScheduleIds = new Set<string>();
    workspace.updateRoot((r) => {
      const targetBoard = locateBoard(r, parentPath).board;
      const targetCard = targetBoard.cards.find((c) => c.id === cardId);
      if (!targetCard) return r;
      if (targetCard.meeting) deletedMeetingIds.add(targetCard.id);
      if (targetCard.kind === "matter") deletedScheduleIds.add(targetCard.id);
      const updated = replaceBoard(r, parentPath, (b) => ({
        ...b,
        cards: b.cards
          .filter((c) => c.id !== cardId)
          .map((c) => {
            if (
              c.meetingTodo &&
              deletedMeetingIds.has(c.meetingTodo.meetingCardId)
            ) {
              const { meetingTodo: _detached, ...standalone } = c;
              return standalone;
            }
            return c;
          }),
        connections: b.connections?.filter(
          (conn) => conn.from.card !== cardId && conn.to.card !== cardId,
        ),
      }));
      if (
        (deletedMeetingIds.size > 0 || deletedScheduleIds.size > 0) &&
        updated.schedule?.items?.length
      ) {
        const nextItems = updated.schedule.items.filter(
          (it) =>
            !deletedScheduleIds.has(it.id) &&
            (!it.meetingCardId || !deletedMeetingIds.has(it.meetingCardId)),
        );
        if (nextItems.length !== updated.schedule.items.length) {
          return {
            ...updated,
            schedule: { ...updated.schedule, items: nextItems },
          };
        }
      }
      return updated;
    });
    if (JSON.stringify(parentPath) === JSON.stringify(path)) {
      setSelection((ids) => ids.filter((id) => id !== cardId));
    }
    if (matterDraft?.id === cardId) setMatterDraft(undefined);
  };
  const toggleTodoTaskFromTree = (
    parentPath: string[],
    cardId: string,
    taskId: string,
  ) => {
    workspace.updateRoot((r) =>
      replaceBoard(r, parentPath, (b) => ({
        ...b,
        cards: b.cards.map((c) =>
          c.id === cardId && c.kind === "todo" && !c.locked && !c.masked
            ? {
                ...c,
                tasks: (c.tasks || []).map((t) =>
                  t.id === taskId ? { ...t, done: !t.done } : t,
                ),
                updatedAt: Date.now(),
              }
            : c,
        ),
      })),
    );
  };
  const downloadCardFromTree = (card: Card) => {
    if (card.locked || card.masked || !card.blob) return;
    download(card.blob, card.title || tr("未命名文件"));
  };
  const flushSave = () => {
    void localSyncCoordinator
      .saveLocalBoardSafe(
        latestWorkspace.current.root,
        latestWorkspace.current.view,
        latestWorkspace.current.navigation,
      )
      .then((res) => {
        if (res.status === "conflict") setLocalConflict(res);
        else if (res.status === "merged") {
          restore(
            res.board,
            latestWorkspace.current.view,
            latestWorkspace.current.navigation,
          );
        }
      });
  };
  const openMatterEditor = (cardId: string, targetPath: string[]) => {
    const targetBoard = locateBoard(
      latestWorkspace.current.root,
      targetPath,
    ).board;
    const card = targetBoard.cards.find(
      (c) => c.id === cardId && c.kind === "matter" && !c.locked,
    );
    if (!card) return;
    const parsed = parseMatterState(card.text, scheduleNow);
    setMatterDraft({
      id: card.id,
      path: targetPath,
      x: card.x,
      y: card.y,
      initial: {
        id: card.id,
        date: parsed.date,
        endDate: parsed.endDate,
        time: parsed.time,
        title: parsed.title,
        details: parsed.details,
        tone: parsed.tone,
        repeat: parsed.repeat,
        repeatWeekdays: parsed.repeatWeekdays,
        repeatUntil: parsed.repeatUntil,
        checkable: parsed.checkable !== false,
        reminder: parsed.reminder,
      },
    });
  };
  const saveMatterDraft = async (payload: ScheduleItemSavePayload) => {
    if (!matterDraft) return;
    const targetPath = matterDraft.path;
    const targetId = matterDraft.id;
    const buildState = (prev?: MatterState): MatterState => {
      const next: MatterState = {
        version: 1,
        date: payload.date,
        time: payload.time,
        title: payload.title,
        tone: payload.tone,
        checkable: payload.checkable,
        reminder: payload.reminder,
      };
      if (payload.details && payload.details.trim()) {
        next.details = payload.details.trim();
      }
      if (payload.endDate && payload.endDate > payload.date) {
        next.endDate = payload.endDate;
      }
      if (payload.repeat && payload.repeat !== "none") {
        next.repeat = payload.repeat;
        if (payload.repeat === "weekly" && payload.repeatWeekdays?.length) {
          next.repeatWeekdays = payload.repeatWeekdays;
        }
        if (payload.repeatUntil && payload.repeatUntil >= payload.date) {
          next.repeatUntil = payload.repeatUntil;
        }
      }
      if (next.checkable) {
        let completedDates = prev?.completedDates
          ? [...prev.completedDates]
          : [];
        if (
          prev &&
          !isRecurringItem(prev) &&
          !isRecurringItem(next) &&
          prev.date !== next.date &&
          completedDates.includes(prev.date)
        ) {
          completedDates = [next.date];
        }
        completedDates = completedDates.filter((d) => occursOnDate(next, d));
        if (completedDates.length > 0) {
          next.completedDates = completedDates;
        }
      }
      if (
        prev &&
        prev.date === payload.date &&
        typeof prev.sortOrder === "number" &&
        Number.isFinite(prev.sortOrder)
      ) {
        next.sortOrder = prev.sortOrder;
      }
      return next;
    };
    if (targetId) {
      workspace.updateRoot((r) =>
        replaceBoard(r, targetPath, (b) => ({
          ...b,
          cards: b.cards.map((c) => {
            if (c.id !== targetId || c.kind !== "matter") return c;
            const prev = parseMatterState(c.text, scheduleNow);
            const next = buildState(prev);
            return {
              ...c,
              title: matterCardTitle(payload.title),
              text: JSON.stringify(next),
            };
          }),
        })),
      );
    } else {
      const id = uid();
      const next = buildState();
      const card: Card = {
        id,
        kind: "matter",
        createdAt: Date.now(),
        displayMode: "medium",
        title: matterCardTitle(payload.title),
        text: JSON.stringify(next),
        color: colors[0],
        x: matterDraft.x,
        y: matterDraft.y,
        width: 300,
        height: 184,
      };
      workspace.updateRoot((r) =>
        replaceBoard(r, targetPath, (b) => ({
          ...b,
          cards: [
            ...b.cards,
            { ...card, group: containingGroup(card, b.groups) },
          ],
        })),
      );
      if (JSON.stringify(targetPath) === JSON.stringify(path)) {
        setSelection([id]);
        setSelectedGroup(undefined);
        setSelectedConnection(undefined);
      }
    }
    setMatterDraft(undefined);
    const todayIso = formatIsoDate(scheduleNow);
    const entryStart = parseStartMinutes(payload.time);
    const hasUpcomingOccurrence =
      (payload.endDate || payload.date) >= todayIso ||
      (isRecurringItem(payload) &&
        (!payload.repeatUntil || payload.repeatUntil >= todayIso));
    const shouldRequestPermission =
      hasActiveReminderRules(payload.reminder) ||
      (notificationPermission === "default" &&
        hasUpcomingOccurrence &&
        entryStart !== undefined &&
        entryStart >= 0);
    if (shouldRequestPermission) {
      await requestSchedulePermission(false);
    }
  };
  const deleteMatter = (cardId: string, targetPath: string[]) => {
    workspace.updateRoot((r) =>
      replaceBoard(r, targetPath, (b) => ({
        ...b,
        cards: b.cards.filter(
          (c) => !(c.id === cardId && c.kind === "matter"),
        ),
      })),
    );
    if (JSON.stringify(targetPath) === JSON.stringify(path)) {
      setSelection((ids) => ids.filter((id) => id !== cardId));
    }
    if (matterDraft?.id === cardId) setMatterDraft(undefined);
  };
  const toggleMatterCompleted = (
    cardId: string,
    targetPath: string[],
    dateIso: string,
  ) => {
    workspace.updateRoot((r) =>
      replaceBoard(r, targetPath, (b) => ({
        ...b,
        cards: b.cards.map((c) => {
          if (c.id !== cardId || c.kind !== "matter" || c.locked) return c;
          const prev = parseMatterState(c.text, scheduleNow);
          const next = toggleMatterItemCompleted(prev, dateIso);
          return { ...c, text: JSON.stringify(next) };
        }),
      })),
    );
  };
  const moveMatter = (
    cardId: string,
    targetPath: string[],
    deltaDays: number,
  ) => {
    if (!deltaDays) return;
    workspace.updateRoot((r) =>
      replaceBoard(r, targetPath, (b) => ({
        ...b,
        cards: b.cards.map((c) => {
          if (c.id !== cardId || c.kind !== "matter" || c.locked) return c;
          const prev = parseMatterState(c.text, scheduleNow);
          const next = moveMatterStateByDays(prev, deltaDays);
          return { ...c, text: JSON.stringify(next) };
        }),
      })),
    );
  };
  const reorderMatters = (
    updates: Array<{ cardId: string; path: string[]; sortOrder: number }>,
  ) => {
    if (!updates.length) return;
    workspace.updateRoot((r) => {
      let nextRoot = r;
      for (const u of updates) {
        nextRoot = replaceBoard(nextRoot, u.path, (b) => ({
          ...b,
          cards: b.cards.map((c) => {
            if (c.id !== u.cardId || c.kind !== "matter" || c.locked) return c;
            const prev = parseMatterState(c.text, scheduleNow);
            return {
              ...c,
              text: JSON.stringify({ ...prev, sortOrder: u.sortOrder }),
            };
          }),
        }));
      }
      return nextRoot;
    });
  };
  const zoom = (delta: number | "reset") => {
    const r = surface.current!.getBoundingClientRect();
    setView((v) => {
      const z = delta === "reset" ? 1 : Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, Math.round((v.z + delta) * 100) / 100));
      return {
        z,
        x: r.width / 2 - ((r.width / 2 - v.x) * z) / v.z,
        y: r.height / 2 - ((r.height / 2 - v.y) * z) / v.z,
      };
    });
  };
  const flowMode = useFlowchartMode({
    board,
    surface,
    view,
    setView,
    animateToView,
    cancelViewAnimation,
    begin,
    end,
    zoom,
    onSyncCard: syncFlowchartCard,
    onNotify: (text, tone) => notify(text, tone),
  });
  latestFlowMode.current = flowMode;
  const galleryMode = useGalleryMode({
    board,
    surface,
    mainView: view,
    previewOpen: Boolean(galleryPreview),
    manageOpen: Boolean(
      detail &&
        board.cards.some((c) => c.id === detail && c.kind === "gallery"),
    ),
    onOpenPreview: (cardId, imageId) => {
      const target = board.cards.find((c) => c.id === cardId);
      const id = imageId || target?.gallery?.[0]?.id;
      if (!id) return;
      setGalleryPreview({ cardId, imageId: id });
    },
    onOpenManage: (cardId) => setDetail(cardId),
    onAddFiles: addGalleryFiles,
    onUpdateCard: (cardId, patch) =>
      updateCards((cards) =>
        cards.map((card) =>
          card.id === cardId ? { ...card, ...patch } : card,
        ),
      ),
    onDownloadAll: (card) => void downloadCard(card),
    onDownloadImage: (image) =>
      download(image.blob, image.title || "image.png"),
  });
  latestGalleryMode.current = galleryMode;
  const fit = (
    cards = board.cards,
    groups = board.groups,
    includeEmpty = false,
  ) => {
    const grouped = cards.filter((card) => card.group);
    const frames = groups
      .filter(
        (g) =>
          g.bounds &&
          (includeEmpty ||
            !grouped.length ||
            grouped.some((card) =>
              groupTreeIds(groups, g.id).has(card.group!),
            )),
      )
      .map(groupFrame);
    const rects = [
      ...cards.map(cardRect),
      ...frames,
      ...cards.flatMap((c) =>
        !c.masked ? remarkBounds(cardRect(c), c.remark) : [],
      ),
      ...groups.flatMap((g) =>
        !g.masked ? remarkBounds(groupFrame(g), g.remark) : [],
      ),
      ...cards.flatMap((c) => cardStrokeWorldBounds(c)),
      ...(cards === board.cards ? strokeBounds(board.strokes) : []),
    ];
    if (!rects.length) {
      setView({ x: 65, y: 55, z: 1 });
      return;
    }
    const r = surface.current!.getBoundingClientRect();
    const left = Math.min(...rects.map((c) => c.x)),
      top = Math.min(...rects.map((c) => c.y)),
      right = Math.max(...rects.map((c) => c.x + c.width)),
      bottom = Math.max(...rects.map((c) => c.y + c.height));
    const z = Math.min(
      1.2,
      Math.max(
        0.2,
        Math.min(
          (r.width - 120) / (right - left),
          (r.height - 150) / (bottom - top),
        ),
      ),
    );
    setView({
      z,
      x: (r.width - (right - left) * z) / 2 - left * z,
      y: (r.height - (bottom - top) * z) / 2 - top * z,
    });
  };
  const visible = board.cards.filter(
    (c) => !presentationHidden(board, c.group),
  );
  const visibleCardIds = new Set(visible.map((c) => c.id));
  const visibleConnections = (board.connections || []).filter(
    (c) =>
      c.id !== linkDraft?.reconnect?.id &&
      visibleCardIds.has(c.from.card) &&
      visibleCardIds.has(c.to.card),
  );
  const pointerDown = (e: React.PointerEvent, id?: string) => {
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    const modifierPan =
      e.button === 2 || (e.button === 0 && (e.ctrlKey || e.metaKey));
    if (
      (e.target as HTMLElement).closest("button,input,textarea,label") &&
      !modifierPan &&
      !(e.target as Element).closest(".canvas-enter")
    )
      return;
    suppressConnectionClick.current = false;
    if (e.button === 1 || modifierPan) e.preventDefault();
    const r = surface.current!.getBoundingClientRect();
    const explicitPan =
      tool === "hand" || space.current || e.button === 1 || modifierPan;
    const cardSelected = !!id && selection.includes(id);
    const blankMarquee =
      !explicitPan &&
      !id &&
      e.pointerType !== "touch" &&
      (e.shiftKey || tool === "select");
    const unselectedCardPan = !explicitPan && !!id && !cardSelected && !e.shiftKey;
    const blankPan = !explicitPan && !id && !blankMarquee;
    const pan = explicitPan || unselectedCardPan || blankPan;
    let ids = selection;
    let narrowSelectionOnUp: string | undefined;
    if (!explicitPan && id && cardSelected && e.shiftKey) {
      setSelectedGroup(undefined);
      setSelection(selection.filter((v) => v !== id));
      return;
    }
    if (!pan && !e.shiftKey) setSelectedConnections([]);
    if (!explicitPan && id && !cardSelected && e.shiftKey) {
      setSelectedGroup(undefined);
      ids = [...selection, id];
      setSelection(ids);
    } else if (!explicitPan && id && cardSelected && !e.shiftKey) {
      setSelectedGroup(undefined);
      narrowSelectionOnUp = selection.length > 1 ? id : undefined;
    } else if (blankMarquee && !e.shiftKey) {
      setSelection([]);
      setSelectedGroup(undefined);
    }
    const x = (e.clientX - r.left - view.x) / view.z,
      y = (e.clientY - r.top - view.y) / view.z;
    const target = e.target as Element,
      anchorTarget = target.closest<HTMLElement>("[data-port-anchor]"),
      cardTarget = target.closest("[data-card-id],[data-context-card-id]"),
      groupTarget = target.closest("[data-group-id]"),
      connectionTarget = target.closest("[data-connection-id]"),
      link =
        e.button === 0 && (e.ctrlKey || e.metaKey)
          ? target.closest<HTMLAnchorElement>("a.note-link")?.href
          : undefined;
    gesture.current = {
      kind: pan ? "pan" : id ? "move" : "select",
      button: e.button,
      link,
      selectCardOnUp: unselectedCardPan ? id : undefined,
      clearSelectionOnUp: blankPan && e.button === 0 && !connectionTarget,
      narrowSelectionOnUp,
      toggleCard:
        e.button === 0 &&
        (e.ctrlKey || e.metaKey) &&
        !link &&
        tool !== "hand" &&
        !space.current &&
        (!target.closest("button,input,textarea,label,.resize-handle") ||
          target.closest(".canvas-enter"))
          ? cardTarget?.getAttribute("data-card-id") || undefined
          : undefined,
      toggleConnection:
        e.button === 0 &&
        (e.ctrlKey || e.metaKey) &&
        !link &&
        tool !== "hand" &&
        !space.current &&
        !cardTarget &&
        !target.closest("input,textarea,.connection-endpoint")
          ? connectionTarget?.getAttribute("data-connection-id") || undefined
          : undefined,
      context: cardTarget
        ? {
            id: (cardTarget.getAttribute("data-card-id") ||
              cardTarget.getAttribute("data-context-card-id"))!,
            kind: "card",
            ...(anchorTarget?.dataset.portAnchor
              ? { anchorId: anchorTarget.dataset.portAnchor }
              : {}),
          }
        : groupTarget
          ? { id: groupTarget.getAttribute("data-group-id")!, kind: "group" }
          : connectionTarget
            ? {
                id: connectionTarget.getAttribute("data-connection-id")!,
                kind: "connection",
              }
            : e.button === 2
              ? { id: "", kind: "canvas" }
              : undefined,
      x: e.clientX,
      y: e.clientY,
      pointerId: e.pointerId,
      view,
      cards: board.cards,
      ids: pan ? [] : id ? ids : e.shiftKey ? selection : [],
      connectionIds:
        pan || id ? [] : e.shiftKey ? [...selectedConnectionIds] : [],
      startX: x,
      startY: y,
      moved: false,
    };
    setDragCursor(pan || !!id);
    if (!pan && id) begin();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };
  const resizeCard = (e: React.PointerEvent, c: Card, edge: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    begin();
    gesture.current = {
      kind: "resize",
      pointerId: e.pointerId,
      cardId: c.id,
      bounds: cardRect(c),
      edge,
      x: e.clientX,
      y: e.clientY,
      view,
      cards: board.cards,
      ids: [c.id],
      startX: 0,
      startY: 0,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };
  const nearbyPort = (
    x: number,
    y: number,
    from: Endpoint,
  ): MagneticTarget | undefined => {
    let nearest: MagneticTarget | undefined,
      distance = Infinity;
    const bounds = surface.current!.getBoundingClientRect();
    surface.current
      ?.querySelectorAll<HTMLElement>("[data-port-card]")
      .forEach((port) => {
        if (
          port.dataset.portCard === from.card ||
          getComputedStyle(port).visibility === "hidden"
        )
          return;
        const endpoint: Endpoint = {
          card: port.dataset.portCard!,
          side: port.dataset.portSide as Side,
          task: port.dataset.portTask || undefined,
          anchor: port.dataset.portAnchor || undefined,
        };
        // Measure the fixed anchor, never the magnetically displaced button.
        const anchor = endpointPoint(endpoint, board.cards, taskOffsets);
        const px = bounds.left + view.x + anchor.x * view.z;
        const py = bounds.top + view.y + anchor.y * view.z;
        const dx = x - px,
          dy = y - py;
        const d = Math.hypot(dx, dy);
        const previous = linkDraft?.to;
        const retained = !!previous && sameEndpoint(previous, endpoint);
        const radius = retained ? 72 : 56;
        const hit = document.elementFromPoint(px, py);
        if (
          d < radius &&
          d < distance &&
          hit?.closest<HTMLElement>("[data-card-id]")?.dataset.cardId ===
            endpoint.card
        ) {
          distance = d;
          const strength = Math.max(0, 1 - d / 72);
          const pull =
            (Math.min(12, d * 0.3) * strength) / Math.max(1, d) / view.z;
          nearest = {
            ...endpoint,
            pullX: dx * pull,
            pullY: dy * pull,
            strength,
          };
        }
      });
    return nearest;
  };
  const startConnection = (
    e: React.PointerEvent,
    from: Endpoint,
    reconnect?: Reconnect,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedConnection(reconnect?.id);
    setSelection([]);
    setSelectedGroup(undefined);
    const bounds = surface.current!.getBoundingClientRect();
    setLinkDraft({
      reconnect,
      from,
      point: reconnect
        ? {
            x: (e.clientX - bounds.left - view.x) / view.z,
            y: (e.clientY - bounds.top - view.y) / view.z,
          }
        : endpointPoint(from, board.cards, taskOffsets),
    });
    gesture.current = {
      kind: "link",
      reconnect,
      from,
      x: e.clientX,
      y: e.clientY,
      view,
      cards: board.cards,
      ids: [],
      startX: 0,
      startY: 0,
      moved: false,
    };
    surface.current!.setPointerCapture(e.pointerId);
  };
  const startToolbarDrag = (e: React.PointerEvent, kind: Card["kind"]) => {
    if (e.button !== 0 || !ready) return;
    suppressToolbarClick.current = false;
    setDragCursor(true);
    gesture.current = {
      kind: "create",
      createKind: kind,
      x: e.clientX,
      y: e.clientY,
      view,
      cards: board.cards,
      ids: [],
      startX: 0,
      startY: 0,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const toolbarClick = (action: () => void) => {
    if (!suppressToolbarClick.current) action();
    suppressToolbarClick.current = false;
  };
  const updateMarquee = (clientX: number, clientY: number) => {
    const g = gesture.current;
    if (g?.kind !== "select" || !surface.current) return;
    const bounds = surface.current.getBoundingClientRect();
    const endX = (clientX - bounds.left - view.x) / view.z;
    const endY = (clientY - bounds.top - view.y) / view.z;
    const x = Math.min(g.startX, endX),
      y = Math.min(g.startY, endY),
      w = Math.abs(endX - g.startX),
      h = Math.abs(endY - g.startY);
    setMarquee({ x, y, w, h });
    const hitCards = visible
      .filter(
        (c) =>
          c.x < x + w &&
          c.x + cardRect(c).width > x &&
          c.y < y + h &&
          c.y + cardRect(c).height > y,
      )
      .map((c) => c.id);
    const nextCards = [...new Set([...g.ids, ...hitCards])];
    setSelection(nextCards);
    if (nextCards.length === 0) {
      const rect = { x, y, width: w, height: h };
      const hitConnections = visibleConnections
        .filter((c) =>
          connectionIntersectsRect(c, board.cards, rect, taskOffsets),
        )
        .map((c) => c.id);
      setSelectedConnections([
        ...new Set([...(g.connectionIds ?? []), ...hitConnections]),
      ]);
    } else {
      setSelectedConnections(g.connectionIds ?? []);
    }
  };
  useLayoutEffect(() => {
    const g = gesture.current;
    if (g?.kind === "select") {
      const { x, y } = pointer.current ?? g;
      updateMarquee(x, y);
    }
  }, [view]);
  const pointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || (g.pointerId !== undefined && g.pointerId !== e.pointerId))
      return;
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y;
    if (
      e.pointerType === "touch" &&
      !g.moved &&
      (g.kind === "move" || g.kind === "pan") &&
      Math.hypot(dx, dy) <= 8
    )
      return;
    if (Math.abs(dx) + Math.abs(dy) > 4) g.moved = true;
    if (g.kind === "link" && g.from) {
      const r = surface.current!.getBoundingClientRect();
      const to = nearbyPort(e.clientX, e.clientY, g.from);
      setLinkDraft({
        from: g.from,
        reconnect: g.reconnect,
        to,
        point: to
          ? (() => {
              const p = endpointPoint(to, board.cards, taskOffsets);
              return { x: p.x + to.pullX, y: p.y + to.pullY };
            })()
          : {
              x: (e.clientX - r.left - view.x) / view.z,
              y: (e.clientY - r.top - view.y) / view.z,
            },
      });
      return;
    }
    if (g.kind === "create" && g.moved) {
      suppressToolbarClick.current = true;
      setCreatePreview({ kind: g.createKind!, x: e.clientX, y: e.clientY });
    }
    if (
      g.kind === "pan" &&
      ((g.button !== 2 &&
        !g.toggleCard &&
        !g.toggleConnection &&
        !g.selectCardOnUp &&
        !g.clearSelectionOnUp) ||
        g.moved)
    )
      setView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy });
    if (g.kind === "resize" && g.moved && g.cardId && g.bounds) {
      const original = g.cards.find((c) => c.id === g.cardId)!;
      const b = g.bounds,
        edge = g.edge!;
      const proportional =
        original.kind === "image" ||
        pdfGeometry(original) ||
        !!original.contentAspectRatio ||
        e.shiftKey;
      const rect = resizeRect(
        b,
        edge,
        dx / g.view.z,
        dy / g.view.z,
        proportional,
        64,
        32,
        8000,
      );
      const next: Card = {
        ...original,
        ...(original.kind === "canvas"
          ? { width: rect.width, height: rect.height }
          : {
              displayMode: "custom" as const,
              customSize: {
                width: rect.width,
                height: rect.height,
                base:
                  original.displayMode === "large" ||
                  (original.displayMode === "custom" &&
                    original.customSize?.base === "large")
                    ? ("large" as const)
                    : undefined,
              },
              previewWidth: undefined,
              previewHeight: undefined,
            }),
        x: rect.x,
        y: rect.y,
      };
      setBoard((b) => {
        const cards = b.cards.map((c) => (c.id === next.id ? next : c));
        return { ...b, cards };
      });
    }
    if (g.kind === "move" && g.moved) {
      const movedSet = new Set(g.ids);
      for (const orig of g.cards) {
        if (orig.meetingTodo && movedSet.has(orig.meetingTodo.meetingCardId)) {
          movedSet.add(orig.id);
        }
      }
      const movedAllIds = [...movedSet];
      setDropTarget(canvasUnderPointer(e.clientX, e.clientY, movedAllIds));
      setBoard((b) => {
        const proposed: Board = {
          ...b,
          cards: b.cards.map((c) => {
            const original = g.cards.find((a) => a.id === c.id);
            return movedSet.has(c.id) && original
              ? {
                  ...c,
                  x: original.x + dx / g.view.z,
                  y: original.y + dy / g.view.z,
                }
              : c;
          }),
        };
        return proposed;
      });
    }
    if (g.kind === "select") updateMarquee(e.clientX, e.clientY);
  };
  const pointerUp = (e: React.PointerEvent) => {
    setDragCursor(false);
    const g = gesture.current;
    if (g?.pointerId !== undefined && g.pointerId !== e.pointerId) return;
    lastPointerMoved.current = !!g?.moved;
    gesture.current = null;
    setDropTarget(undefined);
    setMarquee(null);
    setCreatePreview(null);
    if (
      g?.link &&
      !g.moved &&
      e.type !== "pointercancel" &&
      Math.abs(e.clientX - g.x) + Math.abs(e.clientY - g.y) <= 4
    ) {
      openLink(g.link);
    }
    if (
      g?.toggleCard &&
      !g.moved &&
      e.type !== "pointercancel" &&
      Math.abs(e.clientX - g.x) + Math.abs(e.clientY - g.y) <= 4
    ) {
      const id = g.toggleCard;
      setSelectedGroup(undefined);
      setSelectedConnection(undefined);
      setSelection((ids) =>
        ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id],
      );
    }
    if (
      g?.selectCardOnUp &&
      !g.moved &&
      e.type !== "pointercancel"
    ) {
      setSelectedGroup(undefined);
      setSelectedConnection(undefined);
      setSelection([g.selectCardOnUp]);
      cardActivatedAtRef.current = {
        id: g.selectCardOnUp,
        time: performance.now(),
      };
    }
    if (
      g?.clearSelectionOnUp &&
      !g.moved &&
      e.type !== "pointercancel"
    ) {
      setSelection([]);
      setSelectedGroup(undefined);
      setSelectedConnection(undefined);
    }
    if (
      g?.kind === "move" &&
      !g.moved &&
      g.narrowSelectionOnUp &&
      e.type !== "pointercancel"
    ) {
      setSelection([g.narrowSelectionOnUp]);
      cardActivatedAtRef.current = {
        id: g.narrowSelectionOnUp,
        time: performance.now(),
      };
    }
    if (g?.toggleConnection) {
      suppressConnectionClick.current = true;
      if (
        !g.moved &&
        e.type !== "pointercancel" &&
        Math.abs(e.clientX - g.x) + Math.abs(e.clientY - g.y) <= 4
      ) {
        selectConnection(g.toggleConnection, true);
      }
    }
    if (g?.kind === "link" && g.from) {
      setLinkDraft(null);
      if (e.type !== "pointercancel" && (!g.reconnect || g.moved)) {
        const hit = document.elementFromPoint(e.clientX, e.clientY),
          port = hit?.closest<HTMLElement>("[data-port-card]"),
          cardNode = hit?.closest<HTMLElement>("[data-card-id]");
        let to: Endpoint | undefined = nearbyPort(e.clientX, e.clientY, g.from);
        if (!to && port)
          to = {
            card: port.dataset.portCard!,
            side: port.dataset.portSide as Side,
            task: port.dataset.portTask || undefined,
            anchor: port.dataset.portAnchor || undefined,
          };
        else if (!to && cardNode) {
          const target = board.cards.find(
            (c) => c.id === cardNode.dataset.cardId,
          )!;
          const r = cardNode.getBoundingClientRect(),
            distances: [Side, number][] = [
              ["w", Math.abs(e.clientX - r.left)],
              ["e", Math.abs(e.clientX - r.right)],
              ["n", Math.abs(e.clientY - r.top)],
              ["s", Math.abs(e.clientY - r.bottom)],
            ];
          to = {
            card: target.id,
            side: distances.sort((a, b) => a[1] - b[1])[0][0],
          };
        }
        if (to && to.card !== g.from.card) {
          const from = g.from,
            target = {
              card: to.card,
              side: to.side,
              ...(to.task ? { task: to.task } : {}),
              ...(to.anchor ? { anchor: to.anchor } : {}),
            };
          setBoard((b) => connectEndpoints(b, from, target, g.reconnect));
        }
      }
      return;
    }
    if (
      g?.kind === "pan" &&
      g.button === 2 &&
      !g.moved &&
      e.type !== "pointercancel" &&
      g.context
    ) {
      if (g.context.kind === "connection") {
        if (!selectedConnectionIds.has(g.context.id)) {
          selectConnection(g.context.id);
        }
      } else setSelectedConnection(undefined);
      if (g.context.kind === "group") {
        setSelectedGroup(g.context.id);
        setSelection([]);
      } else if (g.context.kind === "card") {
        setSelectedGroup(undefined);
        if (!selection.includes(g.context.id)) setSelection([g.context.id]);
      }
      setMenu({ ...g.context, x: e.clientX, y: e.clientY });
    }
    if (g?.kind === "create" && g.moved && e.type !== "pointercancel") {
      const r = surface.current!.getBoundingClientRect();
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      if (
        e.clientX >= r.left &&
        e.clientX <= r.right &&
        e.clientY >= r.top &&
        e.clientY <= r.bottom &&
        !hit?.closest(
          '.toolbar,.floating-top,.pin-bar,.pin-dock,.zoom-controls,.help-button,.canvas-overview,[role="dialog"]',
        )
      ) {
        const point = {
          x: (e.clientX - r.left - view.x) / view.z - 120,
          y: (e.clientY - r.top - view.y) / view.z - 125,
        };
        if (g.createKind === "canvas") addCanvas(point);
        else if (g.createKind === "todo") addTodo(point);
        else if (g.createKind === "gallery") addGallery(point);
        else {
          pendingUpload.current = point;
          (g.createKind === "image" ? imageInput : fileInput).current?.click();
        }
      }
    }
    if (g?.moved && g.kind === "move" && e.type !== "pointercancel") {
      const target = canvasUnderPointer(e.clientX, e.clientY, g.ids);
      if (target) {
        setBoard((b) => moveIntoCanvas(b, g.ids, target));
        setSelection([target]);
      } else {
        const movedSet = new Set(g.ids);
        const hasStandaloneAttached = g.cards.some(
          (c) =>
            movedSet.has(c.id) &&
            c.meetingTodo &&
            !movedSet.has(c.meetingTodo.meetingCardId),
        );
        if (hasStandaloneAttached) {
          setBoard((b) => {
            const byId = new Map(b.cards.map((c) => [c.id, c]));
            return {
              ...b,
              cards: b.cards.map((c) => {
                if (
                  !movedSet.has(c.id) ||
                  !c.meetingTodo ||
                  movedSet.has(c.meetingTodo.meetingCardId)
                ) {
                  return c;
                }
                const parent = byId.get(c.meetingTodo.meetingCardId);
                if (!parent) return c;
                return {
                  ...c,
                  meetingTodo: {
                    ...c.meetingTodo,
                    offsetX: Math.round(c.x - parent.x),
                    offsetY: Math.round(c.y - parent.y),
                  },
                };
              }),
            };
          });
        }
      }
    }
    if (g && g.kind !== "create") end();
  };
  const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const downloadCard = async (card: Card) => {
    if (card.lock || card.inheritedLock) {
      download(
        new Blob(
          [await exportBoard({ version: 1, cards: [card], groups: [] })],
          { type: "application/json" },
        ),
        "encrypted-component.canvas.json",
      );
      return;
    }
    if (card.kind === "canvas" && card.canvas) {
      download(
        new Blob([await exportBoard(card.canvas)], {
          type: "application/json",
        }),
        `${card.title || tr("子画布")}.canvas.json`,
      );
      return;
    }
    if (card.kind === "gallery") {
      const archive = await galleryDownload(card);
      if (!archive) return;
      download(archive.blob, archive.name);
      return;
    }
    const file = await exportCardFile(card);
    download(file.blob, file.name);
  };
  const changeBackground = (color: string) => {
    if (!menu) return;
    const target = menu;
    const ids = new Set(
      selection.includes(target.id) ? selection : [target.id],
    );
    setBoard((b) =>
      target.kind === "group"
        ? {
            ...b,
            groups: b.groups.map((group) =>
              group.id === target.id ? { ...group, color } : group,
            ),
          }
        : {
            ...b,
            cards: b.cards.map((card) =>
              ids.has(card.id) ? { ...card, color } : card,
            ),
          },
    );
  };
  const copySelected = async (
    cardIds?: string[],
    options?: { cut?: boolean; groupId?: string },
  ) => {
    if (clipboardBusy.current) return;
    const group = options?.groupId || (cardIds ? undefined : selectedGroup);
    const cutting = !!options?.cut;
    const destination = activeCanvasKey.current;
    let fragment = selectedFragment(board, cardIds || selection, group);
    const protectedCopy = hasProtected(fragment);
    if (!fragment.cards.length && !fragment.groups.length) return;
    const token = uid();
    clipboardBusy.current = true;
    notify(cutting ? "正在剪切…" : "正在复制…");
    internalCopy.current = {
      token,
      fragment: protectedCopy ? { cards: [], groups: [] } : fragment,
      offset: cutting ? 0 : 30,
    };
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
        throw Error("当前浏览器不支持系统剪贴板");
      // Start the platform write inside the user gesture, including on Safari.
      // A protected selection puts only an opaque marker on the system clipboard.
      let protectedWrite: Promise<void> | undefined;
      if (protectedCopy) {
        protectedWrite = navigator.clipboard.write(
          canvasClipboard(undefined, token, tr("已锁定组件")),
        );
        void protectedWrite.catch(() => {});
        fragment = await sealBoard(fragment);
      }
      let copy;
      let unsupported: Card[] = [];
      try {
        if (!group && !protectedCopy) copy = clipboardCopy(fragment.cards);
      } catch (error) {
        if (error instanceof FileClipboardUnsupported)
          unsupported = error.files;
        else if (!cutting && fragment.cards.length <= 1) throw error;
      }
      const text = fragment.cards
        .map(
          (c) =>
            c.text || c.title || (c.tasks || []).map((t) => t.text).join("\n"),
        )
        .join("\n\n");
      await (protectedWrite ||
        navigator.clipboard.write(canvasClipboard(copy, token, text)));
      internalCopy.current = { token, fragment, offset: cutting ? 0 : 30 };
      if (cutting) {
        await saveCanvasClipboard({ token, fragment, offset: 0 });
        if (
          activeCanvasKey.current !== destination ||
          latestBoard.current !== board
        ) {
          notify("已复制；原画布发生变化，未删除原内容");
          return;
        }
        deleteItems(
          fragment.cards.map((c) => c.id),
          group,
        );
        notify(group ? "已剪切分组" : "已剪切");
        return;
      }
      if (unsupported.length) {
        notify("已复制，可在画布中粘贴；系统文件请下载原文件");
        setCopyFiles(unsupported);
      } else {
        const files = fragment.cards.filter((c) => c.kind === "file" && c.blob);
        notify(
          group
            ? "已复制分组"
            : copy?.message
              ? files.length
                ? tr("{0}；保存文件请下载原文件", tr(copy.message))
                : copy.message
              : "已复制",
        );
        if (files.length) setCopyFiles(files);
      }
    } catch (error) {
      if (internalCopy.current?.token === token) internalCopy.current = null;
      if (
        error instanceof DOMException &&
        (error.name === "NotAllowedError" || error.name === "SecurityError")
      )
        notify(
          cutting
            ? "剪切失败，原内容已保留，请允许剪贴板访问后重试"
            : "复制失败，请允许此网站访问剪贴板后重试",
        );
      else {
        const files = fragment.cards.filter((c) => c.kind === "file" && c.blob);
        notify(
          files.length
            ? "无法复制文件正文（编码或格式不支持），请下载原文件"
            : error instanceof Error
              ? tr(
                  cutting ? "剪切失败，原内容已保留：{0}" : "复制失败：{0}",
                  tr(error.message),
                )
              : "复制失败，请重试",
        );
        if (files.length) setCopyFiles(files);
      }
    } finally {
      clipboardBusy.current = false;
    }
  };
  const exportAll = async () => {
    if (archiveBusy) return;
    setArchiveBusy(true);
    try {
      const snapshot = latestWorkspace.current;
      download(
        new Blob(
          [
            await exportWorkspace({
              board: snapshot.root,
              view: snapshot.view,
              navigation: snapshot.navigation,
            }),
          ],
          { type: "application/json" },
        ),
        `yua-canvas-${new Date().toISOString().slice(0, 10)}.json`,
      );
      notify("工作区已导出，包含全部画布和附件");
    } catch {
      notify("导出失败，请重试");
    } finally {
      setArchiveBusy(false);
    }
  };
  const exportChoice = async (
    format: ExportFormat,
    scope: "workspace" | "canvas" | string[] = "workspace",
  ) => {
    if (archiveBusy) return;
    setMenu(null);
    if (format === "canvas" && scope === "workspace") {
      await exportAll();
      return;
    }
    setArchiveBusy(true);
    try {
      if (format === "file") {
        if (!Array.isArray(scope) || scope.length !== 1) return;
        const card = board.cards.find((card) => card.id === scope[0]);
        if (card) await downloadCard(card);
        return;
      }
      if (format === "drawio") {
        if (!Array.isArray(scope) || scope.length !== 1) return;
        const card = board.cards.find((card) => card.id === scope[0]);
        if (card?.kind !== "flowchart") return;
        const xml = exportFlowchartDrawio(
          parseFlowchart(card.text),
          card.title || tr("流程图"),
        );
        download(
          new Blob([xml], { type: "application/xml;charset=utf-8" }),
          drawioDownloadName(card.title, tr("流程图")),
        );
        return;
      }
      const snapshot: Board = Array.isArray(scope)
        ? { version: 1, ...archiveSelection(board, scope) }
        : board;
      const singleFlowchart =
        Array.isArray(scope) && scope.length === 1
          ? board.cards.find(
              (card) => card.id === scope[0] && card.kind === "flowchart",
            )
          : undefined;
      const name = singleFlowchart
        ? flowchartExportBaseName(singleFlowchart.title, tr("流程图"))
        : `yua-canvas-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      if (format === "canvas") {
        download(
          new Blob([await exportBoard(snapshot)], { type: "application/json" }),
          `${name}.json`,
        );
      } else if (format === "pdf") {
        const { exportPdf } = await import("./exportPdf");
        download(await exportPdf(snapshot), `${name}.pdf`);
      } else if (format === "html") {
        const { exportHtml } = await import("./exportHtml");
        download(await exportHtml(snapshot), `${name}.html`);
      } else {
        const { exportPng } = await import("./exportPng");
        download(await exportPng(snapshot), `${name}.png`);
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "导出失败，请重试");
    } finally {
      setArchiveBusy(false);
    }
  };
  const importFile = async (file?: File) => {
    if (!file || importBusy) return;
    const seq = ++importSeq.current;
    try {
      const destination = board.id || "";
      if (isDrawioFileName(file.name) && file.size > 5_000_000) {
        throw new Error("draw.io 文件过大");
      }
      const text = await file.text();
      if (isDrawioFileName(file.name) || isDrawioContent(text)) {
        parseDrawioFlowchart(text);
        if (importSeq.current === seq && activeCanvasKey.current === destination)
          await addFiles([file]);
        return;
      }
      const imported = await readCanvasImport(text);
      if (importSeq.current === seq && activeCanvasKey.current === destination)
        setConfirmImport(imported);
    } catch (e) {
      if (importSeq.current === seq)
        notify(e instanceof Error ? e.message : "导入失败");
    }
  };
  // Keyboard commands must see the ready canvas before the saved state paints.
  useLayoutEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (
        scheduleOpen ||
        viewMode === "tree" ||
        spotlightOpen ||
        importBusy ||
        flowMode.isActive ||
        galleryMode.isActive ||
        document.querySelector(".settings-popover:popover-open")
      )
        return;
      setLinkModifier(e.metaKey || e.ctrlKey);
      const key = e.key.toLowerCase(),
        mod = e.ctrlKey || e.metaKey;
      if (key === "escape") {
        if (menu) {
          setMenu(null);
          const target =
            menu.kind === "card"
              ? surface.current?.querySelector<HTMLElement>(
                  `[data-card-id="${CSS.escape(menu.id)}"]`,
                )
              : menu.kind === "connection"
                ? connectionHit(menu.id)
                : surface.current;
          target?.focus({ preventScroll: true });
          return;
        }
        if (galleryPreview) {
          setGalleryPreview(undefined);
          return;
        }
        if (tool === "draw" || tool === "select" || tool === "hand") setTool("browse");
        if (editSession.current)
          finishEditing(editSession.current.id, true);
        cancelViewAnimation();
        cancelGesture();
        if (gesture.current?.kind === "link") gesture.current = null;
        setLinkDraft(null);
        setSelectedConnection(undefined);
        if (gesture.current?.kind === "create") {
          gesture.current = null;
          setDropTarget(undefined);
          suppressToolbarClick.current = true;
          setCreatePreview(null);
        }
        setSelectedGroup(undefined);
        setMenu(null);

        setRenamingCard(undefined);

        setRemarkDraft(undefined);
        setDetail(undefined);
        if (launcherSetup) {
          setLauncherSetup(undefined);
          return;
        }
        setApplicationDraft(undefined);
        setConfirmImport(null);
        setSelection([]);
        (document.activeElement as HTMLElement)?.blur();
        return;
      }
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (
        target?.isContentEditable ||
        target?.closest("input,textarea,select")
      ) {
        if (mod && key === "enter") {
          const form = target.closest("form");
          if (form) {
            e.preventDefault();
            form.requestSubmit();
          }
        }
        return;
      }
      // The native popover is checked above because its toggle event can lag behind closing.
      if (
        document.querySelector('[role="dialog"]:not(.settings-popover)') ||
        menu ||
        !ready ||
        e.altKey
      )
        return;
      if (mod) {
        if ((key === "arrowup" || key === "arrowdown") && !e.shiftKey) {
          e.preventDefault();
          if (e.repeat || gesture.current || menu) return;
          if (key === "arrowup") {
            if (path.length) navigateCanvas(path.slice(0, -1));
          } else if (selection.length === 1 && !selectedGroup) {
            const child = board.cards.find(
              (card) => card.id === selection[0] && card.kind === "canvas",
            );
            if (child) navigateCanvas([...path, child.id]);
          }
        } else if (key === "c" && (selection.length || selectedGroup)) {
          e.preventDefault();
          void copySelected();
        } else if (key === "x" && (selection.length || selectedGroup)) {
          e.preventDefault();
          void copySelected(undefined, { cut: true });
        } else if (key === "z" || key === "y") {
          e.preventDefault();
          if (gesture.current) return;
          if (key === "y" || e.shiftKey) redo();
          else undo();
          setSelection([]);
          setSelectedGroup(undefined);
          setMenu(null);
        } else if (key === "a") {
          e.preventDefault();
          setSelection(visible.map((c) => c.id));
          setSelectedConnections(visibleConnections.map((c) => c.id));
          setSelectedGroup(undefined);
        } else if (key === "d") {
          e.preventDefault();
          const fragment = selectedFragment(board, selection, selectedGroup);
          if (fragment.cards.length || fragment.groups.length) {
            if (hasProtected(fragment)) {
              setLockRequest({
                path: [...path],
                mode: "copy",
                fragment,
                offset: 30,
              });
              return;
            }
            const result = duplicateFragment(board, fragment, 30);
            setBoard(() => result.board);
            setSelection(result.group ? [] : result.cards);
            setSelectedGroup(result.group);
          }
        } else if (key === "o") {
          e.preventDefault();
          importInput.current?.click();
        } else if (key === "e" && e.shiftKey) {
          e.preventDefault();
          void exportAll();
        }
        return;
      }
      if (
        target?.closest(
          ".tool-body, .pdf-page-controls, .xlsx-preview, .office-scroll",
        )
      )
        return;
      if (e.code === "Space" && !target?.closest("button")) {
        e.preventDefault();
        space.current = true;
        return;
      }
      if (key === "delete" || key === "backspace") {
        e.preventDefault();
        removeSelected();
      } else if (key === "v") {
        setPaintingCardId(undefined);
        setTool("select");
      } else if (key === "h" && !e.repeat && !gesture.current) {
        e.preventDefault();
        if (selection.length || selectedGroup) toggleMasked();
        else {
          setPaintingCardId(undefined);
          setTool("hand");
        }
      } else if (key === "p") {
        if (editSession.current) finishEditing(editSession.current.id);
        setPaintingCardId(undefined);
        setTool("draw");
      } else if (key === "n" && !e.repeat) {
        e.preventDefault();
        addFile();
      } else if (key === "t" && !e.repeat) {
        e.preventDefault();
        addTodo();
      } else if (key === "i" && !e.repeat) {
        e.preventDefault();
        imageInput.current?.click();
      } else if (key === "u" && !e.repeat) {
        e.preventDefault();
        fileInput.current?.click();
      } else if (
        key === "enter" &&
        selection.length === 1 &&
        !target?.closest("button, a[href]")
      ) {
        e.preventDefault();
        const card = board.cards.find((c) => c.id === selection[0]);
        if (card) openCard(card);
      } else if (key === "+" || key === "=") {
        e.preventDefault();
        zoom(0.2);
      } else if (key === "-") {
        e.preventDefault();
        zoom(-0.2);
      } else if (key === "0") {
        e.preventDefault();
        fit(visible);
      } else if (key === "1") {
        e.preventDefault();
        zoom("reset");
      }
    };
    const up = (e: KeyboardEvent) => {
      setLinkModifier(e.metaKey || e.ctrlKey);
      if (e.code === "Space") space.current = false;
    };
    const blur = () => {
      cancelViewAnimation();
      setLinkModifier(false);
      cancelGesture();
      space.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  });
  const current = board.cards.find(
    (c) =>
      c.id === detail &&
      !c.masked &&
      !c.locked &&
      (c.kind === "todo" ||
        c.kind === "image" ||
        c.kind === "gallery" ||
        c.kind === "file" ||
        isDiagramKind(c.kind)),
  );
  const galleryPreviewCard = galleryPreview
    ? board.cards.find(
        (c) =>
          c.id === galleryPreview.cardId &&
          c.kind === "gallery" &&
          !c.masked &&
          !c.locked,
      )
    : undefined;
  const galleryPreviewImages = galleryPreviewCard?.gallery || [];
  const galleryPreviewCurrent = galleryPreview
    ? galleryPreviewImages.find((img) => img.id === galleryPreview.imageId) ||
      galleryPreviewImages[0]
    : undefined;
  const currentOfficeKind = current?.kind === "file" ? officeKind(current) : undefined;
  const saveOfficeFile = (blob: Blob, source: Blob) => {
    if (!current) return;
    const latest = latestBoard.current.cards.find((card) => card.id === current.id);
    if (latest?.blob !== source) throw Error("文件已更改，请重新打开");
    updateCards((cards) =>
      cards.map((card) =>
        card.id === current.id && card.blob === source
          ? { ...card, blob, mime: blob.type }
          : card,
      ),
    );
  };
  const DiagramEditor =
    current && (current.kind === "mermaid" || current.kind === "mindmap")
      ? {
          mermaid: MermaidEditor,
          mindmap: MindMapEditor,
        }[current.kind]
      : undefined;
  const updatePinProperties = (
    pin: PinnedItem,
    properties: Pick<Partial<Card>, "pin" | "pinColor">,
  ) => {
    workspace.updateRoot((root) =>
      replaceBoard(root, pin.path, (current) => ({
        ...current,
        ...(pin.kind === "card"
          ? {
              cards: current.cards.map((card) =>
                card.id === pin.id ? { ...card, ...properties } : card,
              ),
            }
          : {
              groups: current.groups.map((group) =>
                group.id === pin.id ? { ...group, ...properties } : group,
              ),
            }),
      })),
    );
  };
  const updatePin = (pin: PinnedItem, name?: string) =>
    updatePinProperties(pin, {
      pin: name,
      ...(!name ? { pinColor: undefined } : {}),
    });
  const jumpToPin = (pin: PinnedItem) => {
    const target = pin.path.reduce(
      (b, id) => b.cards.find((c) => c.id === id)?.canvas || b,
      root,
    );
    const rect =
      pin.kind === "card"
        ? target.cards.find((c) => c.id === pin.id)
        : (() => {
            const group = target.groups.find((g) => g.id === pin.id);
            return group ? groupFrame(group) : undefined;
          })();
    if (!rect || !surface.current) return;
    setViewMode("canvas");
    const bounds = "kind" in rect ? cardRect(rect) : rect;
    navigateCanvas(pin.path);
    const r = surface.current.getBoundingClientRect();
    const z = Math.max(
      0.2,
      Math.min(
        1.2,
        (r.width - 120) / bounds.width,
        (r.height - 170) / bounds.height,
      ),
    );
    animateView(
      {
        z,
        x: r.width / 2 - (bounds.x + bounds.width / 2) * z,
        y: r.height / 2 - (bounds.y + bounds.height / 2) * z,
      },
      r,
      bounds,
    );
    if (pin.kind === "card") setSelection([pin.id]);
    else setSelectedGroup(pin.id);
  };
  const requestSchedulePermission = async (fromPin = false) => {
    const perm = await requestNotificationPermission();
    setNotificationPermission(perm);
    if (fromPin) {
      notify(
        perm === "granted"
          ? "已开启日程提醒权限"
          : "未开启提醒权限，请在浏览器设置中允许通知后重试",
      );
    }
    return perm;
  };
  const lang = locale();
  const scheduleTodayIso = formatIsoDate(scheduleNow);
  const scheduleState = useMemo(
    () => normalizeScheduleState(root.schedule, scheduleNow),
    [root.schedule, scheduleTodayIso],
  );
  const workspaceScheduleEntries = useMemo(
    () => collectWorkspaceScheduleEntries(root, scheduleNow),
    [root, scheduleTodayIso, lang],
  );
  const combinedScheduleItems = useMemo(
    () => [
      ...scheduleState.items,
      ...workspaceScheduleEntries.matters.map((m) => m.item),
    ],
    [scheduleState.items, workspaceScheduleEntries.matters],
  );
  const todayScheduleSummary = useMemo(
    () => summarizeTodaySchedule(combinedScheduleItems, scheduleNow, lang),
    [combinedScheduleItems, scheduleNow, lang],
  );
  const schedulePermissionMissing = useMemo(
    () =>
      notificationPermission !== "granted" &&
      combinedScheduleItems.some((item) =>
        hasActiveReminderRules(
          effectiveItemReminder(item, scheduleState.reminderRules),
        ),
      ),
    [
      combinedScheduleItems,
      notificationPermission,
      scheduleState.reminderRules,
    ],
  );
  const schedulePins = useMemo(
    () =>
      collectScheduleReminderPins(
        root,
        notificationPermission,
        scheduleNow,
      ),
    [root, notificationPermission, scheduleNow],
  );
  const jumpToScheduleReminder = (pin: ScheduleReminderPin) => {
    if (pin.source === "matter" && pin.cardId) {
      if (scheduleOpen) closeSchedulePage();
      jumpToPin({
        path: pin.path,
        id: pin.cardId,
        kind: "card",
        name: pin.label,
        color: pin.color,
      });
      return;
    }
    if (pin.date) {
      const targetDate = pin.date;
      const nextMonth = targetDate.slice(0, 7);
      workspace.updateRoot(
        (r) => {
          const current = normalizeScheduleState(r.schedule, scheduleNow);
          if (
            current.month === nextMonth &&
            current.selectedDate === targetDate
          )
            return r;
          return {
            ...r,
            schedule: {
              ...current,
              month: nextMonth,
              selectedDate: targetDate,
            },
          };
        },
        { preserveLayout: true, recordHistory: false },
      );
    }
    openSchedulePage();
  };
  const jumpToScheduleReminderRef = useRef(jumpToScheduleReminder);
  jumpToScheduleReminderRef.current = jumpToScheduleReminder;
  useEffect(() => {
    if (notificationPermission !== "granted") return;
    let timer = 0;
    const run = () => {
      const now = new Date();
      const { due, nextDelayMs } = evaluateScheduleNotifications(root, now);
      for (const event of due) {
        dispatchScheduleNotification(event, now, () => {
          jumpToScheduleReminderRef.current({
            id: event.key,
            source: event.source,
            cardId: event.cardId,
            path: event.path,
            kind: "schedule-reminder",
            label: `${event.time} ${event.title}`,
            color: "info",
            date: event.date,
            itemId: event.itemId,
          });
        });
      }
      if (nextDelayMs !== null) {
        timer = window.setTimeout(
          run,
          Math.max(250, Math.min(nextDelayMs + 50, 60_000)),
        );
      }
    };
    run();
    const onWake = () => {
      if (document.visibilityState === "visible") run();
    };
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [root, notificationPermission, scheduleNow]);
  const menuCard =
    menu?.kind === "card"
      ? board.cards.find((card) => card.id === menu.id)
      : undefined;
  const menuGroup =
    menu?.kind === "group"
      ? board.groups.find((group) => group.id === menu.id)
      : undefined;
  const menuConnection =
    menu?.kind === "connection"
      ? board.connections?.find((connection) => connection.id === menu.id)
      : undefined;
  const showContextMenu =
    menu?.kind === "canvas" || menuCard || menuGroup || menuConnection;
  const connectionHit = (id: string) =>
    surface.current?.querySelector<SVGPathElement>(
      `[data-connection-id="${CSS.escape(id)}"] > .connection-hit`,
    );
  const selectedConnectionIds = useMemo(() => {
    const ids = new Set(
      selectedFragment(board, selection, selectedGroup).cards.map(
        (card) => card.id,
      ),
    );
    const valid = new Set((board.connections || []).map((c) => c.id));
    const result = new Set<string>();
    if (ids.size > 1) {
      for (const connection of board.connections || []) {
        if (ids.has(connection.from.card) && ids.has(connection.to.card))
          result.add(connection.id);
      }
    }
    for (const id of selectedConnections) {
      if (valid.has(id)) result.add(id);
    }
    return result;
  }, [board, selection, selectedGroup, selectedConnections]);
  const singleSelectedConnection =
    selectedConnectionIds.size === 1 && !selection.length && !selectedGroup
      ? [...selectedConnectionIds][0]
      : undefined;
  const selectConnection = (id: string, additive = false) => {
    setSelectedGroup(undefined);
    if (additive) {
      const valid = new Set((board.connections || []).map((c) => c.id));
      const base = [...selectedConnectionIds].filter((cid) => valid.has(cid));
      setSelectedConnections(
        base.includes(id) ? base.filter((cid) => cid !== id) : [...base, id],
      );
      return;
    }
    setSelectedConnections([id]);
    setSelection([]);
  };
  const menuConnectionIds = menuConnection
    ? selectedConnectionIds.has(menuConnection.id)
      ? [...selectedConnectionIds]
      : [menuConnection.id]
    : [];
  const menuConnectionSet = new Set(menuConnectionIds);
  const menuConnections = (board.connections || []).filter((c) =>
    menuConnectionSet.has(c.id),
  );
  const menuConnectionSummary = summarizeConnectionStyles(menuConnections);
  const menuCardIds = menuCard
    ? selection.includes(menuCard.id)
      ? selection
      : [menuCard.id]
    : [];
  const menuMasked = menuGroup
    ? !!menuGroup.masked
    : menuCardIds.length > 0 &&
      board.cards
        .filter((c) => menuCardIds.includes(c.id))
        .every((c) => c.masked);
  const toggleMasked = (ids = selection, groupId = selectedGroup) => {
    const cards = board.cards.filter((card) => ids.includes(card.id));
    const group = board.groups.find((group) => group.id === groupId);
    const masked = group ? !group.masked : !cards.every((card) => card.masked);
    setBoard(
      (b) => ({
        ...b,
        cards: b.cards.map((card) =>
          ids.includes(card.id) ? { ...card, masked } : card,
        ),
        groups: b.groups.map((group) =>
          group.id === groupId ? { ...group, masked } : group,
        ),
      }),
      { preserveLayout: true },
    );
    setMenu(null);
  };
  const cardPath = useMemo(() => path, [JSON.stringify(path)]);
  async function managePassword(
    action: PasswordAction,
    password = "",
    newPassword = "",
  ) {
    if (lockBusy) return;
    setLockBusy(true);
    try {
      const snapshot = latestWorkspace.current;
      const profile = findLockProfile(snapshot.root);
      if (action === "verify") {
        if (!profile) throw Error("尚未设置主密码");
        await authorizeMaster(password, profile);
        updateAuthorization((value) => value + 1);
      } else {
        let updated: Board;
        if (action === "setup") {
          if (profile) throw Error("已设置主密码");
          updated = {
            ...snapshot.root,
            lockProfile: await createLockProfile(newPassword),
          };
        } else if (action === "change") {
          updated = await changeMasterPassword(
            snapshot.root,
            password,
            newPassword,
          );
        } else updated = await sealBoard(snapshot.root);
        if (latestWorkspace.current.root !== snapshot.root)
          throw Error("组件已更改，请重试");
        if (action !== "clear")
          await authorizeMaster(newPassword, updated.lockProfile!);
        if (action !== "setup") await clearCanvasClipboard();
        if (latestWorkspace.current.root !== snapshot.root)
          throw Error("组件已更改，请重试");
        const adopted = await localSyncCoordinator.writeAdoptedBoard(
          updated,
          snapshot.view,
          snapshot.navigation,
        );
        if (latestWorkspace.current.root !== snapshot.root)
          throw Error("组件已更改，请重试");
        if (action !== "setup") {
          clearEncryptionSession(
            action === "change" ? updated.lockProfile : undefined,
          );
          internalCopy.current = null;
          setCopyFiles([]);
        }
        clearCanvasUI();
        setSettingsDialogTab("security");
        restore(adopted.board, snapshot.view, snapshot.navigation);
      }
    } finally {
      setLockBusy(false);
    }
  }
  const addImageAnchor = (
    cardId: string,
    clientX: number,
    clientY: number,
    useCenter = false,
  ) => {
    const r = surface.current?.getBoundingClientRect();
    setBoard(
      (b) => ({
        ...b,
        cards: b.cards.map((card) => {
          if (
            card.id !== cardId ||
            card.kind !== "image" ||
            card.masked ||
            card.locked ||
            card.displayMode === "small"
          )
            return card;
          const rect = cardRect(card);
          const box = cardContentBox(card, rect);
          let nx = 0.5,
            ny = 0.5;
          if (!useCenter && r) {
            const worldX = (clientX - r.left - view.x) / view.z;
            const worldY = (clientY - r.top - view.y) / view.z;
            const insideCard =
              worldX >= rect.x &&
              worldX <= rect.x + rect.width &&
              worldY >= rect.y &&
              worldY <= rect.y + rect.height;
            if (insideCard) {
              nx = Math.max(
                0,
                Math.min(
                  1,
                  (worldX - (rect.x + box.x)) / Math.max(1, box.width),
                ),
              );
              ny = Math.max(
                0,
                Math.min(
                  1,
                  (worldY - (rect.y + box.y)) / Math.max(1, box.height),
                ),
              );
            }
          }
          const existing = card.anchors || [];
          if (useCenter && existing.length) {
            for (let step = 0; step < 32; step++) {
              const candidateX = Math.max(
                0.05,
                Math.min(0.95, 0.5 + ((step % 5) - 2) * 0.08 * (step ? 1 : 0)),
              );
              const candidateY = Math.max(
                0.05,
                Math.min(
                  0.95,
                  0.5 + Math.floor(step / 5) * 0.08 * (step % 2 ? 1 : -1),
                ),
              );
              if (
                !existing.some(
                  (a) => Math.hypot(a.x - candidateX, a.y - candidateY) < 0.03,
                )
              ) {
                nx = candidateX;
                ny = candidateY;
                break;
              }
            }
          }
          return {
            ...card,
            anchors: [...existing, { id: crypto.randomUUID(), x: nx, y: ny }],
          };
        }),
      }),
      { preserveLayout: true },
    );
  };
  const removeImageAnchor = (cardId: string, anchorId: string) => {
    setBoard(
      (b) => ({
        ...b,
        cards: b.cards.map((card) => {
          if (card.id !== cardId || !card.anchors?.length) return card;
          const next = card.anchors.filter((a) => a.id !== anchorId);
          if (next.length === card.anchors.length) return card;
          const updated = { ...card };
          if (next.length) updated.anchors = next;
          else delete updated.anchors;
          return updated;
        }),
      }),
      { preserveLayout: true },
    );
  };
  const cardActions = useLatestActions(
    {
      setBoard,
      updateRoot: workspace.updateRoot,
      setMenu,
      setSelectedGroup,
      setSelectedConnection,
      setSelection,
      setDetail,
      setRenamingCard,
      pointerDown,
      resizeCard,
      chooseConnectionTarget,
      startConnection,
      removeImageAnchor,
      runApplication,
      copyCommands,
      openCard,
      updateCards,
      updateToolText: (card: Card, text: string) => {
        setBoard((b) => ({
          ...b,
          cards: b.cards.map((c) => (c.id === card.id ? { ...c, text } : c)),
        }));
      },
      navigateCanvas,
      changeFile,
      registerEditorFlush: (fn: (() => void) | null) => {
        flushActiveEditor.current = fn;
      },
      changeTodo,
      finishEditing,
      downloadCard,
      toggleCardPaint: (id: string) => {
        if (editSession.current) finishEditing(editSession.current.id);
        setMenu(null);
        setTool("browse");
        setSelection([id]);
        setSelectedGroup(undefined);
        setSelectedConnection(undefined);
        setPaintingCardId((prev) => (prev === id ? undefined : id));
      },
      openMatterEditor,
      openGalleryPreview: (cardId: string, imageId?: string) => {
        const target = board.cards.find((c) => c.id === cardId);
        const id = imageId || target?.gallery?.[0]?.id;
        if (!id) return;
        setGalleryPreview({ cardId, imageId: id });
      },
      addGalleryFiles: (cardId: string, files: File[]) =>
        addGalleryFiles(cardId, files),
      wasJustActivated: (id: string) =>
        cardActivatedAtRef.current?.id === id &&
        performance.now() - cardActivatedAtRef.current.time < 450,
      updateMeetingMeta,
      generateMeetingTodos,
      generateMeetingTodosFromCard,
      syncAttachedTodosFromMarkdown,
      toggleTodoTask,
      convertMarkdownToMeeting: (cardId: string, markdown?: string) => {
        void convertMarkdownToMeeting(cardId, markdown);
      },
      convertMeetingToMarkdown,
    },
    (board.id || "") + JSON.stringify(path),
  );
  const focusModeActive = flowMode.isActive || galleryMode.isActive;
  const activeZoomView = galleryMode.isActive ? galleryMode.view : view;
  const activeZoom = galleryMode.isActive ? galleryMode.zoom : zoom;
  const touch = useCanvasTouch({
    scope:
      (board.id || "") +
      JSON.stringify(path) +
      (galleryMode.isActive ? ":gallery" : ""),
    surface,
    view: activeZoomView,
    tapsEnabled: flowMode.isActive
      ? flowMode.touchTapsEnabled
      : galleryMode.isActive
        ? galleryMode.touchTapsEnabled
        : tool !== "draw" && !paintingCard,
    onViewChange: galleryMode.isActive ? galleryMode.setView : setView,
    onCancel: () =>
      flowMode.isActive
        ? flowMode.cancelGesture()
        : galleryMode.isActive
          ? galleryMode.cancelGesture()
          : cancelGesture(),
    onActivity: (moved) => {
      lastPointerMoved.current = moved;
      if (flowMode.isActive) flowMode.handleTouchActivity();
    },
    onSelectCard: (id) => {
      if (flowMode.isActive) {
        flowMode.handleTouchSelect(id);
        return;
      }
      if (galleryMode.isActive) {
        galleryMode.handleTouchSelect(id);
        return;
      }
      setMenu(null);
      setSelectedGroup(undefined);
      setSelectedConnection(undefined);
      setSelection([id]);
    },
    onMenu: (context) => {
      if (flowMode.isActive) {
        flowMode.handleTouchMenu(
          { x: context.x, y: context.y },
          context.kind === "card" ? context.id : undefined,
        );
        return;
      }
      if (galleryMode.isActive) {
        galleryMode.handleTouchMenu(
          { x: context.x, y: context.y },
          context.kind === "card" ? context.id : undefined,
        );
        return;
      }
      if (context.kind === "connection") {
        if (!selectedConnectionIds.has(context.id)) {
          selectConnection(context.id);
        }
      } else setSelectedConnection(undefined);
      if (context.kind === "card") {
        setSelectedGroup(undefined);
        if (!selection.includes(context.id)) setSelection([context.id]);
      } else if (context.kind === "group") {
        setSelectedGroup(context.id);
        setSelection([]);
      } else if (context.kind === "canvas") {
        setSelectedGroup(undefined);
        setSelection([]);
      }
      setMenu(context);
    },
  });
  return (
    <CloudSyncProvider
      board={root}
      ready={ready && !lockBusy}
      restore={restore}
      getWorkspaceNav={() => ({
        view: latestWorkspace.current.view,
        navigation: latestWorkspace.current.navigation,
      })}
      syncTabOpen={settingsDialogTab === "sync"}
      onOpenSyncSettings={() => setSettingsDialogTab("sync")}
    >
    {[
    <div
      key="canvas"
      inert={scheduleOpen}
      onPointerMoveCapture={(e) => {
        pointer.current = { x: e.clientX, y: e.clientY };
        setLinkModifier(e.metaKey || e.ctrlKey);
      }}
      onPointerLeave={() => {
        pointer.current = undefined;
      }}
      onPointerDownCapture={(e) => {
        pointer.current = { x: e.clientX, y: e.clientY };
        setTouchMode(e.pointerType === "touch");
        if (flowMode.isActive) {
          flowMode.clearExitArm();
          if (
            !(e.target as HTMLElement).closest(
              ".flow-node-editor,.connection-label-editor",
            )
          ) {
            flowMode.commitActiveEditing();
          }
        }
        // Commit inline text before a selection change can unmount its input.
        const focused = document.activeElement;
        if (
          focused instanceof HTMLInputElement &&
          focused !== e.target &&
          focused.matches(
            ".mind-edge-editor,.mind-label-editor,.todo-title .group-name-editor,.flowchart-card-title .group-name-editor,.connection-label-editor",
          )
        )
          focused.blur();
        if (galleryMode.isActive) galleryMode.cancelViewAnimation();
        cancelViewAnimation();
        setLinkModifier(e.metaKey || e.ctrlKey);
        if (
          editSession.current &&
          !(e.target as HTMLElement).closest(".canvas-editor")
        )
          finishEditing(editSession.current.id);
      }}
      onWheelCapture={() => {
        if (galleryMode.isActive) galleryMode.cancelViewAnimation();
        cancelViewAnimation();
      }}
      className={
        "app " +
        (touchMode ? "touch-input " : "") +
        (scheduleOpen && !scheduleClosing ? "viewing-schedule " : "") +
        (linkModifier ? "link-modifier " : "") +
        (linkDraft || flowMode.isConnecting ? "connecting " : "") +
        (dragCursor || flowMode.dragCursor || galleryMode.dragCursor
          ? "is-grabbing"
          : "")
      }
      onPointerMove={(e) =>
        flowMode.isActive
          ? flowMode.pointerMove(e)
          : galleryMode.isActive
            ? galleryMode.pointerMove(e)
            : pointerMove(e)
      }
      onPointerUp={(e) =>
        flowMode.isActive
          ? flowMode.pointerUp(e)
          : galleryMode.isActive
            ? galleryMode.pointerUp(e)
            : pointerUp(e)
      }
      onPointerCancel={() =>
        flowMode.isActive
          ? flowMode.cancelGesture()
          : galleryMode.isActive
            ? galleryMode.cancelGesture()
            : cancelGesture()
      }
      onLostPointerCapture={() => {
        if (flowMode.isActive) {
          flowMode.cancelGesture();
          return;
        }
        if (galleryMode.isActive) {
          galleryMode.cancelGesture();
          return;
        }
        if (gesture.current) cancelGesture();
      }}
    >
      <main
        inert={lockBusy}
        data-view-mode={viewMode}
        data-flowchart-mode={flowMode.phase}
        data-gallery-mode={galleryMode.phase}
        className={
          flowMode.isActive
            ? `flow-editor${flowMode.isConnecting ? " connecting" : ""}${flowMode.dragCursor ? " is-grabbing" : ""}`
            : galleryMode.isActive
              ? `gallery-editor${galleryMode.dragCursor ? " is-grabbing" : ""}`
              : undefined
        }
      >
        <div className="floating-top">
          {!focusModeActive && viewMode === "canvas" && path.length > 0 && (
            <nav className="canvas-navigation" aria-label={tr("画布路径")}>
              <button
                className="canvas-back"
                aria-label={tr("返回父画布")}
                aria-describedby={
                  renamingCurrentCanvas ? undefined : "current-canvas-name"
                }
                data-tooltip={tr("返回父画布")}
                onClick={() => navigateCanvas(path.slice(0, -1))}
              >
                <ArrowLeft size={18} />
                {!renamingCurrentCanvas && (
                  <span
                    id="current-canvas-name"
                    className="canvas-name"
                    title={names.join(" / ")}
                  >
                    {names.at(-1)}
                  </span>
                )}
              </button>
              {!renamingCurrentCanvas ? (
                <button
                  className="canvas-rename"
                  aria-label={tr("重命名画布")}
                  data-tooltip={tr("重命名画布")}
                  onClick={() => setRenamingCurrentCanvas(true)}
                >
                  <Pencil size={16} />
                </button>
              ) : (
                <GroupNameEditor
                  name={names.at(-1) || ""}
                  label={tr("画布名称")}
                  onCancel={() => setRenamingCurrentCanvas(false)}
                  onSave={(title) => {
                    workspace.updateRoot((root) =>
                      replaceBoard(root, path.slice(0, -1), (parent) => ({
                        ...parent,
                        cards: parent.cards.map((card) =>
                          card.id === path.at(-1) ? { ...card, title } : card,
                        ),
                      })),
                    );
                    setRenamingCurrentCanvas(false);
                  }}
                />
              )}
            </nav>
          )}
          <div className="floating-actions">
            <div
              className="canvas-top-actions"
              inert={focusModeActive}
              aria-hidden={focusModeActive}
            >
              <button
                type="button"
                className="schedule-entry-button"
                data-testid="schedule-entry"
                data-summary-kind={todayScheduleSummary.kind}
                data-permission-missing={
                  schedulePermissionMissing ? "true" : undefined
                }
                aria-label={tr("日程：{0}", todayScheduleSummary.label)}
                data-tooltip={todayScheduleSummary.tooltip}
                onClick={(e) => openSchedulePage(e.currentTarget)}
              >
                <CalendarDays size={16} aria-hidden="true" />
                <span className="schedule-entry-text">
                  {todayScheduleSummary.label}
                </span>
                {schedulePermissionMissing && (
                  <span className="schedule-entry-badge" aria-hidden="true" />
                )}
              </button>
              <SettingsMenu
                ready={ready && !lockBusy}
                viewMode={viewMode}
                onViewModeChange={changeViewMode}
                onOpenSettings={(tab = "preferences") =>
                  setSettingsDialogTab(tab)
                }
                saveStatus={saveStatus}
                onImport={() => importInput.current?.click()}
                onExportWorkspace={() => void exportAll()}
                exporting={archiveBusy}
                beforeUpdate={async () => {
                  if (!ready) throw Error("画布尚未读取完成，请稍后更新");
                  const snapshot = latestWorkspace.current;
                  const res = await localSyncCoordinator.saveLocalBoardSafe(
                    snapshot.root,
                    snapshot.view,
                    snapshot.navigation,
                  );
                  if (res.status === "conflict") {
                    setLocalConflict(res);
                    throw Error("发现多页签冲突，请先解决冲突");
                  }
                  if (
                    latestWorkspace.current.root !== snapshot.root ||
                    latestWorkspace.current.view !== snapshot.view
                  )
                    throw Error("保存期间画布发生变化，请再次点击更新");
                }}
              />
            </div>
            {flowMode.isActive && <FlowchartTopActions flow={flowMode} />}
            {galleryMode.isActive && <GalleryTopActions gallery={galleryMode} />}
          </div>
        </div>
        {viewMode === "tree" && (
          <Suspense fallback={null}>
            <FileTreeView
              root={root}
              activePath={path}
              onOpenCanvas={openCanvasFromTree}
              onLocateCard={locateCardFromTree}
              onUnlockCard={unlockCardFromTree}
              onRenameCard={renameCardFromTree}
              onDeleteCard={deleteCardFromTree}
              onDownloadCard={downloadCardFromTree}
              onToggleTodoTask={toggleTodoTaskFromTree}
            />
          </Suspense>
        )}
        {viewMode === "canvas" && (
          <PinBar
            key={JSON.stringify(path)}
            board={board}
            path={path}
            schedulePins={schedulePins}
            inert={focusModeActive}
            onJump={jumpToPin}
            onRename={updatePin}
            onColorChange={(pin, color) =>
              updatePinProperties(pin, {
                pinColor: color === "normal" ? undefined : color,
              })
            }
            onUnpin={(pin) => updatePin(pin, undefined)}
            onScheduleReminderClick={jumpToScheduleReminder}
            onRequestSchedulePermission={() => void requestSchedulePermission(true)}
          />
        )}
        <div
          inert={viewMode === "tree"}
          aria-hidden={viewMode === "tree"}
          data-canvas-transition={canvasTransition || undefined}
          className={
            "canvas " +
            ((flowMode.isActive
              ? flowMode.isHandTool
              : galleryMode.isActive
                ? galleryMode.isHandTool
                : tool === "hand")
              ? "hand-tool"
              : "")
          }
          ref={surface}
          tabIndex={-1}
          style={
            {
              "--canvas-zoom": view.z,
              backgroundPosition: `${view.x}px ${view.y}px`,
              backgroundSize: `var(--grid-step) var(--grid-step)`,
              "--grid-step": `${(view.z < 0.4 ? 48 : 24) * view.z}px`,
            } as React.CSSProperties
          }
          onPointerMoveCapture={touch.move}
          onPointerUpCapture={touch.up}
          onPointerCancelCapture={touch.up}
          onLostPointerCapture={touch.lostCapture}
          onClickCapture={(e) => {
            if (suppressConnectionClick.current) {
              suppressConnectionClick.current = false;
              if (e.ctrlKey || e.metaKey) {
                e.stopPropagation();
                e.preventDefault();
                return;
              }
            }
            if (e.detail >= 2 && cardActivatedAtRef.current) {
              const target = e.target as Element;
              const host = target.closest<HTMLElement>("[data-card-id]");
              if (
                host?.dataset.cardId === cardActivatedAtRef.current.id &&
                performance.now() - cardActivatedAtRef.current.time < 450 &&
                !target.closest(".canvas-enter") &&
                target.closest(
                  ".component-viewport :is(button, input, textarea, select, a, label), .component-locked button",
                )
              ) {
                e.preventDefault();
                e.stopPropagation();
                return;
              }
            }
            touch.click(e);
          }}
          onDoubleClickCapture={touch.doubleClick}
          onPointerDownCapture={(e) => {
            if (flowMode.isActive || galleryMode.isActive) {
              touch.down(e);
              return;
            }
            if (touch.down(e)) return;
            if ((e.target as Element).closest(".canvas-editor"))
              return;
            if (
              e.button === 2 ||
              (e.button === 0 && (e.ctrlKey || e.metaKey))
            ) {
              if (e.button === 2) setMenu(null);
              e.stopPropagation();
              e.preventDefault();
              pointerDown(e);
            }
          }}
          onContextMenuCapture={(e) => {
            if (touch.context(e)) return;
            if (flowMode.isActive || galleryMode.isActive) {
              if (e.ctrlKey && e.button === 0) {
                e.preventDefault();
                e.stopPropagation();
              }
              return;
            }
            if (e.ctrlKey && e.button === 0) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }
            if (
              e.button === 2 &&
              !(e.target as Element).closest(".canvas-editor")
            ) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onPointerDown={(e) =>
            flowMode.isActive
              ? flowMode.pointerDown(e)
              : galleryMode.isActive
                ? galleryMode.pointerDown(e)
                : pointerDown(e)
          }
          onContextMenu={(e) => {
            if (flowMode.isActive) {
              flowMode.contextMenu(e);
              return;
            }
            if (galleryMode.isActive) {
              galleryMode.contextMenu(e);
              return;
            }
            e.preventDefault();
            setMenu({ kind: "canvas", id: "", x: e.clientX, y: e.clientY });
          }}
          onWheel={(e) => {
            if (!surface.current?.contains(e.target as Node)) return;
            const applyActiveView = galleryMode.isActive
              ? galleryMode.setView
              : setView;
            const flowRightPan = flowMode.isActive
              ? flowMode.getRightPanGesture()
              : galleryMode.isActive
                ? galleryMode.getRightPanGesture()
                : null;
            const rightPan =
              gesture.current?.kind === "pan" && gesture.current.button === 2
                ? gesture.current
                : undefined;
            if (e.ctrlKey || e.metaKey || rightPan || flowRightPan) {
              const r = surface.current!.getBoundingClientRect(),
                px = e.clientX - r.left,
                py = e.clientY - r.top;
              applyActiveView((v) => {
                const z = Math.min(
                  MAX_CANVAS_ZOOM,
                  Math.max(MIN_CANVAS_ZOOM, v.z * Math.exp(-e.deltaY * 0.006)),
                );
                const next = {
                  z,
                  x: px - ((px - v.x) * z) / v.z,
                  y: py - ((py - v.y) * z) / v.z,
                };
                if (rightPan) {
                  rightPan.view = next;
                  rightPan.x = e.clientX;
                  rightPan.y = e.clientY;
                  rightPan.moved = true;
                }
                if (flowRightPan) {
                  if (flowMode.isActive) {
                    flowMode.syncRightPanView(next, e.clientX, e.clientY);
                  } else {
                    galleryMode.syncRightPanView(next, e.clientX, e.clientY);
                  }
                }
                return next;
              });
            } else
              applyActiveView((v) => ({
                ...v,
                x: v.x - e.deltaX,
                y: v.y - e.deltaY,
              }));
          }}
          onDoubleClick={(e) => {
            if (flowMode.isActive) {
              flowMode.canvasDoubleClick(e);
              return;
            }
            if (galleryMode.isActive) return;
            if (e.target === surface.current && !e.ctrlKey && !e.metaKey) {
              const r = surface.current!.getBoundingClientRect();
              addFile({
                x: (e.clientX - r.left - view.x) / view.z,
                y: (e.clientY - r.top - view.y) / view.z,
              });
            }
          }}
          onDragOver={(e) => {
            if (flowMode.isActive) {
              flowMode.dragOver(e);
              return;
            }
            if (galleryMode.isActive) {
              galleryMode.dragOver(e);
              return;
            }
            e.preventDefault();
          }}
          onDrop={(e) => {
            if (flowMode.isActive) {
              flowMode.dropFile(e);
              return;
            }
            if (galleryMode.isActive) {
              galleryMode.dropFile(e);
              return;
            }
            e.preventDefault();
            const r = surface.current!.getBoundingClientRect();
            const transfer = captureTransfer(e.dataTransfer);
            if (!transfer.hasFiles) return;
            void addTransfer(
              transfer.nodes,
              {
                x: (e.clientX - r.left - view.x) / view.z,
                y: (e.clientY - r.top - view.y) / view.z,
              },
              false,
              true,
            );
          }}
        >
          <div
            className="world"
            style={{
              transform: `translate(${view.x}px,${view.y}px) scale(${view.z})`,
            }}
          >
            <svg className="connection-layer" aria-label={tr("画布连线")}>
              {(board.cards.length > 0 || board.groups.length > 0) && (
                <rect
                  className="minimap-boundary"
                  data-testid="minimap-boundary"
                  aria-hidden="true"
                  {...projection.bounds}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              <defs>
                <ConnectionArrow
                  id="canvas-connection-arrow"
                  size={10}
                  color="var(--connection-color)"
                />
                <ConnectionArrow
                  id="canvas-connection-arrow-selected"
                  size={10}
                  color="var(--accent)"
                />
              </defs>
              {visibleConnections.map((c) => {
                  return (
                    <ConnectionView
                      key={c.id}
                      connection={c}
                      cards={board.cards}
                      offsets={taskOffsets}
                      selected={selectedConnectionIds.has(c.id)}
                      editing={editingConnection === c.id}
                      onEditingChange={(next) =>
                        setEditingConnection((current) =>
                          next ? c.id : current === c.id ? undefined : current,
                        )
                      }
                      onReconnect={
                        singleSelectedConnection === c.id && !linkDraft
                          ? (e, end) =>
                              startConnection(
                                e,
                                c[end === "from" ? "to" : "from"],
                                { id: c.id, end },
                              )
                          : undefined
                      }
                      onKeyboardReconnect={(end) =>
                        chooseConnectionTarget(
                          c[end === "from" ? "to" : "from"],
                          { id: c.id, end },
                        )
                      }
                      editorLayer={connectionEditors}
                      labelLayer={connectionLabels}
                      anchorLayer={connectionAnchorLayer}
                      onSelect={(additive) => selectConnection(c.id, additive)}
                      onOpenMenu={({ x, y }) => {
                        if (!selectedConnectionIds.has(c.id)) {
                          selectConnection(c.id);
                        }
                        setMenu({ kind: "connection", id: c.id, x, y });
                      }}
                      onLabelChange={(label) =>
                        setBoard((b) => ({
                          ...b,
                          connections: b.connections?.map((connection) =>
                            connection.id === c.id
                              ? {
                                  ...connection,
                                  label: label || undefined,
                                  ...(label ? {} : { labelPosition: undefined }),
                                }
                              : connection,
                          ),
                        }))
                      }
                      onLabelPositionChange={(labelPosition) =>
                        setBoard(
                          (b) => ({
                            ...b,
                            connections: b.connections?.map((connection) =>
                              connection.id === c.id
                                ? { ...connection, labelPosition }
                                : connection,
                            ),
                          }),
                          { preserveLayout: true },
                        )
                      }
                      onLabelDragStart={begin}
                      onLabelDragEnd={end}
                      onLabelDragCancel={cancel}
                    />
                  );
                })}
              {linkDraft &&
                !hasVisibleAnchor(linkDraft.from, board.cards) &&
                !(linkDraft.to && hasVisibleAnchor(linkDraft.to, board.cards)) && (
                  <MagneticConnectionDraft
                    from={endpointPoint(
                      linkDraft.from,
                      board.cards,
                      taskOffsets,
                    )}
                    point={linkDraft.point}
                    fromSide={linkDraft.from.side}
                    toSide={linkDraft.to?.side}
                    zoom={view.z}
                    reverse={linkDraft.reconnect?.end === "from"}
                    style={
                      linkDraft.reconnect &&
                      board.connections?.find(
                        (c) => c.id === linkDraft.reconnect?.id,
                      )
                    }
                    strength={linkDraft.to?.strength}
                  />
                )}
            </svg>
            <svg
              className="connection-label-layer"
              ref={connectionLabels}
              aria-label={tr("连线标签")}
            />
            {visible.map((c) => (
              <CanvasCard
                key={c.id}
                card={c}
                selected={selection.includes(c.id)}
                interactive={
                  editingCard === c.id ||
                  renamingCard === c.id ||
                  (selection.length === 1 && selection[0] === c.id)
                }
                painting={paintingCard?.id === c.id}
                dropTarget={dropTarget === c.id}
                menuOpen={menu?.kind === "card" && menu.id === c.id}
                touchMode={touchMode}
                editing={editingCard === c.id}
                editingTask={editingCard === c.id ? editingTask : undefined}
                editingTaskOffset={
                  editingCard === c.id ? editingTaskOffset : undefined
                }
                editingFileActivation={
                  editingCard === c.id ? editingFileActivation : undefined
                }
                renaming={renamingCard === c.id}
                flowchartSource={flowMode.cardId === c.id}
                gallerySource={galleryMode.cardId === c.id}
                groupName={
                  board.groups.find((g) => g.id === c.group)?.name || ""
                }
                path={cardPath}
                connectionTarget={
                  linkDraft?.to?.card === c.id ? linkDraft.to : undefined
                }
                connectionSource={linkDraft?.from.card === c.id}
                taskOffsets={c.kind === "todo" ? taskOffsets : undefined}
                lastPointerMoved={lastPointerMoved}
                scheduleNow={c.kind === "matter" ? scheduleNow : undefined}
                contacts={
                  c.kind === "file" && c.meeting ? root.contacts : undefined
                }
                actions={cardActions}
              />
            ))}
            <svg
              className="connection-anchor-layer"
              ref={setConnectionAnchorLayer}
              aria-label={tr("锚点连线")}
            >
              {linkDraft &&
                (hasVisibleAnchor(linkDraft.from, board.cards) ||
                  (linkDraft.to &&
                    hasVisibleAnchor(linkDraft.to, board.cards))) && (
                  <MagneticConnectionDraft
                    from={endpointPoint(
                      linkDraft.from,
                      board.cards,
                      taskOffsets,
                    )}
                    point={linkDraft.point}
                    fromSide={linkDraft.from.side}
                    fromDynamic={hasVisibleAnchor(linkDraft.from, board.cards)}
                    toSide={linkDraft.to?.side}
                    toDynamic={
                      !!linkDraft.to &&
                      hasVisibleAnchor(linkDraft.to, board.cards)
                    }
                    zoom={view.z}
                    reverse={linkDraft.reconnect?.end === "from"}
                    style={
                      linkDraft.reconnect &&
                      board.connections?.find(
                        (c) => c.id === linkDraft.reconnect?.id,
                      )
                    }
                    strength={linkDraft.to?.strength}
                  />
                )}
            </svg>
            <div className="connection-edit-layer" ref={connectionEditors} />
            {marquee && (
              <div
                className="marquee"
                style={{
                  left: marquee.x,
                  top: marquee.y,
                  width: marquee.w,
                  height: marquee.h,
                }}
              />
            )}
            <FlowchartWorldStage flow={flowMode} />
          </div>
          <PaintLayer
            key={path.join("/")}
            strokes={board.strokes}
            active={tool === "draw" && !focusModeActive}
            view={view}
            color={brushColor}
            width={brushWidth}
            canDraw={() => !space.current}
            hidden={!!board.strokesHidden}
            onBegin={() => {
              if (board.strokesHidden)
                setBoard((b) => ({ ...b, strokesHidden: false }), {
                  preserveLayout: true,
                  recordHistory: false,
                });
            }}
            onCommit={paint.append}
          />
          <GalleryWorldStage gallery={galleryMode} />
          {paintingCard && (
            <CardPaintCanvas
              key={`${paintingCard.id}:${paintingPdfPage}`}
              card={paintingCard}
              view={view}
              color={brushColor}
              width={brushWidth}
              canDraw={() => !space.current}
              onBegin={() => {
                if (paintingCard.strokesHidden)
                  setBoard(
                    (b) => ({
                      ...b,
                      cards: b.cards.map((card) =>
                        card.id === paintingCard.id
                          ? { ...card, strokesHidden: false }
                          : card,
                      ),
                    }),
                    { preserveLayout: true, recordHistory: false },
                  );
              }}
              onCommit={cardPaint.append}
              onExit={() => setPaintingCardId(undefined)}
            />
          )}
        </div>
        {paintingCard && (
          <CardPaintToolbar
            card={paintingCard}
            view={view}
            surface={surface}
            color={brushColor}
            width={brushWidth}
            hidden={!!paintingCard.strokesHidden}
            canUndo={cardPaint.canUndo}
            hasStrokes={!!paintingPageStrokes?.length}
            onColor={setBrushColor}
            onWidth={setBrushWidth}
            onUndo={cardPaint.undo}
            onClear={cardPaint.clear}
            onHidden={() =>
              setBoard(
                (b) => ({
                  ...b,
                  cards: b.cards.map((card) =>
                    card.id === paintingCard.id
                      ? { ...card, strokesHidden: !card.strokesHidden }
                      : card,
                  ),
                }),
                { preserveLayout: true, recordHistory: false },
              )
            }
            onPdfPageChange={
              isPdfFile(paintingCard)
                ? (pdfPage) =>
                    setBoard(
                      (b) => ({
                        ...b,
                        cards: b.cards.map((card) =>
                          card.id === paintingCard.id
                            ? { ...card, pdfPage }
                            : card,
                        ),
                      }),
                      { recordHistory: false },
                    )
                : undefined
            }
            onExit={() => setPaintingCardId(undefined)}
          />
        )}
        {viewMode === "canvas" && (
          <>
        <CanvasOverview
          dragging={dragCursor}
          root={root}
          path={path}
          view={view}
          navigation={navigation}
          onSwitch={navigateCanvas}
          board={board}
          viewport={viewport}
          projection={projection}
          onDragChange={setDragCursor}
          selection={selection}
          offsets={taskOffsets}
          onNavigate={(point) => {
            const r = surface.current!.getBoundingClientRect();
            setView((v) => ({
              ...v,
              x: r.width / 2 - point.x * v.z,
              y: r.height / 2 - point.y * v.z,
            }));
          }}
        />
        <div
          className="bottom-tools"
          data-drawing={tool === "draw" && !focusModeActive}
          data-flowchart={flowMode.isActive}
          data-gallery={galleryMode.isActive}
        >
          <div
            className="paint-dock"
            inert={focusModeActive}
            aria-hidden={focusModeActive}
          >
            <button
              className="paint-tool-toggle"
              aria-label={tr("画笔")}
              data-tooltip={tr("画笔 (P)")}
              aria-pressed={tool === "draw"}
              aria-expanded={tool === "draw"}
              aria-controls="bottom-paint-tools"
              disabled={!ready}
              onClick={() => {
                if (editSession.current) finishEditing(editSession.current.id);
                setPaintingCardId(undefined);
                setTool(tool === "draw" ? "browse" : "draw");
                setMenu(null);
              }}
            >
              <Paintbrush size={18} />
            </button>
            <div className="paint-tools-reveal" id="bottom-paint-tools">
              <PaintControls
                active={tool === "draw"}
                color={brushColor}
                width={brushWidth}
                hidden={!!board.strokesHidden}
                canUndo={paint.canUndo}
                hasStrokes={!!board.strokes?.length}
                onColor={setBrushColor}
                onWidth={setBrushWidth}
                onUndo={paint.undo}
                onClear={paint.clear}
                onHidden={() =>
                  setBoard((b) => ({ ...b, strokesHidden: !b.strokesHidden }), {
                    preserveLayout: true,
                    recordHistory: false,
                  })
                }
              />
            </div>
          </div>
          <div
            className="toolbar-slot"
            inert={focusModeActive}
            aria-hidden={focusModeActive}
          >
            <div
              className="toolbar"
              role="toolbar"
              aria-label={tr("新建")}
              onFocus={(e) => {
                const tools = [...e.currentTarget.querySelectorAll("button")];
                tools.forEach(button => { button.tabIndex = button === document.activeElement ? 0 : -1; });
              }}
              onKeyDown={(e) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
                const tools = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled")];
                const i = tools.indexOf(e.target as HTMLButtonElement);
                if (i < 0) return;
                e.preventDefault();
                e.stopPropagation();
                const next = e.key === "Home" ? 0 : e.key === "End" ? tools.length - 1 :
                  (i + (e.key === "ArrowLeft" ? -1 : 1) + tools.length) % tools.length;
                tools[next].focus();
              }}
              inert={tool === "draw"}
              aria-hidden={tool === "draw"}
            >
              <button
                data-tooltip={tr("添加任务 (T)")}
                aria-label={tr("添加任务")}
                disabled={!ready}
                onPointerDown={(e) => startToolbarDrag(e, "todo")}
                onClick={() => toolbarClick(() => addTodo())}
              >
                <ListTodo size={18} />
              </button>
              <button
                tabIndex={-1}
                data-tooltip={tr("上传图片 (I)")}
                aria-label={tr("上传图片")}
                disabled={!ready}
                onPointerDown={(e) => startToolbarDrag(e, "image")}
                onClick={() =>
                  toolbarClick(() => {
                    pendingUpload.current = undefined;
                    imageInput.current?.click();
                  })
                }
              >
                <ImagePlus size={18} />
              </button>
              <button
                tabIndex={-1}
                data-tooltip={tr("上传文件 (U)")}
                aria-label={tr("上传文件")}
                disabled={!ready}
                onPointerDown={(e) => startToolbarDrag(e, "file")}
                onClick={() =>
                  toolbarClick(() => {
                    pendingUpload.current = undefined;
                    fileInput.current?.click();
                  })
                }
              >
                <FileUp size={18} />
              </button>
              <button
                tabIndex={-1}
                data-tooltip={tr("导入目录")}
                aria-label={tr("导入目录")}
                disabled={!ready}
                onClick={() => directoryInput.current?.click()}
              >
                <FolderUp size={18} />
              </button>
              <button
                tabIndex={-1}
                data-tooltip={tr("创建子画布")}
                aria-label={tr("创建子画布")}
                disabled={!ready}
                onPointerDown={(e) => startToolbarDrag(e, "canvas")}
                onClick={() => toolbarClick(() => addCanvas())}
              >
                <PanelsTopLeft size={18} />
              </button>
            </div>
            <button
              className="drawing-exit"
              aria-label={tr("退出绘画")}
              data-tooltip={tr("退出绘画 (Esc)")}
              inert={tool !== "draw"}
              aria-hidden={tool !== "draw"}
              onClick={() => {
                setTool("browse");
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLButtonElement>(".paint-tool-toggle")
                    ?.focus(),
                );
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
          </div>
          <FlowchartBottomDock flow={flowMode} />
          <GalleryBottomDock gallery={galleryMode} />
        </div>
        <div className="zoom-controls">
          <button
            data-tooltip={tr("缩小 (-)")}
            aria-label={tr("缩小")}
            disabled={activeZoomView.z <= MIN_CANVAS_ZOOM}
            onClick={() => activeZoom(-0.2)}
          >
            <Minus size={16} />
          </button>
          <button
            className="zoom-percentage"
            data-tooltip={tr("重置缩放 (1)")}
            onClick={() => activeZoom("reset")}
          >
            {Math.round(activeZoomView.z * 100)}%
          </button>
          <button
            data-tooltip={tr("放大 (+)")}
            aria-label={tr("放大")}
            disabled={activeZoomView.z >= MAX_CANVAS_ZOOM}
            onClick={() => activeZoom(0.2)}
          >
            <Plus size={16} />
          </button>
          <i />
          <button
            data-tooltip={tr("适应内容 (0)")}
            aria-label={tr("适应所有内容")}
            onClick={() =>
              flowMode.isActive
                ? flowMode.fitFlowchart()
                : galleryMode.isActive
                  ? galleryMode.fitGallery()
                  : fit()
            }
          >
            <Maximize size={16} />
          </button>
        </div>
          </>
        )}
        <FlowchartModeOverlays flow={flowMode} />
        <GalleryModeOverlays gallery={galleryMode} />
        {viewMode === "canvas" && <HelpDialog />}
      </main>
      <input
        ref={fileInput}
        data-testid="files"
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void addFiles(e.target.files, pendingUpload.current);
          pendingUpload.current = undefined;
          e.target.value = "";
        }}
      />
      <input
        ref={officeInput}
        type="file"
        accept=".xlsx,.docx,.pptx"
        hidden
        onChange={(e) => {
          void addFiles(e.target.files, pendingUpload.current);
          pendingUpload.current = undefined;
          e.target.value = "";
        }}
      />
      <input
        ref={imageInput}
        data-testid="images"
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          void addFiles(e.target.files, pendingUpload.current);
          pendingUpload.current = undefined;
          e.target.value = "";
        }}
      />
      <input
        ref={directoryInput}
        data-testid="directories"
        type="file"
        multiple
        hidden
        {...{ webkitdirectory: "" }}
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={importInput}
        data-testid="import"
        type="file"
        accept=".json,.drawio,application/json,application/xml,text/xml"
        hidden
        onChange={(e) => {
          void importFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {connectionPicker && (
        <ConnectionTargetDialog
          cards={visible}
          from={connectionPicker.from}
          connections={board.connections}
          reconnect={connectionPicker.reconnect}
          onClose={() => setConnectionPicker(undefined)}
          onConnect={(target) => {
            setBoard((b) =>
              connectEndpoints(
                b,
                connectionPicker.from,
                target,
                connectionPicker.reconnect,
              ),
            );
            setConnectionPicker(undefined);
          }}
        />
      )}
      {menu && showContextMenu && (
        <CanvasContextMenu x={menu.x} y={menu.y}>
          {menu.anchorId &&
            menuCard &&
            menuCard.kind === "image" &&
            menuCard.anchors?.some((a) => a.id === menu.anchorId) ? (
            <button
              role="menuitem"
              className="danger"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setMenu(null);
                  surface.current
                    ?.querySelector<HTMLButtonElement>(
                      `[data-card-id="${CSS.escape(menuCard.id)}"] [data-port-anchor="${CSS.escape(menu.anchorId!)}"]`,
                    )
                    ?.focus({ preventScroll: true });
                }
              }}
              onClick={() => {
                removeImageAnchor(menuCard.id, menu.anchorId!);
                setMenu(null);
              }}
            >
              <Trash2 size={14} />
              {tr("删除锚点")}
            </button>
          ) : menuConnection ? (
            <ConnectionStyleMenu
              count={menuConnections.length}
              routing={menuConnectionSummary.routing}
              arrowheads={menuConnectionSummary.arrowheads}
              selectionEffect={menuConnectionSummary.selectionEffect}
              alwaysFlow={menuConnectionSummary.alwaysFlow}
              hasLabel={
                menuConnections.length === 1 && !!menuConnections[0].label
              }
              canReverse={
                menuConnections.length > 0 &&
                menuConnections.every(
                  (conn) =>
                    !(board.connections || []).some(
                      (other) =>
                        !menuConnectionSet.has(other.id) &&
                        sameEndpoint(other.from, conn.to) &&
                        sameEndpoint(other.to, conn.from),
                    ),
                )
              }
              onChange={(style) => {
                if (style)
                  setBoard(
                    (b) => ({
                      ...b,
                      connections: b.connections?.map((connection) =>
                        menuConnectionSet.has(connection.id)
                          ? { ...connection, ...style }
                          : connection,
                      ),
                    }),
                    { preserveLayout: true },
                  );
                setMenu(null);
                connectionHit(menuConnection.id)?.focus({ preventScroll: true });
              }}
              onEditLabel={() => {
                setMenu(null);
                selectConnection(menuConnection.id);
                setEditingConnection(menuConnection.id);
              }}
              onReverse={() => {
                setBoard(
                  (b) => ({
                    ...b,
                    connections: b.connections?.map((connection) =>
                      menuConnectionSet.has(connection.id)
                        ? {
                            ...connection,
                            from: connection.to,
                            to: connection.from,
                            ...(connection.labelPosition !== undefined
                              ? {
                                  labelPosition: Number(
                                    (1 - connection.labelPosition).toFixed(4),
                                  ),
                                }
                              : {}),
                          }
                        : connection,
                    ),
                  }),
                  { preserveLayout: true },
                );
                setMenu(null);
                connectionHit(menuConnection.id)?.focus({ preventScroll: true });
              }}
              onDelete={() => {
                setBoard((b) => ({
                  ...b,
                  connections: b.connections?.filter(
                    (connection) => !menuConnectionSet.has(connection.id),
                  ),
                }));
                setSelectedConnections((current) =>
                  current.filter((id) => !menuConnectionSet.has(id)),
                );
                setEditingConnection((current) =>
                  current && menuConnectionSet.has(current)
                    ? undefined
                    : current,
                );
                setMenu(null);
              }}
            />
          ) : menu.kind === "canvas" ? (
            <>
              <MenuSection label={tr("新建内容")}>
                <ContextSubmenu key={`${menu.x}:${menu.y}`} label={tr("新建")}>
                  <MenuButton
                    shortcut="file"
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("file")}
                  >
                    <FileText size={14} />
                    {tr("文件")}
                  </MenuButton>
                  <button
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("meeting")}
                  >
                    <NotebookPen size={14} />
                    {tr("会议纪要")}
                  </button>
                  <MenuButton
                    shortcut="image"
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("image")}
                  >
                    <ImagePlus size={14} />
                    {tr("图片")}
                  </MenuButton>
                  <button
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("gallery")}
                  >
                    <LayoutGrid size={14} />
                    {tr("图库")}
                  </button>
                  <button
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("xlsx")}
                  >
                    <LayoutGrid size={14} />
                    {tr("Excel 表格")}
                  </button>
                  {(["docx", "pptx"] as const).map((kind) => (
                    <button
                      key={kind}
                      role="menuitem"
                      disabled={!ready}
                      onClick={() => createFromMenu(kind)}
                    >
                      {kind === "docx" ? (
                        <FileText size={14} />
                      ) : (
                        <Monitor size={14} />
                      )}
                      {tr(kind === "docx" ? "Word 文档" : "PPT 演示文稿")}
                    </button>
                  ))}
                </ContextSubmenu>
                <ContextSubmenu label={tr("新建图表")}>
                  <button
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("mermaid")}
                  >
                    <Network size={14} />
                    Mermaid
                  </button>
                  <button
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("flowchart")}
                  >
                    <Workflow size={14} />
                    {tr("流程图")}
                  </button>
                  <button
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("mindmap")}
                  >
                    <Network size={14} />
                    {tr("思维导图")}
                  </button>
                </ContextSubmenu>
                <ContextSubmenu
                  key={`tools-${menu.x}:${menu.y}`}
                  label={tr("新建工具")}
                >
                  <MenuButton
                    shortcut="todo"
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("todo")}
                  >
                    <ListTodo size={14} />
                    {tr("任务")}
                  </MenuButton>
                  <button
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("matter")}
                  >
                    <CalendarCheck size={14} />
                    {tr("事项")}
                  </button>
                  {GENERAL_TOOL_KINDS.map(renderToolMenuItem)}
                </ContextSubmenu>
                <ContextSubmenu
                  key={`applications-${menu.x}:${menu.y}`}
                  label={tr("本地应用")}
                >
                  <button
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("vscode")}
                  >
                    <Code2 size={14} />
                    VS Code
                  </button>
                  <button
                    role="menuitem"
                    disabled={!ready}
                    onClick={() => createFromMenu("iterm2")}
                  >
                    <Terminal size={14} />
                    {tr("命令执行")}
                  </button>
                </ContextSubmenu>
              </MenuSection>
              <MenuSection label={tr("内容操作")}>
                <ExportMenu
                  disabled={archiveBusy}
                  onExport={(format) => void exportChoice(format, "canvas")}
                />
                <MenuButton
                  shortcut="paste"
                  role="menuitem"
                  onClick={() => {
                    const r = surface.current!.getBoundingClientRect();
                    void pasteFromMenu({
                      x: (menu.x - r.left - view.x) / view.z,
                      y: (menu.y - r.top - view.y) / view.z,
                    });
                  }}
                >
                  <ClipboardPaste size={14} />
                  {tr("粘贴")}
                </MenuButton>
              </MenuSection>
              <MenuSection label={tr("画布层级")}>
                <MenuButton
                  shortcut="parent"
                  role="menuitem"
                  disabled={!path.length}
                  onClick={() => navigateCanvas(path.slice(0, -1))}
                >
                  <ArrowLeft size={14} />
                  {tr("返回父画布")}
                </MenuButton>
                <button
                  role="menuitem"
                  disabled={!workspace.canCreateParent}
                  onClick={createParentCanvas}
                >
                  <FolderUp size={14} />
                  {tr("创建父画布")}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    const r = surface.current!.getBoundingClientRect();
                    addCanvas({
                      x: (menu.x - r.left - view.x) / view.z,
                      y: (menu.y - r.top - view.y) / view.z,
                    });
                  }}
                >
                  <PanelsTopLeft size={14} />
                  {tr("创建子画布")}
                </button>
              </MenuSection>
            </>
          ) : (
            <>
              {menuCard && (
                <MenuSection label={tr("内容操作")}>
                  {(menuCard.kind === "canvas" ||
                    isDiagramKind(menuCard.kind) ||
                    menuCard.kind === "file" ||
                    isApplicationKind(menuCard.kind)) && (
                    <MenuButton
                      shortcut={
                        !isApplicationKind(menuCard.kind) &&
                        menuCardIds.length === 1
                          ? "open"
                          : undefined
                      }
                      role="menuitem"
                      onClick={() => {
                        setMenu(null);
                        openCard(menuCard);
                      }}
                    >
                      <ArrowUpRight size={14} />
                      {isApplicationKind(menuCard.kind)
                        ? tr("配置关联")
                        : tr("打开")}
                    </MenuButton>
                  )}
                  {menuCardIds.length === 1 &&
                    !menuCard.locked &&
                    !menuCard.masked &&
                    isMarkdownFile(menuCard) &&
                    !menuCard.meeting && (
                      <button
                        role="menuitem"
                        onClick={() => {
                          const targetId = menuCard.id;
                          setMenu(null);
                          void convertMarkdownToMeeting(targetId);
                        }}
                      >
                        <NotebookPen size={14} />
                        {tr("转为会议纪要")}
                      </button>
                    )}
                  {menuCardIds.length === 1 &&
                    !menuCard.locked &&
                    !menuCard.masked &&
                    menuCard.kind === "file" &&
                    menuCard.meeting && (
                      <button
                        role="menuitem"
                        onClick={() => {
                          const targetId = menuCard.id;
                          setMenu(null);
                          convertMeetingToMarkdown(targetId);
                        }}
                      >
                        <FileText size={14} />
                        {tr("转为 Markdown 文档")}
                      </button>
                    )}
                  {menuCard.kind === "gallery" &&
                    !menuCard.masked &&
                    !menuCard.locked &&
                    menuCardIds.length === 1 && (
                      <>
                        {(menuCard.gallery?.length || 0) > 0 && (
                          <MenuButton
                            shortcut="open"
                            role="menuitem"
                            onClick={() => {
                              const cover = menuCard.gallery?.[0];
                              setMenu(null);
                              if (cover) {
                                setGalleryPreview({
                                  cardId: menuCard.id,
                                  imageId: cover.id,
                                });
                              }
                            }}
                          >
                            <Maximize size={14} />
                            {tr("放大查看")}
                          </MenuButton>
                        )}
                        <button
                          role="menuitem"
                          onClick={() => {
                            setMenu(null);
                            enterGalleryMode(menuCard);
                          }}
                        >
                          <Sparkles size={14} />
                          {tr("展开模式")}
                        </button>
                        <button
                          role="menuitem"
                          onClick={() => {
                            const nextViewMode =
                              menuCard.galleryViewMode === "icon"
                                ? undefined
                                : ("icon" as const);
                            setBoard(
                              (b) => ({
                                ...b,
                                cards: b.cards.map((card) =>
                                  card.id === menuCard.id
                                    ? {
                                        ...card,
                                        galleryViewMode: nextViewMode,
                                        ...(card.displayMode === "small"
                                          ? { displayMode: "medium" as const }
                                          : {}),
                                        previewWidth: undefined,
                                        previewHeight: undefined,
                                      }
                                    : card,
                                ),
                              }),
                              { preserveLayout: true },
                            );
                            setMenu(null);
                          }}
                        >
                          {menuCard.galleryViewMode === "icon" ? (
                            <PanelsTopLeft size={14} />
                          ) : (
                            <LayoutGrid size={14} />
                          )}
                          {menuCard.galleryViewMode === "icon"
                            ? tr("堆叠模式")
                            : tr("图标模式")}
                        </button>
                        <button
                          role="menuitem"
                          onClick={() => {
                            setMenu(null);
                            setGalleryPreview(undefined);
                            setDetail(menuCard.id);
                          }}
                        >
                          <ArrowUpRight size={14} />
                          {tr("管理图库")}
                        </button>
                      </>
                    )}
                  {menuCard.kind === "image" &&
                    !menuCard.masked &&
                    !menuCard.locked &&
                    menuCard.displayMode !== "small" &&
                    menuCardIds.length === 1 && (
                      <button
                        role="menuitem"
                        onClick={() => {
                          addImageAnchor(
                            menuCard.id,
                            menu.x,
                            menu.y,
                            !!menu.fromMoreButton,
                          );
                          setMenu(null);
                        }}
                      >
                        <Plus size={14} />
                        {tr("添加锚点")}
                      </button>
                    )}
                  <MenuButton
                    shortcut="copy"
                    role="menuitem"
                    onClick={() => {
                      setMenu(null);
                      void copySelected(menuCardIds);
                    }}
                  >
                    <Copy size={14} />
                    {tr("复制")}
                  </MenuButton>
                  <MenuButton
                    shortcut="cut"
                    role="menuitem"
                    onClick={() => {
                      setMenu(null);
                      void copySelected(menuCardIds, { cut: true });
                    }}
                  >
                    <Scissors size={14} />
                    {tr("剪切")}
                  </MenuButton>
                  <button
                    role="menuitem"
                    onClick={() => {
                      updatePin(
                        {
                          path,
                          id: menuCard.id,
                          kind: "card",
                          name: menuCard.pin || "",
                        },
                        menuCard.pin
                          ? undefined
                          : (
                              menuCard.title ||
                              (menuCard.kind === "flowchart"
                                ? tr("流程图")
                                : menuCard.text) ||
                              (menuCard.kind === "todo" ? "任务" : "组件")
                            )
                              .slice(0, 100)
                              .trim() || "组件",
                      );
                      setMenu(null);
                    }}
                  >
                    <Pin size={14} />
                    {menuCard.pin ? tr("取消 Pin") : "Pin"}
                  </button>
                  {(menuCard.kind === "canvas" ||
                    ((menuCard.kind === "flowchart" ||
                      menuCard.kind === "image") &&
                      !menuCard.locked &&
                      !menuCard.masked)) && (
                    <button
                      role="menuitem"
                      onClick={() => {
                        setMenu(null);
                        setRenamingCard(menuCard.id);
                      }}
                    >
                      <Pencil size={14} />
                      {tr("重命名")}
                    </button>
                  )}
                  <ExportMenu
                    singleComponent={menuCardIds.length === 1}
                    flowchartDrawio={
                      menuCardIds.length === 1 &&
                      board.cards.find((card) => card.id === menuCardIds[0])
                        ?.kind === "flowchart"
                    }
                    disabled={archiveBusy}
                    onExport={(format) =>
                      void exportChoice(format, menuCardIds)
                    }
                  />
                </MenuSection>
              )}
              {menuCard && menuCard.kind !== "canvas" && (
                <MenuSection label={tr("显示模式")}>
                  <div className="display-mode-options">
                    {(
                      [
                        ["small", tr("小"), Square],
                        ["medium", tr("中"), PanelsTopLeft],
                        ["large", tr("大"), Maximize],
                        ["custom", tr("自定义"), null],
                      ] as const
                    ).map(([mode, label, Icon]) => (
                      <button
                        key={mode}
                        role="menuitemradio"
                        disabled={
                          mode === "custom" &&
                          !board.cards.some(
                            (c) =>
                              menuCardIds.includes(c.id) &&
                              c.kind !== "canvas" &&
                              savedCustomSize(c),
                          )
                        }
                        aria-label={tr("显示模式：{0}", label)}
                        title={label}
                        aria-checked={
                          (menuCard.displayMode || "medium") === mode
                        }
                        onClick={() => {
                          setBoard(
                            (b) => ({
                              ...b,
                              cards: b.cards.map((c) => {
                                if (
                                  !menuCardIds.includes(c.id) ||
                                  c.kind === "canvas"
                                )
                                  return c;
                                const customSize = savedCustomSize(c);
                                if (mode === "custom" && !customSize) return c;
                                return {
                                  ...c,
                                  displayMode: mode,
                                  customSize,
                                  previewWidth: undefined,
                                  previewHeight: undefined,
                                };
                              }),
                            }),
                            { preserveLayout: true },
                          );
                          setMenu(null);
                        }}
                      >
                        {Icon ? <Icon size={18} /> : label}
                      </button>
                    ))}
                  </div>
                </MenuSection>
              )}
              <MenuSection label={tr("内容显示")}>
                {menuCard && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      setLockRequest({
                        id: menuCard.id,
                        path: [...path],
                        mode: menuCard.locked
                          ? "unlock"
                          : menuCard.lock
                            ? "relock"
                            : "lock",
                      });
                      setMenu(null);
                    }}
                  >
                    <LockKeyhole size={14} />
                    {tr(
                      menuCard.locked
                        ? "密码解锁"
                        : menuCard.lock
                          ? "重新锁定"
                          : "密码锁定",
                    )}
                  </button>
                )}
                {menuCard?.lock && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      setLockRequest({
                        id: menuCard.id,
                        path: [...path],
                        mode: "remove",
                      });
                      setMenu(null);
                    }}
                  >
                    <LockKeyhole size={14} />
                    {tr("取消加密")}
                  </button>
                )}
                <MenuButton
                  shortcut="mask"
                  role="menuitem"
                  onClick={() =>
                    toggleMasked(menuCard ? menuCardIds : [], menuGroup?.id)
                  }
                >
                  {menuMasked ? <Eye size={14} /> : <EyeOff size={14} />}
                  <span>{menuMasked ? tr("取消遮罩") : tr("遮罩")}</span>
                </MenuButton>
                <button
                  role="menuitem"
                  disabled={!!menuCard?.locked}
                  onClick={() => {
                    const item = menuCard || menuGroup;
                    if (item)
                      setRemarkDraft({
                        id: item.id,
                        kind: menuCard ? "card" : "group",
                        text: item.remark || "",
                      });
                    setMenu(null);
                  }}
                >
                  <MessageSquare size={14} />
                  {tr("备注")}
                </button>
              </MenuSection>
              <MenuSection label={tr("外观")}>
                <ColorPalette
                  value={menuCard?.color || menuGroup?.color}
                  onChange={changeBackground}
                />
              </MenuSection>
              <MenuSection label={tr("删除操作")}>
                <MenuButton
                  shortcut="delete"
                  className="danger"
                  role="menuitem"
                  onClick={() =>
                    deleteItems(
                      menuCardIds,
                      menu.kind === "group" ? menu.id : undefined,
                    )
                  }
                >
                  <Trash2 size={14} />
                  {tr("删除")}
                </MenuButton>
              </MenuSection>
            </>
          )}
        </CanvasContextMenu>
      )}
      {remarkDraft && (
        <ModalBackdrop className="modal-backdrop">
          <form
            className="modal compact"
            role="dialog"
            aria-modal="true"
            aria-label={tr("编辑备注")}
            onSubmit={(e) => {
              e.preventDefault();
              const { id, kind, text } = remarkDraft;
              setBoard(
                (b) => ({
                  ...b,
                  cards:
                    kind === "card"
                      ? b.cards.map((c) =>
                          c.id === id ? { ...c, remark: text || undefined } : c,
                        )
                      : b.cards,
                  groups:
                    kind === "group"
                      ? b.groups.map((g) =>
                          g.id === id ? { ...g, remark: text || undefined } : g,
                        )
                      : b.groups,
                }),
                { preserveLayout: true },
              );
              setRemarkDraft(undefined);
            }}
          >
            <div className="modal-heading">
              <span>{tr("备注")}</span>
              <button
                type="button"
                aria-label={tr("关闭备注")}
                onClick={() => setRemarkDraft(undefined)}
              >
                <X size={20} />
              </button>
            </div>
            <textarea
              autoFocus
              aria-label={tr("备注内容")}
              className="remark-editor"
              maxLength={10000}
              value={remarkDraft.text}
              onChange={(e) =>
                setRemarkDraft({ ...remarkDraft, text: e.target.value })
              }
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setRemarkDraft(undefined);
                }
              }}
            />
            <div className="modal-bottom">
              <button
                type="button"
                onClick={() => setRemarkDraft({ ...remarkDraft, text: "" })}
              >
                {tr("清空")}
              </button>
              <button className="primary">{tr("保存备注")}</button>
            </div>
          </form>
        </ModalBackdrop>
      )}

      {lockRequest && (
        <ComponentLockDialog
          key={lockRequest.mode + ":" + (lockRequest.id || "copy")}
          mode={lockRequest.mode}
          automatic={
            (lockRequest.mode === "lock" || lockRequest.mode === "relock") &&
            hasMasterAuthorization(
              locateBoard(root, lockRequest.path).board.cards.find(
                (c) => c.id === lockRequest.id,
              )?.lock?.profile || findLockProfile(root),
            )
          }
          inherited={!!locateBoard(root, lockRequest.path).board.protection}
          first={lockRequest.mode === "lock" && !findLockProfile(root)}
          onClose={() => setLockRequest(null)}
          onSubmit={async (password) => {
            setLockBusy(true);
            try {
              const request = lockRequest;
              const snapshot = latestWorkspace.current;
              const located = locateBoard(snapshot.root, request.path);
              if (JSON.stringify(located.path) !== JSON.stringify(request.path))
                throw Error("组件已更改，请重试");
              let updated: Board;
              let old: Card | undefined;
              if (request.mode === "copy" && request.fragment) {
                const result = await duplicateProtected(
                  located.board,
                  request.fragment,
                  request.offset || 30,
                  password,
                );
                updated = replaceBoard(
                  snapshot.root,
                  request.path,
                  () => result.board,
                );
              } else {
                old = located.board.cards.find((c) => c.id === request.id);
                if (!old) throw Error("组件已更改，请重试");
                const profile =
                  old.lock?.profile ||
                  findLockProfile(snapshot.root) ||
                  (await createLockProfile(password));
                const next =
                  request.mode === "remove"
                    ? await removeEncryption(old, password, snapshot.root)
                    : request.mode === "unlock"
                      ? await unlockIsolated(old, password, snapshot.root)
                      : await lockCard(old, profile, password || undefined);
                updated = replaceBoard(snapshot.root, request.path, (b) => {
                  const nextBoard = {
                    ...b,
                    cards: b.cards.map((c) => (c.id === old!.id ? next : c)),
                  };
                  return request.mode === "remove" && b.protection
                    ? inheritProtection(nextBoard, b.protection)
                    : nextBoard;
                });
                updated = {
                  ...updated,
                  lockProfile: snapshot.root.lockProfile || profile,
                };
              }
              if (currentLockRequest.current !== request) return;
              if (latestWorkspace.current.root !== snapshot.root)
                throw Error("组件已更改，请重试");
              const adopted = await localSyncCoordinator.writeAdoptedBoard(
                updated,
                snapshot.view,
                snapshot.navigation,
              );
              if (
                currentLockRequest.current !== request ||
                latestWorkspace.current.root !== snapshot.root
              )
                return;
              if (request.mode !== "unlock" && request.mode !== "copy") {
                if (old && request.mode !== "remove") forgetCard(old);
                internalCopy.current = null;
                setCopyFiles([]);
                await clearCanvasClipboard();
              }
              if (request.mode === "remove") releaseUnusedKeys(updated);
              clearCanvasUI();
              setLockRequest(null);
              // A security boundary must not be undone into an unauthenticated plaintext snapshot.
              if (request.mode === "unlock" || request.mode === "copy")
                workspace.updateRoot(updated, { preserveLayout: true });
              else restore(adopted.board, snapshot.view, snapshot.navigation);
            } finally {
              setLockBusy(false);
            }
          }}
        />
      )}
      {current?.kind === "image" && (
        <ImagePreview
          images={canvasImages(board)}
          current={current}
          onChange={setDetail}
          onClose={() => setDetail(undefined)}
          onDownload={(card) => void downloadCard(card)}
        />
      )}
      {current?.kind === "gallery" && (
        <GalleryDialog
          card={current}
          previewOpen={Boolean(galleryPreviewCurrent)}
          onUpdate={(patch) =>
            updateCards((cards) =>
              cards.map((card) =>
                card.id === current.id ? { ...card, ...patch } : card,
              ),
            )
          }
          onAddFiles={(files) => addGalleryFiles(current.id, files)}
          onOpenPreview={(imageId) =>
            setGalleryPreview({ cardId: current.id, imageId })
          }
          onDownloadAll={() => void downloadCard(current)}
          onDownloadImage={(image) =>
            download(image.blob, image.title || "image.png")
          }
          onClose={() => setDetail(undefined)}
        />
      )}
      {galleryPreviewCurrent && (
        <ImagePreview
          images={galleryPreviewImages}
          current={galleryPreviewCurrent}
          navigationLabel={tr("当前图库图片")}
          onChange={(imageId) =>
            setGalleryPreview((prev) =>
              prev ? { cardId: prev.cardId, imageId } : undefined,
            )
          }
          onClose={() => setGalleryPreview(undefined)}
          onDownload={(image) =>
            download(image.blob, image.title || "image.png")
          }
        />
      )}
      {current && DiagramEditor && (
        <DiagramEditor
          key={current.id}
          text={current.text}
          onClose={() => setDetail(undefined)}
          onSave={(text) => {
            if (text !== current.text)
              updateCards((cards) =>
                cards.map((card) =>
                  card.id === current.id
                    ? {
                        ...card,
                        text,
                        ...(card.kind === "mermaid"
                          ? { width: undefined, height: undefined }
                          : {}),
                      }
                    : card,
                ),
              );
            setDetail(undefined);
          }}
        />
      )}
      {current &&
        current.kind !== "image" &&
        current.kind !== "gallery" &&
        !DiagramEditor && (
        <ModalBackdrop>
          <div
            className={`modal detail-modal${current.kind === "file" ? " file-detail-modal" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={tr("内容详情")}
          >
            <div className="modal-heading">
              <span>{current.title}</span>
              <button
                aria-label={tr("关闭详情")}
                onClick={() => {
                  if (
                    editSession.current &&
                    editSession.current.id === current.id
                  )
                    finishEditing(current.id);
                  setDetail(undefined);
                }}
              >
                <X size={20} />
              </button>
            </div>
            {current.kind === "todo" ? (
              <div className="group-component-editor">
                <TodoEditor
                  tasks={current.tasks || []}
                  initialTask={editingTask}
                  initialOffset={editingTaskOffset}
                  onChange={(tasks) => {
                    if (editSession.current?.id === current.id) {
                      changeTodo(current.id, tasks);
                    } else {
                      updateCards((cards) =>
                        cards.map((c) =>
                          c.id === current.id ? { ...c, tasks } : c,
                        ),
                      );
                      void syncMeetingMarkdownFromTodo(current.id, tasks);
                    }
                  }}
                  onFinish={(cancelled) => {
                    finishEditing(current.id, cancelled);
                    setDetail(undefined);
                  }}
                />
              </div>
            ) : currentOfficeKind ? (
              <OfficePreview
                key={current.id}
                kind={currentOfficeKind}
                blob={current.blob}
                slidePage={current.slidePage}
                onSlideChange={(slidePage) =>
                  setBoard(
                    (board) => ({
                      ...board,
                      cards: board.cards.map((card) =>
                        card.id === current.id ? { ...card, slidePage } : card,
                      ),
                    }),
                    { recordHistory: false },
                  )
                }
                onSave={saveOfficeFile}
                onDownload={() => void downloadCard(current)}
              />
            ) : current.kind === "file" && isXlsxFile(current) ? (
              <XlsxPreview
                key={current.id}
                blob={current.blob}
                large
                onDownload={() => void downloadCard(current)}
                onSave={saveOfficeFile}
              />
            ) : current.kind === "file" && isTextFile(current) ? (
              <InlineFileEditor
                key={current.id}
                card={current}
                toolbarHost={null}
                inlineToolbar
                contacts={current.meeting ? root.contacts || [] : undefined}
                onRegisterFlush={(fn) => {
                  flushActiveEditor.current = fn;
                }}
                onChange={(patch, meta) => {
                  const { plainText, ...cardPatch } = patch;
                  if (editSession.current?.id === current.id) {
                    changeFile(current.id, patch, meta);
                  } else {
                    updateCards((cards) =>
                      cards.map((card) =>
                        card.id === current.id
                          ? { ...card, ...cardPatch }
                          : card,
                      ),
                    );
                    if (plainText !== undefined && current.meeting) {
                      syncAttachedTodosFromMarkdown(current.id, plainText);
                    }
                  }
                }}
                onUpdateMeetingMeta={
                  current.meeting
                    ? (patch) => updateMeetingMeta(current.id, patch)
                    : undefined
                }
                onGenerateMeetingTodos={
                  current.meeting
                    ? (md) => generateMeetingTodos(current.id, md)
                    : undefined
                }
                onConvertToMeeting={
                  isMarkdownFile(current) &&
                  !current.meeting &&
                  !current.locked &&
                  !current.masked
                    ? (md) => {
                        void convertMarkdownToMeeting(current.id, md);
                      }
                    : undefined
                }
                onConvertToMarkdown={
                  current.meeting && !current.locked && !current.masked
                    ? () => convertMeetingToMarkdown(current.id)
                    : undefined
                }
                onFinish={(cancelled) => {
                  finishEditing(current.id, cancelled);
                  setDetail(undefined);
                }}
                onDownload={() => void downloadCard(current)}
              />
            ) : (
              <>
                <div className="detail-content">
                  <Attachment card={current} large />
                </div>
                <div className="modal-bottom">
                  <small>{current.mime || tr("文件")}</small>
                  <button
                    className="primary"
                    onClick={() => void downloadCard(current)}
                  >
                    <Download size={15} />
                    {tr("下载原文件")}
                  </button>
                </div>
              </>
            )}
          </div>
        </ModalBackdrop>
      )}
      {applicationDraft && (
        <ApplicationDialog
          key={
            applicationDraft.id ||
            `${applicationDraft.kind}:${applicationDraft.x}:${applicationDraft.y}`
          }
          draft={applicationDraft}
          onSave={saveApplication}
          onClose={() => setApplicationDraft(undefined)}
          onSetup={() => setLauncherSetup({})}
        />
      )}
      {launcherSetup && (
        <LocalLauncherDialog
          pending={!!launcherSetup.commands}
          onClose={() => setLauncherSetup(undefined)}
          onReady={() => {
            const commands = launcherSetup.commands;
            setLauncherSetup(undefined);
            if (commands) {
              try {
                openApplicationUrl(itermUrl(commands));
              } catch (error) {
                notify(
                  error instanceof Error ? error.message : "无法打开 iTerm2",
                );
              }
            }
          }}
        />
      )}
      {confirmImport && (
        <ModalBackdrop className="modal-backdrop">
          <div
            className="modal compact"
            role="dialog"
            aria-modal="true"
            aria-label={tr("确认导入")}
          >
            <div className="modal-heading">
              <span>
                {confirmImport.workspace
                  ? tr("还原工作区备份")
                  : tr("导入画布")}
              </span>
            </div>
            <p>
              {confirmImport.workspace
                ? tr(
                    "将替换整个工作区，包含 {0} 个画布、{1} 个组件，并恢复各层视图及所在层级。",
                    workspaceCounts(confirmImport.board).canvases,
                    workspaceCounts(confirmImport.board).components,
                  )
                : tr(
                    "替换当前画布？（{0} 项）",
                    confirmImport.board.cards.length,
                  )}
            </p>
            <div className="modal-bottom">
              <button
                className="button"
                disabled={importBusy}
                onClick={() => setConfirmImport(null)}
              >
                {tr("取消")}
              </button>
              <button
                className="primary"
                disabled={importBusy}
                onClick={async () => {
                  const imported = confirmImport;
                  setImportBusy(true);
                  try {
                    if (imported.workspace) {
                      const adopted = await localSyncCoordinator.writeAdoptedBoard(
                        imported.board,
                        imported.workspace.view,
                        imported.workspace.navigation,
                      );
                      const snapshot = {
                        board: adopted.board,
                        ...imported.workspace,
                      };
                      clearCanvasUI();
                      workspace.importSnapshot(snapshot);
                      notify("工作区已完整还原");
                    } else {
                      setBoard(imported.board, { preserveLayout: true });
                      setConfirmImport(null);
                      setSelection([]);
                      setDetail(undefined);
                      fit(imported.board.cards, imported.board.groups);
                      notify("画布已导入");
                    }
                  } catch (error) {
                    notify(
                      error instanceof Error && error.message
                        ? tr(
                            "还原失败，原工作区已保留：{0}",
                            tr(error.message),
                          )
                        : "还原失败，原工作区已保留",
                    );
                  } finally {
                    setImportBusy(false);
                  }
                }}
              >
                {importBusy ? tr("正在还原…") : tr("确认替换")}
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}
      {createPreview && (
        <div
          className="creation-preview"
          aria-hidden="true"
          style={{
            left: createPreview.x - 120 * view.z,
            top: createPreview.y - 125 * view.z,
            width: 240 * view.z,
            height: 250 * view.z,
          }}
        >
          {createPreview.kind === "canvas" ? (
            <PanelsTopLeft />
          ) : createPreview.kind === "todo" ? (
            <ListTodo />
          ) : createPreview.kind === "image" ? (
            <ImagePlus />
          ) : (
            <FileText />
          )}
        </div>
      )}
    </div>,
    scheduleOpen &&
      (ready ? (
        <Suspense key="schedule-page" fallback={null}>
          <SchedulePage
            state={scheduleState}
            onChange={(next, options) => {
              workspace.updateRoot(
                (r) => ({ ...r, schedule: next }),
                options?.navigationOnly
                  ? { preserveLayout: true, recordHistory: false }
                  : undefined,
              );
            }}
            onClose={closeSchedulePage}
            onCloseStart={() => setScheduleClosing(true)}
            resolveCloseOrigin={resolveScheduleCloseOrigin}
            saveStatus={saveStatus}
            notificationPermission={notificationPermission}
            onRequestReminderPermission={requestSchedulePermission}
            now={scheduleNow}
            workspaceRoot={root}
            onEditMatter={openMatterEditor}
            onDeleteMatter={deleteMatter}
            onToggleMatterCompleted={toggleMatterCompleted}
            onMoveMatter={moveMatter}
            onReorderMatters={reorderMatters}
            onNotify={notify}
            onBeforeOpenLink={flushSave}
            onNavigateToCard={jumpToCardFromSchedule}
            revealFrom={scheduleRevealRef.current}
          />
        </Suspense>
      ) : (
        <section key="loading-schedule" className="schedule-page" role="status">
          {tr("正在读取工作区…")}
        </section>
      )),
    spotlightOpen && (
      <Suspense key="spotlight-search" fallback={null}>
        <SpotlightSearch
          root={root}
          activePath={path}
          now={scheduleNow}
          onClose={() => setSpotlightOpen(false)}
          onSelect={jumpFromSpotlight}
          onExecuteApplication={(card) => {
            setSpotlightOpen(false);
            runApplication(card);
          }}
          onOpenScheduleDate={(dateIso) => {
            setSpotlightOpen(false);
            workspace.updateRoot(
              (r) => ({
                ...r,
                schedule: {
                  ...scheduleState,
                  month: dateIso.slice(0, 7),
                  selectedDate: dateIso,
                },
              }),
              { preserveLayout: true, recordHistory: false },
            );
            openSchedulePage();
          }}
          onAddWeatherCard={(place) => {
            setSpotlightOpen(false);
            const id = uid();
            const point = center();
            const card: Card = {
              id,
              kind: "weather",
              createdAt: Date.now(),
              displayMode: "medium",
              title: "",
              text: JSON.stringify({
                city: place.name,
                latitude: place.latitude,
                longitude: place.longitude,
              }),
              color: colors[0],
              width: 310,
              height: 370,
              ...point,
            };
            setBoard((b) => ({
              ...b,
              cards: [
                ...b.cards,
                { ...card, group: containingGroup(card, b.groups) },
              ],
            }));
            setSelection([id]);
            setSelectedGroup(undefined);
          }}
          onAddCalculatorCard={(expression) => {
            setSpotlightOpen(false);
            const id = uid();
            const point = center();
            const card: Card = {
              id,
              kind: "calculator",
              createdAt: Date.now(),
              displayMode: "medium",
              title: "",
              text: JSON.stringify({ expression }),
              color: colors[0],
              width: 300,
              height: 380,
              ...point,
            };
            setBoard((b) => ({
              ...b,
              cards: [
                ...b.cards,
                { ...card, group: containingGroup(card, b.groups) },
              ],
            }));
            setSelection([id]);
            setSelectedGroup(undefined);
          }}
          onNotify={notify}
        />
      </Suspense>
    ),
    settingsDialogTab !== null && (
      <Suspense key="settings-dialog" fallback={null}>
        <SettingsDialog
          tab={settingsDialogTab}
          onTabChange={setSettingsDialogTab}
          onClose={() => setSettingsDialogTab(null)}
          viewMode={viewMode}
          onViewModeChange={changeViewMode}
          contacts={root.contacts || []}
          onContactsChange={(contacts) =>
            workspace.updateRoot(
              (r) => ({ ...r, contacts }),
              { preserveLayout: true },
            )
          }
          passwordConfigured={!!findLockProfile(root)}
          passwordVerified={hasMasterAuthorization(findLockProfile(root))}
          onPasswordSubmit={(action, password, next) =>
            managePassword(action, password, next)
          }
          onPasswordClear={() => managePassword("clear")}
        />
      </Suspense>
    ),
    matterDraft && (
      <Suspense
        key={
          matterDraft.id
            ? `matter-edit-${matterDraft.id}`
            : `matter-new-${matterDraft.x}-${matterDraft.y}`
        }
        fallback={null}
      >
        <ScheduleItemEditor
          mode="matter"
          initial={matterDraft.initial}
          now={scheduleNow}
          onSave={saveMatterDraft}
          onDelete={
            matterDraft.id
              ? () => deleteMatter(matterDraft.id!, matterDraft.path)
              : undefined
          }
          onClose={() => setMatterDraft(undefined)}
        />
      </Suspense>
    ),
    localConflict && (
      <Suspense key="local-conflict-resolver" fallback={null}>
        <ConflictResolver
          localBoard={localConflict.localBoard}
        remoteBoard={localConflict.remoteBoard}
        baseMerged={localConflict.baseMerged}
        conflicts={localConflict.conflicts}
        autoMergedCount={localConflict.autoMergedCount}
        remoteRevision={localConflict.targetVersion}
        remoteUpdatedAt={null}
        busy={false}
        onCancel={() => setLocalConflict(null)}
        onApply={async (resolvedBoard) => {
          const { board: saved } = await localSyncCoordinator.writeAdoptedBoard(
            resolvedBoard,
            latestWorkspace.current.view,
            latestWorkspace.current.navigation,
          );
          setLocalConflict(null);
          restore(
            saved,
            latestWorkspace.current.view,
            latestWorkspace.current.navigation,
          );
          setSaveStatus("已保存至本地");
          notify("已解决多页签冲突");
        }}
      />
      </Suspense>
    ),
    toastState && (
      <CanvasToast
        key="toast"
        message={toastState.message}
        tone={toastState.tone}
        action={
          copyFiles.length > 0 ? (
            <button
              className="copy-download"
              onClick={() => {
                copyFiles.forEach((c) => {
                  if (c.blob) download(c.blob, c.title);
                });
                setCopyFiles([]);
                setToastState(null);
              }}
            >
              {tr("下载原文件")}
            </button>
          ) : undefined
        }
        onClose={() => setToastState(null)}
      />
    ),
    ]}
    </CloudSyncProvider>
  );
}
function isScheduleHash(hash: string): boolean {
  return hash === "#/schedule" || hash.startsWith("#/schedule?");
}
function Router() {
  useEffect(installIconMotion, []);
  useEffect(installTooltips, []);
  useEffect(() => {
    const blockBrowserSave = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "s"
      ) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", blockBrowserSave, true);
    return () => window.removeEventListener("keydown", blockBrowserSave, true);
  }, []);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return hash.startsWith("#/s/") ? (
    <Suspense fallback={null}>
      <ShareViewer key={hash} token={hash.slice(4)} />
    </Suspense>
  ) : (
    <App scheduleOpen={isScheduleHash(hash)} />
  );
}
createRoot(document.getElementById("root")!).render(<Router />);
