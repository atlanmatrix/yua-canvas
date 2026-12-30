import type { ReactNode, RefObject } from "react";
import {
  CanvasContextMenu,
  ColorPalette,
  ContextSubmenu,
  MenuSection,
} from "./CanvasContextMenu";
import { ConnectionStyleMenu } from "./ConnectionStyleMenu";
import { isMarkdownFile } from "./clipboard";
import {
  sameEndpoint,
  type Connection,
  type summarizeConnectionStyles,
} from "./connections";
import { savedCustomSize } from "./geometry";
import { isDiagramKind } from "./CardPresentation";
import type { PinnedItem } from "./pins";
import type { Fragment } from "../../data/fragments";
import { ExportMenu, type ExportFormat } from "../export/ExportMenu";
import { isApplicationKind } from "../tools/appAssociations";
import { GENERAL_TOOL_KINDS, type ToolKind } from "../tools/tools";
import type { Board, Card, Group, View } from "../../data";
import { t as tr } from "../../shared/i18n";
import { MenuButton } from "../../shared/MenuShortcut";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarCheck,
  ClipboardPaste,
  Code2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FolderUp,
  ImagePlus,
  LayoutGrid,
  ListTodo,
  LockKeyhole,
  Maximize,
  MessageSquare,
  Network,
  NotebookPen,
  PanelsTopLeft,
  Pencil,
  Pin,
  Plus,
  Scissors,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Workflow,
} from "../../shared/icons";

export type CanvasMenuState = {
  x: number;
  y: number;
  id: string;
  kind: "card" | "group" | "canvas" | "connection";
  anchorId?: string;
  fromMoreButton?: boolean;
};

export type CanvasLockRequest = {
  id?: string;
  path: string[];
  mode: "lock" | "unlock" | "relock" | "copy" | "remove";
  fragment?: Fragment;
  offset?: number | { x: number; y: number };
};

export type CanvasRemarkDraft = {
  id: string;
  kind: "card" | "group";
  text: string;
};

export type CanvasContextMenusProps = {
  menu: CanvasMenuState;
  surfaceRef: RefObject<HTMLDivElement | null>;
  board: Board;
  path: string[];
  view: View;
  ready: boolean;
  archiveBusy: boolean;
  canCreateParent: boolean;
  menuCard?: Card;
  menuCardIds: string[];
  menuGroup?: Group;
  menuConnection?: Connection;
  menuConnections: Connection[];
  menuConnectionSet: Set<string>;
  menuConnectionSummary: ReturnType<typeof summarizeConnectionStyles>;
  menuMasked: boolean;
  setMenu: (menu: CanvasMenuState | null) => void;
  setBoard: (
    updater: (board: Board) => Board,
    options?: { preserveLayout?: boolean },
  ) => void;
  setSelectedConnections: (
    updater: (current: string[]) => string[],
  ) => void;
  setEditingConnection: (
    updater: string | undefined | ((current: string | undefined) => string | undefined),
  ) => void;
  setLockRequest: (request: CanvasLockRequest | null) => void;
  setRemarkDraft: (draft: CanvasRemarkDraft | undefined) => void;
  setGalleryPreview: (
    preview: { cardId: string; imageId: string } | undefined,
  ) => void;
  setDetail: (id: string | undefined) => void;
  setRenamingCard: (id: string | undefined) => void;
  connectionHit: (id: string) => Element | null | undefined;
  selectConnection: (id: string) => void;
  removeImageAnchor: (cardId: string, anchorId: string) => void;
  addImageAnchor: (
    cardId: string,
    x: number,
    y: number,
    fromMoreButton: boolean,
  ) => void;
  createFromMenu: (kind: Card["kind"] | "meeting") => void;
  renderToolMenuItem: (kind: ToolKind) => ReactNode;
  exportChoice: (
    format: ExportFormat,
    scope?: "workspace" | "canvas" | string[],
  ) => Promise<void>;
  pasteFromMenu: (point: { x: number; y: number }) => Promise<void>;
  navigateCanvas: (next: string[]) => void;
  createParentCanvas: () => void;
  addCanvas: (point?: { x: number; y: number }) => void;
  openCard: (card: Card) => void;
  convertMarkdownToMeeting: (id: string) => Promise<void>;
  convertMeetingToMarkdown: (id: string) => void;
  enterGalleryMode: (card: Card) => void;
  copySelected: (ids: string[], options?: { cut?: boolean }) => Promise<void>;
  updatePin: (pin: PinnedItem, name?: string) => void;
  toggleMasked: (ids: string[], groupId?: string) => void;
  changeBackground: (color: string) => void;
  deleteItems: (ids: string[], groupId?: string) => void;
};

export function CanvasContextMenus({
  menu,
  surfaceRef,
  board,
  path,
  view,
  ready,
  archiveBusy,
  canCreateParent,
  menuCard,
  menuCardIds,
  menuGroup,
  menuConnection,
  menuConnections,
  menuConnectionSet,
  menuConnectionSummary,
  menuMasked,
  setMenu,
  setBoard,
  setSelectedConnections,
  setEditingConnection,
  setLockRequest,
  setRemarkDraft,
  setGalleryPreview,
  setDetail,
  setRenamingCard,
  connectionHit,
  selectConnection,
  removeImageAnchor,
  addImageAnchor,
  createFromMenu,
  renderToolMenuItem,
  exportChoice,
  pasteFromMenu,
  navigateCanvas,
  createParentCanvas,
  addCanvas,
  openCard,
  convertMarkdownToMeeting,
  convertMeetingToMarkdown,
  enterGalleryMode,
  copySelected,
  updatePin,
  toggleMasked,
  changeBackground,
  deleteItems,
}: CanvasContextMenusProps) {
  return (
    <CanvasContextMenu x={menu.x} y={menu.y}>
      {menu.anchorId &&
      menuCard &&
      menuCard.kind === "image" &&
      menuCard.anchors?.some((a) => a.id === menu.anchorId) ? (
        <button
          role="menuitem"
          className="danger"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setMenu(null);
              surfaceRef.current
                ?.querySelector<HTMLButtonElement>(
                  `[data-card-id="${CSS.escape(menuCard.id)}"] [data-port-anchor="${CSS.escape(menu.anchorId!)}"]`,
                )
                ?.focus({ preventScroll: true });
            }
          }}
          onClick={() => {
            removeImageAnchor(menuCard.id, menu.anchorId!);
            setMenu(null);
          }}
        >
          <Trash2 size={14} />
          {tr("删除锚点")}
        </button>
      ) : menuConnection ? (
        <ConnectionStyleMenu
          count={menuConnections.length}
          routing={menuConnectionSummary.routing}
          arrowheads={menuConnectionSummary.arrowheads}
          selectionEffect={menuConnectionSummary.selectionEffect}
          alwaysFlow={menuConnectionSummary.alwaysFlow}
          hasLabel={
            menuConnections.length === 1 && !!menuConnections[0].label
          }
          canReverse={
            menuConnections.length > 0 &&
            menuConnections.every(
              (conn) =>
                !(board.connections || []).some(
                  (other) =>
                    !menuConnectionSet.has(other.id) &&
                    sameEndpoint(other.from, conn.to) &&
                    sameEndpoint(other.to, conn.from),
                ),
            )
          }
          onChange={(style) => {
            if (style)
              setBoard(
                (b) => ({
                  ...b,
                  connections: b.connections?.map((connection) =>
                    menuConnectionSet.has(connection.id)
                      ? { ...connection, ...style }
                      : connection,
                  ),
                }),
                { preserveLayout: true },
              );
            setMenu(null);
            (connectionHit(menuConnection.id) as HTMLElement | null | undefined)?.focus({
              preventScroll: true,
            });
          }}
          onEditLabel={() => {
            setMenu(null);
            selectConnection(menuConnection.id);
            setEditingConnection(menuConnection.id);
          }}
          onReverse={() => {
            setBoard(
              (b) => ({
                ...b,
                connections: b.connections?.map((connection) =>
                  menuConnectionSet.has(connection.id)
                    ? {
                        ...connection,
                        from: connection.to,
                        to: connection.from,
                        ...(connection.labelPosition !== undefined
                          ? {
                              labelPosition: Number(
                                (1 - connection.labelPosition).toFixed(4),
                              ),
                            }
                          : {}),
                      }
                    : connection,
                ),
              }),
              { preserveLayout: true },
            );
            setMenu(null);
            (connectionHit(menuConnection.id) as HTMLElement | null | undefined)?.focus({
              preventScroll: true,
            });
          }}
          onDelete={() => {
            setBoard((b) => ({
              ...b,
              connections: b.connections?.filter(
                (connection) => !menuConnectionSet.has(connection.id),
              ),
            }));
            setSelectedConnections((current) =>
              current.filter((id) => !menuConnectionSet.has(id)),
            );
            setEditingConnection((current) =>
              current && menuConnectionSet.has(current) ? undefined : current,
            );
            setMenu(null);
          }}
        />
      ) : menu.kind === "canvas" ? (
        <>
          <MenuSection label={tr("新建内容")}>
            <ContextSubmenu key={`${menu.x}:${menu.y}`} label={tr("新建")}>
              <MenuButton
                shortcut="file"
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("file")}
              >
                <FileText size={14} />
                {tr("文件")}
              </MenuButton>
              <button
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("meeting")}
              >
                <NotebookPen size={14} />
                {tr("会议纪要")}
              </button>
              <MenuButton
                shortcut="image"
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("image")}
              >
                <ImagePlus size={14} />
                {tr("图片")}
              </MenuButton>
              <button
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("gallery")}
              >
                <LayoutGrid size={14} />
                {tr("图库")}
              </button>
            </ContextSubmenu>
            <ContextSubmenu label={tr("新建图表")}>
              <button
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("mermaid")}
              >
                <Network size={14} />
                Mermaid
              </button>
              <button
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("flowchart")}
              >
                <Workflow size={14} />
                {tr("流程图")}
              </button>
              <button
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("mindmap")}
              >
                <Network size={14} />
                {tr("思维导图")}
              </button>
            </ContextSubmenu>
            <ContextSubmenu
              key={`tools-${menu.x}:${menu.y}`}
              label={tr("新建工具")}
            >
              <MenuButton
                shortcut="todo"
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("todo")}
              >
                <ListTodo size={14} />
                {tr("任务")}
              </MenuButton>
              <button
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("matter")}
              >
                <CalendarCheck size={14} />
                {tr("事项")}
              </button>
              {GENERAL_TOOL_KINDS.map(renderToolMenuItem)}
            </ContextSubmenu>
            <ContextSubmenu
              key={`applications-${menu.x}:${menu.y}`}
              label={tr("本地应用")}
            >
              <button
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("vscode")}
              >
                <Code2 size={14} />
                VS Code
              </button>
              <button
                role="menuitem"
                disabled={!ready}
                onClick={() => createFromMenu("iterm2")}
              >
                <Terminal size={14} />
                {tr("命令执行")}
              </button>
            </ContextSubmenu>
          </MenuSection>
          <MenuSection label={tr("内容操作")}>
            <ExportMenu
              disabled={archiveBusy}
              onExport={(format) => void exportChoice(format, "canvas")}
            />
            <MenuButton
              shortcut="paste"
              role="menuitem"
              onClick={() => {
                const r = surfaceRef.current!.getBoundingClientRect();
                void pasteFromMenu({
                  x: (menu.x - r.left - view.x) / view.z,
                  y: (menu.y - r.top - view.y) / view.z,
                });
              }}
            >
              <ClipboardPaste size={14} />
              {tr("粘贴")}
            </MenuButton>
          </MenuSection>
          <MenuSection label={tr("画布层级")}>
            <MenuButton
              shortcut="parent"
              role="menuitem"
              disabled={!path.length}
              onClick={() => navigateCanvas(path.slice(0, -1))}
            >
              <ArrowLeft size={14} />
              {tr("返回父画布")}
            </MenuButton>
            <button
              role="menuitem"
              disabled={!canCreateParent}
              onClick={createParentCanvas}
            >
              <FolderUp size={14} />
              {tr("创建父画布")}
            </button>
            <button
              role="menuitem"
              onClick={() => {
                const r = surfaceRef.current!.getBoundingClientRect();
                addCanvas({
                  x: (menu.x - r.left - view.x) / view.z,
                  y: (menu.y - r.top - view.y) / view.z,
                });
              }}
            >
              <PanelsTopLeft size={14} />
              {tr("创建子画布")}
            </button>
          </MenuSection>
        </>
      ) : (
        <>
          {menuCard && (
            <MenuSection label={tr("内容操作")}>
              {(menuCard.kind === "canvas" ||
                isDiagramKind(menuCard.kind) ||
                menuCard.kind === "file" ||
                isApplicationKind(menuCard.kind)) && (
                <MenuButton
                  shortcut={
                    !isApplicationKind(menuCard.kind) &&
                    menuCardIds.length === 1
                      ? "open"
                      : undefined
                  }
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    openCard(menuCard);
                  }}
                >
                  <ArrowUpRight size={14} />
                  {isApplicationKind(menuCard.kind)
                    ? tr("配置关联")
                    : tr("打开")}
                </MenuButton>
              )}
              {menuCardIds.length === 1 &&
                !menuCard.locked &&
                !menuCard.masked &&
                isMarkdownFile(menuCard) &&
                !menuCard.meeting && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      const targetId = menuCard.id;
                      setMenu(null);
                      void convertMarkdownToMeeting(targetId);
                    }}
                  >
                    <NotebookPen size={14} />
                    {tr("转为会议纪要")}
                  </button>
                )}
              {menuCardIds.length === 1 &&
                !menuCard.locked &&
                !menuCard.masked &&
                menuCard.kind === "file" &&
                menuCard.meeting && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      const targetId = menuCard.id;
                      setMenu(null);
                      convertMeetingToMarkdown(targetId);
                    }}
                  >
                    <FileText size={14} />
                    {tr("转为 Markdown 文档")}
                  </button>
                )}
              {menuCard.kind === "gallery" &&
                !menuCard.masked &&
                !menuCard.locked &&
                menuCardIds.length === 1 && (
                  <>
                    {(menuCard.gallery?.length || 0) > 0 && (
                      <MenuButton
                        shortcut="open"
                        role="menuitem"
                        onClick={() => {
                          const cover = menuCard.gallery?.[0];
                          setMenu(null);
                          if (cover) {
                            setGalleryPreview({
                              cardId: menuCard.id,
                              imageId: cover.id,
                            });
                          }
                        }}
                      >
                        <Maximize size={14} />
                        {tr("放大查看")}
                      </MenuButton>
                    )}
                    <button
                      role="menuitem"
                      onClick={() => {
                        setMenu(null);
                        enterGalleryMode(menuCard);
                      }}
                    >
                      <Sparkles size={14} />
                      {tr("展开模式")}
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        const nextViewMode =
                          menuCard.galleryViewMode === "icon"
                            ? undefined
                            : ("icon" as const);
                        setBoard(
                          (b) => ({
                            ...b,
                            cards: b.cards.map((card) =>
                              card.id === menuCard.id
                                ? {
                                    ...card,
                                    galleryViewMode: nextViewMode,
                                    ...(card.displayMode === "small"
                                      ? { displayMode: "medium" as const }
                                      : {}),
                                    previewWidth: undefined,
                                    previewHeight: undefined,
                                  }
                                : card,
                            ),
                          }),
                          { preserveLayout: true },
                        );
                        setMenu(null);
                      }}
                    >
                      {menuCard.galleryViewMode === "icon" ? (
                        <PanelsTopLeft size={14} />
                      ) : (
                        <LayoutGrid size={14} />
                      )}
                      {menuCard.galleryViewMode === "icon"
                        ? tr("堆叠模式")
                        : tr("图标模式")}
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        setMenu(null);
                        setGalleryPreview(undefined);
                        setDetail(menuCard.id);
                      }}
                    >
                      <ArrowUpRight size={14} />
                      {tr("管理图库")}
                    </button>
                  </>
                )}
              {menuCard.kind === "image" &&
                !menuCard.masked &&
                !menuCard.locked &&
                menuCard.displayMode !== "small" &&
                menuCardIds.length === 1 && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      addImageAnchor(
                        menuCard.id,
                        menu.x,
                        menu.y,
                        !!menu.fromMoreButton,
                      );
                      setMenu(null);
                    }}
                  >
                    <Plus size={14} />
                    {tr("添加锚点")}
                  </button>
                )}
              <MenuButton
                shortcut="copy"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  void copySelected(menuCardIds);
                }}
              >
                <Copy size={14} />
                {tr("复制")}
              </MenuButton>
              <MenuButton
                shortcut="cut"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  void copySelected(menuCardIds, { cut: true });
                }}
              >
                <Scissors size={14} />
                {tr("剪切")}
              </MenuButton>
              <button
                role="menuitem"
                onClick={() => {
                  updatePin(
                    {
                      path,
                      id: menuCard.id,
                      kind: "card",
                      name: menuCard.pin || "",
                    },
                    menuCard.pin
                      ? undefined
                      : (
                          menuCard.title ||
                          (menuCard.kind === "flowchart"
                            ? tr("流程图")
                            : menuCard.text) ||
                          (menuCard.kind === "todo" ? "任务" : "组件")
                        )
                          .slice(0, 100)
                          .trim() || "组件",
                  );
                  setMenu(null);
                }}
              >
                <Pin size={14} />
                {menuCard.pin ? tr("取消 Pin") : "Pin"}
              </button>
              {(menuCard.kind === "canvas" ||
                ((menuCard.kind === "flowchart" ||
                  menuCard.kind === "image") &&
                  !menuCard.locked &&
                  !menuCard.masked)) && (
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    setRenamingCard(menuCard.id);
                  }}
                >
                  <Pencil size={14} />
                  {tr("重命名")}
                </button>
              )}
              <ExportMenu
                singleComponent={menuCardIds.length === 1}
                flowchartDrawio={
                  menuCardIds.length === 1 &&
                  board.cards.find((card) => card.id === menuCardIds[0])
                    ?.kind === "flowchart"
                }
                disabled={archiveBusy}
                onExport={(format) => void exportChoice(format, menuCardIds)}
              />
            </MenuSection>
          )}
          {menuCard && menuCard.kind !== "canvas" && (
            <MenuSection label={tr("显示模式")}>
              <div className="display-mode-options">
                {(
                  [
                    ["small", tr("小"), Square],
                    ["medium", tr("中"), PanelsTopLeft],
                    ["large", tr("大"), Maximize],
                    ["custom", tr("自定义"), null],
                  ] as const
                ).map(([mode, label, Icon]) => (
                  <button
                    key={mode}
                    role="menuitemradio"
                    disabled={
                      mode === "custom" &&
                      !board.cards.some(
                        (c) =>
                          menuCardIds.includes(c.id) &&
                          c.kind !== "canvas" &&
                          savedCustomSize(c),
                      )
                    }
                    aria-label={tr("显示模式：{0}", label)}
                    title={label}
                    aria-checked={(menuCard.displayMode || "medium") === mode}
                    onClick={() => {
                      setBoard(
                        (b) => ({
                          ...b,
                          cards: b.cards.map((c) => {
                            if (
                              !menuCardIds.includes(c.id) ||
                              c.kind === "canvas"
                            )
                              return c;
                            const customSize = savedCustomSize(c);
                            if (mode === "custom" && !customSize) return c;
                            return {
                              ...c,
                              displayMode: mode,
                              customSize,
                              previewWidth: undefined,
                              previewHeight: undefined,
                            };
                          }),
                        }),
                        { preserveLayout: true },
                      );
                      setMenu(null);
                    }}
                  >
                    {Icon ? <Icon size={18} /> : label}
                  </button>
                ))}
              </div>
            </MenuSection>
          )}
          <MenuSection label={tr("内容显示")}>
            {menuCard && (
              <button
                role="menuitem"
                onClick={() => {
                  setLockRequest({
                    id: menuCard.id,
                    path: [...path],
                    mode: menuCard.locked
                      ? "unlock"
                      : menuCard.lock
                        ? "relock"
                        : "lock",
                  });
                  setMenu(null);
                }}
              >
                <LockKeyhole size={14} />
                {tr(
                  menuCard.locked
                    ? "密码解锁"
                    : menuCard.lock
                      ? "重新锁定"
                      : "密码锁定",
                )}
              </button>
            )}
            {menuCard?.lock && (
              <button
                role="menuitem"
                onClick={() => {
                  setLockRequest({
                    id: menuCard.id,
                    path: [...path],
                    mode: "remove",
                  });
                  setMenu(null);
                }}
              >
                <LockKeyhole size={14} />
                {tr("取消加密")}
              </button>
            )}
            <MenuButton
              shortcut="mask"
              role="menuitem"
              onClick={() =>
                toggleMasked(menuCard ? menuCardIds : [], menuGroup?.id)
              }
            >
              {menuMasked ? <Eye size={14} /> : <EyeOff size={14} />}
              <span>{menuMasked ? tr("取消遮罩") : tr("遮罩")}</span>
            </MenuButton>
            <button
              role="menuitem"
              disabled={!!menuCard?.locked}
              onClick={() => {
                const item = menuCard || menuGroup;
                if (item)
                  setRemarkDraft({
                    id: item.id,
                    kind: menuCard ? "card" : "group",
                    text: item.remark || "",
                  });
                setMenu(null);
              }}
            >
              <MessageSquare size={14} />
              {tr("备注")}
            </button>
          </MenuSection>
          <MenuSection label={tr("外观")}>
            <ColorPalette
              value={menuCard?.color || menuGroup?.color}
              onChange={changeBackground}
            />
          </MenuSection>
          <MenuSection label={tr("删除操作")}>
            <MenuButton
              shortcut="delete"
              className="danger"
              role="menuitem"
              onClick={() =>
                deleteItems(
                  menuCardIds,
                  menu.kind === "group" ? menu.id : undefined,
                )
              }
            >
              <Trash2 size={14} />
              {tr("删除")}
            </MenuButton>
          </MenuSection>
        </>
      )}
    </CanvasContextMenu>
  );
}
