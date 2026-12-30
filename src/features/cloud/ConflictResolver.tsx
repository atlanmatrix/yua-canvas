import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ModalBackdrop } from "../../shared/ModalBackdrop";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Link2,
  Maximize,
  PanelsTopLeft,
  Unlink,
  X,
} from "../../shared/icons";
import { locateBoard } from "../../data/canvasHierarchy";
import {
  applyConflictResolutions,
  type CanvasConflict,
  type ConflictChoice,
} from "./canvasMerge";
import { connectionGeometry } from "../canvas/connections";
import { cardRect } from "../canvas/geometry";
import { locale, t as tr } from "../../shared/i18n";
import {
  centerRectInViewport,
  fitBoardRect,
  ReadOnlyBoardSurface,
  type ConflictVisualState,
} from "../canvas/ReadOnlyBoardSurface";
import { emptyBoard, type Board, type View } from "../../data";

const DEFAULT_SPLIT_VIEW: View = { x: 40, y: 40, z: 0.9 };

function formatConflictType(type: CanvasConflict["conflictType"]): string {
  switch (type) {
    case "modify_modify":
      return tr("双方修改");
    case "modify_delete":
      return tr("本地修改 · 云端删除");
    case "delete_modify":
      return tr("本地删除 · 云端修改");
    case "add_add":
      return tr("双方新增");
    case "board_property":
      return tr("画布设置冲突");
    case "dangling_connection":
      return tr("连线目标已删除");
  }
}

function formatFieldChip(field: string): string {
  const labels: Record<string, string> = {
    text: "文本",
    title: "标题",
    position: "位置",
    size: "尺寸",
    color: "颜色",
    tasks: "待办项",
    anchors: "锚点",
    strokes: "画笔",
    attachment: "附件",
    remark: "备注",
    masked: "遮罩",
    pin: "置顶",
    pinColor: "置顶颜色",
    group: "分组",
    strokesHidden: "画笔显隐",
    lock: "加密状态",
    kind: "类型",
    canvas: "子画布",
    schedule: "日程",
  };
  return tr(labels[field] || field);
}

function describeSnapshotValue(
  value: Record<string, unknown> | null,
  entityType: CanvasConflict["entityType"],
): string {
  if (!value) return tr("（此端已删除或不存在）");
  if (entityType === "card") {
    const parts: string[] = [];
    if (value.locked) return tr("已锁定加密组件");
    if (value.title) parts.push(`${tr("标题")}: ${String(value.title)}`);
    if (value.text) {
      const text = String(value.text);
      parts.push(
        `${tr("内容")}: ${text.length > 140 ? text.slice(0, 140) + "…" : text}`,
      );
    }
    if (Array.isArray(value.tasks)) {
      const done = value.tasks.filter((t: any) => t?.done).length;
      parts.push(tr("任务 {0}/{1}", done, value.tasks.length));
    }
    if (typeof value.x === "number" && typeof value.y === "number") {
      parts.push(
        `${tr("坐标")}: (${Math.round(value.x)}, ${Math.round(value.y)})`,
      );
    }
    if (value.blobName || value.archiveFile) {
      parts.push(
        `${tr("附件")}: ${String(value.blobName || value.archiveFile)}`,
      );
    }
    return parts.join(" · ") || String(value.kind || tr("卡片"));
  }
  if (entityType === "schedule_item") {
    return [value.date, value.time, value.title].filter(Boolean).join(" · ");
  }
  if (entityType === "group") {
    return `${String(value.name || tr("分组"))}`;
  }
  if (entityType === "connection") {
    return value.label ? String(value.label) : tr("连线");
  }
  return JSON.stringify(value).slice(0, 160);
}

function getEntityBounds(
  board: Board,
  conflict: CanvasConflict,
): { x: number; y: number; width: number; height: number } | null {
  if (conflict.entityType === "card") {
    const card = board.cards.find((c) => c.id === conflict.entityId);
    return card ? cardRect(card) : null;
  }
  if (conflict.entityType === "group") {
    const group = board.groups.find((g) => g.id === conflict.entityId);
    return group?.bounds || null;
  }
  if (conflict.entityType === "connection") {
    const conn = board.connections?.find((c) => c.id === conflict.entityId);
    if (!conn) return null;
    const geom = connectionGeometry(conn, board.cards);
    const minX = Math.min(geom.from.x, geom.to.x);
    const minY = Math.min(geom.from.y, geom.to.y);
    return {
      x: minX - 40,
      y: minY - 40,
      width: Math.max(Math.abs(geom.to.x - geom.from.x) + 80, 160),
      height: Math.max(Math.abs(geom.to.y - geom.from.y) + 80, 120),
    };
  }
  return null;
}

export function ConflictResolver({
  localBoard,
  remoteBoard,
  baseMerged,
  conflicts,
  autoMergedCount,
  remoteRevision,
  remoteUpdatedAt,
  busy,
  onCancel,
  onApply,
}: {
  localBoard: Board;
  remoteBoard: Board;
  baseMerged: Board;
  conflicts: CanvasConflict[];
  autoMergedCount: number;
  remoteRevision: number;
  remoteUpdatedAt?: string | null;
  busy: boolean;
  onCancel: () => void;
  onApply: (resolvedBoard: Board) => Promise<void>;
}) {
  const [choices, setChoices] = useState<Record<string, ConflictChoice>>({});
  const [activeId, setActiveId] = useState<string>(conflicts[0]?.id || "");
  const [filter, setFilter] = useState<"all" | "pending" | "resolved">("all");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [linkViews, setLinkViews] = useState(true);
  const [boardPath, setBoardPath] = useState<string[]>(
    conflicts[0]?.boardPath || [],
  );
  const [leftView, setLeftView] = useState<View>(DEFAULT_SPLIT_VIEW);
  const [rightView, setRightView] = useState<View>(DEFAULT_SPLIT_VIEW);
  const [submitError, setSubmitError] = useState("");

  const leftSurface = useRef<HTMLDivElement>(null);
  const rightSurface = useRef<HTMLDivElement>(null);

  const localLocated = useMemo(
    () => locateBoard(localBoard, boardPath),
    [localBoard, boardPath],
  );
  const remoteLocated = useMemo(
    () => locateBoard(remoteBoard, boardPath),
    [remoteBoard, boardPath],
  );

  const localMissingSub = localLocated.matched < boardPath.length;
  const remoteMissingSub = remoteLocated.matched < boardPath.length;
  const localActiveBoard = localMissingSub ? emptyBoard : localLocated.board;
  const remoteActiveBoard = remoteMissingSub ? emptyBoard : remoteLocated.board;

  const breadcrumbs = useMemo(() => {
    const base =
      remoteLocated.names.length >= localLocated.names.length
        ? remoteLocated.names
        : localLocated.names;
    return boardPath.map((id, i) => ({
      id,
      name: base[i] || tr("子画布"),
    }));
  }, [boardPath, localLocated.names, remoteLocated.names]);

  const activeConflict = useMemo(
    () => conflicts.find((c) => c.id === activeId) || conflicts[0],
    [conflicts, activeId],
  );

  const resolvedCount = conflicts.filter((c) => !!choices[c.id]).length;
  const pendingCount = conflicts.length - resolvedCount;
  const allResolved = resolvedCount === conflicts.length;

  const visibleConflicts = useMemo(() => {
    if (filter === "pending") return conflicts.filter((c) => !choices[c.id]);
    if (filter === "resolved") return conflicts.filter((c) => !!choices[c.id]);
    return conflicts;
  }, [conflicts, choices, filter]);

  const conflictVisualMap = useMemo(() => {
    const map = new Map<string, ConflictVisualState>();
    const currentKey = JSON.stringify(boardPath);
    for (const c of conflicts) {
      if (JSON.stringify(c.boardPath) !== currentKey) continue;
      if (
        c.entityType !== "card" &&
        c.entityType !== "group" &&
        c.entityType !== "connection"
      )
        continue;
      const key = `${c.entityType}:${c.entityId}`;
      const state: ConflictVisualState =
        c.id === activeConflict?.id
          ? "active"
          : choices[c.id]
            ? "resolved"
            : "pending";
      map.set(key, state);
    }
    return map;
  }, [conflicts, boardPath, activeConflict?.id, choices]);

  const focusConflict = (conflict: CanvasConflict) => {
    setActiveId(conflict.id);
    if (JSON.stringify(conflict.boardPath) !== JSON.stringify(boardPath)) {
      setBoardPath(conflict.boardPath);
    }
    requestAnimationFrame(() => {
      const lLoc = locateBoard(localBoard, conflict.boardPath);
      const rLoc = locateBoard(remoteBoard, conflict.boardPath);
      const lBoard =
        lLoc.matched === conflict.boardPath.length ? lLoc.board : emptyBoard;
      const rBoard =
        rLoc.matched === conflict.boardPath.length ? rLoc.board : emptyBoard;
      const lRect = getEntityBounds(lBoard, conflict);
      const rRect = getEntityBounds(rBoard, conflict);
      if (leftSurface.current) {
        if (lRect) {
          setLeftView(centerRectInViewport(lRect, leftSurface.current, 1));
        } else if (rRect) {
          setLeftView(centerRectInViewport(rRect, leftSurface.current, 1));
        } else {
          const fitted = fitBoardRect(lBoard, leftSurface.current);
          if (fitted) setLeftView(fitted);
        }
      }
      if (rightSurface.current) {
        if (rRect) {
          setRightView(centerRectInViewport(rRect, rightSurface.current, 1));
        } else if (lRect) {
          setRightView(centerRectInViewport(lRect, rightSurface.current, 1));
        } else {
          const fitted = fitBoardRect(rBoard, rightSurface.current);
          if (fitted) setRightView(fitted);
        }
      }
    });
  };

  useEffect(() => {
    if (conflicts[0]) {
      focusConflict(conflicts[0]);
    }
  }, [conflicts]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onCancel]);

  const handleLeftViewChange = (next: View | ((prev: View) => View)) => {
    setLeftView((prev) => {
      const resolved = typeof next === "function" ? next(prev) : next;
      if (linkViews) setRightView(resolved);
      return resolved;
    });
  };

  const handleRightViewChange = (next: View | ((prev: View) => View)) => {
    setRightView((prev) => {
      const resolved = typeof next === "function" ? next(prev) : next;
      if (linkViews) setLeftView(resolved);
      return resolved;
    });
  };

  const fitPane = (side: "local" | "remote") => {
    if (side === "local" && leftSurface.current) {
      const next = fitBoardRect(localActiveBoard, leftSurface.current);
      if (next) handleLeftViewChange(next);
    } else if (side === "remote" && rightSurface.current) {
      const next = fitBoardRect(remoteActiveBoard, rightSurface.current);
      if (next) handleRightViewChange(next);
    }
  };

  const chooseResolution = (conflictId: string, choice: ConflictChoice) => {
    const nextChoices = { ...choices, [conflictId]: choice };
    setChoices(nextChoices);
    const nextPending = conflicts.find(
      (c) => c.id !== conflictId && !nextChoices[c.id],
    );
    if (nextPending) {
      focusConflict(nextPending);
    }
  };

  const chooseAll = (choice: "local" | "remote") => {
    const next: Record<string, ConflictChoice> = {};
    for (const c of conflicts) next[c.id] = choice;
    setChoices(next);
  };

  const stepConflict = (delta: number) => {
    if (!conflicts.length) return;
    const idx = Math.max(
      0,
      conflicts.findIndex((c) => c.id === activeConflict?.id),
    );
    const nextIdx = (idx + delta + conflicts.length) % conflicts.length;
    focusConflict(conflicts[nextIdx]);
  };

  const handleEntityClick = (
    entityType: "card" | "connection" | "group",
    entityId: string,
  ) => {
    const pathKey = JSON.stringify(boardPath);
    const match = conflicts.find(
      (c) =>
        c.entityType === entityType &&
        c.entityId === entityId &&
        JSON.stringify(c.boardPath) === pathKey,
    );
    if (match) focusConflict(match);
  };

  const applyAll = async () => {
    if (!allResolved || busy) return;
    setSubmitError("");
    try {
      const resolvedBoard = applyConflictResolutions({
        baseMerged,
        localBoard,
        remoteBoard,
        conflicts,
        choices,
      });
      await onApply(resolvedBoard);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : tr("应用冲突解决结果失败"),
      );
    }
  };

  const canKeepBoth = Boolean(
    activeConflict &&
      activeConflict.entityType === "card" &&
      activeConflict.localValue &&
      activeConflict.remoteValue,
  );

  const remoteTimeLabel = remoteUpdatedAt
    ? new Date(remoteUpdatedAt).toLocaleString(locale())
    : "";

  return createPortal(
    <ModalBackdrop className="modal-backdrop conflict-resolver-backdrop">
      <section
        className="conflict-resolver"
        role="dialog"
        aria-modal="true"
        aria-label={tr("画布冲突对比与解决")}
      >
        <header className="conflict-resolver-header">
          <div className="conflict-header-title">
            <h2>{tr("画布冲突对比与解决")}</h2>
            <span className="conflict-progress-pill" role="status">
              {tr("已解决 {0}/{1}", resolvedCount, conflicts.length)}
            </span>
            {autoMergedCount > 0 && (
              <span className="conflict-auto-pill">
                {tr("已自动合并 {0} 处", autoMergedCount)}
              </span>
            )}
          </div>

          {breadcrumbs.length > 0 && (
            <nav
              className="conflict-breadcrumbs"
              aria-label={tr("子画布层级")}
            >
              <button type="button" onClick={() => setBoardPath([])}>
                {tr("根画布")}
              </button>
              {breadcrumbs.map((b, i) => (
                <span key={b.id} className="conflict-crumb-item">
                  <span aria-hidden="true">/</span>
                  <button
                    type="button"
                    onClick={() => setBoardPath(boardPath.slice(0, i + 1))}
                  >
                    {b.name}
                  </button>
                </span>
              ))}
            </nav>
          )}

          <div className="conflict-header-actions">
            <button
              type="button"
              className={linkViews ? "is-active" : undefined}
              onClick={() => setLinkViews((v) => !v)}
              aria-pressed={linkViews}
            >
              {linkViews ? <Link2 size={15} /> : <Unlink size={15} />}
              <span>{tr("同步视图")}</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-expanded={sidebarOpen}
            >
              <PanelsTopLeft size={15} />
              <span>{sidebarOpen ? tr("收起列表") : tr("冲突列表")}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => chooseAll("local")}
            >
              {tr("全部采用本地")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => chooseAll("remote")}
            >
              {tr("全部采用云端")}
            </button>
            <button type="button" disabled={busy} onClick={onCancel}>
              <X size={15} />
              <span>{tr("取消")}</span>
            </button>
            <button
              type="button"
              className="conflict-apply-btn"
              disabled={busy || !allResolved}
              onClick={() => void applyAll()}
            >
              <Check size={15} />
              <span>
                {busy ? tr("正在同步…") : tr("应用解决结果并同步")}
              </span>
            </button>
          </div>
        </header>

        {submitError && (
          <p className="conflict-submit-error" role="alert">
            {submitError}
          </p>
        )}

        <div className="conflict-body">
          <div className="conflict-split">
            <div className="conflict-pane" data-side="local">
              <div className="conflict-pane-header">
                <strong>{tr("本地画布")}</strong>
                <button
                  type="button"
                  aria-label={tr("适应本地画布")}
                  onClick={() => fitPane("local")}
                >
                  <Maximize size={14} />
                </button>
              </div>
              <ReadOnlyBoardSurface
                board={localActiveBoard}
                scope={"conflict-local:" + boardPath.join("/")}
                view={leftView}
                onViewChange={handleLeftViewChange}
                conflictStates={conflictVisualMap}
                onEntityClick={handleEntityClick}
                onEnterSubCanvas={(card) =>
                  setBoardPath((p) => [...p, card.id])
                }
                overlayBanner={
                  localMissingSub
                    ? tr("该子画布在本地版本中已删除")
                    : undefined
                }
                surfaceRef={leftSurface}
                enableKeyboardShortcuts={false}
                markerId="conflict-local-arrow"
              />
            </div>

            <div className="conflict-pane" data-side="remote">
              <div className="conflict-pane-header">
                <strong>
                  {tr("云端画布")} · r{remoteRevision}
                  {remoteTimeLabel ? ` (${remoteTimeLabel})` : ""}
                </strong>
                <button
                  type="button"
                  aria-label={tr("适应云端画布")}
                  onClick={() => fitPane("remote")}
                >
                  <Maximize size={14} />
                </button>
              </div>
              <ReadOnlyBoardSurface
                board={remoteActiveBoard}
                scope={"conflict-remote:" + boardPath.join("/")}
                view={rightView}
                onViewChange={handleRightViewChange}
                conflictStates={conflictVisualMap}
                onEntityClick={handleEntityClick}
                onEnterSubCanvas={(card) =>
                  setBoardPath((p) => [...p, card.id])
                }
                overlayBanner={
                  remoteMissingSub
                    ? tr("该子画布在云端版本中已删除")
                    : undefined
                }
                surfaceRef={rightSurface}
                enableKeyboardShortcuts={false}
                markerId="conflict-remote-arrow"
              />
            </div>
          </div>

          {sidebarOpen && (
            <aside
              className="conflict-sidebar"
              aria-label={tr("无法自动合并的冲突点")}
            >
              <div className="conflict-sidebar-top">
                <div className="conflict-filters" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filter === "all"}
                    onClick={() => setFilter("all")}
                  >
                    {tr("全部 ({0})", conflicts.length)}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filter === "pending"}
                    onClick={() => setFilter("pending")}
                  >
                    {tr("未处理 ({0})", pendingCount)}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filter === "resolved"}
                    onClick={() => setFilter("resolved")}
                  >
                    {tr("已处理 ({0})", resolvedCount)}
                  </button>
                </div>
                <div className="conflict-step-buttons">
                  <button
                    type="button"
                    aria-label={tr("上一处冲突")}
                    onClick={() => stepConflict(-1)}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label={tr("下一处冲突")}
                    onClick={() => stepConflict(1)}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>

              <div className="conflict-list">
                {visibleConflicts.map((c) => {
                  const chosen = choices[c.id];
                  const active = c.id === activeConflict?.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={
                        "conflict-item" +
                        (active ? " is-active" : "") +
                        (chosen ? " is-resolved" : "")
                      }
                      onClick={() => focusConflict(c)}
                    >
                      <div className="conflict-item-row">
                        <span className="conflict-item-title">
                          {chosen ? (
                            <Check size={14} className="is-ok" />
                          ) : (
                            <CircleAlert size={14} className="is-warn" />
                          )}
                          <strong>{c.entityTitle || c.entityKind}</strong>
                        </span>
                        <span className="conflict-item-badge">
                          {chosen === "local"
                            ? tr("已选本地")
                            : chosen === "remote"
                              ? tr("已选云端")
                              : chosen === "both"
                                ? tr("保留两份")
                                : formatConflictType(c.conflictType)}
                        </span>
                      </div>
                      <div className="conflict-item-meta">
                        {c.boardPathNames.length > 0 && (
                          <span className="conflict-path-tag">
                            {c.boardPathNames.join(" / ")}
                          </span>
                        )}
                        {c.fields.map((f) => (
                          <span key={f} className="conflict-field-chip">
                            {formatFieldChip(f)}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>

              {activeConflict && (
                <div className="conflict-detail">
                  <header className="conflict-detail-header">
                    <strong>
                      {activeConflict.entityTitle || activeConflict.entityKind}
                    </strong>
                    <span>
                      {formatConflictType(activeConflict.conflictType)}
                    </span>
                  </header>
                  <div className="conflict-compare-boxes">
                    <div className="conflict-compare-box">
                      <span className="conflict-compare-label">
                        {tr("本地版本")}
                      </span>
                      <p>
                        {describeSnapshotValue(
                          activeConflict.localValue,
                          activeConflict.entityType,
                        )}
                      </p>
                    </div>
                    <div className="conflict-compare-box">
                      <span className="conflict-compare-label">
                        {tr("云端版本")}
                      </span>
                      <p>
                        {describeSnapshotValue(
                          activeConflict.remoteValue,
                          activeConflict.entityType,
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="conflict-choice-actions">
                    <button
                      type="button"
                      className={
                        choices[activeConflict.id] === "local"
                          ? "is-selected"
                          : undefined
                      }
                      onClick={() =>
                        chooseResolution(activeConflict.id, "local")
                      }
                    >
                      {tr("采用本地")}
                    </button>
                    <button
                      type="button"
                      className={
                        choices[activeConflict.id] === "remote"
                          ? "is-selected"
                          : undefined
                      }
                      onClick={() =>
                        chooseResolution(activeConflict.id, "remote")
                      }
                    >
                      {tr("采用云端")}
                    </button>
                    {canKeepBoth && (
                      <button
                        type="button"
                        className={
                          choices[activeConflict.id] === "both"
                            ? "is-selected"
                            : undefined
                        }
                        onClick={() =>
                          chooseResolution(activeConflict.id, "both")
                        }
                      >
                        {tr("保留两份")}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </section>
    </ModalBackdrop>,
    document.body,
  );
}
