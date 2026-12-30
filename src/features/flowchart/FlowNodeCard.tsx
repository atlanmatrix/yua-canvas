import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from "react";
import type { Endpoint, MagneticTarget } from "../canvas/connections";
import { FlowShapeView, flowNodeVisual, flowPalette } from "./Flowchart";
import {
  FLOW_LIMITS,
  FLOW_NODE_STYLES,
  FLOW_SHAPES,
  FLOW_SIDES,
  FLOW_TONES,
  type FlowNode,
  type FlowNodeStyle,
  type FlowShape,
  type FlowTone,
} from "./flowchartData";
import { flowPort } from "./flowchartGeometry";
import { t as tr } from "../../shared/i18n";
import { Copy, Palette, Plus, Shapes, Trash2 } from "../../shared/icons";

const shapes = Object.keys(FLOW_SHAPES) as FlowShape[];
const tones = Object.keys(FLOW_TONES) as FlowTone[];
const styles = Object.keys(FLOW_NODE_STYLES) as FlowNodeStyle[];
const resizeEdges = ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const;

function InlineNodeEditor({
  initialValue,
  shape,
  textColor,
  editorFlushRef,
  onCommit,
  onCancel,
}: {
  initialValue: string;
  shape: FlowShape;
  textColor: string;
  editorFlushRef?: RefObject<(() => void) | null>;
  onCommit: (value: string, restoreFocus: boolean) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const finished = useRef(false);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.select();
  }, []);

  const commit = (restoreFocus: boolean) => {
    if (finished.current) return;
    finished.current = true;
    onCommitRef.current(valueRef.current.trim(), restoreFocus);
  };

  useEffect(() => {
    if (!editorFlushRef) return;
    const flush = () => commit(false);
    editorFlushRef.current = flush;
    return () => {
      if (editorFlushRef.current === flush) {
        editorFlushRef.current = null;
      }
    };
  }, [editorFlushRef]);

  return (
    <textarea
      ref={textareaRef}
      className={`flow-node-editor flow-node-editor-${shape}`}
      aria-label={tr("节点文字")}
      maxLength={FLOW_LIMITS.label}
      value={value}
      style={{ color: textColor }}
      onChange={(e) => {
        const next = e.target.value;
        valueRef.current = next;
        setValue(next);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => commit(false)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          commit(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finished.current = true;
          onCancel();
        }
      }}
    />
  );
}

export function FlowNodeCard({
  node,
  dark,
  selected,
  multiSelected,
  editing,
  menuOpen,
  connecting,
  connectionSource,
  connectionTarget,
  editorFlushRef,
  onPointerDown,
  onSelect,
  onStartEditing,
  onCommitLabel,
  onCancelEditing,
  onOpenMenu,
  onUpdateNode,
  onDuplicateNode,
  onDeleteNode,
  onResizeStart,
  onPortPointerDown,
  onKeyboardConnect,
}: {
  node: FlowNode;
  dark: boolean;
  selected: boolean;
  multiSelected: boolean;
  editing: boolean;
  menuOpen: boolean;
  connecting: boolean;
  connectionSource: boolean;
  connectionTarget?: MagneticTarget;
  editorFlushRef?: RefObject<(() => void) | null>;
  onPointerDown: (e: PointerEvent<HTMLElement>, nodeId: string) => void;
  onSelect: (nodeId: string) => void;
  onStartEditing: (nodeId: string) => void;
  onCommitLabel: (nodeId: string, label: string, restoreFocus: boolean) => void;
  onCancelEditing: (nodeId: string) => void;
  onOpenMenu: (nodeId: string, point: { x: number; y: number }) => void;
  onUpdateNode: (nodeId: string, patch: Partial<FlowNode>) => void;
  onDuplicateNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onResizeStart: (
    e: PointerEvent<HTMLDivElement>,
    node: FlowNode,
    edge: string,
  ) => void;
  onPortPointerDown: (
    e: PointerEvent<HTMLButtonElement>,
    endpoint: Endpoint,
  ) => void;
  onKeyboardConnect: (endpoint: Endpoint) => void;
}) {
  const gradId = `flow-node-grad-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const [popoverBelow, setPopoverBelow] = useState(false);
  const visual = flowNodeVisual(node.tone, node.style, dark);
  const currentStyle: FlowNodeStyle = node.style ?? "soft";

  useEffect(() => {
    if (!selected || multiSelected || editing || connecting) {
      setShapeMenuOpen(false);
      setStyleMenuOpen(false);
    }
  }, [selected, multiSelected, editing, connecting]);

  return (
    <article
      className={[
        "flow-node-card",
        `flow-shape-${node.shape}`,
        selected ? "selected" : "",
        editing ? "is-editing" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-card-id={node.id}
      data-flow-node={node.id}
      data-flow-style={currentStyle}
      data-selected={selected || undefined}
      data-menu-open={menuOpen || undefined}
      data-connection-source={connectionSource || undefined}
      data-multi-selected={multiSelected || undefined}
      tabIndex={editing ? -1 : 0}
      aria-label={node.label || tr(FLOW_SHAPES[node.shape].name)}
      style={{
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        onPointerDown(e, node.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!editing) onStartEditing(node.id);
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || editing) return;
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          onOpenMenu(node.id, {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          });
        } else if (e.key === "F2") {
          if (!selected) return;
          e.preventDefault();
          e.stopPropagation();
          onStartEditing(node.id);
        } else if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          if (selected) onStartEditing(node.id);
          else onSelect(node.id);
        } else if (e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onSelect(node.id);
        }
      }}
    >
      <svg
        className="flow-node-svg"
        viewBox={`0 0 ${node.width} ${node.height}`}
        aria-hidden="true"
      >
        <FlowShapeView
          shape={node.shape}
          width={node.width}
          height={node.height}
          nodeStyle={node.style}
          fill={visual.fill}
          stroke={visual.stroke}
          strokeWidth={visual.strokeWidth}
          strokeDasharray={visual.strokeDasharray}
          gradientFrom={visual.gradientFrom}
          gradientTo={visual.gradientTo}
          gradientId={gradId}
          strokeLinejoin="round"
        />
      </svg>

      {editing ? (
        <InlineNodeEditor
          key={node.id}
          initialValue={node.label}
          shape={node.shape}
          textColor={visual.textColor}
          editorFlushRef={editorFlushRef}
          onCommit={(label, restoreFocus) =>
            onCommitLabel(node.id, label, restoreFocus)
          }
          onCancel={() => onCancelEditing(node.id)}
        />
      ) : (
        <div
          className={`flow-node-label flow-node-label-${node.shape}`}
          style={{ color: visual.textColor }}
        >
          {node.label}
        </div>
      )}

      {!editing &&
        !connecting &&
        resizeEdges.map((edge) => (
          <div
            key={edge}
            className={`resize-handle resize-${edge}`}
            data-flow-resize={edge}
            onPointerDown={(e) => {
              e.stopPropagation();
              onResizeStart(e, node, edge);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          />
        ))}

      {!editing &&
        FLOW_SIDES.map((side) => {
          const endpoint: Endpoint = { card: node.id, side };
          const point = flowPort(node, side);
          const magnet =
            connectionTarget &&
            connectionTarget.card === node.id &&
            connectionTarget.side === side
              ? connectionTarget
              : undefined;
          return (
            <button
              key={side}
              type="button"
              className={`connection-port port-${side} ${magnet ? "target-active" : ""}`}
              style={
                {
                  left: point.x - node.x,
                  top: point.y - node.y,
                  "--magnet-x": `${magnet?.pullX ?? 0}px`,
                  "--magnet-y": `${magnet?.pullY ?? 0}px`,
                } as CSSProperties
              }
              aria-label={tr(
                "连接 {0} {1}",
                node.label || tr(FLOW_SHAPES[node.shape].name),
                side,
              )}
              aria-haspopup="dialog"
              data-port-card={node.id}
              data-port-side={side}
              data-flow-port={side}
              onPointerDown={(e) => onPortPointerDown(e, endpoint)}
              onClick={(e) => {
                e.stopPropagation();
                if (e.detail === 0) onKeyboardConnect(endpoint);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                const step = {
                  ArrowUp: -1,
                  ArrowLeft: -1,
                  ArrowDown: 1,
                  ArrowRight: 1,
                }[e.key];
                if (!step) return;
                e.preventDefault();
                e.stopPropagation();
                const siblings = Array.from(
                  e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                    ":scope > .connection-port",
                  ),
                );
                const idx = siblings.indexOf(e.currentTarget);
                siblings[
                  (idx + step + siblings.length) % siblings.length
                ]?.focus({ preventScroll: true });
              }}
            >
              <Plus size={12} aria-hidden="true" />
            </button>
          );
        })}

      {!editing && !connecting && !multiSelected && (
        <div
          className="card-toolbar flow-node-toolbar"
          role="toolbar"
          aria-label={tr("节点操作")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Escape" && (shapeMenuOpen || styleMenuOpen)) {
              e.preventDefault();
              e.stopPropagation();
              setShapeMenuOpen(false);
              setStyleMenuOpen(false);
            }
          }}
        >
          <div className="flow-shape-picker-anchor">
            <button
              type="button"
              aria-label={tr("图形")}
              aria-expanded={shapeMenuOpen}
              data-tooltip={tr("图形")}
              onClick={(e) => {
                setStyleMenuOpen(false);
                if (!shapeMenuOpen) {
                  setPopoverBelow(
                    e.currentTarget.getBoundingClientRect().top < 170,
                  );
                }
                setShapeMenuOpen((open) => !open);
              }}
            >
              <Shapes size={14} />
            </button>
            {shapeMenuOpen && (
              <div
                className="flow-shape-popover"
                data-placement={popoverBelow ? "bottom" : "top"}
                role="group"
                aria-label={tr("切换图形")}
              >
                {shapes.map((shape) => {
                  const entry = FLOW_SHAPES[shape];
                  return (
                    <button
                      key={shape}
                      type="button"
                      aria-pressed={node.shape === shape}
                      onClick={() => {
                        if (node.shape !== shape) {
                          onUpdateNode(node.id, { shape });
                        }
                        setShapeMenuOpen(false);
                      }}
                    >
                      <svg viewBox="-2 -2 28 20" width="24" height="17" aria-hidden="true">
                        <FlowShapeView
                          shape={shape}
                          width={24}
                          height={16}
                          nodeStyle={node.style}
                          fill={visual.fill}
                          stroke={visual.stroke}
                          strokeWidth={1.4}
                          strokeDasharray={visual.strokeDasharray}
                          gradientFrom={visual.gradientFrom}
                          gradientTo={visual.gradientTo}
                          gradientId={`${gradId}-shape-${shape}`}
                        />
                      </svg>
                      <span>{tr(entry.name)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="flow-style-picker-anchor">
            <button
              type="button"
              aria-label={tr("风格")}
              aria-expanded={styleMenuOpen}
              data-tooltip={tr("风格")}
              onClick={(e) => {
                setShapeMenuOpen(false);
                if (!styleMenuOpen) {
                  setPopoverBelow(
                    e.currentTarget.getBoundingClientRect().top < 170,
                  );
                }
                setStyleMenuOpen((open) => !open);
              }}
            >
              <Palette size={14} />
            </button>
            {styleMenuOpen && (
              <div
                className="flow-style-popover"
                data-placement={popoverBelow ? "bottom" : "top"}
                role="group"
                aria-label={tr("切换风格")}
              >
                {styles.map((styleKey) => {
                  const preview = flowNodeVisual(node.tone, styleKey, dark);
                  return (
                    <button
                      key={styleKey}
                      type="button"
                      aria-pressed={currentStyle === styleKey}
                      onClick={() => {
                        if (currentStyle !== styleKey) {
                          onUpdateNode(node.id, {
                            style: styleKey === "soft" ? undefined : styleKey,
                          });
                        }
                        setStyleMenuOpen(false);
                      }}
                    >
                      <svg viewBox="-2 -2 28 20" width="24" height="17" aria-hidden="true">
                        <FlowShapeView
                          shape={node.shape}
                          width={24}
                          height={16}
                          nodeStyle={styleKey}
                          fill={preview.fill}
                          stroke={preview.stroke}
                          strokeWidth={1.4}
                          strokeDasharray={preview.strokeDasharray}
                          gradientFrom={preview.gradientFrom}
                          gradientTo={preview.gradientTo}
                          gradientId={`${gradId}-opt-${styleKey}`}
                        />
                      </svg>
                      <span>{tr(FLOW_NODE_STYLES[styleKey])}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="flow-toolbar-colors" role="group" aria-label={tr("颜色")}>
            {tones.map((tone) => {
              const sw = flowPalette(tone, dark);
              return (
                <button
                  key={tone}
                  type="button"
                  className="flow-toolbar-swatch"
                  aria-pressed={node.tone === tone}
                  aria-label={tr("颜色：{0}", tr(FLOW_TONES[tone]))}
                  title={tr(FLOW_TONES[tone])}
                  style={{ background: sw.fill, borderColor: sw.stroke }}
                  onClick={() => {
                    if (node.tone !== tone) onUpdateNode(node.id, { tone });
                  }}
                />
              );
            })}
          </div>
          <button
            type="button"
            aria-label={tr("创建副本")}
            data-tooltip={tr("创建副本")}
            onClick={() => onDuplicateNode(node.id)}
          >
            <Copy size={14} />
          </button>
          <button
            type="button"
            className="flow-toolbar-danger"
            aria-label={tr("删除")}
            data-tooltip={tr("删除")}
            onClick={() => onDeleteNode(node.id)}
          >
            <Trash2 size={14} />
          </button>
        </div>
      )}
    </article>
  );
}
