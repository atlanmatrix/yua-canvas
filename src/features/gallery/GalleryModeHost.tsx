import { useLayoutEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Board, Card, GalleryImage, View } from "../../data";
import type {
  FocusModeSlots,
  FocusModeUiState,
} from "../flowchart/FlowchartModeHost";
import {
  useGalleryMode,
  type GalleryModeController,
} from "./useGalleryMode";
import {
  GalleryBottomDock,
  GalleryModeOverlays,
  GalleryTopActions,
  GalleryWorldStage,
} from "./GalleryModeView";

export type GalleryModeHostProps = {
  initialCard: Card;
  enterSeq: number;
  board: Board;
  surface: RefObject<HTMLDivElement | null>;
  mainView: View;
  previewOpen: boolean;
  manageOpen: boolean;
  onOpenPreview: (cardId: string, imageId?: string) => void;
  onOpenManage: (cardId: string) => void;
  onAddFiles: (cardId: string, files: File[]) => Promise<void>;
  onUpdateCard: (cardId: string, patch: Partial<Card>) => void;
  onDownloadAll: (card: Card) => void;
  onDownloadImage: (image: GalleryImage) => void;
  slots: FocusModeSlots;
  controllerRef: RefObject<GalleryModeController | null>;
  onUiStateChange: (state: FocusModeUiState) => void;
  onExited: () => void;
};

export function GalleryModeHost({
  initialCard,
  enterSeq,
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
  slots,
  controllerRef,
  onUiStateChange,
  onExited,
}: GalleryModeHostProps) {
  const gallery = useGalleryMode({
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
  });
  controllerRef.current = gallery;

  const enteredSeqRef = useRef<number>(-1);
  const sawActiveRef = useRef(false);
  const latestGalleryRef = useRef(gallery);
  latestGalleryRef.current = gallery;

  useLayoutEffect(() => {
    if (enteredSeqRef.current === enterSeq) return;
    enteredSeqRef.current = enterSeq;
    if (!latestGalleryRef.current.isActive) sawActiveRef.current = false;
    latestGalleryRef.current.enter(initialCard);
  }, [enterSeq, initialCard]);

  useLayoutEffect(() => {
    if (gallery.isActive) sawActiveRef.current = true;
    onUiStateChange({
      kind: "gallery",
      isActive: gallery.isActive,
      isInteractive: gallery.isInteractive,
      cardId: gallery.cardId,
      phase: gallery.phase,
      isHandTool: gallery.isHandTool,
      dragCursor: gallery.dragCursor,
      isConnecting: false,
      touchTapsEnabled: gallery.touchTapsEnabled,
      view: gallery.view,
    });
    if (sawActiveRef.current && !gallery.isActive) {
      controllerRef.current = null;
      onExited();
    }
  }, [
    gallery.isActive,
    gallery.isInteractive,
    gallery.cardId,
    gallery.phase,
    gallery.isHandTool,
    gallery.dragCursor,
    gallery.touchTapsEnabled,
    gallery.view,
    onUiStateChange,
    onExited,
    controllerRef,
  ]);

  useLayoutEffect(
    () => () => {
      controllerRef.current = null;
    },
    [controllerRef],
  );

  if (!gallery.isActive) return null;

  return (
    <>
      {slots.surfaceEl &&
        createPortal(<GalleryWorldStage gallery={gallery} />, slots.surfaceEl)}
      {slots.topActionsEl &&
        createPortal(<GalleryTopActions gallery={gallery} />, slots.topActionsEl)}
      {slots.bottomDockEl &&
        createPortal(<GalleryBottomDock gallery={gallery} />, slots.bottomDockEl)}
      {slots.mainEl &&
        createPortal(<GalleryModeOverlays gallery={gallery} />, slots.mainEl)}
    </>
  );
}
