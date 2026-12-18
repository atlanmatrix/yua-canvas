import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  CanvasContextMenu,
  ContextSubmenu,
  MenuSection,
} from "./CanvasContextMenu";
import { summarizeConnectionStyles } from "./connections";
import { ConnectionArrow } from "./ConnectionArrow";
import {
  ConnectionStyleControls,
  ConnectionStyleMenu,
  RoutingGlyph,
} from "./ConnectionStyleMenu";
import { ConnectionView } from "./ConnectionView";
import { FlowNodeCard } from "./FlowNodeCard";
import { FlowShapeView, flowNodeVisual, flowPalette } from "./Flowchart";
import {
  FLOW_LIMITS,
  FLOW_NODE_STYLES,
  FLOW_SHAPES,
  FLOW_TEMPLATES,
  FLOW_TONES,
  type FlowNodeStyle,
  type FlowShape,
  type FlowTone,
} from "./flowchartData";
import { t as tr, useDarkTheme } from "./i18n";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowLeftRight,
  ClipboardPaste,
  Copy,
  Download,
  FileUp,
  Hand,
  LayoutGrid,
  MousePointer2,
  Palette,
  Pencil,
  Redo2,
  Scissors,
  Shapes,
  Trash2,
  Undo2,
  X,
} from "./icons";
import { MagneticConnectionDraft } from "./MagneticConnectionDraft";
import { MenuButton } from "./MenuShortcut";
import type { FlowModeController } from "./useFlowchartMode";
import "./styles/features/flowchart.css";

const shapes = Object.keys(FLOW_SHAPES) as FlowShape[];
const tones = Object.keys(FLOW_TONES) as FlowTone[];
const styles = Object.keys(FLOW_NODE_STYLES) as FlowNodeStyle[];

const DOCK_PREVIEW_SIZE: Record<FlowShape, { width: number; height: number }> = {
  terminal: { width: 28, height: 16 },
  process: { width: 26, height: 18 },
  decision: { width: 26, height: 18 },
  data: { width: 28, height: 16 },
  document: { width: 26, height: 18 },
  database: { width: 22, height: 20 },
};

export function FlowchartWorldStage({ flow }: { flow: FlowModeController }) {
  const dark = useDarkTheme();
  const [, setLayersReady] = useState(0);

  useLayoutEffect(() => {
    setLayersReady((v) => v + 1);
  }, [flow.cardId]);

  const session = flow.session;
  if (!session) return null;

  const normalStroke = dark ? "#93a3ba" : "#64748b";
  const selectedStroke = "#2563eb";
  const totalSelected = flow.selection.length + flow.selectedEdges.length;

  let stageTransform: string | undefined;
  let stageTransformOrigin: string | undefined;
  let stageOpacity: number | undefined;
  if (session.phase === "preparing") {
    stageTransform = `scale(${session.previewScale})`;
    stageTransformOrigin = `${session.stageOrigin.x}px ${session.stageOrigin.y}px`;
    stageOpacity = 0;
  } else if (session.phase === "entering") {
    stageTransform = "scale(1)";
    stageTransformOrigin = `${session.stageOrigin.x}px ${session.stageOrigin.y}px`;
    stageOpacity = 1;
  } else if (session.phase === "exiting-start") {
    stageTransform = "translate(0px, 0px) scale(1)";
    stageTransformOrigin = `${session.exitTransform.originX}px ${session.exitTransform.originY}px`;
    stageOpacity = 1;
  } else if (session.phase === "exiting") {
    const { dx, dy, scale, originX, originY } = session.exitTransform;
    stageTransform = `translate(${dx}px, ${dy}px) scale(${scale})`;
    stageTransformOrigin = `${originX}px ${originY}px`;
    stageOpacity = 0;
  }

  return (
    <div
      ref={flow.stageRef}
      className="flow-inline-stage"
      data-flow-phase={session.phase}
      style={{
        left: session.origin.x,
        top: session.origin.y,
        transform: stageTransform,
        transformOrigin: stageTransformOrigin,
        opacity: stageOpacity,
      }}
    >
      {flow.guides.length > 0 && (
        <svg className="flow-guides-layer" aria-hidden="true">
          {flow.guides.map((guide, index) =>
            guide.axis === "x" ? (
              <line
                key={`x-${index}`}
                className="flow-guide-line"
                x1={guide.value}
                y1={guide.from}
                x2={guide.value}
                y2={guide.to}
              />
            ) : (
              <line
                key={`y-${index}`}
                className="flow-guide-line"
                x1={guide.from}
                y1={guide.value}
                x2={guide.to}
                y2={guide.value}
              />
            ),
          )}
        </svg>
      )}

      <svg
        ref={flow.labelLayerRef}
        className="connections connection-layer flow-connection-layer"
        overflow="visible"
      >
        <defs>
          <ConnectionArrow id={flow.arrowId} size={10} color={normalStroke} />
          <ConnectionArrow
            id={`${flow.arrowId}-selected`}
            size={10}
            color={selectedStroke}
          />
        </defs>
        {flow.connections
          .filter((conn) => conn.id !== flow.connecting?.reconnect?.id)
          .map((conn) => (
            <ConnectionView
              key={conn.id}
              connection={conn}
              cards={flow.syntheticCards}
              offsets={{}}
              selected={flow.selectedEdges.includes(conn.id)}
              editing={flow.editingEdge === conn.id}
              onEditingChange={(editing) =>
                flow.setEditingEdge(editing ? conn.id : undefined)
              }
              editorLayer={flow.edgeEditorLayerRef}
              labelLayer={flow.labelLayerRef}
              resolver={flow.resolver}
              arrowIdPrefix={flow.arrowId}
              maxLabelLength={FLOW_LIMITS.edgeLabel}
              hitAriaLabel={tr("选择连线")}
              editorFlushRef={flow.editorFlushRef}
              onSelect={(additive) => flow.selectEdge(conn.id, additive)}
              onOpenMenu={(point) => flow.openEdgeMenu(conn.id, point)}
              onReconnect={
                flow.singleSelectedEdge === conn.id && !flow.connecting
                  ? (e, end) => flow.startReconnect(e, conn.id, end)
                  : undefined
              }
              onPathDragStart={
                flow.singleSelectedEdge === conn.id && !flow.connecting
                  ? (e) => flow.startEdgeDrag(e, conn.id)
                  : undefined
              }
              onKeyboardReconnect={(end) => flow.keyboardReconnect(conn.id, end)}
              onLabelChange={(label) => flow.updateEdge(conn.id, { label })}
              onLabelPositionChange={(pos) =>
                flow.updateEdge(conn.id, { labelPosition: pos }, false)
              }
              onLabelDragStart={flow.beginLiveEdit}
              onLabelDragEnd={flow.endLiveEdit}
              onLabelDragCancel={flow.cancelLiveEdit}
            />
          ))}
        {flow.connectingDraft && (
          <MagneticConnectionDraft
            from={flow.connectingDraft.from}
            point={flow.connectingDraft.point}
            fromSide={flow.connectingDraft.fromSide}
            toSide={flow.connectingDraft.toSide}
            zoom={flow.viewZoom}
            reverse={flow.connectingDraft.reverse}
            style={flow.connectingDraft.style}
            strength={flow.connectingDraft.strength}
            arrowIdPrefix={flow.arrowId}
          />
        )}
      </svg>

      {flow.data.nodes.map((node) => (
        <FlowNodeCard
          key={node.id}
          node={node}
          dark={dark}
          selected={flow.selection.includes(node.id)}
          multiSelected={totalSelected > 1 && flow.selection.includes(node.id)}
          editing={flow.editingNode === node.id}
          menuOpen={flow.menu?.kind === "node" && flow.menu.id === node.id}
          connecting={!!flow.connecting}
          connectionSource={flow.connecting?.from.card === node.id}
          connectionTarget={
            flow.nearbyTarget?.card === node.id ? flow.nearbyTarget : undefined
          }
          editorFlushRef={flow.editorFlushRef}
          onPointerDown={flow.nodePointerDown}
          onSelect={(id) => flow.selectNode(id)}
          onStartEditing={(id) => flow.startEditNode(id)}
          onCommitLabel={flow.commitNodeLabel}
          onCancelEditing={flow.cancelEditNode}
          onOpenMenu={flow.openNodeMenu}
          onUpdateNode={flow.updateNode}
          onDuplicateNode={flow.duplicateNode}
          onDeleteNode={flow.deleteNode}
          onResizeStart={flow.resizePointerDown}
          onPortPointerDown={flow.portPointerDown}
          onKeyboardConnect={flow.keyboardConnect}
        />
      ))}

      <div className="flow-edge-overlay" ref={flow.edgeEditorLayerRef} />

      {flow.marquee && (
        <div
          className="marquee flow-select-box"
          style={{
            left: flow.marquee.x,
            top: flow.marquee.y,
            width: flow.marquee.width,
            height: flow.marquee.height,
          }}
        />
      )}
    </div>
  );
}

export function FlowchartTopActions({ flow }: { flow: FlowModeController }) {
  const dark = useDarkTheme();
  const dropdownAnchorRef = useRef<HTMLDivElement | null>(null);
  const styleAnchorRef = useRef<HTMLDivElement | null>(null);
  const edgeStyleAnchorRef = useRef<HTMLDivElement | null>(null);
  const session = flow.session;

  useEffect(() => {
    if (!flow.drawioMenuOpen && !flow.styleMenuOpen && !flow.edgeStyleMenuOpen)
      return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        flow.drawioMenuOpen &&
        !dropdownAnchorRef.current?.contains(target)
      ) {
        flow.setDrawioMenuOpen(false);
      }
      if (flow.styleMenuOpen && !styleAnchorRef.current?.contains(target)) {
        flow.setStyleMenuOpen(false);
      }
      if (
        flow.edgeStyleMenuOpen &&
        !edgeStyleAnchorRef.current?.contains(target)
      ) {
        flow.setEdgeStyleMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [flow.drawioMenuOpen, flow.styleMenuOpen, flow.edgeStyleMenuOpen]);

  if (!session) return null;

  return (
    <div
      className="flow-header-actions"
      role="toolbar"
      aria-label={tr("流程图操作")}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="button flow-header-icon-btn"
        aria-label={tr("撤销")}
        data-tooltip={tr("撤销 (Ctrl+Z)")}
        disabled={!flow.canUndo}
        onClick={flow.undo}
      >
        <Undo2 size={16} />
      </button>
      <button
        type="button"
        className="button flow-header-icon-btn"
        aria-label={tr("重做")}
        data-tooltip={tr("重做 (Ctrl+Shift+Z)")}
        disabled={!flow.canRedo}
        onClick={flow.redo}
      >
        <Redo2 size={16} />
      </button>

      <div className="flow-top-menu-anchor" ref={styleAnchorRef}>
        <button
          type="button"
          className="button flow-top-btn"
          aria-label={tr("风格")}
          aria-expanded={flow.styleMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            flow.commitActiveEditing();
            flow.setDrawioMenuOpen(false);
            flow.setEdgeStyleMenuOpen(false);
            flow.setStyleMenuOpen((open) => !open);
          }}
        >
          <Palette size={15} />
          <span>{tr("风格")}</span>
        </button>
        {flow.styleMenuOpen && (
          <div
            className="context-menu flow-top-popover flow-top-style-popover"
            role="menu"
            aria-label={tr("图形风格")}
          >
            <MenuSection label={tr("图形风格")}>
              {styles.map((styleKey) => {
                const preview = flowNodeVisual("blue", styleKey, dark);
                return (
                  <button
                    key={styleKey}
                    type="button"
                    role="menuitemradio"
                    aria-checked={flow.defaultStyle === styleKey}
                    onClick={() => flow.applyStyleToAll(styleKey)}
                  >
                    <svg viewBox="-2 -2 28 20" width="24" height="17" aria-hidden="true">
                      <FlowShapeView
                        shape="process"
                        width={24}
                        height={16}
                        nodeStyle={styleKey}
                        fill={preview.fill}
                        stroke={preview.stroke}
                        strokeWidth={1.4}
                        strokeDasharray={preview.strokeDasharray}
                        gradientFrom={preview.gradientFrom}
                        gradientTo={preview.gradientTo}
                        gradientId={`flow-top-style-${styleKey}`}
                      />
                    </svg>
                    <span>{tr(FLOW_NODE_STYLES[styleKey])}</span>
                  </button>
                );
              })}
            </MenuSection>
          </div>
        )}
      </div>

      <div className="flow-top-menu-anchor" ref={edgeStyleAnchorRef}>
        <button
          type="button"
          className="button flow-top-btn"
          aria-label={tr("默认连线")}
          data-tooltip={tr("默认线条连接样式")}
          aria-expanded={flow.edgeStyleMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            flow.commitActiveEditing();
            flow.setDrawioMenuOpen(false);
            flow.setStyleMenuOpen(false);
            flow.setEdgeStyleMenuOpen((open) => !open);
          }}
        >
          <RoutingGlyph routing={flow.defaultEdgeStyle.routing} />
          <span>{tr("默认连线")}</span>
        </button>
        {flow.edgeStyleMenuOpen && (
          <div
            className="context-menu flow-top-popover flow-top-edge-style-popover"
            role="menu"
            aria-label={tr("默认连线样式")}
          >
            <div className="connection-style-menu">
              <ConnectionStyleControls
                routing={flow.defaultEdgeStyle.routing}
                arrowheads={flow.defaultEdgeStyle.arrowheads}
                selectionEffect={flow.defaultEdgeStyle.selectionEffect}
                alwaysFlow={flow.defaultEdgeStyle.alwaysFlow}
                onChange={(patch) => {
                  if (patch) flow.updateDefaultEdgeStyle(patch);
                }}
              />
              <MenuSection label={tr("批量应用")}>
                <button
                  type="button"
                  role="menuitem"
                  disabled={flow.data.edges.length === 0}
                  onClick={flow.applyEdgeStyleToAll}
                >
                  {tr("应用到全部连线")}
                </button>
              </MenuSection>
            </div>
          </div>
        )}
      </div>

      <div className="flow-top-menu-anchor" ref={dropdownAnchorRef}>
        <button
          type="button"
          className="button flow-top-btn"
          aria-label={tr("整理与模板")}
          aria-expanded={flow.drawioMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            flow.commitActiveEditing();
            flow.setStyleMenuOpen(false);
            flow.setEdgeStyleMenuOpen(false);
            flow.setDrawioMenuOpen((open) => !open);
          }}
        >
          <LayoutGrid size={15} />
          <span>{tr("整理与模板")}</span>
        </button>
        {flow.drawioMenuOpen && (
          <div
            className="context-menu flow-top-popover"
            role="menu"
            aria-label={tr("整理与模板")}
          >
            <MenuSection label={tr("整理布局")}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  flow.autoLayout("TB");
                  flow.setDrawioMenuOpen(false);
                }}
              >
                {tr("纵向整理")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  flow.autoLayout("LR");
                  flow.setDrawioMenuOpen(false);
                }}
              >
                {tr("横向整理")}
              </button>
            </MenuSection>
            <MenuSection label={tr("模板")}>
              {FLOW_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.kind}
                  type="button"
                  role="menuitem"
                  onClick={() => flow.applyTemplate(tpl.kind)}
                >
                  {tr(tpl.name)}
                </button>
              ))}
            </MenuSection>
            <MenuSection label="draw.io">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  flow.setDrawioMenuOpen(false);
                  flow.drawioInputRef.current?.click();
                }}
              >
                <FileUp size={14} />
                <span>{tr("导入 draw.io")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={flow.exportDrawio}
              >
                <Download size={14} />
                <span>{tr("导出 draw.io")}</span>
              </button>
            </MenuSection>
          </div>
        )}
      </div>

      <button
        type="button"
        className="button flow-top-btn"
        aria-label={tr("导出 draw.io")}
        onClick={flow.exportDrawio}
      >
        <Download size={15} />
        <span>{tr("导出 draw.io")}</span>
      </button>

      <input
        ref={flow.drawioInputRef}
        data-testid="flow-drawio-import"
        type="file"
        accept=".drawio,.drawio.xml,.drawio.svg,.xml,.svg"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void flow.importDrawioFile(file);
          e.target.value = "";
        }}
      />

      <button
        type="button"
        className="button flow-exit-button"
        data-exit-armed={flow.exitArmed ? "true" : undefined}
        aria-label={tr("退出")}
        data-tooltip={tr("退出流程图 (Esc×2)")}
        onClick={flow.exit}
      >
        <X size={15} />
        <span>{tr("退出")}</span>
      </button>
    </div>
  );
}

export function FlowchartBottomDock({ flow }: { flow: FlowModeController }) {
  const dark = useDarkTheme();
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => dragCleanupRef.current?.();
  }, []);

  if (!flow.session) return null;

  const startShapeDrag = (
    e: ReactPointerEvent<HTMLButtonElement>,
    shape: FlowShape,
  ) => {
    if (e.button !== 0 || !flow.isInteractive) return;
    e.preventDefault();
    e.stopPropagation();
    dragCleanupRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    const pointerId = e.pointerId;
    let dragged = false;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onCancel, true);
      dragCleanupRef.current = null;
      flow.setDockGhost(null);
    };

    const onMove = (mv: PointerEvent) => {
      if (mv.pointerId !== pointerId) return;
      if (!dragged && Math.hypot(mv.clientX - startX, mv.clientY - startY) > 8) {
        dragged = true;
      }
      if (dragged) {
        flow.setDockGhost({ shape, x: mv.clientX, y: mv.clientY });
      }
    };

    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return;
      const wasDragged = dragged;
      cleanup();
      if (wasDragged) {
        flow.dropShapeAt(shape, up.clientX, up.clientY);
      } else {
        flow.triggerCreateCenter(shape);
      }
    };

    const onCancel = (c: PointerEvent) => {
      if (c.pointerId !== pointerId) return;
      cleanup();
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
  };

  return (
    <div
      className="flow-dock-slot"
      inert={!flow.isActive}
      aria-hidden={!flow.isActive}
    >
      <div
        className="toolbar flow-bottom-toolbar"
        role="toolbar"
        aria-label={tr("流程图工具")}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={!flow.isHandTool && flow.tool === "select" ? "active" : ""}
          aria-label={tr("选择")}
          data-tooltip={tr("选择 (V)")}
          aria-pressed={!flow.isHandTool && flow.tool === "select"}
          onClick={() => flow.setTool("select")}
        >
          <MousePointer2 size={17} />
        </button>
        <button
          type="button"
          className={flow.isHandTool ? "active" : ""}
          aria-label={tr("平移")}
          data-tooltip={tr("平移 (H / 空格)")}
          aria-pressed={flow.isHandTool}
          onClick={() => flow.setTool("hand")}
        >
          <Hand size={17} />
        </button>
        <i />
        {shapes.map((shape) => {
          const entry = FLOW_SHAPES[shape];
          const preview = flowNodeVisual(entry.tone, flow.defaultStyle, dark);
          const dim = DOCK_PREVIEW_SIZE[shape];
          return (
            <button
              key={shape}
              type="button"
              className={`flow-shape-tool ${flow.tool === shape ? "active" : ""}`}
              aria-label={tr(entry.name)}
              title={tr(entry.name)}
              data-tooltip={tr(entry.name)}
              aria-pressed={flow.tool === shape}
              onPointerDown={(e) => startShapeDrag(e, shape)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  flow.triggerCreateCenter(shape);
                }
              }}
            >
              <svg
                viewBox={`-2 -2 ${dim.width + 4} ${dim.height + 4}`}
                width={dim.width}
                height={dim.height}
                aria-hidden="true"
              >
                <FlowShapeView
                  shape={shape}
                  width={dim.width}
                  height={dim.height}
                  nodeStyle={flow.defaultStyle}
                  fill={preview.fill}
                  stroke={preview.stroke}
                  strokeWidth={1.6}
                  strokeDasharray={preview.strokeDasharray}
                  gradientFrom={preview.gradientFrom}
                  gradientTo={preview.gradientTo}
                  gradientId={`flow-dock-${shape}`}
                />
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function FlowchartModeOverlays({ flow }: { flow: FlowModeController }) {
  const dark = useDarkTheme();
  const [bulkStyleOpen, setBulkStyleOpen] = useState(false);
  const [bulkEdgeStyleOpen, setBulkEdgeStyleOpen] = useState(false);
  const bulkStyleAnchorRef = useRef<HTMLDivElement | null>(null);
  const bulkEdgeStyleAnchorRef = useRef<HTMLDivElement | null>(null);
  const session = flow.session;
  const totalSelected = flow.selection.length + flow.selectedEdges.length;

  useEffect(() => {
    if (
      flow.selection.length === 0 ||
      totalSelected <= 1 ||
      flow.editingNode ||
      flow.editingEdge
    ) {
      setBulkStyleOpen(false);
    }
  }, [flow.selection.length, totalSelected, flow.editingNode, flow.editingEdge]);

  useEffect(() => {
    if (
      flow.selectedEdges.length === 0 ||
      totalSelected <= 1 ||
      flow.editingNode ||
      flow.editingEdge
    ) {
      setBulkEdgeStyleOpen(false);
    }
  }, [
    flow.selectedEdges.length,
    totalSelected,
    flow.editingNode,
    flow.editingEdge,
  ]);

  useEffect(() => {
    if (!bulkStyleOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!bulkStyleAnchorRef.current?.contains(e.target as Node)) {
        setBulkStyleOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [bulkStyleOpen]);

  useEffect(() => {
    if (!bulkEdgeStyleOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!bulkEdgeStyleAnchorRef.current?.contains(e.target as Node)) {
        setBulkEdgeStyleOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [bulkEdgeStyleOpen]);

  if (!session) return null;

  const menuNode =
    flow.menu?.kind === "node" && flow.menu.id
      ? flow.nodeMap.get(flow.menu.id)
      : undefined;
  const menuEdge =
    flow.menu?.kind === "connection" && flow.menu.id
      ? flow.data.edges.find((e) => e.id === flow.menu?.id)
      : undefined;
  const targetEdgeIds = menuEdge
    ? flow.selectedEdges.includes(menuEdge.id)
      ? flow.selectedEdges
      : [menuEdge.id]
    : [];
  const targetEdges = flow.data.edges.filter((edge) =>
    targetEdgeIds.includes(edge.id),
  );
  const menuEdgeSummary = summarizeConnectionStyles(targetEdges, {
    routing: "elbow",
    arrowheads: "end",
    selectionEffect: "highlight",
  });
  const targetNodeIds = menuNode
    ? flow.selection.includes(menuNode.id)
      ? flow.selection
      : [menuNode.id]
    : [];
  const targetNodes = targetNodeIds
    .map((id) => flow.nodeMap.get(id))
    .filter((node): node is NonNullable<typeof node> => Boolean(node));
  const selectedEdgeItems = flow.data.edges.filter((edge) =>
    flow.selectedEdges.includes(edge.id),
  );
  const selectedEdgeSummary = summarizeConnectionStyles(selectedEdgeItems, {
    routing: "elbow",
    arrowheads: "end",
    selectionEffect: "highlight",
  });

  return (
    <>
      {totalSelected > 1 &&
        !flow.editingNode &&
        !flow.editingEdge &&
        flow.isInteractive && (
          <div
            className="flow-selection-bar"
            role="toolbar"
            aria-label={tr("批量操作")}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="flow-selection-count">
              {flow.selection.length === 0
                ? tr("已选 {0} 条连线", String(flow.selectedEdges.length))
                : tr("已选 {0} 项", String(totalSelected))}
            </span>
            {flow.selection.length > 1 && (
              <>
                <i />
                <button
                  type="button"
                  aria-label={tr("左对齐")}
                  data-tooltip={tr("左对齐")}
                  onClick={() => flow.alignSelection("left")}
                >
                  <AlignStartVertical size={15} />
                </button>
                <button
                  type="button"
                  aria-label={tr("水平居中")}
                  data-tooltip={tr("水平居中")}
                  onClick={() => flow.alignSelection("centerX")}
                >
                  <AlignCenterVertical size={15} />
                </button>
                <button
                  type="button"
                  aria-label={tr("右对齐")}
                  data-tooltip={tr("右对齐")}
                  onClick={() => flow.alignSelection("right")}
                >
                  <AlignEndVertical size={15} />
                </button>
                <button
                  type="button"
                  aria-label={tr("顶对齐")}
                  data-tooltip={tr("顶对齐")}
                  onClick={() => flow.alignSelection("top")}
                >
                  <AlignStartHorizontal size={15} />
                </button>
                <button
                  type="button"
                  aria-label={tr("垂直居中")}
                  data-tooltip={tr("垂直居中")}
                  onClick={() => flow.alignSelection("centerY")}
                >
                  <AlignCenterHorizontal size={15} />
                </button>
                <button
                  type="button"
                  aria-label={tr("底对齐")}
                  data-tooltip={tr("底对齐")}
                  onClick={() => flow.alignSelection("bottom")}
                >
                  <AlignEndHorizontal size={15} />
                </button>
              </>
            )}
            {flow.selection.length >= 1 && (
              <>
                <i />
                <div
                  className="flow-selection-style-anchor"
                  ref={bulkStyleAnchorRef}
                >
                  <button
                    type="button"
                    aria-label={tr("风格")}
                    aria-expanded={bulkStyleOpen}
                    data-tooltip={tr("风格")}
                    onClick={() => {
                      setBulkEdgeStyleOpen(false);
                      setBulkStyleOpen((open) => !open);
                    }}
                  >
                    <Palette size={15} />
                  </button>
                  {bulkStyleOpen && (
                    <div
                      className="flow-style-popover flow-selection-style-popover"
                      role="group"
                      aria-label={tr("切换风格")}
                    >
                      {styles.map((styleKey) => {
                        const preview = flowNodeVisual("blue", styleKey, dark);
                        const allMatch = flow.selection.every((id) => {
                          const n = flow.nodeMap.get(id);
                          return (n?.style ?? "soft") === styleKey;
                        });
                        return (
                          <button
                            key={styleKey}
                            type="button"
                            aria-pressed={allMatch}
                            onClick={() => {
                              flow.applyStyleToNodes(flow.selection, styleKey);
                              setBulkStyleOpen(false);
                            }}
                          >
                            <svg
                              viewBox="-2 -2 28 20"
                              width="24"
                              height="17"
                              aria-hidden="true"
                            >
                              <FlowShapeView
                                shape="process"
                                width={24}
                                height={16}
                                nodeStyle={styleKey}
                                fill={preview.fill}
                                stroke={preview.stroke}
                                strokeWidth={1.4}
                                strokeDasharray={preview.strokeDasharray}
                                gradientFrom={preview.gradientFrom}
                                gradientTo={preview.gradientTo}
                                gradientId={`flow-bulk-style-${styleKey}`}
                              />
                            </svg>
                            <span>{tr(FLOW_NODE_STYLES[styleKey])}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
            {flow.selectedEdges.length >= 1 && (
              <>
                <i />
                <div
                  className="flow-selection-style-anchor"
                  ref={bulkEdgeStyleAnchorRef}
                >
                  <button
                    type="button"
                    aria-label={tr("连线样式")}
                    aria-expanded={bulkEdgeStyleOpen}
                    data-tooltip={tr("连线样式")}
                    onClick={() => {
                      setBulkStyleOpen(false);
                      setBulkEdgeStyleOpen((open) => !open);
                    }}
                  >
                    <RoutingGlyph
                      routing={
                        selectedEdgeSummary.routing === "curve"
                          ? "curve"
                          : "elbow"
                      }
                    />
                  </button>
                  {bulkEdgeStyleOpen && (
                    <div
                      className="context-menu flow-selection-edge-popover"
                      role="menu"
                      aria-label={tr("连线样式")}
                    >
                      <div className="connection-style-menu">
                        <ConnectionStyleControls
                          routing={selectedEdgeSummary.routing}
                          arrowheads={selectedEdgeSummary.arrowheads}
                          selectionEffect={selectedEdgeSummary.selectionEffect}
                          alwaysFlow={selectedEdgeSummary.alwaysFlow}
                          onChange={(patch) => {
                            if (patch) {
                              flow.updateEdges(flow.selectedEdges, patch);
                            }
                          }}
                        />
                        <MenuSection label={tr("连线操作")}>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() =>
                              flow.reverseEdges(flow.selectedEdges)
                            }
                          >
                            <ArrowLeftRight size={14} />
                            <span>{tr("反转方向")}</span>
                          </button>
                        </MenuSection>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
            <i />
            {flow.selection.length >= 1 && (
              <>
                <button
                  type="button"
                  aria-label={tr("剪切")}
                  data-tooltip={tr("剪切")}
                  onClick={() => flow.copyNodes(flow.selection, { cut: true })}
                >
                  <Scissors size={15} />
                </button>
                <button
                  type="button"
                  aria-label={tr("创建副本")}
                  data-tooltip={tr("创建副本")}
                  onClick={() => flow.duplicateNodes(flow.selection)}
                >
                  <Copy size={15} />
                </button>
              </>
            )}
            <button
              type="button"
              className="flow-toolbar-danger"
              aria-label={tr("删除")}
              data-tooltip={tr("删除")}
              onClick={flow.deleteSelection}
            >
              <Trash2 size={15} />
            </button>
          </div>
        )}

      {flow.data.nodes.length === 0 && flow.isInteractive && (
        <div
          className="flow-empty-state"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <p className="flow-empty-title">{tr("当前流程图为空")}</p>
          <p className="flow-empty-hint">
            {tr("双击画布空白处、点击下方图形，或从模板开始")}
          </p>
          <div className="flow-empty-actions">
            {FLOW_TEMPLATES.filter((t) => t.kind !== "blank").map((tpl) => (
              <button
                key={tpl.kind}
                type="button"
                onClick={() => flow.applyTemplate(tpl.kind)}
              >
                {tr(tpl.name)}
              </button>
            ))}
            <button
              type="button"
              onClick={() => flow.drawioInputRef.current?.click()}
            >
              <FileUp size={14} />
              <span>{tr("导入 draw.io")}</span>
            </button>
          </div>
        </div>
      )}

      {flow.menu && flow.isInteractive && (
        <CanvasContextMenu x={flow.menu.x} y={flow.menu.y}>
          {menuEdge ? (
            <ConnectionStyleMenu
              count={targetEdges.length}
              routing={menuEdgeSummary.routing}
              arrowheads={menuEdgeSummary.arrowheads}
              selectionEffect={menuEdgeSummary.selectionEffect}
              alwaysFlow={menuEdgeSummary.alwaysFlow}
              hasLabel={targetEdges.length === 1 && !!targetEdges[0].label}
              canReverse={targetEdges.length > 0}
              onChange={(patch) => {
                if (patch) {
                  flow.updateEdges(targetEdgeIds, patch);
                }
                flow.setMenu(null);
              }}
              onEditLabel={() => {
                flow.setEditingEdge(menuEdge.id);
                flow.setMenu(null);
              }}
              onReverse={() => {
                flow.reverseEdges(targetEdgeIds);
                flow.setMenu(null);
              }}
              onDelete={() => flow.deleteEdges(targetEdgeIds)}
            />
          ) : menuNode ? (
            <>
              <MenuSection label={tr("节点操作")}>
                {targetNodeIds.length === 1 && (
                  <MenuButton
                    type="button"
                    role="menuitem"
                    shortcut="editLabel"
                    onClick={() => {
                      flow.startEditNode(menuNode.id);
                      flow.setMenu(null);
                    }}
                  >
                    <Pencil size={14} />
                    <span>{tr("编辑文字")}</span>
                  </MenuButton>
                )}
                <ContextSubmenu
                  label={tr("图形")}
                  icon={<Shapes size={14} />}
                >
                  {shapes.map((shape) => {
                    const entry = FLOW_SHAPES[shape];
                    return (
                      <button
                        key={shape}
                        type="button"
                        role="menuitemradio"
                        aria-checked={
                          targetNodes.length > 0 &&
                          targetNodes.every((n) => n.shape === shape)
                        }
                        onClick={() => {
                          flow.updateNodes(targetNodeIds, { shape });
                          flow.setMenu(null);
                        }}
                      >
                        <span>{tr(entry.name)}</span>
                      </button>
                    );
                  })}
                </ContextSubmenu>
                <ContextSubmenu
                  label={tr("风格")}
                  icon={<Palette size={14} />}
                >
                  {styles.map((styleKey) => (
                    <button
                      key={styleKey}
                      type="button"
                      role="menuitemradio"
                      aria-checked={
                        targetNodes.length > 0 &&
                        targetNodes.every(
                          (n) => (n.style ?? "soft") === styleKey,
                        )
                      }
                      onClick={() => {
                        flow.updateNodes(targetNodeIds, {
                          style: styleKey === "soft" ? undefined : styleKey,
                        });
                        flow.setMenu(null);
                      }}
                    >
                      <span>{tr(FLOW_NODE_STYLES[styleKey])}</span>
                    </button>
                  ))}
                </ContextSubmenu>
                <div
                  className="color-palette"
                  role="group"
                  aria-label={tr("颜色")}
                >
                  {tones.map((tone) => {
                    const sw = flowPalette(tone, dark);
                    return (
                      <button
                        key={tone}
                        type="button"
                        className="color-swatch"
                        role="menuitemradio"
                        aria-label={tr("颜色：{0}", tr(FLOW_TONES[tone]))}
                        aria-checked={
                          targetNodes.length > 0 &&
                          targetNodes.every((n) => n.tone === tone)
                        }
                        style={{ background: sw.fill, borderColor: sw.stroke }}
                        onClick={() => {
                          flow.updateNodes(targetNodeIds, { tone });
                          flow.setMenu(null);
                        }}
                      />
                    );
                  })}
                </div>
                <MenuButton
                  type="button"
                  role="menuitem"
                  shortcut="copy"
                  onClick={() => {
                    flow.copyNodes(targetNodeIds);
                    flow.setMenu(null);
                  }}
                >
                  <Copy size={14} />
                  <span>{tr("复制")}</span>
                </MenuButton>
                <MenuButton
                  type="button"
                  role="menuitem"
                  shortcut="cut"
                  onClick={() => {
                    flow.copyNodes(targetNodeIds, { cut: true });
                    flow.setMenu(null);
                  }}
                >
                  <Scissors size={14} />
                  <span>{tr("剪切")}</span>
                </MenuButton>
                <MenuButton
                  type="button"
                  role="menuitem"
                  shortcut="duplicate"
                  onClick={() => {
                    flow.duplicateNodes(targetNodeIds);
                    flow.setMenu(null);
                  }}
                >
                  <Copy size={14} />
                  <span>{tr("创建副本")}</span>
                </MenuButton>
              </MenuSection>
              <MenuSection label={tr("删除操作")}>
                <MenuButton
                  type="button"
                  className="danger"
                  role="menuitem"
                  shortcut="delete"
                  onClick={() => flow.deleteNodes(targetNodeIds)}
                >
                  <Trash2 size={14} />
                  <span>{tr("删除")}</span>
                </MenuButton>
              </MenuSection>
            </>
          ) : (
            <>
              <MenuSection label={tr("创建")}>
                <ContextSubmenu label={tr("新建节点")}>
                  {shapes.map((shape) => (
                    <button
                      key={shape}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        flow.createNodeAt(shape, flow.menu!.world, false);
                      }}
                    >
                      <span>{tr(FLOW_SHAPES[shape].name)}</span>
                    </button>
                  ))}
                </ContextSubmenu>
                <MenuButton
                  type="button"
                  role="menuitem"
                  shortcut="paste"
                  onClick={() => {
                    const world = flow.menu!.world;
                    flow.setMenu(null);
                    void flow.pasteFromMenu(world);
                  }}
                >
                  <ClipboardPaste size={14} />
                  <span>{tr("粘贴")}</span>
                </MenuButton>
                <ContextSubmenu label={tr("整理布局")}>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      flow.autoLayout("TB");
                      flow.setMenu(null);
                    }}
                  >
                    <span>{tr("纵向整理")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      flow.autoLayout("LR");
                      flow.setMenu(null);
                    }}
                  >
                    <span>{tr("横向整理")}</span>
                  </button>
                </ContextSubmenu>
              </MenuSection>
              <MenuSection label={tr("视图")}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    flow.fitFlowchart();
                    flow.setMenu(null);
                  }}
                >
                  <span>{tr("适应所有内容")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    flow.resetViewZoom();
                    flow.setMenu(null);
                  }}
                >
                  <span>{tr("重置缩放")}</span>
                </button>
              </MenuSection>
              <MenuSection label={tr("流程")}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    flow.setMenu(null);
                    flow.drawioInputRef.current?.click();
                  }}
                >
                  <FileUp size={14} />
                  <span>{tr("导入 draw.io")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    flow.setMenu(null);
                    flow.exportDrawio();
                  }}
                >
                  <Download size={14} />
                  <span>{tr("导出 draw.io")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={flow.exit}
                >
                  <X size={14} />
                  <span>{tr("退出流程图")}</span>
                </button>
              </MenuSection>
            </>
          )}
        </CanvasContextMenu>
      )}

      {flow.dockGhost && (
        <div
          className="flow-dock-ghost"
          aria-hidden="true"
          style={{
            left: flow.dockGhost.x,
            top: flow.dockGhost.y,
          }}
        >
          <svg
            width={FLOW_SHAPES[flow.dockGhost.shape].width * 0.72}
            height={FLOW_SHAPES[flow.dockGhost.shape].height * 0.72}
            viewBox={`-2 -2 ${FLOW_SHAPES[flow.dockGhost.shape].width + 4} ${FLOW_SHAPES[flow.dockGhost.shape].height + 4}`}
          >
            {((ghostVisual) => (
              <FlowShapeView
                shape={flow.dockGhost!.shape}
                width={FLOW_SHAPES[flow.dockGhost!.shape].width}
                height={FLOW_SHAPES[flow.dockGhost!.shape].height}
                nodeStyle={flow.defaultStyle}
                fill={ghostVisual.fill}
                stroke={ghostVisual.stroke}
                strokeWidth={1.8}
                strokeDasharray={ghostVisual.strokeDasharray}
                gradientFrom={ghostVisual.gradientFrom}
                gradientTo={ghostVisual.gradientTo}
                gradientId={`flow-ghost-${flow.dockGhost!.shape}`}
              />
            ))(
              flowNodeVisual(
                FLOW_SHAPES[flow.dockGhost.shape].tone,
                flow.defaultStyle,
                dark,
              ),
            )}
          </svg>
        </div>
      )}

      {flow.exitArmed && (
        <div className="flow-exit-hint" role="status">
          {tr("再按一次 Esc 退出流程图")}
        </div>
      )}

      {flow.notice && (
        <div
          className={`toast flow-notice ${flow.notice.tone === "error" ? "toast-error" : ""}`}
          role={flow.notice.tone === "error" ? "alert" : "status"}
        >
          <span>{flow.notice.text}</span>
          <button
            type="button"
            aria-label={tr("关闭提示")}
            onClick={flow.dismissNotice}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
}
