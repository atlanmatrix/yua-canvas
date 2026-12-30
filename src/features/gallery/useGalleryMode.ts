import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  computeGalleryItemsBounds,
  computeGallerySpreadLayout,
  galleryUsableViewport,
  isImageFile,
  type GallerySpreadItem,
  type GalleryViewport,
} from "./galleryData";
import { cardRect } from "../canvas/geometry";
import { t as tr } from "../../shared/i18n";
import {
  MAX_CANVAS_ZOOM,
  MIN_CANVAS_ZOOM,
  type Board,
  type Card,
  type GalleryImage,
  type Rect,
  type View,
} from "../../data";
import { useAnimatedView } from "../canvas/useAnimatedView";

export type GalleryModePhase =
  | "preparing"
  | "entering"
  | "active"
  | "exiting-start"
  | "exiting";

export type GallerySession = {
  cardId: string;
  phase: GalleryModePhase;
  sourceScreenRect: Rect;
  stageViewport: GalleryViewport;
};

export type GalleryTool = "select" | "hand";

export type GalleryContextMenuState = {
  x: number;
  y: number;
  kind: "canvas" | "image";
  imageId?: string;
};

type GalleryGesture = {
  kind: "pan" | "item";
  pointerId: number;
  button?: number;
  x: number;
  y: number;
  view: View;
  moved: boolean;
  imageId?: string;
  startItemX?: number;
  startItemY?: number;
};

type RightPanGesture = {
  pointerId: number;
  x: number;
  y: number;
  moved: boolean;
};

type ItemOverride = {
  x: number;
  y: number;
  zIndex: number;
};

const ENTER_DURATION_MS = 420;
const EXIT_DURATION_MS = 360;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

function viewportRect(surface: RefObject<HTMLDivElement | null>) {
  const r = surface.current?.getBoundingClientRect();
  return {
    left: r?.left ?? 0,
    top: r?.top ?? 0,
    width: r?.width || (typeof window !== "undefined" ? window.innerWidth : 1280),
    height:
      r?.height || (typeof window !== "undefined" ? window.innerHeight : 720),
  };
}

function cardScreenRect(card: Card, mainView: View): Rect {
  const rect = cardRect(card);
  return {
    x: rect.x * mainView.z + mainView.x,
    y: rect.y * mainView.z + mainView.y,
    width: rect.width * mainView.z,
    height: rect.height * mainView.z,
  };
}

function fitGalleryBoundsToView(
  bounds: Rect,
  viewport: GalleryViewport,
  itemCount: number,
): View {
  const { topInset, availW, availH } = galleryUsableViewport(viewport);
  if (itemCount === 0) {
    return {
      z: 1,
      x: viewport.width / 2,
      y: topInset + availH / 2,
    };
  }
  const z = clamp(
    Math.min(
      availW / Math.max(1, bounds.width),
      availH / Math.max(1, bounds.height),
    ),
    MIN_CANVAS_ZOOM,
    MAX_CANVAS_ZOOM,
  );
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  return {
    z,
    x: viewport.width / 2 - cx * z,
    y: topInset + availH / 2 - cy * z,
  };
}

export function useGalleryMode({
  board,
  surface,
  mainView,
  previewOpen,
  manageOpen,
  onOpenPreview,
  onOpenManage,
  onAddFiles,
  onUpdateCard,
  onDownloadAll,
  onDownloadImage,
}: {
  board: Board;
  surface: RefObject<HTMLDivElement | null>;
  mainView: View;
  previewOpen: boolean;
  manageOpen: boolean;
  onOpenPreview: (cardId: string, imageId?: string) => void;
  onOpenManage: (cardId: string) => void;
  onAddFiles: (cardId: string, files: File[]) => void | Promise<void>;
  onUpdateCard: (cardId: string, patch: Partial<Card>) => void;
  onDownloadAll: (card: Card) => void;
  onDownloadImage: (image: GalleryImage) => void;
}) {
  const [session, setSession] = useState<GallerySession | null>(null);
  const [galleryView, setGalleryViewRaw] = useState<View>({
    x: 0,
    y: 0,
    z: 1,
  });
  const [tool, setTool] = useState<GalleryTool>("select");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [draggingId, setDraggingId] = useState<string | undefined>();
  const [dragCursor, setDragCursor] = useState(false);
  const [menu, setMenu] = useState<GalleryContextMenuState | null>(null);
  const [overrides, setOverrides] = useState<Record<string, ItemOverride>>({});

  const {
    setView: setGalleryView,
    cancelViewAnimation: cancelGalleryViewAnimation,
  } = useAnimatedView(galleryView, setGalleryViewRaw, session?.cardId || "");

  const latestBoard = useRef(board);
  latestBoard.current = board;
  const latestMainView = useRef(mainView);
  latestMainView.current = mainView;
  const latestGalleryView = useRef(galleryView);
  latestGalleryView.current = galleryView;
  const latestSession = useRef(session);
  latestSession.current = session;
  const previewOpenRef = useRef(previewOpen);
  previewOpenRef.current = previewOpen;
  const manageOpenRef = useRef(manageOpen);
  manageOpenRef.current = manageOpen;
  const onOpenPreviewRef = useRef(onOpenPreview);
  onOpenPreviewRef.current = onOpenPreview;
  const onOpenManageRef = useRef(onOpenManage);
  onOpenManageRef.current = onOpenManage;
  const onAddFilesRef = useRef(onAddFiles);
  onAddFilesRef.current = onAddFiles;
  const onUpdateCardRef = useRef(onUpdateCard);
  onUpdateCardRef.current = onUpdateCard;
  const onDownloadAllRef = useRef(onDownloadAll);
  onDownloadAllRef.current = onDownloadAll;
  const onDownloadImageRef = useRef(onDownloadImage);
  onDownloadImageRef.current = onDownloadImage;

  const gestureRef = useRef<GalleryGesture | null>(null);
  const rightPanRef = useRef<RightPanGesture | null>(null);
  const suppressRightContextRef = useRef(false);
  const transitionTimersRef = useRef<number[]>([]);
  const transitionRafsRef = useRef<number[]>([]);
  const spaceRef = useRef(false);
  const exitingRef = useRef(false);
  const topZRef = useRef(100);
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});

  const isActive = session !== null;
  const isInteractive =
    session !== null &&
    session.phase !== "exiting-start" &&
    session.phase !== "exiting";
  const touchTapsEnabled = isInteractive && !menu && !previewOpen && !manageOpen;
  const isHandTool = tool === "hand" || spaceHeld;

  const activeCard = useMemo(
    () =>
      session
        ? board.cards.find(
            (c) =>
              c.id === session.cardId &&
              c.kind === "gallery" &&
              !c.masked &&
              !c.locked,
          )
        : undefined,
    [board.cards, session],
  );
  const images = activeCard?.gallery || [];

  const baseSpread = useMemo(
    () => computeGallerySpreadLayout(images, session?.stageViewport),
    [images, session?.stageViewport],
  );

  const items = useMemo<GallerySpreadItem[]>(
    () =>
      baseSpread.items.map((item) => {
        const ov = overrides[item.id];
        return ov ? { ...item, x: ov.x, y: ov.y, zIndex: ov.zIndex } : item;
      }),
    [baseSpread.items, overrides],
  );
  const latestItems = useRef(items);
  latestItems.current = items;

  const clearTransitionTimers = () => {
    for (const id of transitionTimersRef.current) {
      window.clearTimeout(id);
    }
    for (const id of transitionRafsRef.current) {
      cancelAnimationFrame(id);
    }
    transitionTimersRef.current = [];
    transitionRafsRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearTransitionTimers();
    };
  }, []);

  const prevImagesStateRef = useRef<{ cardId?: string; count: number }>({
    count: 0,
  });
  useEffect(() => {
    const curCardId = session?.cardId;
    const prev = prevImagesStateRef.current;
    prevImagesStateRef.current = { cardId: curCardId, count: images.length };
    if (
      curCardId &&
      prev.cardId === curCardId &&
      prev.count === 0 &&
      images.length > 0
    ) {
      const vp = viewportRect(surface);
      const nextViewport = { width: vp.width, height: vp.height };
      const spread = computeGallerySpreadLayout(images, nextViewport);
      const nextView = fitGalleryBoundsToView(
        spread.bounds,
        nextViewport,
        spread.items.length,
      );
      latestGalleryView.current = nextView;
      setGalleryView(nextView);
      setSession((cur) =>
        cur && cur.cardId === curCardId
          ? { ...cur, stageViewport: nextViewport }
          : cur,
      );
    }
  }, [images, session?.cardId, setGalleryView, surface]);

  const zoomGallery = (delta: number | "reset") => {
    if (!latestSession.current) return;
    const vp = viewportRect(surface);
    setGalleryView((v) => {
      const z =
        delta === "reset"
          ? 1
          : clamp(
              Math.round((v.z + delta) * 100) / 100,
              MIN_CANVAS_ZOOM,
              MAX_CANVAS_ZOOM,
            );
      return {
        z,
        x: vp.width / 2 - ((vp.width / 2 - v.x) * z) / v.z,
        y: vp.height / 2 - ((vp.height / 2 - v.y) * z) / v.z,
      };
    });
  };

  const fitGallery = (targetItems: GallerySpreadItem[] = latestItems.current) => {
    const active = latestSession.current;
    if (!active) return;
    const vp = viewportRect(surface);
    if (!vp.width || !vp.height) return;
    const bounds = computeGalleryItemsBounds(targetItems, 12);
    cancelGalleryViewAnimation();
    const nextView = fitGalleryBoundsToView(
      bounds,
      { width: vp.width, height: vp.height },
      targetItems.length,
    );
    latestGalleryView.current = nextView;
    setGalleryView(nextView);
  };

  const enter = (card: Card) => {
    if (card.kind !== "gallery" || card.masked || card.locked) return;
    if (latestSession.current) return;
    clearTransitionTimers();
    cancelGalleryViewAnimation();
    exitingRef.current = false;

    const vp = viewportRect(surface);
    const stageViewport: GalleryViewport = {
      width: vp.width,
      height: vp.height,
    };
    const sourceScreenRect = cardScreenRect(card, latestMainView.current);
    const spread = computeGallerySpreadLayout(card.gallery || [], stageViewport);
    const targetGalleryView = fitGalleryBoundsToView(
      spread.bounds,
      stageViewport,
      spread.items.length,
    );
    const reduced = prefersReducedMotion();

    gestureRef.current = null;
    rightPanRef.current = null;
    suppressRightContextRef.current = false;
    spaceRef.current = false;
    topZRef.current = (card.gallery?.length || 0) + 10;
    setSpaceHeld(false);
    setDragCursor(false);
    setTool("select");
    setSelectedId(undefined);
    setDraggingId(undefined);
    setMenu(null);
    setOverrides({});

    latestGalleryView.current = targetGalleryView;
    setGalleryView(targetGalleryView);

    const nextSession: GallerySession = {
      cardId: card.id,
      phase: reduced ? "active" : "preparing",
      sourceScreenRect,
      stageViewport,
    };
    latestSession.current = nextSession;
    setSession(nextSession);

    if (reduced) {
      surface.current?.focus({ preventScroll: true });
      return;
    }

    const r1 = requestAnimationFrame(() => {
      const r2 = requestAnimationFrame(() => {
        setSession((cur) => (cur ? { ...cur, phase: "entering" } : cur));
        const done = window.setTimeout(() => {
          setSession((cur) => (cur ? { ...cur, phase: "active" } : cur));
          surface.current?.focus({ preventScroll: true });
        }, ENTER_DURATION_MS);
        transitionTimersRef.current.push(done);
      });
      transitionRafsRef.current.push(r2);
    });
    transitionRafsRef.current.push(r1);
  };

  const exit = () => {
    const active = latestSession.current;
    if (
      !active ||
      exitingRef.current ||
      active.phase === "exiting-start" ||
      active.phase === "exiting"
    ) {
      return;
    }
    exitingRef.current = true;
    clearTransitionTimers();
    cancelGalleryViewAnimation();

    gestureRef.current = null;
    rightPanRef.current = null;
    suppressRightContextRef.current = false;
    spaceRef.current = false;
    setSpaceHeld(false);
    setDragCursor(false);
    setDraggingId(undefined);
    setSelectedId(undefined);
    setMenu(null);

    const card = latestBoard.current.cards.find(
      (c) => c.id === active.cardId && c.kind === "gallery" && !c.masked && !c.locked,
    );
    const reduced = prefersReducedMotion();
    if (!card || reduced) {
      latestSession.current = null;
      setSession(null);
      exitingRef.current = false;
      surface.current?.focus({ preventScroll: true });
      return;
    }

    const nextSourceRect = cardScreenRect(card, latestMainView.current);
    setSession((cur) =>
      cur
        ? {
            ...cur,
            phase: "exiting-start",
            sourceScreenRect: nextSourceRect,
          }
        : cur,
    );

    const r1 = requestAnimationFrame(() => {
      setSession((cur) => (cur ? { ...cur, phase: "exiting" } : cur));
      const done = window.setTimeout(() => {
        latestSession.current = null;
        setSession(null);
        exitingRef.current = false;
        surface.current?.focus({ preventScroll: true });
      }, EXIT_DURATION_MS);
      transitionTimersRef.current.push(done);
    });
    transitionRafsRef.current.push(r1);
  };

  const forceClose = () => {
    const active = latestSession.current;
    if (!active) return;
    clearTransitionTimers();
    cancelGalleryViewAnimation();
    exitingRef.current = false;
    gestureRef.current = null;
    rightPanRef.current = null;
    suppressRightContextRef.current = false;
    spaceRef.current = false;
    setSpaceHeld(false);
    setDragCursor(false);
    setDraggingId(undefined);
    setSelectedId(undefined);
    setMenu(null);
    latestSession.current = null;
    setSession(null);
  };

  useEffect(() => {
    if (session && !activeCard) {
      forceClose();
    }
  }, [session, activeCard]);

  const resetLayout = () => {
    const vp = viewportRect(surface);
    const nextViewport: GalleryViewport = {
      width: vp.width,
      height: vp.height,
    };
    setOverrides({});
    setSession((cur) => (cur ? { ...cur, stageViewport: nextViewport } : cur));
    const spread = computeGallerySpreadLayout(images, nextViewport);
    cancelGalleryViewAnimation();
    const nextView = fitGalleryBoundsToView(
      spread.bounds,
      nextViewport,
      spread.items.length,
    );
    latestGalleryView.current = nextView;
    setGalleryView(nextView);
  };

  const openPreview = (imageId?: string) => {
    if (!activeCard) return;
    const id = imageId || selectedId || images[0]?.id;
    if (!id) return;
    setMenu(null);
    onOpenPreviewRef.current(activeCard.id, id);
  };

  const openManage = () => {
    if (!activeCard) return;
    setMenu(null);
    onOpenManageRef.current(activeCard.id);
  };

  const setCover = (imageId: string) => {
    if (!activeCard) return;
    const idx = images.findIndex((img) => img.id === imageId);
    if (idx <= 0) return;
    const next = [...images];
    const [picked] = next.splice(idx, 1);
    next.unshift(picked);
    onUpdateCardRef.current(activeCard.id, { gallery: next });
    setMenu(null);
  };

  const deleteImage = (imageId: string) => {
    if (!activeCard) return;
    const next = images.filter((img) => img.id !== imageId);
    onUpdateCardRef.current(activeCard.id, { gallery: next });
    if (selectedId === imageId) setSelectedId(undefined);
    setMenu(null);
  };

  const downloadImage = (imageId: string) => {
    const target = images.find((img) => img.id === imageId);
    if (target) onDownloadImageRef.current(target);
    setMenu(null);
  };

  const downloadAll = () => {
    if (activeCard && images.length > 0) {
      onDownloadAllRef.current(activeCard);
    }
    setMenu(null);
  };

  const addFiles = (files: File[]) => {
    if (!activeCard) return;
    const imageFiles = files.filter((file) => isImageFile(file));
    if (imageFiles.length > 0) {
      void onAddFilesRef.current(activeCard.id, imageFiles);
    }
  };

  const captureActiveSurface = (pointerId: number) => {
    try {
      if (!surface.current?.hasPointerCapture?.(pointerId)) {
        surface.current?.setPointerCapture?.(pointerId);
      }
    } catch {}
  };

  const pointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        ".floating-top, .bottom-tools, .zoom-controls, .context-menu, .gallery-mode-empty",
      )
    ) {
      return;
    }

    const modifierPan =
      e.button === 2 || (e.button === 0 && (e.ctrlKey || e.metaKey));
    if (e.button === 1 || modifierPan || (e.button === 0 && isHandTool)) {
      if (e.button === 2) {
        rightPanRef.current = {
          pointerId: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          moved: false,
        };
      }
      e.preventDefault();
      gestureRef.current = {
        kind: "pan",
        pointerId: e.pointerId,
        button: e.button,
        x: e.clientX,
        y: e.clientY,
        view: latestGalleryView.current,
        moved: false,
      };
      if (e.button !== 2) setDragCursor(true);
      return;
    }

    if (e.button !== 0) return;

    setMenu(null);
    setSelectedId(undefined);
  };

  const itemPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    imageId: string,
  ) => {
    if (!isInteractive) return;
    const modifierPan =
      e.button === 2 || (e.button === 0 && (e.ctrlKey || e.metaKey));
    if (e.button === 1 || modifierPan || (e.button === 0 && isHandTool)) {
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();
    setMenu(null);
    setSelectedId(imageId);
    const currentItem = latestItems.current.find((item) => item.id === imageId);
    if (!currentItem) return;
    const nextZ = ++topZRef.current;
    setOverrides((prev) => ({
      ...prev,
      [imageId]: {
        x: currentItem.x,
        y: currentItem.y,
        zIndex: nextZ,
      },
    }));
    gestureRef.current = {
      kind: "item",
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      view: latestGalleryView.current,
      moved: false,
      imageId,
      startItemX: currentItem.x,
      startItemY: currentItem.y,
    };
  };

  const pointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;

    if (g.kind === "pan") {
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (!g.moved && Math.hypot(dx, dy) > 4) {
        g.moved = true;
        captureActiveSurface(e.pointerId);
        if (g.button === 2 && rightPanRef.current?.pointerId === e.pointerId) {
          rightPanRef.current.moved = true;
        }
        setMenu(null);
        setDragCursor(true);
      }
      if (g.moved) {
        const nextView = {
          z: g.view.z,
          x: g.view.x + dx,
          y: g.view.y + dy,
        };
        latestGalleryView.current = nextView;
        setGalleryView(nextView);
      }
      return;
    }

    if (
      g.kind === "item" &&
      g.imageId &&
      g.startItemX !== undefined &&
      g.startItemY !== undefined
    ) {
      const dxScreen = e.clientX - g.x;
      const dyScreen = e.clientY - g.y;
      if (!g.moved && Math.hypot(dxScreen, dyScreen) < 4) return;
      if (!g.moved) {
        g.moved = true;
        captureActiveSurface(e.pointerId);
        setDraggingId(g.imageId);
        setDragCursor(true);
      }
      const nextX = Math.round(g.startItemX + dxScreen / g.view.z);
      const nextY = Math.round(g.startItemY + dyScreen / g.view.z);
      const targetId = g.imageId;
      setOverrides((prev) => ({
        ...prev,
        [targetId]: {
          x: nextX,
          y: nextY,
          zIndex: prev[targetId]?.zIndex ?? topZRef.current,
        },
      }));
    }
  };

  const pointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    setDragCursor(false);
    setDraggingId(undefined);

    if (surface.current?.hasPointerCapture?.(e.pointerId)) {
      try {
        surface.current.releasePointerCapture(e.pointerId);
      } catch {}
    }

    if (g.kind === "pan") {
      if (g.button === 2 && rightPanRef.current?.pointerId === e.pointerId) {
        if (rightPanRef.current.moved) {
          suppressRightContextRef.current = true;
        }
        rightPanRef.current = null;
      }
    }
  };

  const getRightPanGesture = () =>
    gestureRef.current?.kind === "pan" && gestureRef.current.button === 2
      ? rightPanRef.current
      : null;

  const syncRightPanView = (next: View, clientX: number, clientY: number) => {
    latestGalleryView.current = next;
    const g = gestureRef.current;
    if (g && g.kind === "pan" && g.button === 2) {
      g.view = next;
      g.x = clientX;
      g.y = clientY;
      g.moved = true;
    }
    if (rightPanRef.current) {
      rightPanRef.current.moved = true;
    }
  };

  const cancelGesture = () => {
    gestureRef.current = null;
    rightPanRef.current = null;
    setDragCursor(false);
    setDraggingId(undefined);
  };

  const consumeRightPanMenu = () => {
    if (!suppressRightContextRef.current) return false;
    suppressRightContextRef.current = false;
    return true;
  };

  const contextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    if (consumeRightPanMenu()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest(".floating-top, .bottom-tools, .zoom-controls")) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const itemEl = targetEl?.closest<HTMLElement>("[data-gallery-spread-item]");
    const itemId = itemEl?.dataset.gallerySpreadItem;
    if (itemId && images.some((img) => img.id === itemId)) {
      setSelectedId(itemId);
      setMenu({ x: e.clientX, y: e.clientY, kind: "image", imageId: itemId });
      return;
    }
    setMenu({ x: e.clientX, y: e.clientY, kind: "canvas" });
  };

  const dragOver = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };

  const dropFile = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    const files = Array.from(e.dataTransfer.files || []).filter((f) =>
      isImageFile(f),
    );
    if (files.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      addFiles(files);
    }
  };

  const handleTouchSelect = (id: string) => {
    if (!isInteractive) return;
    if (images.some((img) => img.id === id)) {
      setSelectedId(id);
    }
  };

  const handleTouchMenu = (point: { x: number; y: number }, id?: string) => {
    if (!isInteractive) return;
    if (id && images.some((img) => img.id === id)) {
      setSelectedId(id);
      setMenu({ x: point.x, y: point.y, kind: "image", imageId: id });
    } else {
      setMenu({ x: point.x, y: point.y, kind: "canvas" });
    }
  };

  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (!isInteractive || e.isComposing) return;
    if (
      previewOpenRef.current ||
      manageOpenRef.current ||
      document.querySelector('dialog:modal, [role="dialog"]:not(.settings-popover)')
    ) {
      return;
    }
    const target = e.target as HTMLElement | null;
    const inInput = !!target?.closest(
      "input, textarea, select, [contenteditable='true']",
    );

    if (e.key === " " && !inInput) {
      if (!e.repeat) {
        spaceRef.current = true;
        setSpaceHeld(true);
      }
      e.preventDefault();
      return;
    }

    if (e.key === "Escape") {
      if (inInput) return;
      e.preventDefault();
      e.stopPropagation();
      if (menu) {
        setMenu(null);
        return;
      }
      if (selectedId) {
        setSelectedId(undefined);
        return;
      }
      exit();
      return;
    }

    if (inInput) return;

    const mod = e.ctrlKey || e.metaKey;
    if (mod || e.altKey) return;

    if (e.key === "Enter" && selectedId) {
      e.preventDefault();
      openPreview(selectedId);
      return;
    }

    if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
      e.preventDefault();
      deleteImage(selectedId);
      return;
    }

    if (e.key === "v" || e.key === "V") {
      setTool("select");
    } else if (e.key === "h" || e.key === "H") {
      setTool("hand");
    } else if (e.key === "0") {
      e.preventDefault();
      fitGallery();
    } else if (e.key === "1") {
      e.preventDefault();
      zoomGallery("reset");
    } else if (e.key === "=" || e.key === "+") {
      e.preventDefault();
      zoomGallery(0.2);
    } else if (e.key === "-") {
      e.preventDefault();
      zoomGallery(-0.2);
    }
  };

  useEffect(() => {
    if (!isInteractive) return;
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " " && spaceRef.current) {
        spaceRef.current = false;
        setSpaceHeld(false);
      }
    };
    const onBlur = () => {
      if (spaceRef.current) {
        spaceRef.current = false;
        setSpaceHeld(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [isInteractive]);

  return {
    session,
    view: galleryView,
    setView: setGalleryView,
    zoom: zoomGallery,
    cancelViewAnimation: cancelGalleryViewAnimation,
    cardId: session?.cardId,
    phase: session?.phase,
    isActive,
    isInteractive,
    touchTapsEnabled,
    isHandTool,
    dragCursor,
    tool,
    setTool,
    selectedId,
    setSelectedId,
    draggingId,
    menu,
    setMenu,
    card: activeCard,
    title: activeCard?.title || tr("图库"),
    images,
    items,
    enter,
    exit,
    forceClose,
    fitGallery,
    resetLayout,
    openPreview,
    openManage,
    setCover,
    deleteImage,
    downloadImage,
    downloadAll,
    addFiles,
    pointerDown,
    itemPointerDown,
    pointerMove,
    pointerUp,
    contextMenu,
    dragOver,
    dropFile,
    getRightPanGesture,
    syncRightPanView,
    cancelGesture,
    consumeRightPanMenu,
    handleTouchSelect,
    handleTouchMenu,
  };
}

export type GalleryModeController = ReturnType<typeof useGalleryMode>;
