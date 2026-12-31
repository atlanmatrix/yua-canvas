import { useLayoutEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Board, Card, View } from "../../data";
import type { CanvasToastTone } from "../../shared/CanvasToast";
import {
  useFlowchartMode,
  type FlowModeController,
} from "./useFlowchartMode";
import {
  FlowchartBottomDock,
  FlowchartModeOverlays,
  FlowchartTopActions,
  FlowchartWorldStage,
} from "./FlowchartEditor";

export type FocusModeSlots = {
  worldEl: HTMLElement | null;
  surfaceEl: HTMLElement | null;
  topActionsEl: HTMLElement | null;
  bottomDockEl: HTMLElement | null;
  mainEl: HTMLElement | null;
};

export type FocusModeUiState = {
  kind: "flowchart" | "gallery";
  isActive: boolean;
  isInteractive: boolean;
  cardId?: string;
  phase?: string;
  isHandTool: boolean;
  dragCursor: boolean;
  isConnecting: boolean;
  touchTapsEnabled: boolean;
  view?: View;
};

export type FlowchartModeHostProps = {
  initialCard: Card;
  enterSeq: number;
  board: Board;
  surface: RefObject<HTMLDivElement | null>;
  view: View;
  setView: React.Dispatch<React.SetStateAction<View>>;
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
  begin: () => void;
  end: () => void;
  zoom: (delta: number | "reset") => void;
  onSyncCard: (
    cardId: string,
    text: string,
    options?: {
      recordHistory?: boolean;
      preserveLayout?: boolean;
      title?: string;
    },
  ) => void;
  onNotify: (text: string, tone?: CanvasToastTone) => void;
  slots: FocusModeSlots;
  controllerRef: RefObject<FlowModeController | null>;
  onUiStateChange: (state: FocusModeUiState) => void;
  onExited: () => void;
};

export function FlowchartModeHost({
  initialCard,
  enterSeq,
  board,
  surface,
  view,
  setView,
  animateToView,
  cancelViewAnimation,
  begin,
  end,
  zoom,
  onSyncCard,
  onNotify,
  slots,
  controllerRef,
  onUiStateChange,
  onExited,
}: FlowchartModeHostProps) {
  const flow = useFlowchartMode({
    board,
    surface,
    view,
    setView,
    animateToView,
    cancelViewAnimation,
    begin,
    end,
    zoom,
    onSyncCard,
    onNotify,
  });
  controllerRef.current = flow;

  const enteredSeqRef = useRef<number>(-1);
  const sawActiveRef = useRef(false);
  const latestFlowRef = useRef(flow);
  latestFlowRef.current = flow;

  useLayoutEffect(() => {
    if (enteredSeqRef.current === enterSeq) return;
    enteredSeqRef.current = enterSeq;
    if (!latestFlowRef.current.isActive) sawActiveRef.current = false;
    latestFlowRef.current.enter(initialCard);
  }, [enterSeq, initialCard]);

  useLayoutEffect(() => {
    if (flow.isActive) sawActiveRef.current = true;
    onUiStateChange({
      kind: "flowchart",
      isActive: flow.isActive,
      isInteractive: flow.isInteractive,
      cardId: flow.cardId,
      phase: flow.phase,
      isHandTool: flow.isHandTool,
      dragCursor: flow.dragCursor,
      isConnecting: flow.isConnecting,
      touchTapsEnabled: flow.touchTapsEnabled,
    });
    if (sawActiveRef.current && !flow.isActive) {
      controllerRef.current = null;
      onExited();
    }
  }, [
    flow.isActive,
    flow.isInteractive,
    flow.cardId,
    flow.phase,
    flow.isHandTool,
    flow.dragCursor,
    flow.isConnecting,
    flow.touchTapsEnabled,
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

  if (!flow.isActive) return null;

  return (
    <>
      {slots.worldEl &&
        createPortal(<FlowchartWorldStage flow={flow} />, slots.worldEl)}
      {slots.topActionsEl &&
        createPortal(<FlowchartTopActions flow={flow} />, slots.topActionsEl)}
      {slots.bottomDockEl &&
        createPortal(<FlowchartBottomDock flow={flow} />, slots.bottomDockEl)}
      {slots.mainEl &&
        createPortal(<FlowchartModeOverlays flow={flow} />, slots.mainEl)}
    </>
  );
}
