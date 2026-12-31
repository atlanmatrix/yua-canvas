import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { exportBoard, type Card } from "../../data";
import { t as tr } from "../../shared/i18n";
import {
  CalendarCheck,
  Code2,
  FileText,
  Image,
  ListTodo,
  Network,
  PanelsTopLeft,
  Terminal,
  Workflow,
} from "../../shared/icons";
import { FlowchartPreview } from "../flowchart/Flowchart";
import { MindMap } from "../editors/MindMap";
import { MatterCard } from "../schedule/MatterCard";
import { Diagram } from "../editors/Markdown";
import { Attachment } from "../editors/Attachment";
import { PdfPreview } from "../editors/PdfPreview";
import { ApplicationCard } from "../tools/ApplicationCard";
import { ToolCard, TOOL_ICONS } from "../tools/ToolCard";
import { TOOL_KINDS, type ToolKind } from "../tools/toolSchema";
import { GalleryCard } from "../gallery/GalleryCard";
import { isPdfFile, isTextFile, shouldHideTextCardTitle } from "./clipboard";
import { LockedContent } from "./ComponentLock";

export type CardIconComponent = ComponentType<{ size?: number }>;

export type CardRenameMeta = {
  label: string;
  placeholder?: string;
  allowEmpty?: boolean;
};

export type CardPreviewContext =
  | {
      mode: "static";
      onPdfPageChange?: (page: number) => void;
      onOpenCanvas?: (card: Card) => void;
      onToggleTask?: (card: Card, id: string) => void;
      onUnlock?: (card: Card) => void;
      onToolChange?: (card: Card, text: string) => void;
    }
  | {
      mode: "readonly";
      onEnterSubCanvas?: (card: Card) => void;
      onUnlockCard?: (card: Card) => void;
    };

export type CardTypeDefinition = {
  icon: CardIconComponent;
  isDiagram?: boolean;
  getTypeIconLabel?: (card: Card) => string;
  getTypeIconAriaLabel?: (card: Card) => string;
  renameMeta?: CardRenameMeta;
  renderPreview: (card: Card, ctx: CardPreviewContext) => ReactNode;
};

function TodoHeadingInline({ title }: { title: string }) {
  return (
    <div className="card-top">
      <span className="todo-title">
        <ListTodo size={13} />
        <span title={title || undefined}>{title || "TODO"}</span>
      </span>
    </div>
  );
}

function ReadonlyAsset({ card }: { card: Card }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!card.blob) return;
    const u = URL.createObjectURL(card.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [card.blob]);
  const encryptedDownload =
    card.lock || card.inheritedLock
      ? (e: React.MouseEvent) => {
          e.preventDefault();
          void exportBoard({ version: 1, cards: [card], groups: [] })
            .then((raw) => {
              const u = URL.createObjectURL(
                new Blob([raw], { type: "application/json" }),
              );
              const a = document.createElement("a");
              a.href = u;
              a.download = "encrypted-component.canvas.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(u), 1000);
            })
            .catch(() => {});
        }
      : undefined;
  return card.kind === "image" ? (
    <a href={url} download={card.title} onClick={encryptedDownload}>
      <img src={url} alt={card.title} />
    </a>
  ) : (
    <a href={url} download={card.title} onClick={encryptedDownload}>
      {tr("下载 ")}
      {card.title}
    </a>
  );
}

function renderToolPreview(card: Card, ctx: CardPreviewContext): ReactNode {
  if (ctx.mode === "readonly") return <ToolCard card={card} />;
  return (
    <ToolCard
      card={card}
      onChange={ctx.onToolChange ? (text) => ctx.onToolChange?.(card, text) : undefined}
    />
  );
}

function renderStaticTypeIcon(card: Card): ReactNode {
  const def = CARD_REGISTRY[card.kind];
  const Icon = def.icon;
  return (
    <div
      className="component-type-icon"
      aria-label={
        def.getTypeIconAriaLabel
          ? def.getTypeIconAriaLabel(card)
          : tr("{0} 组件", card.kind)
      }
    >
      <Icon size={24} />
    </div>
  );
}

const toolRegistryEntries = Object.fromEntries(
  TOOL_KINDS.map((kind): [ToolKind, CardTypeDefinition] => [
    kind,
    {
      icon: TOOL_ICONS[kind],
      renderPreview: renderToolPreview,
    },
  ]),
) as Record<ToolKind, CardTypeDefinition>;

export const CARD_REGISTRY: Record<Card["kind"], CardTypeDefinition> = {
  image: {
    icon: Image,
    getTypeIconLabel: () => "",
    renameMeta: { label: "图片名称", placeholder: "图片名称" },
    renderPreview: (card, ctx) =>
      ctx.mode === "readonly" ? (
        <ReadonlyAsset card={card} />
      ) : (
        <Attachment onPdfPageChange={ctx.onPdfPageChange} card={card} />
      ),
  },
  gallery: {
    icon: Image,
    renderPreview: (card, ctx) => {
      if (ctx.mode === "readonly") return <GalleryCard card={card} readOnly />;
      const cover = card.gallery?.[0];
      if (!cover?.blob) return renderStaticTypeIcon(card);
      return (
        <Attachment
          card={{ ...card, kind: "image", blob: cover.blob, mime: cover.mime }}
        />
      );
    },
  },
  file: {
    icon: FileText,
    getTypeIconLabel: (card) => (shouldHideTextCardTitle(card) ? "" : card.title),
    renderPreview: (card, ctx) => {
      if (ctx.mode === "readonly") {
        if (isPdfFile(card)) return <PdfPreview card={card} />;
        if (isTextFile(card)) return <Attachment card={card} />;
        return (
          <>
            <ReadonlyAsset card={card} />
            {/markdown/.test(card.mime || "") && <Attachment card={card} />}
          </>
        );
      }
      return <Attachment onPdfPageChange={ctx.onPdfPageChange} card={card} />;
    },
  },
  todo: {
    icon: ListTodo,
    renameMeta: { label: "待办名称" },
    renderPreview: (card, ctx) =>
      ctx.mode === "readonly" ? (
        <>
          <TodoHeadingInline title={card.title} />
          <ul>
            {card.tasks?.map((t) => (
              <li key={t.id}>
                {t.done ? "☑" : "☐"} {t.text}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <TodoHeadingInline title={card.title} />
          <div className="todo-list">
            {card.tasks?.map((t) => (
              <div
                key={t.id}
                data-task-id={t.id}
                className={`todo-row ${t.done ? "completed" : ""}`}
              >
                <input
                  type="checkbox"
                  aria-label={t.text}
                  checked={t.done}
                  readOnly={!ctx.onToggleTask}
                  onChange={() => ctx.onToggleTask?.(card, t.id)}
                />
                <span data-task-text>{t.text}</span>
              </div>
            ))}
          </div>
        </>
      ),
  },
  canvas: {
    icon: PanelsTopLeft,
    renameMeta: { label: "画布名称" },
    renderPreview: (card, ctx) => {
      if (ctx.mode === "readonly") {
        return (
          <button type="button" onClick={() => ctx.onEnterSubCanvas?.(card)}>
            {tr("进入 ")}
            {card.title}
          </button>
        );
      }
      return ctx.onOpenCanvas ? (
        <button
          className="group-canvas-open"
          aria-label={tr("进入子画布 {0}", card.title)}
          onClick={() => ctx.onOpenCanvas?.(card)}
        >
          <PanelsTopLeft size={36} />
          {card.title}
        </button>
      ) : (
        renderStaticTypeIcon(card)
      );
    },
  },
  mindmap: {
    icon: Network,
    isDiagram: true,
    renderPreview: (card) => <MindMap text={card.text} />,
  },
  mermaid: {
    icon: Network,
    isDiagram: true,
    renderPreview: (card) => (
      <div className="mermaid-preview">
        <Diagram source={card.text} language="mermaid" standalone />
      </div>
    ),
  },
  flowchart: {
    icon: Workflow,
    isDiagram: true,
    getTypeIconLabel: (card) => card.title || tr("流程图"),
    getTypeIconAriaLabel: () => tr("流程图"),
    renameMeta: {
      label: "流程图名称",
      placeholder: "流程图名称",
      allowEmpty: true,
    },
    renderPreview: (card) => <FlowchartPreview text={card.text} />,
  },
  vscode: {
    icon: Code2,
    renderPreview: (card) => <ApplicationCard card={card} />,
  },
  iterm2: {
    icon: Terminal,
    renderPreview: (card) => <ApplicationCard card={card} />,
  },
  matter: {
    icon: CalendarCheck,
    renderPreview: (card, ctx) =>
      ctx.mode === "readonly" ? (
        <MatterCard card={card} />
      ) : (
        <MatterCard
          card={card}
          onChange={
            ctx.onToolChange ? (text) => ctx.onToolChange?.(card, text) : undefined
          }
        />
      ),
  },
  ...toolRegistryEntries,
};

export function isDiagramCardKind(kind: Card["kind"]): boolean {
  return Boolean(CARD_REGISTRY[kind]?.isDiagram);
}

export function getCardTypeDefinition(kind: Card["kind"]): CardTypeDefinition {
  return CARD_REGISTRY[kind];
}

export function getCardRenameMeta(kind: Card["kind"]): CardRenameMeta {
  return CARD_REGISTRY[kind]?.renameMeta ?? { label: "画布名称" };
}

export function renderCardPreview(
  card: Card,
  ctx: CardPreviewContext,
): ReactNode {
  if (card.locked) {
    const onUnlock =
      ctx.mode === "readonly" ? ctx.onUnlockCard : ctx.onUnlock;
    return <LockedContent onUnlock={onUnlock ? () => onUnlock(card) : undefined} />;
  }
  return CARD_REGISTRY[card.kind].renderPreview(card, ctx);
}
