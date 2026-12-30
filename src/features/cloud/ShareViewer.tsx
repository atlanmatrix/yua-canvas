import { ComponentLockDialog } from "../canvas/ComponentLock";
import { unlockIsolated } from "../../data/encryption";
import { SchedulePage } from "../schedule/SchedulePage";
import { normalizeScheduleState } from "../schedule/scheduleData";
import { CalendarDays } from "../../shared/icons";
import { PreferencesControls } from "../../shared/PreferencesControls";
import { t as tr, usePreferences } from "../../shared/i18n";
import { useEffect, useRef, useState } from "react";
import { cloudClient, serverOrigin } from "./cloud";
import { LOCAL_STORE_KEYS, removeLocalKey } from "../../data/localStore";
import {
  type Board,
  type Card,
  exportBoard,
  saveRecovery,
  saveBoard,
  readBoard,
} from "../../data";
import { cardRect } from "../canvas/geometry";
import { fitBoardRect, ReadOnlyBoardSurface } from "../canvas/ReadOnlyBoardSurface";

export function ShareViewer({ token }: { token: string }) {
  usePreferences();
  const [root, setRoot] = useState<Board>(),
    [stack, setStack] = useState<Board[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [view, setView] = useState({ x: 60, y: 90, z: 1 });
  const surface = useRef<HTMLDivElement>(null);
  const pendingCardIdRef = useRef<string | undefined>(undefined);
  const board = stack.at(-1) || root;
  const [showSchedule, setShowSchedule] = useState(false);
  const jumpToCard = (targetPath: string[], cardId: string) => {
    if (!root) return;
    const nextStack: Board[] = [];
    let cursor: Board = root;
    for (const id of targetPath) {
      const sub = cursor.cards.find(
        (c) => c.id === id && c.kind === "canvas" && c.canvas,
      );
      if (!sub?.canvas) break;
      nextStack.push(sub.canvas);
      cursor = sub.canvas;
    }
    pendingCardIdRef.current = cardId;
    setStack(nextStack);
    setShowSchedule(false);
  };
  const hasSchedule =
    !!root &&
    (Boolean(root.schedule?.items.length) ||
      (function hasMatter(b: Board): boolean {
        return b.cards.some(
          (c) =>
            c.kind === "matter" ||
            (c.kind === "canvas" && !!c.canvas && hasMatter(c.canvas)),
        );
      })(root));
  const [unlocking, setUnlocking] = useState<Card>();
  const unlockingRef = useRef(unlocking);
  unlockingRef.current = unlocking;
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let origin = "";
    try {
      const value = new URLSearchParams(location.hash.split("?")[1]).get(
        "server",
      );
      if (value) origin = serverOrigin(value);
    } catch {
      setError("服务器地址无效");
      return;
    }
    const { api, unpackCloud } = cloudClient(origin, () => controller.signal);
    api("/shares/resolve", {
      method: "POST",
      body: JSON.stringify({ token: token.split("?")[0] }),
    })
      .then((d) => unpackCloud(d.snapshot, token.split("?")[0]))
      .then((b) => {
        if (active) setRoot(b);
      })
      .catch((e) => {
        if (
          active &&
          !(e instanceof DOMException && e.name === "AbortError")
        )
          setError(e instanceof Error ? e.message : "加载失败");
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [token]);

  useEffect(() => {
    if (!board || !surface.current) return;
    if (pendingCardIdRef.current && !showSchedule) {
      const cardId = pendingCardIdRef.current;
      pendingCardIdRef.current = undefined;
      const card = board.cards.find((c) => c.id === cardId);
      if (card) {
        const r = cardRect(card);
        const viewport = surface.current.getBoundingClientRect();
        if (viewport.width > 0 && viewport.height > 0) {
          const z = Math.max(
            0.2,
            Math.min(
              1,
              (viewport.width - 120) / r.width,
              (viewport.height - 170) / r.height,
            ),
          );
          setView({
            z,
            x: viewport.width / 2 - (r.x + r.width / 2) * z,
            y: viewport.height / 2 - (r.y + r.height / 2) * z,
          });
          return;
        }
      }
    }
    if (showSchedule) return;
    const next = fitBoardRect(board, surface.current);
    if (next) setView(next);
  }, [board, showSchedule]);

  return (
    <main className="share-viewer">
      <header>
        <PreferencesControls />
        <strong>{tr("画布分享 · 只读")}</strong>
        <a href={location.pathname}>{tr("返回我的画布")}</a>
        {stack.length > 0 && (
          <button onClick={() => setStack((s) => s.slice(0, -1))}>
            {tr("返回父画布")}
          </button>
        )}
        {root && (
          <>
            {hasSchedule && (
              <button type="button" onClick={() => setShowSchedule(true)}>
                <CalendarDays size={15} aria-hidden="true" />
                <span>{tr("日程")}</span>
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => {
                if (busy) return;
                setBusy(true);
                void exportBoard(root)
                  .then((raw) => {
                    const u = URL.createObjectURL(
                      new Blob([raw], { type: "application/json" }),
                    );
                    const a = document.createElement("a");
                    a.href = u;
                    a.download = tr("分享画布.json");
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(u), 1000);
                  })
                  .catch((e) =>
                    setError(e instanceof Error ? e.message : "导出失败，请重试"),
                  )
                  .finally(() => setBusy(false));
              }}
            >
              {tr("下载快照")}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                if (
                  busy ||
                  !confirm(
                    tr("将备份当前本地工作区，并用此分享创建本地副本。继续？"),
                  )
                )
                  return;
                setBusy(true);
                void (async () => {
                  const old = await readBoard();
                  if (old) await saveRecovery(old);
                  await saveBoard(root);
                  removeLocalKey(LOCAL_STORE_KEYS.legacyCloudBaseline);
                  location.href = location.pathname;
                })().catch((e) => {
                  setError(e instanceof Error ? e.message : "导入失败");
                  setBusy(false);
                });
              }}
            >
              {tr("复制到我的画布")}
            </button>
          </>
        )}
      </header>
      {unlocking && board && (
        <ComponentLockDialog
          mode="unlock"
          onClose={() => setUnlocking(undefined)}
          onSubmit={async (password) => {
            const plain = await unlockIsolated(unlocking, password, root!);
            if (unlockingRef.current !== unlocking) return;
            const next = {
              ...board,
              cards: board.cards.map((c) =>
                c.id === unlocking.id ? plain : c,
              ),
            };
            if (stack.length) setStack((s) => [...s.slice(0, -1), next]);
            else setRoot(next);
            setUnlocking(undefined);
          }}
        />
      )}
      {error ? (
        <p role="alert">{tr(error)}</p>
      ) : !board ? (
        <p role="status">{tr("正在加载分享画布…")}</p>
      ) : (
        <ReadOnlyBoardSurface
          board={board}
          scope={"share:" + (board.id || stack.length)}
          view={view}
          onViewChange={setView}
          onEnterSubCanvas={(c) => c.canvas && setStack((s) => [...s, c.canvas!])}
          onUnlockCard={(c) => setUnlocking(c)}
          surfaceRef={surface}
        />
      )}
      {showSchedule && root && (
        <SchedulePage
          state={normalizeScheduleState(root.schedule)}
          workspaceRoot={root}
          onNavigateToCard={jumpToCard}
          onClose={() => setShowSchedule(false)}
        />
      )}
    </main>
  );
}
