import { pruneConnections } from "../features/canvas/connections";
import { updateGroupMembership } from "../features/canvas/geometry";
import { useRef, useState } from "react";
import { emptyBoard, type Board } from ".";
import { stampBoardChanges } from "../features/cloud/canvasSyncMeta";
import { rebaseBoardSnapshot } from "./historyRebase";
function normalize(board: Board, previous?: Board, layout = false): Board {
  let next = board;
  const cards = board.cards.map((card) => {
    if (card.kind !== "canvas" || !card.canvas) return card;
    const prior = previous?.cards.find((c) => c.id === card.id)?.canvas;
    if (prior === card.canvas) return card;
    const canvas = normalize(card.canvas, prior, layout && !!prior);
    return canvas === card.canvas ? card : { ...card, canvas };
  });
  if (cards.some((card, i) => card !== board.cards[i]))
    next = { ...board, cards };
  next = pruneConnections(next);
  return layout ? updateGroupMembership(next, previous) : next;
}
export function useBoardHistory(attachMeta?: (board: Board) => Board) {
  const [board, setState] = useState<Board>(emptyBoard);
  const attachMetaRef = useRef(attachMeta);
  attachMetaRef.current = attachMeta;
  const current = useRef(board),
    past = useRef<Board[]>([]),
    future = useRef<Board[]>([]),
    transaction = useRef<Board | null>(null);
  const push = (b: Board) => {
    past.current = [...past.current.slice(-99), b];
    future.current = [];
  };
  const setBoard = (
    action: Board | ((b: Board) => Board),
    options?: {
      preserveLayout?: boolean;
      recordHistory?: boolean;
      attachMeta?: boolean;
    },
  ) => {
    const previous = current.current,
      raw = typeof action === "function" ? action(previous) : action,
      normalized = normalize(
        raw,
        previous,
        !transaction.current && !options?.preserveLayout,
      );
    if (normalized === previous) return;
    const withMeta =
      !transaction.current &&
      options?.attachMeta !== false &&
      attachMetaRef.current
        ? attachMetaRef.current(normalized)
        : normalized;
    const next = transaction.current
      ? withMeta
      : stampBoardChanges(previous, withMeta);
    if (!transaction.current && options?.recordHistory !== false)
      push(previous);
    current.current = next;
    setState(next);
  };
  const begin = () => {
    if (!transaction.current) transaction.current = current.current;
  };
  const end = () => {
    if (transaction.current) {
      const start = transaction.current;
      const normalized = normalize(current.current, start, true);
      if (normalized !== start) {
        const withMeta = attachMetaRef.current
          ? attachMetaRef.current(normalized)
          : normalized;
        current.current = stampBoardChanges(start, withMeta);
        setState(current.current);
      } else {
        current.current = start;
        setState(start);
      }
      transaction.current = null;
      if (start !== current.current) push(start);
    }
  };
  const cancel = () => {
    if (!transaction.current) return;
    current.current = transaction.current;
    transaction.current = null;
    setState(current.current);
  };
  const reset = (raw: Board): Board => {
    const b = normalize(raw);
    past.current = [];
    future.current = [];
    transaction.current = null;
    current.current = b;
    setState(b);
    return b;
  };
  const adopt = (raw: Board): Board => {
    const previous = current.current;
    const b = normalize(raw);
    if (b === previous) return b;
    past.current = past.current.map((snap) =>
      rebaseBoardSnapshot(snap, previous, b),
    );
    future.current = future.current.map((snap) =>
      rebaseBoardSnapshot(snap, previous, b),
    );
    if (transaction.current) {
      transaction.current = rebaseBoardSnapshot(
        transaction.current,
        previous,
        b,
      );
    }
    current.current = b;
    setState(b);
    return b;
  };
  const undo = () => {
    end();
    const b = past.current.pop();
    if (b) {
      future.current.push(current.current);
      current.current = b;
      setState(b);
    }
  };
  const redo = () => {
    end();
    const b = future.current.pop();
    if (b) {
      past.current.push(current.current);
      current.current = b;
      setState(b);
    }
  };
  return { board, setBoard, reset, adopt, begin, end, undo, redo, cancel };
}
