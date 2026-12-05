import type { ComponentType } from "react";
import {
  Bot,
  Box,
  Calculator,
  Code2,
  FileText,
  Image,
  LayoutGrid,
  ListTodo,
  Monitor,
  Network,
  PanelsTopLeft,
  Play,
  Type,
  Workflow,
} from "./icons";
import { isPdfFile } from "./clipboard";
import { isXlsxFile, officeKind } from "./files";
import { isApplicationKind } from "./appAssociations";
import { isToolKind, TOOL_NAMES } from "./tools";
import { isGameKind } from "./relaxGames";
import { parseMindMap } from "./mindMapData";
import { buildCardUrl } from "./canvasUrl";
import { t as tr } from "./i18n";
import {
  formatClockTime,
  formatIsoDate,
  isCalendarKind,
  matterToScheduleItem,
  parseMatterState,
  type ScheduleItem,
} from "./scheduleData";
import type { Board, Card } from "./storage";

export const CONTENT_GROUP_ORDER = [
  "text",
  "todo",
  "image",
  "pdf",
  "docx",
  "xlsx",
  "pptx",
  "file",
  "canvas",
  "mindmap",
  "flowchart",
  "mermaid",
  "agent",
  "miniature",
  "application",
  "tool",
  "relax",
] as const;

export type ContentGroupKey = (typeof CONTENT_GROUP_ORDER)[number];

export const CONTENT_GROUP_LABELS: Record<ContentGroupKey, string> = {
  text: "文本",
  todo: "任务",
  image: "图片",
  pdf: "PDF 文档",
  docx: "Word 文档",
  xlsx: "Excel 表格",
  pptx: "PPT 演示文稿",
  file: "文件",
  canvas: "子画布",
  mindmap: "思维导图",
  flowchart: "流程图",
  mermaid: "Mermaid",
  agent: "Agent",
  miniature: "Miniature",
  application: "应用关联",
  tool: "工具",
  relax: "Relax",
};

export const CONTENT_GROUP_ICONS: Record<
  ContentGroupKey,
  ComponentType<{ size?: number }>
> = {
  text: Type,
  todo: ListTodo,
  image: Image,
  pdf: FileText,
  docx: FileText,
  xlsx: LayoutGrid,
  pptx: Monitor,
  file: FileText,
  canvas: PanelsTopLeft,
  mindmap: Network,
  flowchart: Workflow,
  mermaid: Network,
  agent: Bot,
  miniature: Box,
  application: Code2,
  tool: Calculator,
  relax: Play,
};

export type CreatedContentEntry = {
  cardId: string;
  path: string[];
  canvasBreadcrumb: string;
  date: string;
  timeLabel: string;
  createdAt: number;
  groupKey: ContentGroupKey;
  label: string;
  href: string;
};

export type CreatedContentGroup = {
  key: ContentGroupKey;
  label: string;
  items: CreatedContentEntry[];
};

export type LinkedMatterItem = {
  cardId: string;
  path: string[];
  canvasBreadcrumb: string;
  href: string;
  item: ScheduleItem;
};

export type WorkspaceScheduleEntries = {
  matters: LinkedMatterItem[];
  mattersByItemId: Map<string, LinkedMatterItem>;
  createdGroupsByDate: Map<string, CreatedContentGroup[]>;
  createdCountByDate: Map<string, number>;
};

export function classifyCardGroup(card: Card): ContentGroupKey {
  if (card.kind === "file") {
    if (isXlsxFile(card)) return "xlsx";
    const office = officeKind(card);
    if (office === "docx") return "docx";
    if (office === "pptx") return "pptx";
    if (isPdfFile(card)) return "pdf";
    return "file";
  }
  if (isApplicationKind(card.kind)) return "application";
  if (isGameKind(card.kind)) return "relax";
  if (isToolKind(card.kind)) return "tool";
  switch (card.kind) {
    case "text":
    case "todo":
    case "image":
    case "canvas":
    case "mindmap":
    case "flowchart":
    case "mermaid":
    case "agent":
    case "miniature":
      return card.kind;
    default:
      return "file";
  }
}

function firstNonEmptyLine(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) || ""
  );
}

function truncateLabel(text: string, max = 48): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function cardLinkLabel(card: Card): string {
  if (card.masked) return tr("已遮罩");
  const title = card.title.trim();
  switch (card.kind) {
    case "text": {
      const line = firstNonEmptyLine(card.text);
      if (line) return truncateLabel(line);
      return title || tr("未命名文本");
    }
    case "todo": {
      if (title) return truncateLabel(title);
      const firstTask = card.tasks?.find((t) => t.text.trim())?.text.trim();
      if (firstTask) return truncateLabel(firstTask);
      return tr("任务列表");
    }
    case "image":
      return truncateLabel(title || tr("图片"));
    case "file":
      return truncateLabel(title || tr("未命名文件"));
    case "canvas":
      return truncateLabel(title || tr("子画布"));
    case "mindmap": {
      if (title && title !== "思维导图" && title !== "Mind map") {
        return truncateLabel(title);
      }
      try {
        const rootText = parseMindMap(card.text).root.text.trim();
        if (rootText) return truncateLabel(rootText);
      } catch {
        // Ignore malformed mindmap text
      }
      return truncateLabel(title || tr("思维导图"));
    }
    case "flowchart":
      return truncateLabel(title || tr("流程图"));
    case "mermaid": {
      if (title) return truncateLabel(title);
      const line = firstNonEmptyLine(card.text);
      return truncateLabel(line || "Mermaid");
    }
    case "vscode":
    case "iterm2": {
      if (title) return truncateLabel(title);
      const line = firstNonEmptyLine(card.text);
      return truncateLabel(line || (card.kind === "vscode" ? "VS Code" : "iTerm2"));
    }
    case "agent":
      return truncateLabel(title || "Agent");
    case "miniature":
      return truncateLabel(title || firstNonEmptyLine(card.text) || "Miniature");
    case "matter": {
      const first = firstNonEmptyLine(parseMatterState(card.text).title);
      return truncateLabel(first || title || tr("事项"));
    }
    default:
      if (isToolKind(card.kind)) {
        return truncateLabel(title || tr(TOOL_NAMES[card.kind]));
      }
      return truncateLabel(title || tr("组件"));
  }
}

export function collectWorkspaceScheduleEntries(
  root: Board | undefined,
  fallbackNow = new Date(),
): WorkspaceScheduleEntries {
  const matters: LinkedMatterItem[] = [];
  const mattersByItemId = new Map<string, LinkedMatterItem>();
  const createdByDate = new Map<string, CreatedContentEntry[]>();

  if (!root) {
    return {
      matters,
      mattersByItemId,
      createdGroupsByDate: new Map(),
      createdCountByDate: new Map(),
    };
  }

  const visit = (board: Board, path: string[], canvasNames: string[]) => {
    const canvasBreadcrumb = canvasNames.join(" / ");
    for (const card of board.cards) {
      if (card.locked) continue;

      if (card.kind === "matter") {
        const matter = parseMatterState(card.text, fallbackNow);
        const item = matterToScheduleItem(card.id, matter);
        const linked: LinkedMatterItem = {
          cardId: card.id,
          path,
          canvasBreadcrumb,
          href: buildCardUrl(path, card.id),
          item,
        };
        matters.push(linked);
        mattersByItemId.set(item.id, linked);
      } else if (
        !isCalendarKind(card.kind) &&
        typeof card.createdAt === "number" &&
        Number.isFinite(card.createdAt)
      ) {
        const dt = new Date(card.createdAt);
        const date = formatIsoDate(dt);
        const entry: CreatedContentEntry = {
          cardId: card.id,
          path,
          canvasBreadcrumb,
          date,
          timeLabel: formatClockTime(dt),
          createdAt: card.createdAt,
          groupKey: classifyCardGroup(card),
          label: cardLinkLabel(card),
          href: buildCardUrl(path, card.id),
        };
        const list = createdByDate.get(date);
        if (list) list.push(entry);
        else createdByDate.set(date, [entry]);
      }

      if (card.kind === "canvas" && card.canvas) {
        visit(
          card.canvas,
          [...path, card.id],
          [...canvasNames, card.title || tr("子画布")],
        );
      }
    }
  };

  visit(root, [], []);

  const createdGroupsByDate = new Map<string, CreatedContentGroup[]>();
  const createdCountByDate = new Map<string, number>();

  for (const [date, entries] of createdByDate) {
    const byGroup = new Map<ContentGroupKey, CreatedContentEntry[]>();
    for (const entry of entries) {
      const bucket = byGroup.get(entry.groupKey);
      if (bucket) bucket.push(entry);
      else byGroup.set(entry.groupKey, [entry]);
    }
    const groups: CreatedContentGroup[] = [];
    for (const key of CONTENT_GROUP_ORDER) {
      const items = byGroup.get(key);
      if (!items?.length) continue;
      items.sort(
        (a, b) => a.createdAt - b.createdAt || a.cardId.localeCompare(b.cardId),
      );
      groups.push({
        key,
        label: tr(CONTENT_GROUP_LABELS[key]),
        items,
      });
    }
    if (groups.length > 0) {
      createdGroupsByDate.set(date, groups);
      createdCountByDate.set(date, entries.length);
    }
  }

  return {
    matters,
    mattersByItemId,
    createdGroupsByDate,
    createdCountByDate,
  };
}
