import { useEffect, useRef, useState } from "react";
import {
  localSyncCoordinator,
  type LocalConflictSession,
} from "./localSyncCoordinator";
import { getAutosaveDebounceMs } from "../shared/runtimeConfig";
import type { Board, View, Navigation } from ".";

export type AutosaveSnapshot = {
  board: Board;
  view: View;
  navigation?: Navigation;
};

function sameSnapshot(
  a: AutosaveSnapshot | null,
  b: AutosaveSnapshot,
): boolean {
  return (
    !!a &&
    a.board === b.board &&
    a.view === b.view &&
    a.navigation === b.navigation
  );
}

export function evaluateAutosaveState(params: {
  ready: boolean;
  initialized: boolean;
  boardPersisted: boolean;
  board: Board;
  view: View;
  navigation?: Navigation;
  lastSavedView: View | undefined;
  lastSavedNavigation: Navigation | undefined;
  failedSnapshot: AutosaveSnapshot | null;
  conflictSnapshot: AutosaveSnapshot | null;
}): {
  boardAlreadySaved: boolean;
  viewOnly: boolean;
  hasPendingSave: boolean;
} {
  const boardAlreadySaved = params.boardPersisted;
  const viewOnly =
    boardAlreadySaved &&
    (params.lastSavedView !== params.view ||
      params.lastSavedNavigation !== params.navigation);
  const current: AutosaveSnapshot = {
    board: params.board,
    view: params.view,
    navigation: params.navigation,
  };
  const hasPendingSave =
    params.ready &&
    params.initialized &&
    (!boardAlreadySaved || viewOnly) &&
    !sameSnapshot(params.failedSnapshot, current) &&
    !sameSnapshot(params.conflictSnapshot, current);
  return { boardAlreadySaved, viewOnly, hasPendingSave };
}

// Canvas edits wait for input to settle unless immediate save is requested.
export function useAutosave(
  board: Board,
  view: View,
  ready: boolean,
  setStatus: (status: string) => void,
  navigation?: Navigation,
  options?: {
    onMerged?: (board: Board) => void;
    onConflict?: (session: LocalConflictSession) => void;
  },
): { hasPendingSave: boolean; markImmediate: () => void } {
  const initialized = useRef(false);
  const immediate = useRef(false);
  const initialBaseline = useRef<{ board: Board; version: number } | null>(
    null,
  );
  const lastView = useRef<View | undefined>(undefined);
  const lastNavigation = useRef<Navigation | undefined>(undefined);
  const failedSnapshot = useRef<AutosaveSnapshot | null>(null);
  const conflictSnapshot = useRef<AutosaveSnapshot | null>(null);
  const inFlightBoardSaves = useRef(0);
  const mountedRef = useRef(true);
  const [, bump] = useState(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const setStatusRef = useRef(setStatus);
  setStatusRef.current = setStatus;
  const rescheduleRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isBoardPersisted = (candidate: Board) =>
    inFlightBoardSaves.current === 0 &&
    (localSyncCoordinator.isBoardAlreadySaved(candidate) ||
      (!!initialBaseline.current &&
        initialBaseline.current.board === candidate &&
        localSyncCoordinator.getKnownVersion() ===
          initialBaseline.current.version));

  const { hasPendingSave } = evaluateAutosaveState({
    ready,
    initialized: initialized.current,
    boardPersisted: isBoardPersisted(board),
    board,
    view,
    navigation,
    lastSavedView: lastView.current,
    lastSavedNavigation: lastNavigation.current,
    failedSnapshot: failedSnapshot.current,
    conflictSnapshot: conflictSnapshot.current,
  });

  // Register global activity listeners once while ready instead of tearing down
  // and re-binding 7 capture listeners on every camera pan/zoom frame.
  useEffect(() => {
    if (!ready) return;
    const onActivity = () => {
      rescheduleRef.current?.();
    };
    const onMove = (e: PointerEvent) => {
      if (e.buttons) rescheduleRef.current?.();
    };
    const events = [
      "pointerdown",
      "pointerup",
      "pointercancel",
      "keydown",
      "input",
      "wheel",
    ];
    events.forEach((event) =>
      window.addEventListener(event, onActivity, {
        capture: true,
        passive: true,
      }),
    );
    window.addEventListener("pointermove", onMove, {
      capture: true,
      passive: true,
    });
    return () => {
      events.forEach((event) =>
        window.removeEventListener(event, onActivity, true),
      );
      window.removeEventListener("pointermove", onMove, true);
    };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    if (!initialized.current) {
      initialized.current = true;
      initialBaseline.current = {
        board,
        version: localSyncCoordinator.getKnownVersion(),
      };
      lastView.current = view;
      lastNavigation.current = navigation;
      return;
    }
    const boardAlreadySaved = isBoardPersisted(board);
    const viewOnly =
      boardAlreadySaved &&
      (lastView.current !== view || lastNavigation.current !== navigation);
    if (boardAlreadySaved && !viewOnly) {
      lastView.current = view;
      lastNavigation.current = navigation;
      failedSnapshot.current = null;
      conflictSnapshot.current = null;
      rescheduleRef.current = null;
      setStatusRef.current("已保存至本地");
      return;
    }

    failedSnapshot.current = null;
    conflictSnapshot.current = null;
    let active = true;
    let pending = true;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout>;
    const save = (current: number) => {
      const isBoardSave = !viewOnly;
      if (isBoardSave) inFlightBoardSaves.current++;
      const work = viewOnly
        ? localSyncCoordinator
            .saveViewOnly(board, view, navigation)
            .then(() => ({ status: "view-saved" as const }))
        : localSyncCoordinator.saveLocalBoardSafe(board, view, navigation);
      work.then(
        (res) => {
          if (isBoardSave) {
            inFlightBoardSaves.current = Math.max(
              0,
              inFlightBoardSaves.current - 1,
            );
          }
          if (!active || current !== revision) {
            if (mountedRef.current && inFlightBoardSaves.current === 0) {
              bump((n) => n + 1);
            }
            return;
          }
          pending = false;
          if (res.status === "conflict") {
            conflictSnapshot.current = { board, view, navigation };
            failedSnapshot.current = null;
            setStatusRef.current("发现多页签冲突");
            bump((n) => n + 1);
            optionsRef.current?.onConflict?.(res);
            return;
          }
          if (res.status !== "view-saved") {
            initialBaseline.current = null;
          }
          failedSnapshot.current = null;
          conflictSnapshot.current = null;
          lastView.current = view;
          lastNavigation.current = navigation;
          if (res.status === "merged") {
            optionsRef.current?.onMerged?.(res.board);
          }
          setStatusRef.current("已保存至本地");
          bump((n) => n + 1);
        },
        () => {
          if (isBoardSave) {
            inFlightBoardSaves.current = Math.max(
              0,
              inFlightBoardSaves.current - 1,
            );
          }
          if (!active || current !== revision) {
            if (mountedRef.current && inFlightBoardSaves.current === 0) {
              bump((n) => n + 1);
            }
            return;
          }
          pending = false;
          failedSnapshot.current = { board, view, navigation };
          setStatusRef.current("保存失败");
          bump((n) => n + 1);
        },
      );
    };
    if (immediate.current) {
      immediate.current = false;
      rescheduleRef.current = null;
      setStatusRef.current("正在保存…");
      save(revision);
      return () => {
        active = false;
      };
    }
    const schedule = () => {
      if (!pending) return;
      clearTimeout(timer);
      const current = ++revision;
      timer = setTimeout(() => save(current), getAutosaveDebounceMs());
    };
    rescheduleRef.current = schedule;
    setStatusRef.current("正在保存…");
    schedule();
    return () => {
      active = false;
      clearTimeout(timer);
      if (rescheduleRef.current === schedule) {
        rescheduleRef.current = null;
      }
    };
  }, [board, view, ready, navigation]);
  return {
    hasPendingSave,
    markImmediate: () => {
      immediate.current = true;
    },
  };
}
