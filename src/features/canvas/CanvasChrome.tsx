import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { GroupNameEditor } from "./GroupNameEditor";
import { PaintControls } from "./PaintControls";
import type { usePaintActions } from "./usePaintActions";
import type { summarizeTodaySchedule } from "../schedule/scheduleData";
import { MAX_CANVAS_ZOOM, MIN_CANVAS_ZOOM, type Card } from "../../data";
import { t as tr } from "../../shared/i18n";
import type { SettingsTab } from "../../shared/SettingsDialog";
import { CloudSettingsMenu } from "../cloud/CloudSettingsMenu";
import {
  ArrowLeft,
  CalendarDays,
  FileUp,
  FolderUp,
  ImagePlus,
  ListTodo,
  Maximize,
  Minus,
  Paintbrush,
  PanelsTopLeft,
  Pencil,
  Plus,
} from "../../shared/icons";

export type CanvasFloatingTopProps = {
  focusModeActive: boolean;
  viewMode: "canvas" | "tree";
  path: string[];
  names: string[];
  renamingCurrentCanvas: boolean;
  onStartRename: () => void;
  onCancelRename: () => void;
  onSaveRename: (title: string) => void;
  onNavigateBack: () => void;
  todayScheduleSummary: ReturnType<typeof summarizeTodaySchedule>;
  schedulePermissionMissing: boolean;
  onOpenSchedule: (originEl: Element | null) => void;
  ready: boolean;
  lockBusy: boolean;
  saveStatus: string;
  archiveBusy: boolean;
  onViewModeChange: (mode: "canvas" | "tree") => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onImport: () => void;
  onExportWorkspace: () => void;
  onBeforeUpdate: () => Promise<void>;
  topModeActions?: ReactNode;
  floatingActionsRef?: React.RefObject<HTMLDivElement | null>;
};

export function CanvasFloatingTop({
  focusModeActive,
  viewMode,
  path,
  names,
  renamingCurrentCanvas,
  onStartRename,
  onCancelRename,
  onSaveRename,
  onNavigateBack,
  todayScheduleSummary,
  schedulePermissionMissing,
  onOpenSchedule,
  ready,
  lockBusy,
  saveStatus,
  archiveBusy,
  onViewModeChange,
  onOpenSettings,
  onImport,
  onExportWorkspace,
  onBeforeUpdate,
  topModeActions,
  floatingActionsRef,
}: CanvasFloatingTopProps) {
  return (
    <div className="floating-top">
      {!focusModeActive && viewMode === "canvas" && path.length > 0 && (
        <nav className="canvas-navigation" aria-label={tr("画布路径")}>
          <button
            className="canvas-back"
            aria-label={tr("返回父画布")}
            aria-describedby={
              renamingCurrentCanvas ? undefined : "current-canvas-name"
            }
            data-tooltip={tr("返回父画布")}
            onClick={onNavigateBack}
          >
            <ArrowLeft size={18} />
            {!renamingCurrentCanvas && (
              <span
                id="current-canvas-name"
                className="canvas-name"
                title={names.join(" / ")}
              >
                {names.at(-1)}
              </span>
            )}
          </button>
          {!renamingCurrentCanvas ? (
            <button
              className="canvas-rename"
              aria-label={tr("重命名画布")}
              data-tooltip={tr("重命名画布")}
              onClick={onStartRename}
            >
              <Pencil size={16} />
            </button>
          ) : (
            <GroupNameEditor
              name={names.at(-1) || ""}
              label={tr("画布名称")}
              onCancel={onCancelRename}
              onSave={onSaveRename}
            />
          )}
        </nav>
      )}
      <div className="floating-actions" ref={floatingActionsRef}>
        <div
          className="canvas-top-actions"
          inert={focusModeActive}
          aria-hidden={focusModeActive}
        >
          <button
            type="button"
            className="schedule-entry-button"
            data-testid="schedule-entry"
            data-summary-kind={todayScheduleSummary.kind}
            data-permission-missing={
              schedulePermissionMissing ? "true" : undefined
            }
            aria-label={tr("日程：{0}", todayScheduleSummary.label)}
            data-tooltip={todayScheduleSummary.tooltip}
            onClick={(e) => onOpenSchedule(e.currentTarget)}
          >
            <CalendarDays size={16} aria-hidden="true" />
            <span className="schedule-entry-text">
              {todayScheduleSummary.label}
            </span>
            {schedulePermissionMissing && (
              <span className="schedule-entry-badge" aria-hidden="true" />
            )}
          </button>
          <CloudSettingsMenu
            ready={ready && !lockBusy}
            viewMode={viewMode}
            onViewModeChange={onViewModeChange}
            onOpenSettings={(tab = "preferences") => onOpenSettings(tab)}
            saveStatus={saveStatus}
            onImport={onImport}
            onExportWorkspace={onExportWorkspace}
            exporting={archiveBusy}
            beforeUpdate={onBeforeUpdate}
          />
        </div>
        {topModeActions}
      </div>
    </div>
  );
}

export type CanvasBottomDockProps = {
  tool: "browse" | "select" | "hand" | "draw";
  focusModeActive: boolean;
  flowchartActive: boolean;
  galleryActive: boolean;
  ready: boolean;
  brushColor: string;
  brushWidth: number;
  strokesHidden: boolean;
  hasStrokes: boolean;
  paint: ReturnType<typeof usePaintActions>;
  onTogglePaint: () => void;
  onExitPaint: () => void;
  onBrushColor: (color: string) => void;
  onBrushWidth: (width: number) => void;
  onToggleStrokesHidden: () => void;
  onStartToolbarDrag: (e: ReactPointerEvent, kind: Card["kind"]) => void;
  onToolbarClick: (action: () => void) => void;
  onAddTodo: () => void;
  onUploadImage: () => void;
  onUploadFile: () => void;
  onImportDirectory: () => void;
  onAddCanvas: () => void;
  bottomModeDock?: ReactNode;
  bottomToolsRef?: React.RefObject<HTMLDivElement | null>;
};

export function CanvasBottomDock({
  tool,
  focusModeActive,
  flowchartActive,
  galleryActive,
  ready,
  brushColor,
  brushWidth,
  strokesHidden,
  hasStrokes,
  paint,
  onTogglePaint,
  onExitPaint,
  onBrushColor,
  onBrushWidth,
  onToggleStrokesHidden,
  onStartToolbarDrag,
  onToolbarClick,
  onAddTodo,
  onUploadImage,
  onUploadFile,
  onImportDirectory,
  onAddCanvas,
  bottomModeDock,
  bottomToolsRef,
}: CanvasBottomDockProps) {
  return (
    <div
      ref={bottomToolsRef}
      className="bottom-tools"
      data-drawing={tool === "draw" && !focusModeActive}
      data-flowchart={flowchartActive}
      data-gallery={galleryActive}
    >
      <div
        className="paint-dock"
        inert={focusModeActive}
        aria-hidden={focusModeActive}
      >
        <button
          className="paint-tool-toggle"
          aria-label={tr("画笔")}
          data-tooltip={tr("画笔 (P)")}
          aria-pressed={tool === "draw"}
          aria-expanded={tool === "draw"}
          aria-controls="bottom-paint-tools"
          disabled={!ready}
          onClick={onTogglePaint}
        >
          <Paintbrush size={18} />
        </button>
        <div className="paint-tools-reveal" id="bottom-paint-tools">
          <PaintControls
            active={tool === "draw"}
            color={brushColor}
            width={brushWidth}
            hidden={strokesHidden}
            canUndo={paint.canUndo}
            hasStrokes={hasStrokes}
            onColor={onBrushColor}
            onWidth={onBrushWidth}
            onUndo={paint.undo}
            onClear={paint.clear}
            onHidden={onToggleStrokesHidden}
          />
        </div>
      </div>
      <div
        className="toolbar-slot"
        inert={focusModeActive}
        aria-hidden={focusModeActive}
      >
        <div
          className="toolbar"
          role="toolbar"
          aria-label={tr("新建")}
          onFocus={(e) => {
            const tools = [...e.currentTarget.querySelectorAll("button")];
            tools.forEach((button) => {
              button.tabIndex = button === document.activeElement ? 0 : -1;
            });
          }}
          onKeyDown={(e) => {
            if (
              !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
            )
              return;
            const tools = [
              ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
                "button:enabled",
              ),
            ];
            const i = tools.indexOf(e.target as HTMLButtonElement);
            if (i < 0) return;
            e.preventDefault();
            e.stopPropagation();
            const next =
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? tools.length - 1
                  : (i + (e.key === "ArrowLeft" ? -1 : 1) + tools.length) %
                    tools.length;
            tools[next].focus();
          }}
          inert={tool === "draw"}
          aria-hidden={tool === "draw"}
        >
          <button
            data-tooltip={tr("添加任务 (T)")}
            aria-label={tr("添加任务")}
            disabled={!ready}
            onPointerDown={(e) => onStartToolbarDrag(e, "todo")}
            onClick={() => onToolbarClick(onAddTodo)}
          >
            <ListTodo size={18} />
          </button>
          <button
            tabIndex={-1}
            data-tooltip={tr("上传图片 (I)")}
            aria-label={tr("上传图片")}
            disabled={!ready}
            onPointerDown={(e) => onStartToolbarDrag(e, "image")}
            onClick={() => onToolbarClick(onUploadImage)}
          >
            <ImagePlus size={18} />
          </button>
          <button
            tabIndex={-1}
            data-tooltip={tr("上传文件 (U)")}
            aria-label={tr("上传文件")}
            disabled={!ready}
            onPointerDown={(e) => onStartToolbarDrag(e, "file")}
            onClick={() => onToolbarClick(onUploadFile)}
          >
            <FileUp size={18} />
          </button>
          <button
            tabIndex={-1}
            data-tooltip={tr("导入目录")}
            aria-label={tr("导入目录")}
            disabled={!ready}
            onClick={onImportDirectory}
          >
            <FolderUp size={18} />
          </button>
          <button
            tabIndex={-1}
            data-tooltip={tr("创建子画布")}
            aria-label={tr("创建子画布")}
            disabled={!ready}
            onPointerDown={(e) => onStartToolbarDrag(e, "canvas")}
            onClick={() => onToolbarClick(onAddCanvas)}
          >
            <PanelsTopLeft size={18} />
          </button>
        </div>
        <button
          className="drawing-exit"
          aria-label={tr("退出绘画")}
          data-tooltip={tr("退出绘画 (Esc)")}
          inert={tool !== "draw"}
          aria-hidden={tool !== "draw"}
          onClick={onExitPaint}
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      </div>
      {bottomModeDock}
    </div>
  );
}

export type CanvasZoomControlsProps = {
  zoom: number;
  onZoom: (deltaOrReset: number | "reset") => void;
  onFit: () => void;
};

export function CanvasZoomControls({
  zoom,
  onZoom,
  onFit,
}: CanvasZoomControlsProps) {
  return (
    <div className="zoom-controls">
      <button
        data-tooltip={tr("缩小 (-)")}
        aria-label={tr("缩小")}
        disabled={zoom <= MIN_CANVAS_ZOOM}
        onClick={() => onZoom(-0.2)}
      >
        <Minus size={16} />
      </button>
      <button
        className="zoom-percentage"
        data-tooltip={tr("重置缩放 (1)")}
        onClick={() => onZoom("reset")}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        data-tooltip={tr("放大 (+)")}
        aria-label={tr("放大")}
        disabled={zoom >= MAX_CANVAS_ZOOM}
        onClick={() => onZoom(0.2)}
      >
        <Plus size={16} />
      </button>
      <i />
      <button
        data-tooltip={tr("适应内容 (0)")}
        aria-label={tr("适应所有内容")}
        onClick={onFit}
      >
        <Maximize size={16} />
      </button>
    </div>
  );
}
