import { afterEach, describe, expect, test } from "vitest";
import { evaluateAutosaveState } from "../../src/data/autosave";
import { emptyBoard, type Board, type Navigation, type View } from "../../src/data";
import { localSyncCoordinator } from "../../src/data/localSyncCoordinator";

const baseView: View = { x: 0, y: 0, zoom: 1 };
const baseNav: Navigation = { path: [], views: {} };

function makeBoard(id: string): Board {
  return {
    ...emptyBoard,
    id,
    cards: [],
    groups: [],
  };
}

afterEach(() => {
  localSyncCoordinator.init(undefined, 0);
});

describe("evaluateAutosaveState", () => {
  test("reports hasPendingSave as false before initialization or while not ready", () => {
    const board = makeBoard("a");
    expect(
      evaluateAutosaveState({
        ready: false,
        initialized: true,
        boardPersisted: false,
        board,
        view: baseView,
        navigation: baseNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: null,
        conflictSnapshot: null,
      }),
    ).toEqual({
      boardAlreadySaved: false,
      viewOnly: false,
      hasPendingSave: false,
    });

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: false,
        boardPersisted: false,
        board,
        view: baseView,
        navigation: baseNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: null,
        conflictSnapshot: null,
      }),
    ).toEqual({
      boardAlreadySaved: false,
      viewOnly: false,
      hasPendingSave: false,
    });
  });

  test("turns hasPendingSave true synchronously when boardPersisted is false (including Escape reverting to a pre-edit snapshot after draft saved)", () => {
    const edited = makeBoard("edited");
    const draft = makeBoard("draft");

    // Draft was saved to storage; now Escape reverts current board to `edited`.
    localSyncCoordinator.markBoardAdopted(draft, 2);
    expect(localSyncCoordinator.isBoardAlreadySaved(draft)).toBe(true);
    expect(localSyncCoordinator.isBoardAlreadySaved(edited)).toBe(false);

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: true,
        boardPersisted: localSyncCoordinator.isBoardAlreadySaved(edited),
        board: edited,
        view: baseView,
        navigation: baseNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: null,
        conflictSnapshot: null,
      }),
    ).toEqual({
      boardAlreadySaved: false,
      viewOnly: false,
      hasPendingSave: true,
    });
  });

  test("reports hasPendingSave true while an older board save is still in flight even if board matches a previously saved snapshot", () => {
    const saved = makeBoard("saved");
    localSyncCoordinator.markBoardAdopted(saved, 1);

    const inFlightBoardSaves = 1;
    const boardPersisted =
      inFlightBoardSaves === 0 && localSyncCoordinator.isBoardAlreadySaved(saved);

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: true,
        boardPersisted,
        board: saved,
        view: baseView,
        navigation: baseNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: null,
        conflictSnapshot: null,
      }),
    ).toEqual({
      boardAlreadySaved: false,
      viewOnly: false,
      hasPendingSave: true,
    });
  });

  test("flags viewOnly and hasPendingSave when only view or navigation changed", () => {
    const board = makeBoard("a");
    const nextView: View = { x: 10, y: 0, zoom: 1 };
    const nextNav: Navigation = { path: ["child"], views: {} };

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: true,
        boardPersisted: true,
        board,
        view: nextView,
        navigation: baseNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: null,
        conflictSnapshot: null,
      }),
    ).toEqual({
      boardAlreadySaved: true,
      viewOnly: true,
      hasPendingSave: true,
    });

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: true,
        boardPersisted: true,
        board,
        view: baseView,
        navigation: nextNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: null,
        conflictSnapshot: null,
      }),
    ).toEqual({
      boardAlreadySaved: true,
      viewOnly: true,
      hasPendingSave: true,
    });
  });

  test("suppresses hasPendingSave for matching failed or conflict snapshot until board, view, or navigation changes", () => {
    const board = makeBoard("a");
    const nextBoard = makeBoard("b");
    const nextView: View = { x: 5, y: 5, zoom: 1 };
    const nextNav: Navigation = { path: ["sub"], views: {} };
    const snap = { board, view: baseView, navigation: baseNav };

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: true,
        boardPersisted: false,
        board,
        view: baseView,
        navigation: baseNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: snap,
        conflictSnapshot: null,
      }).hasPendingSave,
    ).toBe(false);

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: true,
        boardPersisted: false,
        board,
        view: baseView,
        navigation: baseNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: null,
        conflictSnapshot: snap,
      }).hasPendingSave,
    ).toBe(false);

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: true,
        boardPersisted: false,
        board: nextBoard,
        view: baseView,
        navigation: baseNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: snap,
        conflictSnapshot: null,
      }).hasPendingSave,
    ).toBe(true);

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: true,
        boardPersisted: false,
        board,
        view: nextView,
        navigation: baseNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: null,
        conflictSnapshot: snap,
      }).hasPendingSave,
    ).toBe(true);

    expect(
      evaluateAutosaveState({
        ready: true,
        initialized: true,
        boardPersisted: false,
        board,
        view: baseView,
        navigation: nextNav,
        lastSavedView: baseView,
        lastSavedNavigation: baseNav,
        failedSnapshot: snap,
        conflictSnapshot: null,
      }).hasPendingSave,
    ).toBe(true);
  });
});

describe("localSyncCoordinator.isBoardAlreadySaved", () => {
  test("matches initialized and adopted boards and clears previous board on update", () => {
    const first = makeBoard("first");
    const second = makeBoard("second");

    localSyncCoordinator.init(first, 1);
    expect(localSyncCoordinator.isBoardAlreadySaved(first)).toBe(true);
    expect(localSyncCoordinator.isBoardAlreadySaved(second)).toBe(false);

    localSyncCoordinator.markBoardAdopted(second, 2);
    expect(localSyncCoordinator.isBoardAlreadySaved(first)).toBe(false);
    expect(localSyncCoordinator.isBoardAlreadySaved(second)).toBe(true);
  });
});
