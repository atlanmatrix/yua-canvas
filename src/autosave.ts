import { useEffect, useRef } from "react";
import {
  localSyncCoordinator,
  type LocalConflictSession,
} from "./localSyncCoordinator";
import { getAutosaveDebounceMs } from "./runtimeConfig";
import type { Board, View, Navigation } from "./storage";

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
  const optionsRef = useRef(options);
  optionsRef.current = options;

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
      setStatus("已保存至本地");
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
            setStatus("发现多页签冲突");
            optionsRef.current?.onConflict?.(res);
            return;
          }
          lastView.current = view;
          lastNavigation.current = navigation;
          if (res.status === "merged") {
            optionsRef.current?.onMerged?.(res.board);
          }
          setStatus("已保存至本地");
        },
        () => {
          if (active && current === revision) {
            pending = false;
            setStatus("保存失败");
          }
        },
      );
    };
    if (immediate.current) {
      immediate.current = false;
      setStatus("正在保存…");
      save(revision);
      return () => { active = false; };
    }
    const schedule = () => {
      if (!pending) return;
      clearTimeout(timer);
      const current = ++revision;
      timer = setTimeout(() => save(current), getAutosaveDebounceMs());
    };
    const move = (e: PointerEvent) => {
      if (e.buttons) schedule();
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
      window.addEventListener(event, schedule, {
        capture: true,
        passive: true,
      }),
    );
    window.addEventListener("pointermove", move, {
      capture: true,
      passive: true,
    });
    setStatus("正在保存…");
    schedule();
    return () => {
      active = false;
      clearTimeout(timer);
      events.forEach((event) =>
        window.removeEventListener(event, schedule, true),
      );
      window.removeEventListener("pointermove", move, true);
    };
  }, [board, view, ready, setStatus, navigation]);
  return () => { immediate.current = true; };
}
