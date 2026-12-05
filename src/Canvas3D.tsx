import { FlowchartPreview } from "./Flowchart";
import { MindMap } from "./MindMap";
import { StyledNoteText } from "./NoteText";
import { AgentCard } from "./AgentCard";
import { MatterCard } from "./MatterCard";
import { ScheduleCard } from "./ScheduleCard";
import { LockedContent } from "./ComponentLock";
import { t as tr, useDarkTheme, usePreferences } from "./i18n";
import { StrokeView } from "./PaintLayer";
import {
  diagramFrameStyle,
  isDiagramKind,
  PreviewFrame,
  Mask,
  TypeIcon,
  presentationHidden,
  GroupList,
  Remark,
  groupFrame,
  groupCards,
} from "./CardPresentation";
import { textCss } from "./presentation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Bot,
  CalendarCheck,
  CalendarRange,
  FileText,
  Network,
  Workflow,
  Code2,
  Terminal,
  Image as ImageIcon,
  ListTodo,
  PanelsTopLeft,
  RotateCcw,
  X,
} from "./icons";
import type { Board, Card } from "./storage";
import { cardRect } from "./geometry";
import { CardStrokeLayer } from "./CardPaintOverlay";
import { connectionGeometry } from "./connections";
import { ConnectionArrow, connectionMarkers } from "./ConnectionArrow";
import { isTextFile, fileText } from "./clipboard";
import { Diagram } from "./Markdown";
import { ApplicationCard } from "./ApplicationCard";
import { isApplicationKind } from "./appAssociations";
import { TOOL_ICONS, ToolCard } from "./ToolCard";
import { isToolKind } from "./tools";
import { PreferencesControls } from "./PreferencesControls";
import { CodePreview } from "./CodePreview";
import { languageForFile } from "./textFormats";
import { surfaceColor, customColor } from "./presentation";
import { canvas3DLayers, type Canvas3DLayer } from "./canvas3dGeometry";
import "./styles/features/canvas3d.css";

const initialCamera = () => ({ pitch: 48, yaw: -18, zoom: 1, x: 0, y: 0 });
const clampZoom = (zoom: number) => Math.max(0.15, Math.min(5, zoom));
const icons = {
  text: FileText,
  image: ImageIcon,
  file: FileText,
  todo: ListTodo,
  canvas: PanelsTopLeft,
  miniature: Box,
  mindmap: Network,
  mermaid: Network,
  flowchart: Workflow,
  vscode: Code2,
  iterm2: Terminal,
  agent: Bot,
  schedule: CalendarRange,
  matter: CalendarCheck,
  ...TOOL_ICONS,
};

function ComponentPreview({
  card,
  workspaceRoot,
}: {
  card: Card;
  workspaceRoot: Board;
}) {
  const [image, setImage] = useState("");
  const [text, setText] = useState("");
  useEffect(() => {
    if (card.masked || card.displayMode === "small" || !card.blob) return;
    if (card.kind === "image" || card.kind === "miniature") {
      const url = URL.createObjectURL(card.blob);
      setImage(url);
      return () => URL.revokeObjectURL(url);
    }
    if (card.kind !== "file" || !isTextFile(card)) return;
    let active = true;
    void fileText(card.blob.slice(0, 64 * 1024))
      .then((value) => {
        if (active) setText(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    card.kind,
    card.blob,
    card.title,
    card.mime,
    card.masked,
    card.displayMode,
  ]);
  if (card.locked) return <LockedContent />;
  if (card.masked) return <Mask />;
  if (card.displayMode === "small") return <TypeIcon card={card} showName />;
  if (card.kind === "agent") return <AgentCard card={card} />;
  if (card.kind === "matter") return <MatterCard card={card} />;
  if (card.kind === "calendar" || card.kind === "schedule")
    return <ScheduleCard card={card} workspaceRoot={workspaceRoot} />;
  if (isToolKind(card.kind)) return <ToolCard card={card} />;
  if ((card.kind === "image" || card.kind === "miniature") && image)
    return <img src={image} alt={card.title} draggable={false} />;
  if (card.kind === "text")
    return (
      <pre style={textCss(card.textStyle)}>
        {
          <StyledNoteText
            text={card.text.slice(0, 3000)}
            textStyle={card.textStyle}
            textRuns={card.textRuns?.filter((run) => run.from < 3000)}
          />
        }
      </pre>
    );
  if (isApplicationKind(card.kind)) return <ApplicationCard card={card} />;
  if (card.kind === "mindmap")
    return (
      <PreviewFrame card={card}>
        <MindMap text={card.text} />
      </PreviewFrame>
    );
  if (card.kind === "flowchart") return <FlowchartPreview text={card.text} />;
  if (card.kind === "mermaid")
    return (
      <div className="mermaid-preview">
        <Diagram source={card.text} language="mermaid" standalone />
      </div>
    );
  if (card.kind === "todo")
    return (
      <ul>
        {card.tasks?.slice(0, 30).map((task) => (
          <li key={task.id}>
            {task.done ? "☑" : "☐"} {task.text}
          </li>
        ))}
      </ul>
    );
  if (card.kind === "file" && text)
    return (
      <CodePreview
        source={text.slice(0, 3000)}
        language={languageForFile(card.title)}
      />
    );
  return (
    <div className="canvas3d-component-symbol">
      {card.kind === "canvas" ? (
        <>
          <PanelsTopLeft size={42} />
          <span>
            {card.canvas?.cards.length || 0}
            {tr(" 个组件")}
          </span>
        </>
      ) : card.kind === "miniature" ? (
        <>
          <Box size={42} />
          <span>{tr("3D 场景")}</span>
        </>
      ) : (
        <>
          <FileText size={42} />
          <span>{card.title}</span>
        </>
      )}
    </div>
  );
}

function HierarchyLink({
  parent,
  child,
  gap,
}: {
  parent: Canvas3DLayer;
  child: Canvas3DLayer;
  gap: number;
}) {
  if (!child.source) return null;
  const rect = cardRect(child.source);
  const start = {
    x: parent.x + (rect.x - parent.bounds.x + rect.width / 2) * parent.scale,
    y: parent.y + (rect.y - parent.bounds.y + rect.height / 2) * parent.scale,
    z: -parent.depth * gap,
  };
  const dx = child.x + child.width / 2 - start.x,
    dy = child.y - start.y,
    dz = -(child.depth - parent.depth) * gap;
  return (
    <div
      className="canvas3d-hierarchy-link"
      aria-hidden="true"
      style={{
        width: Math.hypot(dx, dy, dz),
        transform: `translate3d(${start.x}px,${start.y}px,${start.z}px) rotateZ(${Math.atan2(dy, dx)}rad) rotateY(${-Math.atan2(dz, Math.hypot(dx, dy))}rad)`,
      }}
    />
  );
}

export function Canvas3D({
  root,
  path,
  onClose,
  onOpen,
}: {
  root: Board;
  path: string[];
  onClose: () => void;
  onOpen: (path: string[], card?: string) => void;
}) {
  const { language } = usePreferences();
  const dark = useDarkTheme();
  const layers = useMemo(() => canvas3DLayers(root), [root, language]);
  const layerByKey = useMemo(
    () => new Map(layers.map((layer) => [layer.key, layer])),
    [layers],
  );
  const pathKey = JSON.stringify(path);
  const [camera, setCamera] = useState(initialCamera);
  const gap = 220;
  const [size, setSize] = useState({ width: 1000, height: 700 });
  const stage = useRef<HTMLDivElement>(null),
    page = useRef<HTMLElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0),
    distance = useRef(0);
  const depth = Math.max(...layers.map((l) => l.depth));
  const span =
    Math.max(...layers.map((l) => l.x + l.width)) -
    Math.min(...layers.map((l) => l.x));
  const fit = Math.min(
    1.2,
    (size.width - 80) / Math.max(720, span),
    (size.height - 100) / (500 + depth * gap * 0.8),
  );
  const reset = () => setCamera(initialCamera());
  const activate = useCallback(
    (layer: Canvas3DLayer, card?: string) => {
      if (performance.now() < moved.current) return;
      onOpen(layer.path, card);
    },
    [onOpen],
  );
  useEffect(() => {
    page.current?.focus({ preventScroll: true });
    const el = stage.current;
    if (!el) return;
    const measure = () =>
      setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      setCamera((c) => ({
        ...c,
        zoom: clampZoom(c.zoom * Math.exp(-event.deltaY * 0.002)),
      }));
    };
    const cancel = () => {
      pointers.current.clear();
      distance.current = 0;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("blur", cancel);
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("blur", cancel);
    };
  }, []);

  // Camera changes only update the scene transform; static card previews stay mounted.
  const sceneContent = useMemo(
    () => (
      <>
        {layers.map((layer) => {
          const parent = layer.parent
            ? layerByKey.get(layer.parent)
            : undefined;
          return parent ? (
            <HierarchyLink
              key={layer.key}
              parent={parent}
              child={layer}
              gap={gap}
            />
          ) : null;
        })}
        {layers.map((layer, layerIndex) => (
          <div
            key={layer.key}
            className={
              "canvas3d-layer" + (layer.key === pathKey ? " current" : "")
            }
            data-3d-layer={layer.key}
            data-depth={layer.depth}
            style={{
              width: layer.width,
              height: layer.height,
              transform: `translate3d(${layer.x}px,${layer.y}px,${-layer.depth * gap}px)`,
            }}
          >
            <div className="canvas3d-layer-title" title={layer.trail}>
              <span>{String(layer.depth + 1).padStart(2, "0")}</span>
              {layer.name}
            </div>
            <div
              className="canvas3d-layer-content"
              style={{
                transform: `scale(${layer.scale}) translate(${-layer.bounds.x}px,${-layer.bounds.y}px)`,
              }}
            >
              {layer.board.groups
                .filter((g) => !presentationHidden(layer.board, g.parent))
                .map(
                  (g) =>
                    g.bounds && (
                      <div
                        key={g.id}
                        className="canvas3d-group"
                        style={{
                          left: groupFrame(g).x,
                          top: groupFrame(g).y,
                          width: groupFrame(g).width,
                          height: groupFrame(g).height,
                          borderColor: g.color,
                        }}
                      >
                        <span>{g.masked ? tr("已遮罩") : g.name}</span>
                        {g.masked ? (
                          <Mask />
                        ) : g.displayMode === "list" ? (
                          <GroupList
                            group={g}
                            cards={groupCards(layer.board, g.id)}
                          />
                        ) : null}
                        {!g.masked && <Remark text={g.remark} />}
                      </div>
                    ),
                )}
              <svg
                className="canvas3d-connections"
                aria-hidden="true"
                style={{
                  left: layer.bounds.x,
                  top: layer.bounds.y,
                  width: layer.bounds.width,
                  height: layer.bounds.height,
                }}
                viewBox={`${layer.bounds.x} ${layer.bounds.y} ${layer.bounds.width} ${layer.bounds.height}`}
              >
                <defs>
                  <ConnectionArrow
                    id={`preview-arrow-${layerIndex}`}
                    size={8}
                    color={dark ? "var(--connection-color)" : "#94a3b8"}
                  />
                </defs>
                {layer.board.connections
                  ?.filter((c) =>
                    [c.from.card, c.to.card].every((id) => {
                      const card = layer.board.cards.find((c) => c.id === id);
                      return (
                        card && !presentationHidden(layer.board, card.group)
                      );
                    }),
                  )
                  .map((c) => {
                    const { d, midpoint } = connectionGeometry(
                      c,
                      layer.board.cards,
                    );
                    return (
                      <g key={c.id}>
                        <path
                          d={d}
                          {...connectionMarkers(
                            c.arrowheads,
                            `preview-arrow-${layerIndex}`,
                          )}
                        />
                        {c.label && (
                          <text
                            x={midpoint.x}
                            y={midpoint.y - 8}
                            textAnchor="middle"
                          >
                            {c.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
              </svg>
              {layer.board.cards
                .filter((card) => !presentationHidden(layer.board, card.group))
                .map((card) => {
                  const r = cardRect(card),
                    Icon = icons[card.kind];
                  const name = card.masked
                    ? tr("已遮罩")
                    : card.displayMode === "small"
                      ? tr("{0} 组件", card.kind)
                      : card.title ||
                        (card.kind === "text"
                          ? card.text.slice(0, 60)
                          : card.kind === "todo"
                            ? tr("任务")
                            : card.kind === "matter"
                              ? tr("事项")
                              : tr("组件"));
                  return (
                    <div
                      key={card.id}
                      className="canvas3d-component"
                      data-3d-card={card.id}
                      data-custom-color={customColor(card.color)}
                      role="button"
                      tabIndex={0}
                      aria-label={tr("{0}：{1}", layer.trail, name)}
                      title={tr("双击进入画布并打开组件")}
                      style={{
                        left: r.x,
                        top: r.y,
                        width: r.width,
                        height: r.height,
                        background: surfaceColor(card.color),
                        ...diagramFrameStyle(card),
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        activate(layer, card.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          e.stopPropagation();
                          onOpen(layer.path, card.id);
                        }
                      }}
                    >
                      {!isDiagramKind(card.kind) &&
                        card.displayMode !== "small" &&
                        !card.masked && (
                          <div className="canvas3d-component-title">
                            <Icon size={15} />
                            <span>{name}</span>
                          </div>
                        )}
                      <div className="canvas3d-component-body">
                        <ComponentPreview card={card} workspaceRoot={root} />
                        <CardStrokeLayer card={card} rect={r} />
                        {!card.masked && <Remark text={card.remark} />}
                      </div>
                    </div>
                  );
                })}
              <svg className="share-paint">
                {!layer.board.strokesHidden && (
                  <StrokeView strokes={layer.board.strokes} />
                )}
              </svg>
            </div>
          </div>
        ))}
      </>
    ),
    [layers, layerByKey, pathKey, gap, activate, onOpen, root],
  );

  return (
    <section
      ref={page}
      className="canvas3d-page"
      aria-label={tr("3D 画布预览")}
      tabIndex={-1}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
          return;
        }
        if ((e.target as HTMLElement).closest("input,select,button")) return;
        if (
          [
            "ArrowLeft",
            "ArrowRight",
            "ArrowUp",
            "ArrowDown",
            "+",
            "=",
            "-",
            "0",
          ].includes(e.key)
        )
          e.preventDefault();
        if (e.key === "0") reset();
        else if (["+", "=", "-"].includes(e.key))
          setCamera((c) => ({
            ...c,
            zoom: clampZoom(c.zoom * (e.key === "-" ? 1 / 1.2 : 1.2)),
          }));
        else if (e.key.startsWith("Arrow"))
          setCamera((c) => ({
            ...c,
            yaw:
              c.yaw +
              (e.key === "ArrowLeft" ? -8 : e.key === "ArrowRight" ? 8 : 0),
            pitch: Math.max(
              -90,
              Math.min(
                90,
                c.pitch +
                  (e.key === "ArrowUp" ? 8 : e.key === "ArrowDown" ? -8 : 0),
              ),
            ),
          }));
      }}
    >
      <div className="canvas3d-actions">
        <PreferencesControls />
        <button
          onClick={reset}
          aria-label={tr("重置 3D 视角")}
          data-tooltip={tr("重置")}
        >
          <RotateCcw size={19} />
        </button>
        <button
          onClick={onClose}
          aria-label={tr("退出预览")}
          data-tooltip={tr("退出预览")}
        >
          <X size={20} />
        </button>
      </div>
      <div
        ref={stage}
        className="canvas3d-stage"
        data-testid="canvas3d-stage"
        aria-label={tr("拖动旋转，滚轮缩放，Shift 或右键拖动平移")}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (![0, 1, 2].includes(e.button)) return;
          if (e.button !== 0) e.preventDefault();
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          try {
            (e.target as Element).setPointerCapture(e.pointerId);
          } catch {}
          const points = [...pointers.current.values()];
          if (points.length === 2)
            distance.current = Math.hypot(
              points[0].x - points[1].x,
              points[0].y - points[1].y,
            );
        }}
        onPointerMove={(e) => {
          const previous = pointers.current.get(e.pointerId);
          if (!previous) return;
          const dx = e.clientX - previous.x,
            dy = e.clientY - previous.y;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (Math.hypot(dx, dy) < 0.5) return;
          moved.current = performance.now() + 250;
          const points = [...pointers.current.values()];
          if (points.length >= 2) {
            const next = Math.hypot(
                points[0].x - points[1].x,
                points[0].y - points[1].y,
              ),
              previousDistance = distance.current;
            distance.current = next;
            setCamera((c) => ({
              ...c,
              zoom:
                previousDistance > 0
                  ? clampZoom((c.zoom * next) / previousDistance)
                  : c.zoom,
              x: c.x + dx / 2,
              y: c.y + dy / 2,
            }));
          } else if (e.shiftKey || e.buttons === 2 || e.buttons === 4)
            setCamera((c) => ({ ...c, x: c.x + dx, y: c.y + dy }));
          else
            setCamera((c) => ({
              ...c,
              yaw: (c.yaw + dx * 0.35) % 360,
              pitch: Math.max(-90, Math.min(90, c.pitch - dy * 0.35)),
            }));
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          distance.current = 0;
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          distance.current = 0;
        }}
        onLostPointerCapture={(e) => {
          pointers.current.delete(e.pointerId);
          distance.current = 0;
        }}
      >
        <div className="canvas3d-origin">
          <div
            className="canvas3d-scene"
            data-testid="canvas3d-scene"
            data-pitch={camera.pitch}
            data-yaw={camera.yaw}
            data-zoom={camera.zoom}
            style={{
              transform: `translate3d(${camera.x}px,${camera.y}px,0) scale(${Math.max(0.01, fit) * camera.zoom}) rotateY(${camera.yaw}deg) rotateX(${camera.pitch}deg) translateZ(${(depth * gap) / 2}px)`,
            }}
          >
            {sceneContent}
          </div>
        </div>
      </div>
    </section>
  );
}
