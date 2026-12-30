import { locateBoard } from "./canvasHierarchy";
import { protectedNavigation } from "./encryption";
import { validView, type Board, type Navigation, type View } from "./storage";

function cloneView(view: View): View {
  return { x: view.x, y: view.y, z: view.z };
}

function sameView(a?: View, b?: View): boolean {
  return (
    a === b ||
    (!!a && !!b && a.x === b.x && a.y === b.y && a.z === b.z)
  );
}

function samePath(a?: readonly string[], b?: readonly string[]): boolean {
  const pa = a || [];
  const pb = b || [];
  if (pa.length !== pb.length) return false;
  for (let i = 0; i < pa.length; i++) {
    if (pa[i] !== pb[i]) return false;
  }
  return true;
}

export function safeUnlockedPath(
  root: Board,
  rawPath: readonly string[] | undefined,
): string[] {
  if (!Array.isArray(rawPath) || !rawPath.length) return [];
  const safe: string[] = [];
  let cursor = root;
  for (const id of rawPath) {
    if (typeof id !== "string" || !id) break;
    const child = cursor.cards.find(
      (card) =>
        card.id === id &&
        card.kind === "canvas" &&
        card.canvas &&
        !card.locked &&
        !card.lock &&
        !card.inheritedLock,
    );
    if (!child?.canvas) break;
    safe.push(id);
    cursor = child.canvas;
  }
  return safe;
}

/**
 * Attach per-canvas `view` metadata (and root `activePath`) onto a board snapshot
 * without mutating unchanged sub-boards so v2 incremental sync hashes stay stable.
 */
export function embedBoardViews(
  root: Board,
  navigation: Navigation | undefined,
  activeView?: View,
): Board {
  if (!navigation && !validView(activeView)) return root;
  const safePath = safeUnlockedPath(root, navigation?.path);
  const viewsLookup: Record<string, View> = Object.create(null);
  if (navigation?.views && typeof navigation.views === "object") {
    for (const [id, v] of Object.entries(navigation.views)) {
      if (validView(v)) viewsLookup[id] = cloneView(v);
    }
  }
  if (validView(activeView) && !navigation) {
    const activeKey = locateBoard(root, safePath).board.id || "";
    viewsLookup[activeKey] = cloneView(activeView);
  }

  const visit = (board: Board, isRoot: boolean): Board => {
    let cardsChanged = false;
    const nextCards = board.cards.map((card) => {
      if (
        card.kind !== "canvas" ||
        !card.canvas ||
        card.locked ||
        card.lock ||
        card.inheritedLock
      ) {
        return card;
      }
      const nextCanvas = visit(card.canvas, false);
      if (nextCanvas === card.canvas) return card;
      cardsChanged = true;
      return { ...card, canvas: nextCanvas };
    });

    const boardKey = board.id || "";
    const candidateView = viewsLookup[boardKey];
    const nextView = candidateView ?? (validView(board.view) ? board.view : undefined);
    const viewChanged =
      candidateView !== undefined && !sameView(board.view, candidateView);

    const desiredActivePath = isRoot && safePath.length > 0 ? safePath : undefined;
    const activePathChanged = isRoot
      ? !samePath(board.activePath, desiredActivePath) ||
        (desiredActivePath === undefined && board.activePath !== undefined)
      : board.activePath !== undefined;

    if (!cardsChanged && !viewChanged && !activePathChanged) {
      return board;
    }

    const out: Board = {
      ...board,
      ...(cardsChanged ? { cards: nextCards } : {}),
    };
    if (nextView !== undefined) {
      out.view = viewChanged ? cloneView(nextView) : nextView;
    }
    if (isRoot) {
      if (desiredActivePath && desiredActivePath.length > 0) {
        out.activePath = [...desiredActivePath];
      } else {
        delete out.activePath;
      }
    } else {
      delete out.activePath;
    }
    return out;
  };

  return visit(root, true);
}

/**
 * Extract saved per-canvas `view` entries and root `activePath` from a board tree.
 */
export function extractBoardNavigation(root: Board): {
  view?: View;
  navigation?: Navigation;
} {
  const views: Record<string, View> = Object.create(null);
  let hasViews = false;

  const visit = (board: Board) => {
    if (validView(board.view)) {
      views[board.id || ""] = cloneView(board.view);
      hasViews = true;
    }
    for (const card of board.cards) {
      if (card.kind === "canvas" && card.canvas && !card.locked) {
        visit(card.canvas);
      }
    }
  };
  visit(root);

  const path = Array.isArray(root.activePath)
    ? locateBoard(root, root.activePath).path
    : [];
  if (!hasViews && path.length === 0) return {};

  const activeKey = locateBoard(root, path).board.id || "";
  const activeView = views[activeKey];
  return {
    ...(activeView ? { view: cloneView(activeView) } : {}),
    navigation: { path, views },
  };
}

/**
 * Resolve the effective viewport and navigation when adopting a remote or recovered board.
 * Synced viewport metadata overrides local navigation; legacy boards without metadata
 * preserve the current local viewport safely.
 */
export function resolveAdoptedNavigation(
  board: Board,
  currentView?: View,
  currentNavigation?: Navigation,
): { view?: View; navigation?: Navigation } {
  const embedded = extractBoardNavigation(board);
  if (!embedded.navigation) {
    return protectedNavigation(board, currentView, currentNavigation);
  }

  const mergedViews: Record<string, View> = Object.create(null);
  if (currentNavigation?.views && typeof currentNavigation.views === "object") {
    for (const [id, v] of Object.entries(currentNavigation.views)) {
      if (validView(v)) mergedViews[id] = cloneView(v);
    }
  }
  for (const [id, v] of Object.entries(embedded.navigation.views)) {
    if (validView(v)) mergedViews[id] = cloneView(v);
  }

  const path = embedded.navigation.path;
  const activeKey = locateBoard(board, path).board.id || "";
  const view =
    embedded.view ??
    mergedViews[activeKey] ??
    (validView(currentView) && samePath(path, currentNavigation?.path)
      ? cloneView(currentView)
      : { x: 65, y: 55, z: 1 });
  mergedViews[activeKey] = cloneView(view);

  return protectedNavigation(board, view, { path, views: mergedViews });
}
