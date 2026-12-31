import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useBoardHistory } from "./history";
import { inheritProtection } from "./encryption";
import { mergeScheduleStates, type ScheduleState } from "../features/schedule/scheduleData";
import type { WorkspaceSnapshot } from "./workspaceBackup";
import { embedBoardViews } from "./workspaceViewport";
import {
  type Board,
  type View,
  type Navigation,
  type Card,
  validView,
} from ".";
import { locateBoard } from "./canvasHierarchy";
export { locateBoard } from "./canvasHierarchy";
export const DEFAULT_VIEW: View = { x: 65, y: 55, z: 1 };
export const newBoard = (): Board => ({
  version: 1,
  id: crypto.randomUUID(),
  cards: [],
  groups: [],
});
export const canvasCard = (
  canvas: Board,
  title = "子画布",
  point = { x: 80, y: 100 },
): Card => ({
  id: crypto.randomUUID(),
  kind: "canvas",
  title,
  text: "",
  color: "#ffffff",
  width: 240,
  height: 180,
  ...point,
  createdAt: Date.now(),
  canvas,
});
export function replaceBoard(
  root: Board,
  path: string[],
  update: (board: Board) => Board,
): Board {
  if (!path.length) return update(root);
  const [id, ...rest] = path;
  const card = root.cards.find((c) => c.id === id && c.kind === "canvas");
  if (!card?.canvas) return root;
  const canvas = replaceBoard(card.canvas, rest, update);
  return canvas === card.canvas
    ? root
    : {
        ...root,
        cards: root.cards.map((c) => (c === card ? { ...c, canvas } : c)),
      };
}
export function findBoardPath(
  root: Board,
  key: string,
  path: string[] = [],
): string[] | undefined {
  if ((root.id || "") === key) return path;
  for (const card of root.cards)
    if (card.canvas) {
      const found = findBoardPath(card.canvas, key, [...path, card.id]);
      if (found) return found;
    }
}
function importedContent(board: Board, id?: string): Board {
  return {
    ...board,
    id,
    cards: board.cards.map((card) =>
      card.canvas
        ? { ...card, canvas: importedContent(card.canvas, crypto.randomUUID()) }
        : card,
    ),
  };
}
const savedView = (views: Record<string, View>, key: string) =>
  validView(views[key]) ? views[key] : DEFAULT_VIEW;
export function useCanvasWorkspace() {
  const viewRef = useRef<View>(DEFAULT_VIEW);
  const latestNavRef = useRef<Navigation>({ path: [], views: {} });
  const history = useBoardHistory((board) =>
    embedBoardViews(board, latestNavRef.current),
  );
  const [path, setPath] = useState<string[]>([]),
    [views, setViews] = useState<Record<string, View>>({}),
    [view, setViewState] = useState<View>(DEFAULT_VIEW);
  const active = useMemo(
      () => locateBoard(history.board, path),
      [history.board, path],
    ),
    key = active.board.id || "",
    previous = useRef(key);
  const pathKey = JSON.stringify(active.path);
  const navigation = useMemo<Navigation>(
    () => ({ path: active.path, views: { ...views, [key]: view } }),
    [pathKey, views, key, view],
  );
  viewRef.current = view;
  latestNavRef.current = navigation;
  const setView = useCallback<Dispatch<SetStateAction<View>>>((action) => {
    const next =
      typeof action === "function"
        ? (action as (prev: View) => View)(viewRef.current)
        : action;
    viewRef.current = next;
    latestNavRef.current = {
      path: latestNavRef.current.path,
      views: { ...latestNavRef.current.views, [previous.current]: next },
    };
    setViewState(next);
  }, []);
  useLayoutEffect(() => {
    if (previous.current !== key) {
      const prior = previous.current;
      previous.current = key;
      const nextViews = { ...views, [prior]: view };
      const nextView = savedView(views, key);
      viewRef.current = nextView;
      latestNavRef.current = {
        path: active.path,
        views: { ...nextViews, [key]: nextView },
      };
      setViews(nextViews);
      setViewState(nextView);
    }
    if (JSON.stringify(path) !== pathKey) setPath(active.path);
  }, [key, pathKey]);
  const activate = (root: Board, nextPath: string[]) => {
    const next = locateBoard(root, nextPath),
      nextKey = next.board.id || "";
    const nextViews = { ...views, [key]: view };
    const nextView = nextKey !== key ? savedView(views, nextKey) : view;
    viewRef.current = nextView;
    latestNavRef.current = {
      path: next.path,
      views: { ...nextViews, [nextKey]: nextView },
    };
    setViews(nextViews);
    setPath(next.path);
    if (nextKey !== key) setViewState(nextView);
    previous.current = nextKey;
  };
  const setBoard = (
    action: Board | ((board: Board) => Board),
    options?: { preserveLayout?: boolean; recordHistory?: boolean },
  ) =>
    history.setBoard((root) => {
      const target = findBoardPath(root, key);
      if (!target) return root;
      let hoistedSchedule: ScheduleState | undefined;
      const updated = replaceBoard(root, target, (b) => {
        let next: Board;
        if (typeof action === "function") {
          next = action(b);
        } else {
          const imported = importedContent(action, b.id);
          if (target.length === 0) {
            next = {
              ...imported,
              ...(b.schedule && !imported.schedule
                ? { schedule: b.schedule }
                : {}),
              ...(b.contacts && !imported.contacts
                ? { contacts: b.contacts }
                : {}),
              ...(b.parentCreated ? { parentCreated: true } : {}),
            };
          } else {
            hoistedSchedule = imported.schedule;
            const {
              schedule: _ignored,
              contacts: _ignoredContacts,
              activePath: _ignoredActivePath,
              ...rest
            } = imported;
            next = {
              ...rest,
              ...(b.parentCreated ? { parentCreated: true } : {}),
            };
          }
        }
        return b.protection ? inheritProtection(next, b.protection) : next;
      });
      if (hoistedSchedule && target.length > 0) {
        const merged = mergeScheduleStates([
          ...(updated.schedule ? [updated.schedule] : []),
          hoistedSchedule,
        ]);
        return merged ? { ...updated, schedule: merged } : updated;
      }
      return updated;
    }, options);
  const canCreateParent = !active.path.length && !history.board.parentCreated;
  const wrapParent = () => {
    if (!canCreateParent) return;
    const parent: Board = {
      ...newBoard(),
      parentCreated: true,
      ...(history.board.schedule ? { schedule: history.board.schedule } : {}),
      ...(history.board.contacts ? { contacts: history.board.contacts } : {}),
    };
    let updated = history.board;
    history.setBoard((root) => {
      const current = locateBoard(root, active.path);
      const {
        schedule: _childSchedule,
        contacts: _childContacts,
        activePath: _childActivePath,
        ...childBoard
      } = current.board;
      parent.cards = [
        canvasCard(childBoard, current.names.at(-1) || "画布"),
      ];
      updated = replaceBoard(root, current.path, () => parent);
      if (current.path.length)
        updated = replaceBoard(updated, current.path.slice(0, -1), (b) => ({
          ...b,
          cards: b.cards.map((c) =>
            c.id === current.path.at(-1) ? { ...c, title: "父画布" } : c,
          ),
        }));
      return updated;
    });
    activate(updated, active.path);
  };
  const restoreNavigation = (
    root: Board,
    savedView?: View,
    savedNavigation?: Navigation,
  ) => {
    const current = locateBoard(root, savedNavigation?.path || []),
      currentKey = current.board.id || "";
    const nextViews = savedNavigation?.views || {};
    const nextView =
      (JSON.stringify(current.path) ===
      JSON.stringify(savedNavigation?.path || [])
        ? savedView
        : undefined) ||
      savedNavigation?.views[currentKey] ||
      DEFAULT_VIEW;
    viewRef.current = nextView;
    latestNavRef.current = {
      path: current.path,
      views: { ...nextViews, [currentKey]: nextView },
    };
    setPath(current.path);
    setViews(nextViews);
    setViewState(nextView);
    previous.current = currentKey;
  };
  return {
    ...history,
    root: history.board,
    board: active.board,
    path: active.path,
    names: active.names,
    view,
    setView,
    navigation,
    setBoard,
    restore: (root: Board, view?: View, navigation?: Navigation): Board => {
      const normalized = history.reset(root);
      restoreNavigation(normalized, view, navigation);
      return normalized;
    },
    adoptSyncedBoard: (
      root: Board,
      view?: View,
      navigation?: Navigation,
    ): Board => {
      const normalized = history.adopt(root);
      restoreNavigation(normalized, view, navigation);
      return normalized;
    },
    importSnapshot: ({ board, view, navigation }: WorkspaceSnapshot) => {
      history.end();
      history.setBoard(board, { preserveLayout: true, attachMeta: false });
      restoreNavigation(board, view, navigation);
    },
    navigate: (next: string[]) => activate(history.board, next),
    wrapParent,
    canCreateParent,
    updateRoot: history.setBoard,
  };
}
