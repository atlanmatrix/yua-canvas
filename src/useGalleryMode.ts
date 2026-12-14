import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  computeGallerySpreadLayout,
  isImageFile,
  type GallerySpreadItem,
} from "./galleryData";
import { cardRect } from "./geometry";
import { t as tr } from "./i18n";
import {
  MAX_CANVAS_ZOOM,
  MIN_CANVAS_ZOOM,
  type Board,
  type Card,
  type GalleryImage,
  type Rect,
  type View,
} from "./storage";
import { easeOutNonlinear } from "./useAnimatedView";

export type GalleryModePhase =
  | "preparing"
  | "entering"
  | "active"
  | "exiting-start"
  | "exiting";

export type GallerySession = {
  cardId: string;
  phase: GalleryModePhase;
  origin: { x: number; y: number };
  previousView: View;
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

function fitBoundsToView(
  bounds: Rect,
  origin: { x: number; y: number },
  viewport: { width: number; height: number },
): View {
  const topInset = 84;
  const bottomInset = 108;
  const sideMargin = Math.min(72, viewport.width * 0.1);
  const availW = Math.max(160, viewport.width - sideMargin * 2);
  const availH = Math.max(160, viewport.height - topInset - bottomInset);
  const z = clamp(
    Math.min(
      availW / Math.max(1, bounds.width),
      availH / Math.max(1, bounds.height),
    ),
    MIN_CANVAS_ZOOM,
    1.25,
  );
  const worldCx = origin.x + bounds.x + bounds.width / 2;
  const worldCy = origin.y + bounds.y + bounds.height / 2;
  const screenCx = viewport.width / 2;
  const screenCy = topInset + availH / 2;
  return {
    z,
    x: screenCx - worldCx * z,
    y: screenCy - worldCy * z,
  };
}

export function useGalleryMode({
  board,
  surface,
  view,
  setView,
  animateToView,
  cancelViewAnimation,
  zoom,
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
  view: View;
  setView: Dispatch<SetStateAction<View>>;
  animateToView: (
    target: View,
    options: {
      viewport: { width: number; height: number };
      duration?: number;
      easing?: (t: number) => number;
      onComplete?: () => void;
    },
  ) => void;
  cancelViewAnimation: () => void;
  zoom: (delta: number | "reset") => void;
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
  const [tool, setTool] = useState<GalleryTool>("select");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [draggingId, setDraggingId] = useState<string | undefined>();
  const [dragCursor, setDragCursor] = useState(false);
  const [menu, setMenu] = useState<GalleryContextMenuState | null>(null);
  const [overrides, setOverrides] = useState<Record<string, ItemOverride>>({});

  const latestBoard = useRef(board);
  latestBoard.current = board;
  const latestView = useRef(view);
  latestView.current = view;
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
    () => computeGallerySpreadLayout(images),
    [images],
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

  const fitGallery = (targetItems: GallerySpreadItem[] = latestItems.current) => {
    const active = latestSession.current;
    if (!active) return;
    const vp = viewportRect(surface);
    if (!vp.width || !vp.height) return;
    const pad = 32;
    const bounds: Rect =
      targetItems.length > 0
        ? (() => {
            const minX = Math.min(...targetItems.map((i) => i.x)) - pad;
            const minY = Math.min(...targetItems.map((i) => i.y)) - pad;
            const maxX =
              Math.max(...targetItems.map((i) => i.x + i.width)) + pad;
            const maxY =
              Math.max(...targetItems.map((i) => i.y + i.height)) + pad;
            return {
              x: minX,
              y: minY,
              width: maxX - minX,
              height: maxY - minY,
            };
          })()
        : { x: -160, y: -120, width: 320, height: 240 };
    cancelViewAnimation();
    setView(
      fitBoundsToView(bounds, active.origin, {
        width: vp.width,
        height: vp.height,
      }),
    );
  };

  const enter = (card: Card) => {
    if (card.kind !== "gallery" || card.masked || card.locked) return;
    if (latestSession.current) return;
    clearTransitionTimers();
    cancelViewAnimation();
    exitingRef.current = false;

    const rect = cardRect(card);
    const origin = {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    };
    const spread = computeGallerySpreadLayout(card.gallery || []);
    const vp = viewportRect(surface);
    const targetView = fitBoundsToView(spread.bounds, origin, {
      width: vp.width,
      height: vp.height,
    });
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

    const nextSession: GallerySession = {
      cardId: card.id,
      phase: reduced ? "active" : "preparing",
      origin,
      previousView: { ...latestView.current },
    };
    latestSession.current = nextSession;
    setSession(nextSession);

    if (reduced) {
      setView(targetView);
      surface.current?.focus({ preventScroll: true });
      return;
    }

    const r1 = requestAnimationFrame(() => {
      const r2 = requestAnimationFrame(() => {
        setSession((cur) => (cur ? { ...cur, phase: "entering" } : cur));
        animateToView(targetView, {
          viewport: { width: vp.width, height: vp.height },
          duration: ENTER_DURATION_MS,
          easing: easeOutNonlinear,
        });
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
    cancelViewAnimation();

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
      setView(active.previousView);
      latestSession.current = null;
      setSession(null);
      exitingRef.current = false;
      surface.current?.focus({ preventScroll: true });
      return;
    }

    const vp = viewportRect(surface);
    setSession((cur) => (cur ? { ...cur, phase: "exiting-start" } : cur));

    const r1 = requestAnimationFrame(() => {
      setSession((cur) => (cur ? { ...cur, phase: "exiting" } : cur));
      animateToView(active.previousView, {
        viewport: { width: vp.width, height: vp.height },
        duration: EXIT_DURATION_MS,
        easing: easeOutNonlinear,
      });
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
    cancelViewAnimation();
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
    setOverrides({});
    fitGallery(baseSpread.items);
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
        view: latestView.current,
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
      view: latestView.current,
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
        setView({
          z: g.view.z,
          x: g.view.x + dx,
          y: g.view.y + dy,
        });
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
      zoom("reset");
    } else if (e.key === "=" || e.key === "+") {
      e.preventDefault();
      zoom(0.2);
    } else if (e.key === "-") {
      e.preventDefault();
      zoom(-0.2);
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
