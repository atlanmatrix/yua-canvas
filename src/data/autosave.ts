import { useEffect, useRef } from "react";
import {
  localSyncCoordinator,
  type LocalConflictSession,
} from "./localSyncCoordinator";
import { getAutosaveDebounceMs } from "../shared/runtimeConfig";
import type { Board, View, Navigation } from ".";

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
) {
  const initialized = useRef(false);
  const immediate = useRef(false);
  const lastView = useRef<View | undefined>(undefined);
  const lastNavigation = useRef<Navigation | undefined>(undefined);
  const lastReportedStatus = useRef<string | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const setStatusRef = useRef(setStatus);
  setStatusRef.current = setStatus;
  const rescheduleRef = useRef<(() => void) | null>(null);

  const reportStatus = (status: string) => {
    if (lastReportedStatus.current === status) return;
    lastReportedStatus.current = status;
    setStatusRef.current(status);
  };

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
      lastView.current = view;
      lastNavigation.current = navigation;
      return;
    }
    const boardAlreadySaved = localSyncCoordinator.isBoardAlreadySaved(board);
    const viewOnly =
      boardAlreadySaved &&
      (lastView.current !== view || lastNavigation.current !== navigation);
    if (boardAlreadySaved && !viewOnly) {
      lastView.current = view;
      lastNavigation.current = navigation;
      rescheduleRef.current = null;
      reportStatus("已保存至本地");
      return;
    }

    let active = true;
    let pending = true;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout>;
    const save = (current: number) => {
      const work = viewOnly
        ? localSyncCoordinator
            .saveViewOnly(board, view, navigation)
            .then(() => ({ status: "view-saved" as const }))
        : localSyncCoordinator.saveLocalBoardSafe(board, view, navigation);
      work.then(
        (res) => {
          if (!active || current !== revision) return;
          pending = false;
          if (res.status === "conflict") {
            reportStatus("发现多页签冲突");
            optionsRef.current?.onConflict?.(res);
            return;
          }
          lastView.current = view;
          lastNavigation.current = navigation;
          if (res.status === "merged") {
            optionsRef.current?.onMerged?.(res.board);
          }
          reportStatus("已保存至本地");
        },
        () => {
          if (active && current === revision) {
            pending = false;
            reportStatus("保存失败");
          }
        },
      );
    };
    if (immediate.current) {
      immediate.current = false;
      rescheduleRef.current = null;
      reportStatus("正在保存…");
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
    reportStatus("正在保存…");
    schedule();
    return () => {
      active = false;
      clearTimeout(timer);
      if (rescheduleRef.current === schedule) {
        rescheduleRef.current = null;
      }
    };
  }, [board, view, ready, navigation]);
  return () => {
    immediate.current = true;
  };
}
