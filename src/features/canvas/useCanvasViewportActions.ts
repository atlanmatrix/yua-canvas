import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import {
  groupTreeIds,
  MAX_CANVAS_ZOOM,
  MIN_CANVAS_ZOOM,
  type Board,
  type Card,
  type Group,
  type View,
} from "../../data";
import { clearCardTarget } from "../../shared/router";
import { cardStrokeWorldBounds } from "./cardPaint";
import { groupFrame } from "./CardPresentation";
import { cardRect } from "./geometry";
import { remarkBounds, strokeBounds } from "./presentation";

export type PendingCardJump = {
  path: string[];
  cardId: string;
  animate?: boolean;
  transition?: "in" | "out" | "switch";
};

export function useCanvasViewportActions({
  surface,
  board,
  path,
  view,
  setView,
  animateToView,
  ready,
  scheduleOpen,
  viewMode,
  pendingCardJump,
  setPendingCardJump,
  onSelectCard,
}: {
  surface: RefObject<HTMLDivElement | null>;
  board: Board;
  path: string[];
  view: View;
  setView: Dispatch<SetStateAction<View>>;
  animateToView: (
    target: View,
    options: {
      viewport: { width: number; height: number };
      from?: View;
      duration?: number;
      easing?: (t: number) => number;
      onComplete?: () => void;
    },
  ) => void;
  ready: boolean;
  scheduleOpen: boolean;
  viewMode: "canvas" | "tree";
  pendingCardJump?: PendingCardJump;
  setPendingCardJump: (next: PendingCardJump | undefined) => void;
  onSelectCard: (cardId: string) => void;
}) {
  const pathKey = JSON.stringify(path);

  const center = () => {
    const r = surface.current!.getBoundingClientRect();
    return {
      x: (r.width / 2 - view.x) / view.z - 120,
      y: (r.height / 2 - view.y) / view.z - 100,
    };
  };

  const zoom = (delta: number | "reset") => {
    const r = surface.current!.getBoundingClientRect();
    setView((v) => {
      const z =
        delta === "reset"
          ? 1
          : Math.min(
              MAX_CANVAS_ZOOM,
              Math.max(MIN_CANVAS_ZOOM, Math.round((v.z + delta) * 100) / 100),
            );
      return {
        z,
        x: r.width / 2 - ((r.width / 2 - v.x) * z) / v.z,
        y: r.height / 2 - ((r.height / 2 - v.y) * z) / v.z,
      };
    });
  };

  const fit = (
    cards: Card[] = board.cards,
    groups: Group[] = board.groups,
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

  useEffect(() => {
    if (
      scheduleOpen ||
      viewMode === "tree" ||
      !ready ||
      !pendingCardJump ||
      pathKey !== JSON.stringify(pendingCardJump.path)
    ) {
      return;
    }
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
    onSelectCard(card.id);
  }, [
    scheduleOpen,
    viewMode,
    ready,
    pendingCardJump,
    board,
    pathKey,
  ]);

  return { center, zoom, fit };
}
