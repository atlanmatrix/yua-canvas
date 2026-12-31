import { lazy, Suspense, type MutableRefObject } from "react";
import { ComponentLockDialog } from "./ComponentLock";
import { isMarkdownFile, isTextFile } from "./clipboard";
import {
  connectEndpoints,
  type Endpoint,
  type Reconnect,
} from "./connections";
import type { CanvasLockRequest, CanvasRemarkDraft } from "./CanvasContextMenus";
import { Attachment } from "../editors/Attachment";
import { ImagePreview, canvasImages } from "../editors/ImagePreview";
import { type FileEditorPatch } from "../editors/textFileCodec";
import { LazyInlineFileEditor } from "../editors/LazyTextFileEditor";
import { TodoEditor } from "../editors/TodoEditor";
import type { MeetingMeta } from "../schedule/meetingMinutes";
import type { ApplicationDraft } from "../tools/ApplicationDialog";
import { itermUrl, openApplicationUrl } from "../tools/localAppLauncher";
import {
  createLockProfile,
  duplicateProtected,
  findLockProfile,
  forgetCard,
  hasMasterAuthorization,
  inheritProtection,
  lockCard,
  releaseUnusedKeys,
  removeEncryption,
  unlockIsolated,
} from "../../data/encryption";
import type { Fragment } from "../../data/fragments";
import { localSyncCoordinator } from "../../data/localSyncCoordinator";
import { locateBoard, replaceBoard } from "../../data/workspace";
import {
  workspaceCounts,
  type CanvasImport,
  type WorkspaceSnapshot,
} from "../../data/workspaceBackup";
import {
  clearCanvasClipboard,
  type Board,
  type Card,
  type GalleryImage,
  type Group,
  type Navigation,
  type Task,
  type View,
} from "../../data";
import { t as tr } from "../../shared/i18n";
import { ModalBackdrop } from "../../shared/ModalBackdrop";
import { Download, X } from "../../shared/icons";

const MindMapEditor = lazy(() =>
  import("../editors/MindMapEditor").then((m) => ({
    default: m.MindMapEditor,
  })),
);
const MermaidEditor = lazy(() =>
  import("../editors/MermaidEditor").then((m) => ({
    default: m.MermaidEditor,
  })),
);
const GalleryDialog = lazy(() =>
  import("../gallery/GalleryDialog").then((m) => ({
    default: m.GalleryDialog,
  })),
);
const ApplicationDialog = lazy(() =>
  import("../tools/ApplicationDialog").then((m) => ({
    default: m.ApplicationDialog,
  })),
);
const LocalLauncherDialog = lazy(() =>
  import("../tools/LocalLauncherDialog").then((m) => ({
    default: m.LocalLauncherDialog,
  })),
);
const ConnectionTargetDialog = lazy(() =>
  import("./ConnectionTargetDialog").then((m) => ({
    default: m.ConnectionTargetDialog,
  })),
);

export type CanvasConnectionPicker = {
  from: Endpoint;
  reconnect?: Reconnect;
};

export type CanvasEditSession = {
  id: string;
  kind: "file" | "todo";
  value?: string;
  original?: string;
  tasks?: Task[];
  changed?: boolean;
  converted?: boolean;
  hasContent: boolean;
  fresh: boolean;
  keepEmpty?: boolean;
};

export type CanvasDialogsProps = {
  root: Board;
  board: Board;
  visible: Card[];
  current?: Card;
  editingTask?: string;
  editingTaskOffset?: number;
  connectionPicker?: CanvasConnectionPicker;
  remarkDraft?: CanvasRemarkDraft;
  lockRequest: CanvasLockRequest | null;
  currentLockRequest: MutableRefObject<CanvasLockRequest | null>;
  latestWorkspace: MutableRefObject<{
    root: Board;
    view: View;
    navigation: Navigation;
  }>;
  internalCopy: MutableRefObject<{
    token: string;
    fragment: Fragment;
    offset: number;
  } | null>;
  editSession: MutableRefObject<CanvasEditSession | null>;
  flushActiveEditor: MutableRefObject<(() => void) | null>;
  galleryPreviewImages: GalleryImage[];
  galleryPreviewCurrent?: GalleryImage;
  applicationDraft?: ApplicationDraft;
  launcherSetup?: { commands?: string };
  confirmImport: CanvasImport | null;
  importBusy: boolean;
  setConnectionPicker: (picker: CanvasConnectionPicker | undefined) => void;
  setRemarkDraft: (draft: CanvasRemarkDraft | undefined) => void;
  setLockRequest: (request: CanvasLockRequest | null) => void;
  setLockBusy: (busy: boolean) => void;
  setCopyFiles: (cards: Card[]) => void;
  setDetail: (id: string | undefined) => void;
  setGalleryPreview: (
    updater:
      | { cardId: string; imageId: string }
      | undefined
      | ((
          prev: { cardId: string; imageId: string } | undefined,
        ) => { cardId: string; imageId: string } | undefined),
  ) => void;
  setApplicationDraft: (draft: ApplicationDraft | undefined) => void;
  setLauncherSetup: (setup: { commands?: string } | undefined) => void;
  setConfirmImport: (value: CanvasImport | null) => void;
  setImportBusy: (busy: boolean) => void;
  setSelection: (ids: string[]) => void;
  setBoard: (
    updater: Board | ((board: Board) => Board),
    options?: { preserveLayout?: boolean },
  ) => void;
  updateCards: (updater: (cards: Card[]) => Card[]) => void;
  updateRoot: (root: Board, options?: { preserveLayout?: boolean }) => void;
  importSnapshot: (snapshot: WorkspaceSnapshot) => void;
  restore: (board: Board, view: View, navigation: Navigation) => void;
  clearCanvasUI: () => void;
  download: (blob: Blob, name: string) => void;
  downloadCard: (card: Card) => Promise<void>;
  addGalleryFiles: (cardId: string, files: File[]) => Promise<void>;
  finishEditing: (id: string, cancelled?: boolean) => void;
  changeTodo: (id: string, tasks: Task[]) => void;
  syncMeetingMarkdownFromTodo: (id: string, tasks: Task[]) => Promise<void>;
  changeFile: (
    id: string,
    patch: FileEditorPatch,
    meta: { changed: boolean; hasContent: boolean },
  ) => void;
  syncAttachedTodosFromMarkdown: (id: string, plainText: string) => void;
  updateMeetingMeta: (id: string, patch: Partial<MeetingMeta>) => void;
  generateMeetingTodos: (id: string, md: string) => void;
  convertMarkdownToMeeting: (id: string, md?: string) => Promise<void>;
  convertMeetingToMarkdown: (id: string) => void;
  saveApplication: (text: string) => void;
  fit: (cards?: Card[], groups?: Group[]) => void;
  notify: (message: string) => void;
};

export function CanvasDialogs({
  root,
  board,
  visible,
  current,
  editingTask,
  editingTaskOffset,
  connectionPicker,
  remarkDraft,
  lockRequest,
  currentLockRequest,
  latestWorkspace,
  internalCopy,
  editSession,
  flushActiveEditor,
  galleryPreviewImages,
  galleryPreviewCurrent,
  applicationDraft,
  launcherSetup,
  confirmImport,
  importBusy,
  setConnectionPicker,
  setRemarkDraft,
  setLockRequest,
  setLockBusy,
  setCopyFiles,
  setDetail,
  setGalleryPreview,
  setApplicationDraft,
  setLauncherSetup,
  setConfirmImport,
  setImportBusy,
  setSelection,
  setBoard,
  updateCards,
  updateRoot,
  importSnapshot,
  restore,
  clearCanvasUI,
  download,
  downloadCard,
  addGalleryFiles,
  finishEditing,
  changeTodo,
  syncMeetingMarkdownFromTodo,
  changeFile,
  syncAttachedTodosFromMarkdown,
  updateMeetingMeta,
  generateMeetingTodos,
  convertMarkdownToMeeting,
  convertMeetingToMarkdown,
  saveApplication,
  fit,
  notify,
}: CanvasDialogsProps) {
  const DiagramEditor =
    current && (current.kind === "mermaid" || current.kind === "mindmap")
      ? {
          mermaid: MermaidEditor,
          mindmap: MindMapEditor,
        }[current.kind]
      : undefined;

  return (
    <>
      {connectionPicker && (
        <Suspense fallback={null}>
          <ConnectionTargetDialog
            cards={visible}
            from={connectionPicker.from}
            connections={board.connections}
            reconnect={connectionPicker.reconnect}
            onClose={() => setConnectionPicker(undefined)}
            onConnect={(target) => {
              setBoard((b) =>
                connectEndpoints(
                  b,
                  connectionPicker.from,
                  target,
                  connectionPicker.reconnect,
                ),
              );
              setConnectionPicker(undefined);
            }}
          />
        </Suspense>
      )}
      {remarkDraft && (
        <ModalBackdrop className="modal-backdrop">
          <form
            className="modal compact"
            role="dialog"
            aria-modal="true"
            aria-label={tr("编辑备注")}
            onSubmit={(e) => {
              e.preventDefault();
              const { id, kind, text } = remarkDraft;
              setBoard(
                (b) => ({
                  ...b,
                  cards:
                    kind === "card"
                      ? b.cards.map((c) =>
                          c.id === id ? { ...c, remark: text || undefined } : c,
                        )
                      : b.cards,
                  groups:
                    kind === "group"
                      ? b.groups.map((g) =>
                          g.id === id ? { ...g, remark: text || undefined } : g,
                        )
                      : b.groups,
                }),
                { preserveLayout: true },
              );
              setRemarkDraft(undefined);
            }}
          >
            <div className="modal-heading">
              <span>{tr("备注")}</span>
              <button
                type="button"
                aria-label={tr("关闭备注")}
                onClick={() => setRemarkDraft(undefined)}
              >
                <X size={20} />
              </button>
            </div>
            <textarea
              autoFocus
              aria-label={tr("备注内容")}
              className="remark-editor"
              maxLength={10000}
              value={remarkDraft.text}
              onChange={(e) =>
                setRemarkDraft({ ...remarkDraft, text: e.target.value })
              }
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setRemarkDraft(undefined);
                }
              }}
            />
            <div className="modal-bottom">
              <button
                type="button"
                onClick={() => setRemarkDraft({ ...remarkDraft, text: "" })}
              >
                {tr("清空")}
              </button>
              <button className="primary">{tr("保存备注")}</button>
            </div>
          </form>
        </ModalBackdrop>
      )}
      {lockRequest && (
        <ComponentLockDialog
          key={lockRequest.mode + ":" + (lockRequest.id || "copy")}
          mode={lockRequest.mode}
          automatic={
            (lockRequest.mode === "lock" || lockRequest.mode === "relock") &&
            hasMasterAuthorization(
              locateBoard(root, lockRequest.path).board.cards.find(
                (c) => c.id === lockRequest.id,
              )?.lock?.profile || findLockProfile(root),
            )
          }
          inherited={!!locateBoard(root, lockRequest.path).board.protection}
          first={lockRequest.mode === "lock" && !findLockProfile(root)}
          onClose={() => setLockRequest(null)}
          onSubmit={async (password) => {
            setLockBusy(true);
            try {
              const request = lockRequest;
              const snapshot = latestWorkspace.current;
              const located = locateBoard(snapshot.root, request.path);
              if (JSON.stringify(located.path) !== JSON.stringify(request.path))
                throw Error("组件已更改，请重试");
              let updated: Board;
              let old: Card | undefined;
              if (request.mode === "copy" && request.fragment) {
                const result = await duplicateProtected(
                  located.board,
                  request.fragment,
                  request.offset || 30,
                  password,
                );
                updated = replaceBoard(
                  snapshot.root,
                  request.path,
                  () => result.board,
                );
              } else {
                old = located.board.cards.find((c) => c.id === request.id);
                if (!old) throw Error("组件已更改，请重试");
                const profile =
                  old.lock?.profile ||
                  findLockProfile(snapshot.root) ||
                  (await createLockProfile(password));
                const next =
                  request.mode === "remove"
                    ? await removeEncryption(old, password, snapshot.root)
                    : request.mode === "unlock"
                      ? await unlockIsolated(old, password, snapshot.root)
                      : await lockCard(old, profile, password || undefined);
                updated = replaceBoard(snapshot.root, request.path, (b) => {
                  const nextBoard = {
                    ...b,
                    cards: b.cards.map((c) => (c.id === old!.id ? next : c)),
                  };
                  return request.mode === "remove" && b.protection
                    ? inheritProtection(nextBoard, b.protection)
                    : nextBoard;
                });
                updated = {
                  ...updated,
                  lockProfile: snapshot.root.lockProfile || profile,
                };
              }
              if (currentLockRequest.current !== request) return;
              if (latestWorkspace.current.root !== snapshot.root)
                throw Error("组件已更改，请重试");
              const adopted = await localSyncCoordinator.writeAdoptedBoard(
                updated,
                snapshot.view,
                snapshot.navigation,
              );
              if (
                currentLockRequest.current !== request ||
                latestWorkspace.current.root !== snapshot.root
              )
                return;
              if (request.mode !== "unlock" && request.mode !== "copy") {
                if (old && request.mode !== "remove") forgetCard(old);
                internalCopy.current = null;
                setCopyFiles([]);
                await clearCanvasClipboard();
              }
              if (request.mode === "remove") releaseUnusedKeys(updated);
              clearCanvasUI();
              setLockRequest(null);
              // A security boundary must not be undone into an unauthenticated plaintext snapshot.
              if (request.mode === "unlock" || request.mode === "copy")
                updateRoot(updated, { preserveLayout: true });
              else restore(adopted.board, snapshot.view, snapshot.navigation);
            } finally {
              setLockBusy(false);
            }
          }}
        />
      )}
      {current?.kind === "image" && (
        <ImagePreview
          images={canvasImages(board)}
          current={current}
          onChange={setDetail}
          onClose={() => setDetail(undefined)}
          onDownload={(card) => void downloadCard(card)}
        />
      )}
      {current?.kind === "gallery" && (
        <Suspense fallback={null}>
          <GalleryDialog
            card={current}
            previewOpen={Boolean(galleryPreviewCurrent)}
            onUpdate={(patch) =>
              updateCards((cards) =>
                cards.map((card) =>
                  card.id === current.id ? { ...card, ...patch } : card,
                ),
              )
            }
            onAddFiles={(files) => addGalleryFiles(current.id, files)}
            onOpenPreview={(imageId) =>
              setGalleryPreview({ cardId: current.id, imageId })
            }
            onDownloadAll={() => void downloadCard(current)}
            onDownloadImage={(image) =>
              download(image.blob, image.title || "image.png")
            }
            onClose={() => setDetail(undefined)}
          />
        </Suspense>
      )}
      {galleryPreviewCurrent && (
        <ImagePreview
          images={galleryPreviewImages}
          current={galleryPreviewCurrent}
          navigationLabel={tr("当前图库图片")}
          onChange={(imageId) =>
            setGalleryPreview((prev) =>
              prev ? { cardId: prev.cardId, imageId } : undefined,
            )
          }
          onClose={() => setGalleryPreview(undefined)}
          onDownload={(image) =>
            download(image.blob, image.title || "image.png")
          }
        />
      )}
      {current && DiagramEditor && (
        <Suspense fallback={null}>
          <DiagramEditor
            key={current.id}
            text={current.text}
            onClose={() => setDetail(undefined)}
            onSave={(text) => {
              if (text !== current.text)
                updateCards((cards) =>
                  cards.map((card) =>
                    card.id === current.id
                      ? {
                          ...card,
                          text,
                          ...(card.kind === "mermaid"
                            ? { width: undefined, height: undefined }
                            : {}),
                        }
                      : card,
                  ),
                );
              setDetail(undefined);
            }}
          />
        </Suspense>
      )}
      {current &&
        current.kind !== "image" &&
        current.kind !== "gallery" &&
        !DiagramEditor && (
          <ModalBackdrop>
            <div
              className={`modal detail-modal${current.kind === "file" ? " file-detail-modal" : ""}`}
              role="dialog"
              aria-modal="true"
              aria-label={tr("内容详情")}
            >
              <div className="modal-heading">
                <span>{current.title}</span>
                <button
                  aria-label={tr("关闭详情")}
                  onClick={() => {
                    if (
                      editSession.current &&
                      editSession.current.id === current.id
                    )
                      finishEditing(current.id);
                    setDetail(undefined);
                  }}
                >
                  <X size={20} />
                </button>
              </div>
              {current.kind === "todo" ? (
                <div className="group-component-editor">
                  <TodoEditor
                    tasks={current.tasks || []}
                    initialTask={editingTask}
                    initialOffset={editingTaskOffset}
                    onChange={(tasks) => {
                      if (editSession.current?.id === current.id) {
                        changeTodo(current.id, tasks);
                      } else {
                        updateCards((cards) =>
                          cards.map((c) =>
                            c.id === current.id ? { ...c, tasks } : c,
                          ),
                        );
                        void syncMeetingMarkdownFromTodo(current.id, tasks);
                      }
                    }}
                    onFinish={(cancelled) => {
                      finishEditing(current.id, cancelled);
                      setDetail(undefined);
                    }}
                  />
                </div>
              ) : current.kind === "file" && isTextFile(current) ? (
                <Suspense fallback={null}>
                  <LazyInlineFileEditor
                    key={current.id}
                    card={current}
                    toolbarHost={null}
                    inlineToolbar
                    contacts={current.meeting ? root.contacts || [] : undefined}
                    onRegisterFlush={(fn) => {
                      flushActiveEditor.current = fn;
                    }}
                    onChange={(patch, meta) => {
                      const { plainText, ...cardPatch } = patch;
                      if (editSession.current?.id === current.id) {
                        changeFile(current.id, patch, meta);
                      } else {
                        updateCards((cards) =>
                          cards.map((card) =>
                            card.id === current.id
                              ? { ...card, ...cardPatch }
                              : card,
                          ),
                        );
                        if (plainText !== undefined && current.meeting) {
                          syncAttachedTodosFromMarkdown(current.id, plainText);
                        }
                      }
                    }}
                    onUpdateMeetingMeta={
                      current.meeting
                        ? (patch) => updateMeetingMeta(current.id, patch)
                        : undefined
                    }
                    onGenerateMeetingTodos={
                      current.meeting
                        ? (md) => generateMeetingTodos(current.id, md)
                        : undefined
                    }
                    onConvertToMeeting={
                      isMarkdownFile(current) &&
                      !current.meeting &&
                      !current.locked &&
                      !current.masked
                        ? (md) => {
                            void convertMarkdownToMeeting(current.id, md);
                          }
                        : undefined
                    }
                    onConvertToMarkdown={
                      current.meeting && !current.locked && !current.masked
                        ? () => convertMeetingToMarkdown(current.id)
                        : undefined
                    }
                    onFinish={(cancelled) => {
                      finishEditing(current.id, cancelled);
                      setDetail(undefined);
                    }}
                    onDownload={() => void downloadCard(current)}
                  />
                </Suspense>
              ) : (
                <>
                  <div className="detail-content">
                    <Attachment card={current} large />
                  </div>
                  <div className="modal-bottom">
                    <small>{current.mime || tr("文件")}</small>
                    <button
                      className="primary"
                      onClick={() => void downloadCard(current)}
                    >
                      <Download size={15} />
                      {tr("下载原文件")}
                    </button>
                  </div>
                </>
              )}
            </div>
          </ModalBackdrop>
        )}
      {applicationDraft && (
        <Suspense fallback={null}>
          <ApplicationDialog
            key={
              applicationDraft.id ||
              `${applicationDraft.kind}:${applicationDraft.x}:${applicationDraft.y}`
            }
            draft={applicationDraft}
            onSave={saveApplication}
            onClose={() => setApplicationDraft(undefined)}
            onSetup={() => setLauncherSetup({})}
          />
        </Suspense>
      )}
      {launcherSetup && (
        <Suspense fallback={null}>
          <LocalLauncherDialog
            pending={!!launcherSetup.commands}
            onClose={() => setLauncherSetup(undefined)}
            onReady={() => {
              const commands = launcherSetup.commands;
              setLauncherSetup(undefined);
              if (commands) {
                try {
                  openApplicationUrl(itermUrl(commands));
                } catch (error) {
                  notify(
                    error instanceof Error ? error.message : "无法打开 iTerm2",
                  );
                }
              }
            }}
          />
        </Suspense>
      )}
      {confirmImport && (
        <ModalBackdrop className="modal-backdrop">
          <div
            className="modal compact"
            role="dialog"
            aria-modal="true"
            aria-label={tr("确认导入")}
          >
            <div className="modal-heading">
              <span>
                {confirmImport.workspace
                  ? tr("还原工作区备份")
                  : tr("导入画布")}
              </span>
            </div>
            <p>
              {confirmImport.workspace
                ? tr(
                    "将替换整个工作区，包含 {0} 个画布、{1} 个组件，并恢复各层视图及所在层级。",
                    workspaceCounts(confirmImport.board).canvases,
                    workspaceCounts(confirmImport.board).components,
                  )
                : tr(
                    "替换当前画布？（{0} 项）",
                    confirmImport.board.cards.length,
                  )}
            </p>
            <div className="modal-bottom">
              <button
                className="button"
                disabled={importBusy}
                onClick={() => setConfirmImport(null)}
              >
                {tr("取消")}
              </button>
              <button
                className="primary"
                disabled={importBusy}
                onClick={async () => {
                  const imported = confirmImport;
                  setImportBusy(true);
                  try {
                    if (imported.workspace) {
                      const adopted =
                        await localSyncCoordinator.writeAdoptedBoard(
                          imported.board,
                          imported.workspace.view,
                          imported.workspace.navigation,
                        );
                      const snapshot = {
                        board: adopted.board,
                        ...imported.workspace,
                      };
                      clearCanvasUI();
                      importSnapshot(snapshot);
                      notify("工作区已完整还原");
                    } else {
                      setBoard(imported.board, { preserveLayout: true });
                      setConfirmImport(null);
                      setSelection([]);
                      setDetail(undefined);
                      fit(imported.board.cards, imported.board.groups);
                      notify("画布已导入");
                    }
                  } catch (error) {
                    notify(
                      error instanceof Error && error.message
                        ? tr(
                            "还原失败，原工作区已保留：{0}",
                            tr(error.message),
                          )
                        : "还原失败，原工作区已保留",
                    );
                  } finally {
                    setImportBusy(false);
                  }
                }}
              >
                {importBusy ? tr("正在还原…") : tr("确认替换")}
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}
    </>
  );
}
